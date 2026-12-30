// src/core/panels.js
import { getJointClearances, recommendSlotGasket, getEnabledJointTypes } from './jointRegistry.js';

const EPS = 0.01;
const round2 = (n) => Math.round(n * 100) / 100;

export const PANEL_MOUNTS = {
  slot: {
    id: 'slot',
    label: 'Slot (Inside T-Slot)',
    description: 'Slides inside the extrusion T-slot (requires thin sheet).',
  },
  flush: {
    id: 'flush',
    label: 'Flush (Inside Opening)',
    description: 'Sits cleanly inside the clear frame opening with clearance.',
  },
  overlay: {
    id: 'overlay',
    label: 'Overlay (Exterior Face)',
    description: 'Bolts onto the exterior face of the aluminum rails.',
  },
};

export const FLUSH_METHODS = {
  insertion_holed: {
    id: 'insertion_holed',
    label: 'Insertion w/ Hole',
    shortLabel: 'Insert (Hole)',
    description: 'Screws onto hidden corner insertion connectors with M5 panel holes.',
  },
  arm_screwed: {
    id: 'arm_screwed',
    label: 'Support Arms (Screw Hole)',
    shortLabel: 'Arms (Screwed)',
    description: '4 movable T-slot support arms with screw holes (horizontal & vertical).',
  },
  arm_screwless: {
    id: 'arm_screwless',
    label: 'Support Arms (Screwless)',
    shortLabel: 'Arms (No Screw)',
    description: '4 movable screwless gravity shelf ledges (horizontal shelves only).',
  },
};

export const FLUSH_SIDES = ['u0', 'u1', 'v0', 'v1'];

export function getPanelSideLabel(axis, side) {
  if (axis === 'y') {
    return { u0: 'Left (-X)', u1: 'Right (+X)', v0: 'Back (-Z)', v1: 'Front (+Z)' }[side] || side;
  }
  if (axis === 'x') {
    return { u0: 'Back (-Z)', u1: 'Front (+Z)', v0: 'Bottom (-Y)', v1: 'Top (+Y)' }[side] || side;
  }
  return { u0: 'Left (-X)', u1: 'Right (+X)', v0: 'Bottom (-Y)', v1: 'Top (+Y)' }[side] || side;
}

export function getMaxArmBoardThickness(profile = 20) {
  return profile <= 20 ? 12 : 18;
}

export function createDefaultFlushArms(panel, topology, { screwed = true } = {}) {
  const p = topology?.profile || 20;
  const [u, v] = panelUVAxes(panel.axis);
  const b = panel.bounds;
  const clearU = Math.max(12, round2((b[`${u}1`] - b[`${u}0`]) - p));
  const clearV = Math.max(12, round2((b[`${v}1`] - b[`${v}0`]) - p));

  const makeLen = (span) => {
    const target = Math.min(60, Math.max(24, round2(span * 0.25)));
    return round2(Math.max(10, Math.min(target, span - 4)));
  };

  return FLUSH_SIDES.map((side) => {
    const slideSpan = side === 'u0' || side === 'u1' ? clearV : clearU;
    return {
      id: `${panel.id}_arm_${side}`,
      side,
      pos: 0.5,
      length: makeLen(slideSpan),
      screwed: Boolean(screwed),
    };
  });
}

export function computeFlushArmGeometry(panel, arm, topology) {
  const p = topology?.profile || 20;
  const hp = p / 2;
  const [u, v] = panelUVAxes(panel.axis);
  const b = panel.bounds;
  const mat = getPanelMaterial(panel);

  const onU = arm.side === 'u0' || arm.side === 'u1';
  const inwardAxis = onU ? u : v;
  const slideAxis = onU ? v : u;
  const inwardSign = arm.side === 'u0' || arm.side === 'v0' ? 1 : -1;
  const railCenterCoord = b[arm.side === 'u0' ? `${u}0` : arm.side === 'u1' ? `${u}1` : arm.side === 'v0' ? `${v}0` : `${v}1`];
  const railFaceCoord = railCenterCoord + inwardSign * hp;

  const clearLo = b[`${slideAxis}0`] + hp;
  const clearHi = b[`${slideAxis}1`] - hp;
  const clearSpan = Math.max(8, round2(clearHi - clearLo));

  const rawLen = Number.isFinite(arm.length) && arm.length > 0 ? arm.length : Math.min(60, Math.max(24, clearSpan * 0.25));
  const armLen = round2(Math.max(10, Math.min(rawLen, clearSpan - 2)));
  const minCenter = round2(clearLo + armLen / 2 + 1);
  const maxCenter = round2(clearHi - armLen / 2 - 1);
  const pos = Math.max(0, Math.min(1, Number.isFinite(arm.pos) ? arm.pos : 0.5));
  const centerSlide =
    maxCenter > minCenter
      ? round2(minCenter + pos * (maxCenter - minCenter))
      : round2((clearLo + clearHi) / 2);

  // L-profile shelf support arm sitting under/against the flush sheet face
  const ledgeDepth = Math.max(10, Math.min(14, p * 0.55));
  const ledgeThick = Math.max(3.5, Math.min(5, p * 0.2));
  const normalOffset = panel.axis === 'y'
    ? -(mat.thickness / 2 + ledgeThick / 2 + 0.3)
    : -(mat.thickness / 2 + ledgeThick / 2 + 0.3);

  const center = { x: 0, y: 0, z: 0 };
  center[panel.axis] = round2(panel.coord + normalOffset);
  center[inwardAxis] = round2(railFaceCoord + inwardSign * (ledgeDepth / 2));
  center[slideAxis] = centerSlide;

  // White selectable dot positioned cleanly on the visible side of the arm
  const dotPos = { ...center };
  dotPos[panel.axis] = round2(panel.coord + (panel.axis === 'y' ? (mat.thickness / 2 + 2.5) : (mat.thickness / 2 + 2.5)));
  dotPos[inwardAxis] = round2(railFaceCoord + inwardSign * (ledgeDepth * 0.55));

  return {
    panelId: panel.id,
    armId: arm.id,
    side: arm.side,
    sideLabel: getPanelSideLabel(panel.axis, arm.side),
    normalAxis: panel.axis,
    inwardAxis,
    inwardSign,
    slideAxis,
    railCenterCoord,
    railFaceCoord,
    clearLo,
    clearHi,
    clearSpan,
    armLen,
    ledgeDepth,
    ledgeThick,
    minCenter,
    maxCenter,
    centerSlide,
    offsetFromLo: round2(centerSlide - clearLo),
    center,
    dotPos,
    screwed: Boolean(arm.screwed),
  };
}

export const PANEL_MATERIALS = [
  { id: 'unassigned', category: 'unassigned', name: 'Unassigned (Placeholder)', thickness: 5, colorHex: '#64748b', opacity: 0.55, finish: 'matte' },
  { id: 'acrylic_clear_3', category: 'acrylic', name: 'Clear Acrylic (3 mm)', thickness: 3, colorHex: '#bae6fd', opacity: 0.34, finish: 'gloss' },
  { id: 'acrylic_clear_5', category: 'acrylic', name: 'Clear Acrylic (5 mm)', thickness: 5, colorHex: '#bae6fd', opacity: 0.38, finish: 'gloss' },
  { id: 'acrylic_frosted_3', category: 'acrylic', name: 'Frosted Acrylic (3 mm)', thickness: 3, colorHex: '#e2e8f0', opacity: 0.62, finish: 'frosted' },
  { id: 'acrylic_frosted_5', category: 'acrylic', name: 'Frosted Acrylic (5 mm)', thickness: 5, colorHex: '#e2e8f0', opacity: 0.66, finish: 'frosted' },
  { id: 'acrylic_black_3', category: 'acrylic', name: 'Matte Black Acrylic (3 mm)', thickness: 3, colorHex: '#1e293b', opacity: 0.94, finish: 'matte' },
  { id: 'acrylic_black_5', category: 'acrylic', name: 'Matte Black Acrylic (5 mm)', thickness: 5, colorHex: '#1e293b', opacity: 0.94, finish: 'matte' },
  { id: 'acrylic_white_3', category: 'acrylic', name: 'Matte White Acrylic (3 mm)', thickness: 3, colorHex: '#f8fafc', opacity: 0.94, finish: 'matte' },
  { id: 'acrylic_white_5', category: 'acrylic', name: 'Matte White Acrylic (5 mm)', thickness: 5, colorHex: '#f8fafc', opacity: 0.94, finish: 'matte' },
  { id: 'ply_birch_6', category: 'wood', name: 'Birch Plywood (6 mm)', thickness: 6, colorHex: '#d9b99b', opacity: 0.96, finish: 'wood' },
  { id: 'ply_birch_12', category: 'wood', name: 'Birch Plywood (12 mm)', thickness: 12, colorHex: '#d4b08c', opacity: 0.97, finish: 'wood' },
  { id: 'ply_birch_18', category: 'wood', name: 'Birch Plywood (18 mm)', thickness: 18, colorHex: '#cfa67e', opacity: 0.98, finish: 'wood' },
  { id: 'walnut_12', category: 'wood', name: 'Walnut Board (12 mm)', thickness: 12, colorHex: '#6b442a', opacity: 0.98, finish: 'wood' },
  { id: 'walnut_18', category: 'wood', name: 'Walnut Board (18 mm)', thickness: 18, colorHex: '#5c3a21', opacity: 0.98, finish: 'wood' },
  { id: 'melamine_white_18', category: 'wood', name: 'White Melamine (18 mm)', thickness: 18, colorHex: '#f1f5f9', opacity: 0.98, finish: 'matte' },
];

export const ACRYLIC_COLOR_PRESETS = [
  { name: 'Clear Ice', hex: '#BAE6FD' },
  { name: 'Frost White', hex: '#E2E8F0' },
  { name: 'Pure White', hex: '#F8FAFC' },
  { name: 'Matte Black', hex: '#1E293B' },
  { name: 'Smoke Grey', hex: '#64748B' },
  { name: 'Mondrian Red', hex: '#D93829' },
  { name: 'Cobalt Blue', hex: '#1D56C6' },
  { name: 'Mondrian Yellow', hex: '#F2C94C' },
  { name: 'Amber', hex: '#D97706' },
  { name: 'Emerald', hex: '#10B981' },
  { name: 'Fluorescent Orange', hex: '#F97316' },
  { name: 'Blush Pink', hex: '#F472B6' },
];

export function normalizeHexColor(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  }
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
  return `#${s.toUpperCase()}`;
}

export function getAcrylicColorLabel(hex) {
  const norm = normalizeHexColor(hex);
  if (!norm) return '';
  const match = ACRYLIC_COLOR_PRESETS.find((c) => c.hex.toUpperCase() === norm);
  return match ? match.name : norm;
}

const MATERIAL_BY_ID = new Map(PANEL_MATERIALS.map((m) => [m.id, m]));
const AXIS_PRIORITY = { y: 3, z: 2, x: 1 }; // Y > Z > X

export function getMaterialPreset(materialId) {
  return MATERIAL_BY_ID.get(materialId) || PANEL_MATERIALS[0];
}

export function isAcrylicMaterial(materialIdOrObj) {
  if (!materialIdOrObj) return false;
  if (typeof materialIdOrObj === 'object') return materialIdOrObj.category === 'acrylic';
  return getMaterialPreset(materialIdOrObj).category === 'acrylic';
}

export function getPanelMaterial(panel) {
  const preset = getMaterialPreset(panel?.materialId);
  const thickness =
    Number.isFinite(panel?.thickness) && panel.thickness > 0
      ? round2(panel.thickness)
      : preset.thickness;
  const presetHex = normalizeHexColor(preset.colorHex) || preset.colorHex;
  const customHex =
    preset.category === 'acrylic' ? normalizeHexColor(panel?.colorHex) : null;
  const colorHex = customHex || presetHex;
  const isCustomColor = Boolean(customHex && customHex !== presetHex);
  const opacity =
    isCustomColor && preset.id.startsWith('acrylic_clear')
      ? Math.max(preset.opacity, 0.48)
      : preset.opacity;
  return {
    ...preset,
    thickness,
    colorHex,
    opacity,
    customColorHex: isCustomColor ? customHex : null,
    colorLabel: isCustomColor ? getAcrylicColorLabel(customHex) : null,
  };
}

export function getMaxSlotThickness(profile = 20) {
  if (profile <= 20) return 5;
  return 6;
}

export function getDefaultSlotDepth(profile = 20) {
  if (profile <= 20) return 5;
  if (profile <= 30) return 7;
  return 8;
}

export function panelUVAxes(axis) {
  if (axis === 'x') return ['z', 'y'];
  if (axis === 'y') return ['x', 'z'];
  return ['x', 'y'];
}

export function getOverlayDir(panel, topology) {
  if (panel?.overlayDir === 1 || panel?.overlayDir === -1) return panel.overlayDir;
  if (!topology || !panel) return 1;

  const hp = topology.profile / 2;
  const dimKey = panel.axis === 'x' ? 'width' : panel.axis === 'y' ? 'height' : 'depth';
  const maxCoord = (topology.bounds?.[dimKey] || 0) - hp;

  if (Math.abs(panel.coord - hp) < EPS) return -1;
  if (Math.abs(panel.coord - maxCoord) < EPS) return 1;
  return 1;
}

function getPlaneKey(panel, topology) {
  return `${panel.axis}|${round2(panel.coord)}|${getOverlayDir(panel, topology)}`;
}

export function resolveOverlayLayouts(topology, { clearance = 1 } = {}) {
  const layouts = new Map();
  if (!topology?.panels?.length) return layouts;

  const p = topology.profile;
  const hp = p / 2;
  const reveal = Math.max(0.5, clearance);
  const overlays = topology.panels.filter((pl) => pl.enabled !== false && pl.mount === 'overlay');
  if (overlays.length === 0) return layouts;

  const stateById = new Map();
  for (const panel of overlays) {
    const [u, v] = panelUVAxes(panel.axis);
    const mat = getPanelMaterial(panel);
    stateById.set(panel.id, {
      panel,
      u,
      v,
      overlayDir: getOverlayDir(panel, topology),
      thickness: mat.thickness,
      ext: {
        [u]: { min: hp, max: hp },
        [v]: { min: hp, max: hp },
      },
      edgeStatus: {
        [`${u}:min`]: 'open',
        [`${u}:max`]: 'open',
        [`${v}:min`]: 'open',
        [`${v}:max`]: 'open',
      },
      contestedEdges: new Set(),
      guaranteed: 4,
    });
  }

  const byPlane = new Map();
  for (const st of stateById.values()) {
    const pk = getPlaneKey(st.panel, topology);
    if (!byPlane.has(pk)) byPlane.set(pk, []);
    byPlane.get(pk).push(st);
  }

  for (const group of byPlane.values()) {
    if (group.length < 2) continue;

    const seams = [];
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const stA = group[i];
        const stB = group[j];
        const bA = stA.panel.bounds;
        const bB = stB.panel.bounds;
        const [u, v] = panelUVAxes(stA.panel.axis);

        for (const [sep, span] of [[u, v], [v, u]]) {
          const ovSpan = Math.min(bA[`${span}1`], bB[`${span}1`]) - Math.max(bA[`${span}0`], bB[`${span}0`]);
          if (ovSpan <= EPS) continue;

          if (Math.abs(bA[`${sep}1`] - bB[`${sep}0`]) < EPS) {
            seams.push({ lo: stA, hi: stB, sep, span, coord: bA[`${sep}1`] });
            stA.contestedEdges.add(`${sep}:max`);
            stB.contestedEdges.add(`${sep}:min`);
          } else if (Math.abs(bB[`${sep}1`] - bA[`${sep}0`]) < EPS) {
            seams.push({ lo: stB, hi: stA, sep, span, coord: bB[`${sep}1`] });
            stB.contestedEdges.add(`${sep}:max`);
            stA.contestedEdges.add(`${sep}:min`);
          }
        }
      }
    }

    for (const st of group) {
      st.guaranteed = 4 - st.contestedEdges.size;
    }

    seams.sort((s1, s2) => {
      const min1 = Math.min(s1.lo.guaranteed, s1.hi.guaranteed);
      const min2 = Math.min(s2.lo.guaranteed, s2.hi.guaranteed);
      if (min1 !== min2) return min1 - min2;
      return (AXIS_PRIORITY[s2.sep] || 0) - (AXIS_PRIORITY[s1.sep] || 0);
    });

    for (const seam of seams) {
      const { lo, hi, sep, span } = seam;
      const loKey = `${sep}:max`;
      const hiKey = `${sep}:min`;
      const loStat = lo.edgeStatus[loKey];
      const hiStat = hi.edgeStatus[hiKey];

      let winner = null;
      if (loStat === 'won' || hiStat === 'lost') {
        winner = 'lo';
      } else if (hiStat === 'won' || loStat === 'lost') {
        winner = 'hi';
      } else if (lo.guaranteed !== hi.guaranteed) {
        winner = lo.guaranteed < hi.guaranteed ? 'lo' : 'hi';
      } else {
        const loSpan = lo.panel.bounds[`${span}1`] - lo.panel.bounds[`${span}0`];
        const hiSpan = hi.panel.bounds[`${span}1`] - hi.panel.bounds[`${span}0`];
        if (Math.abs(loSpan - hiSpan) > EPS) {
          winner = loSpan > hiSpan ? 'lo' : 'hi';
        } else {
          winner = sep === 'x' ? 'lo' : 'hi';
        }
      }

      if (winner === 'lo') {
        if (lo.edgeStatus[loKey] !== 'won') lo.guaranteed += 1;
        lo.edgeStatus[loKey] = 'won';
        hi.edgeStatus[hiKey] = 'lost';
        lo.ext[sep].max = hp;
        hi.ext[sep].min = -(hp + reveal);
      } else {
        if (hi.edgeStatus[hiKey] !== 'won') hi.guaranteed += 1;
        hi.edgeStatus[hiKey] = 'won';
        lo.edgeStatus[loKey] = 'lost';
        hi.ext[sep].min = hp;
        lo.ext[sep].max = -(hp + reveal);
      }
    }
  }

  for (const stP of stateById.values()) {
    const P = stP.panel;
    const rankP = AXIS_PRIORITY[P.axis] || 0;
    const [u, v] = [stP.u, stP.v];

    for (const edgeAxis of [u, v]) {
      const thirdAxis = edgeAxis === u ? v : u;
      for (const side of ['min', 'max']) {
        const edgeKey = `${edgeAxis}:${side}`;
        if (stP.edgeStatus[edgeKey] === 'lost') continue;

        const sideSign = side === 'max' ? 1 : -1;
        const edgeCoord = P.bounds[`${edgeAxis}${side === 'max' ? 1 : 0}`];
        let capExtension = 0;

        for (const stQ of stateById.values()) {
          const Q = stQ.panel;
          if (Q.axis !== edgeAxis) continue;
          if (Math.abs(Q.coord - edgeCoord) > EPS) continue;
          if (stQ.overlayDir !== sideSign) continue;

          const rankQ = AXIS_PRIORITY[Q.axis] || 0;
          if (rankP <= rankQ) continue;

          const qTouchesP =
            (stP.overlayDir > 0 && Math.abs(Q.bounds[`${P.axis}1`] - P.coord) < EPS) ||
            (stP.overlayDir < 0 && Math.abs(Q.bounds[`${P.axis}0`] - P.coord) < EPS);
          if (!qTouchesP) continue;

          const ovThird =
            Math.min(P.bounds[`${thirdAxis}1`], Q.bounds[`${thirdAxis}1`]) -
            Math.max(P.bounds[`${thirdAxis}0`], Q.bounds[`${thirdAxis}0`]);
          if (ovThird <= EPS) continue;

          capExtension = Math.max(capExtension, stQ.thickness);
        }

        if (capExtension > 0) {
          stP.ext[edgeAxis][side] = hp + capExtension;
        }
      }
    }
  }

  for (const [id, st] of stateById.entries()) {
    const b = st.panel.bounds;
    const { u, v, ext, edgeStatus, overlayDir, thickness } = st;
    const uMin = round2(b[`${u}0`] - ext[u].min);
    const uMax = round2(b[`${u}1`] + ext[u].max);
    const vMin = round2(b[`${v}0`] - ext[v].min);
    const vMax = round2(b[`${v}1`] + ext[v].max);

    const claimedRails = Object.values(edgeStatus).filter((s) => s !== 'lost').length;
    const physCenter = {
      [u]: round2((uMin + uMax) / 2),
      [v]: round2((vMin + vMax) / 2),
      [st.panel.axis]: round2(st.panel.coord + (hp + thickness / 2) * overlayDir),
    };

    layouts.set(id, {
      uMin,
      uMax,
      vMin,
      vMax,
      cutU: round2(Math.max(0, uMax - uMin)),
      cutV: round2(Math.max(0, vMax - vMin)),
      center: { x: physCenter.x, y: physCenter.y, z: physCenter.z },
      overlayDir,
      claimedRails,
      thickness,
    });
  }

  return layouts;
}

export function calculatePanelCut(
  panel,
  { topology = null, profile = 20, slotDepth = 5, clearance = 1, overlayLayouts = null } = {}
) {
  const mat = getPanelMaterial(panel);
  const b = panel.bounds;
  const [u, v] = panelUVAxes(panel.axis);
  const clearU = panel.clearOpening?.u ?? round2((b[`${u}1`] - b[`${u}0`]) - profile);
  const clearV = panel.clearOpening?.v ?? round2((b[`${v}1`] - b[`${v}0`]) - profile);

  let cutU = clearU;
  let cutV = clearV;
  let center = {
    x: round2((b.x0 + b.x1) / 2),
    y: round2((b.y0 + b.y1) / 2),
    z: round2((b.z0 + b.z1) / 2),
  };
  let claimedRails = 4;

  if (panel.mount === 'slot') {
    const effDepth = Math.min(slotDepth, getDefaultSlotDepth(profile));
    const delta = Math.max(0, effDepth - clearance);
    cutU = round2(clearU + delta * 2);
    cutV = round2(clearV + delta * 2);
  } else if (panel.mount === 'flush') {
    cutU = round2(Math.max(0, clearU - clearance * 2));
    cutV = round2(Math.max(0, clearV - clearance * 2));
  } else if (panel.mount === 'overlay') {
    const layouts = overlayLayouts || (topology ? resolveOverlayLayouts(topology, { clearance }) : null);
    const lay = layouts?.get(panel.id);
    if (lay) {
      cutU = lay.cutU;
      cutV = lay.cutV;
      center = lay.center;
      claimedRails = lay.claimedRails;
    } else {
      const dir = getOverlayDir(panel, topology);
      cutU = round2(clearU + profile * 2);
      cutV = round2(clearV + profile * 2);
      center[panel.axis] = round2(panel.coord + (profile / 2 + mat.thickness / 2) * dir);
    }
  }

  const autoCutU = cutU;
  const autoCutV = cutV;
  if (Number.isFinite(Number(panel.customCutU)) && Number(panel.customCutU) >= 10) {
    cutU = round2(Number(panel.customCutU));
  }
  if (Number.isFinite(Number(panel.customCutV)) && Number(panel.customCutV) >= 10) {
    cutV = round2(Number(panel.customCutV));
  }
  const maxFillet = round2(Math.max(0, Math.min(cutU, cutV) / 2 - 0.5));
  const filletMm = round2(Math.max(0, Math.min(maxFillet, Number(panel.filletMm) || 0)));

  return {
    id: panel.id,
    mount: panel.mount,
    axis: panel.axis,
    axes: panel.clearOpening?.axes || `${u.toUpperCase()} x ${v.toUpperCase()}`,
    clearU,
    clearV,
    autoCutU,
    autoCutV,
    cutU,
    cutV,
    hasCustomSize: Boolean(
      (Number.isFinite(Number(panel.customCutU)) && Number(panel.customCutU) >= 10) ||
      (Number.isFinite(Number(panel.customCutV)) && Number(panel.customCutV) >= 10)
    ),
    filletMm,
    customScrewHoles: Array.isArray(panel.customScrewHoles) ? panel.customScrewHoles : [],
    groupName: panel.groupName || '',
    center,
    claimedRails,
    materialId: mat.id,
    materialName: mat.name,
    category: mat.category,
    thickness: mat.thickness,
    colorHex: mat.colorHex,
    customColorHex: mat.customColorHex || null,
    colorLabel: mat.colorLabel || null,
    opacity: mat.opacity,
    finish: mat.finish,
    flushMethod: panel.mount === 'flush' ? (panel.flushMethod || 'insertion_holed') : null,
    flushArms: panel.mount === 'flush' && Array.isArray(panel.flushArms) ? panel.flushArms : [],
  };
}

function pickOuterPlateSide(normalAxis, node, dirs, bounds) {
  const hasPos = dirs.some((d) => d.axis === normalAxis && d.sign > 0);
  const hasNeg = dirs.some((d) => d.axis === normalAxis && d.sign < 0);
  if (hasPos && hasNeg) return null;
  if (hasNeg && !hasPos) return 1;
  if (hasPos && !hasNeg) return -1;

  const mid =
    normalAxis === 'x' ? (bounds?.width || 0) / 2 :
    normalAxis === 'y' ? (bounds?.height || 0) / 2 :
                         (bounds?.depth || 0) / 2;
  return node[normalAxis] >= mid ? 1 : -1;
}


export function getPanelSlotBlockers(topology, panel, jointValidation) {
  if (!topology || !panel) return { allowed: false, reason: 'no panel', blockers: [] };

  const mat = getPanelMaterial(panel);
  const maxSlot = getMaxSlotThickness(topology.profile);
  if (mat.thickness > maxSlot + EPS) {
    return { allowed: false, reason: `max ${maxSlot}mm`, blockers: [] };
  }

  const blockers = [];
  if (jointValidation?.joints?.length) {
    const [u, v] = panelUVAxes(panel.axis);
    const panelPlane = [u, v].sort().join('');
    const b = panel.bounds;

    for (const jt of jointValidation.joints) {
      const node = jt.node;
      if (Math.abs(node[panel.axis] - panel.coord) > EPS) continue;
      if (node[u] < b[`${u}0`] - EPS || node[u] > b[`${u}1`] + EPS) continue;
      if (node[v] < b[`${v}0`] - EPS || node[v] > b[`${v}1`] + EPS) continue;

      for (const pr of jt.pairs || []) {
        const cl = getJointClearances(pr.type);
        const isSlotBlocker = cl.blocksSlot || cl.blocksFlush;
        if (!isSlotBlocker || pr.plane !== panelPlane) continue;
        const insidePanel = [pr.d1, pr.d2].every((d) => {
          const probe = node[d.axis] + d.sign * 1;
          return probe >= b[`${d.axis}0`] - EPS && probe <= b[`${d.axis}1`] + EPS;
        });
        if (insidePanel) {
          blockers.push({
            nodeId: jt.nodeId,
            pairKey: pr.key,
            type: pr.type,
            label: pr.label,
          });
        }
      }
    }
  }

  if (blockers.length > 0) {
    return { allowed: false, reason: 'inner/insertion brace', blockers };
  }
  return { allowed: true, reason: '', blockers: [] };
}
export function validatePanelsAndBraces(topology, jointValidation, { clearance = 1 } = {}) {
  const warnings = [];
  const collidingPanelIds = new Set();
  const bracePanelCollisions = [];
  const slotBlockedById = new Map();
  const flushIssuesByPanelId = new Map();

  if (!topology?.panels?.length) {
    return { warnings, collidingPanelIds, bracePanelCollisions, slotBlockedById, flushIssuesByPanelId };
  }

  const maxSlot = getMaxSlotThickness(topology.profile);
  const overlayLayouts = resolveOverlayLayouts(topology, { clearance });

  for (const panel of topology.panels) {
    if (panel.enabled === false) continue;
    const mat = getPanelMaterial(panel);
    const pLabel = panel.label || panel.id;

    const slotCheck = getPanelSlotBlockers(topology, panel, jointValidation);
    if (!slotCheck.allowed) {
      slotBlockedById.set(panel.id, slotCheck.reason);
    }

    if (panel.mount === 'slot' && mat.thickness > maxSlot + EPS) {
      collidingPanelIds.add(panel.id);
      warnings.push(
        `Panel ${pLabel} (${mat.thickness} mm ${mat.name}) is too thick for a ${topology.profile}${topology.profile} T-slot (max ${maxSlot} mm). Switch to Flush or Overlay.`
      );
    } else if (panel.mount === 'slot') {
      const gasket = recommendSlotGasket(topology.profile, mat.thickness);
      if (gasket.needed) {
        const enabled = getEnabledJointTypes(topology);
        if (enabled[gasket.jointId]) {
          warnings.push(
            `Slot gasket needed on Panel ${pLabel} (${mat.thickness} mm sheet in ${gasket.slotWidth} mm ${topology.profile}${topology.profile} slot · ${gasket.gap} mm gap) — use ${gasket.label} (added to BOM).`
          );
        } else {
          warnings.push(
            `Loose slot fit on Panel ${pLabel} (${mat.thickness} mm sheet in ${gasket.slotWidth} mm slot · ${gasket.gap} mm gap) — enable ${gasket.label} in Joints & Accessories to stop rattle.`
          );
        }
      }
    }

    if (panel.mount === 'overlay') {
      const lay = overlayLayouts.get(panel.id);
      if (lay && lay.claimedRails < 2) {
        collidingPanelIds.add(panel.id);
        warnings.push(
          `Overlay Panel ${pLabel} only has ${lay.claimedRails} mounting rail — merge it with an adjacent overlay sheet or switch to Flush.`
        );
      }
    }

    if (!jointValidation?.joints?.length) continue;

    const [u, v] = panelUVAxes(panel.axis);
    const panelPlane = [u, v].sort().join('');
    const b = panel.bounds;

    for (const jt of jointValidation.joints) {
      const node = jt.node;
      if (Math.abs(node[panel.axis] - panel.coord) > EPS) continue;
      if (node[u] < b[`${u}0`] - EPS || node[u] > b[`${u}1`] + EPS) continue;
      if (node[v] < b[`${v}0`] - EPS || node[v] > b[`${v}1`] + EPS) continue;

      if (panel.mount === 'slot' || panel.mount === 'flush') {
        for (const pr of jt.pairs || []) {
          const cl = getJointClearances(pr.type);
          const blocksSlot = panel.mount === 'slot' && cl.blocksSlot;
          const blocksFlush = cl.blocksFlush;
          if ((!blocksFlush && !blocksSlot) || pr.plane !== panelPlane) continue;
          const insidePanel = [pr.d1, pr.d2].every((d) => {
            const probe = node[d.axis] + d.sign * 1;
            return probe >= b[`${d.axis}0`] - EPS && probe <= b[`${d.axis}1`] + EPS;
          });
          if (insidePanel) {
            collidingPanelIds.add(panel.id);
            bracePanelCollisions.push({
              kind: blocksSlot ? 'insertion_slot_panel' : 'inner_brace_panel',
              panelId: panel.id,
              panelLabel: pLabel,
              nodeId: jt.nodeId,
              pairKey: pr.key,
              detail: blocksSlot
                ? `Insertion connector at ${jt.nodeId} (${pr.label}) blocks Slot Panel ${pLabel} — switch to Flush or Corner Block`
                : `Inner brace at ${jt.nodeId} (${pr.label}) blocks Panel ${pLabel} (${panel.mount})`,
            });
          }
        }
      } else if (panel.mount === 'overlay') {
        const dir = getOverlayDir(panel, topology);
        for (const pl of jt.outerPlates || []) {
          if (pl.normalAxis !== panel.axis) continue;
          const outSign = pickOuterPlateSide(pl.normalAxis, node, jt.dirs, topology.bounds);
          if (outSign !== dir) continue;

          const lay = overlayLayouts.get(panel.id);
          if (
            lay &&
            (node[u] < lay.uMin - EPS || node[u] > lay.uMax + EPS || node[v] < lay.vMin - EPS || node[v] > lay.vMax + EPS)
          ) {
            continue;
          }

          for (const pr of jt.pairs || []) {
            if (pr.type === 'outer_brace' && pr.plane === pl.plane) {
              collidingPanelIds.add(panel.id);
              bracePanelCollisions.push({
                kind: 'outer_brace_overlay',
                panelId: panel.id,
                panelLabel: pLabel,
                nodeId: jt.nodeId,
                pairKey: pr.key,
                detail: `Outer brace plate at ${jt.nodeId} sits underneath Overlay Panel ${pLabel}`,
              });
            }
          }
        }
      }
    }
  }

  if (bracePanelCollisions.length > 0) {
    const byPanel = new Map();
    const slotInsertionPanels = new Set();
    for (const c of bracePanelCollisions) {
      if (!byPanel.has(c.panelLabel)) byPanel.set(c.panelLabel, new Set());
      byPanel.get(c.panelLabel).add(c.nodeId);
      if (c.kind === 'insertion_slot_panel') slotInsertionPanels.add(c.panelLabel);
    }
    for (const [label, nodes] of byPanel.entries()) {
      if (slotInsertionPanels.has(label)) {
        warnings.push(
          `Slot clash on Panel ${label} at ${[...nodes].join(', ')} — inner/insertion brace blocks the T-slot. Switch Panel ${label} to Flush.`
        );
      } else {
        warnings.push(
          `Brace-Panel clash on Panel ${label} at ${[...nodes].join(', ')} — switch corners to Insertion (with Flush) or Outer Brace.`
        );
      }
    }
  }

  // Flush sheet physics checks:
  // 1) Vertical flush sheet using screwless installation -> warn
  // 2) Any side of a flush sheet lacking support (missing arm or missing insertion_holed braces) -> warn
  for (const panel of topology.panels) {
    if (panel.enabled === false || panel.mount !== 'flush') continue;
    const pLabel = panel.label || panel.id;
    const method = panel.flushMethod || 'insertion_holed';
    const isVertical = panel.axis === 'x' || panel.axis === 'z';
    const issues = [];

    if (method === 'arm_screwed' || method === 'arm_screwless') {
      const arms = Array.isArray(panel.flushArms) ? panel.flushArms : [];

      // Physics Rule 1: Vertical flush sheet with screwless support
      const hasScrewless = method === 'arm_screwless' || arms.some((a) => !a.screwed);
      if (isVertical && hasScrewless) {
        const msg = `Unsafe vertical flush mount on Panel ${pLabel}: vertical sheet uses screwless arm(s) and can fall out — switch to Arms (Screw Hole) or Insertion w/ Hole.`;
        issues.push({ kind: 'vertical_screwless', detail: msg });
        warnings.push(msg);
      }

      // Physics Rule 2: Every side (u0, u1, v0, v1) must have at least 1 support arm
      const missingSides = FLUSH_SIDES.filter((side) => !arms.some((a) => a.side === side));
      if (missingSides.length > 0) {
        const sideNames = missingSides.map((s) => getPanelSideLabel(panel.axis, s));
        const msg = `Unsupported flush edge on Panel ${pLabel}: no support arm on ${sideNames.join(', ')}.`;
        issues.push({ kind: 'unsupported_side', missingSides, detail: msg });
        warnings.push(msg);
      }
    } else if (method === 'insertion_holed' && jointValidation?.joints?.length) {
      const [u, v] = panelUVAxes(panel.axis);
      const panelPlane = [u, v].sort().join('');
      const b = panel.bounds;
      const sideCounts = { u0: 0, u1: 0, v0: 0, v1: 0 };
      const cornerSupported = new Set();

      for (const jt of jointValidation.joints) {
        const node = jt.node;
        if (Math.abs(node[panel.axis] - panel.coord) > EPS) continue;
        if (node[u] < b[`${u}0`] - EPS || node[u] > b[`${u}1`] + EPS) continue;
        if (node[v] < b[`${v}0`] - EPS || node[v] > b[`${v}1`] + EPS) continue;

        const hasHoledInPanel = (jt.pairs || []).some((pr) => {
          if (!getJointClearances(pr.type).supportsFlushPanel || pr.plane !== panelPlane) return false;
          return [pr.d1, pr.d2].every((d) => {
            const probe = node[d.axis] + d.sign * 1;
            return probe >= b[`${d.axis}0`] - EPS && probe <= b[`${d.axis}1`] + EPS;
          });
        });
        if (!hasHoledInPanel) continue;

        const atU0 = Math.abs(node[u] - b[`${u}0`]) < EPS;
        const atU1 = Math.abs(node[u] - b[`${u}1`]) < EPS;
        const atV0 = Math.abs(node[v] - b[`${v}0`]) < EPS;
        const atV1 = Math.abs(node[v] - b[`${v}1`]) < EPS;
        if (atU0) sideCounts.u0 += 1;
        if (atU1) sideCounts.u1 += 1;
        if (atV0) sideCounts.v0 += 1;
        if (atV1) sideCounts.v1 += 1;
        if (atU0 && atV0) cornerSupported.add('u0v0');
        if (atU1 && atV0) cornerSupported.add('u1v0');
        if (atU0 && atV1) cornerSupported.add('u0v1');
        if (atU1 && atV1) cornerSupported.add('u1v1');
      }

      const missingSides = FLUSH_SIDES.filter((s) => sideCounts[s] === 0);
      if (missingSides.length > 0) {
        const sideNames = missingSides.map((s) => getPanelSideLabel(panel.axis, s));
        const msg = `Unsupported flush edge on Panel ${pLabel}: ${sideNames.join(', ')} side(s) have no Insertion w/ Hole support.`;
        issues.push({ kind: 'unsupported_side', missingSides, detail: msg });
        warnings.push(msg);
      } else if (cornerSupported.size < 4) {
        const missingCount = 4 - cornerSupported.size;
        const msg = `Incomplete flush support on Panel ${pLabel}: ${missingCount} corner(s) missing Insertion w/ Hole brace.`;
        issues.push({ kind: 'incomplete_corners', detail: msg });
        warnings.push(msg);
      }
    }

    if (issues.length > 0) {
      flushIssuesByPanelId.set(panel.id, issues);
    }
  }

  return {
    warnings: [...new Set(warnings)],
    collidingPanelIds,
    bracePanelCollisions,
    slotBlockedById,
    flushIssuesByPanelId,
  };
}