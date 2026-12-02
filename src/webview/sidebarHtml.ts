/** Strict-CSP VS Code Webview UI for FrontierAgent sidebar cockpit. */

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
    --accent: #e88d63;
    --ok: #10b981;
    --warn: #f59e0b;
    --err: #ef4444;
    --card-bg: var(--vscode-editorWidget-background, rgba(255,255,255,0.03));
    --border: var(--vscode-panel-border, rgba(255,255,255,0.12));
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; height: 100%;
    background: var(--vscode-sideBar-background);
    color: var(--vscode-foreground);
    font-family: var(--vscode-font-family);
    font-size: 12.5px;
    display: flex;
    flex-direction: column;
  }
  .topbar {
    display: flex; align-items: center; justify-content: space-between;
    gap: 6px; padding: 8px 10px;
    border-bottom: 1px solid var(--border);
    background: var(--vscode-editor-background);
    flex-wrap: wrap;
  }
  .brand {
    display: flex; align-items: center; gap: 6px;
    font-weight: 700; letter-spacing: 0.2px;
  }
  .dot {
    width: 8px; height: 8px; border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }
  .controls { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
  button.pill {
    border: 1px solid var(--border);
    background: var(--card-bg);
    color: var(--vscode-foreground);
    font-size: 11px;
    padding: 2px 7px;
    border-radius: 999px;
    cursor: pointer;
    font-family: var(--vscode-editor-font-family, monospace);
  }
  button.pill:hover { border-color: var(--accent); }
  button.pill.mode-safe { color: var(--warn); }
  button.pill.mode-auto { color: var(--ok); }
  button.pill.mode-plan { color: #38bdf8; }
  button.pill.mode-yolo { color: var(--err); }

  .feed {
    flex: 1; overflow-y: auto; padding: 10px;
    display: flex; flex-direction: column; gap: 10px;
  }
  .msg {
    padding: 9px 11px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--card-bg);
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .msg.user {
    border-left: 3px solid var(--accent);
    background: rgba(232, 141, 99, 0.08);
  }
  .msg.assistant {
    border-left: 3px solid var(--ok);
  }
  .msg-head {
    display: flex; justify-content: space-between; align-items: center;
    font-size: 10.5px; opacity: 0.78; margin-bottom: 5px;
    font-family: var(--vscode-editor-font-family, monospace);
  }
  .audit-badge {
    font-size: 10px; padding: 1px 6px; border-radius: 4px;
    display: inline-block; margin-top: 6px;
    font-family: var(--vscode-editor-font-family, monospace);
  }
  .audit-ok { background: rgba(16,185,129,0.15); color: var(--ok); }
  .audit-bad { background: rgba(239,68,68,0.16); color: var(--err); }

  .trace-list { margin-top: 6px; display: flex; flex-direction: column; gap: 4px; }
  details.trace {
    border: 1px solid var(--border);
    border-radius: 5px; padding: 4px 7px;
    background: var(--vscode-editor-background);
    font-size: 11px;
  }
  details.trace summary {
    cursor: pointer;
    font-family: var(--vscode-editor-font-family, monospace);
  }
  details.trace pre {
    margin: 5px 0 0; white-space: pre-wrap; opacity: 0.85;
    font-size: 11px; max-height: 180px; overflow-y: auto;
  }

  .approval {
    margin: 0 10px 8px; padding: 9px 10px;
    border: 1px solid var(--warn);
    border-radius: 7px;
    background: rgba(245,158,11,0.09);
  }
  .approval-actions { display: flex; gap: 6px; margin-top: 7px; }
  .btn-primary {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border: none; border-radius: 4px; padding: 4px 10px; cursor: pointer;
  }
  .btn-secondary {
    background: transparent; color: var(--vscode-foreground);
    border: 1px solid var(--border); border-radius: 4px; padding: 4px 10px; cursor: pointer;
  }

  .statusline {
    padding: 4px 10px; font-size: 11px; opacity: 0.8;
    font-family: var(--vscode-editor-font-family, monospace);
    min-height: 20px;
  }
  .composer {
    padding: 8px 10px;
    border-top: 1px solid var(--border);
    background: var(--vscode-editor-background);
  }
  textarea {
    width: 100%; min-height: 60px; max-height: 150px; resize: vertical;
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, var(--border));
    border-radius: 6px; padding: 7px 9px;
    font-family: inherit; font-size: 12.5px;
    outline: none;
  }
  textarea:focus { border-color: var(--vscode-focusBorder, var(--accent)); }
  .composer-foot {
    display: flex; justify-content: space-between; align-items: center;
    margin-top: 6px; gap: 6px;
  }
</style>
</head>
<body>
  <div class="topbar">
    <div class="brand"><span class="dot"></span>FrontierAgent</div>
    <div class="controls">
      <button class="pill" id="btnProvider" title="Configure model & API key">gemini</button>
      <button class="pill mode-safe" id="btnMode" title="Cycle autonomy mode">SAFE</button>
      <button class="pill" id="btnUndo" title="Undo last agent checkpoint">Undo</button>
      <button class="pill" id="btnNew" title="Start clean session">New</button>
    </div>
  </div>

  <div class="feed" id="feed">
    <div class="msg assistant">
      <div class="msg-head"><span>SYSTEM</span><span>Frontier Stack Active</span></div>
      Ready inside VS Code with surgical diffs, pre-mutation checkpoints, LoopGovernor anti-thrash protection, GroundAnchor verification, and zero-key web search.
    </div>
  </div>

  <div id="approvalHost"></div>
  <div class="statusline" id="statusline">Idle</div>

  <div class="composer">
    <textarea id="promptInput" placeholder="Ask FrontierAgent to explore, edit files surgically, run tests, or search docs..."></textarea>
    <div class="composer-foot">
      <div class="controls">
        <button class="pill" id="btnInsertSelection" title="Verify/attach active editor selection">@Selection</button>
        <button class="pill" id="btnWebSearch" title="Run free web search">Search</button>
      </div>
      <div class="controls">
        <button class="btn-secondary" id="btnStop" style="display:none;">Stop</button>
        <button class="btn-primary" id="btnSend">Send</button>
      </div>
    </div>
  </div>

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const feed = document.getElementById("feed");
  const promptInput = document.getElementById("promptInput");
  const statusline = document.getElementById("statusline");
  const approvalHost = document.getElementById("approvalHost");
  const btnProvider = document.getElementById("btnProvider");
  const btnMode = document.getElementById("btnMode");
  const btnSend = document.getElementById("btnSend");
  const btnStop = document.getElementById("btnStop");

  let activeRunTraces = [];

  function appendMessage(role, label, text, extraHtml) {
    const div = document.createElement("div");
    div.className = "msg " + role;
    const head = document.createElement("div");
    head.className = "msg-head";
    head.innerHTML = "<span>" + label + "</span><span></span>";
    const body = document.createElement("div");
    body.textContent = text;
    div.appendChild(head);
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

  function submitPrompt() {
    const text = promptInput.value.trim();
    if (!text) return;
    activeRunTraces = [];
    appendMessage("user", "YOU", text);
    promptInput.value = "";
    btnSend.style.display = "none";
    btnStop.style.display = "inline-block";
    vscode.postMessage({ type: "runPrompt", prompt: text });
  }

  btnSend.addEventListener("click", submitPrompt);
  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitPrompt();
    }
  });
  btnStop.addEventListener("click", () => vscode.postMessage({ type: "cancelTurn" }));
  btnProvider.addEventListener("click", () => vscode.postMessage({ type: "configureProvider" }));
  btnMode.addEventListener("click", () => vscode.postMessage({ type: "cycleMode" }));
  document.getElementById("btnUndo").addEventListener("click", () => vscode.postMessage({ type: "undoCheckpoint" }));
  document.getElementById("btnNew").addEventListener("click", () => {
    feed.innerHTML = "";
    vscode.postMessage({ type: "newSession" });
  });
  document.getElementById("btnInsertSelection").addEventListener("click", () => vscode.postMessage({ type: "attachSelection" }));
  document.getElementById("btnWebSearch").addEventListener("click", () => vscode.postMessage({ type: "quickWebSearch" }));

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (msg.type === "state") {
      btnProvider.textContent = msg.provider + " · " + msg.model;
      btnMode.textContent = msg.mode.toUpperCase();
      btnMode.className = "pill mode-" + msg.mode;
    } else if (msg.type === "status") {
      statusline.textContent = msg.text;
    } else if (msg.type === "toolTrace") {
      activeRunTraces.push(msg.trace);
      statusline.textContent = "Tool: " + msg.trace.toolName + (msg.trace.success ? " (ok)" : " (failed)");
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
      btnSend.style.display = "inline-block";
      btnStop.style.display = "none";
      statusline.textContent = "Idle";

      let tracesHtml = "";
      if (activeRunTraces.length > 0) {
        tracesHtml += "<div class='trace-list'>" + activeRunTraces.map((t) =>
          "<details class='trace'><summary>" + (t.success ? "✓ " : "✖ ") + escapeHtml(t.toolName) +
          "</summary><pre>" + escapeHtml(JSON.stringify(t.args, null, 2)) + "\n\n" + escapeHtml(t.outputPreview) + "</pre></details>"
        ).join("") + "</div>";
      }
      if (msg.grounding) {
        const pct = Math.round(msg.grounding.score * 100);
        const cls = msg.grounding.isGrounded ? "audit-ok" : "audit-bad";
        tracesHtml += "<span class='audit-badge " + cls + "'>" +
          (msg.grounding.isGrounded ? "GroundAnchor: Grounded " : "GroundAnchor: Drift Flagged ") +
          pct + "% (" + msg.grounding.latencyMs.toFixed(1) + "ms)</span>";
      }
      appendMessage("assistant", "FRONTIERAGENT", msg.answer, tracesHtml);
    } else if (msg.type === "error") {
      btnSend.style.display = "inline-block";
      btnStop.style.display = "none";
      statusline.textContent = "Error";
      appendMessage("assistant", "ERROR", msg.text);
    } else if (msg.type === "insertText") {
      promptInput.value = (promptInput.value ? promptInput.value + "\n\n" : "") + msg.text;
      promptInput.focus();
    }
  });

  vscode.postMessage({ type: "ready" });
</script>
</body>
</html>`;
}
