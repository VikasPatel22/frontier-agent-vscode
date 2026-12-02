import crypto from "node:crypto";
import * as vscode from "vscode";
import { AutonomyMode, FrontierAgentEngine } from "../core/agentLoop.js";
import { DEFAULT_MODELS, ProviderName } from "../core/providers.js";
import { buildSidebarHtml } from "./sidebarHtml.js";

export class SidebarProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "frontierAgent.chatView";
  private view?: vscode.WebviewView;
  private abortController?: AbortController;
  private pendingApprovals = new Map<string, (approved: boolean) => void>();

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly engine: FrontierAgentEngine,
    private readonly onStateChanged: () => void,
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    const nonce = crypto.randomBytes(16).toString("hex");
    webviewView.webview.html = buildSidebarHtml(nonce);

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case "ready":
          this.pushState();
          break;
        case "runPrompt":
          await this.handlePrompt(String(msg.prompt ?? ""));
          break;
        case "cancelTurn":
          this.abortController?.abort();
          break;
        case "configureProvider":
          await vscode.commands.executeCommand("frontierAgent.configureProvider");
          this.pushState();
          break;
        case "cycleMode":
          await vscode.commands.executeCommand("frontierAgent.cycleMode");
          this.pushState();
          break;
        case "undoCheckpoint":
          await vscode.commands.executeCommand("frontierAgent.undoCheckpoint");
          break;
        case "newSession":
          this.engine.resetSession();
          break;
        case "attachSelection":
          this.attachActiveSelection();
          break;
        case "quickWebSearch":
          await vscode.commands.executeCommand("frontierAgent.webSearch");
          break;
        case "approvalResponse": {
          const resolve = this.pendingApprovals.get(String(msg.id));
          if (resolve) {
            this.pendingApprovals.delete(String(msg.id));
            resolve(Boolean(msg.approved));
          }
          break;
        }
      }
    });
  }

  pushState(): void {
    const cfg = vscode.workspace.getConfiguration("frontierAgent");
    const provider = cfg.get<ProviderName>("provider", "gemini");
    const model = cfg.get<string>("model") || DEFAULT_MODELS[provider];
    const mode = cfg.get<AutonomyMode>("mode", "safe");
    this.view?.webview.postMessage({ type: "state", provider, model, mode });
    this.onStateChanged();
  }

  postSystemResult(text: string): void {
    this.view?.webview.postMessage({ type: "turnComplete", answer: text });
  }

  private attachActiveSelection(): void {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showInformationMessage("Open a file in the editor first.");
      return;
    }
    const sel = editor.selection;
    const text = editor.document.getText(sel.isEmpty ? undefined : sel);
    const rel = vscode.workspace.asRelativePath(editor.document.uri);
    const snippet = `Context from \`${rel}\`:\n\`\`\`\n${text.slice(0, 4000)}\n\`\`\``;
    this.view?.webview.postMessage({ type: "insertText", text: snippet });
  }

  private async handlePrompt(prompt: string): Promise<void> {
    if (!prompt.trim()) return;
    this.abortController = new AbortController();

    const cfg = vscode.workspace.getConfiguration("frontierAgent");
    const provider = cfg.get<ProviderName>("provider", "gemini");
    const model = cfg.get<string>("model") || DEFAULT_MODELS[provider];
    const apiBase = cfg.get<string>("apiBase", "");
    const mode = cfg.get<AutonomyMode>("mode", "safe");

    this.engine.maxSteps = cfg.get<number>("maxSteps", 25);
    this.engine.enableGrounding = cfg.get<boolean>("enableGrounding", true);
    this.engine.enableLoopGovernor = cfg.get<boolean>("enableLoopGovernor", true);

    const apiKey = await this.context.secrets.get(`frontierAgent.apiKey.${provider}`);

    try {
      const result = await this.engine.runTurn(
        prompt,
        { provider, model, apiKey: apiKey ?? "", apiBase: apiBase || undefined },
        mode,
        {
          onStatus: (text) => this.view?.webview.postMessage({ type: "status", text }),
          onToolTrace: (trace) => this.view?.webview.postMessage({ type: "toolTrace", trace }),
          requestApproval: (toolName, args) =>
            new Promise<boolean>((resolve) => {
              const id = crypto.randomUUID().slice(0, 8);
              this.pendingApprovals.set(id, resolve);
              this.view?.webview.postMessage({ type: "approvalRequest", id, toolName, args });
            }),
        },
        this.abortController.signal,
      );

      this.view?.webview.postMessage({
        type: "turnComplete",
        answer: result.answer,
        grounding: result.grounding,
      });
    } catch (err) {
      this.view?.webview.postMessage({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
