/** Pure Node.js Model Context Protocol (MCP) Client (Stdio & Streamable HTTP / SSE). */

import { ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AutonomyMode } from "./agentLoop.js";
import { ToolDefinition } from "./providers.js";

export interface McpServerConfig {
  name: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  disabled?: boolean;
  cwd?: string;
  timeoutMs?: number;
  source: "global" | "project";
}

export interface McpToolBinding {
  namespacedName: string;
  serverName: string;
  remoteName: string;
  description: string;
  parameters: Record<string, unknown>;
  readOnlyHint: boolean;
}

export interface McpImageAttachment {
  mimeType: string;
  data: string;
}

export interface McpCallResult {
  success: boolean;
  text: string;
  images: McpImageAttachment[];
}

export interface McpServerStatus {
  name: string;
  transport: "stdio" | "http";
  target: string;
  disabled: boolean;
  connected: boolean;
  toolCount: number;
  error?: string;
  source: "global" | "project";
}

const ENV_RE = /\$\{([A-Za-z0-9_]+)\}/g;

function expandEnvValue(val: unknown): unknown {
  if (typeof val === "string") {
    return val.replace(ENV_RE, (_, key) => process.env[key] ?? `\${${key}}`);
  }
  if (Array.isArray(val)) return val.map(expandEnvValue);
  if (val && typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = expandEnvValue(v);
    }
    return out;
  }
  return val;
}

function sanitizeIdent(raw: string): string {
  const cleaned = (raw || "").trim().replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "item";
}

export function getGlobalMcpPath(homeDir = path.join(os.homedir(), ".frontier")): string {
  return path.join(homeDir, "mcp.json");
}

export function getProjectMcpPath(workspaceRoot: string): string {
  return path.join(workspaceRoot, ".frontier", "mcp.json");
}

function readRawMcpFile(filePath: string): { mcpServers: Record<string, Record<string, unknown>> } {
  try {
    if (!fs.existsSync(filePath)) return { mcpServers: {} };
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as { mcpServers?: unknown };
    if (parsed && typeof parsed === "object" && parsed.mcpServers && typeof parsed.mcpServers === "object") {
      return { mcpServers: parsed.mcpServers as Record<string, Record<string, unknown>> };
    }
  } catch {
    // ignore malformed json
  }
  return { mcpServers: {} };
}

function writeRawMcpFile(filePath: string, data: { mcpServers: Record<string, Record<string, unknown>> }): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

export function loadMergedMcpConfigs(
  workspaceRoot: string,
  homeDir = path.join(os.homedir(), ".frontier"),
): Map<string, McpServerConfig> {
  const out = new Map<string, McpServerConfig>();
  const sources: Array<["global" | "project", string]> = [
    ["global", getGlobalMcpPath(homeDir)],
    ["project", getProjectMcpPath(workspaceRoot)],
  ];
  for (const [scope, cfgPath] of sources) {
    if (!fs.existsSync(cfgPath)) continue;
    const raw = readRawMcpFile(cfgPath);
    for (const [name, entry] of Object.entries(raw.mcpServers)) {
      if (!name.trim() || !entry || typeof entry !== "object") continue;
      const exp = expandEnvValue(entry) as Record<string, unknown>;
      out.set(name, {
        name,
        command: exp.command ? String(exp.command) : undefined,
        args: Array.isArray(exp.args) ? exp.args.map(String) : undefined,
        env: exp.env && typeof exp.env === "object" ? (exp.env as Record<string, string>) : undefined,
        url: exp.url ? String(exp.url) : undefined,
        headers: exp.headers && typeof exp.headers === "object" ? (exp.headers as Record<string, string>) : undefined,
        disabled: Boolean(exp.disabled),
        cwd: exp.cwd ? String(exp.cwd) : undefined,
        timeoutMs: typeof exp.timeout === "number" ? exp.timeout * 1000 : 30000,
        source: scope,
      });
    }
  }
  return out;
}

export function saveMcpServerConfig(
  opts: {
    name: string;
    command?: string;
    args?: string[];
    url?: string;
    env?: Record<string, string>;
    headers?: Record<string, string>;
    scope?: "global" | "project";
  },
  workspaceRoot: string,
  homeDir = path.join(os.homedir(), ".frontier"),
): string {
  const cfgPath = opts.scope === "project" ? getProjectMcpPath(workspaceRoot) : getGlobalMcpPath(homeDir);
  const raw = readRawMcpFile(cfgPath);
  const entry: Record<string, unknown> = {};
  if (opts.url) {
    entry.url = opts.url;
    if (opts.headers && Object.keys(opts.headers).length > 0) entry.headers = opts.headers;
  } else {
    entry.command = opts.command ?? "";
    entry.args = opts.args ?? [];
    if (opts.env && Object.keys(opts.env).length > 0) entry.env = opts.env;
  }
  raw.mcpServers[opts.name] = entry;
  writeRawMcpFile(cfgPath, raw);
  return cfgPath;
}

export function removeMcpServerConfig(
  name: string,
  workspaceRoot: string,
  homeDir = path.join(os.homedir(), ".frontier"),
): boolean {
  let removed = false;
  for (const cfgPath of [getProjectMcpPath(workspaceRoot), getGlobalMcpPath(homeDir)]) {
    if (!fs.existsSync(cfgPath)) continue;
    const raw = readRawMcpFile(cfgPath);
    if (Object.prototype.hasOwnProperty.call(raw.mcpServers, name)) {
      delete raw.mcpServers[name];
      writeRawMcpFile(cfgPath, raw);
      removed = true;
    }
  }
  return removed;
}

export function setMcpServerDisabled(
  name: string,
  disabled: boolean,
  workspaceRoot: string,
  homeDir = path.join(os.homedir(), ".frontier"),
): boolean {
  for (const cfgPath of [getProjectMcpPath(workspaceRoot), getGlobalMcpPath(homeDir)]) {
    if (!fs.existsSync(cfgPath)) continue;
    const raw = readRawMcpFile(cfgPath);
    if (Object.prototype.hasOwnProperty.call(raw.mcpServers, name)) {
      if (disabled) raw.mcpServers[name].disabled = true;
      else delete raw.mcpServers[name].disabled;
      writeRawMcpFile(cfgPath, raw);
      return true;
    }
  }
  return false;
}

interface JsonRpcTransport {
  request(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  notify(method: string, params?: Record<string, unknown>): Promise<void>;
  close(): void;
}

class StdioMcpTransport implements JsonRpcTransport {
  private proc?: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private buffer = Buffer.alloc(0);
  private readonly pending = new Map<
    number,
    { resolve: (val: Record<string, unknown>) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }
  >();

  constructor(
    private readonly cfg: McpServerConfig,
    private readonly workspaceRoot: string,
  ) {}

  private ensureStarted(): void {
    if (this.proc && !this.proc.killed) return;
    const proc = spawn(this.cfg.command!, this.cfg.args ?? [], {
      cwd: this.cfg.cwd || this.workspaceRoot,
      env: { ...process.env, ...(this.cfg.env ?? {}) },
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.proc = proc;
    proc.stdout.on("data", (chunk: Buffer) => this.handleChunk(chunk));
    proc.on("exit", (code) => {
      for (const [id, p] of this.pending.entries()) {
        clearTimeout(p.timer);
        p.reject(new Error(`MCP server '${this.cfg.name}' exited (${code ?? "unknown"})`));
        this.pending.delete(id);
      }
    });
  }

  private handleChunk(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length > 0) {
      const headStr = this.buffer.slice(0, Math.min(this.buffer.length, 64)).toString("utf8");
      if (/^content-length:/i.test(headStr)) {
        const sepIdx = this.buffer.indexOf("\r\n\r\n");
        if (sepIdx === -1) break;
        const headers = this.buffer.slice(0, sepIdx).toString("utf8");
        const m = headers.match(/content-length:\s*(\d+)/i);
        if (!m) break;
        const len = Number(m[1]);
        const end = sepIdx + 4 + len;
        if (this.buffer.length < end) break;
        const jsonStr = this.buffer.slice(sepIdx + 4, end).toString("utf8");
        this.buffer = this.buffer.slice(end);
        this.dispatchMessage(jsonStr);
        continue;
      }
      const nlIdx = this.buffer.indexOf("\n");
      if (nlIdx === -1) break;
      const line = this.buffer.slice(0, nlIdx).toString("utf8").trim();
      this.buffer = this.buffer.slice(nlIdx + 1);
      if (line) this.dispatchMessage(line);
    }
  }

  private dispatchMessage(raw: string): void {
    try {
      const msg = JSON.parse(raw) as { id?: number; result?: Record<string, unknown>; error?: unknown };
      if (typeof msg.id === "number" && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!;
        clearTimeout(p.timer);
        this.pending.delete(msg.id);
        if (msg.error !== undefined && msg.error !== null) {
          p.reject(new Error(`MCP error: ${JSON.stringify(msg.error)}`));
        } else {
          p.resolve(msg.result ?? {});
        }
      }
    } catch {
      // ignore non-JSON debug output on stdout
    }
  }

  request(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> {
    this.ensureStarted();
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }) + "\n";
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP server '${this.cfg.name}' timed out on ${method}`));
      }, this.cfg.timeoutMs ?? 30000);
      this.pending.set(id, { resolve, reject, timer });
      this.proc!.stdin.write(payload, "utf8");
    });
  }

  async notify(method: string, params?: Record<string, unknown>): Promise<void> {
    if (!this.proc || this.proc.killed) return;
    const payload = JSON.stringify({ jsonrpc: "2.0", method, ...(params ? { params } : {}) }) + "\n";
    this.proc.stdin.write(payload, "utf8");
  }

  close(): void {
    for (const p of this.pending.values()) clearTimeout(p.timer);
    this.pending.clear();
    if (this.proc && !this.proc.killed) {
      this.proc.kill();
    }
    this.proc = undefined;
  }
}

class HttpMcpTransport implements JsonRpcTransport {
  private nextId = 1;
  private sessionId?: string;

  constructor(private readonly cfg: McpServerConfig) {}

  private async post(payload: Record<string, unknown>, expectId?: number): Promise<Record<string, unknown>> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(this.cfg.headers ?? {}),
    };
    if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;
    const resp = await fetch(this.cfg.url!, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    const sid = resp.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    if (!resp.ok) {
      throw new Error(`MCP HTTP ${resp.status}: ${await resp.text()}`);
    }
    if (expectId === undefined) return {};
    const ctype = (resp.headers.get("content-type") ?? "").toLowerCase();
    const raw = await resp.text();
    let msg: { id?: number; result?: Record<string, unknown>; error?: unknown } = {};
    if (ctype.includes("text/event-stream") || /^\s*(data:|event:)/.test(raw)) {
      for (const line of raw.split(/\r?\n/)) {
        const s = line.trim();
        if (!s.startsWith("data:")) continue;
        const dataStr = s.slice(5).trim();
        if (!dataStr || dataStr === "[DONE]") continue;
        try {
          const parsed = JSON.parse(dataStr) as typeof msg;
          if (parsed.id === expectId || parsed.result !== undefined || parsed.error !== undefined) {
            msg = parsed;
            if (parsed.id === expectId) break;
          }
        } catch {
          // ignore malformed sse chunk
        }
      }
    } else if (raw.trim()) {
      msg = JSON.parse(raw) as typeof msg;
    }
    if (msg.error !== undefined && msg.error !== null) {
      throw new Error(`MCP HTTP error: ${JSON.stringify(msg.error)}`);
    }
    return msg.result ?? {};
  }

  request(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return this.post({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }, id);
  }

  async notify(method: string, params?: Record<string, unknown>): Promise<void> {
    try {
      await this.post({ jsonrpc: "2.0", method, ...(params ? { params } : {}) });
    } catch {
      // notifications are fire-and-forget
    }
  }

  close(): void {
    // stateless
  }
}

export class McpClientManager {
  private configs = new Map<string, McpServerConfig>();
  private conns = new Map<
    string,
    { cfg: McpServerConfig; transport: JsonRpcTransport; connected: boolean; tools: McpToolBinding[]; error?: string }
  >();
  private toolMap = new Map<string, McpToolBinding>();
  private loaded = false;

  constructor(
    private workspaceRoot: string,
    private readonly homeDir = path.join(os.homedir(), ".frontier"),
  ) {}

  setWorkspaceRoot(dir: string): void {
    this.workspaceRoot = dir;
  }

  async ensureConnected(): Promise<void> {
    if (!this.loaded) await this.reload();
  }

  async reload(): Promise<void> {
    this.close();
    this.configs = loadMergedMcpConfigs(this.workspaceRoot, this.homeDir);
    for (const [name, cfg] of this.configs.entries()) {
      if (cfg.disabled) continue;
      const transport: JsonRpcTransport = cfg.url
        ? new HttpMcpTransport(cfg)
        : new StdioMcpTransport(cfg, this.workspaceRoot);
      const record = { cfg, transport, connected: false, tools: [] as McpToolBinding[], error: undefined as string | undefined };
      try {
        await transport.request("initialize", {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "frontier-agent-vscode", version: "0.3.0" },
        });
        await transport.notify("notifications/initialized", {});
        let cursor: string | undefined;
        const safeSrv = sanitizeIdent(name);
        do {
          const listRes = await transport.request("tools/list", cursor ? { cursor } : undefined);
          const tools = Array.isArray(listRes.tools) ? (listRes.tools as Array<Record<string, unknown>>) : [];
          for (const item of tools) {
            const rName = String(item.name ?? "").trim();
            if (!rName) continue;
            const ns = `mcp__${safeSrv}__${sanitizeIdent(rName)}`.slice(0, 64);
            const ann = (item.annotations as Record<string, unknown> | undefined) ?? {};
            const binding: McpToolBinding = {
              namespacedName: ns,
              serverName: name,
              remoteName: rName,
              description: `[MCP:${name}] ${String(item.description ?? rName)}`,
              parameters: (item.inputSchema as Record<string, unknown>) ?? { type: "object", properties: {} },
              readOnlyHint: Boolean(ann.readOnlyHint),
            };
            record.tools.push(binding);
            this.toolMap.set(ns, binding);
          }
          cursor = typeof listRes.nextCursor === "string" && listRes.nextCursor ? listRes.nextCursor : undefined;
        } while (cursor);
        record.connected = true;
      } catch (err) {
        record.error = err instanceof Error ? err.message : String(err);
      }
      this.conns.set(name, record);
    }
    this.loaded = true;
  }

  isMcpTool(name: string): boolean {
    return this.toolMap.has(name);
  }

  isReadOnly(name: string): boolean {
    return Boolean(this.toolMap.get(name)?.readOnlyHint);
  }

  getToolDefinitions(mode: AutonomyMode): ToolDefinition[] {
    const out: ToolDefinition[] = [];
    for (const tb of this.toolMap.values()) {
      if (mode === "plan" && !tb.readOnlyHint) continue;
      out.push({
        name: tb.namespacedName,
        description: tb.description,
        parameters: tb.parameters,
      });
    }
    return out;
  }

  async callTool(namespacedName: string, args: Record<string, unknown>): Promise<McpCallResult> {
    const tb = this.toolMap.get(namespacedName);
    if (!tb) return { success: false, text: `Unknown MCP tool: ${namespacedName}`, images: [] };
    const conn = this.conns.get(tb.serverName);
    if (!conn || !conn.connected) {
      return { success: false, text: `MCP server '${tb.serverName}' is not connected.`, images: [] };
    }
    try {
      const res = await conn.transport.request("tools/call", {
        name: tb.remoteName,
        arguments: args ?? {},
      });
      const content = Array.isArray(res.content) ? (res.content as Array<Record<string, unknown>>) : [];
      const texts: string[] = [];
      const images: McpImageAttachment[] = [];
      for (const blk of content) {
        if (blk.type === "text") {
          texts.push(String(blk.text ?? ""));
        } else if (blk.type === "image" && typeof blk.data === "string" && blk.data) {
          const mimeType = String(blk.mimeType ?? "image/png");
          images.push({ mimeType, data: blk.data });
          const approxKb = Math.max(1, Math.round((blk.data.length * 0.75) / 1024));
          texts.push(`[MCP image forwarded to model vision (${mimeType}, ~${approxKb} KB)]`);
        } else {
          texts.push(JSON.stringify(blk));
        }
      }
      const joined = texts.filter(Boolean).join("\n").trim() || "(ok)";
      return { success: !res.isError, text: joined, images };
    } catch (err) {
      return {
        success: false,
        text: `MCP call failed (${tb.serverName}.${tb.remoteName}): ${err instanceof Error ? err.message : String(err)}`,
        images: [],
      };
    }
  }

  getStatusSummary(): McpServerStatus[] {
    if (!this.loaded) {
      this.configs = loadMergedMcpConfigs(this.workspaceRoot, this.homeDir);
    }
    const list: McpServerStatus[] = [];
    for (const [name, cfg] of this.configs.entries()) {
      const conn = this.conns.get(name);
      list.push({
        name,
        transport: cfg.url ? "http" : "stdio",
        target: cfg.url ?? `${cfg.command ?? ""} ${(cfg.args ?? []).join(" ")}`.trim(),
        disabled: Boolean(cfg.disabled),
        connected: Boolean(conn?.connected),
        toolCount: conn?.tools.length ?? 0,
        error: conn?.error,
        source: cfg.source,
      });
    }
    return list;
  }

  close(): void {
    for (const conn of this.conns.values()) {
      conn.transport.close();
    }
    this.conns.clear();
    this.toolMap.clear();
  }
}
