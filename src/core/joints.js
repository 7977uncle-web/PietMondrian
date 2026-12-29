// src/core/joints.js
import { getCellFaceStates, getCellFaceSpec } from './cellSheets.js';
import {
  JOINT_CATALOG,
  JOINT_CATEGORIES,
  JOINT_KITS,
  CONNECTION_TYPES,
  CONNECTION_LABELS,
  DEFAULT_ENABLED_JOINTS,
  getJointDef,
  isBlockJoint,
  isNodeLevelJoint,
  getJointClearances,
  normalizeEnabledJointTypes,
  getEnabledJointTypes,
  countEnabledJointTypes,
  getKitEnabledMap,
  detectActiveKitId,
  isJointEligibleAtNode,
  pickFallbackPairJointType,
} from './jointRegistry.js';

export {
  JOINT_CATALOG,
  JOINT_CATEGORIES,
  JOINT_KITS,
  CONNECTION_TYPES,
  CONNECTION_LABELS,
  DEFAULT_ENABLED_JOINTS,
  getJointDef,
  isBlockJoint,
  isNodeLevelJoint,
  getJointClearances,
  normalizeEnabledJointTypes,
  getEnabledJointTypes,
  countEnabledJointTypes,
  getKitEnabledMap,
  detectActiveKitId,
  isJointEligibleAtNode,
};

const EPS = 0.01;
const round2 = (n) => Math.round(n * 100) / 100;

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

function computeDefaultPairTypes(rawPairs, enabledJoints, nodeDefaultType = null) {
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

  if (nodeDefaultType) {
    for (const pr of ordered) defaults.set(pr.key, nodeDefaultType);
    return defaults;
  }

  const baseType = pickFallbackPairJointType(enabledJoints);

  for (const pr of ordered) {
    if (ds.union(pr.edge1, pr.edge2)) {
      let chosen = baseType;
      if (chosen === 'outer_brace' && !pr.canOuterBrace) {
        chosen = 'none';
      }
      defaults.set(pr.key, chosen);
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
  if (!node) {
    return {
      pairs: [],
      groupType: 'default',
      nodeJointType: null,
      shape: 'stub',
      dirs: [],
      axes: [],
      canCornerInsertion: false,
      canLBlock: false,
      canCornerBlock: false,
    };
  }

  const info = classifyNodeJoin(topology, nodeId);
  const entry = readNodeEntry(topology, node);
  const enabled = getEnabledJointTypes(topology);

  const canCornerInsertion =
    Boolean(enabled.corner_insertion) && isJointEligibleAtNode('corner_insertion', info);
  const canLBlock =
    Boolean(enabled.l_block) && isJointEligibleAtNode('l_block', info);
  const canCornerBlock =
    Boolean(enabled.corner_block) && isJointEligibleAtNode('corner_block', info);

  const canUseNodeJoint = (t) => {
    if (t === 'corner_insertion') return canCornerInsertion;
    if (t === 'l_block') return canLBlock;
    if (t === 'corner_block') return canCornerBlock;
    return false;
  };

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
        canOuterBrace: Boolean(enabled.outer_brace) && canUseOuterBraceForPlane(plane, info.dirs),
      });
    }
  }

  // If no pair-level joints are enabled in the project, default eligible nodes to a node-level joint
  const noPairJointsEnabled =
    !enabled.inner_brace &&
    !enabled.inner_brace_flush &&
    !enabled.inner_brace_overlay &&
    !enabled.insertion &&
    !enabled.insertion_holed &&
    !enabled.outer_slot_insertion &&
    !enabled.outer_brace;
  let nodeDefaultType = null;
  if (noPairJointsEnabled) {
    if (canCornerBlock) nodeDefaultType = 'corner_block';
    else if (canLBlock) nodeDefaultType = 'l_block';
    else if (canCornerInsertion) nodeDefaultType = 'corner_insertion';
  }

  const defaultMap = computeDefaultPairTypes(rawPairs, enabled, nodeDefaultType);

  // Detect if entry specifies a node-level joint (string or uniform object)
  let explicitNodeJoint = null;
  if (typeof entry === 'string' && isNodeLevelJoint(entry) && canUseNodeJoint(entry)) {
    explicitNodeJoint = entry;
  } else if (entry && typeof entry === 'object') {
    const vals = Object.values(entry).filter((v) => v && v !== 'none');
    if (vals.length > 0 && vals.every((v) => v === vals[0]) && isNodeLevelJoint(vals[0]) && canUseNodeJoint(vals[0])) {
      explicitNodeJoint = vals[0];
    }
  }

  const pairs = rawPairs.map((pr) => {
    const defaultType = defaultMap.get(pr.key) || 'none';
    const defaultInsertionType =
      defaultType !== 'none' && enabled.insertion ? 'insertion' : defaultType !== 'none' && enabled.insertion_holed ? 'insertion_holed' : 'none';
    let type = defaultType;

    if (explicitNodeJoint) {
      type = explicitNodeJoint;
    } else if (typeof entry === 'string' && CONNECTION_TYPES.includes(entry)) {
      type = entry;
    } else if (entry && typeof entry === 'object' && CONNECTION_TYPES.includes(entry[pr.key])) {
      type = entry[pr.key];
    }

    // Enforce enabled project joints & geometric constraints
    if (type !== 'none' && !enabled[type]) {
      type = defaultType;
    }
    if (isNodeLevelJoint(type) && !canUseNodeJoint(type)) {
      type = defaultType;
    }
    if (type === 'outer_brace' && !pr.canOuterBrace) {
      type = defaultType;
    }

    return { ...pr, defaultType, defaultInsertionType, type };
  });

  const nodeJointType =
    explicitNodeJoint ||
    (pairs.length > 0 && pairs.every((pr) => isNodeLevelJoint(pr.type) && pr.type === pairs[0].type)
      ? pairs[0].type
      : null);

  return {
    pairs,
    groupType: nodeJointType || detectGroupType(pairs),
    nodeJointType,
    shape: info.shape,
    dirs: info.dirs,
    axes: info.axes,
    canCornerInsertion,
    canLBlock,
    canCornerBlock,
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

  const nodeInfo = getNodeConnectionPairs(topology, nodeId);
  const { pairs } = nodeInfo;
  const enabled = getEnabledJointTypes(topology);

  if (type !== 'default' && type !== 'default_insertion' && type !== 'none' && !enabled[type]) {
    throw new Error(`Joint type '${type}' is disabled in Project Joint Settings.`);
  }

  if (isNodeLevelJoint(type)) {
    const ok =
      (type === 'corner_insertion' && nodeInfo.canCornerInsertion) ||
      (type === 'l_block' && nodeInfo.canLBlock) ||
      (type === 'corner_block' && nodeInfo.canCornerBlock);
    if (!ok) {
      throw new Error(`'${CONNECTION_LABELS[type] || type}' is not geometrically eligible at ${nodeId}.`);
    }
    topology.jointConnections[ck] = type;
    return;
  }

  const map = {};

  if (type === 'default_insertion') {
    for (const pr of pairs) {
      map[pr.key] = pr.defaultInsertionType;
    }
  } else if (type === 'outer_brace') {
    const edgeIds = [...new Set(pairs.flatMap((pr) => [pr.edge1, pr.edge2]))];
    const ds = makeDisjointSet(edgeIds);
    const fallback = pickFallbackPairJointType(enabled);

    for (const pr of pairs) {
      if (pr.canOuterBrace) {
        map[pr.key] = 'outer_brace';
        ds.union(pr.edge1, pr.edge2);
      }
    }
    for (const pr of pairs) {
      if (!pr.canOuterBrace) {
        map[pr.key] = ds.union(pr.edge1, pr.edge2) ? (fallback === 'outer_brace' ? 'none' : fallback) : 'none';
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
      inner_brace_flush: 'all flush brace',
      inner_brace_overlay: 'all overlay brace',
      insertion: 'all insert',
      insertion_holed: 'all insert (hole)',
      outer_slot_insertion: 'outer-slot insert',
      corner_insertion: '3-way insert',
      l_block: 'L-block',
      corner_block: 'corner block',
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
      type: node.inlineExtender ? 'inline_extender' : info.groupType,
      nodeJointType: info.nodeJointType,
      inlineExtender: Boolean(node.inlineExtender),
      inlineAxis: node.inlineAxis || null,
      shape: info.shape,
      axes: info.axes,
      dirs: info.dirs,
      pairs: info.pairs,
      outerPlates,
      canCornerInsertion: info.canCornerInsertion,
      canLBlock: info.canLBlock,
      canCornerBlock: info.canCornerBlock,
    };
  });

  // Idiot-proof check: detect nodes with 2+ rails where all joints were removed or rails aren't all linked
  const unconnectedJointIds = new Set();
  const unconnectedDetails = [];
  const edgeAdj = new Map(topology.edges.map((e) => [e.id, new Set()]));

  for (const jt of joints) {
    if (jt.inlineExtender && jt.dirs.length >= 2) {
      const colIds = [...new Set(jt.dirs.map((d) => d.edgeId).filter(Boolean))];
      for (let i = 0; i < colIds.length; i++) {
        for (let j = i + 1; j < colIds.length; j++) {
          edgeAdj.get(colIds[i])?.add(colIds[j]);
          edgeAdj.get(colIds[j])?.add(colIds[i]);
        }
      }
    }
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
    if (jt.nodeJointType) return 0; // corner_insertion, l_block, corner_block do not protrude along rail faces
    let maxReach = 0;
    for (const pr of jt.pairs) {
      if (
        pr.type === 'none' ||
        pr.type === 'insertion' ||
        pr.type === 'insertion_holed' ||
        pr.type === 'outer_slot_insertion' ||
        isNodeLevelJoint(pr.type)
      ) {
        continue;
      }
      const uses = (pr.d1.axis === axis && pr.d1.sign === sign) || (pr.d2.axis === axis && pr.d2.sign === sign);
      if (!uses) continue;
      if (pr.type === 'outer_brace') maxReach = Math.max(maxReach, outerLen);
      else if (pr.type === 'inner_brace') maxReach = Math.max(maxReach, hp + innerLeg);
      else if (pr.type === 'inner_brace_flush' || pr.type === 'inner_brace_overlay') {
        maxReach = Math.max(maxReach, hp + Math.max(38, p * 1.98));
      }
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

  const counts = {
    inner_brace: 0,
    inner_brace_flush: 0,
    inner_brace_overlay: 0,
    insertion: 0,
    insertion_holed: 0,
    outer_slot_insertion: 0,
    corner_insertion: 0,
    inline_extender: 0,
    outer_brace: 0,
    l_block: 0,
    corner_block: 0,
  };
  const outerShapes = { corner: 0, tee: 0, cross: 0 };
  for (const jt of joints) {
    if (jt.inlineExtender) {
      counts.inline_extender += 1;
    }
    if (jt.nodeJointType && jt.nodeJointType in counts) {
      counts[jt.nodeJointType] += 1;
      continue;
    }
    for (const pr of jt.pairs) {
      if (pr.type === 'inner_brace') counts.inner_brace += 1;
      else if (pr.type === 'inner_brace_flush') counts.inner_brace_flush += 1;
      else if (pr.type === 'inner_brace_overlay') counts.inner_brace_overlay += 1;
      else if (pr.type === 'insertion') counts.insertion += 1;
      else if (pr.type === 'insertion_holed') counts.insertion_holed += 1;
      else if (pr.type === 'outer_slot_insertion') counts.outer_slot_insertion += 1;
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

/**
 * Automatically convert every corner/perimeter joint pair on a panel's plane
 * (pointing into panel.bounds) to 'insertion_holed' (adding one if 'none').
 */
export function convertPanelCornersToInsertionHoled(topology, panel) {
  if (!topology || !panel) return { convertedCount: 0, totalPairs: 0 };
  const ax = panel.axis;
  const coord = panel.coord;
  const b = panel.bounds;
  const [u, v] = ['x', 'y', 'z'].filter((k) => k !== ax);
  const targetPlane = [u, v].sort().join('');
  const u0 = b[`${u}0`], u1 = b[`${u}1`];
  const v0 = b[`${v}0`], v1 = b[`${v}1`];

  topology.jointConnections = topology.jointConnections || {};
  let convertedCount = 0;
  let totalPairs = 0;

  for (const node of topology.nodes || []) {
    if (Math.abs(node[ax] - coord) > EPS) continue;
    if (node[u] < u0 - EPS || node[u] > u1 + EPS) continue;
    if (node[v] < v0 - EPS || node[v] > v1 + EPS) continue;

    const onBoundary =
      Math.abs(node[u] - u0) < EPS || Math.abs(node[u] - u1) < EPS ||
      Math.abs(node[v] - v0) < EPS || Math.abs(node[v] - v1) < EPS;
    if (!onBoundary) continue;

    const { pairs } = getNodeConnectionPairs(topology, node.id);
    const matchingKeys = new Set();
    for (const pr of pairs) {
      if (pr.plane !== targetPlane) continue;
      const inPanel = [pr.d1, pr.d2].every((d) => {
        const probe = node[d.axis] + d.sign * 1;
        return probe >= b[`${d.axis}0`] - EPS && probe <= b[`${d.axis}1`] + EPS;
      });
      if (inPanel) matchingKeys.add(pr.key);
    }

    if (matchingKeys.size === 0) continue;
    totalPairs += matchingKeys.size;

    const ck = nodeCoordKey(node);
    const map = {};
    for (const pr of pairs) {
      if (matchingKeys.has(pr.key)) {
        if (pr.type !== 'insertion_holed') convertedCount += 1;
        map[pr.key] = 'insertion_holed';
      } else {
        map[pr.key] = pr.type;
      }
    }
    topology.jointConnections[ck] = map;
  }

  return { convertedCount, totalPairs };
}