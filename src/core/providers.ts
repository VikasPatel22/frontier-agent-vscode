/** Multi-provider native HTTP adapter (Gemini, Anthropic Claude, OpenAI-compat, Local Ollama). */

export type ProviderName =
  | "gemini"
  | "anthropic"
  | "openai"
  | "openrouter"
  | "deepseek"
  | "groq"
  | "ollama"
  | "custom";

export const DEFAULT_MODELS: Record<ProviderName, string> = {
  gemini: "gemini-2.5-flash",
  anthropic: "claude-3-7-sonnet-latest",
  openai: "gpt-4o",
  openrouter: "anthropic/claude-3.5-sonnet",
  deepseek: "deepseek-chat",
  groq: "llama-3.3-70b-versatile",
  ollama: "qwen2.5-coder:latest",
  custom: "default",
};

export const DEFAULT_BASES: Record<Exclude<ProviderName, "custom">, string> = {
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  anthropic: "https://api.anthropic.com/v1",
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  deepseek: "https://api.deepseek.com/v1",
  groq: "https://api.groq.com/openai/v1",
  ollama: "http://localhost:11434",
};

export interface ToolCallRequest {
  id: string;
  name: string;
  args: Record<string, unknown>;
  thoughtSignature?: string;
}

export interface ChatImage {
  mimeType: string;
  data: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCalls?: ToolCallRequest[];
  toolCallId?: string;
  toolName?: string;
  images?: ChatImage[];
}

export interface ModelCompletion {
  text: string;
  toolCalls: ToolCallRequest[];
  promptTokens?: number;
}

export interface ModelDescriptor {
  id: string;
  contextLength?: number;
}

export function inferModelContextLimit(provider: string, model: string): number {
  const p = (provider || "").trim().toLowerCase();
  const m = (model || "").trim().toLowerCase();
  if (m.includes("gemini") || p === "gemini") {
    return m.includes("1.5-pro") ? 2_000_000 : 1_000_000;
  }
  if (m.includes("glm-5") || m.includes("glm5") || m.includes("gpt-4.1")) {
    return 1_000_000;
  }
  if (m.includes("claude") || p === "anthropic") {
    return m.includes("1m") ? 1_000_000 : 200_000;
  }
  if (m.includes("gpt-5")) return 400_000;
  if (/^(?:o1|o3|o4)|\/(?:o1|o3|o4)/.test(m)) return 200_000;
  if (m.includes("mistral") || m.includes("codestral") || m.includes("nemotron") || m.includes("qwen3")) {
    return 262_144;
  }
  if (m.includes("llama-4") || m.includes("scout") || m.includes("maverick")) return 512_000;
  if (m.includes("qwen2.5") || m.includes("grok")) return 131_072;
  if (p === "ollama") return 32_768;
  return 128_000;
}

function parsePositiveCtx(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val) && val >= 1024) {
    return Math.floor(val);
  }
  return undefined;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ProviderConfig {
  provider: ProviderName;
  model: string;
  apiKey?: string;
  apiBase?: string;
}

export class ModelClient {
  async listModels(cfg: ProviderConfig, signal?: AbortSignal): Promise<string[]> {
    const detailed = await this.listModelsWithInfo(cfg, signal);
    return detailed.map((m) => m.id);
  }

  async listModelsWithInfo(cfg: ProviderConfig, signal?: AbortSignal): Promise<ModelDescriptor[]> {
    const provider = cfg.provider;
    const apiKey = (cfg.apiKey ?? "").trim();

    if (provider === "gemini") {
      if (!apiKey) throw new Error("API key is required to list Gemini models.");
      const base = (cfg.apiBase || DEFAULT_BASES.gemini).replace(/\/+$/, "");
      const resp = await fetch(`${base}/models?key=${encodeURIComponent(apiKey)}`, { signal });
      if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}: ${await resp.text()}`);
      const data = (await resp.json()) as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[]; inputTokenLimit?: number }>;
      };
      const filtered = (data.models ?? []).filter(
        (m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes("generateContent"),
      );
      const source = filtered.length > 0 ? filtered : (data.models ?? []);
      const seen = new Set<string>();
      const out: ModelDescriptor[] = [];
      for (const m of source) {
        const id = (m.name ?? "").replace(/^models\//, "");
        if (id && !seen.has(id)) {
          seen.add(id);
          out.push({ id, contextLength: parsePositiveCtx(m.inputTokenLimit) });
        }
      }
      return out;
    }

    if (provider === "anthropic") {
      if (!apiKey) throw new Error("API key is required to list Anthropic models.");
      const base = (cfg.apiBase || DEFAULT_BASES.anthropic).replace(/\/+$/, "");
      const resp = await fetch(`${base}/models`, {
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        signal,
      });
      if (!resp.ok) throw new Error(`Anthropic HTTP ${resp.status}: ${await resp.text()}`);
      const data = (await resp.json()) as { data?: Array<{ id?: string }> };
      const seen = new Set<string>();
      const out: ModelDescriptor[] = [];
      for (const m of data.data ?? []) {
        const id = m.id ?? "";
        if (id && !seen.has(id)) {
          seen.add(id);
          out.push({ id });
        }
      }
      return out;
    }

    if (provider === "ollama") {
      const base = (cfg.apiBase || DEFAULT_BASES.ollama).replace(/\/+$/, "");
      const resp = await fetch(`${base}/api/tags`, { signal });
      if (!resp.ok) throw new Error(`Ollama HTTP ${resp.status}: ${await resp.text()}`);
      const data = (await resp.json()) as {
        models?: Array<{ name?: string; model?: string; context_length?: number }>;
      };
      const seen = new Set<string>();
      const out: ModelDescriptor[] = [];
      for (const m of data.models ?? []) {
        const id = m.name || m.model || "";
        if (id && !seen.has(id)) {
          seen.add(id);
          out.push({ id, contextLength: parsePositiveCtx(m.context_length) });
        }
      }
      return out;
    }

    const base = (cfg.apiBase || (provider !== "custom" ? DEFAULT_BASES[provider] : "")).replace(/\/+$/, "");
    if (!base) {
      throw new Error("Configure Custom Base URL first to fetch models.");
    }
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const resp = await fetch(`${base}/models`, { headers, signal });
    if (!resp.ok) throw new Error(`Endpoint HTTP ${resp.status}: ${await resp.text()}`);
    const data = (await resp.json()) as {
      data?: Array<Record<string, unknown>>;
      models?: Array<Record<string, unknown>>;
    };
    const items = data.data ?? data.models ?? [];
    const seen = new Set<string>();
    const out: ModelDescriptor[] = [];
    for (const m of items) {
      const id = String(m.id ?? m.name ?? "");
      if (id && !seen.has(id)) {
        seen.add(id);
        const top = (m.top_provider as Record<string, unknown> | undefined) ?? {};
        const ctx = parsePositiveCtx(
          m.context_length ?? m.max_context_length ?? m.max_model_len ?? m.context_window ?? top.context_length,
        );
        out.push({ id, contextLength: ctx });
      }
    }
    return out;
  }

  async chat(
    cfg: ProviderConfig,
    messages: ChatMessage[],
    tools: ToolDefinition[],
    signal?: AbortSignal,
  ): Promise<ModelCompletion> {
    const provider = cfg.provider;
    const model = cfg.model || DEFAULT_MODELS[provider];

    if (provider === "gemini") {
      return this.callGemini(model, cfg.apiKey ?? "", cfg.apiBase || DEFAULT_BASES.gemini, messages, tools, signal);
    }
    if (provider === "anthropic") {
      return this.callAnthropic(model, cfg.apiKey ?? "", cfg.apiBase || DEFAULT_BASES.anthropic, messages, tools, signal);
    }
    if (provider === "ollama") {
      return this.callOllama(model, cfg.apiBase || DEFAULT_BASES.ollama, messages, tools, signal);
    }
    const base = cfg.apiBase || (provider !== "custom" ? DEFAULT_BASES[provider] : "");
    if (!base) {
      throw new Error("Custom provider requires frontierAgent.apiBase URL.");
    }
    return this.callOpenAICompat(model, cfg.apiKey ?? "", base, messages, tools, signal);
  }

  private async callOpenAICompat(
    model: string,
    apiKey: string,
    baseUrl: string,
    messages: ChatMessage[],
    tools: ToolDefinition[],
    signal?: AbortSignal,
  ): Promise<ModelCompletion> {
    if (!apiKey && baseUrl.includes("api.openai.com")) {
      throw new Error("Missing API key. Run 'FrontierAgent: Configure Model Provider & API Key'.");
    }

    const isGemRoute = /gemini-2\.5|gemini-3|gemini-4|gemini-5|gemini\/|thinking/i.test(model);
    const mappedMessages = messages.map((m) => {
      if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
        return {
          role: "assistant",
          content: m.content || null,
          tool_calls: m.toolCalls.map((tc, tcIdx) => {
            const tcPayload: Record<string, unknown> = {
              id: tc.id,
              type: "function",
              function: { name: tc.name, arguments: JSON.stringify(tc.args) },
            };
            if (tc.thoughtSignature) {
              tcPayload.extra_content = { google: { thought_signature: tc.thoughtSignature } };
            } else if (tcIdx === 0 && isGemRoute) {
              tcPayload.extra_content = { google: { thought_signature: "skip_thought_signature_validator" } };
            }
            return tcPayload;
          }),
        };
      }
      if (m.role === "tool") {
        return { role: "tool", tool_call_id: m.toolCallId ?? "tool_0", content: m.content };
      }
      if (m.images && m.images.length > 0 && m.role === "user") {
        return {
          role: "user",
          content: [
            { type: "text", text: m.content || "See attached image." },
            ...m.images.map((img) => ({
              type: "image_url",
              image_url: { url: `data:${img.mimeType};base64,${img.data}` },
            })),
          ],
        };
      }
      return { role: m.role, content: m.content };
    });

    const endpoint = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const resp = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: mappedMessages,
        tools: tools.map((t) => ({ type: "function", function: t })),
      }),
      signal,
    });
    if (!resp.ok) {
      throw new Error(`Provider HTTP ${resp.status}: ${await resp.text()}`);
    }
    const data = (await resp.json()) as {
      usage?: { prompt_tokens?: number };
      choices?: Array<{
        message?: {
          content?: string;
          tool_calls?: Array<{
            id?: string;
            thought_signature?: string;
            extra_content?: { google?: { thought_signature?: string } };
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };
    const msg = data.choices?.[0]?.message;
    const calls: ToolCallRequest[] = (msg?.tool_calls ?? []).map((tc, i) => {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(tc.function?.arguments ?? "{}") as Record<string, unknown>;
      } catch {
        args = {};
      }
      const sig = tc.extra_content?.google?.thought_signature ?? tc.thought_signature;
      return {
        id: tc.id ?? `call_${i}`,
        name: tc.function?.name ?? "",
        args,
        ...(sig ? { thoughtSignature: sig } : {}),
      };
    });
    return { text: msg?.content ?? "", toolCalls: calls, promptTokens: data.usage?.prompt_tokens };
  }

  private async callGemini(
    model: string,
    apiKey: string,
    baseUrl: string,
    messages: ChatMessage[],
    tools: ToolDefinition[],
    signal?: AbortSignal,
  ): Promise<ModelCompletion> {
    if (!apiKey) {
      throw new Error("Missing Gemini API key. Run 'FrontierAgent: Configure Model Provider & API Key'.");
    }
    const systemMsg = messages.find((m) => m.role === "system")?.content;
    const contents: Array<{ role: string; parts: unknown[] }> = [];
    const gemLower = model.toLowerCase();
    const requiresSig = /gemini-3|gemini-4|2\.5|thinking/.test(gemLower);

    for (const m of messages) {
      if (m.role === "system") continue;
      if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
        const parts: unknown[] = [];
        if (m.content) parts.push({ text: m.content });
        m.toolCalls.forEach((tc, tcIdx) => {
          const fcPart: Record<string, unknown> = { functionCall: { name: tc.name, args: tc.args } };
          if (tc.thoughtSignature) {
            fcPart.thoughtSignature = tc.thoughtSignature;
          } else if (tcIdx === 0 && requiresSig) {
            fcPart.thoughtSignature = "skip_thought_signature_validator";
          }
          parts.push(fcPart);
        });
        contents.push({ role: "model", parts });
        continue;
      }
      if (m.role === "tool") {
        const fnRespPart = { functionResponse: { name: m.toolName ?? "tool", response: { result: m.content } } };
        const prev = contents[contents.length - 1];
        if (prev && prev.role === "user" && prev.parts.length > 0 && "functionResponse" in (prev.parts[0] as Record<string, unknown>)) {
          prev.parts.push(fnRespPart);
        } else {
          contents.push({ role: "user", parts: [fnRespPart] });
        }
        continue;
      }
      const parts: unknown[] = [{ text: m.content }];
      for (const img of m.images ?? []) {
        parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
      }
      contents.push({ role: m.role === "assistant" ? "model" : "user", parts });
    }

    const endpoint = `${baseUrl.replace(/\/+$/, "")}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body: Record<string, unknown> = {
      contents,
      tools: tools.length > 0 ? [{ functionDeclarations: tools }] : undefined,
    };
    if (systemMsg) body.systemInstruction = { parts: [{ text: systemMsg }] };

    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!resp.ok) {
      throw new Error(`Gemini HTTP ${resp.status}: ${await resp.text()}`);
    }
    const data = (await resp.json()) as {
      usageMetadata?: { promptTokenCount?: number };
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            thoughtSignature?: string;
            thought_signature?: string;
            functionCall?: { name?: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    };
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const textParts: string[] = [];
    const calls: ToolCallRequest[] = [];
    parts.forEach((p, idx) => {
      if (p.text) textParts.push(p.text);
      if (p.functionCall?.name) {
        const sig = p.thoughtSignature ?? p.thought_signature;
        calls.push({
          id: `gem_${idx}`,
          name: p.functionCall.name,
          args: p.functionCall.args ?? {},
          ...(sig ? { thoughtSignature: sig } : {}),
        });
      }
    });
    return { text: textParts.join("\n"), toolCalls: calls, promptTokens: data.usageMetadata?.promptTokenCount };
  }

  private async callAnthropic(
    model: string,
    apiKey: string,
    baseUrl: string,
    messages: ChatMessage[],
    tools: ToolDefinition[],
    signal?: AbortSignal,
  ): Promise<ModelCompletion> {
    if (!apiKey) {
      throw new Error("Missing Anthropic API key. Run 'FrontierAgent: Configure Model Provider & API Key'.");
    }
    const system = messages.find((m) => m.role === "system")?.content;
    const mapped = messages
      .filter((m) => m.role !== "system")
      .map((m) => {
        if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
          const blocks: unknown[] = [];
          if (m.content) blocks.push({ type: "text", text: m.content });
          for (const tc of m.toolCalls) {
            blocks.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.args });
          }
          return { role: "assistant", content: blocks };
        }
        if (m.role === "tool") {
          return {
            role: "user",
            content: [{ type: "tool_result", tool_use_id: m.toolCallId ?? "tool_0", content: m.content }],
          };
        }
        if (m.images && m.images.length > 0 && m.role === "user") {
          return {
            role: "user",
            content: [
              { type: "text", text: m.content || "See attached image." },
              ...m.images.map((img) => ({
                type: "image",
                source: { type: "base64", media_type: img.mimeType, data: img.data },
              })),
            ],
          };
        }
        return { role: m.role, content: m.content };
      });

    const endpoint = `${baseUrl.replace(/\/+$/, "")}/messages`;
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system,
        messages: mapped,
        tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
      }),
      signal,
    });
    if (!resp.ok) {
      throw new Error(`Anthropic HTTP ${resp.status}: ${await resp.text()}`);
    }
    const data = (await resp.json()) as {
      usage?: { input_tokens?: number };
      content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }>;
    };
    const texts: string[] = [];
    const calls: ToolCallRequest[] = [];
    for (const block of data.content ?? []) {
      if (block.type === "text" && block.text) texts.push(block.text);
      if (block.type === "tool_use" && block.name) {
        calls.push({ id: block.id ?? "ant_0", name: block.name, args: block.input ?? {} });
      }
    }
    return { text: texts.join("\n"), toolCalls: calls, promptTokens: data.usage?.input_tokens };
  }

  private async callOllama(
    model: string,
    host: string,
    messages: ChatMessage[],
    tools: ToolDefinition[],
    signal?: AbortSignal,
  ): Promise<ModelCompletion> {
    const endpoint = `${host.replace(/\/+$/, "")}/api/chat`;
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        messages: messages.map((m) => ({
          role: m.role === "tool" ? "tool" : m.role,
          content: m.content,
          ...(m.images && m.images.length > 0 ? { images: m.images.map((i) => i.data) } : {}),
        })),
        tools: tools.map((t) => ({ type: "function", function: t })),
      }),
      signal,
    });
    if (!resp.ok) {
      throw new Error(`Ollama HTTP ${resp.status}: ${await resp.text()}`);
    }
    const data = (await resp.json()) as {
      prompt_eval_count?: number;
      message?: {
        content?: string;
        tool_calls?: Array<{ function?: { name?: string; arguments?: Record<string, unknown> } }>;
      };
    };
    const calls: ToolCallRequest[] = (data.message?.tool_calls ?? []).map((tc, i) => ({
      id: `oll_${i}`,
      name: tc.function?.name ?? "",
      args: tc.function?.arguments ?? {},
    }));
    return { text: data.message?.content ?? "", toolCalls: calls, promptTokens: data.prompt_eval_count };
  }
}
