import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import { FrontierAgentEngine } from "../src/core/agentLoop.js";
import { AgentCircuitBreaker } from "../src/core/circuit.js";
import { GroundVerifier } from "../src/core/grounding.js";
import { ChatMessage, inferModelContextLimit, ModelClient, ModelCompletion, ProviderConfig, ToolDefinition } from "../src/core/providers.js";
import { htmlToMarkdown } from "../src/core/search.js";
import { WorkspaceSandbox } from "../src/core/workspace.js";
import { buildSidebarHtml } from "../src/webview/sidebarHtml.js";

function withTempWorkspace(fn: (dir: string) => Promise<void> | void): Promise<void> | void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "frontier-vscode-"));
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    const out = fn(dir);
    if (out instanceof Promise) return out.finally(cleanup);
    cleanup();
  } catch (err) {
    cleanup();
    throw err;
  }
}

test("AgentCircuitBreaker trips on 1-step thrash, 2-step ping-pong, and error vortex", () => {
  const b1 = new AgentCircuitBreaker({ thrashThreshold: 3 });
  assert.equal(b1.recordStep("read_file", { path: "a.ts" }).allowed, true);
  assert.equal(b1.recordStep("read_file", { path: "a.ts" }).allowed, true);
  const res1 = b1.recordStep("read_file", { path: "a.ts" });
  assert.equal(res1.allowed, false);
  assert.equal(res1.trippedReason, "thrash_1step");

  const b2 = new AgentCircuitBreaker({ thrashThreshold: 5 });
  b2.recordStep("read_file", { path: "a.ts" });
  b2.recordStep("list_dir", { path: "." });
  b2.recordStep("read_file", { path: "a.ts" });
  const res2 = b2.recordStep("list_dir", { path: "." });
  assert.equal(res2.allowed, false);
  assert.equal(res2.trippedReason, "thrash_2step");

  const b3 = new AgentCircuitBreaker({ thrashThreshold: 3 });
  assert.equal(b3.recordStep("run_command", { command: "x" }, "Fail line 1").allowed, true);
  assert.equal(b3.recordStep("run_command", { command: "y" }, "Fail line 2").allowed, true);
  const res3 = b3.recordStep("run_command", { command: "z" }, "Fail line 3");
  assert.equal(res3.allowed, false);
  assert.equal(res3.trippedReason, "error_vortex");
});

test("GroundVerifier passes verified answers and flags numerical drift & polarity shifts", () => {
  const verifier = new GroundVerifier(0.7);
  const src = ["Service SLA is 99.95% uptime with 40ms p95 latency. Feature X is disabled."];

  const pass = verifier.verify(src, "SLA guarantees 99.95% uptime at 40ms p95 latency. Feature X is disabled.");
  assert.equal(pass.isGrounded, true);
  assert.equal(pass.violations.length, 0);

  const bad = verifier.verify(src, "SLA guarantees 99.99% uptime.");
  assert.equal(bad.isGrounded, false);
  assert.ok(bad.violations.some((v) => v.includes("99.99%")));
  assert.ok(bad.sanitizedText.includes("[unverified numeric claim]"));

  const flipped = verifier.verify(src, "Service Feature X is enabled across all regions.");
  assert.equal(flipped.isGrounded, false);
  assert.ok(flipped.violations.some((v) => v.includes("Polarity shift")));
});

test("WorkspaceSandbox blocks path escape and supports surgical diffs with checkpoint undo", () =>
  withTempWorkspace((dir) => {
    const sb = new WorkspaceSandbox(dir);
    assert.throws(() => sb.resolveSafe("../outside.txt"), /Security violation/);

    const file = path.join(dir, "config.ts");
    sb.checkpoints.createCheckpoint("create_config");
    sb.writeFile("config.ts", "export const PORT = 8080;\n");

    sb.checkpoints.createCheckpoint("edit_port");
    sb.editFile("config.ts", "PORT = 8080", "PORT = 9000");
    assert.equal(fs.readFileSync(file, "utf8"), "export const PORT = 9000;\n");

    const undoEdit = sb.checkpoints.undoLast();
    assert.equal(undoEdit.success, true);
    assert.equal(fs.readFileSync(file, "utf8"), "export const PORT = 8080;\n");

    const undoCreate = sb.checkpoints.undoLast();
    assert.equal(undoCreate.success, true);
    assert.equal(fs.existsSync(file), false);
  }),
);

test("htmlToMarkdown strips scripts/nav Noise and preserves headings & links", () => {
  const md = htmlToMarkdown(
    '<html><body><nav>Home</nav><script>alert(1)</script><h1>Docs</h1><p>Read <a href="https://example.com">here</a>.</p></body></html>',
  );
  assert.ok(md.includes("# Docs"));
  assert.ok(md.includes("[here](https://example.com)"));
  assert.ok(!md.includes("alert(1)"));
  assert.ok(!md.includes("Home"));
});

test("FrontierAgentEngine runs end-to-end tool loop with SAFE approval, PLAN block, and GroundAnchor audit", async () => {
  await withTempWorkspace(async (dir) => {
    const targetFile = path.join(dir, "app.ts");
    fs.writeFileSync(targetFile, "export const version = 100;\n", "utf8");

    let callIdx = 0;
    class MockClient extends ModelClient {
      async chat(_cfg: ProviderConfig, _msgs: ChatMessage[], _tools: ToolDefinition[]): Promise<ModelCompletion> {
        callIdx += 1;
        if (callIdx === 1) {
          return {
            text: "",
            toolCalls: [{ id: "t1", name: "read_file", args: { path: "app.ts" } }],
          };
        }
        if (callIdx === 2) {
          return {
            text: "",
            toolCalls: [
              { id: "t2", name: "edit_file", args: { path: "app.ts", target: "version = 100", replacement: "version = 200" } },
            ],
          };
        }
        return {
          text: "Read version 100 from app.ts and prepared update.",
          toolCalls: [],
        };
      }
    }

    const sb = new WorkspaceSandbox(dir);
    const engine = new FrontierAgentEngine({ workspace: sb, modelClient: new MockClient() });

    const approvals: string[] = [];
    const timelineKinds: string[] = [];
    let editAdded = 0;
    const res = await engine.runTurn(
      "Bump version",
      { provider: "gemini", model: "gemini-2.5-flash" },
      "safe",
      {
        requestApproval: async (toolName) => {
          approvals.push(toolName);
          return true;
        },
        onTimelineEvent: (ev) => {
          timelineKinds.push(ev.kind);
          if (ev.kind === "tool_done" && ev.trace.toolName === "edit_file" && ev.diffStats) {
            editAdded = ev.diffStats.added;
          }
        },
      },
    );

    assert.deepEqual(approvals, ["edit_file"]);
    assert.ok(timelineKinds.includes("thought"));
    assert.ok(timelineKinds.includes("tool_start"));
    assert.ok(timelineKinds.includes("tool_done"));
    assert.equal(editAdded, 1);
    assert.equal(res.traces.length, 2);
    assert.equal(res.grounding.isGrounded, true);
    assert.equal(fs.readFileSync(targetFile, "utf8"), "export const version = 200;\n");

    // Verify PLAN mode blocks writes
    const planRes = await engine["executeToolCall"](
      { id: "p1", name: "write_file", args: { path: "new.ts", content: "x" } },
      "plan",
    );
    assert.equal(planRes.success, false);
    assert.ok(planRes.output.includes("Blocked in PLAN mode"));
  });
});

test("buildSidebarHtml emits syntactically valid webview JavaScript with settings and model controls", () => {
  const html = buildSidebarHtml("nonce123");
  const match = html.match(/<script nonce="nonce123">([\s\S]*?)<\/script>/);
  assert.ok(match, "Expected webview script tag");
  assert.doesNotThrow(() => new vm.Script(match[1]));
  assert.ok(html.includes('id="settingsPanel"'));
  assert.ok(html.includes('id="btnSaveSettings"'));
  assert.ok(html.includes('id="btnModelQuick"'));
  assert.ok(html.includes('id="modelMenu"'));
  assert.ok(html.includes('id="modelList"'));
  assert.ok(html.includes('id="cfgModelSelect"'));
  assert.ok(html.includes('id="btnFetchSettingsModels"'));
  assert.ok(html.includes('id="actSettings"'));
  assert.ok(html.includes('id="cfgContextPreset"'));
  assert.ok(html.includes('id="cfgContextCustom"'));
  assert.ok(html.includes("min-height: 0;"));
  assert.ok(html.includes("working-row"));
  assert.ok(html.includes("timeline-stem"));
});

test("ModelClient.listModels parses OpenAI-compatible, Gemini, Ollama, and Anthropic endpoints", async () => {
  const origFetch = globalThis.fetch;
  const client = new ModelClient();
  try {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/api/tags")) {
        return new Response(JSON.stringify({ models: [{ name: "qwen2.5-coder:latest" }, { name: "llama3.2:latest" }] }), {
          status: 200,
        });
      }
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(
          JSON.stringify({
            models: [
              { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] },
              { name: "models/embedding-001", supportedGenerationMethods: ["embedContent"] },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes("api.anthropic.com")) {
        return new Response(JSON.stringify({ data: [{ id: "claude-3-7-sonnet-latest" }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: [{ id: "model-alpha" }, { id: "model-beta" }] }), { status: 200 });
    }) as typeof fetch;

    const customModels = await client.listModels({
      provider: "custom",
      model: "default",
      apiBase: "http://localhost:8000/v1",
    });
    assert.deepEqual(customModels, ["model-alpha", "model-beta"]);

    const geminiModels = await client.listModels({ provider: "gemini", model: "gemini-2.5-flash", apiKey: "k" });
    assert.deepEqual(geminiModels, ["gemini-2.5-flash"]);

    const ollamaModels = await client.listModels({ provider: "ollama", model: "qwen2.5-coder:latest" });
    assert.deepEqual(ollamaModels, ["qwen2.5-coder:latest", "llama3.2:latest"]);

    const claudeModels = await client.listModels({
      provider: "anthropic",
      model: "claude-3-7-sonnet-latest",
      apiKey: "k",
    });
    assert.deepEqual(claudeModels, ["claude-3-7-sonnet-latest"]);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("WorkspaceSandbox allows whitelisted open external files and FrontierAgentEngine injects editorContext", async () => {
  await withTempWorkspace(async (workspaceDir) => {
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "frontier-outside-"));
    try {
      const looseFile = path.join(outsideDir, "sup.py");
      fs.writeFileSync(looseFile, "print('hello', 42)\n", "utf8");

      const sb = new WorkspaceSandbox(workspaceDir);
      assert.throws(() => sb.readFile(looseFile), /Security violation/);

      sb.setAllowedExternalFiles([looseFile]);
      assert.equal(sb.readFile(looseFile).content.trim(), "print('hello', 42)");
      assert.equal(sb.readFile("sup.py").content.trim(), "print('hello', 42)");
      assert.throws(() => sb.resolveSafe("../other.py"), /Security violation/);

      let seenSystem = "";
      class ContextCheckClient extends ModelClient {
        async chat(_cfg: ProviderConfig, msgs: ChatMessage[]): Promise<ModelCompletion> {
          seenSystem = msgs[0]?.content ?? "";
          return { text: `The active open file is ${looseFile}.`, toolCalls: [] };
        }
      }

      const engine = new FrontierAgentEngine({ workspace: sb, modelClient: new ContextCheckClient() });
      const res = await engine.runTurn(
        "which file is currently open?",
        { provider: "custom", model: "default" },
        "safe",
        {
          editorContext: `[VS Code Editor Context]\nActive Open File: ${looseFile} (language: python, totalLines: 1)`,
        },
      );
      assert.ok(seenSystem.includes(looseFile));
      assert.equal(res.grounding.isGrounded, true);
      assert.ok(res.answer.includes(looseFile));
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });
});

test("inferModelContextLimit, 80% compaction threshold, and automatic message compaction", async () => {
  await withTempWorkspace(async (dir) => {
    assert.equal(inferModelContextLimit("gemini", "gemini-3-flash"), 1_000_000);
    assert.equal(inferModelContextLimit("custom", "glm-5.3-flash"), 1_000_000);
    assert.equal(inferModelContextLimit("custom", "mistral-large-4"), 262_144);
    assert.equal(inferModelContextLimit("ollama", "qwen2.5-coder:7b"), 131_072);
    assert.equal(inferModelContextLimit("ollama", "phi3:mini"), 32_768);
    assert.equal(inferModelContextLimit("custom", "some-unknown-model"), 128_000);

    const breaker = new AgentCircuitBreaker({ contextLength: 32_768 });
    assert.equal(breaker.compactionThresholdTokens, Math.floor(32_768 * 0.8));
    assert.equal(breaker.shouldCompact(26_000), false);
    assert.equal(breaker.shouldCompact(26_500), true);

    const sb = new WorkspaceSandbox(dir);
    let sawCompactStatus = false;
    class CompactTriggerClient extends ModelClient {
      async chat(): Promise<ModelCompletion> {
        return { text: "Compacted and ready.", toolCalls: [] };
      }
    }
    const engine = new FrontierAgentEngine({ workspace: sb, modelClient: new CompactTriggerClient() });
    for (let i = 0; i < 6; i++) {
      engine.messages.push({ role: "user", content: `Prompt ${i}: ${"token ".repeat(6000)}` });
      engine.messages.push({ role: "assistant", content: `Reply ${i}` });
    }
    const out = await engine.runTurn(
      "Summarize progress",
      { provider: "ollama", model: "phi3:mini" },
      "safe",
      {
        contextLength: 32_768,
        onStatus: (s) => {
          if (s.includes("Compacted")) sawCompactStatus = true;
        },
      },
    );
    assert.equal(out.answer, "Compacted and ready.");
    assert.equal(sawCompactStatus, true);
    assert.ok(engine.messages.some((m) => m.content.includes("[Compacted Context Summary]")));
  });
});

test("v0.2.0: inline SVG icons replace emojis cleanly and maxSteps defaults to 60", () => {
  assert.equal(new AgentCircuitBreaker().maxSteps, 60);
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  assert.equal(pkg.version, "0.2.0");
  assert.equal(pkg.contributes.configuration.properties["frontierAgent.maxSteps"].default, 60);

  const html = buildSidebarHtml("test-nonce-020");
  const scriptMatch = html.match(/<script nonce="test-nonce-020">([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch && scriptMatch[1], "Expected webview script block");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]));

  const forbiddenSymbols = ["💡", "✦", "✎", "✓", "⚙", "↻", "▾", "↑", "■", "📄", "📁", "🌐"];
  for (const sym of forbiddenSymbols) {
    assert.equal(html.includes(sym), false, `Found forbidden symbol ${sym} in sidebar HTML`);
  }
  assert.ok(html.includes("<svg class=\"ui-ico\""), "Expected inline SVG icons in toolbar");
  assert.ok(html.includes("'<span class=\\'chip-icon\\'>' + meta.iconHtml") || html.includes("\"<span class='chip-icon'>\" + meta.iconHtml"), "Expected unescaped SVG chip icons");
});
