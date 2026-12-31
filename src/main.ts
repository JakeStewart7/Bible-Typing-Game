// main.ts: keep this file as a minimal orchestrator that wires together modules
// and delegates behavior. Avoid adding business logic here — put it in focused modules.

import './styles/main.css';
import { createGame } from './game/state';
import type { Game } from './game/state';
import { initControls } from './ui/controls';
import { initGameControllers } from './game/controller';
import { setupMusic } from './audio/music';
import { playDropdownChoice, playDropdownOpen, playJourneySelection, playKey, toggleEffects } from './audio/effects';
import { createCampaignController } from './campaign-controller';
import type { CampaignChunk } from './campaign';
import { fetchChapter } from './bible-api';
import { normalizeChapterVerses, type ChapterVerse } from './typing/chapter-reader';
import { appConfig } from './config';
import { AppStateRepository, isJourneyFont, journeyFonts, type JourneyFontSize, type JourneyOption } from './persistence/app-state';
import { AppStorage } from './persistence/storage';
import { ProfileRepository } from './persistence/profile-repository';
import { applyPageTheme, themeForWorkspace } from './ui/page-theme';
import { setCaretSmoothingEnabled, updateCaretPosition } from './ui/caret';
import { createPlaylistController } from './memory/ui/playlist-controller.ts';
import { createMultiplayerController } from './multiplayer/ui/controller.ts';
import { MockMultiplayerClient } from './multiplayer/infrastructure/mock-multiplayer-client.ts';
import { BiblePassageProvider } from './multiplayer/infrastructure/bible-passage-provider.ts';
import { createStrongholdController } from './stronghold/ui/controller.ts';
import { LocalStrongholdConnection } from './stronghold/infrastructure/local-connection.ts';
import { readDeveloperOptions, writeDeveloperOptions } from './stronghold/infrastructure/developer-options.ts';
import { initTooltips } from './ui/tooltips.ts';

const controls = initControls(appConfig);
if (import.meta.env.DEV) void import('./ui/feedback');
const tooltips = initTooltips();
window.addEventListener('beforeunload', () => tooltips.dispose(), { once: true });
const storage = new AppStorage(window.localStorage);
const stateRepository = new AppStateRepository(storage);
const profileRepository = new ProfileRepository(storage);
const appShell = document.querySelector<HTMLElement>('.app-shell');
const cursorSmoothingToggle = document.getElementById('cursor-smoothing-toggle');
const journeyFontSize = document.getElementById('journey-font-size') as HTMLSelectElement | null;
const fontSelectors = {
  passage: document.querySelector<HTMLSelectElement>('#journey-font-style'),
  typed: document.querySelector<HTMLSelectElement>('#journey-typed-font')
};
let cursorSmoothingEnabled = stateRepository.readCursorSmoothing();
applyCursorSmoothing();
const multiplayerController = createMultiplayerController(
  new MockMultiplayerClient(new BiblePassageProvider())
);
const strongholdDefaults = readDeveloperOptions(storage);
const strongholdController = createStrongholdController(new LocalStrongholdConnection(undefined, strongholdDefaults), {
  defaults: strongholdDefaults, save: options => writeDeveloperOptions(storage, options)
});
window.addEventListener('beforeunload', () => strongholdController.dispose(), { once: true });

// ----------------------------
// Game state (keep instance export for other modules/tests)
// ----------------------------
export const game: Game = createGame('');

// Wire controllers (moves logic out of main.ts into game/controller.ts)
const gameController = initGameControllers(
  game,
  controls,
  stateRepository,
  profileRepository,
  storage,
  appConfig
);
const playlistController = createPlaylistController({
  form: controls.playlistFormEl,
  nameInput: controls.playlistNameEl,
  list: controls.playlistListEl,
  status: controls.playlistStatusEl
}, {
  repository: stateRepository,
  getActivePassage: gameController.getActivePassage,
  loadPassage: gameController.loadPassage,
  activateRecallMode: () => gameController.setTextVisibility(50)
});
gameController.setPlaylistHooks({
  complete: playlistController.completeActivePassage,
  continue: playlistController.continueActivePlaylist,
  passageChanged: playlistController.handlePassageChanged
});

const backgroundMusic = setupMusic(document.getElementById('music-slot'), storage);

let startCampaignChunk: (chunk: CampaignChunk, verses: ChapterVerse[]) => void = () => undefined;
const campaignController = createCampaignController({
  contentEl: controls.campaignContentEl,
  backEl: controls.campaignBackEl,
  breadcrumbEl: controls.campaignBreadcrumbEl,
  totalProgressEl: controls.campaignTotalProgressEl,
  devToolsEl: controls.campaignDevToolsEl,
  sidebarProgressEl: controls.sidebarCampaignProgressEl,
  celebrationEl: controls.celebrationEl
}, (chunk, text) => startCampaignChunk(chunk, text), stateRepository, appConfig);

startCampaignChunk = (chunk, verses) => {
  campaignController.setPosition(chunk);
  showWorkspace('campaign-play');
  gameController.startCampaignChunk(chunk, verses);
};
gameController.setCampaignHooks({
  jump: startCampaignChunk,
  checkpoint: campaignController.checkpoint,
  savePassage: campaignController.savePassage,
  progress: campaignController.getProgress,
  celebrateBook: campaignController.celebrateBook,
  returnToMenu: (book, chapter) => {
    showWorkspace('campaign');
    campaignController.renderBook(book, chapter);
  },
  startNext: chunk => {
    void fetchCampaignChunk(chunk);
  }
});

journeyFontSize?.addEventListener('change', () => {
  const value = journeyFontSize.value as JourneyFontSize;
  stateRepository.writeJourneyReaderFontSize(value);
  applyJourneyReaderPreferences();
});
for (const line of ['passage', 'typed'] as const) {
  const select = fontSelectors[line];
  select?.addEventListener('change', () => {
    if (!isJourneyFont(select.value)) throw new Error('Unknown Journey font');
    stateRepository.writeJourneyFont(line, select.value);
    applyJourneyReaderPreferences();
  });
}

function applyJourneyReaderPreferences(): void {
  const size = stateRepository.readJourneyReaderFontSize();
  if (journeyFontSize) journeyFontSize.value = size;
  appShell?.setAttribute('data-journey-font-size', size);
  for (const line of ['passage', 'typed'] as const) {
    const font = stateRepository.readJourneyFont(line);
    const select = fontSelectors[line];
    if (select) select.value = font;
    appShell?.style.setProperty(`--journey-${line}-font`, `"${journeyFonts[font]}", monospace`);
    appShell?.style.setProperty(`--journey-${line}-weight`, font === 'mono' ? '500' : '400');
    appShell?.style.setProperty(`--journey-${line}-spacing`, font === 'mono' ? '-.025em' : 'normal');
  }
  refreshJourneyCaret();
}

function refreshJourneyCaret() {
  if (controls.textEl.closest('.campaign-play')) updateCaretPosition(controls.textEl, game, 'teleport');
}
document.fonts.addEventListener('loadingdone', refreshJourneyCaret);
window.addEventListener('resize', refreshJourneyCaret);

async function fetchCampaignChunk(chunk: CampaignChunk): Promise<void> {
  const data = await fetchChapter(chunk.book, chunk.chapter, 'kjv', false);
  startCampaignChunk(chunk, normalizeChapterVerses(data.verses ?? []));
}

function showWorkspace(workspace: string, selectedMode?: string): void {
  if (workspace !== 'campaign-play') gameController.leaveCampaign();
  const homeScreen = document.getElementById('home-screen');
  const gameScreen = document.getElementById('game-screen');
  homeScreen?.classList.toggle('is-hidden', workspace !== 'home');
  controls.campaignScreenEl.classList.toggle('is-hidden', workspace !== 'campaign');
  controls.multiplayerScreenEl.classList.toggle('is-hidden', workspace !== 'multiplayer');
  document.getElementById('stronghold-screen')?.classList.toggle('is-hidden', workspace !== 'stronghold');
  if (workspace === 'stronghold') backgroundMusic?.pause();
  strongholdController.setActive(workspace === 'stronghold');
  gameScreen?.classList.toggle('is-hidden', workspace === 'campaign' || workspace === 'multiplayer' || workspace === 'stronghold' || workspace === 'home');
  gameScreen?.classList.toggle('campaign-play', workspace === 'campaign-play');
  const appShell = document.querySelector<HTMLElement>('.app-shell');
  appShell?.classList.toggle('home-active', workspace === 'home');
  if (appShell) applyPageTheme(appShell, themeForWorkspace(workspace, selectedMode));
  gameScreen?.scrollTo({ top: 0 });
  controls.campaignScreenEl.scrollTo({ top: 0 });
  document.querySelectorAll<HTMLElement>('.mode-nav').forEach(button => {
    const campaignActive = (workspace === 'campaign' || workspace === 'campaign-play') && button.dataset.workspace === 'campaign';
    const practiceActive = workspace === 'practice' && button.dataset.workspace === 'practice';
    const modeActive = workspace === 'defense' && button.dataset.mode === selectedMode;
    const multiplayerActive = workspace === 'multiplayer' && button.dataset.workspace === 'multiplayer';
    const strongholdActive = workspace === 'stronghold' && button.dataset.workspace === 'stronghold';
    button.classList.toggle('active', campaignActive || practiceActive || modeActive || multiplayerActive || strongholdActive);
  });
  if (workspace === 'defense') {
    const mode = document.getElementById('game-mode') as HTMLSelectElement | null;
    if (mode && mode.value !== 'defense') {
      mode.value = 'defense';
      mode.dispatchEvent(new Event('change'));
    }
  } else if (workspace === 'practice') {
    gameController.showPracticeReader();
  } else if (workspace === 'multiplayer') {
    multiplayerController.show();
  } else if (workspace === 'campaign') campaignController.renderBooks();
}

document.querySelectorAll<HTMLElement>('.mode-nav').forEach(button => button.addEventListener('click', () => {
  const mode = button.dataset.mode;
  if (mode) {
    controls.gameModeEl.value = mode;
    controls.gameModeEl.dispatchEvent(new Event('change'));
  }
  const workspace = button.dataset.workspace ?? 'practice';
  if (workspace === 'practice' && controls.gameModeEl.value === 'defense') {
    controls.gameModeEl.value = 'practice';
    controls.gameModeEl.dispatchEvent(new Event('change'));
  }
  showWorkspace(workspace, mode ?? controls.gameModeEl.value);
}));
document.querySelectorAll<HTMLElement>('.home-mode').forEach(button => button.addEventListener('click', () => {
  const workspace = button.dataset.homeWorkspace ?? 'practice';
  const mode = button.dataset.homeMode;
  if (mode) {
    controls.gameModeEl.value = mode;
    controls.gameModeEl.dispatchEvent(new Event('change'));
  }
  showWorkspace(workspace, mode ?? controls.gameModeEl.value);
}));
document.querySelector('.brand')?.addEventListener('click', event => {
  event.preventDefault();
  showWorkspace('home');
});
document.querySelectorAll<HTMLElement>('.back-to-menu').forEach(button => {
  button.addEventListener('click', () => showWorkspace('home'));
});
controls.gameModeEl.addEventListener('change', () => {
  if (controls.gameModeEl.value === 'practice' || controls.gameModeEl.value === 'memory') {
    showWorkspace('practice', controls.gameModeEl.value);
  }
});
showWorkspace('campaign');
const sidebar = document.getElementById('mode-sidebar');
const sidebarToggle = document.getElementById('sidebar-toggle');
sidebarToggle?.addEventListener('click', () => {
  const collapsed = sidebar?.classList.toggle('collapsed') ?? false;
  sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
  sidebarToggle.setAttribute('aria-label', collapsed ? 'Expand navigation' : 'Collapse navigation');
  const label = sidebarToggle.querySelector('b');
  if (label) label.textContent = collapsed ? 'Show menu' : 'Hide menu';
});
const settingsMenu = document.getElementById('settings-menu');
function isJourneyDropdown(event: Event) {
  return appShell?.dataset.theme === 'journey' && event.isTrusted
    && event.target instanceof HTMLSelectElement && !event.target.disabled;
}
settingsMenu?.addEventListener('pointerdown', event => {
  if (event.button === 0 && event.isPrimary && isJourneyDropdown(event)) playDropdownOpen();
});
settingsMenu?.addEventListener('keydown', event => {
  if (event.repeat || !isJourneyDropdown(event)) return;
  const opens = event.key === ' ' || event.key === 'F4' || (event.altKey && event.key === 'ArrowDown');
  if (opens && !(CSS.supports('selector(select:open)') && settingsMenu.querySelector('select:open'))) playDropdownOpen();
});
settingsMenu?.addEventListener('change', event => {
  if (isJourneyDropdown(event)) playDropdownChoice();
});
const settingsToggle = document.getElementById('settings-toggle');
settingsToggle?.addEventListener('click', event => {
  event.stopPropagation();
  const open = settingsMenu?.classList.toggle('is-hidden') === false;
  settingsToggle.setAttribute('aria-expanded', String(open));
});
document.addEventListener('click', event => {
  if (!(event.target as Element).closest('.settings')) {
    settingsMenu?.classList.add('is-hidden');
    settingsToggle?.setAttribute('aria-expanded', 'false');
  }
});

appShell?.addEventListener('click', event => {
  if (event.isTrusted && event.target instanceof Element && event.target.closest('button:enabled:not(#sound-toggle)')) {
    if (appShell.dataset.theme === 'journey') playJourneySelection();
    else playKey(true);
  }
}, true);

const soundToggle = document.getElementById('sound-toggle')!;
function toggleSound() {
  const enabled = toggleEffects(appShell?.dataset.theme === 'journey');
  soundToggle.setAttribute('aria-pressed', String(enabled));
  const label = soundToggle.querySelector('span');
  if (label) label.textContent = enabled ? 'On' : 'Off';
}
soundToggle.addEventListener('click', toggleSound);

cursorSmoothingToggle?.addEventListener('click', () => {
  cursorSmoothingEnabled = !cursorSmoothingEnabled;
  stateRepository.writeCursorSmoothing(cursorSmoothingEnabled);
  applyCursorSmoothing();
});

applyJourneyReaderPreferences();

const refreshOptions: Array<() => void> = [];
function bindJourneyOption(id: string, option: JourneyOption, apply: (enabled: boolean) => void) {
  const button = document.getElementById(id)!;
  let enabled = stateRepository.readJourneyOption(option);
  function render() {
    button.setAttribute('aria-pressed', String(enabled));
    const label = button.querySelector('span');
    if (label) label.textContent = enabled ? 'On' : 'Off';
  }
  render();
  refreshOptions.push(() => {
    const next = stateRepository.readJourneyOption(option);
    if (enabled === next) return;
    enabled = next;
    render();
    apply(enabled);
  });
  button.addEventListener('click', () => {
    enabled = !enabled;
    stateRepository.writeJourneyOption(option, enabled);
    render();
    apply(enabled);
  });
  return enabled;
}
bindJourneyOption('journey-counts', 'chapterCounts', campaignController.setChapterCounts);
bindJourneyOption('journey-corrections', 'requireCorrections', gameController.setRequireCorrections);
for (const option of ['passageBold', 'passageItalic', 'typedBold', 'typedItalic'] as const) {
  const apply = (enabled: boolean) => {
    appShell?.classList.toggle(option, enabled);
    refreshJourneyCaret();
  };
  const enabled = bindJourneyOption(option, option, apply);
  apply(enabled);
}

document.getElementById('reset-settings')?.addEventListener('click', () => {
  stateRepository.resetSettings();
  backgroundMusic?.reset();
  if (soundToggle.getAttribute('aria-pressed') === 'false') toggleSound();
  cursorSmoothingEnabled = stateRepository.readCursorSmoothing();
  applyCursorSmoothing();
  for (const refresh of refreshOptions) refresh();
  applyJourneyReaderPreferences();
});

function applyCursorSmoothing(): void {
  setCaretSmoothingEnabled(cursorSmoothingEnabled);
  appShell?.classList.toggle('cursor-smoothing-disabled', !cursorSmoothingEnabled);
  cursorSmoothingToggle?.setAttribute('aria-pressed', String(cursorSmoothingEnabled));
  const label = cursorSmoothingToggle?.querySelector('span');
  if (label) label.textContent = cursorSmoothingEnabled ? 'On' : 'Off';
}
