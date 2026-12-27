// src/core/joints.js
import { getCellFaceStates, getCellFaceSpec } from './cellSheets.js';

const EPS = 0.01;
const round2 = (n) => Math.round(n * 100) / 100;

export const CONNECTION_TYPES = ['none', 'inner_brace', 'insertion', 'outer_brace'];

export const CONNECTION_LABELS = {
  none: 'None (No Joint)',
  inner_brace: 'Inner Brace (Default)',
  insertion: 'Insertion (Hidden)',
  outer_brace: 'Outer Brace (L / T / Cross)',
};

function getNodeMap(topology) {
  return new Map(topology.nodes.map((n) => [n.id, n]));
}

export function nodeCoordKey(node) {
  return `${round2(node.x)}|${round2(node.y)}|${round2(node.z)}`;
}

function dirToken(d) {
  return `${d.axis}:${d.sign > 0 ? '+' : '-'}`;
}

function dirPretty(d) {
  return `${d.sign > 0 ? '+' : '-'}${d.axis.toUpperCase()}`;
}

export function pairKey(d1, d2) {
  return [dirToken(d1), dirToken(d2)].sort().join('|');
}

export function pairPlane(d1, d2) {
  return [d1.axis, d2.axis].sort().join(''); // 'xy', 'xz', or 'yz'
}

// A flat outer plate on `plane` needs at least one unobstructed side along its normal axis
function canUseOuterBraceForPlane(plane, dirs) {
  const normalAxis = ['x', 'y', 'z'].find((ax) => !plane.includes(ax));
  const hasPos = dirs.some((d) => d.axis === normalAxis && d.sign > 0);
  const hasNeg = dirs.some((d) => d.axis === normalAxis && d.sign < 0);
  return !(hasPos && hasNeg);
}

function makeDisjointSet(ids) {
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (x) => {
    let cur = x;
    while (parent.get(cur) !== cur) cur = parent.get(cur);
    let p = x;
    while (p !== cur) {
      const nxt = parent.get(p);
      parent.set(p, cur);
      p = nxt;
    }
    return cur;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return false;
    parent.set(rb, ra);
    return true;
  };
  return { find, union };
}

export function classifyNodeJoin(topology, nodeId) {
  const node = topology.nodes.find((n) => n.id === nodeId);
  if (!node) return { shape: 'stub', axes: [], dirs: [] };

  const nodeMap = getNodeMap(topology);
  const dirs = [];
  const axes = new Set();

  for (const edge of topology.edges) {
    const a = nodeMap.get(edge.from);
    const b = nodeMap.get(edge.to);
    if (!a || !b) continue;
    const ax = edge.axis;
    const [u, v] = ['x', 'y', 'z'].filter((k) => k !== ax);
    if (Math.abs(a[u] - node[u]) > EPS || Math.abs(a[v] - node[v]) > EPS) continue;
    const lo = Math.min(a[ax], b[ax]);
    const hi = Math.max(a[ax], b[ax]);
    if (node[ax] < lo - EPS || node[ax] > hi + EPS) continue;

    axes.add(ax);
    if (Math.abs(node[ax] - lo) > EPS) dirs.push({ axis: ax, sign: -1, edgeId: edge.id });
    if (Math.abs(node[ax] - hi) > EPS) dirs.push({ axis: ax, sign: 1, edgeId: edge.id });
  }

  const uniqueDirs = [];
  const seen = new Set();
  for (const d of dirs) {
    const k = dirToken(d);
    if (!seen.has(k)) {
      seen.add(k);
      uniqueDirs.push(d);
    }
  }

  if (uniqueDirs.length >= 4 && axes.size >= 2) {
    return { shape: 'cross', axes: [...axes], dirs: uniqueDirs };
  }
  if (uniqueDirs.length === 3 && axes.size >= 2) {
    return { shape: 'tee', axes: [...axes], dirs: uniqueDirs };
  }
  if (uniqueDirs.length === 2 && axes.size === 2) {
    return { shape: 'corner', axes: [...axes], dirs: uniqueDirs };
  }
  if (uniqueDirs.length === 2 && axes.size === 1) {
    return { shape: 'inline', axes: [...axes], dirs: uniqueDirs };
  }
  return { shape: 'stub', axes: [...axes], dirs: uniqueDirs };
}

function readNodeEntry(topology, node) {
  if (!topology.jointConnections || !node) return null;
  const ck = nodeCoordKey(node);
  if (ck in topology.jointConnections) return topology.jointConnections[ck];
  if (node.id in topology.jointConnections) return topology.jointConnections[node.id];
  return null;
}

function computeDefaultPairTypes(rawPairs) {
  const edgeIds = [...new Set(rawPairs.flatMap((pr) => [pr.edge1, pr.edge2]))];
  const ds = makeDisjointSet(edgeIds);

  const priority = (pr) => {
    const hasBottomY = (pr.d1.axis === 'y' && pr.d1.sign < 0) || (pr.d2.axis === 'y' && pr.d2.sign < 0);
    if (hasBottomY) return 0;
    const hasTopY = (pr.d1.axis === 'y' && pr.d1.sign > 0) || (pr.d2.axis === 'y' && pr.d2.sign > 0);
    if (hasTopY) return 1;
    return 2;
  };

  const ordered = [...rawPairs].sort((a, b) => priority(a) - priority(b) || a.key.localeCompare(b.key));
  const defaults = new Map();

  for (const pr of ordered) {
    if (ds.union(pr.edge1, pr.edge2)) {
      defaults.set(pr.key, 'inner_brace');
    } else {
      defaults.set(pr.key, 'none');
    }
  }
  return defaults;
}

export function checkNodePairsConnected(pairs) {
  if (!pairs || pairs.length === 0) return true;
  const edgeIds = [...new Set(pairs.flatMap((pr) => [pr.edge1, pr.edge2]))];
  if (edgeIds.length <= 1) return true;

  const ds = makeDisjointSet(edgeIds);
  for (const pr of pairs) {
    if (pr.type !== 'none') ds.union(pr.edge1, pr.edge2);
  }
  const root = ds.find(edgeIds[0]);
  return edgeIds.every((id) => ds.find(id) === root);
}

function detectGroupType(pairs) {
  if (!pairs || pairs.length === 0) return 'none';
  const distinct = new Set(pairs.map((pr) => pr.type));
  if (distinct.size === 1) return [...distinct][0];

  const isDefaultInner = pairs.every((pr) => pr.type === pr.defaultType);
  if (isDefaultInner) return 'default';

  const isDefaultInsertion = pairs.every(
    (pr) => pr.type === (pr.defaultType === 'inner_brace' ? 'insertion' : 'none')
  );
  if (isDefaultInsertion) return 'default_insertion';

  return 'mixed';
}

export function getNodeConnectionPairs(topology, nodeId) {
  const node = topology.nodes.find((n) => n.id === nodeId);
  if (!node) return { pairs: [], groupType: 'default', shape: 'stub', dirs: [], axes: [] };

  const info = classifyNodeJoin(topology, nodeId);
  const entry = readNodeEntry(topology, node);
  const rawPairs = [];

  for (let i = 0; i < info.dirs.length; i++) {
    for (let j = i + 1; j < info.dirs.length; j++) {
      const d1 = info.dirs[i];
      const d2 = info.dirs[j];
      if (d1.axis === d2.axis) continue;

      const key = pairKey(d1, d2);
      const plane = pairPlane(d1, d2);
      rawPairs.push({
        key,
        label: `${dirPretty(d1)} / ${dirPretty(d2)}`,
        d1,
        d2,
        edge1: d1.edgeId,
        edge2: d2.edgeId,
        plane,
        canOuterBrace: canUseOuterBraceForPlane(plane, info.dirs),
      });
    }
  }

  const defaultMap = computeDefaultPairTypes(rawPairs);
  const pairs = rawPairs.map((pr) => {
    const defaultType = defaultMap.get(pr.key) || 'none';
    const defaultInsertionType = defaultType === 'inner_brace' ? 'insertion' : 'none';
    let type = defaultType;

    if (typeof entry === 'string' && CONNECTION_TYPES.includes(entry)) {
      type = entry;
    } else if (entry && typeof entry === 'object' && CONNECTION_TYPES.includes(entry[pr.key])) {
      type = entry[pr.key];
    }

    if (type === 'outer_brace' && !pr.canOuterBrace) {
      type = defaultType;
    }

    return { ...pr, defaultType, defaultInsertionType, type };
  });

  return {
    pairs,
    groupType: detectGroupType(pairs),
    shape: info.shape,
    dirs: info.dirs,
    axes: info.axes,
  };
}

export function getJointConnectionType(topology, nodeId) {
  return getNodeConnectionPairs(topology, nodeId).groupType;
}

export function setJointConnectionType(topology, nodeId, type) {
  if (type !== 'default' && type !== 'default_insertion' && !CONNECTION_TYPES.includes(type)) {
    throw new Error(`Invalid connection type '${type}'.`);
  }
  const node = topology.nodes.find((n) => n.id === nodeId);
  if (!node) return;

  topology.jointConnections = topology.jointConnections || {};
  const ck = nodeCoordKey(node);

  if (type === 'default') {
    delete topology.jointConnections[ck];
    delete topology.jointConnections[node.id];
    return;
  }

  const { pairs } = getNodeConnectionPairs(topology, nodeId);
  const map = {};

  if (type === 'default_insertion') {
    for (const pr of pairs) {
      map[pr.key] = pr.defaultInsertionType;
    }
  } else if (type === 'outer_brace') {
    const edgeIds = [...new Set(pairs.flatMap((pr) => [pr.edge1, pr.edge2]))];
    const ds = makeDisjointSet(edgeIds);

    for (const pr of pairs) {
      if (pr.canOuterBrace) {
        map[pr.key] = 'outer_brace';
        ds.union(pr.edge1, pr.edge2);
      }
    }
    for (const pr of pairs) {
      if (!pr.canOuterBrace) {
        map[pr.key] = ds.union(pr.edge1, pr.edge2) ? 'inner_brace' : 'none';
      }
    }
  } else {
    for (const pr of pairs) map[pr.key] = type;
  }

  topology.jointConnections[ck] = map;
}

export function setNodePairConnectionType(topology, nodeId, targetPairKey, type) {
  if (!CONNECTION_TYPES.includes(type)) {
    throw new Error(`Invalid connection type '${type}'.`);
  }
  const node = topology.nodes.find((n) => n.id === nodeId);
  if (!node) return;

  const { pairs } = getNodeConnectionPairs(topology, nodeId);
  const target = pairs.find((pr) => pr.key === targetPairKey);
  if (!target) return;
  if (type === 'outer_brace' && !target.canOuterBrace) {
    throw new Error(`Outer brace is blocked by a through-rail at ${nodeId} (${target.label}).`);
  }

  topology.jointConnections = topology.jointConnections || {};
  const ck = nodeCoordKey(node);
  const map = {};
  for (const pr of pairs) {
    map[pr.key] = pr.key === targetPairKey ? type : pr.type;
  }
  topology.jointConnections[ck] = map;
}

function collectCellFacePairs(topology, cellId, faceKey) {
  const cell = topology.cells.find((c) => c.id === cellId);
  const face = getCellFaceSpec(cell, faceKey);
  if (!face) return [];

  const ax = face.axis;
  const b = face.bounds;
  const coord = b[`${ax}0`];
  const [u, v] = ['x', 'y', 'z'].filter((k) => k !== ax);
  const targetPlane = [u, v].sort().join('');
  const u0 = b[`${u}0`], u1 = b[`${u}1`];
  const v0 = b[`${v}0`], v1 = b[`${v}1`];

  const items = [];
  for (const node of topology.nodes) {
    if (Math.abs(node[ax] - coord) > EPS) continue;
    if (node[u] < u0 - EPS || node[u] > u1 + EPS) continue;
    if (node[v] < v0 - EPS || node[v] > v1 + EPS) continue;

    const onBoundary =
      Math.abs(node[u] - u0) < EPS || Math.abs(node[u] - u1) < EPS ||
      Math.abs(node[v] - v0) < EPS || Math.abs(node[v] - v1) < EPS;
    if (!onBoundary) continue;

    const { pairs } = getNodeConnectionPairs(topology, node.id);
    for (const pr of pairs) {
      if (pr.plane !== targetPlane) continue;
      const inFace = [pr.d1, pr.d2].every((d) => {
        const probe = node[d.axis] + d.sign * 1;
        return probe >= b[`${d.axis}0`] - EPS && probe <= b[`${d.axis}1`] + EPS;
      });
      if (inFace) items.push({ node, pair: pr });
    }
  }
  return items;
}

export function getCellFaceJointSummaries(topology, cellId) {
  const faceStates = getCellFaceStates(topology, cellId);
  return faceStates.map((f) => {
    const items = collectCellFacePairs(topology, cellId, f.key);
    const pairs = items.map((it) => it.pair);
    const activeCount = pairs.filter((pr) => pr.type !== 'none').length;
    const canOuterBrace = pairs.some((pr) => pr.canOuterBrace);
    const groupType = detectGroupType(pairs);

    const shortLabel = {
      default: 'min inner',
      default_insertion: 'min insert',
      inner_brace: 'all inner',
      insertion: 'all insert',
      outer_brace: 'outer',
      none: 'none',
      mixed: 'mixed',
    }[groupType] || groupType;

    return {
      key: f.key,
      label: f.label,
      totalCorners: pairs.length,
      activeCount,
      canOuterBrace,
      groupType,
      statusText: pairs.length ? `${activeCount}/${pairs.length} · ${shortLabel}` : 'no corners',
    };
  });
}

export function setCellFaceConnectionType(topology, cellId, faceKey, type) {
  if (type !== 'default' && type !== 'default_insertion' && !CONNECTION_TYPES.includes(type)) {
    throw new Error(`Invalid connection type '${type}'.`);
  }

  const items = collectCellFacePairs(topology, cellId, faceKey);
  if (items.length === 0) return;

  const byNode = new Map();
  for (const { node, pair } of items) {
    if (!byNode.has(node.id)) byNode.set(node.id, { node, keys: new Set() });
    byNode.get(node.id).keys.add(pair.key);
  }

  topology.jointConnections = topology.jointConnections || {};

  for (const { node, keys } of byNode.values()) {
    const { pairs } = getNodeConnectionPairs(topology, node.id);
    const ck = nodeCoordKey(node);
    const map = {};

    for (const pr of pairs) {
      if (!keys.has(pr.key)) {
        map[pr.key] = pr.type;
        continue;
      }
      if (type === 'default') {
        map[pr.key] = pr.defaultType;
      } else if (type === 'default_insertion') {
        map[pr.key] = pr.defaultInsertionType;
      } else if (type === 'outer_brace') {
        map[pr.key] = pr.canOuterBrace ? 'outer_brace' : pr.type;
      } else {
        map[pr.key] = type;
      }
    }

    topology.jointConnections[ck] = map;
  }
}

function buildOuterPlatesForJoint(pairs) {
  const byPlane = new Map();
  for (const pr of pairs) {
    if (pr.type !== 'outer_brace' || !pr.canOuterBrace) continue;
    if (!byPlane.has(pr.plane)) byPlane.set(pr.plane, new Map());
    const dirMap = byPlane.get(pr.plane);
    dirMap.set(dirToken(pr.d1), pr.d1);
    dirMap.set(dirToken(pr.d2), pr.d2);
  }

  const plates = [];
  for (const [plane, dirMap] of byPlane.entries()) {
    const plateDirs = [...dirMap.values()];
    const shape = plateDirs.length >= 4 ? 'cross' : plateDirs.length === 3 ? 'tee' : 'corner';
    const normalAxis = ['x', 'y', 'z'].find((ax) => !plane.includes(ax));
    plates.push({ plane, normalAxis, shape, dirs: plateDirs });
  }
  return plates;
}

export function validateStructureAndJoints(topology) {
  const p = topology.profile;
  const hp = p / 2;
  const warnings = [...(topology.warnings || [])];
  const nodeMap = getNodeMap(topology);

  const joints = topology.nodes.map((node) => {
    const info = getNodeConnectionPairs(topology, node.id);
    const outerPlates = buildOuterPlatesForJoint(info.pairs);
    return {
      nodeId: node.id,
      node,
      type: info.groupType,
      shape: info.shape,
      axes: info.axes,
      dirs: info.dirs,
      pairs: info.pairs,
      outerPlates,
    };
  });

  // Idiot-proof check: detect nodes with 2+ rails where all joints were removed or rails aren't all linked
  const unconnectedJointIds = new Set();
  const unconnectedDetails = [];
  const edgeAdj = new Map(topology.edges.map((e) => [e.id, new Set()]));

  for (const jt of joints) {
    for (const pr of jt.pairs) {
      if (pr.type !== 'none') {
        edgeAdj.get(pr.edge1)?.add(pr.edge2);
        edgeAdj.get(pr.edge2)?.add(pr.edge1);
      }
    }

    const railIds = [...new Set(jt.dirs.map((d) => d.edgeId).filter(Boolean))];
    if (railIds.length >= 2 && !checkNodePairsConnected(jt.pairs)) {
      const activeCount = jt.pairs.filter((pr) => pr.type !== 'none').length;
      const allDeleted = activeCount === 0;
      unconnectedJointIds.add(jt.nodeId);
      unconnectedDetails.push({
        nodeId: jt.nodeId,
        railCount: railIds.length,
        activeCount,
        allDeleted,
      });

      if (allDeleted) {
        warnings.push(
          `No joints at ${jt.nodeId}: all joints were removed (${railIds.length} rails meet here disconnected).`
        );
      } else {
        warnings.push(
          `Unconnected rail at ${jt.nodeId}: ${railIds.length} rails meet here, but not all are linked together.`
        );
      }
    }
  }

  const groundedEdges = new Set();
  const queue = [];

  for (const e of topology.edges) {
    const a = nodeMap.get(e.from);
    const b = nodeMap.get(e.to);
    if (!a || !b) continue;
    if (a.y <= hp + EPS || b.y <= hp + EPS) {
      groundedEdges.add(e.id);
      queue.push(e.id);
    }
  }

  while (queue.length > 0) {
    const cur = queue.shift();
    for (const nxt of edgeAdj.get(cur) || []) {
      if (!groundedEdges.has(nxt)) {
        groundedEdges.add(nxt);
        queue.push(nxt);
      }
    }
  }

  for (const e of topology.edges) {
    if (!groundedEdges.has(e.id)) {
      warnings.push(
        `Floating rail: ${e.id} (${e.axis.toUpperCase()} ${e.cutLength} mm) is not joined down to the floor.`
      );
    }
  }

  const collidingJointIds = new Set();
  const innerLeg = Math.max(18, p * 0.95);
  const outerLen = Math.max(32, p * 1.75);

  const reachAlongDir = (jt, axis, sign) => {
    let maxReach = 0;
    for (const pr of jt.pairs) {
      if (pr.type === 'none' || pr.type === 'insertion') continue;
      const uses = (pr.d1.axis === axis && pr.d1.sign === sign) || (pr.d2.axis === axis && pr.d2.sign === sign);
      if (!uses) continue;
      if (pr.type === 'outer_brace') maxReach = Math.max(maxReach, outerLen);
      else if (pr.type === 'inner_brace') maxReach = Math.max(maxReach, hp + innerLeg);
    }
    return maxReach;
  };

  for (let i = 0; i < joints.length; i++) {
    for (let j = i + 1; j < joints.length; j++) {
      const a = joints[i];
      const b = joints[j];
      const dx = b.node.x - a.node.x;
      const dy = b.node.y - a.node.y;
      const dz = b.node.z - a.node.z;

      let axis = null;
      let dist = 0;
      if (Math.abs(dy) < EPS && Math.abs(dz) < EPS && Math.abs(dx) > EPS) { axis = 'x'; dist = Math.abs(dx); }
      else if (Math.abs(dx) < EPS && Math.abs(dz) < EPS && Math.abs(dy) > EPS) { axis = 'y'; dist = Math.abs(dy); }
      else if (Math.abs(dx) < EPS && Math.abs(dy) < EPS && Math.abs(dz) > EPS) { axis = 'z'; dist = Math.abs(dz); }
      if (!axis) continue;

      const signA = (b.node[axis] - a.node[axis]) > 0 ? 1 : -1;
      const reachA = reachAlongDir(a, axis, signA);
      const reachB = reachAlongDir(b, axis, -signA);
      if (reachA > 0 && reachB > 0 && reachA + reachB > dist + EPS) {
        collidingJointIds.add(a.nodeId);
        collidingJointIds.add(b.nodeId);
        warnings.push(
          `Brace collision: braces at ${a.nodeId} & ${b.nodeId} overlap along ${axis.toUpperCase()} (${round2(dist)} mm apart).`
        );
      }
    }
  }

  const counts = { inner_brace: 0, insertion: 0, outer_brace: 0 };
  const outerShapes = { corner: 0, tee: 0, cross: 0 };
  for (const jt of joints) {
    for (const pr of jt.pairs) {
      if (pr.type === 'inner_brace') counts.inner_brace += 1;
      else if (pr.type === 'insertion') counts.insertion += 1;
    }
    for (const pl of jt.outerPlates) {
      counts.outer_brace += 1;
      outerShapes[pl.shape] = (outerShapes[pl.shape] || 0) + 1;
    }
  }

  return {
    joints,
    collidingJointIds,
    unconnectedJointIds,
    unconnectedDetails,
    warnings: [...new Set(warnings)],
    counts,
    outerShapes,
  };
}