/** SearchHarnes-compatible subscription-free web search cascade & fast HTML-to-Markdown scraper. */

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
  engine: string;
}

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

export function htmlToMarkdown(html: string, maxChars = 8000): string {
  let cleaned = html
    .replace(/<(script|style|noscript|svg|nav|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl: string, inner: string) => `\n\n${"#".repeat(Number(lvl))} ${inner.replace(/<[^>]+>/g, "").trim()}\n`)
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner: string) => `\n\n\`\`\`\n${inner.replace(/<[^>]+>/g, "").trim()}\n\`\`\`\n\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1")
    .replace(/<p[^>]*>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, "[$2]($1)")
    .replace(/<[^>]+>/g, "");

  cleaned = decodeEntities(cleaned)
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();

  return cleaned.length > maxChars ? `${cleaned.slice(0, maxChars)}\n\n[... truncated ...]` : cleaned;
}

export class FreeWebSearch {
  static async search(query: string, maxResults = 5, timeoutMs = 6000): Promise<WebSearchHit[]> {
    // 1. DuckDuckGo HTML
    try {
      const resp = await fetch("https://html.duckduckgo.com/html/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT },
        body: new URLSearchParams({ q: query, b: "" }).toString(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.ok) {
        const html = await resp.text();
        const hits: WebSearchHit[] = [];
        const re = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
        let m: RegExpExecArray | null;
        while ((m = re.exec(html)) !== null && hits.length < maxResults) {
          let url = m[1];
          if (url.includes("uddg=")) {
            try {
              const parsed = new URL(url, "https://html.duckduckgo.com");
              url = parsed.searchParams.get("uddg") ?? url;
            } catch {
              // ignore
            }
          }
          hits.push({
            title: decodeEntities(m[2].replace(/<[^>]+>/g, "")).trim(),
            url,
            snippet: decodeEntities(m[3].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim(),
            engine: "duckduckgo",
          });
        }
        if (hits.length > 0) return hits;
      }
    } catch {
      // failover
    }

    // 2. Wikipedia fallback
    try {
      const endpoint = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&utf8=1`;
      const resp = await fetch(endpoint, {
        headers: { "User-Agent": `FrontierAgentVSCode/0.1.0 (${USER_AGENT})` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          query?: { search?: Array<{ title?: string; snippet?: string }> };
        };
        return (data.query?.search ?? []).slice(0, maxResults).map((item) => {
          const title = item.title ?? "";
          return {
            title,
            url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
            snippet: decodeEntities((item.snippet ?? "").replace(/<[^>]+>/g, "")),
            engine: "wikipedia",
          };
        });
      }
    } catch {
      // empty
    }

    return [];
  }

  static async scrape(url: string, timeoutMs = 8000): Promise<string> {
    try {
      const resp = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "text/html,text/plain" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) return `HTTP ${resp.status} fetching ${url}`;
      const html = await resp.text();
      return htmlToMarkdown(html);
    } catch (err) {
      return `Error scraping ${url}: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}
