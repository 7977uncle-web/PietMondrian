// src/ui/panelInspector.js
import {
  PANEL_MATERIALS,
  calculatePanelCut,
  resolveOverlayLayouts,
  getMaxSlotThickness,
} from '../core/panels.js';

function buildMaterialOptions(selectedId) {
  const groups = [
    { key: 'unassigned', label: 'Placeholder' },
    { key: 'acrylic', label: 'Acrylic / Plastic' },
    { key: 'wood', label: 'Wood / Board' },
  ];
  return groups
    .map((g) => {
      const items = PANEL_MATERIALS.filter((m) => m.category === g.key);
      return `<optgroup label="${g.label}">${items
        .map(
          (m) => `<option value="${m.id}" ${m.id === selectedId ? 'selected' : ''}>${m.name}</option>`
        )
        .join('')}</optgroup>`;
    })
    .join('');
}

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
  const elH = el.offsetHeight || 160;
  for (let pass = 0; pass < 4; pass++) {
    let shifted = false;
    for (const other of pinnedCards) {
      const r = other.getBoundingClientRect();
      const oLeft = r.left - pRect.left;
      const oRight = r.right - pRect.left;
      const oBottom = pRect.bottom - r.bottom;
      if (oBottom < elH + 12 && left < oRight + 8 && left + (el.offsetWidth || 268) > oLeft - 8) {
        left = Math.round(oRight + 10);
        shifted = true;
      }
    }
    if (!shifted) break;
  }
  const maxL = Math.max(12, pRect.width - (el.offsetWidth || 268) - 12);
  el.style.left = `${Math.min(left, maxL)}px`;
}

export function mountPanelInspector(
  parentEl,
  { onSetMaterial, onSetMount, onMergeOverlay, onDeletePanel, onClose }
) {
  const el = document.createElement('div');
  el.className = 'panel-insp';
  el.hidden = true;
  parentEl.appendChild(el);

  let currentPanelId = null;
  let isCollapsed = false;
  let isPinned = false;
  let pinnedPanelId = null;
  let lastArgs = null;
  let drag = null;

  function syncCardChrome() {
    el.classList.toggle('is-collapsed', isCollapsed);
    el.classList.toggle('is-pinned', isPinned);
    const btn = el.querySelector('[data-pi-collapse]');
    if (btn) {
      btn.textContent = isCollapsed ? '+' : '−';
      btn.title = isCollapsed ? 'Expand' : 'Shrink';
    }
    const pinBtn = el.querySelector('[data-pi-pin]');
    if (pinBtn) {
      pinBtn.classList.toggle('is-active', isPinned);
      pinBtn.title = isPinned ? 'Pinned — click to let go' : 'Pin to stay on screen';
    }
  }

  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (e.button !== 0 || !e.target.closest('.pi-head')) return;
    if (e.target.closest('button')) return;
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
    e.stopPropagation();
  });
  el.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    if (e.target.closest('.pi-head') && !e.target.closest('button')) {
      isCollapsed = !isCollapsed;
      syncCardChrome();
    }
  });
  el.addEventListener('keydown', (e) => e.stopPropagation());

  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const pRect = parentEl.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const left = Math.max(pad, Math.min(pRect.width - rect.width - pad, e.clientX - pRect.left - drag.offsetX));
    const top = Math.max(pad, Math.min(pRect.height - rect.height - pad, e.clientY - pRect.top - drag.offsetY));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  });

  window.addEventListener('pointerup', () => {
    drag = null;
  });

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!currentPanelId) return;
    if (e.target.closest('[data-pi-pin]')) {
      if (isPinned) {
        isPinned = false;
        pinnedPanelId = null;
        delete el.dataset.userDragged;
        syncCardChrome();
        if (lastArgs) update(lastArgs);
      } else {
        isPinned = true;
        pinnedPanelId = currentPanelId;
        syncCardChrome();
      }
      return;
    }
    if (e.target.closest('[data-pi-collapse]')) {
      isCollapsed = !isCollapsed;
      syncCardChrome();
      return;
    }
    if (e.target.closest('.pi-close')) {
      const wasSelected = lastArgs?.selectedPanelId === currentPanelId;
      isPinned = false;
      pinnedPanelId = null;
      delete el.dataset.userDragged;
      syncCardChrome();
      if (wasSelected) onClose?.();
      else if (lastArgs) update(lastArgs);
      return;
    }
    const mergeBtn = e.target.closest('[data-merge-overlay]');
    if (mergeBtn) {
      onMergeOverlay?.(currentPanelId, mergeBtn.dataset.mergeOverlay);
      return;
    }
    if (e.target.closest('[data-pi-delete]')) {
      onDeletePanel?.(currentPanelId);
    }
  });

  el.addEventListener('change', (e) => {
    if (!currentPanelId) return;
    if (e.target.id === 'pi-mat') {
      onSetMaterial?.(currentPanelId, { materialId: e.target.value });
    } else if (e.target.id === 'pi-thick') {
      const t = Number(e.target.value);
      if (Number.isFinite(t) && t >= 1) onSetMaterial?.(currentPanelId, { thickness: t });
    } else if (e.target.id === 'pi-mount') {
      onSetMount?.(currentPanelId, e.target.value);
    }
  });

  function update(args) {
    lastArgs = args;
    const {
      topology,
      selectedPanelId,
      mergeableOverlays = [],
      getMergeableOverlays,
      overlayAllowed = true,
      getOverlayAllowed,
      slotBlockedReason = '',
      getSlotBlockedReason,
      validation = null,
      slotDepth = 5,
      clearance = 1,
    } = args;

    let targetId = selectedPanelId || null;
    if (isPinned) {
      if (selectedPanelId) pinnedPanelId = selectedPanelId;
      targetId = pinnedPanelId;
    }

    const panel = targetId
      ? topology?.panels.find((p) => p.id === targetId && p.enabled !== false)
      : null;

    if (!panel) {
      isPinned = false;
      pinnedPanelId = null;
      delete el.dataset.userDragged;
      currentPanelId = null;
      el.hidden = true;
      syncCardChrome();
      return;
    }

    const wasHidden = el.hidden;
    currentPanelId = panel.id;
    const overlayLayouts = resolveOverlayLayouts(topology, { clearance });
    const cut = calculatePanelCut(panel, { topology, profile: topology.profile, slotDepth, clearance, overlayLayouts });
    const maxSlot = getMaxSlotThickness(topology.profile);
    const effSlotReason = getSlotBlockedReason ? getSlotBlockedReason(panel.id) : slotBlockedReason;
    const effOverlayAllowed = getOverlayAllowed ? getOverlayAllowed(panel.id) : overlayAllowed;
    const effMergeables = getMergeableOverlays ? getMergeableOverlays(panel.id) : mergeableOverlays;
    const slotReason = effSlotReason || (cut.thickness > maxSlot + 0.01 ? `max ${maxSlot}mm` : '');
    const slotDisabled = Boolean(slotReason);
    const clashes = (validation?.bracePanelCollisions || []).filter((c) => c.panelId === panel.id);

    el.innerHTML = `
      <div class="pi-head" title="Drag to move · Double-click to shrink/expand">
        <div class="float-head-title">
          <span class="pi-head-title">Panel ${panel.label || panel.id}</span>
          <span class="float-head-sub">${cut.cutU}×${cut.cutV}</span>
        </div>
        <div class="float-head-ctrls">
          <button type="button" class="card-icon-btn card-pin-btn" data-pi-pin title="${isPinned ? 'Pinned — click to let go' : 'Pin to stay on screen'}">${PIN_SVG}</button>
          <button type="button" class="card-icon-btn" data-pi-collapse title="Shrink">${isCollapsed ? '+' : '−'}</button>
          <button type="button" class="pi-close" title="Close">×</button>
        </div>
      </div>
      <div class="pi-body">
        <div class="pi-cut">
          Cut: ${cut.cutU} × ${cut.cutV} × ${cut.thickness} mm
          ${panel.mount === 'overlay' ? `<br/>Mounting rails: ${cut.claimedRails}/4` : ''}
        </div>
        ${clashes.length > 0 ? `<div class="pi-warn">${clashes.length} brace clash(es) — use Auto-Fix or switch corners to Insertion.</div>` : ''}
        <div class="pi-row">
          <span>Material</span>
          <select id="pi-mat">${buildMaterialOptions(cut.materialId)}</select>
        </div>
        <div class="pi-row">
          <span>Thickness (mm)</span>
          <input id="pi-thick" type="number" min="1" max="40" step="0.5" value="${cut.thickness}" />
        </div>
        <div class="pi-row">
          <span>Mount</span>
          <select id="pi-mount">
            <option value="slot" ${panel.mount === 'slot' ? 'selected' : ''} ${slotDisabled ? 'disabled' : ''}>
              Slot ${slotDisabled ? `(${slotReason})` : ''}
            </option>
            <option value="flush" ${panel.mount === 'flush' ? 'selected' : ''}>Flush (Inside)</option>
            <option value="overlay" ${panel.mount === 'overlay' ? 'selected' : ''} ${!effOverlayAllowed ? 'disabled' : ''}>
              Overlay ${effOverlayAllowed ? '(Exterior)' : '(Exterior only)'}
            </option>
          </select>
        </div>
        ${effMergeables.length > 0 ? `
          <div class="pi-merge-wrap">
            ${effMergeables
              .map(
                (m) => `<button type="button" class="pi-btn merge" data-merge-overlay="${m.panelId}">Merge Overlay with Panel ${m.label}</button>`
              )
              .join('')}
          </div>` : ''}
        <button type="button" class="pi-btn del" data-pi-delete="1">Hide / Delete Sheet</button>
      </div>
    `;

    el.hidden = false;
    syncCardChrome();
    if (!isPinned && (wasHidden || el.dataset.userDragged !== '1')) {
      avoidBottomLeftOverlap(el);
    }
  }

  return { update };
}