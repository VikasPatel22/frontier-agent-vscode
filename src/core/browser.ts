/** Zero-dependency Chromium Controller over Chrome DevTools Protocol (CDP :9222 or auto-detected Chrome/Edge). */

import { ChildProcess, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { AutonomyMode } from "./agentLoop.js";

const SNAPSHOT_JS = `(maxItems) => {
  const sel = 'a[href],button,input,textarea,select,[role="button"],[role="link"],[role="textbox"],[role="checkbox"],[role="tab"],[tabindex]';
  const nodes = Array.from(document.querySelectorAll(sel));
  const lines = [];
  let idx = 1;
  for (const el of nodes) {
    if (idx > (maxItems || 80)) break;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const ref = 'e' + idx++;
    el.setAttribute('data-frontier-ref', ref);
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'input' ? ('input[' + (el.type || 'text') + ']') : tag);
    const label = (
      el.getAttribute('aria-label') ||
      el.innerText ||
      el.textContent ||
      el.getAttribute('placeholder') ||
      el.getAttribute('name') ||
      el.getAttribute('value') ||
      ''
    ).replace(/\\s+/g, ' ').trim().slice(0, 80);
    let extra = '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      extra = el.value ? (' value=' + JSON.stringify(String(el.value).slice(0, 60))) : '';
    } else if (tag === 'a' && el.getAttribute('href')) {
      extra = ' href=' + JSON.stringify(String(el.getAttribute('href')).slice(0, 80));
    }
    lines.push('[' + ref + '] ' + role + ' ' + JSON.stringify(label) + extra);
  }
  const bodyTxt = (document.body ? (document.body.innerText || '') : '').replace(/\\s+/g, ' ').trim().slice(0, 600);
  return {
    title: document.title || '',
    url: location.href,
    count: lines.length,
    tree: lines.join('\\n'),
    textPreview: bodyTxt
  };
}`;

export function findSystemBrowser(): string | undefined {
  const candidates: string[] = [];
  if (process.platform === "win32") {
    const pf = process.env.ProgramFiles ?? "C:\\Program Files";
    const pf86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
    const local = process.env.LOCALAPPDATA ?? "";
    candidates.push(
      path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(local, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(local, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    );
  } else {
    for (const dir of ["/usr/bin", "/usr/local/bin", "/snap/bin"]) {
      for (const bin of ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"]) {
        candidates.push(path.join(dir, bin));
      }
    }
  }
  return candidates.find((p) => p && fs.existsSync(p));
}

export function isLocalUrl(rawUrl: string): boolean {
  const s = (rawUrl || "").trim().toLowerCase();
  if (!s || s === "about:blank" || s.startsWith("data:")) return true;
  try {
    const u = new URL(s.includes("://") ? s : `http://${s}`);
    const h = u.hostname.toLowerCase();
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
  } catch {
    return false;
  }
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address() as { port: number };
      srv.close((err) => (err ? reject(err) : resolve(addr.port)));
    });
    srv.on("error", reject);
  });
}

function httpGetJson<T>(url: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: 2500 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        try {
          resolve(JSON.parse(body) as T);
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error("CDP HTTP probe timeout"));
    });
  });
}

/** Pure Node net.Socket RFC 6455 localhost WebSocket client (zero dependencies, works on Node >= 18). */
class LocalCdpWebSocket {
  private socket?: net.Socket;
  private buffer = Buffer.alloc(0);
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >();
  readonly consoleLogs: string[] = [];

  async connect(wsUrl: string): Promise<void> {
    const parsed = new URL(wsUrl);
    const host = parsed.hostname || "127.0.0.1";
    const port = Number(parsed.port || 80);
    const resource = `${parsed.pathname || "/"}${parsed.search || ""}`;
    const wsKey = crypto.randomBytes(16).toString("base64");

    await new Promise<void>((resolve, reject) => {
      const sock = net.createConnection({ host, port }, () => {
        const req =
          `GET ${resource} HTTP/1.1\r\n` +
          `Host: ${host}:${port}\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${wsKey}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`;
        sock.write(req);
      });
      this.socket = sock;
      let handshaken = false;
      sock.on("data", (chunk: Buffer) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (!handshaken) {
          const idx = this.buffer.indexOf("\r\n\r\n");
          if (idx === -1) return;
          const head = this.buffer.slice(0, idx).toString("utf8");
          this.buffer = this.buffer.slice(idx + 4);
          if (!head.split("\r\n")[0].includes("101")) {
            reject(new Error(`CDP WebSocket handshake failed: ${head.split("\r\n")[0]}`));
            return;
          }
          handshaken = true;
          resolve();
        }
        this.drainFrames();
      });
      sock.on("error", (err) => {
        if (!handshaken) reject(err);
      });
      sock.on("close", () => {
        for (const [id, p] of this.pending.entries()) {
          clearTimeout(p.timer);
          p.reject(new Error("CDP WebSocket closed"));
          this.pending.delete(id);
        }
      });
    });
  }

  private drainFrames(): void {
    while (this.buffer.length >= 2) {
      const b1 = this.buffer[0];
      const b2 = this.buffer[1];
      const opcode = b1 & 0x0f;
      const masked = Boolean(b2 & 0x80);
      let len = b2 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buffer.length < 4) return;
        len = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buffer.length < 10) return;
        len = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + len) return;
      let payload = this.buffer.slice(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const key = this.buffer.slice(offset, offset + 4);
        payload = Buffer.from(payload.map((b, i) => b ^ key[i % 4]));
      }
      this.buffer = this.buffer.slice(offset + maskLen + len);

      if (opcode === 8) {
        this.close();
        return;
      }
      if (opcode === 9) {
        this.sendFrame(0x8a, payload.slice(0, 125));
        continue;
      }
      if (opcode === 1 || opcode === 0) {
        try {
          const msg = JSON.parse(payload.toString("utf8")) as {
            id?: number;
            method?: string;
            params?: { args?: Array<{ value?: unknown; description?: unknown }> };
            result?: Record<string, unknown>;
            error?: unknown;
          };
          if (msg.method === "Runtime.consoleAPICalled") {
            const line = (msg.params?.args ?? [])
              .map((a) => String(a.value ?? a.description ?? ""))
              .join(" ")
              .trim();
            if (line) {
              this.consoleLogs.push(line.slice(0, 200));
              if (this.consoleLogs.length > 20) this.consoleLogs.shift();
            }
          } else if (typeof msg.id === "number" && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id)!;
            clearTimeout(p.timer);
            this.pending.delete(msg.id);
            if (msg.error) p.reject(new Error(`CDP error: ${JSON.stringify(msg.error)}`));
            else p.resolve(msg.result ?? {});
          }
        } catch {
          // ignore malformed CDP event
        }
      }
    }
  }

  private sendFrame(firstByte: number, raw: Buffer): void {
    if (!this.socket || this.socket.destroyed) return;
    const len = raw.length;
    const mask = crypto.randomBytes(4);
    const headerParts: number[] = [firstByte];
    if (len < 126) {
      headerParts.push(0x80 | len);
    } else if (len < 65536) {
      headerParts.push(0x80 | 126, (len >> 8) & 0xff, len & 0xff);
    } else {
      const lenBuf = Buffer.alloc(8);
      lenBuf.writeBigUInt64BE(BigInt(len));
      this.socket.write(Buffer.concat([Buffer.from([firstByte, 0x80 | 127]), lenBuf, mask, raw.map((b, i) => b ^ mask[i % 4])]));
      return;
    }
    const header = Buffer.from(headerParts);
    const masked = Buffer.from(raw.map((b, i) => b ^ mask[i % 4]));
    this.socket.write(Buffer.concat([header, mask, masked]));
  }

  sendCdp(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    if (!this.socket || this.socket.destroyed) {
      return Promise.reject(new Error("CDP WebSocket is not connected."));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, 15000);
      this.pending.set(id, { resolve, reject, timer });
      this.sendFrame(0x81, Buffer.from(JSON.stringify({ id, method, params }), "utf8"));
    });
  }

  close(): void {
    for (const p of this.pending.values()) clearTimeout(p.timer);
    this.pending.clear();
    if (this.socket && !this.socket.destroyed) {
      this.socket.destroy();
    }
    this.socket = undefined;
  }
}

export class BrowserController {
  private ws?: LocalCdpWebSocket;
  private proc?: ChildProcess;
  private tmpProfile?: string;

  private async probeCdpWs(cdpBase: string): Promise<string> {
    const base = cdpBase.replace(/\/+$/, "");
    const targets = await httpGetJson<Array<{ type?: string; webSocketDebuggerUrl?: string }>>(`${base}/json/list`);
    const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    const created = await httpGetJson<{ webSocketDebuggerUrl?: string }>(`${base}/json/new?about:blank`);
    return created.webSocketDebuggerUrl ?? "";
  }

  private async ensureSession(headed = false, cdpUrl = ""): Promise<void> {
    if (this.ws) return;
    let wsUrl = "";
    if (cdpUrl) {
      wsUrl = await this.probeCdpWs(cdpUrl);
    } else {
      const exe = findSystemBrowser();
      if (!exe) {
        throw new Error("No Chrome/Edge executable found. Pass cdp_url (e.g. http://127.0.0.1:9222) after starting Chrome with --remote-debugging-port=9222.");
      }
      const port = await getFreePort();
      this.tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), "frontier-chrome-"));
      const args = [
        ...(headed ? [] : ["--headless=new"]),
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${this.tmpProfile}`,
        "--no-first-run",
        "--no-default-browser-check",
        "about:blank",
      ];
      this.proc = spawn(exe, args, { stdio: "ignore" });
      const deadline = Date.now() + 8000;
      let lastErr: unknown;
      while (Date.now() < deadline) {
        try {
          wsUrl = await this.probeCdpWs(`http://127.0.0.1:${port}`);
          if (wsUrl) break;
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 150));
        }
      }
      if (!wsUrl) {
        throw new Error(`Timed out waiting for Chrome CDP on port ${port}: ${String(lastErr)}`);
      }
    }
    const ws = new LocalCdpWebSocket();
    await ws.connect(wsUrl);
    await ws.sendCdp("Page.enable");
    await ws.sendCdp("Runtime.enable");
    this.ws = ws;
  }

  private async evalJs<T = unknown>(expression: string): Promise<T> {
    if (!this.ws) throw new Error("No active browser session. Call browser_open(url) first.");
    const res = await this.ws.sendCdp("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(JSON.stringify(res.exceptionDetails));
    }
    return ((res.result as { value?: unknown } | undefined)?.value) as T;
  }

  async openUrl(
    url: string,
    opts: { headed?: boolean; cdpUrl?: string },
    mode: AutonomyMode,
    requestApproval?: (toolName: string, args: Record<string, unknown>) => Promise<boolean>,
  ): Promise<string> {
    if (mode !== "yolo" && (!isLocalUrl(url) || mode === "safe")) {
      if (isLocalUrl(url) && mode !== "safe") {
        // allowed autonomously in auto mode
      } else if (requestApproval) {
        const ok = await requestApproval("browser_open", { url, headed: Boolean(opts.headed) });
        if (!ok) throw new Error(`User rejected browser navigation to ${url}`);
      } else if (!isLocalUrl(url)) {
        throw new Error(`Blocked non-localhost URL '${url}' under ${mode.toUpperCase()} localhost guardrail.`);
      }
    }
    await this.ensureSession(Boolean(opts.headed), opts.cdpUrl ?? "");
    await this.ws!.sendCdp("Page.navigate", { url });
    await new Promise((r) => setTimeout(r, 300));
    const info = await this.evalJs<{ title?: string; url?: string }>("({title: document.title || '', url: location.href})");
    return JSON.stringify({ ok: true, backend: "cdp", url: info?.url ?? url, title: info?.title ?? "" });
  }

  async snapshot(maxElements = 80): Promise<string> {
    const data = await this.evalJs<{
      title: string;
      url: string;
      count: number;
      tree: string;
      textPreview: string;
    }>(`(${SNAPSHOT_JS})(${Math.floor(maxElements)})`);
    const parts = [
      `URL: ${data?.url ?? ""}`,
      `Title: ${data?.title ?? ""}`,
      `Interactive Elements (${data?.count ?? 0}):`,
      data?.tree || "(none)",
    ];
    if (data?.textPreview) parts.push(`Visible Text Preview: ${data.textPreview}`);
    if (this.ws && this.ws.consoleLogs.length > 0) {
      parts.push(`Console/Errors:\n${this.ws.consoleLogs.splice(0).join("\n")}`);
    }
    return parts.join("\n");
  }

  async act(action: string, ref = "", value = ""): Promise<string> {
    const act = (action || "").trim().toLowerCase();
    if (act === "click") {
      const r = await this.evalJs<{ ok: boolean; err?: string }>(
        `(() => { const el = document.querySelector('[data-frontier-ref=' + ${JSON.stringify(ref)} + ']'); if (!el) return {ok:false, err:'Ref not found'}; el.click(); return {ok:true}; })()`,
      );
      if (!r?.ok) throw new Error(r?.err || "Click failed");
    } else if (act === "type" || act === "fill") {
      const r = await this.evalJs<{ ok: boolean; err?: string }>(
        `(() => { const el = document.querySelector('[data-frontier-ref=' + ${JSON.stringify(ref)} + ']'); if (!el) return {ok:false, err:'Ref not found'}; el.focus(); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); return {ok:true}; })()`,
      );
      if (!r?.ok) throw new Error(r?.err || "Type failed");
    } else if (act === "scroll") {
      const dy = value.toLowerCase() === "up" ? -500 : 500;
      await this.evalJs(`window.scrollBy(0, ${dy})`);
    } else if (act === "press_key") {
      if (!this.ws) throw new Error("No active browser session.");
      await this.ws.sendCdp("Input.dispatchKeyEvent", { type: "keyDown", key: value || "Enter" });
      await this.ws.sendCdp("Input.dispatchKeyEvent", { type: "keyUp", key: value || "Enter" });
    } else {
      throw new Error(`Unsupported browser_act action: ${action}`);
    }
    return JSON.stringify({ ok: true, action: act, ref });
  }

  async screenshot(fullPage = false): Promise<{ text: string; dataBase64: string; mimeType: string }> {
    if (!this.ws) throw new Error("No active browser session. Call browser_open(url) first.");
    const res = await this.ws.sendCdp("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: fullPage,
    });
    const dataBase64 = String(res.data ?? "");
    const approxKb = Math.max(1, Math.round((dataBase64.length * 0.75) / 1024));
    return {
      text: `[Captured browser screenshot (~${approxKb} KB) attached for visual inspection]`,
      dataBase64,
      mimeType: "image/png",
    };
  }

  async eval(js: string): Promise<string> {
    const val = await this.evalJs(js);
    return typeof val === "string" ? val : JSON.stringify(val, null, 2);
  }

  close(): void {
    this.ws?.close();
    this.ws = undefined;
    if (this.proc && !this.proc.killed) {
      this.proc.kill();
    }
    this.proc = undefined;
    if (this.tmpProfile) {
      fs.rmSync(this.tmpProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
      this.tmpProfile = undefined;
    }
  }
}
