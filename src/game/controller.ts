import { sanitizeText } from './state';
import { blank, updateJourneyInput } from './journey-input';
import { JourneySpeed } from './journey-speed';
import type { Game } from './state';
import { renderText } from '../ui/renderer';
import { updateCaretPosition, type CaretMovement } from '../ui/caret';
import { positionReaderAtActiveRange, renderChapterReader } from '../ui/chapter-reader';
import { renderStats } from '../ui/hud';
import { calculateStats, getTypingProgressLength } from './stats';
import { fetchChapter, fetchRange } from '../bible-api';
import { playComplete, playJourneyComplete, playJourneyKey, playKey, playReady } from '../audio/effects';
import { advanceEnemy, buyUpgrade, completeDefense, createDefenseState, typeCharacter } from './minigame';
import type { DefenseState, UpgradeId } from './minigame';
import type { CampaignChunk, CampaignProgress } from '../campaign';
import { createCampaignChunks } from '../campaign';
import { MODE_BONUSES, MODE_LABELS, parseGameMode } from './modes';
import { recordSession } from '../profile';
import { renderProfile } from '../ui/profile-view';
import { createDefenseView } from '../ui/defense-view';
import { BOOKS, getChapterCount } from '../bible-data';
import { getVerseCount } from '../verse-counts';
import { chooseRandomVerseRange } from '../passage-selector';
import type { AppConfig } from '../config';
import type { AppStateRepository } from '../persistence/app-state';
import { formatPassageLabel, type PassageReference } from '../memory/domain/passage.ts';
import type { ProfileRepository } from '../persistence/profile-repository';
import { decodeJson, type AppStorage } from '../persistence/storage';
import { getCurrentWordIndex, getCurrentWordRange, getHintWordIndex, isHintAvailable } from './hint';
import { analyzeSession } from './analysis';
import { BrowserSessionHistoryRepository } from './session-history';
import { selectPracticeStartPassage } from '../memory/domain/practice-library.ts';
import { createPracticeLibraryController } from '../memory/ui/practice-library-controller.ts';
import type { PlaylistCompletion } from '../memory/ui/playlist-controller.ts';
import {
  hiddenPercentForVisibleWords,
  RECALL_VISIBILITY_PRESETS,
  type RecallVisibilityPercent
} from '../memory/domain/visibility.ts';
import {
  createChapterReader,
  nextChapterReaderRange,
  normalizeChapterVerses,
  type ChapterReader,
  type ChapterVerse
} from '../typing/chapter-reader';
import { createFrameScheduler } from '../shared/frame-scheduler';
import { renderTypingChrome, updateTypingInput } from '../typing/session';
import { ActiveTypingTracker } from './active-typing';

type Controls = {
  hudEl: HTMLElement; textEl: HTMLElement; chapterReaderEl: HTMLElement;
  inputEl: HTMLInputElement; typedBarEl: HTMLElement;
  translationEl: HTMLSelectElement; bookEl: HTMLSelectElement; chapterEl: HTMLSelectElement;
  startVerseEl: HTMLSelectElement; endVerseEl: HTMLSelectElement; loadBtn: HTMLButtonElement;
  statusEl: HTMLElement; passageTitleEl: HTMLElement; resultsEl: HTMLElement;
  resultStatsEl: HTMLElement; progressFillEl: HTMLElement;
  gameModeEl: HTMLSelectElement; challengeBannerEl: HTMLElement; typingCardEl: HTMLElement;
  rewardMessageEl: HTMLElement; personalBestEl: HTMLElement;
  lifetimeWpmEl: HTMLElement; recentWpmEl: HTMLElement;
  defenseGameEl: HTMLElement; faithCountEl: HTMLElement; fortressHealthEl: HTMLElement;
  waveCountEl: HTMLElement; defeatedCountEl: HTMLElement; battlePathEl: HTMLElement;
  battleMessageEl: HTMLElement;
  readyIndicatorEl: HTMLElement; favoritePassageEl: HTMLButtonElement;
  recallPromptEl: HTMLElement;
  memoryLibraryEl: HTMLElement; practiceFavoritesEl: HTMLElement;
  memoryFavoritesEl: HTMLElement; memoryRecentEl: HTMLElement;
  resultAnalysisEl: HTMLElement;
  journeyAdvancedStatsEl: HTMLElement;
  populateBooks: () => void; populateChapters: (preferred?: number) => void;
  populateVerses: () => Promise<void>; constrainEndVerses: () => void;
  setPickerVerseProgress: (progress: Record<string, number>) => void;
};

export function initGameControllers(
  game: Game,
  controls: Controls,
  stateRepository: AppStateRepository,
  profileRepository: ProfileRepository,
  storage: AppStorage,
  config: AppConfig
) {
  const { hudEl, textEl, chapterReaderEl, inputEl, typedBarEl, translationEl, bookEl, chapterEl,
    startVerseEl, endVerseEl, loadBtn, statusEl, passageTitleEl, resultsEl,
    resultStatsEl, progressFillEl, gameModeEl, challengeBannerEl, typingCardEl,
    rewardMessageEl, personalBestEl, lifetimeWpmEl, recentWpmEl,
    defenseGameEl, faithCountEl, fortressHealthEl, waveCountEl, defeatedCountEl,
    battlePathEl, battleMessageEl,
    readyIndicatorEl, favoritePassageEl, recallPromptEl, memoryLibraryEl,
    practiceFavoritesEl,     memoryFavoritesEl, memoryRecentEl, resultAnalysisEl, journeyAdvancedStatsEl,
    populateBooks, populateChapters, populateVerses, constrainEndVerses, setPickerVerseProgress } = controls;
  let hudInterval: number | undefined;
  let hasCompleted = false;
  let defense: DefenseState = createDefenseState();
  let caretMovement: CaretMovement = 'track';
  let previousFrame = performance.now();
  let memoryHiddenPercent = 0;
  let activePassage: PassageReference | null = null;
  let lastProgressAt = Date.now();
  let hintTimer = 0;
  let revealedHintWordIndex: number | null = null;
  let animatedRevealWordIndex: number | null = null;
  let revealAnimationStartedAt = 0;
  let revealedHintEnd = -1;
  let promptedHintWordIndex: number | null = null;
  const practiceLibrary = createPracticeLibraryController({
    library: memoryLibraryEl,
    practiceFavorites: practiceFavoritesEl,
    memoryFavorites: memoryFavoritesEl,
    recent: memoryRecentEl,
    favoriteButton: favoritePassageEl
  }, stateRepository, passage => { void loadPassage(passage); });
  const sessionHistory = new BrowserSessionHistoryRepository(storage);
  const defenseView = createDefenseView({
    faith: faithCountEl, fortress: fortressHealthEl, wave: waveCountEl,
    defeated: defeatedCountEl, path: battlePathEl, message: battleMessageEl
  });
  let campaignChunk: CampaignChunk | null = null;
  let campaignHooks: {
    jump: (chunk: CampaignChunk, verses: ChapterVerse[]) => void;
    checkpoint: (chunk: CampaignChunk, next: CampaignChunk) => void;
    savePassage: (passage: PassageReference, stars: number) => void;
    progress: () => CampaignProgress;
    celebrateBook: (book: string) => void;
    returnToMenu: (book: string, chapter: number) => void;
    startNext: (chunk: CampaignChunk) => void;
  } | null = null;
  let playlistHooks: {
    complete: (passage: PassageReference) => PlaylistCompletion | null;
    continue: () => void;
    passageChanged: () => void;
  } | null = null;
  let playlistContinuation = false;
  let chapterReader: ChapterReader | null = null;
  const fixButton = document.getElementById('journey-fix');
  const wpmPaused = document.getElementById('journey-wpm-paused');
  let correctionIndex: number | null = null;
  let requireCorrections = stateRepository.readJourneyOption('requireCorrections');
  let renderedCursor: number | null = null;
  const defenseScheduler = createFrameScheduler(defenseLoop);
  const typingRenderScheduler = createFrameScheduler(() => {
    updateUI();
    updateHintState();
  });
  const readerPositionScheduler = createFrameScheduler(() => {
    if (!chapterReader || gameModeEl.value === 'defense') return;
    positionReaderAtActiveRange(textEl, chapterReaderEl);
    updateCaretPosition(textEl, game);
  });
  let campaignAutoAdvance = false;
  let verseBoundaries: { end: number; verse: number }[] = [];
  let savedVerses = 0;
  let restoredProgress = 0;
  let campaignRun: CampaignRunStats | null = null;

  function chunkAt(verse: number): CampaignChunk {
    const { book, chapter } = campaignChunk!;
    return { book, chapter, startVerse: verse, endVerse: verse, id: `${book}:${chapter}:${verse}-${verse}` };
  }

  function verseDraft(verse: number, length: number) {
    return {
      key: `verseTypeJourneyDraft:${chunkAt(verse).id}`,
      decode: decodeJson((value): value is { typed: string; first: boolean[] } =>
        typeof value === 'object' && value !== null && 'typed' in value && typeof value.typed === 'string'
        && value.typed.length > 0 && value.typed.length <= length
        && 'first' in value && Array.isArray(value.first) && value.first.length === value.typed.length
        && value.first.every(item => typeof item === 'boolean'))
    };
  }

  function currentDraft() {
    const previous = verseBoundaries[savedVerses - 1];
    const start = previous ? previous.end + 1 : 0;
    const end = verseBoundaries[savedVerses]?.end ?? game.text.length;
    const verse = campaignChunk!.startVerse + savedVerses;
    return { start, end, verse, ...verseDraft(verse, end - start) };
  }

  function completedEcho(verse: number, length: number) {
    return {
      key: `verseTypeJourneyEcho:${chunkAt(verse).id}`,
      decode: decodeJson((value): value is string => typeof value === 'string' && value.length === length)
    };
  }

  function finishDraft() {
    const draft = currentDraft();
    const typed = game.typed.slice(draft.start, draft.end).join('');
    const echo = completedEcho(draft.verse, draft.end - draft.start);
    if (typed === game.text.slice(draft.start, draft.end)) storage.remove(echo);
    else storage.write(echo, typed);
    storage.remove(draft);
  }

  function savedTyping({ verse, text }: ChapterVerse) {
    const draft = storage.read(verseDraft(verse, text.length), null);
    if (draft) return draft.typed;
    if (!campaignHooks?.progress()[chunkAt(verse).id]) return '';
    return storage.read(completedEcho(verse, text.length), text);
  }

  function restoreDraft() {
    const draft = currentDraft();
    const data = storage.read(draft, null);
    if (!data) return;
    const before = getTypingProgressLength(game);
    data.first.forEach((correct, i) => {
      game.attempted[draft.start + i] = true;
      game.firstAttemptCorrect[draft.start + i] = correct;
      game.accuracyTotal++;
      if (correct) game.accuracyCorrect++;
    });
    game.typed.push(...data.typed.split(''));
    inputEl.value = game.typed.join('');
    updateJourneyInput(game, inputEl.value, requireCorrections);
    restoredProgress += getTypingProgressLength(game) - before;
    const gap = game.typed.indexOf(blank);
    if (gap >= 0) selectCharacter(gap);
    updateCorrectionPrompt();
  }

  function syncDraft() {
    const draft = currentDraft();
    if (game.typed.length < draft.start) return;
    if (game.typed.length === draft.start) {
      storage.remove(draft);
      return;
    }
    storage.write(draft, {
      typed: game.typed.slice(draft.start).join(''),
      first: game.firstAttemptCorrect.slice(draft.start, game.typed.length)
    });
  }

  function updateVerseProgress(verseNumber?: number) {
    if (!campaignChunk || !campaignHooks) return;
    const { book, chapter } = campaignChunk;
    const progress = campaignHooks.progress();
    const selector = verseNumber === undefined ? '[data-verse]' : `[data-verse="${verseNumber}"]`;
    for (const row of chapterReaderEl.querySelectorAll<HTMLElement>(selector)) {
      const verse = row.dataset.verse;
      const number = row.querySelector<HTMLElement>('.verse-number')!;
      const complete = !!progress[`${book}:${chapter}:${verse}-${verse}`];
      if (number.dataset.complete === String(complete)) continue;
      number.dataset.complete = String(complete);
      number.setAttribute('aria-label', `Verse ${verse}, ${complete ? 'completed' : 'not completed'}`);
    }
  }

  function renderDefense() {
    defenseView.render(defense);
  }

  function defenseLoop(now: number) {
    const delta = Math.min(.1, (now - previousFrame) / 1000);
    previousFrame = now;
    if (gameModeEl.value === 'defense' && game.startTime) {
      advanceEnemy(defense, delta);
      renderDefense();
      if (defense.status === 'lost') inputEl.disabled = true;
    }
    if (gameModeEl.value === 'defense' && game.startTime && defense.status === 'playing') {
      defenseScheduler.schedule();
    }
  }

  function scheduleDefenseFrame() {
    previousFrame = performance.now();
    defenseScheduler.schedule();
  }

  let displayedBest = 0;
  function updateProfile(liveBest = 0) {
    const speeds = profileRepository.readJourneySpeeds();
    displayedBest = Math.max(liveBest, speeds.best);
    renderProfile({
      bestWpm: personalBestEl, lifetimeWpm: lifetimeWpmEl, recentWpm: recentWpmEl
    }, speeds, liveBest);
  }

  function saveJourneySpeed() {
    if (!campaignRun) return;
    const now = Date.now();
    const result = campaignRun.speed.finish(now, journeyWpm(campaignRun, now));
    if (!result) return;
    profileRepository.recordJourneySpeed(result.wpm, result.best);
    updateProfile();
  }
  window.addEventListener('pagehide', saveJourneySpeed);

  async function loadRandomDefensePassage(): Promise<void> {
    const book = BOOKS[Math.floor(Math.random() * BOOKS.length)] ?? 'John';
    const chapter = Math.floor(Math.random() * getChapterCount(book)) + 1;
    const range = chooseRandomVerseRange(getVerseCount(book, chapter), 7);
    statusEl.textContent = 'Loading a random seven-verse defense passage...';
    try {
      const data = await fetchRange(book, chapter, range.start, range.end, 'kjv', false);
      const text = sanitizeText(data.verses?.map(verse => verse.text).join(' ') || '');
      if (!text) throw new Error('Random defense passage was empty.');
      chapterReader = null;
      game.text = text;
      game.chars = text.split('');
      passageTitleEl.textContent = formatPassageLabel({
        book,
        chapter,
        startVerse: range.start,
        endVerse: range.end
      });
      statusEl.textContent = '';
      restartGame();
    } catch (error) {
      console.error(error);
      statusEl.textContent = 'We could not load an Arcade passage. Please try Arcade again.';
    }
  }

  function setMode() {
    const mode = parseGameMode(gameModeEl.value);
    typingCardEl.dataset.mode = mode;
    challengeBannerEl.textContent = MODE_LABELS[mode];
    defenseGameEl.classList.toggle('is-hidden', mode !== 'defense');
    document.getElementById('playlist-library')?.classList.toggle('is-hidden', mode === 'defense');
    practiceLibrary.setContext(mode, activePassage);
    renderDefense();
    if (chapterReader && !campaignChunk && mode !== 'defense') {
      updateUI(false);
      queueReaderPosition();
    }
    if (mode === 'defense') void loadRandomDefensePassage();
  }

  function updateUI(updateHud = true) {
    const revealAnimationElapsedMs = Date.now() - revealAnimationStartedAt;
    if (revealAnimationElapsedMs >= 500) animatedRevealWordIndex = null;
    if (chapterReader && gameModeEl.value !== 'defense') {
      renderedCursor = campaignChunk ? inputEl.selectionStart : null;
      renderChapterReader(
        textEl,
        chapterReaderEl,
        chapterReader,
        game,
        revealedHintWordIndex,
        promptedHintWordIndex,
        animatedRevealWordIndex,
        revealAnimationElapsedMs,
        renderedCursor,
        campaignChunk ? savedTyping : undefined
      );
    } else {
      renderText(
        textEl,
        game,
        revealedHintWordIndex,
        promptedHintWordIndex,
        animatedRevealWordIndex,
        revealAnimationElapsedMs
      );
    }
    positionRecallPrompt();
    renderTypingChrome(game, {
      text: textEl,
      typedBar: typedBarEl,
      progressFill: progressFillEl,
      hud: updateHud && !campaignChunk ? hudEl : undefined
    }, caretMovement);
    if (campaignChunk) renderJourneyStats();
    caretMovement = 'track';
  }

  function queueTypingRender(): void {
    typingRenderScheduler.schedule();
  }

  function focusInput(): void {
    inputEl.focus({ preventScroll: gameModeEl.value === 'defense' });
  }

  function shouldKeepTypingFocus(): boolean {
    const gameScreen = document.getElementById('game-screen');
    const interactiveOverlay = document.querySelector(
      '.passage-picker:not(.is-hidden), .settings-menu:not(.is-hidden), .modal-backdrop:not(.is-hidden)'
    );
    return gameModeEl.value !== 'defense' && !inputEl.disabled
      && !gameScreen?.classList.contains('is-hidden')
      && !gameScreen?.classList.contains('campaign-play')
      && !interactiveOverlay;
  }

  function queueReaderPosition(): void {
    readerPositionScheduler.reschedule();
  }

  function restartGame(resume = false) {
    if (campaignChunk && !resume) {
      const draft = currentDraft();
      if (game.typed.length > draft.start) storage.remove(draft);
    }
    savedVerses = 0;
    restoredProgress = 0;
    game.typed = [];
    game.errors = 0;
    game.attempted = [];
    game.firstAttemptCorrect = [];
    game.accuracyCorrect = 0;
    game.accuracyTotal = 0;
    game.accuracyCursor = 0;
    game.blockedAccuracyIndex = null;
    game.maxProgress = 0;
    game.journeyProgress = undefined;
    game.startTime = null;
    game.completedAt = undefined;
    hasCompleted = false;
    lastProgressAt = Date.now();
    revealedHintWordIndex = null;
    animatedRevealWordIndex = null;
    revealAnimationStartedAt = 0;
    revealedHintEnd = -1;
    promptedHintWordIndex = null;
    defense = createDefenseState();
    defenseView.reset();
    inputEl.value = '';
    correctionIndex = null;
    fixButton?.classList.add('is-hidden');
    if (campaignChunk) inputEl.maxLength = game.chars.length;
    else inputEl.removeAttribute('maxlength');
    inputEl.disabled = false;
    if (campaignChunk && resume) restoreDraft();
    caretMovement = 'teleport';
    resultsEl.classList.add('is-hidden');
    document.getElementById('next-passage')?.classList.remove('is-hidden');
    updateUI(false);
    if (chapterReader && gameModeEl.value !== 'defense') {
      queueReaderPosition();
    }
    window.clearInterval(hudInterval);
    hudInterval = window.setInterval(() => {
      if (campaignChunk) renderJourneyStats();
      else renderStats(hudEl, calculateStats(game));
    }, 250);
    focusInput();
    if (!campaignAutoAdvance) showReadyIndicator();
    updateHintState();
  }

  function finishGame() {
    if (hasCompleted) return;
    hasCompleted = true;
    if (gameModeEl.value === 'defense') completeDefense(defense);
    game.completedAt = Date.now();
    inputEl.disabled = true;
    window.clearInterval(hudInterval);
    let stats = calculateStats(game);
    if (campaignChunk && campaignHooks) {
      campaignRun ??= emptyCampaignRun(campaignChunk);
      finishDraft();
      campaignRun.chars += game.text.length - restoredProgress;
      campaignRun.accuracyCorrect += game.accuracyCorrect;
      campaignRun.accuracyTotal += game.accuracyTotal;
      campaignRun.verses += activePassage
        ? activePassage.endVerse - activePassage.startVerse + 1
        : 1;
      campaignRun.chapters.add(campaignChunk.chapter);
      if (activePassage) campaignHooks.savePassage(activePassage, 1);
      updateVerseProgress();
      const following = nextCampaignChapterChunk(campaignChunk);
      if (following) {
        playJourneyComplete();
        campaignAutoAdvance = true;
        passageTitleEl.textContent = `Continuing to ${following.book} ${following.chapter}`;
        statusEl.textContent = 'Preparing the next chapter…';
        campaignHooks.startNext(following);
        return;
      }
      stats = summarizeCampaignRun(campaignRun);
      saveJourneySpeed();
    }
    updateUI(false);
    resultStatsEl.innerHTML = [
      [`${stats.wpm}`, 'WPM'],
      [`${stats.accuracy}%`, 'Accuracy'],
      campaignChunk && campaignRun ? [campaignRun.accuracyTotal, 'Characters Typed'] : [`${stats.time}s`, 'Time']
    ].map(([value, label]) => `<div class="result-stat"><strong>${value}</strong><span>${label}</span></div>`).join('');
    const previousSession = sessionHistory.readPrevious();
    const analysis = analyzeSession(game, stats, previousSession);
    resultAnalysisEl.replaceChildren(...renderAnalysis(analysis));
    const mode = parseGameMode(gameModeEl.value);
    const playlistCompletion = mode === 'memory' && activePassage
      ? playlistHooks?.complete(activePassage) ?? null
      : null;
    playlistContinuation = Boolean(playlistCompletion);
    const resultsTitle = document.getElementById('results-title');
    const resultsCopy = document.getElementById('results-copy');
    const nextButton = document.getElementById('next-passage');
    const chapterSelectButton = document.getElementById('chapter-select');
    const canContinuePassage = !campaignChunk && !playlistCompletion && activePassage
      && (mode === 'practice' || mode === 'memory')
      && nextChapterReaderRange(
        activePassage,
        getVerseCount(activePassage.book, activePassage.chapter),
        followingChapter(activePassage.book, activePassage.chapter)
      );
    if (resultsTitle) resultsTitle.textContent = campaignChunk ? `End of ${campaignChunk.book}` : mode === 'defense' ? 'Arcade complete' : 'Passage complete';
    if (resultsCopy) {
      resultsCopy.textContent = playlistCompletion?.completedCycle
        ? 'Playlist complete. Your next round will begin at the first passage.'
        : mode === 'defense'
          ? 'The shadows were repelled.'
          : campaignChunk && campaignRun
            ? `${campaignRun.verses} ${campaignRun.verses === 1 ? 'verse' : 'verses'} across ${campaignRun.chapters.size} ${campaignRun.chapters.size === 1 ? 'chapter' : 'chapters'}.`
            : mode === 'memory' ? 'You practiced with less text on screen.' : '';
    }
    if (chapterSelectButton) chapterSelectButton.textContent = campaignChunk ? 'Back to selection' : 'Back to passage select';
    if (nextButton) {
      nextButton.textContent = playlistCompletion?.completedCycle
        ? 'Start playlist again'
        : playlistCompletion ? 'Next playlist passage' : canContinuePassage ? 'Continue' : 'Choose another';
      nextButton.classList.toggle('is-hidden', !campaignChunk && !playlistCompletion && !canContinuePassage);
    }
    const earnedXp = Math.max(25, Math.round((stats.wpm + stats.accuracy + game.text.length / 10) * MODE_BONUSES[mode]));
    rewardMessageEl.textContent = `✦ +${earnedXp} XP · ${gameModeEl.options[gameModeEl.selectedIndex].text.split(' — ')[0]} completed`;
    if (campaignChunk && campaignHooks) {
      const complete = getBookProgressComplete(campaignChunk.book, campaignHooks.progress());
      rewardMessageEl.textContent = complete ? 'Book complete' : 'Journey progress saved';
      if (complete) campaignHooks.celebrateBook(campaignChunk.book);
      nextButton?.classList.add('is-hidden');
      if (chapterSelectButton) chapterSelectButton.textContent = 'Back to chapters';
      updatePickerVerseProgress();
    } else if (activePassage && mode !== 'defense' && campaignHooks) {
      campaignHooks.savePassage(activePassage, 1);
      updatePickerVerseProgress();
    }
    resultsEl.classList.remove('is-hidden');
    if (campaignChunk) playJourneyComplete();
    else playComplete();
    sessionHistory.save(stats);
    recordSession(stats.wpm, earnedXp, profileRepository);
    updateProfile();
  }

  function firstMismatch() {
    return game.typed.findIndex((letter, index) => letter !== blank && letter !== game.chars[index]);
  }

  function updateCorrectionPrompt() {
    const error = firstMismatch();
    if (requireCorrections && error >= 0) selectCharacter(error);
    fixButton?.classList.toggle('is-hidden', error < 0);
    if (fixButton && error >= 0) {
      const label = (char: string) => char === ' ' ? 'space' : `“${char}”`;
      const remaining = game.typed.filter((letter, i) => letter !== blank && letter !== game.chars[i]).length;
      const message = `${remaining} uncorrected · Fix ${label(game.typed[error]!)} → ${label(game.chars[error]!)}`;
      if (fixButton.textContent !== message) fixButton.textContent = message;
    }
  }

  function selectCharacter(index: number) {
    if (!campaignChunk || inputEl.disabled || index < 0) return;
    focusInput();
    index = Math.min(index, game.typed.length);
    inputEl.value = game.typed.join('');
    inputEl.setSelectionRange(index, Math.min(index + 1, game.typed.length));
    correctionIndex = index < game.typed.length && game.typed[index] !== blank ? index : null;
    caretMovement = 'teleport';
    queueTypingRender();
  }

  fixButton?.addEventListener('click', () => selectCharacter(firstMismatch()));
  inputEl.addEventListener('beforeinput', event => {
    if (!campaignChunk || !(event instanceof InputEvent) || !event.inputType.startsWith('insert')) return;
    const error = firstMismatch();
    if (requireCorrections && error >= 0) selectCharacter(error);
    if (inputEl.selectionStart === inputEl.selectionEnd && inputEl.selectionStart !== null &&
      inputEl.selectionStart < inputEl.value.length) {
      inputEl.setSelectionRange(inputEl.selectionStart, inputEl.selectionStart + 1);
    }
  });

  inputEl.addEventListener('selectionchange', () => {
    if (!campaignChunk || inputEl.disabled) return;
    if (correctionIndex !== null && (inputEl.selectionStart !== correctionIndex || inputEl.selectionEnd !== correctionIndex + 1)) {
      correctionIndex = null;
    }
    if (inputEl.selectionStart !== renderedCursor) queueTypingRender();
  });

  inputEl.addEventListener('input', () => {
    const mode = gameModeEl.value;
    if (campaignChunk && inputEl.value.length < game.typed.length) {
      const cursor = inputEl.selectionStart ?? 0;
      if (cursor < inputEl.value.length) {
        const removed = game.typed.length - inputEl.value.length;
        inputEl.setRangeText(blank.repeat(removed), cursor, cursor, 'start');
      }
    }
    const attemptsBefore = game.accuracyTotal;
    const inputUpdate = campaignChunk
      ? updateJourneyInput(game, inputEl.value, requireCorrections)
      : updateTypingInput(game, inputEl.value);
    if (campaignChunk && campaignRun) {
      if (correctionIndex !== null && game.typed.length === inputUpdate.previousLength &&
        game.typed[correctionIndex] === game.chars[correctionIndex]) {
        const gap = game.typed.indexOf(blank);
        const next = gap < 0 ? game.typed.length : gap;
        inputEl.setSelectionRange(next, next);
      }
      correctionIndex = null;
      updateCorrectionPrompt();
      if (inputEl.selectionStart === game.chars.length && !inputUpdate.completed) {
        selectCharacter(game.typed.indexOf(blank));
      }
      const now = Date.now();
      campaignRun.activeTyping.recordInput(now);
      campaignRun.speed.record(now, game.accuracyTotal - attemptsBefore);
      const validated = inputUpdate.validatedLength;
      while (savedVerses < verseBoundaries.length && validated >= verseBoundaries[savedVerses]!.end) {
        finishDraft();
        const verse = verseBoundaries[savedVerses++]!.verse;
        campaignHooks?.checkpoint(chunkAt(verse), chunkAt(verse + 1));
        updateVerseProgress(verse);
      }
      const previous = verseBoundaries[savedVerses - 1];
      if (previous && inputUpdate.previousLength <= previous.end + 1 && game.typed.length === previous.end + 1) {
        if (validated === game.typed.length) restoreDraft();
      } else if (!inputUpdate.completed) syncDraft();
    }
    if (game.typed.length >= revealedHintEnd) {
      revealedHintWordIndex = null;
      revealedHintEnd = -1;
    }
    if (!campaignChunk && (mode === 'practice' || mode === 'memory') &&
      !inputUpdate.hadStarted && game.startTime && activePassage) {
      practiceLibrary.recordStarted(activePassage);
    }
    if (inputUpdate.advanced) {
      lastProgressAt = Date.now();
      const correct = inputUpdate.lastCharacterCorrect ?? false;
      if (campaignChunk) playJourneyKey(correct);
      else playKey(correct);
      if (mode === 'defense') {
        typeCharacter(defense, correct);
        renderDefense();
        scheduleDefenseFrame();
      }
    }
    if (game.typed.length !== inputUpdate.previousLength) promptedHintWordIndex = null;
    if (inputUpdate.completed) {
      if (campaignRun) campaignRun.activeTyping.suspend();
      typingRenderScheduler.cancel();
      finishGame();
    } else {
      queueTypingRender();
    }
  });

  textEl.addEventListener('click', event => {
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-verse]') : null;
    if (campaignChunk && chapterReader && row && !inputEl.disabled && !row.classList.contains('is-current-verse')) {
      saveJourneySpeed();
      campaignHooks?.jump(chunkAt(Number(row.dataset.verse)), chapterReader.verses);
      readerPositionScheduler.cancel();
      return;
    }
    const char = event.target instanceof Element ? event.target.closest<HTMLElement>('.char[data-index]') : null;
    if (!campaignChunk || !char) return focusInput();
    const error = firstMismatch();
    selectCharacter(requireCorrections && error >= 0 ? error : Number(char.dataset.index));
  });
  document.getElementById('journey-chapters')?.addEventListener('click', () => {
    if (campaignChunk) campaignHooks?.returnToMenu(campaignChunk.book, campaignChunk.chapter);
  });
  document.getElementById('restart')?.addEventListener('click', () => {
    if (campaignChunk) {
      saveJourneySpeed();
      campaignRun = emptyCampaignRun(campaignChunk);
    }
    restartGame();
  });
  if (config.isDevelopment) {
    document.getElementById('dev-complete-passage')?.addEventListener('click', () => {
      if (hasCompleted) return;
      game.typed = [...game.chars];
      game.attempted = game.chars.map(() => true);
      game.firstAttemptCorrect = game.chars.map(() => true);
      if (!game.startTime) game.startTime = Date.now() - 30_000;
      inputEl.value = game.text;
      finishGame();
    });
  }
  document.getElementById('try-again')?.addEventListener('click', () => {
    if (campaignChunk) campaignRun = emptyCampaignRun(campaignChunk);
    restartGame();
  });
  document.getElementById('chapter-select')?.addEventListener('click', () => {
    resultsEl.classList.add('is-hidden');
    if (campaignChunk && campaignHooks) {
      campaignHooks.returnToMenu(campaignChunk.book, campaignChunk.chapter);
      return;
    }
    document.querySelector('.passage-panel')?.scrollIntoView({ behavior: 'smooth' });
  });
  document.getElementById('next-passage')?.addEventListener('click', () => {
    if (campaignChunk && campaignHooks) {
      const completed = campaignChunk;
      campaignHooks.returnToMenu(completed.book, completed.chapter);
      resultsEl.classList.add('is-hidden');
      return;
    }
    if (playlistContinuation && playlistHooks) {
      playlistContinuation = false;
      playlistHooks.continue();
      resultsEl.classList.add('is-hidden');
      return;
    }
    if ((gameModeEl.value === 'practice' || gameModeEl.value === 'memory') && activePassage) {
      const continuation = nextChapterReaderRange(
        activePassage,
        getVerseCount(activePassage.book, activePassage.chapter),
        followingChapter(activePassage.book, activePassage.chapter)
      );
      if (continuation) {
        resultsEl.classList.add('is-hidden');
        void loadPassage(continuation);
        return;
      }
    }
    resultsEl.classList.add('is-hidden');
    document.querySelector('.passage-panel')?.scrollIntoView({ behavior: 'smooth' });
  });
  document.getElementById('focus-button')?.addEventListener('click', () => {
    document.getElementById('game-screen')?.classList.toggle('focus-mode');
  });
  document.addEventListener('focusin', event => {
    if (event.target === inputEl || !shouldKeepTypingFocus()) return;
    requestAnimationFrame(() => {
      if (shouldKeepTypingFocus()) focusInput();
    });
  });
  document.addEventListener('keydown', event => {
    if (event.target === inputEl && event.ctrlKey && event.key === 'Backspace') {
      caretMovement = 'boost';
    }
    if (event.ctrlKey && event.key.toLowerCase() === 'h' && gameModeEl.value === 'memory') {
      event.preventDefault();
      revealNextWord();
    }
  });
  loadBtn.addEventListener('click', () => {
    void loadSelectedPassage();
  });

  async function loadSelectedPassage(): Promise<boolean> {
    const start = Number(startVerseEl.value);
    const end = Math.max(start, Number(endVerseEl.value));
    return loadChapterPassage({
      book: bookEl.value,
      chapter: Number(chapterEl.value),
      startVerse: start,
      endVerse: end,
      translation: translationEl.value
    });
  }

  async function loadChapterPassage(passage: PassageReference): Promise<boolean> {
    loadBtn.disabled = true;
    statusEl.textContent = 'Loading your passage...';
    try {
      let data: { verses?: Array<{ text: string; verse?: number }> };
      try {
        data = await fetchChapter(passage.book, passage.chapter, passage.translation, false);
      } catch {
        throw new Error(`${translationEl.options[translationEl.selectedIndex].text} is not available from the current Bible provider.`);
      }
      const verses = normalizeChapterVerses(data.verses ?? []);
      chapterReader = createChapterReader(verses, passage);
      game.text = chapterReader.activeText;
      game.chars = game.text.split('');
      activePassage = { ...passage };
      passageTitleEl.textContent = formatPassageLabel(passage);
      statusEl.textContent = '';
      playlistContinuation = false;
      restartGame();
      practiceLibrary.setContext(parseGameMode(gameModeEl.value), activePassage);
      updatePickerVerseProgress();
      playlistHooks?.passageChanged();
      return true;
    } catch (error) {
      console.error(error);
      statusEl.textContent = 'We could not load that passage. Please try again.';
      return false;
    } finally {
      loadBtn.disabled = false;
    }
  }

  populateBooks();
  translationEl.value = 'kjv';
  bookEl.value = 'John';
  populateChapters(3);
  void populateVerses();
  translationEl.addEventListener('change', populateVerses);
  bookEl.addEventListener('change', () => {
    populateChapters();
    void populateVerses();
  });
  chapterEl.addEventListener('change', populateVerses);
  startVerseEl.addEventListener('change', () => {
    constrainEndVerses();
  });
  endVerseEl.addEventListener('change', () => {
    if (Number(endVerseEl.value) < Number(startVerseEl.value)) endVerseEl.value = startVerseEl.value;
  });
  gameModeEl.addEventListener('change', setMode);
  document.querySelectorAll<HTMLButtonElement>('[data-text-visibility]').forEach(button => {
    button.addEventListener('click', () => {
      const visiblePercent = Number(button.dataset.textVisibility);
      if (!RECALL_VISIBILITY_PRESETS.some(preset => preset.visiblePercent === visiblePercent)) return;
      setTextVisibility(visiblePercent as RecallVisibilityPercent);
    });
  });
  function setTextVisibility(visiblePercent: RecallVisibilityPercent): void {
    memoryHiddenPercent = hiddenPercentForVisibleWords(visiblePercent);
    typingCardEl.style.setProperty('--memory-hidden-percent', String(memoryHiddenPercent));
    document.querySelectorAll<HTMLButtonElement>('[data-text-visibility]').forEach(button => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.textVisibility) === visiblePercent));
    });
    gameModeEl.value = memoryHiddenPercent ? 'memory' : 'practice';
    gameModeEl.dispatchEvent(new Event('change'));
    updateUI();
  }
  document.querySelectorAll<HTMLButtonElement>('[data-upgrade]').forEach(button => {
    button.addEventListener('click', () => {
      const id = button.dataset.upgrade as UpgradeId;
      if (buyUpgrade(defense, id)) {
        battleMessageEl.textContent = `${button.querySelector('strong')?.textContent} upgraded!`;
        renderDefense();
      }
    });
  });
  setMode();
  updateProfile();
  restartGame();
  void loadPassage(selectPracticeStartPassage(stateRepository.readRecentPassages()));
  hintTimer = window.setInterval(updateHintState, 250);

  return {
    restartGame,
    startCampaignChunk: (chunk: CampaignChunk, verses: ChapterVerse[]) => {
      if (!campaignAutoAdvance || campaignRun?.book !== chunk.book) campaignRun = emptyCampaignRun(chunk);
      campaignChunk = { ...chunk };
      const chapterEnd = getVerseCount(chunk.book, chunk.chapter);
      activePassage = {
        book: chunk.book,
        chapter: chunk.chapter,
        startVerse: chunk.startVerse,
        endVerse: chapterEnd,
        translation: 'kjv'
      };
      chapterReader = createChapterReader(verses, activePassage);
      let offset = 0;
      verseBoundaries = chapterReader.verses.filter(verse => verse.isActive).slice(0, -1).map(verse => {
        offset += verse.text.length + 1;
        return { end: offset - 1, verse: verse.verse };
      });
      game.text = chapterReader.activeText;
      game.chars = game.text.split('');
      passageTitleEl.textContent = `${chunk.book} · Chapter ${chunk.chapter}`;
      statusEl.textContent = '';
      gameModeEl.value = 'practice';
      setMode();
      restartGame(true);
      updateVerseProgress();
      campaignAutoAdvance = false;
    },
    setCampaignHooks: (hooks: NonNullable<typeof campaignHooks>) => {
      campaignHooks = hooks;
      updatePickerVerseProgress();
    },
    setPlaylistHooks: (hooks: NonNullable<typeof playlistHooks>) => { playlistHooks = hooks; },
    setTextVisibility,
    setRequireCorrections: (enabled: boolean) => {
      requireCorrections = enabled;
      if (!campaignChunk || inputEl.disabled) return;
      if (enabled && firstMismatch() >= 0) selectCharacter(firstMismatch());
      else {
        selectCharacter(game.typed.length);
        if (!enabled && game.typed.length === game.chars.length && !game.typed.includes(blank)) {
          inputEl.dispatchEvent(new Event('input'));
        }
      }
    },
    getActivePassage: (): PassageReference | null => activePassage ? { ...activePassage } : null,
    loadPassage,
    showPracticeReader: () => {
      if (chapterReader && gameModeEl.value !== 'defense') queueReaderPosition();
    },
    leaveCampaign: () => {
      if (!campaignChunk) return;
      saveJourneySpeed();
      campaignChunk = null;
      inputEl.removeAttribute('maxlength');
      fixButton?.classList.add('is-hidden');
      campaignRun = null;
      campaignAutoAdvance = false;
      renderJourneyStats();
    },
    stop: () => {
      defenseScheduler.cancel();
      readerPositionScheduler.cancel();
      typingRenderScheduler.cancel();
      clearInterval(hintTimer);
    }
  };

  function showReadyIndicator(): void {
    readyIndicatorEl.classList.remove('show');
    void readyIndicatorEl.offsetWidth;
    readyIndicatorEl.classList.add('show');
    if (readyIndicatorEl.getClientRects().length) playReady();
  }

  function journeyWpm(run: CampaignRunStats, now: number): number | null {
    const duration = run.activeTyping.snapshot(now).activeMs;
    const chars = run.chars + (hasCompleted ? 0 : Math.max(0, getTypingProgressLength(game) - restoredProgress));
    return duration >= 1000 ? Math.round(chars * 12000 / duration) : null;
  }

  function renderJourneyStats(): void {
    const visible = campaignChunk !== null && campaignRun !== null;
    journeyAdvancedStatsEl.classList.toggle('is-hidden', !visible);
    if (!visible || !campaignRun) return;
    const now = Date.now();
    const best = campaignRun.speed.measure(now);
    if (best > displayedBest) updateProfile(best);
    const wpm = journeyWpm(campaignRun, now) ?? 0;
    if (wpmPaused) wpmPaused.hidden = hasCompleted || game.startTime === null || !campaignRun.activeTyping.snapshot(now).idle;
    const accuracyTotal = campaignRun.accuracyTotal + (hasCompleted ? 0 : game.accuracyTotal);
    const accuracyCorrect = campaignRun.accuracyCorrect + (hasCompleted ? 0 : game.accuracyCorrect);
    const accuracy = accuracyTotal === 0
      ? 100
      : Math.round(accuracyCorrect / accuracyTotal * 100);
    const progress = hasCompleted ? 100 : game.maxProgress;
    const values = [wpm, `${accuracy}%`, accuracyTotal, accuracyTotal - accuracyCorrect, `${progress}%`];
    journeyAdvancedStatsEl.querySelectorAll('dd').forEach((field, index) => {
      const next = String(values[index]);
      if (field.textContent !== next) field.textContent = next;
    });
  }

  function updateHintState(): void {
    const isMemory = gameModeEl.value === 'memory';
    const available = !hasCompleted && game.typed.length < game.chars.length
      && isMemory && isHintAvailable(lastProgressAt, Date.now());
    const nextPromptedWordIndex = available
      ? getHintWordIndex(game.text, game.typed.length, revealedHintWordIndex)
      : null;
    if (promptedHintWordIndex !== nextPromptedWordIndex) {
      promptedHintWordIndex = nextPromptedWordIndex;
      updateUI(false);
    }
  }

  function positionRecallPrompt(): void {
    const hintTarget = promptedHintWordIndex === null
      ? null
      : textEl.querySelector<HTMLElement>('.hint-target');
    recallPromptEl.classList.toggle('is-hidden', !hintTarget);
    if (hintTarget && recallPromptEl.parentElement !== hintTarget) hintTarget.appendChild(recallPromptEl);
  }

  function updatePickerVerseProgress(): void {
    setPickerVerseProgress(campaignHooks?.progress() ?? {});
  }

  function revealNextWord(): void {
    if (gameModeEl.value !== 'memory' || hasCompleted || game.typed.length >= game.chars.length) return;
    const range = getCurrentWordRange(game.text, game.typed.length);
    revealedHintWordIndex = getCurrentWordIndex(game.text, game.typed.length);
    animatedRevealWordIndex = revealedHintWordIndex;
    revealAnimationStartedAt = Date.now();
    revealedHintEnd = range.end;
    promptedHintWordIndex = null;
    lastProgressAt = Date.now();
    recallPromptEl.classList.add('is-hidden');
    updateUI();
    focusInput();
  }

  async function loadPassage(passage: PassageReference): Promise<boolean> {
    translationEl.value = passage.translation;
    bookEl.value = passage.book;
    populateChapters(passage.chapter);
    await populateVerses();
    startVerseEl.value = String(passage.startVerse);
    constrainEndVerses();
    endVerseEl.value = String(passage.endVerse);
    return loadSelectedPassage();
  }
}

function followingChapter(book: string, chapter: number): { book: string; chapter: number; verseCount: number } | null {
  if (chapter < getChapterCount(book)) {
    const nextChapter = chapter + 1;
    return { book, chapter: nextChapter, verseCount: getVerseCount(book, nextChapter) };
  }
  const nextBook = BOOKS[BOOKS.indexOf(book) + 1];
  if (!nextBook) return null;
  return { book: nextBook, chapter: 1, verseCount: getVerseCount(nextBook, 1) };
}

function renderAnalysis(analysis: ReturnType<typeof analyzeSession>): HTMLElement[] {
  const insights = [
    analysis.difficultWords.length
      ? `<strong>Review:</strong> ${analysis.difficultWords.join(', ')}`
      : '<strong>Clean recall:</strong> no words needed a correction.',
    analysis.strongestWords.length
      ? `<strong>Strong words:</strong> ${analysis.strongestWords.join(', ')}`
      : `<strong>Corrections:</strong> ${analysis.mistakeCount}`,
    analysis.comparison
      ? `<strong>Compared with last session:</strong> ${formatDifference(analysis.comparison.wpmDifference, 'WPM')}, ${formatDifference(analysis.comparison.accuracyDifference, 'accuracy points')}`
      : '<strong>Baseline saved:</strong> your next session will show a comparison.'
  ];
  return insights.map(content => {
    const item = document.createElement('div');
    item.className = 'result-insight';
    item.innerHTML = content;
    return item;
  });
}

function formatDifference(value: number, label: string): string {
  if (value === 0) return `even ${label}`;
  return `${value > 0 ? '+' : ''}${value} ${label}`;
}

function getBookProgressComplete(book: string, progress: CampaignProgress): boolean {
  return createCampaignChunks(book).every(chunk => (progress[chunk.id] ?? 0) > 0);
}

function nextCampaignChapterChunk(chunk: CampaignChunk): CampaignChunk | null {
  if (chunk.chapter >= getChapterCount(chunk.book)) return null;
  const chapter = chunk.chapter + 1;
  return {
    id: `${chunk.book}:${chapter}:1-1`,
    book: chunk.book,
    chapter,
    startVerse: 1,
    endVerse: 1
  };
}

type CampaignRunStats = {
  book: string;
  chars: number;
  accuracyCorrect: number;
  accuracyTotal: number;
  verses: number;
  chapters: Set<number>;
  activeTyping: ActiveTypingTracker;
  speed: JourneySpeed;
};

function emptyCampaignRun(chunk: CampaignChunk): CampaignRunStats {
  return {
    book: chunk.book,
    chars: 0,
    accuracyCorrect: 0,
    accuracyTotal: 0,
    verses: 0,
    chapters: new Set(),
    activeTyping: new ActiveTypingTracker(1000),
    speed: new JourneySpeed()
  };
}

function summarizeCampaignRun(run: CampaignRunStats): ReturnType<typeof calculateStats> {
  const time = run.activeTyping.snapshot().activeMs / 1000;
  return {
    time: Math.floor(time),
    wpm: time > 0 ? Math.round(((run.chars / 5) / time) * 60) : 0,
    accuracy: run.accuracyTotal === 0 ? 100 : Math.round(run.accuracyCorrect / run.accuracyTotal * 100),
    progress: 100
  };
}
