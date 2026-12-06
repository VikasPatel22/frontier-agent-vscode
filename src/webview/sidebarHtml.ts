/** Sleek dark-first VS Code Webview UI with compact inline action rows, bounded approval drawer, and pill composer. */

export function buildSidebarHtml(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data: blob:;" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>FrontierAgent</title>
<style>
  :root {
    --accent: #2563eb;
    --accent-bright: #1d9bf0;
    --accent-soft: rgba(37, 99, 235, 0.16);
    --ok: #22c55e;
    --warn: #f59e0b;
    --err: #ef4444;
    --surface: rgba(255, 255, 255, 0.045);
    --surface-hover: rgba(255, 255, 255, 0.075);
    --border: rgba(255, 255, 255, 0.10);
    --muted: rgba(255, 255, 255, 0.56);
    --card-bg: rgba(255, 255, 255, 0.055);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100vh;
    height: 100%;
    min-height: 0;
    background: var(--vscode-sideBar-background, #141417);
    color: var(--vscode-foreground, #e4e4e7);
    font-family: var(--vscode-font-family);
    font-size: 13px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /* Scrollable chat canvas - min-height: 0 fixes flex column scrolling lock */
  .feed {
    flex: 1 1 0%;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    padding: 12px 14px 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .feed::-webkit-scrollbar { width: 5px; }
  .feed::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.15);
    border-radius: 999px;
  }
  .feed::-webkit-scrollbar-thumb:hover {
    background: rgba(255, 255, 255, 0.28);
  }

  .empty-state {
    margin: auto 0;
    text-align: center;
    padding: 24px 12px;
    opacity: 0.78;
  }
  .empty-title {
    font-size: 15.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--vscode-foreground);
  }

  .msg {
    line-height: 1.54;
    word-break: break-word;
  }
  .msg.user {
    align-self: flex-end;
    max-width: 88%;
    padding: 11px 14px;
    border-radius: 16px;
    border: 1px solid rgba(255, 255, 255, 0.07);
    background: var(--card-bg);
    color: var(--vscode-foreground);
    white-space: pre-wrap;
    font-size: 12.8px;
  }
  .user-body.collapsed {
    display: -webkit-box;
    -webkit-line-clamp: 5;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .show-more-btn {
    margin-top: 8px;
    padding-top: 7px;
    width: 100%;
    border: none;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
    background: transparent;
    color: var(--muted);
    font-size: 11.5px;
    font-family: inherit;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    text-align: left;
  }
  .show-more-btn:hover { color: var(--vscode-foreground); }

  /* WhatsApp-style multi-image grid inside user bubbles */
  .msg-media-grid {
    display: grid;
    gap: 3px;
    border-radius: 11px;
    overflow: hidden;
    margin-bottom: 6px;
    width: 100%;
    max-width: 240px;
  }
  .msg-media-grid:last-child { margin-bottom: 0; }
  .msg-media-grid[data-count="1"] { grid-template-columns: 1fr; }
  .msg-media-grid[data-count="2"],
  .msg-media-grid[data-count="3"],
  .msg-media-grid[data-count="4"],
  .msg-media-grid[data-count="many"] { grid-template-columns: 1fr 1fr; }
  .msg-media-tile {
    position: relative;
    overflow: hidden;
    background: rgba(0, 0, 0, 0.25);
    cursor: pointer;
    aspect-ratio: 1 / 1;
    border: none;
    padding: 0;
    display: block;
    width: 100%;
  }
  .msg-media-grid[data-count="1"] .msg-media-tile {
    aspect-ratio: auto;
    max-height: 220px;
  }
  .msg-media-grid[data-count="3"] .msg-media-tile:nth-child(3) {
    grid-column: span 2;
    aspect-ratio: 2 / 1;
  }
  .msg-media-tile img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    transition: transform 0.16s ease;
  }
  .msg-media-tile:hover img { transform: scale(1.03); }
  .msg-media-more {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.56);
    color: #ffffff;
    font-size: 16px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  /* Composer pending thumbnails strip */
  .pending-images-strip {
    display: none;
    flex-wrap: nowrap;
    gap: 6px;
    overflow-x: auto;
    padding: 2px 2px 4px;
  }
  .pending-images-strip.has-items { display: flex; }
  .pending-thumb {
    position: relative;
    width: 50px;
    height: 50px;
    flex: 0 0 50px;
    border-radius: 9px;
    overflow: hidden;
    border: 1px solid rgba(255, 255, 255, 0.15);
    background: rgba(0, 0, 0, 0.3);
  }
  .pending-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .pending-thumb-remove {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: none;
    background: rgba(0, 0, 0, 0.72);
    color: #ffffff;
    font-size: 11px;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
  }
  .pending-thumb-remove:hover { background: rgba(239, 68, 68, 0.9); }

  /* Fullscreen Lightbox overlay */
  .img-lightbox {
    position: fixed;
    inset: 0;
    z-index: 80;
    background: rgba(0, 0, 0, 0.88);
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 16px;
    gap: 10px;
  }
  .img-lightbox.open { display: flex; }
  .img-lightbox img {
    max-width: 100%;
    max-height: calc(100% - 52px);
    object-fit: contain;
    border-radius: 10px;
  }
  .img-lightbox-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    color: #e4e4e7;
    font-size: 12px;
  }

  .msg.assistant {
    padding: 2px 0 4px;
    border: none;
    background: transparent;
    font-size: 13px;
  }
  .msg.assistant.err-msg {
    padding: 9px 12px;
    border-radius: 10px;
    border: 1px solid rgba(239, 68, 68, 0.35);
    background: rgba(239, 68, 68, 0.08);
  }
  .msg-role {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.04em;
    opacity: 0.65;
    margin-bottom: 4px;
    text-transform: uppercase;
  }

  .md-body p { margin: 0 0 8px; }
  .md-body p:last-child { margin-bottom: 0; }
  .md-body code.inline-code {
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.07);
    border-radius: 5px;
    padding: 1px 5px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 12px;
  }
  .file-link {
    cursor: pointer;
  }
  .file-link:hover,
  .md-body code.inline-code.file-link:hover {
    text-decoration: underline;
    text-decoration-color: rgba(255, 255, 255, 0.55);
    color: var(--vscode-foreground, #ffffff);
    border-color: rgba(255, 255, 255, 0.24);
  }
  .md-body pre.code-block {
    margin: 7px 0;
    padding: 9px 11px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.30);
    border: 1px solid var(--border);
    overflow-x: auto;
    max-height: 280px;
    overflow-y: auto;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 12px;
    line-height: 1.45;
  }

  /* Agent Execution Timeline: Clean borderless scannable action stream */
  .turn-block {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .timeline {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .timeline-stem {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  /* Compact task checklist pill card */
  .task-checklist {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 8px 12px;
    border-radius: 12px;
    border: 1px solid var(--border);
    background: rgba(255, 255, 255, 0.03);
    font-size: 12px;
    margin: 2px 0 4px;
  }

  /* Quiet thought divider + intermediate narration */
  details.thought-item {
    font-size: 12px;
    color: var(--muted);
    padding-bottom: 6px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    margin-bottom: 2px;
  }
  details.thought-item summary {
    list-style: none;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    user-select: none;
    color: var(--muted);
  }
  details.thought-item summary::-webkit-details-marker { display: none; }
  details.thought-item summary:hover { color: var(--vscode-foreground); }
  details.thought-item .thought-chev {
    opacity: 0.7;
    transition: transform 0.15s ease;
    display: inline-flex;
  }
  details.thought-item[open] .thought-chev { transform: rotate(90deg); }
  details.thought-item .thought-preview {
    margin: 6px 0 2px;
    font-size: 11.8px;
    color: var(--muted);
    white-space: pre-wrap;
    line-height: 1.45;
  }
  .step-narration {
    font-size: 13px;
    line-height: 1.5;
    color: var(--vscode-foreground);
    padding: 4px 0 3px;
  }

  /* Borderless Grok-Build style inline tool action rows */
  details.tool-chip {
    display: block;
    max-width: 100%;
    border: none;
    border-radius: 8px;
    background: transparent;
    transition: background 0.14s ease;
  }
  details.tool-chip:hover {
    background: rgba(255, 255, 255, 0.035);
  }
  details.tool-chip summary {
    list-style: none;
    cursor: pointer;
    padding: 3px 4px;
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 7px;
    font-size: 12.4px;
    user-select: none;
    max-width: 100%;
    min-width: 0;
  }
  details.tool-chip summary::-webkit-details-marker { display: none; }
  .chip-icon {
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  details.tool-chip.running .chip-icon {
    color: var(--accent-bright);
  }
  .chip-verb {
    color: var(--muted);
    font-weight: 400;
    flex-shrink: 0;
  }
  .chip-target {
    font-weight: 500;
    color: rgba(255, 255, 255, 0.88);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .chip-cmd {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11.5px;
    color: rgba(255, 255, 255, 0.82);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .chip-diff-add {
    color: #22c55e;
    font-weight: 600;
    font-size: 11.8px;
    font-family: var(--vscode-editor-font-family, monospace);
    flex-shrink: 0;
  }
  .chip-diff-del {
    color: #ef4444;
    font-weight: 600;
    font-size: 11.8px;
    font-family: var(--vscode-editor-font-family, monospace);
    flex-shrink: 0;
  }
  .chip-fail {
    color: var(--err);
    font-size: 11px;
    font-weight: 600;
    flex-shrink: 0;
  }
  details.tool-chip pre {
    margin: 3px 4px 6px 22px;
    padding: 7px 10px;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    background: rgba(0, 0, 0, 0.30);
    white-space: pre-wrap;
    word-break: break-word;
    opacity: 0.88;
    font-size: 11px;
    max-height: 180px;
    overflow-y: auto;
    font-family: var(--vscode-editor-font-family, monospace);
  }

  .working-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 2px 7px;
    font-size: 12px;
    color: var(--muted);
  }
  .pulse-orb {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--accent-bright);
    display: inline-block;
    flex-shrink: 0;
    box-shadow: 0 0 0 0 rgba(29, 155, 240, 0.55);
    animation: orbPulse 1.6s ease-out infinite;
  }
  .type-caret {
    display: inline-block;
    width: 2px;
    height: 1em;
    vertical-align: -0.15em;
    margin-left: 2px;
    background: var(--accent-bright);
    border-radius: 1px;
    animation: caretPulse 0.65s ease-in-out infinite;
  }
  @keyframes caretPulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.25; }
  }
  @keyframes orbPulse {
    0% { box-shadow: 0 0 0 0 rgba(29, 155, 240, 0.55); opacity: 0.9; }
    70% { box-shadow: 0 0 0 5px rgba(29, 155, 240, 0); opacity: 1; }
    100% { box-shadow: 0 0 0 0 rgba(29, 155, 240, 0); opacity: 0.9; }
  }
  @keyframes shimmerSweep {
    0% { background-position: 200% 0; }
    100% { background-position: -200% 0; }
  }
  .shimmer-text,
  details.tool-chip.running .chip-verb,
  details.tool-chip.running .chip-target,
  details.tool-chip.running .chip-cmd {
    background: linear-gradient(
      90deg,
      var(--muted) 0%,
      var(--muted) 36%,
      var(--vscode-foreground, #ffffff) 50%,
      var(--muted) 64%,
      var(--muted) 100%
    );
    background-size: 220% 100%;
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    animation: shimmerSweep 1.85s linear infinite;
  }

  /* Inline SVG icon system */
  .ui-ico,
  .icon {
    display: inline-block;
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
    vertical-align: -0.15em;
  }
  .ui-ico-fill {
    fill: currentColor;
    stroke: none;
  }

  .audit-badge {
    font-size: 10px;
    padding: 2px 8px;
    border-radius: 999px;
    display: inline-block;
    margin-top: 7px;
    opacity: 0.85;
    font-family: var(--vscode-editor-font-family, monospace);
  }
  .audit-ok { background: rgba(34,197,94,0.12); color: var(--ok); }
  .audit-bad { background: rgba(239,68,68,0.14); color: var(--err); }

  /* Bounded Safe-Mode approval prompt - preview scrolls, actions ALWAYS stay visible */
  .approval {
    margin: 0 10px 8px;
    padding: 10px 12px;
    border: 1px solid rgba(245, 158, 11, 0.55);
    border-radius: 14px;
    background: var(--vscode-editor-background, #1b1b1f);
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: min(44vh, 300px);
    flex-shrink: 0;
    overflow: hidden;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.38);
  }
  .approval.expanded {
    max-height: min(68vh, 460px);
  }
  .approval-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }
  .approval-title {
    font-size: 12px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .approval-meta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    font-size: 10.5px;
    color: var(--muted);
  }
  .approval-preview {
    flex: 1 1 auto;
    min-height: 0;
    max-height: 175px;
    overflow-y: auto;
    overflow-x: auto;
    margin: 0;
    padding: 8px 10px;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    background: rgba(0, 0, 0, 0.30);
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11px;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .approval.expanded .approval-preview {
    max-height: 340px;
  }
  .approval-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex-shrink: 0;
  }
  .btn-primary {
    background: var(--accent-bright);
    color: #ffffff;
    border: none;
    border-radius: 999px;
    padding: 5px 14px;
    font-size: 11.5px;
    cursor: pointer;
    font-weight: 600;
  }
  .btn-primary:hover { opacity: 0.92; }
  .btn-secondary {
    background: rgba(255, 255, 255, 0.06);
    color: var(--vscode-foreground);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 5px 13px;
    font-size: 11.5px;
    cursor: pointer;
  }
  .btn-secondary:hover { background: rgba(255, 255, 255, 0.11); }

  .statusline {
    display: none;
  }

  /* Floating composer shell + centered scroll-to-bottom pill */
  .composer-wrap {
    padding: 4px 10px 10px;
    position: relative;
    flex-shrink: 0;
  }
  .scroll-bottom-btn {
    position: absolute;
    top: -36px;
    left: 50%;
    transform: translateX(-50%);
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(28, 28, 32, 0.94);
    color: var(--vscode-foreground, #e4e4e7);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
    display: none;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    z-index: 15;
    transition: transform 0.12s ease, background 0.15s ease;
  }
  .scroll-bottom-btn.visible { display: inline-flex; }
  .scroll-bottom-btn:hover { background: rgba(45, 45, 52, 0.98); }

  .plus-menu,
  .model-menu {
    position: absolute;
    bottom: calc(100% + 4px);
    left: 10px;
    background: var(--vscode-menu-background, #1c1c20);
    border: 1px solid var(--border);
    border-radius: 14px;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.48);
    padding: 6px;
    display: none;
    flex-direction: column;
    gap: 3px;
    z-index: 25;
  }
  .plus-menu { min-width: 210px; }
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
    border-radius: 6px;
    padding: 2px 6px;
    font-size: 11px;
    cursor: pointer;
    opacity: 0.8;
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
    border-radius: 8px;
    padding: 5px 8px;
    font-size: 11.5px;
    font-family: inherit;
    outline: none;
    margin: 3px 0;
  }
  .model-filter:focus {
    border-color: var(--vscode-focusBorder, var(--accent-bright));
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
    border-radius: 8px;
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
    border-radius: 7px;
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
    gap: 8px;
    background: rgba(255, 255, 255, 0.045);
    border: 1px solid rgba(255, 255, 255, 0.13);
    border-radius: 22px;
    padding: 11px 11px 9px 14px;
    transition: border-color 0.15s ease, background 0.15s ease;
  }
  .composer-box:focus-within {
    border-color: rgba(255, 255, 255, 0.25);
    background: rgba(255, 255, 255, 0.055);
  }

  textarea#promptInput {
    width: 100%;
    min-width: 0;
    height: 24px;
    min-height: 24px;
    max-height: 136px;
    resize: none;
    border: none;
    background: transparent;
    color: var(--vscode-input-foreground, #f4f4f5);
    font-family: inherit;
    font-size: 13px;
    line-height: 20px;
    padding: 2px 2px;
    outline: none;
    overflow-y: hidden;
  }
  textarea#promptInput::-webkit-scrollbar { width: 4px; }
  textarea#promptInput::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.18);
    border-radius: 999px;
  }

  .composer-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .composer-left {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }
  .composer-right {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .icon-circle {
    width: 30px;
    height: 30px;
    flex: 0 0 30px;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.10);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background 0.15s ease, transform 0.1s ease;
  }
  .icon-circle:active { transform: scale(0.94); }

  .btn-plus {
    background: rgba(255, 255, 255, 0.07);
    color: var(--vscode-foreground);
  }
  .btn-plus:hover { background: rgba(255, 255, 255, 0.14); }

  .model-pill,
  .mode-pill {
    height: 28px;
    min-width: 0;
    border-radius: 999px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--vscode-foreground);
    padding: 0 9px;
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    transition: background 0.15s ease;
  }
  .model-pill {
    max-width: 150px;
    color: var(--muted);
  }
  .mode-pill {
    font-weight: 600;
    flex-shrink: 0;
  }
  .model-pill:hover,
  .mode-pill:hover {
    background: rgba(255, 255, 255, 0.09);
    color: var(--vscode-foreground);
  }
  .model-chip-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .caret {
    opacity: 0.72;
    flex-shrink: 0;
    display: inline-flex;
  }

  .btn-send-pill {
    width: 32px;
    height: 32px;
    flex: 0 0 32px;
    border-radius: 50%;
    border: none;
    background: rgba(255, 255, 255, 0.13);
    color: rgba(255, 255, 255, 0.65);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: background 0.15s ease, color 0.15s ease, transform 0.1s ease;
  }
  .btn-send-pill.ready {
    background: var(--accent-bright);
    color: #ffffff;
    box-shadow: 0 2px 12px rgba(29, 155, 240, 0.35);
  }
  .btn-send-pill:hover { opacity: 0.92; }
  .btn-send-pill:active { transform: scale(0.94); }

  .btn-stop-pill {
    width: 32px;
    height: 32px;
    flex: 0 0 32px;
    border-radius: 50%;
    border: none;
    background: #ffffff;
    color: #111111;
    cursor: pointer;
    display: none;
    align-items: center;
    justify-content: center;
    box-shadow: 0 2px 10px rgba(255, 255, 255, 0.16);
    transition: transform 0.1s ease, opacity 0.15s ease;
  }
  .btn-stop-pill:hover { opacity: 0.9; }
  .btn-stop-pill:active { transform: scale(0.94); }

  /* Settings Overlay Panel */
  .settings-overlay {
    position: fixed;
    inset: 0;
    background: var(--vscode-sideBar-background, #141417);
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
    border-radius: 7px;
    padding: 6px 8px;
    font-family: inherit;
    font-size: 12px;
    outline: none;
  }
  .field input:focus,
  .field select:focus {
    border-color: var(--vscode-focusBorder, var(--accent-bright));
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
    </div>
  </div>

  <div id="approvalHost"></div>
  <div class="statusline" id="statusline"></div>

  <div class="composer-wrap">
    <button class="scroll-bottom-btn" id="btnScrollBottom" title="Scroll to bottom">
      <svg class="ui-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>
    </button>

    <div class="plus-menu" id="plusMenu">
      <button class="menu-item" id="actAttachImg"><span>Attach image(s)</span><span class="hint">img</span></button>
      <button class="menu-item" id="actSelection"><span>Attach editor selection</span><span class="hint">@sel</span></button>
      <button class="menu-item" id="actSearch"><span>Free web search</span><span class="hint">web</span></button>
      <button class="menu-item" id="actMode"><span>Cycle autonomy mode</span><span class="hint" id="modeHint">SAFE</span></button>
      <button class="menu-item" id="actUndo"><span>Undo last checkpoint</span><span class="hint">revert</span></button>
      <button class="menu-item" id="actSettings"><span>Provider, API Key & Settings</span><span class="hint">cfg</span></button>
      <button class="menu-item" id="actNew"><span>New session</span><span class="hint">clear</span></button>
    </div>

    <div class="model-menu" id="modelMenu">
      <div class="model-menu-head">
        <span id="modelMenuProvider">Models</span>
        <div class="model-menu-actions">
          <button class="mini-icon-btn" id="btnRefreshModels" title="Refresh models from endpoint">
            <svg class="ui-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>
          </button>
          <button class="mini-icon-btn" id="btnModelMenuSettings" title="Configure Provider & API Key">
            <svg class="ui-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>
          </button>
        </div>
      </div>
      <input class="model-filter" id="modelFilterInput" type="text" placeholder="Filter models..." />
      <div class="model-list" id="modelList">
        <div class="model-empty">Loading models from endpoint...</div>
      </div>
    </div>

    <div class="composer-box" id="composerBox">
      <input type="file" id="imgFileInput" accept="image/*" multiple style="display:none;" />
      <div class="pending-images-strip" id="pendingImagesStrip"></div>
      <textarea id="promptInput" rows="1" placeholder="Ask anything or paste images..."></textarea>
      <div class="composer-toolbar">
        <div class="composer-left">
          <button class="icon-circle btn-plus" id="btnPlus" title="Actions & Settings">
            <svg class="ui-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
          </button>
          <button class="model-pill" id="btnModelQuick" title="Switch model from endpoint">
            <span class="model-chip-label" id="modelChipLabel">gemini-2.5</span>
            <span class="caret"><svg class="ui-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span>
          </button>
        </div>
        <div class="composer-right">
          <button class="mode-pill" id="btnModeQuick" title="Cycle autonomy mode">
            <span id="modeQuickLabel">Safe</span>
            <span class="caret"><svg class="ui-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span>
          </button>
          <button class="btn-send-pill" id="btnSend" title="Send (Enter)">
            <svg class="ui-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>
          </button>
          <button class="btn-stop-pill" id="btnStop" title="Stop turn">
            <svg class="ui-ico ui-ico-fill" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- Built-in Settings Drawer -->
  <div class="settings-overlay" id="settingsPanel">
    <div class="settings-head">
      <span>Agent Configuration</span>
      <button class="btn-secondary" id="btnCloseSettings" style="padding:3px 10px;font-size:11px;">Close</button>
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
          <button type="button" class="mini-icon-btn" id="btnFetchSettingsModels" title="Fetch models from configured endpoint">Fetch models <svg class="ui-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg></button>
        </label>
        <input id="cfgModel" type="text" placeholder="gemini-2.5-flash" />
        <select id="cfgModelSelect" style="display:none;margin-top:4px;"></select>
      </div>

      <div class="field">
        <label for="cfgContextPreset">
          <span>Context Length (80% Auto-Compact)</span>
          <span class="key-status" id="ctxDetectedHint" style="color:var(--vscode-foreground);opacity:0.65;">Auto</span>
        </label>
        <select id="cfgContextPreset">
          <option value="auto">Auto / Detected for model</option>
          <option value="32768">32K (32,768 tokens)</option>
          <option value="65536">64K (65,536 tokens)</option>
          <option value="131072">128K (131,072 tokens)</option>
          <option value="262144">256K (262,144 tokens)</option>
          <option value="524288">512K (524,288 tokens)</option>
          <option value="1000000">1M (1,000,000 tokens)</option>
          <option value="custom">Custom (exact token count)</option>
        </select>
        <input id="cfgContextCustom" type="number" min="1024" step="1024" placeholder="Enter exact tokens (e.g. 200000)" style="display:none;margin-top:4px;" />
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
        <input id="cfgMaxSteps" type="number" min="1" max="200" value="60" />
      </div>

      <div class="check-row">
        <label for="cfgGrounding">GroundAnchor Verification Audit</label>
        <input id="cfgGrounding" type="checkbox" checked />
      </div>
      <div class="check-row">
        <label for="cfgGovernor">LoopGovernor Anti-Thrash Breaker</label>
        <input id="cfgGovernor" type="checkbox" checked />
      </div>

      <div class="field" style="margin-top:6px;padding-top:10px;border-top:1px solid var(--border);">
        <label>
          <span>MCP Servers (~/.frontier/mcp.json)</span>
          <span style="display:inline-flex;gap:4px;">
            <button type="button" class="mini-icon-btn" id="btnReloadMcp" title="Reload MCP servers">Reload</button>
            <button type="button" class="mini-icon-btn" id="btnOpenMcpJson" title="Open mcp.json in editor">Edit JSON</button>
          </span>
        </label>
        <div id="mcpServerList" style="display:flex;flex-direction:column;gap:5px;font-size:11px;"></div>
        <div style="display:grid;grid-template-columns:1fr 1.6fr auto;gap:5px;margin-top:4px;">
          <input id="mcpNewName" type="text" placeholder="name (e.g. docs)" />
          <input id="mcpNewTarget" type="text" placeholder="npx ... or https://..." />
          <button type="button" class="mini-icon-btn" id="btnAddMcp">Add</button>
        </div>
      </div>
    </div>
    <div class="settings-foot">
      <button class="btn-secondary" id="btnCancelSettings">Cancel</button>
      <button class="btn-primary" id="btnSaveSettings">Save Configuration</button>
    </div>
  </div>

  <div class="img-lightbox" id="imgLightbox">
    <img id="imgLightboxImg" alt="Preview" />
    <div class="img-lightbox-bar">
      <button type="button" class="btn-secondary" id="btnLbPrev">Prev</button>
      <span id="imgLightboxCount">1 / 1</span>
      <button type="button" class="btn-secondary" id="btnLbNext">Next</button>
      <button type="button" class="btn-primary" id="btnLbClose">Close</button>
    </div>
  </div>

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const feed = document.getElementById("feed");
  const promptInput = document.getElementById("promptInput");
  const statusline = document.getElementById("statusline");
  const approvalHost = document.getElementById("approvalHost");
  const btnScrollBottom = document.getElementById("btnScrollBottom");
  const plusMenu = document.getElementById("plusMenu");
  const modelMenu = document.getElementById("modelMenu");
  const modelList = document.getElementById("modelList");
  const modelFilterInput = document.getElementById("modelFilterInput");
  const modelMenuProvider = document.getElementById("modelMenuProvider");
  const modelChipLabel = document.getElementById("modelChipLabel");
  const modeHint = document.getElementById("modeHint");
  const modeQuickLabel = document.getElementById("modeQuickLabel");
  const btnPlus = document.getElementById("btnPlus");
  const btnModelQuick = document.getElementById("btnModelQuick");
  const btnModeQuick = document.getElementById("btnModeQuick");
  const btnSend = document.getElementById("btnSend");
  const btnStop = document.getElementById("btnStop");
  const settingsPanel = document.getElementById("settingsPanel");

  const cfgProvider = document.getElementById("cfgProvider");
  const cfgModel = document.getElementById("cfgModel");
  const cfgModelSelect = document.getElementById("cfgModelSelect");
  const cfgContextPreset = document.getElementById("cfgContextPreset");
  const cfgContextCustom = document.getElementById("cfgContextCustom");
  const ctxDetectedHint = document.getElementById("ctxDetectedHint");
  const cfgApiKey = document.getElementById("cfgApiKey");
  const cfgApiBase = document.getElementById("cfgApiBase");
  const cfgMode = document.getElementById("cfgMode");
  const cfgMaxSteps = document.getElementById("cfgMaxSteps");
  const cfgGrounding = document.getElementById("cfgGrounding");
  const cfgGovernor = document.getElementById("cfgGovernor");
  const mcpServerList = document.getElementById("mcpServerList");
  const mcpNewName = document.getElementById("mcpNewName");
  const mcpNewTarget = document.getElementById("mcpNewTarget");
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

  let activeTurn = null;
  let workingTimer = null;
  const activeTypewriters = new Set();
  const pendingImagesStrip = document.getElementById("pendingImagesStrip");
  const composerBox = document.getElementById("composerBox");
  const imgFileInput = document.getElementById("imgFileInput");
  const imgLightbox = document.getElementById("imgLightbox");
  const imgLightboxImg = document.getElementById("imgLightboxImg");
  const imgLightboxCount = document.getElementById("imgLightboxCount");
  let pendingImages = [];
  let lightboxImages = [];
  let lightboxIndex = 0;
  let savedKeyMap = {};
  let availableModels = [];
  let modelContextMap = {};
  let savedContextLimits = {};
  let discoveredContextLimits = {};
  let activeContextLength = 128000;
  let currentModel = "gemini-2.5-flash";
  let currentProvider = "gemini";
  let modelsError = "";
  let modelsLoading = false;

  function inferClientCtx(prov, mod) {
    const p = String(prov || "").toLowerCase();
    const m = String(mod || "").toLowerCase();
    if (m.indexOf("gemini") !== -1 || p === "gemini") return m.indexOf("1.5-pro") !== -1 ? 2000000 : 1000000;
    if (m.indexOf("glm-5") !== -1 || m.indexOf("glm5") !== -1 || m.indexOf("gpt-4.1") !== -1) return 1000000;
    if (m.indexOf("claude") !== -1 || p === "anthropic") return m.indexOf("1m") !== -1 ? 1000000 : 200000;
    if (m.indexOf("gpt-5") !== -1) return 400000;
    if (/^(?:o1|o3|o4)/.test(m) || m.indexOf("/o1") !== -1 || m.indexOf("/o3") !== -1 || m.indexOf("/o4") !== -1) return 200000;
    if (m.indexOf("mistral") !== -1 || m.indexOf("codestral") !== -1 || m.indexOf("nemotron") !== -1 || m.indexOf("qwen3") !== -1) return 262144;
    if (m.indexOf("llama-4") !== -1 || m.indexOf("scout") !== -1 || m.indexOf("maverick") !== -1) return 512000;
    if (m.indexOf("qwen2.5") !== -1 || m.indexOf("grok") !== -1) return 131072;
    if (p === "ollama") return 32768;
    return 128000;
  }

  function formatCtxBadge(tok) {
    const n = Number(tok || 0);
    if (!n || n < 1024) return "";
    if (n >= 1000000 && n % 1000000 === 0) return (n / 1000000) + "M";
    if (n === 262144) return "262K";
    if (n === 131072) return "128K";
    if (n === 65536) return "64K";
    if (n === 32768) return "32K";
    if (n === 524288) return "512K";
    if (n >= 1000) return Math.round(n / 1000) + "K";
    return String(n);
  }

  function lookupDetectedCtx(prov, mod) {
    const k = String(prov || "").toLowerCase() + ":" + String(mod || "").trim();
    return modelContextMap[mod] || discoveredContextLimits[k] || discoveredContextLimits[mod] || inferClientCtx(prov, mod);
  }

  function syncSettingsContextUi(prov, mod, explicitUserVal) {
    const k = String(prov || "").toLowerCase() + ":" + String(mod || "").trim();
    const userVal = explicitUserVal !== undefined ? explicitUserVal : (savedContextLimits[k] || savedContextLimits[mod] || 0);
    const detected = lookupDetectedCtx(prov, mod);
    if (ctxDetectedHint) ctxDetectedHint.textContent = "Detected: " + formatCtxBadge(detected);
    if (!userVal) {
      cfgContextPreset.value = "auto";
      cfgContextCustom.style.display = "none";
      return;
    }
    const presetOpts = ["32768", "65536", "131072", "262144", "524288", "1000000"];
    const sVal = String(userVal);
    if (presetOpts.indexOf(sVal) !== -1) {
      cfgContextPreset.value = sVal;
      cfgContextCustom.style.display = "none";
    } else {
      cfgContextPreset.value = "custom";
      cfgContextCustom.value = sVal;
      cfgContextCustom.style.display = "block";
    }
  }

  const BT = String.fromCharCode(96);
  const FENCE = BT + BT + BT;

  function removeEmptyState() {
    const el = document.getElementById("emptyState");
    if (el) el.remove();
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  const NL = String.fromCharCode(10);
  const CR = String.fromCharCode(13);

  function isLikelyFilePath(token) {
    const t = String(token || "").trim();
    if (!t || t.length > 220 || /\\s/.test(t) || t.includes("://")) return false;
    return /^(?:[a-zA-Z]:[\\\\/]|\\/|\\.\\.?[\\\\/])?[^<>:"|?*]+\\.[a-zA-Z0-9]{1,10}(?::\\d+(?::\\d+)?)?$/.test(t);
  }

  function renderInlineMd(text) {
    let out = escapeHtml(text).split(CR).join("");
    const inlineCodeRe = new RegExp(BT + "([^" + BT + NL + "]+)" + BT, "g");
    const boldRe = new RegExp("\\\\*\\\\*([^*" + NL + "]+)\\\\*\\\\*", "g");
    out = out.replace(inlineCodeRe, (_m, inner) => {
      if (isLikelyFilePath(inner)) {
        return "<code class='inline-code file-link' data-open-path='" + inner + "' title='Open in VS Code editor'>" + inner + "</code>";
      }
      return "<code class='inline-code'>" + inner + "</code>";
    });
    out = out.replace(boldRe, "<strong>$1</strong>");
    return out
      .split(NL + NL)
      .map((para) => "<p>" + para.split(NL).join("<br/>") + "</p>")
      .join("");
  }

  function renderMarkdownLite(raw) {
    const clean = String(raw ?? "").split(CR).join("");
    const parts = clean.split(FENCE);
    let html = "";
    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 0) {
        if (parts[i]) html += renderInlineMd(parts[i]);
      } else {
        const nlIdx = parts[i].indexOf(NL);
        const code = nlIdx !== -1 && /^[a-zA-Z0-9_+-]{0,20}$/.test(parts[i].slice(0, nlIdx).trim())
          ? parts[i].slice(nlIdx + 1)
          : parts[i];
        const trimmedCode = code.endsWith(NL) ? code.slice(0, -1) : code;
        html += "<pre class='code-block'><code>" + escapeHtml(trimmedCode) + "</code></pre>";
      }
    }
    return html || renderInlineMd(clean);
  }

  function updateScrollBottomBtn() {
    if (!btnScrollBottom) return;
    const dist = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
    btnScrollBottom.classList.toggle("visible", dist > 70);
  }

  function scrollToBottomIfNear(force) {
    if (force || feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120) {
      feed.scrollTop = feed.scrollHeight;
    }
    updateScrollBottomBtn();
  }

  feed.addEventListener("scroll", updateScrollBottomBtn);
  feed.addEventListener("click", (e) => {
    const linkEl = e.target && e.target.closest ? e.target.closest("[data-open-path]") : null;
    if (!linkEl) return;
    const targetPath = linkEl.getAttribute("data-open-path");
    if (!targetPath) return;
    e.preventDefault();
    e.stopPropagation();
    vscode.postMessage({ type: "openFile", path: targetPath });
  });
  btnScrollBottom.addEventListener("click", () => {
    feed.scrollTo({ top: feed.scrollHeight, behavior: "smooth" });
  });

  function typewriteMarkdown(el, rawText, onComplete) {
    const full = String(rawText ?? "");
    if (!full) {
      el.innerHTML = "";
      if (onComplete) onComplete();
      return;
    }
    const step = Math.max(2, Math.ceil(full.length / 45));
    let idx = 0;
    const renderSlice = () => {
      const slice = full.slice(0, idx);
      el.innerHTML = renderMarkdownLite(slice) + (idx < full.length ? "<span class='type-caret'></span>" : "");
      scrollToBottomIfNear(false);
    };
    idx = Math.min(full.length, step);
    renderSlice();
    if (idx >= full.length) {
      if (onComplete) onComplete();
      return;
    }
    const timer = setInterval(() => {
      idx = Math.min(full.length, idx + step);
      renderSlice();
      if (idx >= full.length) {
        clearInterval(timer);
        activeTypewriters.delete(timer);
        if (onComplete) onComplete();
      }
    }, 12);
    activeTypewriters.add(timer);
  }

  function appendMessage(role, label, text, extraHtml, hostEl, images) {
    removeEmptyState();
    const div = document.createElement("div");
    div.className = "msg " + role + (label === "Error" ? " err-msg" : "");
    if (label) {
      const head = document.createElement("div");
      head.className = "msg-role";
      head.textContent = label;
      div.appendChild(head);
    }
    const body = document.createElement("div");
    if (role === "assistant" && label !== "Error") {
      body.className = "md-body";
      div.appendChild(body);
      (hostEl || feed).appendChild(div);
      typewriteMarkdown(body, text, () => {
        if (extraHtml) {
          const wrap = document.createElement("div");
          wrap.innerHTML = extraHtml;
          div.appendChild(wrap);
        }
        scrollToBottomIfNear(false);
      });
      return;
    } else if (role === "user") {
      const imgs = Array.isArray(images) ? images : [];
      if (imgs.length > 0) {
        const grid = document.createElement("div");
        grid.className = "msg-media-grid";
        grid.setAttribute("data-count", imgs.length > 4 ? "many" : String(imgs.length));
        const shown = imgs.slice(0, 4);
        shown.forEach((img, idx) => {
          const tile = document.createElement("button");
          tile.type = "button";
          tile.className = "msg-media-tile";
          const imgEl = document.createElement("img");
          imgEl.src = img.dataUrl;
          imgEl.alt = img.name || ("image " + (idx + 1));
          tile.appendChild(imgEl);
          if (idx === 3 && imgs.length > 4) {
            const more = document.createElement("div");
            more.className = "msg-media-more";
            more.textContent = "+" + (imgs.length - 4);
            tile.appendChild(more);
          }
          tile.addEventListener("click", () => openLightbox(imgs, idx));
          grid.appendChild(tile);
        });
        div.appendChild(grid);
      }
      if (text) {
        const isLong = String(text).length > 220 || String(text).split(NL).length > 5;
        body.className = "user-body" + (isLong ? " collapsed" : "");
        body.textContent = text;
        div.appendChild(body);
        if (isLong) {
          const toggleBtn = document.createElement("button");
          toggleBtn.type = "button";
          toggleBtn.className = "show-more-btn";
          toggleBtn.innerHTML = "<span>Show more</span>" + ICONS.chevDown;
          toggleBtn.addEventListener("click", () => {
            const collapsed = body.classList.toggle("collapsed");
            toggleBtn.innerHTML = "<span>" + (collapsed ? "Show more" : "Show less") + "</span>" + (collapsed ? ICONS.chevDown : ICONS.chevUp);
          });
          div.appendChild(toggleBtn);
        }
      }
      if (extraHtml) {
        const wrap = document.createElement("div");
        wrap.innerHTML = extraHtml;
        div.appendChild(wrap);
      }
      (hostEl || feed).appendChild(div);
      scrollToBottomIfNear(true);
      return;
    } else {
      body.textContent = text;
    }
    div.appendChild(body);
    if (extraHtml) {
      const wrap = document.createElement("div");
      wrap.innerHTML = extraHtml;
      div.appendChild(wrap);
    }
    (hostEl || feed).appendChild(div);
    scrollToBottomIfNear(false);
  }

  function stopWorkingTimer() {
    if (workingTimer) {
      clearInterval(workingTimer);
      workingTimer = null;
    }
    if (activeTurn && activeTurn.workingRow && activeTurn.workingRow.parentNode) {
      activeTurn.workingRow.remove();
    }
  }

  function startActiveTurn() {
    removeEmptyState();
    stopWorkingTimer();
    const root = document.createElement("div");
    root.className = "turn-block";
    const timeline = document.createElement("div");
    timeline.className = "timeline";
    const workingRow = document.createElement("div");
    workingRow.className = "working-row";
    workingRow.innerHTML = ICONS.orb + "<span class='working-label shimmer-text'>Thinking · 0s</span>";
    const workingLabel = workingRow.querySelector(".working-label");
    root.appendChild(timeline);
    root.appendChild(workingRow);
    feed.appendChild(root);

    const startedAt = Date.now();
    activeTurn = {
      root,
      timeline,
      workingRow,
      workingLabel,
      startedAt,
      currentStem: null,
      thoughts: [],
      chips: new Map()
    };
    workingTimer = setInterval(() => {
      if (!activeTurn || !activeTurn.workingLabel) return;
      const secs = Math.floor((Date.now() - activeTurn.startedAt) / 1000);
      activeTurn.workingLabel.textContent = "Working · " + secs + "s";
    }, 500);
    scrollToBottomIfNear(true);
  }

  function svgIco(paths, cls) {
    return "<svg class='ui-ico" + (cls ? " " + cls : "") + "' viewBox='0 0 24 24' aria-hidden='true'>" + paths + "</svg>";
  }

  const ICONS = {
    orb: "<span class='pulse-orb' aria-hidden='true'></span>",
    edit: svgIco("<path d='M12 20h9'/><path d='M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'/>"),
    file: svgIco("<path d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z'/><path d='M14 2v6h6'/><path d='M8 13h8'/><path d='M8 17h5'/>"),
    folder: svgIco("<path d='m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z'/><path d='m22 12.5-9.17 4.16a2 2 0 0 1-1.66 0L2 12.5'/><path d='m22 17.5-9.17 4.16a2 2 0 0 1-1.66 0L2 17.5'/>"),
    terminal: svgIco("<polyline points='16 18 22 12 16 6'/><polyline points='8 6 2 12 8 18'/>"),
    search: svgIco("<circle cx='11' cy='11' r='8'/><path d='m21 21-4.3-4.3'/>"),
    globe: svgIco("<circle cx='12' cy='12' r='10'/><path d='M2 12h20'/><path d='M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'/>"),
    chevRight: svgIco("<path d='m9 18 6-6-6-6'/>"),
    chevDown: svgIco("<path d='m6 9 6 6 6-6'/>"),
    chevUp: svgIco("<path d='m18 15-6-6-6 6'/>"),
    gear: svgIco("<circle cx='12' cy='12' r='3'/><path d='M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z'/>"),
    check: svgIco("<path d='M20 6 9 17l-5-5'/>"),
    circle: svgIco("<circle cx='12' cy='12' r='8'/>")
  };

  function formatToolMeta(toolName, args, diffStats, running) {
    const a = args || {};
    const targetRaw = String(a.path || a.query || a.url || ".");
    const shortTarget = targetRaw.split(/[/\\\\]/).pop() || targetRaw;
    if (toolName === "write_file") {
      return { iconHtml: running ? ICONS.orb : ICONS.edit, verb: running ? "Writing" : "Wrote", target: shortTarget, filePath: targetRaw, isCmd: false, diffStats };
    }
    if (toolName === "edit_file") {
      return { iconHtml: running ? ICONS.orb : ICONS.edit, verb: running ? "Editing" : "Edited", target: shortTarget, filePath: targetRaw, isCmd: false, diffStats };
    }
    if (toolName === "read_file") {
      return { iconHtml: ICONS.file, verb: running ? "Reading" : "Read", target: shortTarget, filePath: targetRaw, isCmd: false };
    }
    if (toolName === "list_dir") {
      return { iconHtml: ICONS.folder, verb: running ? "Listing" : "Listed", target: targetRaw || ".", isCmd: false };
    }
    if (toolName === "run_command") {
      return { iconHtml: ICONS.terminal, verb: running ? "Running" : "Ran", target: String(a.command || ""), isCmd: true };
    }
    if (toolName === "web_search") {
      return { iconHtml: ICONS.search, verb: running ? "Searching for" : "Searched for", target: String(a.query || ""), isCmd: false };
    }
    if (toolName === "web_scrape") {
      return { iconHtml: ICONS.globe, verb: running ? "Scraping" : "Scraped", target: String(a.url || ""), isCmd: false };
    }
    if (toolName === "browser_open") {
      return { iconHtml: ICONS.globe, verb: running ? "Opening" : "Opened", target: String(a.url || ""), isCmd: false };
    }
    if (toolName === "browser_snapshot") {
      return { iconHtml: ICONS.globe, verb: running ? "Snapshotting" : "Snapshotted", target: "page tree", isCmd: false };
    }
    if (toolName === "browser_act") {
      return { iconHtml: ICONS.globe, verb: running ? "Acting on" : "Acted on", target: String(a.ref || a.action || ""), isCmd: false };
    }
    if (toolName === "browser_screenshot") {
      return { iconHtml: ICONS.globe, verb: running ? "Capturing" : "Captured", target: "screenshot", isCmd: false };
    }
    if (toolName === "browser_eval") {
      return { iconHtml: ICONS.terminal, verb: running ? "Evaluating" : "Evaluated", target: String(a.js || "").slice(0, 40), isCmd: true };
    }
    return { iconHtml: ICONS.gear, verb: toolName, target: shortTarget, isCmd: false };
  }

  function buildChipSummaryHtml(meta, trace) {
    let html = "<span class='chip-icon'>" + meta.iconHtml + "</span>" +
      "<span class='chip-verb'>" + escapeHtml(meta.verb) + "</span>";
    if (meta.target) {
      if (meta.isCmd) {
        html += "<span class='chip-cmd' title='" + escapeHtml(meta.target) + "'>" + escapeHtml(meta.target) + "</span>";
      } else if (meta.filePath) {
        html += "<span class='chip-target file-link' data-open-path='" + escapeHtml(meta.filePath) + "' title='Open " + escapeHtml(meta.filePath) + " in editor'>" + escapeHtml(meta.target) + "</span>";
      } else {
        html += "<span class='chip-target' title='" + escapeHtml(meta.target) + "'>" + escapeHtml(meta.target) + "</span>";
      }
    }
    if (meta.diffStats) {
      if (meta.diffStats.added > 0) html += "<span class='chip-diff-add'>+" + meta.diffStats.added + "</span>";
      if (meta.diffStats.removed > 0) html += "<span class='chip-diff-del'>-" + meta.diffStats.removed + "</span>";
    }
    if (trace && !trace.success) {
      html += "<span class='chip-fail'>failed</span>";
    }
    return html;
  }

  function formatApprovalPreview(toolName, args) {
    const a = args || {};
    const limitPreview = (str, maxLen) => {
      const s = String(str ?? "");
      if (s.length <= maxLen) return s;
      return s.slice(0, maxLen) + NL + NL + "... [" + (s.length - maxLen) + " more chars omitted from preview]";
    };
    if (toolName === "write_file") {
      const content = String(a.content ?? "");
      const lines = content ? content.split(NL).length : 0;
      return {
        title: "Write " + (String(a.path || "file").split(/[/\\\\]/).pop() || "file"),
        meta: lines + " lines",
        body: "Path: " + String(a.path || "") + NL + "---" + NL + limitPreview(content, 6000)
      };
    }
    if (toolName === "edit_file") {
      const editsText = Array.isArray(a.edits)
        ? a.edits.map((e, i) => "#" + (i + 1) + " - " + String(e.target || "") + NL + "  + " + String(e.replacement || "")).join(NL + NL)
        : ("- " + String(a.target || "") + NL + NL + "+ " + String(a.replacement || ""));
      return {
        title: "Edit " + (String(a.path || "file").split(/[/\\\\]/).pop() || "file"),
        meta: "",
        body: "Path: " + String(a.path || "") + NL + "---" + NL + limitPreview(editsText, 6000)
      };
    }
    if (toolName === "run_command") {
      return {
        title: "Run command",
        meta: a.cwd ? String(a.cwd) : "",
        body: "$ " + String(a.command || "")
      };
    }
    return {
      title: "Approve " + String(toolName || "action"),
      meta: "",
      body: limitPreview(JSON.stringify(a, null, 2), 6000)
    };
  }

  function handleTimelineEvent(ev) {
    if (!activeTurn) startActiveTurn();
    if (ev.kind === "thought") {
      const det = document.createElement("details");
      det.className = "thought-item";
      const sum = document.createElement("summary");
      sum.innerHTML =
        "<span class='thought-label'>Thought for " + ev.durationSec + "s</span>" +
        "<span class='thought-chev'>" + ICONS.chevRight + "</span>";
      det.appendChild(sum);
      if (ev.preview) {
        const prev = document.createElement("div");
        prev.className = "thought-preview";
        prev.textContent = ev.preview;
        det.appendChild(prev);
      }
      activeTurn.timeline.appendChild(det);
      activeTurn.thoughts.push({ el: det, step: ev.step, secs: ev.durationSec });
      if (activeTurn.thoughts.length > 1) {
        const total = activeTurn.thoughts.length;
        activeTurn.thoughts.forEach((t, idx) => {
          const lbl = t.el.querySelector(".thought-label");
          if (lbl) lbl.textContent = "Thought (" + (idx + 1) + "/" + total + ") · " + t.secs + "s";
        });
      }
      if (ev.preview && ev.preview.length <= 420) {
        const narr = document.createElement("div");
        narr.className = "step-narration md-body";
        activeTurn.timeline.appendChild(narr);
        typewriteMarkdown(narr, ev.preview);
      }
      const stem = document.createElement("div");
      stem.className = "timeline-stem";
      activeTurn.timeline.appendChild(stem);
      activeTurn.currentStem = stem;
      scrollToBottomIfNear(false);
    } else if (ev.kind === "tasks") {
      let box = activeTurn.timeline.querySelector(".task-checklist");
      if (!box) {
        box = document.createElement("div");
        box.className = "task-checklist";
        activeTurn.timeline.appendChild(box);
      }
      box.innerHTML = "";
      (ev.tasks || []).forEach((t) => {
        const row = document.createElement("div");
        row.style.display = "flex";
        row.style.alignItems = "center";
        row.style.gap = "7px";
        const iconSpan = document.createElement("span");
        iconSpan.style.display = "inline-flex";
        if (t.status === "completed") {
          iconSpan.style.color = "#22c55e";
          iconSpan.innerHTML = ICONS.check;
        } else if (t.status === "in_progress") {
          iconSpan.innerHTML = ICONS.orb;
        } else {
          iconSpan.style.opacity = "0.45";
          iconSpan.innerHTML = ICONS.circle;
        }
        const lbl = document.createElement("span");
        lbl.textContent = String(t.title || "");
        if (t.status === "completed") lbl.style.opacity = "0.68";
        else if (t.status === "in_progress") {
          lbl.style.fontWeight = "600";
          lbl.className = "shimmer-text";
        }
        row.appendChild(iconSpan);
        row.appendChild(lbl);
        box.appendChild(row);
      });
      scrollToBottomIfNear(false);
    } else if (ev.kind === "tool_start") {
      const parent = activeTurn.currentStem || activeTurn.timeline;
      const chip = document.createElement("details");
      chip.className = "tool-chip running";
      const sum = document.createElement("summary");
      const meta = formatToolMeta(ev.toolName, ev.args, ev.diffStats, true);
      sum.innerHTML = buildChipSummaryHtml(meta, null);
      chip.appendChild(sum);
      parent.appendChild(chip);
      activeTurn.chips.set(ev.id, chip);
      scrollToBottomIfNear(false);
    } else if (ev.kind === "tool_done") {
      let chip = activeTurn.chips.get(ev.id);
      if (!chip) {
        const parent = activeTurn.currentStem || activeTurn.timeline;
        chip = document.createElement("details");
        chip.appendChild(document.createElement("summary"));
        parent.appendChild(chip);
      }
      chip.className = "tool-chip";
      const sum = chip.querySelector("summary");
      const meta = formatToolMeta(ev.trace.toolName, ev.trace.args, ev.diffStats, false);
      sum.innerHTML = buildChipSummaryHtml(meta, ev.trace);
      let pre = chip.querySelector("pre");
      if (!pre) {
        pre = document.createElement("pre");
        chip.appendChild(pre);
      }
      pre.textContent = JSON.stringify(ev.trace.args, null, 2) + "\\n\\n" + (ev.trace.outputPreview || "");
      scrollToBottomIfNear(false);
    }
  }

  function openLightbox(imgs, startIdx) {
    lightboxImages = imgs || [];
    if (lightboxImages.length === 0) return;
    lightboxIndex = Math.max(0, Math.min(startIdx || 0, lightboxImages.length - 1));
    renderLightbox();
    imgLightbox.classList.add("open");
  }

  function renderLightbox() {
    const item = lightboxImages[lightboxIndex];
    if (!item) return;
    imgLightboxImg.src = item.dataUrl;
    imgLightboxCount.textContent = (lightboxIndex + 1) + " / " + lightboxImages.length;
  }

  function renderPendingImages() {
    if (!pendingImagesStrip) return;
    pendingImagesStrip.innerHTML = "";
    pendingImagesStrip.classList.toggle("has-items", pendingImages.length > 0);
    pendingImages.forEach((img, idx) => {
      const wrap = document.createElement("div");
      wrap.className = "pending-thumb";
      const el = document.createElement("img");
      el.src = img.dataUrl;
      el.alt = img.name || "pasted image";
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "pending-thumb-remove";
      rm.textContent = "x";
      rm.title = "Remove image";
      rm.addEventListener("click", () => {
        pendingImages.splice(idx, 1);
        renderPendingImages();
        autoResize();
      });
      wrap.appendChild(el);
      wrap.appendChild(rm);
      pendingImagesStrip.appendChild(wrap);
    });
    btnSend.classList.toggle("ready", promptInput.value.trim().length > 0 || pendingImages.length > 0);
  }

  function ingestImageFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && String(f.type || "").startsWith("image/"));
    if (files.length === 0) return false;
    files.forEach((file) => {
      if (pendingImages.length >= 12) return;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        const comma = dataUrl.indexOf(",");
        if (comma === -1) return;
        const b64 = dataUrl.slice(comma + 1);
        const mime = file.type || "image/png";
        pendingImages.push({ mimeType: mime, data: b64, dataUrl, name: file.name || "image.png" });
        renderPendingImages();
      };
      reader.readAsDataURL(file);
    });
    return true;
  }

  function autoResize() {
    promptInput.style.height = "24px";
    const nextH = Math.min(136, promptInput.scrollHeight);
    promptInput.style.height = nextH + "px";
    promptInput.style.overflowY = promptInput.scrollHeight > 136 ? "auto" : "hidden";
    btnSend.classList.toggle("ready", promptInput.value.trim().length > 0 || pendingImages.length > 0);
  }

  function submitPrompt() {
    const text = promptInput.value.trim();
    const imgs = pendingImages.slice();
    if (!text && imgs.length === 0) return;
    plusMenu.classList.remove("open");
    modelMenu.classList.remove("open");
    appendMessage("user", "", text, "", feed, imgs);
    startActiveTurn();
    promptInput.value = "";
    pendingImages = [];
    renderPendingImages();
    autoResize();
    btnSend.style.display = "none";
    btnStop.style.display = "inline-flex";
    vscode.postMessage({
      type: "runPrompt",
      prompt: text,
      images: imgs.map((i) => ({ mimeType: i.mimeType, data: i.data }))
    });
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
    const hdrCtx = formatCtxBadge(activeContextLength || lookupDetectedCtx(currentProvider, currentModel));
    modelMenuProvider.textContent = (currentProvider || "provider").toUpperCase() + " models" + (hdrCtx ? " · " + hdrCtx : "");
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
      cfgLink.innerHTML = "Configure Provider &amp; Endpoint " + ICONS.gear;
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
      const rightSpan = document.createElement("span");
      rightSpan.style.display = "inline-flex";
      rightSpan.style.alignItems = "center";
      rightSpan.style.gap = "6px";
      rightSpan.style.flexShrink = "0";
      const provKey = String(currentProvider || "").toLowerCase() + ":" + m;
      const knownCtx = savedContextLimits[provKey] || savedContextLimits[m] || modelContextMap[m] || discoveredContextLimits[provKey] || inferClientCtx(currentProvider, m);
      const badge = formatCtxBadge(knownCtx);
      if (badge) {
        const ctxEl = document.createElement("span");
        ctxEl.style.fontSize = "10px";
        ctxEl.style.opacity = "0.65";
        ctxEl.textContent = badge;
        rightSpan.appendChild(ctxEl);
      }
      const checkSpan = document.createElement("span");
      checkSpan.innerHTML = m === currentModel ? ICONS.check : "";
      rightSpan.appendChild(checkSpan);
      btn.appendChild(nameSpan);
      btn.appendChild(rightSpan);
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
  promptInput.addEventListener("paste", (e) => {
    const dt = e.clipboardData;
    if (!dt) return;
    const files = [];
    if (dt.items) {
      Array.from(dt.items).forEach((it) => {
        if (it.kind === "file" && String(it.type || "").startsWith("image/")) {
          const f = it.getAsFile();
          if (f) files.push(f);
        }
      });
    } else if (dt.files) {
      files.push(...Array.from(dt.files));
    }
    if (files.length > 0 && ingestImageFiles(files)) {
      e.preventDefault();
    }
  });
  composerBox.addEventListener("dragover", (e) => {
    e.preventDefault();
  });
  composerBox.addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files) {
      ingestImageFiles(e.dataTransfer.files);
    }
  });
  imgFileInput.addEventListener("change", () => {
    if (imgFileInput.files) ingestImageFiles(imgFileInput.files);
    imgFileInput.value = "";
  });
  document.getElementById("btnLbClose").addEventListener("click", () => imgLightbox.classList.remove("open"));
  document.getElementById("btnLbPrev").addEventListener("click", () => {
    if (lightboxImages.length > 0) {
      lightboxIndex = (lightboxIndex - 1 + lightboxImages.length) % lightboxImages.length;
      renderLightbox();
    }
  });
  document.getElementById("btnLbNext").addEventListener("click", () => {
    if (lightboxImages.length > 0) {
      lightboxIndex = (lightboxIndex + 1) % lightboxImages.length;
      renderLightbox();
    }
  });
  imgLightbox.addEventListener("click", (e) => {
    if (e.target === imgLightbox) imgLightbox.classList.remove("open");
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && imgLightbox.classList.contains("open")) {
      imgLightbox.classList.remove("open");
    }
  });
  document.getElementById("actAttachImg").addEventListener("click", () => {
    plusMenu.classList.remove("open");
    imgFileInput.click();
  });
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

  btnModeQuick.addEventListener("click", (e) => {
    e.stopPropagation();
    plusMenu.classList.remove("open");
    modelMenu.classList.remove("open");
    vscode.postMessage({ type: "cycleMode" });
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
      syncSettingsContextUi(cfgProvider.value, cfgModel.value);
    }
  });
  cfgModel.addEventListener("input", () => {
    syncSettingsContextUi(cfgProvider.value, cfgModel.value);
  });
  cfgContextPreset.addEventListener("change", () => {
    cfgContextCustom.style.display = cfgContextPreset.value === "custom" ? "block" : "none";
  });

  document.addEventListener("click", (e) => {
    if (!plusMenu.contains(e.target) && !btnPlus.contains(e.target)) {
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
    activeTypewriters.forEach((t) => clearInterval(t));
    activeTypewriters.clear();
    pendingImages = [];
    renderPendingImages();
    imgLightbox.classList.remove("open");
    feed.innerHTML =
      '<div class="empty-state" id="emptyState">' +
        '<div class="empty-title">What are we building today?</div>' +
      '</div>';
    statusline.textContent = "";
    updateScrollBottomBtn();
  }

  cfgProvider.addEventListener("change", () => {
    const prov = cfgProvider.value;
    cfgModel.value = DEFAULT_MODELS[prov] || "";
    cfgModelSelect.style.display = "none";
    updateKeyStatusLabel(prov);
    syncSettingsContextUi(prov, cfgModel.value);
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
    let chosenCtx = 0;
    if (cfgContextPreset.value === "custom") {
      chosenCtx = Number(cfgContextCustom.value) || 0;
    } else if (cfgContextPreset.value !== "auto") {
      chosenCtx = Number(cfgContextPreset.value) || 0;
    }
    vscode.postMessage({
      type: "saveSettings",
      provider: cfgProvider.value,
      model: cfgModel.value.trim() || DEFAULT_MODELS[cfgProvider.value] || "",
      apiKey: cfgApiKey.value.trim(),
      apiBase: cfgApiBase.value.trim(),
      mode: cfgMode.value,
      maxSteps: Number(cfgMaxSteps.value) || 60,
      enableGrounding: cfgGrounding.checked,
      enableLoopGovernor: cfgGovernor.checked,
      contextLength: chosenCtx
    });
    closeSettings();
  });

  function renderMcpServers(servers) {
    if (!mcpServerList) return;
    mcpServerList.innerHTML = "";
    if (!Array.isArray(servers) || servers.length === 0) {
      const emp = document.createElement("div");
      emp.style.opacity = "0.65";
      emp.textContent = "No MCP servers configured yet.";
      mcpServerList.appendChild(emp);
      return;
    }
    servers.forEach((srv) => {
      const row = document.createElement("div");
      row.style.display = "flex";
      row.style.alignItems = "center";
      row.style.justifyContent = "space-between";
      row.style.gap = "6px";
      row.style.padding = "5px 7px";
      row.style.borderRadius = "6px";
      row.style.border = "1px solid var(--border)";
      row.style.background = "var(--vscode-input-background)";
      const left = document.createElement("div");
      left.style.minWidth = "0";
      left.style.overflow = "hidden";
      left.style.textOverflow = "ellipsis";
      left.style.whiteSpace = "nowrap";
      const stTxt = srv.disabled ? "disabled" : (srv.connected ? srv.toolCount + " tools" : "error");
      left.innerHTML = "<strong>" + escapeHtml(srv.name) + "</strong> <span style='opacity:0.7'>(" + escapeHtml(srv.transport) + " / " + escapeHtml(stTxt) + ")</span>";
      const right = document.createElement("div");
      right.style.display = "inline-flex";
      right.style.gap = "4px";
      const tBtn = document.createElement("button");
      tBtn.type = "button";
      tBtn.className = "mini-icon-btn";
      tBtn.textContent = srv.disabled ? "Enable" : "Disable";
      tBtn.addEventListener("click", () => {
        vscode.postMessage({ type: "toggleMcpServer", name: srv.name, disabled: !srv.disabled });
      });
      const rBtn = document.createElement("button");
      rBtn.type = "button";
      rBtn.className = "mini-icon-btn";
      rBtn.textContent = "Remove";
      rBtn.addEventListener("click", () => {
        vscode.postMessage({ type: "removeMcpServer", name: srv.name });
      });
      right.appendChild(tBtn);
      right.appendChild(rBtn);
      row.appendChild(left);
      row.appendChild(right);
      mcpServerList.appendChild(row);
    });
  }

  document.getElementById("btnReloadMcp")?.addEventListener("click", () => {
    vscode.postMessage({ type: "reloadMcpServers" });
  });
  document.getElementById("btnOpenMcpJson")?.addEventListener("click", () => {
    vscode.postMessage({ type: "openMcpConfig" });
  });
  document.getElementById("btnAddMcp")?.addEventListener("click", () => {
    const name = (mcpNewName?.value || "").trim();
    const target = (mcpNewTarget?.value || "").trim();
    if (!name || !target) return;
    vscode.postMessage({ type: "addMcpServer", name, target });
    mcpNewName.value = "";
    mcpNewTarget.value = "";
  });

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (msg.type === "state") {
      currentProvider = msg.provider || "gemini";
      currentModel = msg.model || DEFAULT_MODELS[currentProvider] || "gemini-2.5-flash";
      const shortModel = currentModel.replace(/-latest$/, "");
      modelChipLabel.textContent = shortModel;
      const modeVal = String(msg.mode || "safe");
      if (modeHint) modeHint.textContent = modeVal.toUpperCase();
      if (modeQuickLabel) modeQuickLabel.textContent = modeVal.charAt(0).toUpperCase() + modeVal.slice(1).toLowerCase();
      if (modelMenu.classList.contains("open")) renderModelMenu();
    } else if (msg.type === "modelsList") {
      modelsLoading = false;
      currentProvider = msg.provider || currentProvider;
      if (msg.currentModel) currentModel = msg.currentModel;
      availableModels = Array.isArray(msg.models) ? msg.models : [];
      modelContextMap = msg.modelContextMap || {};
      modelsError = msg.error || "";
      renderModelMenu();
      syncSettingsModelSelect();
      syncSettingsContextUi(cfgProvider.value, cfgModel.value);
    } else if (msg.type === "openSettingsPanel") {
      openSettings();
    } else if (msg.type === "settingsData") {
      cfgProvider.value = msg.provider || "gemini";
      cfgModel.value = msg.model || DEFAULT_MODELS[cfgProvider.value] || "";
      cfgApiBase.value = msg.apiBase || "";
      cfgMode.value = msg.mode || "safe";
      cfgMaxSteps.value = String(msg.maxSteps ?? 60);
      cfgGrounding.checked = msg.enableGrounding !== false;
      cfgGovernor.checked = msg.enableLoopGovernor !== false;
      savedKeyMap = msg.savedKeys || {};
      savedContextLimits = msg.savedContextLimits || {};
      discoveredContextLimits = msg.discoveredContextLimits || {};
      if (msg.contextLength) activeContextLength = Number(msg.contextLength);
      updateKeyStatusLabel(cfgProvider.value);
      syncSettingsContextUi(cfgProvider.value, cfgModel.value, msg.userContextOverride || 0);
      renderMcpServers(msg.mcpServers || []);
    } else if (msg.type === "resetFeed") {
      stopWorkingTimer();
      activeTurn = null;
      resetChatFeed();
    } else if (msg.type === "timeline") {
      handleTimelineEvent(msg.event);
    } else if (msg.type === "status") {
      statusline.textContent = msg.text;
    } else if (msg.type === "toolTrace") {
      statusline.textContent = msg.trace.toolName + (msg.trace.success ? " · ok" : " · failed");
    } else if (msg.type === "approvalRequest") {
      const prevInfo = formatApprovalPreview(msg.toolName, msg.args);
      const box = document.createElement("div");
      box.className = "approval";
      box.innerHTML =
        "<div class='approval-head'>" +
          "<span class='approval-title'>" + escapeHtml(prevInfo.title) + "</span>" +
          "<span class='approval-meta'>" +
            (prevInfo.meta ? "<span>" + escapeHtml(prevInfo.meta) + "</span>" : "") +
            "<button type='button' class='mini-icon-btn' id='approveExpandBtn'>Expand</button>" +
          "</span>" +
        "</div>" +
        "<pre class='approval-preview'>" + escapeHtml(prevInfo.body) + "</pre>" +
        "<div class='approval-actions'>" +
          "<button type='button' class='btn-secondary' id='approveNo'>Reject</button>" +
          "<button type='button' class='btn-primary' id='approveYes'>Approve</button>" +
        "</div>";
      approvalHost.innerHTML = "";
      approvalHost.appendChild(box);
      const expBtn = box.querySelector("#approveExpandBtn");
      expBtn.addEventListener("click", () => {
        const exp = box.classList.toggle("expanded");
        expBtn.textContent = exp ? "Compact" : "Expand";
      });
      box.querySelector("#approveYes").addEventListener("click", () => {
        approvalHost.innerHTML = "";
        vscode.postMessage({ type: "approvalResponse", id: msg.id, approved: true });
      });
      box.querySelector("#approveNo").addEventListener("click", () => {
        approvalHost.innerHTML = "";
        vscode.postMessage({ type: "approvalResponse", id: msg.id, approved: false });
      });
    } else if (msg.type === "askUserRequest") {
      if (!activeTurn) startActiveTurn();
      const card = document.createElement("div");
      card.style.padding = "10px 12px";
      card.style.borderRadius = "12px";
      card.style.border = "1px solid rgba(29, 155, 240, 0.42)";
      card.style.background = "rgba(29, 155, 240, 0.08)";
      card.style.display = "flex";
      card.style.flexDirection = "column";
      card.style.gap = "7px";
      const qTitle = document.createElement("div");
      qTitle.style.fontWeight = "600";
      qTitle.style.fontSize = "12px";
      qTitle.textContent = String(msg.question || "Choose an option:");
      card.appendChild(qTitle);
      const pillRow = document.createElement("div");
      pillRow.style.display = "flex";
      pillRow.style.flexWrap = "wrap";
      pillRow.style.gap = "6px";
      const finishChoice = (ans) => {
        Array.from(card.querySelectorAll("button, input")).forEach((el) => (el.disabled = true));
        const resNote = document.createElement("div");
        resNote.style.fontSize = "11px";
        resNote.style.opacity = "0.8";
        resNote.textContent = "Selected: " + ans;
        card.appendChild(resNote);
        vscode.postMessage({ type: "askUserResponse", id: msg.id, answer: ans });
      };
      (Array.isArray(msg.options) ? msg.options : []).forEach((opt) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn-secondary";
        b.style.borderRadius = "999px";
        b.style.padding = "4px 10px";
        b.style.fontSize = "11.5px";
        b.textContent = String(opt);
        b.addEventListener("click", () => finishChoice(String(opt)));
        pillRow.appendChild(b);
      });
      card.appendChild(pillRow);
      if (msg.allowCustom !== false) {
        const customRow = document.createElement("div");
        customRow.style.display = "flex";
        customRow.style.gap = "6px";
        const inp = document.createElement("input");
        inp.type = "text";
        inp.placeholder = "Or type a custom answer...";
        inp.style.flex = "1";
        inp.style.fontSize = "11.5px";
        inp.style.padding = "4px 8px";
        inp.style.borderRadius = "8px";
        inp.style.border = "1px solid var(--border)";
        inp.style.background = "var(--vscode-input-background)";
        inp.style.color = "var(--vscode-foreground)";
        const sendBtn = document.createElement("button");
        sendBtn.type = "button";
        sendBtn.className = "btn-primary";
        sendBtn.style.padding = "4px 12px";
        sendBtn.style.fontSize = "11.5px";
        sendBtn.textContent = "Submit";
        sendBtn.addEventListener("click", () => {
          const val = inp.value.trim();
          if (val) finishChoice(val);
        });
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && inp.value.trim()) {
            e.preventDefault();
            finishChoice(inp.value.trim());
          }
        });
        customRow.appendChild(inp);
        customRow.appendChild(sendBtn);
        card.appendChild(customRow);
      }
      activeTurn.timeline.appendChild(card);
      scrollToBottomIfNear(false);
    } else if (msg.type === "turnComplete") {
      btnSend.style.display = "inline-flex";
      btnStop.style.display = "none";
      statusline.textContent = "";
      stopWorkingTimer();

      let badgeHtml = "";
      if (msg.grounding) {
        const pct = Math.round(msg.grounding.score * 100);
        const cls = msg.grounding.isGrounded ? "audit-ok" : "audit-bad";
        badgeHtml = "<span class='audit-badge " + cls + "'>" +
          (msg.grounding.isGrounded ? "Grounded " : "Drift ") + pct + "%</span>";
      }
      const host = activeTurn ? activeTurn.root : feed;
      appendMessage("assistant", "", msg.answer, badgeHtml, host);
      activeTurn = null;
    } else if (msg.type === "error") {
      btnSend.style.display = "inline-flex";
      btnStop.style.display = "none";
      statusline.textContent = "";
      stopWorkingTimer();
      const host = activeTurn ? activeTurn.root : feed;
      appendMessage("assistant", "Error", msg.text, "", host);
      activeTurn = null;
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
