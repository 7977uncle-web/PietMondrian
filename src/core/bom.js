// src/core/bom.js
// Workshop-ready BOM & Cut List generator:
// - Tagged 1D extrusion cut list + stock bar optimization
// - Mount-aware panel cut list (slot/flush/overlay) + 2D per-material/thickness sheet nesting
// - 1-to-1 joint-driven hardware & fastener counts from validateStructureAndJoints()
// - Multi-frame rollup (Active Frame vs. All Frames) + CSV & plain-text supplier export

import {
  PANEL_MOUNTS,
  calculatePanelCut,
  resolveOverlayLayouts,
  validatePanelsAndBraces,
} from './panels.js';
import { validateStructureAndJoints } from './joints.js';
import {
  DEFAULT_SHEET_WIDTH,
  DEFAULT_SHEET_HEIGHT,
  getMaterialGroupKey,
  optimize1DCuts,
  optimize2DSheets,
} from './cutOptimizer.js';

const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;

export const DEFAULT_BOM_OPTIONS = {
  scope: 'active',
  // 1D stock bar defaults
  stockLength: 2000,
  stockLengthsByProfile: {},
  sawKerf: 3,
  endTrim: 10,
  // Panel mount tolerances (mm)
  slotEngagement: 4,
  flushGap: 1,
  overlayInset: 0,
  // 2D sheet nesting defaults
  defaultSheetWidth: DEFAULT_SHEET_WIDTH,
  defaultSheetHeight: DEFAULT_SHEET_HEIGHT,
  sheetConfigByGroup: {},
  sheetKerf: 3,
  sheetMargin: 5,
  allowRotation: true,
  // Fastener spare allowance (%)
  sparePct: 10,
};

export const HARDWARE_DEFAULTS = {
  innerBraceBolts: 2,
  innerBraceTNuts: 2,
  insertionSetScrews: 2,
  outerCornerBolts: 4,
  outerCornerTNuts: 4,
  outerTeeBolts: 5,
  outerTeeTNuts: 5,
  outerCrossBolts: 8,
  outerCrossTNuts: 8,
  flushClipsPerPanel: 4,
  overlayBoltsPerPanel: 4,
};

function getProfileFastenerSpec(profile) {
  const p = Number(profile) || 20;
  if (p >= 40) {
    return {
      profile: 40,
      profileLabel: '4040',
      thread: 'M8',
      shcs: 'M8×16 SHCS',
      setScrew: 'M8×10 Set Screw',
      tNut: '4040 M8 T-Nut',
      panelBolt: 'M8×20 Button Head',
    };
  }
  if (p >= 30) {
    return {
      profile: 30,
      profileLabel: '3030',
      thread: 'M6',
      shcs: 'M6×12 SHCS',
      setScrew: 'M6×8 Set Screw',
      tNut: '3030 M6 T-Nut',
      panelBolt: 'M6×16 Button Head',
    };
  }
  return {
    profile: 20,
    profileLabel: '2020',
    thread: 'M5',
    shcs: 'M5×10 SHCS',
    setScrew: 'M5×6 Set Screw',
    tNut: '2020 M5 T-Nut',
    panelBolt: 'M5×12 Button Head',
  };
}

function applySpare(exactQty, sparePct) {
  if (!exactQty || exactQty <= 0) return 0;
  const pct = Math.max(0, Number(sparePct) || 0);
  return Math.ceil(exactQty * (1 + pct / 100));
}

function csvCell(val) {
  const s = val == null ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function csvRow(cells) {
  return cells.map(csvCell).join(',');
}

/**
 * Build a complete workshop BOM across one or more frames.
 *
 * @param {Array<{ id: string, name: string, topology: object, validation?: object }>} frames
 * @param {Partial<typeof DEFAULT_BOM_OPTIONS>} rawOptions
 */
export function buildWorkshopBOM(frames, rawOptions = {}) {
  const opts = {
    ...DEFAULT_BOM_OPTIONS,
    ...rawOptions,
    stockLengthsByProfile: { ...(rawOptions.stockLengthsByProfile || {}) },
    sheetConfigByGroup: { ...(rawOptions.sheetConfigByGroup || {}) },
  };

  const safeFrames = (frames || []).filter((f) => f && f.topology);
  const multiFrame = safeFrames.length > 1;
  const warnings = [];

  // 1. Collect extrusions across all included frames
  const rawEdges = [];
  for (const frame of safeFrames) {
    const topo = frame.topology;
    for (const edge of topo.edges || []) {
      rawEdges.push({
        edgeId: edge.id,
        frameId: frame.id,
        frameName: frame.name,
        profile: Number(edge.profile ?? topo.profile) || 20,
        axis: edge.axis,
        role: edge.role,
        shared: Boolean(edge.shared),
        centerlineLength: round2(Number(edge.centerlineLength) || 0),
        cutLength: round2(Number(edge.cutLength) || 0),
      });
    }
  }

  // Group identical profile + cutLength into tagged cut lines (E1, E2, ...)
  const extGroupMap = new Map();
  for (const e of rawEdges) {
    const key = `${e.profile}|${e.cutLength}`;
    let grp = extGroupMap.get(key);
    if (!grp) {
      grp = {
        profile: e.profile,
        profileLabel: `${e.profile}${e.profile}`,
        cutLength: e.cutLength,
        qty: 0,
        totalMm: 0,
        axes: new Set(),
        roles: new Set(),
        centerlineLengths: new Set(),
        frameCounts: new Map(),
      };
      extGroupMap.set(key, grp);
    }
    grp.qty += 1;
    grp.totalMm = round2(grp.totalMm + e.cutLength);
    if (e.axis) grp.axes.add(e.axis.toUpperCase());
    if (e.role) grp.roles.add(e.role);
    if (e.centerlineLength > 0) grp.centerlineLengths.add(e.centerlineLength);
    grp.frameCounts.set(e.frameName, (grp.frameCounts.get(e.frameName) || 0) + 1);
  }

  const extrusionGroups = [...extGroupMap.values()]
    .sort((a, b) => a.profile - b.profile || b.cutLength - a.cutLength)
    .map((g, idx) => ({
      tag: `E${idx + 1}`,
      profile: g.profile,
      profileLabel: g.profileLabel,
      cutLength: g.cutLength,
      centerlineLengths: [...g.centerlineLengths].sort((a, b) => b - a),
      qty: g.qty,
      totalMm: g.totalMm,
      axes: [...g.axes].sort(),
      roles: [...g.roles].sort(),
      frames: [...g.frameCounts.entries()].map(([name, qty]) => ({ name, qty })),
    }));

  const tagByExtKey = new Map(
    extrusionGroups.map((g) => [`${g.profile}|${g.cutLength}`, g.tag])
  );

  const extrusionPieces = rawEdges.map((e) => ({
    ...e,
    profileLabel: `${e.profile}${e.profile}`,
    tag: tagByExtKey.get(`${e.profile}|${e.cutLength}`) || 'E?',
  }));

  const cutPlan1D = optimize1DCuts(
    extrusionPieces.map((p) => ({
      tag: p.tag,
      length: p.cutLength,
      profile: p.profile,
      frameName: p.frameName,
      axis: p.axis,
      role: p.role,
      edgeId: p.edgeId,
    })),
    {
      stockLength: opts.stockLength,
      stockLengthsByProfile: opts.stockLengthsByProfile,
      kerf: opts.sawKerf,
      endTrim: opts.endTrim,
    }
  );

  for (const grp of cutPlan1D.groups) {
    for (const ov of grp.oversized) {
      warnings.push(
        `Oversized extrusion ${ov.tag} (${grp.profileLabel} @ ${ov.length} mm): ${ov.reason}.`
      );
    }
  }

  // 2. Collect panels with mount-aware cut dimensions & real material/thickness presets
  const activePanels = [];
  const openSlots = [];
  let panelSeq = 1;

  for (const frame of safeFrames) {
    const topo = frame.topology;
    const overlayLayouts = resolveOverlayLayouts(topo, { clearance: opts.flushGap });

    for (const p of topo.panels || []) {
      const cut = calculatePanelCut(p, {
        topology: topo,
        profile: topo.profile,
        slotDepth: opts.slotEngagement + opts.flushGap,
        clearance: opts.flushGap,
        overlayLayouts,
      });

      // Keep exact 3D overlay layout (including adjacent seam reveal & corner cap extension),
      // while allowing live BOM tolerance overrides for slotEngagement, flushGap, and overlayInset.
      let cutU = cut.cutU;
      let cutV = cut.cutV;
      if (p.mount === 'slot') {
        cutU = round2(cut.clearU + opts.slotEngagement * 2);
        cutV = round2(cut.clearV + opts.slotEngagement * 2);
      } else if (p.mount === 'flush') {
        cutU = round2(Math.max(0, cut.clearU - opts.flushGap * 2));
        cutV = round2(Math.max(0, cut.clearV - opts.flushGap * 2));
      } else if (p.mount === 'overlay' && opts.overlayInset > 0) {
        cutU = round2(Math.max(0, cut.cutU - opts.overlayInset * 2));
        cutV = round2(Math.max(0, cut.cutV - opts.overlayInset * 2));
      }

      const matMeta = getMaterialGroupKey({
        materialId: cut.materialId,
        materialName: cut.materialName,
        category: cut.category,
        thickness: cut.thickness,
      });
      const areaMm2 = round2(Math.max(0, cutU) * Math.max(0, cutV));
      const mountSpec = PANEL_MOUNTS[p.mount] || PANEL_MOUNTS.flush;
      const installStage = p.mount === 'slot' ? 'during-frame' : 'after-frame';
      const hardwareNote =
        p.mount === 'slot'
          ? 'T-slot capture'
          : p.mount === 'overlay'
            ? 'T-nuts + face bolts'
            : 'panel clips / L-brackets';

      const baseRecord = {
        id: p.id,
        label: p.label || p.id,
        frameId: frame.id,
        frameName: frame.name,
        profile: topo.profile,
        kind: p.kind,
        axis: p.axis,
        mount: cut.mount,
        mountLabel: mountSpec.label,
        installStage,
        hardware: hardwareNote,
        claimedRails: cut.claimedRails,
        axes: cut.axes,
        clearU: cut.clearU,
        clearV: cut.clearV,
        clearOpening: `${cut.clearU} x ${cut.clearV} mm`,
        cutU,
        cutV,
        cutSize: `${cutU} x ${cutV} mm`,
        areaMm2,
        areaM2: round2(areaMm2 / 1_000_000),
        materialId: matMeta.materialId,
        material: matMeta.material,
        materialName: cut.materialName,
        category: cut.category,
        colorHex: cut.colorHex,
        thickness: matMeta.thickness,
        groupKey: matMeta.key,
        groupLabel: matMeta.groupLabel,
        isUnassigned: matMeta.isUnassigned,
      };

      if (p.enabled !== false) {
        activePanels.push({
          ...baseRecord,
          tag: `P${panelSeq++}`,
        });
      } else {
        openSlots.push(baseRecord);
      }
    }
  }

  const unassignedPanelCount = activePanels.filter((p) => p.isUnassigned).length;
  if (unassignedPanelCount > 0) {
    warnings.push(
      `${unassignedPanelCount} active panel(s) have Unassigned material/thickness — verify material & thickness before cutting or ordering sheets.`
    );
  }

  const sheetPlan2D = optimize2DSheets(activePanels, {
    defaultSheetWidth: opts.defaultSheetWidth,
    defaultSheetHeight: opts.defaultSheetHeight,
    sheetConfigByGroup: opts.sheetConfigByGroup,
    kerf: opts.sheetKerf,
    margin: opts.sheetMargin,
    allowRotation: opts.allowRotation,
  });

  for (const grp of sheetPlan2D.groups) {
    for (const ov of grp.oversized) {
      warnings.push(
        `Oversized panel ${ov.tag} (${ov.cutU}×${ov.cutV} mm) in "${grp.groupLabel}": ${ov.reason}.`
      );
    }
  }

  // 3. Hardware & Fasteners wired 1-to-1 to validateStructureAndJoints()
  const jointTotals = {
    inner_brace: 0,
    insertion: 0,
    outer_brace: 0,
    outerShapes: { corner: 0, tee: 0, cross: 0 },
    unconnectedNodes: 0,
    collidingNodes: 0,
  };

  const perProfileHw = new Map();
  const getBucket = (profileNum) => {
    const spec = getProfileFastenerSpec(profileNum);
    if (!perProfileHw.has(spec.profile)) {
      perProfileHw.set(spec.profile, {
        spec,
        inner_brace: 0,
        insertion: 0,
        outer_corner: 0,
        outer_tee: 0,
        outer_cross: 0,
        flushPanels: 0,
        overlayPanels: 0,
        slotPanels: 0,
        slotPerimeterMm: 0,
      });
    }
    return perProfileHw.get(spec.profile);
  };

  const frameSummaries = [];

  for (const frame of safeFrames) {
    const topo = frame.topology;
    let validation = frame.validation;
    if (!validation) {
      validation = validateStructureAndJoints(topo);
      const panelCheck = validatePanelsAndBraces(topo, validation, { clearance: opts.flushGap });
      validation = {
        ...validation,
        collidingPanelIds: panelCheck.collidingPanelIds,
        bracePanelCollisions: panelCheck.bracePanelCollisions,
        warnings: [...new Set([...(validation.warnings || []), ...panelCheck.warnings])],
      };
    }
    const bucket = getBucket(topo.profile);

    const c = validation.counts || { inner_brace: 0, insertion: 0, outer_brace: 0 };
    const os = validation.outerShapes || { corner: 0, tee: 0, cross: 0 };

    bucket.inner_brace += c.inner_brace || 0;
    bucket.insertion += c.insertion || 0;
    bucket.outer_corner += os.corner || 0;
    bucket.outer_tee += os.tee || 0;
    bucket.outer_cross += os.cross || 0;

    jointTotals.inner_brace += c.inner_brace || 0;
    jointTotals.insertion += c.insertion || 0;
    jointTotals.outer_brace += c.outer_brace || 0;
    jointTotals.outerShapes.corner += os.corner || 0;
    jointTotals.outerShapes.tee += os.tee || 0;
    jointTotals.outerShapes.cross += os.cross || 0;
    jointTotals.unconnectedNodes += validation.unconnectedJointIds?.size || 0;
    jointTotals.collidingNodes += validation.collidingJointIds?.size || 0;

    for (const w of validation.warnings || []) {
      warnings.push(multiFrame ? `[${frame.name}] ${w}` : w);
    }

    const frameActivePanels = activePanels.filter((p) => p.frameId === frame.id);
    for (const fp of frameActivePanels) {
      if (fp.mount === 'flush') bucket.flushPanels += 1;
      else if (fp.mount === 'overlay') bucket.overlayPanels += 1;
      else if (fp.mount === 'slot') {
        bucket.slotPanels += 1;
        bucket.slotPerimeterMm = round2(bucket.slotPerimeterMm + 2 * (fp.cutU + fp.cutV));
      }
    }

    frameSummaries.push({
      id: frame.id,
      name: frame.name,
      profile: topo.profile,
      profileLabel: `${topo.profile}${topo.profile}`,
      bounds: { ...topo.bounds },
      edgeCount: topo.edges.length,
      activePanelCount: frameActivePanels.length,
      counts: { ...c },
      outerShapes: { ...os },
      warningCount: (validation.warnings || []).length,
    });
  }

  const hardwareItems = [];
  const sortedBuckets = [...perProfileHw.values()].sort(
    (a, b) => a.spec.profile - b.spec.profile
  );

  for (const b of sortedBuckets) {
    const { spec } = b;
    const pLabel = spec.profileLabel;

    // Structural connectors & brackets (exact count from joint validator)
    if (b.inner_brace > 0) {
      hardwareItems.push({
        category: 'Joint Brackets',
        profile: spec.profile,
        profileLabel: pLabel,
        name: `${pLabel} Inner Corner Gusset`,
        spec: `${spec.thread} cast aluminum 90°`,
        exactQty: b.inner_brace,
        orderQty: b.inner_brace,
        spareApplied: false,
        unit: 'pcs',
        note: `1:1 from ${b.inner_brace} inner_brace pair(s)`,
      });
    }
    if (b.insertion > 0) {
      hardwareItems.push({
        category: 'Joint Brackets',
        profile: spec.profile,
        profileLabel: pLabel,
        name: `${pLabel} Hidden Insertion Connector`,
        spec: `Internal L-joint (${spec.setScrew})`,
        exactQty: b.insertion,
        orderQty: b.insertion,
        spareApplied: false,
        unit: 'pcs',
        note: `1:1 from ${b.insertion} insertion pair(s)`,
      });
    }
    if (b.outer_corner > 0) {
      hardwareItems.push({
        category: 'Joint Brackets',
        profile: spec.profile,
        profileLabel: pLabel,
        name: `${pLabel} Outer L-Plate (Corner)`,
        spec: `Flat joining plate (${HARDWARE_DEFAULTS.outerCornerBolts}-hole)`,
        exactQty: b.outer_corner,
        orderQty: b.outer_corner,
        spareApplied: false,
        unit: 'pcs',
        note: `1:1 from outerShapes.corner`,
      });
    }
    if (b.outer_tee > 0) {
      hardwareItems.push({
        category: 'Joint Brackets',
        profile: spec.profile,
        profileLabel: pLabel,
        name: `${pLabel} Outer T-Plate (Tee)`,
        spec: `Flat joining plate (${HARDWARE_DEFAULTS.outerTeeBolts}-hole)`,
        exactQty: b.outer_tee,
        orderQty: b.outer_tee,
        spareApplied: false,
        unit: 'pcs',
        note: `1:1 from outerShapes.tee`,
      });
    }
    if (b.outer_cross > 0) {
      hardwareItems.push({
        category: 'Joint Brackets',
        profile: spec.profile,
        profileLabel: pLabel,
        name: `${pLabel} Outer X-Plate (Cross)`,
        spec: `Flat joining plate (${HARDWARE_DEFAULTS.outerCrossBolts}-hole)`,
        exactQty: b.outer_cross,
        orderQty: b.outer_cross,
        spareApplied: false,
        unit: 'pcs',
        note: `1:1 from outerShapes.cross`,
      });
    }

    // Joint fasteners (bolts, T-nuts, set screws) with configurable spare %
    const jointBolts =
      b.inner_brace * HARDWARE_DEFAULTS.innerBraceBolts +
      b.outer_corner * HARDWARE_DEFAULTS.outerCornerBolts +
      b.outer_tee * HARDWARE_DEFAULTS.outerTeeBolts +
      b.outer_cross * HARDWARE_DEFAULTS.outerCrossBolts;

    const jointTNuts =
      b.inner_brace * HARDWARE_DEFAULTS.innerBraceTNuts +
      b.outer_corner * HARDWARE_DEFAULTS.outerCornerTNuts +
      b.outer_tee * HARDWARE_DEFAULTS.outerTeeTNuts +
      b.outer_cross * HARDWARE_DEFAULTS.outerCrossTNuts;

    const setScrews = b.insertion * HARDWARE_DEFAULTS.insertionSetScrews;

    const flushClips = b.flushPanels * HARDWARE_DEFAULTS.flushClipsPerPanel;
    const overlayBolts = b.overlayPanels * HARDWARE_DEFAULTS.overlayBoltsPerPanel;
    const panelFastenerBolts = flushClips + overlayBolts;
    const totalTNuts = jointTNuts + panelFastenerBolts;

    if (jointBolts > 0) {
      const parts = [];
      if (b.inner_brace) parts.push(`${b.inner_brace}×${HARDWARE_DEFAULTS.innerBraceBolts} inner`);
      if (b.outer_corner) parts.push(`${b.outer_corner}×${HARDWARE_DEFAULTS.outerCornerBolts} L`);
      if (b.outer_tee) parts.push(`${b.outer_tee}×${HARDWARE_DEFAULTS.outerTeeBolts} T`);
      if (b.outer_cross) parts.push(`${b.outer_cross}×${HARDWARE_DEFAULTS.outerCrossBolts} X`);
      hardwareItems.push({
        category: 'Fasteners',
        profile: spec.profile,
        profileLabel: pLabel,
        name: `Socket Head Cap Screw (${spec.shcs})`,
        spec: `${spec.thread} joint bolts`,
        exactQty: jointBolts,
        orderQty: applySpare(jointBolts, opts.sparePct),
        spareApplied: true,
        unit: 'pcs',
        note: parts.join(' + '),
      });
    }

    if (setScrews > 0) {
      hardwareItems.push({
        category: 'Fasteners',
        profile: spec.profile,
        profileLabel: pLabel,
        name: `Grub / Set Screw (${spec.setScrew})`,
        spec: `${spec.thread} for hidden insertions`,
        exactQty: setScrews,
        orderQty: applySpare(setScrews, opts.sparePct),
        spareApplied: true,
        unit: 'pcs',
        note: `${b.insertion} insertion × ${HARDWARE_DEFAULTS.insertionSetScrews}`,
      });
    }

    if (totalTNuts > 0) {
      const parts = [];
      if (jointTNuts) parts.push(`${jointTNuts} joints`);
      if (flushClips) parts.push(`${flushClips} flush`);
      if (overlayBolts) parts.push(`${overlayBolts} overlay`);
      hardwareItems.push({
        category: 'Fasteners',
        profile: spec.profile,
        profileLabel: pLabel,
        name: `Sliding / Drop-In T-Nut (${spec.tNut})`,
        spec: `${pLabel} T-slot nut`,
        exactQty: totalTNuts,
        orderQty: applySpare(totalTNuts, opts.sparePct),
        spareApplied: true,
        unit: 'pcs',
        note: parts.join(' + '),
      });
    }

    // Panel mounting hardware
    if (flushClips > 0) {
      hardwareItems.push({
        category: 'Panel Hardware',
        profile: spec.profile,
        profileLabel: pLabel,
        name: `${pLabel} Flush Panel Clip / L-Bracket`,
        spec: `After-frame flush mount`,
        exactQty: flushClips,
        orderQty: applySpare(flushClips, opts.sparePct),
        spareApplied: true,
        unit: 'pcs',
        note: `${b.flushPanels} flush panel(s) × ${HARDWARE_DEFAULTS.flushClipsPerPanel}`,
      });
    }

    if (panelFastenerBolts > 0) {
      const parts = [];
      if (flushClips) parts.push(`${b.flushPanels} flush × ${HARDWARE_DEFAULTS.flushClipsPerPanel}`);
      if (overlayBolts) parts.push(`${b.overlayPanels} overlay × ${HARDWARE_DEFAULTS.overlayBoltsPerPanel}`);
      hardwareItems.push({
        category: 'Panel Hardware',
        profile: spec.profile,
        profileLabel: pLabel,
        name: `Panel Mounting Bolt (${spec.panelBolt})`,
        spec: `${spec.thread} panel mount bolts`,
        exactQty: panelFastenerBolts,
        orderQty: applySpare(panelFastenerBolts, opts.sparePct),
        spareApplied: true,
        unit: 'pcs',
        note: parts.join(' + '),
      });
    }

    if (b.slotPanels > 0 && b.slotPerimeterMm > 0) {
      const meters = round2(b.slotPerimeterMm / 1000);
      const orderMeters = round2(meters * (1 + Math.max(0, opts.sparePct) / 100));
      hardwareItems.push({
        category: 'Panel Hardware',
        profile: spec.profile,
        profileLabel: pLabel,
        name: `${pLabel} T-Slot Panel Gasket / Seal Strip`,
        spec: `Optional anti-rattle rubber strip`,
        exactQty: meters,
        orderQty: orderMeters,
        spareApplied: true,
        unit: 'm',
        note: `${b.slotPanels} slot panel(s) perimeter (${Math.round(b.slotPerimeterMm)} mm)`,
      });
    }
  }

  const totalExtrusionMm = round2(
    extrusionPieces.reduce((sum, p) => sum + p.cutLength, 0)
  );
  const totalPanelAreaM2 = round2(
    activePanels.reduce((sum, p) => sum + p.areaMm2, 0) / 1_000_000
  );

  return {
    generatedAt: new Date().toISOString(),
    scope: opts.scope,
    options: opts,
    frames: frameSummaries,
    warnings: [...new Set(warnings)],
    summary: {
      frameCount: safeFrames.length,
      extrusionPieceCount: extrusionPieces.length,
      uniqueExtrusionSpecs: extrusionGroups.length,
      totalExtrusionMeters: round2(totalExtrusionMm / 1000),
      stockBarCount: cutPlan1D.totalBars,
      stockYieldPct: cutPlan1D.yieldPct,
      stockWastePct: cutPlan1D.wastePct,
      activePanelCount: activePanels.length,
      openSlotCount: openSlots.length,
      unassignedPanelCount,
      totalPanelAreaM2,
      sheetCount: sheetPlan2D.totalSheets,
      jointTotals,
    },
    extrusions: {
      groups: extrusionGroups,
      pieces: extrusionPieces,
      cutPlan: cutPlan1D,
    },
    panels: {
      active: activePanels,
      openSlots,
      sheetPlan: sheetPlan2D,
    },
    hardware: {
      sparePct: opts.sparePct,
      jointTotals,
      items: hardwareItems,
    },
  };
}

/**
 * Export full multi-section UTF-8 CSV for spreadsheets & workshop tracking.
 */
export function exportBOMCsv(bom) {
  const lines = [];
  const frameNames = bom.frames.map((f) => f.name).join(' + ');

  lines.push(csvRow(['PietMondrian Workshop BOM & Cut List']));
  lines.push(csvRow(['Scope', bom.scope === 'all' ? 'All Frames' : 'Active Frame', 'Frames', frameNames]));
  lines.push(
    csvRow([
      'Tolerances (mm)',
      `Stock=${bom.options.stockLength}`,
      `SawKerf=${bom.options.sawKerf}`,
      `EndTrim=${bom.options.endTrim}`,
      `SlotEng=${bom.options.slotEngagement}`,
      `FlushGap=${bom.options.flushGap}`,
      `OverlayInset=${bom.options.overlayInset}`,
      `FastenerSpare=${bom.options.sparePct}%`,
    ])
  );
  lines.push('');

  // Section 1: Extrusion Cut List
  lines.push(csvRow(['=== 1. EXTRUSION CUT LIST ===']));
  lines.push(
    csvRow([
      'Tag',
      'Profile',
      'Cut Length (mm)',
      'Centerline Span (mm)',
      'Qty',
      'Total Length (mm)',
      'Axes',
      'Roles',
      'Frames',
    ])
  );
  for (const g of bom.extrusions.groups) {
    lines.push(
      csvRow([
        g.tag,
        g.profileLabel,
        g.cutLength,
        g.centerlineLengths.join(' / '),
        g.qty,
        g.totalMm,
        g.axes.join('/'),
        g.roles.join('/'),
        g.frames.map((f) => `${f.name}:${f.qty}`).join('; '),
      ])
    );
  }
  lines.push('');

  // Section 2: 1D Stock Bar Plan
  lines.push(csvRow(['=== 2. 1D STOCK BAR PLAN ===']));
  lines.push(
    csvRow([
      'Profile',
      'Bar #',
      'Stock (mm)',
      'End Trim (mm)',
      'Kerf (mm)',
      'Cuts',
      'Cut Total (mm)',
      'Offcut (mm)',
      'Yield (%)',
    ])
  );
  for (const grp of bom.extrusions.cutPlan.groups) {
    for (const bar of grp.bars) {
      lines.push(
        csvRow([
          grp.profileLabel,
          bar.barIndex,
          bar.stockLength,
          bar.endTrim,
          bar.kerf,
          bar.cuts.map((c) => `${c.tag}:${c.length}`).join(' + '),
          bar.cutTotal,
          bar.offcut,
          bar.yieldPct,
        ])
      );
    }
    for (const ov of grp.oversized) {
      lines.push(csvRow([grp.profileLabel, 'OVERSIZED', ov.stockLength, '', '', `${ov.tag}:${ov.length}`, '', '', ov.reason]));
    }
  }
  lines.push('');

  // Section 3: Panel Cut List
  lines.push(csvRow(['=== 3. PANEL CUT LIST ===']));
  lines.push(
    csvRow([
      'Tag',
      'Panel Label',
      'Frame',
      'Kind',
      'Mount',
      'Material',
      'Thickness (mm)',
      'Clear U (mm)',
      'Clear V (mm)',
      'Cut U (mm)',
      'Cut V (mm)',
      'Area (m2)',
      'Install Stage',
    ])
  );
  for (const p of bom.panels.active) {
    lines.push(
      csvRow([
        p.tag,
        `Panel ${p.label}`,
        p.frameName,
        p.kind,
        p.mount,
        p.material,
        p.thickness ?? 'Unassigned',
        p.clearU,
        p.clearV,
        p.cutU,
        p.cutV,
        p.areaM2,
        p.installStage,
      ])
    );
  }
  lines.push('');

  // Section 4: 2D Sheet Nesting Summary
  lines.push(csvRow(['=== 4. 2D SHEET NESTING SUMMARY ===']));
  lines.push(
    csvRow([
      'Material Group',
      'Sheet Size (mm)',
      'Sheets Needed',
      'Panels Nested',
      'Oversized',
      'Yield (%)',
      'Waste (%)',
    ])
  );
  for (const grp of bom.panels.sheetPlan.groups) {
    lines.push(
      csvRow([
        grp.groupLabel,
        `${grp.sheetWidth}x${grp.sheetHeight}`,
        grp.sheetCount,
        grp.panelCount,
        grp.oversized.length,
        grp.yieldPct,
        grp.wastePct,
      ])
    );
  }
  lines.push('');

  // Section 5: Hardware & Fasteners
  lines.push(csvRow(['=== 5. HARDWARE & FASTENERS ===']));
  lines.push(
    csvRow([
      'Category',
      'Profile',
      'Item',
      'Specification',
      'Exact Qty',
      `Order Qty (+${bom.hardware.sparePct}% spare on fasteners)`,
      'Unit',
      'Notes',
    ])
  );
  for (const h of bom.hardware.items) {
    lines.push(
      csvRow([
        h.category,
        h.profileLabel,
        h.name,
        h.spec,
        h.exactQty,
        h.orderQty,
        h.unit,
        h.note,
      ])
    );
  }

  return lines.join('\r\n');
}

/**
 * Export clean plain-text supplier & workshop order summary.
 */
export function exportSupplierText(bom) {
  const hr = '------------------------------------------------------------';
  const out = [];
  const frameList = bom.frames
    .map(
      (f) =>
        `${f.name} (${round1(f.bounds.width)}W × ${round1(f.bounds.depth)}D × ${round1(f.bounds.height)}H mm, ${f.profileLabel})`
    )
    .join('\n  - ');

  out.push('PIETMONDRIAN — WORKSHOP BOM & SUPPLIER ORDER');
  out.push(hr);
  out.push(`Scope: ${bom.scope === 'all' ? 'All Frames' : 'Active Frame'} (${bom.frames.length})`);
  out.push(`  - ${frameList}`);
  out.push(
    `Cut Settings: Stock ${bom.options.stockLength} mm | Saw kerf ${bom.options.sawKerf} mm | End trim ${bom.options.endTrim} mm`
  );
  out.push(
    `Panel Clearances: Slot +${bom.options.slotEngagement} mm/side | Flush -${bom.options.flushGap} mm/side | Overlay full-frame -${bom.options.overlayInset} mm inset`
  );

  if (bom.warnings.length > 0) {
    out.push('');
    out.push('WARNINGS:');
    for (const w of bom.warnings) out.push(`  ! ${w}`);
  }

  out.push('');
  out.push('1. ALUMINUM EXTRUSION STOCK TO ORDER');
  out.push(hr);
  if (bom.extrusions.cutPlan.groups.length === 0) {
    out.push('  (None)');
  } else {
    for (const grp of bom.extrusions.cutPlan.groups) {
      out.push(
        `  • ${grp.barCount} × ${grp.profileLabel} @ ${grp.stockLength} mm stock  (${grp.pieceCount} cuts, yield ${grp.yieldPct}%, waste ${grp.wastePct}%)`
      );
      if (grp.oversized.length > 0) {
        out.push(`    ! ${grp.oversized.length} oversized cut(s) exceed ${grp.usableLength} mm usable length`);
      }
    }
  }

  out.push('');
  out.push('   Cut List (Physical Cut Lengths):');
  for (const g of bom.extrusions.groups) {
    out.push(
      `   ${g.tag.padEnd(4)} ${String(g.qty).padStart(2)}x  ${g.profileLabel} @ ${String(g.cutLength).padStart(6)} mm  [${g.axes.join('/')} · ${g.roles.join(', ')}]`
    );
  }

  out.push('');
  out.push('2. SHEET MATERIAL & PANEL CUTS');
  out.push(hr);
  if (bom.panels.active.length === 0) {
    out.push('  (No active panels)');
  } else {
    for (const grp of bom.panels.sheetPlan.groups) {
      const flag = grp.isUnassigned ? ' [UNASSIGNED — CONFIRM SPEC]' : '';
      out.push(
        `  • ${grp.sheetCount} sheet(s) — ${grp.groupLabel}${flag} @ ${grp.sheetWidth}×${grp.sheetHeight} mm  (${grp.panelCount} panels, yield ${grp.yieldPct}%)`
      );
      if (grp.oversized.length > 0) {
        out.push(`    ! ${grp.oversized.length} panel(s) exceed sheet size`);
      }
    }
    out.push('');
    out.push('   Panel Cut Dimensions:');
    for (const p of bom.panels.active) {
      const matTag = p.isUnassigned ? 'UNASSIGNED' : `${p.material} ${p.thickness}mm`;
      out.push(
        `   ${p.tag.padEnd(4)} Panel ${String(p.label).padEnd(4)} ${p.cutU}×${p.cutV} mm  (${p.mount}, ${matTag})  [${p.frameName}]`
      );
    }
  }

  out.push('');
  out.push(`3. HARDWARE & FASTENERS (Fasteners include +${bom.hardware.sparePct}% spare)`);
  out.push(hr);
  if (bom.hardware.items.length === 0) {
    out.push('  (None)');
  } else {
    for (const h of bom.hardware.items) {
      const spareNote = h.spareApplied ? ` (exact ${h.exactQty})` : '';
      out.push(
        `  • ${String(h.orderQty).padStart(4)} ${h.unit.padEnd(3)} ${h.name} — ${h.spec}${spareNote}  [${h.note}]`
      );
    }
  }

  out.push(hr);
  return out.join('\n');
}
