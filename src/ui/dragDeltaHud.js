// src/ui/dragDeltaHud.js
// Floating live delta readout + quick numeric (type number + Enter) input
// for 3D rail dragging and cell face dragging.

let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .drag-delta-hud {
      position: absolute;
      z-index: 495;
      min-width: 176px;
      background: var(--surface, #ffffff);
      color: var(--ink, #111111);
      border: 1px solid var(--border, #111111);
      border-left: 4px solid var(--blue, #1d4ed8);
      box-shadow: 3px 3px 0 rgba(17, 17, 17, 0.14);
      padding: 6px 8px;
      font-family: var(--font-sans, 'Helvetica Neue', Helvetica, sans-serif);
      font-size: 11px;
      line-height: 1.3;
      user-select: none;
    }
    .drag-delta-hud[hidden] { display: none; }
    .drag-delta-hud.is-live { pointer-events: none; }
    .drag-delta-hud.is-pinned { pointer-events: auto; }
    .drag-delta-hud.axis-x { border-left-color: var(--red, #e03c24); }
    .drag-delta-hud.axis-y { border-left-color: var(--green, #15803d); }
    .drag-delta-hud.axis-z { border-left-color: var(--blue, #1d4ed8); }

    .ddh-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 4px;
    }
    .ddh-title {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--ink-2, #52514c);
    }
    .ddh-sec {
      font-family: var(--font-mono, ui-monospace, Consolas, monospace);
      font-size: 10.5px;
      font-weight: 600;
      color: var(--ink-2, #52514c);
    }
    .ddh-close {
      background: transparent;
      border: none;
      color: var(--ink-3, #85837c);
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
      padding: 0 2px;
    }
    .ddh-close:hover { color: var(--ink, #111111); }

    .ddh-val-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }
    .ddh-delta {
      font-family: var(--font-mono, ui-monospace, Consolas, monospace);
      font-size: 15px;
      font-weight: 700;
      color: var(--ink, #111111);
      letter-spacing: -0.02em;
    }
    .ddh-delta.is-typing {
      color: var(--blue, #1d4ed8);
    }
    .ddh-caret {
      display: inline-block;
      width: 1.5px;
      height: 13px;
      background: var(--blue, #1d4ed8);
      vertical-align: -2px;
      margin-left: 1px;
    }

    .ddh-input-row {
      display: flex;
      align-items: center;
      gap: 4px;
      margin-top: 2px;
    }
    .ddh-input {
      width: 84px;
      padding: 3px 6px;
      background: var(--paper, #f7f6f2);
      border: 1px solid var(--blue, #1d4ed8);
      color: var(--ink, #111111);
      font-family: var(--font-mono, ui-monospace, Consolas, monospace);
      font-size: 13px;
      font-weight: 700;
      outline: none;
    }
    .ddh-unit {
      font-family: var(--font-mono, ui-monospace, Consolas, monospace);
      font-size: 11px;
      color: var(--ink-3, #85837c);
      margin-right: 2px;
    }
    .ddh-apply {
      padding: 4px 8px;
      border: 1px solid var(--blue, #1d4ed8);
      background: var(--blue, #1d4ed8);
      color: #ffffff;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      cursor: pointer;
    }
    .ddh-apply:hover {
      background: var(--blue-hover, #173fb3);
      border-color: var(--blue-hover, #173fb3);
    }

    .ddh-hint {
      margin-top: 4px;
      font-size: 10px;
      color: var(--ink-3, #85837c);
    }
  `;
  document.head.appendChild(style);
}

function formatSignedMm(n) {
  const rounded = Math.round((Number(n) || 0) * 10) / 10;
  if (Math.abs(rounded) < 0.05) return '0 mm';
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded)} mm`;
}

function formatInputVal(n) {
  const rounded = Math.round((Number(n) || 0) * 10) / 10;
  if (Math.abs(rounded) < 0.05) return '0';
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

export function mountDragDeltaHud(parentEl, { onCommit, onLiveInput, onDismiss } = {}) {
  injectStyles();

  const el = document.createElement('div');
  el.className = 'drag-delta-hud';
  el.hidden = true;
  parentEl.appendChild(el);

  let visible = false;
  let pinned = false;
  let lastPos = { x: 24, y: 24 };

  // Contain events when pinned so interacting with the HUD never deselects 3D objects
  for (const evt of ['pointerdown', 'mousedown', 'click', 'dblclick', 'wheel']) {
    el.addEventListener(evt, (e) => e.stopPropagation());
  }

  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      const inp = el.querySelector('#ddh-input');
      if (inp) onCommit?.(inp.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onDismiss?.();
    }
  });

  el.addEventListener('input', (e) => {
    if (e.target.id === 'ddh-input') {
      onLiveInput?.(e.target.value);
    }
  });

  el.addEventListener('click', (e) => {
    if (e.target.closest('.ddh-close')) {
      onDismiss?.();
      return;
    }
    if (e.target.closest('#ddh-apply')) {
      const inp = el.querySelector('#ddh-input');
      if (inp) onCommit?.(inp.value);
    }
  });

  function placeNear(clientX, clientY) {
    const pRect = parentEl.getBoundingClientRect();
    const pad = 12;
    const rawL = (Number.isFinite(clientX) ? clientX - pRect.left : lastPos.x) + 18;
    const rawT = (Number.isFinite(clientY) ? clientY - pRect.top : lastPos.y) - 18;
    const w = el.offsetWidth || 190;
    const h = el.offsetHeight || 68;
    const left = Math.max(pad, Math.min(Math.max(pad, pRect.width - w - pad), rawL));
    const top = Math.max(pad, Math.min(Math.max(pad, pRect.height - h - pad), rawT));
    lastPos = { x: left, y: top };
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }

  function setAxisClass(axis) {
    el.classList.remove('axis-x', 'axis-y', 'axis-z');
    if (axis === 'x' || axis === 'y' || axis === 'z') {
      el.classList.add(`axis-${axis}`);
    }
  }

  function showDrag({ title, axis, delta = 0, secondaryText = '', clientX, clientY, typedText = '' }) {
    visible = true;
    pinned = false;
    el.hidden = false;
    el.classList.add('is-live');
    el.classList.remove('is-pinned');
    setAxisClass(axis);

    const isTyping = typedText.length > 0;
    const mainHtml = isTyping
      ? `<span class="ddh-delta is-typing">${typedText}<span class="ddh-caret"></span> mm</span>`
      : `<span class="ddh-delta">${formatSignedMm(delta)}</span>`;

    el.innerHTML = `
      <div class="ddh-top">
        <span class="ddh-title">${title}</span>
        ${secondaryText ? `<span class="ddh-sec">${secondaryText}</span>` : ''}
      </div>
      <div class="ddh-val-row">${mainHtml}</div>
      <div class="ddh-hint">${isTyping ? 'Enter to apply · Esc to cancel' : 'Type mm + Enter · Esc cancel'}</div>
    `;
    placeNear(clientX, clientY);
  }

  function pin({ title, axis, delta = 0, secondaryText = '', clientX, clientY, autoFocus = true }) {
    visible = true;
    pinned = true;
    el.hidden = false;
    el.classList.remove('is-live');
    el.classList.add('is-pinned');
    setAxisClass(axis);

    el.innerHTML = `
      <div class="ddh-top">
        <span class="ddh-title">${title}</span>
        <div style="display:inline-flex; align-items:center; gap:6px;">
          ${secondaryText ? `<span class="ddh-sec">${secondaryText}</span>` : ''}
          <button type="button" class="ddh-close" title="Close (Esc)">×</button>
        </div>
      </div>
      <div class="ddh-input-row">
        <input id="ddh-input" class="ddh-input" type="text" inputmode="decimal" value="${formatInputVal(delta)}" aria-label="Move distance in mm" />
        <span class="ddh-unit">mm</span>
        <button type="button" id="ddh-apply" class="ddh-apply">Move</button>
      </div>
      <div class="ddh-hint">Type or scroll · Enter apply · Esc close</div>
    `;
    placeNear(clientX, clientY);

    if (autoFocus) {
      const inp = el.querySelector('#ddh-input');
      if (inp) {
        inp.focus();
        inp.select();
      }
    }
  }

  function updatePinnedSecondary(secondaryText) {
    if (!visible || !pinned) return;
    const sec = el.querySelector('.ddh-sec');
    if (sec) sec.textContent = secondaryText;
  }

  function hide() {
    visible = false;
    pinned = false;
    el.hidden = true;
  }

  return {
    showDrag,
    pin,
    updatePinnedSecondary,
    hide,
    isVisible: () => visible,
    isPinned: () => pinned,
  };
}
