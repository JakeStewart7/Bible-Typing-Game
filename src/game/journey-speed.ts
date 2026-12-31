export class JourneySpeed {
  private started: number | null = null;
  private samples: number[] = [];
  private best = 0;
  private sessionWpm: number | null = null;

  record(now: number, newCharacters: number, wpm: number | null) {
    this.started ??= now;
    this.sessionWpm = wpm;
    this.measure(now);
    for (let i = 0; i < newCharacters; i++) this.samples.push(now);
    this.measure(now);
  }

  measure(now: number) {
    if (this.started === null || now - this.started < 30_000) return 0;
    // The first full window may end between two input events.
    if (!this.best) this.best = Math.round(this.samples.length * 2 / 5);
    while (this.samples.length && this.samples[0]! < now - 30_000) this.samples.shift();
    this.best = Math.max(this.best, Math.round(this.samples.length * 2 / 5));
    return this.best;
  }

  finish(now: number) {
    if (this.sessionWpm === null) return null;
    const result = { wpm: this.sessionWpm, best: this.measure(now) };
    this.sessionWpm = null;
    return result;
  }
}
