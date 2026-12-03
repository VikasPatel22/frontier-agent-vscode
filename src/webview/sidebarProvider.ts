import crypto from "node:crypto";
import path from "node:path";
import * as vscode from "vscode";
import { AutonomyMode, FrontierAgentEngine } from "../core/agentLoop.js";
import { DEFAULT_MODELS, ModelClient, ProviderName } from "../core/providers.js";
import { buildSidebarHtml } from "./sidebarHtml.js";

const ALL_PROVIDERS: ProviderName[] = [
  "gemini",
  "anthropic",
  "openai",
  "openrouter",
  "deepseek",
  "groq",
  "ollama",
  "custom",
];

export class SidebarProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "frontierAgent.chatView";
  private view?: vscode.WebviewView;
  private ready = false;
  private pendingOpenSettings = false;
  private abortController?: AbortController;
  private pendingApprovals = new Map<string, (approved: boolean) => void>();
  private readonly modelClient = new ModelClient();

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly engine: FrontierAgentEngine,
    private readonly onStateChanged: () => void,
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    this.ready = false;
    webviewView.webview.options = { enableScripts: true };
    const nonce = crypto.randomBytes(16).toString("hex");
    webviewView.webview.html = buildSidebarHtml(nonce);

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case "ready":
          this.ready = true;
          this.pushState();
          await this.pushSettingsData();
          void this.pushModelsList();
          if (this.pendingOpenSettings) {
            this.pendingOpenSettings = false;
            this.openSettings();
          }
          break;
        case "listModels":
          await this.pushModelsList(msg as Record<string, unknown>);
          break;
        case "selectModel":
          await this.handleSelectModel(String(msg.model ?? ""));
          break;
        case "runPrompt":
          await this.handlePrompt(String(msg.prompt ?? ""));
          break;
        case "cancelTurn":
          this.abortController?.abort();
          break;
        case "requestSettings":
          await this.pushSettingsData();
          break;
        case "saveSettings":
          await this.handleSaveSettings(msg as Record<string, unknown>);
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
          this.view?.webview.postMessage({ type: "resetFeed" });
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

    webviewView.onDidDispose(() => {
      this.view = undefined;
      this.ready = false;
    });
  }

  openSettings(): void {
    if (this.view && this.ready) {
      this.view.show?.(true);
      void this.view.webview.postMessage({ type: "openSettingsPanel" });
    } else {
      this.pendingOpenSettings = true;
      this.view?.show?.(true);
    }
  }

  resetSessionView(): void {
    this.engine.resetSession();
    this.view?.webview.postMessage({ type: "resetFeed" });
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

  private async pushSettingsData(): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("frontierAgent");
    const provider = cfg.get<ProviderName>("provider", "gemini");
    const savedKeys: Record<string, boolean> = {};
    for (const p of ALL_PROVIDERS) {
      const val = await this.context.secrets.get(`frontierAgent.apiKey.${p}`);
      savedKeys[p] = Boolean(val && val.trim().length > 0);
    }

    this.view?.webview.postMessage({
      type: "settingsData",
      provider,
      model: cfg.get<string>("model") || DEFAULT_MODELS[provider],
      apiBase: cfg.get<string>("apiBase", ""),
      mode: cfg.get<AutonomyMode>("mode", "safe"),
      maxSteps: cfg.get<number>("maxSteps", 25),
      enableGrounding: cfg.get<boolean>("enableGrounding", true),
      enableLoopGovernor: cfg.get<boolean>("enableLoopGovernor", true),
      savedKeys,
    });
  }

  private async handleSaveSettings(msg: Record<string, unknown>): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("frontierAgent");
    const provider = String(msg.provider ?? "gemini") as ProviderName;
    const model = String(msg.model ?? "") || DEFAULT_MODELS[provider];
    const apiBase = String(msg.apiBase ?? "");
    const mode = String(msg.mode ?? "safe") as AutonomyMode;
    const maxSteps = Number(msg.maxSteps ?? 25);
    const enableGrounding = Boolean(msg.enableGrounding ?? true);
    const enableLoopGovernor = Boolean(msg.enableLoopGovernor ?? true);
    const apiKey = String(msg.apiKey ?? "").trim();

    await cfg.update("provider", provider, vscode.ConfigurationTarget.Global);
    await cfg.update("model", model, vscode.ConfigurationTarget.Global);
    await cfg.update("apiBase", apiBase, vscode.ConfigurationTarget.Global);
    await cfg.update("mode", mode, vscode.ConfigurationTarget.Global);
    await cfg.update("maxSteps", maxSteps, vscode.ConfigurationTarget.Global);
    await cfg.update("enableGrounding", enableGrounding, vscode.ConfigurationTarget.Global);
    await cfg.update("enableLoopGovernor", enableLoopGovernor, vscode.ConfigurationTarget.Global);

    if (apiKey) {
      await this.context.secrets.store(`frontierAgent.apiKey.${provider}`, apiKey);
    }

    this.pushState();
    await this.pushSettingsData();
    void this.pushModelsList();
    vscode.window.showInformationMessage(`FrontierAgent saved: ${provider} · ${model} (${mode.toUpperCase()})`);
  }

  private async handleSelectModel(model: string): Promise<void> {
    const trimmed = model.trim();
    if (!trimmed) return;
    const cfg = vscode.workspace.getConfiguration("frontierAgent");
    await cfg.update("model", trimmed, vscode.ConfigurationTarget.Global);
    this.pushState();
    await this.pushSettingsData();
  }

  private async pushModelsList(override?: Record<string, unknown>): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("frontierAgent");
    const provider = String(override?.provider ?? cfg.get<ProviderName>("provider", "gemini")) as ProviderName;
    const currentModel = cfg.get<string>("model") || DEFAULT_MODELS[provider];
    const apiBase = String(override?.apiBase ?? cfg.get<string>("apiBase", "")).trim();
    const overrideKey = String(override?.apiKey ?? "").trim();
    const storedKey = await this.context.secrets.get(`frontierAgent.apiKey.${provider}`);
    const apiKey = overrideKey || storedKey || "";

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 10000);
    try {
      const models = await this.modelClient.listModels(
        { provider, model: currentModel, apiKey, apiBase: apiBase || undefined },
        ac.signal,
      );
      this.view?.webview.postMessage({
        type: "modelsList",
        provider,
        currentModel,
        models,
      });
    } catch (err) {
      this.view?.webview.postMessage({
        type: "modelsList",
        provider,
        currentModel,
        models: [],
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      clearTimeout(timer);
    }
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

  private buildEditorContext(): string {
    const folders = vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath) ?? [];
    const activeEditor = vscode.window.activeTextEditor ?? vscode.window.visibleTextEditors[0];

    const openFilePaths: string[] = [];
    const openTabLines: string[] = [];
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        const input = tab.input as { uri?: vscode.Uri } | undefined;
        const uri = input?.uri;
        if (uri && uri.scheme === "file") {
          openFilePaths.push(uri.fsPath);
          openTabLines.push(`- ${uri.fsPath}${tab.isActive ? " (active tab)" : ""}`);
        } else if (tab.label) {
          openTabLines.push(`- ${tab.label}${tab.isActive ? " (active tab)" : ""}`);
        }
      }
    }

    if (activeEditor && activeEditor.document.uri.scheme === "file") {
      const p = activeEditor.document.uri.fsPath;
      if (!openFilePaths.includes(p)) openFilePaths.push(p);
    }

    if (folders.length > 0) {
      this.engine.workspace.setRootDir(folders[0]);
    } else if (activeEditor && activeEditor.document.uri.scheme === "file") {
      this.engine.workspace.setRootDir(path.dirname(activeEditor.document.uri.fsPath));
    }
    this.engine.workspace.setAllowedExternalFiles(openFilePaths);

    const lines: string[] = [
      "[VS Code Editor Context]",
      `Workspace Folders: ${folders.length > 0 ? folders.join(", ") : "(none - single file mode)"}`,
      `Tool Workspace Root: ${this.engine.workspace.rootDir}`,
    ];

    if (activeEditor) {
      const doc = activeEditor.document;
      const filePath = doc.uri.scheme === "file" ? doc.uri.fsPath : doc.fileName;
      const cursorLine = activeEditor.selection.active.line + 1;
      const cursorCol = activeEditor.selection.active.character + 1;
      lines.push(
        `Active Open File: ${filePath} (language: ${doc.languageId}, totalLines: ${doc.lineCount}, cursor: L${cursorLine}:C${cursorCol}, dirty: ${doc.isDirty})`,
      );
      if (!activeEditor.selection.isEmpty) {
        const sel = doc.getText(activeEditor.selection).slice(0, 3000);
        lines.push(`Active Selection:\n\`\`\`${doc.languageId}\n${sel}\n\`\`\``);
      }

      const maxLines = 180;
      const startLine = doc.lineCount <= maxLines ? 0 : Math.max(0, activeEditor.selection.active.line - 70);
      const endLine = Math.min(doc.lineCount - 1, startLine + maxLines - 1);
      const snippetRange = new vscode.Range(startLine, 0, endLine, doc.lineAt(endLine).text.length);
      const snippet = doc.getText(snippetRange).slice(0, 6000);
      lines.push(
        `Active File Content (lines ${startLine + 1}-${endLine + 1} of ${doc.lineCount}):\n\`\`\`${doc.languageId}\n${snippet}\n\`\`\``,
      );
    } else {
      const activeTab = vscode.window.tabGroups.activeTabGroup?.activeTab;
      lines.push(`Active Open File: ${activeTab ? activeTab.label : "(none)"}`);
    }

    if (openTabLines.length > 0) {
      lines.push(`Open Tabs:\n${openTabLines.slice(0, 20).join("\n")}`);
    }

    return lines.join("\n");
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
    const editorContext = this.buildEditorContext();

    try {
      const result = await this.engine.runTurn(
        prompt,
        { provider, model, apiKey: apiKey ?? "", apiBase: apiBase || undefined },
        mode,
        {
          editorContext,
          onStatus: (text) => this.view?.webview.postMessage({ type: "status", text }),
          onToolTrace: (trace) => this.view?.webview.postMessage({ type: "toolTrace", trace }),
          onTimelineEvent: (event) => this.view?.webview.postMessage({ type: "timeline", event }),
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
