/** LoopCircuit-compatible anti-thrashing state breaker for VS Code agent turns. */

import crypto from "node:crypto";

export type TripReason = "max_steps" | "thrash_1step" | "thrash_2step" | "error_vortex";

export interface StepCheckResult {
  allowed: boolean;
  trippedReason: TripReason | null;
  interventionPrompt: string | null;
  stepCount: number;
}

/** Tracks tool fingerprints across a turn to stop infinite loops and ping-pong thrashing. */
export class AgentCircuitBreaker {
  readonly maxSteps: number;
  readonly thrashThreshold: number;
  readonly compactionThresholdTokens: number;
  private stepCount = 0;
  private readonly fingerprints: string[] = [];
  private readonly errorCounts = new Map<string, number>();

  constructor(options: { maxSteps?: number; thrashThreshold?: number; contextLength?: number } = {}) {
    this.maxSteps = options.maxSteps ?? 60;
    this.thrashThreshold = options.thrashThreshold ?? 3;
    const ctxLen = options.contextLength && options.contextLength >= 1024 ? options.contextLength : 128_000;
    this.compactionThresholdTokens = Math.floor(ctxLen * 0.8);
  }

  shouldCompact(observedOrEstimatedTokens: number): boolean {
    return observedOrEstimatedTokens >= this.compactionThresholdTokens;
  }

  static computeFingerprint(toolName: string, args: Record<string, unknown>): string {
    const keys = Object.keys(args).sort();
    const canonical = `${toolName}:${JSON.stringify(args, keys)}`;
    return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 16);
  }

  recordStep(toolName: string, args: Record<string, unknown>, errorText?: string | null): StepCheckResult {
    this.stepCount += 1;
    if (this.stepCount > this.maxSteps) {
      return {
        allowed: false,
        trippedReason: "max_steps",
        interventionPrompt:
          `[LoopGovernor] Step limit (${this.maxSteps}) reached. Stop issuing tool calls and synthesize your final answer from gathered evidence.`,
        stepCount: this.stepCount,
      };
    }

    const fp = AgentCircuitBreaker.computeFingerprint(toolName, args);
    this.fingerprints.push(fp);

    if (errorText) {
      const cleaned = errorText
        .replace(/0x[0-9a-fA-F]+/g, "0xADDR")
        .replace(/line \d+/gi, "line N")
        .replace(/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?/g, "TIMESTAMP")
        .replace(/\s+/g, " ")
        .trim();
      const normErr =
        cleaned.length <= 150
          ? cleaned
          : `${cleaned.slice(0, 134)}..#${crypto.createHash("sha256").update(cleaned.slice(134)).digest("hex").slice(0, 8)}`;
      const nextCount = (this.errorCounts.get(normErr) ?? 0) + 1;
      this.errorCounts.set(normErr, nextCount);
      if (nextCount >= this.thrashThreshold) {
        return {
          allowed: false,
          trippedReason: "error_vortex",
          interventionPrompt:
            `[LoopGovernor] Repeated identical error (${nextCount}x) in '${toolName}'. Change strategy instead of retrying the same arguments.`,
          stepCount: this.stepCount,
        };
      }
    }

    const n = this.fingerprints.length;
    if (n >= this.thrashThreshold) {
      const tail = this.fingerprints.slice(n - this.thrashThreshold);
      if (tail.every((x) => x === tail[0])) {
        return {
          allowed: false,
          trippedReason: "thrash_1step",
          interventionPrompt:
            `[LoopGovernor] 1-step repetition detected on '${toolName}'. Choose a different action or provide your final answer.`,
          stepCount: this.stepCount,
        };
      }
    }

    if (n >= 4) {
      const [a, b, c, d] = this.fingerprints.slice(n - 4);
      if (a === c && b === d && a !== b) {
        return {
          allowed: false,
          trippedReason: "thrash_2step",
          interventionPrompt:
            "[LoopGovernor] 2-step ping-pong cycle (A -> B -> A -> B) detected. Break the oscillation.",
          stepCount: this.stepCount,
        };
      }
    }

    return { allowed: true, trippedReason: null, interventionPrompt: null, stepCount: this.stepCount };
  }

  getStats(): { steps: number; uniqueFingerprints: number } {
    return {
      steps: this.stepCount,
      uniqueFingerprints: new Set(this.fingerprints).size,
    };
  }
}
