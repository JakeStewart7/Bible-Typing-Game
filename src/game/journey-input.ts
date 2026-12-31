import type { Game } from './state';
import type { TypingInputUpdate } from '../typing/session';

// A click ahead can leave blanks. They never count as attempts or saved progress.
export const blank = '□';

export function updateJourneyInput(game: Game, value: string, strict: boolean): TypingInputUpdate {
  const previousLength = game.typed.length;
  const hadStarted = game.startTime !== null;
  game.startTime ??= Date.now();
  const chars = value.slice(0, game.chars.length).split('');
  let validatedLength = 0;
  let progress = 0;
  for (const [index, char] of chars.entries()) {
    if (char === blank) continue;
    const correct = char === game.chars[index];
    if (!game.attempted[index]) {
      game.attempted[index] = true;
      game.firstAttemptCorrect[index] = correct;
      game.accuracyTotal++;
      if (correct) game.accuracyCorrect++;
    }
    if (strict && !correct && index >= previousLength) {
      chars.length = index + 1;
      break;
    }
    if (correct || !strict) {
      progress++;
      if (index === validatedLength) validatedLength++;
    }
  }
  game.typed = chars;
  game.errors = game.accuracyTotal - game.accuracyCorrect;
  game.journeyProgress = progress;
  const advanced = chars.length > previousLength;
  return {
    previousLength, hadStarted, advanced, validatedLength,
    lastCharacterCorrect: advanced ? chars[chars.length - 1] === game.chars[chars.length - 1] : null,
    completed: validatedLength === game.chars.length
  };
}
