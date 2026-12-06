import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import { FrontierAgentEngine } from "../src/core/agentLoop.js";
import { findSystemBrowser, isLocalUrl } from "../src/core/browser.js";
import { readCliConfigFallback } from "../src/core/sharedFrontier.js";
import { AgentCircuitBreaker } from "../src/core/circuit.js";
import { GroundVerifier } from "../src/core/grounding.js";
import {
  loadMergedMcpConfigs,
  McpClientManager,
  removeMcpServerConfig,
  saveMcpServerConfig,
  setMcpServerDisabled,
} from "../src/core/mcp.js";
import { ChatMessage, inferModelContextLimit, ModelClient, ModelCompletion, ProviderConfig, ToolDefinition } from "../src/core/providers.js";
import { htmlToMarkdown } from "../src/core/search.js";
import { WorkspaceSandbox } from "../src/core/workspace.js";
import { buildSidebarHtml } from "../src/webview/sidebarHtml.js";

function withTempWorkspace(fn: (dir: string) => Promise<void> | void): Promise<void> | void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "frontier-vscode-"));
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 60 });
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
  assert.equal(pkg.version, "0.4.4");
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

test("Stage 1: onPostEditDiagnostics injects LSP errors into tool outputs for edits only", async () => {
  await withTempWorkspace(async (dir) => {
    const targetFile = path.join(dir, "broken.ts");
    fs.writeFileSync(targetFile, "export const x: number = 1;\n", "utf8");

    let step = 0;
    let sawDiagInToolMsg = false;
    class LspMockClient extends ModelClient {
      async chat(_cfg: ProviderConfig, msgs: ChatMessage[]): Promise<ModelCompletion> {
        step += 1;
        for (const m of msgs) {
          if (m.role === "tool" && m.content.includes("[LSP Diagnostics for broken.ts")) {
            sawDiagInToolMsg = true;
          }
        }
        if (step === 1) {
          return { text: "", toolCalls: [{ id: "r1", name: "read_file", args: { path: "broken.ts" } }] };
        }
        if (step === 2) {
          return {
            text: "",
            toolCalls: [{ id: "e1", name: "edit_file", args: { path: "broken.ts", target: "= 1", replacement: "= 'bad'" } }],
          };
        }
        return { text: "Fixed broken.ts.", toolCalls: [] };
      }
    }

    const diagCalls: string[] = [];
    const sb = new WorkspaceSandbox(dir);
    const engine = new FrontierAgentEngine({ workspace: sb, modelClient: new LspMockClient() });
    const res = await engine.runTurn("Edit broken.ts", { provider: "custom", model: "default" }, "auto", {
      onPostEditDiagnostics: async (filePath) => {
        diagCalls.push(filePath);
        return "[LSP Diagnostics for broken.ts (1 errors, 0 warnings)]\nL1:14 [Error] (2322): Type 'string' is not assignable to type 'number'.";
      },
    });

    assert.equal(res.answer, "Fixed broken.ts.");
    assert.deepEqual(diagCalls, ["broken.ts"]);
    assert.equal(sawDiagInToolMsg, true);
    assert.ok(res.traces[1].outputPreview.includes("L1:14 [Error] (2322)"));
  });
});

test("Stage 2: MCP stdio + HTTP/SSE config, tools, PLAN guard & base64 image forwarding", async () => {
  await withTempWorkspace(async (dir) => {
    const fakeHome = path.join(dir, "_home");
    const mcpScript = path.join(dir, "_mock_mcp.cjs");
    const tinyPngB64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    fs.writeFileSync(
      mcpScript,
      `const rl = require('readline').createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const m = JSON.parse(line);
  if (m.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} } } }) + '\\n');
  } else if (m.method === 'tools/list') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { tools: [
      { name: 'ro_check', description: 'Readonly tool', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
      { name: 'snap', description: 'Snap image', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: false } }
    ] } }) + '\\n');
  } else if (m.method === 'tools/call') {
    const res = m.params.name === 'ro_check'
      ? { content: [{ type: 'text', text: 'stdio-ro-ok' }] }
      : { content: [{ type: 'text', text: 'Screenshot taken' }, { type: 'image', mimeType: 'image/png', data: '${tinyPngB64}' }] };
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: res }) + '\\n');
  }
});`,
      "utf8",
    );

    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const m = JSON.parse(raw || "{}");
        if (m.id === undefined) {
          res.writeHead(202).end();
          return;
        }
        let result: unknown = {};
        if (m.method === "initialize") result = { protocolVersion: "2024-11-05", capabilities: {} };
        else if (m.method === "tools/list") result = { tools: [{ name: "web_doc", description: "HTTP SSE doc", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } }] };
        else if (m.method === "tools/call") result = { content: [{ type: "text", text: "sse-doc-ok" }] };
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end(`data: ${JSON.stringify({ jsonrpc: "2.0", id: m.id, result })}\n\n`);
      });
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    const mcpMgr = new McpClientManager(dir, fakeHome);
    try {
      saveMcpServerConfig({ name: "local", command: process.execPath, args: [mcpScript], scope: "global" }, dir, fakeHome);
      saveMcpServerConfig({ name: "remote", url: `http://127.0.0.1:${port}/mcp`, scope: "project" }, dir, fakeHome);
      assert.equal(loadMergedMcpConfigs(dir, fakeHome).size, 2);

      await mcpMgr.reload();
      assert.equal(mcpMgr.getStatusSummary().filter((s) => s.connected).length, 2);
      assert.equal(mcpMgr.getToolDefinitions("plan").some((t) => t.name.includes("snap")), false);
      assert.equal(mcpMgr.getToolDefinitions("auto").some((t) => t.name.includes("snap")), true);

      let step = 0;
      const seenUserImgs: number[] = [];
      class McpMockModel extends ModelClient {
        async chat(_cfg: ProviderConfig, msgs: ChatMessage[]): Promise<ModelCompletion> {
          step += 1;
          seenUserImgs.push(msgs.reduce((acc, m) => acc + (m.images?.length ?? 0), 0));
          if (step === 1) {
            return {
              text: "",
              toolCalls: [
                { id: "c1", name: "mcp__local__snap", args: {} },
                { id: "c2", name: "mcp__remote__web_doc", args: {} },
              ],
            };
          }
          return { text: "Verified snap and sse-doc-ok cleanly.", toolCalls: [] };
        }
      }

      const sb = new WorkspaceSandbox(dir);
      const engine = new FrontierAgentEngine({ workspace: sb, modelClient: new McpMockModel(), mcpManager: mcpMgr });
      const out = await engine.runTurn("Run MCP tools", { provider: "custom", model: "default" }, "auto");
      assert.equal(out.answer, "Verified snap and sse-doc-ok cleanly.");
      assert.deepEqual(seenUserImgs, [0, 1]);

      assert.equal(setMcpServerDisabled("remote", true, dir, fakeHome), true);
      assert.equal(removeMcpServerConfig("remote", dir, fakeHome), true);
      assert.equal(loadMergedMcpConfigs(dir, fakeHome).size, 1);

      const html = buildSidebarHtml("mcp-nonce-1");
      assert.ok(html.includes('id="mcpServerList"'));
      const m = html.match(/<script nonce="mcp-nonce-1">([\s\S]*?)<\/script>/);
      assert.ok(m && m[1]);
      assert.doesNotThrow(() => new vm.Script(m[1]));
    } finally {
      mcpMgr.close();
      server.close();
    }
  });
});

test("Stage 3: BrowserController CDP bridge, [e1] refs, screenshot forwarding & localhost guardrails", async () => {
  await withTempWorkspace(async (dir) => {
    findSystemBrowser();
    assert.equal(isLocalUrl("http://localhost:3000"), true);
    assert.equal(isLocalUrl("http://127.0.0.1:9222"), true);
    assert.equal(isLocalUrl("https://example.com"), false);

    const tinyPngB64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const cdpMethods: string[] = [];

    const cdpServer = http.createServer((req, res) => {
      if (req.url?.startsWith("/json/list")) {
        const addr = cdpServer.address() as { port: number };
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify([{ type: "page", webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/1` }]));
        return;
      }
      res.writeHead(404).end();
    });

    cdpServer.on("upgrade", (req, socket) => {
      const wsKey = String(req.headers["sec-websocket-key"] ?? "");
      const accept = crypto
        .createHash("sha1")
        .update(wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
        .digest("base64");
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
          "Upgrade: websocket\r\n" +
          "Connection: Upgrade\r\n" +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
      );
      let buf = Buffer.alloc(0);
      const sendFrame = (txt: string) => {
        const raw = Buffer.from(txt, "utf8");
        const hdr =
          raw.length < 126
            ? Buffer.from([0x81, raw.length])
            : Buffer.from([0x81, 126, (raw.length >> 8) & 0xff, raw.length & 0xff]);
        socket.write(Buffer.concat([hdr, raw]));
      };
      socket.on("data", (chunk: Buffer) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 2) {
          const op = buf[0] & 0x0f;
          const masked = Boolean(buf[1] & 0x80);
          let len = buf[1] & 0x7f;
          let off = 2;
          if (len === 126) {
            if (buf.length < 4) return;
            len = buf.readUInt16BE(2);
            off = 4;
          }
          const mlen = masked ? 4 : 0;
          if (buf.length < off + mlen + len) return;
          let payload = buf.slice(off + mlen, off + mlen + len);
          if (masked) {
            const key = buf.slice(off, off + 4);
            payload = Buffer.from(payload.map((b, i) => b ^ key[i % 4]));
          }
          buf = buf.slice(off + mlen + len);
          if (op === 8) return;
          const m = JSON.parse(payload.toString("utf8")) as { id: number; method: string; params?: { expression?: string } };
          cdpMethods.push(m.method);
          let result: Record<string, unknown> = {};
          if (m.method === "Runtime.evaluate") {
            const expr = String(m.params?.expression ?? "");
            if (expr.includes("el.click()")) result = { result: { value: { ok: true } } };
            else if (expr.includes("document.querySelectorAll")) {
              result = {
                result: {
                  value: { title: "Local App", url: "http://127.0.0.1/", count: 1, tree: '[e1] button "Submit"', textPreview: "Ready" },
                },
              };
            } else if (expr.includes("document.title")) {
              result = { result: { value: { title: "Local App", url: "http://127.0.0.1/" } } };
            }
          } else if (m.method === "Page.captureScreenshot") {
            result = { data: tinyPngB64 };
          }
          sendFrame(JSON.stringify({ id: m.id, result }));
        }
      });
    });

    await new Promise<void>((resolve) => cdpServer.listen(0, "127.0.0.1", resolve));
    const port = (cdpServer.address() as { port: number }).port;
    const sb = new WorkspaceSandbox(dir);
    let step = 0;
    const imgCounts: number[] = [];

    class BrowserMockClient extends ModelClient {
      async chat(_cfg: ProviderConfig, msgs: ChatMessage[]): Promise<ModelCompletion> {
        step += 1;
        imgCounts.push(msgs.reduce((n, m) => n + (m.images?.length ?? 0), 0));
        if (step === 1) {
          return {
            text: "",
            toolCalls: [
              { id: "b1", name: "browser_open", args: { url: `http://127.0.0.1:${port}/`, cdp_url: `http://127.0.0.1:${port}` } },
              { id: "b2", name: "browser_snapshot", args: {} },
            ],
          };
        }
        if (step === 2) {
          return {
            text: "",
            toolCalls: [
              { id: "b3", name: "browser_act", args: { action: "click", ref: "e1" } },
              { id: "b4", name: "browser_screenshot", args: {} },
            ],
          };
        }
        return { text: "Browser opened, clicked [e1], and captured screenshot cleanly.", toolCalls: [] };
      }
    }

    const engine = new FrontierAgentEngine({ workspace: sb, modelClient: new BrowserMockClient() });
    try {
      // Non-localhost URL blocked under AUTO guardrail
      await assert.rejects(
        () => engine.browser.openUrl("https://example.com", { cdpUrl: `http://127.0.0.1:${port}` }, "auto"),
        /localhost guardrail/,
      );

      const res = await engine.runTurn("Test browser", { provider: "custom", model: "default" }, "auto");
      assert.equal(res.answer, "Browser opened, clicked [e1], and captured screenshot cleanly.");
      assert.deepEqual(imgCounts, [0, 0, 1]);
      assert.ok(cdpMethods.includes("Page.navigate"));
      assert.ok(cdpMethods.includes("Page.captureScreenshot"));
    } finally {
      engine.browser.close();
      cdpServer.close();
    }
  });
});

test("Shared ~/.frontier/: loads FRONTIER.md, SKILL.md modules (list_skills/use_skill), and config.json fallback", async () => {
  await withTempWorkspace(async (dir) => {
    const fakeHome = path.join(dir, "_frontier_home");
    fs.mkdirSync(path.join(fakeHome, "skills", "custom-audit"), { recursive: true });
    fs.writeFileSync(path.join(fakeHome, "FRONTIER.md"), "- Always prefer surgical diffs.\n", "utf8");
    fs.writeFileSync(path.join(dir, "FRONTIER.md"), "- Keep repo tests green.\n", "utf8");
    fs.writeFileSync(
      path.join(fakeHome, "skills", "custom-audit", "SKILL.md"),
      "---\nname: custom-audit\ndescription: Audits security headers cleanly\n---\n\nAlways verify CSP headers.\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(fakeHome, "skills", "custom-audit", "notes.txt"),
      "CSP rule: default-src 'none'",
      "utf8",
    );
    fs.writeFileSync(
      path.join(fakeHome, "config.json"),
      JSON.stringify({
        provider: "custom",
        model: "glm-5.3-flash",
        max_steps: 75,
        api_keys: { custom: "sk-shared-key" },
        api_bases: { custom: "http://127.0.0.1:9000/v1" },
        provider_models: { custom: "glm-5.3-flash" },
        model_context_limits: { "custom:glm-5.3-flash": 1000000 },
      }),
      "utf8",
    );

    const fb = readCliConfigFallback(fakeHome);
    assert.equal(fb.provider, "custom");
    assert.equal(fb.model, "glm-5.3-flash");
    assert.equal(fb.maxSteps, 75);
    assert.equal(fb.apiKeys.custom, "sk-shared-key");
    assert.equal(fb.apiBases.custom, "http://127.0.0.1:9000/v1");
    assert.equal(fb.modelContextLimits["custom:glm-5.3-flash"], 1000000);

    let seenSystem = "";
    let step = 0;
    class SharedCheckClient extends ModelClient {
      async chat(_cfg: ProviderConfig, msgs: ChatMessage[]): Promise<ModelCompletion> {
        step += 1;
        seenSystem = msgs[0]?.content ?? "";
        if (step === 1) {
          return { text: "", toolCalls: [{ id: "s1", name: "list_skills", args: { query: "audit" } }] };
        }
        if (step === 2) {
          return { text: "", toolCalls: [{ id: "s2", name: "use_skill", args: { name: "custom-audit", resource: "notes.txt" } }] };
        }
        return { text: "Verified surgical diffs and CSP rule: default-src 'none'.", toolCalls: [] };
      }
    }

    const sb = new WorkspaceSandbox(dir);
    const engine = new FrontierAgentEngine({ workspace: sb, modelClient: new SharedCheckClient(), frontierHomeDir: fakeHome });
    const res = await engine.runTurn("Check rules and audit skill", { provider: "custom", model: "glm-5.3-flash" }, "auto");
    assert.ok(seenSystem.includes("Always prefer surgical diffs."));
    assert.ok(seenSystem.includes("Keep repo tests green."));
    assert.ok(seenSystem.includes("custom-audit"));
    assert.ok(res.traces[0].outputPreview.includes("custom-audit"));
    assert.ok(res.traces[1].outputPreview.includes("default-src 'none'"));
  });
});

test("Stage 1 UX: unique Marketplace name, ask_user in all modes, and live update_tasks timeline", async () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  assert.equal(pkg.name, "frontieragent-cockpit");
  assert.equal(pkg.displayName, "FrontierAgent Cockpit");

  const html = buildSidebarHtml("stage1-nonce");
  assert.ok(html.includes('msg.type === "askUserRequest"'));
  assert.ok(html.includes("task-checklist"));
  const m = html.match(/<script nonce="stage1-nonce">([\s\S]*?)<\/script>/);
  assert.ok(m && m[1]);
  assert.doesNotThrow(() => new vm.Script(m[1]));

  await withTempWorkspace(async (dir) => {
    const sb = new WorkspaceSandbox(dir);
    let step = 0;
    const taskEvents: unknown[] = [];

    class Stage1UxModel extends ModelClient {
      async chat(_cfg: ProviderConfig, msgs: ChatMessage[]): Promise<ModelCompletion> {
        step += 1;
        if (step === 1) {
          return {
            text: "",
            toolCalls: [
              { id: "a1", name: "ask_user", args: { question: "Choose UI theme?", options: ["Minimal", "Dark"] } },
              { id: "t1", name: "update_tasks", args: { tasks: [{ id: "1", title: "Audit files", status: "in_progress" }] } },
            ],
          };
        }
        if (step === 2) {
          assert.ok(msgs.some((m) => m.role === "tool" && m.content === "Dark"));
          return {
            text: "",
            toolCalls: [{ id: "t2", name: "update_tasks", args: { tasks: [{ id: "1", title: "Audit files", status: "completed" }] } }],
          };
        }
        return { text: "Chosen Dark cleanly and finished checklist.", toolCalls: [] };
      }
    }

    const engine = new FrontierAgentEngine({ workspace: sb, modelClient: new Stage1UxModel() });
    const res = await engine.runTurn("Pick theme and audit", { provider: "custom", model: "default" }, "plan", {
      onAskUser: async () => "Dark",
      onTimelineEvent: (ev) => {
        if (ev.kind === "tasks") taskEvents.push(ev.tasks);
      },
    });
    assert.equal(res.answer, "Chosen Dark cleanly and finished checklist.");
    assert.equal(taskEvents.length, 2);

    // Headless fallback when onAskUser omitted
    step = 0;
    const engine2 = new FrontierAgentEngine({ workspace: sb, modelClient: new class extends ModelClient {
      async chat(): Promise<ModelCompletion> {
        step += 1;
        if (step === 1) {
          return { text: "", toolCalls: [{ id: "a1", name: "ask_user", args: { question: "Pick?", options: ["Alpha", "Beta"] } }] };
        }
        return { text: "Defaulted cleanly to Alpha.", toolCalls: [] };
      }
    }() });
    const res2 = await engine2.runTurn("Headless", { provider: "custom", model: "default" }, "plan");
    assert.ok(res2.traces[0].outputPreview.includes("Alpha"));
  });
});

test("v0.4.0: WorkspaceSandbox runCommand supports subdir cwd cleanly and AgentCircuitBreaker distinguishes TDD progress", async () => {
  await withTempWorkspace(async (dir) => {
    const subDir = path.join(dir, "sub-app");
    fs.mkdirSync(subDir, { recursive: true });
    const sb = new WorkspaceSandbox(dir);

    const ok = sb.runCommand(`node -e "console.log(require('path').basename(process.cwd()))"`, 10000, "sub-app");
    assert.equal(ok.success, true);
    assert.ok(ok.output.includes("sub-app"));

    const esc = sb.runCommand("echo nope", 10000, "..");
    assert.equal(esc.success, false);
    assert.ok(esc.output.includes("Security violation"));

    const breaker = new AgentCircuitBreaker({ thrashThreshold: 3 });
    [3, 2, 1].forEach((n) => {
      const check = breaker.recordStep("run_command", { command: "npm test", cwd: "sub-app" }, `Exit code 1: FAILED (failures=${n})`);
      assert.equal(check.allowed, true);
      breaker.recordStep("edit_file", { path: "app.ts", target: `bug_${n}` }, null);
    });
    for (let i = 0; i < 3; i++) {
      const stuck = breaker.recordStep("run_command", { command: `cmd_${i}` }, "Exit code 1: ModuleNotFoundError: foo");
      assert.equal(stuck.allowed, i < 2);
    }
  });
});

test("v0.4.1: ModelClient Gemini captures thoughtSignature, echoes it back, and coalesces parallel functionResponse parts", async () => {
  const client = new ModelClient();
  const seenBodies: Array<Record<string, unknown>> = [];
  const origFetch = globalThis.fetch;
  let callNum = 0;
  globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
    callNum += 1;
    if (init?.body) seenBodies.push(JSON.parse(init.body) as Record<string, unknown>);
    if (callNum === 1) {
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              parts: [
                { functionCall: { name: "list_dir", args: { path: "." } }, thoughtSignature: "gem4_sig_xyz" },
                { functionCall: { name: "read_file", args: { path: "index.ts" } } },
              ],
            },
          }],
        }),
      } as unknown as Response;
    }
    return {
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: "All done" }] } }] }),
    } as unknown as Response;
  }) as typeof fetch;

  try {
    const first = await client.chat(
      { provider: "gemini", model: "gemini-4-hydrogen", apiKey: "dummy-key" },
      [{ role: "user", content: "inspect" }],
      [],
    );
    assert.equal(first.toolCalls.length, 2);
    assert.equal(first.toolCalls[0].thoughtSignature, "gem4_sig_xyz");

    const second = await client.chat(
      { provider: "gemini", model: "gemini-4-hydrogen", apiKey: "dummy-key" },
      [
        { role: "user", content: "inspect" },
        { role: "assistant", content: "", toolCalls: first.toolCalls },
        { role: "tool", toolCallId: first.toolCalls[0].id, toolName: "list_dir", content: "[]" },
        { role: "tool", toolCallId: first.toolCalls[1].id, toolName: "read_file", content: "ok" },
      ],
      [],
    );
    assert.equal(second.text, "All done");
    const contents = seenBodies[1].contents as Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    assert.equal(contents[1].parts[0].thoughtSignature, "gem4_sig_xyz");
    assert.equal(contents[2].role, "user");
    assert.equal(contents[2].parts.length, 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("v0.4.2: WorkspaceSandbox startBackground, getTaskStatus, and killTask terminate child trees cleanly", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fa-bg-"));
  try {
    const sb = new WorkspaceSandbox(dir);
    const bg = sb.startBackground(`node -e "setTimeout(() => {}, 20000)"`);
    assert.equal(bg.status, "running");
    assert.ok(bg.taskId.startsWith("task_"));
    assert.equal(sb.getTaskStatus(bg.taskId)?.status, "running");
    assert.equal(sb.killTask(bg.taskId), true);
    assert.equal(sb.getTaskStatus(bg.taskId)?.status, "killed");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("v0.4.3: ModelClient custom OpenAI-compat endpoint captures & echoes extra_content.google.thought_signature", async () => {
  const client = new ModelClient();
  const seenBodies: Array<Record<string, unknown>> = [];
  const origFetch = globalThis.fetch;
  let turn = 0;
  globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
    turn += 1;
    if (init?.body) seenBodies.push(JSON.parse(init.body) as Record<string, unknown>);
    if (turn === 1) {
      return {
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: "",
              tool_calls: [{
                id: "call_gw_1",
                type: "function",
                function: { name: "ask_user", arguments: '{"question":"Pick"}' },
                extra_content: { google: { thought_signature: "sig_oai_gem_888" } },
              }],
            },
          }],
        }),
      } as unknown as Response;
    }
    return { ok: true, json: async () => ({ choices: [{ message: { content: "OK" } }] }) } as unknown as Response;
  }) as typeof fetch;

  try {
    const r1 = await client.chat(
      { provider: "custom", model: "gemini-4-hydrogen", apiKey: "gw", apiBase: "https://apifrontiergateway.example.workers.dev/v1" },
      [{ role: "user", content: "hi" }],
      [],
    );
    assert.equal(r1.toolCalls[0].thoughtSignature, "sig_oai_gem_888");
    const r2 = await client.chat(
      { provider: "custom", model: "gemini-4-hydrogen", apiKey: "gw", apiBase: "https://apifrontiergateway.example.workers.dev/v1" },
      [
        { role: "user", content: "hi" },
        { role: "assistant", content: "", toolCalls: r1.toolCalls },
        { role: "tool", toolCallId: "call_gw_1", toolName: "ask_user", content: "Yes" },
      ],
      [],
    );
    assert.equal(r2.text, "OK");
    const sentMsgs = seenBodies[1].messages as Array<{ tool_calls?: Array<{ extra_content?: { google?: { thought_signature?: string } } }> }>;
    assert.equal(sentMsgs[1].tool_calls?.[0].extra_content?.google?.thought_signature, "sig_oai_gem_888");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("v0.4.4: Webview bounds large approval previews with sticky actions and includes clean timeline controls", () => {
  const html = buildSidebarHtml("nonce-044");
  const scriptMatch = html.match(/<script nonce="nonce-044">([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch && scriptMatch[1], "Expected webview script block");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]));

  assert.ok(html.includes(".approval-preview"));
  assert.ok(html.includes("max-height: min(44vh, 300px)"));
  assert.ok(html.includes("overflow-y: auto"));
  assert.ok(html.includes("formatApprovalPreview"));
  assert.ok(html.includes("id='approveExpandBtn'"));
  assert.ok(html.includes('id="btnScrollBottom"'));
  assert.ok(html.includes('id="btnModeQuick"'));
  assert.equal(html.includes("sessionTitlePill"), false);
  assert.equal(html.includes("Enter to send"), false);
  assert.ok(html.includes("show-more-btn"));
  assert.equal(html.includes("pulseSpin"), false);
  assert.equal(html.includes("thinking-dots"), false);
  assert.ok(html.includes("typewriteMarkdown"));
  assert.ok(html.includes("pulse-orb"));
  assert.ok(html.includes("shimmerSweep"));
  assert.ok(html.includes("img-src data: blob:"));
  assert.ok(html.includes("msg-media-grid"));
  assert.ok(html.includes("pendingImagesStrip"));
  assert.ok(html.includes("imgLightbox"));
  assert.ok(html.includes("data-open-path"));
  assert.ok(html.includes("isLikelyFilePath"));
});
