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

  /* Sleek pill composer with Send & controls INSIDE */
  .composer-wrap {
    padding: 6px 10px 10px;
    position: relative;
  }

  .plus-menu {
    position: absolute;
    bottom: 62px;
    left: 10px;
    min-width: 190px;
    background: var(--vscode-menu-background, var(--vscode-editor-background));
    border: 1px solid var(--border);
    border-radius: 10px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    padding: 5px;
    display: none;
    flex-direction: column;
    gap: 2px;
    z-index: 20;
  }
  .plus-menu.open { display: flex; }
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

  .pill-box {
    display: flex;
    align-items: center;
    gap: 6px;
    background: var(--vscode-input-background);
    border: 1px solid var(--vscode-input-border, var(--border));
    border-radius: 20px;
    padding: 4px 5px 4px 6px;
    transition: border-color 0.15s ease;
  }
  .pill-box:focus-within {
    border-color: var(--vscode-focusBorder, var(--accent));
  }

  .icon-circle {
    width: 26px;
    height: 26px;
    flex: 0 0 26px;
    border-radius: 50%;
    border: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    font-size: 15px;
    line-height: 1;
    transition: opacity 0.15s ease, transform 0.1s ease;
  }
  .icon-circle:active { transform: scale(0.95); }

  .btn-plus {
    background: rgba(255, 255, 255, 0.08);
    color: var(--vscode-foreground);
  }
  .btn-plus:hover { background: rgba(255, 255, 255, 0.15); }

  .btn-send {
    background: var(--accent);
    color: #ffffff;
    font-size: 13px;
    font-weight: 700;
  }
  .btn-send:hover { opacity: 0.9; }
  .btn-stop {
    background: var(--err);
    color: #ffffff;
    font-size: 10px;
    display: none;
  }

  textarea#promptInput {
    flex: 1;
    min-width: 0;
    height: 26px;
    min-height: 26px;
    max-height: 110px;
    resize: none;
    border: none;
    background: transparent;
    color: var(--vscode-input-foreground);
    font-family: inherit;
    font-size: 12.5px;
    line-height: 18px;
    padding: 4px 2px;
    outline: none;
    overflow-y: auto;
  }

  .inline-trigger {
    background: transparent;
    border: none;
    color: var(--vscode-foreground);
    opacity: 0.72;
    font-size: 10.5px;
    cursor: pointer;
    padding: 3px 5px;
    border-radius: 6px;
    white-space: nowrap;
    max-width: 96px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .inline-trigger:hover {
    opacity: 1;
    background: rgba(255, 255, 255, 0.07);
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
      <button class="menu-item" id="actUndo"><span>Undo last checkpoint</span><span class="hint">revert</span></button>
      <button class="menu-item" id="actSettings"><span>Provider, API Key & Settings</span><span class="hint">⚙</span></button>
      <button class="menu-item" id="actNew"><span>New session</span><span class="hint">clear</span></button>
    </div>

    <div class="pill-box">
      <button class="icon-circle btn-plus" id="btnPlus" title="Actions & Settings">+</button>
      <textarea id="promptInput" rows="1" placeholder="Ask, build, inspect..."></textarea>
      <button class="inline-trigger" id="btnModelQuick" title="Click to configure provider, API key & model">gemini-2.5 ▾</button>
      <button class="icon-circle btn-send" id="btnSend" title="Send (Enter)">↑</button>
      <button class="icon-circle btn-stop" id="btnStop" title="Stop turn">■</button>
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
        <label for="cfgModel">Model ID</label>
        <input id="cfgModel" type="text" placeholder="gemini-2.5-flash" />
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
  const btnPlus = document.getElementById("btnPlus");
  const btnModelQuick = document.getElementById("btnModelQuick");
  const btnSend = document.getElementById("btnSend");
  const btnStop = document.getElementById("btnStop");
  const settingsPanel = document.getElementById("settingsPanel");

  const cfgProvider = document.getElementById("cfgProvider");
  const cfgModel = document.getElementById("cfgModel");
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
    promptInput.style.height = "26px";
    promptInput.style.height = Math.min(110, promptInput.scrollHeight) + "px";
  }

  function submitPrompt() {
    const text = promptInput.value.trim();
    if (!text) return;
    plusMenu.classList.remove("open");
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
    vscode.postMessage({ type: "requestSettings" });
    settingsPanel.classList.add("open");
  }

  function closeSettings() {
    settingsPanel.classList.remove("open");
    cfgApiKey.value = "";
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
    plusMenu.classList.toggle("open");
  });
  document.addEventListener("click", (e) => {
    if (!plusMenu.contains(e.target) && e.target !== btnPlus) {
      plusMenu.classList.remove("open");
    }
  });

  btnModelQuick.addEventListener("click", openSettings);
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
      const shortModel = (msg.model || msg.provider || "gemini").replace(/-latest$/, "");
      btnModelQuick.textContent = shortModel + " · " + String(msg.mode || "safe").toLowerCase() + " ▾";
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
