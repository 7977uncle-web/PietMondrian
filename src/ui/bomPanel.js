// src/ui/bomPanel.js
// Interactive workshop BOM & Cut List modal:
// - Active Frame vs. All Frames rollup
// - Live tolerance, stock-bar, and per-group sheet-size controls
// - 1D visual stock-bar strips, 2D inline SVG sheet previews, and laser-ready SVG / CSV / Text exports

import {
  DEFAULT_BOM_OPTIONS,
  buildWorkshopBOM,
  exportBOMCsv,
  exportSupplierText,
} from '../core/bom.js';
import { buildSheetSVG, buildGroupLaserSVG } from '../core/cutOptimizer.js';
import { PANEL_MATERIALS } from '../core/panels.js';
import {
  CURRENCY_OPTIONS,
  getPricing,
  setCurrency,
  setRailUnitPrice,
  setSheetUnitPrice,
  formatMoney,
} from '../core/pricing.js';

const TAG_PALETTE = [
  '#1d4ed8', // cobalt
  '#e03c24', // vermilion
  '#15803d', // emerald
  '#b45309', // deep ochre
  '#4338ca', // indigo
  '#0f766e', // teal
  '#be123c', // crimson
  '#1e293b', // charcoal
  '#0369a1', // steel blue
  '#4d7c0f', // olive
];

function tagColor(tag) {
  const num = parseInt(String(tag || '').replace(/\D+/g, ''), 10);
  const idx = Number.isFinite(num) && num > 0 ? (num - 1) % TAG_PALETTE.length : 0;
  return TAG_PALETTE[idx];
}

function buildMaterialSelectOptions(selectedId) {
  const groups = [
    { key: 'unassigned', label: 'Placeholder' },
    { key: 'acrylic', label: 'Acrylic / Plastic' },
    { key: 'wood', label: 'Wood / Board' },
  ];
  return groups
    .map((g) => {
      const items = PANEL_MATERIALS.filter((m) => m.category === g.key);
      return `<optgroup label="${escapeHtml(g.label)}">${items
        .map(
          (m) =>
            `<option value="${escapeHtml(m.id)}" ${m.id === selectedId ? 'selected' : ''}>${escapeHtml(m.name)}</option>`
        )
        .join('')}</optgroup>`;
    })
    .join('');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeFilename(str) {
  return String(str || 'export')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'export';
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function mountBomPanel({ getFramesData, onSetPanelMaterial, onBulkAssignUnassigned, onClose } = {}) {
  const backdrop = document.createElement('div');
  backdrop.className = 'bom-backdrop';
  backdrop.hidden = true;
  backdrop.innerHTML = `<div class="bom-modal" role="dialog" aria-modal="true" aria-label="Workshop BOM and Cut List"></div>`;
  document.body.appendChild(backdrop);

  const modal = backdrop.querySelector('.bom-modal');

  let isOpen = false;
  let activeTab = 'extrusions'; // 'extrusions' | 'panels' | 'hardware'
  let copyTimer = null;
  let copiedFlash = false;
  let lastBom = null;

  const opts = {
    ...DEFAULT_BOM_OPTIONS,
    stockLengthsByProfile: {},
    sheetConfigByGroup: {},
  };

  // Keep pointer, wheel, dblclick, and key events inside modal from touching 3D viewport
  for (const evtName of ['pointerdown', 'mousedown', 'dblclick', 'wheel']) {
    modal.addEventListener(evtName, (e) => e.stopPropagation());
  }
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    e.stopPropagation();
  });

  backdrop.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (e.target === backdrop) close();
  });

  window.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });

  function computeCurrentBom() {
    const data = getFramesData?.() || { objects: [], activeObjectId: null };
    const allObjects = data.objects || [];
    const activeObj =
      allObjects.find((o) => o.id === data.activeObjectId) || allObjects[0];

    if (allObjects.length <= 1 && opts.scope === 'all') {
      opts.scope = 'active';
    }

    const selectedFrames =
      opts.scope === 'all' ? allObjects : activeObj ? [activeObj] : [];

    lastBom = buildWorkshopBOM(selectedFrames, opts);
    return { bom: lastBom, totalSceneFrames: allObjects.length, activeFrameName: activeObj?.name || '' };
  }

  function renderExtrusionsTab(bom) {
    const multiFrame = bom.frames.length > 1;
    const plan = bom.extrusions.cutPlan;
    const stockPresets = [1000, 1500, 2000, 3000];

    const controlsHtml = `
      <div class="bom-controls-bar">
        <div class="bom-ctrl">
          <label for="bom-stock-len">Stock Bar Length (mm)</label>
          <input type="number" id="bom-stock-len" data-opt="stockLength" min="200" max="6000" step="50" value="${opts.stockLength}" />
          <div class="bom-presets">
            ${stockPresets
              .map(
                (v) =>
                  `<button type="button" class="bom-chip ${opts.stockLength === v ? 'active' : ''}" data-preset-stock="${v}">${v}</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="bom-ctrl">
          <label for="bom-saw-kerf">Saw Kerf (mm)</label>
          <input type="number" id="bom-saw-kerf" data-opt="sawKerf" min="0" max="15" step="0.5" value="${opts.sawKerf}" />
        </div>
        <div class="bom-ctrl">
          <label for="bom-end-trim">End Trim / Side (mm)</label>
          <input type="number" id="bom-end-trim" data-opt="endTrim" min="0" max="100" step="1" value="${opts.endTrim}" />
        </div>
      </div>
    `;

    const tableRows =
      bom.extrusions.groups.length === 0
        ? `<tr><td colspan="${multiFrame ? 8 : 7}" class="bom-empty-cell">No extrusion edges in selection.</td></tr>`
        : bom.extrusions.groups
            .map(
              (g) => `
              <tr>
                <td><span class="bom-tag-pill" style="background:${tagColor(g.tag)}">${escapeHtml(g.tag)}</span></td>
                <td class="mono">${escapeHtml(g.profileLabel)}</td>
                <td class="num"><strong>${g.cutLength}</strong></td>
                <td class="num sub-cell">${g.centerlineLengths.join(' / ')}</td>
                <td class="num"><strong>${g.qty}</strong></td>
                <td class="num">${(g.totalMm / 1000).toFixed(2)} m</td>
                <td class="mono sub-cell">${escapeHtml(g.axes.join('/'))} · ${escapeHtml(g.roles.join(', '))}</td>
                ${
                  multiFrame
                    ? `<td class="note-cell">${escapeHtml(
                        g.frames.map((f) => `${f.name} (${f.qty})`).join(', ')
                      )}</td>`
                    : ''
                }
              </tr>`
            )
            .join('');

    const barGroupsHtml =
      plan.groups.length === 0
        ? `<div class="muted">No bars to optimize.</div>`
        : plan.groups
            .map((grp) => {
              const trimPct = grp.stockLength > 0 ? (grp.endTrim / grp.stockLength) * 100 : 0;
              const kerfPct = grp.stockLength > 0 ? (grp.kerf / grp.stockLength) * 100 : 0;

              const barsHtml = grp.bars
                .map((bar) => {
                  const segs = [];
                  if (bar.endTrim > 0) {
                    segs.push(
                      `<div class="bom-seg-trim" style="width:${trimPct.toFixed(3)}%" title="Front end trim: ${bar.endTrim} mm"></div>`
                    );
                  }
                  bar.cuts.forEach((c, idx) => {
                    if (idx > 0 && bar.kerf > 0) {
                      segs.push(
                        `<div class="bom-seg-kerf" style="width:${Math.max(0.18, kerfPct).toFixed(3)}%" title="Saw kerf: ${bar.kerf} mm"></div>`
                      );
                    }
                    const pct = (c.length / bar.stockLength) * 100;
                    const label = pct >= 9 ? `${c.tag} · ${c.length}` : pct >= 4.5 ? c.tag : '';
                    const tip = `${c.tag} (${grp.profileLabel}): ${c.length} mm [${c.start}–${c.end} mm]${c.frameName ? ` · ${c.frameName}` : ''}`;
                    segs.push(
                      `<div class="bom-seg-cut" style="width:${pct.toFixed(3)}%; background:${tagColor(c.tag)}" title="${escapeHtml(tip)}">${escapeHtml(label)}</div>`
                    );
                  });
                  if (bar.offcut > 0) {
                    if (bar.kerf > 0) {
                      segs.push(
                        `<div class="bom-seg-kerf" style="width:${Math.max(0.18, kerfPct).toFixed(3)}%" title="Saw kerf: ${bar.kerf} mm"></div>`
                      );
                    }
                    const offLabel = bar.offcut >= 45 ? `offcut ${bar.offcut}` : '';
                    segs.push(
                      `<div class="bom-seg-offcut" title="Usable offcut: ${bar.offcut} mm">${offLabel}</div>`
                    );
                  }
                  if (bar.endTrim > 0) {
                    segs.push(
                      `<div class="bom-seg-trim" style="width:${trimPct.toFixed(3)}%" title="Back end trim: ${bar.endTrim} mm"></div>`
                    );
                  }

                  return `
                    <div class="bom-bar-row">
                      <div class="bom-bar-label">Bar #${bar.barIndex}</div>
                      <div class="bom-bar-track">${segs.join('')}</div>
                      <div class="bom-bar-stat">${bar.yieldPct}% · off ${bar.offcut} mm</div>
                    </div>`;
                })
                .join('');

              const ovHtml =
                grp.oversized.length > 0
                  ? `<div class="bom-oversized-box">
                      <strong>Oversized cuts (${grp.oversized.length}):</strong>
                      ${grp.oversized
                        .map((o) => `${escapeHtml(o.tag)} (${o.length} mm)`)
                        .join(', ')} — increase Stock Bar Length above ${grp.usableLength} mm usable.
                    </div>`
                  : '';

              const cur = bom.cost?.currency || '$';
              const railUnit = grp.unitPricePerMeter || 0;
              const railSub = grp.subtotal || 0;
              return `
                <div class="bom-bar-group">
                  <div class="bom-bar-group-head">
                    <span class="bom-section-title">${escapeHtml(grp.profileLabel)} Profile — ${grp.barCount} Stock Bar${grp.barCount === 1 ? '' : 's'} @ ${grp.stockLength} mm</span>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                      <span class="bom-section-sub">Usable ${grp.usableLength} mm · Yield ${grp.yieldPct}% · Waste ${grp.wastePct}% (${(grp.totalWasteMm / 1000).toFixed(2)} m)</span>
                      <span class="bom-price-inline">
                        <span class="unit-price-cur">${escapeHtml(cur)}</span>
                        <input type="number" class="unit-price-input" data-rail-price-profile="${grp.profile}" min="0" step="0.5" placeholder="0.00" value="${railUnit > 0 ? railUnit : ''}" title="Rail cost per meter (${cur}/m)" />
                        <span class="unit-price-unit">/m</span>
                        ${railSub > 0 ? `<span class="bom-price-subtotal">= ${escapeHtml(formatMoney(railSub, cur))}</span>` : ''}
                      </span>
                    </div>
                  </div>
                  ${ovHtml}
                  ${barsHtml}
                </div>`;
            })
            .join('');

    return `
      ${controlsHtml}
      <div class="bom-section">
        <div class="bom-section-head">
          <span class="bom-section-title">Extrusion Cut List (Physical Cut Lengths)</span>
          <span class="bom-section-sub">${bom.summary.extrusionPieceCount} pieces · ${bom.summary.totalExtrusionMeters} m total</span>
        </div>
        <div class="bom-table-wrap">
          <table class="bom-table">
            <thead>
              <tr>
                <th>Tag</th>
                <th>Profile</th>
                <th class="num">Cut (mm)</th>
                <th class="num">Centerline (mm)</th>
                <th class="num">Qty</th>
                <th class="num">Subtotal</th>
                <th>Axes / Roles</th>
                ${multiFrame ? '<th>Frames</th>' : ''}
              </tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>
      </div>

      <div class="bom-section">
        <div class="bom-section-head">
          <span class="bom-section-title">1D Stock-Bar Cutting Plan</span>
          <span class="bom-section-sub">${plan.totalBars} bar(s) · Yield ${plan.yieldPct}% · Waste ${plan.wastePct}%</span>
        </div>
        <div class="bom-section-body">
          ${barGroupsHtml}
        </div>
      </div>
    `;
  }

  function renderPanelsTab(bom) {
    const plan = bom.panels.sheetPlan;

    const controlsHtml = `
      <div class="bom-controls-bar">
        <div class="bom-ctrl">
          <label for="bom-slot-eng">Slot Engage (+/side)</label>
          <input type="number" id="bom-slot-eng" data-opt="slotEngagement" min="0" max="20" step="0.5" value="${opts.slotEngagement}" />
        </div>
        <div class="bom-ctrl">
          <label for="bom-flush-gap">Flush Gap (−/side)</label>
          <input type="number" id="bom-flush-gap" data-opt="flushGap" min="0" max="10" step="0.5" value="${opts.flushGap}" />
        </div>
        <div class="bom-ctrl">
          <label for="bom-overlay-inset">Overlay Inset (−/side)</label>
          <input type="number" id="bom-overlay-inset" data-opt="overlayInset" min="0" max="20" step="0.5" value="${opts.overlayInset}" />
        </div>
        <div class="bom-ctrl">
          <label for="bom-sheet-kerf">Laser/Saw Kerf (mm)</label>
          <input type="number" id="bom-sheet-kerf" data-opt="sheetKerf" min="0" max="15" step="0.5" value="${opts.sheetKerf}" />
        </div>
        <div class="bom-ctrl">
          <label for="bom-sheet-margin">Sheet Margin (mm)</label>
          <input type="number" id="bom-sheet-margin" data-opt="sheetMargin" min="0" max="50" step="1" value="${opts.sheetMargin}" />
        </div>
        <label class="bom-ctrl-inline">
          <input type="checkbox" data-opt-bool="allowRotation" ${opts.allowRotation ? 'checked' : ''} />
          Allow 90° rotation
        </label>
        <button
          type="button"
          class="bom-btn ${opts.includeScrewHoles !== false ? 'primary' : ''}"
          data-action="toggle-screw-holes"
          title="Include exact corner joint screw holes (Ø5.5 / Ø6.5 mm) in 2D preview and Laser SVG export"
        >
          ⊙ Laser Screw Holes: ${opts.includeScrewHoles !== false ? 'ON' : 'OFF'} (${bom.panels.active.reduce((s, p) => s + (p.screwHoles?.length || 0), 0)})
        </button>
      </div>
    `;

    const panelRows =
      bom.panels.active.length === 0
        ? `<tr><td colspan="8" class="bom-empty-cell">No active panels in selection.</td></tr>`
        : bom.panels.active
            .map((p) => {
              const swatch = p.colorHex
                ? `<span style="display:inline-block; width:9px; height:9px; background:${escapeHtml(p.colorHex)}; border:1px solid rgba(17,17,17,0.3); flex-shrink:0;"></span>`
                : '';
              const matCell = onSetPanelMaterial
                ? `<div class="bom-mat-cell ${p.isUnassigned ? 'is-unassigned' : ''}">
                    ${swatch}
                    <select data-bom-mat-frame="${escapeHtml(p.frameId)}" data-bom-mat-panel="${escapeHtml(p.id)}" title="Panel material preset">
                      ${buildMaterialSelectOptions(p.materialId || 'unassigned')}
                    </select>
                    <input type="number" data-bom-thick-frame="${escapeHtml(p.frameId)}" data-bom-thick-panel="${escapeHtml(p.id)}" min="1" max="40" step="0.5" value="${p.thickness ?? 5}" title="Thickness (mm)" />
                    <span class="muted" style="font-size:10.5px;">mm</span>
                  </div>`
                : p.isUnassigned
                  ? `<span class="bom-badge unassigned">Unassigned${p.thickness ? ` · ${p.thickness} mm` : ''}</span>`
                  : `<span class="mono">${swatch}${escapeHtml(p.material)} · ${p.thickness} mm</span>`;
              return `
                <tr>
                  <td><span class="bom-tag-pill" style="background:${tagColor(p.tag)}">${escapeHtml(p.tag)}</span></td>
                  <td><strong>Panel ${escapeHtml(p.label)}</strong> <span class="muted">(${escapeHtml(p.kind)})</span></td>
                  <td class="sub-cell">${escapeHtml(p.frameName)}</td>
                  <td><span class="bom-badge mount-${escapeHtml(p.mount)}">${escapeHtml(p.mount)}</span></td>
                  <td>${matCell}</td>
                  <td class="num sub-cell">${p.clearU} × ${p.clearV}</td>
                  <td class="num"><strong>${p.cutU} × ${p.cutV}</strong></td>
                  <td class="note-cell">${escapeHtml(p.installStage)}</td>
                </tr>`;
            })
            .join('');

    const bulkBarHtml =
      onBulkAssignUnassigned && bom.summary.unassignedPanelCount > 0
        ? `<div class="bom-bulk-mat">
            <span>⚠ <strong>${bom.summary.unassignedPanelCount} unassigned panel(s)</strong> — assign a material preset to all at once:</span>
            <div style="display:inline-flex; align-items:center; gap:6px;">
              <select id="bom-bulk-mat-select">
                ${buildMaterialSelectOptions('ply_birch_12')}
              </select>
              <button type="button" class="bom-btn primary" data-action="bulk-assign-mat">Apply to Unassigned</button>
            </div>
          </div>`
        : '';

    const groupsHtml =
      plan.groups.length === 0
        ? `<div class="muted">No active panels to nest onto sheets.</div>`
        : plan.groups
            .map((grp, gIdx) => {
              const gKey = escapeHtml(grp.groupKey);
              const sheetCards = grp.sheets
                .map((sh) => {
                  const svgPreview = buildSheetSVG(sh, grp, {
                    mode: 'preview',
                    includeScrewHoles: opts.includeScrewHoles !== false,
                  });
                  const sheetHoleCount = sh.placements.reduce((s, pl) => s + (pl.screwHoles?.length || 0), 0);
                  return `
                    <div class="bom-sheet-card">
                      <div class="bom-sheet-card-head">
                        <div>
                          <strong>Sheet #${sh.sheetIndex}</strong>
                          <span class="mono muted" style="margin-left:6px;">${sh.placements.length} part${sh.placements.length === 1 ? '' : 's'} · ${sh.yieldPct}% yield${sheetHoleCount > 0 ? ` · ${sheetHoleCount} hole${sheetHoleCount === 1 ? '' : 's'}` : ''}</span>
                        </div>
                        <button type="button" class="bom-btn" data-dl-sheet-svg="${gIdx}:${sh.sheetIndex - 1}" title="Download true-scale ${sh.width}×${sh.height} mm laser-ready SVG${opts.includeScrewHoles !== false && sheetHoleCount > 0 ? ' (includes laser-cut screw holes)' : ''}">Laser SVG${opts.includeScrewHoles !== false && sheetHoleCount > 0 ? ' + Holes' : ''}</button>
                      </div>
                      <div class="bom-sheet-svg-wrap">${svgPreview}</div>
                    </div>`;
                })
                .join('');

              const ovHtml =
                grp.oversized.length > 0
                  ? `<div class="bom-oversized-box">
                      <strong>Oversized panels (${grp.oversized.length}):</strong>
                      ${grp.oversized
                        .map((o) => `${escapeHtml(o.tag)} (${o.cutU}×${o.cutV} mm)`)
                        .join(', ')} — enlarge this group's sheet size (usable ${Math.max(0, grp.sheetWidth - 2 * grp.margin)}×${Math.max(0, grp.sheetHeight - 2 * grp.margin)} mm).
                    </div>`
                  : '';

              return `
                <div class="bom-sheet-group ${grp.isUnassigned ? 'is-unassigned' : ''}">
                  <div class="bom-sheet-group-head">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                      <strong>${escapeHtml(grp.groupLabel)}</strong>
                      ${grp.isUnassigned ? `<span class="bom-badge unassigned">Flagged: Assign Material &amp; Thickness</span>` : ''}
                      <span class="bom-section-sub">${grp.sheetCount} sheet(s) · ${grp.panelCount} panel(s) · Yield ${grp.yieldPct}%</span>
                    </div>
                    <div class="bom-sheet-dim-inputs">
                      <span>Sheet:</span>
                      <input type="number" data-group-w="${gKey}" min="100" max="4000" step="10" value="${grp.sheetWidth}" title="Sheet width (mm)" />
                      <span>×</span>
                      <input type="number" data-group-h="${gKey}" min="100" max="4000" step="10" value="${grp.sheetHeight}" title="Sheet height (mm)" />
                      <span>mm</span>
                      <button type="button" class="bom-chip ${grp.sheetWidth === 600 && grp.sheetHeight === 900 ? 'active' : ''}" data-group-preset="${gKey}" data-pw="600" data-ph="900">600×900</button>
                      <button type="button" class="bom-chip ${grp.sheetWidth === 1220 && grp.sheetHeight === 2440 ? 'active' : ''}" data-group-preset="${gKey}" data-pw="1220" data-ph="2440">1220×2440</button>
                      <span class="bom-price-inline">
                        <span class="unit-price-cur">${escapeHtml(bom.cost?.currency || '$')}</span>
                        <input type="number" class="unit-price-input" data-sheet-price-group="${gKey}" min="0" step="0.5" placeholder="0.00" value="${grp.unitPricePerSheet > 0 ? grp.unitPricePerSheet : ''}" title="Cost per sheet (${bom.cost?.currency || '$'}/sheet)" />
                        <span class="unit-price-unit">/sht</span>
                        ${grp.subtotal > 0 ? `<span class="bom-price-subtotal">= ${escapeHtml(formatMoney(grp.subtotal, bom.cost?.currency || '$'))}</span>` : ''}
                      </span>
                      ${
                        grp.sheets.length > 0
                          ? `<button type="button" class="bom-btn primary" data-dl-group-svg="${gIdx}">Download Group SVG</button>`
                          : ''
                      }
                    </div>
                  </div>
                  ${ovHtml}
                  ${
                    grp.sheets.length > 0
                      ? `<div class="bom-sheets-grid">${sheetCards}</div>`
                      : ''
                  }
                </div>`;
            })
            .join('');

    const openSlotNote =
      bom.panels.openSlots.length > 0
        ? `<div class="muted" style="font-size:11.5px;">+ ${bom.panels.openSlots.length} open frame opening(s) without panels (excluded from sheet nesting).</div>`
        : '';

    return `
      ${controlsHtml}
      <div class="bom-section">
        <div class="bom-section-head">
          <span class="bom-section-title">Panel Cut List (Mount-Aware Dimensions)</span>
          <span class="bom-section-sub">${bom.summary.activePanelCount} active · ${bom.summary.totalPanelAreaM2} m²</span>
        </div>
        ${bulkBarHtml}
        <div class="bom-table-wrap">
          <table class="bom-table">
            <thead>
              <tr>
                <th>Tag</th>
                <th>Panel</th>
                <th>Frame</th>
                <th>Mount</th>
                <th>Material / Thick</th>
                <th class="num">Clear (mm)</th>
                <th class="num">Cut Size (mm)</th>
                <th>Stage</th>
              </tr>
            </thead>
            <tbody>${panelRows}</tbody>
          </table>
        </div>
        ${openSlotNote ? `<div class="bom-section-body" style="padding-top:8px; padding-bottom:8px;">${openSlotNote}</div>` : ''}
      </div>

      <div class="bom-section">
        <div class="bom-section-head">
          <span class="bom-section-title">2D Sheet Nesting &amp; Laser SVG Export</span>
          <span class="bom-section-sub">${plan.totalSheets} total sheet(s) · True-scale mm SVG (red 0.1mm cut / blue engrave)</span>
        </div>
        <div class="bom-section-body">
          ${groupsHtml}
        </div>
      </div>
    `;
  }

  function renderHardwareTab(bom) {
    const jt = bom.hardware.jointTotals;
    const os = jt.outerShapes;

    const controlsHtml = `
      <div class="bom-controls-bar">
        <div class="bom-ctrl">
          <label for="bom-spare-pct">Fastener Spare (%)</label>
          <input type="number" id="bom-spare-pct" data-opt="sparePct" min="0" max="50" step="5" value="${opts.sparePct}" />
        </div>
        <div class="bom-hw-note">
          Mapped 1:1 from <span class="mono">validateStructureAndJoints()</span>.<br/>
          Defaults: Inner Brace = 2 bolts + 2 T-nuts · Insertion = 2 set screws · Outer L = 4 / T = 5 / X = 8 bolts &amp; T-nuts.
        </div>
      </div>
    `;

    const cur = bom.cost?.currency || '$';
    const hwRows =
      bom.hardware.items.length === 0
        ? `<tr><td colspan="9" class="bom-empty-cell">No hardware required.</td></tr>`
        : bom.hardware.items
            .map(
              (h) => `
              <tr>
                <td><span class="bom-badge cat">${escapeHtml(h.category)}</span></td>
                <td class="mono">${escapeHtml(h.profileLabel)}</td>
                <td><strong>${escapeHtml(h.name)}</strong></td>
                <td class="sub-cell">${escapeHtml(h.spec)}</td>
                <td class="num">${h.exactQty} ${escapeHtml(h.unit)}</td>
                <td class="num"><strong class="${h.spareApplied ? 'bom-order-highlight' : ''}">${h.orderQty} ${escapeHtml(h.unit)}</strong></td>
                <td class="num sub-cell">${h.unitPrice > 0 ? escapeHtml(formatMoney(h.unitPrice, cur)) : '—'}</td>
                <td class="num"><strong>${h.lineTotal > 0 ? escapeHtml(formatMoney(h.lineTotal, cur)) : '—'}</strong></td>
                <td class="note-cell">${escapeHtml(h.note)}</td>
              </tr>`
            )
            .join('');

    return `
      ${controlsHtml}
      <div class="bom-section">
        <div class="bom-section-head">
          <span class="bom-section-title">Validated Joint Breakdown</span>
          <span class="bom-section-sub">
            ${jt.unconnectedNodes > 0 || jt.collidingNodes > 0 ? `⚠ ${jt.unconnectedNodes} unconnected · ${jt.collidingNodes} colliding` : '✓ All joints structurally validated'}
          </span>
        </div>
        <div class="bom-section-body">
          <div class="bom-joint-pills">
            <div class="bom-joint-pill">Inner Braces: <strong>${jt.inner_brace}</strong></div>
            <div class="bom-joint-pill">Hidden Insertions: <strong>${jt.insertion}</strong></div>
            <div class="bom-joint-pill">Outer Plates: <strong>${jt.outer_brace}</strong> (L: <strong>${os.corner}</strong> · T: <strong>${os.tee}</strong> · X: <strong>${os.cross}</strong>)</div>
          </div>
        </div>
      </div>

      <div class="bom-section">
        <div class="bom-section-head">
          <span class="bom-section-title">Hardware &amp; Fasteners Order List</span>
          <span class="bom-section-sub">Order column adds +${bom.hardware.sparePct}% spare to fasteners &amp; panel clips</span>
        </div>
        <div class="bom-table-wrap">
          <table class="bom-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Profile</th>
                <th>Item</th>
                <th>Specification</th>
                <th class="num">Exact</th>
                <th class="num">Order (+${bom.hardware.sparePct}%)</th>
                <th class="num">Unit</th>
                <th class="num">Subtotal</th>
                <th>Derivation</th>
              </tr>
            </thead>
            <tbody>${hwRows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function render() {
    if (!isOpen) return;
    const { bom, totalSceneFrames, activeFrameName } = computeCurrentBom();
    const s = bom.summary;
    const jt = s.jointTotals;

    const warnHtml =
      bom.warnings.length > 0
        ? bom.warnings.map((w) => `<div>⚠ ${escapeHtml(w)}</div>`).join('')
        : '';

    let tabBody = '';
    if (activeTab === 'extrusions') tabBody = renderExtrusionsTab(bom);
    else if (activeTab === 'panels') tabBody = renderPanelsTab(bom);
    else tabBody = renderHardwareTab(bom);

    const scopeDesc =
      opts.scope === 'all'
        ? `All ${bom.frames.length} frames`
        : activeFrameName || 'Active Frame';

    modal.innerHTML = `
      <div class="bom-header">
        <div class="bom-title-group">
          <span class="bom-title-badge">BOM</span>
          <span class="bom-title">Workshop Cut List</span>
          <div class="bom-scope-seg">
            <button type="button" class="bom-scope-btn ${opts.scope === 'active' ? 'active' : ''}" data-scope="active">Active Frame</button>
            <button type="button" class="bom-scope-btn ${opts.scope === 'all' ? 'active' : ''}" data-scope="all" ${totalSceneFrames <= 1 ? 'disabled title="Add another frame to enable multi-frame rollup"' : ''}>All Frames (${totalSceneFrames})</button>
          </div>
        </div>
        <div class="bom-actions">
          <select id="bom-currency-sel" class="bom-cur-select" title="Currency symbol">
            ${CURRENCY_OPTIONS.map(
              (c) => `<option value="${c}" ${(bom.cost?.currency || '$') === c ? 'selected' : ''}>${c}</option>`
            ).join('')}
          </select>
          <button type="button" class="bom-btn" data-action="export-csv">Export CSV</button>
          <button type="button" class="bom-btn ${copiedFlash ? 'success' : ''}" data-action="copy-text">${copiedFlash ? '✓ Copied Order' : 'Copy Order'}</button>
          <button type="button" class="bom-btn" data-action="export-text">Download .txt</button>
          <button type="button" class="bom-btn close-btn" data-action="close" title="Close (Esc)">×</button>
        </div>
      </div>

      <div class="bom-kpis">
        <div class="bom-kpi kpi-blue">
          <div class="bom-kpi-label">01 · Extrusion Stock</div>
          <div class="bom-kpi-val">${s.stockBarCount} bar${s.stockBarCount === 1 ? '' : 's'}</div>
          <div class="bom-kpi-sub">${s.extrusionPieceCount} cuts (${s.totalExtrusionMeters} m) · ${s.stockYieldPct}% yield</div>
        </div>
        <div class="bom-kpi kpi-yellow">
          <div class="bom-kpi-label">02 · Panel Sheets</div>
          <div class="bom-kpi-val">${s.sheetCount} sheet${s.sheetCount === 1 ? '' : 's'}</div>
          <div class="bom-kpi-sub">${s.activePanelCount} panels (${s.totalPanelAreaM2} m²)${s.unassignedPanelCount ? ` · ⚠ ${s.unassignedPanelCount} unassigned` : ''}</div>
        </div>
        <div class="bom-kpi kpi-red">
          <div class="bom-kpi-label">03 · Validated Joints</div>
          <div class="bom-kpi-val">${jt.inner_brace + (jt.inner_brace_flush || 0) + (jt.inner_brace_overlay || 0) + jt.insertion + (jt.insertion_holed || 0) + (jt.outer_slot_insertion || 0) + (jt.corner_insertion || 0) + (jt.inline_extender || 0) + jt.outer_brace + (jt.l_block || 0) + (jt.corner_block || 0)}</div>
          <div class="bom-kpi-sub">${escapeHtml(scopeDesc)}${bom.warnings.length ? ` · ⚠ ${bom.warnings.length}` : ' · ✓ OK'}</div>
        </div>
        <div class="bom-kpi bom-cost-kpi">
          <div class="bom-kpi-label">04 · Est. Total Cost</div>
          <div class="bom-kpi-val">${escapeHtml(formatMoney(bom.cost?.grandTotal || 0, bom.cost?.currency || '$'))}</div>
          <div class="bom-kpi-sub">Rails ${escapeHtml(formatMoney(bom.cost?.extrusionsTotal || 0, bom.cost?.currency || '$'))} · Sheets ${escapeHtml(formatMoney(bom.cost?.sheetsTotal || 0, bom.cost?.currency || '$'))} · HW ${escapeHtml(formatMoney(bom.cost?.hardwareTotal || 0, bom.cost?.currency || '$'))}</div>
        </div>
      </div>

      <div class="bom-warn-strip" ${bom.warnings.length ? '' : 'hidden'}>${warnHtml}</div>

      <div class="bom-tabs-bar">
        <div class="bom-tabs">
          <button type="button" class="bom-tab ${activeTab === 'extrusions' ? 'active' : ''}" data-tab="extrusions">1D Extrusions (${s.extrusionPieceCount})</button>
          <button type="button" class="bom-tab ${activeTab === 'panels' ? 'active' : ''}" data-tab="panels">2D Panels &amp; Nesting (${s.activePanelCount})</button>
          <button type="button" class="bom-tab ${activeTab === 'hardware' ? 'active' : ''}" data-tab="hardware">Hardware &amp; Fasteners (${bom.hardware.items.length})</button>
        </div>
        <span class="bom-tab-meta">Ctrl+B to toggle · Esc to close</span>
      </div>

      <div class="bom-body">${tabBody}</div>
    `;
  }

  modal.addEventListener('click', async (e) => {
    e.stopPropagation();

    const scopeBtn = e.target.closest('[data-scope]');
    if (scopeBtn && !scopeBtn.disabled) {
      opts.scope = scopeBtn.dataset.scope;
      render();
      return;
    }

    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      activeTab = tabBtn.dataset.tab;
      render();
      return;
    }

    const presetStock = e.target.closest('[data-preset-stock]');
    if (presetStock) {
      opts.stockLength = Number(presetStock.dataset.presetStock);
      render();
      return;
    }

    const groupPreset = e.target.closest('[data-group-preset]');
    if (groupPreset) {
      const gKey = groupPreset.dataset.groupPreset;
      opts.sheetConfigByGroup[gKey] = {
        width: Number(groupPreset.dataset.pw),
        height: Number(groupPreset.dataset.ph),
      };
      render();
      return;
    }

    const dlSheet = e.target.closest('[data-dl-sheet-svg]');
    if (dlSheet && lastBom) {
      const [gIdxStr, sIdxStr] = dlSheet.dataset.dlSheetSvg.split(':');
      const grp = lastBom.panels.sheetPlan.groups[Number(gIdxStr)];
      const sh = grp?.sheets[Number(sIdxStr)];
      if (grp && sh) {
        const withHoles = opts.includeScrewHoles !== false;
        const svg = buildSheetSVG(sh, grp, { mode: 'laser', includeScrewHoles: withHoles });
        const fname = `pietmondrian-${sanitizeFilename(grp.groupLabel)}-sheet-${sh.sheetIndex}-${sh.width}x${sh.height}mm${withHoles ? '-holes' : ''}.svg`;
        downloadBlob(svg, fname, 'image/svg+xml;charset=utf-8');
      }
      return;
    }

    const dlGroup = e.target.closest('[data-dl-group-svg]');
    if (dlGroup && lastBom) {
      const grp = lastBom.panels.sheetPlan.groups[Number(dlGroup.dataset.dlGroupSvg)];
      if (grp && grp.sheets.length > 0) {
        const withHoles = opts.includeScrewHoles !== false;
        const svg = buildGroupLaserSVG(grp, { includeScrewHoles: withHoles });
        const fname = `pietmondrian-${sanitizeFilename(grp.groupLabel)}-all-${grp.sheets.length}sheets${withHoles ? '-holes' : ''}.svg`;
        downloadBlob(svg, fname, 'image/svg+xml;charset=utf-8');
      }
      return;
    }

    const actionBtn = e.target.closest('[data-action]');
    if (!actionBtn) return;
    const action = actionBtn.dataset.action;

    if (action === 'close') {
      close();
    } else if (action === 'toggle-screw-holes') {
      opts.includeScrewHoles = opts.includeScrewHoles === false;
      render();
    } else if (action === 'bulk-assign-mat' && lastBom) {
      const sel = modal.querySelector('#bom-bulk-mat-select');
      const matId = sel?.value;
      if (matId && matId !== 'unassigned') {
        const frameIds = lastBom.frames.map((f) => f.id);
        onBulkAssignUnassigned?.(frameIds, matId);
        render();
      }
    } else if (action === 'export-csv' && lastBom) {
      const csv = exportBOMCsv(lastBom);
      downloadBlob(
        `\uFEFF${csv}`,
        `pietmondrian-bom-${opts.scope}.csv`,
        'text/csv;charset=utf-8'
      );
    } else if (action === 'export-text' && lastBom) {
      const txt = exportSupplierText(lastBom);
      downloadBlob(
        txt,
        `pietmondrian-order-${opts.scope}.txt`,
        'text/plain;charset=utf-8'
      );
    } else if (action === 'copy-text' && lastBom) {
      const txt = exportSupplierText(lastBom);
      try {
        await navigator.clipboard.writeText(txt);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      copiedFlash = true;
      clearTimeout(copyTimer);
      render();
      copyTimer = setTimeout(() => {
        copiedFlash = false;
        if (isOpen) render();
      }, 1800);
    }
  });

  modal.addEventListener('change', (e) => {
    e.stopPropagation();
    const t = e.target;

    if (t.id === 'bom-currency-sel') {
      setCurrency(t.value);
      render();
      return;
    }
    if (t.dataset.railPriceProfile) {
      setRailUnitPrice(Number(t.dataset.railPriceProfile), t.value);
      render();
      return;
    }
    if (t.dataset.sheetPriceGroup) {
      setSheetUnitPrice(t.dataset.sheetPriceGroup, t.value);
      render();
      return;
    }

    if (t.dataset.bomMatPanel) {
      onSetPanelMaterial?.(t.dataset.bomMatFrame, t.dataset.bomMatPanel, { materialId: t.value });
      render();
      return;
    }

    if (t.dataset.bomThickPanel) {
      const val = Number(t.value);
      if (Number.isFinite(val) && val >= 1) {
        onSetPanelMaterial?.(t.dataset.bomThickFrame, t.dataset.bomThickPanel, { thickness: val });
        render();
      }
      return;
    }

    if (t.dataset.opt) {
      const key = t.dataset.opt;
      const val = Number(t.value);
      if (Number.isFinite(val) && val >= 0) {
        opts[key] = val;
        render();
      }
      return;
    }

    if (t.dataset.optBool) {
      opts[t.dataset.optBool] = Boolean(t.checked);
      render();
      return;
    }

    if (t.dataset.groupW || t.dataset.groupH) {
      const gKey = t.dataset.groupW || t.dataset.groupH;
      const val = Number(t.value);
      if (!Number.isFinite(val) || val < 50) return;
      const cur = opts.sheetConfigByGroup[gKey] || {
        width: opts.defaultSheetWidth,
        height: opts.defaultSheetHeight,
      };
      if (t.dataset.groupW) cur.width = val;
      else cur.height = val;
      opts.sheetConfigByGroup[gKey] = cur;
      render();
    }
  });

  function open(initialTab) {
    if (initialTab) activeTab = initialTab;
    const data = getFramesData?.();
    const allObjects = Array.isArray(data?.objects) ? data.objects : [];
    if (allObjects.length > 1) {
      opts.scope = 'all';
    }
    if (!isOpen && data && lastBom === null) {
      if (Number.isFinite(data.slotDepth) && Number.isFinite(data.clearance)) {
        opts.slotEngagement = Math.max(0, data.slotDepth - data.clearance);
      }
      if (Number.isFinite(data.clearance)) {
        opts.flushGap = Math.max(0, data.clearance);
      }
    }
    isOpen = true;
    backdrop.hidden = false;
    render();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    backdrop.hidden = true;
    onClose?.();
  }

  function toggle() {
    if (isOpen) close();
    else open();
  }

  function refresh() {
    if (isOpen) render();
  }

  return {
    open,
    close,
    toggle,
    refresh,
    isOpen: () => isOpen,
  };
}
