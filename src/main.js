// src/main.js
import './style.css';
import {
  createBoxTopology,
  cloneTopology,
  splitCell,
  mergeCells,
  removeCell,
  resizeCabinet,
  resizeCell,
  moveCellFace,
  getMergeableNeighbors,
  snapSplitRatio,
  setPanelMount,
  setPanelFlushMethod,
  moveFlushArm,
  deleteFlushArm,
  addFlushArm,
  setFlushArmScrewed,
  setPanelEnabled,
  setPanelMaterial,
  mergeOverlayPanels,
  generateBOM,
  getNodeConnectedEdges,
  deleteRail,
  getRestorableRails,
  restoreRail,
  addCustomRail,
  addCell,
  getCollinearRailRun,
  trimRail,
  addNodeOnRail,
  moveRails,
  extrudeRailToPanel,
  extrudePanelToCell,
  getMergeableOverlayPanels,
  canPanelUseOverlay,
  findFramedOpeningsForRails,
  findFramedOpeningsForNode,
  findFramedOpeningsForCell,
  addOpeningPanel,
  deleteOpeningPanel,
  setPanelGeometry,
  setPanelGroup,
  getNodeRailPriority,
  setNodeRailPriority,
  getRailCapStatus,
  setRailsCapOthers,
  getGlobalAxisPriority,
  setGlobalAxisPriority,
  setProjectEnabledJointTypes,
  resyncTopologyEdges,
  getStockBarLength,
  setStockBarLength,
  getFloorLegInfo,
  setFloorLegClearance,
} from './core/topology.js';
import {
  getNodeConnectionPairs,
  setJointConnectionType,
  setNodePairConnectionType,
  getCellFaceJointSummaries,
  setCellFaceConnectionType,
  validateStructureAndJoints,
  getEnabledJointTypes,
  getKitEnabledMap,
  countEnabledJointTypes,
  isBlockJoint,
  JOINT_CATALOG,
  JOINT_KITS,
} from './core/joints.js';
import { needsEdgeResyncForJoint } from './core/jointRegistry.js';
import { mountViewport3D } from './render/viewport3d.js';
import { mountSidebar, mountFloatingHud } from './ui/controls.js';
import { mountContextMenu } from './ui/contextMenu.js';
import { mountEditor2D } from './ui/editor2d.js';
import {
  validatePanelsAndBraces,
  getPanelSlotBlockers,
  calculatePanelCut,
  resolveOverlayLayouts,
  getMaxSlotThickness,
} from './core/panels.js';
import { mountPanelInspector } from './ui/panelInspector.js';
import { mountRailInspector, mountRailLengthPrompt } from './ui/railInspector.js';
import { mountBomPanel } from './ui/bomPanel.js';
import { mountAdvancedSettings } from './ui/advancedSettings.js';
import { mountJointSelectionWindow } from './ui/jointSelectionWindow.js';
import { mountAccessoriesWindow } from './ui/accessoriesPanel.js';
import {
  setNodeAccessory,
  applyAccessoryToAllFloorLegs,
  listInstalledAccessories,
  addRailAccessory,
  removeRailAccessory,
  clearAllRailAccessories,
  listInstalledRailAccessories,
  getAccessoryDef,
} from './core/accessories.js';
import { getPricing, setPricing } from './core/pricing.js';
import { installCustomSelects } from './ui/customSelect.js';
import { installWheelNumberInputs } from './ui/wheelNumberInput.js';
import {
  FURNITURE_TEMPLATES,
  getFurnitureTemplate,
  createTemplateTopology,
} from './core/templates.js';

installCustomSelects();
installWheelNumberInputs();
import { mountDragDeltaHud } from './ui/dragDeltaHud.js';

const app = document.querySelector('#app') || document.body;
app.innerHTML = `
  <div class="app-shell">
    <header class="top-bar">
      <div class="brand-cell">
        <div class="brand-mark" aria-hidden="true">
          <span class="bm-red"></span>
          <span class="bm-blue"></span>
          <span class="bm-yellow"></span>
        </div>
        <span class="brand-title">PietMondrian</span>
      </div>
      <div id="view-tabs" class="view-tabs">
        <button type="button" class="view-tab active" data-view="3d">3D Studio</button>
        <button type="button" class="view-tab" data-view="2d">2D Builder</button>
        <button type="button" class="view-tab studio-tab" data-view="studio">Studio Render</button>
      </div>
      <div id="object-bar" class="object-bar"></div>
      <button type="button" id="btn-open-bom" class="top-bom-btn" title="Open Workshop BOM &amp; Cut List (Ctrl+B)">
        <span>BOM &amp; Cut List</span>
        <span class="top-bom-kbd">Ctrl+B</span>
      </button>
    </header>

    <div class="workspace-grid">
      <div class="studio-column">
        <div class="viewport-wrap">
          <div id="viewport"></div>
          <div id="editor2d-layer" class="editor2d-layer" hidden></div>
          <div id="floating-warn-banner" class="floating-warn-banner" hidden>
            <div class="floating-warn-stripe" aria-hidden="true"></div>
            <div class="floating-warn-row">
              <span class="floating-warn-tag"><span>Clash</span></span>
              <div id="floating-warn-text" class="floating-warn-text"></div>
              <button id="floating-warn-fix" type="button" class="floating-warn-fix" hidden>Auto-Fix Nodes</button>
            </div>
          </div>
          <div id="floating-hud" class="floating-hud"></div>
          <div id="studio-dock" class="studio-dock" hidden>
            <div class="studio-dock-grp">
              <span class="studio-dock-lbl">Aluminum</span>
              <div class="studio-seg">
                <button type="button" class="active" data-studio-finish="silver">Silver</button>
                <button type="button" data-studio-finish="black">Matte Black</button>
              </div>
            </div>
            <div class="studio-dock-grp">
              <span class="studio-dock-lbl">Backdrop</span>
              <div class="studio-seg">
                <button type="button" class="active" data-studio-bg="paper">Paper</button>
                <button type="button" data-studio-bg="white">White</button>
                <button type="button" data-studio-bg="charcoal">Charcoal</button>
              </div>
            </div>
            <div class="studio-dock-grp">
              <span class="studio-dock-lbl">Light</span>
              <input id="studio-exposure" class="studio-exp-slider" type="range" min="0.7" max="1.5" step="0.02" value="1.08" />
              <span id="studio-exposure-val" class="studio-exp-val">1.08</span>
            </div>
            <label class="studio-chk">
              <input type="checkbox" id="studio-braces" checked />
              <span>Braces</span>
            </label>
            <span class="studio-dock-sep"></span>
            <div class="studio-dock-grp">
              <button type="button" class="studio-export-btn primary" data-studio-export="png2">PNG 2×</button>
              <button type="button" class="studio-export-btn" data-studio-export="png4">PNG 4×</button>
              <button type="button" class="studio-export-btn" data-studio-export="glb">Export .GLB</button>
              <button type="button" class="studio-export-btn" data-studio-reset="1">Reset View</button>
            </div>
          </div>
        </div>
        <footer class="status-bar">
          <div id="pick-pill" class="status-cell status-msg">Right-click rail/node: Add/Delete Sheets &amp; Braces · Right-click cell: Merge &amp; Face Connections</div>
          <div id="obj-coords" class="status-cell status-coords">X 0 · Y 0 · Z 0</div>
          <div class="status-cell status-hint">Click: Select · Move: Drag X/Y/Z · Snap: Align Nodes · Dbl-Click: Clear</div>
          <button type="button" id="btn-advanced-settings" class="status-cell status-adv-btn" aria-expanded="false" aria-controls="advanced-settings-panel" title="Advanced Settings">
            <span class="status-adv-gear" aria-hidden="true">&#9881;</span><span>Advanced</span>
          </button>
        </footer>
      </div>
      <div id="sidebar-resizer" class="sidebar-resizer" title="Drag to resize · Double-click to reset width"></div>
      <aside id="sidebar" class="sidebar"></aside>
    </div>
  </div>
`;

const pickPill = document.querySelector('#pick-pill');
const objCoordsEl = document.querySelector('#obj-coords');
const objectBar = document.querySelector('#object-bar');
const topBomBtn = document.querySelector('#btn-open-bom');
const studioColumnEl = document.querySelector('.studio-column');
const advSettingsBtn = document.querySelector('#btn-advanced-settings');
const editor2dLayer = document.querySelector('#editor2d-layer');
const viewportWrapEl = document.querySelector('.viewport-wrap');
const viewTabBtns = document.querySelectorAll('#view-tabs [data-view]');
const studioDock = document.querySelector('#studio-dock');
const studioExposureInput = document.querySelector('#studio-exposure');
const studioExposureVal = document.querySelector('#studio-exposure-val');
const studioBracesChk = document.querySelector('#studio-braces');
const floatingWarnBanner = document.querySelector('#floating-warn-banner');
const floatingWarnText = document.querySelector('#floating-warn-text');
const floatingWarnFixBtn = document.querySelector('#floating-warn-fix');
const sidebarEl = document.querySelector('#sidebar');
const sidebarResizer = document.querySelector('#sidebar-resizer');

// Drag-resize handle for sidebar (260px – 520px)
if (sidebarResizer && sidebarEl) {
  let resizing = false;
  sidebarResizer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || sidebarEl.classList.contains('is-collapsed')) return;
    e.preventDefault();
    resizing = true;
    sidebarResizer.classList.add('is-dragging');
    document.body.style.cursor = 'col-resize';
  });
  window.addEventListener('pointermove', (e) => {
    if (!resizing) return;
    const nextW = Math.max(260, Math.min(520, window.innerWidth - e.clientX));
    sidebarEl.style.width = `${nextW}px`;
  });
  window.addEventListener('pointerup', () => {
    if (!resizing) return;
    resizing = false;
    sidebarResizer.classList.remove('is-dragging');
    document.body.style.cursor = '';
  });
  sidebarResizer.addEventListener('dblclick', () => {
    sidebarEl.style.width = '';
  });
}

function makeHudMovable(el) {
  if (!el) return;
  let drag = null;
  el.title = 'Drag empty area to move';

  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    if (e.target.closest('button, input, select, option, label, a')) return;
    const parent = el.offsetParent || document.body;
    const pRect = parent.getBoundingClientRect();
    const rect = el.getBoundingClientRect();

    e.preventDefault();
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.left = `${rect.left - pRect.left}px`;
    el.style.top = `${rect.top - pRect.top}px`;
    el.dataset.userDragged = '1';
    el.style.cursor = 'grabbing';

    drag = { offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top, parent };
  });
  el.addEventListener('dblclick', (e) => e.stopPropagation());
  el.addEventListener('keydown', (e) => e.stopPropagation());

  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const pRect = drag.parent.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const maxL = Math.max(pad, pRect.width - rect.width - pad);
    const maxT = Math.max(pad, pRect.height - rect.height - pad);
    const left = Math.max(pad, Math.min(maxL, e.clientX - pRect.left - drag.offsetX));
    const top = Math.max(pad, Math.min(maxT, e.clientY - pRect.top - drag.offsetY));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  });

  window.addEventListener('pointerup', () => {
    if (!drag) return;
    drag = null;
    el.style.cursor = '';
  });
}

function createStarterTopology() {
  return createTemplateTopology('mondrian_studio');
}

const initialObj = {
  id: 'obj_1',
  name: 'Frame 1',
  templateId: 'mondrian_studio',
  offset: { x: 0, y: 0, z: 0 },
  topology: createStarterTopology(),
};

const state = {
  selectedRailIds: [],
  objects: [initialObj],
  nextObjNum: 2,
  activeObjectId: initialObj.id,
  moveMode: false,
  snapModeActive: false,
  renderMode: 'cad', // 'cad' | 'studio'
  history: [],
  selectedCellId: 'c0_R_T',
  selectedPanelId: null,
  selectedArm: null, // { panelId, armId }
  showSplitGuide: false,
  preview: { axis: 'y', ratio: 0.5, mount: 'flush', flushMethod: 'insertion_holed' },
  snapMm: 10,
  slotDepth: 5,
  clearance: 1,
  defaultMaterialId: 'unassigned',
  error: '',
  bom: null,
  validation: null,
};

let dragSession = null;
let moveSession = null;
let railDragSession = null;
let armDragSession = null;
let quickMoveCtx = null; // Post-drag / click-arrow pinned numeric move session
let clipboard = null; // { kind: 'rails', specs: [...] } | { kind: 'object', name, topology }
let railLengthBuffer = '';
let isAddingRail = false;

function round1(n) {
  return Math.round(n * 10) / 10;
}

function parseTypedDelta(rawText, defaultSign = 1) {
  const s = String(rawText ?? '').trim();
  if (!s || s === '+' || s === '-' || s === '.' || s === '+.' || s === '-.') return null;
  const val = Number(s);
  if (!Number.isFinite(val)) return null;
  if (s.startsWith('+') || s.startsWith('-')) return round1(val);
  return round1(Math.abs(val) * (defaultSign < 0 ? -1 : 1));
}

function formatCellClearDim(topology, cellId, axis) {
  const cell = topology?.cells?.find((c) => c.id === cellId);
  if (!cell) return '';
  const letter = axis === 'x' ? 'W' : axis === 'y' ? 'H' : 'D';
  const clear = round1(cell.bounds[`${axis}1`] - cell.bounds[`${axis}0`] - topology.profile);
  return `${letter} ${clear} mm`;
}

function clearQuickMove() {
  quickMoveCtx = null;
  dragDeltaHud?.hide();
}

function getActiveObject() {
  return state.objects.find((o) => o.id === state.activeObjectId) || state.objects[0];
}

function getOtherObjects() {
  const active = getActiveObject();
  return state.objects.filter((o) => o.id !== active.id);
}

function getActiveTopology() {
  return getActiveObject().topology;
}

function getSelectedCell() {
  return getActiveTopology()?.cells.find((c) => c.id === state.selectedCellId) || null;
}

function applySnappedRatio(rawRatio) {
  const cell = getSelectedCell();
  if (!cell) return rawRatio;
  return snapSplitRatio(cell, state.preview.axis, rawRatio, getActiveTopology().profile, state.snapMm);
}

function updatePickPill(text) {
  pickPill.textContent = text;
}

function snapshotScene() {
  return {
    objects: state.objects.map((o) => ({
      id: o.id,
      name: o.name,
      templateId: o.templateId || null,
      offset: { ...o.offset },
      topology: cloneTopology(o.topology),
    })),
    nextObjNum: state.nextObjNum,
    activeObjectId: state.activeObjectId,
    selectedCellId: state.selectedCellId,
    selectedPanelId: state.selectedPanelId,
  };
}

function pushHistory(snapshot) {
  state.history.push(snapshot);
  if (state.history.length > 40) state.history.shift();
}

function runEdit(mutator) {
  clearQuickMove();
  const active = getActiveObject();
  const draft = cloneTopology(active.topology);
  try {
    const meta = mutator(draft) || {};
    pushHistory(snapshotScene());

    active.topology = draft;
    active.templateId = null;
    if ('selectedCellId' in meta) state.selectedCellId = meta.selectedCellId;
    if ('selectedPanelId' in meta) state.selectedPanelId = meta.selectedPanelId;
    state.error = '';
    syncAll();
    return true;
  } catch (err) {
    state.error = err.message;
    syncUIOnly();
    return false;
  }
}

function setSplitGuideVisible(visible) {
  state.showSplitGuide = Boolean(visible);
  viewport.setVisibility({ preview: state.showSplitGuide });
}

function selectActiveObject(objectId) {
  const target = state.objects.find((o) => o.id === objectId);
  if (!target || target.id === state.activeObjectId) return;
  clearQuickMove();
  contextMenu.close();
  viewport.cancelAddCellDraw(true);
  viewport.cancelAddRailDraw(true);
  viewport.cancelNodeSnap(true);
  state.snapModeActive = false;
  state.activeObjectId = target.id;
  state.selectedCellId = target.topology.cells[0]?.id || null;
  state.selectedPanelId = null;
  state.error = '';
  syncAll();
  updatePickPill(`Active object: ${target.name}${state.moveMode ? ' — drag X/Y/Z arrows to move' : ''}`);
}

function deleteSceneObject(objectId) {
  if (state.objects.length <= 1) return;
  const idx = state.objects.findIndex((o) => o.id === objectId);
  if (idx === -1) return;
  const removed = state.objects[idx];
  pushHistory(snapshotScene());
  state.objects.splice(idx, 1);
  if (state.activeObjectId === objectId) {
    state.activeObjectId = state.objects[Math.max(0, idx - 1)].id;
    state.selectedCellId = getActiveTopology().cells[0]?.id || null;
    state.selectedPanelId = null;
  }
  if (state.objects.length <= 1 && state.snapModeActive) {
    viewport.cancelNodeSnap(true);
    state.snapModeActive = false;
  }
  syncAll();
  updatePickPill(`Deleted ${removed.name} (Undo available)`);
}

let isTemplateMenuOpen = false;
const templateQuickMenu = document.createElement('div');
templateQuickMenu.id = 'template-quick-menu';
templateQuickMenu.className = 'tmpl-popover';
templateQuickMenu.hidden = true;
document.body.appendChild(templateQuickMenu);

function closeTemplateMenu() {
  if (!isTemplateMenuOpen) return;
  isTemplateMenuOpen = false;
  templateQuickMenu.hidden = true;
  const trig = objectBar?.querySelector('#btn-open-templates');
  if (trig) trig.classList.remove('active');
}

function openTemplateMenu(anchorBtn) {
  const active = getActiveObject();
  isTemplateMenuOpen = true;
  templateQuickMenu.innerHTML = `
    <div class="tmpl-pop-head">
      <span>Starter Templates</span>
      <span class="tmpl-pop-sub">Click to replace · <strong>+</strong> adds frame</span>
    </div>
    <div class="tmpl-pop-list">
      ${FURNITURE_TEMPLATES.map((t) => {
        const isAct = active?.templateId === t.id;
        return `
          <div class="tmpl-pop-item accent-${t.accent} ${isAct ? 'is-active' : ''}">
            <button type="button" class="tmpl-pop-main" data-pop-tmpl="${t.id}">
              <div class="tmpl-pop-row1">
                <span class="tmpl-pop-name">${t.name}</span>
                <span class="tmpl-pop-dims">${t.dims.replaceAll(' ', '')} · ${t.profile}${t.profile}</span>
              </div>
              <div class="tmpl-pop-desc">${t.summary}</div>
            </button>
            <button type="button" class="tmpl-pop-add" data-pop-tmpl-new="${t.id}" title="Add ${t.name} as a new frame in scene">+</button>
          </div>`;
      }).join('')}
    </div>
  `;
  templateQuickMenu.hidden = false;
  if (anchorBtn) {
    anchorBtn.classList.add('active');
    const r = anchorBtn.getBoundingClientRect();
    const menuW = 316;
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, r.left));
    templateQuickMenu.style.left = `${Math.round(left)}px`;
    templateQuickMenu.style.top = `${Math.round(r.bottom + 4)}px`;
  }
}

for (const evt of ['pointerdown', 'mousedown', 'dblclick', 'wheel', 'keydown']) {
  templateQuickMenu.addEventListener(evt, (e) => e.stopPropagation());
}

templateQuickMenu.addEventListener('click', (e) => {
  e.stopPropagation();
  const repBtn = e.target.closest('[data-pop-tmpl]');
  if (repBtn) {
    const id = repBtn.dataset.popTmpl;
    closeTemplateMenu();
    applyFurnitureTemplate(id, { asNewFrame: false });
    return;
  }
  const addBtn = e.target.closest('[data-pop-tmpl-new]');
  if (addBtn) {
    const id = addBtn.dataset.popTmplNew;
    closeTemplateMenu();
    applyFurnitureTemplate(id, { asNewFrame: true });
  }
});

window.addEventListener('pointerdown', (e) => {
  if (!isTemplateMenuOpen) return;
  if (templateQuickMenu.contains(e.target)) return;
  if (e.target.closest('#btn-open-templates')) return;
  closeTemplateMenu();
});

function isAutoGeneratedFrameName(name) {
  if (!name) return true;
  if (/^Frame\s+\d+$/i.test(name)) return true;
  return FURNITURE_TEMPLATES.some(
    (t) => name === t.shortName || name === t.name || name.startsWith(`${t.shortName} `)
  );
}

function applyFurnitureTemplate(templateId, { asNewFrame = false } = {}) {
  const tmpl = getFurnitureTemplate(templateId);
  if (!tmpl) return;

  clearQuickMove();
  contextMenu.close();
  closeTemplateMenu();
  viewport.cancelAddCellDraw(true);
  viewport.cancelAddRailDraw(true);
  viewport.cancelNodeSnap(true);
  viewport.clearRailCutPreview();
  railLenPrompt.hide();
  isAddingRail = false;
  railLengthBuffer = '';
  state.snapModeActive = false;
  state.selectedRailIds = [];
  state.selectedPanelId = null;
  state.selectedArm = null;
  state.error = '';

  const activeEnabledJoints = getEnabledJointTypes(getActiveTopology());
  const nextTopo = createTemplateTopology(tmpl.id);
  setProjectEnabledJointTypes(nextTopo, activeEnabledJoints);
  pushHistory(snapshotScene());

  if (asNewFrame) {
    let maxRight = 0;
    for (const o of state.objects) {
      maxRight = Math.max(maxRight, o.offset.x + o.topology.bounds.width);
    }
    const num = state.nextObjNum++;
    const newObj = {
      id: `obj_${num}`,
      name: `${tmpl.shortName} ${num}`,
      templateId: tmpl.id,
      offset: { x: Math.round((maxRight + 120) / 10) * 10, y: 0, z: 0 },
      topology: nextTopo,
    };
    state.objects.push(newObj);
    state.activeObjectId = newObj.id;
    state.selectedCellId = nextTopo.cells[0]?.id || null;
    state.moveMode = true;

    if (!editor2dLayer.hidden) setViewMode('3d');
    viewport.setSelectedRails([]);
    syncAll();
    viewport.resetCamera();
    updatePickPill(`Added template "${tmpl.name}" (${tmpl.dims} mm) — drag X/Y/Z arrows to position`);
    return;
  }

  const active = getActiveObject();
  active.topology = nextTopo;
  active.templateId = tmpl.id;
  if (isAutoGeneratedFrameName(active.name)) {
    active.name = state.objects.length > 1 ? `${tmpl.shortName}` : tmpl.shortName;
  }
  state.selectedCellId = nextTopo.cells[0]?.id || null;

  if (!editor2dLayer.hidden) setViewMode('3d');
  viewport.setSelectedRails([]);
  syncAll();
  viewport.resetCamera();
  updatePickPill(`Loaded template "${tmpl.name}" (${tmpl.dims} mm · ${tmpl.profile}${tmpl.profile}) — Ctrl+Z to undo`);
}

function renderObjectBar() {
  const active = getActiveObject();
  const multi = state.objects.length > 1;
  const pos = active.offset;
  const jointCounts = countEnabledJointTypes(active.topology?.enabledJointTypes);
  const accCount =
    listInstalledAccessories(active.topology).length +
    listInstalledRailAccessories(active.topology).length;

  objectBar.innerHTML = `
    <div class="obj-frames-group">
      ${state.objects
        .map(
          (o) => `
          <button type="button" class="obj-chip ${o.id === active.id ? 'active' : ''}" data-select-obj="${o.id}" title="Click to switch tab · Double-click to rename">
            <span>${o.name}</span>
            ${multi ? `<span class="obj-chip-del" data-del-obj="${o.id}" title="Delete ${o.name}">×</span>` : ''}
          </button>`
        )
        .join('')}
      <button type="button" id="btn-add-tab" class="obj-tool-btn add-tab-btn" title="Add a new frame tab to this project (all tabs roll up into one shared BOM)">
        + Tab
      </button>
      <button type="button" id="btn-open-templates" class="obj-tool-btn tmpl-btn ${isTemplateMenuOpen ? 'active' : ''}" title="Load a starter furniture template (Desk, Bench, Stool, Cabinets)">
        Templates &#9662;
      </button>
      <button type="button" id="btn-open-joints-db" class="obj-tool-btn joints-pill-btn" title="Configure Project Joints & Slot Gaskets">
        Joints: ${jointCounts.enabled}/${jointCounts.total}
      </button>
      <button type="button" id="btn-open-accessories" class="obj-tool-btn acc-pill-btn" title="Drag & drop Feet, Casters & Bar Holders onto the 3D frame">
        Accessories${accCount > 0 ? `: ${accCount}` : ''}
      </button>
    </div>
    <div class="obj-tools-group">
      <button type="button" id="btn-save-project" class="obj-tool-btn save-proj-btn" title="Save entire multi-tab project to file & browser (Ctrl+S)">
        Save Project
      </button>
      <button type="button" id="btn-load-project" class="obj-tool-btn" title="Load a saved .piet.json project file">
        Load
      </button>
      <button type="button" id="studio-undo-btn" class="obj-tool-btn" ${state.history.length === 0 ? 'disabled' : ''} title="Undo last edit (Ctrl+Z)">
        Undo (${state.history.length})
      </button>
      <button type="button" id="btn-move-obj" class="obj-tool-btn ${state.moveMode ? 'active' : ''}" title="Show X/Y/Z arrows to move active object (magnetically snaps to nearby nodes)">
        Move${state.moveMode ? ' · On' : ''}
      </button>
      <button type="button" id="btn-snap-nodes" class="obj-tool-btn snap ${state.snapModeActive ? 'active' : ''}" ${multi ? '' : 'disabled'} title="${multi ? 'Click a node on active object, then a node on another object to snap them together' : 'Add a 2nd object in 2D Builder first'}">
        Snap Nodes
      </button>
    </div>
  `;

  if (objCoordsEl) {
    objCoordsEl.textContent = `X ${Math.round(pos.x)} · Y ${Math.round(pos.y)} · Z ${Math.round(pos.z)}`;
  }
}

topBomBtn?.addEventListener('click', () => {
  contextMenu.close();
  bomPanel.open();
});

function addNewProjectTab() {
  clearQuickMove();
  contextMenu.close();
  closeTemplateMenu();
  const activeTopo = getActiveTopology();
  const enabledJoints = getEnabledJointTypes(activeTopo);
  const stockLen = getStockBarLength(activeTopo);

  let maxRight = 0;
  for (const o of state.objects) {
    maxRight = Math.max(maxRight, o.offset.x + o.topology.bounds.width);
  }
  const num = state.nextObjNum++;
  const nextTopo = createBoxTopology({
    width: 600,
    height: 600,
    depth: 450,
    profile: activeTopo?.profile || 20,
  });
  setProjectEnabledJointTypes(nextTopo, enabledJoints);
  setStockBarLength(nextTopo, stockLen);

  pushHistory(snapshotScene());
  const newObj = {
    id: `obj_${num}`,
    name: `Frame ${num}`,
    templateId: null,
    offset: { x: Math.round((maxRight + 140) / 10) * 10, y: 0, z: 0 },
    topology: nextTopo,
  };
  state.objects.push(newObj);
  state.activeObjectId = newObj.id;
  state.selectedCellId = nextTopo.cells[0]?.id || null;
  state.selectedPanelId = null;
  state.selectedRailIds = [];
  viewport.setSelectedRails([]);
  syncAll();
  viewport.resetCamera();
  updatePickPill(`Added tab "${newObj.name}" (${state.objects.length} frames share 1 BOM)`);
}

function saveProjectToFile() {
  const payload = {
    version: 1,
    app: 'PietMondrian',
    savedAt: new Date().toISOString(),
    activeObjectId: state.activeObjectId,
    nextObjNum: state.nextObjNum,
    pricing: getPricing(),
    objects: state.objects.map((o) => ({
      id: o.id,
      name: o.name,
      templateId: o.templateId || null,
      offset: { ...o.offset },
      topology: cloneTopology(o.topology),
    })),
  };
  const json = JSON.stringify(payload, null, 2);
  try {
    window.localStorage?.setItem('pietmondrian_saved_project_v1', json);
  } catch {
    // ignore quota errors
  }
  const stamp = new Date().toISOString().slice(0, 10);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pietmondrian-project-${stamp}.piet.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  updatePickPill(`Saved project (${state.objects.length} tab${state.objects.length === 1 ? '' : 's'}) to .piet.json & browser`);
}

function loadProjectFromFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,.piet.json,application/json';
  inp.addEventListener('change', async () => {
    const file = inp.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed?.objects) || parsed.objects.length === 0) {
        throw new Error('Invalid PietMondrian project file.');
      }
      pushHistory(snapshotScene());
      state.objects = parsed.objects.map((o, idx) => ({
        id: o.id || `obj_${idx + 1}`,
        name: o.name || `Frame ${idx + 1}`,
        templateId: o.templateId || null,
        offset: { x: Number(o.offset?.x) || 0, y: Number(o.offset?.y) || 0, z: Number(o.offset?.z) || 0 },
        topology: cloneTopology(o.topology),
      }));
      state.activeObjectId =
        state.objects.find((o) => o.id === parsed.activeObjectId)?.id || state.objects[0].id;
      state.nextObjNum = Math.max(Number(parsed.nextObjNum) || state.objects.length + 1, state.objects.length + 1);
      if (parsed.pricing) setPricing(parsed.pricing);
      state.selectedCellId = getActiveTopology().cells[0]?.id || null;
      state.selectedPanelId = null;
      state.selectedRailIds = [];
      state.selectedArm = null;
      viewport.setSelectedRails([]);
      syncAll();
      viewport.resetCamera();
      updatePickPill(`Loaded project "${file.name}" (${state.objects.length} tab${state.objects.length === 1 ? '' : 's'})`);
    } catch (err) {
      updatePickPill(`Load failed: ${err?.message || 'invalid JSON'}`);
    }
  });
  inp.click();
}

objectBar.addEventListener('dblclick', (e) => {
  const chip = e.target.closest('[data-select-obj]');
  if (!chip || e.target.closest('[data-del-obj]')) return;
  const obj = state.objects.find((o) => o.id === chip.dataset.selectObj);
  if (!obj) return;
  const nextName = window.prompt('Rename project tab:', obj.name);
  if (nextName && nextName.trim()) {
    obj.name = nextName.trim();
    syncUIOnly();
  }
});

objectBar.addEventListener('click', (e) => {
  if (e.target.closest('#btn-add-tab')) {
    e.stopPropagation();
    addNewProjectTab();
    return;
  }
  if (e.target.closest('#btn-save-project')) {
    e.stopPropagation();
    saveProjectToFile();
    return;
  }
  if (e.target.closest('#btn-load-project')) {
    e.stopPropagation();
    loadProjectFromFile();
    return;
  }
  const tmplTrig = e.target.closest('#btn-open-templates');
  if (tmplTrig) {
    e.stopPropagation();
    contextMenu.close();
    if (isTemplateMenuOpen) closeTemplateMenu();
    else openTemplateMenu(tmplTrig);
    return;
  }
  if (e.target.closest('#btn-open-joints-db')) {
    e.stopPropagation();
    contextMenu.close();
    closeTemplateMenu();
    jointSelectionWin.toggle();
    return;
  }
  if (e.target.closest('#btn-open-accessories')) {
    e.stopPropagation();
    contextMenu.close();
    closeTemplateMenu();
    accessoriesWin.toggle();
    return;
  }
  if (e.target.closest('#studio-undo-btn')) {
    doUndo();
    return;
  }
  const delBtn = e.target.closest('[data-del-obj]');
  if (delBtn) {
    e.stopPropagation();
    deleteSceneObject(delBtn.dataset.delObj);
    return;
  }
  const selBtn = e.target.closest('[data-select-obj]');
  if (selBtn) {
    selectActiveObject(selBtn.dataset.selectObj);
    return;
  }
  if (e.target.closest('#btn-move-obj')) {
    contextMenu.close();
    if (state.snapModeActive) {
      viewport.cancelNodeSnap(true);
      state.snapModeActive = false;
    }
    state.moveMode = !state.moveMode;
    syncAll();
    const active = getActiveObject();
    updatePickPill(
      state.moveMode
        ? `Move Object ON (${active.name}) — drag X/Y/Z arrows (auto-snaps near other nodes)`
        : `Move Object OFF (${active.name})`
    );
    return;
  }
  if (e.target.closest('#btn-open-bom')) {
    contextMenu.close();
    bomPanel.open();
    return;
  }
  if (e.target.closest('#btn-snap-nodes')) {
    if (state.objects.length < 2) return;
    contextMenu.close();
    if (state.snapModeActive) {
      viewport.cancelNodeSnap(false);
    } else {
      state.snapModeActive = true;
      viewport.startNodeSnap();
      renderObjectBar();
    }
  }
});

// Compute magnetic snap offset when dragging active object along an axis
function computeMagneticMoveOffset(axis, startOffset, delta) {
  const active = getActiveObject();
  const others = getOtherObjects();
  const rawVal = startOffset[axis] + delta;
  const gridVal = state.snapMm > 0 ? Math.round(rawVal / state.snapMm) * state.snapMm : Math.round(rawVal);

  const proposed = { ...startOffset, [axis]: gridVal };
  if (others.length === 0) return { offset: proposed, snapInfo: null };

  const activeNodes = active.topology.nodes;
  const otherNodes = [];
  for (const o of others) {
    for (const n of o.topology.nodes) {
      otherNodes.push({
        objectName: o.name,
        nodeId: n.id,
        wx: n.x + o.offset.x,
        wy: n.y + o.offset.y,
        wz: n.z + o.offset.z,
      });
    }
  }

  // 1. Priority: Full 3D magnetic node-to-node snap (within 40mm in 3D space)
  let best3D = null;
  for (const an of activeNodes) {
    const ax = an.x + (axis === 'x' ? rawVal : startOffset.x);
    const ay = an.y + (axis === 'y' ? rawVal : startOffset.y);
    const az = an.z + (axis === 'z' ? rawVal : startOffset.z);
    for (const on of otherNodes) {
      const dist = Math.hypot(on.wx - ax, on.wy - ay, on.wz - az);
      if (dist <= 40 && (!best3D || dist < best3D.dist)) {
        best3D = {
          dist,
          offset: {
            x: Math.round((on.wx - an.x) * 100) / 100,
            y: Math.round((on.wy - an.y) * 100) / 100,
            z: Math.round((on.wz - an.z) * 100) / 100,
          },
          worldPos: { x: on.wx, y: on.wy, z: on.wz },
          label: `Snapped ${an.id} ↔ ${on.objectName} ${on.nodeId}`,
        };
      }
    }
  }
  if (best3D) return { offset: best3D.offset, snapInfo: best3D };

  // 2. Fallback: Single-axis alignment snap (within 18mm along drag axis)
  let bestAxis = null;
  const wKey = `w${axis}`;
  for (const an of activeNodes) {
    const aVal = an[axis] + rawVal;
    for (const on of otherNodes) {
      const dAxis = Math.abs(on[wKey] - aVal);
      if (dAxis <= 18 && (!bestAxis || dAxis < bestAxis.dAxis)) {
        bestAxis = {
          dAxis,
          offset: { ...startOffset, [axis]: Math.round((on[wKey] - an[axis]) * 100) / 100 },
          worldPos: null,
          label: `Aligned ${axis.toUpperCase()} with ${on.objectName} ${on.nodeId}`,
        };
      }
    }
  }
  if (bestAxis) return { offset: bestAxis.offset, snapInfo: bestAxis };

  return { offset: proposed, snapInfo: null };
}

function getClipboardLabel() {
  if (!clipboard) return '';
  if (clipboard.kind === 'rails') return `${clipboard.specs.length} rail(s)`;
  return clipboard.name || 'Frame';
}

function copyToClipboard(mode = 'auto') {
  const topology = getActiveTopology();
  const copyRails =
    mode === 'rails' || (mode === 'auto' && state.selectedRailIds.length > 0);

  if (copyRails && state.selectedRailIds.length > 0) {
    const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));
    const specs = topology.edges
      .filter((edge) => state.selectedRailIds.includes(edge.id))
      .map((edge) => {
        const a = nodeMap.get(edge.from);
        const b = nodeMap.get(edge.to);
        const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== edge.axis);
        return {
          axis: edge.axis,
          u: a[uAx],
          v: a[vAx],
          lo: Math.min(a[edge.axis], b[edge.axis]),
          hi: Math.max(a[edge.axis], b[edge.axis]),
          profile: edge.profile || topology.profile,
        };
      });
    clipboard = { kind: 'rails', specs };
    updatePickPill(`Copied ${specs.length} rail(s) — Ctrl+V or right-click → Paste`);
  } else {
    const active = getActiveObject();
    clipboard = {
      kind: 'object',
      name: active.name,
      topology: cloneTopology(active.topology),
    };
    updatePickPill(`Copied "${active.name}" — Ctrl+V or right-click → Paste`);
  }
}

function pasteFromClipboard() {
  if (!clipboard) return;
  if (clipboard.kind === 'rails') {
    const ok = runEdit((draft) => {
      for (const sp of clipboard.specs) {
        addCustomRail(draft, { ...sp, u: sp.u + 40 });
      }
    });
    if (ok) updatePickPill(`Pasted ${clipboard.specs.length} rail(s) (+40 mm offset)`);
  } else if (clipboard.kind === 'object') {
    const baseSnap = snapshotScene();
    const active = getActiveObject();
    const newId = `obj_${Date.now()}`;
    const newObj = {
      id: newId,
      name: `${clipboard.name} Copy`,
      offset: {
        x: (active.offset?.x || 0) + (active.topology.bounds?.width || 400) + 100,
        y: active.offset?.y || 0,
        z: active.offset?.z || 0,
      },
      topology: cloneTopology(clipboard.topology),
    };
    state.objects.push(newObj);
    state.activeObjectId = newId;
    state.selectedRailIds = [];
    state.selectedPanelId = null;
    pushHistory(baseSnap);
    syncAll();
    updatePickPill(`Pasted "${newObj.name}"`);
  }
}

function buildPanelCtxPayload(panelId) {
  const topo = getActiveTopology();
  const panel = topo?.panels?.find((p) => p.id === panelId && p.enabled !== false);
  if (!panel) return null;
  const overlayLayouts = resolveOverlayLayouts(topo);
  const cut = calculatePanelCut(panel, topo, {
    slotDepth: state.slotDepth,
    clearance: state.clearance,
    overlayLayout: overlayLayouts.get(panel.id),
  });
  const maxSlot = getMaxSlotThickness(topo.profile);
  const thickBlocksSlot = cut.thickness > maxSlot + 0.01;
  const slotBlockedReason = state.validation?.slotBlockedById?.get(panel.id) || '';
  const slotDisabled = thickBlocksSlot || Boolean(slotBlockedReason);
  const slotReason = thickBlocksSlot ? `max ${maxSlot} mm` : slotBlockedReason;
  return {
    panel,
    cut,
    flushMethod: panel.flushMethod || 'insertion_holed',
    slotDisabled,
    slotReason,
    overlayAllowed: canPanelUseOverlay(topo, panel.id),
    mergeables: getMergeableOverlayPanels(topo, panel.id),
    historyCount: state.history.length,
  };
}

const contextMenu = mountContextMenu({
  onHoverFace(info) {
    if (!info) viewport.highlightCellFace(null);
    else viewport.highlightCellFace(getActiveTopology(), info.cellId, info.faceKey, info.mode);
  },
  onAddOpening(opening, mount, materialId, flushMethod = null) {
    viewport.highlightOpening(null);
    viewport.clearRailCutPreview();
    if (materialId) state.defaultMaterialId = materialId;
    if (flushMethod) state.preview.flushMethod = flushMethod;
    const ok = runEdit((draft) => {
      const { panelId } = addOpeningPanel(draft, opening, {
        mount,
        materialId: materialId || state.defaultMaterialId,
        flushMethod: mount === 'flush' ? (flushMethod || state.preview.flushMethod || 'insertion_holed') : null,
      });
      state.selectedRailIds = [];
      state.selectedArm = null;
      return { selectedPanelId: panelId };
    });
    if (ok) {
      viewport.setSelectedRails([]);
      syncUIOnly();
      updatePickPill(`Added sheet (${opening.clearText})`);
    }
  },
  onDeleteOpening(opening) {
    viewport.highlightOpening(null);
    const ok = runEdit((draft) => {
      deleteOpeningPanel(draft, opening);
      return { selectedPanelId: null };
    });
    if (ok) updatePickPill(`Deleted sheet (${opening.clearText})`);
  },
  onHoverOpening(opening, mode) {
    viewport.highlightOpening(opening ? getActiveTopology() : null, opening, mode);
  },
  onMergeCell(cellId, targetCellId) {
    viewport.highlightCell(null);
    const ok = runEdit((draft) => {
      const { mergedCell } = mergeCells(draft, cellId, targetCellId);
      return { selectedCellId: mergedCell.id, selectedPanelId: null };
    });
    if (ok) {
      const merged = getSelectedCell();
      updatePickPill(`Merged into Cell ${merged?.label || ''}`);
    }
  },
  onPreviewSplitCell(cellId, patch) {
    return sharedActions.onPreviewChange(patch, cellId);
  },
  onSplitCell(cellId, opts) {
    sharedActions.onSplit(cellId, opts);
  },
  onHoverCell(targetCellId) {
    viewport.highlightCell(targetCellId ? getActiveTopology() : null, targetCellId);
  },
  onStartAddRail(node) {
    viewport.startAddRailDraw(node, { snapMm: state.snapMm, profile: getActiveTopology().profile });
  },
  onStartAddCell(node) {
    viewport.startAddCellDraw(node, { snapMm: state.snapMm, profile: getActiveTopology().profile });
  },
  onDeleteRail(railSpec) {
    viewport.highlightRail(null);
    const ok = runEdit((draft) => {
      deleteRail(draft, railSpec);
    });
    if (ok) updatePickPill(`Deleted ${railSpec.axis.toUpperCase()} rail (${railSpec.cutLength} mm)`);
  },
  onRestoreRail(deletedRailId) {
    viewport.highlightRail(null);
    const ok = runEdit((draft) => {
      restoreRail(draft, deletedRailId);
    });
    if (ok) updatePickPill('Restored rail');
  },
  onHoverRail(railSpec, mode) {
    viewport.highlightRail(railSpec, mode);
  },
  onSetJointType(nodeId, type) {
    const beforeTopo = getActiveTopology();
    const beforeNode = beforeTopo.nodes.find((n) => n.id === nodeId);
    const beforeInfo = getNodeConnectionPairs(beforeTopo, nodeId);
    const needsEdgeResync =
      needsEdgeResyncForJoint(type) || needsEdgeResyncForJoint(beforeInfo.nodeJointType);

    runEdit((draft) => {
      setJointConnectionType(draft, nodeId, type);
      if (needsEdgeResync) {
        resyncTopologyEdges(draft);
      }
    });

    const afterTopo = getActiveTopology();
    const afterNode =
      afterTopo.nodes.find((n) => n.id === nodeId) ||
      (beforeNode
        ? afterTopo.nodes.find(
            (n) => Math.hypot(n.x - beforeNode.x, n.y - beforeNode.y, n.z - beforeNode.z) < 0.05
          )
        : null);
    if (!afterNode) return null;
    const pairInfo = getNodeConnectionPairs(afterTopo, afterNode.id);
    return {
      ...pairInfo,
      node: afterNode,
      edges: getNodeConnectedEdges(afterTopo, afterNode.id),
    };
  },
  onSetPairJointType(nodeId, targetPairKey, type) {
    const beforeTopo = getActiveTopology();
    const beforeNode = beforeTopo.nodes.find((n) => n.id === nodeId);
    const beforeInfo = getNodeConnectionPairs(beforeTopo, nodeId);
    const needsEdgeResync =
      needsEdgeResyncForJoint(type) || needsEdgeResyncForJoint(beforeInfo.nodeJointType);

    runEdit((draft) => {
      setNodePairConnectionType(draft, nodeId, targetPairKey, type);
      if (needsEdgeResync) {
        resyncTopologyEdges(draft);
      }
    });

    const afterTopo = getActiveTopology();
    const afterNode =
      afterTopo.nodes.find((n) => n.id === nodeId) ||
      (beforeNode
        ? afterTopo.nodes.find(
            (n) => Math.hypot(n.x - beforeNode.x, n.y - beforeNode.y, n.z - beforeNode.z) < 0.05
          )
        : null);
    if (!afterNode) return null;
    const pairInfo = getNodeConnectionPairs(afterTopo, afterNode.id);
    return {
      ...pairInfo,
      node: afterNode,
    };
  },
  onSetNodeRailPriority(nodeId, axis) {
    let refreshedNodeId = nodeId;
    const ok = runEdit((draft) => {
      const { node } = setNodeRailPriority(draft, nodeId, axis);
      if (node) refreshedNodeId = node.id;
    });
    if (ok) {
      state.selectedRailIds = [];
      viewport.setSelectedRails([]);
      const label = axis === 'default' ? 'Default (Y > X > Z)' : `${axis.toUpperCase()} through`;
      updatePickPill(`Node ${refreshedNodeId} priority: ${label}`);
    }
    const topo = getActiveTopology();
    const node = topo.nodes.find((n) => n.id === refreshedNodeId);
    if (!node) return null;
    const pairInfo = getNodeConnectionPairs(topo, node.id);
    return {
      node,
      edges: getNodeConnectedEdges(topo, node.id),
      pairs: pairInfo.pairs,
      groupType: pairInfo.groupType,
      joinShape: pairInfo.shape,
      openings: findFramedOpeningsForNode(topo, node.id),
      railPriority: getNodeRailPriority(topo, node.id),
    };
  },
  onSetFaceJointType(cellId, faceKey, type) {
    runEdit((draft) => {
      setCellFaceConnectionType(draft, cellId, faceKey, type);
    });
    return getCellFaceJointSummaries(getActiveTopology(), cellId);
  },
  onHoverPair(pairInfo) {
    viewport.highlightPair(pairInfo ? getActiveTopology() : null, pairInfo);
  },
  onCopy(mode) {
    copyToClipboard(mode);
  },
  onPaste() {
    pasteFromClipboard();
  },
  onUndo() {
    doUndo();
  },
  onClearSelection() {
    state.selectedRailIds = [];
    state.selectedPanelId = null;
    state.selectedArm = null;
    state.selectedCellId = null;
    viewport.setSelectedRails([]);
    syncAll();
    updatePickPill('Unselected all');
  },
  onSetPanelMaterial(panelId, patch) {
    let switched = false;
    if (patch?.materialId) state.defaultMaterialId = patch.materialId;
    const ok = runEdit((draft) => {
      const res = setPanelMaterial(draft, panelId, patch);
      switched = res.autoSwitchedMount;
    });
    if (ok && switched) {
      updatePickPill('Thickness exceeded T-slot limit — automatically switched panel to Flush');
    }
    return buildPanelCtxPayload(panelId);
  },
  onSetPanelMount(panelId, mount) {
    state.selectedArm = null;
    runEdit((draft) => {
      if (mount === 'slot') {
        const panel = draft.panels.find((p) => p.id === panelId);
        const jv = validateStructureAndJoints(draft);
        const slotCheck = getPanelSlotBlockers(draft, panel, jv);
        if (!slotCheck.allowed) throw new Error(slotCheck.reason);
      }
      setPanelMount(draft, panelId, mount);
    });
    return buildPanelCtxPayload(panelId);
  },
  onSetPanelFlushMethod(panelId, method) {
    state.selectedArm = null;
    state.preview.flushMethod = method;
    runEdit((draft) => setPanelFlushMethod(draft, panelId, method));
    return buildPanelCtxPayload(panelId);
  },
  onMergeOverlay(panelId, otherId) {
    runEdit((draft) => mergeOverlayPanels(draft, panelId, otherId));
  },
  onDeletePanel(panelId) {
    state.selectedArm = null;
    runEdit((draft) => {
      removePanel(draft, panelId);
    });
    state.selectedPanelId = null;
    syncAll();
    updatePickPill('Deleted sheet');
  },
  onSelectFullRailLine(edgeId) {
    state.selectedCellId = null;
    state.selectedPanelId = null;
    state.selectedRailIds = getCollinearRailRun(getActiveTopology(), edgeId);
    viewport.setSelectedRails(state.selectedRailIds);
    viewport.updateGuide(getActiveTopology(), null, state.preview, null);
    syncUIOnly();
    updatePickPill(`Selected FULL rail run (${state.selectedRailIds.length} segments)`);
  },
  onSetRailsCapOthers(edgeIds, { reset = false } = {}) {
    let res = null;
    const ok = runEdit((draft) => {
      res = setRailsCapOthers(draft, edgeIds, { reset });
    });
    if (ok && res) {
      state.selectedRailIds = res.matchedEdgeIds;
      viewport.setSelectedRails(state.selectedRailIds);
      syncUIOnly();
      updatePickPill(
        reset
          ? 'Reset rail cap priority to global XYZ setting'
          : `Set rail to cap others across ${res.updatedNodes || edgeIds.length} joint(s) (Ctrl+Z to undo)`
      );
    }
  },
  onTrimRail(edgeId, newLength, keepSide) {
    const ok = runEdit((draft) => {
      trimRail(draft, edgeId, newLength, keepSide);
    });
    if (ok) {
      state.selectedRailIds = [];
      viewport.setSelectedRails([]);
      syncUIOnly();
      updatePickPill(`Cut rail to ${newLength} mm`);
    }
  },

  
  onDeleteSelectedRails(edgeIds) {
    const ok = runEdit((draft) => {
      const nodeMap = new Map(draft.nodes.map((n) => [n.id, n]));
      for (const id of edgeIds) {
        const edge = draft.edges.find((e) => e.id === id);
        if (!edge) continue;
        const a = nodeMap.get(edge.from);
        const b = nodeMap.get(edge.to);
        if (!a || !b) continue;
        const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== edge.axis);
        deleteRail(draft, {
          axis: edge.axis,
          u: a[uAx],
          v: a[vAx],
          lo: Math.min(a[edge.axis], b[edge.axis]),
          hi: Math.max(a[edge.axis], b[edge.axis]),
          cutLength: edge.cutLength,
        });
      }
    });
    if (ok) {
      state.selectedRailIds = [];
      viewport.setSelectedRails([]);
      syncUIOnly();
      updatePickPill(`Deleted ${edgeIds.length} rail(s)`);
    }
  },

  onPreviewRailCut(edgeId, newLength, keepSide) {
    if (!edgeId) {
      viewport.clearRailCutPreview();
      return;
    }
    viewport.previewRailCut(edgeId, newLength, keepSide);
  },
});

floatingWarnFixBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const brokenIds = [...(state.validation?.unconnectedJointIds || [])];
  const clashes = state.validation?.bracePanelCollisions || [];
  const flushIssuesMap = state.validation?.flushIssuesByPanelId;
  const hasFlushIssues = Boolean(flushIssuesMap && flushIssuesMap.size > 0);
  if (brokenIds.length === 0 && clashes.length === 0 && !hasFlushIssues) return;
  contextMenu.close();

  let switchedCorners = 0;
  let switchedPanels = 0;
  let fixedFlushSupports = 0;

  const ok = runEdit((draft) => {
    // 1. Reconnect any completely disconnected nodes first
    for (const nodeId of brokenIds) {
      setJointConnectionType(draft, nodeId, 'default');
    }

    // 2. Resolve brace-panel collisions without stripping insertion holes from Flush sheets
    const flushedPanels = new Set();
    for (const c of clashes) {
      const panel = draft.panels.find((p) => p.id === c.panelId && p.enabled !== false);
      if (!panel) continue;

      if (c.kind === 'outer_brace_overlay') {
        setNodePairConnectionType(draft, c.nodeId, c.pairKey, 'inner_brace');
        switchedCorners += 1;
        continue;
      }

      if (panel.mount === 'slot') {
        if (!flushedPanels.has(panel.id)) {
          setPanelMount(draft, panel.id, 'flush', { flushMethod: 'insertion_holed' });
          flushedPanels.add(panel.id);
          switchedPanels += 1;
        }
        continue;
      }

      // Panel is Flush: convert colliding inner_brace to insertion_holed so it both clears & supports the sheet
      const targetBrace =
        panel.mount === 'flush' && (panel.flushMethod || 'insertion_holed') === 'insertion_holed'
          ? 'insertion_holed'
          : 'insertion';
      setNodePairConnectionType(draft, c.nodeId, c.pairKey, targetBrace);
      switchedCorners += 1;
    }

    // 3. Re-check and auto-fix any remaining Flush support / vertical-screwless issues
    const jvAfter = validateStructureAndJoints(draft);
    const pvAfter = validatePanelsAndBraces(draft, jvAfter, { clearance: state.clearance });
    for (const [panelId, issues] of pvAfter.flushIssuesByPanelId.entries()) {
      const panel = draft.panels.find((p) => p.id === panelId && p.enabled !== false);
      if (!panel || panel.mount !== 'flush') continue;

      if (issues.some((iss) => iss.kind === 'vertical_screwless')) {
        setPanelFlushMethod(draft, panelId, 'arm_screwed');
        fixedFlushSupports += 1;
      }

      const missingIssue = issues.find((iss) => iss.kind === 'unsupported_side');
      const cornerIssue = issues.find((iss) => iss.kind === 'incomplete_corners');
      const method = panel.flushMethod || 'insertion_holed';

      if (missingIssue || cornerIssue) {
        if (method === 'arm_screwed' || method === 'arm_screwless') {
          for (const side of missingIssue?.missingSides || []) {
            addFlushArm(draft, panelId, side);
            fixedFlushSupports += 1;
          }
        } else {
          setPanelFlushMethod(draft, panelId, 'insertion_holed');
          fixedFlushSupports += 1;
        }
      }
    }
  });

  if (ok) {
    const notes = [];
    if (brokenIds.length > 0) notes.push(`repaired ${brokenIds.length} node(s)`);
    if (switchedCorners > 0) notes.push(`resolved ${switchedCorners} corner brace(s)`);
    if (switchedPanels > 0) notes.push(`switched ${switchedPanels} Slot panel(s) to Flush`);
    if (fixedFlushSupports > 0) notes.push(`fixed ${fixedFlushSupports} flush support(s)`);
    updatePickPill(`Auto-fixed: ${notes.join(', ')} (Undo available)`);
  }
});

const viewport = mountViewport3D(document.querySelector('#viewport'), {
  onSelectObject(objectId) {
    selectActiveObject(objectId);
  },


  onPickRail(edgeId, isShift = false) {
    clearQuickMove();
    contextMenu.close();
    state.selectedCellId = null;
    state.selectedPanelId = null;
    state.selectedArm = null;
    if (isShift) {
      // Shift+Click: toggle rail in multi-selection
      if (state.selectedRailIds.includes(edgeId)) {
        state.selectedRailIds = state.selectedRailIds.filter((id) => id !== edgeId);
      } else {
        state.selectedRailIds = [...state.selectedRailIds, edgeId];
      }
      updatePickPill(`Selected ${state.selectedRailIds.length} rail(s) — Ctrl+C to copy`);
    } else if (state.selectedRailIds.length === 1 && state.selectedRailIds[0] === edgeId) {
      state.selectedRailIds = getCollinearRailRun(getActiveTopology(), edgeId);
      updatePickPill(`Selected FULL rail run (${state.selectedRailIds.length} segments)`);
    } else {
      state.selectedRailIds = [edgeId];
      updatePickPill(`Selected Rail ${edgeId} — click again for full line, Shift+Click for multi`);
    }
    viewport.setSelectedRails(state.selectedRailIds);
    viewport.updateGuide(getActiveTopology(), null, state.preview, null);
    syncUIOnly();
  },

  onPickPanel(panelId) {
    state.selectedArm = null;
    sharedActions.onSelectPanel(panelId);
  },

  onPickArm(panelId, armId) {
    clearQuickMove();
    contextMenu.close();
    state.selectedRailIds = [];
    state.selectedCellId = null;
    state.selectedPanelId = panelId;
    state.selectedArm = { panelId, armId };
    viewport.setSelectedRails([]);
    syncAll();
    updatePickPill('Selected Flush Support Arm — drag arrow to slide along rail, or press Del to remove');
  },

  onDragArmStart({ panelId, armId, axis, clientX, clientY }) {
    clearQuickMove();
    contextMenu.close();
    armDragSession = {
      baseSnapshot: snapshotScene(),
      baseTopology: cloneTopology(getActiveTopology()),
      panelId,
      armId,
      axis,
      lastDelta: 0,
      changed: false,
    };
    dragDeltaHud.show({
      title: `Move Support Arm · ${axis.toUpperCase()}`,
      deltaMm: 0,
      typedText: '',
      hint: 'Drag along rail · Release to place',
      clientX,
      clientY,
    });
  },

  onDragArm({ panelId, armId, axis, delta, clientX, clientY }) {
    if (!armDragSession) return;
    const step = state.snapMm > 0 ? state.snapMm : 1;
    const snapped = Math.round(delta / step) * step;
    dragDeltaHud.show({
      title: `Move Support Arm · ${axis.toUpperCase()}`,
      deltaMm: snapped,
      typedText: '',
      hint: 'Drag along rail · Release to place',
      clientX,
      clientY,
    });
    if (Math.abs(snapped - armDragSession.lastDelta) < 0.01) return;
    const draft = cloneTopology(armDragSession.baseTopology);
    try {
      moveFlushArm(draft, panelId, armId, { deltaMm: snapped, snapMm: state.snapMm });
      armDragSession.lastDelta = snapped;
      armDragSession.changed = true;
      getActiveObject().topology = draft;
      syncAll();
    } catch {
      // ignore out-of-range
    }
  },

  onDragArmEnd() {
    if (!armDragSession) return;
    const sess = armDragSession;
    armDragSession = null;
    dragDeltaHud.hide();
    if (sess.changed && Math.abs(sess.lastDelta) >= 0.01) {
      pushHistory(sess.baseSnapshot);
      updatePickPill(`Moved support arm ${sess.lastDelta > 0 ? '+' : ''}${sess.lastDelta} mm along ${sess.axis.toUpperCase()}`);
    }
    syncAll();
  },
  onSelectRailsBox(edgeIds) {
    contextMenu.close();
    if (edgeIds.length === 0) return;
    state.selectedCellId = null;
    state.selectedPanelId = null;
    state.selectedRailIds = [...new Set([...state.selectedRailIds, ...edgeIds])];
    viewport.setSelectedRails(state.selectedRailIds);
    viewport.updateGuide(getActiveTopology(), null, state.preview, null);
    syncUIOnly();
    updatePickPill(
      `Selected ${state.selectedRailIds.length} rail(s) — Ctrl+C to copy, double-click background to clear`
    );
  },

  onRightClickPanel(panelId, x, y) {
    clearQuickMove();
    const payload = buildPanelCtxPayload(panelId);
    if (!payload) return;
    state.selectedPanelId = panelId;
    state.selectedCellId = null;
    state.selectedRailIds = [];
    state.selectedArm = null;
    viewport.setSelectedRails([]);
    viewport.updateGuide(getActiveTopology(), null, state.preview, null);
    syncAll();
    updatePickPill(`${getActiveObject().name} · Panel ${payload.panel.label || payload.panel.id}`);
    contextMenu.openPanel({ ...payload, x, y });
  },

  onRightClickRail(edgeId, x, y) {
    clearQuickMove();
    const topology = getActiveTopology();
    const edge = topology.edges.find((e) => e.id === edgeId);
    if (!edge) return;
    if (!state.selectedRailIds.includes(edgeId)) {
      state.selectedRailIds = [edgeId];
    }
    state.selectedCellId = null;
    state.selectedPanelId = null;
    viewport.setSelectedRails(state.selectedRailIds);
    viewport.updateGuide(topology, null, state.preview, null);
    syncUIOnly();

    const a = topology.nodes.find((n) => n.id === edge.from);
    const b = topology.nodes.find((n) => n.id === edge.to);
    const fallbackLen =
      a && b ? Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) : 0;

    contextMenu.openRail({
      edgeId,
      edgeIds: state.selectedRailIds,
      axis: edge.axis,
      lengthMm: edge.cutLength ?? Math.round(fallbackLen),
      openings: findFramedOpeningsForRails(topology, state.selectedRailIds),
      capStatus: getRailCapStatus(topology, state.selectedRailIds),
      defaultMount: state.preview.mount,
      defaultMaterialId: state.defaultMaterialId,
      canPaste: Boolean(clipboard),
      pasteLabel: getClipboardLabel(),
      x,
      y,
    });
  },

  onDoubleClickBackground() {
    clearQuickMove();
    contextMenu.close();
    state.selectedRailIds = [];
    state.selectedPanelId = null;
    state.selectedArm = null;
    state.selectedCellId = null;
    viewport.setSelectedRails([]);
    syncAll();
    updatePickPill('Unselected all');
  },

  onDoubleClickNode(nodeId) {
    contextMenu.close();
    const topology = getActiveTopology();
    const node = topology.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    isAddingRail = true;
    railLengthBuffer = '';
    viewport.startAddRailDraw(node, { snapMm: state.snapMm, profile: topology.profile });
    updatePickPill('Add Rail: move mouse for direction, then type length + Enter (or click)');
  },
  onRailAnchorScreen(pos) {
    railInspector.setScreenAnchor(pos);
  },
  onDragRailsStart(info) {
    clearQuickMove();
    contextMenu.close();
    const edgeIds = Array.isArray(info) ? info : info?.edgeIds || [];
    const axis = info?.axis || 'x';
    const clientX = info?.clientX;
    const clientY = info?.clientY;
    const title = edgeIds.length > 1
      ? `Move ${edgeIds.length} Rails · ${axis.toUpperCase()}`
      : `Move Rail · ${axis.toUpperCase()}`;

    railDragSession = {
      baseSnapshot: snapshotScene(),
      baseTopology: cloneTopology(getActiveTopology()),
      edgeIds: [...edgeIds],
      axis,
      title,
      lastDelta: 0,
      lastSign: 1,
      changed: false,
      typedBuffer: '',
      clientX,
      clientY,
    };
    dragDeltaHud.showDrag({ title, axis, delta: 0, clientX, clientY });
  },

  onDragRails({ axis, delta, clientX, clientY }) {
    if (!railDragSession) return;
    railDragSession.clientX = clientX;
    railDragSession.clientY = clientY;
    if (railDragSession.typedBuffer) {
      // User is typing an exact distance mid-drag; keep HUD positioned beside cursor
      dragDeltaHud.showDrag({
        title: railDragSession.title,
        axis: railDragSession.axis,
        delta: railDragSession.lastDelta,
        clientX,
        clientY,
        typedText: railDragSession.typedBuffer,
      });
      return;
    }

    const step = state.snapMm > 0 ? state.snapMm : 1;
    const snapped = Math.round(delta / step) * step;
    if (Math.abs(delta) > 0.5) railDragSession.lastSign = delta < 0 ? -1 : 1;

    if (Math.abs(snapped - railDragSession.lastDelta) >= 0.01) {
      applyRailMoveFromSession(railDragSession, snapped);
    }

    dragDeltaHud.showDrag({
      title: railDragSession.title,
      axis: railDragSession.axis,
      delta: railDragSession.lastDelta,
      clientX,
      clientY,
    });
  },

  onDragRailsEnd(info) {
    if (!railDragSession) return;
    const sess = railDragSession;
    railDragSession = null;
    const pushedHistory = Boolean(sess.changed && Math.abs(sess.lastDelta) >= 0.01);
    if (pushedHistory) {
      pushHistory(sess.baseSnapshot);
    }
    syncAll();

    // Pin the delta HUD so the user can also type an exact distance + Enter after releasing or clicking the arrow
    quickMoveCtx = {
      kind: 'rail',
      baseSnapshot: sess.baseSnapshot,
      baseTopology: sess.baseTopology,
      edgeIds: sess.edgeIds,
      axis: sess.axis,
      title: sess.title,
      lastDelta: sess.lastDelta,
      lastSign: sess.lastSign,
      pushedHistory,
      clientX: info?.clientX ?? sess.clientX,
      clientY: info?.clientY ?? sess.clientY,
    };
    dragDeltaHud.pin({
      title: quickMoveCtx.title,
      axis: quickMoveCtx.axis,
      delta: quickMoveCtx.lastDelta,
      clientX: quickMoveCtx.clientX,
      clientY: quickMoveCtx.clientY,
      autoFocus: true,
    });
  },
  
  getSnapMm() {
    return state.snapMm;
  },

  onExtrudeStatus(msg) {
    if (msg) updatePickPill(msg);
  },

  onExtrudeRailToPanel({ edgeId, dirAxis, distance }) {
    const ok = runEdit((draft) => {
      const { panelId } = extrudeRailToPanel(draft, edgeId, {
        dirAxis,
        distance,
        mount: state.preview.mount,
      });
      state.selectedRailIds = [];
      return { selectedCellId: null, selectedPanelId: panelId };
    });
    if (ok) {
      viewport.setSelectedRails([]);
      updatePickPill(
        `Extruded panel (${Math.abs(distance)} mm along ${dirAxis.toUpperCase()}) — drag cyan arrows on panel to extrude a 3D cell`
      );
    }
  },

  onExtrudePanelToCell({ panelId, distance }) {
    const ok = runEdit((draft) => {
      const { cell } = extrudePanelToCell(draft, panelId, { distance });
      state.selectedRailIds = [];
      return { selectedCellId: cell.id, selectedPanelId: null };
    });
    if (ok) {
      viewport.setSelectedRails([]);
      const added = getSelectedCell();
      updatePickPill(`Extruded Cell ${added?.label || ''} (${Math.abs(distance)} mm depth)`);
    }
  },

  onPick(target, { index, total }) {
    clearQuickMove();
    contextMenu.close();
    viewport.clearRailCutPreview();
    const hadArm = Boolean(state.selectedArm);
    state.selectedArm = null;
    state.selectedRailIds = [];
    viewport.setSelectedRails([]);
    state.error = '';
    const topo = getActiveTopology();
    if (target.kind === 'cell') {
      state.selectedCellId = target.id;
      state.selectedPanelId = null;
      state.preview.ratio = applySnappedRatio(state.preview.ratio);
      const cell = topo.cells.find((c) => c.id === target.id);
      const extra = total > 1 ? ` (${index + 1}/${total} — click again to penetrate)` : '';
      updatePickPill(`${getActiveObject().name} · Cell ${cell?.label || target.id}${extra}`);
    } else {
      state.selectedCellId = null;
      state.selectedPanelId = target.id;
      const panel = topo.panels.find((p) => p.id === target.id);
      const extra = total > 1 ? ` (${index + 1}/${total} — click again to cycle)` : '';
      updatePickPill(`${getActiveObject().name} · Panel ${panel?.label || target.id}${extra}`);
    }
    if (hadArm) {
      syncAll();
    } else {
      viewport.updateGuide(topo, state.selectedCellId, state.preview, state.selectedPanelId);
      syncUIOnly();
    }
  },

  onContextMenu({ cellId, x, y }) {
    clearQuickMove();
    const topo = getActiveTopology();
    viewport.clearRailCutPreview();
    state.selectedRailIds = [];
    viewport.setSelectedRails([]);
    state.selectedCellId = cellId;
    state.selectedPanelId = null;
    state.error = '';
    viewport.updateGuide(topo, state.selectedCellId, state.preview, null);
    syncUIOnly();

    const cell = topo.cells.find((c) => c.id === cellId);
    if (!cell) return;
    updatePickPill(`Right-clicked: ${getActiveObject().name} · Cell ${cell.label}`);
    contextMenu.open({
      cellId,
      cellLabel: cell.label || cellId,
      cellBounds: cell.bounds,
      profile: topo.profile,
      preview: { ...state.preview },
      faceJoints: getCellFaceJointSummaries(topo, cellId),
      mergeNeighbors: getMergeableNeighbors(topo, cellId),
      openings: findFramedOpeningsForCell(topo, cellId),
      restorableRails: getRestorableRails(topo),
      defaultMount: state.preview.mount,
      defaultFlushMethod: state.preview.flushMethod || 'insertion_holed',
      defaultMaterialId: state.defaultMaterialId,
      x,
      y,
      canPaste: Boolean(clipboard),
      pasteLabel: getClipboardLabel(),
      historyCount: state.history.length,
    });
  },


  onCanvasContextMenu({ x, y }) {
    contextMenu.openCanvas({
      canPaste: Boolean(clipboard),
      pasteLabel: getClipboardLabel(),
      historyCount: state.history.length,
      x,
      y,
    });
  },

  onPickNode({ nodeId, x, y }) {
    clearQuickMove();
    state.selectedCellId = null;
    state.selectedPanelId = null;
    state.selectedArm = null;
    state.selectedRailIds = [];
    viewport.setSelectedRails([]);
    syncAll();
    const topo = getActiveTopology();
    const node = topo.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const edges = getNodeConnectedEdges(topo, nodeId);
    const pairInfo = getNodeConnectionPairs(topo, nodeId);
    updatePickPill(`${getActiveObject().name} · Node ${node.id}`);
    contextMenu.openNode({
      node,
      edges,
      pairs: pairInfo.pairs,
      groupType: pairInfo.groupType,
      joinShape: pairInfo.shape,
      railPriority: getNodeRailPriority(topo, nodeId),
      restorableRails: getRestorableRails(topo, nodeId),
      openings: findFramedOpeningsForNode(topo, nodeId),
      defaultMount: state.preview.mount,
      defaultMaterialId: state.defaultMaterialId,
      enabledJointTypes: getEnabledJointTypes(topo),
      canCornerInsertion: pairInfo.canCornerInsertion,
      canLBlock: pairInfo.canLBlock,
      canCornerBlock: pairInfo.canCornerBlock,
      x: x + 14,
      y: y + 14,
    });
  },

  onNodeContextMenu({ nodeId, x, y }) {
    clearQuickMove();
    const topo = getActiveTopology();
    const node = topo.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const edges = getNodeConnectedEdges(topo, nodeId);
    const pairInfo = getNodeConnectionPairs(topo, nodeId);
    updatePickPill(`${getActiveObject().name} · Node ${node.id}`);
    contextMenu.openNode({
      node,
      edges,
      pairs: pairInfo.pairs,
      groupType: pairInfo.groupType,
      joinShape: pairInfo.shape,
      railPriority: getNodeRailPriority(topo, nodeId),
      restorableRails: getRestorableRails(topo, nodeId),
      openings: findFramedOpeningsForNode(topo, nodeId),
      defaultMount: state.preview.mount,
      defaultMaterialId: state.defaultMaterialId,
      enabledJointTypes: getEnabledJointTypes(topo),
      canCornerInsertion: pairInfo.canCornerInsertion,
      canLBlock: pairInfo.canLBlock,
      canCornerBlock: pairInfo.canCornerBlock,
      x,
      y,
    });
  },

  onMoveObjectStart() {
    contextMenu.close();
    moveSession = {
      baseSnapshot: snapshotScene(),
      changed: false,
    };
  },

  onMoveObject({ axis, startOffset, delta }) {
    if (!moveSession) return;
    const active = getActiveObject();
    const { offset, snapInfo } = computeMagneticMoveOffset(axis, startOffset, delta);
    if (
      Math.abs(offset.x - active.offset.x) > 0.01 ||
      Math.abs(offset.y - active.offset.y) > 0.01 ||
      Math.abs(offset.z - active.offset.z) > 0.01
    ) {
      active.offset = offset;
      moveSession.changed = true;
    }
    viewport.setActiveOffsetLive(active.offset, snapInfo?.worldPos || null);
    renderObjectBar();
    if (snapInfo) {
      updatePickPill(`🧲 ${snapInfo.label}`);
    } else {
      updatePickPill(`Moving ${active.name}: (${Math.round(active.offset.x)}, ${Math.round(active.offset.y)}, ${Math.round(active.offset.z)})`);
    }
  },

  onMoveObjectEnd() {
    if (moveSession?.changed) {
      pushHistory(moveSession.baseSnapshot);
    }
    moveSession = null;
    syncAll();
  },

  onSnapStatus({ step, sourceNode }) {
    const active = getActiveObject();
    if (step === 'source') {
      updatePickPill(`Snap [1/2]: Click a blue node on ${active.name} (Esc/Right-click cancel)`);
    } else {
      updatePickPill(`Snap [2/2]: Node ${sourceNode.id} picked — click a green target node on another object`);
    }
  },

  onSnapCommit({ sourceNode, targetWorldPos, targetObjectName, targetNodeId }) {
    state.snapModeActive = false;
    const active = getActiveObject();
    pushHistory(snapshotScene());
    active.offset = {
      x: Math.round((targetWorldPos.x - sourceNode.x) * 100) / 100,
      y: Math.round((targetWorldPos.y - sourceNode.y) * 100) / 100,
      z: Math.round((targetWorldPos.z - sourceNode.z) * 100) / 100,
    };
    syncAll();
    updatePickPill(`🧲 Snapped ${active.name} ${sourceNode.id} → ${targetObjectName} ${targetNodeId} (Undo available)`);
  },

  onSnapCancel() {
    state.snapModeActive = false;
    renderObjectBar();
    updatePickPill(`Snap cancelled · Active: ${getActiveObject().name}`);
  },

  onRailDrawStatus({ axis, length, valid }) {
    isAddingRail = true;
    railLenPrompt.show(axis, length); // <-- ADD THIS LINE
    const hint = valid ? 'Click to place rail' : 'Move along X, Y, or Z';
    updatePickPill(`Add Aluminum Rail [${axis.toUpperCase()}]: ${length} mm — ${hint} (Esc/Right-click cancel)`);
  },

  onRailDrawCommit(railSpec) {
    isAddingRail = false; railLengthBuffer = '';
    railLenPrompt.hide(); // <-- ADD THIS LINE
    const ok = runEdit((draft) => {
      addCustomRail(draft, railSpec);
    });
    if (ok) {
      const len = Math.round(railSpec.hi - railSpec.lo);
      updatePickPill(`Added ${railSpec.axis.toUpperCase()} aluminum rail (${len} mm)`);
    }
  },

  onRailDrawCancel() {
    isAddingRail = false; railLengthBuffer = '';
    railLenPrompt.hide(); // <-- ADD THIS LINE
    const cell = getSelectedCell();
    updatePickPill(`Cancelled · Selected: Cell ${cell?.label || ''}`);
  },

  onDrawStatus({ step, clearW, clearH, clearD, valid, reason }) {
    if (step === 'xy') {
      const hint = valid ? 'Click to lock X-Y' : 'Move wider/taller';
      updatePickPill(`Add Cell [1/2 X-Y]: ${clearW}W × ${clearH}H clear — ${hint} (Esc/Right-click cancel)`);
    } else {
      const hint = valid ? 'Click to create cell' : (reason || 'Move along Z depth');
      updatePickPill(`Add Cell [2/2 Z Depth]: ${clearW}W × ${clearD}D × ${clearH}H clear — ${hint} (Esc cancel)`);
    }
  },

  onDrawCommit(bounds) {
    const ok = runEdit((draft) => {
      const { cell } = addCell(draft, bounds);
      return { selectedCellId: cell.id, selectedPanelId: null };
    });
    if (ok) {
      const added = getSelectedCell();
      updatePickPill(`Added Cell ${added?.label || ''} — right-click it to add sheets`);
    }
  },

  onDrawCancel() {
    const cell = getSelectedCell();
    updatePickPill(`Cancelled · Selected: Cell ${cell?.label || ''}`);
  },

  onDragPreview(rawRatio) {
    state.preview.ratio = applySnappedRatio(rawRatio);
    state.error = '';
    viewport.updateGuide(getActiveTopology(), state.selectedCellId, state.preview, state.selectedPanelId);
    sidebar.updatePreviewReadout(getActiveTopology(), state.selectedCellId, state.preview, state.showSplitGuide);
  },

  onDragCellFaceStart(info) {
    clearQuickMove();
    contextMenu.close();
    const baseTopology = cloneTopology(getActiveTopology());
    const cellId = info?.cellId || state.selectedCellId;
    const axis = info?.axis || 'x';
    const side = info?.side || 'max';
    const baseCell = baseTopology.cells.find((c) => c.id === cellId);
    const startCoord = Number.isFinite(info?.startCoord)
      ? info.startCoord
      : baseCell
        ? baseCell.bounds[side === 'max' ? `${axis}1` : `${axis}0`]
        : 0;
    const cellLabel = baseCell?.label || cellId || '';
    const title = `Cell ${cellLabel} · ${side === 'max' ? '+' : '−'}${axis.toUpperCase()}`;
    const secondaryText = formatCellClearDim(baseTopology, cellId, axis);

    dragSession = {
      baseSnapshot: snapshotScene(),
      baseTopology,
      cellId,
      axis,
      side,
      startCoord,
      title,
      changed: false,
      lastTargetCoord: startCoord,
      lastDelta: 0,
      lastSign: side === 'max' ? 1 : -1,
      typedBuffer: '',
      secondaryText,
      clientX: info?.clientX,
      clientY: info?.clientY,
    };

    dragDeltaHud.showDrag({
      title,
      axis,
      delta: 0,
      secondaryText,
      clientX: info?.clientX,
      clientY: info?.clientY,
    });
  },

  onDragCellFace({ cellId, axis, side, rawCoord, delta, clientX, clientY }) {
    if (!dragSession) return;
    dragSession.clientX = clientX;
    dragSession.clientY = clientY;

    if (dragSession.typedBuffer) {
      dragDeltaHud.showDrag({
        title: dragSession.title,
        axis: dragSession.axis,
        delta: dragSession.lastDelta,
        secondaryText: dragSession.secondaryText,
        clientX,
        clientY,
        typedText: dragSession.typedBuffer,
      });
      return;
    }

    const baseTopo = dragSession.baseTopology;
    const baseCell = baseTopo.cells.find((c) => c.id === cellId);
    if (!baseCell) return;

    const p = baseTopo.profile;
    const a0 = `${axis}0`;
    const a1 = `${axis}1`;

    if (Number.isFinite(delta) && Math.abs(delta) > 0.5) {
      dragSession.lastSign = delta < 0 ? -1 : 1;
    }

    let targetCoord;
    if (side === 'max') {
      const rawClear = rawCoord - baseCell.bounds[a0] - p;
      const snappedClear = state.snapMm > 0 ? Math.round(rawClear / state.snapMm) * state.snapMm : rawClear;
      targetCoord = baseCell.bounds[a0] + p + Math.max(p, snappedClear);
    } else {
      const rawClear = baseCell.bounds[a1] - rawCoord - p;
      const snappedClear = state.snapMm > 0 ? Math.round(rawClear / state.snapMm) * state.snapMm : rawClear;
      targetCoord = baseCell.bounds[a1] - p - Math.max(p, snappedClear);
    }

    const proposedDelta = round1(targetCoord - dragSession.startCoord);
    if (Math.abs(targetCoord - dragSession.lastTargetCoord) >= 0.01) {
      applyCellFaceMoveFromSession(dragSession, proposedDelta);
    }

    dragDeltaHud.showDrag({
      title: dragSession.title,
      axis: dragSession.axis,
      delta: dragSession.lastDelta,
      secondaryText: dragSession.secondaryText,
      clientX,
      clientY,
    });
  },

  onDragCellFaceEnd(info) {
    if (!dragSession) return;
    const sess = dragSession;
    dragSession = null;
    const pushedHistory = Boolean(sess.changed && Math.abs(sess.lastDelta) >= 0.01);
    if (pushedHistory) {
      pushHistory(sess.baseSnapshot);
    }
    syncUIOnly();

    quickMoveCtx = {
      kind: 'cell',
      baseSnapshot: sess.baseSnapshot,
      baseTopology: sess.baseTopology,
      cellId: sess.cellId,
      axis: sess.axis,
      side: sess.side,
      startCoord: sess.startCoord,
      title: sess.title,
      lastDelta: sess.lastDelta,
      lastSign: sess.lastSign,
      secondaryText: sess.secondaryText,
      pushedHistory,
      clientX: info?.clientX ?? sess.clientX,
      clientY: info?.clientY ?? sess.clientY,
    };
    dragDeltaHud.pin({
      title: quickMoveCtx.title,
      axis: quickMoveCtx.axis,
      delta: quickMoveCtx.lastDelta,
      secondaryText: quickMoveCtx.secondaryText,
      clientX: quickMoveCtx.clientX,
      clientY: quickMoveCtx.clientY,
      autoFocus: true,
    });
  },
});

// Standalone 2D Object Builder — spawns a brand-new movable 3D object
const editor2d = mountEditor2D(editor2dLayer, {
  onAddObjectTo3D(newTopology) {
    pushHistory(snapshotScene());

    // Place cleanly to the right of existing objects so they don't overlap on spawn
    let maxRight = 0;
    for (const o of state.objects) {
      maxRight = Math.max(maxRight, o.offset.x + o.topology.bounds.width);
    }

    const num = state.nextObjNum++;
    const newObj = {
      id: `obj_${num}`,
      name: `Frame ${num}`,
      offset: { x: Math.round((maxRight + 100) / 10) * 10, y: 0, z: 0 },
      topology: cloneTopology(newTopology),
    };

    state.objects.push(newObj);
    state.activeObjectId = newObj.id;
    state.selectedCellId = newObj.topology.cells[0]?.id || null;
    state.selectedPanelId = null;
    state.moveMode = true;
    state.snapModeActive = false;

    setViewMode('3d');
    syncAll();
    viewport.resetCamera();
    updatePickPill(`Added ${newObj.name} — drag X/Y/Z arrows to move or click 🧲 Snap Node → Node`);
  },
});

function setViewMode(mode) {
  const is2d = mode === '2d';
  const isStudio = mode === 'studio';

  contextMenu.close();
  clearQuickMove();
  viewport.cancelAddCellDraw(true);
  viewport.cancelAddRailDraw(true);
  viewport.cancelNodeSnap(true);
  state.snapModeActive = false;

  const nextRenderMode = isStudio ? 'studio' : 'cad';
  if (state.renderMode !== nextRenderMode) {
    state.renderMode = nextRenderMode;
    viewport.setRenderMode(state.renderMode);
    viewportWrapEl?.classList.toggle('is-studio-mode', isStudio);
    if (studioDock) studioDock.hidden = !isStudio;
  }

  editor2dLayer.hidden = !is2d;
  viewTabBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === mode);
  });

  if (is2d) {
    editor2d.open();
  } else {
    renderObjectBar();
    updatePickPill(
      isStudio
        ? 'Studio Render Mode — orbit/zoom freely, switch finishes & export PNG/GLB (switch back to 3D Studio to modify)'
        : '3D Studio — Right-click rail/node: Sheets & Braces · Ctrl+B: BOM'
    );
  }
}

viewTabBtns.forEach((btn) => {
  btn.addEventListener('click', () => setViewMode(btn.dataset.view));
});

if (studioDock) {
  for (const evt of ['pointerdown', 'mousedown', 'dblclick', 'wheel', 'keydown']) {
    studioDock.addEventListener(evt, (e) => e.stopPropagation());
  }

  studioDock.addEventListener('click', async (e) => {
    e.stopPropagation();

    const finBtn = e.target.closest('[data-studio-finish]');
    if (finBtn) {
      const finish = finBtn.dataset.studioFinish;
      studioDock.querySelectorAll('[data-studio-finish]').forEach((b) =>
        b.classList.toggle('active', b === finBtn)
      );
      viewport.updateStudioSettings({ aluminumFinish: finish });
      return;
    }

    const bgBtn = e.target.closest('[data-studio-bg]');
    if (bgBtn) {
      const backdrop = bgBtn.dataset.studioBg;
      studioDock.querySelectorAll('[data-studio-bg]').forEach((b) =>
        b.classList.toggle('active', b === bgBtn)
      );
      viewport.updateStudioSettings({ backdrop });
      return;
    }

    const expBtn = e.target.closest('[data-studio-export]');
    if (expBtn) {
      const kind = expBtn.dataset.studioExport;
      const frameSlug = (getActiveObject()?.name || 'frame').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      if (kind === 'png2') {
        viewport.exportStudioPNG({ scale: 2, filename: `pietmondrian-${frameSlug}-2x.png` });
        updatePickPill('Exported 2× Studio Render PNG');
      } else if (kind === 'png4') {
        viewport.exportStudioPNG({ scale: 4, filename: `pietmondrian-${frameSlug}-4x.png` });
        updatePickPill('Exported 4× Studio Render PNG');
      } else if (kind === 'glb') {
        expBtn.disabled = true;
        const origText = expBtn.textContent;
        expBtn.textContent = 'Exporting…';
        try {
          await viewport.exportStudioGLB({ filename: `pietmondrian-${frameSlug}.glb` });
          updatePickPill('Exported binary 3D model (.glb)');
        } catch (err) {
          updatePickPill(`GLB export failed: ${err?.message || err}`);
        } finally {
          expBtn.disabled = false;
          expBtn.textContent = origText;
        }
      }
      return;
    }

    if (e.target.closest('[data-studio-reset]')) {
      viewport.resetCamera();
    }
  });

  studioExposureInput?.addEventListener('input', () => {
    const val = Number(studioExposureInput.value);
    if (Number.isFinite(val)) {
      if (studioExposureVal) studioExposureVal.textContent = val.toFixed(2);
      viewport.updateStudioSettings({ exposure: val });
    }
  });

  studioBracesChk?.addEventListener('change', () => {
    viewport.updateStudioSettings({ showBraces: studioBracesChk.checked });
  });
}

const sharedActions = {
  onResizeCell(axis, clearMm, cellId = state.selectedCellId) {
    if (!cellId) return;
    runEdit((draft) => {
      resizeCell(draft, cellId, axis, clearMm);
    });
  },

  onRemoveCell(cellId = state.selectedCellId) {
    if (!cellId) return;
    const ok = runEdit((draft) => {
      removeCell(draft, cellId);
      return {
        selectedCellId: state.selectedCellId === cellId ? null : state.selectedCellId,
        selectedPanelId: null,
      };
    });
    if (ok) {
      const next = getSelectedCell();
      updatePickPill(next ? `Removed cell · Selected: Cell ${next.label}` : 'Removed cell');
    }
  },

  onMerge(targetCellId, sourceCellId = state.selectedCellId) {
    if (!sourceCellId) return;
    viewport.highlightCell(null);
    runEdit((draft) => {
      const { mergedCell } = mergeCells(draft, sourceCellId, targetCellId);
      return { selectedCellId: mergedCell.id, selectedPanelId: null };
    });
  },

  onHoverMergeCell(targetCellId) {
    viewport.highlightCell(targetCellId ? getActiveTopology() : null, targetCellId);
  },

  onMergeOverlay(panelIdA, panelIdB) {
    const ok = runEdit((draft) => {
      const { mergedPanel } = mergeOverlayPanels(draft, panelIdA, panelIdB);
      return { selectedPanelId: mergedPanel.id };
    });
    if (ok) updatePickPill('Merged adjacent coplanar overlay sheets into 1 sheet');
  },

  onSetLegClearance(targetClearanceMm) {
    let result = null;
    const hadRailsSelected = state.selectedRailIds.length > 0;
    const ok = runEdit((draft) => {
      result = setFloorLegClearance(draft, targetClearanceMm);
    });
    if (ok && result) {
      if (hadRailsSelected) {
        const nextLegs = getFloorLegInfo(getActiveTopology()).columnLegEdgeIds;
        state.selectedRailIds = nextLegs;
        viewport.setSelectedRails(nextLegs);
        syncUIOnly();
      }
      const msg =
        result.legClearanceMm > 0
          ? `Set all floor legs to ${result.legClearanceMm} mm clearance${result.healedCount > 0 ? ` (leveled ${result.healedCount} uneven leg)` : ''}`
          : 'Dropped frame flat onto floor base (0 mm leg clearance)';
      updatePickPill(msg);
    }
  },

  onCloseCellHud() {
    state.selectedCellId = null;
    viewport.updateGuide(getActiveTopology(), null, state.preview, state.selectedPanelId);
    syncUIOnly();
  },

  onPreviewChange(patch, cellId = state.selectedCellId) {
    const topo = getActiveTopology();
    const targetCellId = cellId || state.selectedCellId;
    const nextAxis = patch.axis ?? state.preview.axis;
    const nextMount = patch.mount ?? state.preview.mount;
    const nextRatio = patch.ratio ?? state.preview.ratio;
    const nextFlushMethod = patch.flushMethod ?? state.preview.flushMethod ?? 'insertion_holed';

    let finalRatio = nextRatio;
    if (patch.applySnap || patch.axis) {
      const targetCell = topo?.cells.find((c) => c.id === targetCellId);
      if (targetCell) {
        finalRatio = snapSplitRatio(targetCell, nextAxis, nextRatio, topo.profile, state.snapMm);
      }
    }

    state.preview = { axis: nextAxis, mount: nextMount, ratio: finalRatio, flushMethod: nextFlushMethod };
    if (patch.showGuide) {
      setSplitGuideVisible(true);
    }

    state.error = '';
    viewport.updateGuide(topo, targetCellId, state.preview, state.selectedPanelId);
    sidebar.updatePreviewReadout(topo, targetCellId, state.preview, state.showSplitGuide);
    floatingHud.update({
      ...getViewState(),
      getMergeNeighbors: (cid) => getMergeableNeighbors(topo, cid),
    });
    return { ...state.preview };
  },

  onSplit(cellId = state.selectedCellId, overrideOpts = null) {
    const targetCellId = cellId || state.selectedCellId;
    if (!targetCellId) return;
    const axis = overrideOpts?.axis ?? state.preview.axis;
    const ratio = overrideOpts?.ratio ?? state.preview.ratio;
    const mount = overrideOpts?.mount ?? state.preview.mount;
    const flushMethod = overrideOpts?.flushMethod ?? state.preview.flushMethod;
    runEdit((draft) => {
      const res = splitCell(draft, targetCellId, axis, ratio, {
        mount,
        flushMethod,
      });
      state.preview.ratio = 0.5;
      state.selectedArm = null;
      return { selectedCellId: res.cells[0].id, selectedPanelId: null };
    });
  },

  onSelectPanel(panelId) {
    if (panelId) {
      viewport.clearRailCutPreview();
      state.selectedRailIds = [];
      viewport.setSelectedRails([]);
      state.selectedCellId = null;
    }
    state.selectedPanelId = panelId;
    state.error = '';
    const topo = getActiveTopology();
    if (panelId) {
      const panel = topo.panels.find((p) => p.id === panelId);
      updatePickPill(`Selected: Panel ${panel?.label || panelId}`);
    } else {
      updatePickPill('Unselected panel');
    }
    viewport.updateGuide(topo, state.selectedCellId, state.preview, state.selectedPanelId);
    syncUIOnly();
  },

  onPanelMountChange(panelId, mount) {
    state.selectedArm = null;
    runEdit((draft) => {
      if (mount === 'slot') {
        const panel = draft.panels.find((p) => p.id === panelId);
        const jv = validateStructureAndJoints(draft);
        const slotCheck = getPanelSlotBlockers(draft, panel, jv);
        if (!slotCheck.allowed) {
          throw new Error(`Cannot use Slot mount: ${slotCheck.reason}. Use Flush.`);
        }
      }
      setPanelMount(draft, panelId, mount);
    });
  },

  onPanelFlushMethodChange(panelId, method) {
    state.selectedArm = null;
    let converted = 0;
    const ok = runEdit((draft) => {
      const res = setPanelFlushMethod(draft, panelId, method);
      converted = res.convertedCorners || 0;
    });
    if (ok) {
      if (method === 'insertion_holed') {
        updatePickPill(
          converted > 0
            ? `Flush Insertion w/ Hole applied — converted ${converted} corner brace(s)`
            : 'Flush Insertion w/ Hole applied'
        );
      } else {
        updatePickPill(
          method === 'arm_screwed'
            ? 'Added 4 movable Support Arms (Screw Hole) — click any white dot to move or delete'
            : 'Added 4 movable Support Arms (Screwless) — click any white dot to move or delete'
        );
      }
    }
  },

  onPanelMaterialChange(panelId, patch) {
    let switched = false;
    if (patch?.materialId) state.defaultMaterialId = patch.materialId;
    const ok = runEdit((draft) => {
      const res = setPanelMaterial(draft, panelId, patch);
      switched = res.autoSwitchedMount;
    });
    if (ok && switched) {
      updatePickPill('Thickness exceeded T-slot limit — automatically switched panel to Flush');
    }
  },

  onBatchUpdatePanels(panelIds, { mount = null, family = null, thickness = null, colorHex = undefined } = {}) {
    if (!panelIds?.length) return;
    let updatedCount = 0;
    let autoFlushed = 0;
    let skippedMounts = 0;

    const ok = runEdit((draft) => {
      const jv = mount === 'slot' ? validateStructureAndJoints(draft) : null;

      for (const pid of panelIds) {
        const panel = draft.panels.find((p) => p.id === pid && p.enabled !== false);
        if (!panel) continue;
        let touched = false;

        // 1. Apply material family, thickness, and/or acrylic color
        if (family || thickness !== null || colorHex !== undefined) {
          const targetThick =
            thickness !== null
              ? thickness
              : family
                ? family.category === 'unassigned' || !panel.materialId || panel.materialId === 'unassigned'
                  ? family.defaultThickness
                  : panel.thickness || family.defaultThickness
                : panel.thickness;

          let patch = {};
          if (family) {
            const exactPreset = family.presetsByThickness?.get(targetThick);
            patch = {
              materialId: exactPreset || family.defaultPresetId,
              thickness: targetThick,
            };
            state.defaultMaterialId = patch.materialId;
          } else if (thickness !== null) {
            patch = { thickness };
          }
          if (colorHex !== undefined) {
            patch.colorHex = colorHex;
          }
          const res = setPanelMaterial(draft, pid, patch);
          if (res.autoSwitchedMount) autoFlushed += 1;
          touched = true;
        }

        // 2. Apply mount if requested (gracefully skip incompatible panels in batch)
        if (mount) {
          if (mount === 'slot') {
            const slotCheck = getPanelSlotBlockers(draft, panel, jv);
            if (!slotCheck.allowed) {
              skippedMounts += 1;
            } else {
              setPanelMount(draft, pid, 'slot');
              touched = true;
            }
          } else if (mount === 'overlay') {
            if (!canPanelUseOverlay(draft, pid)) {
              skippedMounts += 1;
            } else {
              setPanelMount(draft, pid, 'overlay');
              touched = true;
            }
          } else {
            setPanelMount(draft, pid, mount);
            touched = true;
          }
        }

        if (touched) updatedCount += 1;
      }
    });

    if (ok) {
      const notes = [`Updated ${updatedCount} panel(s)`];
      if (autoFlushed > 0) notes.push(`${autoFlushed} switched Slot→Flush (too thick)`);
      if (skippedMounts > 0) notes.push(`${skippedMounts} mount(s) skipped due to constraints`);
      updatePickPill(`${notes.join(' · ')} (Ctrl+Z to undo)`);
    }
  },

  onBatchDeletePanels(panelIds) {
    if (!panelIds?.length) return;
    const idSet = new Set(panelIds);
    const ok = runEdit((draft) => {
      for (const pid of panelIds) {
        deleteOpeningPanel(draft, pid);
      }
      if (state.selectedPanelId && idSet.has(state.selectedPanelId)) {
        return { selectedPanelId: null };
      }
    });
    if (ok) {
      updatePickPill(`Deleted ${panelIds.length} panel(s) (Ctrl+Z to undo)`);
    }
  },

  onTogglePanel(panelId, enabled) {
    runEdit((draft) => {
      setPanelEnabled(draft, panelId, enabled);
      if (!enabled && state.selectedPanelId === panelId) {
        return { selectedPanelId: null };
      }
    });
  },

  onToggleSplitGuide() {
    setSplitGuideVisible(!state.showSplitGuide);
    syncUIOnly();
  },
};

const hudEl = document.querySelector('#floating-hud');
const floatingHud = mountFloatingHud(hudEl, sharedActions);
makeHudMovable(hudEl);

const panelInspector = mountPanelInspector(document.querySelector('.viewport-wrap'), {
  onSetMaterial(panelId, patch) {
    let switched = false;
    if (patch?.materialId) state.defaultMaterialId = patch.materialId;
    const ok = runEdit((draft) => {
      const res = setPanelMaterial(draft, panelId, patch);
      switched = res.autoSwitchedMount;
    });
    if (ok && switched) {
      updatePickPill('Thickness exceeded T-slot limit — automatically switched panel to Flush');
    }
  },
  onSetMount(panelId, mount) {
    state.selectedArm = null;
    runEdit((draft) => {
      if (mount === 'slot') {
        const panel = draft.panels.find((p) => p.id === panelId);
        const jv = validateStructureAndJoints(draft);
        const slotCheck = getPanelSlotBlockers(draft, panel, jv);
        if (!slotCheck.allowed) {
          throw new Error(`Cannot use Slot mount: ${slotCheck.reason}. Use Flush.`);
        }
      }
      setPanelMount(draft, panelId, mount);
    });
  },
  onSetFlushMethod(panelId, method) {
    sharedActions.onPanelFlushMethodChange(panelId, method);
  },
  onSelectArm(panelId, armId) {
    state.selectedPanelId = panelId;
    state.selectedArm = armId ? { panelId, armId } : null;
    syncAll();
  },
  onMoveArm(panelId, armId, { deltaMm = 0, center = false } = {}) {
    runEdit((draft) => {
      if (center) {
        const panel = draft.panels.find((p) => p.id === panelId);
        const arm = panel?.flushArms?.find((a) => a.id === armId);
        if (arm) arm.pos = 0.5;
      } else {
        moveFlushArm(draft, panelId, armId, { deltaMm, snapMm: 0 });
      }
    });
  },
  onDeleteArm(panelId, armId) {
    state.selectedArm = null;
    const ok = runEdit((draft) => {
      deleteFlushArm(draft, panelId, armId);
    });
    if (ok) updatePickPill('Deleted flush support arm (Ctrl+Z to undo)');
  },
  onAddArm(panelId, side) {
    let addedId = null;
    const ok = runEdit((draft) => {
      const { arm } = addFlushArm(draft, panelId, side);
      addedId = arm.id;
    });
    if (ok && addedId) {
      state.selectedArm = { panelId, armId: addedId };
      syncAll();
      updatePickPill('Added support arm');
    }
  },
  onSetArmScrewed(panelId, armId, screwed) {
    runEdit((draft) => {
      setFlushArmScrewed(draft, panelId, armId, screwed);
    });
  },
  onSetGeometry(panelId, patch) {
    runEdit((draft) => {
      setPanelGeometry(draft, panelId, patch);
    });
  },
  onSetGroup(panelId, groupName) {
    runEdit((draft) => {
      setPanelGroup(draft, [panelId], groupName);
    });
  },
  onMergeOverlay(panelIdA, panelIdB) {
    const ok = runEdit((draft) => {
      const { mergedPanel } = mergeOverlayPanels(draft, panelIdA, panelIdB);
      return { selectedPanelId: mergedPanel.id };
    });
    if (ok) updatePickPill('Merged adjacent coplanar overlay sheets into 1 sheet');
  },
  onDeletePanel(panelId) {
    runEdit((draft) => {
      setPanelEnabled(draft, panelId, false);
      return { selectedPanelId: null };
    });
  },
  onPreviewRailCut(edgeId, newLength, keepSide) {
    if (!edgeId) {
      viewport.clearRailCutPreview();
      return;
    }
    viewport.previewRailCut(edgeId, newLength, keepSide);
  },
  onClose() {
    sharedActions.onSelectPanel(null);
  },
});
const railInspector = mountRailInspector(document.querySelector('.viewport-wrap'), {
  onSelectFullLine(edgeId) {
    state.selectedRailIds = getCollinearRailRun(getActiveTopology(), edgeId);
    viewport.setSelectedRails(state.selectedRailIds);
    syncUIOnly();
    updatePickPill(`Selected full rail run (${state.selectedRailIds.length} segments)`);
  },
  onSelectFloorLegs() {
    const info = getFloorLegInfo(getActiveTopology());
    if (info.columnLegEdgeIds.length === 0) return;
    state.selectedCellId = null;
    state.selectedPanelId = null;
    state.selectedArm = null;
    state.selectedRailIds = [...info.columnLegEdgeIds];
    viewport.setSelectedRails(state.selectedRailIds);
    syncUIOnly();
    updatePickPill(`Selected all ${info.columnLegEdgeIds.length} floor legs`);
  },
  onSetLegClearance(targetClearanceMm) {
    sharedActions.onSetLegClearance(targetClearanceMm);
  },
  onTrimRail(edgeId, newLength, keepSide) {
    viewport.clearRailCutPreview();
    const ok = runEdit((draft) => {
      trimRail(draft, edgeId, newLength, keepSide);
    });
    if (ok) {
      state.selectedRailIds = [];
      viewport.setSelectedRails([]);
      syncUIOnly();
      updatePickPill(`Cut rail to ${newLength} mm`);
    }
  },
  onMoveRails(edgeIds, moveAxis, deltaMm) {
    viewport.clearRailCutPreview();
    let nextSelectedIds = [];
    const ok = runEdit((draft) => {
      const nodeMap = new Map(draft.nodes.map((n) => [n.id, n]));
      const targets = [];
      for (const id of edgeIds) {
        const edge = draft.edges.find((e) => e.id === id);
        if (!edge) continue;
        const a = nodeMap.get(edge.from);
        const b = nodeMap.get(edge.to);
        if (!a || !b) continue;
        const ax = edge.axis;
        const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== ax);
        targets.push({
          axis: ax,
          uAx,
          vAx,
          u: a[uAx] + (moveAxis === uAx ? deltaMm : 0),
          v: a[vAx] + (moveAxis === vAx ? deltaMm : 0),
          lo: Math.min(a[ax], b[ax]) + (moveAxis === ax ? deltaMm : 0),
          hi: Math.max(a[ax], b[ax]) + (moveAxis === ax ? deltaMm : 0),
        });
      }

      moveRails(draft, edgeIds, moveAxis, deltaMm);

      const nextNodes = new Map(draft.nodes.map((n) => [n.id, n]));
      const found = new Set();
      for (const edge of draft.edges) {
        const a = nextNodes.get(edge.from);
        const b = nextNodes.get(edge.to);
        if (!a || !b) continue;
        const lo = Math.min(a[edge.axis], b[edge.axis]);
        const hi = Math.max(a[edge.axis], b[edge.axis]);
        for (const t of targets) {
          if (edge.axis !== t.axis) continue;
          if (Math.abs(a[t.uAx] - t.u) > 0.5 || Math.abs(a[t.vAx] - t.v) > 0.5) continue;
          const overlap = Math.min(hi, t.hi) - Math.max(lo, t.lo);
          if (overlap > 0.5) {
            found.add(edge.id);
            break;
          }
        }
      }
      nextSelectedIds = [...found];
    });

    if (ok) {
      state.selectedRailIds = nextSelectedIds;
      viewport.setSelectedRails(nextSelectedIds);
      syncUIOnly();
    }
  },
  onDeleteRails(edgeIds) {
    viewport.clearRailCutPreview();
    const ok = runEdit((draft) => {
      const nodeMap = new Map(draft.nodes.map((n) => [n.id, n]));
      for (const id of edgeIds) {
        const edge = draft.edges.find((e) => e.id === id);
        if (!edge) continue;
        const a = nodeMap.get(edge.from);
        const b = nodeMap.get(edge.to);
        if (!a || !b) continue;
        const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== edge.axis);
        deleteRail(draft, {
          axis: edge.axis,
          u: a[uAx],
          v: a[vAx],
          lo: Math.min(a[edge.axis], b[edge.axis]),
          hi: Math.max(a[edge.axis], b[edge.axis]),
          cutLength: edge.cutLength,
        });
      }
    });
    if (ok) {
      state.selectedRailIds = [];
      viewport.setSelectedRails([]);
      syncUIOnly();
      updatePickPill(`Deleted ${edgeIds.length} rail(s)`);
    }
  },

  onAddNodeOnRail(edgeId, offsetMm) {
    viewport.clearRailCutPreview();
    const ok = runEdit((draft) => {
      addNodeOnRail(draft, edgeId, offsetMm);
    });
    if (ok) {
      updatePickPill(`Added node at ${offsetMm} mm — right-click the blue dot to add a rail`);
    }
  },
  onPreviewRailCut(edgeId, newLength, keepSide) {
    if (!edgeId) {
      viewport.clearRailCutPreview();
      return;
    }
    viewport.previewRailCut(edgeId, newLength, keepSide);
  },
  onPreviewNodeOnRail(edgeId, offsetMm) {
    if (!edgeId) {
      viewport.clearRailCutPreview();
      return;
    }
    viewport.previewNodeOnRail(edgeId, offsetMm);
  },
  onAddOpening(opening) {
    viewport.highlightOpening(null);
    viewport.clearRailCutPreview();
    const ok = runEdit((draft) => {
      const mount = state.preview.mount === 'none' ? 'flush' : state.preview.mount;
      const { panelId } = addOpeningPanel(draft, opening, {
        mount,
        materialId: state.defaultMaterialId,
      });
      state.selectedRailIds = [];
      return { selectedPanelId: panelId };
    });
    if (ok) {
      viewport.setSelectedRails([]);
      syncUIOnly();
      updatePickPill(`Added sheet (${opening.clearText})`);
    }
  },
  onDeleteOpening(opening) {
    viewport.highlightOpening(null);
    const ok = runEdit((draft) => {
      deleteOpeningPanel(draft, opening);
      return { selectedPanelId: null };
    });
    if (ok) updatePickPill(`Deleted sheet (${opening.clearText})`);
  },
  onHoverOpening(opening, mode) {
    viewport.highlightOpening(opening ? getActiveTopology() : null, opening, mode);
  },
  onClose() {
    viewport.clearRailCutPreview();
    state.selectedRailIds = [];
    viewport.setSelectedRails([]);
    syncUIOnly();
  },
});

const railLenPrompt = mountRailLengthPrompt(document.querySelector('.viewport-wrap'), {
  onCommitLength(len) {
    viewport.commitRailDrawWithLength(len);
  },
});

function computeMovedRailTargets(baseTopology, edgeIds, moveAxis, deltaMm) {
  const nodeMap = new Map((baseTopology.nodes || []).map((n) => [n.id, n]));
  const hp = (baseTopology.profile || 20) / 2;

  // Detect whether moving these rails below hp will cause trimAndSyncBounds to shift all coords
  const targets = [];
  let minMoved = Infinity;
  for (const id of edgeIds) {
    const edge = (baseTopology.edges || []).find((e) => e.id === id);
    if (!edge) continue;
    const a = nodeMap.get(edge.from);
    const b = nodeMap.get(edge.to);
    if (!a || !b) continue;
    const ax = edge.axis;
    const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== ax);
    const t = {
      axis: ax,
      uAx,
      vAx,
      u: a[uAx] + (moveAxis === uAx ? deltaMm : 0),
      v: a[vAx] + (moveAxis === vAx ? deltaMm : 0),
      lo: Math.min(a[ax], b[ax]) + (moveAxis === ax ? deltaMm : 0),
      hi: Math.max(a[ax], b[ax]) + (moveAxis === ax ? deltaMm : 0),
    };
    const movedCoord = moveAxis === ax ? t.lo : moveAxis === uAx ? t.u : t.v;
    minMoved = Math.min(minMoved, movedCoord);
    targets.push(t);
  }

  const originShift = minMoved < hp - 0.01 ? hp - minMoved : 0;
  if (originShift > 0.01) {
    for (const t of targets) {
      if (moveAxis === t.axis) {
        t.lo += originShift;
        t.hi += originShift;
      } else if (moveAxis === t.uAx) {
        t.u += originShift;
      } else if (moveAxis === t.vAx) {
        t.v += originShift;
      }
    }
  }
  return targets;
}

function matchEdgesToTargets(topology, targets) {
  const nextNodes = new Map((topology.nodes || []).map((n) => [n.id, n]));
  const found = new Set();
  for (const edge of topology.edges || []) {
    const a = nextNodes.get(edge.from);
    const b = nextNodes.get(edge.to);
    if (!a || !b) continue;
    const lo = Math.min(a[edge.axis], b[edge.axis]);
    const hi = Math.max(a[edge.axis], b[edge.axis]);
    for (const t of targets) {
      if (edge.axis !== t.axis) continue;
      if (Math.abs(a[t.uAx] - t.u) > 0.5 || Math.abs(a[t.vAx] - t.v) > 0.5) continue;
      const overlap = Math.min(hi, t.hi) - Math.max(lo, t.lo);
      if (overlap > 0.5) {
        found.add(edge.id);
        break;
      }
    }
  }
  return [...found];
}

function applyRailMoveFromSession(sess, deltaMm) {
  const cleanDelta = round1(deltaMm);
  const draft = cloneTopology(sess.baseTopology);
  const targets = computeMovedRailTargets(sess.baseTopology, sess.edgeIds, sess.axis, cleanDelta);
  try {
    if (Math.abs(cleanDelta) >= 0.01) {
      moveRails(draft, sess.edgeIds, sess.axis, cleanDelta);
      state.selectedRailIds = matchEdgesToTargets(draft, targets);
    } else {
      state.selectedRailIds = [...sess.edgeIds];
    }
    sess.lastDelta = cleanDelta;
    sess.changed = Math.abs(cleanDelta) >= 0.01;
    getActiveObject().topology = draft;
    state.error = '';
    syncAll();
    updatePickPill(
      `Moving rail along ${sess.axis.toUpperCase()}: ${cleanDelta >= 0 ? '+' : ''}${cleanDelta} mm`
    );
    return true;
  } catch (err) {
    state.error = err.message || '';
    return false;
  }
}

function applyCellFaceMoveFromSession(sess, deltaMm) {
  const cleanDelta = round1(deltaMm);
  const targetCoord = round1(sess.startCoord + cleanDelta);
  const draft = cloneTopology(sess.baseTopology);
  try {
    if (Math.abs(cleanDelta) >= 0.01) {
      moveCellFace(draft, sess.cellId, sess.axis, sess.side, targetCoord);
    }
    sess.lastTargetCoord = targetCoord;
    sess.lastDelta = cleanDelta;
    sess.changed = Math.abs(cleanDelta) >= 0.01;
    sess.secondaryText = formatCellClearDim(draft, sess.cellId, sess.axis);
    getActiveObject().topology = draft;
    state.error = '';
    syncAll();
    updatePickPill(
      `${sess.title}: ${cleanDelta >= 0 ? '+' : ''}${cleanDelta} mm (${sess.secondaryText})`
    );
    return true;
  } catch (err) {
    state.error = err.message || '';
    return false;
  }
}

const dragDeltaHud = mountDragDeltaHud(document.querySelector('.viewport-wrap'), {
  onLiveInput(rawText) {
    if (!quickMoveCtx) return;
    const val = parseTypedDelta(rawText, quickMoveCtx.lastSign);
    if (val === null) return;
    if (quickMoveCtx.kind === 'rail') {
      applyRailMoveFromSession(quickMoveCtx, val);
    } else if (quickMoveCtx.kind === 'cell') {
      if (applyCellFaceMoveFromSession(quickMoveCtx, val)) {
        dragDeltaHud.updatePinnedSecondary(quickMoveCtx.secondaryText);
      }
    }
  },
  onCommit(rawText) {
    if (!quickMoveCtx) return;
    const ctx = quickMoveCtx;
    const val = parseTypedDelta(rawText, ctx.lastSign);
    if (val === null) {
      clearQuickMove();
      return;
    }
    const ok =
      ctx.kind === 'rail'
        ? applyRailMoveFromSession(ctx, val)
        : applyCellFaceMoveFromSession(ctx, val);
    if (!ok) {
      syncUIOnly();
      return;
    }
    if (!ctx.pushedHistory && Math.abs(val) >= 0.01) {
      pushHistory(ctx.baseSnapshot);
    }
    clearQuickMove();
    syncUIOnly();
    updatePickPill(
      `Moved ${ctx.title}: ${val >= 0 ? '+' : ''}${val} mm${ctx.secondaryText ? ` (${ctx.secondaryText})` : ''}`
    );
  },
  onDismiss() {
    clearQuickMove();
  },
});

const sidebar = mountSidebar(document.querySelector('#sidebar'), {
  ...sharedActions,

  onApplyDims(newDims) {
    runEdit((draft) => {
      resizeCabinet(draft, { ...newDims, snapMm: state.snapMm });
    });
  },

  onApplyTemplate(templateId, opts) {
    applyFurnitureTemplate(templateId, opts);
  },

  onApplyJointKit(kitId) {
    applyProjectJointKit(kitId);
  },

  onOpenJointDatabase() {
    contextMenu.close();
    jointSelectionWin.open();
  },

  onAddCellOpening(openingKey) {
    const topo = getActiveTopology();
    const openings = findFramedOpeningsForCell(topo, state.selectedCellId);
    const op = openings.find((o) => o.key === openingKey);
    if (!op) return;
    const mount = state.preview.mount === 'none' ? 'flush' : state.preview.mount;
    const ok = runEdit((draft) => {
      const res = addOpeningPanel(draft, op, {
        mount,
        flushMethod: state.preview.flushMethod || 'insertion_holed',
        materialId: state.defaultMaterialId || 'unassigned',
      });
      return { selectedPanelId: res?.panel?.id || null };
    });
    if (ok) updatePickPill(`Added sheet to ${op.label}`);
  },

  onDeleteCellOpening(openingKey) {
    const topo = getActiveTopology();
    const openings = findFramedOpeningsForCell(topo, state.selectedCellId);
    const op = openings.find((o) => o.key === openingKey);
    if (!op) return;
    const ok = runEdit((draft) => {
      deleteOpeningPanel(draft, op);
      return { selectedPanelId: null };
    });
    if (ok) updatePickPill(`Removed sheet from ${op.label}`);
  },

  onGroupPanels(panelIds, groupName) {
    if (!panelIds?.length) return;
    const ok = runEdit((draft) => {
      setPanelGroup(draft, panelIds, groupName);
    });
    if (ok) {
      updatePickPill(
        groupName
          ? `Grouped ${panelIds.length} sheet(s) as "${groupName}"`
          : `Cleared group on ${panelIds.length} sheet(s)`
      );
    }
  },

  onSelectCell(cellId) {
    const topo = getActiveTopology();
    viewport.clearRailCutPreview();
    state.selectedRailIds = [];
    viewport.setSelectedRails([]);
    state.selectedCellId = cellId;
    state.selectedPanelId = null;
    state.preview.ratio = applySnappedRatio(state.preview.ratio);
    state.error = '';
    const cell = topo.cells.find((c) => c.id === cellId);
    updatePickPill(`${getActiveObject().name} · Selected: Cell ${cell?.label || cellId}`);
    viewport.updateGuide(topo, state.selectedCellId, state.preview, state.selectedPanelId);
    syncUIOnly();
  },

  onSnapChange(snapMm) {
    state.snapMm = snapMm;
    state.preview.ratio = applySnappedRatio(state.preview.ratio);
    viewport.updateGuide(getActiveTopology(), state.selectedCellId, state.preview, state.selectedPanelId);
    syncUIOnly();
  },

  doUndo() {
    viewport.cancelAddCellDraw(true);
    viewport.cancelAddRailDraw(true);
    viewport.cancelNodeSnap(true);
    railLenPrompt.hide();
    isAddingRail = false;
    railLengthBuffer = '';
    state.snapModeActive = false;
    state.selectedRailIds = [];
    viewport.setSelectedRails([]);
    if (state.history.length === 0) {
      console.warn('Undo called, but state.history is empty');
      return;
    }
    const prev = state.history.pop();
    state.objects = prev.objects;
    state.nextObjNum = prev.nextObjNum;
    state.activeObjectId = prev.activeObjectId;
    state.selectedCellId = prev.selectedCellId;
    state.selectedPanelId = prev.selectedPanelId;
    state.error = '';
    syncAll();
    updatePickPill(`Undid last action (${state.history.length} left)`);
  },

  onResetModel() {
    viewport.cancelAddCellDraw(true);
    viewport.cancelAddRailDraw(true);
    viewport.cancelNodeSnap(true);
    state.snapModeActive = false;
    runEdit((draft) => {
      const fresh = createBoxTopology({
        width: draft.bounds.width,
        depth: draft.bounds.depth,
        height: draft.bounds.height,
        profile: draft.profile,
      });
      Object.assign(draft, fresh);
      return { selectedCellId: 'c0', selectedPanelId: null };
    });
  },

  onViewChange(flags) {
    if (typeof flags.preview === 'boolean') {
      state.showSplitGuide = flags.preview;
    }
    viewport.setVisibility(flags);
    floatingHud.update(getViewState());
  },

  onResetCamera() {
    viewport.resetCamera();
  },

  onOpenBom() {
    contextMenu.close();
    bomPanel.open();
  },
});

const bomPanel = mountBomPanel({
  getFramesData() {
    return {
      activeObjectId: state.activeObjectId,
      objects: state.objects.map((o) => ({
        id: o.id,
        name: o.name,
        topology: o.topology,
        validation: o.id === state.activeObjectId ? state.validation : undefined,
      })),
      slotDepth: state.slotDepth,
      clearance: state.clearance,
    };
  },
  onSetPanelMaterial(frameId, panelId, patch) {
    const obj = state.objects.find((o) => o.id === frameId);
    if (!obj) return;
    if (patch?.materialId) state.defaultMaterialId = patch.materialId;
    pushHistory(snapshotScene());
    const draft = cloneTopology(obj.topology);
    const res = setPanelMaterial(draft, panelId, patch);
    obj.topology = draft;
    syncAll();
    if (res.autoSwitchedMount) {
      updatePickPill('Thickness exceeded T-slot limit — automatically switched panel to Flush');
    }
  },
  onBulkAssignUnassigned(frameIds, materialId) {
    const idSet = new Set(frameIds || []);
    const targets = state.objects.filter((o) => idSet.has(o.id));
    if (targets.length === 0) return;
    state.defaultMaterialId = materialId;
    pushHistory(snapshotScene());
    let changedCount = 0;
    for (const obj of targets) {
      const draft = cloneTopology(obj.topology);
      for (const p of draft.panels || []) {
        if (p.enabled === false) continue;
        if (!p.materialId || p.materialId === 'unassigned') {
          setPanelMaterial(draft, p.id, { materialId });
          changedCount += 1;
        }
      }
      obj.topology = draft;
    }
    syncAll();
    if (changedCount > 0) {
      updatePickPill(`Assigned material to ${changedCount} unassigned sheet(s)`);
    }
  },
});

function applyProjectJointPatch(patch, statusText) {
  contextMenu.close();
  state.selectedRailIds = [];
  viewport.setSelectedRails([]);
  pushHistory(snapshotScene());
  for (const obj of state.objects) {
    const draft = cloneTopology(obj.topology);
    setProjectEnabledJointTypes(draft, patch);
    obj.topology = draft;
  }
  state.error = '';
  syncAll();
  if (statusText) updatePickPill(statusText);
}

function applyProjectJointKit(kitId) {
  const kit = JOINT_KITS.find((k) => k.id === kitId);
  if (!kit) return;
  const enabledMap = getKitEnabledMap(kit.id);
  applyProjectJointPatch(enabledMap, `Joint kit set to "${kit.name}"`);
}

const advancedSettings = mountAdvancedSettings({
  anchorEl: studioColumnEl,
  triggerBtn: advSettingsBtn,
  onSetGlobalPriority(order) {
    const active = getActiveObject();
    const prevKey = getGlobalAxisPriority(active.topology).join('');
    const nextKey = order.join('');
    if (prevKey === nextKey) return;
    contextMenu.close();
    state.selectedRailIds = [];
    viewport.setSelectedRails([]);
    const ok = runEdit((draft) => {
      setGlobalAxisPriority(draft, order);
    });
    if (ok) {
      const label = order.map((a) => a.toUpperCase()).join(' > ');
      updatePickPill(`Global rail priority set to ${label} (${active.name})`);
    }
  },
  onClearNodeOverrides() {
    const active = getActiveObject();
    const count = Object.keys(active.topology.nodePriorities || {}).length;
    if (count === 0) return;
    contextMenu.close();
    state.selectedRailIds = [];
    viewport.setSelectedRails([]);
    const order = getGlobalAxisPriority(active.topology);
    const ok = runEdit((draft) => {
      setGlobalAxisPriority(draft, order, { clearNodeOverrides: true });
    });
    if (ok) {
      updatePickPill(`Cleared ${count} per-node rail override${count === 1 ? '' : 's'}`);
    }
  },
  onSetStockBarLength(lengthMm) {
    const clamped = Math.max(300, Math.min(6000, Math.round(Number(lengthMm) || 2000)));
    contextMenu.close();
    state.selectedRailIds = [];
    viewport.setSelectedRails([]);
    pushHistory(snapshotScene());
    for (const obj of state.objects) {
      const draft = cloneTopology(obj.topology);
      setStockBarLength(draft, clamped);
      obj.topology = draft;
    }
    state.error = '';
    syncAll();
    const extCount = state.validation?.counts?.inline_extender || 0;
    updatePickPill(
      extCount > 0
        ? `Stock bar set to ${clamped} mm · auto-added ${extCount} inline extender(s) (一字条)`
        : `Stock bar length set to ${clamped} mm`
    );
  },
});

const jointSelectionWin = mountJointSelectionWindow({
  onToggleJointType(jointId, enabled) {
    const def = JOINT_CATALOG.find((j) => j.id === jointId);
    const label = def
      ? `${def.name} ${enabled ? 'enabled' : 'disabled'} for project`
      : `Updated project joints`;
    applyProjectJointPatch({ [jointId]: Boolean(enabled) }, label);
  },
  onApplyJointKit(kitId) {
    applyProjectJointKit(kitId);
  },
});

const accessoriesWin = mountAccessoriesWindow({
  onDragMoveClient(clientX, clientY, accId) {
    const def = getAccessoryDef(accId);
    if (def?.placementMode === 'rail_face') {
      const hit = viewport.findRailFaceAtClientPoint(clientX, clientY);
      viewport.highlightRailDropPoint(hit);
      return hit;
    }
    const hit = viewport.findNearestFloorNodeAtClientPoint(clientX, clientY);
    if (hit && hit.distPx <= 140) {
      viewport.highlightAccessoryDropNode(hit.node.id);
      return hit.node;
    }
    viewport.highlightAccessoryDropNode(null);
    return null;
  },
  onDragEnd() {
    viewport.highlightAccessoryDropNode(null);
  },
  onDropAccessoryOnNode(clientX, clientY, accId, extra = {}) {
    const def = getAccessoryDef(accId);
    if (!def) return;
    if (def.placementMode === 'rail_face') {
      const hit = viewport.findRailFaceAtClientPoint(clientX, clientY);
      if (!hit) return;
      const boreMm = Number(extra.boreMm) || 8;
      const ok = runEdit((draft) => {
        addRailAccessory(draft, {
          type: accId,
          boreMm,
          railAxis: hit.railAxis,
          x: hit.x,
          y: hit.y,
          z: hit.z,
          mountAxis: hit.mountAxis,
          mountSign: hit.mountSign,
        });
      });
      if (ok) {
        const tag = accId === 'bar_holder_side' ? `SK${boreMm}` : `SHF${boreMm}`;
        updatePickPill(`Placed ${tag} on ${hit.railAxis.toUpperCase()} rail (${hit.mountSign > 0 ? '+' : '−'}${hit.mountAxis.toUpperCase()} face)`);
      }
      return;
    }

    const hit = viewport.findNearestFloorNodeAtClientPoint(clientX, clientY);
    if (!hit || hit.distPx > 140) return;
    const ok = runEdit((draft) => {
      setNodeAccessory(draft, hit.node.id, accId);
    });
    if (ok) {
      updatePickPill(`Attached ${def.shortLabel} to floor leg ${hit.node.id}`);
    }
  },
  onApplyAllFloorLegs(accId) {
    const def = getAccessoryDef(accId);
    let count = 0;
    const ok = runEdit((draft) => {
      count = applyAccessoryToAllFloorLegs(draft, accId);
    });
    if (ok && def) {
      updatePickPill(`Installed ${def.shortLabel} on all ${count} floor leg(s)`);
    }
  },
  onRemoveRailAccessory(raId) {
    const ok = runEdit((draft) => {
      removeRailAccessory(draft, raId);
    });
    if (ok) updatePickPill('Removed rail bar holder');
  },
  onClearAllAccessories() {
    let removed = 0;
    const ok = runEdit((draft) => {
      removed = applyAccessoryToAllFloorLegs(draft, null) + clearAllRailAccessories(draft);
    });
    if (ok && removed > 0) {
      updatePickPill(`Removed ${removed} accessory unit(s)`);
    }
  },
});

function getViewState() {
  const active = getActiveObject();
  const topo = active.topology;
  return {
    topology: topo,
    bom: state.bom,
    selectedCellId: state.selectedCellId,
    selectedPanelId: state.selectedPanelId,
    activeTemplateId: active.templateId || null,
    mergeNeighbors: getMergeableNeighbors(topo, state.selectedCellId),
    cellOpenings: state.selectedCellId ? findFramedOpeningsForCell(topo, state.selectedCellId) : [],
    getMergeableOverlays: (pid) => getMergeableOverlayPanels(topo, pid),
    legInfo: getFloorLegInfo(topo),
    preview: state.preview,
    showSplitGuide: state.showSplitGuide,
    snapMm: state.snapMm,
    canUndo: state.history.length > 0,
    error: state.error,
  };
}

function updateValidationOverlays() {
  const validation = state.validation;
  if (!validation) return;

  const active = getActiveObject();
  const topo = active.topology;
  const allWarnings = [...new Set([...(topo.warnings || []), ...(validation.warnings || [])])];

  const warnEl = document.querySelector('#warning-banner');
  if (warnEl) {
    warnEl.textContent = allWarnings.join(' ');
    warnEl.hidden = allWarnings.length === 0;
  }

  const details = validation.unconnectedDetails || [];
  if (details.length > 0) {
    const zeroList = details.filter((d) => d.allDeleted).map((d) => d.nodeId);
    const partialList = details.filter((d) => !d.allDeleted).map((d) => d.nodeId);
    const parts = [];
    if (zeroList.length > 0) {
      parts.push(`<strong>All joints deleted</strong> at ${zeroList.join(', ')}`);
    }
    if (partialList.length > 0) {
      parts.push(`<strong>Unconnected rails</strong> at ${partialList.join(', ')}`);
    }
    floatingWarnText.innerHTML = `⚠ [${active.name}] ${parts.join(' · ')} — right-click a red <strong>!</strong> node to connect rails.`;
    floatingWarnFixBtn.textContent = 'Auto-Fix Nodes';
    floatingWarnFixBtn.hidden = false;
    floatingWarnBanner.hidden = false;
  } else if (allWarnings.length > 0) {
    const hasClashes = (validation.bracePanelCollisions?.length || 0) > 0;
    const hasFlushIssues = (validation.flushIssuesByPanelId?.size || 0) > 0;
    const canFix = hasClashes || hasFlushIssues;
    floatingWarnText.textContent = `⚠ [${active.name}] ${allWarnings[0]}`;
    floatingWarnFixBtn.textContent = canFix ? 'Auto-Fix Clashes' : 'Auto-Fix Nodes';
    floatingWarnFixBtn.hidden = !canFix;
    floatingWarnBanner.hidden = false;
  } else {
    floatingWarnBanner.hidden = true;
  }

  const bomEl = document.querySelector('#bom-extrusions');
  if (bomEl && !bomEl.textContent.includes('\n\nJoints:')) {
    const {
      inner_brace = 0,
      insertion = 0,
      insertion_holed = 0,
      corner_insertion = 0,
      outer_brace = 0,
      l_block = 0,
      corner_block = 0,
    } = validation.counts;
    const { corner, tee, cross } = validation.outerShapes;
    const extras = [];
    if (corner_insertion > 0) extras.push(`${corner_insertion} 3-way insert`);
    if (l_block > 0) extras.push(`${l_block} L-block`);
    if (corner_block > 0) extras.push(`${corner_block} corner-block`);
    const extraStr = extras.length ? ` · ${extras.join(' · ')}` : '';
    const multiNote = state.objects.length > 1 ? `\n(Active: ${active.name} · ${state.objects.length} objects in scene)` : '';
    bomEl.textContent += `\n\nJoints: ${inner_brace} inner · ${insertion + insertion_holed} insert · ${outer_brace} outer (L:${corner} T:${tee} X:${cross})${extraStr}${multiNote}`;
  }
}


function doUndo() {
  clearQuickMove();
  viewport.cancelAddCellDraw(true);
  viewport.cancelAddRailDraw(true);
  viewport.cancelNodeSnap(true);
  railLenPrompt.hide();
  isAddingRail = false;
  railLengthBuffer = '';
  state.snapModeActive = false;
  state.selectedRailIds = [];
  viewport.setSelectedRails([]);
  if (state.history.length === 0) return;
  const prev = state.history.pop();
  state.objects = prev.objects;
  state.nextObjNum = prev.nextObjNum;
  state.activeObjectId = prev.activeObjectId;
  state.selectedCellId = prev.selectedCellId;
  state.selectedPanelId = prev.selectedPanelId;
  state.error = '';
  syncAll();
  updatePickPill(`Undid last action (${state.history.length} left)`);
}
function syncUIOnly() {
  renderObjectBar();
  const vs = getViewState();
  const overlayAllowed = state.selectedPanelId
    ? canPanelUseOverlay(vs.topology, state.selectedPanelId)
    : false;
  const slotBlockedReason = state.selectedPanelId
    ? state.validation?.slotBlockedById?.get(state.selectedPanelId) || ''
    : '';

  sidebar.update(vs);
  floatingHud.update({
    ...vs,
    getMergeNeighbors: (cid) => getMergeableNeighbors(vs.topology, cid),
  });
  panelInspector.update({
    topology: vs.topology,
    selectedPanelId: state.selectedPanelId,
    selectedArm: state.selectedArm,
    getMergeableOverlays: (pid) => getMergeableOverlayPanels(vs.topology, pid),
    getOverlayAllowed: (pid) => canPanelUseOverlay(vs.topology, pid),
    getSlotBlockedReason: (pid) => state.validation?.slotBlockedById?.get(pid) || '',
    validation: state.validation,
    slotDepth: state.slotDepth,
    clearance: state.clearance,
  });
  updateValidationOverlays();
  railInspector.update({
    topology: vs.topology,
    selectedRailIds: state.selectedRailIds,
    getOpenings: (rids) => findFramedOpeningsForRails(vs.topology, rids),
    legInfo: vs.legInfo,
    snapMm: state.snapMm,
  });
  const activeObj = getActiveObject();
  advancedSettings.update({
    frameName: activeObj.name,
    axisPriority: getGlobalAxisPriority(vs.topology),
    nodeOverrideCount: Object.keys(vs.topology.nodePriorities || {}).length,
    stockBarLengthMm: getStockBarLength(vs.topology),
    extenderCount: state.validation?.counts?.inline_extender || 0,
  });
  jointSelectionWin.update({
    profile: vs.topology?.profile || 20,
    enabledJointTypes: getEnabledJointTypes(vs.topology),
  });
  accessoriesWin.update({
    frameName: activeObj.name,
    topology: vs.topology,
  });
}

function syncAll() {
  const active = getActiveObject();
  const topology = active.topology;

if (
    state.selectedCellId &&
    !topology.cells.some((c) => c.id === state.selectedCellId)
  ) {
    state.selectedCellId = null;
  }

  if (
    state.selectedPanelId &&
    !topology.panels.some((p) => p.id === state.selectedPanelId && p.enabled !== false)
  ) {
    state.selectedPanelId = null;
  }

  if (state.selectedArm) {
    const armPanel = topology.panels.find(
      (p) => p.id === state.selectedArm.panelId && p.enabled !== false && p.mount === 'flush'
    );
    if (!armPanel || !(armPanel.flushArms || []).some((a) => a.id === state.selectedArm.armId)) {
      state.selectedArm = null;
    }
  }

  state.preview.ratio = applySnappedRatio(state.preview.ratio);
  state.validation = validateStructureAndJoints(topology);
  const panelCheck = validatePanelsAndBraces(topology, state.validation, { clearance: state.clearance });
  state.validation.collidingPanelIds = panelCheck.collidingPanelIds;
  state.validation.bracePanelCollisions = panelCheck.bracePanelCollisions;
  state.validation.slotBlockedById = panelCheck.slotBlockedById;
  state.validation.flushIssuesByPanelId = panelCheck.flushIssuesByPanelId;
  state.validation.warnings = [...new Set([...(state.validation.warnings || []), ...panelCheck.warnings])];
  state.bom = generateBOM(topology, { slotDepth: state.slotDepth, clearance: state.clearance });
  state.bom.jointSummary = state.validation;

  viewport.renderModel(topology, {
    selectedCellId: state.selectedCellId,
    selectedPanelId: state.selectedPanelId,
    selectedArm: state.selectedArm,
    preview: state.preview,
    slotDepth: state.slotDepth,
    clearance: state.clearance,
    validation: state.validation,
    offset: active.offset,
    otherObjects: getOtherObjects(),
    moveMode: state.moveMode,
  });

  viewport.setSelectedRails(state.selectedRailIds);
  syncUIOnly();
  bomPanel.refresh();
}

syncAll();

let activeConfirmModal = null;

function closeConfirmModal() {
  if (!activeConfirmModal) return;
  activeConfirmModal.remove();
  activeConfirmModal = null;
}

function openCellDeleteConfirm(cell, topology, onConfirm) {
  closeConfirmModal();
  const b = cell.bounds;
  const p = topology.profile;
  const cw = round1(b.x1 - b.x0 - p);
  const cd = round1(b.z1 - b.z0 - p);
  const ch = round1(b.y1 - b.y0 - p);

  const backdrop = document.createElement('div');
  backdrop.style.cssText =
    'position:fixed;inset:0;z-index:1300;background:rgba(17,17,17,0.38);display:flex;align-items:center;justify-content:center;';
  backdrop.innerHTML = `
    <div role="dialog" aria-modal="true" style="width:min(360px,92vw);background:var(--blue-bg,#eef3fe);color:var(--ink,#111);border:1px solid #111;border-top:4px solid var(--blue,#1d4ed8);box-shadow:4px 4px 0 rgba(17,17,17,0.16);padding:16px 18px;font-family:var(--font-sans,'Helvetica Neue',Helvetica,sans-serif);">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--red,#e03c24);margin-bottom:6px;">Remove Cell ${cell.label || cell.id}?</div>
      <div style="font-size:12.5px;color:var(--ink-2,#52514c);line-height:1.45;margin-bottom:14px;">
        Delete <strong>Cell ${cell.label || cell.id}</strong> (<span style="font-family:var(--font-mono,monospace);">${cw}W × ${cd}D × ${ch}H mm</span> clear) and its unshared rails?<br/>
        <span style="font-size:11px;color:var(--ink-3,#85837c);">You can undo with Ctrl+Z.</span>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" data-confirm-cancel="1" style="padding:6px 12px;border:1px solid var(--rule-strong,#bebbb0);background:var(--surface,#fff);color:var(--ink,#111);font-size:11.5px;font-weight:600;cursor:pointer;">Cancel (Esc)</button>
        <button type="button" data-confirm-ok="1" style="padding:6px 12px;border:1px solid var(--red,#e03c24);background:var(--red,#e03c24);color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;">Delete Cell (Enter)</button>
      </div>
    </div>
  `;

  for (const evt of ['pointerdown', 'mousedown', 'dblclick', 'wheel']) {
    backdrop.addEventListener(evt, (ev) => ev.stopPropagation());
  }
  backdrop.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (ev.target === backdrop || ev.target.closest('[data-confirm-cancel]')) {
      closeConfirmModal();
    } else if (ev.target.closest('[data-confirm-ok]')) {
      closeConfirmModal();
      onConfirm?.();
    }
  });

  document.body.appendChild(backdrop);
  activeConfirmModal = backdrop;
  backdrop.querySelector('[data-confirm-ok]')?.focus();
}

function deleteSelectedRailsByIds(edgeIds) {
  if (!edgeIds?.length) return;
  viewport.clearRailCutPreview();
  const count = edgeIds.length;
  const ok = runEdit((draft) => {
    // Snapshot all target rail coordinate specs BEFORE deleting so edge renumbering never skips rails
    const nodeMap = new Map(draft.nodes.map((n) => [n.id, n]));
    const specs = [];
    for (const id of edgeIds) {
      const edge = draft.edges.find((ed) => ed.id === id);
      if (!edge) continue;
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      if (!a || !b) continue;
      const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== edge.axis);
      specs.push({
        axis: edge.axis,
        u: a[uAx],
        v: a[vAx],
        lo: Math.min(a[edge.axis], b[edge.axis]),
        hi: Math.max(a[edge.axis], b[edge.axis]),
        cutLength: edge.cutLength,
      });
    }
    for (const sp of specs) {
      deleteRail(draft, sp);
    }
  });
  if (ok) {
    state.selectedRailIds = [];
    viewport.setSelectedRails([]);
    syncUIOnly();
    updatePickPill(`Deleted ${count} rail(s) (Ctrl+Z to undo)`);
  }
}

function deleteCurrentSelection() {
  contextMenu.close();
  clearQuickMove();

  // 0. Selected flush support arm -> delete immediately
  if (state.selectedArm) {
    const { panelId, armId } = state.selectedArm;
    state.selectedArm = null;
    const ok = runEdit((draft) => {
      deleteFlushArm(draft, panelId, armId);
    });
    if (ok) {
      updatePickPill('Deleted flush support arm (Ctrl+Z to undo)');
    }
    return;
  }

  // 1. Selected rail(s) -> delete immediately
  if (state.selectedRailIds.length > 0) {
    deleteSelectedRailsByIds([...state.selectedRailIds]);
    return;
  }

  const topo = getActiveTopology();

  // 2. Selected panel -> delete immediately
  if (state.selectedPanelId) {
    const targetPanel = topo.panels.find((p) => p.id === state.selectedPanelId);
    const label = targetPanel?.label || state.selectedPanelId;
    const panelId = state.selectedPanelId;
    const ok = runEdit((draft) => {
      deleteOpeningPanel(draft, panelId);
      return { selectedPanelId: null };
    });
    if (ok) {
      updatePickPill(`Deleted Panel ${label} (Ctrl+Z to undo)`);
    }
    return;
  }

  // 3. Selected cell -> ask confirmation first
  if (state.selectedCellId) {
    if (topo.cells.length <= 1) {
      updatePickPill('Cannot delete the last remaining cell.');
      return;
    }
    const cell = topo.cells.find((c) => c.id === state.selectedCellId);
    if (!cell) return;
    openCellDeleteConfirm(cell, topo, () => {
      sharedActions.onRemoveCell();
    });
  }
}

window.addEventListener('keydown', (e) => {
  if (activeConfirmModal) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeConfirmModal();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const okBtn = activeConfirmModal.querySelector('[data-confirm-ok]');
      okBtn?.click();
    }
    return;
  }

  const tag = document.activeElement?.tagName;
  const typingInInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

  // 0. Live numeric typing while dragging a rail or cell face arrow
  const activeDrag = railDragSession || dragSession;
  if (activeDrag && !typingInInput) {
    const isRailDrag = activeDrag === railDragSession;
    const isDigitOrSign =
      (e.key >= '0' && e.key <= '9') ||
      e.key === '-' ||
      e.key === '+' ||
      e.key === '.';

    if (isDigitOrSign) {
      e.preventDefault();
      if ((e.key === '-' || e.key === '+') && activeDrag.typedBuffer.length > 0) {
        activeDrag.typedBuffer = e.key + activeDrag.typedBuffer.replace(/^[+-]/, '');
      } else if (e.key === '.' && activeDrag.typedBuffer.includes('.')) {
        return;
      } else {
        activeDrag.typedBuffer += e.key;
      }
      const parsed = parseTypedDelta(activeDrag.typedBuffer, activeDrag.lastSign);
      if (parsed !== null) {
        if (isRailDrag) applyRailMoveFromSession(activeDrag, parsed);
        else applyCellFaceMoveFromSession(activeDrag, parsed);
      }
      dragDeltaHud.showDrag({
        title: activeDrag.title,
        axis: activeDrag.axis,
        delta: activeDrag.lastDelta,
        secondaryText: activeDrag.secondaryText || '',
        clientX: activeDrag.clientX,
        clientY: activeDrag.clientY,
        typedText: activeDrag.typedBuffer,
      });
      return;
    }

    if (e.key === 'Backspace') {
      e.preventDefault();
      activeDrag.typedBuffer = activeDrag.typedBuffer.slice(0, -1);
      const parsed = parseTypedDelta(activeDrag.typedBuffer, activeDrag.lastSign);
      if (parsed !== null) {
        if (isRailDrag) applyRailMoveFromSession(activeDrag, parsed);
        else applyCellFaceMoveFromSession(activeDrag, parsed);
      }
      dragDeltaHud.showDrag({
        title: activeDrag.title,
        axis: activeDrag.axis,
        delta: activeDrag.lastDelta,
        secondaryText: activeDrag.secondaryText || '',
        clientX: activeDrag.clientX,
        clientY: activeDrag.clientY,
        typedText: activeDrag.typedBuffer,
      });
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const targetVal =
        activeDrag.typedBuffer.length > 0
          ? parseTypedDelta(activeDrag.typedBuffer, activeDrag.lastSign)
          : activeDrag.lastDelta;
      if (targetVal !== null) {
        const ok = isRailDrag
          ? applyRailMoveFromSession(activeDrag, targetVal)
          : applyCellFaceMoveFromSession(activeDrag, targetVal);
        if (ok && Math.abs(targetVal) >= 0.01) {
          pushHistory(activeDrag.baseSnapshot);
        }
      }
      if (isRailDrag) {
        railDragSession = null;
      } else {
        dragSession = null;
      }
      viewport.finishActiveDrag();
      clearQuickMove();
      syncAll();
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      getActiveObject().topology = cloneTopology(activeDrag.baseTopology);
      if (isRailDrag) {
        state.selectedRailIds = [...activeDrag.edgeIds];
        railDragSession = null;
      } else {
        dragSession = null;
      }
      viewport.finishActiveDrag();
      clearQuickMove();
      state.error = '';
      syncAll();
      updatePickPill('Cancelled drag');
      return;
    }
  }

  // 1. Direct number typing while adding a rail (e.g. type "350" + Enter)
  // 1. Direct number typing while adding a rail (e.g. type "350" + Enter)
  if (isAddingRail && !typingInInput) {
    if (e.key >= '0' && e.key <= '9') {
      e.preventDefault();
      railLengthBuffer += e.key;
      const num = Number(railLengthBuffer);
      const inp = document.querySelector('#rlp-input');
      if (inp) inp.value = railLengthBuffer;
      if (num > 0) viewport.previewRailDrawLength(num); // <-- added
      updatePickPill(`Add Rail length: ${num} mm — press Enter to place (Backspace to edit)`);
      return;
    }
    if (e.key === 'Backspace' && railLengthBuffer.length > 0) {
      e.preventDefault();
      railLengthBuffer = railLengthBuffer.slice(0, -1);
      const inp = document.querySelector('#rlp-input');
      if (inp) inp.value = railLengthBuffer;
      const num = Number(railLengthBuffer); // <-- added
      if (num > 0) viewport.previewRailDrawLength(num); // <-- added
      return;
    }
    if (e.key === 'Enter' && railLengthBuffer.length > 0) {
      e.preventDefault();
      const num = Number(railLengthBuffer);
      railLengthBuffer = '';
      if (num > 0) viewport.commitRailDrawWithLength(num);
      return;
    }
  }


  if (typingInInput) return;

  if (e.key === 'Escape' && isTemplateMenuOpen) {
    e.preventDefault();
    closeTemplateMenu();
    return;
  }

  if (e.key === 'Escape' && jointSelectionWin.isOpen()) {
    e.preventDefault();
    jointSelectionWin.close();
    return;
  }
  if (e.key === 'Escape' && accessoriesWin.isOpen()) {
    e.preventDefault();
    accessoriesWin.close();
    return;
  }
  if (e.key === 'Escape' && advancedSettings.isOpen()) {
    e.preventDefault();
    advancedSettings.close();
    return;
  }

  // 1.5 Delete / Backspace -> Delete selected Rail(s), Panel, or Cell (with confirmation for Cell)
  if (
    (e.key === 'Delete' || e.key === 'Backspace') &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    editor2dLayer.hidden &&
    !bomPanel.isOpen() &&
    state.renderMode === 'cad'
  ) {
    if (state.selectedArm || state.selectedRailIds.length > 0 || state.selectedPanelId || state.selectedCellId) {
      e.preventDefault();
      deleteCurrentSelection();
      return;
    }
  }

  // 2. Ctrl+B -> Toggle Workshop BOM & Cut List
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b') {
    e.preventDefault();
    contextMenu.close();
    bomPanel.toggle();
    return;
  }

  // 3. Ctrl+Z -> Undo
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    doUndo();
    return;
  }

  // 3. Ctrl+C -> Copy selected rails (or whole active frame if no rails selected)
  // 3. Ctrl+C -> Copy selected rails (or whole active frame if no rails selected)
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
    e.preventDefault();
    copyToClipboard('auto');
    return;
  }

  // 4. Ctrl+V -> Paste copied rails or frame
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
    if (!clipboard) return;
    e.preventDefault();
    pasteFromClipboard();
  }
});