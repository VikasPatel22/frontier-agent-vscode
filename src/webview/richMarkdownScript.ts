/** Pure browser-safe Markdown + GFM Table + KaTeX-style LaTeX Math HTML renderer for strict-CSP VS Code Webview. */

export const RICH_MARKDOWN_CSS = String.raw`
  /* Rich Markdown Typography & Theme Colors */
  .md-body {
    font-size: 13px;
    line-height: 1.58;
    color: var(--vscode-foreground);
  }
  .md-body > *:first-child { margin-top: 0 !important; }
  .md-body > *:last-child { margin-bottom: 0 !important; }

  .md-h1 {
    font-size: 17px;
    font-weight: 700;
    color: #c4b5fd;
    margin: 14px 0 8px;
    padding-bottom: 5px;
    border-bottom: 1px solid rgba(196, 181, 253, 0.24);
    letter-spacing: -0.01em;
  }
  .md-h2 {
    font-size: 15px;
    font-weight: 700;
    color: #7dd3fc;
    margin: 13px 0 6px;
    letter-spacing: -0.005em;
  }
  .md-h3 {
    font-size: 13.5px;
    font-weight: 600;
    color: #fdba74;
    margin: 11px 0 5px;
  }
  .md-h4, .md-h5, .md-h6 {
    font-size: 13px;
    font-weight: 600;
    color: #6ee7b7;
    margin: 9px 0 4px;
  }

  .md-p { margin: 0 0 8px; }
  .md-bold { color: #f8fafc; font-weight: 650; }
  .md-em { color: #e2e8f0; font-style: italic; }
  .md-del { opacity: 0.65; text-decoration: line-through; }
  .md-hr {
    border: none;
    border-top: 1px solid rgba(255, 255, 255, 0.14);
    margin: 12px 0;
  }

  .md-link {
    color: #38bdf8;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .md-link:hover { color: #7dd3fc; }

  .md-quote {
    margin: 8px 0;
    padding: 6px 11px;
    border-left: 3px solid #8b5cf6;
    background: rgba(139, 92, 246, 0.08);
    border-radius: 0 8px 8px 0;
    color: #cbd5e1;
  }

  .md-list {
    margin: 6px 0 9px;
    padding-left: 20px;
  }
  .md-list li {
    margin: 4px 0;
    padding-left: 2px;
  }
  ul.md-list > li::marker { color: #a78bfa; font-weight: 700; }
  ul.md-list ul.md-list > li::marker { color: #38bdf8; }
  ul.md-list ul.md-list ul.md-list > li::marker { color: #34d399; }
  ol.md-list > li::marker {
    color: #38bdf8;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .md-task {
    display: inline-block;
    margin-right: 5px;
    font-size: 12px;
    color: #34d399;
  }
  .md-task.unchecked { color: #94a3b8; }

  .md-body code.inline-code {
    background: rgba(56, 189, 248, 0.12);
    color: #93c5fd;
    border: 1px solid rgba(56, 189, 248, 0.22);
    border-radius: 5px;
    padding: 1px 5px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11.8px;
  }

  .md-code-wrap {
    margin: 9px 0;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 10px;
    overflow: hidden;
    background: rgba(0, 0, 0, 0.34);
  }
  .md-code-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 10px;
    background: rgba(255, 255, 255, 0.05);
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    font-size: 10.5px;
  }
  .md-code-lang {
    font-family: var(--vscode-editor-font-family, monospace);
    color: #a78bfa;
    text-transform: lowercase;
    font-weight: 600;
  }
  .md-copy-btn {
    background: transparent;
    border: 1px solid rgba(255, 255, 255, 0.14);
    color: var(--vscode-foreground);
    border-radius: 5px;
    padding: 1px 7px;
    font-size: 10px;
    cursor: pointer;
    opacity: 0.78;
  }
  .md-copy-btn:hover { opacity: 1; background: rgba(255, 255, 255, 0.08); }
  .md-body pre.code-block {
    margin: 0;
    padding: 9px 11px;
    overflow-x: auto;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 12px;
    line-height: 1.48;
  }

  /* GFM Tables */
  .md-table-wrap {
    margin: 9px 0;
    overflow-x: auto;
    border: 1px solid rgba(255, 255, 255, 0.13);
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.025);
  }
  table.md-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
    line-height: 1.45;
  }
  table.md-table thead th {
    background: rgba(139, 92, 246, 0.16);
    color: #ddd6fe;
    font-weight: 650;
    padding: 7px 10px;
    border-bottom: 1px solid rgba(167, 139, 250, 0.3);
    white-space: nowrap;
  }
  table.md-table td {
    padding: 6px 10px;
    border-top: 1px solid rgba(255, 255, 255, 0.07);
    vertical-align: top;
  }
  table.md-table tbody tr:nth-child(even) {
    background: rgba(255, 255, 255, 0.025);
  }
  table.md-table tbody tr:hover {
    background: rgba(139, 92, 246, 0.07);
  }

  /* KaTeX-style Math Layout */
  .katex-display {
    margin: 10px 0;
    padding: 9px 12px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.035);
    border: 1px solid rgba(255, 255, 255, 0.09);
    overflow-x: auto;
    text-align: center;
  }
  .katex-math {
    font-family: "KaTeX_Main", "Cambria Math", "STIX Two Math", "Times New Roman", Georgia, serif;
    font-size: 1.05em;
    letter-spacing: 0.01em;
    white-space: nowrap;
  }
  .katex-display .katex-math { font-size: 1.15em; }
  .k-var { font-style: italic; color: #f1f5f9; }
  .k-num { color: #fbbf24; }
  .k-op { color: #f472b6; padding: 0 2px; }
  .k-sym { color: #7dd3fc; }
  .k-fn { font-style: normal; color: #6ee7b7; padding-right: 2px; }
  .k-text { font-family: var(--vscode-font-family); font-style: normal; font-size: 0.92em; color: #cbd5e1; }
  .k-bf { font-weight: 700; font-style: normal; }
  .k-bb { font-weight: 700; font-style: normal; color: #c4b5fd; }

  .k-frac {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    vertical-align: middle;
    margin: 0 3px;
    font-size: 0.88em;
    line-height: 1.15;
  }
  .k-frac > .k-num {
    padding: 0 3px 2px;
    border-bottom: 1px solid rgba(241, 245, 249, 0.72);
    color: inherit;
  }
  .k-frac > .k-den {
    padding: 2px 3px 0;
    color: inherit;
  }
  .k-sqrt {
    display: inline-flex;
    align-items: stretch;
    vertical-align: middle;
    margin: 0 2px;
  }
  .k-sqrt-idx {
    font-size: 0.68em;
    align-self: flex-start;
    margin-right: -2px;
    margin-top: -2px;
    color: #7dd3fc;
  }
  .k-rad {
    color: #7dd3fc;
    font-size: 1.1em;
    line-height: 1;
    padding-right: 1px;
  }
  .k-radicand {
    border-top: 1px solid rgba(125, 211, 252, 0.75);
    padding: 1px 3px 0 2px;
  }
  .k-bigop {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    vertical-align: middle;
    margin: 0 3px;
    line-height: 1;
  }
  .k-bigop-sym { font-size: 1.32em; color: #7dd3fc; }
  .k-bigop-sup, .k-bigop-sub { font-size: 0.68em; line-height: 1.05; }
  .k-accent-wrap {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    vertical-align: middle;
    line-height: 1;
  }
  .k-accent-mark { font-size: 0.72em; line-height: 0.5; color: #7dd3fc; }
  .k-matrix-wrap {
    display: inline-flex;
    align-items: center;
    vertical-align: middle;
    margin: 0 3px;
  }
  .k-delim {
    font-size: 1.75em;
    font-weight: 300;
    color: #94a3b8;
    line-height: 1;
    padding: 0 2px;
  }
  .k-matrix-grid {
    display: inline-grid;
    gap: 3px 10px;
    padding: 2px 4px;
    text-align: center;
  }
`;

export const RICH_MARKDOWN_SCRIPT = String.raw`
  const BT = String.fromCharCode(96);
  const FENCE = BT + BT + BT;
  const NL = String.fromCharCode(10);
  const CR = String.fromCharCode(13);
  const PH = String.fromCharCode(0);

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function sanitizeUrl(url) {
    const u = String(url || "").trim();
    if (/^https?:\/\//i.test(u) || /^mailto:/i.test(u)) return u;
    return "";
  }

  const LATEX_SYMS = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε",
    zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ",
    lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", varpi: "ϖ",
    rho: "ρ", varrho: "ϱ", sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ",
    phi: "φ", varphi: "ϕ", chi: "χ", psi: "ψ", omega: "ω",
    Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
    Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
    infty: "∞", partial: "∂", nabla: "∇", forall: "∀", exists: "∃", nexists: "∄",
    in: "∈", notin: "∉", ni: "∋", subset: "⊂", supset: "⊃", subseteq: "⊆", supseteq: "⊇",
    cup: "∪", cap: "∩", setminus: "∖", emptyset: "∅", varnothing: "∅",
    times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", ast: "∗", star: "⋆",
    circ: "∘", bullet: "•", oplus: "⊕", otimes: "⊗",
    leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠",
    approx: "≈", equiv: "≡", sim: "∼", simeq: "≃", cong: "≅", propto: "∝",
    to: "→", rightarrow: "→", leftarrow: "←", leftrightarrow: "↔",
    Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", implies: "⇒", iff: "⇔", mapsto: "↦",
    ldots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱",
    therefore: "∴", because: "∵", angle: "∠", perp: "⊥", parallel: "∥", triangle: "△",
    neg: "¬", lnot: "¬", land: "∧", lor: "∨", hbar: "ℏ", ell: "ℓ", Re: "ℜ", Im: "ℑ",
    aleph: "ℵ", wp: "℘", prime: "′", degree: "°", langle: "⟨", rangle: "⟩",
    lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", quad: "  ", qquad: "    "
  };

  const LATEX_FUNCS = new Set([
    "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan",
    "sinh", "cosh", "tanh", "log", "ln", "exp", "det", "dim", "ker", "deg",
    "gcd", "max", "min", "sup", "inf", "arg", "Pr", "mod", "bmod", "pmod"
  ]);

  const LATEX_BIGOPS = {
    sum: "∑", prod: "∏", coprod: "∐", int: "∫", iint: "∬", iiint: "∭",
    oint: "∮", bigcup: "⋃", bigcap: "⋂", bigoplus: "⨁", bigotimes: "⨂"
  };

  const BLACKBOARD = { R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ", H: "ℍ", F: "𝔽", P: "ℙ", E: "𝔼" };

  function readBraced(src, pos) {
    while (pos < src.length && (src[pos] === " " || src[pos] === NL)) pos++;
    if (pos >= src.length) return { content: "", next: pos };
    if (src[pos] === "{") {
      let depth = 0;
      let start = pos + 1;
      for (let i = pos; i < src.length; i++) {
        if (src[i] === "\\" && i + 1 < src.length) { i++; continue; }
        if (src[i] === "{") depth++;
        else if (src[i] === "}") {
          depth--;
          if (depth === 0) return { content: src.slice(start, i), next: i + 1 };
        }
      }
      return { content: src.slice(start), next: src.length };
    }
    if (src[pos] === "\\") {
      const m = src.slice(pos).match(/^\\([a-zA-Z]+|.)/);
      if (m) return { content: m[0], next: pos + m[0].length };
    }
    return { content: src[pos], next: pos + 1 };
  }

  function readOptionalBracket(src, pos) {
    while (pos < src.length && src[pos] === " ") pos++;
    if (src[pos] !== "[") return null;
    const end = src.indexOf("]", pos + 1);
    if (end === -1) return null;
    return { content: src.slice(pos + 1, end), next: end + 1 };
  }

  function renderLatexTokens(tex) {
    let out = "";
    let i = 0;
    const s = String(tex || "").trim();

    while (i < s.length) {
      const ch = s[i];
      if (ch === " " || ch === NL || ch === "\t") { i++; continue; }

      if (ch === "\\") {
        if (i + 1 < s.length && (s[i + 1] === "," || s[i + 1] === ";" || s[i + 1] === ":" || s[i + 1] === " ")) {
          out += " ";
          i += 2;
          continue;
        }
        if (i + 1 < s.length && s[i + 1] === "!") { i += 2; continue; }
        if (i + 1 < s.length && "{}$%&_#".indexOf(s[i + 1]) !== -1) {
          out += escapeHtml(s[i + 1]);
          i += 2;
          continue;
        }
        if (i + 1 < s.length && s[i + 1] === "\\") {
          out += "<br/>";
          i += 2;
          continue;
        }
        const cmdMatch = s.slice(i + 1).match(/^[a-zA-Z]+/);
        if (!cmdMatch) { out += escapeHtml(ch); i++; continue; }
        const cmd = cmdMatch[0];
        i += 1 + cmd.length;

        if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
          const num = readBraced(s, i);
          const den = readBraced(s, num.next);
          i = den.next;
          out += "<span class='k-frac'><span class='k-num'>" + renderLatexTokens(num.content) + "</span>" +
            "<span class='k-den'>" + renderLatexTokens(den.content) + "</span></span>";
          continue;
        }
        if (cmd === "sqrt") {
          const opt = readOptionalBracket(s, i);
          if (opt) i = opt.next;
          const body = readBraced(s, i);
          i = body.next;
          out += "<span class='k-sqrt'>" +
            (opt ? "<span class='k-sqrt-idx'>" + renderLatexTokens(opt.content) + "</span>" : "") +
            "<span class='k-rad'>√</span><span class='k-radicand'>" + renderLatexTokens(body.content) + "</span></span>";
          continue;
        }
        if (cmd === "text" || cmd === "textrm" || cmd === "mathrm" || cmd === "operatorname") {
          const body = readBraced(s, i);
          i = body.next;
          const cls = cmd === "text" || cmd === "textrm" ? "k-text" : "k-fn";
          out += "<span class='" + cls + "'>" + escapeHtml(body.content) + "</span>";
          continue;
        }
        if (cmd === "mathbf" || cmd === "boldsymbol" || cmd === "bm") {
          const body = readBraced(s, i);
          i = body.next;
          out += "<span class='k-bf'>" + renderLatexTokens(body.content) + "</span>";
          continue;
        }
        if (cmd === "mathbb") {
          const body = readBraced(s, i);
          i = body.next;
          const sym = BLACKBOARD[body.content.trim()] || escapeHtml(body.content);
          out += "<span class='k-bb'>" + sym + "</span>";
          continue;
        }
        if (cmd === "vec" || cmd === "hat" || cmd === "bar" || cmd === "overline" || cmd === "tilde") {
          const body = readBraced(s, i);
          i = body.next;
          const mark = cmd === "vec" ? "→" : cmd === "hat" ? "^" : cmd === "tilde" ? "~" : "¯";
          out += "<span class='k-accent-wrap'><span class='k-accent-mark'>" + mark + "</span>" +
            "<span>" + renderLatexTokens(body.content) + "</span></span>";
          continue;
        }
        if (cmd === "left" || cmd === "right") {
          while (i < s.length && s[i] === " ") i++;
          if (i < s.length && s[i] === ".") { i++; continue; }
          if (i < s.length && s[i] === "\\") {
            const d = readBraced(s, i);
            i = d.next;
            const dName = d.content.slice(1);
            out += "<span class='k-op'>" + (LATEX_SYMS[dName] || escapeHtml(d.content.slice(1))) + "</span>";
            continue;
          }
          if (i < s.length) {
            out += "<span class='k-op'>" + escapeHtml(s[i]) + "</span>";
            i++;
          }
          continue;
        }
        if (cmd === "begin") {
          const envG = readBraced(s, i);
          const env = envG.content.trim();
          const endTag = "\\end{" + env + "}";
          const endIdx = s.indexOf(endTag, envG.next);
          if (endIdx !== -1) {
            const inner = s.slice(envG.next, endIdx);
            i = endIdx + endTag.length;
            const rows = inner.split("\\\\").map((r) => r.trim()).filter(Boolean);
            const colsCount = Math.max(1, ...rows.map((r) => r.split("&").length));
            const leftD = env === "pmatrix" ? "(" : env === "bmatrix" ? "[" : env === "vmatrix" ? "|" : env === "Bmatrix" || env === "cases" ? "{" : "";
            const rightD = env === "pmatrix" ? ")" : env === "bmatrix" ? "]" : env === "vmatrix" ? "|" : env === "Bmatrix" ? "}" : "";
            let gridHtml = "<span class='k-matrix-wrap'>";
            if (leftD) gridHtml += "<span class='k-delim'>" + leftD + "</span>";
            gridHtml += "<span class='k-matrix-grid' style='grid-template-columns:repeat(" + colsCount + ",auto)'>";
            rows.forEach((r) => {
              const cells = r.split("&");
              for (let c = 0; c < colsCount; c++) {
                gridHtml += "<span>" + renderLatexTokens(cells[c] || "") + "</span>";
              }
            });
            gridHtml += "</span>";
            if (rightD) gridHtml += "<span class='k-delim'>" + rightD + "</span>";
            gridHtml += "</span>";
            out += gridHtml;
            continue;
          }
        }
        if (LATEX_BIGOPS[cmd] || cmd === "lim") {
          const symHtml = cmd === "lim"
            ? "<span class='k-fn'>lim</span>"
            : "<span class='k-bigop-sym'>" + LATEX_BIGOPS[cmd] + "</span>";
          let subHtml = "";
          let supHtml = "";
          let look = i;
          for (let pass = 0; pass < 2; pass++) {
            while (look < s.length && s[look] === " ") look++;
            if (s[look] === "_" && !subHtml) {
              const g = readBraced(s, look + 1);
              subHtml = renderLatexTokens(g.content);
              look = g.next;
            } else if (s[look] === "^" && !supHtml) {
              const g = readBraced(s, look + 1);
              supHtml = renderLatexTokens(g.content);
              look = g.next;
            }
          }
          i = look;
          if (subHtml || supHtml) {
            out += "<span class='k-bigop'>" +
              (supHtml ? "<span class='k-bigop-sup'>" + supHtml + "</span>" : "") +
              symHtml +
              (subHtml ? "<span class='k-bigop-sub'>" + subHtml + "</span>" : "") +
              "</span>";
          } else {
            out += symHtml;
          }
          continue;
        }
        if (LATEX_FUNCS.has(cmd)) {
          out += "<span class='k-fn'>" + cmd + "</span>";
          continue;
        }
        if (LATEX_SYMS[cmd]) {
          out += "<span class='k-sym'>" + LATEX_SYMS[cmd] + "</span>";
          continue;
        }
        out += "<span class='k-fn'>" + escapeHtml(cmd) + "</span>";
        continue;
      }

      if (ch === "^" || ch === "_") {
        const g = readBraced(s, i + 1);
        i = g.next;
        const tag = ch === "^" ? "sup" : "sub";
        out += "<" + tag + ">" + renderLatexTokens(g.content) + "</" + tag + ">";
        continue;
      }
      if (ch === "{") {
        const g = readBraced(s, i);
        i = g.next;
        out += renderLatexTokens(g.content);
        continue;
      }
      if (ch >= "0" && ch <= "9") {
        const nm = s.slice(i).match(/^\d+(?:\.\d+)?/);
        const numStr = nm ? nm[0] : ch;
        out += "<span class='k-num'>" + numStr + "</span>";
        i += numStr.length;
        continue;
      }
      if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) {
        out += "<span class='k-var'>" + ch + "</span>";
        i++;
        continue;
      }
      if ("+-=<>/*|!()[].,:;".indexOf(ch) !== -1) {
        const cls = "+-=<>|".indexOf(ch) !== -1 ? "k-op" : "";
        out += cls ? "<span class='" + cls + "'>" + escapeHtml(ch) + "</span>" : escapeHtml(ch);
        i++;
        continue;
      }
      out += escapeHtml(ch);
      i++;
    }
    return out;
  }

  function renderLatexToHtml(tex, displayMode) {
    const inner = "<span class='katex-math'>" + renderLatexTokens(tex) + "</span>";
    return displayMode ? "<div class='katex-display'>" + inner + "</div>" : inner;
  }

  function renderRichMarkdown(raw, copyBank) {
    const clean = String(raw ?? "").split(CR).join("");
    const codeBlocks = [];
    const inlineCodes = [];
    const mathBlocks = [];
    const mathInlines = [];

    // 1. Extract fenced code blocks
    let work = clean.replace(new RegExp(FENCE + "([^" + NL + "]*)" + NL + "?([\\s\\S]*?)" + FENCE, "g"), (_, lang, code) => {
      const idx = codeBlocks.length;
      const trimmed = code.endsWith(NL) ? code.slice(0, -1) : code;
      const langLabel = String(lang || "code").trim();
      let copyAttr = "";
      if (Array.isArray(copyBank)) {
        const cIdx = copyBank.length;
        copyBank.push(trimmed);
        copyAttr = " data-copy-idx='" + cIdx + "'";
      }
      const html =
        "<div class='md-code-wrap'>" +
          "<div class='md-code-head'><span class='md-code-lang'>" + escapeHtml(langLabel) + "</span>" +
          (copyAttr ? "<button type='button' class='md-copy-btn'" + copyAttr + ">Copy</button>" : "") +
          "</div>" +
          "<pre class='code-block'><code>" + escapeHtml(trimmed) + "</code></pre>" +
        "</div>";
      codeBlocks.push(html);
      return NL + PH + "CB" + idx + PH + NL;
    });

    // 2. Extract inline code spans before math & markdown
    work = work.replace(new RegExp(BT + "([^" + BT + NL + "]+)" + BT, "g"), (_, code) => {
      const idx = inlineCodes.length;
      inlineCodes.push("<code class='inline-code'>" + escapeHtml(code) + "</code>");
      return PH + "IC" + idx + PH;
    });

    // 3. Extract block math $$...$$ and \[...\]
    work = work.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (_, a, b) => {
      const idx = mathBlocks.length;
      mathBlocks.push(renderLatexToHtml(a !== undefined ? a : b, true));
      return NL + PH + "MB" + idx + PH + NL;
    });

    // 4. Extract inline math \(...\) and $...$
    work = work.replace(/\\\((.+?)\\\)|\$(?!\s)((?:\\.|[^$\n])+?)(?<!\s)\$/g, (full, parenTex, dollarTex) => {
      const expr = parenTex !== undefined ? parenTex : dollarTex;
      if (!expr) return full;
      // Avoid matching price pairs like "$10 and $20" unless single math expression
      if (dollarTex !== undefined && /^\d+(?:\.\d+)?$/.test(dollarTex.trim()) === false && /\s{2,}/.test(dollarTex)) {
        return full;
      }
      const idx = mathInlines.length;
      mathInlines.push(renderLatexToHtml(expr, false));
      return PH + "MI" + idx + PH;
    });

    function renderInline(rawSeg) {
      let s = escapeHtml(rawSeg);
      // Restore tokens after escaping HTML, or actually placeholders have zero HTML chars!
      s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
        const safe = sanitizeUrl(url);
        if (!safe) return escapeHtml(label);
        return "<a class='md-link' href='" + escapeHtml(safe) + "' target='_blank' rel='noopener noreferrer'>" + label + "</a>";
      });
      s = s.replace(/\*\*\*([^*\n]+)\*\*\*/g, "<strong class='md-bold'><em class='md-em'>$1</em></strong>");
      s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong class='md-bold'>$1</strong>");
      s = s.replace(/\*([^*\n]+)\*/g, "<em class='md-em'>$1</em>");
      s = s.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, "$1<em class='md-em'>$2</em>");
      s = s.replace(/~~([^~\n]+)~~/g, "<del class='md-del'>$1</del>");
      s = s.replace(new RegExp(PH + "MI(\\d+)" + PH, "g"), (_, i) => mathInlines[Number(i)] || "");
      s = s.replace(new RegExp(PH + "IC(\\d+)" + PH, "g"), (_, i) => inlineCodes[Number(i)] || "");
      return s;
    }

    function splitTableRow(row) {
      let t = row.trim();
      if (t.startsWith("|")) t = t.slice(1);
      if (t.endsWith("|")) t = t.slice(0, -1);
      return t.split("|").map((c) => c.trim());
    }

    function isTableSep(line) {
      return /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*(?::?-+:?\s*)?\|?\s*$/.test(line) && line.indexOf("-") !== -1;
    }

    function parseAlign(sepLine) {
      return splitTableRow(sepLine).map((cell) => {
        const l = cell.startsWith(":");
        const r = cell.endsWith(":");
        if (l && r) return "center";
        if (r) return "right";
        return "left";
      });
    }

    const lines = work.split(NL);
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) { i++; continue; }

      const cbMatch = trimmed.match(new RegExp("^" + PH + "CB(\\d+)" + PH + "$"));
      if (cbMatch) { out.push(codeBlocks[Number(cbMatch[1])] || ""); i++; continue; }

      const mbMatch = trimmed.match(new RegExp("^" + PH + "MB(\\d+)" + PH + "$"));
      if (mbMatch) { out.push(mathBlocks[Number(mbMatch[1])] || ""); i++; continue; }

      // Heading
      const headMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (headMatch) {
        const lvl = headMatch[1].length;
        out.push("<h" + lvl + " class='md-h" + lvl + "'>" + renderInline(headMatch[2]) + "</h" + lvl + ">");
        i++;
        continue;
      }

      // Horizontal Rule
      if (/^(\*{3,}|-{3,}|_{3,})$/.test(trimmed)) {
        out.push("<hr class='md-hr' />");
        i++;
        continue;
      }

      // GFM Table
      if (trimmed.indexOf("|") !== -1 && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const headers = splitTableRow(trimmed);
        const aligns = parseAlign(lines[i + 1]);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().indexOf("|") !== -1 && lines[i].trim() !== "") {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        let tbl = "<div class='md-table-wrap'><table class='md-table'><thead><tr>";
        headers.forEach((h, c) => {
          const al = aligns[c] || "left";
          tbl += "<th style='text-align:" + al + "'>" + renderInline(h) + "</th>";
        });
        tbl += "</tr></thead><tbody>";
        rows.forEach((r) => {
          tbl += "<tr>";
          for (let c = 0; c < headers.length; c++) {
            const al = aligns[c] || "left";
            tbl += "<td style='text-align:" + al + "'>" + renderInline(r[c] || "") + "</td>";
          }
          tbl += "</tr>";
        });
        tbl += "</tbody></table></div>";
        out.push(tbl);
        continue;
      }

      // Blockquote
      if (trimmed.startsWith(">")) {
        const qLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          qLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        out.push("<blockquote class='md-quote'>" + qLines.map((ql) => renderInline(ql)).join("<br/>") + "</blockquote>");
        continue;
      }

      // Nested Ordered / Unordered List
      const listMatch = line.match(/^(\s*)(?:([-*+])|(\d+)\.)\s+(.+)$/);
      if (listMatch) {
        const stack = [];
        let listHtml = "";
        while (i < lines.length) {
          const lm = lines[i].match(/^(\s*)(?:([-*+])|(\d+)\.)\s+(.+)$/);
          if (!lm) break;
          const indent = lm[1].replace(/\t/g, "  ").length;
          const tag = lm[3] ? "ol" : "ul";
          let content = lm[4];
          let taskPrefix = "";
          if (!lm[3]) {
            const tm = content.match(/^\[( |x|X)\]\s+(.*)$/);
            if (tm) {
              const checked = tm[1].toLowerCase() === "x";
              taskPrefix = "<span class='md-task" + (checked ? "" : " unchecked") + "'>" + (checked ? "☑" : "☐") + "</span>";
              content = tm[2];
            }
          }
          if (stack.length === 0) {
            stack.push({ tag, indent });
            listHtml += "<" + tag + " class='md-list'><li>";
          } else {
            const top = stack[stack.length - 1];
            if (indent > top.indent) {
              stack.push({ tag, indent });
              listHtml += "<" + tag + " class='md-list'><li>";
            } else {
              while (stack.length > 1 && indent < stack[stack.length - 1].indent) {
                const popped = stack.pop();
                listHtml += "</li></" + popped.tag + ">";
              }
              if (stack[stack.length - 1].tag !== tag) {
                const swapped = stack.pop();
                listHtml += "</li></" + swapped.tag + ">";
                stack.push({ tag, indent });
                listHtml += "<" + tag + " class='md-list'><li>";
              } else {
                listHtml += "</li><li>";
              }
            }
          }
          listHtml += taskPrefix + renderInline(content);
          i++;
        }
        while (stack.length > 0) {
          const closing = stack.pop();
          listHtml += "</li></" + closing.tag + ">";
        }
        out.push(listHtml);
        continue;
      }

      // Paragraph
      const pLines = [];
      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (!curTrim) break;
        if (/^(#{1,6})\s+/.test(curTrim) || curTrim.startsWith(">") || /^(\*{3,}|-{3,}|_{3,})$/.test(curTrim)) break;
        if (/^(\s*)(?:[-*+]|\d+\.)\s+/.test(cur)) break;
        if (curTrim.indexOf("|") !== -1 && i + 1 < lines.length && isTableSep(lines[i + 1])) break;
        if (new RegExp("^" + PH + "(CB|MB)\\d+" + PH + "$").test(curTrim)) break;
        pLines.push(renderInline(curTrim));
        i++;
      }
      if (pLines.length > 0) {
        out.push("<p class='md-p'>" + pLines.join("<br/>") + "</p>");
      }
    }

    return out.join("");
  }
`;
