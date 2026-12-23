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

  recordInput(now = Date.now()): void {
    if (this.lastInputAt !== null) {
      const gap = Math.max(0, now - this.lastInputAt);
      if (gap <= TYPING_IDLE_THRESHOLD_MS) this.activeMs += gap;
      else this.pauses++;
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
    const idle = pending > TYPING_IDLE_THRESHOLD_MS;
    return {
      activeMs: this.activeMs + (idle ? 0 : pending),
      pauses: this.pauses + (idle ? 1 : 0),
      idle
    };
  }
}
