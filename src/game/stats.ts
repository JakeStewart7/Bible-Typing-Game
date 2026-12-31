import type { Game } from './state';
import { getValidatedTypingLength } from './input.ts';

export type GameStats = { time: number; wpm: number; accuracy: number; progress: number };

export function journeyPerformance(game: Game, previous = { cleanWords: 0, streak: 0 }) {
  let { cleanWords, streak } = previous;
  let clean = true;
  for (let i = 0; i < game.firstAttemptCorrect.length; i++) {
    if (!game.attempted[i]) {
      clean = game.chars[i] === ' ';
      streak = 0;
      continue;
    }
    const correct = game.firstAttemptCorrect[i];
    streak = correct ? streak + 1 : 0;
    if (game.chars[i] === ' ') {
      clean = true;
      continue;
    }
    if (!correct) clean = false;
    if (clean && (i === game.chars.length - 1 || game.chars[i + 1] === ' ')) cleanWords++;
  }
  return { cleanWords, streak };
}

export function calculateStats(game: Game, now = Date.now()): GameStats {
  if (!game.startTime) {
    return { time: 0, wpm: 0, accuracy: 100, progress: 0 };
  }

  const elapsed = ((game.completedAt || now) - game.startTime) / 1000;
  const scoredLength = getTypingProgressLength(game);
  const wpm = elapsed > 0 ? Math.round(((scoredLength / 5) / elapsed) * 60) : 0;
  const accuracy = game.accuracyTotal === 0 ? 100 : Math.round((game.accuracyCorrect / game.accuracyTotal) * 100);

  const currentProgress = game.chars.length === 0 ? 0 : Math.round((scoredLength / game.chars.length) * 100);
  game.maxProgress = Math.max(game.maxProgress, currentProgress);

  return { time: Math.floor(elapsed), wpm, accuracy, progress: game.maxProgress };
}

export function getTypingProgressLength(game: Game): number {
  return game.journeyProgress ?? getValidatedTypingLength(game.text, game.typed.join(''));
}
