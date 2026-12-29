// src/core/jointRegistry.js
// Lookup, eligibility, clearance, and kit helpers backed by JOINT_CATALOG.
import { JOINT_CATALOG, JOINT_CATEGORIES, JOINT_KITS, FLUSH_ARM_SPECS } from './jointCatalog.js';

export { JOINT_CATALOG, JOINT_CATEGORIES, JOINT_KITS, FLUSH_ARM_SPECS };

export function getFlushArmSpec(profile = 20) {
  const p = Number(profile) >= 35 ? 40 : Number(profile) >= 25 ? 30 : 20;
  return FLUSH_ARM_SPECS[p] || FLUSH_ARM_SPECS[20];
}

const CATALOG_MAP = new Map(JOINT_CATALOG.map((j) => [j.id, j]));

export const ALL_JOINT_IDS = JOINT_CATALOG.map((j) => j.id);

export const STRUCTURAL_JOINT_IDS = JOINT_CATALOG.filter((j) => j.topologyScope !== 'accessory').map((j) => j.id);

export const CONNECTION_TYPES = ['none', ...STRUCTURAL_JOINT_IDS];

export const CONNECTION_LABELS = {
  none: 'None (No Joint)',
  ...Object.fromEntries(JOINT_CATALOG.map((j) => [j.id, j.menuLabel || j.name])),
};

/**
 * Recommend a soft rubber T-slot gasket strip when a slot-mounted panel is
 * thinner than the extrusion T-slot opening width.
 */
export function recommendSlotGasket(profile = 20, sheetThicknessMm = 3) {
  const slotWidth = Number(profile) >= 30 ? 8 : 6;
  const thick = Number(sheetThicknessMm) || 0;
  const gap = Math.round((slotWidth - thick) * 100) / 100;
  if (gap < 1.5) {
    return { needed: false, slotWidth, gap, jointId: null, model: null, label: '' };
  }
  const jointId = gap > 3.5 ? 'slot_gasket_90' : 'slot_gasket_70';
  const def = CATALOG_MAP.get(jointId);
  return {
    needed: true,
    slotWidth,
    gap,
    jointId,
    model: def?.gasketSpec?.model || (gap > 3.5 ? '90' : '70'),
    label: def?.shortLabel || (gap > 3.5 ? '90 Rubber Gasket' : '70 Rubber Gasket'),
  };
}

export const DEFAULT_ENABLED_JOINTS = Object.freeze(
  Object.fromEntries(JOINT_CATALOG.map((j) => [j.id, Boolean(j.defaultEnabled)]))
);

export function getJointDef(id) {
  return CATALOG_MAP.get(id) || null;
}

/**
 * Return exact per-profile screw hole size & location (distance from inner rail face)
 * for joints that mount a flush or overlay sheet, or null if the joint has no sheet hole.
 */
export function getJointPanelHoleSpec(id, profile = 20) {
  const def = CATALOG_MAP.get(id);
  if (!def?.panelHoleSpec) return null;
  const p = Number(profile) >= 35 ? 40 : Number(profile) >= 25 ? 30 : 20;
  return def.panelHoleSpec[p] || def.panelHoleSpec[20] || null;
}

export function isBlockJoint(id) {
  return CATALOG_MAP.get(id)?.topologyScope === 'node_cube';
}

export function needsEdgeResyncForJoint(id) {
  const def = CATALOG_MAP.get(id);
  return def?.cutBehavior === 'butt_to_cube' || def?.cutBehavior === 'trim_post_by_base';
}

export function getInlineExtenderSpec(profile = 20) {
  const def = CATALOG_MAP.get('inline_extender');
  const p = Number(profile) >= 35 ? 40 : Number(profile) >= 25 ? 30 : 20;
  return (
    def?.inlineExtenderSpec?.[p] || {
      length: 100,
      width: 10,
      thickness: 5,
      setScrews: 4,
      setScrewSpec: 'M5×8',
    }
  );
}

export function getCornerInsertionSpec(profile = 20) {
  const def = CATALOG_MAP.get('corner_insertion');
  const p = Number(profile) >= 35 ? 40 : Number(profile) >= 25 ? 30 : 20;
  return (
    def?.cornerInsertionSpec?.[p] || {
      baseThickness: 5.0,
      baseSize: 20,
      verticalProngLen: 15,
      horizProngLen: 15,
      setScrews: 4,
      setScrewSpec: 'M4',
    }
  );
}

export function isNodeLevelJoint(id) {
  const scope = CATALOG_MAP.get(id)?.topologyScope;
  return scope === 'node_cube' || scope === 'node_3way';
}

export function getJointClearances(id) {
  const def = CATALOG_MAP.get(id);
  if (!def) {
    return { blocksSlot: false, blocksFlush: false, blocksOverlay: false, supportsFlushPanel: false };
  }
  return def.clearances;
}

export function normalizeEnabledJointTypes(raw) {
  const out = {};
  for (const j of JOINT_CATALOG) {
    if (raw && typeof raw === 'object' && j.id in raw) {
      out[j.id] = Boolean(raw[j.id]);
    } else {
      out[j.id] = Boolean(j.defaultEnabled);
    }
  }
  return out;
}

export function getEnabledJointTypes(topology) {
  return normalizeEnabledJointTypes(topology?.enabledJointTypes);
}

export function countEnabledJointTypes(enabledMap) {
  const norm = normalizeEnabledJointTypes(enabledMap);
  let enabled = 0;
  for (const j of JOINT_CATALOG) {
    if (norm[j.id]) enabled += 1;
  }
  return { enabled, total: JOINT_CATALOG.length };
}

export function getKitEnabledMap(kitId) {
  const kit = JOINT_KITS.find((k) => k.id === kitId);
  if (!kit) return { ...DEFAULT_ENABLED_JOINTS };
  const set = new Set(kit.enabledIds);
  return Object.fromEntries(JOINT_CATALOG.map((j) => [j.id, set.has(j.id)]));
}

export function detectActiveKitId(enabledMap) {
  const norm = normalizeEnabledJointTypes(enabledMap);
  for (const kit of JOINT_KITS) {
    const kitMap = getKitEnabledMap(kit.id);
    const matches = JOINT_CATALOG.every((j) => Boolean(norm[j.id]) === Boolean(kitMap[j.id]));
    if (matches) return kit.id;
  }
  return 'custom';
}

/**
 * Check if a joint definition is geometrically eligible at a node with (dirs, axes).
 */
export function isJointEligibleAtNode(id, { dirs = [], axes = [] } = {}) {
  const def = CATALOG_MAP.get(id);
  if (!def) return false;
  const el = def.eligibility || {};
  const dirCount = dirs.length;
  const axisCount = axes.length;
  if (el.minDirs != null && dirCount < el.minDirs) return false;
  if (el.maxDirs != null && dirCount > el.maxDirs) return false;
  if (el.minAxes != null && axisCount < el.minAxes) return false;
  if (el.maxAxes != null && axisCount > el.maxAxes) return false;
  return true;
}

/**
 * Pick the best fallback pair joint type given a project's enabledJointTypes.
 */
export function pickFallbackPairJointType(enabledMap) {
  const norm = normalizeEnabledJointTypes(enabledMap);
  if (norm.inner_brace) return 'inner_brace';
  if (norm.inner_brace_flush) return 'inner_brace_flush';
  if (norm.inner_brace_overlay) return 'inner_brace_overlay';
  if (norm.insertion) return 'insertion';
  if (norm.insertion_holed) return 'insertion_holed';
  if (norm.outer_brace) return 'outer_brace';
  return 'none';
}
