import * as vscode from "vscode";
import { AutonomyMode, FrontierAgentEngine } from "./core/agentLoop.js";
import { GroundVerifier } from "./core/grounding.js";
import { DEFAULT_MODELS, ProviderName } from "./core/providers.js";
import { FreeWebSearch } from "./core/search.js";
import { WorkspaceSandbox } from "./core/workspace.js";
import { SidebarProvider } from "./webview/sidebarProvider.js";

const MODES: AutonomyMode[] = ["safe", "auto", "plan", "yolo"];
const PROVIDERS: ProviderName[] = ["gemini", "anthropic", "openai", "openrouter", "deepseek", "groq", "ollama", "custom"];

export function activate(context: vscode.ExtensionContext): void {
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
  const sandbox = new WorkspaceSandbox(workspaceRoot);
  const engine = new FrontierAgentEngine({ workspace: sandbox });

  const statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusItem.command = "frontierAgent.cycleMode";

  const updateStatusBar = () => {
    const cfg = vscode.workspace.getConfiguration("frontierAgent");
    const provider = cfg.get<ProviderName>("provider", "gemini");
    const model = cfg.get<string>("model") || DEFAULT_MODELS[provider];
    const mode = cfg.get<AutonomyMode>("mode", "safe").toUpperCase();
    statusItem.text = `$(shield) FrontierAgent · ${mode} · ${model}`;
    statusItem.tooltip = "Click to cycle FrontierAgent autonomy mode (SAFE / AUTO / PLAN / YOLO)";
    statusItem.show();
  };

  const sidebar = new SidebarProvider(context, engine, updateStatusBar);
  context.subscriptions.push(
    statusItem,
    vscode.window.registerWebviewViewProvider(SidebarProvider.viewType, sidebar),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("frontierAgent.openChat", async () => {
      await vscode.commands.executeCommand("workbench.view.extension.frontierAgent");
    }),

    vscode.commands.registerCommand("frontierAgent.openSettings", async () => {
      await vscode.commands.executeCommand("workbench.view.extension.frontierAgent");
      sidebar.openSettings();
    }),

    vscode.commands.registerCommand("frontierAgent.cycleMode", async () => {
      const cfg = vscode.workspace.getConfiguration("frontierAgent");
      const current = cfg.get<AutonomyMode>("mode", "safe");
      const next = MODES[(MODES.indexOf(current) + 1) % MODES.length];
      await cfg.update("mode", next, vscode.ConfigurationTarget.Global);
      sidebar.pushState();
      vscode.window.showInformationMessage(`FrontierAgent mode switched to ${next.toUpperCase()}`);
    }),

    vscode.commands.registerCommand("frontierAgent.configureProvider", async () => {
      const cfg = vscode.workspace.getConfiguration("frontierAgent");
      const pickedProvider = await vscode.window.showQuickPick(PROVIDERS, {
        title: "Select FrontierAgent Model Provider",
      });
      if (!pickedProvider) return;
      const prov = pickedProvider as ProviderName;

      const defaultModel = DEFAULT_MODELS[prov];
      const model = await vscode.window.showInputBox({
        title: `Model for ${prov}`,
        value: defaultModel,
        prompt: "Enter model ID",
      });
      if (model === undefined) return;

      if (prov === "custom" || prov === "ollama") {
        const base = await vscode.window.showInputBox({
          title: `Base URL for ${prov}`,
          value: prov === "ollama" ? "http://localhost:11434" : "http://localhost:8000/v1",
        });
        if (base !== undefined) {
          await cfg.update("apiBase", base, vscode.ConfigurationTarget.Global);
        }
      }

      if (prov !== "ollama") {
        const apiKey = await vscode.window.showInputBox({
          title: `API Key for ${prov} (stored encrypted in VS Code SecretStorage)`,
          password: true,
          prompt: "Leave blank to keep existing key",
        });
        if (apiKey && apiKey.trim()) {
          await context.secrets.store(`frontierAgent.apiKey.${prov}`, apiKey.trim());
        }
      }

      await cfg.update("provider", prov, vscode.ConfigurationTarget.Global);
      await cfg.update("model", model || defaultModel, vscode.ConfigurationTarget.Global);
      sidebar.pushState();
      vscode.window.showInformationMessage(`Configured FrontierAgent: ${prov} (${model || defaultModel})`);
    }),

    vscode.commands.registerCommand("frontierAgent.undoCheckpoint", async () => {
      const res = sandbox.checkpoints.undoLast();
      if (res.success) {
        vscode.window.showInformationMessage(
          `Reverted checkpoint ${res.checkpointId}: ${res.restored.length} restored, ${res.deleted.length} removed.`,
        );
      } else {
        vscode.window.showWarningMessage(res.error ?? "No checkpoint to undo.");
      }
    }),

    vscode.commands.registerCommand("frontierAgent.webSearch", async () => {
      const query = await vscode.window.showInputBox({
        title: "FrontierAgent Free Web Search (SearchHarnes)",
        prompt: "Enter search query (zero API keys required)",
      });
      if (!query) return;
      const hits = await FreeWebSearch.search(query, 5);
      if (hits.length === 0) {
        vscode.window.showWarningMessage("No search results found.");
        return;
      }
      const md = hits
        .map((h, i) => `${i + 1}. **[${h.title}](${h.url})** (${h.engine})\n   ${h.snippet}`)
        .join("\n\n");
      await vscode.commands.executeCommand("workbench.view.extension.frontierAgent");
      sidebar.postSystemResult(`Web Search Results for "${query}":\n\n${md}`);
    }),

    vscode.commands.registerCommand("frontierAgent.verifySelection", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.selection.isEmpty) {
        vscode.window.showInformationMessage("Highlight candidate text in the editor first.");
        return;
      }
      const candidate = editor.document.getText(editor.selection);
      const sourceText = editor.document.getText().replace(candidate, "");
      const audit = new GroundVerifier(0.7).verify([sourceText], candidate);
      if (audit.isGrounded) {
        vscode.window.showInformationMessage(
          `GroundAnchor PASS (${Math.round(audit.score * 100)}%, ${audit.latencyMs.toFixed(1)}ms)`,
        );
      } else {
        vscode.window.showWarningMessage(
          `GroundAnchor flagged ${audit.violations.length} potential issue(s): ${audit.violations[0] ?? ""}`,
        );
      }
    }),

    vscode.commands.registerCommand("frontierAgent.newSession", () => {
      sidebar.resetSessionView();
    }),
  );

  updateStatusBar();
}

export function deactivate(): void {
  // clean shutdown
}
