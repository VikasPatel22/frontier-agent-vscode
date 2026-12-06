/** Core ReAct Agent Execution Loop uniting LoopCircuit, GroundAnchor, SearchHarnes, and FrontierHarness. */

import { BrowserController } from "./browser.js";
import { AgentCircuitBreaker } from "./circuit.js";
import { GroundAuditResult, GroundVerifier } from "./grounding.js";
import { McpClientManager, McpImageAttachment } from "./mcp.js";
import {
  ChatImage,
  ChatMessage,
  inferModelContextLimit,
  ModelClient,
  ModelCompletion,
  ProviderConfig,
  ToolCallRequest,
  ToolDefinition,
} from "./providers.js";
import { FreeWebSearch } from "./search.js";
import { getFrontierHomeDir, loadSharedInstructions, SharedSkillRegistry } from "./sharedFrontier.js";
import { WorkspaceSandbox } from "./workspace.js";

export type AutonomyMode = "safe" | "auto" | "plan" | "yolo";

export const READ_ONLY_TOOLS = new Set(["read_file", "list_dir", "web_search", "web_scrape", "list_skills", "use_skill", "ask_user", "update_tasks", "get_task_status", "browser_open", "browser_snapshot", "browser_screenshot"]);
export const MUTATING_TOOLS = new Set(["write_file", "edit_file", "run_command", "start_background", "kill_task", "browser_act", "browser_eval"]);

export const AGENT_TOOLS: ToolDefinition[] = [
  {
    name: "read_file",
    description: "Read lines of a workspace file safely.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative or workspace-bounded file path" },
        start_line: { type: "integer", description: "Optional 1-indexed start line" },
        end_line: { type: "integer", description: "Optional 1-indexed end line" },
      },
      required: ["path"],
    },
  },
  {
    name: "edit_file",
    description: "Perform exact unique surgical text replacement in an existing workspace file.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string" },
        target: { type: "string", description: "Exact unique snippet to replace" },
        replacement: { type: "string" },
      },
      required: ["path", "target", "replacement"],
    },
  },
  {
    name: "write_file",
    description: "Atomically create or overwrite a file in the workspace.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string" },
        content: { type: "string" },
        overwrite: { type: "boolean", default: false },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "list_dir",
    description: "List workspace files and subdirectories.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", default: "." },
        recursive: { type: "boolean", default: false },
      },
    },
  },
  {
    name: "run_command",
    description: "Execute a short-lived shell command in the workspace root (or a validated relative subdirectory via cwd). Use start_background for localhost servers.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string" },
        cwd: { type: "string", description: "Optional relative subdirectory within workspace root." },
      },
      required: ["command"],
    },
  },
  {
    name: "start_background",
    description: "Start a background localhost server/process inside workspace cleanly (returns taskId for kill_task).",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string" },
        cwd: { type: "string", description: "Optional relative subdirectory within workspace root." },
      },
      required: ["command"],
    },
  },
  {
    name: "get_task_status",
    description: "Get status of a background task started via start_background.",
    parameters: {
      type: "object",
      properties: { task_id: { type: "string" } },
      required: ["task_id"],
    },
  },
  {
    name: "kill_task",
    description: "Terminate a background server started via start_background.",
    parameters: {
      type: "object",
      properties: { task_id: { type: "string" } },
      required: ["task_id"],
    },
  },
  {
    name: "web_search",
    description: "Search the live web with zero API keys via DuckDuckGo/Wikipedia cascade.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" }, max_results: { type: "integer", default: 5 } },
      required: ["query"],
    },
  },
  {
    name: "web_scrape",
    description: "Fetch a URL and extract clean Markdown.",
    parameters: {
      type: "object",
      properties: { url: { type: "string" } },
      required: ["url"],
    },
  },
  {
    name: "list_skills",
    description: "Discover available SKILL.md modules in ~/.frontier/skills and workspace.",
    parameters: {
      type: "object",
      properties: { query: { type: "string", default: "" } },
    },
  },
  {
    name: "use_skill",
    description: "Load full SKILL.md instructions or a bundled resource file for a specific skill before applying it.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string" },
        resource: { type: "string", default: "" },
      },
      required: ["name"],
    },
  },
  {
    name: "browser_open",
    description: "Open a URL in a persistent Chromium browser via CDP (--remote-debugging-port=9222 or auto-detected Chrome/Edge). Localhost runs autonomously in AUTO; external URLs require approval.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string" },
        headed: { type: "boolean", default: false },
        cdp_url: { type: "string", default: "" },
      },
      required: ["url"],
    },
  },
  {
    name: "browser_snapshot",
    description: "Return compact accessibility-style interactive element tree ([e1], [e2] refs) + console errors.",
    parameters: {
      type: "object",
      properties: { max_elements: { type: "integer", default: 80 } },
    },
  },
  {
    name: "browser_act",
    description: "Perform click, type, fill, scroll, or press_key using a ref from browser_snapshot.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["click", "type", "fill", "scroll", "press_key"] },
        ref: { type: "string", default: "" },
        value: { type: "string", default: "" },
      },
      required: ["action"],
    },
  },
  {
    name: "browser_screenshot",
    description: "Capture a PNG screenshot and attach it directly into the multimodal model vision context.",
    parameters: {
      type: "object",
      properties: { full_page: { type: "boolean", default: false } },
    },
  },
  {
    name: "browser_eval",
    description: "Evaluate JavaScript expression on the active browser page.",
    parameters: {
      type: "object",
      properties: { js: { type: "string" } },
      required: ["js"],
    },
  },
  {
    name: "ask_user",
    description: "Prompt the user with 2-4 concrete options (and optional custom input) ONLY when a build, refactor, or destructive action has genuine ambiguity.",
    parameters: {
      type: "object",
      properties: {
        question: { type: "string" },
        options: { type: "array", items: { type: "string" } },
        allow_custom: { type: "boolean", default: true },
      },
      required: ["question", "options"],
    },
  },
  {
    name: "update_tasks",
    description: "Render a live task checklist during multi-step builds, refactors, debugging, or 3+ sequential tool calls (NEVER use for direct questions or single lookups).",
    parameters: {
      type: "object",
      properties: {
        tasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              status: { type: "string", enum: ["pending", "in_progress", "completed"] },
            },
            required: ["id", "title", "status"],
          },
        },
      },
      required: ["tasks"],
    },
  },
];

export interface TaskItem {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "completed";
}

export interface DiffStats {
  added: number;
  removed: number;
}

export type TimelineEvent =
  | { kind: "thought"; step: number; durationSec: number; preview?: string }
  | { kind: "tasks"; tasks: TaskItem[] }
  | { kind: "tool_start"; id: string; toolName: string; args: Record<string, unknown>; diffStats?: DiffStats }
  | { kind: "tool_done"; id: string; trace: ToolTraceItem; diffStats?: DiffStats };

export interface ToolTraceItem {
  toolName: string;
  args: Record<string, unknown>;
  success: boolean;
  outputPreview: string;
}

export interface AgentTurnResult {
  answer: string;
  traces: ToolTraceItem[];
  grounding: GroundAuditResult;
  stepsUsed: number;
  trippedReason: string | null;
}

export interface TurnCallbacks {
  onStatus?: (status: string) => void;
  onToolTrace?: (trace: ToolTraceItem) => void;
  onTimelineEvent?: (event: TimelineEvent) => void;
  requestApproval?: (toolName: string, args: Record<string, unknown>) => Promise<boolean>;
  onAskUser?: (question: string, options: string[], allowCustom: boolean) => Promise<string>;
  onPostEditDiagnostics?: (filePath: string) => Promise<string | undefined>;
  editorContext?: string;
  contextLength?: number;
  images?: ChatImage[];
}

function computeDiffStats(toolName: string, args: Record<string, unknown>): DiffStats | undefined {
  if (toolName === "write_file") {
    const content = String(args.content ?? "");
    const lines = content ? content.split(/\r?\n/).length : 0;
    return { added: lines, removed: 0 };
  }
  if (toolName === "edit_file") {
    const target = String(args.target ?? "");
    const replacement = String(args.replacement ?? "");
    return {
      added: replacement ? replacement.split(/\r?\n/).length : 0,
      removed: target ? target.split(/\r?\n/).length : 0,
    };
  }
  return undefined;
}

export interface FrontierEngineOptions {
  workspace: WorkspaceSandbox;
  modelClient?: ModelClient;
  mcpManager?: McpClientManager;
  frontierHomeDir?: string;
  maxSteps?: number;
  groundingThreshold?: number;
  enableGrounding?: boolean;
  enableLoopGovernor?: boolean;
}

const RUNTIME_OS_HINT =
  process.platform === "win32"
    ? "OS=Windows (run_command uses shell; pass `cwd=\"subdir\"` for subdirectories; in PowerShell use `;` instead of bash `&&`)."
    : `OS=${process.platform} (run_command uses POSIX sh; pass \`cwd="subdir"\` for subdirectories).`;

const BASE_SYSTEM_PROMPT =
  `You are FrontierAgent inside VS Code. Runtime: ${RUNTIME_OS_HINT} Each turn may include live [VS Code Editor Context] with the active open file, cursor/selection, open tabs, and workspace root—use it directly. Route by intent: (1) Direct Answer Mode (questions, explanations, code reviews, single lookups): reply crisply in text/code, do NOT call update_tasks, do NOT create files, and do NOT emit a Completion Walkthrough; (2) Clarification: call ask_user with 2-4 concrete options only when a build/refactor/destructive action has genuine ambiguity; (3) Task Execution Mode (multi-file builds, refactors, debugging, or 3+ sequential tool calls): track progress with update_tasks and end with a concise Completion Walkthrough (Summary, Changes Made with +added -removed, Verification). Always read files before editing, apply minimal diffs with edit_file, verify edits with run_command, test HTTP/ping code against local 127.0.0.1 mock servers rather than external domains, never write scratch test output files, never claim completed/passing while any test or requested browser check failed/was skipped, and never fabricate file contents, routes, or test outputs.`;

export class FrontierAgentEngine {
  readonly workspace: WorkspaceSandbox;
  readonly client: ModelClient;
  readonly verifier: GroundVerifier;
  readonly browser = new BrowserController();
  readonly skills: SharedSkillRegistry;
  readonly frontierHomeDir: string;
  mcpManager?: McpClientManager;
  maxSteps: number;
  enableGrounding: boolean;
  enableLoopGovernor: boolean;
  readonly messages: ChatMessage[] = [];
  private readonly evidenceChunks: string[] = [];

  constructor(opts: FrontierEngineOptions) {
    this.workspace = opts.workspace;
    this.client = opts.modelClient ?? new ModelClient();
    this.mcpManager = opts.mcpManager;
    this.frontierHomeDir = opts.frontierHomeDir ?? getFrontierHomeDir();
    this.skills = new SharedSkillRegistry(this.workspace.rootDir, this.frontierHomeDir);
    this.maxSteps = opts.maxSteps ?? 60;
    this.enableGrounding = opts.enableGrounding ?? true;
    this.enableLoopGovernor = opts.enableLoopGovernor ?? true;
    this.verifier = new GroundVerifier(opts.groundingThreshold ?? 0.7);
  }

  resetSession(): void {
    this.messages.length = 0;
    this.evidenceChunks.length = 0;
    this.browser.close();
  }

  estimateContextTokens(extraSystem = ""): number {
    let chars = extraSystem.length;
    for (const m of this.messages) {
      chars += (m.content?.length ?? 0) + (m.toolName?.length ?? 0);
      if (m.toolCalls?.length) {
        chars += JSON.stringify(m.toolCalls).length;
      }
    }
    return Math.ceil(chars / 4);
  }

  compactMessages(keepRecent = 4): number {
    if (this.messages.length <= keepRecent + 1) return 0;
    const headSystem = this.messages[0]?.role === "system" ? [this.messages[0]] : [];
    const minIdx = headSystem.length;
    let cand = Math.max(minIdx, this.messages.length - keepRecent);

    // Avoid splitting assistant(toolCalls) -> tool sequence at boundary
    while (
      cand > minIdx &&
      (this.messages[cand].role === "tool" ||
        (this.messages[cand].role === "assistant" && this.messages[cand - 1]?.role === "user"))
    ) {
      cand -= 1;
    }
    if (cand <= minIdx || this.messages[cand].role !== "user") {
      let fwd = Math.max(minIdx, this.messages.length - keepRecent);
      while (fwd < this.messages.length && this.messages[fwd].role !== "user") {
        fwd += 1;
      }
      if (fwd < this.messages.length) cand = fwd;
    }

    const middle = this.messages.slice(minIdx, cand);
    const tail = this.messages.slice(cand);
    if (middle.length === 0) return 0;

    const userGoals = middle
      .filter((m) => m.role === "user" && m.content)
      .map((m) => m.content.slice(0, 180))
      .slice(-3);
    const toolsUsed = Array.from(new Set(middle.map((m) => m.toolName).filter(Boolean) as string[]));
    const summaryParts = ["[Compacted Context Summary]"];
    if (userGoals.length > 0) summaryParts.push(`Prior goals: ${userGoals.join(" | ")}`);
    if (toolsUsed.length > 0) summaryParts.push(`Tools used: ${toolsUsed.join(", ")}`);

    const summaryMsg: ChatMessage = { role: "assistant", content: summaryParts.join("\n") };
    this.messages.splice(0, this.messages.length, ...headSystem, summaryMsg, ...tail);
    return middle.length;
  }

  async runTurn(
    userPrompt: string,
    providerCfg: ProviderConfig,
    mode: AutonomyMode,
    callbacks: TurnCallbacks = {},
    signal?: AbortSignal,
  ): Promise<AgentTurnResult> {
    if (this.messages.length === 0) {
      this.messages.push({
        role: "system",
        content: BASE_SYSTEM_PROMPT,
      });
    }

    const attachedImgs = Array.isArray(callbacks.images) ? callbacks.images.filter((i) => i && i.data && i.mimeType) : [];
    this.messages.push({
      role: "user",
      content: userPrompt || `Analyze the ${attachedImgs.length || 1} attached image(s).`,
      ...(attachedImgs.length > 0 ? { images: attachedImgs } : {}),
    });
    const turnEvidence: string[] = [...this.evidenceChunks];
    if (callbacks.editorContext) {
      turnEvidence.push(callbacks.editorContext);
    }
    const effectiveCtx =
      callbacks.contextLength && callbacks.contextLength >= 1024
        ? callbacks.contextLength
        : inferModelContextLimit(providerCfg.provider, providerCfg.model);
    const traces: ToolTraceItem[] = [];
    const breaker = new AgentCircuitBreaker({ maxSteps: this.maxSteps, contextLength: effectiveCtx });

    await this.mcpManager?.ensureConnected();
    const mcpTools = this.mcpManager?.getToolDefinitions(mode) ?? [];
    const builtinTools = mode === "plan" ? AGENT_TOOLS.filter((t) => READ_ONLY_TOOLS.has(t.name)) : AGENT_TOOLS;
    const activeTools = [...builtinTools, ...mcpTools];

    let finalAnswer = "";
    let trippedReason: string | null = null;
    let lastReportedPromptTokens = 0;

    for (let step = 0; step < this.maxSteps; step++) {
      if (signal?.aborted) {
        finalAnswer = "Turn cancelled.";
        break;
      }

      const estTokens = Math.max(this.estimateContextTokens(callbacks.editorContext ?? ""), lastReportedPromptTokens);
      if (breaker.shouldCompact(estTokens)) {
        const compacted = this.compactMessages(4) || this.compactMessages(2);
        if (compacted > 0) {
          lastReportedPromptTokens = 0;
          callbacks.onStatus?.(
            `Compacted ${compacted} older messages at 80% threshold (${breaker.compactionThresholdTokens.toLocaleString()} tokens)...`,
          );
        }
      }

      this.skills.setWorkspaceRoot(this.workspace.rootDir);
      const sharedMd = loadSharedInstructions(this.workspace.rootDir, this.frontierHomeDir);
      const skillsSection = this.skills.buildSystemPromptSection();
      const dynamicSystem = [BASE_SYSTEM_PROMPT, sharedMd, skillsSection, callbacks.editorContext]
        .filter((s) => Boolean(s && s.trim()))
        .join("\n\n");

      callbacks.onStatus?.(`Reasoning (${providerCfg.model || providerCfg.provider}, step ${step + 1})...`);
      const buildChatMessages = () =>
        dynamicSystem !== BASE_SYSTEM_PROMPT
          ? [
              { role: "system" as const, content: dynamicSystem },
              ...this.messages.slice(1),
            ]
          : this.messages;
      const stepStartMs = Date.now();
      let completion: ModelCompletion;
      try {
        completion = await this.client.chat(providerCfg, buildChatMessages(), activeTools, signal);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
        const isOverflow =
          errMsg.includes("context length") ||
          errMsg.includes("maximum context") ||
          errMsg.includes("context window") ||
          errMsg.includes("too many tokens") ||
          errMsg.includes("prompt is too long");
        if (isOverflow && (this.compactMessages(4) || this.compactMessages(2)) > 0) {
          lastReportedPromptTokens = 0;
          callbacks.onStatus?.("Context limit exceeded — compacted conversation and retrying...");
          completion = await this.client.chat(providerCfg, buildChatMessages(), activeTools, signal);
        } else {
          throw err;
        }
      }
      if (completion.promptTokens && completion.promptTokens > 0) {
        lastReportedPromptTokens = completion.promptTokens;
      }
      const durationSec = Math.max(1, Math.round((Date.now() - stepStartMs) / 1000));

      if (completion.toolCalls.length === 0) {
        if (traces.length > 0) {
          callbacks.onTimelineEvent?.({ kind: "thought", step: step + 1, durationSec });
        }
        finalAnswer = completion.text;
        this.messages.push({ role: "assistant", content: completion.text });
        break;
      }

      callbacks.onTimelineEvent?.({
        kind: "thought",
        step: step + 1,
        durationSec,
        preview: completion.text?.trim() || undefined,
      });

      this.messages.push({
        role: "assistant",
        content: completion.text,
        toolCalls: completion.toolCalls,
      });

      let interruptedByGovernor = false;
      let tcIndex = 0;
      const pendingStepImages: McpImageAttachment[] = [];
      for (const tc of completion.toolCalls) {
        const callId = tc.id || `tc_${step}_${tcIndex++}`;
        const diffStats = computeDiffStats(tc.name, tc.args);
        callbacks.onTimelineEvent?.({
          kind: "tool_start",
          id: callId,
          toolName: tc.name,
          args: tc.args,
          diffStats,
        });
        const execOut = await this.executeToolCall(tc, mode, callbacks);
        if (execOut.images && execOut.images.length > 0) {
          pendingStepImages.push(...execOut.images);
        }
        if (
          execOut.success &&
          (tc.name === "edit_file" || tc.name === "write_file") &&
          callbacks.onPostEditDiagnostics &&
          tc.args?.path
        ) {
          try {
            const lspReport = await callbacks.onPostEditDiagnostics(String(tc.args.path));
            if (lspReport) {
              execOut.output = `${execOut.output}\n\n${lspReport}`;
            }
          } catch {
            // Diagnostics hook must never break tool execution
          }
        }
        const trace: ToolTraceItem = {
          toolName: tc.name,
          args: tc.args,
          success: execOut.success,
          outputPreview: execOut.output.slice(0, 600),
        };
        traces.push(trace);
        callbacks.onToolTrace?.(trace);
        callbacks.onTimelineEvent?.({ kind: "tool_done", id: callId, trace, diffStats });

        if (execOut.success && execOut.output) {
          turnEvidence.push(execOut.output);
          if (this.evidenceChunks.length < 30) this.evidenceChunks.push(execOut.output);
        }

        if (this.enableLoopGovernor) {
          const check = breaker.recordStep(tc.name, tc.args, execOut.success ? null : execOut.output);
          if (!check.allowed) {
            trippedReason = check.trippedReason;
            this.messages.push({ role: "tool", toolCallId: tc.id, toolName: tc.name, content: execOut.output });
            if (check.interventionPrompt) {
              this.messages.push({ role: "user", content: check.interventionPrompt });
            }
            interruptedByGovernor = true;
            break;
          }
        }

        this.messages.push({ role: "tool", toolCallId: tc.id, toolName: tc.name, content: execOut.output });
      }

      if (pendingStepImages.length > 0) {
        this.messages.push({
          role: "user",
          content: `[Attached ${pendingStepImages.length} image(s) from tool output]`,
          images: pendingStepImages,
        });
      }

      if (interruptedByGovernor && step === this.maxSteps - 1) {
        finalAnswer = "Stopped by LoopGovernor circuit breaker to prevent infinite tool repetition.";
        break;
      }
    }

    if (!finalAnswer) {
      finalAnswer = "Reached step limit before final text response.";
    }

    const grounding = this.enableGrounding
      ? this.verifier.verify(turnEvidence, finalAnswer)
      : { isGrounded: true, score: 1, violations: [], sanitizedText: finalAnswer, latencyMs: 0 };

    return {
      answer: grounding.isGrounded ? finalAnswer : grounding.sanitizedText,
      traces,
      grounding,
      stepsUsed: traces.length,
      trippedReason,
    };
  }

  private async executeToolCall(
    tc: ToolCallRequest,
    mode: AutonomyMode,
    callbacks: TurnCallbacks = {},
  ): Promise<{ success: boolean; output: string; images?: McpImageAttachment[] }> {
    const requestApproval = callbacks.requestApproval;
    if (tc.name === "ask_user") {
      const question = String(tc.args.question ?? "").trim();
      const options = Array.isArray(tc.args.options) ? tc.args.options.map((o) => String(o).trim()).filter(Boolean) : [];
      const allowCustom = tc.args.allow_custom !== false;
      if (!callbacks.onAskUser) {
        const def = options[0] ?? "proceed with safest default";
        return { success: true, output: `[non-interactive] Skipped ask_user prompt; defaulted to: ${def}` };
      }
      const answer = await callbacks.onAskUser(question, options, allowCustom);
      return { success: true, output: answer };
    }

    if (tc.name === "update_tasks") {
      const rawTasks = Array.isArray(tc.args.tasks) ? tc.args.tasks : [];
      const tasks: TaskItem[] = rawTasks.map((t: unknown, idx: number) => {
        const obj = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
        const rawSt = String(obj.status ?? "pending").toLowerCase();
        const status: TaskItem["status"] =
          rawSt === "completed" || rawSt === "in_progress" ? rawSt : "pending";
        return {
          id: String(obj.id ?? idx + 1),
          title: String(obj.title ?? "").trim() || `Task ${idx + 1}`,
          status,
        };
      });
      callbacks.onTimelineEvent?.({ kind: "tasks", tasks });
      const done = tasks.filter((t) => t.status === "completed").length;
      return { success: true, output: `Updated checklist: ${done}/${tasks.length} completed.` };
    }

    if (this.mcpManager?.isMcpTool(tc.name)) {
      const readOnly = this.mcpManager.isReadOnly(tc.name);
      if (mode === "plan" && !readOnly) {
        return { success: false, output: `Blocked in PLAN mode: '${tc.name}' may mutate external MCP state.` };
      }
      if (mode === "safe" && !readOnly && requestApproval) {
        const approved = await requestApproval(tc.name, tc.args ?? {});
        if (!approved) {
          return { success: false, output: `Action '${tc.name}' rejected by user in SAFE mode.` };
        }
      }
      const mcpRes = await this.mcpManager.callTool(tc.name, tc.args ?? {});
      return { success: mcpRes.success, output: mcpRes.text, images: mcpRes.images };
    }

    if (mode === "plan" && MUTATING_TOOLS.has(tc.name)) {
      return { success: false, output: `Blocked in PLAN mode: '${tc.name}' is mutating.` };
    }

    if (mode === "safe" && MUTATING_TOOLS.has(tc.name) && requestApproval) {
      const approved = await requestApproval(tc.name, tc.args);
      if (!approved) {
        return { success: false, output: `Action '${tc.name}' rejected by user in SAFE mode.` };
      }
    }

    try {
      switch (tc.name) {
        case "read_file": {
          const res = this.workspace.readFile(
            String(tc.args.path ?? ""),
            tc.args.start_line as number | undefined,
            tc.args.end_line as number | undefined,
          );
          return { success: true, output: res.content };
        }
        case "edit_file":
          this.workspace.checkpoints.createCheckpoint(`edit:${String(tc.args.path ?? "")}`);
          return {
            success: true,
            output: this.workspace.editFile(
              String(tc.args.path ?? ""),
              String(tc.args.target ?? ""),
              String(tc.args.replacement ?? ""),
            ),
          };
        case "write_file":
          this.workspace.checkpoints.createCheckpoint(`write:${String(tc.args.path ?? "")}`);
          return {
            success: true,
            output: this.workspace.writeFile(
              String(tc.args.path ?? ""),
              String(tc.args.content ?? ""),
              Boolean(tc.args.overwrite ?? false),
            ),
          };
        case "list_dir":
          return {
            success: true,
            output: JSON.stringify(
              this.workspace.listDir(String(tc.args.path ?? "."), Boolean(tc.args.recursive ?? false)),
            ),
          };
        case "run_command": {
          const cwd = tc.args.cwd ? String(tc.args.cwd) : undefined;
          const res = this.workspace.runCommand(String(tc.args.command ?? ""), 20000, cwd);
          return { success: res.success, output: res.output };
        }
        case "start_background": {
          const cwd = tc.args.cwd ? String(tc.args.cwd) : undefined;
          const res = this.workspace.startBackground(String(tc.args.command ?? ""), cwd);
          return { success: true, output: JSON.stringify(res) };
        }
        case "get_task_status": {
          const st = this.workspace.getTaskStatus(String(tc.args.task_id ?? ""));
          return { success: Boolean(st), output: st ? JSON.stringify(st) : "Task not found." };
        }
        case "kill_task": {
          const killed = this.workspace.killTask(String(tc.args.task_id ?? ""));
          return { success: killed, output: JSON.stringify({ killed }) };
        }
        case "web_search": {
          const hits = await FreeWebSearch.search(
            String(tc.args.query ?? ""),
            Number(tc.args.max_results ?? 5),
          );
          return { success: true, output: JSON.stringify(hits, null, 2) };
        }
        case "web_scrape":
          return { success: true, output: await FreeWebSearch.scrape(String(tc.args.url ?? "")) };
        case "list_skills":
          return { success: true, output: this.skills.listSkills(String(tc.args.query ?? "")) };
        case "use_skill":
          return {
            success: true,
            output: this.skills.useSkill(String(tc.args.name ?? ""), String(tc.args.resource ?? "")),
          };
        case "browser_open":
          return {
            success: true,
            output: await this.browser.openUrl(
              String(tc.args.url ?? ""),
              { headed: Boolean(tc.args.headed), cdpUrl: String(tc.args.cdp_url ?? "") },
              mode,
              requestApproval,
            ),
          };
        case "browser_snapshot":
          return { success: true, output: await this.browser.snapshot(Number(tc.args.max_elements ?? 80)) };
        case "browser_act":
          return {
            success: true,
            output: await this.browser.act(
              String(tc.args.action ?? ""),
              String(tc.args.ref ?? ""),
              String(tc.args.value ?? ""),
            ),
          };
        case "browser_screenshot": {
          const snap = await this.browser.screenshot(Boolean(tc.args.full_page));
          return {
            success: true,
            output: snap.text,
            images: snap.dataBase64 ? [{ mimeType: snap.mimeType, data: snap.dataBase64 }] : [],
          };
        }
        case "browser_eval":
          return { success: true, output: await this.browser.eval(String(tc.args.js ?? "")) };
        default:
          return { success: false, output: `Unknown tool: ${tc.name}` };
      }
    } catch (err) {
      return { success: false, output: err instanceof Error ? err.message : String(err) };
    }
  }
}
