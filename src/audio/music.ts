import { MUSIC_TRACKS, trackSource } from '../stronghold/audio/catalog';
import { decodeJson, type AppStorage } from '../persistence/storage';

const FADE_DURATION = 900;
const defaultTrack = {
  title: 'Skye Cuillin',
  url: new URL('../../assets/music/skye-cuillin.mp3', import.meta.url).href,
  isrc: 'USUAN1100346'
};
const tracks = [defaultTrack, MUSIC_TRACKS.fallNight, MUSIC_TRACKS.summerNight, MUSIC_TRACKS.winterNight];
const musicSettings = {
  key: 'verseTypeMusic',
  decode: decodeJson((value): value is { track: string; volume: number } =>
    typeof value === 'object' && value !== null && 'track' in value && 'volume' in value &&
    tracks.some(track => track.isrc === value.track) &&
    typeof value.volume === 'number' && value.volume >= 0 && value.volume <= .5)
};
const defaults = { track: defaultTrack.isrc, volume: .12 };

export function setupMusic(container: HTMLElement | null, storage: AppStorage) {
  if (!container) return null;
  const audio = new Audio();
  audio.loop = true;
  audio.preload = 'none';
  let fadeFrame = 0;

  container.innerHTML = `
    <label class="music-picker">Music<select aria-label="Background music">
      ${tracks.map(track => `<option value="${track.isrc}">${track.title}</option>`).join('')}
    </select></label>
    <div class="music-controls">
      <button class="music-btn ghost-btn" aria-label="Play background music">Play</button>
      <input class="volume-slider" aria-label="Music volume" type="range" min="0" max="0.5" step="0.01" value="0.12">
    </div>
    <span role="status"></span>
    <details class="music-credit"><summary>Music Credits</summary>
      <a class="music-source" target="_blank" rel="noopener noreferrer"></a>
      by Kevin MacLeod (incompetech.com) &middot;
      <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>
    </details>`;
  const button = container.querySelector<HTMLButtonElement>('.music-btn')!;
  const volume = container.querySelector<HTMLInputElement>('.volume-slider')!;
  const picker = container.querySelector('select')!;
  const source = container.querySelector<HTMLAnchorElement>('.music-source')!;
  const status = container.querySelector<HTMLElement>('[role="status"]')!;

  function selectTrack(isrc: string) {
    const track = tracks.find(item => item.isrc === isrc);
    if (!track) throw new Error('Unknown music track');
    audio.pause();
    audio.src = track.url;
    picker.value = track.isrc;
    source.href = trackSource(track);
    source.textContent = track.title;
    status.textContent = '';
    renderPlayback();
  }

  function apply(settings: typeof defaults) {
    selectTrack(settings.track);
    volume.value = String(settings.volume);
    audio.volume = settings.volume;
  }

  function persist() {
    storage.write(musicSettings, { track: picker.value, volume: volume.valueAsNumber });
  }

  async function play() {
    status.textContent = '';
    audio.volume = 0;
    try {
      await audio.play();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      status.textContent = 'Music couldn’t play. Try another track.';
      renderPlayback();
    }
  }

  function renderPlayback() {
    cancelAnimationFrame(fadeFrame);
    const action = audio.paused ? 'Play' : 'Pause';
    button.textContent = action;
    button.setAttribute('aria-label', `${action} background music`);
  }

  picker.addEventListener('change', () => {
    const resume = !audio.paused;
    selectTrack(picker.value);
    persist();
    if (resume) void play();
  });
  button.addEventListener('click', () => {
    if (audio.paused) void play();
    else audio.pause();
  });
  volume.addEventListener('input', () => {
    cancelAnimationFrame(fadeFrame);
    audio.volume = volume.valueAsNumber;
  });
  volume.addEventListener('change', persist);

  audio.addEventListener('playing', () => {
    renderPlayback();
    if (audio.paused) return;
    const start = performance.now();
    const fade = (now: number) => {
      const progress = Math.max(0, Math.min(1, (now - start) / FADE_DURATION));
      audio.volume = volume.valueAsNumber * progress;
      if (progress < 1) fadeFrame = requestAnimationFrame(fade);
    };
    fadeFrame = requestAnimationFrame(fade);
  });
  audio.addEventListener('pause', renderPlayback);
  apply(storage.read(musicSettings, defaults));
  return {
    pause: () => audio.pause(),
    reset() {
      storage.remove(musicSettings);
      apply(defaults);
    }
  };
}
