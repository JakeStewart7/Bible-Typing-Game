import { decodeJson, type AppStorage } from '../persistence/storage';

const FADE_DURATION = 900;
const publicDomain = { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' };
const defaultTrack = {
  id: 'USUAN1100346',
  title: 'Skye Cuillin',
  url: new URL('../../assets/music/skye-cuillin.mp3', import.meta.url).href,
  artist: 'Kevin MacLeod (incompetech.com)',
  source: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100346',
  license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }
};
const tracks = [
  defaultTrack,
  {
    id: 'bluebonnet', title: 'Bluebonnet', artist: 'Kistol',
    url: new URL('../../assets/music/bluebonnet.mp3', import.meta.url).href,
    source: 'https://opengameart.org/content/bluebonnet', license: publicDomain
  },
  {
    id: 'vaporware', title: 'Vaporware', artist: 'The Cynic Project',
    url: new URL('../../assets/music/vaporware.mp3', import.meta.url).href,
    source: 'https://opengameart.org/content/calm-piano-1-vaporware', license: publicDomain
  },
  {
    id: 'calm-track', title: 'Calm Track', artist: 'pmiller',
    url: new URL('../../assets/music/calm-track.ogg', import.meta.url).href,
    source: 'https://opengameart.org/content/calm-track', license: publicDomain
  }
];
const musicSettings = {
  key: 'verseTypeMusic',
  decode: decodeJson((value): value is { track: string; volume: number } =>
    typeof value === 'object' && value !== null && 'track' in value && 'volume' in value &&
    typeof value.track === 'string' &&
    typeof value.volume === 'number' && value.volume >= 0 && value.volume <= .5)
};
const defaults = { track: defaultTrack.id, volume: .12 };

export function setupMusic(container: HTMLElement | null, storage: AppStorage) {
  if (!container) return null;
  const audio = new Audio();
  audio.loop = true;
  audio.preload = 'none';
  let fadeFrame = 0;

  container.innerHTML = `
    <label class="music-picker">Music<select aria-label="Background music">
      ${tracks.map(track => `<option value="${track.id}">${track.title}</option>`).join('')}
    </select></label>
    <div class="music-controls">
      <button class="music-btn ghost-btn" aria-label="Play background music">Play</button>
      <input class="volume-slider" aria-label="Music volume" type="range" min="0" max="0.5" step="0.01" value="0.12">
    </div>
    <span role="status"></span>
    <details class="music-credit"><summary>Music Credits</summary>
      <a class="music-source" target="_blank" rel="noopener noreferrer"></a>
      by <span class="music-artist"></span> &middot;
      <a class="music-license" target="_blank" rel="noopener noreferrer"></a>
    </details>`;
  const button = container.querySelector<HTMLButtonElement>('.music-btn')!;
  const volume = container.querySelector<HTMLInputElement>('.volume-slider')!;
  const picker = container.querySelector('select')!;
  const source = container.querySelector<HTMLAnchorElement>('.music-source')!;
  const artist = container.querySelector<HTMLElement>('.music-artist')!;
  const license = container.querySelector<HTMLAnchorElement>('.music-license')!;
  const status = container.querySelector<HTMLElement>('[role="status"]')!;

  function selectTrack(track: typeof defaultTrack) {
    audio.pause();
    audio.src = track.url;
    picker.value = track.id;
    source.href = track.source;
    source.textContent = track.title;
    artist.textContent = track.artist;
    license.href = track.license.url;
    license.textContent = track.license.name;
    status.textContent = '';
    renderPlayback();
  }

  function apply(settings: typeof defaults) {
    selectTrack(tracks.find(track => track.id === settings.track) ?? defaultTrack);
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
    const track = tracks.find(item => item.id === picker.value);
    if (!track) throw new Error('Unknown music track');
    selectTrack(track);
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
