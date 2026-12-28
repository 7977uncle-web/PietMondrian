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
    .ri-btn.add { border-color: rgba(52, 211, 153, 0.55); color: #6ee7b7; }
    .ri-btn.add:hover { background: rgba(16, 185, 129, 0.22); }
    .ri-openings-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      max-height: 112px;
      overflow-y: auto;
      margin-bottom: 6px;
    }
    .ri-open-btn {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      width: 100%;
      padding: 4px 7px;
      text-align: left;
      font-size: 10.5px;
    }
    .ri-open-sub {
      color: #94a3b8;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 10px;
    }
    .ri-btn.del { border-color: rgba(248, 113, 113, 0.55); color: #fca5a5; }
    .ri-btn.del:hover { background: rgba(239, 68, 68, 0.22); }
    .ri-btn.is-active { border-color: #22c55e; color: #86efac; background: rgba(34, 197, 94, 0.14); }
    .ri-cut-preview {
      margin: 2px 0 7px;
      padding: 5px 6px;
      border-radius: 6px;
      background: #0b1220;
      border: 1px solid #263042;
    }
    .ri-cut-bar {
      display: flex;
      height: 8px;
      border-radius: 4px;
      overflow: hidden;
      background: #1e293b;
      margin-bottom: 4px;
    }
    .ri-cut-keep { background: #22c55e; transition: width 80ms ease; }
    .ri-cut-drop { background: #ef4444; transition: width 80ms ease; }
    .ri-cut-info {
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      font-family: ui-monospace, Consolas, monospace;
      color: #cbd5e1;
    }
    .ri-cut-info.is-invalid { color: #fbbf24; justify-content: center; }
    .ri-keep-txt { color: #86efac; }
    .ri-drop-txt { color: #fca5a5; }
    .ri-divider {
      border-top: 1px solid #263042;
      margin: 7px 0;
    }
    .ri-node-preview {
      margin: 2px 0 7px;
      padding: 5px 6px;
      border-radius: 6px;
      background: #0b1220;
      border: 1px solid #263042;
    }
    .ri-node-track {
      position: relative;
      height: 8px;
      border-radius: 4px;
      background: #1e293b;
      margin-bottom: 4px;
    }
    .ri-node-fill {
      height: 100%;
      border-radius: 4px 0 0 4px;
      background: rgba(56, 189, 248, 0.45);
      transition: width 80ms ease;
    }
    .ri-node-dot {
      position: absolute;
      top: 50%;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #38bdf8;
      border: 2px solid #ffffff;
      transform: translate(-50%, -50%);
      transition: left 80ms ease;
    }
    .ri-node-info {
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      font-family: ui-monospace, Consolas, monospace;
      color: #7dd3fc;
    }
    .ri-node-info.is-invalid { color: #fbbf24; justify-content: center; }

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
 { onSelectFullLine, onTrimRail, onMoveRails, onDeleteRails, onAddNodeOnRail, onPreviewRailCut, onPreviewNodeOnRail, onAddOpening, onDeleteOpening, onHoverOpening, onClose }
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
  let activeCutSide = 'start';
  let drag = null;

  function syncCutPreview(emit3D = false) {
    if (!stateSnap || stateSnap.edgeIds.length !== 1) return;
    const input = el.querySelector('#ri-cut-len');
    const barKeep = el.querySelector('.ri-cut-keep');
    const barDrop = el.querySelector('.ri-cut-drop');
    const infoEl = el.querySelector('.ri-cut-info');
    if (!input || !barKeep || !barDrop || !infoEl) return;

    const { fullSpan, minLen, axis } = stateSnap;
    const axUp = axis.toUpperCase();
    const target = Number(input.value);
    const valid = Number.isFinite(target) && target >= minLen && target < fullSpan - 0.5;

    el.querySelectorAll('[data-trim]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.trim === activeCutSide);
    });

    if (!valid) {
      barKeep.style.width = '100%';
      barDrop.style.width = '0%';
      barKeep.style.order = '0';
      barDrop.style.order = '1';
      infoEl.textContent = `Enter ${minLen}–${Math.max(minLen, Math.round((fullSpan - 1) * 10) / 10)} mm`;
      infoEl.classList.add('is-invalid');
      if (emit3D) onPreviewRailCut?.(null);
      return;
    }

    const keepPct = Math.max(0, Math.min(100, (target / fullSpan) * 100));
    const cutLen = Math.round((fullSpan - target) * 10) / 10;
    const keepIsEnd = activeCutSide === 'end';

    barKeep.style.width = `${keepPct}%`;
    barDrop.style.width = `${100 - keepPct}%`;
    barKeep.style.order = keepIsEnd ? '1' : '0';
    barDrop.style.order = keepIsEnd ? '0' : '1';

    infoEl.classList.remove('is-invalid');
    infoEl.innerHTML = keepIsEnd
      ? `<span class="ri-drop-txt">Cut −${axUp}: ${cutLen} mm</span><span class="ri-keep-txt">Keep +${axUp}: ${target} mm</span>`
      : `<span class="ri-keep-txt">Keep −${axUp}: ${target} mm</span><span class="ri-drop-txt">Cut +${axUp}: ${cutLen} mm</span>`;

    if (emit3D) {
      onPreviewRailCut?.(stateSnap.edgeIds[0], target, activeCutSide);
    }
  }

  function syncNodePreview(emit3D = false, overrideOffset = null) {
    if (!stateSnap || stateSnap.edgeIds.length !== 1) return;
    const input = el.querySelector('#ri-node-offset');
    const fillEl = el.querySelector('.ri-node-fill');
    const dotEl = el.querySelector('.ri-node-dot');
    const infoEl = el.querySelector('.ri-node-info');
    if (!input || !fillEl || !dotEl || !infoEl) return;

    const { fullSpan, axis } = stateSnap;
    const axUp = axis.toUpperCase();
    const offset = overrideOffset !== null ? Number(overrideOffset) : Number(input.value);
    const valid = Number.isFinite(offset) && offset >= 5 && offset <= fullSpan - 5;

    if (!valid) {
      fillEl.style.width = '0%';
      dotEl.style.display = 'none';
      infoEl.textContent = `Enter 5–${Math.max(5, Math.round((fullSpan - 5) * 10) / 10)} mm`;
      infoEl.classList.add('is-invalid');
      if (emit3D) onPreviewNodeOnRail?.(null);
      return;
    }

    const pct = Math.max(0, Math.min(100, (offset / fullSpan) * 100));
    const rem = Math.round((fullSpan - offset) * 10) / 10;
    fillEl.style.width = `${pct}%`;
    dotEl.style.display = '';
    dotEl.style.left = `${pct}%`;
    infoEl.classList.remove('is-invalid');
    infoEl.innerHTML = `<span>−${axUp}: ${offset} mm</span><span>+${axUp}: ${rem} mm</span>`;

    if (emit3D) {
      onPreviewNodeOnRail?.(stateSnap.edgeIds[0], offset);
    }
  }

  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (e.button !== 0 || !e.target.closest('.ri-head') || e.target.closest('button')) return;
    const pRect = parentEl.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    e.preventDefault();
    el.style.bottom = 'auto';
    el.style.left = `${rect.left - pRect.left}px`;
    el.style.top = `${rect.top - pRect.top}px`;
    drag = { offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top };
  });

  el.addEventListener('pointerup', (e) => {
    drag = null;
    e.stopPropagation();
  });
  el.addEventListener('dblclick', (e) => e.stopPropagation());
  el.addEventListener('keydown', (e) => e.stopPropagation());

  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const pRect = parentEl.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const pad = 8;
    el.style.left = `${Math.max(pad, Math.min(pRect.width - rect.width - pad, e.clientX - pRect.left - drag.offsetX))}px`;
    el.style.top = `${Math.max(pad, Math.min(pRect.height - rect.height - pad, e.clientY - pRect.top - drag.offsetY))}px`;
  });

  window.addEventListener('pointerup', () => { drag = null; });

 el.addEventListener('mouseover', (e) => {
    if (!stateSnap) return;
    const addOpen = e.target.closest('[data-ri-add-opening]');
    if (addOpen) {
      const op = (stateSnap.openings || []).find((o) => o.key === addOpen.dataset.riAddOpening);
      if (op) onHoverOpening?.(op, 'add');
      return;
    }
    const delOpen = e.target.closest('[data-ri-del-opening]');
    if (delOpen) {
      const op = (stateSnap.openings || []).find((o) => o.key === delOpen.dataset.riDelOpening);
      if (op) onHoverOpening?.(op, 'delete');
      return;
    }
    onHoverOpening?.(null);
    if (stateSnap.edgeIds.length !== 1) return;
    const trimBtn = e.target.closest('[data-trim]');
    if (trimBtn) {
      activeCutSide = trimBtn.dataset.trim;
      syncCutPreview(true);
      return;
    }
    if (e.target.closest('[data-node-mid]')) {
      syncNodePreview(true, Math.round((stateSnap.fullSpan / 2) * 10) / 10);
      return;
    }
    if (e.target.closest('[data-add-node]') || e.target.id === 'ri-node-offset') {
      syncNodePreview(true);
    }
  });

  el.addEventListener('focusin', (e) => {
    if (!stateSnap || stateSnap.edgeIds.length !== 1) return;
    const trimBtn = e.target.closest('[data-trim]');
    if (trimBtn) {
      activeCutSide = trimBtn.dataset.trim;
      syncCutPreview(true);
    } else if (e.target.id === 'ri-cut-len') {
      syncCutPreview(true);
    } else if (e.target.id === 'ri-node-offset' || e.target.closest('[data-add-node]')) {
      syncNodePreview(true);
    }
  });

  el.addEventListener('input', (e) => {
    if (e.target.id === 'ri-cut-len') {
      syncCutPreview(true);
    } else if (e.target.id === 'ri-node-offset') {
      syncNodePreview(true);
    }
  });

  el.addEventListener('mouseleave', () => {
    onPreviewRailCut?.(null);
    onHoverOpening?.(null);
    syncNodePreview(false);
  });

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!stateSnap) return;
    if (e.target.closest('.ri-close')) {
      onPreviewRailCut?.(null);
      onClose?.();
      return;
    }
    if (e.target.closest('[data-full-line]')) {
      onPreviewRailCut?.(null);
      onSelectFullLine?.(stateSnap.edgeIds[0]);
      return;
    }
    const trimBtn = e.target.closest('[data-trim]');
    if (trimBtn) {
      const len = Number(el.querySelector('#ri-cut-len')?.value);
      onPreviewRailCut?.(null);
      onTrimRail?.(stateSnap.edgeIds[0], len, trimBtn.dataset.trim);
      return;
    }
    if (e.target.closest('[data-node-mid]')) {
      const input = el.querySelector('#ri-node-offset');
      if (input && stateSnap?.fullSpan) {
        input.value = String(Math.round((stateSnap.fullSpan / 2) * 10) / 10);
        syncNodePreview(true);
      }
      return;
    }
    if (e.target.closest('[data-add-node]')) {
      const offset = Number(el.querySelector('#ri-node-offset')?.value);
      onPreviewRailCut?.(null);
      onAddNodeOnRail?.(stateSnap.edgeIds[0], offset);
      return;
    }
    const moveBtn = e.target.closest('[data-move-axis]');
    if (moveBtn) {
      const step = Number(el.querySelector('#ri-move-step')?.value) || 10;
      const sign = Number(moveBtn.dataset.moveSign) || 1;
      onMoveRails?.(stateSnap.edgeIds, moveBtn.dataset.moveAxis, step * sign);
      return;
    }
    const addOpen = e.target.closest('[data-ri-add-opening]');
    if (addOpen) {
      const op = (stateSnap.openings || []).find((o) => o.key === addOpen.dataset.riAddOpening);
      onHoverOpening?.(null);
      if (op) onAddOpening?.(op);
      return;
    }
    const delOpen = e.target.closest('[data-ri-del-opening]');
    if (delOpen) {
      const op = (stateSnap.openings || []).find((o) => o.key === delOpen.dataset.riDelOpening);
      onHoverOpening?.(null);
      if (op) onDeleteOpening?.(op);
      return;
    }
    if (e.target.closest('[data-ri-del]')) {
      onPreviewRailCut?.(null);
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
    update({ topology, selectedRailIds = [], openings = [], snapMm = 10 }) {
      const edges = (topology?.edges || []).filter((e) => selectedRailIds.includes(e.id));
      if (edges.length === 0) {
        stateSnap = null;
        el.hidden = true;
        floatArrows.hidden = true;
        onPreviewRailCut?.(null);
        onHoverOpening?.(null);
        return;
      }

      if (edges.length > 1) {
        onPreviewRailCut?.(null);
      }

      const first = edges[0];
      const ax = first.axis;
      const axUp = ax.toUpperCase();
      const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== ax);
      const totalLen = Math.round(edges.reduce((s, e) => s + e.cutLength, 0) * 10) / 10;
      const stepVal = snapMm > 0 ? snapMm : 10;

      const nodeMap = new Map((topology.nodes || []).map((n) => [n.id, n]));
      const nA = nodeMap.get(first.from);
      const nB = nodeMap.get(first.to);
      const fullSpan =
        nA && nB
          ? Math.round(Math.abs(nB[ax] - nA[ax]) * 10) / 10
          : Math.round(first.cutLength * 10) / 10;
      const prof = topology.profile;
      const minLen = typeof prof === 'number' ? prof : prof?.size || prof?.width || 20;
      const defaultCut = Math.max(minLen, Math.round(fullSpan - stepVal));
      const spanNote =
        edges.length === 1 && Math.abs(fullSpan - first.cutLength) > 0.5
          ? ` <span style="color:#94a3b8">(span ${fullSpan})</span>`
          : '';

      stateSnap = { edgeIds: edges.map((e) => e.id), axis: ax, uAx, vAx, fullSpan, minLen, openings };

      const openListHtml =
        openings.length > 0
          ? `
          <div class="ri-divider"></div>
          <div class="ri-row" style="margin-bottom:4px;">
            <span>Framed Openings (${openings.filter((o) => !o.hasPanel).length} open)</span>
          </div>
          <div class="ri-openings-list">
            ${openings
              .map((op) =>
                op.hasPanel
                  ? `<button type="button" class="ri-btn del ri-open-btn" data-ri-del-opening="${op.key}">
                      <span>− Panel ${op.panelLabel}</span>
                      <span class="ri-open-sub">${op.clearText}</span>
                    </button>`
                  : `<button type="button" class="ri-btn add ri-open-btn" data-ri-add-opening="${op.key}">
                      <span>+ ${op.label}</span>
                      <span class="ri-open-sub">${op.clearText}</span>
                    </button>`
              )
              .join('')}
          </div>`
          : '';

      el.innerHTML = `
        <div class="ri-head" title="Drag to move">
          <span>⋮⋮ ${edges.length > 1 ? `Full Rail (${edges.length} segs)` : `Rail ${first.id}`} · ${axUp}</span>
          <button type="button" class="ri-close" title="Close">×</button>
        </div>
        <div class="ri-row">
          <span>Length: <strong>${totalLen} mm</strong>${spanNote}</span>
          ${edges.length === 1 ? `<button type="button" class="ri-btn primary" style="flex:0 0 auto" data-full-line="1">Select Full Line</button>` : `<span style="color:#34d399">Full line selected</span>`}
        </div>
        ${edges.length === 1 ? `
          <div class="ri-row">
            <span>Cut to (mm)</span>
            <input id="ri-cut-len" type="number" min="${minLen}" max="${Math.max(minLen, fullSpan - 1)}" step="${stepVal}" value="${defaultCut}" />
          </div>
          <div class="ri-cut-preview">
            <div class="ri-cut-bar">
              <div class="ri-cut-keep"></div>
              <div class="ri-cut-drop"></div>
            </div>
            <div class="ri-cut-info"></div>
          </div>
          <div class="ri-btn-row">
            <button type="button" class="ri-btn" data-trim="start">✂ Keep −${axUp}</button>
            <button type="button" class="ri-btn" data-trim="end">✂ Keep +${axUp}</button>
          </div>
          <div class="ri-divider"></div>
          <div class="ri-row">
            <span>Add node (from −${axUp})</span>
            <input id="ri-node-offset" type="number" min="5" max="${Math.max(5, Math.round((fullSpan - 5) * 10) / 10)}" step="${stepVal}" value="${Math.round((fullSpan / 2) * 10) / 10}" />
          </div>
          <div class="ri-node-preview">
            <div class="ri-node-track">
              <div class="ri-node-fill"></div>
              <div class="ri-node-dot"></div>
            </div>
            <div class="ri-node-info"></div>
          </div>
          <div class="ri-btn-row">
            <button type="button" class="ri-btn" data-node-mid="1">Mid (${Math.round((fullSpan / 2) * 10) / 10})</button>
            <button type="button" class="ri-btn primary" data-add-node="1">+ Add Node</button>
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
        ${openListHtml}
        <button type="button" class="ri-btn del" style="width:100%" data-ri-del="1">Delete Selected Rail${edges.length > 1 ? 's' : ''}</button>
      `;

      floatArrows.innerHTML = `
        <button type="button" class="rfa-btn" data-fmove-axis="${uAx}" data-fmove-sign="-1" title="Move −${uAx.toUpperCase()}">−${uAx.toUpperCase()}</button>
        <button type="button" class="rfa-btn" data-fmove-axis="${uAx}" data-fmove-sign="1" title="Move +${uAx.toUpperCase()}">+${uAx.toUpperCase()}</button>
        <button type="button" class="rfa-btn" data-fmove-axis="${vAx}" data-fmove-sign="-1" title="Move −${vAx.toUpperCase()}">−${vAx.toUpperCase()}</button>
        <button type="button" class="rfa-btn" data-fmove-axis="${vAx}" data-fmove-sign="1" title="Move +${vAx.toUpperCase()}">+${vAx.toUpperCase()}</button>
      `;

      el.hidden = false;
      syncCutPreview(false);
      syncNodePreview(false);
      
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