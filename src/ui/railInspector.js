// src/ui/railInspector.js
let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .rail-insp {
      position: absolute;
      bottom: 44px;
      left: 12px;
      z-index: 465;
      width: 274px;
      background: rgba(15, 23, 42, 0.95);
      border: 1px solid #38bdf8;
      border-radius: 10px;
      padding: 8px 10px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
      color: #e2e8f0;
      font-size: 12px;
      backdrop-filter: blur(8px);
      user-select: none;
    }
    .rail-insp[hidden] { display: none; }
    .ri-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 6px;
      margin-bottom: 7px;
      border-bottom: 1px solid #263042;
      font-weight: 600;
      color: #7dd3fc;
      cursor: grab;
    }
    .ri-head:active { cursor: grabbing; }
    .ri-close {
      background: transparent;
      border: none;
      color: #94a3b8;
      font-size: 15px;
      cursor: pointer;
    }
    .ri-close:hover { color: #fff; }
    .ri-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-bottom: 6px;
      font-size: 11px;
      color: #cbd5e1;
    }
    .ri-row input {
      width: 82px;
      padding: 4px 6px;
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 5px;
      color: #f8fafc;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 11px;
    }
    .ri-btn-row {
      display: flex;
      gap: 5px;
      margin-bottom: 6px;
    }
    .ri-btn {
      flex: 1;
      padding: 5px 7px;
      border-radius: 6px;
      border: 1px solid #334155;
      background: #1e293b;
      color: #e2e8f0;
      font-size: 11px;
      cursor: pointer;
    }
    .ri-btn:hover { background: #293548; color: #fff; }
    .ri-btn.primary { border-color: #38bdf8; color: #7dd3fc; }
    .ri-btn.del { border-color: rgba(248, 113, 113, 0.55); color: #fca5a5; }
    .ri-btn.del:hover { background: rgba(239, 68, 68, 0.22); }

    /* 2D Floating Move Arrows hovering directly over the selected rail */
    .rail-float-arrows {
      position: absolute;
      z-index: 430;
      transform: translate(-50%, -50%);
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 4px 6px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.9);
      border: 1px solid #facc15;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.55);
      pointer-events: auto;
    }
    .rail-float-arrows[hidden] { display: none; }
    .rfa-btn {
      padding: 3px 7px;
      border-radius: 999px;
      border: 1px solid #475569;
      background: #1e293b;
      color: #fef08a;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
    }
    .rfa-btn:hover { background: #ca8a04; border-color: #facc15; color: #fff; }

    /* Manual Length Input box when adding a new rail */
    .rail-len-prompt {
      position: absolute;
      bottom: 48px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 480;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      border-radius: 10px;
      background: rgba(15, 23, 42, 0.95);
      border: 1px solid #34d399;
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.55);
      color: #e2e8f0;
      font-size: 12px;
    }
    .rail-len-prompt[hidden] { display: none; }
    .rail-len-prompt input {
      width: 78px;
      padding: 4px 7px;
      background: #0f172a;
      border: 1px solid #34d399;
      border-radius: 6px;
      color: #fff;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 12px;
    }
    .rail-len-prompt button {
      padding: 4px 10px;
      border-radius: 6px;
      border: 1px solid #34d399;
      background: #059669;
      color: #fff;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .rail-len-prompt button:hover { background: #10b981; }
  `;
  document.head.appendChild(style);
}

export function mountRailInspector(
  parentEl,
  { onSelectFullLine, onTrimRail, onMoveRails, onDeleteRails, onClose }
) {
  injectStyles();

  const el = document.createElement('div');
  el.className = 'rail-insp';
  el.hidden = true;
  parentEl.appendChild(el);

  const floatArrows = document.createElement('div');
  floatArrows.className = 'rail-float-arrows';
  floatArrows.hidden = true;
  parentEl.appendChild(floatArrows);

  let stateSnap = null;
  let drag = null;

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.target.closest('.ri-head') || e.target.closest('button')) return;
    const pRect = parentEl.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    e.preventDefault();
    e.stopPropagation();
    el.style.bottom = 'auto';
    el.style.left = `${rect.left - pRect.left}px`;
    el.style.top = `${rect.top - pRect.top}px`;
    drag = { offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top };
  });

  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const pRect = parentEl.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const pad = 8;
    el.style.left = `${Math.max(pad, Math.min(pRect.width - rect.width - pad, e.clientX - pRect.left - drag.offsetX))}px`;
    el.style.top = `${Math.max(pad, Math.min(pRect.height - rect.height - pad, e.clientY - pRect.top - drag.offsetY))}px`;
  });

  window.addEventListener('pointerup', () => { drag = null; });

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!stateSnap) return;
    if (e.target.closest('.ri-close')) {
      onClose?.();
      return;
    }
    if (e.target.closest('[data-full-line]')) {
      onSelectFullLine?.(stateSnap.edgeIds[0]);
      return;
    }
    const trimBtn = e.target.closest('[data-trim]');
    if (trimBtn) {
      const len = Number(el.querySelector('#ri-cut-len')?.value);
      onTrimRail?.(stateSnap.edgeIds[0], len, trimBtn.dataset.trim);
      return;
    }
    const moveBtn = e.target.closest('[data-move-axis]');
    if (moveBtn) {
      const step = Number(el.querySelector('#ri-move-step')?.value) || 10;
      const sign = Number(moveBtn.dataset.moveSign) || 1;
      onMoveRails?.(stateSnap.edgeIds, moveBtn.dataset.moveAxis, step * sign);
      return;
    }
    if (e.target.closest('[data-ri-del]')) {
      onDeleteRails?.(stateSnap.edgeIds);
    }
  });

  floatArrows.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = e.target.closest('[data-fmove-axis]');
    if (!btn || !stateSnap) return;
    const step = Number(el.querySelector('#ri-move-step')?.value) || 10;
    const sign = Number(btn.dataset.fmoveSign) || 1;
    onMoveRails?.(stateSnap.edgeIds, btn.dataset.fmoveAxis, step * sign);
  });

  return {
    update({ topology, selectedRailIds = [], snapMm = 10 }) {
      const edges = (topology?.edges || []).filter((e) => selectedRailIds.includes(e.id));
      if (edges.length === 0) {
        stateSnap = null;
        el.hidden = true;
        floatArrows.hidden = true;
        return;
      }

      const first = edges[0];
      const ax = first.axis;
      const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== ax);
      const totalLen = Math.round(edges.reduce((s, e) => s + e.cutLength, 0) * 10) / 10;
      const stepVal = snapMm > 0 ? snapMm : 10;

      stateSnap = { edgeIds: edges.map((e) => e.id), axis: ax, uAx, vAx };

      el.innerHTML = `
        <div class="ri-head" title="Drag to move">
          <span>⋮⋮ ${edges.length > 1 ? `Full Rail (${edges.length} segs)` : `Rail ${first.id}`} · ${ax.toUpperCase()}</span>
          <button type="button" class="ri-close" title="Close">×</button>
        </div>
        <div class="ri-row">
          <span>Length: <strong>${totalLen} mm</strong></span>
          ${edges.length === 1 ? `<button type="button" class="ri-btn primary" style="flex:0 0 auto" data-full-line="1">Select Full Line</button>` : `<span style="color:#34d399">Full line selected</span>`}
        </div>
        ${edges.length === 1 ? `
          <div class="ri-row">
            <span>Cut to (mm)</span>
            <input id="ri-cut-len" type="number" min="${topology.profile}" step="${stepVal}" value="${Math.max(topology.profile, Math.round(first.cutLength - stepVal))}" />
          </div>
          <div class="ri-btn-row">
            <button type="button" class="ri-btn" data-trim="start">✂ Keep Start</button>
            <button type="button" class="ri-btn" data-trim="end">✂ Keep End</button>
          </div>
        ` : ''}
        <div class="ri-row">
          <span>Move step (mm)</span>
          <input id="ri-move-step" type="number" min="1" step="5" value="${stepVal}" />
        </div>
        <div class="ri-btn-row">
          <button type="button" class="ri-btn" data-move-axis="${uAx}" data-move-sign="-1">← −${uAx.toUpperCase()}</button>
          <button type="button" class="ri-btn" data-move-axis="${uAx}" data-move-sign="1">+${uAx.toUpperCase()} →</button>
          <button type="button" class="ri-btn" data-move-axis="${vAx}" data-move-sign="-1">↓ −${vAx.toUpperCase()}</button>
          <button type="button" class="ri-btn" data-move-axis="${vAx}" data-move-sign="1">+${vAx.toUpperCase()} ↑</button>
        </div>
        <button type="button" class="ri-btn del" style="width:100%" data-ri-del="1">Delete Selected Rail${edges.length > 1 ? 's' : ''}</button>
      `;

      floatArrows.innerHTML = `
        <button type="button" class="rfa-btn" data-fmove-axis="${uAx}" data-fmove-sign="-1" title="Move −${uAx.toUpperCase()}">−${uAx.toUpperCase()}</button>
        <button type="button" class="rfa-btn" data-fmove-axis="${uAx}" data-fmove-sign="1" title="Move +${uAx.toUpperCase()}">+${uAx.toUpperCase()}</button>
        <button type="button" class="rfa-btn" data-fmove-axis="${vAx}" data-fmove-sign="-1" title="Move −${vAx.toUpperCase()}">−${vAx.toUpperCase()}</button>
        <button type="button" class="rfa-btn" data-fmove-axis="${vAx}" data-fmove-sign="1" title="Move +${vAx.toUpperCase()}">+${vAx.toUpperCase()}</button>
      `;

      el.hidden = false;
    },
    setScreenAnchor() {
      floatArrows.hidden = true;
    },
  };
}

export function mountRailLengthPrompt(parentEl, { onCommitLength }) {
  injectStyles();

  const el = document.createElement('div');
  el.className = 'rail-len-prompt';
  el.hidden = true;
  el.innerHTML = `
    <span id="rlp-label">Add Rail [X]:</span>
    <input id="rlp-input" type="number" min="20" step="10" placeholder="mm" />
    <button type="button" id="rlp-apply">Add</button>
  `;
  parentEl.appendChild(el);

  const labelEl = el.querySelector('#rlp-label');
  const inputEl = el.querySelector('#rlp-input');
  const applyBtn = el.querySelector('#rlp-apply');

  function submit() {
    const val = Number(inputEl.value);
    if (Number.isFinite(val) && val > 0) onCommitLength?.(val);
  }

  applyBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    submit();
  });
  inputEl.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') submit();
  });
  el.addEventListener('pointerdown', (e) => e.stopPropagation());

  return {
    show(axis, currentLen) {
      labelEl.textContent = `Add Rail [${(axis || 'x').toUpperCase()}] length (mm):`;
      if (document.activeElement !== inputEl && currentLen > 0) {
        inputEl.value = String(Math.round(currentLen));
      }
      el.hidden = false;
    },
    hide() {
      el.hidden = true;
    },
  };
}