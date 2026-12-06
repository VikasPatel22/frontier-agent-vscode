/** Core ReAct Agent Execution Loop uniting LoopCircuit, GroundAnchor, SearchHarnes, and FrontierHarness. */

import { AgentCircuitBreaker } from "./circuit.js";
import { GroundAuditResult, GroundVerifier } from "./grounding.js";
import {
  ChatMessage,
  inferModelContextLimit,
  ModelClient,
  ModelCompletion,
  ProviderConfig,
  ToolCallRequest,
  ToolDefinition,
} from "./providers.js";
import { FreeWebSearch } from "./search.js";
import { WorkspaceSandbox } from "./workspace.js";

export type AutonomyMode = "safe" | "auto" | "plan" | "yolo";

export const READ_ONLY_TOOLS = new Set(["read_file", "list_dir", "web_search", "web_scrape"]);
export const MUTATING_TOOLS = new Set(["write_file", "edit_file", "run_command"]);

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
    description: "Execute a shell command in the workspace root.",
    parameters: {
      type: "object",
      properties: { command: { type: "string" } },
      required: ["command"],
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
];

export interface DiffStats {
  added: number;
  removed: number;
}

export type TimelineEvent =
  | { kind: "thought"; step: number; durationSec: number; preview?: string }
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
  editorContext?: string;
  contextLength?: number;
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
  maxSteps?: number;
  groundingThreshold?: number;
  enableGrounding?: boolean;
  enableLoopGovernor?: boolean;
}

const BASE_SYSTEM_PROMPT =
  "You are FrontierAgent inside VS Code. Each turn may include live [VS Code Editor Context] with the active open file, cursor/selection, open tabs, and workspace root—use it directly to answer questions about the currently open file or code. Always read files before editing, apply minimal surgical diffs with `edit_file`, verify edits with `run_command`, and never invent file contents or numbers not observed in context or tools.";

export class FrontierAgentEngine {
  readonly workspace: WorkspaceSandbox;
  readonly client: ModelClient;
  readonly verifier: GroundVerifier;
  maxSteps: number;
  enableGrounding: boolean;
  enableLoopGovernor: boolean;
  readonly messages: ChatMessage[] = [];
  private readonly evidenceChunks: string[] = [];

  constructor(opts: FrontierEngineOptions) {
    this.workspace = opts.workspace;
    this.client = opts.modelClient ?? new ModelClient();
    this.maxSteps = opts.maxSteps ?? 25;
    this.enableGrounding = opts.enableGrounding ?? true;
    this.enableLoopGovernor = opts.enableLoopGovernor ?? true;
    this.verifier = new GroundVerifier(opts.groundingThreshold ?? 0.7);
  }

  resetSession(): void {
    this.messages.length = 0;
    this.evidenceChunks.length = 0;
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

    this.messages.push({ role: "user", content: userPrompt });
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

    const activeTools =
      mode === "plan" ? AGENT_TOOLS.filter((t) => READ_ONLY_TOOLS.has(t.name)) : AGENT_TOOLS;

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

      callbacks.onStatus?.(`Reasoning (${providerCfg.model || providerCfg.provider}, step ${step + 1})...`);
      const buildChatMessages = () =>
        callbacks.editorContext
          ? [
              { role: "system" as const, content: `${BASE_SYSTEM_PROMPT}\n\n${callbacks.editorContext}` },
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
        const execOut = await this.executeToolCall(tc, mode, callbacks.requestApproval);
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
    requestApproval?: (toolName: string, args: Record<string, unknown>) => Promise<boolean>,
  ): Promise<{ success: boolean; output: string }> {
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
          const res = this.workspace.runCommand(String(tc.args.command ?? ""));
          return { success: res.success, output: res.output };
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
        default:
          return { success: false, output: `Unknown tool: ${tc.name}` };
      }
    } catch (err) {
      return { success: false, output: err instanceof Error ? err.message : String(err) };
    }
  }
}
