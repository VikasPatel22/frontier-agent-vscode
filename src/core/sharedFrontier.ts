/** Shared ~/.frontier/ integration for VS Code: FRONTIER.md instructions, SKILL.md discovery, and read-only config.json fallback. */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface DiscoveredSkill {
  name: string;
  description: string;
  skillDir: string;
  skillFile: string;
  resources: string[];
}

export interface CliConfigFallback {
  provider?: string;
  model?: string;
  maxSteps?: number;
  apiKeys: Record<string, string>;
  apiBases: Record<string, string>;
  providerModels: Record<string, string>;
  modelContextLimits: Record<string, number>;
  discoveredContextLimits: Record<string, number>;
}

const SKIP_DIRS = new Set([".git", "node_modules", "__pycache__", ".venv", "venv", "dist", "out"]);
const FRONTMATTER_RE = /^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/;

export function getFrontierHomeDir(): string {
  const override = process.env.FRONTIER_HOME || process.env.FRONTIERAGENT_HOME;
  return path.resolve(override || path.join(os.homedir(), ".frontier"));
}

export function loadSharedInstructions(
  workspaceRoot: string,
  homeDir = getFrontierHomeDir(),
): string {
  const blocks: string[] = [];
  const normHome = path.resolve(homeDir).toLowerCase();
  const normWs = path.resolve(workspaceRoot).toLowerCase();

  const globalMdPath = path.join(homeDir, "FRONTIER.md");
  try {
    if (fs.existsSync(globalMdPath)) {
      const content = fs.readFileSync(globalMdPath, "utf8").trim().slice(0, 8000);
      if (content) {
        blocks.push(
          `### Global User Instructions (~/.frontier/FRONTIER.md)\n` +
            `<frontier_md path="${globalMdPath}">\n${content}\n</frontier_md>`,
        );
      }
    }
  } catch {
    // ignore unreadable global FRONTIER.md
  }

  if (normWs !== normHome) {
    const wsMdPath = path.join(workspaceRoot, "FRONTIER.md");
    try {
      if (fs.existsSync(wsMdPath)) {
        const content = fs.readFileSync(wsMdPath, "utf8").trim().slice(0, 8000);
        if (content) {
          blocks.push(
            `### Workspace Instructions (FRONTIER.md)\n` +
              `<frontier_md path="${wsMdPath}">\n${content}\n</frontier_md>`,
          );
        }
      }
    } catch {
      // ignore unreadable workspace FRONTIER.md
    }
  }

  return blocks.join("\n\n");
}

function parseSkillFile(skillDir: string, skillFile: string): DiscoveredSkill | null {
  try {
    const raw = fs.readFileSync(skillFile, "utf8");
    const m = raw.match(FRONTMATTER_RE);
    let name = path.basename(skillDir);
    let description = "";
    if (m) {
      for (const line of m[1].split(/\r?\n/)) {
        const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
        if (!kv) continue;
        const k = kv[1].trim().toLowerCase();
        const v = kv[2].trim().replace(/^['"]|['"]$/g, "");
        if (k === "name" && v) name = v;
        if (k === "description" && v) description = v;
      }
    }
    if (!description) {
      const body = (m ? raw.slice(m[0].length) : raw).trim();
      const firstLine = body.split(/\r?\n/).find((l) => l.trim() && !l.startsWith("#")) ?? "";
      description = firstLine.trim().slice(0, 140) || `Skill in ${path.basename(skillDir)}`;
    }
    const resources = collectSkillResources(skillDir);
    return { name, description, skillDir, skillFile, resources };
  } catch {
    return null;
  }
}

function collectSkillResources(skillDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (out.length >= 30) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const ent of entries) {
      if (out.length >= 30) break;
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name)) walk(path.join(dir, ent.name));
      } else if (ent.isFile() && ent.name !== "SKILL.md") {
        out.push(path.relative(skillDir, path.join(dir, ent.name)).replace(/\\/g, "/"));
      }
    }
  };
  walk(skillDir);
  return out;
}

export class SharedSkillRegistry {
  private skills = new Map<string, DiscoveredSkill>();

  constructor(
    private workspaceRoot: string,
    private readonly homeDir = getFrontierHomeDir(),
  ) {}

  setWorkspaceRoot(dir: string): void {
    this.workspaceRoot = dir;
  }

  discover(): DiscoveredSkill[] {
    const found = new Map<string, DiscoveredSkill>();
    const searchRoots = [
      path.join(this.workspaceRoot, ".frontier", "skills"),
      path.join(this.workspaceRoot, ".agents", "skills"),
      path.join(this.workspaceRoot, ".agent", "skills"),
      path.join(this.homeDir, "skills"),
    ];

    const walkForSkills = (dir: string) => {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      } catch {
        return;
      }
      const hasSkillMd = entries.some((e) => e.isFile() && e.name === "SKILL.md");
      if (hasSkillMd) {
        const parsed = parseSkillFile(dir, path.join(dir, "SKILL.md"));
        if (parsed && !found.has(parsed.name)) {
          found.set(parsed.name, parsed);
        }
        return;
      }
      for (const ent of entries) {
        if (ent.isDirectory() && !SKIP_DIRS.has(ent.name)) {
          walkForSkills(path.join(dir, ent.name));
        }
      }
    };

    for (const root of searchRoots) {
      if (fs.existsSync(root)) walkForSkills(root);
    }
    this.skills = found;
    return Array.from(found.values());
  }

  buildSystemPromptSection(): string {
    const list = this.discover();
    if (list.length === 0) return "";
    const rows = list.slice(0, 30).map((s) => `- **${s.name}**: ${s.description}`);
    return (
      `### Installed FrontierAgent Skills (~/.frontier/skills)\n` +
      `Use \`use_skill\` with a skill's exact name to load full instructions before applying it:\n` +
      rows.join("\n")
    );
  }

  listSkills(query = ""): string {
    const list = this.discover();
    const q = (query || "").trim().toLowerCase();
    const filtered = list.filter(
      (s) => !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q),
    );
    return JSON.stringify(
      {
        skills: filtered.map((s) => ({
          name: s.name,
          description: s.description,
          path: s.skillFile,
          resources: s.resources,
        })),
      },
      null,
      2,
    );
  }

  useSkill(name: string, resource = ""): string {
    if (this.skills.size === 0) this.discover();
    const sk = this.skills.get((name || "").trim());
    if (!sk) {
      return JSON.stringify({ success: false, error: `Skill '${name}' not found. Run list_skills first.` });
    }
    if (resource) {
      const target = path.resolve(sk.skillDir, resource);
      const normDir = path.resolve(sk.skillDir);
      const rel = path.relative(normDir, target);
      if (rel.startsWith("..") || path.isAbsolute(rel) || !fs.existsSync(target)) {
        return JSON.stringify({ success: false, error: `Skill resource not found or outside skill dir: ${resource}` });
      }
      return fs.readFileSync(target, "utf8").slice(0, 12000);
    }
    return JSON.stringify(
      {
        success: true,
        name: sk.name,
        path: sk.skillFile,
        resources: sk.resources,
        instructions: fs.readFileSync(sk.skillFile, "utf8").slice(0, 14000),
      },
      null,
      2,
    );
  }
}

export function readCliConfigFallback(homeDir = getFrontierHomeDir()): CliConfigFallback {
  const empty: CliConfigFallback = {
    apiKeys: {},
    apiBases: {},
    providerModels: {},
    modelContextLimits: {},
    discoveredContextLimits: {},
  };
  const cfgPath = path.join(homeDir, "config.json");
  try {
    if (!fs.existsSync(cfgPath)) return empty;
    const raw = JSON.parse(fs.readFileSync(cfgPath, "utf8")) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") return empty;
    const toStrMap = (v: unknown): Record<string, string> => {
      if (!v || typeof v !== "object") return {};
      const out: Record<string, string> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (typeof val === "string" && val.trim()) out[k.toLowerCase()] = val.trim();
      }
      return out;
    };
    const toNumMap = (v: unknown): Record<string, number> => {
      if (!v || typeof v !== "object") return {};
      const out: Record<string, number> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        const n = Number(val);
        if (Number.isFinite(n) && n >= 1024) out[k] = Math.floor(n);
      }
      return out;
    };
    return {
      provider: typeof raw.provider === "string" ? raw.provider.toLowerCase() : undefined,
      model: typeof raw.model === "string" ? raw.model : undefined,
      maxSteps: typeof raw.max_steps === "number" ? raw.max_steps : undefined,
      apiKeys: toStrMap(raw.api_keys),
      apiBases: toStrMap(raw.api_bases),
      providerModels: toStrMap(raw.provider_models),
      modelContextLimits: toNumMap(raw.model_context_limits),
      discoveredContextLimits: toNumMap(raw.discovered_context_limits),
    };
  } catch {
    return empty;
  }
}
