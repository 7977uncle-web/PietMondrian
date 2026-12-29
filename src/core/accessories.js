// src/core/accessories.js
// Placeable furniture accessories (feet, locking casters, etc.) separated from structural joints.

const EPS = 0.01;
const round2 = (n) => Math.round(n * 100) / 100;

export const BAR_HOLDER_BORES = [8, 10, 12, 16, 20];

export const ACCESSORY_CATALOG = [
  {
    id: 'leveling_foot',
    name: 'Leveling Foot (M6×35)',
    shortLabel: 'Leveling Foot',
    category: 'floor',
    placementMode: 'floor_node',
    icon: '⏊',
    description: 'Ø40×18 mm anti-slip rubber pad with M6×35 threaded stem + Foot-Cup Adapter (脚杯连接件).',
    dimensions: {
      padDia: 40,
      padHeight: 18,
      stemLen: 35,
      adapterHeight: 10,
      installedLiftMm: 32, // height added below bottom of extrusion
    },
    adapter: {
      name: 'Foot-Cup Adapter (脚杯连接件)',
      spec: 'Die-cast T-slot mounting cup w/ center M6/M8 boss (no tapping)',
      boltsPerUnit: 2,
      tnutsPerUnit: 2,
    },
    bom: {
      name: 'Adjustable Leveling Foot (M6×35 · Ø40 mm)',
      spec: 'Ø40×18 mm rubber pad + M6×35 threaded stem + locknuts',
      unit: 'pcs',
    },
  },
  {
    id: 'caster_wheel',
    name: 'Swivel Caster w/ Brake (1.25")',
    shortLabel: 'Caster Wheel',
    category: 'floor',
    placementMode: 'floor_node',
    icon: '◎',
    description: 'Ø32×13 mm swivel caster (43 mm H) with locking brake lever + M6×15 stem + Foot-Cup Adapter (脚杯连接件).',
    dimensions: {
      wheelDia: 32,
      wheelWidth: 13,
      casterHeight: 43,
      stemLen: 15,
      adapterHeight: 10,
      installedLiftMm: 54, // height added below bottom of extrusion
    },
    adapter: {
      name: 'Foot-Cup Adapter (脚杯连接件)',
      spec: 'Die-cast T-slot mounting cup w/ center M6/M8 boss (no tapping)',
      boltsPerUnit: 2,
      tnutsPerUnit: 2,
    },
    bom: {
      name: 'Locking Swivel Caster Wheel (M6 · 1.25" / Ø32 mm)',
      spec: 'Ø32×13 mm PU wheel, 43 mm height, single brake + M6×15 stem',
      unit: 'pcs',
    },
  },
  {
    id: 'bar_holder_side',
    name: 'Side Bar Holder (SK Upright)',
    shortLabel: 'Side Holder (SK)',
    category: 'rail',
    placementMode: 'rail_face',
    icon: '⊥',
    description: 'Upright split-clamp shaft holder (SK8–SK20) mounted along any rail T-slot + 2× bolts & 2× T-nuts. Holds round rods parallel to the rail face.',
    dimensions: {
      baseLen: 42,
      baseThick: 6,
      blockHeight: 28,
      blockWidth: 14,
      defaultBoreMm: 8,
    },
    bom: {
      name: 'Side Bar Holder (SK{bore} · Ø{bore} mm)',
      spec: 'Upright aluminum shaft clamp + 2× SHCS bolts + 2× T-nuts',
      boltsPerUnit: 2,
      tnutsPerUnit: 2,
      unit: 'pcs',
    },
  },
  {
    id: 'bar_holder_front',
    name: 'Front Bar Holder (SHF Flange)',
    shortLabel: 'Front Holder (SHF)',
    category: 'rail',
    placementMode: 'rail_face',
    icon: '◉',
    description: 'Flat flange shaft holder (SHF8–SHF20, 43×24×10 mm) bolted to any rail face + 2× bolts & 2× T-nuts. Holds round rods perpendicular to the rail face.',
    dimensions: {
      flangeLen: 43,
      flangeWidth: 24,
      flangeThick: 10,
      defaultBoreMm: 8,
    },
    bom: {
      name: 'Front Bar Holder (SHF{bore} · Ø{bore} mm)',
      spec: 'Flat flange aluminum shaft clamp + 2× SHCS bolts + 2× T-nuts',
      boltsPerUnit: 2,
      tnutsPerUnit: 2,
      unit: 'pcs',
    },
  },
];

const ACC_MAP = new Map(ACCESSORY_CATALOG.map((a) => [a.id, a]));

export function getAccessoryDef(id) {
  return ACC_MAP.get(id) || null;
}

export function accessoryCoordKey(node) {
  return `${round2(node.x)}|${round2(node.y)}|${round2(node.z)}`;
}

/**
 * Return all bottom-most floor leg nodes of a topology (y <= hp + EPS).
 */
export function getFloorLegNodes(topology) {
  if (!topology?.nodes?.length) return [];
  const hp = (Number(topology.profile) || 20) / 2;
  const minY = Math.min(...topology.nodes.map((n) => n.y));
  const floorY = Math.min(minY, hp);
  return topology.nodes.filter((n) => n.y <= floorY + EPS);
}

export function getNodeAccessory(topology, node) {
  if (!topology?.accessories || !node) return null;
  const entry = topology.accessories[accessoryCoordKey(node)];
  if (!entry) return null;
  const type = typeof entry === 'string' ? entry : entry.type;
  const def = getAccessoryDef(type);
  return def ? { type: def.id, def } : null;
}

export function setNodeAccessory(topology, nodeId, accessoryType) {
  if (!topology?.nodes?.length) return false;
  const node = topology.nodes.find((n) => n.id === nodeId);
  if (!node) return false;

  topology.accessories = topology.accessories || {};
  const ck = accessoryCoordKey(node);
  if (!accessoryType || accessoryType === 'none') {
    if (ck in topology.accessories) {
      delete topology.accessories[ck];
      return true;
    }
    return false;
  }

  const def = getAccessoryDef(accessoryType);
  if (!def) return false;
  topology.accessories[ck] = { type: def.id };
  return true;
}

export function applyAccessoryToAllFloorLegs(topology, accessoryType) {
  if (!topology) return 0;
  topology.accessories = topology.accessories || {};
  const floorNodes = getFloorLegNodes(topology);
  let count = 0;

  if (!accessoryType || accessoryType === 'none') {
    const prev = Object.keys(topology.accessories).length;
    topology.accessories = {};
    return prev;
  }

  const def = getAccessoryDef(accessoryType);
  if (!def) return 0;
  for (const n of floorNodes) {
    topology.accessories[accessoryCoordKey(n)] = { type: def.id };
    count += 1;
  }
  return count;
}

export function listInstalledAccessories(topology) {
  if (!topology?.nodes?.length || !topology?.accessories) return [];
  const items = [];
  for (const node of topology.nodes) {
    const hit = getNodeAccessory(topology, node);
    if (hit) {
      items.push({ node, type: hit.type, def: hit.def });
    }
  }
  return items;
}

export function getTopologyFootLiftMm(topology) {
  const items = listInstalledAccessories(topology);
  let maxLift = 0;
  for (const it of items) {
    maxLift = Math.max(maxLift, it.def.dimensions?.installedLiftMm || 0);
  }
  return maxLift;
}

// --- Rail-mounted Accessories (SK Side Bar Holder & SHF Front Bar Holder) ---

export function addRailAccessory(topology, { type, boreMm = 8, railAxis, x, y, z, mountAxis, mountSign }) {
  if (!topology) return null;
  const def = getAccessoryDef(type);
  if (!def || def.placementMode !== 'rail_face') return null;

  topology.railAccessories = Array.isArray(topology.railAccessories) ? topology.railAccessories : [];
  const nextSeq = (topology._nextId?.railAcc || topology.railAccessories.length) + 1;
  if (topology._nextId) topology._nextId.railAcc = nextSeq;

  const item = {
    id: `racc_${nextSeq}`,
    type: def.id,
    boreMm: BAR_HOLDER_BORES.includes(Number(boreMm)) ? Number(boreMm) : 8,
    railAxis,
    x: round2(x),
    y: round2(y),
    z: round2(z),
    mountAxis,
    mountSign: mountSign >= 0 ? 1 : -1,
  };
  topology.railAccessories.push(item);
  return item;
}

export function removeRailAccessory(topology, accId) {
  if (!topology?.railAccessories?.length) return false;
  const before = topology.railAccessories.length;
  topology.railAccessories = topology.railAccessories.filter((a) => a.id !== accId);
  return topology.railAccessories.length !== before;
}

export function clearAllRailAccessories(topology) {
  if (!topology?.railAccessories?.length) return 0;
  const count = topology.railAccessories.length;
  topology.railAccessories = [];
  return count;
}

export function listInstalledRailAccessories(topology) {
  if (!Array.isArray(topology?.railAccessories)) return [];
  return topology.railAccessories
    .map((item) => {
      const def = getAccessoryDef(item.type);
      return def ? { ...item, def } : null;
    })
    .filter(Boolean);
}
