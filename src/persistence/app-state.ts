import { normalizeCampaignProgress, type CampaignChunk, type CampaignProgress } from '../campaign.ts';
import {
  emptyPlaylistState,
  PLAYLIST_STATE_VERSION
} from '../memory/domain/playlists.ts';
import type { PlaylistState } from '../memory/domain/playlists.ts';
import {
  createPassageId,
  samePassageReference,
  type PassageReference
} from '../memory/domain/passage.ts';
import type { AppStorage, StoredValue } from './storage.ts';
import { decodeJson } from './storage.ts';

export type { PassageReference } from '../memory/domain/passage.ts';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPassageReference = (value: unknown): value is PassageReference =>
  isRecord(value) &&
  typeof value.book === 'string' &&
  Number.isInteger(value.chapter) && Number(value.chapter) > 0 &&
  Number.isInteger(value.startVerse) && Number(value.startVerse) > 0 &&
  Number.isInteger(value.endVerse) && Number(value.endVerse) >= Number(value.startVerse) &&
  typeof value.translation === 'string';

const campaignProgressValue: StoredValue<CampaignProgress> = {
  key: 'verseTypeCampaignProgress',
  decode: decodeJson((value): value is CampaignProgress =>
    isRecord(value) && Object.values(value).every(stars => Number.isInteger(stars) && Number(stars) >= 0 && Number(stars) <= 5))
};

const journeyPositionValue: StoredValue<CampaignChunk> = {
  key: 'verseTypeJourneyPosition',
  decode: decodeJson((value): value is CampaignChunk =>
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.book === 'string' &&
    Number.isInteger(value.chapter) &&
    Number.isInteger(value.startVerse) &&
    Number.isInteger(value.endVerse))
};

const favoritePassagesValue: StoredValue<PassageReference[]> = {
  key: 'verseTypeMemoryFavorites',
  decode: decodeJson((value): value is PassageReference[] =>
    Array.isArray(value) && value.every(isPassageReference))
};

const practiceFavoritePassagesValue: StoredValue<PassageReference[]> = {
  key: 'verseTypePracticeFavorites',
  decode: decodeJson((value): value is PassageReference[] =>
    Array.isArray(value) && value.every(isPassageReference))
};

const recentPassagesValue: StoredValue<PassageReference[]> = {
  key: 'verseTypeRecentPassages',
  decode: decodeJson((value): value is PassageReference[] =>
    Array.isArray(value) && value.every(isPassageReference))
};

const playlistStateValue: StoredValue<PlaylistState> = {
  key: 'verseTypeMemorizationPlaylists',
  decode: decodeJson(isPlaylistState)
};

const cursorSmoothingValue: StoredValue<boolean> = {
  key: 'verseTypeCursorSmoothing',
  decode: decodeJson((value): value is boolean => typeof value === 'boolean')
};

const journeyAdvancedStatsValue: StoredValue<boolean> = {
  key: 'verseTypeJourneyAdvancedStats',
  decode: decodeJson((value): value is boolean => typeof value === 'boolean')
};

export type JourneyFontSize = 'very-small' | 'small' | 'medium' | 'large' | 'very-large';

const journeyOptions = {
  chapterCounts: { ...journeyAdvancedStatsValue, key: 'verseTypeJourneyChapterCounts' },
  requireCorrections: { ...journeyAdvancedStatsValue, key: 'verseTypeJourneyRequireCorrections' }
};

const journeyReaderFontSizeValue: StoredValue<JourneyFontSize> = {
  key: 'verseTypeJourneyReaderFontSize',
  decode: decodeJson((value): value is JourneyFontSize =>
    value === 'very-small' || value === 'small' || value === 'medium' || value === 'large' || value === 'very-large')
};

const journeyReaderFontStyleValue: StoredValue<'serif' | 'sans' | 'mono'> = {
  key: 'verseTypeJourneyReaderFontStyle',
  decode: decodeJson((value): value is 'serif' | 'sans' | 'mono' =>
    value === 'serif' || value === 'sans' || value === 'mono')
};

export class AppStateRepository {
  private readonly storage: AppStorage;

  constructor(storage: AppStorage) {
    this.storage = storage;
  }

  readCampaignProgress(): CampaignProgress {
    return normalizeCampaignProgress(this.storage.read(campaignProgressValue, {}));
  }

  writeCampaignProgress(progress: CampaignProgress): void {
    this.storage.write(campaignProgressValue, normalizeCampaignProgress(progress));
  }

  readJourneyPosition(): CampaignChunk | null {
    return this.storage.read(journeyPositionValue, null);
  }

  writeJourneyPosition(chunk: CampaignChunk): void {
    this.storage.write(journeyPositionValue, chunk);
  }

  readMemoryFavorites(): PassageReference[] {
    return this.storage.read(favoritePassagesValue, []);
  }

  writeMemoryFavorites(favorites: PassageReference[]): void {
    this.storage.write(favoritePassagesValue, favorites);
  }

  readPracticeFavorites(): PassageReference[] {
    return this.storage.read(practiceFavoritePassagesValue, []);
  }

  writePracticeFavorites(favorites: PassageReference[]): void {
    this.storage.write(practiceFavoritePassagesValue, favorites);
  }

  readRecentPassages(): PassageReference[] {
    return this.storage.read(recentPassagesValue, []);
  }

  recordRecentPassage(passage: PassageReference): PassageReference[] {
    const distinct = this.readRecentPassages().filter(item => !samePassageReference(item, passage));
    const recent = [passage, ...distinct].slice(0, 10);
    this.storage.write(recentPassagesValue, recent);
    return recent;
  }

  readPlaylistState(): PlaylistState {
    return this.storage.read(playlistStateValue, emptyPlaylistState());
  }

  writePlaylistState(state: PlaylistState): void {
    this.storage.write(playlistStateValue, state);
  }

  readCursorSmoothing(): boolean {
    return this.storage.read(cursorSmoothingValue, true);
  }

  writeCursorSmoothing(enabled: boolean): void {
    this.storage.write(cursorSmoothingValue, enabled);
  }

  readJourneyAdvancedStats(): boolean {
    return this.storage.read(journeyAdvancedStatsValue, false);
  }

  readJourneyOption(option: keyof typeof journeyOptions): boolean {
    return this.storage.read(journeyOptions[option], false);
  }

  writeJourneyOption(option: keyof typeof journeyOptions, enabled: boolean): void {
    this.storage.write(journeyOptions[option], enabled);
  }

  writeJourneyAdvancedStats(enabled: boolean): void {
    this.storage.write(journeyAdvancedStatsValue, enabled);
  }

  readJourneyReaderFontSize(): JourneyFontSize {
    return this.storage.read(journeyReaderFontSizeValue, 'medium');
  }

  writeJourneyReaderFontSize(value: JourneyFontSize): void {
    this.storage.write(journeyReaderFontSizeValue, value);
  }

  readJourneyReaderFontStyle(): 'serif' | 'sans' | 'mono' {
    return this.storage.read(journeyReaderFontStyleValue, 'mono');
  }

  writeJourneyReaderFontStyle(value: 'serif' | 'sans' | 'mono'): void {
    this.storage.write(journeyReaderFontStyleValue, value);
  }
}

function isPlaylistState(value: unknown): value is PlaylistState {
  if (!isRecord(value) || value.version !== PLAYLIST_STATE_VERSION || !Array.isArray(value.playlists)) {
    return false;
  }
  const ids = new Set<string>();
  return value.playlists.every(playlist => {
    if (!isRecord(playlist) ||
      typeof playlist.id !== 'string' || !playlist.id ||
      typeof playlist.name !== 'string' || !playlist.name.trim() ||
      !Array.isArray(playlist.passages) || !playlist.passages.every(isPassageReference) ||
      !Number.isInteger(playlist.currentIndex)) {
      return false;
    }
    if (ids.has(playlist.id)) return false;
    ids.add(playlist.id);
    const passageIds = new Set(playlist.passages.map(createPassageId));
    if (passageIds.size !== playlist.passages.length) return false;
    const currentIndex = Number(playlist.currentIndex);
    return playlist.passages.length === 0
      ? currentIndex === 0
      : currentIndex >= 0 && currentIndex < playlist.passages.length;
  });
}
