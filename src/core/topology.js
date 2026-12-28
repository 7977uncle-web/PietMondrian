// src/core/topology.js
import {
  PANEL_MOUNTS,
  calculatePanelCut,
  resolveOverlayLayouts,
  getPanelMaterial,
  getMaterialPreset,
  getMaxSlotThickness,
  getOverlayDir,
} from './panels.js';

const EPS = 0.01;
const MIN_PANEL_CLEAR = 12;
const round2 = (n) => Math.round(n * 100) / 100;

function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

function indexToLetters(index) {
  let n = index;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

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

function getNode(topology, id) {
  return topology.nodes.find((n) => n.id === id);
}

function findOrCreateNode(topology, { x, y, z }, joint = 'T-joint') {
  const existing = topology.nodes.find(
    (n) => Math.hypot(n.x - x, n.y - y, n.z - z) < EPS
  );
  if (existing) return existing;

  const node = {
    id: `n${topology._nextId.node++}`,
    x: round2(x),
    y: round2(y),
    z: round2(z),
    joint,
  };
  topology.nodes.push(node);
  return node;
}

function mergeIntervals(intervals) {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const out = [sorted[0].slice()];
  for (let i = 1; i < sorted.length; i++) {
    const prev = out[out.length - 1];
    const curr = sorted[i];
    if (curr[0] <= prev[1] + EPS) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      out.push(curr.slice());
    }
  }
  return out;
}

function subtractIntervals(intervals, cuts) {
  let rem = intervals.map((iv) => iv.slice());
  for (const [cLo, cHi] of cuts) {
    const next = [];
    for (const [s, e] of rem) {
      if (cHi <= s + EPS || cLo >= e - EPS) {
        next.push([s, e]);
      } else {
        if (cLo > s + EPS) next.push([s, round2(cLo)]);
        if (cHi < e - EPS) next.push([round2(cHi), e]);
      }
    }
    rem = next;
  }
  return rem.filter(([s, e]) => e - s > EPS);
}

function splitIntervalAt(start, end, cuts) {
  const valid = [...new Set(cuts.map(round2))]
    .filter((c) => c > start + EPS && c < end - EPS)
    .sort((a, b) => a - b);

  const result = [];
  let cursor = start;
  for (const c of valid) {
    result.push([cursor, c]);
    cursor = c;
  }
  result.push([cursor, end]);
  return result;
}

function detectRailCollisions(topology) {
  const warnings = [];
  const p = topology.profile;

  for (let i = 0; i < topology.edges.length; i++) {
    for (let j = i + 1; j < topology.edges.length; j++) {
      const e1 = topology.edges[i];
      const e2 = topology.edges[j];
      if (e1.axis !== e2.axis) continue;

      const ax = e1.axis;
      const [u, v] = ['x', 'y', 'z'].filter((k) => k !== ax);
      const a1 = getNode(topology, e1.from);
      const b1 = getNode(topology, e1.to);
      const a2 = getNode(topology, e2.from);
      const b2 = getNode(topology, e2.to);

      const min1 = Math.min(a1[ax], b1[ax]);
      const max1 = Math.max(a1[ax], b1[ax]);
      const min2 = Math.min(a2[ax], b2[ax]);
      const max2 = Math.max(a2[ax], b2[ax]);
      if (Math.min(max1, max2) - Math.max(min1, min2) <= p + EPS) continue;

      const du = Math.abs(a1[u] - a2[u]);
      const dv = Math.abs(a1[v] - a2[v]);
      if (du < p - EPS && dv < p - EPS) {
        const gap = round2(Math.hypot(du, dv));
        warnings.push(
          `Rail collision: ${e1.id} & ${e2.id} are only ${gap} mm apart (need >= ${p} mm, or align them to share 1 rail).`
        );
      }
    }
  }
  return warnings;
}

function shiftRailList(list, dx, dy, dz) {
  if (!list?.length) return;
  const shift = { x: dx, y: dy, z: dz };
  for (const r of list) {
    const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== r.axis);
    r.u = round2(r.u + shift[uAx]);
    r.v = round2(r.v + shift[vAx]);
    r.lo = round2(r.lo + shift[r.axis]);
    r.hi = round2(r.hi + shift[r.axis]);
  }
}

function shiftCoordMap(mapObj, dx, dy, dz) {
  if (!mapObj) return mapObj;
  const next = {};
  for (const [key, val] of Object.entries(mapObj)) {
    const parts = key.split('|');
    if (parts.length === 3 && parts.every((s) => Number.isFinite(Number(s)))) {
      const nk = `${round2(Number(parts[0]) + dx)}|${round2(Number(parts[1]) + dy)}|${round2(Number(parts[2]) + dz)}`;
      next[nk] = val;
    } else {
      next[key] = val;
    }
  }
  return next;
}

function shiftJointConnections(topology, dx, dy, dz) {
  if (topology.jointConnections) {
    topology.jointConnections = shiftCoordMap(topology.jointConnections, dx, dy, dz);
  }
  if (topology.nodePriorities) {
    topology.nodePriorities = shiftCoordMap(topology.nodePriorities, dx, dy, dz);
  }
}

function trimAndSyncBounds(topology) {
  if (topology.cells.length === 0 && !(topology.customRails?.length)) return;
  const p = topology.profile;
  const hp = p / 2;

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;

  for (const c of topology.cells) {
    minX = Math.min(minX, c.bounds.x0);
    maxX = Math.max(maxX, c.bounds.x1);
    minY = Math.min(minY, c.bounds.y0);
    maxY = Math.max(maxY, c.bounds.y1);
    minZ = Math.min(minZ, c.bounds.z0);
    maxZ = Math.max(maxZ, c.bounds.z1);
  }

  for (const r of topology.customRails || []) {
    const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== r.axis);
    const pts = [
      { [r.axis]: r.lo, [uAx]: r.u, [vAx]: r.v },
      { [r.axis]: r.hi, [uAx]: r.u, [vAx]: r.v },
    ];
    for (const pt of pts) {
      minX = Math.min(minX, pt.x);
      maxX = Math.max(maxX, pt.x);
      minY = Math.min(minY, pt.y);
      maxY = Math.max(maxY, pt.y);
      minZ = Math.min(minZ, pt.z);
      maxZ = Math.max(maxZ, pt.z);
    }
  }

  const dx = round2(hp - minX);
  const dy = round2(hp - minY);
  const dz = round2(hp - minZ);

  if (Math.abs(dx) > EPS || Math.abs(dy) > EPS || Math.abs(dz) > EPS) {
    for (const c of topology.cells) {
      c.bounds.x0 = round2(c.bounds.x0 + dx);
      c.bounds.x1 = round2(c.bounds.x1 + dx);
      c.bounds.y0 = round2(c.bounds.y0 + dy);
      c.bounds.y1 = round2(c.bounds.y1 + dy);
      c.bounds.z0 = round2(c.bounds.z0 + dz);
      c.bounds.z1 = round2(c.bounds.z1 + dz);
    }
    for (const panel of topology.panels) {
      panel.bounds.x0 = round2(panel.bounds.x0 + dx);
      panel.bounds.x1 = round2(panel.bounds.x1 + dx);
      panel.bounds.y0 = round2(panel.bounds.y0 + dy);
      panel.bounds.y1 = round2(panel.bounds.y1 + dy);
      panel.bounds.z0 = round2(panel.bounds.z0 + dz);
      panel.bounds.z1 = round2(panel.bounds.z1 + dz);
      panel.coord = panel.bounds[`${panel.axis}0`];
    }
    shiftRailList(topology.customRails, dx, dy, dz);
    shiftRailList(topology.deletedRails, dx, dy, dz);
    shiftJointConnections(topology, dx, dy, dz);
    for (const cn of topology.customNodes || []) {
      cn.x = round2(cn.x + dx);
      cn.y = round2(cn.y + dy);
      cn.z = round2(cn.z + dz);
    }

    maxX = round2(maxX + dx);
    maxY = round2(maxY + dy);
    maxZ = round2(maxZ + dz);
  }

  topology.bounds = {
    width: round2(maxX + hp),
    height: round2(maxY + hp),
    depth: round2(maxZ + hp),
  };
}

function rebuildEdgesFromCells(topology) {
  const { width, depth, height } = topology.bounds;
  const p = topology.profile;
  const hp = p / 2;
  const bx0 = hp, bx1 = width - hp;
  const by0 = hp, by1 = height - hp;
  const bz0 = hp, bz1 = depth - hp;

  topology.nodes = [];
  topology.edges = [];
  topology._nextId.node = 0;
  topology._nextId.edge = 0;

  const lines = { x: new Map(), y: new Map(), z: new Map() };
  const pushSeg = (axis, c1, c2, start, end) => {
    const key = `${round2(c1)}|${round2(c2)}`;
    if (!lines[axis].has(key)) lines[axis].set(key, { c1: round2(c1), c2: round2(c2), segs: [] });
    lines[axis].get(key).segs.push([round2(Math.min(start, end)), round2(Math.max(start, end))]);
  };

  for (const cell of topology.cells) {
    const b = cell.bounds;
    for (const y of [b.y0, b.y1]) {
      for (const z of [b.z0, b.z1]) pushSeg('x', y, z, b.x0, b.x1);
    }
    for (const x of [b.x0, b.x1]) {
      for (const z of [b.z0, b.z1]) pushSeg('y', x, z, b.y0, b.y1);
    }
    for (const x of [b.x0, b.x1]) {
      for (const y of [b.y0, b.y1]) pushSeg('z', x, y, b.z0, b.z1);
    }
  }

  // Include user-added ad-lib aluminum rails
  for (const cr of topology.customRails || []) {
    pushSeg(cr.axis, cr.u, cr.v, cr.lo, cr.hi);
  }

  const deleted = topology.deletedRails || [];
  const deletedCutsForLine = (axis, c1, c2) =>
    deleted
      .filter((dr) => dr.axis === axis && Math.abs(dr.u - c1) < EPS && Math.abs(dr.v - c2) < EPS)
      .map((dr) => [dr.lo, dr.hi]);

  // Structural priority: Default Y (posts) > X (crossbars) > Z (depth rails),
  // with optional per-node overrides via topology.nodePriorities["x|y|z"] = 'x' | 'y' | 'z'.
  // Apply deleted rails BEFORE splitting and trimming so remaining rails keep solid nodes.
  const rawY = [];
  for (const { c1: x, c2: z, segs } of lines.y.values()) {
    const merged = subtractIntervals(mergeIntervals(segs), deletedCutsForLine('y', x, z));
    for (const [start, end] of merged) rawY.push({ x, z, start, end });
  }

  const rawX = [];
  for (const { c1: y, c2: z, segs } of lines.x.values()) {
    const merged = subtractIntervals(mergeIntervals(segs), deletedCutsForLine('x', y, z));
    for (const [start, end] of merged) rawX.push({ y, z, start, end });
  }

  const rawZ = [];
  for (const { c1: x, c2: y, segs } of lines.z.values()) {
    const merged = subtractIntervals(mergeIntervals(segs), deletedCutsForLine('z', x, y));
    for (const [start, end] of merged) rawZ.push({ x, y, start, end });
  }

  const rawTouches = {
    y: (x, y, z) => rawY.some((b) => Math.abs(b.x - x) < EPS && Math.abs(b.z - z) < EPS && b.start <= y + EPS && b.end >= y - EPS),
    x: (x, y, z) => rawX.some((b) => Math.abs(b.y - y) < EPS && Math.abs(b.z - z) < EPS && b.start <= x + EPS && b.end >= x - EPS),
    z: (x, y, z) => rawZ.some((b) => Math.abs(b.x - x) < EPS && Math.abs(b.y - y) < EPS && b.start <= z + EPS && b.end >= z - EPS),
  };

  const priorities = topology.nodePriorities || {};
  const getValidPriority = (x, y, z) => {
    const ov = priorities[`${round2(x)}|${round2(y)}|${round2(z)}`];
    if (ov !== 'x' && ov !== 'y' && ov !== 'z') return null;
    return rawTouches[ov](x, y, z) ? ov : null;
  };

  const yBars = [];
  for (const { x, z, start, end } of rawY) {
    const cuts = [];
    for (const xb of rawX) {
      if (Math.abs(xb.z - z) >= EPS || xb.y <= start + EPS || xb.y >= end - EPS) continue;
      if (xb.start <= x + EPS && xb.end >= x - EPS && getValidPriority(x, xb.y, z) === 'x') {
        cuts.push(xb.y);
      }
    }
    for (const zb of rawZ) {
      if (Math.abs(zb.x - x) >= EPS || zb.y <= start + EPS || zb.y >= end - EPS) continue;
      if (zb.start <= z + EPS && zb.end >= z - EPS && getValidPriority(x, zb.y, z) === 'z') {
        cuts.push(zb.y);
      }
    }
    for (const [s, e] of splitIntervalAt(start, end, cuts)) yBars.push({ x, z, start: s, end: e });
  }

  const xBars = [];
  for (const { y, z, start, end } of rawX) {
    const atFloorOrTop = Math.abs(y - by0) < EPS || Math.abs(y - by1) < EPS;
    const cuts = [];
    for (const yb of yBars) {
      if (Math.abs(yb.z - z) >= EPS || yb.x <= start + EPS || yb.x >= end - EPS) continue;
      if (yb.start > y + EPS || yb.end < y - EPS) continue;
      const ov = getValidPriority(yb.x, y, z);
      if (ov === 'x') continue;
      if (ov === 'y') {
        cuts.push(yb.x);
      } else if (ov === null) {
        if ((yb.start < y - EPS && yb.end > y + EPS) || atFloorOrTop) {
          cuts.push(yb.x);
        }
      }
    }
    for (const zb of rawZ) {
      if (Math.abs(zb.y - y) >= EPS || zb.x <= start + EPS || zb.x >= end - EPS) continue;
      if (zb.start <= z + EPS && zb.end >= z - EPS && getValidPriority(zb.x, y, z) === 'z') {
        cuts.push(zb.x);
      }
    }
    for (const [s, e] of splitIntervalAt(start, end, cuts)) xBars.push({ y, z, start: s, end: e });
  }

  const zBars = [];
  for (const { x, y, start, end } of rawZ) {
    const atFloorOrTop = Math.abs(y - by0) < EPS || Math.abs(y - by1) < EPS;
    const cuts = [];
    for (const yb of yBars) {
      if (Math.abs(yb.x - x) >= EPS || yb.z <= start + EPS || yb.z >= end - EPS) continue;
      if (yb.start > y + EPS || yb.end < y - EPS) continue;
      const ov = getValidPriority(x, y, yb.z);
      if (ov === 'z') continue;
      if (ov === 'y') {
        cuts.push(yb.z);
      } else if (ov === null) {
        if ((yb.start < y - EPS && yb.end > y + EPS) || atFloorOrTop) {
          cuts.push(yb.z);
        }
      }
    }
    for (const xb of xBars) {
      if (Math.abs(xb.y - y) >= EPS || xb.z <= start + EPS || xb.z >= end - EPS) continue;
      if (xb.start > x + EPS || xb.end < x - EPS) continue;
      const ov = getValidPriority(x, y, xb.z);
      if (ov === 'z') continue;
      if (ov === 'x') {
        cuts.push(xb.z);
      } else if (ov === null && xb.start < x - EPS && xb.end > x + EPS) {
        cuts.push(xb.z);
      }
    }
    for (const [s, e] of splitIntervalAt(start, end, cuts)) {
      zBars.push({ x, y, start: s, end: e });
    }
  }

  const countCellsTouchingPoint = (pt) =>
    topology.cells.filter((c) => {
      const b = c.bounds;
      return (
        pt.x >= b.x0 - EPS && pt.x <= b.x1 + EPS &&
        pt.y >= b.y0 - EPS && pt.y <= b.y1 + EPS &&
        pt.z >= b.z0 - EPS && pt.z <= b.z1 + EPS
      );
    }).length;

  const isOuterCoord = (val, lo, hi) => Math.abs(val - lo) < EPS || Math.abs(val - hi) < EPS;

  const hasPerpThroughY = (x, y, z) => {
    const ov = getValidPriority(x, y, z);
    if (ov === 'y') return false;
    if (ov === 'x' || ov === 'z') return true;
    return (
      xBars.some((xb) => Math.abs(xb.y - y) < EPS && Math.abs(xb.z - z) < EPS && xb.start < x - EPS && xb.end > x + EPS) ||
      zBars.some((zb) => Math.abs(zb.x - x) < EPS && Math.abs(zb.y - y) < EPS && zb.start < z - EPS && zb.end > z + EPS)
    );
  };

  const hasSupportAtXEnd = (x, y, z) => {
    const ov = getValidPriority(x, y, z);
    if (ov === 'x') return false;
    if (ov === 'y' || ov === 'z') return true;
    return (
      yBars.some((yb) => Math.abs(yb.x - x) < EPS && Math.abs(yb.z - z) < EPS && yb.start <= y + EPS && yb.end >= y - EPS) ||
      zBars.some((zb) => Math.abs(zb.x - x) < EPS && Math.abs(zb.y - y) < EPS && zb.start < z - EPS && zb.end > z + EPS)
    );
  };

  const hasSupportAtZEnd = (x, y, z) => {
    const ov = getValidPriority(x, y, z);
    if (ov === 'z') return false;
    if (ov === 'y' || ov === 'x') return true;
    return (
      yBars.some((yb) => Math.abs(yb.x - x) < EPS && Math.abs(yb.z - z) < EPS && yb.start <= y + EPS && yb.end >= y - EPS) ||
      xBars.some((xb) => Math.abs(xb.y - y) < EPS && Math.abs(xb.z - z) < EPS && xb.start <= x + EPS && xb.end >= x - EPS)
    );
  };

  for (const b of yBars) {
    const ptA = { x: b.x, y: b.start, z: b.z };
    const ptB = { x: b.x, y: b.end, z: b.z };
    const startButts = hasPerpThroughY(b.x, b.start, b.z);
    const endButts = hasPerpThroughY(b.x, b.end, b.z);

    const physStart = startButts ? b.start + hp : b.start - hp;
    const physEnd = endButts ? b.end - hp : b.end + hp;
    const cutLength = round2(physEnd - physStart);
    if (cutLength < 2) continue;

    const nodeA = findOrCreateNode(topology, ptA, startButts ? 'T-joint' : 'corner');
    const nodeB = findOrCreateNode(topology, ptB, endButts ? 'T-joint' : 'corner');
    const mid = { x: b.x, y: (b.start + b.end) / 2, z: b.z };
    const isOuter = isOuterCoord(b.x, bx0, bx1) && isOuterCoord(b.z, bz0, bz1);
    const role = isOuter || !startButts || !endButts ? 'post' : 'partition';

    topology.edges.push({
      id: `e${topology._nextId.edge++}`,
      from: nodeA.id,
      to: nodeB.id,
      axis: 'y',
      profile: p,
      role,
      shared: countCellsTouchingPoint(mid) >= 3,
      centerlineLength: round2(distance(nodeA, nodeB)),
      cutLength,
      center: { x: round2(b.x), y: round2((physStart + physEnd) / 2), z: round2(b.z) },
    });
  }

  for (const b of xBars) {
    const ptA = { x: b.start, y: b.y, z: b.z };
    const ptB = { x: b.end, y: b.y, z: b.z };
    const startButts = hasSupportAtXEnd(b.start, b.y, b.z);
    const endButts = hasSupportAtXEnd(b.end, b.y, b.z);

    const physStart = startButts ? b.start + hp : b.start - hp;
    const physEnd = endButts ? b.end - hp : b.end + hp;
    const cutLength = round2(physEnd - physStart);
    if (cutLength < 2) continue;

    const nodeA = findOrCreateNode(topology, ptA, 'T-joint');
    const nodeB = findOrCreateNode(topology, ptB, 'T-joint');
    const centerlineLength = round2(distance(nodeA, nodeB));
    const mid = { x: (b.start + b.end) / 2, y: b.y, z: b.z };
    const isOuter = isOuterCoord(b.y, by0, by1) && isOuterCoord(b.z, bz0, bz1);

    topology.edges.push({
      id: `e${topology._nextId.edge++}`,
      from: nodeA.id,
      to: nodeB.id,
      axis: 'x',
      profile: p,
      role: isOuter ? 'frame' : 'partition',
      shared: countCellsTouchingPoint(mid) >= 3,
      centerlineLength,
      cutLength,
      center: { x: round2((physStart + physEnd) / 2), y: round2(b.y), z: round2(b.z) },
    });
  }

  for (const b of zBars) {
    const ptA = { x: b.x, y: b.y, z: b.start };
    const ptB = { x: b.x, y: b.y, z: b.end };
    const startButts = hasSupportAtZEnd(b.x, b.y, b.start);
    const endButts = hasSupportAtZEnd(b.x, b.y, b.end);

    const physStart = startButts ? b.start + hp : b.start - hp;
    const physEnd = endButts ? b.end - hp : b.end + hp;
    const cutLength = round2(physEnd - physStart);
    if (cutLength < 2) continue;

    const nodeA = findOrCreateNode(topology, ptA, 'T-joint');
    const nodeB = findOrCreateNode(topology, ptB, 'T-joint');
    const centerlineLength = round2(distance(nodeA, nodeB));
    const mid = { x: b.x, y: b.y, z: (b.start + b.end) / 2 };
    const isOuter = isOuterCoord(b.x, bx0, bx1) && isOuterCoord(b.y, by0, by1);

    topology.edges.push({
      id: `e${topology._nextId.edge++}`,
      from: nodeA.id,
      to: nodeB.id,
      axis: 'z',
      profile: p,
      role: isOuter ? 'frame' : 'partition',
      shared: countCellsTouchingPoint(mid) >= 3,
      centerlineLength,
      cutLength,
      center: { x: round2(b.x), y: round2(b.y), z: round2((physStart + physEnd) / 2) },
    });
  }

  if (topology.customNodes?.length) {
    const keptCustomNodes = [];
    for (const cn of topology.customNodes) {
      const onRail = topology.edges.some((edge) => {
        const nA = topology.nodes.find((n) => n.id === edge.from);
        const nB = topology.nodes.find((n) => n.id === edge.to);
        if (!nA || !nB) return false;
        const ax = edge.axis;
        const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== ax);
        if (Math.abs(cn[uAx] - nA[uAx]) > EPS || Math.abs(cn[vAx] - nA[vAx]) > EPS) return false;
        const lo = Math.min(nA[ax], nB[ax]);
        const hi = Math.max(nA[ax], nB[ax]);
        return cn[ax] >= lo - EPS && cn[ax] <= hi + EPS;
      });
      if (!onRail) continue;
      keptCustomNodes.push(cn);
      findOrCreateNode(topology, cn, 'T-joint');
    }
    topology.customNodes = keptCustomNodes;
  }
  topology.warnings = detectRailCollisions(topology);
}

function splitPanelsByEdge(topology, edge) {
  const a = getNode(topology, edge.from);
  const b = getNode(topology, edge.to);
  const runAxis = edge.axis;
  const edgeMin = Math.min(a[runAxis], b[runAxis]);
  const edgeMax = Math.max(a[runAxis], b[runAxis]);

  const suffixes = { x: ['L', 'R'], y: ['B', 'T'], z: ['Bk', 'Fr'] };
  const nextPanels = [];
  let didSplit = false;

  for (const panel of topology.panels) {
    if (panel.mergedOverlay && panel.mount === 'overlay') {
      nextPanels.push(panel);
      continue;
    }
    if (panel.axis === runAxis || Math.abs(a[panel.axis] - panel.coord) > EPS) {
      nextPanels.push(panel);
      continue;
    }

    const cutAxis = ['x', 'y', 'z'].find((ax) => ax !== panel.axis && ax !== runAxis);
    const panelRunMin = panel.bounds[`${runAxis}0`];
    const panelRunMax = panel.bounds[`${runAxis}1`];
    const panelCutMin = panel.bounds[`${cutAxis}0`];
    const panelCutMax = panel.bounds[`${cutAxis}1`];
    const cutCoord = round2(a[cutAxis]);

    const coversAcross = edgeMin <= panelRunMin + EPS && edgeMax >= panelRunMax - EPS;
    const slicesInterior = cutCoord > panelCutMin + EPS && cutCoord < panelCutMax - EPS;

    if (!coversAcross || !slicesInterior) {
      nextPanels.push(panel);
      continue;
    }

    didSplit = true;
    const [sufA, sufB] = suffixes[cutAxis];
    const boundsA = { ...panel.bounds, [`${cutAxis}1`]: cutCoord };
    const boundsB = { ...panel.bounds, [`${cutAxis}0`]: cutCoord };
    const clearA = computeClearOpening(panel.axis, boundsA, topology.profile);
    const clearB = computeClearOpening(panel.axis, boundsB, topology.profile);

    if (clearA.u >= MIN_PANEL_CLEAR && clearA.v >= MIN_PANEL_CLEAR) {
      nextPanels.push({ ...panel, id: `${panel.id}_${sufA}`, bounds: boundsA, clearOpening: clearA });
    }
    if (clearB.u >= MIN_PANEL_CLEAR && clearB.v >= MIN_PANEL_CLEAR) {
      nextPanels.push({ ...panel, id: `${panel.id}_${sufB}`, bounds: boundsB, clearOpening: clearB });
    }
  }

  topology.panels = nextPanels;
  return didSplit;
}

function isSegmentCoveredByRails(topology, runAxis, ax1, val1, ax2, val2, segStart, segEnd) {
  const intervals = [];
  for (const edge of topology.edges) {
    if (edge.axis !== runAxis) continue;
    const ea = getNode(topology, edge.from);
    const eb = getNode(topology, edge.to);
    if (Math.abs(ea[ax1] - val1) > EPS || Math.abs(ea[ax2] - val2) > EPS) continue;
    intervals.push([Math.min(ea[runAxis], eb[runAxis]), Math.max(ea[runAxis], eb[runAxis])]);
  }
  return mergeIntervals(intervals).some(([lo, hi]) => lo <= segStart + EPS && hi >= segEnd - EPS);
}

function isPanelFramed(topology, panel) {
  const ax = panel.axis;
  const [u, v] = ['x', 'y', 'z'].filter((k) => k !== ax);
  const b = panel.bounds;
  const u0 = b[`${u}0`], u1 = b[`${u}1`];
  const v0 = b[`${v}0`], v1 = b[`${v}1`];
  return (
    isSegmentCoveredByRails(topology, u, ax, panel.coord, v, v0, u0, u1) &&
    isSegmentCoveredByRails(topology, u, ax, panel.coord, v, v1, u0, u1) &&
    isSegmentCoveredByRails(topology, v, ax, panel.coord, u, u0, v0, v1) &&
    isSegmentCoveredByRails(topology, v, ax, panel.coord, u, u1, v0, v1)
  );
}

function getPanelCellSides(topology, panel) {
  const ax = panel.axis;
  const [u, v] = ['x', 'y', 'z'].filter((k) => k !== ax);
  const p = panel.bounds;
  let hasMinus = false;
  let hasPlus = false;

  for (const cell of topology.cells) {
    const c = cell.bounds;
    const overlapU = Math.min(p[`${u}1`], c[`${u}1`]) - Math.max(p[`${u}0`], c[`${u}0`]);
    const overlapV = Math.min(p[`${v}1`], c[`${v}1`]) - Math.max(p[`${v}0`], c[`${v}0`]);
    if (overlapU <= EPS || overlapV <= EPS) continue;

    if (Math.abs(c[`${ax}1`] - panel.coord) < EPS) hasMinus = true;
    if (Math.abs(c[`${ax}0`] - panel.coord) < EPS) hasPlus = true;
  }
  return { hasMinus, hasPlus, count: (hasMinus ? 1 : 0) + (hasPlus ? 1 : 0) };
}

function getAllowedOverlayDirs(topology, panel) {
  if (!topology || !panel) return [];
  const ax = panel.axis;
  const [u, v] = ['x', 'y', 'z'].filter((k) => k !== ax);
  const b = panel.bounds;
  const u0 = b[`${u}0`], u1 = b[`${u}1`];
  const v0 = b[`${v}0`], v1 = b[`${v}1`];
  const corners = [
    [u0, v0],
    [u0, v1],
    [u1, v0],
    [u1, v1],
  ];

  const sides = getPanelCellSides(topology, panel);
  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));
  const allowed = [];

  for (const dir of [1, -1]) {
    if (dir === 1 && sides.hasPlus) continue;
    if (dir === -1 && sides.hasMinus) continue;

    let blockedInterior = false;
    const blockedCorners = new Set();

    for (const edge of topology.edges || []) {
      if (edge.axis !== ax) continue;
      const nA = nodeMap.get(edge.from);
      const nB = nodeMap.get(edge.to);
      if (!nA || !nB) continue;

      const lo = Math.min(nA[ax], nB[ax]);
      const hi = Math.max(nA[ax], nB[ax]);
      const protrudes =
        dir === 1
          ? hi > panel.coord + EPS && lo <= panel.coord + EPS
          : lo < panel.coord - EPS && hi >= panel.coord - EPS;
      if (!protrudes) continue;

      const eU = nA[u];
      const eV = nA[v];

      // A column passing strictly through the panel opening blocks this side
      if (eU > u0 + EPS && eU < u1 - EPS && eV > v0 + EPS && eV < v1 - EPS) {
        blockedInterior = true;
        break;
      }

      // Track corners where columns continue past the panel plane
      for (let i = 0; i < corners.length; i++) {
        if (Math.abs(eU - corners[i][0]) <= EPS && Math.abs(eV - corners[i][1]) <= EPS) {
          blockedCorners.add(i);
        }
      }
    }

    if (!blockedInterior && blockedCorners.size < 4) {
      allowed.push(dir);
    }
  }

  return allowed;
}

export function canPanelUseOverlay(topology, panelOrId) {
  const panel =
    typeof panelOrId === 'string'
      ? topology?.panels.find((p) => p.id === panelOrId)
      : panelOrId;
  if (!panel) return false;
  return getAllowedOverlayDirs(topology, panel).length > 0;
}

function pruneFloatingPanels(topology) {
  topology.panels = topology.panels.filter((panel) => {
    if (panel.clearOpening.u < MIN_PANEL_CLEAR || panel.clearOpening.v < MIN_PANEL_CLEAR) {
      return false;
    }
    const sides = getPanelCellSides(topology, panel);
    if (sides.count === 0 && panel.source !== 'manual') return false;
    if (!isPanelFramed(topology, panel)) return false;

    if (panel.axis !== 'y' && sides.count < 2 && !panel.keepExposed) {
      panel.enabled = false;
    }

    if (panel.mount === 'overlay') {
      const allowedDirs = getAllowedOverlayDirs(topology, panel);
      if (allowedDirs.length === 0) {
        panel.mount = 'flush';
        panel.mergedOverlay = false;
      } else if (!allowedDirs.includes(panel.overlayDir)) {
        panel.overlayDir = allowedDirs[0];
      }
    }
    return true;
  });
}

function healUnseparatedPanels(topology) {
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < topology.panels.length; i++) {
      for (let j = i + 1; j < topology.panels.length; j++) {
        const a = topology.panels[i];
        const b = topology.panels[j];
        if (a.axis !== b.axis || Math.abs(a.coord - b.coord) > EPS) continue;
        if (a.mount !== b.mount || a.enabled !== b.enabled) continue;

        const [u, v] = ['x', 'y', 'z'].filter((ax) => ax !== a.axis);
        for (const [sep, span] of [[u, v], [v, u]]) {
          const sameSpan =
            Math.abs(a.bounds[`${span}0`] - b.bounds[`${span}0`]) < EPS &&
            Math.abs(a.bounds[`${span}1`] - b.bounds[`${span}1`]) < EPS;
          if (!sameSpan) continue;

          let seam = null;
          let lo, hi;
          if (Math.abs(a.bounds[`${sep}1`] - b.bounds[`${sep}0`]) < EPS) {
            seam = a.bounds[`${sep}1`];
            lo = a.bounds[`${sep}0`];
            hi = b.bounds[`${sep}1`];
          } else if (Math.abs(b.bounds[`${sep}1`] - a.bounds[`${sep}0`]) < EPS) {
            seam = b.bounds[`${sep}1`];
            lo = b.bounds[`${sep}0`];
            hi = a.bounds[`${sep}1`];
          }
          if (seam === null) continue;

          const hasRail = isSegmentCoveredByRails(
            topology,
            span,
            a.axis,
            a.coord,
            sep,
            seam,
            a.bounds[`${span}0`],
            a.bounds[`${span}1`]
          );

          if (!hasRail) {
            const newBounds = { ...a.bounds, [`${sep}0`]: lo, [`${sep}1`]: hi };
            const baseA = a.id.replace(/_(L|R|B|T|Bk|Fr)$/, '');
            const baseB = b.id.replace(/_(L|R|B|T|Bk|Fr)$/, '');
            const newId = baseA === baseB ? baseA : a.id;

            topology.panels.splice(j, 1);
            topology.panels[i] = {
              ...a,
              id: newId,
              bounds: newBounds,
              clearOpening: computeClearOpening(a.axis, newBounds, topology.profile),
            };
            merged = true;
            break outer;
          }
        }
      }
    }
  }
}

function assignLabels(topology) {
  topology.cells.sort(
    (a, b) =>
      a.bounds.x0 - b.bounds.x0 ||
      a.bounds.y0 - b.bounds.y0 ||
      a.bounds.z0 - b.bounds.z0
  );
  topology.cells.forEach((cell, idx) => {
    cell.label = indexToLetters(idx);
  });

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

function syncPanelsOnly(topology) {
  let changed = true;
  let guard = 0;
  while (changed && guard < 12) {
    changed = false;
    guard += 1;
    for (const edge of topology.edges) {
      if (splitPanelsByEdge(topology, edge)) changed = true;
    }
  }

  healUnseparatedPanels(topology);
  pruneFloatingPanels(topology);
  assignLabels(topology);
}

function syncEdgesAndPanels(topology) {
  trimAndSyncBounds(topology);
  rebuildEdgesFromCells(topology);
  syncPanelsOnly(topology);
}

export function cloneTopology(topology) {
  return JSON.parse(JSON.stringify(topology));
}

export function snapSplitRatio(cell, axis, rawRatio, profile, snapMm = 0) {
  const b = cell.bounds;
  const minK = `${axis}0`;
  const maxK = `${axis}1`;
  const span = b[maxK] - b[minK];
  if (span <= 0) return 0.5;

  let coord = b[minK] + span * rawRatio;

  if (snapMm > 0) {
    const hp = profile / 2;
    coord = hp + Math.round((coord - hp) / snapMm) * snapMm;
  }

  const minCoord = b[minK] + profile * 0.75;
  const maxCoord = b[maxK] - profile * 0.75;
  coord = Math.max(minCoord, Math.min(maxCoord, coord));

  return (coord - b[minK]) / span;
}

export function createBoxTopology({ width = 600, depth = 400, height = 800, profile = 20 } = {}) {
  const minDim = profile * 3;
  if (width < minDim || depth < minDim || height < minDim) {
    throw new Error(`Box dimensions must be at least ${minDim} mm for a ${profile} mm profile.`);
  }

  const hp = profile / 2;
  const topology = {
    bounds: { width, depth, height },
    profile,
    nodes: [],
    edges: [],
    cells: [
      {
        id: 'c0',
        label: 'A',
        parent: null,
        bounds: { x0: hp, x1: width - hp, y0: hp, y1: height - hp, z0: hp, z1: depth - hp },
      },
    ],
    panels: [],
    customRails: [],
    deletedRails: [],
    jointConnections: {},
    nodePriorities: {},
    warnings: [],
    _nextId: { node: 0, edge: 0, partition: 0, merge: 0, deletedRail: 0, customRail: 0 },
  };

  syncEdgesAndPanels(topology);
  return topology;
}

function remapCoordMap(mapObj, mapX, mapY, mapZ) {
  if (!mapObj) return mapObj;
  const next = {};
  for (const [key, val] of Object.entries(mapObj)) {
    const parts = key.split('|');
    if (parts.length === 3) {
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      const z = Number(parts[2]);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        next[`${round2(mapX(x))}|${round2(mapY(y))}|${round2(mapZ(z))}`] = val;
        continue;
      }
    }
    next[key] = val;
  }
  return next;
}

function remapJointConnections(topology, mapX, mapY, mapZ) {
  if (topology.jointConnections) {
    topology.jointConnections = remapCoordMap(topology.jointConnections, mapX, mapY, mapZ);
  }
  if (topology.nodePriorities) {
    topology.nodePriorities = remapCoordMap(topology.nodePriorities, mapX, mapY, mapZ);
  }
}

export function resizeCabinet(topology, { width, depth, height, profile, snapMm = 0 }) {
  const newP = profile ?? topology.profile;
  const newW = width ?? topology.bounds.width;
  const newD = depth ?? topology.bounds.depth;
  const newH = height ?? topology.bounds.height;

  const minDim = newP * 2;
  if (newW < minDim || newD < minDim || newH < minDim) {
    throw new Error(`Cabinet dimensions must be at least ${minDim} mm.`);
  }

  const oldP = topology.profile;
  const oldHp = oldP / 2;
  const newHp = newP / 2;

  const oldSpanX = topology.bounds.width - oldP;
  const oldSpanY = topology.bounds.height - oldP;
  const oldSpanZ = topology.bounds.depth - oldP;

  const newSpanX = newW - newP;
  const newSpanY = newH - newP;
  const newSpanZ = newD - newP;

 const minClear = newP;

  const makeMapper = (oldSpan, newSpan, step) => (v) => {
    if (Math.abs(v - oldHp) < EPS) return newHp;
    if (Math.abs(v - (oldHp + oldSpan)) < EPS) return round2(newHp + newSpan);
    const raw = newHp + ((v - oldHp) / oldSpan) * newSpan;
    if (step > 0) {
      const snapped = newHp + Math.round((raw - newHp) / step) * step;
      return round2(Math.max(newHp + newP, Math.min(newHp + newSpan - newP, snapped)));
    }
    return round2(raw);
  };

  const buildMappers = (step) => ({
    x: makeMapper(oldSpanX, newSpanX, step),
    y: makeMapper(oldSpanY, newSpanY, step),
    z: makeMapper(oldSpanZ, newSpanZ, step),
  });

  const allCellsValid = (m) =>
    topology.cells.every((cell) => {
      const cw = round2(m.x(cell.bounds.x1) - m.x(cell.bounds.x0) - newP);
      const ch = round2(m.y(cell.bounds.y1) - m.y(cell.bounds.y0) - newP);
      const cd = round2(m.z(cell.bounds.z1) - m.z(cell.bounds.z0) - newP);
      return cw >= minClear && ch >= minClear && cd >= minClear;
    });

  let mappers = buildMappers(snapMm);
  if (snapMm > 0 && !allCellsValid(mappers)) {
    mappers = buildMappers(1);
    if (!allCellsValid(mappers)) mappers = buildMappers(0);
  }
  const { x: mapX, y: mapY, z: mapZ } = mappers;

  for (const cell of topology.cells) {
    const nx0 = mapX(cell.bounds.x0), nx1 = mapX(cell.bounds.x1);
    const ny0 = mapY(cell.bounds.y0), ny1 = mapY(cell.bounds.y1);
    const nz0 = mapZ(cell.bounds.z0), nz1 = mapZ(cell.bounds.z1);
    const cw = round2(nx1 - nx0 - newP);
    const ch = round2(ny1 - ny0 - newP);
    const cd = round2(nz1 - nz0 - newP);
    if (cw < minClear || ch < minClear || cd < minClear) {
      throw new Error(
        `Cannot shrink further: Cell ${cell.label} would have only ${Math.min(cw, ch, cd)} mm clear (min ${minClear} mm).`
      );
    }
  }

  for (const cell of topology.cells) {
    cell.bounds = {
      x0: mapX(cell.bounds.x0),
      x1: mapX(cell.bounds.x1),
      y0: mapY(cell.bounds.y0),
      y1: mapY(cell.bounds.y1),
      z0: mapZ(cell.bounds.z0),
      z1: mapZ(cell.bounds.z1),
    };
  }

  for (const panel of topology.panels) {
    panel.bounds = {
      x0: mapX(panel.bounds.x0),
      x1: mapX(panel.bounds.x1),
      y0: mapY(panel.bounds.y0),
      y1: mapY(panel.bounds.y1),
      z0: mapZ(panel.bounds.z0),
      z1: mapZ(panel.bounds.z1),
    };
    panel.coord = panel.bounds[`${panel.axis}0`];
    panel.clearOpening = computeClearOpening(panel.axis, panel.bounds, newP);
  }

  for (const list of [topology.customRails, topology.deletedRails]) {
    for (const r of list || []) {
      const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== r.axis);
      r.u = mappers[uAx](r.u);
      r.v = mappers[vAx](r.v);
      r.lo = mappers[r.axis](r.lo);
      r.hi = mappers[r.axis](r.hi);
    }
  }

  topology.profile = newP;
  topology.bounds = { width: newW, depth: newD, height: newH };
  remapJointConnections(topology, mapX, mapY, mapZ);
  syncEdgesAndPanels(topology);
  return topology;
}

function mergePanelsAcrossSeam(topology, sepAxis, seamVal) {
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < topology.panels.length; i++) {
      for (let j = i + 1; j < topology.panels.length; j++) {
        const a = topology.panels[i];
        const b = topology.panels[j];
        if (a.axis === sepAxis || b.axis !== a.axis) continue;
        if (Math.abs(a.coord - b.coord) > EPS) continue;
        if (a.partitionId !== b.partitionId) continue;

        const spanAxis = ['x', 'y', 'z'].find((ax) => ax !== a.axis && ax !== sepAxis);
        const sameSpan =
          Math.abs(a.bounds[`${spanAxis}0`] - b.bounds[`${spanAxis}0`]) < EPS &&
          Math.abs(a.bounds[`${spanAxis}1`] - b.bounds[`${spanAxis}1`]) < EPS;
        if (!sameSpan) continue;

        let lo = null, hi = null;
        if (
          Math.abs(a.bounds[`${sepAxis}1`] - seamVal) < EPS &&
          Math.abs(b.bounds[`${sepAxis}0`] - seamVal) < EPS
        ) {
          lo = a.bounds[`${sepAxis}0`];
          hi = b.bounds[`${sepAxis}1`];
        } else if (
          Math.abs(b.bounds[`${sepAxis}1`] - seamVal) < EPS &&
          Math.abs(a.bounds[`${sepAxis}0`] - seamVal) < EPS
        ) {
          lo = b.bounds[`${sepAxis}0`];
          hi = a.bounds[`${sepAxis}1`];
        }

        if (lo !== null) {
          const newBounds = { ...a.bounds, [`${sepAxis}0`]: lo, [`${sepAxis}1`]: hi };
          const baseA = a.id.replace(/_(L|R|B|T|Bk|Fr)$/, '');
          const baseB = b.id.replace(/_(L|R|B|T|Bk|Fr)$/, '');
          topology.panels.splice(j, 1);
          topology.panels[i] = {
            ...a,
            id: baseA === baseB ? baseA : a.id,
            bounds: newBounds,
            clearOpening: computeClearOpening(a.axis, newBounds, topology.profile),
          };
          changed = true;
          break outer;
        }
      }
    }
  }
}

function hasUnmovedCellEdge(topology, movedSet, rAxis, rUVal, rVVal, segLo, segHi) {
  const [rU, rV] = ['x', 'y', 'z'].filter((k) => k !== rAxis);
  for (const c of topology.cells) {
    if (movedSet.has(c)) continue;
    const b = c.bounds;
    const matchU = Math.abs(b[`${rU}0`] - rUVal) < EPS || Math.abs(b[`${rU}1`] - rUVal) < EPS;
    const matchV = Math.abs(b[`${rV}0`] - rVVal) < EPS || Math.abs(b[`${rV}1`] - rVVal) < EPS;
    if (!matchU || !matchV) continue;
    const overlap = Math.min(b[`${rAxis}1`], segHi) - Math.max(b[`${rAxis}0`], segLo);
    if (overlap > EPS) return true;
  }
  return false;
}

function remapRailListForFaceMove(topology, list, { axis, u, v, oldVal, newVal, uMin, uMax, vMin, vMax, movedSet, keepIfUnmoved = false }) {
  if (!list?.length) return list;
  const next = [];

  for (const r of list) {
    // Case 1: Rail runs ALONG the moved axis (lengthwise stretch / shrink)
    if (r.axis === axis) {
      const inFootprint =
        r.u >= uMin - EPS && r.u <= uMax + EPS &&
        r.v >= vMin - EPS && r.v <= vMax + EPS;
      if (!inFootprint) {
        next.push(r);
        continue;
      }
      let nextLo = r.lo;
      let nextHi = r.hi;
      if (Math.abs(r.lo - oldVal) < EPS) nextLo = newVal;
      if (Math.abs(r.hi - oldVal) < EPS) nextHi = newVal;
      if (nextHi > nextLo + EPS) {
        next.push({ ...r, lo: round2(nextLo), hi: round2(nextHi) });
      }
      continue;
    }

    // Case 2: Rail lies ON the moved plane (sideways shift)
    const [rU, rV] = ['x', 'y', 'z'].filter((k) => k !== r.axis);
    const axisIsU = rU === axis;
    const coordOnAxis = axisIsU ? r.u : r.v;
    if (Math.abs(coordOnAxis - oldVal) >= EPS) {
      next.push(r);
      continue;
    }

    const otherAxis = axisIsU ? rV : rU;
    const otherCoord = axisIsU ? r.v : r.u;
    const otherMin = otherAxis === u ? uMin : vMin;
    const otherMax = otherAxis === u ? uMax : vMax;
    if (otherCoord < otherMin - EPS || otherCoord > otherMax + EPS) {
      next.push(r);
      continue;
    }

    const spanMin = r.axis === u ? uMin : vMin;
    const spanMax = r.axis === u ? uMax : vMax;
    const ovLo = round2(Math.max(r.lo, spanMin));
    const ovHi = round2(Math.min(r.hi, spanMax));
    if (ovHi <= ovLo + EPS) {
      next.push(r);
      continue;
    }

    // Keep any portion outside the moved footprint at the old plane
    const rem = subtractIntervals([[r.lo, r.hi]], [[ovLo, ovHi]]);
    for (const [s, e] of rem) {
      next.push({ ...r, lo: round2(s), hi: round2(e) });
    }

    // Shift the overlapping portion to the new plane
    next.push({
      ...r,
      u: axisIsU ? round2(newVal) : r.u,
      v: axisIsU ? r.v : round2(newVal),
      lo: ovLo,
      hi: ovHi,
    });

    // If an unmoved neighbor cell still shares an edge at the old plane, preserve its cutout too
    if (keepIfUnmoved && hasUnmovedCellEdge(topology, movedSet, r.axis, r.u, r.v, ovLo, ovHi)) {
      next.push({ ...r, lo: ovLo, hi: ovHi });
    }
  }

  return next;
}

export function addNodeOnRail(topology, edgeId, offsetFromStartMm) {
  const edge = topology.edges.find((e) => e.id === edgeId);
  if (!edge) throw new Error('Rail not found.');

  const a = getNode(topology, edge.from);
  const b = getNode(topology, edge.to);
  if (!a || !b) throw new Error('Rail endpoints not found.');

  const ax = edge.axis;
  const lo = Math.min(a[ax], b[ax]);
  const hi = Math.max(a[ax], b[ax]);
  const span = round2(hi - lo);
  const offset = round2(Number(offsetFromStartMm));

  if (!Number.isFinite(offset) || offset < 5 || offset > span - 5) {
    throw new Error(`Offset must be between 5 mm and ${round2(span - 5)} mm.`);
  }

  const pt = { x: round2(a.x), y: round2(a.y), z: round2(a.z) };
  pt[ax] = round2(lo + offset);

  const dup = topology.nodes.some(
    (n) => Math.abs(n.x - pt.x) < 1 && Math.abs(n.y - pt.y) < 1 && Math.abs(n.z - pt.z) < 1
  );
  if (dup) {
    throw new Error('A node already exists at that position on the rail.');
  }

  topology.customNodes = topology.customNodes || [];
  topology._nextId.customNode = topology._nextId.customNode || 0;
  topology.customNodes.push({
    id: `cn${topology._nextId.customNode++}`,
    x: pt.x,
    y: pt.y,
    z: pt.z,
  });

  syncEdgesAndPanels(topology);
  return topology.nodes.find(
    (n) => Math.abs(n.x - pt.x) < EPS && Math.abs(n.y - pt.y) < EPS && Math.abs(n.z - pt.z) < EPS
  );
}

export function moveCellFace(topology, cellId, axis, side, targetCoord) {
  if (!['x', 'y', 'z'].includes(axis) || !['min', 'max'].includes(side)) {
    throw new Error(`Invalid face move (${axis}, ${side}).`);
  }
  const cell = topology.cells.find((c) => c.id === cellId);
  if (!cell) throw new Error(`Cell '${cellId}' not found.`);
  const oldCoord = cell.bounds[side === 'max' ? `${axis}1` : `${axis}0`];

  const p = topology.profile;
  const hp = p / 2;
  const minClear = p;
  const [u, v] = ['x', 'y', 'z'].filter((k) => k !== axis);
  const a0 = `${axis}0`;
  const a1 = `${axis}1`;
  const dimKey = axis === 'x' ? 'width' : axis === 'y' ? 'height' : 'depth';

  const oldVal = side === 'max' ? cell.bounds[a1] : cell.bounds[a0];
  const newVal = round2(targetCoord);
  if (Math.abs(newVal - oldVal) < EPS) return topology;

  const overlapsUV = (bA, bB) =>
    Math.min(bA[`${u}1`], bB[`${u}1`]) - Math.max(bA[`${u}0`], bB[`${u}0`]) > EPS &&
    Math.min(bA[`${v}1`], bB[`${v}1`]) - Math.max(bA[`${v}0`], bB[`${v}0`]) > EPS;

  const sideLow = new Set();
  const sideHigh = new Set();

  const isGlobalOuterMax = side === 'max' && Math.abs(oldVal - (topology.bounds[dimKey] - hp)) < EPS;
  const isGlobalOuterMin = side === 'min' && Math.abs(oldVal - hp) < EPS;

  if (isGlobalOuterMax) {
    for (const c of topology.cells) {
      if (Math.abs(c.bounds[a1] - oldVal) < EPS) sideLow.add(c);
    }
  } else if (isGlobalOuterMin) {
    for (const c of topology.cells) {
      if (Math.abs(c.bounds[a0] - oldVal) < EPS) sideHigh.add(c);
    }
  } else {
    if (side === 'max') sideLow.add(cell);
    else sideHigh.add(cell);

    let grew = true;
    while (grew) {
      grew = false;
      for (const c of topology.cells) {
        if (Math.abs(c.bounds[a0] - oldVal) < EPS && !sideHigh.has(c)) {
          if ([...sideLow].some((lo) => overlapsUV(lo.bounds, c.bounds))) {
            sideHigh.add(c);
            grew = true;
          }
        }
        if (Math.abs(c.bounds[a1] - oldVal) < EPS && !sideLow.has(c)) {
          if ([...sideHigh].some((hi) => overlapsUV(hi.bounds, c.bounds))) {
            sideLow.add(c);
            grew = true;
          }
        }
      }
    }
  }

  for (const c of sideLow) {
    const clear = round2(newVal - c.bounds[a0] - p);
    if (clear < minClear) {
      throw new Error(`Cell ${c.label} would become too small (${clear} mm < ${minClear} mm min).`);
    }
  }
  for (const c of sideHigh) {
    const clear = round2(c.bounds[a1] - newVal - p);
    if (clear < minClear) {
      throw new Error(`Cell ${c.label} would become too small (${clear} mm < ${minClear} mm min).`);
    }
  }

  const movedCells = [...sideLow, ...sideHigh];
  const uMin = Math.min(...movedCells.map((c) => c.bounds[`${u}0`]));
  const uMax = Math.max(...movedCells.map((c) => c.bounds[`${u}1`]));
  const vMin = Math.min(...movedCells.map((c) => c.bounds[`${v}0`]));
  const vMax = Math.max(...movedCells.map((c) => c.bounds[`${v}1`]));

  mergePanelsAcrossSeam(topology, axis, oldVal);

  for (const panel of topology.panels) {
    const pb = panel.bounds;
    const insideFootprint =
      pb[`${u}0`] >= uMin - EPS && pb[`${u}1`] <= uMax + EPS &&
      pb[`${v}0`] >= vMin - EPS && pb[`${v}1`] <= vMax + EPS;

    if (panel.axis === axis && Math.abs(panel.coord - oldVal) < EPS && insideFootprint) {
      panel.coord = newVal;
      pb[a0] = newVal;
      pb[a1] = newVal;
      continue;
    }

    if (panel.axis !== axis && insideFootprint) {
      let changed = false;
      if (Math.abs(pb[a1] - oldVal) < EPS && newVal > pb[a0] + p) {
        pb[a1] = newVal;
        changed = true;
      } else if (Math.abs(pb[a0] - oldVal) < EPS && newVal < pb[a1] - p) {
        pb[a0] = newVal;
        changed = true;
      }
      if (changed) {
        panel.clearOpening = computeClearOpening(panel.axis, pb, p);
      }
    }
  }

const movedSet = new Set(movedCells);
  const moveCtx = { axis, u, v, oldVal, newVal, uMin, uMax, vMin, vMax, movedSet };
  topology.deletedRails = remapRailListForFaceMove(topology, topology.deletedRails, {
    ...moveCtx,
    keepIfUnmoved: true,
  });
  topology.customRails = remapRailListForFaceMove(topology, topology.customRails, moveCtx);

  for (const cn of topology.customNodes || []) {
    const inFootprint =
      cn[u] >= uMin - EPS && cn[u] <= uMax + EPS &&
      cn[v] >= vMin - EPS && cn[v] <= vMax + EPS;
    if (inFootprint && Math.abs(cn[axis] - oldVal) < EPS) {
      cn[axis] = round2(newVal);
    }
  }

  for (const c of sideLow) c.bounds[a1] = newVal;
  for (const c of sideHigh) c.bounds[a0] = newVal;


  const mapMoved = (v) => (Math.abs(v - oldCoord) < EPS ? targetCoord : v);
  remapJointConnections(
    topology,
    axis === 'x' ? mapMoved : (v) => v,
    axis === 'y' ? mapMoved : (v) => v,
    axis === 'z' ? mapMoved : (v) => v
  );
  syncEdgesAndPanels(topology);
  return topology;
}

export function resizeCell(topology, cellId, axis, targetClearMm) {
  const p = topology.profile;
  const hp = p / 2;
  if (!Number.isFinite(targetClearMm) || targetClearMm < p) {
    throw new Error(`Clear dimension must be at least ${p} mm.`);
  }
  const cell = topology.cells.find((c) => c.id === cellId);
  if (!cell) throw new Error(`Cell '${cellId}' not found.`);

  const [u, v] = ['x', 'y', 'z'].filter((k) => k !== axis);
  const a0 = `${axis}0`;
  const a1 = `${axis}1`;
  const dimKey = axis === 'x' ? 'width' : axis === 'y' ? 'height' : 'depth';

  const overlapsUV = (bA, bB) =>
    Math.min(bA[`${u}1`], bB[`${u}1`]) - Math.max(bA[`${u}0`], bB[`${u}0`]) > EPS &&
    Math.min(bA[`${v}1`], bB[`${v}1`]) - Math.max(bA[`${v}0`], bB[`${v}0`]) > EPS;

  const hasNeighborAbove = topology.cells.some(
    (o) => o.id !== cell.id && Math.abs(o.bounds[a0] - cell.bounds[a1]) < EPS && overlapsUV(cell.bounds, o.bounds)
  );
  const hasNeighborBelow = topology.cells.some(
    (o) => o.id !== cell.id && Math.abs(o.bounds[a1] - cell.bounds[a0]) < EPS && overlapsUV(cell.bounds, o.bounds)
  );
  const maxIsOuterWall = Math.abs(cell.bounds[a1] - (topology.bounds[dimKey] - hp)) < EPS;

  if (!hasNeighborAbove && maxIsOuterWall && hasNeighborBelow) {
    return moveCellFace(topology, cellId, axis, 'min', cell.bounds[a1] - p - targetClearMm);
  }
  return moveCellFace(topology, cellId, axis, 'max', cell.bounds[a0] + p + targetClearMm);
}

export function splitCell(topology, cellId, axis, ratio = 0.5, { mount = 'flush', enabled = true } = {}) {
  if (!['x', 'y', 'z'].includes(axis)) {
    throw new Error(`Axis must be 'x', 'y', or 'z' (got '${axis}').`);
  }
  if (ratio <= 0 || ratio >= 1) {
    throw new Error(`Ratio must be between 0 and 1 (got ${ratio}).`);
  }

  const actualEnabled = mount === 'none' ? false : enabled;
  const actualMount = mount === 'none' ? 'flush' : mount;

  if (!PANEL_MOUNTS[actualMount]) {
    throw new Error(`Invalid mount '${actualMount}'. Use: ${Object.keys(PANEL_MOUNTS).join(', ')}.`);
  }

  const cellIndex = topology.cells.findIndex((c) => c.id === cellId);
  if (cellIndex === -1) {
    throw new Error(`Cell '${cellId}' not found.`);
  }

  const cell = topology.cells[cellIndex];
  const b = cell.bounds;
  const p = topology.profile;

  const minKey = `${axis}0`;
  const maxKey = `${axis}1`;
  const span = b[maxKey] - b[minKey];
  const coord = round2(b[minKey] + span * ratio);

  const clearA = round2((coord - b[minKey]) - p);
  const clearB = round2((b[maxKey] - coord) - p);
  const minClear = p;

  if (clearA < minClear || clearB < minClear) {
    throw new Error(
      `Split rejected on Cell ${cell.label || cellId}: smallest clear bay (${Math.min(clearA, clearB)} mm) is below ${minClear} mm minimum.`
    );
  }

  let childA, childB, kind, panelBounds;
  if (axis === 'x') {
    kind = 'vertical-wall';
    panelBounds = { x0: coord, x1: coord, y0: b.y0, y1: b.y1, z0: b.z0, z1: b.z1 };
    childA = { id: `${cellId}_L`, parent: cellId, bounds: { ...b, x1: coord } };
    childB = { id: `${cellId}_R`, parent: cellId, bounds: { ...b, x0: coord } };
  } else if (axis === 'y') {
    kind = 'shelf';
    panelBounds = { x0: b.x0, x1: b.x1, y0: coord, y1: coord, z0: b.z0, z1: b.z1 };
    childA = { id: `${cellId}_B`, parent: cellId, bounds: { ...b, y1: coord } };
    childB = { id: `${cellId}_T`, parent: cellId, bounds: { ...b, y0: coord } };
  } else {
    kind = 'depth-wall';
    panelBounds = { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, z0: coord, z1: coord };
    childA = { id: `${cellId}_Bk`, parent: cellId, bounds: { ...b, z1: coord } };
    childB = { id: `${cellId}_Fr`, parent: cellId, bounds: { ...b, z0: coord } };
  }

  const partitionId = `p${topology._nextId.partition++}`;
  const panel = {
    id: `panel_${partitionId}`,
    partitionId,
    kind,
    axis,
    coord,
    mount: actualMount,
    enabled: actualEnabled,
    keepExposed: false,
    bounds: panelBounds,
    clearOpening: computeClearOpening(axis, panelBounds, p),
  };

  topology.panels.push(panel);
  topology.cells.splice(cellIndex, 1, childA, childB);

  syncEdgesAndPanels(topology);

  return { panel, cells: [childA, childB] };
}

export function removeCell(topology, cellId) {
  if (topology.cells.length <= 1) {
    throw new Error('Cannot remove the last remaining cell.');
  }
  const idx = topology.cells.findIndex((c) => c.id === cellId);
  if (idx === -1) {
    throw new Error(`Cell '${cellId}' not found.`);
  }

  const [removed] = topology.cells.splice(idx, 1);
  syncEdgesAndPanels(topology);
  return { removedCell: removed };
}

function findSharedFace(cellA, cellB) {
  const a = cellA.bounds;
  const b = cellB.bounds;
  const labels = {
    x: ['right', 'left'],
    y: ['above', 'below'],
    z: ['front', 'back'],
  };

  for (const ax of ['x', 'y', 'z']) {
    const [u, v] = ['x', 'y', 'z'].filter((k) => k !== ax);
    const sameOtherAxes =
      Math.abs(a[`${u}0`] - b[`${u}0`]) < EPS &&
      Math.abs(a[`${u}1`] - b[`${u}1`]) < EPS &&
      Math.abs(a[`${v}0`] - b[`${v}0`]) < EPS &&
      Math.abs(a[`${v}1`] - b[`${v}1`]) < EPS;
    if (!sameOtherAxes) continue;

    if (Math.abs(a[`${ax}1`] - b[`${ax}0`]) < EPS) {
      return {
        axis: ax,
        coord: a[`${ax}1`],
        direction: labels[ax][0],
        faceRect: { u, v, u0: a[`${u}0`], u1: a[`${u}1`], v0: a[`${v}0`], v1: a[`${v}1`] },
        mergedBounds: { ...a, [`${ax}1`]: b[`${ax}1`] },
      };
    }
    if (Math.abs(b[`${ax}1`] - a[`${ax}0`]) < EPS) {
      return {
        axis: ax,
        coord: b[`${ax}1`],
        direction: labels[ax][1],
        faceRect: { u, v, u0: a[`${u}0`], u1: a[`${u}1`], v0: a[`${v}0`], v1: a[`${v}1`] },
        mergedBounds: { ...a, [`${ax}0`]: b[`${ax}0`] },
      };
    }
  }
  return null;
}

export function getMergeableNeighbors(topology, cellId) {
  const cell = topology.cells.find((c) => c.id === cellId);
  if (!cell) return [];

  const neighbors = [];
  for (const other of topology.cells) {
    if (other.id === cellId) continue;
    const shared = findSharedFace(cell, other);
    if (shared) {
      neighbors.push({
        cellId: other.id,
        label: other.label || other.id,
        axis: shared.axis,
        direction: shared.direction,
      });
    }
  }
  return neighbors;
}

export function mergeCells(topology, cellIdA, cellIdB) {
  const idxA = topology.cells.findIndex((c) => c.id === cellIdA);
  const idxB = topology.cells.findIndex((c) => c.id === cellIdB);
  if (idxA === -1 || idxB === -1) {
    throw new Error(`Cannot merge '${cellIdA}' and '${cellIdB}': one of the cells no longer exists.`);
  }

  const cellA = topology.cells[idxA];
  const cellB = topology.cells[idxB];
  const shared = findSharedFace(cellA, cellB);
  if (!shared) {
    throw new Error(`Cells '${cellA.label || cellIdA}' and '${cellB.label || cellIdB}' do not share an exact full face.`);
  }

  const canRestoreParent =
    cellA.parent &&
    cellA.parent === cellB.parent &&
    !topology.cells.some((c) => c.id === cellA.parent);

  const mergedCell = {
    id: canRestoreParent ? cellA.parent : `m${topology._nextId.merge++}`,
    parent: null,
    bounds: shared.mergedBounds,
  };

  const firstIdx = Math.min(idxA, idxB);
  const secondIdx = Math.max(idxA, idxB);
  topology.cells.splice(secondIdx, 1);
  topology.cells.splice(firstIdx, 1, mergedCell);

  const { u, v, u0, u1, v0, v1 } = shared.faceRect;
  topology.panels = topology.panels.filter((panel) => {
    if (panel.axis !== shared.axis || Math.abs(panel.coord - shared.coord) > EPS) return true;
    const insideFace =
      panel.bounds[`${u}0`] >= u0 - EPS &&
      panel.bounds[`${u}1`] <= u1 + EPS &&
      panel.bounds[`${v}0`] >= v0 - EPS &&
      panel.bounds[`${v}1`] <= v1 + EPS;
    return !insideFace;
  });

  syncEdgesAndPanels(topology);
  return { mergedCell };
}

export function setPanelMount(topology, panelId, mount) {
  if (!PANEL_MOUNTS[mount]) {
    throw new Error(`Invalid mount '${mount}'. Use: ${Object.keys(PANEL_MOUNTS).join(', ')}.`);
  }
  const panel = topology.panels.find((p) => p.id === panelId);
  if (!panel) throw new Error(`Panel '${panelId}' not found.`);

  if (mount === 'slot') {
    const mat = getPanelMaterial(panel);
    const maxSlot = getMaxSlotThickness(topology.profile);
    if (mat.thickness > maxSlot + EPS) {
      throw new Error(
        `Cannot use Slot mount: ${mat.thickness} mm exceeds the ${maxSlot} mm limit for ${topology.profile}${topology.profile}. Use Flush/Overlay or pick a thinner sheet.`
      );
    }
  }

  if (mount === 'overlay') {
    const allowedDirs = getAllowedOverlayDirs(topology, panel);
    if (allowedDirs.length === 0) {
      throw new Error(
        'Cannot use Overlay mount: panel is enclosed on both sides by cells or columns. Use Flush or Slot.'
      );
    }
    if (!allowedDirs.includes(panel.overlayDir)) {
      panel.overlayDir = allowedDirs[0];
    }
  }

  panel.mount = mount;
  if (mount !== 'overlay') panel.mergedOverlay = false;
  return panel;
}

export function setPanelMaterial(topology, panelId, { materialId, thickness } = {}) {
  const panel = topology.panels.find((p) => p.id === panelId);
  if (!panel) throw new Error(`Panel '${panelId}' not found.`);

  if (materialId) {
    const preset = getMaterialPreset(materialId);
    panel.materialId = preset.id;
    panel.thickness = Number.isFinite(thickness) && thickness > 0 ? round2(thickness) : preset.thickness;
  } else if (Number.isFinite(thickness) && thickness > 0) {
    panel.thickness = round2(thickness);
  }

  // Idiot-proof guard: auto-switch Slot -> Flush if chosen material is too thick for the T-slot
  let autoSwitchedMount = false;
  const maxSlot = getMaxSlotThickness(topology.profile);
  if (panel.mount === 'slot' && getPanelMaterial(panel).thickness > maxSlot + EPS) {
    panel.mount = 'flush';
    autoSwitchedMount = true;
  }

  return { panel, autoSwitchedMount };
}

export function getMergeableOverlayPanels(topology, panelId) {
  const a = topology.panels.find((p) => p.id === panelId && p.enabled !== false && p.mount === 'overlay');
  if (!a) return [];

  const dirA = getOverlayDir(a, topology);
  const [u, v] = ['x', 'y', 'z'].filter((ax) => ax !== a.axis);
  const results = [];

  for (const b of topology.panels) {
    if (b.id === a.id || b.enabled === false || b.mount !== 'overlay') continue;
    if (b.axis !== a.axis || Math.abs(b.coord - a.coord) > EPS) continue;
    if (getOverlayDir(b, topology) !== dirA) continue;

    for (const [sep, span] of [[u, v], [v, u]]) {
      const sameSpan =
        Math.abs(a.bounds[`${span}0`] - b.bounds[`${span}0`]) < EPS &&
        Math.abs(a.bounds[`${span}1`] - b.bounds[`${span}1`]) < EPS;
      if (!sameSpan) continue;

      if (Math.abs(a.bounds[`${sep}1`] - b.bounds[`${sep}0`]) < EPS) {
        results.push({ panelId: b.id, label: b.label || b.id, sep, lo: a.bounds[`${sep}0`], hi: b.bounds[`${sep}1`] });
        break;
      }
      if (Math.abs(b.bounds[`${sep}1`] - a.bounds[`${sep}0`]) < EPS) {
        results.push({ panelId: b.id, label: b.label || b.id, sep, lo: b.bounds[`${sep}0`], hi: a.bounds[`${sep}1`] });
        break;
      }
    }
  }
  return results;
}

export function mergeOverlayPanels(topology, panelIdA, panelIdB) {
  const idxA = topology.panels.findIndex((p) => p.id === panelIdA);
  const idxB = topology.panels.findIndex((p) => p.id === panelIdB);
  if (idxA === -1 || idxB === -1) throw new Error('One of the overlay panels no longer exists.');

  const match = getMergeableOverlayPanels(topology, panelIdA).find((m) => m.panelId === panelIdB);
  if (!match) throw new Error('These two overlay sheets do not share a full coplanar edge.');

  const a = topology.panels[idxA];
  const b = topology.panels[idxB];
  const newBounds = { ...a.bounds, [`${match.sep}0`]: match.lo, [`${match.sep}1`]: match.hi };
  const matA = getPanelMaterial(a);
  const matB = getPanelMaterial(b);
  const useB = matA.category === 'unassigned' && matB.category !== 'unassigned';

  const mergedPanel = {
    ...a,
    id: `${a.id}_m`,
    mount: 'overlay',
    enabled: true,
    keepExposed: true,
    mergedOverlay: true,
    overlayDir: getOverlayDir(a, topology),
    materialId: useB ? matB.id : matA.id,
    thickness: useB ? matB.thickness : matA.thickness,
    bounds: newBounds,
    clearOpening: computeClearOpening(a.axis, newBounds, topology.profile),
  };

  const first = Math.min(idxA, idxB);
  const second = Math.max(idxA, idxB);
  topology.panels.splice(second, 1);
  topology.panels.splice(first, 1, mergedPanel);

  syncEdgesAndPanels(topology);
  return { mergedPanel };
}

export function setPanelEnabled(topology, panelId, enabled) {
  const panel = topology.panels.find((p) => p.id === panelId);
  if (!panel) throw new Error(`Panel '${panelId}' not found.`);
  panel.enabled = Boolean(enabled);
  if (enabled) panel.keepExposed = true;
  return panel;
}

export function generateBOM(topology, { slotDepth = 5, clearance = 1 } = {}) {
  const extrusionGroups = new Map();
  let totalExtrusionMm = 0;

  for (const edge of topology.edges) {
    const key = `${edge.profile}|${edge.cutLength}`;
    const group = extrusionGroups.get(key) || {
      profile: `${edge.profile}${edge.profile}`,
      cutLength: edge.cutLength,
      qty: 0,
      roles: new Set(),
    };
    group.qty += 1;
    group.roles.add(edge.role);
    extrusionGroups.set(key, group);
    totalExtrusionMm += edge.cutLength;
  }

  const extrusions = [...extrusionGroups.values()]
    .map((g) => ({ ...g, roles: [...g.roles] }))
    .sort((a, b) => b.cutLength - a.cutLength);

  const overlayLayouts = resolveOverlayLayouts(topology, { clearance });
  const allPanels = topology.panels.map((p) => ({
    ...calculatePanelCut(p, { topology, profile: topology.profile, slotDepth, clearance, overlayLayouts }),
    label: p.label || p.id,
    enabled: p.enabled !== false,
  }));

  return {
    extrusions,
    totalBars: topology.edges.length,
    totalMeters: round2(totalExtrusionMm / 1000),
    panels: allPanels.filter((p) => p.enabled),
    openSlots: allPanels.filter((p) => !p.enabled),
    joints: {
      corners: topology.nodes.filter((n) => n.joint === 'corner').length,
      tJoints: topology.nodes.filter((n) => n.joint === 'T-joint').length,
    },
  };
}

// --- Node Operations: Add Cell, Add Custom Aluminum Rail, Delete & Restore Rail ---

function railDirLabel(axis, sign) {
  if (axis === 'x') return sign >= 0 ? '+X right' : '-X left';
  if (axis === 'y') return sign >= 0 ? '+Y up' : '-Y down';
  return sign >= 0 ? '+Z front' : '-Z back';
}

export function getNodeConnectedEdges(topology, nodeId) {
  const node = getNode(topology, nodeId);
  if (!node) return [];

  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));
  const segments = [];
  const seen = new Set();

  for (const edge of topology.edges) {
    const a = nodeMap.get(edge.from);
    const b = nodeMap.get(edge.to);
    if (!a || !b) continue;

    const ax = edge.axis;
    const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== ax);
    if (Math.abs(a[uAx] - node[uAx]) > EPS || Math.abs(a[vAx] - node[vAx]) > EPS) continue;

    const eLo = Math.min(a[ax], b[ax]);
    const eHi = Math.max(a[ax], b[ax]);
    if (node[ax] < eLo - EPS || node[ax] > eHi + EPS) continue;

    const stops = [eLo, eHi];
    for (const n of topology.nodes) {
      if (Math.abs(n[uAx] - node[uAx]) < EPS && Math.abs(n[vAx] - node[vAx]) < EPS) {
        if (n[ax] >= eLo - EPS && n[ax] <= eHi + EPS) stops.push(n[ax]);
      }
    }
    const sorted = [...new Set(stops.map(round2))].sort((p1, p2) => p1 - p2);
    const idx = sorted.findIndex((val) => Math.abs(val - node[ax]) < EPS);
    if (idx === -1) continue;

    const pushSeg = (lo, hi, sign) => {
      const key = `${ax}|${round2(node[uAx])}|${round2(node[vAx])}|${lo}|${hi}`;
      if (seen.has(key) || hi - lo <= EPS) return;
      seen.add(key);
      const isFull = Math.abs(lo - eLo) < EPS && Math.abs(hi - eHi) < EPS;
      segments.push({
        id: key,
        edgeId: edge.id,
        axis: ax,
        u: round2(node[uAx]),
        v: round2(node[vAx]),
        lo,
        hi,
        profile: edge.profile,
        cutLength: isFull ? edge.cutLength : round2(Math.max(0, (hi - lo) - edge.profile)),
        role: edge.role,
        dir: railDirLabel(ax, sign),
      });
    };

    if (idx > 0) pushSeg(sorted[idx - 1], sorted[idx], -1);
    if (idx < sorted.length - 1) pushSeg(sorted[idx], sorted[idx + 1], 1);
  }

  return segments.sort((s1, s2) => s1.axis.localeCompare(s2.axis) || s1.dir.localeCompare(s2.dir));
}

export function getRestorableRails(topology, nodeId = null) {
  const deleted = topology.deletedRails || [];
  const node = nodeId ? getNode(topology, nodeId) : null;
  const p = topology.profile;

  return deleted
    .map((dr) => {
      const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== dr.axis);
      let touchesNode = false;
      let dir = `${dr.lo}→${dr.hi}`;

      if (node && Math.abs(node[uAx] - dr.u) < EPS && Math.abs(node[vAx] - dr.v) < EPS) {
        if (Math.abs(node[dr.axis] - dr.lo) < EPS) {
          touchesNode = true;
          dir = railDirLabel(dr.axis, 1);
        } else if (Math.abs(node[dr.axis] - dr.hi) < EPS) {
          touchesNode = true;
          dir = railDirLabel(dr.axis, -1);
        }
      }

      return {
        ...dr,
        profile: p,
        cutLength: round2(Math.max(0, (dr.hi - dr.lo) - p)),
        touchesNode,
        dir,
      };
    })
    .sort((a, b) => Number(b.touchesNode) - Number(a.touchesNode));
}

// Kept as an exported no-op/sync helper for compatibility (deleted rails now apply inside syncEdgesAndPanels)
export function reapplyDeletedRails(topology) {
  return topology;
}

export function deleteRail(topology, railSpec) {
  let spec = railSpec;
  if (typeof railSpec === 'string') {
    const edge = topology.edges.find((e) => e.id === railSpec);
    if (!edge) throw new Error(`Rail '${railSpec}' not found.`);
    const a = getNode(topology, edge.from);
    const b = getNode(topology, edge.to);
    const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== edge.axis);
    spec = {
      axis: edge.axis,
      u: round2(a[uAx]),
      v: round2(a[vAx]),
      lo: round2(Math.min(a[edge.axis], b[edge.axis])),
      hi: round2(Math.max(a[edge.axis], b[edge.axis])),
    };
  }

  const lo = round2(Math.min(spec.lo, spec.hi));
  const hi = round2(Math.max(spec.lo, spec.hi));

  // If this segment belonged to a custom ad-lib rail, trim/remove it from customRails too
  if (topology.customRails?.length) {
    const nextCustom = [];
    for (const cr of topology.customRails) {
      if (cr.axis !== spec.axis || Math.abs(cr.u - spec.u) > EPS || Math.abs(cr.v - spec.v) > EPS) {
        nextCustom.push(cr);
        continue;
      }
      const rem = subtractIntervals([[cr.lo, cr.hi]], [[lo, hi]]);
      for (const [s, e] of rem) {
        nextCustom.push({ ...cr, lo: s, hi: e });
      }
    }
    topology.customRails = nextCustom;
  }

  topology.deletedRails = topology.deletedRails || [];
  topology._nextId.deletedRail = topology._nextId.deletedRail || 0;
  topology.deletedRails.push({
    id: `dr${topology._nextId.deletedRail++}`,
    axis: spec.axis,
    u: round2(spec.u),
    v: round2(spec.v),
    lo,
    hi,
  });

  syncEdgesAndPanels(topology);
  return topology;
}

export function restoreRail(topology, deletedRailId) {
  if (!topology.deletedRails) return topology;
  const idx = topology.deletedRails.findIndex((dr) => dr.id === deletedRailId);
  if (idx === -1) throw new Error(`Deleted rail '${deletedRailId}' not found.`);

  topology.deletedRails.splice(idx, 1);
  syncEdgesAndPanels(topology);
  return topology;
}

export function addCustomRail(topology, { axis, u, v, lo, hi }) {
  if (!['x', 'y', 'z'].includes(axis)) {
    throw new Error(`Invalid rail axis '${axis}'.`);
  }
  const rLo = round2(Math.min(lo, hi));
  const rHi = round2(Math.max(lo, hi));
  const p = topology.profile;

  if (rHi - rLo < p) {
    throw new Error(`Aluminum rail length (${round2(rHi - rLo)} mm) must be at least ${p} mm.`);
  }

  const rU = round2(u);
  const rV = round2(v);

  // Clear any overlapping deletedRails on this line so adding a rail back works seamlessly
  if (topology.deletedRails?.length) {
    const nextDeleted = [];
    for (const dr of topology.deletedRails) {
      if (dr.axis !== axis || Math.abs(dr.u - rU) > EPS || Math.abs(dr.v - rV) > EPS) {
        nextDeleted.push(dr);
        continue;
      }
      const rem = subtractIntervals([[dr.lo, dr.hi]], [[rLo, rHi]]);
      for (const [s, e] of rem) {
        nextDeleted.push({ ...dr, lo: s, hi: e });
      }
    }
    topology.deletedRails = nextDeleted;
  }

  topology.customRails = topology.customRails || [];
  topology._nextId.customRail = topology._nextId.customRail || 0;
  topology.customRails.push({
    id: `cr${topology._nextId.customRail++}`,
    axis,
    u: rU,
    v: rV,
    lo: rLo,
    hi: rHi,
  });

  syncEdgesAndPanels(topology);
  return topology;
}

export function addCell(topology, rawBounds) {
  const p = topology.profile;
  const bounds = {
    x0: round2(Math.min(rawBounds.x0, rawBounds.x1)),
    x1: round2(Math.max(rawBounds.x0, rawBounds.x1)),
    y0: round2(Math.min(rawBounds.y0, rawBounds.y1)),
    y1: round2(Math.max(rawBounds.y0, rawBounds.y1)),
    z0: round2(Math.min(rawBounds.z0, rawBounds.z1)),
    z1: round2(Math.max(rawBounds.z0, rawBounds.z1)),
  };

  const cw = round2(bounds.x1 - bounds.x0 - p);
  const ch = round2(bounds.y1 - bounds.y0 - p);
  const cd = round2(bounds.z1 - bounds.z0 - p);
  if (cw < p || ch < p || cd < p) {
    throw new Error(`New cell clear opening (${cw}×${cd}×${ch} mm) must be at least ${p} mm on every side.`);
  }

  for (const c of topology.cells) {
    const ox = Math.min(bounds.x1, c.bounds.x1) - Math.max(bounds.x0, c.bounds.x0);
    const oy = Math.min(bounds.y1, c.bounds.y1) - Math.max(bounds.y0, c.bounds.y0);
    const oz = Math.min(bounds.z1, c.bounds.z1) - Math.max(bounds.z0, c.bounds.z0);
    if (ox > EPS && oy > EPS && oz > EPS) {
      throw new Error(`New cell overlaps existing Cell ${c.label || c.id}.`);
    }
  }

  const newCell = { id: `c_add_${topology._nextId.merge++}`, parent: null, bounds };
  topology.cells.push(newCell);
  syncEdgesAndPanels(topology);
  return { cell: newCell };
}

export function extrudeRailToPanel(topology, edgeId, { dirAxis, distance, mount = 'flush' } = {}) {
  const edge = topology.edges.find((e) => e.id === edgeId);
  if (!edge) throw new Error(`Rail '${edgeId}' not found.`);

  const railAxis = edge.axis;
  if (!['x', 'y', 'z'].includes(dirAxis) || dirAxis === railAxis) {
    throw new Error(`Invalid extrude axis '${dirAxis}' for ${railAxis.toUpperCase()} rail.`);
  }

  const p = topology.profile;
  const dist = round2(Number(distance) || 0);
  const minDist = round2(p + MIN_PANEL_CLEAR);
  if (Math.abs(dist) < minDist) {
    throw new Error(`Extrude distance (${Math.abs(dist)} mm) must be at least ${minDist} mm.`);
  }

  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));
  const a = nodeMap.get(edge.from);
  const b = nodeMap.get(edge.to);
  if (!a || !b) throw new Error(`Rail '${edgeId}' endpoints not found.`);

  const normalAxis = ['x', 'y', 'z'].find((k) => k !== railAxis && k !== dirAxis);
  const coord = round2(a[normalAxis]);

  const r0 = round2(Math.min(a[railAxis], b[railAxis]));
  const r1 = round2(Math.max(a[railAxis], b[railAxis]));
  if (r1 - r0 - p < MIN_PANEL_CLEAR) {
    throw new Error(`Rail clear span (${round2(r1 - r0 - p)} mm) is too short for a panel.`);
  }

  const dStart = round2(a[dirAxis]);
  const dEnd = round2(dStart + dist);
  const d0 = round2(Math.min(dStart, dEnd));
  const d1 = round2(Math.max(dStart, dEnd));

  // Build rail specs using the exact [uAx, vAx] convention from trimAndSyncBounds
  const makeRailSpec = (axis, ptMap, lo, hi) => {
    const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== axis);
    return {
      axis,
      u: round2(ptMap[uAx]),
      v: round2(ptMap[vAx]),
      lo: round2(Math.min(lo, hi)),
      hi: round2(Math.max(lo, hi)),
    };
  };

  const newRails = [
    makeRailSpec(railAxis, { [dirAxis]: dEnd, [normalAxis]: coord }, r0, r1),
    makeRailSpec(dirAxis, { [railAxis]: r0, [normalAxis]: coord }, d0, d1),
    makeRailSpec(dirAxis, { [railAxis]: r1, [normalAxis]: coord }, d0, d1),
  ];

  // Add all 3 rails in the SAME coordinate frame before calling syncEdgesAndPanels once
  topology.customRails = topology.customRails || [];
  topology._nextId.customRail = topology._nextId.customRail || 0;

  for (const spec of newRails) {
    if (topology.deletedRails?.length) {
      const nextDeleted = [];
      for (const dr of topology.deletedRails) {
        if (dr.axis !== spec.axis || Math.abs(dr.u - spec.u) > EPS || Math.abs(dr.v - spec.v) > EPS) {
          nextDeleted.push(dr);
          continue;
        }
        const rem = subtractIntervals([[dr.lo, dr.hi]], [[spec.lo, spec.hi]]);
        for (const [s, e] of rem) {
          nextDeleted.push({ ...dr, lo: s, hi: e });
        }
      }
      topology.deletedRails = nextDeleted;
    }

    topology.customRails.push({
      id: `cr${topology._nextId.customRail++}`,
      ...spec,
    });
  }

  const bounds = {
    x0: normalAxis === 'x' ? coord : (railAxis === 'x' ? r0 : d0),
    x1: normalAxis === 'x' ? coord : (railAxis === 'x' ? r1 : d1),
    y0: normalAxis === 'y' ? coord : (railAxis === 'y' ? r0 : d0),
    y1: normalAxis === 'y' ? coord : (railAxis === 'y' ? r1 : d1),
    z0: normalAxis === 'z' ? coord : (railAxis === 'z' ? r0 : d0),
    z1: normalAxis === 'z' ? coord : (railAxis === 'z' ? r1 : d1),
  };

  const safeMount = ['flush', 'slot', 'overlay'].includes(mount) ? mount : 'flush';
  const existing = topology.panels.find(
    (pn) =>
      pn.axis === normalAxis &&
      Math.abs(pn.coord - coord) < EPS &&
      Math.abs(pn.bounds.x0 - bounds.x0) < EPS &&
      Math.abs(pn.bounds.x1 - bounds.x1) < EPS &&
      Math.abs(pn.bounds.y0 - bounds.y0) < EPS &&
      Math.abs(pn.bounds.y1 - bounds.y1) < EPS &&
      Math.abs(pn.bounds.z0 - bounds.z0) < EPS &&
      Math.abs(pn.bounds.z1 - bounds.z1) < EPS
  );

  let targetPanelId = null;
  let targetPartitionId = null;

  if (existing) {
    existing.enabled = true;
    existing.keepExposed = true;
    existing.mount = safeMount;
    targetPanelId = existing.id;
  } else {
    topology._nextId.partition = topology._nextId.partition || 0;
    const idNum = topology._nextId.partition++;
    targetPanelId = `panel_s${idNum}`;
    targetPartitionId = `sheet_${idNum}`;

    const kind = normalAxis === 'y' ? 'shelf' : normalAxis === 'x' ? 'vertical-wall' : 'depth-wall';

    topology.panels.push({
      id: targetPanelId,
      partitionId: targetPartitionId,
      source: 'manual',
      kind,
      axis: normalAxis,
      coord,
      mount: safeMount,
      enabled: true,
      keepExposed: true,
      overlayDir: 1,
      bounds,
      clearOpening: computeClearOpening(normalAxis, bounds, p),
    });
  }

  syncEdgesAndPanels(topology);

  const finalPanel =
    topology.panels.find((pn) => pn.id === targetPanelId) ||
    (targetPartitionId ? topology.panels.find((pn) => pn.partitionId === targetPartitionId) : null);

  return { panelId: finalPanel?.id || null };
}

export function extrudePanelToCell(topology, panelId, { distance } = {}) {
  const panel = topology.panels.find((pn) => pn.id === panelId);
  if (!panel) throw new Error(`Panel '${panelId}' not found.`);

  const dist = round2(Number(distance) || 0);
  const ax = panel.axis;
  const c0 = round2(panel.coord);
  const c1 = round2(c0 + dist);

  const rawBounds = {
    ...panel.bounds,
    [`${ax}0`]: Math.min(c0, c1),
    [`${ax}1`]: Math.max(c0, c1),
  };

  return addCell(topology, rawBounds);
}

// --- Rail & Node Framed-Opening Sheet Discovery and Add/Delete ---

function uniqueCoords(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const out = [];
  for (const val of sorted) {
    if (out.length === 0 || Math.abs(val - out[out.length - 1]) > EPS) {
      out.push(round2(val));
    }
  }
  return out;
}

function snapCoordKey(val, list) {
  for (const c of list) {
    if (Math.abs(c - val) <= EPS) return c;
  }
  return round2(val);
}

function intervalCovers(intervals, lo, hi) {
  if (!intervals || intervals.length === 0) return false;
  return intervals.some(([a, b]) => a <= lo + EPS && b >= hi - EPS);
}

function planeDisplayName(axis) {
  if (axis === 'y') return 'Horizontal (Y)';
  if (axis === 'x') return 'Side Wall (X)';
  return 'Front/Back (Z)';
}

function openingKindForPlane(topology, axis, coord) {
  const hp = topology.profile / 2;
  const dimKey = axis === 'x' ? 'width' : axis === 'y' ? 'height' : 'depth';
  const maxCoord = (topology.bounds?.[dimKey] || 0) - hp;
  if (axis === 'x') {
    if (Math.abs(coord - hp) < EPS) return 'left-wall';
    if (Math.abs(coord - maxCoord) < EPS) return 'right-wall';
    return 'vertical-wall';
  }
  if (axis === 'y') {
    if (Math.abs(coord - hp) < EPS) return 'bottom-panel';
    if (Math.abs(coord - maxCoord) < EPS) return 'top-panel';
    return 'shelf';
  }
  if (Math.abs(coord - hp) < EPS) return 'back-panel';
  if (Math.abs(coord - maxCoord) < EPS) return 'front-panel';
  return 'depth-wall';
}

function findMinimalOpeningsOnPlane(topology, axis, coord) {
  const p = topology.profile;
  const [u, v] = ['x', 'y', 'z'].filter((k) => k !== axis);
  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));

  const rawUSegs = [];
  const rawVSegs = [];
  const rawUCoords = [];
  const rawVCoords = [];

  for (const edge of topology.edges || []) {
    if (edge.axis === axis) continue;
    const a = nodeMap.get(edge.from);
    const b = nodeMap.get(edge.to);
    if (!a || !b) continue;
    if (Math.abs(a[axis] - coord) > EPS || Math.abs(b[axis] - coord) > EPS) continue;

    if (edge.axis === u) {
      const lo = round2(Math.min(a[u], b[u]));
      const hi = round2(Math.max(a[u], b[u]));
      const vc = round2(a[v]);
      rawUSegs.push({ v: vc, lo, hi });
      rawVCoords.push(vc);
      rawUCoords.push(lo, hi);
    } else if (edge.axis === v) {
      const lo = round2(Math.min(a[v], b[v]));
      const hi = round2(Math.max(a[v], b[v]));
      const uc = round2(a[u]);
      rawVSegs.push({ u: uc, lo, hi });
      rawUCoords.push(uc);
      rawVCoords.push(lo, hi);
    }
  }

  const uLines = uniqueCoords(rawUCoords);
  const vLines = uniqueCoords(rawVCoords);
  if (uLines.length < 2 || vLines.length < 2) return [];

  const uSegMap = new Map();
  for (const s of rawUSegs) {
    const vk = snapCoordKey(s.v, vLines);
    if (!uSegMap.has(vk)) uSegMap.set(vk, []);
    uSegMap.get(vk).push([s.lo, s.hi]);
  }
  for (const [k, segs] of uSegMap.entries()) {
    uSegMap.set(k, mergeIntervals(segs));
  }

  const vSegMap = new Map();
  for (const s of rawVSegs) {
    const uk = snapCoordKey(s.u, uLines);
    if (!vSegMap.has(uk)) vSegMap.set(uk, []);
    vSegMap.get(uk).push([s.lo, s.hi]);
  }
  for (const [k, segs] of vSegMap.entries()) {
    vSegMap.set(k, mergeIntervals(segs));
  }

  const hasFullU = (vVal, u0, u1) => intervalCovers(uSegMap.get(vVal), u0, u1);
  const hasFullV = (uVal, v0, v1) => intervalCovers(vSegMap.get(uVal), v0, v1);

  const openings = [];

  for (let i = 0; i < uLines.length; i++) {
    for (let j = i + 1; j < uLines.length; j++) {
      const u0 = uLines[i];
      const u1 = uLines[j];
      if (u1 - u0 - p < MIN_PANEL_CLEAR - EPS) continue;

      for (let k = 0; k < vLines.length; k++) {
        for (let l = k + 1; l < vLines.length; l++) {
          const v0 = vLines[k];
          const v1 = vLines[l];
          if (v1 - v0 - p < MIN_PANEL_CLEAR - EPS) continue;

          // All 4 perimeter sides must be continuously framed by rails
          if (!hasFullU(v0, u0, u1) || !hasFullU(v1, u0, u1)) continue;
          if (!hasFullV(u0, v0, v1) || !hasFullV(u1, v0, v1)) continue;

          // Must be minimal (no interior rail slicing completely across either direction)
          let sliced = false;
          for (let m = i + 1; m < j; m++) {
            if (hasFullV(uLines[m], v0, v1)) {
              sliced = true;
              break;
            }
          }
          if (sliced) continue;
          for (let m = k + 1; m < l; m++) {
            if (hasFullU(vLines[m], u0, u1)) {
              sliced = true;
              break;
            }
          }
          if (sliced) continue;

          const bounds = {
            x0: axis === 'x' ? coord : (u === 'x' ? u0 : v0),
            x1: axis === 'x' ? coord : (u === 'x' ? u1 : v1),
            y0: axis === 'y' ? coord : (u === 'y' ? u0 : v0),
            y1: axis === 'y' ? coord : (u === 'y' ? u1 : v1),
            z0: axis === 'z' ? coord : (u === 'z' ? u0 : v0),
            z1: axis === 'z' ? coord : (u === 'z' ? u1 : v1),
          };
          const clearOpening = computeClearOpening(axis, bounds, p);

          // Match any existing active or disabled panel covering this opening
          const matchingPanels = (topology.panels || []).filter((pn) => {
            if (pn.axis !== axis || Math.abs(pn.coord - coord) > EPS) return false;
            const pb = pn.bounds;
            const ovU = Math.min(pb[`${u}1`], u1) - Math.max(pb[`${u}0`], u0);
            const ovV = Math.min(pb[`${v}1`], v1) - Math.max(pb[`${v}0`], v0);
            return ovU > EPS && ovV > EPS;
          });
          const activePanels = matchingPanels.filter((pn) => pn.enabled !== false);
          const activePanel = activePanels[0] || null;

          const probePanel = { axis, coord, bounds };
          const allowedOverlayDirs = getAllowedOverlayDirs(topology, probePanel);

          openings.push({
            key: `${axis}|${round2(coord)}|${bounds.x0}|${bounds.x1}|${bounds.y0}|${bounds.y1}|${bounds.z0}|${bounds.z1}`,
            axis,
            coord: round2(coord),
            bounds,
            clearOpening,
            clearText: `${clearOpening.u} × ${clearOpening.v} mm`,
            planeLabel: planeDisplayName(axis),
            hasPanel: activePanels.length > 0,
            panelId: activePanel?.id || null,
            panelIds: activePanels.map((pn) => pn.id),
            panelLabel: activePanels.map((pn) => pn.label || pn.id).join(', '),
            panelMount: activePanel?.mount || null,
            canOverlay: allowedOverlayDirs.length > 0,
            overlayDir: allowedOverlayDirs[0] ?? 1,
          });
        }
      }
    }
  }

  return openings;
}

function edgeBordersOpening(topology, edge, opening, nodeMap) {
  if (edge.axis === opening.axis) return false;
  const a = nodeMap.get(edge.from);
  const b = nodeMap.get(edge.to);
  if (!a || !b) return false;
  if (Math.abs(a[opening.axis] - opening.coord) > EPS) return false;

  const runAxis = edge.axis;
  const perpAxis = ['x', 'y', 'z'].find((k) => k !== opening.axis && k !== runAxis);
  const ob = opening.bounds;

  const onLow = Math.abs(a[perpAxis] - ob[`${perpAxis}0`]) < EPS;
  const onHigh = Math.abs(a[perpAxis] - ob[`${perpAxis}1`]) < EPS;
  if (!onLow && !onHigh) return false;

  const eLo = Math.min(a[runAxis], b[runAxis]);
  const eHi = Math.max(a[runAxis], b[runAxis]);
  const overlap = Math.min(eHi, ob[`${runAxis}1`]) - Math.max(eLo, ob[`${runAxis}0`]);
  if (overlap <= EPS) return false;

  // Direction from rail into the opening along perpAxis
  const dirSign = onLow ? 1 : -1;
  return { perpAxis, dirSign };
}

function formatOpeningDirLabel(opening, perpAxis, dirSign) {
  const dirStr = `${dirSign > 0 ? '+' : '-'}${perpAxis.toUpperCase()}`;
  return `${opening.planeLabel} · ${dirStr}`;
}

export function findFramedOpeningsForRail(topology, edgeId) {
  const edge = topology?.edges?.find((e) => e.id === edgeId);
  if (!edge) return [];

  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));
  const a = nodeMap.get(edge.from);
  if (!a) return [];

  const candidateAxes = ['x', 'y', 'z'].filter((k) => k !== edge.axis);
  const results = [];
  const seen = new Set();

  for (const ax of candidateAxes) {
    const openings = findMinimalOpeningsOnPlane(topology, ax, round2(a[ax]));
    for (const op of openings) {
      if (seen.has(op.key)) continue;
      const border = edgeBordersOpening(topology, edge, op, nodeMap);
      if (!border) continue;
      seen.add(op.key);
      results.push({
        ...op,
        label: formatOpeningDirLabel(op, border.perpAxis, border.dirSign),
      });
    }
  }

  return results.sort(
    (x, y) =>
      Number(x.hasPanel) - Number(y.hasPanel) ||
      x.axis.localeCompare(y.axis) ||
      x.label.localeCompare(y.label)
  );
}

export function findFramedOpeningsForRails(topology, edgeIds) {
  const ids = [...new Set(edgeIds || [])];
  if (ids.length === 0) return [];
  if (ids.length === 1) return findFramedOpeningsForRail(topology, ids[0]);

  const edges = ids
    .map((id) => topology?.edges?.find((e) => e.id === id))
    .filter(Boolean);
  if (edges.length === 0) return [];
  if (edges.length === 1) return findFramedOpeningsForRail(topology, edges[0].id);

  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));

  // Collect all candidate planes shared by at least 2 selected rails (or all planes of selected rails)
  const planeCounts = new Map();
  for (const edge of edges) {
    const a = nodeMap.get(edge.from);
    if (!a) continue;
    for (const ax of ['x', 'y', 'z']) {
      if (ax === edge.axis) continue;
      const pk = `${ax}|${round2(a[ax])}`;
      planeCounts.set(pk, (planeCounts.get(pk) || 0) + 1);
    }
  }

  const results = [];
  const seen = new Set();

  for (const [pk, count] of planeCounts.entries()) {
    if (count < 2) continue;
    const [ax, coordStr] = pk.split('|');
    const coord = Number(coordStr);
    const openings = findMinimalOpeningsOnPlane(topology, ax, coord);

    for (const op of openings) {
      if (seen.has(op.key)) continue;
      let touches = 0;
      let lastBorder = null;
      for (const edge of edges) {
        const b = edgeBordersOpening(topology, edge, op, nodeMap);
        if (b) {
          touches += 1;
          lastBorder = b;
        }
      }
      if (touches >= 2) {
        seen.add(op.key);
        results.push({
          ...op,
          touches,
          label: `${op.planeLabel} (${touches} rails)`,
          perpAxis: lastBorder?.perpAxis,
        });
      }
    }
  }

  // Fallback: if selected rails are collinear (e.g. Full Line), return all openings bordering any segment
  if (results.length === 0) {
    for (const edge of edges) {
      for (const op of findFramedOpeningsForRail(topology, edge.id)) {
        if (!seen.has(op.key)) {
          seen.add(op.key);
          results.push(op);
        }
      }
    }
  }

  return results.sort(
    (x, y) =>
      (y.touches || 0) - (x.touches || 0) ||
      Number(x.hasPanel) - Number(y.hasPanel) ||
      x.axis.localeCompare(y.axis)
  );
}

export function findFramedOpeningsForNode(topology, nodeId) {
  const node = topology?.nodes?.find((n) => n.id === nodeId);
  if (!node) return [];

  const results = [];
  const seen = new Set();

  for (const ax of ['x', 'y', 'z']) {
    const [u, v] = ['x', 'y', 'z'].filter((k) => k !== ax);
    const openings = findMinimalOpeningsOnPlane(topology, ax, round2(node[ax]));

    for (const op of openings) {
      if (seen.has(op.key)) continue;
      const ob = op.bounds;
      const inU = node[u] >= ob[`${u}0`] - EPS && node[u] <= ob[`${u}1`] + EPS;
      const inV = node[v] >= ob[`${v}0`] - EPS && node[v] <= ob[`${v}1`] + EPS;
      const onBoundary =
        Math.abs(node[u] - ob[`${u}0`]) < EPS ||
        Math.abs(node[u] - ob[`${u}1`]) < EPS ||
        Math.abs(node[v] - ob[`${v}0`]) < EPS ||
        Math.abs(node[v] - ob[`${v}1`]) < EPS;
      if (!inU || !inV || !onBoundary) continue;

      seen.add(op.key);
      const midU = (ob[`${u}0`] + ob[`${u}1`]) / 2;
      const midV = (ob[`${v}0`] + ob[`${v}1`]) / 2;
      const dirU = midU >= node[u] ? `+${u.toUpperCase()}` : `-${u.toUpperCase()}`;
      const dirV = midV >= node[v] ? `+${v.toUpperCase()}` : `-${v.toUpperCase()}`;

      results.push({
        ...op,
        label: `${op.planeLabel} (${dirU}/${dirV})`,
      });
    }
  }

  return results.sort(
    (x, y) =>
      Number(x.hasPanel) - Number(y.hasPanel) ||
      x.axis.localeCompare(y.axis) ||
      x.label.localeCompare(y.label)
  );
}

export function addOpeningPanel(topology, opening, { mount = 'flush', materialId = null, thickness = null } = {}) {
  if (!opening || !opening.bounds || !['x', 'y', 'z'].includes(opening.axis)) {
    throw new Error('Invalid framed opening.');
  }

  const p = topology.profile;
  const ax = opening.axis;
  const coord = round2(opening.coord);
  const bounds = {
    x0: round2(opening.bounds.x0),
    x1: round2(opening.bounds.x1),
    y0: round2(opening.bounds.y0),
    y1: round2(opening.bounds.y1),
    z0: round2(opening.bounds.z0),
    z1: round2(opening.bounds.z1),
  };
  bounds[`${ax}0`] = coord;
  bounds[`${ax}1`] = coord;

  const clearOpening = computeClearOpening(ax, bounds, p);
  if (clearOpening.u < MIN_PANEL_CLEAR || clearOpening.v < MIN_PANEL_CLEAR) {
    throw new Error(`Opening (${clearOpening.u}×${clearOpening.v} mm) is below ${MIN_PANEL_CLEAR} mm minimum.`);
  }

  const probe = { axis: ax, coord, bounds };
  if (!isPanelFramed(topology, probe)) {
    throw new Error('Opening is not framed on all 4 sides by aluminum rails.');
  }

  const allowedDirs = getAllowedOverlayDirs(topology, probe);
  let safeMount = PANEL_MOUNTS[mount] ? mount : 'flush';
  if (safeMount === 'overlay' && allowedDirs.length === 0) {
    safeMount = 'flush';
  }
  const overlayDir = allowedDirs[0] ?? 1;

  const [u, v] = ['x', 'y', 'z'].filter((k) => k !== ax);
  const existing = (topology.panels || []).find(
    (pn) =>
      pn.axis === ax &&
      Math.abs(pn.coord - coord) < EPS &&
      Math.abs(pn.bounds[`${u}0`] - bounds[`${u}0`]) < EPS &&
      Math.abs(pn.bounds[`${u}1`] - bounds[`${u}1`]) < EPS &&
      Math.abs(pn.bounds[`${v}0`] - bounds[`${v}0`]) < EPS &&
      Math.abs(pn.bounds[`${v}1`] - bounds[`${v}1`]) < EPS
  );

  let targetPanelId = null;
  let targetPartitionId = null;

  if (existing) {
    existing.enabled = true;
    existing.keepExposed = true;
    existing.mount = safeMount;
    existing.overlayDir = overlayDir;
    existing.clearOpening = clearOpening;
    targetPanelId = existing.id;
  } else {
    topology._nextId.partition = topology._nextId.partition || 0;
    const idNum = topology._nextId.partition++;
    targetPanelId = `panel_s${idNum}`;
    targetPartitionId = `sheet_${idNum}`;

    topology.panels.push({
      id: targetPanelId,
      partitionId: targetPartitionId,
      source: 'manual',
      kind: openingKindForPlane(topology, ax, coord),
      axis: ax,
      coord,
      mount: safeMount,
      enabled: true,
      keepExposed: true,
      overlayDir,
      bounds,
      clearOpening,
    });
  }

  if (materialId || (Number.isFinite(Number(thickness)) && Number(thickness) > 0)) {
    setPanelMaterial(topology, targetPanelId, {
      materialId: materialId || undefined,
      thickness: Number.isFinite(Number(thickness)) && Number(thickness) > 0 ? Number(thickness) : undefined,
    });
  }

  syncPanelsOnly(topology);

  const finalPanel =
    topology.panels.find((pn) => pn.id === targetPanelId) ||
    (targetPartitionId ? topology.panels.find((pn) => pn.partitionId === targetPartitionId) : null);

  return { panelId: finalPanel?.id || null };
}

export function deleteOpeningPanel(topology, openingOrPanelId) {
  const idSet = new Set();
  if (typeof openingOrPanelId === 'string') {
    idSet.add(openingOrPanelId);
  } else if (openingOrPanelId?.panelIds?.length) {
    for (const id of openingOrPanelId.panelIds) idSet.add(id);
  } else if (openingOrPanelId?.panelId) {
    idSet.add(openingOrPanelId.panelId);
  }

  if (idSet.size === 0) return topology;

  const nextPanels = [];
  for (const panel of topology.panels || []) {
    if (!idSet.has(panel.id)) {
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
  syncPanelsOnly(topology);
  return topology;
}

// --- Rail Selection, Full-Line Run, Trim/Cut, and Move ---

export function getCollinearRailRun(topology, edgeId) {
  const start = topology.edges.find((e) => e.id === edgeId);
  if (!start) return [];

  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));
  const ax = start.axis;
  const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== ax);

  const getSpan = (e) => {
    const a = nodeMap.get(e.from);
    const b = nodeMap.get(e.to);
    if (!a || !b) return null;
    return {
      edge: e,
      u: a[uAx],
      v: a[vAx],
      lo: Math.min(a[ax], b[ax]),
      hi: Math.max(a[ax], b[ax]),
    };
  };

  const base = getSpan(start);
  if (!base) return [edgeId];

  const collinear = topology.edges
    .filter((e) => e.axis === ax)
    .map(getSpan)
    .filter((s) => s && Math.abs(s.u - base.u) < EPS && Math.abs(s.v - base.v) < EPS);

  // Flood-fill connected collinear segments all the way to both ends
  const visited = new Set([start.id]);
  const queue = [base];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const cand of collinear) {
      if (visited.has(cand.edge.id)) continue;
      const touches =
        Math.abs(cand.lo - cur.hi) < EPS ||
        Math.abs(cand.hi - cur.lo) < EPS ||
        (cand.lo <= cur.hi + EPS && cand.hi >= cur.lo - EPS);
      if (touches) {
        visited.add(cand.edge.id);
        queue.push(cand);
      }
    }
  }
  return [...visited];
}

export function trimRail(topology, edgeId, newLength, keepSide = 'start') {
  const edge = topology.edges.find((e) => e.id === edgeId);
  if (!edge) throw new Error('Rail not found.');

  const p = topology.profile;
  const targetLen = round2(Number(newLength));
  if (!Number.isFinite(targetLen) || targetLen < p) {
    throw new Error(`New length must be at least ${p} mm.`);
  }

  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));
  const a = nodeMap.get(edge.from);
  const b = nodeMap.get(edge.to);
  if (!a || !b) throw new Error('Rail endpoints not found.');

  const ax = edge.axis;
  const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== ax);
  const lo = Math.min(a[ax], b[ax]);
  const hi = Math.max(a[ax], b[ax]);
  const fullSpan = round2(hi - lo);

  if (targetLen >= fullSpan - EPS) {
    throw new Error(`Enter a length shorter than ${fullSpan} mm to cut this rail.`);
  }

  const newLo = keepSide === 'start' ? lo : round2(hi - targetLen);
  const newHi = keepSide === 'start' ? round2(lo + targetLen) : hi;

  deleteRail(topology, { axis: ax, u: a[uAx], v: a[vAx], lo, hi, cutLength: edge.cutLength });
  addCustomRail(topology, { axis: ax, u: a[uAx], v: a[vAx], lo: newLo, hi: newHi, profile: p });
}

export function moveRails(topology, edgeIds, moveAxis, deltaMm) {
  const delta = round2(Number(deltaMm));
  if (!Number.isFinite(delta) || Math.abs(delta) < EPS) return;

  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));
  const targets = topology.edges.filter((e) => edgeIds.includes(e.id));
  if (targets.length === 0) return;

  const specs = targets.map((edge) => {
    const a = nodeMap.get(edge.from);
    const b = nodeMap.get(edge.to);
    const ax = edge.axis;
    const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== ax);
    return {
      axis: ax,
      uAx,
      vAx,
      u: a[uAx],
      v: a[vAx],
      lo: Math.min(a[ax], b[ax]),
      hi: Math.max(a[ax], b[ax]),
      cutLength: edge.cutLength,
      profile: edge.profile || topology.profile,
    };
  });

  for (const sp of specs) {
    deleteRail(topology, sp);
  }
  for (const sp of specs) {
    const next = { ...sp };
    if (moveAxis === sp.axis) {
      next.lo = round2(sp.lo + delta);
      next.hi = round2(sp.hi + delta);
    } else if (moveAxis === sp.uAx) {
      next.u = round2(sp.u + delta);
    } else if (moveAxis === sp.vAx) {
      next.v = round2(sp.v + delta);
    }
    addCustomRail(topology, next);
  }
}

// --- Per-Node Rail Through-Priority Override (Y / X / Z) ---

function nodeCoordKeyLocal(node) {
  return `${round2(node.x)}|${round2(node.y)}|${round2(node.z)}`;
}

export function getNodeRailPriority(topology, nodeId) {
  const node = topology?.nodes?.find((n) => n.id === nodeId);
  if (!node) return { override: null, effectiveAxis: null, axes: [] };

  const p = topology.profile;
  const hp = p / 2;
  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));
  const axesSet = new Set();
  let effectiveAxis = null;

  for (const edge of topology.edges || []) {
    const a = nodeMap.get(edge.from);
    const b = nodeMap.get(edge.to);
    if (!a || !b) continue;
    const ax = edge.axis;
    const [u, v] = ['x', 'y', 'z'].filter((k) => k !== ax);
    if (Math.abs(a[u] - node[u]) > EPS || Math.abs(a[v] - node[v]) > EPS) continue;

    const lo = Math.min(a[ax], b[ax]);
    const hi = Math.max(a[ax], b[ax]);
    if (node[ax] < lo - EPS || node[ax] > hi + EPS) continue;

    axesSet.add(ax);

    const physStart = edge.center[ax] - edge.cutLength / 2;
    const physEnd = edge.center[ax] + edge.cutLength / 2;
    if (physStart <= node[ax] - hp + EPS && physEnd >= node[ax] + hp - EPS) {
      effectiveAxis = ax;
    }
  }

  const ck = nodeCoordKeyLocal(node);
  const rawOv = topology.nodePriorities?.[ck];
  const override =
    (rawOv === 'x' || rawOv === 'y' || rawOv === 'z') && axesSet.has(rawOv)
      ? rawOv
      : null;

  const axisOrder = { y: 0, x: 1, z: 2 };
  const axes = [...axesSet].sort((a, b) => axisOrder[a] - axisOrder[b]);

  return {
    override,
    effectiveAxis: effectiveAxis || override || axes[0] || null,
    axes,
  };
}

export function setNodeRailPriority(topology, nodeId, axis) {
  if (axis !== 'default' && axis !== null && !['x', 'y', 'z'].includes(axis)) {
    throw new Error(`Invalid rail priority axis '${axis}'.`);
  }
  const node = topology?.nodes?.find((n) => n.id === nodeId);
  if (!node) return { node: null };

  const targetCoord = { x: node.x, y: node.y, z: node.z };
  const ck = nodeCoordKeyLocal(node);
  topology.nodePriorities = topology.nodePriorities || {};

  if (!axis || axis === 'default') {
    delete topology.nodePriorities[ck];
  } else {
    topology.nodePriorities[ck] = axis;
  }

  syncEdgesAndPanels(topology);

  const refreshedNode =
    topology.nodes.find(
      (n) =>
        Math.abs(n.x - targetCoord.x) < EPS &&
        Math.abs(n.y - targetCoord.y) < EPS &&
        Math.abs(n.z - targetCoord.z) < EPS
    ) || null;

  return { node: refreshedNode };
}