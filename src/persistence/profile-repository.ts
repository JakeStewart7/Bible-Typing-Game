import type { AppStorage, StoredValue } from './storage.ts';
import { decodeJson } from './storage.ts';

const nonNegativeNumber = (raw: string): number | null => {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
};

const xpValue: StoredValue<number> = {
  key: 'verseTypeXp',
  decode: nonNegativeNumber,
  encode: String
};

const bestWpmValue: StoredValue<number> = {
  key: 'verseTypeBest',
  decode: nonNegativeNumber,
  encode: String
};

const sessionsValue: StoredValue<number[]> = {
  key: 'verseTypeWpmSessions',
  decode: decodeJson((value): value is number[] =>
    Array.isArray(value) && value.every(item => typeof item === 'number' && Number.isFinite(item) && item >= 0))
};

export type StoredProfile = {
  xp: number;
  bestWpm: number;
  sessions: number[];
};

type JourneySpeeds = { best: number; total: number; count: number; recent: number[] };

const journeySpeeds: StoredValue<JourneySpeeds> = {
  key: 'verseTypeJourneySpeeds',
  decode: decodeJson((value): value is JourneySpeeds => {
    if (!value || typeof value !== 'object') return false;
    const speed = value as Partial<JourneySpeeds>;
    return Array.isArray(speed.recent) && speed.recent.length <= 5
      && [speed.best, speed.total, speed.count, ...speed.recent].every(n => Number.isSafeInteger(n) && n >= 0);
  })
};

export class ProfileRepository {
  private readonly storage: AppStorage;

  constructor(storage: AppStorage) {
    this.storage = storage;
  }

  read(): StoredProfile {
    return {
      xp: this.storage.read(xpValue, 0),
      bestWpm: this.storage.read(bestWpmValue, 0),
      sessions: this.storage.read(sessionsValue, [])
    };
  }

  readJourneySpeeds(): JourneySpeeds {
    return this.storage.read(journeySpeeds, { best: 0, total: 0, count: 0, recent: [] });
  }

  recordJourneySpeed(wpm: number, best: number): void {
    const previous = this.readJourneySpeeds();
    this.storage.write(journeySpeeds, {
      best: Math.max(previous.best, best),
      total: previous.total + wpm,
      count: previous.count + 1,
      recent: [...previous.recent, wpm].slice(-5)
    });
  }

  recordSession(wpm: number, earnedXp: number): StoredProfile {
    const profile = this.read();
    const updated = {
      xp: profile.xp + earnedXp,
      bestWpm: Math.max(profile.bestWpm, wpm),
      sessions: [...profile.sessions, wpm]
    };
    this.storage.write(xpValue, updated.xp);
    this.storage.write(bestWpmValue, updated.bestWpm);
    this.storage.write(sessionsValue, updated.sessions);
    return updated;
  }
}
