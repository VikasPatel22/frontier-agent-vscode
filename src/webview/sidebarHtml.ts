/** Minimal, strict-CSP VS Code Webview UI inspired by clean pill-composer UX + inline Settings drawer. */

export function buildSidebarHtml(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>FrontierAgent</title>
<style>
  :root {
    --accent: #7c3aed;
    --accent-soft: rgba(124, 58, 237, 0.16);
    --peach: #e88d63;
    --ok: #10b981;
    --warn: #f59e0b;
    --err: #ef4444;
    --surface: var(--vscode-editorWidget-background, rgba(255,255,255,0.04));
    --border: var(--vscode-panel-border, rgba(255,255,255,0.12));
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    height: 100%;
    background: var(--vscode-sideBar-background);
    color: var(--vscode-foreground);
    font-family: var(--vscode-font-family);
    font-size: 12.5px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /* Scrollable chat canvas */
  .feed {
    flex: 1;
    overflow-y: auto;
    padding: 12px 10px 6px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .empty-state {
    margin: auto 0;
    text-align: center;
    padding: 20px 12px;
    opacity: 0.72;
  }
  .empty-title {
    font-size: 15px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--vscode-foreground);
    margin-bottom: 4px;
  }
  .empty-sub {
    font-size: 11px;
    opacity: 0.7;
  }

  .msg {
    padding: 9px 11px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background: var(--surface);
    line-height: 1.48;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .msg.user {
    align-self: flex-end;
    max-width: 92%;
    background: rgba(124, 58, 237, 0.13);
    border-color: rgba(124, 58, 237, 0.35);
  }
  .msg.assistant {
    background: var(--vscode-editor-background);
  }
  .msg-role {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.04em;
    opacity: 0.65;
    margin-bottom: 4px;
    text-transform: uppercase;
  }

  .audit-badge {
    font-size: 10px;
    padding: 2px 7px;
    border-radius: 999px;
    display: inline-block;
    margin-top: 7px;
    font-family: var(--vscode-editor-font-family, monospace);
  }
  .audit-ok { background: rgba(16,185,129,0.14); color: var(--ok); }
  .audit-bad { background: rgba(239,68,68,0.16); color: var(--err); }

  .trace-list { margin-top: 7px; display: flex; flex-direction: column; gap: 4px; }
  details.trace {
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 4px 7px;
    background: var(--vscode-sideBar-background);
    font-size: 11px;
  }
  details.trace summary {
    cursor: pointer;
    font-family: var(--vscode-editor-font-family, monospace);
  }
  details.trace pre {
    margin: 5px 0 0;
    white-space: pre-wrap;
    opacity: 0.85;
    font-size: 11px;
    max-height: 180px;
    overflow-y: auto;
  }

  /* Inline Safe-Mode approval prompt */
  .approval {
    margin: 0 10px 6px;
    padding: 9px 10px;
    border: 1px solid var(--warn);
    border-radius: 9px;
    background: rgba(245,158,11,0.09);
  }
  .approval-actions { display: flex; gap: 6px; margin-top: 7px; }
  .btn-primary {
    background: var(--accent);
    color: #fff;
    border: none;
    border-radius: 6px;
    padding: 5px 11px;
    font-size: 11.5px;
    cursor: pointer;
    font-weight: 500;
  }
  .btn-secondary {
    background: transparent;
    color: var(--vscode-foreground);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 5px 11px;
    font-size: 11.5px;
    cursor: pointer;
  }

  .statusline {
    padding: 2px 12px;
    font-size: 10.5px;
    opacity: 0.72;
    font-family: var(--vscode-editor-font-family, monospace);
    min-height: 16px;
  }

  /* Sleek 2-row composer matching reference pill-container + floating menus */
  .composer-wrap {
    padding: 6px 10px 10px;
    position: relative;
  }

  .plus-menu,
  .model-menu {
    position: absolute;
    bottom: calc(100% + 2px);
    left: 10px;
    background: var(--vscode-menu-background, var(--vscode-editor-background));
    border: 1px solid var(--border);
    border-radius: 12px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.42);
    padding: 6px;
    display: none;
    flex-direction: column;
    gap: 3px;
    z-index: 25;
  }
  .plus-menu {
    min-width: 205px;
  }
  .model-menu {
    right: 10px;
    max-height: 270px;
  }
  .plus-menu.open,
  .model-menu.open { display: flex; }

  .model-menu-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 3px 5px 5px;
    border-bottom: 1px solid var(--border);
    font-size: 10.5px;
    font-weight: 600;
    opacity: 0.85;
  }
  .model-menu-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .mini-icon-btn {
    background: transparent;
    border: 1px solid transparent;
    color: var(--vscode-foreground);
    border-radius: 5px;
    padding: 2px 6px;
    font-size: 11px;
    cursor: pointer;
    opacity: 0.78;
  }
  .mini-icon-btn:hover {
    opacity: 1;
    background: rgba(255, 255, 255, 0.08);
  }
  .model-filter {
    width: 100%;
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, var(--border));
    border-radius: 7px;
    padding: 4px 8px;
    font-size: 11.5px;
    font-family: inherit;
    outline: none;
    margin: 3px 0;
  }
  .model-filter:focus {
    border-color: var(--vscode-focusBorder, var(--accent));
  }
  .model-list {
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 185px;
  }
  .model-opt {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    background: transparent;
    border: none;
    color: var(--vscode-foreground);
    text-align: left;
    padding: 6px 8px;
    border-radius: 7px;
    font-size: 11.5px;
    cursor: pointer;
    font-family: var(--vscode-editor-font-family, inherit);
  }
  .model-opt:hover {
    background: var(--vscode-list-hoverBackground, rgba(255,255,255,0.08));
  }
  .model-opt.active {
    background: var(--accent-soft);
    color: #fff;
  }
  .model-opt-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .model-empty {
    padding: 8px 6px;
    font-size: 11px;
    opacity: 0.78;
    line-height: 1.4;
  }

  .menu-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: transparent;
    border: none;
    color: var(--vscode-foreground);
    text-align: left;
    padding: 6px 9px;
    border-radius: 6px;
    font-size: 11.5px;
    cursor: pointer;
  }
  .menu-item:hover {
    background: var(--vscode-list-hoverBackground, rgba(255,255,255,0.08));
  }
  .menu-item span.hint { opacity: 0.55; font-size: 10.5px; }

  .composer-box {
    display: flex;
    flex-direction: column;
    gap: 9px;
    background: var(--vscode-input-background);
    border: 1px solid var(--vscode-input-border, rgba(255, 255, 255, 0.15));
    border-radius: 20px;
    padding: 11px 11px 9px 12px;
    transition: border-color 0.15s ease;
  }
  .composer-box:focus-within {
    border-color: var(--vscode-focusBorder, var(--accent));
  }

  textarea#promptInput {
    width: 100%;
    min-width: 0;
    height: 24px;
    min-height: 24px;
    max-height: 120px;
    resize: none;
    border: none;
    background: transparent;
    color: var(--vscode-input-foreground);
    font-family: inherit;
    font-size: 13px;
    line-height: 20px;
    padding: 2px 4px;
    outline: none;
    overflow-y: hidden;
  }

  .composer-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .composer-left {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    flex: 1;
  }

  .icon-circle {
    width: 30px;
    height: 30px;
    flex: 0 0 30px;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.08);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    font-size: 16px;
    line-height: 1;
    transition: background 0.15s ease, transform 0.1s ease;
  }
  .icon-circle:active { transform: scale(0.95); }

  .btn-plus {
    background: rgba(255, 255, 255, 0.08);
    color: var(--vscode-foreground);
  }
  .btn-plus:hover { background: rgba(255, 255, 255, 0.15); }

  .model-pill {
    height: 30px;
    max-width: 100%;
    min-width: 0;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    background: rgba(255, 255, 255, 0.08);
    color: var(--vscode-foreground);
    padding: 0 11px;
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition: background 0.15s ease;
  }
  .model-pill:hover {
    background: rgba(255, 255, 255, 0.14);
  }
  .model-chip-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .model-pill .caret {
    font-size: 10px;
    opacity: 0.72;
    flex-shrink: 0;
  }

  .btn-send-pill {
    height: 32px;
    flex: 0 0 auto;
    border-radius: 999px;
    border: none;
    padding: 0 14px;
    background: #8b5cf6;
    color: #ffffff;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    box-shadow: 0 2px 14px rgba(139, 92, 246, 0.42);
    transition: opacity 0.15s ease, transform 0.1s ease;
  }
  .btn-send-pill:hover { opacity: 0.92; }
  .btn-send-pill:active { transform: scale(0.96); }

  .btn-stop-pill {
    height: 32px;
    flex: 0 0 auto;
    border-radius: 999px;
    border: none;
    padding: 0 13px;
    background: var(--err);
    color: #ffffff;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    display: none;
    align-items: center;
    gap: 5px;
  }

  /* Settings Overlay Panel */
  .settings-overlay {
    position: fixed;
    inset: 0;
    background: var(--vscode-sideBar-background);
    z-index: 50;
    display: none;
    flex-direction: column;
  }
  .settings-overlay.open { display: flex; }

  .settings-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 12px;
    border-bottom: 1px solid var(--border);
    font-weight: 600;
    font-size: 12.5px;
  }
  .settings-body {
    flex: 1;
    overflow-y: auto;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 11px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .field label {
    font-size: 11px;
    font-weight: 600;
    opacity: 0.85;
    display: flex;
    justify-content: space-between;
  }
  .field label span.key-status {
    font-weight: 500;
    color: var(--ok);
    font-size: 10px;
  }
  .field input,
  .field select {
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, var(--border));
    border-radius: 6px;
    padding: 6px 8px;
    font-family: inherit;
    font-size: 12px;
    outline: none;
  }
  .field input:focus,
  .field select:focus {
    border-color: var(--vscode-focusBorder, var(--accent));
  }
  .check-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 0;
    border-top: 1px solid var(--border);
    font-size: 11.5px;
  }
  .settings-foot {
    padding: 10px 12px;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
</head>
<body>
  <div class="feed" id="feed">
    <div class="empty-state" id="emptyState">
      <div class="empty-title">What are we building today?</div>
      <div class="empty-sub">Press Enter to send · Shift+Enter for new line</div>
    </div>
  </div>

  <div id="approvalHost"></div>
  <div class="statusline" id="statusline"></div>

  <div class="composer-wrap">
    <div class="plus-menu" id="plusMenu">
      <button class="menu-item" id="actSelection"><span>Attach editor selection</span><span class="hint">@sel</span></button>
      <button class="menu-item" id="actSearch"><span>Free web search</span><span class="hint">web</span></button>
      <button class="menu-item" id="actMode"><span>Cycle autonomy mode</span><span class="hint" id="modeHint">SAFE</span></button>
      <button class="menu-item" id="actUndo"><span>Undo last checkpoint</span><span class="hint">revert</span></button>
      <button class="menu-item" id="actSettings"><span>Provider, API Key & Settings</span><span class="hint">⚙</span></button>
      <button class="menu-item" id="actNew"><span>New session</span><span class="hint">clear</span></button>
    </div>

    <div class="model-menu" id="modelMenu">
      <div class="model-menu-head">
        <span id="modelMenuProvider">Models</span>
        <div class="model-menu-actions">
          <button class="mini-icon-btn" id="btnRefreshModels" title="Refresh models from endpoint">↻</button>
          <button class="mini-icon-btn" id="btnModelMenuSettings" title="Configure Provider & API Key">⚙</button>
        </div>
      </div>
      <input class="model-filter" id="modelFilterInput" type="text" placeholder="Filter models..." />
      <div class="model-list" id="modelList">
        <div class="model-empty">Loading models from endpoint...</div>
      </div>
    </div>

    <div class="composer-box">
      <textarea id="promptInput" rows="1" placeholder="Ask anything..."></textarea>
      <div class="composer-toolbar">
        <div class="composer-left">
          <button class="icon-circle btn-plus" id="btnPlus" title="Actions & Settings">+</button>
          <button class="model-pill" id="btnModelQuick" title="Switch model from endpoint">
            <span class="model-chip-label" id="modelChipLabel">gemini-2.5</span>
            <span class="caret">▾</span>
          </button>
        </div>
        <button class="btn-send-pill" id="btnSend" title="Send (Enter)">↑ Send</button>
        <button class="btn-stop-pill" id="btnStop" title="Stop turn">■ Stop</button>
      </div>
    </div>
  </div>

  <!-- Built-in Settings Drawer -->
  <div class="settings-overlay" id="settingsPanel">
    <div class="settings-head">
      <span>Agent Configuration</span>
      <button class="btn-secondary" id="btnCloseSettings" style="padding:3px 8px;font-size:11px;">Close</button>
    </div>
    <div class="settings-body">
      <div class="field">
        <label for="cfgProvider">Provider</label>
        <select id="cfgProvider">
          <option value="gemini">Google Gemini</option>
          <option value="anthropic">Anthropic Claude</option>
          <option value="openai">OpenAI</option>
          <option value="openrouter">OpenRouter</option>
          <option value="deepseek">DeepSeek</option>
          <option value="groq">Groq</option>
          <option value="ollama">Local Ollama</option>
          <option value="custom">Custom OpenAI-Compatible</option>
        </select>
      </div>

      <div class="field">
        <label for="cfgModel">
          <span>Model ID</span>
          <button type="button" class="mini-icon-btn" id="btnFetchSettingsModels" title="Fetch models from configured endpoint">Fetch models ↻</button>
        </label>
        <input id="cfgModel" type="text" placeholder="gemini-2.5-flash" />
        <select id="cfgModelSelect" style="display:none;margin-top:4px;"></select>
      </div>

      <div class="field">
        <label for="cfgApiKey">
          <span>API Key (VS Code SecretStorage)</span>
          <span class="key-status" id="keyStatus"></span>
        </label>
        <input id="cfgApiKey" type="password" placeholder="Paste API key (blank keeps saved key)" />
      </div>

      <div class="field">
        <label for="cfgApiBase">Custom Base URL / Ollama Host (optional)</label>
        <input id="cfgApiBase" type="text" placeholder="http://localhost:11434 or custom /v1 URL" />
      </div>

      <div class="field">
        <label for="cfgMode">Autonomy Mode</label>
        <select id="cfgMode">
          <option value="safe">Safe (prompt before edits & commands)</option>
          <option value="auto">Auto (autonomous with checkpoints)</option>
          <option value="plan">Plan (read-only exploration)</option>
          <option value="yolo">Yolo (unrestricted autonomous)</option>
        </select>
      </div>

      <div class="field">
        <label for="cfgMaxSteps">Max Steps Per Turn</label>
        <input id="cfgMaxSteps" type="number" min="1" max="100" value="25" />
      </div>

      <div class="check-row">
        <label for="cfgGrounding">GroundAnchor Verification Audit</label>
        <input id="cfgGrounding" type="checkbox" checked />
      </div>
      <div class="check-row">
        <label for="cfgGovernor">LoopGovernor Anti-Thrash Breaker</label>
        <input id="cfgGovernor" type="checkbox" checked />
      </div>
    </div>
    <div class="settings-foot">
      <button class="btn-secondary" id="btnCancelSettings">Cancel</button>
      <button class="btn-primary" id="btnSaveSettings">Save Configuration</button>
    </div>
  </div>

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const feed = document.getElementById("feed");
  const promptInput = document.getElementById("promptInput");
  const statusline = document.getElementById("statusline");
  const approvalHost = document.getElementById("approvalHost");
  const plusMenu = document.getElementById("plusMenu");
  const modelMenu = document.getElementById("modelMenu");
  const modelList = document.getElementById("modelList");
  const modelFilterInput = document.getElementById("modelFilterInput");
  const modelMenuProvider = document.getElementById("modelMenuProvider");
  const modelChipLabel = document.getElementById("modelChipLabel");
  const modeHint = document.getElementById("modeHint");
  const btnPlus = document.getElementById("btnPlus");
  const btnModelQuick = document.getElementById("btnModelQuick");
  const btnSend = document.getElementById("btnSend");
  const btnStop = document.getElementById("btnStop");
  const settingsPanel = document.getElementById("settingsPanel");

  const cfgProvider = document.getElementById("cfgProvider");
  const cfgModel = document.getElementById("cfgModel");
  const cfgModelSelect = document.getElementById("cfgModelSelect");
  const cfgApiKey = document.getElementById("cfgApiKey");
  const cfgApiBase = document.getElementById("cfgApiBase");
  const cfgMode = document.getElementById("cfgMode");
  const cfgMaxSteps = document.getElementById("cfgMaxSteps");
  const cfgGrounding = document.getElementById("cfgGrounding");
  const cfgGovernor = document.getElementById("cfgGovernor");
  const keyStatus = document.getElementById("keyStatus");

  const DEFAULT_MODELS = {
    gemini: "gemini-2.5-flash",
    anthropic: "claude-3-7-sonnet-latest",
    openai: "gpt-4o",
    openrouter: "anthropic/claude-3.5-sonnet",
    deepseek: "deepseek-chat",
    groq: "llama-3.3-70b-versatile",
    ollama: "qwen2.5-coder:latest",
    custom: "default"
  };

  let activeRunTraces = [];
  let savedKeyMap = {};
  let availableModels = [];
  let currentModel = "gemini-2.5-flash";
  let currentProvider = "gemini";
  let modelsError = "";
  let modelsLoading = false;

  function removeEmptyState() {
    const el = document.getElementById("emptyState");
    if (el) el.remove();
  }

  function appendMessage(role, label, text, extraHtml) {
    removeEmptyState();
    const div = document.createElement("div");
    div.className = "msg " + role;
    if (label) {
      const head = document.createElement("div");
      head.className = "msg-role";
      head.textContent = label;
      div.appendChild(head);
    }
    const body = document.createElement("div");
    body.textContent = text;
    div.appendChild(body);
    if (extraHtml) {
      const wrap = document.createElement("div");
      wrap.innerHTML = extraHtml;
      div.appendChild(wrap);
    }
    feed.appendChild(div);
    feed.scrollTop = feed.scrollHeight;
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  }

  function autoResize() {
    promptInput.style.height = "24px";
    const nextH = Math.min(120, promptInput.scrollHeight);
    promptInput.style.height = nextH + "px";
    promptInput.style.overflowY = promptInput.scrollHeight > 120 ? "auto" : "hidden";
  }

  function submitPrompt() {
    const text = promptInput.value.trim();
    if (!text) return;
    plusMenu.classList.remove("open");
    modelMenu.classList.remove("open");
    activeRunTraces = [];
    appendMessage("user", "", text);
    promptInput.value = "";
    autoResize();
    btnSend.style.display = "none";
    btnStop.style.display = "inline-flex";
    vscode.postMessage({ type: "runPrompt", prompt: text });
  }

  function openSettings() {
    plusMenu.classList.remove("open");
    modelMenu.classList.remove("open");
    vscode.postMessage({ type: "requestSettings" });
    settingsPanel.classList.add("open");
  }

  function closeSettings() {
    settingsPanel.classList.remove("open");
    cfgApiKey.value = "";
  }

  function requestEndpointModels(fromSettings) {
    modelsLoading = true;
    modelsError = "";
    renderModelMenu();
    if (fromSettings) {
      vscode.postMessage({
        type: "listModels",
        provider: cfgProvider.value,
        apiBase: cfgApiBase.value.trim(),
        apiKey: cfgApiKey.value.trim()
      });
    } else {
      vscode.postMessage({ type: "listModels" });
    }
  }

  function renderModelMenu() {
    modelMenuProvider.textContent = (currentProvider || "provider").toUpperCase() + " models";
    modelList.innerHTML = "";

    if (modelsLoading && availableModels.length === 0) {
      modelFilterInput.style.display = "none";
      const empty = document.createElement("div");
      empty.className = "model-empty";
      empty.textContent = "Fetching models from endpoint...";
      modelList.appendChild(empty);
      return;
    }

    const q = modelFilterInput.value.trim().toLowerCase();
    const list = availableModels.filter((m) => !q || m.toLowerCase().includes(q));
    modelFilterInput.style.display = availableModels.length > 5 ? "block" : "none";

    if (list.length === 0) {
      const empty = document.createElement("div");
      empty.className = "model-empty";
      if (modelsError) {
        empty.textContent = modelsError + " ";
      } else if (availableModels.length === 0) {
        empty.textContent = "No models returned by endpoint yet. ";
      } else {
        empty.textContent = "No matching models.";
      }
      const cfgLink = document.createElement("button");
      cfgLink.className = "btn-secondary";
      cfgLink.style.marginTop = "6px";
      cfgLink.style.width = "100%";
      cfgLink.textContent = "Configure Provider & Endpoint ⚙";
      cfgLink.addEventListener("click", openSettings);
      modelList.appendChild(empty);
      modelList.appendChild(cfgLink);
      return;
    }

    list.forEach((m) => {
      const btn = document.createElement("button");
      btn.className = "model-opt" + (m === currentModel ? " active" : "");
      const nameSpan = document.createElement("span");
      nameSpan.className = "model-opt-name";
      nameSpan.textContent = m;
      const checkSpan = document.createElement("span");
      checkSpan.textContent = m === currentModel ? "✓" : "";
      btn.appendChild(nameSpan);
      btn.appendChild(checkSpan);
      btn.addEventListener("click", () => {
        currentModel = m;
        modelChipLabel.textContent = m.replace(/-latest$/, "");
        modelMenu.classList.remove("open");
        vscode.postMessage({ type: "selectModel", model: m });
      });
      modelList.appendChild(btn);
    });
  }

  function syncSettingsModelSelect() {
    if (!availableModels || availableModels.length === 0) {
      cfgModelSelect.style.display = "none";
      return;
    }
    cfgModelSelect.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "-- Pick from " + availableModels.length + " endpoint models --";
    cfgModelSelect.appendChild(placeholder);
    availableModels.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = m;
      if (m === cfgModel.value) opt.selected = true;
      cfgModelSelect.appendChild(opt);
    });
    cfgModelSelect.style.display = "block";
  }

  btnSend.addEventListener("click", submitPrompt);
  promptInput.addEventListener("input", autoResize);
  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitPrompt();
    }
  });
  btnStop.addEventListener("click", () => vscode.postMessage({ type: "cancelTurn" }));

  btnPlus.addEventListener("click", (e) => {
    e.stopPropagation();
    modelMenu.classList.remove("open");
    plusMenu.classList.toggle("open");
  });

  btnModelQuick.addEventListener("click", (e) => {
    e.stopPropagation();
    plusMenu.classList.remove("open");
    const willOpen = !modelMenu.classList.contains("open");
    modelMenu.classList.toggle("open");
    if (willOpen) {
      modelFilterInput.value = "";
      requestEndpointModels(false);
    }
  });

  modelFilterInput.addEventListener("input", renderModelMenu);
  document.getElementById("btnRefreshModels").addEventListener("click", (e) => {
    e.stopPropagation();
    requestEndpointModels(false);
  });
  document.getElementById("btnModelMenuSettings").addEventListener("click", openSettings);
  document.getElementById("btnFetchSettingsModels").addEventListener("click", () => {
    requestEndpointModels(true);
  });
  cfgModelSelect.addEventListener("change", () => {
    if (cfgModelSelect.value) {
      cfgModel.value = cfgModelSelect.value;
    }
  });

  document.addEventListener("click", (e) => {
    if (!plusMenu.contains(e.target) && e.target !== btnPlus) {
      plusMenu.classList.remove("open");
    }
    if (!modelMenu.contains(e.target) && !btnModelQuick.contains(e.target)) {
      modelMenu.classList.remove("open");
    }
  });

  document.getElementById("actMode").addEventListener("click", () => {
    plusMenu.classList.remove("open");
    vscode.postMessage({ type: "cycleMode" });
  });
  document.getElementById("actSettings").addEventListener("click", openSettings);
  document.getElementById("actSelection").addEventListener("click", () => {
    plusMenu.classList.remove("open");
    vscode.postMessage({ type: "attachSelection" });
  });
  document.getElementById("actSearch").addEventListener("click", () => {
    plusMenu.classList.remove("open");
    vscode.postMessage({ type: "quickWebSearch" });
  });
  document.getElementById("actUndo").addEventListener("click", () => {
    plusMenu.classList.remove("open");
    vscode.postMessage({ type: "undoCheckpoint" });
  });
  document.getElementById("actNew").addEventListener("click", () => {
    plusMenu.classList.remove("open");
    resetChatFeed();
    vscode.postMessage({ type: "newSession" });
  });

  function resetChatFeed() {
    feed.innerHTML =
      '<div class="empty-state" id="emptyState">' +
        '<div class="empty-title">What are we building today?</div>' +
        '<div class="empty-sub">Press Enter to send · Shift+Enter for new line</div>' +
      '</div>';
    statusline.textContent = "";
  }

  cfgProvider.addEventListener("change", () => {
    const prov = cfgProvider.value;
    cfgModel.value = DEFAULT_MODELS[prov] || "";
    cfgModelSelect.style.display = "none";
    updateKeyStatusLabel(prov);
  });

  function updateKeyStatusLabel(prov) {
    if (prov === "ollama") {
      keyStatus.textContent = "Not required";
      keyStatus.style.color = "var(--ok)";
    } else if (savedKeyMap[prov]) {
      keyStatus.textContent = "Saved in SecretStorage";
      keyStatus.style.color = "var(--ok)";
    } else {
      keyStatus.textContent = "Not set";
      keyStatus.style.color = "var(--warn)";
    }
  }

  document.getElementById("btnCloseSettings").addEventListener("click", closeSettings);
  document.getElementById("btnCancelSettings").addEventListener("click", closeSettings);
  document.getElementById("btnSaveSettings").addEventListener("click", () => {
    vscode.postMessage({
      type: "saveSettings",
      provider: cfgProvider.value,
      model: cfgModel.value.trim() || DEFAULT_MODELS[cfgProvider.value] || "",
      apiKey: cfgApiKey.value.trim(),
      apiBase: cfgApiBase.value.trim(),
      mode: cfgMode.value,
      maxSteps: Number(cfgMaxSteps.value) || 25,
      enableGrounding: cfgGrounding.checked,
      enableLoopGovernor: cfgGovernor.checked
    });
    closeSettings();
  });

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (msg.type === "state") {
      currentProvider = msg.provider || "gemini";
      currentModel = msg.model || DEFAULT_MODELS[currentProvider] || "gemini-2.5-flash";
      const shortModel = currentModel.replace(/-latest$/, "");
      modelChipLabel.textContent = shortModel;
      if (modeHint) modeHint.textContent = String(msg.mode || "safe").toUpperCase();
      if (modelMenu.classList.contains("open")) renderModelMenu();
    } else if (msg.type === "modelsList") {
      modelsLoading = false;
      currentProvider = msg.provider || currentProvider;
      if (msg.currentModel) currentModel = msg.currentModel;
      availableModels = Array.isArray(msg.models) ? msg.models : [];
      modelsError = msg.error || "";
      renderModelMenu();
      syncSettingsModelSelect();
    } else if (msg.type === "openSettingsPanel") {
      openSettings();
    } else if (msg.type === "settingsData") {
      cfgProvider.value = msg.provider || "gemini";
      cfgModel.value = msg.model || DEFAULT_MODELS[cfgProvider.value] || "";
      cfgApiBase.value = msg.apiBase || "";
      cfgMode.value = msg.mode || "safe";
      cfgMaxSteps.value = String(msg.maxSteps ?? 25);
      cfgGrounding.checked = msg.enableGrounding !== false;
      cfgGovernor.checked = msg.enableLoopGovernor !== false;
      savedKeyMap = msg.savedKeys || {};
      updateKeyStatusLabel(cfgProvider.value);
    } else if (msg.type === "resetFeed") {
      resetChatFeed();
    } else if (msg.type === "status") {
      statusline.textContent = msg.text;
    } else if (msg.type === "toolTrace") {
      activeRunTraces.push(msg.trace);
      statusline.textContent = msg.trace.toolName + (msg.trace.success ? " · ok" : " · failed");
    } else if (msg.type === "approvalRequest") {
      const box = document.createElement("div");
      box.className = "approval";
      box.innerHTML =
        "<div><strong>Approve " + escapeHtml(msg.toolName) + "</strong></div>" +
        "<pre style='margin:4px 0;font-size:11px;white-space:pre-wrap;'>" + escapeHtml(JSON.stringify(msg.args, null, 2)) + "</pre>" +
        "<div class='approval-actions'>" +
          "<button class='btn-primary' id='approveYes'>Approve</button>" +
          "<button class='btn-secondary' id='approveNo'>Reject</button>" +
        "</div>";
      approvalHost.innerHTML = "";
      approvalHost.appendChild(box);
      box.querySelector("#approveYes").addEventListener("click", () => {
        approvalHost.innerHTML = "";
        vscode.postMessage({ type: "approvalResponse", id: msg.id, approved: true });
      });
      box.querySelector("#approveNo").addEventListener("click", () => {
        approvalHost.innerHTML = "";
        vscode.postMessage({ type: "approvalResponse", id: msg.id, approved: false });
      });
    } else if (msg.type === "turnComplete") {
      btnSend.style.display = "inline-flex";
      btnStop.style.display = "none";
      statusline.textContent = "";

      let tracesHtml = "";
      if (activeRunTraces.length > 0) {
        tracesHtml += "<div class='trace-list'>" + activeRunTraces.map((t) =>
          "<details class='trace'><summary>" + (t.success ? "✓ " : "✖ ") + escapeHtml(t.toolName) +
          "</summary><pre>" + escapeHtml(JSON.stringify(t.args, null, 2)) + "\\n\\n" + escapeHtml(t.outputPreview) + "</pre></details>"
        ).join("") + "</div>";
      }
      if (msg.grounding) {
        const pct = Math.round(msg.grounding.score * 100);
        const cls = msg.grounding.isGrounded ? "audit-ok" : "audit-bad";
        tracesHtml += "<span class='audit-badge " + cls + "'>" +
          (msg.grounding.isGrounded ? "Grounded " : "Drift ") + pct + "%</span>";
      }
      appendMessage("assistant", "", msg.answer, tracesHtml);
    } else if (msg.type === "error") {
      btnSend.style.display = "inline-flex";
      btnStop.style.display = "none";
      statusline.textContent = "";
      appendMessage("assistant", "Error", msg.text);
    } else if (msg.type === "insertText") {
      promptInput.value = (promptInput.value ? promptInput.value + "\\n\\n" : "") + msg.text;
      autoResize();
      promptInput.focus();
    }
  });

  vscode.postMessage({ type: "ready" });
</script>
</body>
</html>`;
}
