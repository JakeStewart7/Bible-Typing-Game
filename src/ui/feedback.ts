import './feedback.css';
import { requireElement } from '../shared/dom';

type Mark = { tool: 'square' | 'highlight'; x: number; y: number; width: number; height: number };

document.body.insertAdjacentHTML('beforeend', `
  <button id="review-open" aria-keyshortcuts="F2" title="Review this screen">Feedback · F2</button>
  <dialog id="review" aria-label="Local development feedback">
    <canvas id="review-preview" aria-hidden="true" hidden></canvas>
    <canvas id="review-layer"></canvas>
    <form id="review-bar">
      <button type="button" id="review-square" aria-pressed="true" title="Drag a box. Hold Shift for a perfect square.">Square</button>
      <button type="button" id="review-highlight" aria-pressed="false">Highlight</button>
      <button type="button" id="review-undo" disabled>Undo</button>
      <input id="review-file" type="file" accept="image/png,image/jpeg,image/webp" hidden>
      <button type="button" id="review-attach" title="Take a screenshot of this tab">Attach image</button>
      <button type="button" id="review-upload">Upload file</button>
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
const upload = requireElement('review-upload', HTMLButtonElement);
const file = requireElement('review-file', HTMLInputElement);
const attach = requireElement('review-attach', HTMLButtonElement);
const bar = requireElement('review-bar', HTMLFormElement);
const note = requireElement('review-note', HTMLTextAreaElement);
const status = requireElement('review-status', HTMLElement);
const square = requireElement('review-square', HTMLButtonElement);
const highlight = requireElement('review-highlight', HTMLButtonElement);
const undo = requireElement('review-undo', HTMLButtonElement);
const save = requireElement('review-save', HTMLButtonElement);
const cancel = requireElement('review-cancel', HTMLButtonElement);
const marks: Mark[] = [];
let tool: Mark['tool'] = 'square';
let start: { x: number; y: number; pointer: number } | undefined;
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
    if (mark.tool === 'square') {
      ctx.strokeStyle = '#f12656';
      ctx.lineWidth = 4;
      ctx.strokeRect(x, y, width, height);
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

function begin() {
  if (dialog.open) return;
  open.hidden = true;
  layer.width = innerWidth;
  layer.height = innerHeight;
  const shell = requireElement('app', HTMLElement).querySelector<HTMLElement>('.app-shell');
  screen = shell?.classList.contains('home-active') ? 'home' : shell?.dataset.theme || 'unknown';
  preview.hidden = true;
  marks.length = 0;
  start = undefined;
  note.value = '';
  status.textContent = 'Drag to mark the page. Hold Shift for a square. Attach image takes a tab screenshot.';
  dialog.showModal();
  note.focus();
  draw();
}

dialog.onclose = () => {
  open.hidden = false;
  preview.width = 0;
  setAttachment(false);
};

function setAttachment(attached: boolean) {
  preview.hidden = !attached;
  upload.hidden = attached;
  attach.textContent = attached ? 'Remove image' : 'Attach image';
  attach.title = attached ? 'Remove the attached image' : 'Take a screenshot of this tab';
}

async function attachImage(source?: File) {
  if (save.disabled || start) return;
  if (source && marks.length) {
    status.textContent = 'Undo the marks before changing images.';
    return;
  }
  save.disabled = attach.disabled = upload.disabled = cancel.disabled = true;
  try {
    if (source) {
      const bitmap = await createImageBitmap(source);
      preview.width = layer.width;
      preview.height = layer.height;
      const ctx = preview.getContext('2d')!;
      const scale = Math.min(preview.width / bitmap.width, preview.height / bitmap.height);
      const width = bitmap.width * scale;
      const height = bitmap.height * scale;
      ctx.fillStyle = '#173f38';
      ctx.fillRect(0, 0, preview.width, preview.height);
      ctx.drawImage(bitmap, (preview.width - width) / 2, (preview.height - height) / 2, width, height);
      bitmap.close();
    } else {
      dialog.style.opacity = '0';
      await capture();
    }
    setAttachment(true);
    status.textContent = 'Image attached. Drag to mark it. Enter saves the image and note locally.';
  } catch (error) {
    status.textContent = error instanceof DOMException && error.name === 'NotAllowedError'
      ? 'Tab capture canceled or blocked. You can still save your note.'
      : `Image not attached: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    dialog.style.removeProperty('opacity');
    save.disabled = attach.disabled = upload.disabled = cancel.disabled = false;
    note.focus();
  }
}

attach.onclick = () => {
  if (start) return;
  if (preview.hidden) {
    void attachImage();
  } else if (marks.length) {
    status.textContent = 'Undo the marks before changing images.';
  } else {
    setAttachment(false);
    status.textContent = 'No image attached.';
    note.focus();
  }
};
upload.onclick = () => file.click();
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
square.onclick = highlight.onclick = event => {
  tool = event.currentTarget === square ? 'square' : 'highlight';
  square.setAttribute('aria-pressed', String(tool === 'square'));
  highlight.setAttribute('aria-pressed', String(tool === 'highlight'));
};
undo.onclick = () => { marks.pop(); draw(); };

function point(event: PointerEvent) {
  const bounds = layer.getBoundingClientRect();
  return {
    x: Math.round(Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)) * layer.width),
    y: Math.round(Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)) * layer.height)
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
  let width = Math.abs(x - start.x);
  let height = Math.abs(y - start.y);
  if (tool === 'square' && event.shiftKey) {
    width = height = Math.min(Math.max(width, height), layer.width, layer.height);
  }
  const left = width < 6 ? x - 12 : start.x - (x < start.x ? width : 0);
  const top = height < 6 ? y - 12 : start.y - (y < start.y ? height : 0);
  if (width < 6) width = 24;
  if (height < 6) height = 24;
  const mark: Mark = {
    tool, width, height,
    x: Math.max(0, Math.min(left, layer.width - width)),
    y: Math.max(0, Math.min(top, layer.height - height))
  };
  if (event.type === 'pointermove') return draw(mark);
  marks.push(mark);
  start = undefined;
  draw();
  note.focus({ preventScroll: true });
};
layer.onpointercancel = layer.onlostpointercapture = event => {
  if (event.pointerId !== start?.pointer) return;
  start = undefined;
  draw();
};

function annotatedImage() {
  if (preview.hidden) return null;
  const output = document.createElement('canvas');
  output.width = preview.width;
  output.height = preview.height;
  const ctx = output.getContext('2d')!;
  ctx.drawImage(preview, 0, 0);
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
  save.disabled = cancel.disabled = attach.disabled = upload.disabled = true;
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
    save.disabled = cancel.disabled = attach.disabled = upload.disabled = false;
  }
};
