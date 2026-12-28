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

const TAG_PALETTE = [
  '#0284c7', // sky
  '#059669', // emerald
  '#7c3aed', // violet
  '#d97706', // amber
  '#db2777', // pink
  '#0891b2', // cyan
  '#65a30d', // lime
  '#ea580c', // orange
  '#4f46e5', // indigo
  '#0d9488', // teal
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

let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .bom-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1200;
      background: rgba(2, 6, 23, 0.78);
      backdrop-filter: blur(5px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .bom-backdrop[hidden] { display: none; }

    .bom-modal {
      width: min(1180px, 96vw);
      height: min(880px, 92vh);
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 12px;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.72);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      color: #e2e8f0;
      font-size: 12.5px;
    }

    .bom-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 16px;
      background: #111b2e;
      border-bottom: 1px solid #263042;
      flex-wrap: wrap;
    }
    .bom-title-group {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .bom-title {
      font-size: 15px;
      font-weight: 700;
      color: #f8fafc;
      letter-spacing: -0.01em;
    }
    .bom-scope-seg {
      display: inline-flex;
      background: #0b1120;
      border: 1px solid #334155;
      border-radius: 7px;
      padding: 2px;
      gap: 2px;
    }
    .bom-scope-btn {
      padding: 4px 10px;
      border-radius: 5px;
      border: none;
      background: transparent;
      color: #94a3b8;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .bom-scope-btn:hover { color: #f8fafc; }
    .bom-scope-btn.active { background: #0284c7; color: #ffffff; }

    .bom-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .bom-btn {
      padding: 5px 10px;
      border-radius: 6px;
      border: 1px solid #334155;
      background: #1e293b;
      color: #e2e8f0;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .bom-btn:hover:not(:disabled) { background: #293548; color: #fff; border-color: #475569; }
    .bom-btn.primary { background: #0284c7; border-color: #38bdf8; color: #fff; }
    .bom-btn.primary:hover { background: #0369a1; }
    .bom-btn.success { background: #059669; border-color: #34d399; color: #fff; }
    .bom-btn.close-btn {
      width: 28px;
      height: 28px;
      padding: 0;
      font-size: 16px;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .bom-kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      padding: 10px 16px;
      background: #0d1424;
      border-bottom: 1px solid #1e293b;
    }
    .bom-kpi {
      background: #161f33;
      border: 1px solid #263042;
      border-radius: 8px;
      padding: 8px 10px;
    }
    .bom-kpi-label {
      font-size: 10.5px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #94a3b8;
      margin-bottom: 3px;
    }
    .bom-kpi-val {
      font-size: 15px;
      font-weight: 700;
      color: #f8fafc;
      font-family: ui-monospace, Consolas, monospace;
    }
    .bom-kpi-sub {
      font-size: 11px;
      color: #94a3b8;
      margin-top: 2px;
    }

    .bom-warn-strip {
      padding: 8px 16px;
      background: rgba(120, 53, 15, 0.35);
      border-bottom: 1px solid rgba(245, 158, 11, 0.45);
      color: #fde68a;
      font-size: 11.5px;
      display: flex;
      flex-direction: column;
      gap: 3px;
      max-height: 92px;
      overflow-y: auto;
    }
    .bom-warn-strip[hidden] { display: none; }

    .bom-tabs-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 0 16px;
      background: #111b2e;
      border-bottom: 1px solid #263042;
    }
    .bom-tabs {
      display: flex;
      gap: 4px;
    }
    .bom-tab {
      padding: 9px 14px;
      border: none;
      border-bottom: 2px solid transparent;
      border-radius: 0;
      background: transparent;
      color: #94a3b8;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .bom-tab:hover { color: #f8fafc; }
    .bom-tab.active {
      color: #38bdf8;
      border-bottom-color: #38bdf8;
    }
    .bom-tab-meta {
      font-size: 11px;
      color: #64748b;
      font-family: ui-monospace, Consolas, monospace;
    }

    .bom-body {
      flex: 1;
      overflow-y: auto;
      padding: 14px 16px 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .bom-controls-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: 10px 14px;
      padding: 10px 12px;
      background: #161f33;
      border: 1px solid #263042;
      border-radius: 8px;
    }
    .bom-ctrl {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 11px;
      color: #94a3b8;
    }
    .bom-ctrl input[type="number"] {
      width: 86px;
      padding: 4px 6px;
      font-size: 12px;
      font-family: ui-monospace, Consolas, monospace;
      background: #0b1120;
      border: 1px solid #334155;
      border-radius: 5px;
      color: #f8fafc;
    }
    .bom-ctrl-inline {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: #cbd5e1;
      padding-bottom: 4px;
      cursor: pointer;
    }
    .bom-presets {
      display: inline-flex;
      gap: 4px;
      margin-top: 2px;
    }
    .bom-chip {
      padding: 2px 6px;
      font-size: 10.5px;
      border-radius: 4px;
      border: 1px solid #334155;
      background: #0f172a;
      color: #94a3b8;
      cursor: pointer;
      font-family: ui-monospace, Consolas, monospace;
    }
    .bom-chip:hover { color: #fff; border-color: #38bdf8; }
    .bom-chip.active { background: rgba(2, 132, 199, 0.3); border-color: #38bdf8; color: #e0f2fe; }

    .bom-section {
      background: #141c2e;
      border: 1px solid #263042;
      border-radius: 9px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .bom-section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .bom-section-title {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #cbd5e1;
    }
    .bom-section-sub {
      font-size: 11.5px;
      color: #94a3b8;
      font-family: ui-monospace, Consolas, monospace;
    }

    .bom-table-wrap {
      overflow-x: auto;
    }
    .bom-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .bom-table th {
      text-align: left;
      padding: 6px 8px;
      font-size: 10.5px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #94a3b8;
      border-bottom: 1px solid #263042;
      white-space: nowrap;
    }
    .bom-table td {
      padding: 6px 8px;
      border-bottom: 1px solid #1e293b;
      color: #e2e8f0;
      vertical-align: middle;
    }
    .bom-table tr:last-child td { border-bottom: none; }
    .bom-table tr:hover td { background: rgba(30, 41, 59, 0.45); }
    .bom-table td.num, .bom-table th.num {
      text-align: right;
      font-family: ui-monospace, Consolas, monospace;
    }
    .bom-mat-cell {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-wrap: nowrap;
    }
    .bom-mat-cell select {
      width: 150px;
      padding: 3px 5px;
      font-size: 11px;
      background: #0b1120;
      border: 1px solid #334155;
      border-radius: 4px;
      color: #f8fafc;
    }
    .bom-mat-cell.is-unassigned select {
      border-color: rgba(245, 158, 11, 0.7);
      color: #fde68a;
    }
    .bom-mat-cell input[type="number"] {
      width: 52px;
      padding: 3px 5px;
      font-size: 11px;
      font-family: ui-monospace, Consolas, monospace;
      background: #0b1120;
      border: 1px solid #334155;
      border-radius: 4px;
      color: #f8fafc;
    }
    .bom-bulk-mat {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 7px 10px;
      border-radius: 7px;
      background: rgba(120, 53, 15, 0.28);
      border: 1px solid rgba(245, 158, 11, 0.5);
      font-size: 11.5px;
      color: #fde68a;
    }
    .bom-bulk-mat select {
      width: auto;
      padding: 4px 6px;
      font-size: 11.5px;
      background: #0b1120;
      border: 1px solid #475569;
      border-radius: 5px;
      color: #f8fafc;
    }

    .bom-tag-pill {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 11px;
      font-weight: 700;
      color: #ffffff;
      min-width: 28px;
      text-align: center;
    }
    .bom-badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 4px;
      font-size: 10.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .bom-badge.mount-slot { background: rgba(6, 182, 212, 0.22); color: #67e8f9; border: 1px solid rgba(6, 182, 212, 0.45); }
    .bom-badge.mount-flush { background: rgba(16, 185, 129, 0.22); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.45); }
    .bom-badge.mount-overlay { background: rgba(168, 85, 247, 0.22); color: #d8b4fe; border: 1px solid rgba(168, 85, 247, 0.45); }
    .bom-badge.unassigned { background: rgba(245, 158, 11, 0.22); color: #fde68a; border: 1px solid rgba(245, 158, 11, 0.55); }
    .bom-badge.danger { background: rgba(239, 68, 68, 0.24); color: #fecaca; border: 1px solid rgba(239, 68, 68, 0.55); }
    .bom-badge.cat { background: #1e293b; color: #94a3b8; border: 1px solid #334155; }

    /* 1D Stock Bar Strips */
    .bom-bar-group {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .bom-bar-row {
      display: grid;
      grid-template-columns: 74px 1fr 142px;
      align-items: center;
      gap: 10px;
    }
    .bom-bar-label {
      font-family: ui-monospace, Consolas, monospace;
      font-size: 11px;
      color: #cbd5e1;
      font-weight: 600;
    }
    .bom-bar-track {
      position: relative;
      height: 28px;
      background: #0b1120;
      border: 1px solid #334155;
      border-radius: 5px;
      display: flex;
      overflow: hidden;
    }
    .bom-seg-trim {
      height: 100%;
      background: repeating-linear-gradient(
        -45deg,
        #1e293b,
        #1e293b 3px,
        #334155 3px,
        #334155 6px
      );
      flex-shrink: 0;
    }
    .bom-seg-cut {
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #ffffff;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 10.5px;
      font-weight: 700;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      padding: 0 3px;
      border-right: 1px solid rgba(15, 23, 42, 0.55);
      box-sizing: border-box;
      flex-shrink: 0;
    }
    .bom-seg-kerf {
      height: 100%;
      background: #020617;
      flex-shrink: 0;
    }
    .bom-seg-offcut {
      height: 100%;
      flex: 1;
      min-width: 0;
      background: rgba(148, 163, 184, 0.08);
      display: flex;
      align-items: center;
      justify-content: center;
      color: #64748b;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 10px;
      overflow: hidden;
      white-space: nowrap;
    }
    .bom-bar-stat {
      font-family: ui-monospace, Consolas, monospace;
      font-size: 11px;
      color: #94a3b8;
      text-align: right;
    }

    /* 2D Sheet Nesting Cards */
    .bom-sheet-group {
      background: #0f172a;
      border: 1px solid #263042;
      border-radius: 8px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .bom-sheet-group.is-unassigned {
      border-color: rgba(245, 158, 11, 0.55);
    }
    .bom-sheet-group-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .bom-sheet-dim-inputs {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      color: #cbd5e1;
      flex-wrap: wrap;
    }
    .bom-sheet-dim-inputs input {
      width: 72px;
      padding: 3px 6px;
      font-size: 11.5px;
      font-family: ui-monospace, Consolas, monospace;
      background: #0b1120;
      border: 1px solid #334155;
      border-radius: 5px;
      color: #f8fafc;
    }
    .bom-sheets-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
      gap: 12px;
    }
    .bom-sheet-card {
      background: #161f33;
      border: 1px solid #263042;
      border-radius: 8px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .bom-sheet-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11.5px;
    }
    .bom-sheet-svg-wrap {
      width: 100%;
      max-height: 290px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #090e1a;
      border-radius: 6px;
      padding: 6px;
    }
    .bom-sheet-svg {
      max-width: 100%;
      max-height: 274px;
      width: auto;
      height: auto;
      display: block;
    }

    .bom-oversized-box {
      padding: 8px 10px;
      border-radius: 6px;
      background: rgba(127, 29, 29, 0.35);
      border: 1px solid rgba(239, 68, 68, 0.55);
      color: #fecaca;
      font-size: 11.5px;
    }

    .bom-joint-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .bom-joint-pill {
      padding: 6px 10px;
      border-radius: 7px;
      background: #0b1120;
      border: 1px solid #263042;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 11.5px;
      color: #cbd5e1;
    }
    .bom-joint-pill strong { color: #f8fafc; }

    @media (max-width: 760px) {
      .bom-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .bom-bar-row { grid-template-columns: 60px 1fr; }
      .bom-bar-stat { grid-column: 1 / -1; text-align: left; }
    }
  `;
  document.head.appendChild(style);
}

/**
 * Mount the workshop BOM modal.
 * @param {{
 *   getFramesData: () => {
 *     activeObjectId: string,
 *     objects: Array<{ id: string, name: string, topology: object, validation?: object }>,
 *     slotDepth?: number,
 *     clearance?: number,
 *   },
 *   onClose?: () => void,
 * }} config
 */
export function mountBomPanel({ getFramesData, onSetPanelMaterial, onBulkAssignUnassigned, onClose } = {}) {
  injectStyles();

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
        ? `<tr><td colspan="${multiFrame ? 8 : 7}" style="color:#64748b; text-align:center; padding:14px;">No extrusion edges in selection.</td></tr>`
        : bom.extrusions.groups
            .map(
              (g) => `
              <tr>
                <td><span class="bom-tag-pill" style="background:${tagColor(g.tag)}">${escapeHtml(g.tag)}</span></td>
                <td class="mono">${escapeHtml(g.profileLabel)}</td>
                <td class="num"><strong>${g.cutLength}</strong></td>
                <td class="num" style="color:#94a3b8;">${g.centerlineLengths.join(' / ')}</td>
                <td class="num"><strong>${g.qty}</strong></td>
                <td class="num">${(g.totalMm / 1000).toFixed(2)} m</td>
                <td class="mono" style="color:#94a3b8;">${escapeHtml(g.axes.join('/'))} · ${escapeHtml(g.roles.join(', '))}</td>
                ${
                  multiFrame
                    ? `<td style="color:#94a3b8; font-size:11px;">${escapeHtml(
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

              return `
                <div class="bom-bar-group">
                  <div class="bom-section-head">
                    <span class="bom-section-title">${escapeHtml(grp.profileLabel)} Profile — ${grp.barCount} Stock Bar${grp.barCount === 1 ? '' : 's'} @ ${grp.stockLength} mm</span>
                    <span class="bom-section-sub">Usable ${grp.usableLength} mm · Yield ${grp.yieldPct}% · Waste ${grp.wastePct}% (${(grp.totalWasteMm / 1000).toFixed(2)} m)</span>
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
        ${barGroupsHtml}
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
      </div>
    `;

    const panelRows =
      bom.panels.active.length === 0
        ? `<tr><td colspan="8" style="color:#64748b; text-align:center; padding:14px;">No active panels in selection.</td></tr>`
        : bom.panels.active
            .map((p) => {
              const swatch = p.colorHex
                ? `<span style="display:inline-block; width:9px; height:9px; border-radius:2px; background:${escapeHtml(p.colorHex)}; border:1px solid rgba(255,255,255,0.35); flex-shrink:0;"></span>`
                : '';
              const matCell = onSetPanelMaterial
                ? `<div class="bom-mat-cell ${p.isUnassigned ? 'is-unassigned' : ''}">
                    ${swatch}
                    <select data-bom-mat-frame="${escapeHtml(p.frameId)}" data-bom-mat-panel="${escapeHtml(p.id)}" title="Panel material preset">
                      ${buildMaterialSelectOptions(p.materialId || 'unassigned')}
                    </select>
                    <input type="number" data-bom-thick-frame="${escapeHtml(p.frameId)}" data-bom-thick-panel="${escapeHtml(p.id)}" min="1" max="40" step="0.5" value="${p.thickness ?? 5}" title="Thickness (mm)" />
                    <span style="color:#64748b; font-size:10.5px;">mm</span>
                  </div>`
                : p.isUnassigned
                  ? `<span class="bom-badge unassigned">Unassigned${p.thickness ? ` · ${p.thickness} mm` : ''}</span>`
                  : `<span class="mono">${swatch}${escapeHtml(p.material)} · ${p.thickness} mm</span>`;
              return `
                <tr>
                  <td><span class="bom-tag-pill" style="background:${tagColor(p.tag)}">${escapeHtml(p.tag)}</span></td>
                  <td><strong>Panel ${escapeHtml(p.label)}</strong> <span style="color:#64748b; font-size:11px;">(${escapeHtml(p.kind)})</span></td>
                  <td style="color:#94a3b8;">${escapeHtml(p.frameName)}</td>
                  <td><span class="bom-badge mount-${escapeHtml(p.mount)}">${escapeHtml(p.mount)}</span></td>
                  <td>${matCell}</td>
                  <td class="num" style="color:#94a3b8;">${p.clearU} × ${p.clearV}</td>
                  <td class="num"><strong>${p.cutU} × ${p.cutV}</strong></td>
                  <td style="color:#94a3b8; font-size:11px;">${escapeHtml(p.installStage)}</td>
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
                  const svgPreview = buildSheetSVG(sh, grp, { mode: 'preview' });
                  return `
                    <div class="bom-sheet-card">
                      <div class="bom-sheet-card-head">
                        <div>
                          <strong>Sheet #${sh.sheetIndex}</strong>
                          <span class="mono" style="color:#94a3b8; margin-left:6px;">${sh.placements.length} part${sh.placements.length === 1 ? '' : 's'} · ${sh.yieldPct}% yield</span>
                        </div>
                        <button type="button" class="bom-btn" data-dl-sheet-svg="${gIdx}:${sh.sheetIndex - 1}" title="Download true-scale ${sh.width}×${sh.height} mm laser-ready SVG">Laser SVG</button>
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
        ${openSlotNote}
      </div>

      <div class="bom-section">
        <div class="bom-section-head">
          <span class="bom-section-title">2D Sheet Nesting &amp; Laser SVG Export</span>
          <span class="bom-section-sub">${plan.totalSheets} total sheet(s) · True-scale mm SVG (red 0.1mm cut / blue engrave)</span>
        </div>
        ${groupsHtml}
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
        <div style="font-size:11.5px; color:#94a3b8; line-height:1.45; padding-bottom:2px;">
          Mapped 1:1 from <span class="mono" style="color:#cbd5e1;">validateStructureAndJoints()</span>.<br/>
          Defaults: Inner Brace = 2 bolts + 2 T-nuts · Insertion = 2 set screws · Outer L = 4 / T = 5 / X = 8 bolts &amp; T-nuts.
        </div>
      </div>
    `;

    const hwRows =
      bom.hardware.items.length === 0
        ? `<tr><td colspan="7" style="color:#64748b; text-align:center; padding:14px;">No hardware required.</td></tr>`
        : bom.hardware.items
            .map(
              (h) => `
              <tr>
                <td><span class="bom-badge cat">${escapeHtml(h.category)}</span></td>
                <td class="mono">${escapeHtml(h.profileLabel)}</td>
                <td><strong>${escapeHtml(h.name)}</strong></td>
                <td style="color:#94a3b8;">${escapeHtml(h.spec)}</td>
                <td class="num">${h.exactQty} ${escapeHtml(h.unit)}</td>
                <td class="num"><strong style="color:${h.spareApplied ? '#38bdf8' : '#f8fafc'};">${h.orderQty} ${escapeHtml(h.unit)}</strong></td>
                <td style="color:#94a3b8; font-size:11px;">${escapeHtml(h.note)}</td>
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
        <div class="bom-joint-pills">
          <div class="bom-joint-pill">Inner Braces: <strong>${jt.inner_brace}</strong></div>
          <div class="bom-joint-pill">Hidden Insertions: <strong>${jt.insertion}</strong></div>
          <div class="bom-joint-pill">Outer Plates: <strong>${jt.outer_brace}</strong> (L: <strong>${os.corner}</strong> · T: <strong>${os.tee}</strong> · X: <strong>${os.cross}</strong>)</div>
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
          <span class="bom-title">Workshop BOM &amp; Cut List</span>
          <div class="bom-scope-seg">
            <button type="button" class="bom-scope-btn ${opts.scope === 'active' ? 'active' : ''}" data-scope="active">Active Frame</button>
            <button type="button" class="bom-scope-btn ${opts.scope === 'all' ? 'active' : ''}" data-scope="all" ${totalSceneFrames <= 1 ? 'disabled title="Add another frame to enable multi-frame rollup"' : ''}>All Frames (${totalSceneFrames})</button>
          </div>
        </div>
        <div class="bom-actions">
          <button type="button" class="bom-btn" data-action="export-csv">Export CSV</button>
          <button type="button" class="bom-btn ${copiedFlash ? 'success' : ''}" data-action="copy-text">${copiedFlash ? '✓ Copied Order' : 'Copy Order Text'}</button>
          <button type="button" class="bom-btn" data-action="export-text">Download .txt</button>
          <button type="button" class="bom-btn close-btn" data-action="close" title="Close (Esc)">×</button>
        </div>
      </div>

      <div class="bom-kpis">
        <div class="bom-kpi">
          <div class="bom-kpi-label">1D Extrusion Stock</div>
          <div class="bom-kpi-val">${s.stockBarCount} bar${s.stockBarCount === 1 ? '' : 's'}</div>
          <div class="bom-kpi-sub">${s.extrusionPieceCount} cuts (${s.totalExtrusionMeters} m) · ${s.stockYieldPct}% yield</div>
        </div>
        <div class="bom-kpi">
          <div class="bom-kpi-label">2D Panel Sheets</div>
          <div class="bom-kpi-val">${s.sheetCount} sheet${s.sheetCount === 1 ? '' : 's'}</div>
          <div class="bom-kpi-sub">${s.activePanelCount} panels (${s.totalPanelAreaM2} m²)${s.unassignedPanelCount ? ` · ⚠ ${s.unassignedPanelCount} unassigned` : ''}</div>
        </div>
        <div class="bom-kpi">
          <div class="bom-kpi-label">Validated Joints</div>
          <div class="bom-kpi-val">${jt.inner_brace + jt.insertion + jt.outer_brace} joints</div>
          <div class="bom-kpi-sub">${jt.inner_brace} inner · ${jt.insertion} insert · ${jt.outer_brace} outer</div>
        </div>
        <div class="bom-kpi">
          <div class="bom-kpi-label">Scope &amp; Status</div>
          <div class="bom-kpi-val" style="font-size:13px;">${escapeHtml(scopeDesc)}</div>
          <div class="bom-kpi-sub">${bom.warnings.length ? `⚠ ${bom.warnings.length} warning(s)` : '✓ Ready for shop'}</div>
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
        const svg = buildSheetSVG(sh, grp, { mode: 'laser' });
        const fname = `pietmondrian-${sanitizeFilename(grp.groupLabel)}-sheet-${sh.sheetIndex}-${sh.width}x${sh.height}mm.svg`;
        downloadBlob(svg, fname, 'image/svg+xml;charset=utf-8');
      }
      return;
    }

    const dlGroup = e.target.closest('[data-dl-group-svg]');
    if (dlGroup && lastBom) {
      const grp = lastBom.panels.sheetPlan.groups[Number(dlGroup.dataset.dlGroupSvg)];
      if (grp && grp.sheets.length > 0) {
        const svg = buildGroupLaserSVG(grp);
        const fname = `pietmondrian-${sanitizeFilename(grp.groupLabel)}-all-${grp.sheets.length}sheets.svg`;
        downloadBlob(svg, fname, 'image/svg+xml;charset=utf-8');
      }
      return;
    }

    const actionBtn = e.target.closest('[data-action]');
    if (!actionBtn) return;
    const action = actionBtn.dataset.action;

    if (action === 'close') {
      close();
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
