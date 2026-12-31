import { BOOKS, getChapterCount } from './bible-data';
import { fetchChapter } from './bible-api';
import type { ChapterVerse } from './typing/chapter-reader';
import {
  completePassage,
  countCompletedChapters,
  createCampaignChunks,
  getBookProgress,
  getCampaignProgress
} from './campaign';
import type { CampaignChunk } from './campaign';
import { normalizeChapterVerses } from './typing/chapter-reader';
import type { AppStateRepository } from './persistence/app-state';
import type { AppConfig } from './config';
import { formatPassageLabel } from './memory/domain/passage.ts';
import {
  filterJourneyBooks,
  findJourneyContinuation,
  groupJourneyBooks,
  isJourneyBookUnlocked,
  journeyReference
} from './journey';

export type CampaignView = {
  contentEl: HTMLElement;
  backEl: HTMLButtonElement;
  breadcrumbEl: HTMLElement;
  totalProgressEl: HTMLElement;
  devToolsEl: HTMLElement;
  sidebarProgressEl: HTMLElement;
  celebrationEl: HTMLElement;
};

export function createCampaignController(
  view: CampaignView,
  onStartChunk: (chunk: CampaignChunk, verses: ChapterVerse[]) => void,
  stateRepository: AppStateRepository,
  config: AppConfig
) {
  let selectedBook: string | null = null;
  let showCounts = stateRepository.readJourneyOption('chapterCounts');
  let progress = stateRepository.readCampaignProgress();
  let continuation = findJourneyContinuation(progress, stateRepository.readJourneyPosition());
  const searchEl = document.getElementById('campaign-search') as HTMLInputElement | null;
  const continueEl = document.getElementById('journey-continue') as HTMLButtonElement | null;
  const screen = view.contentEl.closest('.campaign-screen');
  let selectedChapter = 1;
  let loading = false;

  function renderSummary(): void {
    const summary = getCampaignProgress(progress);
    view.totalProgressEl.classList.toggle('is-hidden', !showCounts || !!selectedBook);
    view.sidebarProgressEl.classList.toggle('is-hidden', !showCounts);
    view.totalProgressEl.innerHTML = `<span><strong>${summary.completedBooks}</strong> / 66 books</span><span><strong>${summary.completedChapters.toLocaleString()}</strong> / 1,189 chapters</span>`;
    view.sidebarProgressEl.innerHTML = `${summary.completedChapters} / 1,189 chapters<br>${summary.completedBooks} / 66 books`;
    continuation = findJourneyContinuation(progress, continuation);
    if (continueEl) {
      continueEl.classList.toggle('is-hidden', !continuation || !!selectedBook || !!searchEl?.value.trim());
      if (continuation) {
        const action = summary.completed || stateRepository.readJourneyPosition() ? 'Continue' : 'Start';
        continueEl.querySelector('span')!.textContent = `${action} ${continuation.book} ${continuation.chapter}`;
      }
    }
  }

  function renderBooks(restoreBook?: string): void {
    selectedBook = null;
    if (restoreBook && searchEl) searchEl.value = '';
    searchEl?.closest('label')?.classList.remove('is-hidden');
    view.backEl.classList.add('is-hidden');
    renderBookResults();
    renderSummary();
    if (restoreBook) {
      const tile = [...view.contentEl.querySelectorAll<HTMLButtonElement>('.book-tile')]
        .find(button => button.dataset.book === restoreBook);
      tile?.focus();
    }
  }

  function renderBookResults(): void {
    const query = searchEl?.value.trim() ?? '';
    continueEl?.classList.toggle('is-hidden', !continuation || !!query);
    view.breadcrumbEl.textContent = '';
    view.contentEl.className = 'campaign-content';
    const reference = journeyReference(query);
    if (reference) {
      const jump = document.createElement('button');
      jump.className = 'journey-continue';
      jump.textContent = `Start typing at ${formatPassageLabel(reference)}`;
      jump.onclick = () => void startChunk(reference, jump);
      view.contentEl.replaceChildren(jump);
      return;
    }
    const books = filterJourneyBooks(query);
    const groups = query ? [{ testament: 'Search results', books }] : groupJourneyBooks(books);
    if (query) view.breadcrumbEl.textContent = `${books.length} ${books.length === 1 ? 'match' : 'matches'}`;
    view.contentEl.replaceChildren(...groups.map(group => {
      const section = document.createElement('section');
      section.className = 'testament-group';
      const heading = document.createElement('h3');
      heading.textContent = group.testament;
      const grid = document.createElement('div');
      grid.className = 'book-grid';
      grid.replaceChildren(...group.books.map(book => createBookTile(book)));
      section.append(heading, grid);
      return section;
    }));
    if (!books.length) {
      const clear = document.createElement('button');
      clear.className = 'secondary-btn';
      clear.textContent = 'No books found · Clear search';
      clear.onclick = () => {
        if (searchEl) searchEl.value = '';
        renderBooks();
        searchEl?.focus();
      };
      view.contentEl.replaceChildren(clear);
    }
  }

  function createBookTile(book: string): HTMLButtonElement {
    const chapterCount = getChapterCount(book);
    const button = document.createElement('button');
    button.dataset.book = book;
    button.className = 'book-tile';
    const complete = getBookProgress(book, progress).percent === 100;
    const prefix = showCounts ? `${countCompletedChapters(book, progress)} of ` : '';
    button.innerHTML = `<strong>${complete ? '<span aria-label="Completed">✓</span> ' : ''}${book}</strong><span>${prefix}${chapterCount} ${chapterCount === 1 ? 'chapter' : 'chapters'}</span>`;
    button.addEventListener('click', () => renderBook(book));
    return button;
  }

  function renderBook(book: string, chapter?: number): void {
    if (!isJourneyBookUnlocked(book, progress)) return;
    selectedBook = book;
    searchEl?.closest('label')?.classList.add('is-hidden');
    view.backEl.classList.remove('is-hidden');
    const summary = getBookProgress(book, progress);
    view.breadcrumbEl.textContent = '';
    view.contentEl.className = 'campaign-content';
    const chunks = createCampaignChunks(book);
    const unfinished = new Set(chunks.filter(chunk => !progress[chunk.id]).map(chunk => chunk.chapter));
    const count = getChapterCount(book);
    const resume = continuation?.book === book ? continuation : chunks.find(chunk => !progress[chunk.id]);
    selectedChapter = chapter ?? resume?.chapter ?? 1;
    if (selectedChapter < 1 || selectedChapter > count) selectedChapter = 1;
    view.contentEl.innerHTML = `
      <section class="campaign-chapter">
        <div class="book-heading">
          <h3>${book}</h3>
          <span class="text-badge">${summary.percent}% complete</span>
        </div>
        <div class="chapter-picker">
          <section><h4>Chapter</h4><div class="chapter-navigation" role="group" aria-label="Choose chapter"></div></section>
          <section>
            <h4>Verse</h4>
            <div class="passage-grid" role="group" aria-label="Choose starting verse"></div>
          </section>
        </div>
        <section class="verse-preview" aria-label="Selected verse" aria-live="polite">
          <h4></h4>
          <p></p>
        </section>
        <button type="button" class="journey-continue chapter-start"></button>
      </section>`;
    const navigation = view.contentEl.querySelector<HTMLElement>('.chapter-navigation')!;
    const start = view.contentEl.querySelector<HTMLButtonElement>('.chapter-start')!;
    const chunkGrid = view.contentEl.querySelector<HTMLElement>('.passage-grid')!;
    const previewTitle = view.contentEl.querySelector<HTMLElement>('.verse-preview h4')!;
    const previewText = view.contentEl.querySelector<HTMLElement>('.verse-preview p')!;
    let selectedVerse: HTMLButtonElement | undefined;
    async function selectVerse(chunk: CampaignChunk, button: HTMLButtonElement) {
      if (loading) return;
      selectedVerse?.setAttribute('aria-pressed', 'false');
      selectedVerse = button;
      button.setAttribute('aria-pressed', 'true');
      const label = formatPassageLabel(chunk);
      previewTitle.textContent = label;
      previewText.textContent = 'Loading verse…';
      start.disabled = true;
      const action = progress[chunk.id] ? 'Retype' : resume?.id === chunk.id && chunk.startVerse > 1 ? 'Continue' : 'Start';
      start.textContent = `${action} ${label}`;
      try {
        const data = await fetchChapter(book, chunk.chapter, 'kjv', false);
        if (button !== selectedVerse || !button.isConnected) return;
        const verses = normalizeChapterVerses(data.verses ?? []);
        const verse = verses.find(item => item.verse === chunk.startVerse);
        if (!verse) throw new Error(`Missing verse: ${label}`);
        previewText.textContent = verse.text;
        start.onclick = () => void startChunk(chunk, start, verses);
        start.disabled = false;
      } catch (error) {
        if (button !== selectedVerse || !button.isConnected) return;
        console.error(error);
        previewText.textContent = 'Could not load this verse. Select it again to retry.';
      }
    }
    const chapterButtons = Array.from({ length: count }, (_, index) => {
      const number = index + 1;
      const button = document.createElement('button');
      button.textContent = String(number);
      const complete = !unfinished.has(number);
      button.classList.toggle('complete', complete);
      button.setAttribute('aria-label', `Chapter ${number}${complete ? ', completed' : ''}`);
      button.onclick = () => showChapter(number);
      button.onkeydown = event => {
        const target = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1
          : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : null;
        if (target === null || !chapterButtons[target]) return;
        event.preventDefault();
        showChapter(target + 1);
        chapterButtons[target]!.focus();
      };
      return button;
    });
    navigation.append(...chapterButtons);
    function showChapter(number: number) {
      selectedChapter = number;
      chapterButtons.forEach((button, index) => {
        button.setAttribute('aria-pressed', String(index + 1 === number));
        button.tabIndex = index + 1 === number ? 0 : -1;
      });
      chunkGrid.setAttribute('aria-label', `Choose starting verse for ${book} ${number}`);
      chunkGrid.scrollTop = 0;
      const chapterChunks = chunks.filter(chunk => chunk.chapter === number);
      const first = chapterChunks.find(chunk => !progress[chunk.id]) ?? chapterChunks[0]!;
      const target = resume?.chapter === number ? resume : first;
      chunkGrid.replaceChildren();
      for (const chunk of chapterChunks) {
        const complete = !!progress[chunk.id];
        const button = document.createElement('button');
        button.className = complete ? 'passage-tile complete' : 'passage-tile';
        button.setAttribute('aria-label', `${formatPassageLabel(chunk)}, ${complete ? 'completed' : 'not completed'}`);
        button.setAttribute('aria-pressed', 'false');
        button.textContent = String(chunk.startVerse);
        button.onclick = async () => {
          await selectVerse(chunk, button);
          if (selectedVerse === button && button.isConnected && window.matchMedia('(max-width: 44rem)').matches) {
            start.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }
        };
        chunkGrid.appendChild(button);
        if (chunk.id === target.id) void selectVerse(chunk, button);
      }
      if (selectedVerse) chunkGrid.scrollTop = selectedVerse.offsetTop - chunkGrid.clientHeight / 2;
    }
    showChapter(selectedChapter);
    screen?.scrollTo({ top: 0 });
    const active = chapterButtons[selectedChapter - 1]!;
    navigation.scrollTop = active.offsetTop - navigation.clientHeight / 2;
    active.focus({ preventScroll: true });
    renderSummary();
  }

  async function startChunk(chunk: CampaignChunk, button: HTMLButtonElement, preview?: ChapterVerse[]): Promise<void> {
    if (loading) return;
    loading = true;
    button.disabled = true;
    view.breadcrumbEl.textContent = `Loading ${formatPassageLabel(chunk)}…`;
    try {
      const verses = preview ?? normalizeChapterVerses((await fetchChapter(chunk.book, chunk.chapter, 'kjv', false)).verses ?? []);
      if (!button.isConnected || screen?.classList.contains('is-hidden')) return;
      if (!verses.length) throw new Error('Campaign chapter was empty.');
      continuation = chunk;
      persist();
      onStartChunk(chunk, verses);
    } catch (error) {
      console.error(error);
      view.breadcrumbEl.textContent = `Could not open ${formatPassageLabel(chunk)}. Please try again.`;
    } finally {
      loading = false;
      button.disabled = false;
    }
  }

  function setPosition(chunk: CampaignChunk): void {
    continuation = chunk;
    stateRepository.writeJourneyPosition(chunk);
  }

  function checkpoint(chunk: CampaignChunk, next: CampaignChunk): void {
    if (!progress[chunk.id]) {
      progress[chunk.id] = 1;
      stateRepository.writeCampaignProgress(progress);
    }
    setPosition(next);
  }

  function savePassage(
    passage: Pick<CampaignChunk, 'book' | 'chapter' | 'startVerse' | 'endVerse'>,
    stars: number
  ): void {
    progress = completePassage(progress, passage, stars);
    continuation = findJourneyContinuation(progress, continuation);
    persist();
    renderSummary();
  }

  function celebrateBook(book: string): void {
    const count = createCampaignChunks(book).length;
    const pieces = Math.min(180, Math.max(30, count));
    view.celebrationEl.innerHTML = `<strong>${book} complete!</strong>${Array.from({ length: pieces }, (_, index) =>
      `<i style="--x:${(index * 47) % 100}%;--delay:${(index % 18) * 40}ms;--hue:${(index * 31) % 360}"></i>`).join('')}`;
    view.celebrationEl.classList.remove('is-hidden');
    window.setTimeout(() => view.celebrationEl.classList.add('is-hidden'), 4000);
  }

  function applyDeveloperAction(action: string): void {
    const books = selectedBook ? [selectedBook] : [...BOOKS];
    if (action === 'reset-all') progress = {};
    else for (const book of books) {
      for (const chunk of createCampaignChunks(book)) {
        if (action === 'complete-book' || action === 'complete-all') progress[chunk.id] = 5;
        if (action === 'reset-book') delete progress[chunk.id];
      }
    }
    continuation = findJourneyContinuation(progress, null);
    persist();
    selectedBook ? renderBook(selectedBook, selectedChapter) : renderBooks();
  }

  function persist(): void {
    stateRepository.writeCampaignProgress(progress);
    if (continuation) stateRepository.writeJourneyPosition(continuation);
  }

  view.backEl.addEventListener('click', () => renderBooks(selectedBook ?? undefined));
  searchEl?.addEventListener('input', () => renderBookResults());
  searchEl?.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      view.contentEl.querySelector<HTMLButtonElement>('.book-tile, .journey-continue')?.click();
    }
  });
  continueEl?.addEventListener('click', () => {
    if (!continuation) return;
    void startChunk(continuation, continueEl);
  });
  if (config.isDevelopment) {
    const devToggle = document.getElementById('dev-tools-toggle');
    devToggle?.addEventListener('click', () => {
      const hidden = view.devToolsEl.classList.toggle('is-hidden');
      devToggle.setAttribute('aria-expanded', String(!hidden));
      if (!hidden && screen) screen.scrollTo({ top: screen.scrollHeight });
    });
    view.devToolsEl.querySelectorAll<HTMLButtonElement>('[data-dev-action]').forEach(button => {
      button.addEventListener('click', () => applyDeveloperAction(button.dataset.devAction ?? ''));
    });
  }
  renderBooks();
  function setChapterCounts(enabled: boolean) {
    showCounts = enabled;
    if (!selectedBook) renderBookResults();
    renderSummary();
  }
  return { renderBooks, renderBook, setPosition, checkpoint, savePassage, celebrateBook, setChapterCounts, getProgress: () => progress };
}
