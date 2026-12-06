/** FrontierHarness-compatible workspace sandbox, surgical file editor, command runner, and checkpoint store. */

import { ChildProcess, spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ANSI_RE = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

export interface CheckpointEntry {
  id: string;
  label: string;
  timestamp: number;
  snapshots: Record<string, string>;
  createdFiles: string[];
}

export interface CommandOutput {
  success: boolean;
  exitCode: number;
  output: string;
}

function normalizePathKey(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isWithinRoot(candidate: string, root: string): boolean {
  const r = process.platform === "win32" ? root.toLowerCase() : root;
  const c = process.platform === "win32" ? candidate.toLowerCase() : candidate;
  const rel = path.relative(r, c);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export class CheckpointStore {
  private readonly stack: CheckpointEntry[] = [];

  createCheckpoint(label: string): CheckpointEntry {
    const entry: CheckpointEntry = {
      id: `cp_${String(this.stack.length + 1).padStart(3, "0")}_${crypto.randomUUID().slice(0, 6)}`,
      label,
      timestamp: Date.now(),
      snapshots: {},
      createdFiles: [],
    };
    this.stack.push(entry);
    return entry;
  }

  recordPreMutation(resolvedPath: string): void {
    const active = this.stack[this.stack.length - 1] ?? this.createCheckpoint("auto_edit");
    if (resolvedPath in active.snapshots || active.createdFiles.includes(resolvedPath)) return;

    if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile()) {
      active.snapshots[resolvedPath] = fs.readFileSync(resolvedPath, "utf8");
    } else {
      active.createdFiles.push(resolvedPath);
    }
  }

  undoLast(): { success: boolean; checkpointId?: string; restored: string[]; deleted: string[]; error?: string } {
    const cp = this.stack.pop();
    if (!cp) {
      return { success: false, restored: [], deleted: [], error: "No checkpoints available to undo." };
    }
    const restored: string[] = [];
    const deleted: string[] = [];

    for (const [filePath, content] of Object.entries(cp.snapshots)) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content, "utf8");
      restored.push(filePath);
    }
    for (const created of cp.createdFiles) {
      if (fs.existsSync(created) && fs.statSync(created).isFile()) {
        fs.unlinkSync(created);
        deleted.push(created);
      }
    }
    return { success: true, checkpointId: cp.id, restored, deleted };
  }

  list(): Array<{ id: string; label: string; files: number; timestamp: number }> {
    return this.stack.map((c) => ({
      id: c.id,
      label: c.label,
      files: Object.keys(c.snapshots).length + c.createdFiles.length,
      timestamp: c.timestamp,
    }));
  }
}

export class WorkspaceSandbox {
  rootDir: string;
  readonly checkpoints: CheckpointStore;
  private readonly allowedExternalFiles = new Map<string, string>();

  constructor(rootDir: string, checkpoints = new CheckpointStore()) {
    this.rootDir = path.resolve(rootDir);
    this.checkpoints = checkpoints;
  }

  setRootDir(newRoot: string): void {
    if (newRoot && newRoot.trim()) {
      this.rootDir = path.resolve(newRoot);
    }
  }

  setAllowedExternalFiles(filePaths: string[]): void {
    this.allowedExternalFiles.clear();
    for (const fp of filePaths) {
      if (!fp || !fp.trim()) continue;
      const abs = path.resolve(fp);
      this.allowedExternalFiles.set(normalizePathKey(abs), abs);
    }
  }

  resolveSafe(targetPath: string): string {
    const resolved = path.isAbsolute(targetPath)
      ? path.resolve(targetPath)
      : path.resolve(this.rootDir, targetPath);
    if (isWithinRoot(resolved, this.rootDir)) {
      if (
        !fs.existsSync(resolved) &&
        !path.isAbsolute(targetPath) &&
        !targetPath.includes("..") &&
        !targetPath.includes("/") &&
        !targetPath.includes("\\")
      ) {
        const extMatch = this.findUniqueExternalByBasename(targetPath);
        if (extMatch) return extMatch;
      }
      return resolved;
    }
    const externalExact = this.allowedExternalFiles.get(normalizePathKey(resolved));
    if (externalExact) {
      return externalExact;
    }
    throw new Error(`Security violation: path '${targetPath}' escapes workspace '${this.rootDir}'.`);
  }

  private findUniqueExternalByBasename(fileName: string): string | undefined {
    const targetName = process.platform === "win32" ? fileName.toLowerCase() : fileName;
    const matches = Array.from(this.allowedExternalFiles.values()).filter((abs) => {
      const base = path.basename(abs);
      return (process.platform === "win32" ? base.toLowerCase() : base) === targetName;
    });
    return matches.length === 1 ? matches[0] : undefined;
  }

  private displayPath(resolved: string): string {
    return isWithinRoot(resolved, this.rootDir) ? path.relative(this.rootDir, resolved) || resolved : resolved;
  }

  readFile(targetPath: string, startLine?: number, endLine?: number): { content: string; totalLines: number } {
    const resolved = this.resolveSafe(targetPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`File not found: ${targetPath}`);
    }
    const raw = fs.readFileSync(resolved, "utf8");
    const lines = raw.split(/\r?\n/);
    const s = startLine ? Math.max(1, startLine) : 1;
    const e = endLine ? Math.min(lines.length, endLine) : lines.length;
    const content = lines.slice(s - 1, e).join("\n");
    return { content: content.slice(0, 32000), totalLines: lines.length };
  }

  writeFile(targetPath: string, content: string, overwrite = false): string {
    const resolved = this.resolveSafe(targetPath);
    if (fs.existsSync(resolved) && !overwrite) {
      throw new Error(`File already exists and overwrite is false: ${targetPath}`);
    }
    this.checkpoints.recordPreMutation(resolved);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    const tmp = path.join(path.dirname(resolved), `.tmp_frontier_${crypto.randomUUID().slice(0, 8)}`);
    fs.writeFileSync(tmp, content, "utf8");
    fs.renameSync(tmp, resolved);
    return `Wrote ${Buffer.byteLength(content, "utf8")} bytes to ${this.displayPath(resolved)}`;
  }

  editFile(targetPath: string, target: string, replacement: string): string {
    const resolved = this.resolveSafe(targetPath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`File not found: ${targetPath}`);
    }
    const existing = fs.readFileSync(resolved, "utf8");
    const count = target ? existing.split(target).length - 1 : 0;
    if (count === 0) throw new Error(`Target snippet not found in '${targetPath}'.`);
    if (count > 1) throw new Error(`Target snippet matched ${count} times in '${targetPath}'; must be unique.`);

    this.checkpoints.recordPreMutation(resolved);
    const updated = existing.split(target).join(replacement);
    fs.writeFileSync(resolved, updated, "utf8");
    return `Applied surgical edit to ${this.displayPath(resolved)}`;
  }

  listDir(targetPath = ".", recursive = false, maxEntries = 200): string[] {
    const resolved = this.resolveSafe(targetPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error(`Directory not found: ${targetPath}`);
    }
    const entries: string[] = [];
    const walk = (dir: string) => {
      for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entries.length >= maxEntries) return;
        if (item.name === "node_modules" || item.name === ".git") continue;
        const full = path.join(dir, item.name);
        const rel = path.relative(this.rootDir, full);
        entries.push(item.isDirectory() ? `${rel}/` : rel);
        if (recursive && item.isDirectory() && entries.length < maxEntries) walk(full);
      }
    };
    walk(resolved);
    return entries;
  }

  runCommand(command: string, timeoutMs = 20000, cwd?: string): CommandOutput {
    let effectiveCwd = this.rootDir;
    if (cwd && cwd.trim()) {
      effectiveCwd = path.isAbsolute(cwd) ? path.resolve(cwd) : path.resolve(this.rootDir, cwd);
      if (!isWithinRoot(effectiveCwd, this.rootDir)) {
        return {
          success: false,
          exitCode: 1,
          output: `Security violation: Directory '${cwd}' resolves outside workspace root '${this.rootDir}'.`,
        };
      }
      if (!fs.existsSync(effectiveCwd) || !fs.statSync(effectiveCwd).isDirectory()) {
        return {
          success: false,
          exitCode: 1,
          output: `Directory not found inside workspace: '${cwd}'.`,
        };
      }
    }
    const res = spawnSync(command, {
      cwd: effectiveCwd,
      shell: true,
      encoding: "utf8",
      timeout: timeoutMs,
    });
    const combined = [res.stdout ?? "", res.stderr ?? ""].filter(Boolean).join("\n").replace(ANSI_RE, "").trim();
    const lines = combined.split(/\r?\n/);
    const bounded =
      lines.length > 200
        ? [...lines.slice(0, 80), `[... truncated ${lines.length - 160} lines ...]`, ...lines.slice(-80)].join("\n")
        : combined;
    return {
      success: res.status === 0 && !res.error,
      exitCode: res.status ?? 1,
      output: bounded.slice(0, 24000) || (res.error?.message ?? ""),
    };
  }

  private readonly bgTasks = new Map<string, { proc: ChildProcess; status: string; command: string }>();

  startBackground(command: string, cwd?: string): { taskId: string; pid: number | null; status: string } {
    let effectiveCwd = this.rootDir;
    if (cwd && cwd.trim()) {
      effectiveCwd = path.isAbsolute(cwd) ? path.resolve(cwd) : path.resolve(this.rootDir, cwd);
      if (!isWithinRoot(effectiveCwd, this.rootDir) || !fs.existsSync(effectiveCwd)) {
        throw new Error(`Security violation: Invalid subdirectory '${cwd}' outside workspace root.`);
      }
    }
    const taskId = `task_${crypto.randomUUID().slice(0, 8)}`;
    const child = spawn(command, {
      cwd: effectiveCwd,
      shell: true,
      detached: process.platform !== "win32",
      stdio: ["ignore", "ignore", "ignore"],
    });
    const entry = { proc: child, status: "running", command };
    child.on("close", (code) => {
      if (entry.status !== "killed") entry.status = code === 0 ? "completed" : "failed";
    });
    this.bgTasks.set(taskId, entry);
    return { taskId, pid: child.pid ?? null, status: "running" };
  }

  getTaskStatus(taskId: string): { taskId: string; status: string } | null {
    const entry = this.bgTasks.get(taskId);
    return entry ? { taskId, status: entry.status } : null;
  }

  killTask(taskId: string): boolean {
    const entry = this.bgTasks.get(taskId);
    if (!entry) return false;
    entry.status = "killed";
    const pid = entry.proc.pid;
    if (pid && pid > 0) {
      if (process.platform === "win32") {
        try {
          spawnSync("taskkill", ["/F", "/T", "/PID", String(pid)], { stdio: "ignore", timeout: 3000 });
        } catch {}
      } else {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {}
      }
      try {
        entry.proc.kill("SIGKILL");
      } catch {}
    }
    return true;
  }

  killAllBackground(): void {
    for (const id of this.bgTasks.keys()) {
      this.killTask(id);
    }
  }
}
