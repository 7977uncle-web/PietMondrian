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
  addOpeningPanel,
  deleteOpeningPanel,
  getNodeRailPriority,
  setNodeRailPriority,
} from './core/topology.js';
import {
  getNodeConnectionPairs,
  setJointConnectionType,
  setNodePairConnectionType,
  getCellFaceJointSummaries,
  setCellFaceConnectionType,
  validateStructureAndJoints,
} from './core/joints.js';
import { mountViewport3D } from './render/viewport3d.js';
import { mountSidebar, mountFloatingHud } from './ui/controls.js';
import { mountContextMenu } from './ui/contextMenu.js';
import { mountEditor2D } from './ui/editor2d.js';
import { validatePanelsAndBraces, getPanelSlotBlockers } from './core/panels.js';
import { mountPanelInspector } from './ui/panelInspector.js';
import { mountRailInspector, mountRailLengthPrompt } from './ui/railInspector.js';
import { mountBomPanel } from './ui/bomPanel.js';
import { installCustomSelects } from './ui/customSelect.js';

installCustomSelects();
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
        </div>
        <footer class="status-bar">
          <div id="pick-pill" class="status-cell status-msg">Right-click rail/node: Add/Delete Sheets &amp; Braces · Right-click cell: Merge &amp; Face Connections</div>
          <div id="obj-coords" class="status-cell status-coords">X 0 · Y 0 · Z 0</div>
          <div class="status-cell status-hint">Click: Select · Move: Drag X/Y/Z · Snap: Align Nodes · Dbl-Click: Clear</div>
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
const editor2dLayer = document.querySelector('#editor2d-layer');
const viewTabBtns = document.querySelectorAll('#view-tabs [data-view]');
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
  const topo = createBoxTopology({ width: 600, depth: 400, height: 800, profile: 20 });
  splitCell(topo, 'c0', 'x', 240 / 580, { mount: 'slot' });
  splitCell(topo, 'c0_R', 'y', 500 / 780, { mount: 'flush' });
  splitCell(topo, 'c0_L', 'y', 280 / 780, { mount: 'overlay' });
  return topo;
}

const initialObj = {
  id: 'obj_1',
  name: 'Frame 1',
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
  history: [],
  selectedCellId: 'c0_R_T',
  selectedPanelId: null,
  showSplitGuide: false,
  preview: { axis: 'y', ratio: 0.5, mount: 'flush' },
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

function renderObjectBar() {
  const active = getActiveObject();
  const multi = state.objects.length > 1;
  const pos = active.offset;

  objectBar.innerHTML = `
    <div class="obj-frames-group">
      ${state.objects
        .map(
          (o) => `
          <button type="button" class="obj-chip ${o.id === active.id ? 'active' : ''}" data-select-obj="${o.id}">
            <span>${o.name}</span>
            ${multi ? `<span class="obj-chip-del" data-del-obj="${o.id}" title="Delete ${o.name}">×</span>` : ''}
          </button>`
        )
        .join('')}
    </div>
    <div class="obj-tools-group">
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

objectBar.addEventListener('click', (e) => {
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

const contextMenu = mountContextMenu({
  onHoverFace(info) {
    if (!info) viewport.highlightCellFace(null);
    else viewport.highlightCellFace(getActiveTopology(), info.cellId, info.faceKey, info.mode);
  },
  onAddOpening(opening, mount, materialId) {
    viewport.highlightOpening(null);
    viewport.clearRailCutPreview();
    if (materialId) state.defaultMaterialId = materialId;
    const ok = runEdit((draft) => {
      const { panelId } = addOpeningPanel(draft, opening, {
        mount,
        materialId: materialId || state.defaultMaterialId,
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
    runEdit((draft) => {
      setJointConnectionType(draft, nodeId, type);
    });
    return getNodeConnectionPairs(getActiveTopology(), nodeId);
  },
  onSetPairJointType(nodeId, targetPairKey, type) {
    runEdit((draft) => {
      setNodePairConnectionType(draft, nodeId, targetPairKey, type);
    });
    return getNodeConnectionPairs(getActiveTopology(), nodeId);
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
    state.selectedCellId = null;
    viewport.setSelectedRails([]);
    syncAll();
    updatePickPill('Unselected all');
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
  if (brokenIds.length === 0 && clashes.length === 0) return;
  contextMenu.close();

  let switchedCorners = 0;
  let switchedPanels = 0;

  const ok = runEdit((draft) => {
    for (const nodeId of brokenIds) {
      setJointConnectionType(draft, nodeId, 'default');
    }

    const flushedPanels = new Set();
    for (const c of clashes) {
      if (c.kind === 'insertion_slot_panel') {
        if (!flushedPanels.has(c.panelId)) {
          const panel = draft.panels.find((p) => p.id === c.panelId);
          if (panel && panel.mount !== 'flush') {
            setPanelMount(draft, c.panelId, 'flush');
            flushedPanels.add(c.panelId);
            switchedPanels += 1;
          }
        }
        continue;
      }

      setNodePairConnectionType(draft, c.nodeId, c.pairKey, 'insertion');
      switchedCorners += 1;

      if (c.kind === 'inner_brace_panel' && !flushedPanels.has(c.panelId)) {
        const panel = draft.panels.find((p) => p.id === c.panelId);
        if (panel && panel.mount === 'slot') {
          setPanelMount(draft, c.panelId, 'flush');
          flushedPanels.add(c.panelId);
          switchedPanels += 1;
        }
      }
    }
  });

  if (ok) {
    const notes = [];
    if (brokenIds.length > 0) notes.push(`repaired ${brokenIds.length} node(s)`);
    if (switchedCorners > 0) notes.push(`switched ${switchedCorners} corner(s) to Insertion`);
    if (switchedPanels > 0) notes.push(`switched ${switchedPanels} Slot panel(s) to Flush`);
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
    sharedActions.onSelectPanel(panelId);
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
    viewport.updateGuide(topo, state.selectedCellId, state.preview, state.selectedPanelId);
    syncUIOnly();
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
      faceJoints: getCellFaceJointSummaries(topo, cellId),
      mergeNeighbors: getMergeableNeighbors(topo, cellId),
      restorableRails: getRestorableRails(topo),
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
  contextMenu.close();
  viewport.cancelAddCellDraw(true);
  viewport.cancelAddRailDraw(true);
  viewport.cancelNodeSnap(true);
  state.snapModeActive = false;

  editor2dLayer.hidden = !is2d;
  viewTabBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === mode);
  });
  if (is2d) editor2d.open();
  else renderObjectBar();
}

viewTabBtns.forEach((btn) => {
  btn.addEventListener('click', () => setViewMode(btn.dataset.view));
});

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
    runEdit((draft) => {
      const { mergedCell } = mergeCells(draft, sourceCellId, targetCellId);
      return { selectedCellId: mergedCell.id, selectedPanelId: null };
    });
  },

  onCloseCellHud() {
    state.selectedCellId = null;
    viewport.updateGuide(getActiveTopology(), null, state.preview, state.selectedPanelId);
    syncUIOnly();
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

  onBatchUpdatePanels(panelIds, { mount = null, family = null, thickness = null } = {}) {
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

        // 1. Apply material family and/or thickness
        if (family || thickness !== null) {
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

  onPreviewChange(patch) {
    const nextAxis = patch.axis ?? state.preview.axis;
    const nextMount = patch.mount ?? state.preview.mount;
    const nextRatio = patch.ratio ?? state.preview.ratio;

    state.preview = { axis: nextAxis, mount: nextMount, ratio: nextRatio };
    if (patch.applySnap || patch.axis) {
      state.preview.ratio = applySnappedRatio(nextRatio);
    }
    if (patch.showGuide) {
      setSplitGuideVisible(true);
    }

    state.error = '';
    const topo = getActiveTopology();
    viewport.updateGuide(topo, state.selectedCellId, state.preview, state.selectedPanelId);
    sidebar.updatePreviewReadout(topo, state.selectedCellId, state.preview, state.showSplitGuide);
    floatingHud.update(getViewState());
  },

  onSnapChange(snapMm) {
    state.snapMm = snapMm;
    state.preview.ratio = applySnappedRatio(state.preview.ratio);
    viewport.updateGuide(getActiveTopology(), state.selectedCellId, state.preview, state.selectedPanelId);
    syncUIOnly();
  },

  onSplit() {
    if (!state.selectedCellId) return;
    runEdit((draft) => {
      const res = splitCell(draft, state.selectedCellId, state.preview.axis, state.preview.ratio, {
        mount: state.preview.mount,
      });
      state.preview.ratio = 0.5;
      return { selectedCellId: res.cells[0].id, selectedPanelId: null };
    });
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

function getViewState() {
  const topo = getActiveTopology();
  return {
    topology: topo,
    bom: state.bom,
    selectedCellId: state.selectedCellId,
    selectedPanelId: state.selectedPanelId,
    mergeNeighbors: getMergeableNeighbors(topo, state.selectedCellId),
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
    floatingWarnText.textContent = `⚠ [${active.name}] ${allWarnings[0]}`;
    floatingWarnFixBtn.textContent = hasClashes ? 'Auto-Fix Clashes' : 'Auto-Fix Nodes';
    floatingWarnFixBtn.hidden = !hasClashes;
    floatingWarnBanner.hidden = false;
  } else {
    floatingWarnBanner.hidden = true;
  }

  const bomEl = document.querySelector('#bom-extrusions');
  if (bomEl && !bomEl.textContent.includes('\n\nJoints:')) {
    const { inner_brace, insertion, outer_brace } = validation.counts;
    const { corner, tee, cross } = validation.outerShapes;
    const multiNote = state.objects.length > 1 ? `\n(Active: ${active.name} · ${state.objects.length} objects in scene)` : '';
    bomEl.textContent += `\n\nJoints: ${inner_brace} inner · ${insertion} insert · ${outer_brace} outer (L:${corner} T:${tee} X:${cross})${multiNote}`;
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
    snapMm: state.snapMm,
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

  state.preview.ratio = applySnappedRatio(state.preview.ratio);
  state.validation = validateStructureAndJoints(topology);
  const panelCheck = validatePanelsAndBraces(topology, state.validation, { clearance: state.clearance });
  state.validation.collidingPanelIds = panelCheck.collidingPanelIds;
  state.validation.bracePanelCollisions = panelCheck.bracePanelCollisions;
  state.validation.slotBlockedById = panelCheck.slotBlockedById;
  state.validation.warnings = [...new Set([...(state.validation.warnings || []), ...panelCheck.warnings])];
  state.bom = generateBOM(topology, { slotDepth: state.slotDepth, clearance: state.clearance });
  state.bom.jointSummary = state.validation;

  viewport.renderModel(topology, {
    selectedCellId: state.selectedCellId,
    selectedPanelId: state.selectedPanelId,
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

  // 1.5 Delete / Backspace -> Delete selected Rail(s), Panel, or Cell (with confirmation for Cell)
  if (
    (e.key === 'Delete' || e.key === 'Backspace') &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    editor2dLayer.hidden &&
    !bomPanel.isOpen()
  ) {
    if (state.selectedRailIds.length > 0 || state.selectedPanelId || state.selectedCellId) {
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