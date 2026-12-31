export const TYPING_IDLE_THRESHOLD_MS = 2000;

export type ActiveTypingSnapshot = {
  activeMs: number;
  pauses: number;
  idle: boolean;
};

export class ActiveTypingTracker {
  private activeMs = 0;
  private lastInputAt: number | null = null;
  private pauses = 0;
  private readonly gapLimit: number;

  constructor(gapLimit = Infinity) {
    this.gapLimit = gapLimit;
  }

  private countedGap(gap: number): number {
    const limited = Math.min(gap, this.gapLimit);
    return limited > TYPING_IDLE_THRESHOLD_MS ? 0 : limited;
  }

  recordInput(now = Date.now()): void {
    if (this.lastInputAt !== null) {
      const gap = Math.max(0, now - this.lastInputAt);
      this.activeMs += this.countedGap(gap);
      if (gap > Math.min(this.gapLimit, TYPING_IDLE_THRESHOLD_MS)) this.pauses++;
    }
    this.lastInputAt = now;
  }

  suspend(): void {
    this.lastInputAt = null;
  }

  snapshot(now = Date.now()): ActiveTypingSnapshot {
    if (this.lastInputAt === null) {
      return { activeMs: this.activeMs, pauses: this.pauses, idle: true };
    }
    const pending = Math.max(0, now - this.lastInputAt);
    const idle = pending > Math.min(this.gapLimit, TYPING_IDLE_THRESHOLD_MS);
    return {
      activeMs: this.activeMs + this.countedGap(pending),
      pauses: this.pauses + (idle ? 1 : 0),
      idle
    };
  }
}
