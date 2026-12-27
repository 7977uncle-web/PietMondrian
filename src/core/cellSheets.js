// src/core/cellSheets.js
import { PANEL_MOUNTS } from './panels.js';

const EPS = 0.01;
const MIN_PANEL_CLEAR = 12;
const round2 = (n) => Math.round(n * 100) / 100;

export const CELL_FACES = [
  { key: 'left',   label: 'Left (-X)',   axis: 'x', side: 'min', overlayDir: -1, kind: 'left-wall' },
  { key: 'right',  label: 'Right (+X)',  axis: 'x', side: 'max', overlayDir:  1, kind: 'right-wall' },
  { key: 'bottom', label: 'Bottom (-Y)', axis: 'y', side: 'min', overlayDir: -1, kind: 'bottom-panel' },
  { key: 'top',    label: 'Top (+Y)',    axis: 'y', side: 'max', overlayDir:  1, kind: 'top-panel' },
  { key: 'back',   label: 'Back (-Z)',   axis: 'z', side: 'min', overlayDir: -1, kind: 'back-panel' },
  { key: 'front',  label: 'Front (+Z)',  axis: 'z', side: 'max', overlayDir:  1, kind: 'front-panel' },
];

function indexToRoman(num) {
  const table = [
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let n = num;
  let out = '';
  for (const [val, sym] of table) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

function computeClearOpening(axis, b, profile) {
  if (axis === 'x') {
    return { u: round2((b.z1 - b.z0) - profile), v: round2((b.y1 - b.y0) - profile), axes: 'D x H' };
  }
  if (axis === 'y') {
    return { u: round2((b.x1 - b.x0) - profile), v: round2((b.z1 - b.z0) - profile), axes: 'W x D' };
  }
  return { u: round2((b.x1 - b.x0) - profile), v: round2((b.y1 - b.y0) - profile), axes: 'W x H' };
}

export function getCellFaceSpec(cell, faceKey) {
  const def = CELL_FACES.find((f) => f.key === faceKey);
  if (!def || !cell) return null;

  const b = cell.bounds;
  const coord = def.side === 'min' ? b[`${def.axis}0`] : b[`${def.axis}1`];
  const bounds = {
    x0: def.axis === 'x' ? coord : b.x0,
    x1: def.axis === 'x' ? coord : b.x1,
    y0: def.axis === 'y' ? coord : b.y0,
    y1: def.axis === 'y' ? coord : b.y1,
    z0: def.axis === 'z' ? coord : b.z0,
    z1: def.axis === 'z' ? coord : b.z1,
  };
  return { ...def, coord, bounds };
}

function getPanelsOnFace(topology, face) {
  const [u, v] = ['x', 'y', 'z'].filter((ax) => ax !== face.axis);
  const fb = face.bounds;
  return topology.panels.filter((panel) => {
    if (panel.axis !== face.axis || Math.abs(panel.coord - face.coord) > EPS) return false;
    const pb = panel.bounds;
    const ovU = Math.min(pb[`${u}1`], fb[`${u}1`]) - Math.max(pb[`${u}0`], fb[`${u}0`]);
    const ovV = Math.min(pb[`${v}1`], fb[`${v}1`]) - Math.max(pb[`${v}0`], fb[`${v}0`]);
    return ovU > EPS && ovV > EPS;
  });
}

function sameBounds(a, b) {
  return (
    Math.abs(a.x0 - b.x0) < EPS && Math.abs(a.x1 - b.x1) < EPS &&
    Math.abs(a.y0 - b.y0) < EPS && Math.abs(a.y1 - b.y1) < EPS &&
    Math.abs(a.z0 - b.z0) < EPS && Math.abs(a.z1 - b.z1) < EPS
  );
}

function splitCandidateByEdges(topology, candidate) {
  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));
  const suffixes = { x: ['L', 'R'], y: ['B', 'T'], z: ['Bk', 'Fr'] };
  let pieces = [candidate];

  let changed = true;
  let guard = 0;
  while (changed && guard < 10) {
    changed = false;
    guard += 1;
    for (const edge of topology.edges) {
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      if (!a || !b) continue;
      const runAxis = edge.axis;
      const edgeMin = Math.min(a[runAxis], b[runAxis]);
      const edgeMax = Math.max(a[runAxis], b[runAxis]);

      const next = [];
      for (const panel of pieces) {
        if (panel.axis === runAxis || Math.abs(a[panel.axis] - panel.coord) > EPS) {
          next.push(panel);
          continue;
        }
        const cutAxis = ['x', 'y', 'z'].find((ax) => ax !== panel.axis && ax !== runAxis);
        const cutCoord = round2(a[cutAxis]);
        const covers = edgeMin <= panel.bounds[`${runAxis}0`] + EPS && edgeMax >= panel.bounds[`${runAxis}1`] - EPS;
        const slices = cutCoord > panel.bounds[`${cutAxis}0`] + EPS && cutCoord < panel.bounds[`${cutAxis}1`] - EPS;

        if (!covers || !slices) {
          next.push(panel);
          continue;
        }
        changed = true;
        const [sA, sB] = suffixes[cutAxis];
        const bA = { ...panel.bounds, [`${cutAxis}1`]: cutCoord };
        const bB = { ...panel.bounds, [`${cutAxis}0`]: cutCoord };
        const cA = computeClearOpening(panel.axis, bA, topology.profile);
        const cB = computeClearOpening(panel.axis, bB, topology.profile);
        if (cA.u >= MIN_PANEL_CLEAR && cA.v >= MIN_PANEL_CLEAR) {
          next.push({ ...panel, id: `${panel.id}_${sA}`, bounds: bA, clearOpening: cA });
        }
        if (cB.u >= MIN_PANEL_CLEAR && cB.v >= MIN_PANEL_CLEAR) {
          next.push({ ...panel, id: `${panel.id}_${sB}`, bounds: bB, clearOpening: cB });
        }
      }
      pieces = next;
    }
  }
  return pieces;
}

function reassignPanelLabels(topology) {
  const axisRank = { x: 0, y: 1, z: 2 };
  topology.panels.sort(
    (a, b) =>
      axisRank[a.axis] - axisRank[b.axis] ||
      a.coord - b.coord ||
      a.bounds.x0 - b.bounds.x0 ||
      a.bounds.y0 - b.bounds.y0 ||
      a.bounds.z0 - b.bounds.z0
  );
  topology.panels.forEach((panel, idx) => {
    panel.label = indexToRoman(idx + 1);
  });
}

export function getCellFaceStates(topology, cellId) {
  const cell = topology.cells.find((c) => c.id === cellId);
  if (!cell) return [];

  return CELL_FACES.map((def) => {
    const face = getCellFaceSpec(cell, def.key);
    const [u, v] = ['x', 'y', 'z'].filter((ax) => ax !== face.axis);
    const faceArea = (face.bounds[`${u}1`] - face.bounds[`${u}0`]) * (face.bounds[`${v}1`] - face.bounds[`${v}0`]);
    const panels = getPanelsOnFace(topology, face);
    const active = panels.filter((p) => p.enabled !== false);

    let coveredArea = 0;
    for (const p of active) {
      const ovU = Math.max(0, Math.min(p.bounds[`${u}1`], face.bounds[`${u}1`]) - Math.max(p.bounds[`${u}0`], face.bounds[`${u}0`]));
      const ovV = Math.max(0, Math.min(p.bounds[`${v}1`], face.bounds[`${v}1`]) - Math.max(p.bounds[`${v}0`], face.bounds[`${v}0`]));
      coveredArea += ovU * ovV;
    }

    const clear = computeClearOpening(face.axis, face.bounds, topology.profile);
    return {
      ...face,
      clearText: `${clear.u} × ${clear.v} mm`,
      activeLabels: active.map((p) => p.label),
      canAdd: coveredArea < faceArea * 0.98,
      canDelete: active.length > 0,
    };
  });
}

export function addCellFacePanel(topology, cellId, faceKey, { mount = 'flush' } = {}) {
  const safeMount = PANEL_MOUNTS[mount] ? mount : 'flush';
  const cell = topology.cells.find((c) => c.id === cellId);
  if (!cell) throw new Error(`Cell '${cellId}' not found.`);

  const face = getCellFaceSpec(cell, faceKey);
  if (!face) throw new Error(`Unknown face '${faceKey}'.`);

  for (const existing of getPanelsOnFace(topology, face)) {
    if (existing.enabled === false) {
      existing.enabled = true;
      existing.keepExposed = true;
      existing.mount = safeMount;
    }
  }

  const idNum = topology._nextId.partition++;
  const candidate = {
    id: `panel_s${idNum}`,
    partitionId: `sheet_${idNum}`,
    source: 'manual',
    kind: face.kind,
    axis: face.axis,
    coord: face.coord,
    mount: safeMount,
    enabled: true,
    keepExposed: true,
    overlayDir: face.overlayDir,
    bounds: { ...face.bounds },
    clearOpening: computeClearOpening(face.axis, face.bounds, topology.profile),
  };

  const pieces = splitCandidateByEdges(topology, candidate);
  for (const piece of pieces) {
    const dup = topology.panels.some(
      (p) => p.axis === piece.axis && Math.abs(p.coord - piece.coord) < EPS && sameBounds(p.bounds, piece.bounds)
    );
    if (!dup) topology.panels.push(piece);
  }

  reassignPanelLabels(topology);
  return topology;
}

export function deleteCellFacePanel(topology, cellId, faceKey) {
  const cell = topology.cells.find((c) => c.id === cellId);
  if (!cell) throw new Error(`Cell '${cellId}' not found.`);

  const face = getCellFaceSpec(cell, faceKey);
  if (!face) throw new Error(`Unknown face '${faceKey}'.`);

  const targets = new Set(getPanelsOnFace(topology, face));
  const nextPanels = [];

  for (const panel of topology.panels) {
    if (!targets.has(panel)) {
      nextPanels.push(panel);
      continue;
    }
    if (panel.source === 'manual') {
      continue;
    }
    panel.enabled = false;
    panel.keepExposed = false;
    nextPanels.push(panel);
  }

  topology.panels = nextPanels;
  reassignPanelLabels(topology);
  return topology;
}