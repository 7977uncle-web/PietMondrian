// src/ui/panelInspector.js
import { attachFloatingResizer } from './floatingResize.js';
import { domainDot } from './icons.js';
import {
  PANEL_MATERIALS,
  ACRYLIC_COLOR_PRESETS,
  FLUSH_SIDES,
  normalizeHexColor,
  getAcrylicColorLabel,
  getPanelSideLabel,
  computeFlushArmGeometry,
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
  {
    onSetMaterial,
    onSetMount,
    onSetFlushMethod,
    onSelectArm,
    onMoveArm,
    onDeleteArm,
    onAddArm,
    onSetArmScrewed,
    onSetGeometry,
    onSetGroup,
    onMergeOverlay,
    onDeletePanel,
    onClose,
  }
) {
  const el = document.createElement('div');
  el.className = 'panel-insp';
  el.hidden = true;
  parentEl.appendChild(el);
  const resizer = attachFloatingResizer(el, parentEl, { minW: 248, minH: 180 });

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
    const swatchBtn = e.target.closest('[data-pi-swatch]');
    if (swatchBtn) {
      const norm = normalizeHexColor(swatchBtn.dataset.piSwatch);
      if (norm) onSetMaterial?.(currentPanelId, { colorHex: norm });
      return;
    }
    const addArmBtn = e.target.closest('[data-pi-add-arm]');
    if (addArmBtn) {
      onAddArm?.(currentPanelId, addArmBtn.dataset.piAddArm);
      return;
    }
    const selArmBtn = e.target.closest('[data-pi-sel-arm]');
    if (selArmBtn) {
      onSelectArm?.(currentPanelId, selArmBtn.dataset.piSelArm);
      return;
    }
    const nudgeBtn = e.target.closest('[data-pi-arm-nudge]');
    if (nudgeBtn && lastArgs?.selectedArm?.armId) {
      const delta = Number(nudgeBtn.dataset.piArmNudge);
      if (Number.isFinite(delta)) onMoveArm?.(currentPanelId, lastArgs.selectedArm.armId, { deltaMm: delta });
      return;
    }
    if (e.target.closest('[data-pi-arm-center]') && lastArgs?.selectedArm?.armId) {
      onMoveArm?.(currentPanelId, lastArgs.selectedArm.armId, { center: true });
      return;
    }
    const delArmBtn = e.target.closest('[data-pi-del-arm]');
    if (delArmBtn) {
      onDeleteArm?.(currentPanelId, delArmBtn.dataset.piDelArm);
      return;
    }
    if (e.target.closest('[data-pi-reset-size]')) {
      onSetGeometry?.(currentPanelId, { customCutU: null, customCutV: null });
      return;
    }
    if (e.target.closest('[data-pi-add-hole]')) {
      const uVal = Number(el.querySelector('#pi-hole-u')?.value);
      const vVal = Number(el.querySelector('#pi-hole-v')?.value);
      const dVal = Number(el.querySelector('#pi-hole-d')?.value) || 5.5;
      if (Number.isFinite(uVal) && Number.isFinite(vVal) && uVal > 0 && vVal > 0) {
        const panel = lastArgs?.topology?.panels?.find((p) => p.id === currentPanelId);
        const prev = Array.isArray(panel?.customScrewHoles) ? panel.customScrewHoles : [];
        onSetGeometry?.(currentPanelId, {
          customScrewHoles: [...prev, { id: `ch_${Date.now()}`, u: uVal, v: vVal, diameter: dVal }],
        });
      }
      return;
    }
    const delHoleBtn = e.target.closest('[data-pi-del-hole]');
    if (delHoleBtn) {
      const panel = lastArgs?.topology?.panels?.find((p) => p.id === currentPanelId);
      const prev = Array.isArray(panel?.customScrewHoles) ? panel.customScrewHoles : [];
      onSetGeometry?.(currentPanelId, {
        customScrewHoles: prev.filter((h) => h.id !== delHoleBtn.dataset.piDelHole),
      });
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
    } else if (e.target.id === 'pi-flush-method') {
      onSetFlushMethod?.(currentPanelId, e.target.value);
    } else if (e.target.id === 'pi-arm-screwed' && lastArgs?.selectedArm?.armId) {
      onSetArmScrewed?.(currentPanelId, lastArgs.selectedArm.armId, e.target.value === '1');
    } else if (e.target.id === 'pi-color-picker') {
      const norm = normalizeHexColor(e.target.value);
      if (norm) onSetMaterial?.(currentPanelId, { colorHex: norm });
    } else if (e.target.id === 'pi-color-hex') {
      const norm = normalizeHexColor(e.target.value);
      if (norm) onSetMaterial?.(currentPanelId, { colorHex: norm });
    } else if (e.target.id === 'pi-cut-u') {
      const val = Number(e.target.value);
      if (Number.isFinite(val) && val >= 10) onSetGeometry?.(currentPanelId, { customCutU: val });
    } else if (e.target.id === 'pi-cut-v') {
      const val = Number(e.target.value);
      if (Number.isFinite(val) && val >= 10) onSetGeometry?.(currentPanelId, { customCutV: val });
    } else if (e.target.id === 'pi-fillet') {
      const val = Number(e.target.value);
      if (Number.isFinite(val) && val >= 0) onSetGeometry?.(currentPanelId, { filletMm: val });
    } else if (e.target.id === 'pi-group-name') {
      onSetGroup?.(currentPanelId, e.target.value);
    }
  });

  el.addEventListener('input', (e) => {
    if (e.target.id === 'pi-color-picker') {
      const norm = normalizeHexColor(e.target.value);
      if (!norm) return;
      const sw = el.querySelector('.acrylic-picker-swatch');
      if (sw) sw.style.background = norm;
      const hexEl = el.querySelector('#pi-color-hex');
      if (hexEl && document.activeElement !== hexEl) hexEl.value = norm;
    }
  });

  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && e.target.id === 'pi-color-hex') {
      e.target.blur();
    }
  });

  function update(args) {
    lastArgs = args;
    const {
      topology,
      selectedPanelId,
      selectedArm = null,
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

    let targetId = selectedPanelId || selectedArm?.panelId || null;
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
    const flushIssues = validation?.flushIssuesByPanelId?.get(panel.id) || [];
    const flushMethod = panel.flushMethod || 'insertion_holed';
    const isArmMethod = panel.mount === 'flush' && (flushMethod === 'arm_screwed' || flushMethod === 'arm_screwless');
    const arms = isArmMethod && Array.isArray(panel.flushArms) ? panel.flushArms : [];
    const activeArm =
      selectedArm && selectedArm.panelId === panel.id
        ? arms.find((a) => a.id === selectedArm.armId) || null
        : null;
    const activeArmGeom = activeArm ? computeFlushArmGeometry(panel, activeArm, topology) : null;
    const missingArmSides = isArmMethod
      ? FLUSH_SIDES.filter((s) => !arms.some((a) => a.side === s))
      : [];

    el.innerHTML = `
      <div class="pi-head" title="Drag to move · Double-click to shrink/expand">
        <div class="float-head-title">
          ${domainDot('panel')}
          <span class="pi-head-title">Panel ${panel.label || panel.id}</span>
        </div>
        <div class="float-head-ctrls">
          <button type="button" class="card-icon-btn card-pin-btn" data-pi-pin title="${isPinned ? 'Pinned — click to let go' : 'Pin to stay on screen'}">${PIN_SVG}</button>
          <button type="button" class="card-icon-btn" data-pi-collapse title="Shrink">${isCollapsed ? '+' : '−'}</button>
          <button type="button" class="pi-close" title="Close">×</button>
        </div>
      </div>
      <div class="pi-body">
        <div class="sw-dim-hero">
          <div>
            <span class="sw-dim-hero-val">${cut.cutU} × ${cut.cutV}</span><span class="sw-dim-hero-unit">mm</span>
          </div>
          <div class="sw-dim-hero-meta">
            ${cut.thickness} mm${panel.mount === 'overlay' ? ` · ${cut.claimedRails}/4 rails` : ''}
          </div>
        </div>
        ${clashes.length > 0 || flushIssues.length > 0 ? `
          <div class="pi-zone pi-zone-cut">
            ${clashes.length > 0 ? `<div class="pi-warn">${clashes.length} brace clash(es) — use Auto-Fix or switch corners to Insertion.</div>` : ''}
            ${flushIssues.map((iss) => `<div class="pi-warn">${iss.detail}</div>`).join('')}
          </div>` : ''}
        <div class="pi-zone pi-zone-material">
          <div class="pi-row">
            <span>Material</span>
            <select id="pi-mat">${buildMaterialOptions(cut.materialId)}</select>
          </div>
          ${
            cut.category === 'acrylic'
              ? (() => {
                  const curHex = normalizeHexColor(cut.colorHex) || '#BAE6FD';
                  const cLabel = getAcrylicColorLabel(curHex);
                  return `
                    <div class="acrylic-color-box is-inspector">
                      <div class="acrylic-color-head">
                        <span class="acrylic-color-lbl">Acrylic Colour</span>
                        <div class="acrylic-color-inputs">
                          <label class="acrylic-picker-wrap" title="Pick custom colour">
                            <input type="color" id="pi-color-picker" class="acrylic-color-native" value="${curHex}" />
                            <span class="acrylic-picker-swatch" style="background:${curHex}"></span>
                          </label>
                          <input
                            type="text"
                            id="pi-color-hex"
                            class="acrylic-hex-input"
                            value="${curHex}"
                            maxlength="7"
                            spellcheck="false"
                            aria-label="Acrylic hex colour code"
                          />
                          <span class="acrylic-color-name" title="${cLabel}">${cLabel}</span>
                        </div>
                      </div>
                      <div class="acrylic-swatches">
                        ${ACRYLIC_COLOR_PRESETS.map((c) => {
                          const active = c.hex.toUpperCase() === curHex;
                          const isLight = ['#BAE6FD', '#E2E8F0', '#F8FAFC', '#F2C94C'].includes(c.hex.toUpperCase());
                          return `<button
                            type="button"
                            class="acrylic-swatch ${active ? 'active' : ''} ${isLight ? 'is-light' : ''}"
                            data-pi-swatch="${c.hex}"
                            style="background:${c.hex}"
                            title="${c.name} (${c.hex})"
                            aria-label="${c.name} ${c.hex}"
                          ></button>`;
                        }).join('')}
                      </div>
                    </div>
                  `;
                })()
              : ''
          }
          <div class="pi-row" style="margin-bottom:0;">
            <span>Thickness (mm)</span>
            <input id="pi-thick" type="number" min="1" max="40" step="0.5" value="${cut.thickness}" />
          </div>
        </div>
        <div class="pi-zone pi-zone-mount">
          <div class="pi-row"${panel.mount !== 'flush' && effMergeables.length === 0 ? ' style="margin-bottom:0;"' : ''}>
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
          ${
            panel.mount === 'flush'
              ? `
            <div class="pi-row">
              <span>Flush Hardware</span>
              <select id="pi-flush-method">
                <option value="insertion_holed" ${flushMethod === 'insertion_holed' ? 'selected' : ''}>Insertion w/ Hole</option>
                <option value="arm_screwed" ${flushMethod === 'arm_screwed' ? 'selected' : ''}>Arms (Screw Hole)</option>
                <option value="arm_screwless" ${flushMethod === 'arm_screwless' ? 'selected' : ''}>Arms (Screwless)</option>
              </select>
            </div>
            ${
              activeArm && activeArmGeom
                ? `
              <div class="pi-arm-card">
                <div class="pi-arm-head">
                  <strong>Arm · ${activeArmGeom.sideLabel}</strong>
                  <span class="mono">${activeArmGeom.slideAxis.toUpperCase()} ${activeArmGeom.offsetFromLo} mm</span>
                </div>
                <div class="pi-row" style="margin-bottom:5px;">
                  <span>Arm Type</span>
                  <select id="pi-arm-screwed">
                    <option value="1" ${activeArm.screwed ? 'selected' : ''}>Screw Hole</option>
                    <option value="0" ${!activeArm.screwed ? 'selected' : ''}>Screwless</option>
                  </select>
                </div>
                <div class="pi-arm-nudge-row">
                  <button type="button" class="pi-mini-btn" data-pi-arm-nudge="-10">−10</button>
                  <button type="button" class="pi-mini-btn" data-pi-arm-center="1">Center</button>
                  <button type="button" class="pi-mini-btn" data-pi-arm-nudge="10">+10</button>
                  <button type="button" class="pi-mini-btn danger" data-pi-del-arm="${activeArm.id}" title="Delete this arm (Del)">Delete</button>
                </div>
              </div>`
                : isArmMethod
                  ? `<div class="pi-arm-hint">Click any arm's white dot in 3D to move or delete it (${arms.length} active).</div>`
                  : ''
            }
            ${
              isArmMethod && missingArmSides.length > 0
                ? `
              <div class="pi-arm-missing">
                ${missingArmSides
                  .map(
                    (side) =>
                      `<button type="button" class="pi-mini-btn" data-pi-add-arm="${side}">+ Arm ${getPanelSideLabel(panel.axis, side)}</button>`
                  )
                  .join('')}
              </div>`
                : ''
            }`
              : ''
          }
          ${effMergeables.length > 0 ? `
            <div class="pi-merge-wrap">
              ${effMergeables
                .map(
                  (m) => `<button type="button" class="pi-btn merge" data-merge-overlay="${m.panelId}">Merge Overlay with Panel ${m.label}</button>`
                )
                .join('')}
            </div>` : ''}
        </div>
        <div class="pi-zone pi-zone-geom">
          <div class="pi-row">
            <span>Sheet Size (mm)</span>
            <span style="display:inline-flex; align-items:center; gap:3px;">
              <input type="number" id="pi-cut-u" class="unit-price-input" style="width:54px;" min="10" step="1" value="${cut.cutU}" title="Custom sheet width (mm)" />
              <span>×</span>
              <input type="number" id="pi-cut-v" class="unit-price-input" style="width:54px;" min="10" step="1" value="${cut.cutV}" title="Custom sheet height (mm)" />
              ${cut.hasCustomSize ? `<button type="button" class="pi-mini-btn" data-pi-reset-size="1" title="Reset to auto cut size">Auto</button>` : ''}
            </span>
          </div>
          <div class="pi-row">
            <span>Corner Fillet</span>
            <span style="display:inline-flex; align-items:center; gap:4px;">
              <input type="number" id="pi-fillet" class="unit-price-input" style="width:58px;" min="0" max="200" step="1" value="${cut.filletMm || 0}" title="Corner radius (mm) — rendered in 3D & Laser SVG" />
              <span class="unit-price-unit">mm</span>
            </span>
          </div>
          <div class="pi-row">
            <span>Group Tag</span>
            <input type="text" id="pi-group-name" class="unit-price-input" style="width:118px; font-weight:500;" placeholder="e.g. Shelves" value="${(panel.groupName || '').replaceAll('"', '&quot;')}" title="Group panels together for 1-click batch selection" />
          </div>
          <div class="pi-holes-box">
            <div class="pi-holes-head">
              <span>Custom Screw Holes (${(panel.customScrewHoles || []).length})</span>
            </div>
            ${
              (panel.customScrewHoles || []).length > 0
                ? `<div class="pi-holes-list">
                    ${panel.customScrewHoles
                      .map(
                        (h) => `<div class="pi-hole-item">
                          <span class="mono">(${h.u}, ${h.v}) · Ø${h.diameter}</span>
                          <button type="button" class="acc-del-mini" data-pi-del-hole="${h.id}" title="Remove hole">×</button>
                        </div>`
                      )
                      .join('')}
                  </div>`
                : ''
            }
            <div class="pi-hole-add-row">
              <input type="number" id="pi-hole-u" class="unit-price-input" style="width:44px;" min="1" step="0.5" placeholder="U" title="X/U from sheet edge (mm)" />
              <input type="number" id="pi-hole-v" class="unit-price-input" style="width:44px;" min="1" step="0.5" placeholder="V" title="Y/V from sheet edge (mm)" />
              <input type="number" id="pi-hole-d" class="unit-price-input" style="width:42px;" min="1" step="0.5" value="5.5" title="Hole diameter (mm)" />
              <button type="button" class="pi-mini-btn" data-pi-add-hole="1">+ Hole</button>
            </div>
          </div>
        </div>
        <div class="pi-zone pi-zone-danger">
          <button type="button" class="pi-btn del" data-pi-delete="1">Hide / Delete Sheet</button>
        </div>
      </div>
    `;

    resizer.ensureHandles();

    el.hidden = false;
    syncCardChrome();
    if (!isPinned && (wasHidden || el.dataset.userDragged !== '1')) {
      avoidBottomLeftOverlap(el);
    }
  }

  return { update };
}