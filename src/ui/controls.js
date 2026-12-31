// src/ui/controls.js
import { attachFloatingResizer } from './floatingResize.js';
import { domainDot } from './icons.js';
import {
  PANEL_MATERIALS,
  ACRYLIC_COLOR_PRESETS,
  normalizeHexColor,
  getAcrylicColorLabel,
} from '../core/panels.js';
import { FURNITURE_TEMPLATES } from '../core/templates.js';
import {
  JOINT_KITS,
  detectActiveKitId,
  countEnabledJointTypes,
} from '../core/jointRegistry.js';

const round1 = (n) => Math.round(n * 10) / 10;

const STANDARD_THICKNESSES = [3, 4, 5, 6, 8, 10, 12, 15, 18, 20, 25];

// Group PANEL_MATERIALS into distinct material families so Material & Thickness are chosen independently
const MATERIAL_FAMILIES = (() => {
  const byFamily = new Map();
  for (const m of PANEL_MATERIALS) {
    const baseName =
      m.id === 'unassigned'
        ? 'Unassigned'
        : m.name.replace(/\s*\(\s*\d+(?:\.\d+)?\s*mm\s*\)\s*$/i, '').trim() || m.name;
    const famKey = `${m.category}|${baseName}`;
    if (!byFamily.has(famKey)) {
      byFamily.set(famKey, {
        key: famKey,
        category: m.category,
        name: baseName,
        defaultPresetId: m.id,
        defaultThickness: m.thickness,
        defaultColorHex: normalizeHexColor(m.colorHex) || m.colorHex,
        presetsByThickness: new Map(),
      });
    }
    byFamily.get(famKey).presetsByThickness.set(m.thickness, m.id);
  }
  return [...byFamily.values()];
})();

const FAMILY_BY_KEY = new Map(MATERIAL_FAMILIES.map((f) => [f.key, f]));
const FAMILY_BY_PRESET_ID = new Map();
for (const fam of MATERIAL_FAMILIES) {
  for (const presetId of fam.presetsByThickness.values()) {
    FAMILY_BY_PRESET_ID.set(presetId, fam);
  }
}

function getFamilyForMaterialId(materialId) {
  return FAMILY_BY_PRESET_ID.get(materialId) || MATERIAL_FAMILIES[0];
}

function resolveMaterialPatchForFamily(familyKey, currentMaterialId, currentThickness) {
  const fam = FAMILY_BY_KEY.get(familyKey) || MATERIAL_FAMILIES[0];
  const wasUnassigned = !currentMaterialId || currentMaterialId === 'unassigned';
  const targetThickness =
    fam.category === 'unassigned'
      ? fam.defaultThickness
      : wasUnassigned
        ? fam.defaultThickness
        : Number.isFinite(currentThickness) && currentThickness > 0
          ? currentThickness
          : fam.defaultThickness;
  const exactPreset = fam.presetsByThickness.get(targetThickness);
  return {
    materialId: exactPreset || fam.defaultPresetId,
    thickness: targetThickness,
  };
}

function resolveMaterialPatchForThickness(currentMaterialId, newThickness) {
  const fam = getFamilyForMaterialId(currentMaterialId);
  const exactPreset = fam.presetsByThickness.get(newThickness);
  if (exactPreset) {
    return { materialId: exactPreset, thickness: newThickness };
  }
  return { thickness: newThickness };
}

function buildFamilyOptionsHtml(selectedKey, includeKeep = false) {
  const groups = [
    { key: 'unassigned', label: 'Placeholder' },
    { key: 'acrylic', label: 'Acrylic / Plastic' },
    { key: 'wood', label: 'Wood / Board' },
  ];
  const keepOpt = includeKeep ? `<option value="" ${!selectedKey ? 'selected' : ''}>— Keep Material —</option>` : '';
  return (
    keepOpt +
    groups
      .map((g) => {
        const items = MATERIAL_FAMILIES.filter((f) => f.category === g.key);
        return `<optgroup label="${g.label}">${items
          .map(
            (f) => `<option value="${f.key}" ${f.key === selectedKey ? 'selected' : ''}>${f.name}</option>`
          )
          .join('')}</optgroup>`;
      })
      .join('')
  );
}

function buildThicknessOptionsHtml(selectedThickness, includeKeep = false) {
  const vals = [...STANDARD_THICKNESSES];
  const num = Number(selectedThickness);
  if (Number.isFinite(num) && num > 0 && !vals.some((v) => Math.abs(v - num) < 0.01)) {
    vals.push(round1(num));
    vals.sort((a, b) => a - b);
  }
  const keepOpt = includeKeep ? `<option value="" ${!selectedThickness ? 'selected' : ''}>— Keep —</option>` : '';
  return (
    keepOpt +
    vals
      .map((v) => {
        const isSel = Number.isFinite(num) && Math.abs(v - num) < 0.01;
        return `<option value="${v}" ${isSel ? 'selected' : ''}>${v} mm</option>`;
      })
      .join('')
  );
}

function buildAcrylicColorPaletteHtml({
  panelId = null,
  isBatch = false,
  currentHex = '#BAE6FD',
  allowKeep = false,
  isKeep = false,
}) {
  const norm = normalizeHexColor(currentHex) || '#BAE6FD';
  const colorLabel = isKeep ? 'Keep color' : getAcrylicColorLabel(norm);
  const hexAttr = isBatch ? 'data-batch-hex' : `data-panel-hex="${panelId}"`;
  const pickAttr = isBatch ? 'data-batch-picker' : `data-panel-picker="${panelId}"`;
  return `
    <div class="acrylic-color-box ${isBatch ? 'is-batch' : ''}">
      <div class="acrylic-color-head">
        <span class="acrylic-color-lbl">Acrylic Colour</span>
        <div class="acrylic-color-inputs">
          <label class="acrylic-picker-wrap" title="Pick custom colour">
            <input type="color" class="acrylic-color-native" ${pickAttr} value="${norm}" />
            <span class="acrylic-picker-swatch" style="background:${norm}"></span>
          </label>
          <input
            type="text"
            class="acrylic-hex-input"
            ${hexAttr}
            value="${isKeep ? '' : norm}"
            placeholder="${isKeep ? 'Keep / #HEX' : '#RRGGBB'}"
            maxlength="7"
            spellcheck="false"
            aria-label="Acrylic hex colour code"
          />
          ${
            allowKeep && !isKeep
              ? `<button type="button" class="acrylic-keep-btn" data-batch-color-clear="1" title="Keep existing colour">×</button>`
              : `<span class="acrylic-color-name" title="${colorLabel}">${colorLabel}</span>`
          }
        </div>
      </div>
      <div class="acrylic-swatches">
        ${ACRYLIC_COLOR_PRESETS.map((c) => {
          const active = !isKeep && c.hex.toUpperCase() === norm;
          const isLight = ['#BAE6FD', '#E2E8F0', '#F8FAFC', '#F2C94C'].includes(c.hex.toUpperCase());
          const btnAttr = isBatch
            ? `data-batch-color="${c.hex}"`
            : `data-panel-swatch-id="${panelId}" data-panel-swatch-hex="${c.hex}"`;
          return `<button
            type="button"
            class="acrylic-swatch ${active ? 'active' : ''} ${isLight ? 'is-light' : ''}"
            ${btnAttr}
            style="background:${c.hex}"
            title="${c.name} (${c.hex})"
            aria-label="${c.name} ${c.hex}"
          ></button>`;
        }).join('')}
      </div>
    </div>
  `;
}

const PIN_SVG = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.5 2.5H10.5L10 6.5L12 8.5V10H8.75V14H7.25V10H4V8.5L6 6.5L5.5 2.5Z" fill="currentColor"/></svg>`;

function avoidBottomLeftOverlap(el) {
  const parent = el.offsetParent;
  if (!parent || el.classList.contains('is-pinned')) return;
  if (el.dataset.userDragged === '1') return;

  // Reset to clean bottom-left anchor first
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
      // Only offset if the pinned card sits in the bottom band
      if (oBottom < elH + 12 && left < oRight + 8 && left + (el.offsetWidth || 260) > oLeft - 8) {
        left = Math.round(oRight + 10);
        shifted = true;
      }
    }
    if (!shifted) break;
  }
  const maxL = Math.max(12, pRect.width - (el.offsetWidth || 260) - 12);
  el.style.left = `${Math.min(left, maxL)}px`;
}

export function mountFloatingHud(container, callbacks) {
  let isCollapsed = false;
  let isPinned = false;
  let pinnedCellId = null;
  let currentCellId = null;
  let lastArgs = null;

  container.innerHTML = `
    <div id="hud-cell-view">
      <div class="float-head" title="Drag to move · Double-click to shrink/expand">
        <div class="float-head-title">
          ${domainDot('cell')}
          <strong id="hud-cell-title">Cell A</strong>
        </div>
        <div class="float-head-ctrls">
          <button type="button" class="card-icon-btn card-pin-btn" data-hud-pin title="Pin to stay on screen">${PIN_SVG}</button>
          <button type="button" class="card-icon-btn" data-hud-collapse title="Shrink">−</button>
          <button type="button" class="card-icon-btn" data-hud-close title="Close">×</button>
        </div>
      </div>

      <div class="float-body">
        <div class="sw-dim-hero">
          <div>
            <span id="hud-cell-outer" class="sw-dim-hero-val">—</span><span class="sw-dim-hero-unit">mm</span>
          </div>
          <span class="sw-dim-hero-meta">W × D × H</span>
        </div>
        <div class="fhud-zone fhud-zone-dims">
          <div class="float-dims">
            <label>W (mm)
              <input type="number" id="hud-w" min="20" step="10" />
            </label>
            <label>D (mm)
              <input type="number" id="hud-d" min="20" step="10" />
            </label>
            <label>H (mm)
              <input type="number" id="hud-h" min="20" step="10" />
            </label>
          </div>
          <div id="hud-merge-row" class="merge-list" style="margin-top:8px;" hidden></div>
        </div>

        <div class="fhud-zone fhud-zone-split">
          <div class="float-split-head">
            <span>Split Cell</span>
            <span id="hud-split-pct" class="mono">50%</span>
          </div>
          <div class="seg-group float-split-axes" id="hud-split-axes">
            <button type="button" data-hud-axis="x">X · Wall</button>
            <button type="button" data-hud-axis="y">Y · Shelf</button>
            <button type="button" data-hud-axis="z">Z · Depth</button>
          </div>
          <input type="range" id="hud-split-ratio" min="5" max="95" step="0.5" value="50" />
          <div id="hud-split-bays" class="float-split-bays mono"></div>
          <div class="float-split-commit">
            <select id="hud-split-mount" title="Panel mount for new divider">
              <option value="flush">Flush</option>
              <option value="slot">Slot</option>
              <option value="overlay">Overlay</option>
              <option value="none">Open</option>
            </select>
            <button type="button" id="hud-btn-split" class="btn-primary">Split Cell</button>
          </div>
        </div>

        <div class="fhud-zone fhud-zone-actions">
          <div class="float-actions" style="margin-top:0;">
            <button id="hud-btn-split-toggle" class="btn-secondary">Guide: Off</button>
            <button id="hud-btn-remove" class="btn-danger">Remove</button>
          </div>
        </div>
      </div>
    </div>

    <div id="hud-error" class="error-banner" style="margin:0 10px 10px;" hidden></div>
  `;

  if (container.parentElement) {
    attachFloatingResizer(container, container.parentElement, { minW: 244, minH: 180 });
  }

  const el = {
    cellView: container.querySelector('#hud-cell-view'),
    cellTitle: container.querySelector('#hud-cell-title'),
    cellOuter: container.querySelector('#hud-cell-outer'),
    inputW: container.querySelector('#hud-w'),
    inputD: container.querySelector('#hud-d'),
    inputH: container.querySelector('#hud-h'),
    mergeRow: container.querySelector('#hud-merge-row'),
    splitAxisBtns: [...container.querySelectorAll('[data-hud-axis]')],
    splitRatio: container.querySelector('#hud-split-ratio'),
    splitPct: container.querySelector('#hud-split-pct'),
    splitBays: container.querySelector('#hud-split-bays'),
    splitMount: container.querySelector('#hud-split-mount'),
    btnSplit: container.querySelector('#hud-btn-split'),
    btnSplitToggle: container.querySelector('#hud-btn-split-toggle'),
    btnRemove: container.querySelector('#hud-btn-remove'),
    error: container.querySelector('#hud-error'),
    pinBtn: container.querySelector('[data-hud-pin]'),
    collapseBtn: container.querySelector('[data-hud-collapse]'),
    closeBtn: container.querySelector('[data-hud-close]'),
  };

  function syncCardChrome() {
    container.classList.toggle('is-collapsed', isCollapsed);
    container.classList.toggle('is-pinned', isPinned);
    if (el.collapseBtn) {
      el.collapseBtn.textContent = isCollapsed ? '+' : '−';
      el.collapseBtn.title = isCollapsed ? 'Expand' : 'Shrink';
    }
    if (el.pinBtn) {
      el.pinBtn.classList.toggle('is-active', isPinned);
      el.pinBtn.title = isPinned ? 'Pinned — click to let go' : 'Pin to stay on screen';
    }
  }

  container.addEventListener('click', (e) => {
    if (e.target.closest('[data-hud-pin]')) {
      e.stopPropagation();
      if (isPinned) {
        isPinned = false;
        pinnedCellId = null;
        delete container.dataset.userDragged;
        syncCardChrome();
        if (lastArgs) update(lastArgs);
      } else if (currentCellId) {
        isPinned = true;
        pinnedCellId = currentCellId;
        syncCardChrome();
      }
      return;
    }
    if (e.target.closest('[data-hud-collapse]')) {
      e.stopPropagation();
      isCollapsed = !isCollapsed;
      syncCardChrome();
      return;
    }
    if (e.target.closest('[data-hud-close]')) {
      e.stopPropagation();
      const wasSelected = lastArgs?.selectedCellId === currentCellId;
      isPinned = false;
      pinnedCellId = null;
      delete container.dataset.userDragged;
      syncCardChrome();
      if (wasSelected) {
        callbacks.onCloseCellHud?.();
      } else if (lastArgs) {
        update(lastArgs);
      }
    }
  });

  container.addEventListener('dblclick', (e) => {
    if (e.target.closest('.float-head') && !e.target.closest('button')) {
      e.stopPropagation();
      isCollapsed = !isCollapsed;
      syncCardChrome();
    }
  });

  const commitDim = (axis, input) => {
    const val = Number(input.value);
    if (!Number.isNaN(val) && currentCellId) callbacks.onResizeCell(axis, val, currentCellId);
  };

  el.inputW.addEventListener('change', () => commitDim('x', el.inputW));
  el.inputD.addEventListener('change', () => commitDim('z', el.inputD));
  el.inputH.addEventListener('change', () => commitDim('y', el.inputH));

  el.mergeRow.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-merge-target]');
    if (btn && currentCellId) callbacks.onMerge(btn.dataset.mergeTarget, currentCellId);
  });

  el.btnSplitToggle.addEventListener('click', () => callbacks.onToggleSplitGuide());
  el.btnRemove.addEventListener('click', () => {
    if (currentCellId) callbacks.onRemoveCell(currentCellId);
  });

  el.splitAxisBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (currentCellId) {
        callbacks.onPreviewChange?.({ axis: btn.dataset.hudAxis, showGuide: true }, currentCellId);
      }
    });
  });

  el.splitRatio?.addEventListener('input', () => {
    if (currentCellId) {
      callbacks.onPreviewChange?.(
        { ratio: Number(el.splitRatio.value) / 100, applySnap: true, showGuide: true },
        currentCellId
      );
    }
  });

  el.splitMount?.addEventListener('change', () => {
    if (currentCellId) {
      callbacks.onPreviewChange?.({ mount: el.splitMount.value }, currentCellId);
    }
  });

  el.btnSplit?.addEventListener('click', () => {
    if (currentCellId) callbacks.onSplit?.(currentCellId);
  });

  function update(args) {
    lastArgs = args;
    const {
      topology,
      selectedCellId,
      mergeNeighbors = [],
      getMergeNeighbors,
      preview,
      snapMm,
      showSplitGuide,
      error,
    } = args;

    // Resolve target cell: active selection wins; otherwise stay open if pinned
    let targetId = selectedCellId || null;
    if (isPinned) {
      if (selectedCellId) {
        pinnedCellId = selectedCellId;
      }
      targetId = pinnedCellId;
    }

    const cell = targetId ? topology?.cells?.find((c) => c.id === targetId) : null;
    if (isPinned && !cell) {
      isPinned = false;
      pinnedCellId = null;
      delete container.dataset.userDragged;
    }
    currentCellId = cell ? cell.id : null;

    const wasHidden = container.hidden || container.style.display === 'none';
    const showCard = Boolean(cell || error);
    container.hidden = !showCard;
    container.style.display = showCard ? '' : 'none';
    container.classList.remove('sheet-mode');

    if (cell) {
      el.cellView.hidden = false;

      const b = cell.bounds;
      const p = topology.profile;
      const cw = round1(b.x1 - b.x0 - p);
      const cd = round1(b.z1 - b.z0 - p);
      const ch = round1(b.y1 - b.y0 - p);
      const step = snapMm > 0 ? snapMm : 1;

      el.cellTitle.textContent = `Cell ${cell.label}`;
      el.cellOuter.textContent = `${cw}×${cd}×${ch}`;

      el.inputW.step = String(step);
      el.inputD.step = String(step);
      el.inputH.step = String(step);
      if (document.activeElement !== el.inputW) el.inputW.value = cw;
      if (document.activeElement !== el.inputD) el.inputD.value = cd;
      if (document.activeElement !== el.inputH) el.inputH.value = ch;

      el.btnRemove.disabled = topology.cells.length <= 1;
      el.btnSplitToggle.textContent = showSplitGuide ? 'Guide: On' : 'Guide: Off';
      el.btnSplitToggle.classList.toggle('btn-active-guide', showSplitGuide);

      if (preview) {
        const pct = round1(preview.ratio * 100);
        if (el.splitPct) el.splitPct.textContent = `${pct}%`;
        if (el.splitRatio) el.splitRatio.value = String(pct);
        if (el.splitMount) el.splitMount.value = preview.mount || 'flush';
        el.splitAxisBtns.forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.hudAxis === preview.axis);
        });

        const minK = `${preview.axis}0`;
        const maxK = `${preview.axis}1`;
        const span = b[maxK] - b[minK];
        const coord = b[minK] + span * preview.ratio;
        const clearA = round1(coord - b[minK] - p);
        const clearB = round1(b[maxK] - coord - p);
        const valid = clearA >= p && clearB >= p;
        if (el.splitBays) {
          el.splitBays.textContent = valid
            ? `${clearA} mm  |  ${clearB} mm`
            : `Too narrow (< ${p} mm)`;
          el.splitBays.style.color = valid ? 'var(--blue-ink)' : 'var(--red-ink)';
        }
        if (el.btnSplit) el.btnSplit.disabled = !valid;
      }

      const neighbors = getMergeNeighbors ? getMergeNeighbors(cell.id) : mergeNeighbors;
      if (neighbors.length > 0) {
        el.mergeRow.hidden = false;
        el.mergeRow.innerHTML = neighbors
          .map(
            (n) =>
              `<button type="button" class="btn-merge" data-merge-target="${n.cellId}">Merge ${n.label} (${n.direction})</button>`
          )
          .join('');
      } else {
        el.mergeRow.hidden = true;
        el.mergeRow.innerHTML = '';
      }
    } else {
      el.cellView.hidden = true;
    }

    if (error) {
      el.error.textContent = error;
      el.error.hidden = false;
    } else {
      el.error.hidden = true;
    }

    syncCardChrome();
    if (showCard && !isPinned && (wasHidden || container.dataset.userDragged !== '1')) {
      avoidBottomLeftOverlap(container);
    }
  }

  return { update };
}

export function mountSidebar(container, callbacks) {
  let activeTab = 'cabinet'; // 'cabinet' | 'cell' | 'panels' | 'rails'
  let isCollapsed = false;
  const checkedPanelIds = new Set();
  let lastRenderedPanels = [];
  let batchState = { mount: '', familyKey: '', thickness: '', colorHex: '' };
  let templateAsNewFrame = false;

  container.innerHTML = `
    <div class="sidebar-rail" title="Expand inspector panel">
      <button type="button" id="btn-expand-sidebar" class="sidebar-rail-btn" aria-label="Expand sidebar">‹</button>
      <span id="sidebar-rail-label" class="sidebar-rail-label">Inspector · 600×400×800</span>
    </div>

    <div class="sidebar-inner">
      <div class="sidebar-hero">
        <div>
          <div class="sidebar-hero-meta">Frame Envelope (mm)</div>
          <div id="dims-subtitle" class="sidebar-hero-dims">600 × 400 × 800</div>
        </div>
        <div class="sidebar-hero-right">
          <span id="dims-profile-badge" class="sidebar-profile-tag">2020</span>
          <button type="button" id="btn-collapse-sidebar" class="sidebar-collapse-btn" title="Shrink sidebar to rail">›</button>
        </div>
      </div>

      <!-- 4 Dedicated Top-Level Tabs (1 Section = 1 Tab) -->
      <div class="sidebar-tabs-4" role="tablist">
        <button type="button" class="sb-tab-4 tone-cabinet active" data-sb-tab="cabinet" role="tab">
          <span class="sb-tab-num">${domainDot('cabinet')}01</span>
          <span class="sb-tab-name">Cabinet</span>
        </button>
        <button type="button" class="sb-tab-4 tone-cell" data-sb-tab="cell" role="tab">
          <span class="sb-tab-num">${domainDot('cell')}02</span>
          <span class="sb-tab-name">Cell <span id="sb-tab-cell-cnt" class="sb-tab-cnt"></span></span>
        </button>
        <button type="button" class="sb-tab-4 tone-panel" data-sb-tab="panels" role="tab">
          <span class="sb-tab-num">${domainDot('panel')}03</span>
          <span class="sb-tab-name">Panels <span id="sb-tab-panel-cnt" class="sb-tab-cnt"></span></span>
        </button>
        <button type="button" class="sb-tab-4 tone-rail" data-sb-tab="rails" role="tab">
          <span class="sb-tab-num">${domainDot('rail')}04</span>
          <span class="sb-tab-name">Rails <span id="sb-tab-rail-cnt" class="sb-tab-cnt"></span></span>
        </button>
      </div>

      <div class="sidebar-scroll">
        <!-- TAB 01: CABINET (Black / Paper tone) -->
        <section class="sw-section tone-cabinet sidebar-pane" data-sb-pane="cabinet" data-collapsible="cabinet">
          <div class="sw-section-bar" data-section-toggle="cabinet">
            <div class="sw-section-bar-main">
              <span class="sw-section-kicker">01</span>
              <h2 class="sw-section-title">Cabinet</h2>
            </div>
            <div class="sw-section-bar-right">
              <button type="button" class="sw-section-toggle" data-section-toggle="cabinet" title="Collapse / Expand">−</button>
            </div>
          </div>

          <div class="sw-section-body">
            <div class="sw-sub">
              <div class="dim-grid">
                <label>Width (mm) <input type="number" id="dim-w" min="60" max="5000" step="10" /></label>
                <label>Depth (mm) <input type="number" id="dim-d" min="60" max="5000" step="10" /></label>
                <label>Height (mm) <input type="number" id="dim-h" min="60" max="5000" step="10" /></label>
                <label>Profile
                  <select id="dim-profile">
                    <option value="20">2020</option>
                    <option value="30">3030</option>
                    <option value="40">4040</option>
                  </select>
                </label>
              </div>
            </div>

            <div class="sw-sub sub-alt">
              <button id="btn-apply-dims" class="btn-ink">Apply Size</button>
              <div class="leg-elev-box">
                <div class="leg-elev-top">
                  <span class="leg-elev-lbl">Floor Leg Clearance</span>
                  <span id="leg-elev-badge" class="leg-elev-badge">0 mm · Flat</span>
                </div>
                <div class="leg-elev-controls">
                  <input type="number" id="leg-clearance-input" min="0" max="2000" step="10" value="0" title="0 = closed floor frame; >= profile = equal open legs (elevates/cuts legs without stretching shelves)" />
                  <button type="button" class="leg-step-btn" data-leg-step="-10" title="Shorten / cut all legs by 10 mm">−10</button>
                  <button type="button" class="leg-step-btn" data-leg-step="10" title="Elevate all legs by 10 mm">+10</button>
                  <button type="button" id="btn-apply-legs" class="leg-apply-btn">Set Legs</button>
                </div>
              </div>
              <div id="warning-banner" class="warning-banner" style="margin-top:8px;" hidden></div>
            </div>

            <div class="sw-sub tmpl-sub">
              <div class="tmpl-kit-box">
                <div class="tmpl-kit-head">
                  <span class="tmpl-kit-lbl">Project Joints</span>
                  <button type="button" id="btn-customize-joints" class="tmpl-kit-custom" title="Open Project Joints & Slot Gaskets">
                    <span id="tmpl-kit-count">9/11</span> · Customize &#9881;
                  </button>
                </div>
                <div id="tmpl-kit-bar" class="tmpl-kit-bar" role="group" aria-label="Pre-project joint kit">
                  ${JOINT_KITS.map(
                    (k) => `
                    <button type="button" class="tmpl-kit-btn" data-kit-id="${k.id}" title="${k.shortDesc}">
                      ${k.name}
                    </button>`
                  ).join('')}
                </div>
              </div>

              <div class="tmpl-head">
                <span class="tmpl-head-title">Starter Templates</span>
                <div class="tmpl-mode-seg" role="group" aria-label="Template load mode">
                  <button type="button" class="active" data-tmpl-mode="replace" title="Replace active frame">Replace</button>
                  <button type="button" data-tmpl-mode="new" title="Add alongside existing frames">+ New Frame</button>
                </div>
              </div>
              <div id="template-grid" class="tmpl-grid">
                ${FURNITURE_TEMPLATES.map(
                  (t) => `
                  <button
                    type="button"
                    class="tmpl-card accent-${t.accent}"
                    data-template-id="${t.id}"
                    title="${t.name} (${t.dims} mm · ${t.profile}${t.profile}) — ${t.summary}"
                  >
                    <div class="tmpl-card-top">
                      <span class="tmpl-card-cat">${t.category}</span>
                      <span class="tmpl-card-prof">${t.profile}${t.profile}</span>
                    </div>
                    <div class="tmpl-card-name">${t.name}</div>
                    <div class="tmpl-card-dims">${t.dims.replaceAll(' ', '')} mm</div>
                    <div class="tmpl-card-desc">${t.summary}</div>
                  </button>`
                ).join('')}
              </div>
            </div>
          </div>
        </section>

        <!-- TAB 02: SPLIT CELL (BLUE tone) -->
        <section class="sw-section tone-cell sidebar-pane" data-sb-pane="cell" data-collapsible="cell" hidden>
          <div class="sw-section-bar" data-section-toggle="cell">
            <div class="sw-section-bar-main">
              <span class="sw-section-kicker">02</span>
              <h2 id="sb-cell-title" class="sw-section-title">Split Cell</h2>
            </div>
            <div class="sw-section-bar-right">
              <span class="sw-bar-action">
                <label class="inline-toggle">
                  <input type="checkbox" id="toggle-preview" /> Guide
                </label>
              </span>
              <button type="button" class="sw-section-toggle" data-section-toggle="cell" title="Collapse / Expand">−</button>
            </div>
          </div>

          <div class="sw-section-body">
            <div class="sw-sub">
              <div class="field">
                <label for="cell-select">Selected cell</label>
                <select id="cell-select"></select>
              </div>

              <div id="sb-cell-actions" class="sb-cell-actions">
                <div id="sb-merge-row" class="sb-merge-row" hidden></div>
                <button type="button" id="sb-remove-cell" class="btn-ghost-danger sb-remove-cell-btn" title="Remove selected cell">Remove Cell</button>
              </div>

              <div id="sb-cell-sheets-wrap" class="sb-cell-sheets-wrap" hidden>
                <div class="sb-cell-sheets-head">Add / Remove Sheet on Cell Face</div>
                <div id="sb-cell-sheets-grid" class="sb-cell-sheets-grid"></div>
              </div>

              <div class="field">
                <label>Partition axis</label>
                <div class="seg-group" id="axis-group">
                  <button type="button" data-axis="x">X · Wall</button>
                  <button type="button" data-axis="y">Y · Shelf</button>
                  <button type="button" data-axis="z">Z · Depth</button>
                </div>
              </div>
            </div>

            <div class="sw-sub sub-alt">
              <div class="field">
                <div class="field-row">
                  <label for="split-ratio">Split position</label>
                  <span id="ratio-readout" class="ratio-num">50%</span>
                </div>
                <input type="range" id="split-ratio" min="5" max="95" step="0.5" value="50" />
                <div id="bay-preview" class="muted mono" style="font-size:10.5px; margin-top:4px;"></div>
              </div>

              <div class="split-opts-grid">
                <label>Snap
                  <select id="snap-select">
                    <option value="0">Free</option>
                    <option value="1">1 mm</option>
                    <option value="5">5 mm</option>
                    <option value="10" selected>10 mm</option>
                    <option value="50">50 mm</option>
                  </select>
                </label>
                <label>Panel mount
                  <select id="split-mount">
                    <option value="flush">Flush (0 mm)</option>
                    <option value="slot">Slot (+4 mm)</option>
                    <option value="overlay">Overlay</option>
                    <option value="none">Open frame</option>
                  </select>
                </label>
              </div>

              <div id="split-flush-wrap" class="field" style="margin-top:6px;">
                <label for="split-flush-method">Flush hardware</label>
                <select id="split-flush-method">
                  <option value="insertion_holed">Insertion w/ Hole (Auto-convert corners)</option>
                  <option value="arm_screwed">Support Arms (Screw Hole · 4 sides)</option>
                  <option value="arm_screwless">Support Arms (Screwless · Shelves)</option>
                </select>
              </div>

              <button id="btn-split" class="btn-primary">Split Cell</button>

              <div class="sw-action-row">
                <span class="muted">Start over with one cell</span>
                <button type="button" id="btn-reset-model" class="btn-ghost-danger">Reset frame</button>
              </div>
            </div>
          </div>
        </section>

        <!-- TAB 03: PANELS (YELLOW tone) -->
        <section class="sw-section tone-panel sidebar-pane" data-sb-pane="panels" data-collapsible="panels" hidden>
          <div class="sw-section-bar" data-section-toggle="panels">
            <div class="sw-section-bar-main">
              <span class="sw-section-kicker">03</span>
              <h2 id="bom-panels-title" class="sw-section-title">Panels</h2>
            </div>
            <div class="sw-section-bar-right">
              <button type="button" class="sw-section-toggle" data-section-toggle="panels" title="Collapse / Expand">−</button>
            </div>
          </div>

          <div class="sw-section-body">
            <div class="sw-sub">
              <div id="panel-batch-wrap" class="panel-batch-wrap" hidden>
                <div class="panel-batch-top">
                  <label class="panel-select-all">
                    <input type="checkbox" id="panel-check-all" />
                    <span id="panel-check-all-label">Select All</span>
                  </label>
                  <div class="panel-batch-top-right">
                    <button type="button" id="panel-check-clear" class="panel-clear-link" hidden>Clear</button>
                    <button type="button" id="btn-panels-collapse-all" class="panel-fold-btn" title="Collapse all sheet cards">Collapse All</button>
                    <button type="button" id="btn-panels-expand-all" class="panel-fold-btn" title="Expand all sheet cards">Expand All</button>
                  </div>
                </div>
                <div id="panel-batch-controls" class="panel-batch-controls" hidden>
                  <div class="panel-batch-grid">
                    <select id="batch-mount" title="Batch mount mode">
                      <option value="">— Keep Mount —</option>
                      <option value="flush">Flush</option>
                      <option value="slot">Slot</option>
                      <option value="overlay">Overlay</option>
                    </select>
                    <select id="batch-thickness" title="Batch thickness">
                      ${buildThicknessOptionsHtml('', true)}
                    </select>
                  </div>
                  <select id="batch-material" title="Batch material">
                    ${buildFamilyOptionsHtml('', true)}
                  </select>
                  <div id="batch-acrylic-color" hidden></div>
                  <div class="panel-group-assign-row">
                    <input type="text" id="batch-group-name" class="unit-price-input" style="flex:1; width:auto;" placeholder="Group name (e.g. Shelves)" title="Assign a shared group name to all checked sheets" />
                    <button type="button" id="btn-batch-group" class="panel-fold-btn">Group Selected</button>
                  </div>
                  <div class="panel-batch-actions">
                    <button type="button" id="btn-batch-apply" class="btn-ink">Apply to Selected</button>
                    <button type="button" id="btn-batch-delete" class="btn-danger">Delete</button>
                  </div>
                </div>
                <div id="panel-groups-bar" class="panel-groups-bar" hidden></div>
              </div>
              <div id="panel-list" class="panel-list"></div>
            </div>

            <div id="open-slots-wrap" class="sw-sub sub-alt" hidden>
              <div id="open-slots-title" class="open-slots-header">Open Frame Openings</div>
              <div id="open-slots-list" class="panel-list"></div>
            </div>
          </div>
        </section>

        <!-- TAB 04: EXTRUSIONS / RAILS (RED tone) -->
        <section class="sw-section tone-rail sidebar-pane" data-sb-pane="rails" data-collapsible="rails" hidden>
          <div class="sw-section-bar" data-section-toggle="rails">
            <div class="sw-section-bar-main">
              <span class="sw-section-kicker">04</span>
              <h2 id="bom-bars-title" class="sw-section-title">Extrusions</h2>
            </div>
            <div class="sw-section-bar-right">
              <span class="sw-bar-action">
                <button type="button" id="btn-open-bom-modal" class="btn-zone-link" title="Open full Workshop BOM &amp; Cut List (Ctrl+B)">Full BOM →</button>
              </span>
              <button type="button" class="sw-section-toggle" data-section-toggle="rails" title="Collapse / Expand">−</button>
            </div>
          </div>

          <div class="sw-section-body">
            <div class="sw-sub">
              <div class="parts-kpi-strip">
                <div class="parts-kpi-cell">
                  <div id="parts-kpi-bars" class="parts-kpi-num">0</div>
                  <div class="parts-kpi-lbl">Rail cuts</div>
                </div>
                <div class="parts-kpi-cell">
                  <div id="parts-kpi-meters" class="parts-kpi-num">0 m</div>
                  <div class="parts-kpi-lbl">Total length</div>
                </div>
              </div>
            </div>

            <div class="sw-sub sub-alt">
              <pre id="bom-extrusions" class="bom-pre"></pre>
            </div>
          </div>
        </section>
      </div>

      <!-- Collapsible Display Dock -->
      <div id="display-dock" class="display-dock">
        <div class="display-dock-head" data-display-toggle>
          <span>Display</span>
          <div class="display-dock-ctrls">
            <button type="button" id="btn-reset-cam" class="display-dock-reset">Reset View</button>
            <button type="button" id="btn-display-collapse" class="card-icon-btn" style="width:18px; height:18px; font-size:13px;" title="Collapse / Expand">−</button>
          </div>
        </div>
        <div class="display-pills">
          <label class="display-pill"><input type="checkbox" id="toggle-extrusions" checked /><span>Extrusions</span></label>
          <label class="display-pill"><input type="checkbox" id="toggle-panels" checked /><span>Panels</span></label>
          <label class="display-pill"><input type="checkbox" id="toggle-xray" /><span>X-Ray</span></label>
          <label class="display-pill"><input type="checkbox" id="toggle-labels" checked /><span>Labels</span></label>
          <label class="display-pill"><input type="checkbox" id="toggle-dims" checked /><span>3D Dims</span></label>
        </div>
      </div>
    </div>
  `;

  const el = {
    rail: container.querySelector('.sidebar-rail'),
    railLabel: container.querySelector('#sidebar-rail-label'),
    btnCollapse: container.querySelector('#btn-collapse-sidebar'),
    btnExpand: container.querySelector('#btn-expand-sidebar'),
    tabBtns: [...container.querySelectorAll('[data-sb-tab]')],
    panes: [...container.querySelectorAll('[data-sb-pane]')],
    tabCellCnt: container.querySelector('#sb-tab-cell-cnt'),
    tabPanelCnt: container.querySelector('#sb-tab-panel-cnt'),
    tabRailCnt: container.querySelector('#sb-tab-rail-cnt'),
    cellTitle: container.querySelector('#sb-cell-title'),
    displayDock: container.querySelector('#display-dock'),
    btnDisplayCollapse: container.querySelector('#btn-display-collapse'),

    subtitle: container.querySelector('#dims-subtitle'),
    profileBadge: container.querySelector('#dims-profile-badge'),
    dimW: container.querySelector('#dim-w'),
    dimD: container.querySelector('#dim-d'),
    dimH: container.querySelector('#dim-h'),
    dimProfile: container.querySelector('#dim-profile'),
    btnApplyDims: container.querySelector('#btn-apply-dims'),
    legClearanceInput: container.querySelector('#leg-clearance-input'),
    legElevBadge: container.querySelector('#leg-elev-badge'),
    btnApplyLegs: container.querySelector('#btn-apply-legs'),
    legStepBtns: [...container.querySelectorAll('[data-leg-step]')],
    warningBanner: container.querySelector('#warning-banner'),
    templateGrid: container.querySelector('#template-grid'),
    templateModeBtns: [...container.querySelectorAll('[data-tmpl-mode]')],
    tmplKitBar: container.querySelector('#tmpl-kit-bar'),
    tmplKitCount: container.querySelector('#tmpl-kit-count'),
    customizeJointsBtn: container.querySelector('#btn-customize-joints'),
    chkPreview: container.querySelector('#toggle-preview'),
    cellSelect: container.querySelector('#cell-select'),
    sbMergeRow: container.querySelector('#sb-merge-row'),
    sbRemoveCell: container.querySelector('#sb-remove-cell'),
    sbCellSheetsWrap: container.querySelector('#sb-cell-sheets-wrap'),
    sbCellSheetsGrid: container.querySelector('#sb-cell-sheets-grid'),
    axisButtons: [...container.querySelectorAll('#axis-group button')],
    ratioSlider: container.querySelector('#split-ratio'),
    ratioReadout: container.querySelector('#ratio-readout'),
    bayPreview: container.querySelector('#bay-preview'),
    snapSelect: container.querySelector('#snap-select'),
    mountSelect: container.querySelector('#split-mount'),
    splitFlushWrap: container.querySelector('#split-flush-wrap'),
    splitFlushMethod: container.querySelector('#split-flush-method'),
    btnSplit: container.querySelector('#btn-split'),
    btnResetModel: container.querySelector('#btn-reset-model'),
    chkExtrusions: container.querySelector('#toggle-extrusions'),
    chkPanels: container.querySelector('#toggle-panels'),
    chkXray: container.querySelector('#toggle-xray'),
    chkLabels: container.querySelector('#toggle-labels'),
    chkDims: container.querySelector('#toggle-dims'),
    btnResetCam: container.querySelector('#btn-reset-cam'),
    btnOpenBomModal: container.querySelector('#btn-open-bom-modal'),
    bomBarsTitle: container.querySelector('#bom-bars-title'),
    partsKpiBars: container.querySelector('#parts-kpi-bars'),
    partsKpiMeters: container.querySelector('#parts-kpi-meters'),
    bomExtrusions: container.querySelector('#bom-extrusions'),
    bomPanelsTitle: container.querySelector('#bom-panels-title'),
    panelBatchWrap: container.querySelector('#panel-batch-wrap'),
    panelCheckAll: container.querySelector('#panel-check-all'),
    panelCheckAllLabel: container.querySelector('#panel-check-all-label'),
    panelCheckClear: container.querySelector('#panel-check-clear'),
    btnPanelsCollapseAll: container.querySelector('#btn-panels-collapse-all'),
    btnPanelsExpandAll: container.querySelector('#btn-panels-expand-all'),
    panelBatchControls: container.querySelector('#panel-batch-controls'),
    panelGroupsBar: container.querySelector('#panel-groups-bar'),
    batchGroupName: container.querySelector('#batch-group-name'),
    batchGroupBtn: container.querySelector('#btn-batch-group'),
    batchMount: container.querySelector('#batch-mount'),
    batchMaterial: container.querySelector('#batch-material'),
    batchThickness: container.querySelector('#batch-thickness'),
    batchAcrylicColor: container.querySelector('#batch-acrylic-color'),
    btnBatchApply: container.querySelector('#btn-batch-apply'),
    btnBatchDelete: container.querySelector('#btn-batch-delete'),
    panelList: container.querySelector('#panel-list'),
    openSlotsWrap: container.querySelector('#open-slots-wrap'),
    openSlotsTitle: container.querySelector('#open-slots-title'),
    openSlotsList: container.querySelector('#open-slots-list'),
  };

  function setCollapsed(next) {
    isCollapsed = Boolean(next);
    container.classList.toggle('is-collapsed', isCollapsed);
    const resizer = document.querySelector('#sidebar-resizer');
    if (resizer) resizer.classList.toggle('is-hidden', isCollapsed);
  }

  function setActiveTab(tab) {
    activeTab = tab;
    el.tabBtns.forEach((btn) => {
      const isAct = btn.dataset.sbTab === activeTab;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    el.panes.forEach((pane) => {
      pane.hidden = pane.dataset.sbPane !== activeTab;
    });
  }

  el.tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => setActiveTab(btn.dataset.sbTab));
  });

  // Collapsible colour-block sections
  container.addEventListener('click', (e) => {
    const toggleTarget = e.target.closest('[data-section-toggle]');
    if (toggleTarget) {
      // Ignore clicks on interactive controls nested inside the bar (e.g. Guide checkbox or Full BOM link)
      if (e.target.closest('label, input, #btn-open-bom-modal')) return;
      const key = toggleTarget.dataset.sectionToggle;
      const sec = container.querySelector(`[data-collapsible="${key}"]`);
      if (!sec) return;
      const collapsed = sec.classList.toggle('is-collapsed');
      const btn = sec.querySelector('.sw-section-toggle');
      if (btn) btn.textContent = collapsed ? '+' : '−';
      return;
    }

    if (e.target.closest('[data-display-toggle]') && !e.target.closest('#btn-reset-cam')) {
      const collapsed = el.displayDock.classList.toggle('is-collapsed');
      if (el.btnDisplayCollapse) el.btnDisplayCollapse.textContent = collapsed ? '+' : '−';
    }
  });

  el.btnCollapse.addEventListener('click', (e) => {
    e.stopPropagation();
    setCollapsed(true);
  });

  el.rail.addEventListener('click', (e) => {
    e.stopPropagation();
    setCollapsed(false);
  });

  el.btnApplyDims.addEventListener('click', () => {
    callbacks.onApplyDims({
      width: Number(el.dimW.value),
      depth: Number(el.dimD.value),
      height: Number(el.dimH.value),
      profile: Number(el.dimProfile.value),
    });
  });

  const commitLegClearance = (val) => {
    if (Number.isFinite(val) && val >= 0) {
      callbacks.onSetLegClearance?.(val);
    }
  };
  el.btnApplyLegs?.addEventListener('click', () => {
    commitLegClearance(Number(el.legClearanceInput?.value));
  });
  el.legClearanceInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitLegClearance(Number(el.legClearanceInput.value));
    }
  });
  el.legStepBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const delta = Number(btn.dataset.legStep) || 0;
      const cur = Number(el.legClearanceInput?.value) || 0;
      const prof = Number(el.dimProfile?.value) || 20;
      let next = cur + delta;
      if (cur === 0 && delta > 0) next = Math.max(prof, delta);
      else if (next < prof) next = 0;
      commitLegClearance(next);
    });
  });

  el.templateModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      templateAsNewFrame = btn.dataset.tmplMode === 'new';
      el.templateModeBtns.forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  el.templateGrid?.addEventListener('click', (e) => {
    const card = e.target.closest('[data-template-id]');
    if (!card) return;
    callbacks.onApplyTemplate?.(card.dataset.templateId, { asNewFrame: templateAsNewFrame });
  });

  el.tmplKitBar?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-kit-id]');
    if (!btn) return;
    callbacks.onApplyJointKit?.(btn.dataset.kitId);
  });

  el.customizeJointsBtn?.addEventListener('click', () => {
    callbacks.onOpenJointDatabase?.();
  });

  el.cellSelect.addEventListener('change', () => {
    callbacks.onSelectCell(el.cellSelect.value);
  });

  el.sbMergeRow?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-sb-merge-target]');
    if (btn && el.cellSelect.value) {
      callbacks.onHoverMergeCell?.(null);
      callbacks.onMerge(btn.dataset.sbMergeTarget, el.cellSelect.value);
    }
  });
  el.sbMergeRow?.addEventListener('mouseover', (e) => {
    const btn = e.target.closest('button[data-sb-merge-target]');
    callbacks.onHoverMergeCell?.(btn ? btn.dataset.sbMergeTarget : null);
  });
  el.sbMergeRow?.addEventListener('mouseleave', () => {
    callbacks.onHoverMergeCell?.(null);
  });
  el.sbCellSheetsGrid?.addEventListener('click', (e) => {
    const addBtn = e.target.closest('[data-cell-add-opening]');
    if (addBtn) {
      callbacks.onAddCellOpening?.(addBtn.dataset.cellAddOpening);
      return;
    }
    const delBtn = e.target.closest('[data-cell-del-opening]');
    if (delBtn) {
      callbacks.onDeleteCellOpening?.(delBtn.dataset.cellDelOpening);
    }
  });

  el.batchGroupBtn?.addEventListener('click', () => {
    const ids = [...checkedPanelIds];
    if (ids.length === 0) return;
    const gName = (el.batchGroupName?.value || '').trim();
    callbacks.onGroupPanels?.(ids, gName);
  });

  el.panelGroupsBar?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-select-group-key]');
    if (!chip) return;
    const mode = chip.dataset.selectGroupMode;
    const val = chip.dataset.selectGroupKey;
    checkedPanelIds.clear();
    for (const p of lastRenderedPanels) {
      if (mode === 'named' && (p.groupName || '') === val) checkedPanelIds.add(p.id);
      else if (mode === 'type' && `${p.materialId}|${p.thickness}|${p.mount}` === val) checkedPanelIds.add(p.id);
    }
    syncBatchToolbar();
    el.panelList.querySelectorAll('[data-check-panel]').forEach((cb) => {
      const checked = checkedPanelIds.has(cb.dataset.checkPanel);
      cb.checked = checked;
      cb.closest('.panel-card')?.classList.toggle('is-checked', checked);
    });
  });

  el.sbRemoveCell?.addEventListener('click', () => {
    if (el.cellSelect.value) callbacks.onRemoveCell(el.cellSelect.value);
  });

  el.axisButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      callbacks.onPreviewChange({ axis: btn.dataset.axis, showGuide: true });
    });
  });

  el.ratioSlider.addEventListener('input', () => {
    callbacks.onPreviewChange({ ratio: Number(el.ratioSlider.value) / 100, applySnap: true, showGuide: true });
  });

  el.snapSelect.addEventListener('change', () => {
    callbacks.onSnapChange(Number(el.snapSelect.value));
  });

  el.mountSelect.addEventListener('change', () => {
    callbacks.onPreviewChange({ mount: el.mountSelect.value });
  });

  el.splitFlushMethod?.addEventListener('change', () => {
    callbacks.onPreviewChange({ flushMethod: el.splitFlushMethod.value });
  });

  el.btnSplit.addEventListener('click', () => callbacks.onSplit());
  el.btnResetModel.addEventListener('click', () => callbacks.onResetModel());

  const syncView = () =>
    callbacks.onViewChange({
      extrusions: el.chkExtrusions.checked,
      panels: el.chkPanels.checked,
      xray: el.chkXray.checked,
      preview: el.chkPreview.checked,
      labels: el.chkLabels.checked,
      dimLabels: el.chkDims.checked,
    });

  el.chkExtrusions.addEventListener('change', syncView);
  el.chkPanels.addEventListener('change', syncView);
  el.chkXray.addEventListener('change', syncView);
  el.chkPreview.addEventListener('change', syncView);
  el.chkLabels.addEventListener('change', syncView);
  el.chkDims.addEventListener('change', syncView);
  el.btnResetCam.addEventListener('click', () => callbacks.onResetCamera());
  el.btnOpenBomModal?.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onOpenBom?.();
  });

  const collapsedPanelIds = new Set();

  function syncFoldButtonsUi() {
    const total = lastRenderedPanels.length;
    if (el.btnPanelsCollapseAll) {
      el.btnPanelsCollapseAll.disabled = total === 0 || collapsedPanelIds.size >= total;
    }
    if (el.btnPanelsExpandAll) {
      el.btnPanelsExpandAll.disabled = total === 0 || collapsedPanelIds.size === 0;
    }
  }

  function applyCardFoldToDom() {
    el.panelList.querySelectorAll('.panel-card[data-select-panel]').forEach((card) => {
      const pid = card.dataset.selectPanel;
      const isFolded = collapsedPanelIds.has(pid);
      card.classList.toggle('is-collapsed', isFolded);
      const btn = card.querySelector('[data-toggle-panel-card]');
      if (btn) {
        btn.textContent = isFolded ? '+' : '−';
        btn.title = isFolded ? 'Expand sheet details' : 'Collapse sheet details';
      }
    });
    syncFoldButtonsUi();
  }

  el.btnPanelsCollapseAll?.addEventListener('click', (e) => {
    e.stopPropagation();
    for (const p of lastRenderedPanels) collapsedPanelIds.add(p.id);
    applyCardFoldToDom();
  });

  el.btnPanelsExpandAll?.addEventListener('click', (e) => {
    e.stopPropagation();
    collapsedPanelIds.clear();
    applyCardFoldToDom();
  });

  function syncBatchToolbarUi() {
    const total = lastRenderedPanels.length;
    const count = checkedPanelIds.size;

    el.panelBatchWrap.hidden = total === 0;
    syncFoldButtonsUi();
    if (total === 0) return;

    el.panelCheckAll.checked = count > 0 && count === total;
    el.panelCheckAll.indeterminate = count > 0 && count < total;
    el.panelCheckAllLabel.textContent =
      count > 0 ? `${count} / ${total} selected` : `Select All (${total})`;
    el.panelCheckClear.hidden = count === 0;
    el.panelBatchControls.hidden = count === 0;

    if (count > 0) {
      const fam = batchState.familyKey ? FAMILY_BY_KEY.get(batchState.familyKey) : null;
      const selectedHasAcrylic = lastRenderedPanels.some(
        (p) => checkedPanelIds.has(p.id) && p.category === 'acrylic'
      );
      const showAcrylicColor = Boolean(
        (fam && fam.category === 'acrylic') || (!fam && selectedHasAcrylic)
      );
      if (el.batchAcrylicColor) {
        el.batchAcrylicColor.hidden = !showAcrylicColor;
        if (showAcrylicColor) {
          const isKeep = !batchState.colorHex;
          const displayHex =
            batchState.colorHex || fam?.defaultColorHex || '#BAE6FD';
          el.batchAcrylicColor.innerHTML = buildAcrylicColorPaletteHtml({
            isBatch: true,
            currentHex: displayHex,
            allowKeep: true,
            isKeep,
          });
        } else {
          el.batchAcrylicColor.innerHTML = '';
        }
      }

      const hasChange = Boolean(
        batchState.mount ||
          batchState.familyKey ||
          batchState.thickness ||
          (showAcrylicColor && batchState.colorHex)
      );
      el.btnBatchApply.disabled = !hasChange;
      el.btnBatchApply.textContent = `Apply to ${count}`;
      el.btnBatchDelete.textContent = `Delete (${count})`;
    }
  }

  el.panelCheckAll.addEventListener('change', () => {
    if (el.panelCheckAll.checked) {
      for (const p of lastRenderedPanels) checkedPanelIds.add(p.id);
    } else {
      checkedPanelIds.clear();
    }
    el.panelList.querySelectorAll('input[data-check-panel]').forEach((cb) => {
      cb.checked = checkedPanelIds.has(cb.dataset.checkPanel);
      cb.closest('.panel-card')?.classList.toggle('is-checked', cb.checked);
    });
    syncBatchToolbarUi();
  });

  el.panelCheckClear.addEventListener('click', () => {
    checkedPanelIds.clear();
    el.panelList.querySelectorAll('input[data-check-panel]').forEach((cb) => {
      cb.checked = false;
      cb.closest('.panel-card')?.classList.remove('is-checked');
    });
    syncBatchToolbarUi();
  });

  const syncBatchSelects = () => {
    const prevFamKey = batchState.familyKey;
    batchState.mount = el.batchMount.value;
    batchState.familyKey = el.batchMaterial.value;
    batchState.thickness = el.batchThickness.value;
    if (batchState.familyKey !== prevFamKey) {
      const fam = batchState.familyKey ? FAMILY_BY_KEY.get(batchState.familyKey) : null;
      if (!fam || fam.category !== 'acrylic') {
        batchState.colorHex = '';
      } else {
        batchState.colorHex = fam.defaultColorHex || '#BAE6FD';
      }
    }
    syncBatchToolbarUi();
  };
  el.batchMount.addEventListener('change', syncBatchSelects);
  el.batchMaterial.addEventListener('change', syncBatchSelects);
  el.batchThickness.addEventListener('change', syncBatchSelects);

  el.batchAcrylicColor?.addEventListener('click', (e) => {
    const sw = e.target.closest('[data-batch-color]');
    if (sw) {
      e.stopPropagation();
      batchState.colorHex = normalizeHexColor(sw.dataset.batchColor) || '';
      syncBatchToolbarUi();
      return;
    }
    if (e.target.closest('[data-batch-color-clear]')) {
      e.stopPropagation();
      batchState.colorHex = '';
      syncBatchToolbarUi();
    }
  });

  el.batchAcrylicColor?.addEventListener('input', (e) => {
    const picker = e.target.closest('[data-batch-picker]');
    if (picker) {
      const norm = normalizeHexColor(picker.value);
      if (norm) {
        batchState.colorHex = norm;
        const hexEl = el.batchAcrylicColor.querySelector('[data-batch-hex]');
        if (hexEl && document.activeElement !== hexEl) hexEl.value = norm;
        const swEl = el.batchAcrylicColor.querySelector('.acrylic-picker-swatch');
        if (swEl) swEl.style.background = norm;
      }
    }
  });

  el.batchAcrylicColor?.addEventListener('change', (e) => {
    const picker = e.target.closest('[data-batch-picker]');
    if (picker) {
      const norm = normalizeHexColor(picker.value);
      if (norm) {
        batchState.colorHex = norm;
        syncBatchToolbarUi();
      }
      return;
    }
    const hexInput = e.target.closest('[data-batch-hex]');
    if (hexInput) {
      const val = hexInput.value.trim();
      if (!val) {
        batchState.colorHex = '';
      } else {
        const norm = normalizeHexColor(val);
        if (norm) batchState.colorHex = norm;
      }
      syncBatchToolbarUi();
    }
  });

  el.batchAcrylicColor?.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && e.target.matches('[data-batch-hex]')) {
      e.target.blur();
    }
  });

  el.btnBatchApply.addEventListener('click', () => {
    const ids = [...checkedPanelIds];
    if (ids.length === 0) return;
    const fam = batchState.familyKey ? FAMILY_BY_KEY.get(batchState.familyKey) : null;
    const thickNum = batchState.thickness ? Number(batchState.thickness) : null;
    const normColor = normalizeHexColor(batchState.colorHex);
    callbacks.onBatchUpdatePanels?.(ids, {
      mount: batchState.mount || null,
      family: fam || null,
      thickness: Number.isFinite(thickNum) && thickNum > 0 ? thickNum : null,
      colorHex: normColor || undefined,
    });
  });

  el.btnBatchDelete.addEventListener('click', () => {
    const ids = [...checkedPanelIds];
    if (ids.length === 0) return;
    checkedPanelIds.clear();
    callbacks.onBatchDeletePanels?.(ids);
  });

  el.panelList.addEventListener('change', (e) => {
    const cb = e.target.closest('input[data-check-panel]');
    if (cb) {
      e.stopPropagation();
      if (cb.checked) checkedPanelIds.add(cb.dataset.checkPanel);
      else checkedPanelIds.delete(cb.dataset.checkPanel);
      cb.closest('.panel-card')?.classList.toggle('is-checked', cb.checked);
      syncBatchToolbarUi();
      return;
    }

    const mountSel = e.target.closest('select[data-panel-id]');
    if (mountSel) {
      callbacks.onPanelMountChange(mountSel.dataset.panelId, mountSel.value);
      return;
    }

    const flushSel = e.target.closest('select[data-panel-flush]');
    if (flushSel) {
      callbacks.onPanelFlushMethodChange?.(flushSel.dataset.panelFlush, flushSel.value);
      return;
    }

    const matSel = e.target.closest('select[data-panel-mat]');
    if (matSel) {
      const pid = matSel.dataset.panelMat;
      const cur = lastRenderedPanels.find((p) => p.id === pid);
      const patch = resolveMaterialPatchForFamily(matSel.value, cur?.materialId, cur?.thickness);
      callbacks.onPanelMaterialChange?.(pid, patch);
      return;
    }

    const thickSel = e.target.closest('select[data-panel-thick]');
    if (thickSel) {
      const pid = thickSel.dataset.panelThick;
      const cur = lastRenderedPanels.find((p) => p.id === pid);
      const val = Number(thickSel.value);
      if (Number.isFinite(val) && val > 0) {
        const patch = resolveMaterialPatchForThickness(cur?.materialId, val);
        callbacks.onPanelMaterialChange?.(pid, patch);
      }
      return;
    }

    const picker = e.target.closest('input[data-panel-picker]');
    if (picker) {
      const pid = picker.dataset.panelPicker;
      const norm = normalizeHexColor(picker.value);
      if (norm) callbacks.onPanelMaterialChange?.(pid, { colorHex: norm });
      return;
    }

    const hexInput = e.target.closest('input[data-panel-hex]');
    if (hexInput) {
      const pid = hexInput.dataset.panelHex;
      const norm = normalizeHexColor(hexInput.value);
      if (norm) {
        callbacks.onPanelMaterialChange?.(pid, { colorHex: norm });
      } else {
        const cur = lastRenderedPanels.find((p) => p.id === pid);
        hexInput.value = normalizeHexColor(cur?.colorHex) || '#BAE6FD';
      }
    }
  });

  el.panelList.addEventListener('input', (e) => {
    const picker = e.target.closest('input[data-panel-picker]');
    if (!picker) return;
    const norm = normalizeHexColor(picker.value);
    if (!norm) return;
    const box = picker.closest('.acrylic-color-box');
    const sw = box?.querySelector('.acrylic-picker-swatch');
    if (sw) sw.style.background = norm;
    const hexEl = box?.querySelector('input[data-panel-hex]');
    if (hexEl && document.activeElement !== hexEl) hexEl.value = norm;
  });

  el.panelList.addEventListener('keydown', (e) => {
    if (e.target.matches('input[data-panel-hex]')) {
      e.stopPropagation();
      if (e.key === 'Enter') e.target.blur();
    }
  });

  el.panelList.addEventListener('click', (e) => {
    const foldBtn = e.target.closest('button[data-toggle-panel-card]');
    if (foldBtn) {
      e.stopPropagation();
      const pid = foldBtn.dataset.togglePanelCard;
      if (collapsedPanelIds.has(pid)) collapsedPanelIds.delete(pid);
      else collapsedPanelIds.add(pid);
      applyCardFoldToDom();
      return;
    }
    const delBtn = e.target.closest('button[data-delete-panel]');
    if (delBtn) {
      checkedPanelIds.delete(delBtn.dataset.deletePanel);
      collapsedPanelIds.delete(delBtn.dataset.deletePanel);
      callbacks.onTogglePanel(delBtn.dataset.deletePanel, false);
      return;
    }
    const mergeOvBtn = e.target.closest('button[data-sb-merge-overlay]');
    if (mergeOvBtn) {
      e.stopPropagation();
      const pid = mergeOvBtn.dataset.sbMergePanel;
      const targetId = mergeOvBtn.dataset.sbMergeOverlay;
      if (pid && targetId) callbacks.onMergeOverlay?.(pid, targetId);
      return;
    }
    const swatchBtn = e.target.closest('button[data-panel-swatch-id]');
    if (swatchBtn) {
      e.stopPropagation();
      const pid = swatchBtn.dataset.panelSwatchId;
      const norm = normalizeHexColor(swatchBtn.dataset.panelSwatchHex);
      if (pid && norm) callbacks.onPanelMaterialChange?.(pid, { colorHex: norm });
      return;
    }
    if (e.target.closest('select, input, label, .acrylic-color-box')) return;
    const card = e.target.closest('[data-select-panel]');
    if (card) callbacks.onSelectPanel(card.dataset.selectPanel);
  });

  el.openSlotsList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-add-panel]');
    if (btn) callbacks.onTogglePanel(btn.dataset.addPanel, true);
  });

  function updatePreviewReadout(topology, selectedCellId, preview, showSplitGuide) {
    const pct = round1(preview.ratio * 100);
    el.ratioReadout.textContent = `${pct}%`;
    el.ratioSlider.value = String(pct);
    el.mountSelect.value = preview.mount;
    if (el.splitFlushWrap) el.splitFlushWrap.hidden = preview.mount !== 'flush';
    if (el.splitFlushMethod && preview.flushMethod) el.splitFlushMethod.value = preview.flushMethod;
    if (typeof showSplitGuide === 'boolean') el.chkPreview.checked = showSplitGuide;

    el.axisButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.axis === preview.axis);
    });

    const cell = topology.cells.find((c) => c.id === selectedCellId);
    if (!cell) {
      el.bayPreview.textContent = '';
      return;
    }

    const b = cell.bounds;
    const p = topology.profile;
    const minK = `${preview.axis}0`;
    const maxK = `${preview.axis}1`;
    const span = b[maxK] - b[minK];
    const coord = b[minK] + span * preview.ratio;
    const clearA = round1(coord - b[minK] - p);
    const clearB = round1(b[maxK] - coord - p);
    const minClear = p;
    const valid = clearA >= minClear && clearB >= minClear;

    el.bayPreview.textContent = valid
      ? `Clear bays: ${clearA} mm  |  ${clearB} mm`
      : `Too narrow (${Math.min(clearA, clearB)} mm < ${minClear} mm min)`;
    el.bayPreview.style.color = valid ? 'var(--blue-ink)' : 'var(--red-ink)';
    el.btnSplit.disabled = !valid;
  }

  function update({
    topology,
    bom,
    selectedCellId,
    selectedPanelId,
    activeTemplateId,
    mergeNeighbors = [],
    cellOpenings = [],
    getMergeableOverlays,
    legInfo,
    preview,
    showSplitGuide,
    snapMm,
  }) {
    if (el.templateGrid) {
      el.templateGrid.querySelectorAll('[data-template-id]').forEach((card) => {
        card.classList.toggle('is-active', Boolean(activeTemplateId && card.dataset.templateId === activeTemplateId));
      });
    }

    if (el.tmplKitBar) {
      const activeKit = detectActiveKitId(topology?.enabledJointTypes);
      const jc = countEnabledJointTypes(topology?.enabledJointTypes);
      if (el.tmplKitCount) el.tmplKitCount.textContent = `${jc.enabled}/${jc.total}`;
      el.tmplKitBar.querySelectorAll('[data-kit-id]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.kitId === activeKit);
      });
    }
    const { width, depth, height } = topology.bounds;
    const dimTxt = `${round1(width)} × ${round1(depth)} × ${round1(height)}`;
    el.subtitle.textContent = dimTxt;
    if (el.railLabel) el.railLabel.textContent = `Inspector · ${dimTxt}`;
    if (el.profileBadge) el.profileBadge.textContent = `${topology.profile}${topology.profile}`;

    if (el.cellTitle) el.cellTitle.textContent = `Split Cell (${topology.cells.length})`;
    if (el.bomBarsTitle) el.bomBarsTitle.textContent = `Extrusions (${bom.totalBars})`;
    if (el.tabCellCnt) el.tabCellCnt.textContent = `${topology.cells.length}`;
    if (el.tabPanelCnt) el.tabPanelCnt.textContent = `${bom.panels.length}`;
    if (el.tabRailCnt) el.tabRailCnt.textContent = `${bom.totalBars}`;

    if (document.activeElement !== el.dimW) el.dimW.value = round1(width);
    if (document.activeElement !== el.dimD) el.dimD.value = round1(depth);
    if (document.activeElement !== el.dimH) el.dimH.value = round1(height);
    el.dimProfile.value = String(topology.profile);
    el.snapSelect.value = String(snapMm);
    el.chkPreview.checked = showSplitGuide;

    if (legInfo && el.legClearanceInput && el.legElevBadge) {
      if (document.activeElement !== el.legClearanceInput) {
        el.legClearanceInput.value = round1(legInfo.legClearanceMm);
      }
      el.legElevBadge.textContent = legInfo.hasOpenLegs
        ? `${round1(legInfo.legClearanceMm)} mm · ${legInfo.columnLegEdgeIds.length} Legs`
        : '0 mm · Flat Base';
    }

    if (topology.warnings && topology.warnings.length > 0) {
      el.warningBanner.textContent = topology.warnings.join(' ');
      el.warningBanner.hidden = false;
    } else {
      el.warningBanner.hidden = true;
    }

    el.cellSelect.innerHTML = topology.cells
      .map((c) => {
        const b = c.bounds;
        const p = topology.profile;
        const w = round1(b.x1 - b.x0 - p);
        const h = round1(b.y1 - b.y0 - p);
        const d = round1(b.z1 - b.z0 - p);
        const sel = c.id === selectedCellId ? 'selected' : '';
        return `<option value="${c.id}" ${sel}>Cell ${c.label} (${w} × ${d} × ${h} mm)</option>`;
      })
      .join('');

    if (el.sbMergeRow) {
      if (selectedCellId && mergeNeighbors.length > 0) {
        el.sbMergeRow.hidden = false;
        el.sbMergeRow.innerHTML = mergeNeighbors
          .map(
            (n) =>
              `<button type="button" class="btn-merge" data-sb-merge-target="${n.cellId}">Merge ${n.label} (${n.direction})</button>`
          )
          .join('');
      } else {
        el.sbMergeRow.hidden = true;
        el.sbMergeRow.innerHTML = '';
      }
    }
    if (el.sbRemoveCell) {
      el.sbRemoveCell.disabled = !selectedCellId || topology.cells.length <= 1;
    }

    if (el.sbCellSheetsWrap && el.sbCellSheetsGrid) {
      if (selectedCellId && cellOpenings.length > 0) {
        el.sbCellSheetsWrap.hidden = false;
        el.sbCellSheetsGrid.innerHTML = cellOpenings
          .map((op) =>
            op.hasPanel
              ? `<button type="button" class="cell-sheet-chip has-sheet" data-cell-del-opening="${op.key}" title="Remove sheet from ${op.label} (${op.clearText})">✓ ${op.label.split(' ')[0]} · ×</button>`
              : `<button type="button" class="cell-sheet-chip" data-cell-add-opening="${op.key}" title="Add sheet to ${op.label} (${op.clearText})">+ ${op.label.split(' ')[0]}${op.railCount === 3 ? ' (3R)' : ''}</button>`
          )
          .join('');
      } else {
        el.sbCellSheetsWrap.hidden = true;
        el.sbCellSheetsGrid.innerHTML = '';
      }
    }

    updatePreviewReadout(topology, selectedCellId, preview, showSplitGuide);

    if (el.partsKpiBars) el.partsKpiBars.textContent = `${bom.totalBars}`;
    if (el.partsKpiMeters) el.partsKpiMeters.textContent = `${bom.totalMeters} m`;

    el.bomExtrusions.textContent = bom.extrusions
      .map(
        (g) =>
          `${String(g.qty).padStart(2)}x  ${g.profile} @ ${String(g.cutLength).padStart(4)} mm  (${g.roles.join(', ')})`
      )
      .join('\n');

    lastRenderedPanels = bom.panels || [];
    const activeIds = new Set(lastRenderedPanels.map((p) => p.id));
    for (const id of [...checkedPanelIds]) {
      if (!activeIds.has(id)) checkedPanelIds.delete(id);
    }
    for (const id of [...collapsedPanelIds]) {
      if (!activeIds.has(id)) collapsedPanelIds.delete(id);
    }

    if (el.panelGroupsBar) {
      const namedGroups = new Map();
      const typeGroups = new Map();
      for (const p of lastRenderedPanels) {
        if (p.groupName) {
          namedGroups.set(p.groupName, (namedGroups.get(p.groupName) || 0) + 1);
        }
        const tKey = `${p.materialId}|${p.thickness}|${p.mount}`;
        const tLbl = `${getFamilyForMaterialId(p.materialId).name.split(' ')[0]} ${p.thickness || ''}mm · ${p.mount}`;
        if (!typeGroups.has(tKey)) typeGroups.set(tKey, { label: tLbl, count: 0 });
        typeGroups.get(tKey).count += 1;
      }
      const chips = [];
      for (const [gn, cnt] of namedGroups.entries()) {
        chips.push(
          `<button type="button" class="pg-chip is-named" data-select-group-mode="named" data-select-group-key="${gn.replaceAll('"', '&quot;')}" title="Select all panels in group '${gn}'">Group: ${gn} (${cnt})</button>`
        );
      }
      for (const [tk, info] of typeGroups.entries()) {
        if (info.count >= 2) {
          chips.push(
            `<button type="button" class="pg-chip" data-select-group-mode="type" data-select-group-key="${tk}" title="Select all ${info.count} panels of this type">${info.label} (${info.count})</button>`
          );
        }
      }
      el.panelGroupsBar.hidden = chips.length === 0;
      el.panelGroupsBar.innerHTML = chips.join('');
    }

    el.bomPanelsTitle.textContent = `Panels (${bom.panels.length})`;
    if (bom.panels.length === 0) {
      el.panelList.innerHTML = `<div class="muted" style="padding:10px; background:var(--surface);">No active panels.</div>`;
    } else {
      el.panelList.innerHTML = bom.panels
        .map((p) => {
          const cutTxt =
            p.cutSize ||
            (p.cutU != null && p.cutV != null
              ? `${p.cutU} × ${p.cutV} × ${p.thickness ?? ''} mm`
              : '');
          const fam = getFamilyForMaterialId(p.materialId);
          const isUnassigned = fam.category === 'unassigned';
          const isChecked = checkedPanelIds.has(p.id);
          const isFolded = collapsedPanelIds.has(p.id);
          const flushMethod = p.flushMethod || 'insertion_holed';
          const flushIssues = bom.jointSummary?.flushIssuesByPanelId?.get(p.id) || [];
          const miniSwatch =
            fam.category === 'acrylic'
              ? `<span class="panel-mini-swatch" style="background:${p.colorHex || fam.defaultColorHex || '#BAE6FD'}"></span>`
              : '';
          return `
          <div class="panel-card mount-${p.mount} ${p.id === selectedPanelId ? 'is-selected' : ''} ${isChecked ? 'is-checked' : ''} ${isFolded ? 'is-collapsed' : ''}" data-select-panel="${p.id}">
            <div class="panel-card-top">
              <div class="panel-card-left">
                <input type="checkbox" class="panel-chk" data-check-panel="${p.id}" ${isChecked ? 'checked' : ''} aria-label="Select Panel ${p.label}" />
                <strong>Panel ${p.label}</strong>
                ${p.groupName ? `<span class="panel-grp-badge">${p.groupName}</span>` : ''}
                ${miniSwatch}
              </div>
              <div class="panel-actions">
                <select data-panel-id="${p.id}" title="Mount style">
                  <option value="flush" ${p.mount === 'flush' ? 'selected' : ''}>Flush</option>
                  <option value="slot" ${p.mount === 'slot' ? 'selected' : ''}>Slot</option>
                  <option value="overlay" ${p.mount === 'overlay' ? 'selected' : ''}>Overlay</option>
                </select>
                <button type="button" class="btn-icon-fold" data-toggle-panel-card="${p.id}" title="${isFolded ? 'Expand sheet details' : 'Collapse sheet details'}">${isFolded ? '+' : '−'}</button>
                <button type="button" class="btn-icon-del" data-delete-panel="${p.id}" title="Remove panel (keep frame)">×</button>
              </div>
            </div>
            <div class="panel-card-summary mono">
              <span>${fam.name} · ${p.thickness ?? fam.defaultThickness} mm</span>
              <span>${cutTxt}</span>
            </div>
            <div class="panel-card-body">
              ${
                p.mount === 'flush'
                  ? `
              <div class="panel-flush-row">
                <span class="panel-flush-lbl">Flush</span>
                <select class="panel-flush-sel" data-panel-flush="${p.id}" title="Flush installation method">
                  <option value="insertion_holed" ${flushMethod === 'insertion_holed' ? 'selected' : ''}>Insertion w/ Hole</option>
                  <option value="arm_screwed" ${flushMethod === 'arm_screwed' ? 'selected' : ''}>Arms (Screw Hole · ${(p.flushArms || []).length})</option>
                  <option value="arm_screwless" ${flushMethod === 'arm_screwless' ? 'selected' : ''}>Arms (Screwless · ${(p.flushArms || []).length})</option>
                </select>
              </div>`
                  : ''
              }
              ${
                flushIssues.length > 0
                  ? `<div class="panel-flush-warn">${flushIssues.map((i) => i.detail).join(' ')}</div>`
                  : ''
              }
              <div class="panel-mat-row">
                <select class="panel-mat-sel ${isUnassigned ? 'is-unassigned' : ''}" data-panel-mat="${p.id}" title="Material">
                  ${buildFamilyOptionsHtml(fam.key, false)}
                </select>
                <select class="panel-thick-sel" data-panel-thick="${p.id}" title="Thickness (mm)">
                  ${buildThicknessOptionsHtml(p.thickness ?? fam.defaultThickness, false)}
                </select>
              </div>
              ${
                fam.category === 'acrylic'
                  ? buildAcrylicColorPaletteHtml({
                      panelId: p.id,
                      currentHex: p.colorHex || fam.defaultColorHex || '#BAE6FD',
                    })
                  : ''
              }
              <div class="mono panel-meta">
                <span>${cutTxt}</span>
              </div>
              ${
                p.mount === 'overlay' && getMergeableOverlays
                  ? (() => {
                      const ovNeighbors = getMergeableOverlays(p.id) || [];
                      if (ovNeighbors.length === 0) return '';
                      return `<div class="panel-ov-merge-row">${ovNeighbors
                        .map(
                          (m) =>
                            `<button type="button" class="btn-merge panel-ov-merge-btn" data-sb-merge-panel="${p.id}" data-sb-merge-overlay="${m.panelId}">Merge Overlay with Panel ${m.label}</button>`
                        )
                        .join('')}</div>`;
                    })()
                  : ''
              }
            </div>
          </div>`;
        })
        .join('');
    }
    syncBatchToolbarUi();

    if (bom.openSlots.length > 0) {
      el.openSlotsWrap.hidden = false;
      el.openSlotsTitle.textContent = `Open Frame Openings (${bom.openSlots.length})`;
      el.openSlotsList.innerHTML = bom.openSlots
        .map((p) => {
          const clearTxt =
            typeof p.clearOpening === 'string'
              ? p.clearOpening
              : p.clearU != null && p.clearV != null
                ? `${p.clearU} × ${p.clearV} mm`
                : '';
          return `
          <div class="panel-card open-slot">
            <div class="panel-card-top">
              <span class="muted"><strong>Panel ${p.label}</strong></span>
              <button type="button" class="btn-icon-add" data-add-panel="${p.id}">+ Add</button>
            </div>
            <div class="mono panel-meta"><span>Open · ${clearTxt}</span></div>
          </div>`;
        })
        .join('');
    } else {
      el.openSlotsWrap.hidden = true;
      el.openSlotsList.innerHTML = '';
    }
  }

  return { update, updatePreviewReadout };
}
