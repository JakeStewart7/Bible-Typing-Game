export class JourneySpeed {
  private started: number | null = null;
  private samples: number[] = [];
  private best = 0;

  record(now: number, newCharacters: number) {
    this.started ??= now;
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

  finish(now: number, wpm: number | null) {
    if (this.started === null || wpm === null) return null;
    const result = { wpm, best: this.measure(now) };
    this.started = null;
    this.samples = [];
    this.best = 0;
    return result;
  }
}
