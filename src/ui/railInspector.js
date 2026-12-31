// src/ui/railInspector.js
import { attachFloatingResizer } from './floatingResize.js';
import { domainDot } from './icons.js';

const PIN_SVG = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.5 2.5H10.5L10 6.5L12 8.5V10H8.75V14H7.25V10H4V8.5L6 6.5L5.5 2.5Z" fill="currentColor"/></svg>`;

function avoidBottomLeftOverlap(el) {
  const parent = el.offsetParent;
  if (!parent || el.classList.contains('is-pinned') || el.dataset.userDragged === '1') return;

  el.style.left = '12px';
  el.style.bottom = '12px';
  el.style.top = 'auto';
  el.style.right = 'auto';

  const pRect = parent.getBoundingClientRect();
  const pinnedCards = [...parent.querySelectorAll('.floating-hud.is-pinned, .panel-insp.is-pinned, .rail-insp.is-pinned')].filter(
    (other) => other !== el && !other.hidden && other.style.display !== 'none'
  );
  if (pinnedCards.length === 0) return;

  let left = 12;
  const elH = el.offsetHeight || 200;
  for (let pass = 0; pass < 4; pass++) {
    let shifted = false;
    for (const other of pinnedCards) {
      const r = other.getBoundingClientRect();
      const oLeft = r.left - pRect.left;
      const oRight = r.right - pRect.left;
      const oBottom = pRect.bottom - r.bottom;
      if (oBottom < elH + 12 && left < oRight + 8 && left + (el.offsetWidth || 274) > oLeft - 8) {
        left = Math.round(oRight + 10);
        shifted = true;
      }
    }
    if (!shifted) break;
  }
  const maxL = Math.max(12, pRect.width - (el.offsetWidth || 274) - 12);
  el.style.left = `${Math.min(left, maxL)}px`;
}

export function mountRailInspector(
  parentEl,
  { onSelectFullLine, onSelectFloorLegs, onSetLegClearance, onTrimRail, onMoveRails, onDeleteRails, onAddNodeOnRail, onPreviewRailCut, onPreviewNodeOnRail, onAddOpening, onDeleteOpening, onHoverOpening, onClose }
) {
  const el = document.createElement('div');
  el.className = 'rail-insp';
  el.hidden = true;
  parentEl.appendChild(el);
  const resizer = attachFloatingResizer(el, parentEl, { minW: 256, minH: 200 });

  const floatArrows = document.createElement('div');
  floatArrows.className = 'rail-float-arrows';
  floatArrows.hidden = true;
  parentEl.appendChild(floatArrows);

  let stateSnap = null;
  let activeCutSide = 'start';
  let isCollapsed = false;
  let isPinned = false;
  let pinnedRailIds = [];
  let lastArgs = null;
  let drag = null;
  let trackDrag = null; // { kind: 'node' | 'cut', trackEl: HTMLElement }

  function syncCardChrome() {
    el.classList.toggle('is-collapsed', isCollapsed);
    el.classList.toggle('is-pinned', isPinned);
    const btn = el.querySelector('[data-ri-collapse]');
    if (btn) {
      btn.textContent = isCollapsed ? '+' : '−';
      btn.title = isCollapsed ? 'Expand' : 'Shrink';
    }
    const pinBtn = el.querySelector('[data-ri-pin]');
    if (pinBtn) {
      pinBtn.classList.toggle('is-active', isPinned);
      pinBtn.title = isPinned ? 'Pinned — click to let go' : 'Pin to stay on screen';
    }
  }

  function syncCutPreview(emit3D = false) {
    if (!stateSnap || stateSnap.edgeIds.length !== 1) return;
    const input = el.querySelector('#ri-cut-len');
    const barKeep = el.querySelector('.ri-cut-keep');
    const barDrop = el.querySelector('.ri-cut-drop');
    const handleEl = el.querySelector('.ri-cut-handle');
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
      if (handleEl) handleEl.style.display = 'none';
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
    if (handleEl) {
      handleEl.style.display = '';
      handleEl.style.left = `${keepIsEnd ? 100 - keepPct : keepPct}%`;
    }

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

  function applyTrackPointer(kind, trackEl, clientX, altKey = false) {
    if (!stateSnap || stateSnap.edgeIds.length !== 1) return;
    const rect = trackEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const { fullSpan, minLen } = stateSnap;

    if (kind === 'node') {
      const inp = el.querySelector('#ri-node-offset');
      if (!inp) return;
      const baseStep = Number(inp.step) || 10;
      const step = altKey ? 1 : baseStep;
      const minV = 5;
      const maxV = Math.max(5, Math.round((fullSpan - 5) * 10) / 10);
      let val = ratio * fullSpan;
      val = Math.round(val / step) * step;
      val = Math.max(minV, Math.min(maxV, Math.round(val * 10) / 10));
      inp.value = String(val);
      syncNodePreview(true);
    } else if (kind === 'cut') {
      const inp = el.querySelector('#ri-cut-len');
      if (!inp) return;
      const baseStep = Number(inp.step) || 10;
      const step = altKey ? 1 : baseStep;
      const maxV = Math.max(minLen, Math.round((fullSpan - 1) * 10) / 10);
      const effRatio = activeCutSide === 'end' ? 1 - ratio : ratio;
      let val = effRatio * fullSpan;
      val = Math.round(val / step) * step;
      val = Math.max(minLen, Math.min(maxV, Math.round(val * 10) / 10));
      inp.value = String(val);
      syncCutPreview(true);
    }
  }

  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (e.button !== 0) return;

    const nodeTrack = e.target.closest('.ri-node-track');
    if (nodeTrack && stateSnap?.edgeIds.length === 1) {
      e.preventDefault();
      trackDrag = { kind: 'node', trackEl: nodeTrack };
      applyTrackPointer('node', nodeTrack, e.clientX, e.altKey);
      return;
    }

    const cutBar = e.target.closest('.ri-cut-bar');
    if (cutBar && stateSnap?.edgeIds.length === 1) {
      e.preventDefault();
      trackDrag = { kind: 'cut', trackEl: cutBar };
      applyTrackPointer('cut', cutBar, e.clientX, e.altKey);
      return;
    }

    if (!e.target.closest('.ri-head') || e.target.closest('button')) return;
    const pRect = parentEl.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    e.preventDefault();
    el.style.bottom = 'auto';
    el.style.left = `${rect.left - pRect.left}px`;
    el.style.top = `${rect.top - pRect.top}px`;
    el.dataset.userDragged = '1';
    drag = { offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top };
  });

  el.addEventListener('pointerup', (e) => {
    drag = null;
    trackDrag = null;
    e.stopPropagation();
  });
  el.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    if (e.target.closest('.ri-head') && !e.target.closest('button')) {
      isCollapsed = !isCollapsed;
      syncCardChrome();
    }
  });
  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && e.target.id === 'ri-leg-clearance') {
      e.preventDefault();
      const val = Number(e.target.value);
      if (Number.isFinite(val) && val >= 0) onSetLegClearance?.(val);
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (trackDrag) {
      applyTrackPointer(trackDrag.kind, trackDrag.trackEl, e.clientX, e.altKey);
      return;
    }
    if (!drag) return;
    const pRect = parentEl.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const pad = 8;
    el.style.left = `${Math.max(pad, Math.min(pRect.width - rect.width - pad, e.clientX - pRect.left - drag.offsetX))}px`;
    el.style.top = `${Math.max(pad, Math.min(pRect.height - rect.height - pad, e.clientY - pRect.top - drag.offsetY))}px`;
  });

  window.addEventListener('pointerup', () => {
    drag = null;
    trackDrag = null;
  });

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
    if (e.target.closest('[data-ri-pin]')) {
      if (isPinned) {
        isPinned = false;
        pinnedRailIds = [];
        delete el.dataset.userDragged;
        syncCardChrome();
        if (lastArgs) update(lastArgs);
      } else {
        isPinned = true;
        pinnedRailIds = [...stateSnap.edgeIds];
        syncCardChrome();
      }
      return;
    }
    if (e.target.closest('[data-ri-collapse]')) {
      isCollapsed = !isCollapsed;
      syncCardChrome();
      return;
    }
    if (e.target.closest('.ri-close')) {
      const wasSelected = (lastArgs?.selectedRailIds || []).length > 0;
      isPinned = false;
      pinnedRailIds = [];
      delete el.dataset.userDragged;
      syncCardChrome();
      onPreviewRailCut?.(null);
      if (wasSelected) onClose?.();
      else if (lastArgs) update(lastArgs);
      return;
    }
    if (e.target.closest('[data-full-line]')) {
      onPreviewRailCut?.(null);
      onSelectFullLine?.(stateSnap.edgeIds[0]);
      return;
    }
    if (e.target.closest('[data-ri-sel-legs]')) {
      onPreviewRailCut?.(null);
      onSelectFloorLegs?.();
      return;
    }
    if (e.target.closest('[data-ri-apply-legs]')) {
      const val = Number(el.querySelector('#ri-leg-clearance')?.value);
      if (Number.isFinite(val) && val >= 0) {
        onPreviewRailCut?.(null);
        onSetLegClearance?.(val);
      }
      return;
    }
    const legStepBtn = e.target.closest('[data-ri-leg-step]');
    if (legStepBtn) {
      const delta = Number(legStepBtn.dataset.riLegStep) || 0;
      const cur = Number(el.querySelector('#ri-leg-clearance')?.value) || 0;
      const minP = stateSnap.minLen || 20;
      let next = cur + delta;
      if (cur === 0 && delta > 0) next = Math.max(minP, delta);
      else if (next < minP) next = 0;
      onPreviewRailCut?.(null);
      onSetLegClearance?.(next);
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

  function update(args) {
    lastArgs = args;
    const { topology, selectedRailIds = [], openings = [], getOpenings, legInfo = null, snapMm = 10 } = args;

    let targetIds = selectedRailIds;
    if (isPinned) {
      if (selectedRailIds.length > 0) {
        pinnedRailIds = [...selectedRailIds];
      }
      targetIds = pinnedRailIds;
    }

    const edges = (topology?.edges || []).filter((e) => targetIds.includes(e.id));
    if (edges.length === 0) {
      isPinned = false;
      pinnedRailIds = [];
      delete el.dataset.userDragged;
      stateSnap = null;
      el.hidden = true;
      floatArrows.hidden = true;
      syncCardChrome();
      onPreviewRailCut?.(null);
      onHoverOpening?.(null);
      return;
    }

    const wasHidden = el.hidden;
    const effOpenings = getOpenings ? getOpenings(edges.map((e) => e.id)) : openings;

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
        ? ` <span class="muted">(span ${fullSpan})</span>`
        : '';

    stateSnap = { edgeIds: edges.map((e) => e.id), axis: ax, uAx, vAx, fullSpan, minLen, openings: effOpenings };

    const isVerticalPost = edges.every((e) => e.axis === 'y');
    const floorLegsHtml =
      isVerticalPost && legInfo && legInfo.columnLegEdgeIds.length > 0
        ? `
        <div class="ri-zone ri-zone-legs">
          <div class="ri-row" style="margin-bottom:4px;">
            <span><strong>All Floor Legs (${legInfo.columnLegEdgeIds.length})</strong>${legInfo.unevenLegCount > 0 ? ` · <span style="color:#d93829;font-weight:700;">${legInfo.unevenLegCount} uneven</span>` : ''}</span>
            <button type="button" class="ri-btn" style="flex:0 0 auto; padding:2px 6px;" data-ri-sel-legs="1">Select All</button>
          </div>
          <div class="ri-row" style="margin-bottom:5px;">
            <span>Leg clearance (mm)</span>
            <input id="ri-leg-clearance" type="number" min="0" max="2000" step="${stepVal}" value="${Math.round(legInfo.legClearanceMm * 10) / 10}" />
          </div>
          <div class="ri-btn-row" style="margin-bottom:0;">
            <button type="button" class="ri-btn" data-ri-leg-step="-${stepVal}" title="Shorten / cut all legs">−${stepVal}</button>
            <button type="button" class="ri-btn" data-ri-leg-step="${stepVal}" title="Elevate all legs">+${stepVal}</button>
            <button type="button" class="ri-btn primary" data-ri-apply-legs="1">${legInfo.unevenLegCount > 0 ? 'Level & Set' : 'Set All Legs'}</button>
          </div>
        </div>`
        : '';

    const openListHtml =
      effOpenings.length > 0
        ? `
        <div class="ri-zone ri-zone-openings">
          <div class="ri-row" style="margin-bottom:5px;">
            <span><strong>Framed Openings</strong> (${effOpenings.filter((o) => !o.hasPanel).length} open)</span>
          </div>
          <div class="ri-openings-list">
            ${effOpenings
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
          </div>
        </div>`
        : '';

    el.innerHTML = `
      <div class="ri-head" title="Drag to move · Double-click to shrink/expand">
        <div class="float-head-title">
          ${domainDot('rail')}
          <span class="ri-head-title">${edges.length > 1 ? `Full Rail (${edges.length})` : `Rail ${first.id}`} · ${axUp}</span>
        </div>
        <div class="float-head-ctrls">
          <button type="button" class="card-icon-btn card-pin-btn" data-ri-pin title="${isPinned ? 'Pinned — click to let go' : 'Pin to stay on screen'}">${PIN_SVG}</button>
          <button type="button" class="card-icon-btn" data-ri-collapse title="Shrink">${isCollapsed ? '+' : '−'}</button>
          <button type="button" class="ri-close" title="Close">×</button>
        </div>
      </div>
      <div class="ri-body">
        <div class="sw-dim-hero">
          <div>
            <span class="sw-dim-hero-val">${totalLen}</span><span class="sw-dim-hero-unit">mm</span>
            ${edges.length === 1 && Math.abs(fullSpan - first.cutLength) > 0.5 ? `<span class="sw-dim-hero-meta" style="margin-left:6px;">span ${fullSpan}</span>` : ''}
          </div>
          ${edges.length === 1 ? `<button type="button" class="ri-btn primary" style="flex:0 0 auto; padding:4px 9px;" data-full-line="1">Full Line</button>` : `<span class="sw-dim-hero-meta" style="color:var(--green-ink); font-weight:600;">Full line</span>`}
        </div>
        <div class="ri-zone ri-zone-cut">
          ${edges.length === 1 ? `
            <div class="ri-row">
              <span>Cut to (mm)</span>
              <input id="ri-cut-len" type="number" min="${minLen}" max="${Math.max(minLen, fullSpan - 1)}" step="${stepVal}" value="${defaultCut}" />
            </div>
            <div class="ri-cut-preview">
              <div class="ri-cut-bar">
                <div class="ri-cut-keep"></div>
                <div class="ri-cut-drop"></div>
                <div class="ri-cut-handle" title="Drag cut line"></div>
              </div>
              <div class="ri-cut-info"></div>
            </div>
            <div class="ri-btn-row" style="margin-bottom:0;">
              <button type="button" class="ri-btn" data-trim="start">Keep −${axUp}</button>
              <button type="button" class="ri-btn" data-trim="end">Keep +${axUp}</button>
            </div>
          ` : ''}
        </div>
        ${edges.length === 1 ? `
          <div class="ri-zone ri-zone-node">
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
            <div class="ri-btn-row" style="margin-bottom:0;">
              <button type="button" class="ri-btn" data-node-mid="1">Mid (${Math.round((fullSpan / 2) * 10) / 10})</button>
              <button type="button" class="ri-btn primary" data-add-node="1">+ Add Node</button>
            </div>
          </div>
        ` : ''}
        <div class="ri-zone ri-zone-move">
          <div class="ri-row">
            <span>Move step (mm)</span>
            <input id="ri-move-step" type="number" min="1" step="5" value="${stepVal}" />
          </div>
          <div class="ri-btn-row" style="margin-bottom:0;">
            <button type="button" class="ri-btn" data-move-axis="${uAx}" data-move-sign="-1">−${uAx.toUpperCase()}</button>
            <button type="button" class="ri-btn" data-move-axis="${uAx}" data-move-sign="1">+${uAx.toUpperCase()}</button>
            <button type="button" class="ri-btn" data-move-axis="${vAx}" data-move-sign="-1">−${vAx.toUpperCase()}</button>
            <button type="button" class="ri-btn" data-move-axis="${vAx}" data-move-sign="1">+${vAx.toUpperCase()}</button>
          </div>
        </div>
        ${floorLegsHtml}
        ${openListHtml}
        <div class="ri-zone ri-zone-danger">
          <button type="button" class="ri-btn del" style="width:100%" data-ri-del="1">Delete Selected Rail${edges.length > 1 ? 's' : ''}</button>
        </div>
      </div>
    `;

    resizer.ensureHandles();

    floatArrows.innerHTML = `
      <button type="button" class="rfa-btn" data-fmove-axis="${uAx}" data-fmove-sign="-1" title="Move −${uAx.toUpperCase()}">−${uAx.toUpperCase()}</button>
      <button type="button" class="rfa-btn" data-fmove-axis="${uAx}" data-fmove-sign="1" title="Move +${uAx.toUpperCase()}">+${uAx.toUpperCase()}</button>
      <button type="button" class="rfa-btn" data-fmove-axis="${vAx}" data-fmove-sign="-1" title="Move −${vAx.toUpperCase()}">−${vAx.toUpperCase()}</button>
      <button type="button" class="rfa-btn" data-fmove-axis="${vAx}" data-fmove-sign="1" title="Move +${vAx.toUpperCase()}">+${vAx.toUpperCase()}</button>
    `;

    el.hidden = false;
    syncCardChrome();
    if (!isPinned && (wasHidden || el.dataset.userDragged !== '1')) {
      avoidBottomLeftOverlap(el);
    }
    syncCutPreview(false);
    syncNodePreview(false);
  }

  return {
    update,
    setScreenAnchor() {
      floatArrows.hidden = true;
    },
  };
}

export function mountRailLengthPrompt(parentEl, { onCommitLength }) {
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