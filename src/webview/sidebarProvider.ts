import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { AutonomyMode, FrontierAgentEngine } from "../core/agentLoop.js";
import {
  getGlobalMcpPath,
  McpClientManager,
  removeMcpServerConfig,
  saveMcpServerConfig,
  setMcpServerDisabled,
} from "../core/mcp.js";
import { ChatImage, DEFAULT_MODELS, inferModelContextLimit, ModelClient, ProviderName } from "../core/providers.js";
import { CliConfigFallback, readCliConfigFallback } from "../core/sharedFrontier.js";
import { buildSidebarHtml } from "./sidebarHtml.js";

const GLOBAL_LIMITS_KEY = "frontierAgent.modelContextLimits";
const DISCOVERED_LIMITS_KEY = "frontierAgent.discoveredContextLimits";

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
  private pendingUserPrompts = new Map<string, (answer: string) => void>();
  private readonly modelClient = new ModelClient();
  private readonly mcp: McpClientManager;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly engine: FrontierAgentEngine,
    private readonly onStateChanged: () => void,
  ) {
    this.mcp = new McpClientManager(this.engine.workspace.rootDir);
    this.engine.mcpManager = this.mcp;
  }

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
        case "runPrompt": {
          const rawImages = Array.isArray(msg.images) ? msg.images : [];
          const images: ChatImage[] = rawImages
            .filter(
              (item: unknown): item is ChatImage =>
                Boolean(item) &&
                typeof (item as ChatImage).mimeType === "string" &&
                (item as ChatImage).mimeType.startsWith("image/") &&
                typeof (item as ChatImage).data === "string" &&
                (item as ChatImage).data.length > 0,
            )
            .slice(0, 12);
          await this.handlePrompt(String(msg.prompt ?? ""), images);
          break;
        }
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
        case "reloadMcpServers":
          await this.mcp.reload();
          await this.pushSettingsData();
          break;
        case "addMcpServer": {
          const name = String(msg.name ?? "").trim();
          const target = String(msg.target ?? "").trim();
          if (name && target) {
            const wsRoot = this.engine.workspace.rootDir;
            if (/^https?:\/\//i.test(target)) {
              saveMcpServerConfig({ name, url: target }, wsRoot);
            } else {
              const parts = target.split(/\s+/).filter(Boolean);
              const cmd = parts[0] ?? "";
              const args = parts.slice(1);
              saveMcpServerConfig({ name, command: cmd, args }, wsRoot);
            }
            await this.mcp.reload();
            await this.pushSettingsData();
          }
          break;
        }
        case "toggleMcpServer": {
          const name = String(msg.name ?? "").trim();
          if (name) {
            setMcpServerDisabled(name, Boolean(msg.disabled), this.engine.workspace.rootDir);
            await this.mcp.reload();
            await this.pushSettingsData();
          }
          break;
        }
        case "removeMcpServer": {
          const name = String(msg.name ?? "").trim();
          if (name) {
            removeMcpServerConfig(name, this.engine.workspace.rootDir);
            await this.mcp.reload();
            await this.pushSettingsData();
          }
          break;
        }
        case "openMcpConfig": {
          const cfgPath = getGlobalMcpPath();
          if (!fs.existsSync(cfgPath)) {
            fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
            fs.writeFileSync(cfgPath, JSON.stringify({ mcpServers: {} }, null, 2) + "\n", "utf8");
          }
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(cfgPath));
          await vscode.window.showTextDocument(doc);
          break;
        }
        case "openFile": {
          await this.openWorkspaceFile(String(msg.path ?? ""), true);
          break;
        }
        case "approvalResponse": {
          const resolve = this.pendingApprovals.get(String(msg.id));
          if (resolve) {
            this.pendingApprovals.delete(String(msg.id));
            resolve(Boolean(msg.approved));
          }
          break;
        }
        case "askUserResponse": {
          const resolve = this.pendingUserPrompts.get(String(msg.id));
          if (resolve) {
            this.pendingUserPrompts.delete(String(msg.id));
            resolve(String(msg.answer ?? ""));
          }
          break;
        }
      }
    });

    webviewView.onDidDispose(() => {
      this.view = undefined;
      this.ready = false;
      this.engine.browser.close();
      this.mcp.close();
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

  private resolveEffectiveSettings(): {
    provider: ProviderName;
    model: string;
    apiBase: string;
    mode: AutonomyMode;
    maxSteps: number;
    enableGrounding: boolean;
    enableLoopGovernor: boolean;
    cliFallback: CliConfigFallback;
  } {
    const cfg = vscode.workspace.getConfiguration("frontierAgent");
    const cliFallback = readCliConfigFallback();

    const inspectedProv = cfg.inspect<ProviderName>("provider");
    const hasExplicitProv = inspectedProv?.globalValue !== undefined || inspectedProv?.workspaceValue !== undefined;
    const provider = (hasExplicitProv
      ? cfg.get<ProviderName>("provider", "gemini")
      : ((cliFallback.provider as ProviderName | undefined) ?? cfg.get<ProviderName>("provider", "gemini"))) as ProviderName;

    const inspectedModel = cfg.inspect<string>("model");
    const hasExplicitModel = inspectedModel?.globalValue !== undefined || inspectedModel?.workspaceValue !== undefined;
    const provLow = String(provider).toLowerCase();
    const model =
      (hasExplicitModel ? cfg.get<string>("model") : undefined) ||
      cliFallback.providerModels[provLow] ||
      (provider === cliFallback.provider ? cliFallback.model : undefined) ||
      cfg.get<string>("model") ||
      DEFAULT_MODELS[provider];

    const explicitBase = cfg.get<string>("apiBase", "").trim();
    const apiBase = explicitBase || cliFallback.apiBases[provLow] || "";
    const mode = cfg.get<AutonomyMode>("mode", "safe");
    const inspectedSteps = cfg.inspect<number>("maxSteps");
    const hasExplicitSteps = inspectedSteps?.globalValue !== undefined || inspectedSteps?.workspaceValue !== undefined;
    const maxSteps = hasExplicitSteps
      ? cfg.get<number>("maxSteps", 60)
      : (cliFallback.maxSteps ?? cfg.get<number>("maxSteps", 60));

    return {
      provider,
      model,
      apiBase,
      mode,
      maxSteps,
      enableGrounding: cfg.get<boolean>("enableGrounding", true),
      enableLoopGovernor: cfg.get<boolean>("enableLoopGovernor", true),
      cliFallback,
    };
  }

  private async resolveApiKeyWithFallback(provider: ProviderName, cliFallback?: CliConfigFallback): Promise<string> {
    const stored = await this.context.secrets.get(`frontierAgent.apiKey.${provider}`);
    if (stored && stored.trim().length > 0) return stored.trim();
    const fb = cliFallback ?? readCliConfigFallback();
    return fb.apiKeys[String(provider).toLowerCase()] ?? "";
  }

  pushState(): void {
    const { provider, model, mode } = this.resolveEffectiveSettings();
    this.view?.webview.postMessage({ type: "state", provider, model, mode });
    this.onStateChanged();
  }

  postSystemResult(text: string): void {
    this.view?.webview.postMessage({ type: "turnComplete", answer: text });
  }

  private resolveModelContextLength(provider: ProviderName, model: string, cliFallback?: CliConfigFallback): number {
    const prov = String(provider).toLowerCase();
    const mod = String(model).trim();
    const userMap = this.context.globalState.get<Record<string, number>>(GLOBAL_LIMITS_KEY, {});
    const userVal = userMap[`${prov}:${mod}`] ?? userMap[mod];
    if (typeof userVal === "number" && userVal >= 1024) return userVal;

    const fb = cliFallback ?? readCliConfigFallback();
    const cliUserVal = fb.modelContextLimits[`${prov}:${mod}`] ?? fb.modelContextLimits[mod];
    if (typeof cliUserVal === "number" && cliUserVal >= 1024) return cliUserVal;

    const discMap = this.context.globalState.get<Record<string, number>>(DISCOVERED_LIMITS_KEY, {});
    const discVal = discMap[`${prov}:${mod}`] ?? discMap[mod] ?? fb.discoveredContextLimits[`${prov}:${mod}`] ?? fb.discoveredContextLimits[mod];
    if (typeof discVal === "number" && discVal >= 1024) return discVal;

    return inferModelContextLimit(prov, mod);
  }

  private async pushSettingsData(): Promise<void> {
    const eff = this.resolveEffectiveSettings();
    const { provider, model, apiBase, mode, maxSteps, enableGrounding, enableLoopGovernor, cliFallback } = eff;
    const savedKeys: Record<string, boolean> = {};
    for (const p of ALL_PROVIDERS) {
      const val = await this.resolveApiKeyWithFallback(p, cliFallback);
      savedKeys[p] = Boolean(val && val.trim().length > 0);
    }

    const savedContextLimits = {
      ...cliFallback.modelContextLimits,
      ...this.context.globalState.get<Record<string, number>>(GLOBAL_LIMITS_KEY, {}),
    };
    const discoveredContextLimits = {
      ...cliFallback.discoveredContextLimits,
      ...this.context.globalState.get<Record<string, number>>(DISCOVERED_LIMITS_KEY, {}),
    };
    const prov = String(provider).toLowerCase();
    const userOverride = savedContextLimits[`${prov}:${model}`] ?? savedContextLimits[model] ?? 0;

    this.view?.webview.postMessage({
      type: "settingsData",
      provider,
      model,
      apiBase,
      mode,
      maxSteps,
      enableGrounding,
      enableLoopGovernor,
      savedKeys,
      contextLength: this.resolveModelContextLength(provider, model, cliFallback),
      userContextOverride: userOverride,
      savedContextLimits,
      discoveredContextLimits,
      mcpServers: this.mcp.getStatusSummary(),
      mcpConfigPath: getGlobalMcpPath(),
    });
  }

  private async handleSaveSettings(msg: Record<string, unknown>): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("frontierAgent");
    const provider = String(msg.provider ?? "gemini") as ProviderName;
    const model = String(msg.model ?? "") || DEFAULT_MODELS[provider];
    const apiBase = String(msg.apiBase ?? "");
    const mode = String(msg.mode ?? "safe") as AutonomyMode;
    const maxSteps = Number(msg.maxSteps ?? 60);
    const enableGrounding = Boolean(msg.enableGrounding ?? true);
    const enableLoopGovernor = Boolean(msg.enableLoopGovernor ?? true);
    const apiKey = String(msg.apiKey ?? "").trim();
    const contextLength = Number(msg.contextLength ?? 0);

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

    const limitsMap = { ...this.context.globalState.get<Record<string, number>>(GLOBAL_LIMITS_KEY, {}) };
    const provKey = `${String(provider).toLowerCase()}:${model}`;
    if (Number.isFinite(contextLength) && contextLength >= 1024) {
      limitsMap[provKey] = Math.floor(contextLength);
      limitsMap[model] = Math.floor(contextLength);
    } else if (contextLength === 0) {
      delete limitsMap[provKey];
      delete limitsMap[model];
    }
    await this.context.globalState.update(GLOBAL_LIMITS_KEY, limitsMap);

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
    const eff = this.resolveEffectiveSettings();
    const provider = String(override?.provider ?? eff.provider) as ProviderName;
    const currentModel = eff.model;
    const apiBase = String(override?.apiBase ?? eff.apiBase).trim();
    const overrideKey = String(override?.apiKey ?? "").trim();
    const storedKey = await this.resolveApiKeyWithFallback(provider, eff.cliFallback);
    const apiKey = overrideKey || storedKey || "";

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 10000);
    try {
      const detailed = await this.modelClient.listModelsWithInfo(
        { provider, model: currentModel, apiKey, apiBase: apiBase || undefined },
        ac.signal,
      );
      const discMap = { ...this.context.globalState.get<Record<string, number>>(DISCOVERED_LIMITS_KEY, {}) };
      const modelContextMap: Record<string, number> = {};
      const provLow = String(provider).toLowerCase();
      for (const m of detailed) {
        if (m.contextLength && m.contextLength >= 1024) {
          discMap[`${provLow}:${m.id}`] = m.contextLength;
          discMap[m.id] = m.contextLength;
          modelContextMap[m.id] = m.contextLength;
        }
      }
      await this.context.globalState.update(DISCOVERED_LIMITS_KEY, discMap);

      this.view?.webview.postMessage({
        type: "modelsList",
        provider,
        currentModel,
        models: detailed.map((m) => m.id),
        modelContextMap,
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
    this.mcp.setWorkspaceRoot(this.engine.workspace.rootDir);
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
      const activeDiags = vscode.languages
        .getDiagnostics(doc.uri)
        .filter((d) => d.severity <= vscode.DiagnosticSeverity.Warning);
      if (activeDiags.length > 0) {
        const diagLines = activeDiags.slice(0, 20).map((d) => {
          const sev = d.severity === vscode.DiagnosticSeverity.Error ? "Error" : "Warning";
          return `L${d.range.start.line + 1}:${d.range.start.character + 1} [${sev}]: ${d.message}`;
        });
        lines.push(`[Active File LSP Diagnostics (${activeDiags.length})]\n${diagLines.join("\n")}`);
      }
    } else {
      const activeTab = vscode.window.tabGroups.activeTabGroup?.activeTab;
      lines.push(`Active Open File: ${activeTab ? activeTab.label : "(none)"}`);
    }

    if (openTabLines.length > 0) {
      lines.push(`Open Tabs:\n${openTabLines.slice(0, 20).join("\n")}`);
    }

    return lines.join("\n");
  }

  private async openWorkspaceFile(rawPath: string, focusEditor = true): Promise<void> {
    const trimmed = rawPath.trim();
    if (!trimmed) return;
    const lineMatch = /^(.*?)(?::(\d+)(?::(\d+))?)?$/.exec(trimmed);
    const filePart = (lineMatch?.[1] ?? trimmed).trim();
    const lineNum = lineMatch?.[2] ? Math.max(1, Number(lineMatch[2])) : undefined;

    let targetUri: vscode.Uri | undefined;
    try {
      const candidate = this.engine.workspace.resolveSafe(filePart);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        targetUri = vscode.Uri.file(candidate);
      }
    } catch {
      // Fall back to workspace search below
    }

    if (!targetUri) {
      const base = path.basename(filePart);
      if (base && !base.includes("*") && !base.includes("?")) {
        const matches = await vscode.workspace.findFiles(`**/${base}`, "**/node_modules/**", 3);
        if (matches.length > 0) {
          targetUri = matches[0];
        }
      }
    }

    if (!targetUri) return;
    const doc = await vscode.workspace.openTextDocument(targetUri);
    const editor = await vscode.window.showTextDocument(doc, {
      preview: false,
      preserveFocus: !focusEditor,
    });
    if (lineNum) {
      const lineIdx = Math.min(lineNum - 1, Math.max(0, doc.lineCount - 1));
      const pos = new vscode.Position(lineIdx, 0);
      editor.selection = new vscode.Selection(pos, pos);
      editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    }
  }

  private async getPostEditDiagnostics(rawPath: string): Promise<string> {
    const absPath = this.engine.workspace.resolveSafe(rawPath);
    const uri = vscode.Uri.file(absPath);
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: true });
    await new Promise((resolve) => setTimeout(resolve, 350));
    const diags = vscode.languages
      .getDiagnostics(uri)
      .filter((d) => d.severity <= vscode.DiagnosticSeverity.Warning);
    if (diags.length === 0) return "";
    const errCount = diags.filter((d) => d.severity === vscode.DiagnosticSeverity.Error).length;
    const warnCount = diags.length - errCount;
    const rel = path.relative(this.engine.workspace.rootDir, absPath) || path.basename(absPath);
    const formatted = diags.slice(0, 25).map((d) => {
      const sev = d.severity === vscode.DiagnosticSeverity.Error ? "Error" : "Warning";
      const code = d.code ? ` (${typeof d.code === "object" ? d.code.value : d.code})` : "";
      return `L${d.range.start.line + 1}:${d.range.start.character + 1} [${sev}]${code}: ${d.message}`;
    });
    return `[LSP Diagnostics for ${rel} (${errCount} errors, ${warnCount} warnings)]\n${formatted.join("\n")}`;
  }

  private async handlePrompt(prompt: string, images: ChatImage[] = []): Promise<void> {
    if (!prompt.trim() && images.length === 0) return;
    this.abortController = new AbortController();

    const eff = this.resolveEffectiveSettings();
    const { provider, model, apiBase, mode, maxSteps, enableGrounding, enableLoopGovernor, cliFallback } = eff;

    this.engine.maxSteps = maxSteps;
    this.engine.enableGrounding = enableGrounding;
    this.engine.enableLoopGovernor = enableLoopGovernor;

    const apiKey = await this.resolveApiKeyWithFallback(provider, cliFallback);
    const editorContext = this.buildEditorContext();
    const contextLength = this.resolveModelContextLength(provider, model, cliFallback);

    try {
      const result = await this.engine.runTurn(
        prompt,
        { provider, model, apiKey, apiBase: apiBase || undefined },
        mode,
        {
          editorContext,
          contextLength,
          images: images.length > 0 ? images : undefined,
          onPostEditDiagnostics: (filePath) => this.getPostEditDiagnostics(filePath),
          onAskUser: (question, options, allowCustom) =>
            new Promise<string>((resolve) => {
              const id = crypto.randomUUID().slice(0, 8);
              this.pendingUserPrompts.set(id, resolve);
              this.view?.webview.postMessage({ type: "askUserRequest", id, question, options, allowCustom });
            }),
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
