// src/render/viewport3d.js
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { calculatePanelCut, resolveOverlayLayouts, computeFlushArmGeometry } from '../core/panels.js';
import { getCellFaceSpec } from '../core/cellSheets.js';
import { createNodeTools } from './nodeTools3d.js';
import { createBraceRenderer } from './braceGeometry3d.js';
import { createBitonalClashTexture } from './clashPattern3d.js';
import { createStudioRenderer, createStudioSoftboxEnv } from './studioRender.js';
import { getFloorLegNodes, getTopologyFootLiftMm } from '../core/accessories.js';

// Panel / Sheet tone = YELLOW (distinct shades for slot / flush / overlay)
const MOUNT_COLORS = { slot: 0xd97706, flush: 0xeab308, overlay: 0xca8a04 };
const MOUNT_HEX = { slot: '#d97706', flush: '#eab308', overlay: '#ca8a04' };
const EPS = 0.01;
const round1 = (n) => Math.round(n * 10) / 10;

function clearGroup(group) {
  while (group.children.length > 0) {
    const child = group.children.pop();
    child.traverse((obj) => {
      if (obj.geometry && !obj.isSprite) obj.geometry.dispose();
      if (obj.isSprite && obj.material && !obj.userData?.sharedSprite) {
        if (obj.material.map) obj.material.map.dispose();
        obj.material.dispose();
      }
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

function computePanelBox(panel, topology, { slotDepth, clearance, overlayLayouts = null }) {
  const cut = calculatePanelCut(panel, {
    topology,
    profile: topology.profile,
    slotDepth,
    clearance,
    overlayLayouts,
  });
  const t = cut.thickness;
  let dims;
  if (panel.axis === 'x') dims = [t, cut.cutV, cut.cutU];
  else if (panel.axis === 'y') dims = [cut.cutU, t, cut.cutV];
  else dims = [cut.cutU, cut.cutV, t];

  return { cx: cut.center.x, cy: cut.center.y, cz: cut.center.z, dims, cut };
}

export function mountViewport3D(
  container,
  {
    onPickRail,
    onPickNode,
    onPickPanel,
    onPickArm,
    onDragArmStart,
    onDragArm,
    onDragArmEnd,
    onSelectRailsBox,
    onRightClickRail,
    onRightClickPanel,
    onCanvasContextMenu,
    onRailAnchorScreen,
    onPick,
    onSelectObject,
    onContextMenu,
    onNodeContextMenu,
    onDragPreview,
    onDragCellFaceStart,
    onDragCellFace,
    onDragCellFaceEnd,
    onMoveObjectStart,
    onMoveObject,
    onMoveObjectEnd,
    onSnapStatus,
    onSnapCommit,
    onSnapCancel,
    onDrawStatus,
    onDrawCommit,
    onDrawCancel,
    onRailDrawStatus,
    onRailDrawCommit,
    onRailDrawCancel,
    onDragRailsStart,
    onDragRails,
    onDragRailsEnd,
    onDoubleClickBackground,
    onDoubleClickNode,
    getSnapMm,
    onExtrudeStatus,
    onExtrudeRailToPanel,
    onExtrudePanelToCell,
  } = {}
) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf2f2f4);

  const camera = new THREE.PerspectiveCamera(
    42,
    Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
    1,
    30000
  );

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const cadEnvRT = createStudioSoftboxEnv(renderer);
  scene.environment = cadEnvRT.texture;

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  const ambientLight = new THREE.HemisphereLight(0xffffff, 0xd8dce4, 0.72);
  scene.add(ambientLight);
  const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.15);
  keyLight.position.set(1400, 2000, 1600);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xdce8fa, 0.55);
  fillLight.position.set(-1200, 700, -1000);
  scene.add(fillLight);

  const cadLights = [ambientLight, keyLight, fillLight];

  const axes = new THREE.AxesHelper(140);
  axes.position.set(0, 1, 0);
  scene.add(axes);

  const edgeLineMat = new THREE.LineBasicMaterial({ color: 0x262b36, transparent: true, opacity: 0.65 });
  const panelEdgeMat = new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.28 });

  const barMaterials = {
    post: new THREE.MeshStandardMaterial({ color: 0x9aa4b2, metalness: 0.58, roughness: 0.32, envMapIntensity: 0.72 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x8b96a6, metalness: 0.56, roughness: 0.34, envMapIntensity: 0.68 }),
    partition: new THREE.MeshStandardMaterial({ color: 0x768292, metalness: 0.52, roughness: 0.38, envMapIntensity: 0.64 }),
    shared: new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.25, roughness: 0.30, envMapIntensity: 0.6 }),
    inactive: new THREE.MeshStandardMaterial({ color: 0x888f98, metalness: 0.32, roughness: 0.48, envMapIntensity: 0.48 }),
  };

  const panelMaterials = {
    slot: new THREE.MeshStandardMaterial({ color: MOUNT_COLORS.slot, transparent: true, opacity: 0.58, roughness: 0.38 }),
    flush: new THREE.MeshStandardMaterial({ color: MOUNT_COLORS.flush, transparent: true, opacity: 0.58, roughness: 0.38 }),
    overlay: new THREE.MeshStandardMaterial({ color: MOUNT_COLORS.overlay, transparent: true, opacity: 0.58, roughness: 0.38 }),
    inactive: new THREE.MeshStandardMaterial({ color: 0x6b6a64, transparent: true, opacity: 0.28, roughness: 0.48 }),
  };

  const handleMaterials = {
    x: new THREE.MeshBasicMaterial({ color: 0xe03c24, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    y: new THREE.MeshBasicMaterial({ color: 0x15803d, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    z: new THREE.MeshBasicMaterial({ color: 0x1d4ed8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    active: new THREE.MeshBasicMaterial({ color: 0xeab308, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
  };
  const railGizmoMaterials = {
    x: new THREE.MeshBasicMaterial({ color: 0xe03c24, side: THREE.DoubleSide, depthTest: false, depthWrite: false }),
    y: new THREE.MeshBasicMaterial({ color: 0x15803d, side: THREE.DoubleSide, depthTest: false, depthWrite: false }),
    z: new THREE.MeshBasicMaterial({ color: 0x1d4ed8, side: THREE.DoubleSide, depthTest: false, depthWrite: false }),
    active: new THREE.MeshBasicMaterial({ color: 0xeab308, side: THREE.DoubleSide, depthTest: false, depthWrite: false }),
    hub: new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false }),
  };
  const gizmoOutlineMat = new THREE.LineBasicMaterial({ color: 0x111111 });
  const gizmoOverlayOutlineMat = new THREE.LineBasicMaterial({ color: 0x111111, depthTest: false, depthWrite: false });

  function makeFlatArrow({
    shaftLen,
    headLen,
    shaftW,
    headW,
    startOff = 0,
    mat,
    outlineMat = gizmoOutlineMat,
    renderOrder = 0,
  }) {
    const hw = shaftW / 2;
    const headHW = headW / 2;
    const pts = [
      new THREE.Vector2(-hw, startOff),
      new THREE.Vector2(hw, startOff),
      new THREE.Vector2(hw, startOff + shaftLen),
      new THREE.Vector2(headHW, startOff + shaftLen),
      new THREE.Vector2(0, startOff + shaftLen + headLen),
      new THREE.Vector2(-headHW, startOff + shaftLen),
      new THREE.Vector2(-hw, startOff + shaftLen),
    ];
    const faceGeo = new THREE.ShapeGeometry(new THREE.Shape(pts));
    const edgeGeo = new THREE.BufferGeometry().setFromPoints(
      pts.map((pt) => new THREE.Vector3(pt.x, pt.y, 0))
    );

    const group = new THREE.Group();
    const meshes = [];
    for (const rotY of [0, Math.PI / 2]) {
      const blade = new THREE.Mesh(faceGeo, mat);
      blade.rotation.y = rotY;
      if (renderOrder) blade.renderOrder = renderOrder;
      const outline = new THREE.LineLoop(edgeGeo, outlineMat);
      outline.rotation.y = rotY;
      if (renderOrder) outline.renderOrder = renderOrder + 1;
      group.add(blade, outline);
      meshes.push(blade);
    }
    return { group, meshes };
  }
  const invisibleHitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });

  const selectedCellMat = new THREE.MeshBasicMaterial({ color: 0x1d4ed8, transparent: true, opacity: 0.14, depthWrite: false });
  const selectedWireMat = new THREE.LineBasicMaterial({ color: 0x1d4ed8 });
  const selectedPanelMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    emissive: 0xa16207,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.78,
    roughness: 0.3,
    side: THREE.DoubleSide,
  });
  const selectedRailMat = new THREE.MeshStandardMaterial({
    color: 0xe03c24,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.4,
    roughness: 0.25,
  });
  const selectedPanelWire = new THREE.LineBasicMaterial({ color: 0x111111 });
  // Merge Cell preview = BLUE
  const mergeCellMat = new THREE.MeshBasicMaterial({ color: 0x1d4ed8, transparent: true, opacity: 0.28, depthWrite: false });
  const mergeCellWire = new THREE.LineBasicMaterial({ color: 0x111111 });

  // Bitonal RED + YELLOW diagonal stripe textures for clashes & invalid previews (less transparent)
  const clashPlaneTex = createBitonalClashTexture({ repeatX: 5, repeatY: 5 });
  const clashPanelTex = createBitonalClashTexture({ repeatX: 4, repeatY: 4 });

  // Split Cell guide plane = BLUE (valid) / RED+YELLOW striped (invalid)
  const previewValidMat = new THREE.MeshBasicMaterial({ color: 0x1d4ed8, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false });
  const previewInvalidMat = new THREE.MeshBasicMaterial({ map: clashPlaneTex, transparent: true, opacity: 0.88, side: THREE.DoubleSide });
  const previewValidWire = new THREE.LineBasicMaterial({ color: 0x111111 });
  const previewInvalidWire = new THREE.LineBasicMaterial({ color: 0x111111 });

  // Add / Delete Sheet opening preview = YELLOW (add) / RED (delete)
  const faceAddMat = new THREE.MeshBasicMaterial({ color: 0xeab308, transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false });
  const faceDelMat = new THREE.MeshBasicMaterial({ color: 0xe03c24, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
  const faceAddWire = new THREE.LineBasicMaterial({ color: 0x111111 });
  const faceDelWire = new THREE.LineBasicMaterial({ color: 0x111111 });

  const otherNodeMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8 });
  const otherNodeSnapMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
  const moveBoxWireMat = new THREE.LineBasicMaterial({ color: 0xfacc15 });
  const snapMarkerSourceMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, depthTest: false });
  const snapMarkerTargetMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, depthTest: false });
  const snapJoinedMat = new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.85, depthTest: false });

  // Active object root (moves as one unit when active object's offset changes)
  const activeRoot = new THREE.Group();
  const extrusionGroup = new THREE.Group();
  const panelGroup = new THREE.Group();
  const flushArmGroup = new THREE.Group();
  const armGizmoGroup = new THREE.Group();
  const cellHitGroup = new THREE.Group();
  const selectionGroup = new THREE.Group();
  const handleGroup = new THREE.Group();
  const objectGizmoGroup = new THREE.Group();
  const railGizmoGroup = new THREE.Group();
  const splitGuideGroup = new THREE.Group();
  const faceHighlightGroup = new THREE.Group();
  const cellHighlightGroup = new THREE.Group();
  const labelGroup = new THREE.Group();
  const dimLabelGroup = new THREE.Group();
  const extrudeGizmoGroup = new THREE.Group();
  const extrudePreviewGroup = new THREE.Group();

  let extrudeGizmoHitMeshes = [];
  let activeExtrudePayload = null;

  const extrudeHandleMat = new THREE.MeshBasicMaterial({
    color: 0x1d4ed8,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  // Extrude Rail -> Panel = YELLOW; Extrude Panel -> Cell = BLUE
  const extrudePanelValidMat = new THREE.MeshBasicMaterial({
    color: 0xeab308,
    transparent: true,
    opacity: 0.4,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const extrudePreviewValidMat = new THREE.MeshBasicMaterial({
    color: 0x1d4ed8,
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const extrudePreviewInvalidMat = new THREE.MeshBasicMaterial({
    map: clashPlaneTex,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
  });
  const extrudeWireValidMat = new THREE.LineBasicMaterial({ color: 0x111111 });
  const extrudeWireInvalidMat = new THREE.LineBasicMaterial({ color: 0x111111 });
  const extrudeGhostRailMat = new THREE.MeshBasicMaterial({
    color: 0xe03c24,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });

  splitGuideGroup.visible = false;
  activeRoot.add(
    extrusionGroup, panelGroup, flushArmGroup, armGizmoGroup, cellHitGroup, selectionGroup,
    handleGroup, objectGizmoGroup, splitGuideGroup, faceHighlightGroup,
    cellHighlightGroup, labelGroup, railGizmoGroup, dimLabelGroup,
    extrudeGizmoGroup, extrudePreviewGroup
  );

  // Inactive objects & world-space snap markers
  const otherObjectsGroup = new THREE.Group();
  const snapOverlayGroup = new THREE.Group();
  scene.add(activeRoot, otherObjectsGroup, snapOverlayGroup);

  const nodeTools = createNodeTools(activeRoot);
  const braceRenderer = createBraceRenderer(activeRoot);
  const studioRenderer = createStudioRenderer(scene, renderer, camera);

  let renderMode = 'cad'; // 'cad' | 'studio'
  let lastValidation = null;
  let gridHelper = null;
  let lastOpts = { slotDepth: 5, clearance: 1, panelThickness: 6 };
  let hasFramedCamera = false;
  let cellHitMeshes = [];
  let panelMeshes = [];
  let labelSprites = [];
  let armHitMeshes = [];
  let armGizmoHitMeshes = [];
  let armGizmoVisuals = new Map();
  let hoveredArmGizmoAxis = null;
  let lastSelectedArm = null; // { panelId, armId }
  let extrusionMeshes = [];

  const armMatScrewed = new THREE.MeshStandardMaterial({ color: 0x0f766e, metalness: 0.45, roughness: 0.32 });
  const armMatScrewless = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.42, roughness: 0.35 });
  const armMatWarn = new THREE.MeshStandardMaterial({ map: clashPlaneTex, roughness: 0.32, metalness: 0.1 });
  const armMatSelected = new THREE.MeshStandardMaterial({ color: 0xe03c24, emissive: 0x7f1d1d, emissiveIntensity: 0.4, roughness: 0.25 });
  const armBoltMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.6, roughness: 0.35 });

  function makeArmDotSpriteMat(selected = false) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.beginPath();
    ctx.arc(32, 32, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = selected ? 9 : 7;
    ctx.strokeStyle = selected ? '#e03c24' : '#111111';
    ctx.stroke();
    if (selected) {
      ctx.beginPath();
      ctx.arc(32, 32, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#e03c24';
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
  }
  const armDotMatNormal = makeArmDotSpriteMat(false);
  const armDotMatSelected = makeArmDotSpriteMat(true);

  function setHoveredArmGizmo(axis) {
    if (hoveredArmGizmoAxis === axis) return;
    hoveredArmGizmoAxis = axis;
    for (const [ax, meshes] of armGizmoVisuals.entries()) {
      const m = ax === axis ? railGizmoMaterials.active : railGizmoMaterials[ax];
      for (const mesh of meshes) mesh.material = m;
    }
  }

  function rebuildArmGizmo() {
    clearGroup(armGizmoGroup);
    armGizmoHitMeshes = [];
    armGizmoVisuals.clear();
    if (!lastTopology || !lastSelectedArm || lastMoveMode || snapSession || drawSession || railDrawSession) return;

    const panel = lastTopology.panels.find(
      (p) => p.id === lastSelectedArm.panelId && p.enabled !== false && p.mount === 'flush'
    );
    const arm = panel?.flushArms?.find((a) => a.id === lastSelectedArm.armId);
    if (!panel || !arm) return;

    const g = computeFlushArmGeometry(panel, arm, lastTopology);
    const axis = g.slideAxis;
    const p = lastTopology.profile || 20;
    const shaftLen = Math.max(15, p * 0.8);
    const headLen = Math.max(9.5, p * 0.48);
    const shaftW = Math.max(3.0, p * 0.15);
    const headW = Math.max(9.5, p * 0.48);
    const halfArm = g.armLen / 2;
    const mat = hoveredArmGizmoAxis === axis ? railGizmoMaterials.active : railGizmoMaterials[axis];
    const vis = [];

    for (const sign of [-1, 1]) {
      const dir = new THREE.Vector3(axis === 'x' ? sign : 0, axis === 'y' ? sign : 0, axis === 'z' ? sign : 0);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);

      const arrowGrp = new THREE.Group();
      arrowGrp.position.set(g.dotPos.x, g.dotPos.y, g.dotPos.z);
      arrowGrp.quaternion.copy(q);

      const startOff = halfArm * 0.45 + 5;
      const flat = makeFlatArrow({
        shaftLen,
        headLen,
        shaftW,
        headW,
        startOff,
        mat,
        outlineMat: gizmoOverlayOutlineMat,
        renderOrder: 32,
      });

      const totalLen = shaftLen + headLen;
      const hitGeo = new THREE.CylinderGeometry(headW * 0.95, headW * 0.95, totalLen + 10, 10);
      const hitMesh = new THREE.Mesh(hitGeo, invisibleHitMat);
      hitMesh.position.y = startOff + totalLen / 2;
      hitMesh.userData = { kind: 'arm-gizmo', panelId: panel.id, armId: arm.id, axis };

      arrowGrp.add(flat.group, hitMesh);
      armGizmoGroup.add(arrowGrp);
      armGizmoHitMeshes.push(hitMesh);
      vis.push(...flat.meshes);
    }
    armGizmoVisuals.set(axis, vis);
  }

  function rebuildFlushArms(topology, validation, selectedArm) {
    clearGroup(flushArmGroup);
    armHitMeshes = [];
    if (!topology?.panels?.length) return;

    const idxOf = (ax) => (ax === 'x' ? 0 : ax === 'y' ? 1 : 2);
    const p = topology.profile || 20;

    for (const panel of topology.panels) {
      if (panel.enabled === false || panel.mount !== 'flush' || !panel.flushArms?.length) continue;
      const isVert = panel.axis === 'x' || panel.axis === 'z';
      for (const arm of panel.flushArms) {
        const g = computeFlushArmGeometry(panel, arm, topology);
        const isSel = Boolean(
          selectedArm && selectedArm.panelId === panel.id && selectedArm.armId === arm.id
        );
        const isUnsafe = isVert && !arm.screwed;

        const dims = [0, 0, 0];
        dims[idxOf(g.slideAxis)] = g.armLen;
        dims[idxOf(g.inwardAxis)] = g.ledgeDepth;
        dims[idxOf(g.normalAxis)] = g.ledgeThick;

        const bodyMat = isSel
          ? armMatSelected
          : isUnsafe
            ? armMatWarn
            : arm.screwed
              ? armMatScrewed
              : armMatScrewless;

        const bodyGeo = new THREE.BoxGeometry(...dims);
        const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
        bodyMesh.position.set(g.center.x, g.center.y, g.center.z);
        bodyMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo), edgeLineMat));
        bodyMesh.userData = { kind: 'flush-arm', panelId: panel.id, armId: arm.id };
        flushArmGroup.add(bodyMesh);

        // Slot lip hugging the rail face
        const lipDims = [0, 0, 0];
        lipDims[idxOf(g.slideAxis)] = g.armLen;
        lipDims[idxOf(g.inwardAxis)] = 2.6;
        lipDims[idxOf(g.normalAxis)] = Math.max(8, p * 0.45);
        const lipGeo = new THREE.BoxGeometry(...lipDims);
        const lipMesh = new THREE.Mesh(lipGeo, bodyMat);
        const lipPos = { ...g.center };
        lipPos[g.inwardAxis] = g.railFaceCoord + g.inwardSign * 1.3;
        lipPos[g.normalAxis] = panel.coord;
        lipMesh.position.set(lipPos.x, lipPos.y, lipPos.z);
        lipMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(lipGeo), edgeLineMat));
        flushArmGroup.add(lipMesh);

        if (arm.screwed) {
          const boltGeo = new THREE.CylinderGeometry(2.3, 2.3, g.ledgeThick + 1.8, 12);
          if (g.normalAxis === 'x') boltGeo.rotateZ(Math.PI / 2);
          else if (g.normalAxis === 'z') boltGeo.rotateX(Math.PI / 2);
          const bolt = new THREE.Mesh(boltGeo, armBoltMat);
          bolt.position.set(g.center.x, g.center.y, g.center.z);
          flushArmGroup.add(bolt);
        }

        // Crisp white selectable dot on each arm
        const dotSprite = new THREE.Sprite(isSel ? armDotMatSelected : armDotMatNormal);
        dotSprite.userData = { sharedSprite: true, kind: 'flush-arm', panelId: panel.id, armId: arm.id };
        const dotSize = isSel ? Math.max(15, p * 0.78) : Math.max(12, p * 0.62);
        dotSprite.scale.set(dotSize, dotSize, 1);
        dotSprite.position.set(g.dotPos.x, g.dotPos.y, g.dotPos.z);
        dotSprite.renderOrder = 25;
        flushArmGroup.add(dotSprite);

        // Generous invisible hit box covering arm + white dot for effortless clicking
        const hitDims = [0, 0, 0];
        hitDims[idxOf(g.slideAxis)] = Math.max(g.armLen + 10, 28);
        hitDims[idxOf(g.inwardAxis)] = Math.max(g.ledgeDepth + 12, 22);
        hitDims[idxOf(g.normalAxis)] = Math.max(p + 6, 24);
        const hitMesh = new THREE.Mesh(new THREE.BoxGeometry(...hitDims), invisibleHitMat);
        hitMesh.position.set(g.dotPos.x, g.dotPos.y, g.dotPos.z);
        hitMesh.userData = { kind: 'flush-arm', panelId: panel.id, armId: arm.id };
        flushArmGroup.add(hitMesh);
        armHitMeshes.push(hitMesh);
      }
    }
  }
  let selectedRailIds = [];
  let selectedRailMidpoint = null;
  let handleHitMeshes = [];
  let handleVisuals = new Map();
  let objectGizmoHitMeshes = [];
  let objectGizmoVisuals = new Map();
  let railGizmoHitMeshes = [];
  let railGizmoVisuals = new Map();
  let hoveredRailGizmoAxis = null;
  const marqueeEl = document.createElement('div');
  Object.assign(marqueeEl.style, {
    position: 'fixed',
    border: '1px solid #1d4ed8',
    background: 'rgba(29, 78, 216, 0.12)',
    pointerEvents: 'none',
    zIndex: '999',
    display: 'none',
  });
  document.body.appendChild(marqueeEl);
  let marqueeState = null;
  let otherObjectHitMeshes = [];
  let otherNodeHitMeshes = [];

  let hoveredHandleKey = null;
  let hoveredGizmoAxis = null;
  let previewPlaneMesh = null;
  let currentGuideMeta = null;

  let lastTopology = null;
  let lastOffset = { x: 0, y: 0, z: 0 };
  let lastOtherObjects = [];
  let lastMoveMode = false;
  let lastSelCellId = null;
  let lastSelPanelId = null;

  let dragState = null;
  let drawSession = null;
  let railDrawSession = null;
  let snapSession = null; // { step: 'source' | 'target', sourceNode: null | node, hoveredTarget: null }
  let liveSnapRingPos = null;

  function computeWorldBounds() {
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    const include = (topo, off) => {
      if (!topo?.bounds) return;
      minX = Math.min(minX, off.x);
      maxX = Math.max(maxX, off.x + topo.bounds.width);
      minY = Math.min(minY, off.y);
      maxY = Math.max(maxY, off.y + topo.bounds.height);
      minZ = Math.min(minZ, off.z);
      maxZ = Math.max(maxZ, off.z + topo.bounds.depth);
    };

    include(lastTopology, lastOffset);
    for (const o of lastOtherObjects) include(o.topology, o.offset || { x: 0, y: 0, z: 0 });

    if (!Number.isFinite(minX)) {
      return { minX: 0, maxX: 600, minY: 0, maxY: 800, minZ: 0, maxZ: 400 };
    }
    return { minX, maxX, minY, maxY, minZ, maxZ };
  }

  function resetCamera() {
    const wb = computeWorldBounds();
    const cx = (wb.minX + wb.maxX) / 2;
    const cy = (wb.minY + wb.maxY) / 2;
    const cz = (wb.minZ + wb.maxZ) / 2;
    const span = Math.max(wb.maxX - wb.minX, wb.maxY - wb.minY, wb.maxZ - wb.minZ, 400);
    const dist = span * 1.55;
    camera.position.set(cx + dist * 0.72, cy + dist * 0.45, cz + dist * 0.85);
    controls.target.set(cx, cy, cz);
    controls.update();
  }

  function updateGrid() {
    if (gridHelper) {
      scene.remove(gridHelper);
      gridHelper.geometry.dispose();
    }
    const wb = computeWorldBounds();
    const span = Math.max(wb.maxX - wb.minX, wb.maxZ - wb.minZ, 600);
    const size = Math.ceil((span * 2.6) / 200) * 200;
    gridHelper = new THREE.GridHelper(size, 24, 0xbab7ac, 0xd8d5cc);
    gridHelper.position.set((wb.minX + wb.maxX) / 2, 0, (wb.minZ + wb.maxZ) / 2);
    gridHelper.visible = renderMode !== 'studio';
    scene.add(gridHelper);
  }

  function setHoveredHandle(nextKey) {
    if (hoveredHandleKey === nextKey) return;
    hoveredHandleKey = nextKey;
    for (const [key, entry] of handleVisuals.entries()) {
      const mat = key === hoveredHandleKey ? handleMaterials.active : handleMaterials[entry.axis];
      for (const m of entry.meshes) m.material = mat;
    }
  }

  function setHoveredGizmo(nextAxis) {
    if (hoveredGizmoAxis === nextAxis) return;
    hoveredGizmoAxis = nextAxis;
    for (const [axis, entry] of objectGizmoVisuals.entries()) {
      const mat = axis === hoveredGizmoAxis ? handleMaterials.active : handleMaterials[axis];
      for (const m of entry.meshes) m.material = mat;
    }
  }

  function rebuildSnapOverlays() {
    clearGroup(snapOverlayGroup);

    // 1. Show emerald markers on nodes already snapped between active object and other objects
    if (lastTopology && lastOtherObjects.length > 0) {
      const otherNodes = [];
      for (const o of lastOtherObjects) {
        const off = o.offset || { x: 0, y: 0, z: 0 };
        for (const n of o.topology.nodes) {
          otherNodes.push({ x: n.x + off.x, y: n.y + off.y, z: n.z + off.z });
        }
      }
      for (const n of lastTopology.nodes) {
        const wx = n.x + lastOffset.x;
        const wy = n.y + lastOffset.y;
        const wz = n.z + lastOffset.z;
        const touching = otherNodes.some(
          (on) => Math.hypot(on.x - wx, on.y - wy, on.z - wz) < 1.5
        );
        if (touching) {
          const geo = new THREE.OctahedronGeometry(9, 0);
          const mesh = new THREE.Mesh(geo, snapJoinedMat);
          mesh.position.set(wx, wy, wz);
          mesh.renderOrder = 25;
          snapOverlayGroup.add(mesh);
        }
      }
    }

    // 2. Live magnetic snap indicator during Move Object drag
    if (liveSnapRingPos) {
      const geo = new THREE.SphereGeometry(14, 16, 12);
      const mesh = new THREE.Mesh(geo, snapMarkerTargetMat);
      mesh.position.set(liveSnapRingPos.x, liveSnapRingPos.y, liveSnapRingPos.z);
      mesh.renderOrder = 28;
      snapOverlayGroup.add(mesh);
    }

    // 3. Snap Node -> Node session markers
    if (snapSession?.sourceNode) {
      const sn = snapSession.sourceNode;
      const geo = new THREE.SphereGeometry(12, 16, 12);
      const mesh = new THREE.Mesh(geo, snapMarkerSourceMat);
      mesh.position.set(sn.x + lastOffset.x, sn.y + lastOffset.y, sn.z + lastOffset.z);
      mesh.renderOrder = 28;
      snapOverlayGroup.add(mesh);
    }
    if (snapSession?.hoveredTarget) {
      const tp = snapSession.hoveredTarget.worldPos;
      const geo = new THREE.SphereGeometry(13, 16, 12);
      const mesh = new THREE.Mesh(geo, snapMarkerTargetMat);
      mesh.position.set(tp.x, tp.y, tp.z);
      mesh.renderOrder = 28;
      snapOverlayGroup.add(mesh);
    }
  }

  function setHoveredRailGizmo(nextAxis) {
    if (hoveredRailGizmoAxis === nextAxis) return;
    hoveredRailGizmoAxis = nextAxis;
    for (const [axis, entry] of railGizmoVisuals.entries()) {
      const mat = axis === hoveredRailGizmoAxis ? railGizmoMaterials.active : railGizmoMaterials[axis];
      for (const m of entry.meshes) m.material = mat;
    }
  }

  function rebuildRailGizmo() {
    clearGroup(railGizmoGroup);
    railGizmoHitMeshes = [];
    railGizmoVisuals.clear();
    if (!selectedRailMidpoint || selectedRailIds.length === 0 || lastMoveMode || snapSession || drawSession || railDrawSession) {
      return;
    }

    const p = lastTopology?.profile || 20;
    const shaftLen = Math.max(22, p * 1.15);
    const headLen = Math.max(11, p * 0.56);
    const shaftW = Math.max(3.2, p * 0.16);
    const headW = Math.max(10, p * 0.5);
    const hubSize = Math.max(6, p * 0.3);
    const startOff = hubSize * 0.5;
    const up = new THREE.Vector3(0, 1, 0);

    railGizmoGroup.position.copy(selectedRailMidpoint);

    // Flat Swiss center hub (white square with crisp black perimeter)
    const hubGeo = new THREE.BoxGeometry(hubSize, hubSize, hubSize);
    const hub = new THREE.Mesh(hubGeo, railGizmoMaterials.hub);
    hub.renderOrder = 40;
    const hubEdges = new THREE.LineSegments(new THREE.EdgesGeometry(hubGeo), gizmoOverlayOutlineMat);
    hubEdges.renderOrder = 41;
    railGizmoGroup.add(hub, hubEdges);

    const defs = [
      { axis: 'x', dir: [1, 0, 0] },
      { axis: 'y', dir: [0, 1, 0] },
      { axis: 'z', dir: [0, 0, 1] },
    ];

    for (const def of defs) {
      const mat = def.axis === hoveredRailGizmoAxis ? railGizmoMaterials.active : railGizmoMaterials[def.axis];
      const arrow = new THREE.Group();
      arrow.quaternion.setFromUnitVectors(up, new THREE.Vector3(...def.dir));

      const flat = makeFlatArrow({
        shaftLen,
        headLen,
        shaftW,
        headW,
        startOff,
        mat,
        outlineMat: gizmoOverlayOutlineMat,
        renderOrder: 40,
      });

      const totalLen = shaftLen + headLen;
      const hitMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(headW * 0.95, headW * 0.95, totalLen + 12, 10),
        invisibleHitMat
      );
      hitMesh.position.y = startOff + totalLen / 2;
      hitMesh.userData = { kind: 'rail-gizmo', axis: def.axis };

      arrow.add(flat.group, hitMesh);
      railGizmoGroup.add(arrow);
      railGizmoHitMeshes.push(hitMesh);
      railGizmoVisuals.set(def.axis, { meshes: flat.meshes });
    }
  }


  function rebuildExtrudeGizmo() {
    clearGroup(extrudeGizmoGroup);
    extrudeGizmoHitMeshes = [];

    if (!lastTopology || lastMoveMode || snapSession || drawSession || railDrawSession || dragState) {
      return;
    }

    const p = lastTopology.profile || 20;
    const up = new THREE.Vector3(0, 1, 0);

    // Mode A: 1 Rail selected → 4 flat perpendicular blue extrude arrows (Rail → Panel)
    if (selectedRailIds.length === 1) {
      const edge = lastTopology.edges.find((e) => e.id === selectedRailIds[0]);
      if (!edge) return;
      const nodeMap = new Map(lastTopology.nodes.map((n) => [n.id, n]));
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      if (!a || !b) return;

      const railAxis = edge.axis;
      const perpAxes = ['x', 'y', 'z'].filter((k) => k !== railAxis);
      const r0 = Math.min(a[railAxis], b[railAxis]);
      const r1 = Math.max(a[railAxis], b[railAxis]);

      // Offset along the rail away from the center RGB move hub
      const alongOffset = Math.min((r1 - r0) * 0.25, Math.max(38, p * 1.9));
      const basePos = new THREE.Vector3(
        (a.x + b.x) / 2,
        (a.y + b.y) / 2,
        (a.z + b.z) / 2
      );
      basePos[railAxis] -= alongOffset;

      const radialStart = p * 0.72;
      const shaftLen = Math.max(12, p * 0.62);
      const headLen = Math.max(9, p * 0.46);
      const shaftW = Math.max(3.2, p * 0.16);
      const headW = Math.max(9.5, p * 0.48);

      for (const dirAxis of perpAxes) {
        for (const sign of [1, -1]) {
          const dirVec = new THREE.Vector3(
            dirAxis === 'x' ? sign : 0,
            dirAxis === 'y' ? sign : 0,
            dirAxis === 'z' ? sign : 0
          );

          const group = new THREE.Group();
          group.position.copy(basePos);
          group.quaternion.setFromUnitVectors(up, dirVec);

          const flat = makeFlatArrow({
            shaftLen,
            headLen,
            shaftW,
            headW,
            startOff: radialStart,
            mat: extrudeHandleMat,
            outlineMat: gizmoOverlayOutlineMat,
            renderOrder: 32,
          });

          const totalLen = shaftLen + headLen;
          const hitMesh = new THREE.Mesh(
            new THREE.CylinderGeometry(headW * 0.95, headW * 0.95, totalLen + 12, 10),
            invisibleHitMat
          );
          hitMesh.position.y = radialStart + totalLen / 2;
          hitMesh.userData = {
            kind: 'extrude-rail',
            edgeId: edge.id,
            railAxis,
            dirAxis,
            sign,
          };

          group.add(flat.group, hitMesh);
          extrudeGizmoGroup.add(group);
          extrudeGizmoHitMeshes.push(hitMesh);
        }
      }
      return;
    }

    // Mode B: 1 Panel selected → 2 flat push/pull normal arrows (Panel → Cell)
    if (lastSelPanelId && selectedRailIds.length === 0) {
      const panel = lastTopology.panels.find((pn) => pn.id === lastSelPanelId && pn.enabled !== false);
      if (!panel) return;

      const { cx, cy, cz, dims } = computePanelBox(panel, lastTopology, lastOpts);
      const axisIdx = panel.axis === 'x' ? 0 : panel.axis === 'y' ? 1 : 2;
      const halfThick = (dims[axisIdx] || 6) / 2;
      const startOff = halfThick + 8;
      const shaftLen = Math.max(18, p * 0.92);
      const headLen = Math.max(10, p * 0.52);
      const shaftW = Math.max(3.2, p * 0.16);
      const headW = Math.max(10, p * 0.5);

      for (const sign of [1, -1]) {
        const dirVec = new THREE.Vector3(
          panel.axis === 'x' ? sign : 0,
          panel.axis === 'y' ? sign : 0,
          panel.axis === 'z' ? sign : 0
        );

        const arrow = new THREE.Group();
        arrow.position.set(cx, cy, cz);
        arrow.quaternion.setFromUnitVectors(up, dirVec);

        const flat = makeFlatArrow({
          shaftLen,
          headLen,
          shaftW,
          headW,
          startOff,
          mat: extrudeHandleMat,
          outlineMat: gizmoOverlayOutlineMat,
          renderOrder: 32,
        });

        const totalLen = shaftLen + headLen;
        const hitMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(headW * 0.95, headW * 0.95, totalLen + 12, 10),
          invisibleHitMat
        );
        hitMesh.position.y = startOff + totalLen / 2;
        hitMesh.userData = {
          kind: 'extrude-panel',
          panelId: panel.id,
          axis: panel.axis,
          sign,
        };

        arrow.add(flat.group, hitMesh);
        extrudeGizmoGroup.add(arrow);
        extrudeGizmoHitMeshes.push(hitMesh);
      }
    }
  }

  function renderRailExtrudePreview(payload, distance) {
    clearGroup(extrudePreviewGroup);
    if (!payload) return;

    const { railAxis, dirAxis, normalAxis, r0, r1, dStart, normalCoord, profile: p } = payload;
    const absDist = Math.abs(distance);
    const valid = absDist >= p * 2;
    if (absDist < 1) return;

    const dEnd = dStart + distance;
    const d0 = Math.min(dStart, dEnd);
    const d1 = Math.max(dStart, dEnd);
    const spanR = Math.max(4, r1 - r0);
    const spanD = Math.max(4, d1 - d0);

    const dims = [6, 6, 6];
    const axisIdx = { x: 0, y: 1, z: 2 };
    dims[axisIdx[railAxis]] = Math.max(4, spanR - p);
    dims[axisIdx[dirAxis]] = Math.max(4, spanD - p);

    const center = { x: 0, y: 0, z: 0 };
    center[railAxis] = (r0 + r1) / 2;
    center[dirAxis] = (d0 + d1) / 2;
    center[normalAxis] = normalCoord;

    const sheetGeo = new THREE.BoxGeometry(...dims);
    const sheetMesh = new THREE.Mesh(
      sheetGeo,
      valid ? extrudePanelValidMat : extrudePreviewInvalidMat
    );
    sheetMesh.position.set(center.x, center.y, center.z);
    sheetMesh.add(
      new THREE.LineSegments(
        new THREE.EdgesGeometry(sheetGeo),
        valid ? extrudeWireValidMat : extrudeWireInvalidMat
      )
    );
    extrudePreviewGroup.add(sheetMesh);

    // 3 ghost perimeter rails (opposite rail + 2 perpendicular side rails)
    const addGhostBar = (barAxis, posMap, len) => {
      const bDims = [p, p, p];
      bDims[axisIdx[barAxis]] = Math.max(p, len);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(...bDims), extrudeGhostRailMat);
      bar.position.set(posMap.x, posMap.y, posMap.z);
      extrudePreviewGroup.add(bar);
    };

    const oppPos = { [railAxis]: (r0 + r1) / 2, [dirAxis]: dEnd, [normalAxis]: normalCoord };
    addGhostBar(railAxis, oppPos, spanR + p);

    const side1Pos = { [railAxis]: r0, [dirAxis]: (d0 + d1) / 2, [normalAxis]: normalCoord };
    const side2Pos = { [railAxis]: r1, [dirAxis]: (d0 + d1) / 2, [normalAxis]: normalCoord };
    addGhostBar(dirAxis, side1Pos, spanD + p);
    addGhostBar(dirAxis, side2Pos, spanD + p);
  }

  function renderPanelExtrudePreview(payload, distance) {
    clearGroup(extrudePreviewGroup);
    if (!payload) return;

    const { axis, coord, bounds, profile: p } = payload;
    const absDist = Math.abs(distance);
    const valid = absDist >= p * 2;
    if (absDist < 1) return;

    const b = {
      ...bounds,
      [`${axis}0`]: Math.min(coord, coord + distance),
      [`${axis}1`]: Math.max(coord, coord + distance),
    };

    const sx = Math.max(4, b.x1 - b.x0);
    const sy = Math.max(4, b.y1 - b.y0);
    const sz = Math.max(4, b.z1 - b.z0);
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    const cz = (b.z0 + b.z1) / 2;

    const boxGeo = new THREE.BoxGeometry(sx, sy, sz);
    const boxMesh = new THREE.Mesh(
      boxGeo,
      valid ? extrudePreviewValidMat : extrudePreviewInvalidMat
    );
    boxMesh.position.set(cx, cy, cz);
    boxMesh.add(
      new THREE.LineSegments(
        new THREE.EdgesGeometry(boxGeo),
        valid ? extrudeWireValidMat : extrudeWireInvalidMat
      )
    );
    extrudePreviewGroup.add(boxMesh);
  }

  function rebuildObjectGizmo(topology, show) {
    clearGroup(objectGizmoGroup);
    objectGizmoHitMeshes = [];
    objectGizmoVisuals.clear();
    if (!topology || !show) return;

    const { width: w, height: h, depth: d } = topology.bounds;
    const p = topology.profile;

    // Gold selection outline around active object
    const boxGeo = new THREE.BoxGeometry(w + 6, h + 6, d + 6);
    const wire = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), moveBoxWireMat);
    wire.position.set(w / 2, h / 2, d / 2);
    objectGizmoGroup.add(wire);

    const shaftLen = Math.max(26, p * 1.35);
    const headLen = Math.max(13, p * 0.66);
    const shaftW = Math.max(3.8, p * 0.19);
    const headW = Math.max(12, p * 0.6);
    const gap = 14;
    const up = new THREE.Vector3(0, 1, 0);

    const defs = [
      { axis: 'x', pos: [w + gap, h / 2, d / 2], dir: [1, 0, 0] },
      { axis: 'y', pos: [w / 2, h + gap, d / 2], dir: [0, 1, 0] },
      { axis: 'z', pos: [w / 2, h / 2, d + gap], dir: [0, 0, 1] },
    ];

    for (const def of defs) {
      const mat = def.axis === hoveredGizmoAxis ? handleMaterials.active : handleMaterials[def.axis];
      const arrow = new THREE.Group();
      arrow.position.set(...def.pos);
      arrow.quaternion.setFromUnitVectors(up, new THREE.Vector3(...def.dir));

      const flat = makeFlatArrow({
        shaftLen,
        headLen,
        shaftW,
        headW,
        mat,
        outlineMat: gizmoOutlineMat,
      });

      const totalLen = shaftLen + headLen;
      const hitMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(headW * 0.95, headW * 0.95, totalLen + 16, 10),
        invisibleHitMat
      );
      hitMesh.position.y = totalLen / 2;
      hitMesh.userData = { kind: 'obj-gizmo', axis: def.axis };

      arrow.add(flat.group, hitMesh);
      objectGizmoGroup.add(arrow);
      objectGizmoHitMeshes.push(hitMesh);
      objectGizmoVisuals.set(def.axis, { meshes: flat.meshes });
    }
  }

  function rebuildOtherObjects(otherObjects) {
    clearGroup(otherObjectsGroup);
    otherObjectHitMeshes = [];
    otherNodeHitMeshes = [];

    for (const obj of otherObjects || []) {
      const topo = obj.topology;
      const off = obj.offset || { x: 0, y: 0, z: 0 };
      const grp = new THREE.Group();
      grp.position.set(off.x, off.y, off.z);

      const nodeMap = new Map(topo.nodes.map((n) => [n.id, n]));

      for (const edge of topo.edges) {
        const a = nodeMap.get(edge.from);
        const b = nodeMap.get(edge.to);
        const p = edge.profile;
        const dims =
          edge.axis === 'x' ? [edge.cutLength, p, p] :
          edge.axis === 'y' ? [p, edge.cutLength, p] :
                              [p, p, edge.cutLength];
        const geo = new THREE.BoxGeometry(...dims);
        const mesh = new THREE.Mesh(geo, barMaterials.inactive);
        const pos = edge.center || { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.userData = { kind: 'other-object', objectId: obj.id };
        mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeLineMat));
        grp.add(mesh);
        otherObjectHitMeshes.push(mesh);
      }

      if (panelGroup.visible) {
        for (const panel of topo.panels) {
          if (panel.enabled === false) continue;
          const { cx, cy, cz, dims } = computePanelBox(panel, topo, lastOpts);
          const geo = new THREE.BoxGeometry(...dims);
          const mesh = new THREE.Mesh(geo, panelMaterials.inactive);
          mesh.position.set(cx, cy, cz);
          mesh.userData = { kind: 'other-object', objectId: obj.id };
          mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), panelEdgeMat));
          grp.add(mesh);
          otherObjectHitMeshes.push(mesh);
        }
      }

      // Clickable target nodes on inactive objects (brightened during Snap Node -> Node)
      const nMat = snapSession?.step === 'target' ? otherNodeSnapMat : otherNodeMat;
      const visRadius = snapSession?.step === 'target' ? 8.5 : 4.5;
      for (const node of topo.nodes) {
        const vis = new THREE.Mesh(new THREE.SphereGeometry(visRadius, 10, 10), nMat);
        vis.position.set(node.x, node.y, node.z);
        vis.renderOrder = 24;
        grp.add(vis);

        const hit = new THREE.Mesh(new THREE.SphereGeometry(18, 8, 8), invisibleHitMat);
        hit.position.set(node.x, node.y, node.z);
        hit.userData = {
          kind: 'other-node',
          objectId: obj.id,
          objectName: obj.name,
          nodeId: node.id,
          worldPos: { x: node.x + off.x, y: node.y + off.y, z: node.z + off.z },
        };
        grp.add(hit);
        otherNodeHitMeshes.push(hit);
      }

      // Name badge floating above each inactive object
      const cv = makeBadgeCanvas(
        220, 68, 0,
        '#ffffff',
        '#111111',
        obj.name,
        'bold 30px "Helvetica Neue", Helvetica, sans-serif',
        '#111111'
      );
      const sp = makeSprite(cv, 96, 18);
      sp.position.set(topo.bounds.width / 2, topo.bounds.height + 36, topo.bounds.depth / 2);
      grp.add(sp);

      otherObjectsGroup.add(grp);
    }
  }

  function rebuildFaceHandles(topology, cell, activeKey = null) {
    clearGroup(handleGroup);
    handleHitMeshes = [];
    handleVisuals.clear();
    if (!cell || lastMoveMode || snapSession || drawSession || railDrawSession) return;

    const b = cell.bounds;
    const p = topology.profile;
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    const cz = (b.z0 + b.z1) / 2;

    const shaftLen = Math.max(15, p * 0.8);
    const headLen = Math.max(10, p * 0.52);
    const shaftW = Math.max(3.2, p * 0.16);
    const headW = Math.max(10, p * 0.5);
    const baseOffset = p * 0.55;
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

      const flat = makeFlatArrow({
        shaftLen,
        headLen,
        shaftW,
        headW,
        mat,
        outlineMat: gizmoOutlineMat,
      });

      const totalLen = shaftLen + headLen;
      const hitMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(headW * 0.95, headW * 0.95, totalLen + 12, 10),
        invisibleHitMat
      );
      hitMesh.position.y = totalLen / 2;
      hitMesh.userData = { kind: 'handle', key, cellId: cell.id, axis: def.axis, side: def.side, coord: def.coord };

      arrow.add(flat.group, hitMesh);
      handleGroup.add(arrow);
      handleHitMeshes.push(hitMesh);
      handleVisuals.set(key, { axis: def.axis, meshes: flat.meshes });
    }
  }

  function rebuildLabels(topology, selectedCellId, selectedPanelId) {
    clearLabels(labelGroup);
    clearLabels(dimLabelGroup);
    labelSprites = [];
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
        128, 88, 0,
        isSel ? '#1d4ed8' : '#eef3fe',
        '#111111',
        txt,
        `bold ${txt.length > 3 ? 32 : 40}px "Helvetica Neue", Helvetica, sans-serif`,
        isSel ? '#ffffff' : '#111111'
      );
      const sp = makeSprite(cv, cellBadgeW, 20);
      sp.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      sp.userData = { kind: 'label', targetKind: 'cell', id: cell.id };
      labelGroup.add(sp);
      labelSprites.push(sp);
    }

    if (panelGroup.visible) {
      for (const panel of topology.panels) {
        if (panel.enabled === false) continue;
        const { cx, cy, cz } = computePanelBox(panel, topology, lastOpts);
        const isSel = panel.id === selectedPanelId;
        const txt = panel.label || panel.id;
        const cv = makeBadgeCanvas(
          128, 88, 0,
          isSel ? '#eab308' : '#fefbe8',
          '#111111',
          txt,
          `bold ${txt.length > 3 ? 32 : 40}px "Helvetica Neue", Helvetica, sans-serif`,
          '#111111'
        );
        const sp = makeSprite(cv, panelBadgeW, 20);
        sp.position.set(cx, cy, cz);
        sp.userData = { kind: 'label', targetKind: 'panel', id: panel.id };
        labelGroup.add(sp);
        labelSprites.push(sp);
      }
    }

    if (selectedCellId && !lastMoveMode) {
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
        const font = 'bold 34px "Helvetica Neue", Helvetica, sans-serif';

        const wSp = makeSprite(makeBadgeCanvas(240, 72, 0, '#eef3fe', '#111111', `W ${cw}`, font, '#111111'), dimBadgeW, 25);
        wSp.position.set(cx, b.y1 + p * 0.65, b.z1 + p * 0.65);
        const hSp = makeSprite(makeBadgeCanvas(240, 72, 0, '#eef3fe', '#111111', `H ${ch}`, font, '#111111'), dimBadgeW, 25);
        hSp.position.set(b.x0 - p * 0.75, cy, b.z1 + p * 0.65);
        const dSp = makeSprite(makeBadgeCanvas(240, 72, 0, '#eef3fe', '#111111', `D ${cd}`, font, '#111111'), dimBadgeW, 25);
        dSp.position.set(b.x1 + p * 0.75, b.y1 + p * 0.65, cz);

        dimLabelGroup.add(wSp, hSp, dSp);
      }
    }
  }

  function highlightOpening(topology, opening, mode = 'add') {
    clearGroup(faceHighlightGroup);
    if (!topology || !opening?.bounds) return;

    const b = opening.bounds;
    const p = topology.profile;
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    const cz = (b.z0 + b.z1) / 2;

    let dims;
    if (opening.axis === 'x') dims = [10, Math.max(8, b.y1 - b.y0 - p), Math.max(8, b.z1 - b.z0 - p)];
    else if (opening.axis === 'y') dims = [Math.max(8, b.x1 - b.x0 - p), 10, Math.max(8, b.z1 - b.z0 - p)];
    else dims = [Math.max(8, b.x1 - b.x0 - p), Math.max(8, b.y1 - b.y0 - p), 10];

    const geo = new THREE.BoxGeometry(...dims);
    const mesh = new THREE.Mesh(geo, mode === 'delete' ? faceDelMat : faceAddMat);
    mesh.position.set(cx, cy, cz);
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), mode === 'delete' ? faceDelWire : faceAddWire));
    faceHighlightGroup.add(mesh);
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

  function highlightCell(topology, cellId) {
    clearGroup(cellHighlightGroup);
    if (!topology || !cellId) return;
    const cell = topology.cells.find((c) => c.id === cellId);
    if (!cell) return;
    const b = cell.bounds;
    const p = topology.profile;
    const geo = new THREE.BoxGeometry(
      Math.max(6, b.x1 - b.x0 - p),
      Math.max(6, b.y1 - b.y0 - p),
      Math.max(6, b.z1 - b.z0 - p)
    );
    const mesh = new THREE.Mesh(geo, mergeCellMat);
    mesh.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), mergeCellWire));
    cellHighlightGroup.add(mesh);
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

      rebuildFaceHandles(topology, selectedPanelId ? null : cell, activeHandleKey);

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

    rebuildObjectGizmo(topology, lastMoveMode && !snapSession && !drawSession && !railDrawSession);
    rebuildLabels(topology, selectedCellId, selectedPanelId);
    rebuildExtrudeGizmo();
  }

  function renderModel(
    topology,
    {
      selectedCellId,
      selectedPanelId = null,
      preview,
      slotDepth = 5,
      clearance = 1,
      panelThickness = 6,
      validation = null,
      offset = { x: 0, y: 0, z: 0 },
      otherObjects = [],
      moveMode = false,
      selectedArm = null,
    } = {}
  ) {
    lastTopology = topology;
    lastOffset = { x: offset.x || 0, y: offset.y || 0, z: offset.z || 0 };
    lastOtherObjects = otherObjects || [];
    lastMoveMode = Boolean(moveMode);
    lastSelCellId = selectedCellId;
    lastSelPanelId = selectedPanelId;
    lastSelectedArm = selectedArm;
    lastValidation = validation;
    lastOpts = { slotDepth, clearance, panelThickness };

    const footLift = getTopologyFootLiftMm(topology);
    activeRoot.position.set(lastOffset.x, lastOffset.y + footLift, lastOffset.z);
    activeRoot.updateMatrixWorld(true);

    updateGrid();

    if (!hasFramedCamera) {
      resetCamera();
      hasFramedCamera = true;
    }

    clearGroup(extrusionGroup);
    extrusionMeshes = [];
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
      mesh.userData = { kind: 'rail', id: edge.id, axis: edge.axis };
      extrusionMeshes.push(mesh);
      extrusionGroup.add(mesh);
    }

    const overlayLayouts = resolveOverlayLayouts(topology, { clearance });
    lastOpts = { slotDepth, clearance, panelThickness, overlayLayouts };

    clearGroup(panelGroup);
    panelMeshes = [];
    for (const panel of topology.panels) {
      if (panel.enabled === false) continue;
      const { cx, cy, cz, dims, cut } = computePanelBox(panel, topology, lastOpts);
      const isClash = validation?.collidingPanelIds?.has(panel.id);
      let mat = panelMaterials[panel.mount] || panelMaterials.flush;
      if (isClash) {
        mat = new THREE.MeshStandardMaterial({
          map: clashPanelTex,
          transparent: true,
          opacity: 0.94,
          roughness: 0.35,
          metalness: 0.05,
        });
      } else if (cut.category !== 'unassigned') {
        const isXray = panelMaterials.flush.opacity < 0.4;
        mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(cut.colorHex),
          transparent: cut.opacity < 0.99 || isXray,
          opacity: isXray ? Math.min(0.28, cut.opacity) : cut.opacity,
          roughness: cut.finish === 'gloss' ? 0.12 : cut.finish === 'frosted' ? 0.55 : 0.45,
          metalness: 0.05,
        });
      }
      const geo =
        panel.filletMm > 0
          ? (() => {
              const r = Math.min(panel.filletMm, Math.min(dims[0], dims[1], dims[2]) > 0 ? 999 : 0);
              const uLen = panel.axis === 'x' ? dims[2] : dims[0];
              const vLen = panel.axis === 'y' ? dims[2] : dims[1];
              const thick = panel.axis === 'x' ? dims[0] : panel.axis === 'y' ? dims[1] : dims[2];
              const cr = Math.min(r, uLen / 2 - 0.5, vLen / 2 - 0.5);
              if (cr <= 0.2) return new THREE.BoxGeometry(...dims);
              const hw = uLen / 2, hh = vLen / 2;
              const sh = new THREE.Shape();
              sh.moveTo(-hw + cr, -hh);
              sh.lineTo(hw - cr, -hh);
              sh.quadraticCurveTo(hw, -hh, hw, -hh + cr);
              sh.lineTo(hw, hh - cr);
              sh.quadraticCurveTo(hw, hh, hw - cr, hh);
              sh.lineTo(-hw + cr, hh);
              sh.quadraticCurveTo(-hw, hh, -hw, hh - cr);
              sh.lineTo(-hw, -hh + cr);
              sh.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
              const eg = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false, curveSegments: 8 });
              eg.translate(0, 0, -thick / 2);
              if (panel.axis === 'x') eg.rotateY(Math.PI / 2);
              else if (panel.axis === 'y') eg.rotateX(Math.PI / 2);
              return eg;
            })()
          : new THREE.BoxGeometry(...dims);
      const mesh = new THREE.Mesh(geo, mat);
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
      const inset2 = Math.min(p, 8); // 4 mm inset per side: sits strictly behind any front panel (>=1.5 mm) while covering cell opening cleanly
      const geo = new THREE.BoxGeometry(
        Math.max(4, b.x1 - b.x0 - inset2),
        Math.max(4, b.y1 - b.y0 - inset2),
        Math.max(4, b.z1 - b.z0 - inset2)
      );
      const hitMesh = new THREE.Mesh(geo, invisibleHitMat);
      hitMesh.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      hitMesh.userData = { kind: 'cell', id: cell.id };
      cellHitGroup.add(hitMesh);
      cellHitMeshes.push(hitMesh);
    }

    nodeTools.rebuildNodes(topology);
    braceRenderer.renderBraces(topology, validation);
    rebuildFlushArms(topology, validation, selectedArm);
    rebuildArmGizmo();
    rebuildOtherObjects(lastOtherObjects);
    rebuildSnapOverlays();
    updateGuide(topology, selectedCellId, preview, selectedPanelId);
    if (renderMode === 'studio') {
      studioRenderer.rebuild(getAllFramesForStudio(), lastOpts);
    }
  }

  function setActiveOffsetLive(offset, snapRingWorldPos = null) {
    lastOffset = { x: offset.x || 0, y: offset.y || 0, z: offset.z || 0 };
    liveSnapRingPos = snapRingWorldPos;
    const footLift = getTopologyFootLiftMm(lastTopology);
    activeRoot.position.set(lastOffset.x, lastOffset.y + footLift, lastOffset.z);
    activeRoot.updateMatrixWorld(true);
    rebuildSnapOverlays();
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

  function startNodeSnap() {
    cancelAddCellDraw(true);
    cancelAddRailDraw(true);
    snapSession = { step: 'source', sourceNode: null, hoveredTarget: null };
    rebuildFaceHandles(lastTopology, null);
    rebuildObjectGizmo(lastTopology, false);
    rebuildOtherObjects(lastOtherObjects);
    rebuildSnapOverlays();
    renderer.domElement.style.cursor = 'crosshair';
    onSnapStatus?.({ step: 'source' });
  }

  function cancelNodeSnap(silent = false) {
    if (!snapSession) return;
    snapSession = null;
    renderer.domElement.style.cursor = 'grab';
    rebuildOtherObjects(lastOtherObjects);
    rebuildSnapOverlays();
    updateGuide(lastTopology, lastSelCellId, null, lastSelPanelId);
    if (!silent) onSnapCancel?.();
  }

  function startAddCellDraw(node, { snapMm = 10, profile = 20 } = {}) {
    cancelAddRailDraw(true);
    cancelNodeSnap(true);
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
    rebuildObjectGizmo(lastTopology, false);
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
    updateGuide(lastTopology, lastSelCellId, null, lastSelPanelId);
    if (!silent) onDrawCancel?.();
  }

  function startAddRailDraw(node, { snapMm = 10, profile = 20 } = {}) {
    cancelAddCellDraw(true);
    cancelNodeSnap(true);
    railDrawSession = {
      anchor: { x: node.x, y: node.y, z: node.z },
      snapMm,
      profile,
      railSpec: null,
      valid: false,
    };
    rebuildFaceHandles(lastTopology, null);
    rebuildObjectGizmo(lastTopology, false);
    nodeTools.highlightRail(null);
    renderer.domElement.style.cursor = 'crosshair';
    onRailDrawStatus?.({ axis: 'x', length: 0, valid: false });
  }

  function cancelAddRailDraw(silent = false) {
    if (!railDrawSession) return;
    railDrawSession = null;
    nodeTools.highlightRail(null);
    renderer.domElement.style.cursor = 'grab';
    updateGuide(lastTopology, lastSelCellId, null, lastSelPanelId);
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
    const p0 = new THREE.Vector3(
      anchor.x + lastOffset.x,
      anchor.y + lastOffset.y,
      anchor.z + lastOffset.z
    );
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
      const worldZ = anchor.z + lastOffset.z;
      const xyPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -worldZ);
      if (!raycaster.ray.intersectPlane(xyPlane, dragIntersect)) return;

      drawSession.x1 = snapDrawCoord(dragIntersect.x - lastOffset.x, anchor.x, 'x', snapMm);
      drawSession.y1 = snapDrawCoord(dragIntersect.y - lastOffset.y, anchor.y, 'y', snapMm);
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
      const zAnchor = new THREE.Vector3(
        drawSession.x1 + lastOffset.x,
        drawSession.y1 + lastOffset.y,
        anchor.z + lastOffset.z
      );
      buildAxisDragPlane('z', zAnchor);
      if (!raycaster.ray.intersectPlane(dragPlane, dragIntersect)) return;

      drawSession.z1 = snapDrawCoord(dragIntersect.z - lastOffset.z, anchor.z, 'z', snapMm);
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
      if (snapSession) cancelNodeSnap(false);
    }
  }

  function onPointerDown(e) {
    if (renderMode === 'studio') return;
    if (e.button === 2) {
      rightDownPos = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.button !== 0) return;

    if (drawSession || railDrawSession || snapSession) {
      downPos = { x: e.clientX, y: e.clientY };
      return;
      if (
      e.button === 0 &&
      e.shiftKey &&
      !dragState &&
      !snapSession &&
      !drawSession &&
      !railDrawSession &&
      !lastMoveMode
    ) {
      marqueeState = {
        startX: e.clientX,
        startY: e.clientY,
        curX: e.clientX,
        curY: e.clientY,
        active: false,
      };
      controls.enabled = false;
    }
    }

    setPointerFromEvent(e);

    // 1. Object Move Gizmo arrows (when Move Object mode is ON)
    if (lastMoveMode && objectGizmoHitMeshes.length > 0 && onMoveObject) {
      const gHits = raycaster.intersectObjects(objectGizmoHitMeshes, false);
      if (gHits.length > 0) {
        const hit = gHits[0];
        const { axis } = hit.object.userData;
        buildAxisDragPlane(axis, hit.point);
        dragState = {
          type: 'obj-move',
          axis,
          startOffset: { ...lastOffset },
          startHitAxisVal: hit.point[axis],
        };
        setHoveredGizmo(axis);
        controls.enabled = false;
        renderer.domElement.style.cursor = 'grabbing';
        onMoveObjectStart?.();
        return;
      }
    }

// 1.4 CAD Extrude Handles (Rail → Panel & Panel → Cell)
  if (extrudeGizmoHitMeshes.length > 0 && lastTopology) {
    const exHits = raycaster.intersectObjects(extrudeGizmoHitMeshes, false);
    if (exHits.length > 0) {
      const hit = exHits[0];
      const u = hit.object.userData;
      const p = lastTopology.profile || 20;

      if (u.kind === 'extrude-rail') {
        const edge = lastTopology.edges.find((e) => e.id === u.edgeId);
        const a = edge && lastTopology.nodes.find((n) => n.id === edge.from);
        const b = edge && lastTopology.nodes.find((n) => n.id === edge.to);
        if (edge && a && b) {
          const normalAxis = ['x', 'y', 'z'].find((k) => k !== u.railAxis && k !== u.dirAxis);
          buildAxisDragPlane(u.dirAxis, hit.point);
          dragState = {
            type: 'extrude-rail',
            axis: u.dirAxis,
            startHitAxisVal: hit.point[u.dirAxis],
          };
          activeExtrudePayload = {
            kind: 'extrude-rail',
            edgeId: edge.id,
            railAxis: u.railAxis,
            dirAxis: u.dirAxis,
            normalAxis,
            r0: Math.min(a[u.railAxis], b[u.railAxis]),
            r1: Math.max(a[u.railAxis], b[u.railAxis]),
            dStart: a[u.dirAxis],
            normalCoord: a[normalAxis],
            profile: p,
            distance: 0,
            valid: false,
          };
          controls.enabled = false;
          renderer.domElement.style.cursor = 'grabbing';
          rebuildExtrudeGizmo();
          return;
        }
      } else if (u.kind === 'extrude-panel') {
        const panel = lastTopology.panels.find((pn) => pn.id === u.panelId);
        if (panel) {
          buildAxisDragPlane(u.axis, hit.point);
          dragState = {
            type: 'extrude-panel',
            axis: u.axis,
            startHitAxisVal: hit.point[u.axis],
          };
          activeExtrudePayload = {
            kind: 'extrude-panel',
            panelId: panel.id,
            axis: panel.axis,
            coord: panel.coord,
            bounds: { ...panel.bounds },
            profile: p,
            distance: 0,
            valid: false,
          };
          controls.enabled = false;
          renderer.domElement.style.cursor = 'grabbing';
          rebuildExtrudeGizmo();
          return;
        }
      }
    }
  }


    // 1.4 Flush Arm 1D Slide Gizmo arrows
  if (armGizmoHitMeshes.length > 0 && onDragArm) {
    const agHits = raycaster.intersectObjects(armGizmoHitMeshes, false);
    if (agHits.length > 0) {
      const hit = agHits[0];
      const { panelId, armId, axis } = hit.object.userData;
      buildAxisDragPlane(axis, hit.point);
      dragState = {
        type: 'arm-move',
        panelId,
        armId,
        axis,
        startHitAxisVal: hit.point[axis],
      };
      setHoveredArmGizmo(axis);
      controls.enabled = false;
      renderer.domElement.style.cursor = 'grabbing';
      onDragArmStart?.({
        panelId,
        armId,
        axis,
        clientX: e.clientX,
        clientY: e.clientY,
      });
      return;
    }
  }

    // 1.5 Rail 3D Move Gizmo arrows
  if (railGizmoHitMeshes.length > 0 && onDragRails) {
    const rgHits = raycaster.intersectObjects(railGizmoHitMeshes, false);
    if (rgHits.length > 0) {
      const hit = rgHits[0];
      const { axis } = hit.object.userData;
      buildAxisDragPlane(axis, hit.point);
      dragState = {
        type: 'rail-move',
        axis,
        edgeIds: [...selectedRailIds],
        startHitAxisVal: hit.point[axis],
      };
      setHoveredRailGizmo(axis);
      controls.enabled = false;
      renderer.domElement.style.cursor = 'grabbing';
      onDragRailsStart?.({
        edgeIds: dragState.edgeIds,
        axis: dragState.axis,
        clientX: e.clientX,
        clientY: e.clientY,
      });
      return;
    }
  }

    // 2. Cell Face resize arrows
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
        onDragCellFaceStart?.({
          cellId,
          axis,
          side,
          startCoord: coord,
          clientX: e.clientX,
          clientY: e.clientY,
        });
        return;
      }
    }

    // 3. Split Guide drag plane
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
    if (renderMode === 'studio') return;
    if (marqueeState) {
      marqueeState.curX = e.clientX;
      marqueeState.curY = e.clientY;
      const dx = marqueeState.curX - marqueeState.startX;
      const dy = marqueeState.curY - marqueeState.startY;
      if (Math.hypot(dx, dy) > 6) {
        marqueeState.active = true;
        marqueeEl.style.display = 'block';
        marqueeEl.style.left = `${Math.min(marqueeState.startX, marqueeState.curX)}px`;
        marqueeEl.style.top = `${Math.min(marqueeState.startY, marqueeState.curY)}px`;
        marqueeEl.style.width = `${Math.abs(dx)}px`;
        marqueeEl.style.height = `${Math.abs(dy)}px`;
        return;
      }
    }
    if (snapSession) {
      setPointerFromEvent(e);
      if (snapSession.step === 'source') {
        const nHits = raycaster.intersectObjects(nodeTools.getHitMeshes(), false);
        nodeTools.setHoveredNode(nHits.length > 0 ? nHits[0].object.userData.id : null);
        renderer.domElement.style.cursor = nHits.length > 0 ? 'pointer' : 'crosshair';
      } else {
        const tHits = raycaster.intersectObjects(otherNodeHitMeshes, false);
        const nextTarget = tHits.length > 0 ? tHits[0].object.userData : null;
        const prevId = snapSession.hoveredTarget ? `${snapSession.hoveredTarget.objectId}:${snapSession.hoveredTarget.nodeId}` : null;
        const nextId = nextTarget ? `${nextTarget.objectId}:${nextTarget.nodeId}` : null;
        if (prevId !== nextId) {
          snapSession.hoveredTarget = nextTarget;
          rebuildSnapOverlays();
        }
        renderer.domElement.style.cursor = nextTarget ? 'pointer' : 'crosshair';
      }
      return;
    }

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
        if (dragState.type === 'obj-move') {
          onMoveObject?.({
            axis: dragState.axis,
            startOffset: dragState.startOffset,
            delta,
          });
          } else if (dragState.type === 'arm-move') {
      onDragArm?.({
        panelId: dragState.panelId,
        armId: dragState.armId,
        axis: dragState.axis,
        delta,
        clientX: e.clientX,
        clientY: e.clientY,
      });
    } else if (dragState.type === 'rail-move') {
      onDragRails?.({
        edgeIds: dragState.edgeIds,
        axis: dragState.axis,
        delta,
        clientX: e.clientX,
        clientY: e.clientY,
      });
    } else if (dragState.type === 'extrude-rail' && activeExtrudePayload) {
      const step = Math.max(1, Number(getSnapMm?.()) || 1);
      const snapped = Math.round(delta / step) * step;
      const p = activeExtrudePayload.profile || 20;
      activeExtrudePayload.distance = snapped;
      activeExtrudePayload.valid = Math.abs(snapped) >= p * 2;
      renderRailExtrudePreview(activeExtrudePayload, snapped);
      onExtrudeStatus?.(
        `Extrude Panel [${activeExtrudePayload.dirAxis.toUpperCase()}]: ${snapped >= 0 ? '+' : ''}${snapped} mm${activeExtrudePayload.valid ? ' — release to create' : ` (min ${p * 2} mm)`}`
      );
    } else if (dragState.type === 'extrude-panel' && activeExtrudePayload) {
      const step = Math.max(1, Number(getSnapMm?.()) || 1);
      const snapped = Math.round(delta / step) * step;
      const p = activeExtrudePayload.profile || 20;
      activeExtrudePayload.distance = snapped;
      activeExtrudePayload.valid = Math.abs(snapped) >= p * 2;
      renderPanelExtrudePreview(activeExtrudePayload, snapped);
      onExtrudeStatus?.(
        `Extrude Cell [${activeExtrudePayload.axis.toUpperCase()}]: ${snapped >= 0 ? '+' : ''}${snapped} mm${activeExtrudePayload.valid ? ' — release to create' : ` (min ${p * 2} mm)`}`
      );
    } else if (dragState.type === 'handle') {
          onDragCellFace?.({
            cellId: dragState.cellId,
            axis: dragState.axis,
            side: dragState.side,
            rawCoord: dragState.startCoord + delta,
            delta,
            clientX: e.clientX,
            clientY: e.clientY,
          });
        } else {
          const rawRatio = (dragState.startCoord + delta - dragState.minBound) / (dragState.maxBound - dragState.minBound);
          onDragPreview?.(rawRatio);
        }
      }
      return;
    }

    setPointerFromEvent(e);
    if (lastMoveMode && objectGizmoHitMeshes.length > 0) {
      const gHits = raycaster.intersectObjects(objectGizmoHitMeshes, false);
      if (gHits.length > 0) {
        setHoveredGizmo(gHits[0].object.userData.axis);
        setHoveredHandle(null);
        nodeTools.setHoveredNode(null);
        renderer.domElement.style.cursor = 'move';
        return;
      }
    }
    setHoveredGizmo(null);
    if (armGizmoHitMeshes.length > 0) {
      const agHits = raycaster.intersectObjects(armGizmoHitMeshes, false);
      if (agHits.length > 0) {
        setHoveredArmGizmo(agHits[0].object.userData.axis);
        setHoveredRailGizmo(null);
        setHoveredHandle(null);
        nodeTools.setHoveredNode(null);
        renderer.domElement.style.cursor = 'move';
        return;
      }
    }
    setHoveredArmGizmo(null);

    if (railGizmoHitMeshes.length > 0) {
  const rgHits = raycaster.intersectObjects(railGizmoHitMeshes, false);
  if (rgHits.length > 0) {
    setHoveredRailGizmo(rgHits[0].object.userData.axis);
    setHoveredHandle(null);
    nodeTools.setHoveredNode(null);
    renderer.domElement.style.cursor = 'move';
    return;
  }
}
setHoveredRailGizmo(null);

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

    if (panelGroup.visible && armHitMeshes.length > 0) {
      const aHits = raycaster.intersectObjects(armHitMeshes, false);
      if (aHits.length > 0) {
        renderer.domElement.style.cursor = 'pointer';
        return;
      }
    }

    if (labelGroup.visible && labelSprites.length > 0) {
      const lHits = raycaster.intersectObjects(labelSprites, false);
      if (lHits.length > 0) {
        renderer.domElement.style.cursor = 'pointer';
        return;
      }
    }

    if (splitGuideGroup.visible && previewPlaneMesh) {
      const hovering = raycaster.intersectObject(previewPlaneMesh, false).length > 0;
      renderer.domElement.style.cursor = hovering ? 'move' : 'grab';
    } else {
      renderer.domElement.style.cursor = 'grab';
    }
  }

  function onWindowPointerUp(e) {
    if (renderMode === 'studio') return;
    if (marqueeState) {
      const ms = marqueeState;
      marqueeState = null;
      marqueeEl.style.display = 'none';
      controls.enabled = true;
      if (ms.active) {
        const minX = Math.min(ms.startX, ms.curX);
        const maxX = Math.max(ms.startX, ms.curX);
        const minY = Math.min(ms.startY, ms.curY);
        const maxY = Math.max(ms.startY, ms.curY);
        const rect = renderer.domElement.getBoundingClientRect();
        const hitIds = [];
        if (extrusionGroup.visible && lastTopology?.edges?.length) {
          const nodeMap = new Map(lastTopology.nodes.map((n) => [n.id, n]));
          for (const edge of lastTopology.edges) {
            const a = nodeMap.get(edge.from);
            const b = nodeMap.get(edge.to);
            if (!a || !b) continue;
            const inside = [0, 0.25, 0.5, 0.75, 1].some((t) => {
              const wx = a.x + (b.x - a.x) * t;
              const wy = a.y + (b.y - a.y) * t;
              const wz = a.z + (b.z - a.z) * t;
              const wp = new THREE.Vector3(wx, wy, wz).add(activeRoot.position);
              const proj = wp.project(camera);
              if (proj.z < -1 || proj.z > 1) return false;
              const sx = rect.left + (proj.x * 0.5 + 0.5) * rect.width;
              const sy = rect.top + (-proj.y * 0.5 + 0.5) * rect.height;
              return sx >= minX && sx <= maxX && sy >= minY && sy <= maxY;
            });
            if (inside) hitIds.push(edge.id);
          }
        }
        onSelectRailsBox?.(hitIds);
        return;
      }
    }
    if (e.button === 2 && rightDownPos) {
      const moved = Math.hypot(e.clientX - rightDownPos.x, e.clientY - rightDownPos.y);
      rightDownPos = null;
      if (moved <= 5) {
        if (snapSession) {
          cancelNodeSnap(false);
          return;
        }
        if (railDrawSession) {
          cancelAddRailDraw(false);
          return;
        }
        if (drawSession) {
          cancelAddCellDraw(false);
          return;
        }
        setPointerFromEvent(e);

        // 0. Visible 3D Label badges (clicking VI / D badge directly targets that Panel or Cell)
        if (labelGroup.visible && labelSprites.length > 0) {
          labelGroup.updateMatrixWorld(true);
          const lHits = raycaster.intersectObjects(labelSprites, false);
          if (lHits.length > 0) {
            const { targetKind, id } = lHits[0].object.userData;
            if (targetKind === 'panel' && onRightClickPanel) {
              onRightClickPanel(id, e.clientX, e.clientY);
              return;
            }
            if (targetKind === 'cell' && onContextMenu) {
              onContextMenu({ cellId: id, x: e.clientX, y: e.clientY });
              return;
            }
          }
        }

        // 1. Node
        const nHits = raycaster.intersectObjects(nodeTools.getHitMeshes(), false);
        if (nHits.length > 0 && onNodeContextMenu) {
          onNodeContextMenu({ nodeId: nHits[0].object.userData.id, x: e.clientX, y: e.clientY });
          return;
        }

        // 2. Rail
        if (extrusionGroup.visible && extrusionMeshes.length > 0 && onRightClickRail) {
          const rHits = raycaster.intersectObjects(extrusionMeshes, false);
          if (rHits.length > 0) {
            onRightClickRail(rHits[0].object.userData.id, e.clientX, e.clientY);
            return;
          }
        }

        // 3. Depth-sorted Panel vs Cell (a visible sheet on the front/clicked face takes priority over the cell behind it)
        const pHits =
          panelGroup.visible && panelMeshes.length > 0 && onRightClickPanel
            ? raycaster.intersectObjects(panelMeshes, false)
            : [];
        const cHits = raycaster.intersectObjects(cellHitMeshes, false);
        const profTol = (lastTopology?.profile || 20) * 0.65;

        if (
          pHits.length > 0 &&
          (cHits.length === 0 ||
            pHits[0].object.userData.id === lastSelPanelId ||
            pHits[0].distance <= cHits[0].distance + profTol)
        ) {
          onRightClickPanel(pHits[0].object.userData.id, e.clientX, e.clientY);
          return;
        }

        if (cHits.length > 0 && onContextMenu) {
          onContextMenu({ cellId: cHits[0].object.userData.id, x: e.clientX, y: e.clientY });
          return;
        }

        // 4. Empty background
        onCanvasContextMenu?.({ x: e.clientX, y: e.clientY });
      }
      return;
    }

    if (snapSession && downPos) {
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (moved > 5) return;

      setPointerFromEvent(e);
      if (snapSession.step === 'source') {
        const nHits = raycaster.intersectObjects(nodeTools.getHitMeshes(), false);
        if (nHits.length > 0) {
          const nodeId = nHits[0].object.userData.id;
          const node = lastTopology?.nodes.find((n) => n.id === nodeId);
          if (node) {
            snapSession.sourceNode = node;
            snapSession.step = 'target';
            nodeTools.setHoveredNode(null);
            rebuildOtherObjects(lastOtherObjects);
            rebuildSnapOverlays();
            onSnapStatus?.({ step: 'target', sourceNode: node });
          }
        }
      } else {
        const tHits = raycaster.intersectObjects(otherNodeHitMeshes, false);
        if (tHits.length > 0) {
          const target = tHits[0].object.userData;
          const src = snapSession.sourceNode;
          cancelNodeSnap(true);
          onSnapCommit?.({
            sourceNode: src,
            targetWorldPos: target.worldPos,
            targetObjectId: target.objectId,
            targetObjectName: target.objectName,
            targetNodeId: target.nodeId,
          });
        }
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
      const dragType = dragState.type;
      dragState = null;
      liveSnapRingPos = null;
      controls.enabled = true;
      renderer.domElement.style.cursor = 'grab';
      setHoveredHandle(null);
      setHoveredGizmo(null);
      setHoveredRailGizmo(null);
      setHoveredArmGizmo(null);
      if (dragType === 'handle') onDragCellFaceEnd?.({ clientX: e.clientX, clientY: e.clientY });
      else if (dragType === 'obj-move') onMoveObjectEnd?.();
      else if (dragType === 'arm-move') onDragArmEnd?.({ clientX: e.clientX, clientY: e.clientY });
      else if (dragType === 'rail-move') onDragRailsEnd?.({ clientX: e.clientX, clientY: e.clientY });
      else if (dragType === 'extrude-rail') {
   const payload = activeExtrudePayload;
   activeExtrudePayload = null;
   clearGroup(extrudePreviewGroup);
   if (payload?.valid) {
     onExtrudeRailToPanel?.({
       edgeId: payload.edgeId,
       dirAxis: payload.dirAxis,
       distance: payload.distance,
     });
   }
   rebuildExtrudeGizmo();
 } else if (dragType === 'extrude-panel') {
   const payload = activeExtrudePayload;
   activeExtrudePayload = null;
   clearGroup(extrudePreviewGroup);
   if (payload?.valid) {
     onExtrudePanelToCell?.({
       panelId: payload.panelId,
       distance: payload.distance,
     });
   }
   rebuildExtrudeGizmo();
 }
      return;
    }

    if (!downPos) return;
    const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
    downPos = null;
    if (moved > 5) return;

    setPointerFromEvent(e);

    // 1. Visible 3D Labels (when Labels toggle is ON): clicking a label badge directly selects its Cell or Panel
    if (labelGroup.visible && labelSprites.length > 0 && onPick) {
      labelGroup.updateMatrixWorld(true);
      const lHits = raycaster.intersectObjects(labelSprites, false);
      if (lHits.length > 0) {
        const labelCands = lHits.map((h) => ({
          kind: h.object.userData.targetKind,
          id: h.object.userData.id,
          key: `lbl:${h.object.userData.targetKind}:${h.object.userData.id}`,
        }));
        const keysSig = labelCands.map((c) => c.key).join('|');
        const sameSpot =
          lastPick &&
          Math.hypot(e.clientX - lastPick.x, e.clientY - lastPick.y) <= 14 &&
          lastPick.keysSig === keysSig;
        const idx = sameSpot ? (lastPick.index + 1) % labelCands.length : 0;
        lastPick = { x: e.clientX, y: e.clientY, index: idx, keysSig };
        const chosen = labelCands[idx];
        onPick(
          { kind: chosen.kind, id: chosen.id, key: `${chosen.kind}:${chosen.id}` },
          { index: idx, total: labelCands.length }
        );
        return;
      }
    }

    // 2. Flush Support Arm white dots
    if (panelGroup.visible && armHitMeshes.length > 0 && onPickArm) {
      const aHits = raycaster.intersectObjects(armHitMeshes, false);
      if (aHits.length > 0) {
        const { panelId, armId } = aHits[0].object.userData;
        onPickArm(panelId, armId);
        return;
      }
    }

    // 2.5. Nodes (always take priority over rails underneath)
    if (extrusionGroup.visible && (onPickNode || onNodeContextMenu)) {
      const nHits = raycaster.intersectObjects(nodeTools.getHitMeshes(), false);
      if (nHits.length > 0) {
        const handler = onPickNode || onNodeContextMenu;
        handler({ nodeId: nHits[0].object.userData.id, x: e.clientX, y: e.clientY });
        return;
      }
    }

    // 3. Aluminum Rails
    if (extrusionGroup.visible && extrusionMeshes.length > 0 && onPickRail) {
      const rHits = raycaster.intersectObjects(extrusionMeshes, false);
      if (rHits.length > 0) {
        onPickRail(rHits[0].object.userData.id, e.shiftKey);
        return;
      }
    }

    // 4. Depth-sorted Cells & Panels:
    //    - If a Cell is in front of a Panel (hit.distance smaller), 1st click selects the Cell;
    //      clicking again (or clicking into the already-selected front Cell) selects the Panel behind it.
    //    - If an exterior/front Panel is in front of a Cell (hit.distance smaller), 1st click selects that front Panel.
    const activeTargets = panelGroup.visible ? [...cellHitMeshes, ...panelMeshes] : [...cellHitMeshes];
    const allTargets = [...activeTargets, ...otherObjectHitMeshes];
    const rawHits = raycaster.intersectObjects(allTargets, false);
    if (rawHits.length === 0) return;

    // If the closest object clicked belongs to another frame, switch active object to it
    if (rawHits[0].object.userData.kind === 'other-object' && onSelectObject) {
      onSelectObject(rawHits[0].object.userData.objectId);
      return;
    }

    if (!onPick) return;
    const seen = new Set();
    const candidates = [];
    for (const hit of rawHits) {
      const { kind, id } = hit.object.userData;
      if (kind !== 'cell' && kind !== 'panel') continue;
      const key = `${kind}:${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ kind, id, key });
    }
    if (candidates.length === 0) return;

    const keysSig = candidates.map((c) => c.key).join('|');
    const sameSpot =
      lastPick &&
      Math.hypot(e.clientX - lastPick.x, e.clientY - lastPick.y) <= 16 &&
      lastPick.keysSig === keysSig;

    const firstIsAlreadySelected =
      (candidates[0].kind === 'cell' && candidates[0].id === lastSelCellId) ||
      (candidates[0].kind === 'panel' && candidates[0].id === lastSelPanelId);

    const pickIndex = sameSpot
      ? (lastPick.index + 1) % candidates.length
      : firstIsAlreadySelected && candidates.length > 1
        ? 1
        : 0;
    lastPick = { x: e.clientX, y: e.clientY, index: pickIndex, keysSig };
    onPick(candidates[pickIndex], { index: pickIndex, total: candidates.length });
  }

  renderer.domElement.addEventListener('contextmenu', onContextMenuEvent);
 renderer.domElement.addEventListener('dblclick', (e) => {
    if (renderMode === 'studio') return;
    if (e.button !== 0 || !lastTopology) return;
    const rect = renderer.domElement.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    // 1. Double-click near any node (within 18px on screen) -> extend a rail from it
    if (onDoubleClickNode && lastTopology.nodes?.length) {
      let bestNode = null;
      let bestDist = 18;
      for (const n of lastTopology.nodes) {
        const wp = new THREE.Vector3(n.x, n.y, n.z).add(activeRoot.position);
        const proj = wp.project(camera);
        if (proj.z < -1 || proj.z > 1) continue;
        const sx = (proj.x * 0.5 + 0.5) * rect.width;
        const sy = (-proj.y * 0.5 + 0.5) * rect.height;
        const d = Math.hypot(sx - mx, sy - my);
        if (d < bestDist) {
          bestDist = d;
          bestNode = n;
        }
      }
      if (bestNode) {
        onDoubleClickNode(bestNode.id);
        return;
      }
    }

    // 2. Double-click empty background -> unselect everything
  const ndc = new THREE.Vector2(
   (mx / rect.width) * 2 - 1,
   -(my / rect.height) * 2 + 1
 );
 raycaster.setFromCamera(ndc, camera);
    const hitRail = extrusionGroup.visible && raycaster.intersectObjects(extrusionMeshes, false).length > 0;
    const hitPanel = panelGroup.visible && raycaster.intersectObjects(panelMeshes, false).length > 0;
    if (!hitRail && !hitPanel) {
      onDoubleClickBackground?.();
    }
  });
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
    studioRenderer.resize(w, h);
  });
  resizeObserver.observe(container);

  let rafId = 0;
  function animate() {
    rafId = requestAnimationFrame(animate);
    controls.update();
    if (selectedRailMidpoint && onRailAnchorScreen) {
  const wp = selectedRailMidpoint.clone().add(activeRoot.position);
  const proj = wp.project(camera);
  const visible = proj.z >= -1 && proj.z <= 1;
  const rect = renderer.domElement.getBoundingClientRect();
  onRailAnchorScreen({
    visible,
    x: (proj.x * 0.5 + 0.5) * rect.width,
    y: (-proj.y * 0.5 + 0.5) * rect.height,
  });
}
    if (renderMode === 'studio' && studioRenderer.render()) return;
    renderer.render(scene, camera);
  }
  animate();


  const cutPreviewGroup = new THREE.Group();
  scene.add(cutPreviewGroup);

  function getAllFramesForStudio() {
    if (!lastTopology) return [];
    const activeFrame = {
      name: 'ActiveFrame',
      topology: lastTopology,
      offset: lastOffset,
      validation: lastValidation,
    };
    const others = (lastOtherObjects || []).map((o) => ({
      name: o.name || o.id,
      topology: o.topology,
      offset: o.offset || { x: 0, y: 0, z: 0 },
    }));
    return [activeFrame, ...others];
  }

  function setRenderMode(nextMode) {
    const isStudio = nextMode === 'studio';
    if ((renderMode === 'studio') === isStudio) return;
    renderMode = isStudio ? 'studio' : 'cad';

    if (isStudio) {
      cancelAddCellDraw(true);
      cancelAddRailDraw(true);
      cancelNodeSnap(true);
      clearRailCutPreview();
      if (dragState) {
        dragState = null;
        liveSnapRingPos = null;
        controls.enabled = true;
      }
      renderer.domElement.style.cursor = 'grab';
    }

    for (const l of cadLights) l.visible = !isStudio;
    axes.visible = !isStudio;
    if (gridHelper) gridHelper.visible = !isStudio;
    activeRoot.visible = !isStudio;
    otherObjectsGroup.visible = !isStudio;
    snapOverlayGroup.visible = !isStudio;
    cutPreviewGroup.visible = !isStudio;

    studioRenderer.setEnabled(isStudio, getAllFramesForStudio(), lastOpts);
    if (!isStudio) {
      scene.environment = cadEnvRT.texture;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      scene.background = new THREE.Color(0xf2f2f4);
    }
  }

  function clearRailCutPreview() {
    while (cutPreviewGroup.children.length > 0) {
      const child = cutPreviewGroup.children.pop();
      child.geometry?.dispose();
      child.material?.dispose();
    }
  }

  function makeAxisBox(edge, a, b, segLo, segHi, size, extraThick, color, opacity, order) {
    const len = segHi - segLo;
    if (len <= 0.5) return null;
    const dims = {
      x: size + extraThick,
      y: size + extraThick,
      z: size + extraThick,
    };
    dims[edge.axis] = len;
    const center = {
      x: (a.x + b.x) * 0.5,
      y: (a.y + b.y) * 0.5,
      z: (a.z + b.z) * 0.5,
    };
    center[edge.axis] = (segLo + segHi) * 0.5;
    const geom = new THREE.BoxGeometry(dims.x, dims.y, dims.z);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthTest: false,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(center.x, center.y, center.z);
    mesh.renderOrder = order;
    return mesh;
  }

  function previewRailCut(edgeId, newLength, keepSide = 'start') {
    clearRailCutPreview();
    if (!edgeId || !lastTopology?.edges?.length) return;
    const edge = lastTopology.edges.find((e) => e.id === edgeId);
    if (!edge) return;
    const a = lastTopology.nodes.find((n) => n.id === edge.from);
    const b = lastTopology.nodes.find((n) => n.id === edge.to);
    if (!a || !b) return;

    const prof = lastTopology.profile;
    const size = typeof prof === 'number' ? prof : prof?.size || prof?.width || 20;

    const loVal = Math.min(a[edge.axis], b[edge.axis]);
    const hiVal = Math.max(a[edge.axis], b[edge.axis]);
    const fullLen = hiVal - loVal;
    const target = Number(newLength);
    if (!Number.isFinite(target) || target < size - 0.01 || target >= fullLen - 0.5 || fullLen <= 0) {
      return;
    }

    const keepLen = Math.min(fullLen, target);
    let keepLo;
    let keepHi;
    let cutLo;
    let cutHi;
    let cutPos;

    if (keepSide === 'end') {
      keepLo = hiVal - keepLen;
      keepHi = hiVal;
      cutLo = loVal;
      cutHi = keepLo;
      cutPos = keepLo;
    } else {
      keepLo = loVal;
      keepHi = loVal + keepLen;
      cutLo = keepHi;
      cutHi = hiVal;
      cutPos = keepHi;
    }

    cutPreviewGroup.position.copy(activeRoot.position);

    // Rail cut preview = RED tone (dark ink kept, bold red removed, black cut line)
    const keepMesh = makeAxisBox(edge, a, b, keepLo, keepHi, size, 4, 0x333333, 0.45, 20);
    if (keepMesh) cutPreviewGroup.add(keepMesh);

    const cutMesh = makeAxisBox(edge, a, b, cutLo, cutHi, size, 4, 0xe03c24, 0.72, 20);
    if (cutMesh) cutPreviewGroup.add(cutMesh);

    if (cutHi - cutLo > 0.5) {
      const cutMarker = makeAxisBox(edge, a, b, cutPos - 2, cutPos + 2, size, 12, 0x111111, 0.98, 21);
      if (cutMarker) cutPreviewGroup.add(cutMarker);
    }
  }
  function previewNodeOnRail(edgeId, offsetMm) {
    clearRailCutPreview();
    if (!edgeId || !lastTopology?.edges?.length) return;
    const edge = lastTopology.edges.find((e) => e.id === edgeId);
    if (!edge) return;
    const a = lastTopology.nodes.find((n) => n.id === edge.from);
    const b = lastTopology.nodes.find((n) => n.id === edge.to);
    if (!a || !b) return;

    const ax = edge.axis;
    const loVal = Math.min(a[ax], b[ax]);
    const hiVal = Math.max(a[ax], b[ax]);
    const fullLen = hiVal - loVal;
    const offset = Number(offsetMm);
    if (!Number.isFinite(offset) || offset < 5 || offset > fullLen - 5) return;

    const prof = lastTopology.profile;
    const size = typeof prof === 'number' ? prof : prof?.size || prof?.width || 20;
    const posVal = loVal + offset;

    cutPreviewGroup.position.copy(activeRoot.position);

    // Rail tone = RED measured span from -Axis to the new node
    const spanMesh = makeAxisBox(edge, a, b, loVal, posVal, size, 4, 0xe03c24, 0.45, 20);
    if (spanMesh) cutPreviewGroup.add(spanMesh);

    // Node tone = BLACK perimeter collar + WHITE center at the exact node position
    const collar = makeAxisBox(edge, a, b, posVal - 3.5, posVal + 3.5, size, 14, 0x111111, 0.95, 21);
    if (collar) cutPreviewGroup.add(collar);

    const core = makeAxisBox(edge, a, b, posVal - 1.8, posVal + 1.8, size, 16, 0xffffff, 0.98, 22);
    if (core) cutPreviewGroup.add(core);
  }
  
  return {
    renderModel,
    updateGuide,
    setActiveOffsetLive,
    highlightCellFace,
    highlightOpening,
    highlightCell,
    highlightRail: (railSpec, mode) => nodeTools.highlightRail(railSpec, mode),
    highlightPair: (topology, pairInfo) => braceRenderer.highlightPair(topology, pairInfo),
    startNodeSnap,
    cancelNodeSnap,
    startAddCellDraw,
    cancelAddCellDraw,
    startAddRailDraw,
    cancelAddRailDraw,
    resetCamera,
    previewRailCut,        // <-- ADD
    clearRailCutPreview,   // <-- ADD
    previewNodeOnRail,     // <-- ADD
    setSelectedRails(ids = []) {
      selectedRailIds = ids;
      const sum = new THREE.Vector3();
      let count = 0;
      for (const mesh of extrusionMeshes) {
        const isSel = ids.includes(mesh.userData.id);
        if (isSel) {
          if (!mesh.userData.origMat) mesh.userData.origMat = mesh.material;
          mesh.material = selectedRailMat;
          sum.add(mesh.position);
          count += 1;
        } else if (mesh.userData.origMat) {
          mesh.material = mesh.userData.origMat;
        }
      }
      selectedRailMidpoint = count > 0 ? sum.divideScalar(count) : null;
      if (!selectedRailMidpoint) onRailAnchorScreen?.({ visible: false });
      rebuildRailGizmo();
      rebuildExtrudeGizmo();
    },

    setRenderMode,
    getRenderMode: () => renderMode,
    updateStudioSettings(patch) {
      studioRenderer.updateSettings(patch, getAllFramesForStudio(), lastOpts);
    },
    getStudioSettings: () => studioRenderer.getSettings(),
    exportStudioPNG(opts) {
      return studioRenderer.exportPNG(opts);
    },
    exportStudioGLB(opts) {
      return studioRenderer.exportGLB(opts);
    },
    finishActiveDrag() {
      if (!dragState) return;
      dragState = null;
      liveSnapRingPos = null;
      controls.enabled = true;
      renderer.domElement.style.cursor = 'grab';
      setHoveredHandle(null);
      setHoveredGizmo(null);
      setHoveredRailGizmo(null);
    },
    previewRailDrawLength(lengthMm) {
      if (!railDrawSession || !railDrawSession.railSpec) return;
      const num = Number(lengthMm);
      if (!Number.isFinite(num) || num <= 0) return;
      const { anchor, profile } = railDrawSession;
      const spec = railDrawSession.railSpec;
      const ax = spec.axis;
      const sign = spec.hi > anchor[ax] + 0.01 ? 1 : -1;
      const endVal = anchor[ax] + sign * Math.max(profile, num);
      const nextSpec = {
        ...spec,
        lo: Math.min(anchor[ax], endVal),
        hi: Math.max(anchor[ax], endVal),
      };
      railDrawSession.railSpec = nextSpec;
      nodeTools.highlightRail(nextSpec, 'add');
    },

    commitRailDrawWithLength(lengthMm) {
      if (!railDrawSession || !railDrawSession.railSpec) return;
      const { anchor, profile } = railDrawSession;
      const spec = railDrawSession.railSpec;
      const ax = spec.axis;
      const sign = spec.hi > anchor[ax] + 0.01 ? 1 : -1;
      const endVal = anchor[ax] + sign * Math.max(profile, Number(lengthMm));
      const finalSpec = {
        ...spec,
        lo: Math.min(anchor[ax], endVal),
        hi: Math.max(anchor[ax], endVal),
      };
      cancelAddRailDraw(true);
      onRailDrawCommit?.(finalSpec);
    },
    getCanvasEl() {
      return renderer.domElement;
    },
    findNearestFloorNodeAtClientPoint(clientX, clientY) {
      if (!lastTopology) return null;
      const floorNodes = getFloorLegNodes(lastTopology);
      if (floorNodes.length === 0) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return null;
      }

      let bestNode = null;
      let bestDistPx = Infinity;
      const v = new THREE.Vector3();
      for (const n of floorNodes) {
        v.set(n.x, n.y, n.z).add(activeRoot.position).project(camera);
        if (v.z > 1) continue;
        const sx = rect.left + (v.x * 0.5 + 0.5) * rect.width;
        const sy = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
        const d = Math.hypot(sx - clientX, sy - clientY);
        if (d < bestDistPx) {
          bestDistPx = d;
          bestNode = n;
        }
      }
      return bestNode ? { node: bestNode, distPx: bestDistPx } : null;
    },
    highlightAccessoryDropNode(nodeId) {
      clearGroup(snapRingGroup);
      if (!nodeId || !lastTopology) return;
      const n = lastTopology.nodes.find((nd) => nd.id === nodeId);
      if (!n) return;
      const p = lastTopology.profile || 20;
      const ringGeo = new THREE.RingGeometry(p * 0.65, p * 1.15, 28);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x2563eb,
        side: THREE.DoubleSide,
        depthTest: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(
        n.x + activeRoot.position.x,
        Math.max(0.5, n.y + activeRoot.position.y - p / 2),
        n.z + activeRoot.position.z
      );
      ring.renderOrder = 30;
      snapRingGroup.add(ring);
    },
    findRailFaceAtClientPoint(clientX, clientY) {
      if (!lastTopology || !edgeMeshes.length) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return null;
      }
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(edgeMeshes, false);
      if (!hits.length) return null;
      const hit = hits[0];
      const edgeId = hit.object?.userData?.id;
      const edge = lastTopology.edges.find((e) => e.id === edgeId);
      if (!edge) return null;

      // Convert hit point & face normal into topology local coordinates
      const localPt = hit.point.clone().sub(activeRoot.position);
      const nrm = hit.face?.normal
        ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
        : new THREE.Vector3(0, 1, 0);

      // Pick dominant axis of face normal that is perpendicular to edge.axis
      const candidates = ['x', 'y', 'z'].filter((ax) => ax !== edge.axis);
      let mountAxis = candidates[0];
      let bestAbs = -1;
      for (const ax of candidates) {
        const val = Math.abs(nrm[ax]);
        if (val > bestAbs) {
          bestAbs = val;
          mountAxis = ax;
        }
      }
      const mountSign = nrm[mountAxis] >= 0 ? 1 : -1;

      // Snap position along edge.axis to 5 mm increments, clamped away from ends
      const ax = edge.axis;
      const p = lastTopology.profile || 20;
      const lo = edge.center[ax] - edge.cutLength / 2 + Math.min(24, edge.cutLength * 0.2);
      const hi = edge.center[ax] + edge.cutLength / 2 - Math.min(24, edge.cutLength * 0.2);
      const rawCoord = Math.round(localPt[ax] / 5) * 5;
      const clampedCoord = lo <= hi ? Math.max(lo, Math.min(hi, rawCoord)) : edge.center[ax];

      const pt = { x: edge.center.x, y: edge.center.y, z: edge.center.z };
      pt[ax] = Math.round(clampedCoord * 100) / 100;

      return {
        edgeId: edge.id,
        railAxis: edge.axis,
        x: pt.x,
        y: pt.y,
        z: pt.z,
        mountAxis,
        mountSign,
        profile: p,
      };
    },
    highlightRailDropPoint(dropInfo) {
      clearGroup(snapRingGroup);
      if (!dropInfo) return;
      const p = dropInfo.profile || 20;
      const hp = p / 2;
      const ringGeo = new THREE.RingGeometry(p * 0.45, p * 0.85, 24);
      if (dropInfo.mountAxis === 'y') ringGeo.rotateX(-Math.PI / 2);
      else if (dropInfo.mountAxis === 'x') ringGeo.rotateY(Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x2563eb,
        side: THREE.DoubleSide,
        depthTest: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(
        dropInfo.x + activeRoot.position.x + (dropInfo.mountAxis === 'x' ? dropInfo.mountSign * (hp + 1) : 0),
        dropInfo.y + activeRoot.position.y + (dropInfo.mountAxis === 'y' ? dropInfo.mountSign * (hp + 1) : 0),
        dropInfo.z + activeRoot.position.z + (dropInfo.mountAxis === 'z' ? dropInfo.mountSign * (hp + 1) : 0)
      );
      ring.renderOrder = 30;
      snapRingGroup.add(ring);
    },
    setVisibility({ extrusions, panels, xray, preview, labels, dimLabels, braces }) {
      if (typeof extrusions === 'boolean') {
        extrusionGroup.visible = extrusions;
        nodeTools.setVisible(extrusions);
      }
      if (typeof panels === 'boolean') {
        panelGroup.visible = panels;
        flushArmGroup.visible = panels;
        armGizmoGroup.visible = panels;
        rebuildOtherObjects(lastOtherObjects);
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
          if (m !== panelMaterials.inactive) m.opacity = xray ? 0.24 : 0.65;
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
      studioRenderer.dispose();
      clearLabels(labelGroup);
      clearLabels(dimLabelGroup);
      controls.dispose();
      renderer.dispose();
    },
  };
}