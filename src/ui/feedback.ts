import './feedback.css';
import { requireElement } from '../shared/dom';

type Mark = { tool: 'circle' | 'highlight'; x: number; y: number; width: number; height: number };

document.body.insertAdjacentHTML('beforeend', `
  <button id="review-open" aria-keyshortcuts="F2" title="Review this screen">Feedback · F2</button>
  <dialog id="review" aria-label="Local development feedback">
    <div id="review-preview" inert aria-hidden="true"></div>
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
const preview = requireElement('review-preview', HTMLElement).attachShadow({ mode: 'closed' });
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
let snapshot: HTMLImageElement | undefined;
let screen = '';

function capture() {
  const app = requireElement('app', HTMLElement);
  const clone = app.cloneNode(true) as HTMLElement;
  const copies = clone.querySelectorAll('*');
  const scrolled: { copy: HTMLElement; top: number; left: number }[] = [];
  const translated: { child: HTMLElement; original: string }[] = [];
  app.querySelectorAll('*').forEach((element, index) => {
    const copy = copies[index];
    if (!(copy instanceof HTMLElement)) return;
    if (element.matches(':focus-within, :hover')) {
      for (const state of ['focus', 'focus-visible', 'focus-within', 'hover']) {
        if (element.matches(`:${state}`)) copy.setAttribute(`data-review-${state}`, '');
      }
    }
    if (element instanceof HTMLInputElement && copy instanceof HTMLInputElement) {
      if (element.type === 'password') copy.value = '';
      if (element.type !== 'file') copy.setAttribute('value', copy.value);
      copy.toggleAttribute('checked', element.checked);
    } else if (element instanceof HTMLTextAreaElement) {
      copy.textContent = element.value;
    } else if (element instanceof HTMLOptionElement) {
      copy.toggleAttribute('selected', element.selected);
    }
    if (element.scrollTop || element.scrollLeft) {
      scrolled.push({ copy, top: element.scrollTop, left: element.scrollLeft });
    }
  });
  const style = document.createElement('style');
  style.textContent = Array.from(document.querySelectorAll('style'), el => el.textContent).join('\n')
    .replace(/@import[^;]+;/g, '').replace(/:root/g, 'body')
    .replace(/:(focus-visible|focus-within|focus|hover)\b/g, '[data-review-$1]')
    + '\n* { animation: none !important; transition: none !important }';
  const body = document.createElement('body');
  body.append(style, clone);
  const tooltip = document.querySelector('#game-hover-tooltip:popover-open');
  if (tooltip) {
    const bubble = tooltip.cloneNode(true) as HTMLElement;
    bubble.removeAttribute('popover');
    body.append(bubble);
  }
  for (const { copy, top, left } of scrolled) {
    for (const child of copy.children) {
      if (!(child instanceof HTMLElement)) continue;
      translated.push({ child, original: child.style.translate });
      child.style.translate = `${-left}px ${-top}px`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${layer.width}" height="${layer.height}">
    <foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(body)}</foreignObject></svg>`;
  for (const { child, original } of translated) child.style.translate = original;
  preview.replaceChildren(body);
  dialog.showModal();
  for (const { copy, top, left } of scrolled) {
    copy.scrollTo({ top, left, behavior: 'instant' });
  }
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return image;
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

function begin() {
  if (dialog.open) return;
  layer.width = innerWidth;
  layer.height = innerHeight;
  const shell = requireElement('app', HTMLElement).querySelector<HTMLElement>('.app-shell');
  screen = shell?.classList.contains('home-active') ? 'home' : shell?.dataset.theme || 'unknown';
  snapshot = undefined;
  marks.length = 0;
  start = undefined;
  note.value = '';
  status.textContent = 'Preparing preview...';
  save.disabled = true;
  attach.disabled = true;
  const image = capture();
  note.focus();
  dialog.onclose = () => {
    image.onload = image.onerror = null;
    preview.replaceChildren();
    snapshot = undefined;
    photo.hidden = true;
    photo.width = 0;
    attach.textContent = 'Attach image';
  };
  image.onload = () => {
    save.disabled = attach.disabled = false;
    snapshot = image;
    draw();
    status.textContent = 'App image included. Paste a screenshot to replace it. Enter saves locally.';
  };
  image.onerror = () => {
    save.disabled = attach.disabled = false;
    status.textContent = 'No app image available. Paste or attach a screenshot to include it.';
  };
}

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
    status.textContent = snapshot ? 'App image included.' : 'No image attached.';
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
  const background = photo.hidden ? snapshot : photo;
  if (!background) return null;
  const output = document.createElement('canvas');
  output.width = layer.width;
  output.height = layer.height;
  const ctx = output.getContext('2d')!;
  ctx.drawImage(background, 0, 0);
  ctx.drawImage(layer, 0, 0);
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
