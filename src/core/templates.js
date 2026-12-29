// src/core/templates.js
// Workshop-ready starter furniture templates built exclusively through core topology operations
// so every template supports full CAD editing, joint/physics validation, Studio Render, and BOM export.

import {
  createBoxTopology,
  splitCell,
  deleteRail,
  addOpeningPanel,
  setPanelMaterial,
  setPanelFlushMethod,
  getMergeableOverlayPanels,
  mergeOverlayPanels,
} from './topology.js';

const EPS = 0.05;
const round2 = (n) => Math.round(n * 100) / 100;

function cellFaceOpening(cell, face) {
  const b = cell.bounds;
  if (face === 'top') return { axis: 'y', coord: b.y1, bounds: { ...b, y0: b.y1, y1: b.y1 } };
  if (face === 'bottom') return { axis: 'y', coord: b.y0, bounds: { ...b, y0: b.y0, y1: b.y0 } };
  if (face === 'left') return { axis: 'x', coord: b.x0, bounds: { ...b, x0: b.x0, x1: b.x0 } };
  if (face === 'right') return { axis: 'x', coord: b.x1, bounds: { ...b, x0: b.x1, x1: b.x1 } };
  if (face === 'back') return { axis: 'z', coord: b.z0, bounds: { ...b, z0: b.z0, z1: b.z0 } };
  if (face === 'front') return { axis: 'z', coord: b.z1, bounds: { ...b, z0: b.z1, z1: b.z1 } };
  throw new Error(`Unknown cell face '${face}'.`);
}

function addCellSheet(
  topo,
  cellId,
  face,
  { mount = 'flush', materialId = 'ply_birch_12', thickness = null, colorHex = undefined, flushMethod = 'insertion_holed' } = {}
) {
  const cell = topo.cells.find((c) => c.id === cellId);
  if (!cell) throw new Error(`Template cell '${cellId}' not found.`);
  const opening = cellFaceOpening(cell, face);
  const { panelId } = addOpeningPanel(topo, opening, {
    mount,
    materialId,
    thickness,
    flushMethod: mount === 'flush' ? flushMethod : null,
  });
  if (colorHex !== undefined) {
    setPanelMaterial(topo, panelId, { colorHex });
  }
  return panelId;
}

function mergeCoplanarOverlaysOnPlane(topo, axis, coord) {
  let mergedAny = true;
  let guard = 0;
  while (mergedAny && guard < 24) {
    mergedAny = false;
    guard += 1;
    const candidates = topo.panels.filter(
      (p) => p.enabled !== false && p.mount === 'overlay' && p.axis === axis && Math.abs(p.coord - coord) < EPS
    );
    for (const p of candidates) {
      const neighbors = getMergeableOverlayPanels(topo, p.id);
      if (neighbors.length > 0) {
        mergeOverlayPanels(topo, p.id, neighbors[0].panelId);
        mergedAny = true;
        break;
      }
    }
  }
}

function deleteRailsMatching(topo, predicate) {
  const nodeMap = new Map(topo.nodes.map((n) => [n.id, n]));
  const specs = [];
  for (const edge of topo.edges) {
    const a = nodeMap.get(edge.from);
    const b = nodeMap.get(edge.to);
    if (!a || !b) continue;
    if (!predicate(edge, a, b)) continue;
    const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== edge.axis);
    specs.push({
      axis: edge.axis,
      u: round2(a[uAx]),
      v: round2(a[vAx]),
      lo: round2(Math.min(a[edge.axis], b[edge.axis])),
      hi: round2(Math.max(a[edge.axis], b[edge.axis])),
    });
  }
  for (const spec of specs) {
    deleteRail(topo, spec);
  }
}

// ---------------------------------------------------------------------------
// Individual Furniture Builders
// ---------------------------------------------------------------------------

function buildWorkshopStool() {
  // 360 x 360 x 460 mm, 3030 profile: 4 open legs, footrest ring at y=145, 18mm Birch Plywood seat
  const topo = createBoxTopology({ width: 360, depth: 360, height: 460, profile: 30 });
  const hp = 15; // y spans 15..445 (430 mm)
  splitCell(topo, 'c0', 'y', (145 - hp) / 430, { mount: 'none' });

  // Solid 18mm Birch Plywood overlay seat top
  addCellSheet(topo, 'c0_T', 'top', { mount: 'overlay', materialId: 'ply_birch_18' });

  // Remove the 4 floor-level horizontal rails so it stands cleanly on 4 legs
  deleteRailsMatching(topo, (edge, a, b) => edge.axis !== 'y' && Math.abs(a.y - hp) < EPS && Math.abs(b.y - hp) < EPS);
  return topo;
}

function buildStorageBench() {
  // 1100 x 380 x 460 mm, 3030 profile: 6-leg 2-bay bench, merged 18mm Walnut seat, lower shoe/gear shelves
  const topo = createBoxTopology({ width: 1100, depth: 380, height: 460, profile: 30 });
  const hp = 15; // y spans 15..445 (430 mm)
  splitCell(topo, 'c0', 'x', 0.5, { mount: 'none' });

  const shelfRatio = (145 - hp) / 430;
  const leftSplit = splitCell(topo, 'c0_L', 'y', shelfRatio, { mount: 'flush', flushMethod: 'arm_screwed' });
  const rightSplit = splitCell(topo, 'c0_R', 'y', shelfRatio, { mount: 'flush', flushMethod: 'arm_screwed' });
  setPanelMaterial(topo, leftSplit.panel.id, { materialId: 'ply_birch_12' });
  setPanelMaterial(topo, rightSplit.panel.id, { materialId: 'ply_birch_12' });

  // Seamless full-length 18mm Walnut bench seat top
  addCellSheet(topo, 'c0_L_T', 'top', { mount: 'overlay', materialId: 'walnut_18' });
  addCellSheet(topo, 'c0_R_T', 'top', { mount: 'overlay', materialId: 'walnut_18' });
  mergeCoplanarOverlaysOnPlane(topo, 'y', 460 - hp);

  // Remove all floor-level horizontal rails at y=15 so all 6 legs stand cleanly on the floor
  deleteRailsMatching(topo, (edge, a, b) => edge.axis !== 'y' && Math.abs(a.y - hp) < EPS && Math.abs(b.y - hp) < EPS);
  return topo;
}

function buildWorkingPcDesk() {
  // 1400 x 700 x 750 mm, 3030 profile:
  // - Seamless 1400x700 18mm Walnut desktop
  // - Wide 960mm open ergonomic kneehole on left (no front shin bar, rear footrest/cable stretcher preserved)
  // - Right 420mm PC Tower & Drawer bay with raised tower shelf (y=115) and upper accessory cubby (y=565)
  const topo = createBoxTopology({ width: 1400, depth: 700, height: 750, profile: 30 });
  const hp = 15; // x: 15..1385 (1370), z: 15..685 (670), y: 15..735 (720)
  const dividerX = 980;

  splitCell(topo, 'c0', 'x', (dividerX - hp) / 1370, { mount: 'none' });

  // Left kneehole & Right PC Tower bay share a clean aligned lower rail plane at y=135
  const kneeBarY = 135;
  splitCell(topo, 'c0_L', 'y', (kneeBarY - hp) / 720, { mount: 'none' });

  // Right PC Tower bay: raised lower deck at y=135 + upper cubby shelf at y=565
  const pcFloorY = 135;
  const pcCubbyY = 565;
  const pcBot = splitCell(topo, 'c0_R', 'y', (pcFloorY - hp) / 720, {
    mount: 'flush',
    flushMethod: 'arm_screwed',
  });
  setPanelMaterial(topo, pcBot.panel.id, { materialId: 'walnut_12' });

  const pcTop = splitCell(topo, 'c0_R_T', 'y', (pcCubbyY - pcFloorY) / (735 - pcFloorY), {
    mount: 'flush',
    flushMethod: 'arm_screwed',
  });
  setPanelMaterial(topo, pcTop.panel.id, { materialId: 'walnut_12' });

  // Smoke-tinted Frosted Acrylic side panels on the PC tower bay
  addCellSheet(topo, 'c0_R_T_B', 'right', {
    mount: 'flush',
    materialId: 'acrylic_frosted_5',
    colorHex: '#64748B',
    flushMethod: 'insertion_holed',
  });
  addCellSheet(topo, 'c0_R_T_B', 'left', {
    mount: 'flush',
    materialId: 'acrylic_frosted_5',
    colorHex: '#64748B',
    flushMethod: 'insertion_holed',
  });

  // Full 1400 x 700 x 18mm Walnut desktop plank across both bays
  addCellSheet(topo, 'c0_L_T', 'top', { mount: 'overlay', materialId: 'walnut_18' });
  addCellSheet(topo, 'c0_R_T_T', 'top', { mount: 'overlay', materialId: 'walnut_18' });
  mergeCoplanarOverlaysOnPlane(topo, 'y', 750 - hp);

  // Open up floor-level rails (all 6 vertical legs stand cleanly on floor) AND front kneehole shin bar
  deleteRailsMatching(topo, (edge, a, b) => {
    // 1. All floor-level horizontal perimeter rails at y = 15
    if (edge.axis !== 'y' && Math.abs(a.y - hp) < EPS && Math.abs(b.y - hp) < EPS) {
      return true;
    }
    // 2. Front kneehole crossbar at y = 185, z = 685 on the left bay
    if (
      edge.axis === 'x' &&
      Math.abs(a.y - kneeBarY) < EPS &&
      Math.abs(a.z - (700 - hp)) < EPS &&
      Math.max(a.x, b.x) <= dividerX + EPS
    ) {
      return true;
    }
    return false;
  });

  return topo;
}

function buildCompactCabinetSmall() {
  // Small Cabinet (S): 480 x 400 x 640 mm, 2020 profile — bedside / under-desk 2-tier cabinet on 60mm legs
  const topo = createBoxTopology({ width: 480, depth: 400, height: 640, profile: 20 });
  const hp = 10; // y: 10..630 (620)
  const baseY = 70;

  // Raised base floor at y=70
  const baseSplit = splitCell(topo, 'c0', 'y', (baseY - hp) / 620, {
    mount: 'flush',
    flushMethod: 'insertion_holed',
  });
  setPanelMaterial(topo, baseSplit.panel.id, { materialId: 'ply_birch_12' });

  // Middle shelf
  const midSplit = splitCell(topo, 'c0_T', 'y', 0.5, {
    mount: 'flush',
    flushMethod: 'arm_screwless',
  });
  setPanelMaterial(topo, midSplit.panel.id, { materialId: 'ply_birch_12' });

  // Top 12mm Birch Plywood cap
  addCellSheet(topo, 'c0_T_T', 'top', { mount: 'overlay', materialId: 'ply_birch_12' });

  // Frosted acrylic sides & back on both tiers
  for (const cid of ['c0_T_B', 'c0_T_T']) {
    for (const face of ['left', 'right', 'back']) {
      addCellSheet(topo, cid, face, {
        mount: 'flush',
        materialId: 'acrylic_frosted_5',
        flushMethod: 'insertion_holed',
      });
    }
  }

  // Stand on 4 crisp 60mm legs
  deleteRailsMatching(topo, (edge, a, b) => edge.axis !== 'y' && Math.abs(a.y - hp) < EPS && Math.abs(b.y - hp) < EPS);
  return topo;
}

function buildSideboardCabinetMedium() {
  // Medium Cabinet (M): 960 x 420 x 820 mm, 2020 profile — 2-column asymmetric De Stijl sideboard
  const topo = createBoxTopology({ width: 960, depth: 420, height: 820, profile: 20 });
  const hp = 10; // x: 10..950 (940), y: 10..810 (800)

  const colSplit = splitCell(topo, 'c0', 'x', 380 / 940, {
    mount: 'flush',
    flushMethod: 'insertion_holed',
  });
  setPanelMaterial(topo, colSplit.panel.id, { materialId: 'ply_birch_12' });

  const leftShelf = splitCell(topo, 'c0_L', 'y', 340 / 800, {
    mount: 'flush',
    flushMethod: 'arm_screwed',
  });
  setPanelMaterial(topo, leftShelf.panel.id, { materialId: 'ply_birch_12' });

  const rightShelf = splitCell(topo, 'c0_R', 'y', 460 / 800, {
    mount: 'flush',
    flushMethod: 'arm_screwed',
  });
  setPanelMaterial(topo, rightShelf.panel.id, { materialId: 'ply_birch_12' });

  // Seamless 960x420 Birch Plywood top + bottom base floors
  addCellSheet(topo, 'c0_L_T', 'top', { mount: 'overlay', materialId: 'ply_birch_12' });
  addCellSheet(topo, 'c0_R_T', 'top', { mount: 'overlay', materialId: 'ply_birch_12' });
  mergeCoplanarOverlaysOnPlane(topo, 'y', 820 - hp);

  addCellSheet(topo, 'c0_L_B', 'bottom', { mount: 'flush', materialId: 'ply_birch_12', flushMethod: 'insertion_holed' });
  addCellSheet(topo, 'c0_R_B', 'bottom', { mount: 'flush', materialId: 'ply_birch_12', flushMethod: 'insertion_holed' });

  // Back & outer side panels + De Stijl accent fronts
  for (const cid of ['c0_L_B', 'c0_L_T', 'c0_R_B', 'c0_R_T']) {
    addCellSheet(topo, cid, 'back', { mount: 'flush', materialId: 'acrylic_white_5', flushMethod: 'insertion_holed' });
  }
  addCellSheet(topo, 'c0_L_B', 'left', { mount: 'flush', materialId: 'acrylic_white_5', flushMethod: 'insertion_holed' });
  addCellSheet(topo, 'c0_L_T', 'left', { mount: 'flush', materialId: 'acrylic_frosted_5', flushMethod: 'insertion_holed' });
  addCellSheet(topo, 'c0_R_B', 'right', { mount: 'flush', materialId: 'acrylic_white_5', flushMethod: 'insertion_holed' });
  addCellSheet(topo, 'c0_R_T', 'right', {
    mount: 'flush',
    materialId: 'acrylic_clear_5',
    colorHex: '#1D56C6',
    flushMethod: 'insertion_holed',
  });
  // Lower-left Mondrian Red front door panel & lower-right Mondrian Yellow accent panel
  addCellSheet(topo, 'c0_L_B', 'front', {
    mount: 'flush',
    materialId: 'acrylic_clear_5',
    colorHex: '#D93829',
    flushMethod: 'insertion_holed',
  });
  addCellSheet(topo, 'c0_R_B', 'front', {
    mount: 'flush',
    materialId: 'acrylic_frosted_5',
    flushMethod: 'insertion_holed',
  });

  return topo;
}

function buildTallCabinetLarge() {
  // Large Tall Cabinet (L): 900 x 450 x 1750 mm, 3030 profile — 2-col x 4-tier heavy-duty cabinet & display shelving
  const topo = createBoxTopology({ width: 900, depth: 450, height: 1750, profile: 30 });
  const hp = 15; // y: 15..1735 (1720)

  const colSplit = splitCell(topo, 'c0', 'x', 0.5, {
    mount: 'flush',
    flushMethod: 'insertion_holed',
  });
  setPanelMaterial(topo, colSplit.panel.id, { materialId: 'ply_birch_12' });

  for (const side of ['L', 'R']) {
    // Tier 1 (lower enclosed cabinet: y=15..535) vs upper shelving (535..1735)
    const s1 = splitCell(topo, `c0_${side}`, 'y', (535 - hp) / 1720, {
      mount: 'flush',
      flushMethod: 'arm_screwed',
    });
    setPanelMaterial(topo, s1.panel.id, { materialId: 'ply_birch_12' });

    // Tier 2 (y=535..935) vs upper (935..1735)
    const s2 = splitCell(topo, `c0_${side}_T`, 'y', (935 - 535) / (1735 - 535), {
      mount: 'flush',
      flushMethod: 'arm_screwed',
    });
    setPanelMaterial(topo, s2.panel.id, { materialId: 'ply_birch_12' });

    // Tier 3 (y=935..1335) vs Tier 4 (1335..1735)
    const s3 = splitCell(topo, `c0_${side}_T_T`, 'y', (1335 - 935) / (1735 - 935), {
      mount: 'flush',
      flushMethod: 'arm_screwed',
    });
    setPanelMaterial(topo, s3.panel.id, { materialId: 'ply_birch_12' });

    // Base floor + enclosed lower cabinet panels
    const botCell = `c0_${side}_B`;
    addCellSheet(topo, botCell, 'bottom', { mount: 'flush', materialId: 'ply_birch_12', flushMethod: 'insertion_holed' });
    addCellSheet(topo, botCell, 'front', { mount: 'flush', materialId: 'acrylic_white_5', flushMethod: 'insertion_holed' });
    addCellSheet(topo, botCell, 'back', { mount: 'flush', materialId: 'acrylic_white_5', flushMethod: 'insertion_holed' });
    addCellSheet(topo, botCell, side === 'L' ? 'left' : 'right', {
      mount: 'flush',
      materialId: 'acrylic_white_5',
      flushMethod: 'insertion_holed',
    });
  }

  // Merged 18mm Birch Plywood top cap
  addCellSheet(topo, 'c0_L_T_T_T', 'top', { mount: 'overlay', materialId: 'ply_birch_18' });
  addCellSheet(topo, 'c0_R_T_T_T', 'top', { mount: 'overlay', materialId: 'ply_birch_18' });
  mergeCoplanarOverlaysOnPlane(topo, 'y', 1750 - hp);

  return topo;
}

function buildMondrianStarter() {
  // Classic 600 x 400 x 800 mm 2020 asymmetric 4-cell starter (clash-free)
  const topo = createBoxTopology({ width: 600, depth: 400, height: 800, profile: 20 });
  const s1 = splitCell(topo, 'c0', 'x', 240 / 580, { mount: 'flush', flushMethod: 'insertion_holed' });
  setPanelMaterial(topo, s1.panel.id, { materialId: 'acrylic_frosted_5' });

  const s2 = splitCell(topo, 'c0_R', 'y', 500 / 780, { mount: 'flush', flushMethod: 'arm_screwed' });
  setPanelMaterial(topo, s2.panel.id, { materialId: 'ply_birch_12' });

  const s3 = splitCell(topo, 'c0_L', 'y', 280 / 780, { mount: 'flush', flushMethod: 'arm_screwed' });
  setPanelMaterial(topo, s3.panel.id, { materialId: 'acrylic_clear_5', colorHex: '#F2C94C' });

  addCellSheet(topo, 'c0_L_B', 'front', {
    mount: 'flush',
    materialId: 'acrylic_clear_5',
    colorHex: '#D93829',
    flushMethod: 'insertion_holed',
  });
  addCellSheet(topo, 'c0_R_T', 'back', {
    mount: 'flush',
    materialId: 'acrylic_clear_5',
    colorHex: '#1D56C6',
    flushMethod: 'insertion_holed',
  });

  // Ensure vertical divider parts converted after sub-splits also use insertion_holed
  for (const p of topo.panels) {
    if (p.enabled !== false && p.mount === 'flush' && (!p.flushMethod || p.flushMethod === 'insertion_holed')) {
      setPanelFlushMethod(topo, p.id, 'insertion_holed');
    }
  }
  return topo;
}

function buildEmptyBox() {
  return createBoxTopology({ width: 600, depth: 400, height: 800, profile: 20 });
}

// ---------------------------------------------------------------------------
// Exported Catalog
// ---------------------------------------------------------------------------

export const FURNITURE_TEMPLATES = [
  {
    id: 'desk_pc',
    name: 'Working PC Desk',
    shortName: 'PC Desk',
    category: 'Desk',
    dims: '1400 × 700 × 750',
    profile: 30,
    accent: 'blue',
    summary: 'Walnut desktop, open chair kneehole & right PC tower bay',
    build: buildWorkingPcDesk,
  },
  {
    id: 'bench_entry',
    name: 'Storage Bench',
    shortName: 'Bench',
    category: 'Seating',
    dims: '1100 × 380 × 460',
    profile: 30,
    accent: 'yellow',
    summary: '6-leg Walnut bench with raised lower Birch shoe/gear shelf',
    build: buildStorageBench,
  },
  {
    id: 'stool_workshop',
    name: 'Workshop Stool',
    shortName: 'Stool',
    category: 'Seating',
    dims: '360 × 360 × 460',
    profile: 30,
    accent: 'yellow',
    summary: '4-leg compact stool with footrest ring & 18 mm Birch seat',
    build: buildWorkshopStool,
  },
  {
    id: 'cabinet_sm',
    name: 'Compact Cabinet (S)',
    shortName: 'Cabinet · S',
    category: 'Cabinet',
    dims: '480 × 400 × 640',
    profile: 20,
    accent: 'red',
    summary: 'Under-desk / bedside 2-tier frosted acrylic & Birch cabinet',
    build: buildCompactCabinetSmall,
  },
  {
    id: 'cabinet_md',
    name: 'Sideboard Cabinet (M)',
    shortName: 'Cabinet · M',
    category: 'Cabinet',
    dims: '960 × 420 × 820',
    profile: 20,
    accent: 'red',
    summary: 'Asymmetric 2-column De Stijl credenza with primary accents',
    build: buildSideboardCabinetMedium,
  },
  {
    id: 'cabinet_lg',
    name: 'Tall Cabinet (L)',
    shortName: 'Cabinet · L',
    category: 'Cabinet',
    dims: '900 × 450 × 1750',
    profile: 30,
    accent: 'red',
    summary: '4-tier heavy-duty tall shelving unit with enclosed lower bays',
    build: buildTallCabinetLarge,
  },
  {
    id: 'mondrian_studio',
    name: 'Mondrian Partition',
    shortName: 'Mondrian',
    category: 'Starter',
    dims: '600 × 400 × 800',
    profile: 20,
    accent: 'ink',
    summary: '4-cell asymmetric De Stijl frame with tinted acrylic sheets',
    build: buildMondrianStarter,
  },
  {
    id: 'blank_box',
    name: 'Empty Box Frame',
    shortName: 'Blank Box',
    category: 'Starter',
    dims: '600 × 400 × 800',
    profile: 20,
    accent: 'ink',
    summary: 'Clean 1-cell bare extrusion frame to design from scratch',
    build: buildEmptyBox,
  },
];

export function getFurnitureTemplate(templateId) {
  return FURNITURE_TEMPLATES.find((t) => t.id === templateId) || FURNITURE_TEMPLATES[0];
}

export function createTemplateTopology(templateId) {
  const tmpl = getFurnitureTemplate(templateId);
  return tmpl.build();
}
