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
  generateBOM,
  getNodeConnectedEdges,
  deleteRail,
  getRestorableRails,
  restoreRail,
  addCustomRail,
  addCell,
} from './core/topology.js';
import { getCellFaceStates, addCellFacePanel, deleteCellFacePanel } from './core/cellSheets.js';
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

// Floating structural warning banner styles
const warnStyle = document.createElement('style');
warnStyle.textContent = `
  .floating-warn-banner {
    position: absolute;
    top: 52px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 450;
    display: flex;
    align-items: center;
    gap: 12px;
    max-width: min(640px, calc(100% - 32px));
    padding: 8px 12px;
    border-radius: 10px;
    background: rgba(127, 29, 29, 0.94);
    border: 1px solid #f87171;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5);
    color: #fee2e2;
    font-size: 12px;
    line-height: 1.35;
    backdrop-filter: blur(6px);
  }
  .floating-warn-banner[hidden] { display: none; }
  .floating-warn-text { flex: 1; }
  .floating-warn-text strong { color: #ffffff; }
  .floating-warn-fix {
    flex-shrink: 0;
    background: #ef4444;
    color: #ffffff;
    border: 1px solid #fca5a5;
    border-radius: 6px;
    padding: 5px 10px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  }
  .floating-warn-fix:hover { background: #dc2626; }
`;
document.head.appendChild(warnStyle);

const app = document.querySelector('#app') || document.body;
app.innerHTML = `
  <div class="layout">
    <div class="viewport-wrap">
      <div id="viewport"></div>
      <div id="pick-pill" class="pick-pill">Right-click node: Connections / Add Rail / Add Cell · Right-click cell: Sheets & Face Connections</div>
      <div id="floating-warn-banner" class="floating-warn-banner" hidden>
        <div id="floating-warn-text" class="floating-warn-text"></div>
        <button id="floating-warn-fix" type="button" class="floating-warn-fix" hidden>Auto-Fix Nodes</button>
      </div>
      <div id="floating-hud" class="floating-hud"></div>
      <div class="hud-hint">Drag floating box headers to move &nbsp;|&nbsp; Right-click node: Braces / Add Rail &nbsp;|&nbsp; Right-click cell: Sheets & Face Joints</div>
    </div>
    <aside id="sidebar" class="sidebar"></aside>
  </div>
`;

const pickPill = document.querySelector('#pick-pill');
const floatingWarnBanner = document.querySelector('#floating-warn-banner');
const floatingWarnText = document.querySelector('#floating-warn-text');
const floatingWarnFixBtn = document.querySelector('#floating-warn-fix');

function makeHudMovable(el) {
  if (!el) return;
  let drag = null;
  el.title = 'Drag empty area to move';

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('button, input, select, option, label, a')) return;
    const parent = el.offsetParent || document.body;
    const pRect = parent.getBoundingClientRect();
    const rect = el.getBoundingClientRect();

    e.preventDefault();
    e.stopPropagation();
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.left = `${rect.left - pRect.left}px`;
    el.style.top = `${rect.top - pRect.top}px`;
    el.style.cursor = 'grabbing';

    drag = { offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top, parent };
  });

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

const state = {
  topology: createStarterTopology(),
  history: [],
  selectedCellId: 'c0_R_T',
  selectedPanelId: null,
  showSplitGuide: false,
  preview: { axis: 'y', ratio: 0.5, mount: 'flush' },
  snapMm: 10,
  slotDepth: 5,
  clearance: 1,
  error: '',
  bom: null,
  validation: null,
};

let dragSession = null;

function getSelectedCell() {
  return state.topology?.cells.find((c) => c.id === state.selectedCellId) || null;
}

function applySnappedRatio(rawRatio) {
  const cell = getSelectedCell();
  if (!cell) return rawRatio;
  return snapSplitRatio(cell, state.preview.axis, rawRatio, state.topology.profile, state.snapMm);
}

function updatePickPill(text) {
  pickPill.textContent = text;
}

function pushHistory(snapshot) {
  state.history.push(snapshot);
  if (state.history.length > 40) state.history.shift();
}

function runEdit(mutator) {
  const draft = cloneTopology(state.topology);
  try {
    const meta = mutator(draft) || {};
    pushHistory({
      topology: cloneTopology(state.topology),
      selectedCellId: state.selectedCellId,
      selectedPanelId: state.selectedPanelId,
    });

    state.topology = draft;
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

const contextMenu = mountContextMenu({
  onAddFace(cellId, faceKey, mount) {
    runEdit((draft) => {
      addCellFacePanel(draft, cellId, faceKey, { mount });
    });
  },
  onDeleteFace(cellId, faceKey) {
    runEdit((draft) => {
      deleteCellFacePanel(draft, cellId, faceKey);
      return { selectedPanelId: null };
    });
  },
  onHoverFace(info) {
    if (!info) viewport.highlightCellFace(null);
    else viewport.highlightCellFace(state.topology, info.cellId, info.faceKey, info.mode);
  },
  onStartAddRail(node) {
    viewport.startAddRailDraw(node, { snapMm: state.snapMm, profile: state.topology.profile });
  },
  onStartAddCell(node) {
    viewport.startAddCellDraw(node, { snapMm: state.snapMm, profile: state.topology.profile });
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
    return getNodeConnectionPairs(state.topology, nodeId);
  },
  onSetPairJointType(nodeId, targetPairKey, type) {
    runEdit((draft) => {
      setNodePairConnectionType(draft, nodeId, targetPairKey, type);
    });
    return getNodeConnectionPairs(state.topology, nodeId);
  },
  onSetFaceJointType(cellId, faceKey, type) {
    runEdit((draft) => {
      setCellFaceConnectionType(draft, cellId, faceKey, type);
    });
    return getCellFaceJointSummaries(state.topology, cellId);
  },
  onHoverPair(pairInfo) {
    viewport.highlightPair(pairInfo ? state.topology : null, pairInfo);
  },
});

floatingWarnFixBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const brokenIds = [...(state.validation?.unconnectedJointIds || [])];
  if (brokenIds.length === 0) return;
  contextMenu.close();
  const ok = runEdit((draft) => {
    for (const nodeId of brokenIds) {
      setJointConnectionType(draft, nodeId, 'default');
    }
  });
  if (ok) {
    updatePickPill(`Restored minimal joints on ${brokenIds.join(', ')} (Undo available)`);
  }
});

const viewport = mountViewport3D(document.querySelector('#viewport'), {
  onPick(target, { index, total }) {
    contextMenu.close();
    state.error = '';
    if (target.kind === 'cell') {
      state.selectedCellId = target.id;
      state.selectedPanelId = null;
      state.preview.ratio = applySnappedRatio(state.preview.ratio);
      const cell = state.topology.cells.find((c) => c.id === target.id);
      const extra = total > 1 ? ` (${index + 1}/${total} — click again to penetrate)` : '';
      updatePickPill(`Selected: Cell ${cell?.label || target.id}${extra}`);
    } else {
      state.selectedPanelId = target.id;
      const panel = state.topology.panels.find((p) => p.id === target.id);
      const extra = total > 1 ? ` (${index + 1}/${total} — click again to cycle)` : '';
      updatePickPill(`Selected: Panel ${panel?.label || target.id}${extra}`);
    }
    viewport.updateGuide(state.topology, state.selectedCellId, state.preview, state.selectedPanelId);
    syncUIOnly();
  },

  onContextMenu({ cellId, x, y }) {
    state.selectedCellId = cellId;
    state.selectedPanelId = null;
    state.error = '';
    viewport.updateGuide(state.topology, state.selectedCellId, state.preview, null);
    syncUIOnly();

    const cell = state.topology.cells.find((c) => c.id === cellId);
    if (!cell) return;
    updatePickPill(`Right-clicked: Cell ${cell.label} — sheets & face connections`);
    contextMenu.open({
      cellId,
      cellLabel: cell.label || cellId,
      faces: getCellFaceStates(state.topology, cellId),
      faceJoints: getCellFaceJointSummaries(state.topology, cellId),
      restorableRails: getRestorableRails(state.topology),
      x,
      y,
      defaultMount: state.preview.mount,
    });
  },

  onNodeContextMenu({ nodeId, x, y }) {
    const node = state.topology.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const edges = getNodeConnectedEdges(state.topology, nodeId);
    const pairInfo = getNodeConnectionPairs(state.topology, nodeId);
    updatePickPill(`Node ${node.id} — set connections, add aluminum rail, or add cell`);
    contextMenu.openNode({
      node,
      edges,
      pairs: pairInfo.pairs,
      groupType: pairInfo.groupType,
      joinShape: pairInfo.shape,
      restorableRails: getRestorableRails(state.topology, nodeId),
      x,
      y,
    });
  },

  onRailDrawStatus({ axis, length, valid }) {
    const hint = valid ? 'Click to place rail' : 'Move along X, Y, or Z';
    updatePickPill(`Add Aluminum Rail [${axis.toUpperCase()}]: ${length} mm — ${hint} (Esc/Right-click cancel)`);
  },

  onRailDrawCommit(railSpec) {
    const ok = runEdit((draft) => {
      addCustomRail(draft, railSpec);
    });
    if (ok) {
      const len = Math.round(railSpec.hi - railSpec.lo);
      updatePickPill(`Added ${railSpec.axis.toUpperCase()} aluminum rail (${len} mm)`);
    }
  },

  onRailDrawCancel() {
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
    viewport.updateGuide(state.topology, state.selectedCellId, state.preview, state.selectedPanelId);
    sidebar.updatePreviewReadout(state.topology, state.selectedCellId, state.preview, state.showSplitGuide);
  },

  onDragCellFaceStart() {
    contextMenu.close();
    dragSession = {
      baseSnapshot: {
        topology: cloneTopology(state.topology),
        selectedCellId: state.selectedCellId,
        selectedPanelId: state.selectedPanelId,
      },
      changed: false,
      lastTargetCoord: null,
    };
  },

  onDragCellFace({ cellId, axis, side, rawCoord }) {
    if (!dragSession) return;
    const baseTopo = dragSession.baseSnapshot.topology;
    const baseCell = baseTopo.cells.find((c) => c.id === cellId);
    if (!baseCell) return;

    const p = baseTopo.profile;
    const a0 = `${axis}0`;
    const a1 = `${axis}1`;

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

    if (dragSession.lastTargetCoord !== null && Math.abs(targetCoord - dragSession.lastTargetCoord) < 0.01) {
      return;
    }

    const draft = cloneTopology(baseTopo);
    try {
      moveCellFace(draft, cellId, axis, side, targetCoord);
      dragSession.lastTargetCoord = targetCoord;
      dragSession.changed = true;
      state.topology = draft;
      state.error = '';
      syncAll();
    } catch {
      // Hold cleanly at nearest valid clearance limit
    }
  },

  onDragCellFaceEnd() {
    if (dragSession?.changed) {
      pushHistory(dragSession.baseSnapshot);
    }
    dragSession = null;
    syncUIOnly();
  },
});

const sharedActions = {
  onResizeCell(axis, clearMm) {
    if (!state.selectedCellId) return;
    runEdit((draft) => {
      resizeCell(draft, state.selectedCellId, axis, clearMm);
    });
  },

  onRemoveCell() {
    if (!state.selectedCellId) return;
    const ok = runEdit((draft) => {
      removeCell(draft, state.selectedCellId);
      return { selectedPanelId: null };
    });
    if (ok) {
      const next = getSelectedCell();
      updatePickPill(`Removed cell · Selected: Cell ${next?.label || ''}`);
    }
  },

  onMerge(targetCellId) {
    runEdit((draft) => {
      const { mergedCell } = mergeCells(draft, state.selectedCellId, targetCellId);
      return { selectedCellId: mergedCell.id, selectedPanelId: null };
    });
  },

  onSelectPanel(panelId) {
    state.selectedPanelId = panelId;
    state.error = '';
    if (panelId) {
      const panel = state.topology.panels.find((p) => p.id === panelId);
      updatePickPill(`Selected: Panel ${panel?.label || panelId}`);
    } else {
      const cell = getSelectedCell();
      updatePickPill(`Selected: Cell ${cell?.label || ''}`);
    }
    viewport.updateGuide(state.topology, state.selectedCellId, state.preview, state.selectedPanelId);
    syncUIOnly();
  },

  onPanelMountChange(panelId, mount) {
    runEdit((draft) => {
      setPanelMount(draft, panelId, mount);
    });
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

const sidebar = mountSidebar(document.querySelector('#sidebar'), {
  ...sharedActions,

  onApplyDims(newDims) {
    runEdit((draft) => {
      resizeCabinet(draft, newDims);
    });
  },

  onSelectCell(cellId) {
    state.selectedCellId = cellId;
    state.selectedPanelId = null;
    state.preview.ratio = applySnappedRatio(state.preview.ratio);
    state.error = '';
    const cell = state.topology.cells.find((c) => c.id === cellId);
    updatePickPill(`Selected: Cell ${cell?.label || cellId}`);
    viewport.updateGuide(state.topology, state.selectedCellId, state.preview, state.selectedPanelId);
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
    viewport.updateGuide(state.topology, state.selectedCellId, state.preview, state.selectedPanelId);
    sidebar.updatePreviewReadout(state.topology, state.selectedCellId, state.preview, state.showSplitGuide);
    floatingHud.update(getViewState());
  },

  onSnapChange(snapMm) {
    state.snapMm = snapMm;
    state.preview.ratio = applySnappedRatio(state.preview.ratio);
    viewport.updateGuide(state.topology, state.selectedCellId, state.preview, state.selectedPanelId);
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

  onUndo() {
    viewport.cancelAddCellDraw(true);
    viewport.cancelAddRailDraw(true);
    if (state.history.length === 0) return;
    const prev = state.history.pop();
    state.topology = prev.topology;
    state.selectedCellId = prev.selectedCellId;
    state.selectedPanelId = prev.selectedPanelId;
    state.error = '';
    syncAll();
  },

  onResetModel() {
    viewport.cancelAddCellDraw(true);
    viewport.cancelAddRailDraw(true);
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
});

function getViewState() {
  return {
    topology: state.topology,
    bom: state.bom,
    selectedCellId: state.selectedCellId,
    selectedPanelId: state.selectedPanelId,
    mergeNeighbors: getMergeableNeighbors(state.topology, state.selectedCellId),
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

  const allWarnings = [...new Set([...(state.topology.warnings || []), ...(validation.warnings || [])])];

  // Update sidebar warning banner
  const warnEl = document.querySelector('#warning-banner');
  if (warnEl) {
    warnEl.textContent = allWarnings.join(' ');
    warnEl.hidden = allWarnings.length === 0;
  }

  // Update prominent on-screen floating warning banner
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
    floatingWarnText.innerHTML = `⚠ ${parts.join(' · ')} — right-click a red <strong>!</strong> node to connect rails.`;
    floatingWarnFixBtn.hidden = false;
    floatingWarnBanner.hidden = false;
  } else if (allWarnings.length > 0) {
    floatingWarnText.textContent = `⚠ ${allWarnings[0]}`;
    floatingWarnFixBtn.hidden = true;
    floatingWarnBanner.hidden = false;
  } else {
    floatingWarnBanner.hidden = true;
  }

  const bomEl = document.querySelector('#bom-extrusions');
  if (bomEl && !bomEl.textContent.includes('\n\nJoints:')) {
    const { inner_brace, insertion, outer_brace } = validation.counts;
    const { corner, tee, cross } = validation.outerShapes;
    bomEl.textContent += `\n\nJoints: ${inner_brace} inner · ${insertion} insert · ${outer_brace} outer (L:${corner} T:${tee} X:${cross})`;
  }
}

function syncUIOnly() {
  const vs = getViewState();
  sidebar.update(vs);
  floatingHud.update(vs);
  updateValidationOverlays();
}

function syncAll() {
  const topology = state.topology;

  if (!topology.cells.some((c) => c.id === state.selectedCellId)) {
    state.selectedCellId = topology.cells[0]?.id || null;
  }
  if (
    state.selectedPanelId &&
    !topology.panels.some((p) => p.id === state.selectedPanelId && p.enabled !== false)
  ) {
    state.selectedPanelId = null;
  }

  state.preview.ratio = applySnappedRatio(state.preview.ratio);
  state.validation = validateStructureAndJoints(topology);
  state.bom = generateBOM(topology, { slotDepth: state.slotDepth, clearance: state.clearance });
  state.bom.jointSummary = state.validation;

  viewport.renderModel(topology, {
    selectedCellId: state.selectedCellId,
    selectedPanelId: state.selectedPanelId,
    preview: state.preview,
    slotDepth: state.slotDepth,
    clearance: state.clearance,
    validation: state.validation,
  });
  syncUIOnly();
}

syncAll();