import { BOOKS } from './bible-data.ts';
import { VERSE_COUNTS } from './verse-counts.ts';

export type CampaignChunk = {
  id: string;
  book: string;
  chapter: number;
  startVerse: number;
  endVerse: number;
};

export type CampaignProgress = Record<string, number>;

export const STAR_THRESHOLDS = [25, 40, 60, 80, 100] as const;

export function createCampaignChunks(book: string): CampaignChunk[] {
  const chapters = VERSE_COUNTS[book] ?? [];
  return chapters.flatMap((verseCount, chapterIndex) => {
    const chunks: CampaignChunk[] = [];
    for (let verse = 1; verse <= verseCount; verse++) {
      chunks.push({
        id: `${book}:${chapterIndex + 1}:${verse}-${verse}`,
        book,
        chapter: chapterIndex + 1,
        startVerse: verse,
        endVerse: verse
      });
    }
    return chunks;
  });
}

export function normalizeCampaignProgress(progress: CampaignProgress): CampaignProgress {
  const normalized: CampaignProgress = {};
  for (const [id, stars] of Object.entries(progress)) {
    const match = id.match(/^(.+):(\d+):(\d+)-(\d+)$/);
    if (!match) continue;
    const [, book, chapterText, startText, endText] = match;
    const chapter = Number(chapterText);
    const startVerse = Number(startText);
    const endVerse = Number(endText);
    const verseCount = VERSE_COUNTS[book]?.[chapter - 1] ?? 0;
    if (!verseCount || startVerse < 1 || endVerse < startVerse || endVerse > verseCount) continue;
    for (let verse = startVerse; verse <= endVerse; verse++) {
      const verseId = `${book}:${chapter}:${verse}-${verse}`;
      normalized[verseId] = Math.max(normalized[verseId] ?? 0, stars);
    }
  }
  return normalized;
}

export function completePassage(
  progress: CampaignProgress,
  passage: Pick<CampaignChunk, 'book' | 'chapter' | 'startVerse' | 'endVerse'>,
  stars: number
): CampaignProgress {
  const completed = { ...normalizeCampaignProgress(progress) };
  for (let verse = passage.startVerse; verse <= passage.endVerse; verse++) {
    const id = `${passage.book}:${passage.chapter}:${verse}-${verse}`;
    completed[id] = Math.max(completed[id] ?? 0, stars);
  }
  return completed;
}

export function starsForWpm(wpm: number, accuracy: number): number {
  const speedStars = STAR_THRESHOLDS.filter(threshold => wpm >= threshold).length;
  if (accuracy < 90) return Math.min(speedStars, 2);
  if (accuracy < 95) return Math.min(speedStars, 3);
  return speedStars;
}

export function getBookProgress(book: string, progress: CampaignProgress) {
  const chunks = createCampaignChunks(book);
  const completed = chunks.filter(chunk => (progress[chunk.id] ?? 0) > 0).length;
  const stars = chunks.reduce((total, chunk) => total + (progress[chunk.id] ?? 0), 0);
  const percent = completed === chunks.length && completed > 0 ? 100
    : completed ? Math.min(99, Math.round(completed / chunks.length * 100)) : 0;
  return { total: chunks.length, completed, stars, percent };
}

export function countCompletedChapters(book: string, progress: CampaignProgress): number {
  return (VERSE_COUNTS[book] ?? []).filter((count, index) => {
    for (let verse = 1; verse <= count; verse++) {
      if (!progress[`${book}:${index + 1}:${verse}-${verse}`]) return false;
    }
    return true;
  }).length;
}

export function getCampaignProgress(progress: CampaignProgress) {
  const summaries = BOOKS.map(book => getBookProgress(book, progress));
  const completedChapters = BOOKS.reduce((sum, book) => sum + countCompletedChapters(book, progress), 0);
  return {
    total: summaries.reduce((total, summary) => total + summary.total, 0),
    completed: summaries.reduce((total, summary) => total + summary.completed, 0),
    stars: summaries.reduce((total, summary) => total + summary.stars, 0),
    completedBooks: summaries.filter(summary => summary.percent === 100).length,
    completedChapters
  };
}

export function nextChunk(current: CampaignChunk): CampaignChunk | null {
  const chunks = createCampaignChunks(current.book);
  const index = chunks.findIndex(chunk => chunk.id === current.id);
  return chunks[index + 1] ?? null;
}

export function isChapterComplete(chunk: CampaignChunk, progress: CampaignProgress): boolean {
  return createCampaignChunks(chunk.book)
    .filter(candidate => candidate.chapter === chunk.chapter)
    .every(candidate => (progress[candidate.id] ?? 0) > 0);
}
