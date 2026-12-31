import './feedback.css';
import { requireElement } from '../shared/dom';

type Mark = { tool: 'circle' | 'highlight'; x: number; y: number; width: number; height: number };

document.body.insertAdjacentHTML('beforeend', `
  <button id="review-open" aria-keyshortcuts="F2" title="Review this screen">Feedback · F2</button>
  <dialog id="review" aria-label="Local development feedback">
    <canvas id="review-preview" aria-hidden="true" hidden></canvas>
    <canvas id="review-photo" hidden></canvas>
    <canvas id="review-layer"></canvas>
    <form id="review-bar">
      <button type="button" id="review-circle" aria-pressed="true">Circle</button>
      <button type="button" id="review-highlight" aria-pressed="false">Highlight</button>
      <button type="button" id="review-undo" disabled>Undo</button>
      <input id="review-file" type="file" accept="image/png,image/jpeg,image/webp" hidden>
      <button type="button" id="review-attach">Attach image</button>
      <button type="button" id="review-move" title="Move toolbar" aria-label="Move toolbar">&#8645;</button>
      <textarea id="review-note" aria-label="Feedback" rows="1" maxlength="2000" required placeholder="What should change?"></textarea>
      <button type="submit" id="review-save">Save</button>
      <button type="button" id="review-cancel">Cancel</button>
      <small id="review-status" role="status"></small>
    </form>
  </dialog>`);

const open = requireElement('review-open', HTMLButtonElement);
const dialog = requireElement('review', HTMLDialogElement);
const preview = requireElement('review-preview', HTMLCanvasElement);
const layer = requireElement('review-layer', HTMLCanvasElement);
const photo = requireElement('review-photo', HTMLCanvasElement);
const file = requireElement('review-file', HTMLInputElement);
const attach = requireElement('review-attach', HTMLButtonElement);
const bar = requireElement('review-bar', HTMLFormElement);
const note = requireElement('review-note', HTMLTextAreaElement);
const status = requireElement('review-status', HTMLElement);
const circle = requireElement('review-circle', HTMLButtonElement);
const highlight = requireElement('review-highlight', HTMLButtonElement);
const undo = requireElement('review-undo', HTMLButtonElement);
const save = requireElement('review-save', HTMLButtonElement);
const cancel = requireElement('review-cancel', HTMLButtonElement);
const marks: Mark[] = [];
let tool: Mark['tool'] = 'circle';
let start: { x: number; y: number; pointer: number } | undefined;
let capturing = false;
let screen = '';

async function capture() {
  const devices = navigator.mediaDevices;
  if (!devices?.getDisplayMedia) throw new Error('Tab capture is unavailable.');
  const handle = crypto.randomUUID();
  if (window === window.top && 'setCaptureHandleConfig' in devices && typeof devices.setCaptureHandleConfig === 'function') {
    devices.setCaptureHandleConfig({ handle, permittedOrigins: [location.origin] });
  }
  const options = {
    video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true,
    selfBrowserSurface: 'include', monitorTypeSurfaces: 'exclude', surfaceSwitching: 'exclude'
  };
  const stream = await devices.getDisplayMedia(options);
  const video = document.createElement('video');
  let timeout: number | undefined;
  try {
    const track = stream.getVideoTracks()[0];
    if (track?.getSettings().displaySurface !== 'browser') {
      throw new Error('Choose the game tab, not a window or desktop.');
    }
    if (window === window.top && 'setCaptureHandleConfig' in devices &&
      'getCaptureHandle' in track && typeof track.getCaptureHandle === 'function' &&
      track.getCaptureHandle()?.handle !== handle) {
      throw new Error('Choose the tab running this game.');
    }
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await Promise.race([
      video.play(),
      new Promise<never>((_, reject) => {
        timeout = window.setTimeout(() => reject(new Error('No screenshot received.')), 5000);
      })
    ]);
    if (!video.videoWidth || !video.videoHeight) throw new Error('No screenshot received.');
    const scale = Math.min(1, 2560 / Math.max(video.videoWidth, video.videoHeight));
    preview.width = Math.round(video.videoWidth * scale);
    preview.height = Math.round(video.videoHeight * scale);
    preview.getContext('2d')!.drawImage(video, 0, 0, preview.width, preview.height);
    preview.hidden = false;
  } finally {
    clearTimeout(timeout);
    stream.getTracks().forEach(track => track.stop());
    video.srcObject = null;
  }
}

function draw(preview?: Mark) {
  const ctx = layer.getContext('2d')!;
  ctx.clearRect(0, 0, layer.width, layer.height);
  for (const mark of preview ? [...marks, preview] : marks) {
    const { x, y, width, height } = mark;
    if (mark.tool === 'circle') {
      ctx.beginPath();
      ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
      ctx.strokeStyle = '#f12656';
      ctx.lineWidth = 4;
      ctx.stroke();
    } else {
      ctx.fillStyle = '#ffda005e';
      ctx.fillRect(x, y, width, height);
      ctx.strokeStyle = '#d88b08';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, width, height);
    }
  }
  undo.disabled = marks.length === 0;
}

async function begin() {
  if (dialog.open || capturing) return;
  capturing = true;
  open.hidden = true;
  layer.width = innerWidth;
  layer.height = innerHeight;
  const shell = requireElement('app', HTMLElement).querySelector<HTMLElement>('.app-shell');
  screen = shell?.classList.contains('home-active') ? 'home' : shell?.dataset.theme || 'unknown';
  preview.hidden = photo.hidden = true;
  marks.length = 0;
  start = undefined;
  note.value = '';
  try {
    await capture();
    status.textContent = 'Tab screenshot captured. Check the image before saving locally.';
  } catch (error) {
    const message = error instanceof DOMException && error.name === 'NotAllowedError'
      ? 'Tab capture canceled or blocked.' : error instanceof Error ? error.message : String(error);
    status.textContent = `${message} No screenshot attached. Paste or attach one before marking.`;
  } finally {
    capturing = false;
  }
  dialog.showModal();
  note.focus();
  draw();
}

dialog.onclose = () => {
  open.hidden = false;
  preview.width = photo.width = 0;
  attach.textContent = 'Attach image';
};

async function attachImage(source: File) {
  if (save.disabled || start) return;
  if (marks.length) {
    status.textContent = 'Undo the marks before changing images.';
    return;
  }
  save.disabled = attach.disabled = cancel.disabled = true;
  try {
    const bitmap = await createImageBitmap(source);
    photo.width = layer.width;
    photo.height = layer.height;
    const ctx = photo.getContext('2d')!;
    const scale = Math.min(photo.width / bitmap.width, photo.height / bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    ctx.fillStyle = '#173f38';
    ctx.fillRect(0, 0, photo.width, photo.height);
    ctx.drawImage(bitmap, (photo.width - width) / 2, (photo.height - height) / 2, width, height);
    bitmap.close();
    photo.hidden = false;
    attach.textContent = 'Remove image';
    status.textContent = 'Screenshot attached. Drag to mark it. Enter saves the image and note locally.';
  } catch (error) {
    status.textContent = `Image not attached: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    save.disabled = attach.disabled = cancel.disabled = false;
    note.focus();
  }
}

attach.onclick = () => {
  if (marks.length) {
    status.textContent = 'Undo the marks before changing images.';
  } else if (photo.hidden) {
    file.click();
  } else {
    photo.hidden = true;
    attach.textContent = 'Attach image';
    status.textContent = preview.hidden ? 'No image attached.' : 'Tab screenshot included.';
    note.focus();
  }
};
file.onchange = () => {
  const selected = file.files?.[0];
  if (selected) void attachImage(selected);
  file.value = '';
};
dialog.onpaste = event => {
  const image = Array.from(event.clipboardData?.files ?? []).find(item => item.type.startsWith('image/'));
  if (!image) return;
  event.preventDefault();
  void attachImage(image);
};

open.onpointerdown = event => {
  event.preventDefault();
  event.stopPropagation();
};
open.onclick = event => {
  event.stopPropagation();
  begin();
};
dialog.onclick = event => event.stopPropagation();
window.addEventListener('keydown', event => {
  if (event.key === 'F2' && !event.repeat) {
    event.preventDefault();
    event.stopPropagation();
    begin();
  }
}, true);
dialog.onkeydown = event => {
  event.stopPropagation();
  if (event.target === note && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    bar.requestSubmit();
  }
};
dialog.oncancel = event => { if (cancel.disabled) event.preventDefault(); };
cancel.onclick = () => dialog.close();
requireElement('review-move', HTMLButtonElement).onclick = () => bar.classList.toggle('at-top');
circle.onclick = highlight.onclick = event => {
  tool = event.currentTarget === circle ? 'circle' : 'highlight';
  circle.setAttribute('aria-pressed', String(tool === 'circle'));
  highlight.setAttribute('aria-pressed', String(tool === 'highlight'));
};
undo.onclick = () => { marks.pop(); draw(); };

function point(event: PointerEvent) {
  return {
    x: Math.round(event.clientX * layer.width / layer.clientWidth),
    y: Math.round(event.clientY * layer.height / layer.clientHeight)
  };
}
layer.onpointerdown = event => {
  if (event.button !== 0 || start || save.disabled) return;
  start = { ...point(event), pointer: event.pointerId };
  layer.setPointerCapture(event.pointerId);
};
layer.onpointermove = layer.onpointerup = event => {
  if (start?.pointer !== event.pointerId) return;
  const { x, y } = point(event);
  const width = Math.abs(x - start.x);
  const height = Math.abs(y - start.y);
  const mark = {
    tool, x: width < 6 ? x - 12 : Math.min(start.x, x), y: height < 6 ? y - 12 : Math.min(start.y, y),
    width: width < 6 ? 24 : width, height: height < 6 ? 24 : height
  };
  if (event.type === 'pointermove') return draw(mark);
  marks.push(mark);
  start = undefined;
  draw();
  note.focus({ preventScroll: true });
};
layer.onpointercancel = () => { start = undefined; draw(); };

function annotatedImage() {
  const background = photo.hidden ? preview : photo;
  if (background.hidden) return null;
  const output = document.createElement('canvas');
  output.width = background.width;
  output.height = background.height;
  const ctx = output.getContext('2d')!;
  ctx.drawImage(background, 0, 0);
  ctx.drawImage(layer, 0, 0, output.width, output.height);
  return output.toDataURL('image/jpeg', 0.85);
}

bar.onsubmit = async event => {
  event.preventDefault();
  if (save.disabled || start) return;
  if (!note.value.trim()) {
    status.textContent = 'Write a comment before saving.';
    return;
  }
  save.disabled = cancel.disabled = attach.disabled = true;
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}__feedback`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        screen, comment: note.value.trim(), marks, viewport: [layer.width, layer.height],
        image: annotatedImage()
      })
    });
    if (response.status !== 204) throw new Error(`Server returned ${response.status}`);
    dialog.close();
    open.textContent = 'Saved locally';
    setTimeout(() => { open.textContent = 'Feedback · F2'; }, 1600);
  } catch (error) {
    status.textContent = `Not saved. ${error instanceof Error ? error.message : String(error)}. Retry Save.`;
  } finally {
    save.disabled = cancel.disabled = attach.disabled = false;
  }
};
