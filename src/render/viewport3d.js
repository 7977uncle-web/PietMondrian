// src/render/viewport3d.js
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { calculatePanelCut } from '../core/panels.js';
import { getCellFaceSpec } from '../core/cellSheets.js';
import { createNodeTools } from './nodeTools3d.js';
import { createBraceRenderer } from './braceGeometry3d.js';

const MOUNT_COLORS = { slot: 0x06b6d4, flush: 0x10b981, overlay: 0xa855f7 };
const MOUNT_HEX = { slot: '#0891b2', flush: '#059669', overlay: '#7e22ce' };
const EPS = 0.01;
const round1 = (n) => Math.round(n * 10) / 10;

function clearGroup(group) {
  while (group.children.length > 0) {
    const child = group.children.pop();
    child.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }
}

function clearLabels(group) {
  while (group.children.length > 0) {
    const sprite = group.children.pop();
    if (sprite.material) {
      if (sprite.material.map) sprite.material.map.dispose();
      sprite.material.dispose();
    }
  }
}

function makeBadgeCanvas(w, h, r, bg, border, text, font, fg = '#ffffff') {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const pad = 6;
  const bw = w - pad * 2;
  const bh = h - pad * 2;

  ctx.beginPath();
  ctx.moveTo(pad + r, pad);
  ctx.lineTo(pad + bw - r, pad);
  ctx.quadraticCurveTo(pad + bw, pad, pad + bw, pad + r);
  ctx.lineTo(pad + bw, pad + bh - r);
  ctx.quadraticCurveTo(pad + bw, pad + bh, pad + bw - r, pad + bh);
  ctx.lineTo(pad + r, pad + bh);
  ctx.quadraticCurveTo(pad, pad + bh, pad, pad + bh - r);
  ctx.lineTo(pad, pad + r);
  ctx.quadraticCurveTo(pad, pad, pad + r, pad);
  ctx.closePath();

  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = border;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  return canvas;
}

function makeSprite(canvas, width, renderOrder = 20) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(width, width * (canvas.height / canvas.width), 1);
  sprite.renderOrder = renderOrder;
  return sprite;
}

function computePanelBox(panel, topology, { slotDepth, clearance, panelThickness }) {
  const b = panel.bounds;
  let cx = (b.x0 + b.x1) / 2;
  let cy = (b.y0 + b.y1) / 2;
  let cz = (b.z0 + b.z1) / 2;

  const cut = calculatePanelCut(panel, { profile: topology.profile, slotDepth, clearance });
  const t = panelThickness;
  const shift = (topology.profile / 2 + t / 2) * (panel.overlayDir ?? 1);

  let dims;
  if (panel.axis === 'x') {
    dims = [t, cut.cutV, cut.cutU];
    if (panel.mount === 'overlay') cx += shift;
  } else if (panel.axis === 'y') {
    dims = [cut.cutU, t, cut.cutV];
    if (panel.mount === 'overlay') cy += shift;
  } else {
    dims = [cut.cutU, cut.cutV, t];
    if (panel.mount === 'overlay') cz += shift;
  }

  return { cx, cy, cz, dims };
}

export function mountViewport3D(
  container,
  {
    onPick,
    onContextMenu,
    onNodeContextMenu,
    onDragPreview,
    onDragCellFaceStart,
    onDragCellFace,
    onDragCellFaceEnd,
    onDrawStatus,
    onDrawCommit,
    onDrawCancel,
    onRailDrawStatus,
    onRailDrawCommit,
    onRailDrawCancel,
  } = {}
) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x141821);

  const camera = new THREE.PerspectiveCamera(
    42,
    Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
    1,
    20000
  );

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  scene.add(new THREE.AmbientLight(0xffffff, 0.72));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.1);
  keyLight.position.set(1200, 1800, 1400);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x9ec5ff, 0.45);
  fillLight.position.set(-1000, 600, -900);
  scene.add(fillLight);

  const axes = new THREE.AxesHelper(140);
  axes.position.set(0, 1, 0);
  scene.add(axes);

  const edgeLineMat = new THREE.LineBasicMaterial({ color: 0x0f172a });
  const panelEdgeMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 });

  const barMaterials = {
    post: new THREE.MeshStandardMaterial({ color: 0xd8e0ea, metalness: 0.45, roughness: 0.35 }),
    frame: new THREE.MeshStandardMaterial({ color: 0xc2ccd8, metalness: 0.45, roughness: 0.38 }),
    partition: new THREE.MeshStandardMaterial({ color: 0x8da2be, metalness: 0.4, roughness: 0.42 }),
    shared: new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.25, roughness: 0.3 }),
  };

  const panelMaterials = {
    slot: new THREE.MeshStandardMaterial({ color: MOUNT_COLORS.slot, transparent: true, opacity: 0.65, roughness: 0.35 }),
    flush: new THREE.MeshStandardMaterial({ color: MOUNT_COLORS.flush, transparent: true, opacity: 0.65, roughness: 0.35 }),
    overlay: new THREE.MeshStandardMaterial({ color: MOUNT_COLORS.overlay, transparent: true, opacity: 0.65, roughness: 0.35 }),
  };

  const handleMaterials = {
    x: new THREE.MeshStandardMaterial({ color: 0xf87171, emissive: 0x7f1d1d, emissiveIntensity: 0.45, roughness: 0.3 }),
    y: new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x14532d, emissiveIntensity: 0.45, roughness: 0.3 }),
    z: new THREE.MeshStandardMaterial({ color: 0x60a5fa, emissive: 0x1e3a8a, emissiveIntensity: 0.45, roughness: 0.3 }),
    active: new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xca8a04, emissiveIntensity: 0.65, roughness: 0.2 }),
  };
  const invisibleHitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });

  const selectedCellMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.11, depthWrite: false });
  const selectedWireMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
  const selectedPanelMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.28, depthWrite: false });
  const selectedPanelWire = new THREE.LineBasicMaterial({ color: 0xfef08a });

  const previewValidMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
  const previewInvalidMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false });
  const previewValidWire = new THREE.LineBasicMaterial({ color: 0xfde047 });
  const previewInvalidWire = new THREE.LineBasicMaterial({ color: 0xfca5a5 });

  const faceAddMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
  const faceDelMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
  const faceAddWire = new THREE.LineBasicMaterial({ color: 0x86efac });
  const faceDelWire = new THREE.LineBasicMaterial({ color: 0xfca5a5 });

  const extrusionGroup = new THREE.Group();
  const panelGroup = new THREE.Group();
  const cellHitGroup = new THREE.Group();
  const selectionGroup = new THREE.Group();
  const handleGroup = new THREE.Group();
  const splitGuideGroup = new THREE.Group();
  const faceHighlightGroup = new THREE.Group();
  const labelGroup = new THREE.Group();
  const dimLabelGroup = new THREE.Group();

  splitGuideGroup.visible = false;
  scene.add(
    extrusionGroup, panelGroup, cellHitGroup, selectionGroup,
    handleGroup, splitGuideGroup, faceHighlightGroup, labelGroup, dimLabelGroup
  );

  const nodeTools = createNodeTools(scene);
  const braceRenderer = createBraceRenderer(scene);

  let gridHelper = null;
  let lastBounds = { width: 600, depth: 400, height: 800 };
  let lastOpts = { slotDepth: 5, clearance: 1, panelThickness: 6 };
  let hasFramedCamera = false;
  let cellHitMeshes = [];
  let panelMeshes = [];
  let handleHitMeshes = [];
  let handleVisuals = new Map();
  let hoveredHandleKey = null;
  let previewPlaneMesh = null;
  let currentGuideMeta = null;
  let lastTopology = null;
  let lastSelCellId = null;
  let lastSelPanelId = null;
  let dragState = null;
  let drawSession = null;
  let railDrawSession = null;

  function resetCamera(bounds = lastBounds) {
    const center = new THREE.Vector3(bounds.width / 2, bounds.height / 2, bounds.depth / 2);
    const dist = Math.max(bounds.width, bounds.depth, bounds.height) * 1.65;
    camera.position.set(center.x + dist * 0.72, center.y + dist * 0.45, center.z + dist * 0.85);
    controls.target.copy(center);
    controls.update();
  }

  function updateGrid(bounds) {
    if (gridHelper) {
      scene.remove(gridHelper);
      gridHelper.geometry.dispose();
    }
    const size = Math.max(bounds.width, bounds.depth) * 2.5;
    gridHelper = new THREE.GridHelper(size, 20, 0x3b475c, 0x232a38);
    gridHelper.position.set(bounds.width / 2, 0, bounds.depth / 2);
    scene.add(gridHelper);
  }

  function setHoveredHandle(nextKey) {
    if (hoveredHandleKey === nextKey) return;
    hoveredHandleKey = nextKey;
    for (const [key, entry] of handleVisuals.entries()) {
      const mat = key === hoveredHandleKey ? handleMaterials.active : handleMaterials[entry.axis];
      entry.shaft.material = mat;
      entry.cone.material = mat;
    }
  }

  function rebuildFaceHandles(topology, cell, activeKey = null) {
    clearGroup(handleGroup);
    handleHitMeshes = [];
    handleVisuals.clear();
    if (!cell) return;

    const b = cell.bounds;
    const p = topology.profile;
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    const cz = (b.z0 + b.z1) / 2;

    const shaftLen = Math.max(22, p * 1.35);
    const coneLen = Math.max(18, p * 1.15);
    const shaftR = Math.max(4, p * 0.22);
    const coneR = Math.max(10, p * 0.56);
    const baseOffset = p * 0.6;
    const up = new THREE.Vector3(0, 1, 0);

    const defs = [
      { axis: 'x', side: 'max', coord: b.x1, pos: [b.x1 + baseOffset, cy, cz], dir: [1, 0, 0] },
      { axis: 'x', side: 'min', coord: b.x0, pos: [b.x0 - baseOffset, cy, cz], dir: [-1, 0, 0] },
      { axis: 'y', side: 'max', coord: b.y1, pos: [cx, b.y1 + baseOffset, cz], dir: [0, 1, 0] },
      { axis: 'y', side: 'min', coord: b.y0, pos: [cx, b.y0 - baseOffset, cz], dir: [0, -1, 0] },
      { axis: 'z', side: 'max', coord: b.z1, pos: [cx, cy, b.z1 + baseOffset], dir: [0, 0, 1] },
      { axis: 'z', side: 'min', coord: b.z0, pos: [cx, cy, b.z0 - baseOffset], dir: [0, 0, -1] },
    ];

    for (const def of defs) {
      const key = `${def.axis}:${def.side}`;
      const mat = key === activeKey ? handleMaterials.active : handleMaterials[def.axis];

      const arrow = new THREE.Group();
      arrow.position.set(...def.pos);
      arrow.quaternion.setFromUnitVectors(up, new THREE.Vector3(...def.dir));

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shaftR, shaftR, shaftLen, 12), mat);
      shaft.position.y = shaftLen / 2;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(coneR, coneLen, 16), mat);
      cone.position.y = shaftLen + coneLen / 2;

      const totalLen = shaftLen + coneLen;
      const hitMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(coneR * 1.55, coneR * 1.55, totalLen + 14, 12),
        invisibleHitMat
      );
      hitMesh.position.y = totalLen / 2;
      hitMesh.userData = { kind: 'handle', key, cellId: cell.id, axis: def.axis, side: def.side, coord: def.coord };

      arrow.add(shaft, cone, hitMesh);
      handleGroup.add(arrow);
      handleHitMeshes.push(hitMesh);
      handleVisuals.set(key, { axis: def.axis, shaft, cone });
    }
  }

  function rebuildLabels(topology, selectedCellId, selectedPanelId) {
    clearLabels(labelGroup);
    clearLabels(dimLabelGroup);
    if (!topology) return;

    const minDim = Math.min(topology.bounds.width, topology.bounds.depth, topology.bounds.height);
    const cellBadgeW = Math.max(36, Math.min(60, minDim * 0.13));
    const panelBadgeW = Math.max(32, Math.min(50, minDim * 0.105));
    const dimBadgeW = Math.max(66, Math.min(108, Math.max(topology.bounds.width, topology.bounds.height) * 0.12));

    for (const cell of topology.cells) {
      const b = cell.bounds;
      const isSel = cell.id === selectedCellId;
      const txt = cell.label || cell.id;
      const cv = makeBadgeCanvas(
        128, 88, 34,
        isSel ? 'rgba(2, 132, 199, 0.96)' : 'rgba(15, 23, 42, 0.82)',
        isSel ? '#7dd3fc' : '#475569',
        txt,
        `bold ${txt.length > 3 ? 32 : 40}px system-ui, sans-serif`,
        '#f8fafc'
      );
      const sp = makeSprite(cv, cellBadgeW, 20);
      sp.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      labelGroup.add(sp);
    }

    if (panelGroup.visible) {
      for (const panel of topology.panels) {
        if (panel.enabled === false) continue;
        const { cx, cy, cz } = computePanelBox(panel, topology, lastOpts);
        const isSel = panel.id === selectedPanelId;
        const txt = panel.label || panel.id;
        const cv = makeBadgeCanvas(
          128, 88, 14,
          isSel ? 'rgba(202, 138, 4, 0.96)' : (MOUNT_HEX[panel.mount] || '#475569'),
          isSel ? '#fef08a' : '#e2e8f0',
          txt,
          `bold ${txt.length > 3 ? 32 : 40}px system-ui, sans-serif`
        );
        const sp = makeSprite(cv, panelBadgeW, 20);
        sp.position.set(cx, cy, cz);
        labelGroup.add(sp);
      }
    }

    if (selectedCellId) {
      const cell = topology.cells.find((c) => c.id === selectedCellId);
      if (cell) {
        const b = cell.bounds;
        const p = topology.profile;
        const cw = round1(b.x1 - b.x0 - p);
        const ch = round1(b.y1 - b.y0 - p);
        const cd = round1(b.z1 - b.z0 - p);
        const cx = (b.x0 + b.x1) / 2;
        const cy = (b.y0 + b.y1) / 2;
        const cz = (b.z0 + b.z1) / 2;
        const font = 'bold 34px ui-monospace, Consolas, monospace';

        const wSp = makeSprite(makeBadgeCanvas(240, 72, 16, 'rgba(15, 23, 42, 0.92)', '#f87171', `W ${cw}`, font), dimBadgeW, 25);
        wSp.position.set(cx, b.y1 + p * 0.65, b.z1 + p * 0.65);
        const hSp = makeSprite(makeBadgeCanvas(240, 72, 16, 'rgba(15, 23, 42, 0.92)', '#4ade80', `H ${ch}`, font), dimBadgeW, 25);
        hSp.position.set(b.x0 - p * 0.75, cy, b.z1 + p * 0.65);
        const dSp = makeSprite(makeBadgeCanvas(240, 72, 16, 'rgba(15, 23, 42, 0.92)', '#60a5fa', `D ${cd}`, font), dimBadgeW, 25);
        dSp.position.set(b.x1 + p * 0.75, b.y1 + p * 0.65, cz);

        dimLabelGroup.add(wSp, hSp, dSp);
      }
    }
  }

  function highlightCellFace(topology, cellId, faceKey, mode = 'add') {
    clearGroup(faceHighlightGroup);
    if (!topology || !cellId || !faceKey) return;
    const cell = topology.cells.find((c) => c.id === cellId);
    const face = getCellFaceSpec(cell, faceKey);
    if (!face) return;

    const b = face.bounds;
    const p = topology.profile;
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    const cz = (b.z0 + b.z1) / 2;

    let dims;
    if (face.axis === 'x') dims = [10, Math.max(8, b.y1 - b.y0 - p), Math.max(8, b.z1 - b.z0 - p)];
    else if (face.axis === 'y') dims = [Math.max(8, b.x1 - b.x0 - p), 10, Math.max(8, b.z1 - b.z0 - p)];
    else dims = [Math.max(8, b.x1 - b.x0 - p), Math.max(8, b.y1 - b.y0 - p), 10];

    const geo = new THREE.BoxGeometry(...dims);
    const mesh = new THREE.Mesh(geo, mode === 'delete' ? faceDelMat : faceAddMat);
    mesh.position.set(cx, cy, cz);
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), mode === 'delete' ? faceDelWire : faceAddWire));
    faceHighlightGroup.add(mesh);
  }

  function updateGuide(topology, selectedCellId, preview, selectedPanelId = null) {
    lastTopology = topology;
    lastSelCellId = selectedCellId;
    lastSelPanelId = selectedPanelId;

    clearGroup(selectionGroup);
    clearGroup(splitGuideGroup);
    previewPlaneMesh = null;
    currentGuideMeta = null;
    if (!topology) return;

    const cell = selectedCellId ? topology.cells.find((c) => c.id === selectedCellId) : null;
    const activeHandleKey =
      dragState?.type === 'handle' ? `${dragState.axis}:${dragState.side}` : hoveredHandleKey;

    if (cell) {
      const b = cell.bounds;
      const p = topology.profile;
      const cw = Math.max(4, b.x1 - b.x0 - p);
      const ch = Math.max(4, b.y1 - b.y0 - p);
      const cd = Math.max(4, b.z1 - b.z0 - p);
      const cx = (b.x0 + b.x1) / 2;
      const cy = (b.y0 + b.y1) / 2;
      const cz = (b.z0 + b.z1) / 2;

      const boxGeo = new THREE.BoxGeometry(cw, ch, cd);
      const boxMesh = new THREE.Mesh(boxGeo, selectedCellMat);
      boxMesh.position.set(cx, cy, cz);
      boxMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), selectedWireMat));
      selectionGroup.add(boxMesh);

      rebuildFaceHandles(topology, selectedPanelId || drawSession || railDrawSession ? null : cell, activeHandleKey);

      if (preview) {
        const minK = `${preview.axis}0`;
        const maxK = `${preview.axis}1`;
        const coord = b[minK] + (b[maxK] - b[minK]) * preview.ratio;
        const valid = Math.min(coord - b[minK] - p, b[maxK] - coord - p) >= p;

        let dims, pos;
        if (preview.axis === 'x') { dims = [8, ch, cd]; pos = [coord, cy, cz]; }
        else if (preview.axis === 'y') { dims = [cw, 8, cd]; pos = [cx, coord, cz]; }
        else { dims = [cw, ch, 8]; pos = [cx, cy, coord]; }

        const planeGeo = new THREE.BoxGeometry(...dims);
        const planeMesh = new THREE.Mesh(planeGeo, valid ? previewValidMat : previewInvalidMat);
        planeMesh.position.set(...pos);
        planeMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(planeGeo), valid ? previewValidWire : previewInvalidWire));
        splitGuideGroup.add(planeMesh);

        previewPlaneMesh = planeMesh;
        currentGuideMeta = { axis: preview.axis, coord, minBound: b[minK], maxBound: b[maxK] };
      }
    } else {
      rebuildFaceHandles(topology, null);
    }

    if (selectedPanelId) {
      const panel = topology.panels.find((p) => p.id === selectedPanelId && p.enabled !== false);
      if (panel) {
        const { cx, cy, cz, dims } = computePanelBox(panel, topology, lastOpts);
        const padGeo = new THREE.BoxGeometry(dims[0] + 4, dims[1] + 4, dims[2] + 4);
        const padMesh = new THREE.Mesh(padGeo, selectedPanelMat);
        padMesh.position.set(cx, cy, cz);
        padMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(padGeo), selectedPanelWire));
        selectionGroup.add(padMesh);
      }
    }

    rebuildLabels(topology, selectedCellId, selectedPanelId);
  }

  function renderModel(
    topology,
    { selectedCellId, selectedPanelId = null, preview, slotDepth = 5, clearance = 1, panelThickness = 6, validation = null } = {}
  ) {
    lastTopology = topology;
    lastSelCellId = selectedCellId;
    lastSelPanelId = selectedPanelId;
    lastBounds = topology.bounds;
    lastOpts = { slotDepth, clearance, panelThickness };
    updateGrid(topology.bounds);

    if (!hasFramedCamera) {
      resetCamera(topology.bounds);
      hasFramedCamera = true;
    }

    clearGroup(extrusionGroup);
    const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));

    for (const edge of topology.edges) {
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      const p = edge.profile;
      const dims =
        edge.axis === 'x' ? [edge.cutLength, p, p] :
        edge.axis === 'y' ? [p, edge.cutLength, p] :
                            [p, p, edge.cutLength];

      const geo = new THREE.BoxGeometry(...dims);
      const mat = edge.shared ? barMaterials.shared : barMaterials[edge.role] || barMaterials.partition;
      const mesh = new THREE.Mesh(geo, mat);
      const pos = edge.center || { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
      mesh.position.set(pos.x, pos.y, pos.z);
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeLineMat));
      extrusionGroup.add(mesh);
    }

    clearGroup(panelGroup);
    panelMeshes = [];
    for (const panel of topology.panels) {
      if (panel.enabled === false) continue;
      const { cx, cy, cz, dims } = computePanelBox(panel, topology, lastOpts);
      const geo = new THREE.BoxGeometry(...dims);
      const mesh = new THREE.Mesh(geo, panelMaterials[panel.mount] || panelMaterials.flush);
      mesh.position.set(cx, cy, cz);
      mesh.userData = { kind: 'panel', id: panel.id };
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), panelEdgeMat));
      panelGroup.add(mesh);
      panelMeshes.push(mesh);
    }

    clearGroup(cellHitGroup);
    cellHitMeshes = [];
    for (const cell of topology.cells) {
      const b = cell.bounds;
      const p = topology.profile;
      const geo = new THREE.BoxGeometry(
        Math.max(4, b.x1 - b.x0 - p),
        Math.max(4, b.y1 - b.y0 - p),
        Math.max(4, b.z1 - b.z0 - p)
      );
      const hitMesh = new THREE.Mesh(geo, invisibleHitMat);
      hitMesh.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      hitMesh.userData = { kind: 'cell', id: cell.id };
      cellHitGroup.add(hitMesh);
      cellHitMeshes.push(hitMesh);
    }

    nodeTools.rebuildNodes(topology);
    braceRenderer.renderBraces(topology, validation);
    updateGuide(topology, selectedCellId, preview, selectedPanelId);
  }

  function snapDrawCoord(rawVal, anchorVal, axis, snapMm) {
    if (lastTopology?.nodes?.length) {
      let closest = null;
      let bestDist = 18;
      for (const n of lastTopology.nodes) {
        const d = Math.abs(n[axis] - rawVal);
        if (d < bestDist && Math.abs(n[axis] - anchorVal) > 1) {
          bestDist = d;
          closest = n[axis];
        }
      }
      if (closest !== null) return closest;
    }
    const delta = rawVal - anchorVal;
    const snappedDelta = snapMm > 0 ? Math.round(delta / snapMm) * snapMm : Math.round(delta);
    return anchorVal + snappedDelta;
  }

  function validateDrawBox(bounds, profile) {
    const x0 = Math.min(bounds.x0, bounds.x1), x1 = Math.max(bounds.x0, bounds.x1);
    const y0 = Math.min(bounds.y0, bounds.y1), y1 = Math.max(bounds.y0, bounds.y1);
    const z0 = Math.min(bounds.z0, bounds.z1), z1 = Math.max(bounds.z0, bounds.z1);
    const clearW = round1(x1 - x0 - profile);
    const clearH = round1(y1 - y0 - profile);
    const clearD = round1(z1 - z0 - profile);

    if (clearW < profile || clearH < profile || clearD < profile) {
      return { valid: false, reason: 'Too narrow', clearW, clearH, clearD };
    }
    if (lastTopology?.cells) {
      for (const c of lastTopology.cells) {
        const ox = Math.min(x1, c.bounds.x1) - Math.max(x0, c.bounds.x0);
        const oy = Math.min(y1, c.bounds.y1) - Math.max(y0, c.bounds.y0);
        const oz = Math.min(z1, c.bounds.z1) - Math.max(z0, c.bounds.z0);
        if (ox > EPS && oy > EPS && oz > EPS) {
          return { valid: false, reason: `Overlaps Cell ${c.label}`, clearW, clearH, clearD };
        }
      }
    }
    return { valid: true, reason: '', clearW, clearH, clearD };
  }

  function startAddCellDraw(node, { snapMm = 10, profile = 20 } = {}) {
    cancelAddRailDraw(true);
    drawSession = {
      step: 'xy',
      anchor: { x: node.x, y: node.y, z: node.z },
      snapMm,
      profile,
      x1: node.x,
      y1: node.y,
      z1: node.z,
      valid: false,
    };
    rebuildFaceHandles(lastTopology, null);
    nodeTools.updateDrawPreview({
      step: 'xy',
      anchor: drawSession.anchor,
      bounds: { x0: node.x, x1: node.x, y0: node.y, y1: node.y, z0: node.z, z1: node.z },
      valid: false,
    });
    renderer.domElement.style.cursor = 'crosshair';
    onDrawStatus?.({ step: 'xy', clearW: 0, clearH: 0, clearD: 0, valid: false, reason: '' });
  }

  function cancelAddCellDraw(silent = false) {
    if (!drawSession) return;
    drawSession = null;
    nodeTools.updateDrawPreview(null);
    renderer.domElement.style.cursor = 'grab';
    if (lastTopology && lastSelCellId && !lastSelPanelId) {
      const cell = lastTopology.cells.find((c) => c.id === lastSelCellId);
      rebuildFaceHandles(lastTopology, cell);
    }
    if (!silent) onDrawCancel?.();
  }

  // --- Interactive Ad-Lib Aluminum Rail Drawing (auto-locks to X, Y, or Z axis) ---
  function startAddRailDraw(node, { snapMm = 10, profile = 20 } = {}) {
    cancelAddCellDraw(true);
    railDrawSession = {
      anchor: { x: node.x, y: node.y, z: node.z },
      snapMm,
      profile,
      railSpec: null,
      valid: false,
    };
    rebuildFaceHandles(lastTopology, null);
    nodeTools.highlightRail(null);
    renderer.domElement.style.cursor = 'crosshair';
    onRailDrawStatus?.({ axis: 'x', length: 0, valid: false });
  }

  function cancelAddRailDraw(silent = false) {
    if (!railDrawSession) return;
    railDrawSession = null;
    nodeTools.highlightRail(null);
    renderer.domElement.style.cursor = 'grab';
    if (lastTopology && lastSelCellId && !lastSelPanelId) {
      const cell = lastTopology.cells.find((c) => c.id === lastSelCellId);
      rebuildFaceHandles(lastTopology, cell);
    }
    if (!silent) onRailDrawCancel?.();
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const dragPlane = new THREE.Plane();
  const dragIntersect = new THREE.Vector3();

  let downPos = null;
  let rightDownPos = null;
  let lastPick = null;

  function setPointerFromEvent(e) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
  }

  function buildAxisDragPlane(axis, anchorPoint) {
    const axisVec = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    const tangent = new THREE.Vector3().crossVectors(camDir, axisVec);
    if (tangent.lengthSq() < 1e-4) tangent.set(axis === 'y' ? 1 : 0, axis === 'y' ? 0 : 1, 0);
    const normal = new THREE.Vector3().crossVectors(axisVec, tangent).normalize();
    dragPlane.setFromNormalAndCoplanarPoint(normal, anchorPoint);
  }

  function updateRailDrawFromPointer(e) {
    if (!railDrawSession) return;
    setPointerFromEvent(e);

    const { anchor, snapMm, profile } = railDrawSession;
    const p0 = new THREE.Vector3(anchor.x, anchor.y, anchor.z);
    const orig = raycaster.ray.origin;
    const uDir = raycaster.ray.direction;
    const w0 = new THREE.Vector3().subVectors(orig, p0);

    const axesList = [
      { axis: 'x', dir: new THREE.Vector3(1, 0, 0) },
      { axis: 'y', dir: new THREE.Vector3(0, 1, 0) },
      { axis: 'z', dir: new THREE.Vector3(0, 0, 1) },
    ];

    let best = null;
    for (const item of axesList) {
      const b = uDir.dot(item.dir);
      const denom = 1 - b * b;
      if (denom < 1e-4) continue;
      const d = uDir.dot(w0);
      const f = item.dir.dot(w0);
      const s = (b * f - d) / denom;
      const t = (f - b * d) / denom;
      if (s < 0) continue;

      const pt = p0.clone().addScaledVector(item.dir, t);
      const ndc = pt.project(camera);
      const screenDist = Math.hypot(ndc.x - pointer.x, ndc.y - pointer.y);
      if (!best || screenDist < best.screenDist) {
        best = { axis: item.axis, t, screenDist };
      }
    }

    if (!best) return;
    const rawVal = anchor[best.axis] + best.t;
    const endVal = snapDrawCoord(rawVal, anchor[best.axis], best.axis, snapMm);
    const lo = Math.min(anchor[best.axis], endVal);
    const hi = Math.max(anchor[best.axis], endVal);
    const length = round1(hi - lo);
    const valid = length >= profile;

    const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== best.axis);
    const railSpec = { axis: best.axis, u: anchor[uAx], v: anchor[vAx], lo, hi, profile };
    railDrawSession.railSpec = railSpec;
    railDrawSession.valid = valid;

    nodeTools.highlightRail(length > 2 ? railSpec : null, valid ? 'add' : 'delete');
    onRailDrawStatus?.({ axis: best.axis, length, valid });
  }

  function updateDrawFromPointer(e) {
    if (!drawSession) return;
    setPointerFromEvent(e);
    const { anchor, snapMm, profile } = drawSession;

    if (drawSession.step === 'xy') {
      const xyPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -anchor.z);
      if (!raycaster.ray.intersectPlane(xyPlane, dragIntersect)) return;

      drawSession.x1 = snapDrawCoord(dragIntersect.x, anchor.x, 'x', snapMm);
      drawSession.y1 = snapDrawCoord(dragIntersect.y, anchor.y, 'y', snapMm);
      const clearW = round1(Math.abs(drawSession.x1 - anchor.x) - profile);
      const clearH = round1(Math.abs(drawSession.y1 - anchor.y) - profile);
      drawSession.valid = clearW >= profile && clearH >= profile;

      nodeTools.updateDrawPreview({
        step: 'xy',
        anchor,
        bounds: { x0: anchor.x, x1: drawSession.x1, y0: anchor.y, y1: drawSession.y1, z0: anchor.z, z1: anchor.z },
        valid: drawSession.valid,
      });
      onDrawStatus?.({ step: 'xy', clearW: Math.max(0, clearW), clearH: Math.max(0, clearH), clearD: 0, valid: drawSession.valid, reason: '' });
    } else {
      const zAnchor = new THREE.Vector3(drawSession.x1, drawSession.y1, anchor.z);
      buildAxisDragPlane('z', zAnchor);
      if (!raycaster.ray.intersectPlane(dragPlane, dragIntersect)) return;

      drawSession.z1 = snapDrawCoord(dragIntersect.z, anchor.z, 'z', snapMm);
      const bounds = { x0: anchor.x, x1: drawSession.x1, y0: anchor.y, y1: drawSession.y1, z0: anchor.z, z1: drawSession.z1 };
      const check = validateDrawBox(bounds, profile);
      drawSession.valid = check.valid;

      nodeTools.updateDrawPreview({ step: 'z', anchor, bounds, valid: check.valid });
      onDrawStatus?.({
        step: 'z',
        clearW: Math.max(0, check.clearW),
        clearH: Math.max(0, check.clearH),
        clearD: Math.max(0, check.clearD),
        valid: check.valid,
        reason: check.reason,
      });
    }
  }

  function onContextMenuEvent(e) {
    e.preventDefault();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      if (drawSession) cancelAddCellDraw(false);
      if (railDrawSession) cancelAddRailDraw(false);
    }
  }

  function onPointerDown(e) {
    if (e.button === 2) {
      rightDownPos = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.button !== 0) return;

    if (drawSession || railDrawSession) {
      downPos = { x: e.clientX, y: e.clientY };
      return;
    }

    setPointerFromEvent(e);

    if (handleGroup.visible && handleHitMeshes.length > 0 && onDragCellFace) {
      const handleHits = raycaster.intersectObjects(handleHitMeshes, false);
      if (handleHits.length > 0) {
        const hit = handleHits[0];
        const { cellId, axis, side, coord, key } = hit.object.userData;
        buildAxisDragPlane(axis, hit.point);
        dragState = { type: 'handle', cellId, axis, side, startCoord: coord, startHitAxisVal: hit.point[axis] };
        setHoveredHandle(key);
        controls.enabled = false;
        renderer.domElement.style.cursor = 'grabbing';
        onDragCellFaceStart?.();
        return;
      }
    }

    if (splitGuideGroup.visible && previewPlaneMesh && currentGuideMeta && onDragPreview) {
      const planeHits = raycaster.intersectObject(previewPlaneMesh, false);
      if (planeHits.length > 0) {
        const hitPt = planeHits[0].point;
        buildAxisDragPlane(currentGuideMeta.axis, hitPt);
        dragState = {
          type: 'split',
          axis: currentGuideMeta.axis,
          startCoord: currentGuideMeta.coord,
          startHitAxisVal: hitPt[currentGuideMeta.axis],
          minBound: currentGuideMeta.minBound,
          maxBound: currentGuideMeta.maxBound,
        };
        controls.enabled = false;
        renderer.domElement.style.cursor = 'grabbing';
        return;
      }
    }

    downPos = { x: e.clientX, y: e.clientY };
  }

  function onWindowPointerMove(e) {
    if (railDrawSession) {
      if (e.buttons === 0) updateRailDrawFromPointer(e);
      renderer.domElement.style.cursor = 'crosshair';
      return;
    }

    if (drawSession) {
      if (e.buttons === 0) updateDrawFromPointer(e);
      renderer.domElement.style.cursor = 'crosshair';
      return;
    }

    if (dragState) {
      setPointerFromEvent(e);
      if (raycaster.ray.intersectPlane(dragPlane, dragIntersect)) {
        const delta = dragIntersect[dragState.axis] - dragState.startHitAxisVal;
        const rawCoord = dragState.startCoord + delta;
        if (dragState.type === 'handle') {
          onDragCellFace?.({ cellId: dragState.cellId, axis: dragState.axis, side: dragState.side, rawCoord });
        } else {
          const rawRatio = (rawCoord - dragState.minBound) / (dragState.maxBound - dragState.minBound);
          onDragPreview?.(rawRatio);
        }
      }
      return;
    }

    setPointerFromEvent(e);
    if (handleGroup.visible && handleHitMeshes.length > 0) {
      const hHits = raycaster.intersectObjects(handleHitMeshes, false);
      if (hHits.length > 0) {
        setHoveredHandle(hHits[0].object.userData.key);
        nodeTools.setHoveredNode(null);
        renderer.domElement.style.cursor = 'move';
        return;
      }
    }
    setHoveredHandle(null);

    const nodeHits = raycaster.intersectObjects(nodeTools.getHitMeshes(), false);
    if (nodeHits.length > 0) {
      nodeTools.setHoveredNode(nodeHits[0].object.userData.id);
      renderer.domElement.style.cursor = 'pointer';
      return;
    }
    nodeTools.setHoveredNode(null);

    if (splitGuideGroup.visible && previewPlaneMesh) {
      const hovering = raycaster.intersectObject(previewPlaneMesh, false).length > 0;
      renderer.domElement.style.cursor = hovering ? 'move' : 'grab';
    } else {
      renderer.domElement.style.cursor = 'grab';
    }
  }

  function onWindowPointerUp(e) {
    if (e.button === 2 && rightDownPos) {
      const moved = Math.hypot(e.clientX - rightDownPos.x, e.clientY - rightDownPos.y);
      rightDownPos = null;
      if (moved <= 5) {
        if (railDrawSession) {
          cancelAddRailDraw(false);
          return;
        }
        if (drawSession) {
          cancelAddCellDraw(false);
          return;
        }
        setPointerFromEvent(e);
        const nHits = raycaster.intersectObjects(nodeTools.getHitMeshes(), false);
        if (nHits.length > 0 && onNodeContextMenu) {
          onNodeContextMenu({ nodeId: nHits[0].object.userData.id, x: e.clientX, y: e.clientY });
          return;
        }
        const cHits = raycaster.intersectObjects(cellHitMeshes, false);
        const cellId = cHits.length > 0 ? cHits[0].object.userData.id : lastSelCellId;
        if (cellId && onContextMenu) onContextMenu({ cellId, x: e.clientX, y: e.clientY });
      }
      return;
    }

    if (railDrawSession && downPos) {
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (moved > 5) return;

      updateRailDrawFromPointer(e);
      if (railDrawSession.valid && railDrawSession.railSpec) {
        const spec = { ...railDrawSession.railSpec };
        cancelAddRailDraw(true);
        onRailDrawCommit?.(spec);
      }
      return;
    }

    if (drawSession && downPos) {
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (moved > 5) return;

      updateDrawFromPointer(e);
      if (drawSession.step === 'xy') {
        if (drawSession.valid) {
          drawSession.step = 'z';
          drawSession.valid = false;
          const { anchor, x1, y1, profile } = drawSession;
          onDrawStatus?.({
            step: 'z',
            clearW: round1(Math.abs(x1 - anchor.x) - profile),
            clearH: round1(Math.abs(y1 - anchor.y) - profile),
            clearD: 0,
            valid: false,
            reason: '',
          });
        }
      } else if (drawSession.valid) {
        const bounds = {
          x0: drawSession.anchor.x,
          x1: drawSession.x1,
          y0: drawSession.anchor.y,
          y1: drawSession.y1,
          z0: drawSession.anchor.z,
          z1: drawSession.z1,
        };
        cancelAddCellDraw(true);
        onDrawCommit?.(bounds);
      }
      return;
    }

    if (dragState) {
      const wasHandle = dragState.type === 'handle';
      dragState = null;
      controls.enabled = true;
      renderer.domElement.style.cursor = 'grab';
      setHoveredHandle(null);
      if (wasHandle) onDragCellFaceEnd?.();
      return;
    }

    if (!downPos || !onPick) return;
    const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
    downPos = null;
    if (moved > 5) return;

    setPointerFromEvent(e);
    const targets = panelGroup.visible ? [...cellHitMeshes, ...panelMeshes] : [...cellHitMeshes];
    const rawHits = raycaster.intersectObjects(targets, false);

    const seen = new Set();
    const candidates = [];
    for (const hit of rawHits) {
      const { kind, id } = hit.object.userData;
      const key = `${kind}:${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ kind, id, key });
    }
    if (candidates.length === 0) return;

    const keysSig = candidates.map((c) => c.key).join('|');
    const sameSpot =
      lastPick &&
      Math.hypot(e.clientX - lastPick.x, e.clientY - lastPick.y) <= 12 &&
      lastPick.keysSig === keysSig;

    const pickIndex = sameSpot ? (lastPick.index + 1) % candidates.length : 0;
    lastPick = { x: e.clientX, y: e.clientY, index: pickIndex, keysSig };
    onPick(candidates[pickIndex], { index: pickIndex, total: candidates.length });
  }

  renderer.domElement.addEventListener('contextmenu', onContextMenuEvent);
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerUp);
  window.addEventListener('keydown', onKeyDown);

  const resizeObserver = new ResizeObserver(() => {
    const w = Math.max(container.clientWidth, 1);
    const h = Math.max(container.clientHeight, 1);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });
  resizeObserver.observe(container);

  let rafId = 0;
  function animate() {
    rafId = requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  return {
    renderModel,
    updateGuide,
    highlightCellFace,
    highlightRail: (railSpec, mode) => nodeTools.highlightRail(railSpec, mode),
    highlightPair: (topology, pairInfo) => braceRenderer.highlightPair(topology, pairInfo),
    startAddCellDraw,
    cancelAddCellDraw,
    startAddRailDraw,
    cancelAddRailDraw,
    resetCamera: () => resetCamera(lastBounds),
    setVisibility({ extrusions, panels, xray, preview, labels, dimLabels, braces }) {
      if (typeof extrusions === 'boolean') {
        extrusionGroup.visible = extrusions;
        nodeTools.setVisible(extrusions);
      }
      if (typeof panels === 'boolean') {
        panelGroup.visible = panels;
        rebuildLabels(lastTopology, lastSelCellId, lastSelPanelId);
      }
      if (typeof preview === 'boolean') splitGuideGroup.visible = preview;
      if (typeof labels === 'boolean') labelGroup.visible = labels;
      if (typeof dimLabels === 'boolean') {
        dimLabelGroup.visible = dimLabels;
        handleGroup.visible = dimLabels;
      }
      if (typeof braces === 'boolean') braceRenderer.setVisible(braces);
      if (typeof xray === 'boolean') {
        Object.values(panelMaterials).forEach((m) => {
          m.opacity = xray ? 0.24 : 0.65;
        });
      }
    },
    destroy() {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('contextmenu', onContextMenuEvent);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      nodeTools.dispose();
      braceRenderer.dispose();
      clearLabels(labelGroup);
      clearLabels(dimLabelGroup);
      controls.dispose();
      renderer.dispose();
    },
  };
}