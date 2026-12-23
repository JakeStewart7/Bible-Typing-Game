import { BOOKS, getChapterCount } from './bible-data';
import { fetchChapter } from './bible-api';
import type { ChapterVerse } from './typing/chapter-reader';
import {
  completePassage,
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
  isJourneyBookUnlocked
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
  let progress = stateRepository.readCampaignProgress();
  let continuation = findJourneyContinuation(progress, stateRepository.readJourneyPosition());
  const searchEl = document.getElementById('campaign-search') as HTMLInputElement | null;
  const continueEl = document.getElementById('journey-continue') as HTMLButtonElement | null;
  const screen = view.contentEl.closest('.campaign-screen');
  let selectedChapter = 1;
  let loading = false;

  function renderSummary(): void {
    const summary = getCampaignProgress(progress);
    view.totalProgressEl.textContent = `${summary.completedBooks} of 66 books · ${summary.completedChapters.toLocaleString()} of 1,189 chapters`;
    view.sidebarProgressEl.innerHTML = `${summary.completedChapters} / 1,189 chapters<br>${summary.completedBooks} / 66 books`;
    continuation = findJourneyContinuation(progress, continuation);
    if (continueEl) {
      continueEl.classList.toggle('is-hidden', !continuation || !!selectedBook);
      if (continuation) {
        const action = summary.completed || stateRepository.readJourneyPosition() ? 'Continue Journey' : 'Start Journey';
        continueEl.innerHTML = `<strong>${action}</strong><span>${formatPassageLabel(continuation)} →</span>`;
      }
    }
  }

  function renderBooks(restoreBook?: string): void {
    selectedBook = null;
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
    view.breadcrumbEl.textContent = 'Choose a book';
    view.contentEl.className = 'campaign-content';
    const books = filterJourneyBooks(searchEl?.value ?? '');
    const groups = groupJourneyBooks(books);
    if (searchEl?.value) view.breadcrumbEl.textContent = `${books.length} ${books.length === 1 ? 'match' : 'matches'}`;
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
      view.contentEl.append(clear);
    }
  }

  function createBookTile(book: string): HTMLButtonElement {
      const summary = getBookProgress(book, progress);
      const chapterCount = getChapterCount(book);
      const button = document.createElement('button');
      button.dataset.book = book;
      button.className = `book-tile${summary.completed === summary.total ? ' complete' : ''}`;
      button.innerHTML = `
        <span class="book-order" aria-hidden="true">${String(BOOKS.findIndex(name => name === book) + 1).padStart(2, '0')}</span>
        <strong>${book}</strong>
        <span>${chapterCount} ${chapterCount === 1 ? 'chapter' : 'chapters'}</span>
        <i><b style="width:${summary.percent}%"></b></i>`;
      button.addEventListener('click', () => renderBook(book));
      return button;
  }

  function renderBook(book: string, chapter?: number): void {
    if (!isJourneyBookUnlocked(book, progress)) return;
    selectedBook = book;
    searchEl?.closest('label')?.classList.add('is-hidden');
    view.backEl.classList.remove('is-hidden');
    const summary = getBookProgress(book, progress);
    view.breadcrumbEl.textContent = `${book} · ${summary.percent}% complete`;
    view.contentEl.className = 'campaign-content chapter-list';
    const chunks = createCampaignChunks(book);
    const count = getChapterCount(book);
    const resume = continuation?.book === book ? continuation : chunks.find(chunk => !progress[chunk.id]);
    selectedChapter = chapter ?? resume?.chapter ?? 1;
    if (selectedChapter < 1 || selectedChapter > count) selectedChapter = 1;
    view.contentEl.innerHTML = `
      <section class="campaign-chapter">
        <header><h3>${book}</h3><div class="chapter-navigation">
          <button type="button" class="ghost-btn" aria-label="Previous chapter">←</button>
          <select aria-label="Chapter in ${book}">${Array.from({ length: count }, (_, i) =>
            `<option value="${i + 1}">Chapter ${i + 1} of ${count}</option>`).join('')}</select>
          <button type="button" class="ghost-btn" aria-label="Next chapter">→</button>
        </div></header>
        <button type="button" class="journey-continue chapter-start"></button>
        <h4>Or choose a starting verse</h4>
        <div class="passage-grid"></div>
      </section>`;
    const select = view.contentEl.querySelector('select')!;
    const previous = view.contentEl.querySelector<HTMLButtonElement>('.chapter-navigation button:first-child')!;
    const next = view.contentEl.querySelector<HTMLButtonElement>('.chapter-navigation button:last-child')!;
    const start = view.contentEl.querySelector<HTMLButtonElement>('.chapter-start')!;
    const chunkGrid = view.contentEl.querySelector<HTMLElement>('.passage-grid')!;
    function showChapter(number: number) {
      selectedChapter = number;
      select.value = String(number);
      previous.disabled = number === 1;
      next.disabled = number === count;
      const chapterChunks = chunks.filter(chunk => chunk.chapter === number);
      const first = chapterChunks.find(chunk => !progress[chunk.id]) ?? chapterChunks[0]!;
      const target = resume?.chapter === number ? resume : first;
      const action = target.startVerse > 1 ? 'Continue' : chapterChunks.every(chunk => progress[chunk.id]) ? 'Retype chapter' : 'Start chapter';
      start.innerHTML = `<strong>${action}</strong><span>${formatPassageLabel(target)} →</span>`;
      start.onclick = () => void startChunk(target, start);
      chunkGrid.replaceChildren();
      for (const chunk of chapterChunks) {
        const complete = !!progress[chunk.id];
        const button = document.createElement('button');
        button.className = complete ? 'passage-tile complete' : 'passage-tile';
        button.setAttribute('aria-label', `Start at ${formatPassageLabel(chunk)}${complete ? ', completed' : ''}`);
        button.textContent = String(chunk.startVerse);
        button.addEventListener('click', () => void startChunk(chunk, button));
        chunkGrid.appendChild(button);
      }
    }
    previous.onclick = () => showChapter(selectedChapter - 1);
    next.onclick = () => showChapter(selectedChapter + 1);
    select.onchange = () => showChapter(Number(select.value));
    showChapter(selectedChapter);
    screen?.scrollTo({ top: 0 });
    select.focus({ preventScroll: true });
    renderSummary();
  }

  async function startChunk(chunk: CampaignChunk, button: HTMLButtonElement): Promise<void> {
    if (loading) return;
    loading = true;
    button.disabled = true;
    view.breadcrumbEl.textContent = `Loading ${formatPassageLabel(chunk)}…`;
    try {
      const data = await fetchChapter(chunk.book, chunk.chapter, 'kjv', false);
      if (!button.isConnected || screen?.classList.contains('is-hidden')) return;
      const verses = normalizeChapterVerses(data.verses ?? []);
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

  function checkpoint(chunk: CampaignChunk, next: CampaignChunk): void {
    if (!progress[chunk.id]) {
      progress[chunk.id] = 1;
      stateRepository.writeCampaignProgress(progress);
    }
    continuation = next;
    stateRepository.writeJourneyPosition(next);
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
  searchEl?.addEventListener('input', renderBookResults);
  searchEl?.addEventListener('keydown', event => {
    if (event.key === 'Enter') view.contentEl.querySelector<HTMLButtonElement>('.book-tile')?.click();
  });
  continueEl?.addEventListener('click', () => {
    if (!continuation) return;
    void startChunk(continuation, continueEl);
  });
  if (config.isDevelopment) {
    document.getElementById('dev-tools-toggle')?.addEventListener('click', () => view.devToolsEl.classList.toggle('is-hidden'));
    view.devToolsEl.querySelectorAll<HTMLButtonElement>('[data-dev-action]').forEach(button => {
      button.addEventListener('click', () => applyDeveloperAction(button.dataset.devAction ?? ''));
    });
  }
  renderBooks();
  return { renderBooks, renderBook, checkpoint, savePassage, celebrateBook, getProgress: () => progress };
}
