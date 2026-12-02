/** GroundAnchor-compatible deterministic hallucination and numerical drift auditor. */

export interface GroundAuditResult {
  isGrounded: boolean;
  score: number;
  violations: string[];
  sanitizedText: string;
  latencyMs: number;
}

const NEGATIONS = ["not", "never", "cannot", "can't", "won't", "unsupported", "prohibited", "disabled"];
const NUM_PATTERN = /(\$?\d[\d,]*(?:\.\d+)?%?|\b\d{4}\b)/g;

/** Audits candidate agent responses against gathered workspace file & web evidence. */
export class GroundVerifier {
  readonly threshold: number;

  constructor(threshold = 0.7) {
    this.threshold = threshold;
  }

  verify(sources: string[], candidateAnswer: string): GroundAuditResult {
    const t0 = performance.now();
    if (!candidateAnswer.trim() || sources.length === 0) {
      return {
        isGrounded: true,
        score: 1.0,
        violations: [],
        sanitizedText: candidateAnswer,
        latencyMs: performance.now() - t0,
      };
    }

    const sourceCombined = sources.join("\n\n");
    const sourceLower = sourceCombined.toLowerCase();
    const sourceNums = new Set(
      (sourceCombined.match(NUM_PATTERN) ?? []).map((n) => n.replace(/,/g, "")),
    );
    const sourceHasNeg = NEGATIONS.some((neg) => sourceLower.includes(neg));

    const lines = candidateAnswer.split(/\r?\n/);
    const violations: string[] = [];
    const sanitizedLines: string[] = [];
    let totalClaims = 0;
    let groundedClaims = 0;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        sanitizedLines.push(line);
        continue;
      }
      totalClaims += 1;
      const lineNums = (trimmed.match(NUM_PATTERN) ?? []).map((n) => n.replace(/,/g, ""));
      let lineDrift = false;
      for (const num of lineNums) {
        if (num.length <= 1) continue; // ignore single-digit list/markdown indices
        if (!sourceNums.has(num)) {
          lineDrift = true;
          violations.push(`Numerical drift: '${num}' not found in gathered workspace/web evidence.`);
        }
      }

      const lineLower = trimmed.toLowerCase();
      const lineHasNeg = NEGATIONS.some((neg) => lineLower.includes(neg));
      const headWords = lineLower.split(/\s+/).filter((w) => w.length > 3).slice(0, 4);
      if (lineHasNeg !== sourceHasNeg && headWords.some((w) => sourceLower.includes(w))) {
        violations.push(`Polarity shift detected on: '${trimmed.slice(0, 60)}'`);
      }

      if (lineDrift) {
        sanitizedLines.push(`${line} [unverified numeric claim]`);
      } else {
        groundedClaims += 1;
        sanitizedLines.push(line);
      }
    }

    const score = totalClaims > 0 ? groundedClaims / totalClaims : 1.0;
    return {
      isGrounded: score >= this.threshold && violations.length === 0,
      score,
      violations,
      sanitizedText: sanitizedLines.join("\n"),
      latencyMs: performance.now() - t0,
    };
  }
}
