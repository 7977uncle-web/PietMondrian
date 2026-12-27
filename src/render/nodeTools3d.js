// src/render/nodeTools3d.js
import * as THREE from 'three';

function clearGroup(group) {
  while (group.children.length > 0) {
    const child = group.children.pop();
    child.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }
}

function makeDotTexture(fill, stroke, glow = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');

  if (glow) {
    const grad = ctx.createRadialGradient(48, 48, 12, 48, 48, 46);
    grad.addColorStop(0, 'rgba(250, 204, 21, 0.95)');
    grad.addColorStop(0.55, 'rgba(250, 204, 21, 0.35)');
    grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(48, 48, 46, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(48, 48, glow ? 22 : 20, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = stroke;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createNodeTools(scene) {
  const nodeGroup = new THREE.Group();
  const hoverIndicatorGroup = new THREE.Group();
  const railHighlightGroup = new THREE.Group();
  const drawPreviewGroup = new THREE.Group();
  scene.add(nodeGroup, hoverIndicatorGroup, railHighlightGroup, drawPreviewGroup);

  const idleTex = makeDotTexture('#38bdf8', '#0f172a', false);
  const hoverTex = makeDotTexture('#fef08a', '#ca8a04', true);

  const idleDotMat = new THREE.SpriteMaterial({ map: idleTex, transparent: true, depthTest: false, depthWrite: false });
  const hoverDotMat = new THREE.SpriteMaterial({ map: hoverTex, transparent: true, depthTest: false, depthWrite: false });

  // Floating 3D golden orb that appears right over the hovered node
  const hoverOrbMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.45,
    depthTest: false,
    depthWrite: false,
  });
  const hoverOrb = new THREE.Mesh(new THREE.SphereGeometry(14, 18, 14), hoverOrbMat);
  hoverOrb.renderOrder = 18;
  hoverOrb.visible = false;
  hoverIndicatorGroup.add(hoverOrb);

  const invisibleHitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });

  const railDelMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.55, depthWrite: false });
  const railDelWire = new THREE.LineBasicMaterial({ color: 0xfca5a5 });
  const railAddMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.52, depthWrite: false });
  const railAddWire = new THREE.LineBasicMaterial({ color: 0x86efac });

  const xyMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
  const xyWire = new THREE.LineBasicMaterial({ color: 0x7dd3fc });
  const boxValidMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.34, depthWrite: false });
  const boxValidWire = new THREE.LineBasicMaterial({ color: 0x86efac });
  const boxInvalidMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.42, depthWrite: false });
  const boxInvalidWire = new THREE.LineBasicMaterial({ color: 0xfca5a5 });
  const anchorMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, depthTest: false });

  let nodeHitMeshes = [];
  let nodeVisuals = new Map();
  let hoveredNodeId = null;
  let idleScale = 18;
  let hoverScale = 34;

  function setHoveredNode(nextId) {
    if (hoveredNodeId === nextId) return;
    hoveredNodeId = nextId;
    let activePos = null;

    for (const [id, sprite] of nodeVisuals.entries()) {
      const active = id === hoveredNodeId;
      sprite.material = active ? hoverDotMat : idleDotMat;
      const sc = active ? hoverScale : idleScale;
      sprite.scale.set(sc, sc, 1);
      sprite.renderOrder = active ? 19 : 14;
      if (active) activePos = sprite.position;
    }

    if (activePos) {
      hoverOrb.position.copy(activePos);
      hoverOrb.visible = true;
    } else {
      hoverOrb.visible = false;
    }
  }

  function rebuildNodes(topology) {
    clearGroup(nodeGroup);
    nodeHitMeshes = [];
    nodeVisuals.clear();
    hoverOrb.visible = false;
    if (!topology) return [];

    const p = topology.profile;
    idleScale = Math.max(15, p * 0.85);
    hoverScale = Math.max(30, p * 1.65);
    hoverOrb.scale.setScalar(Math.max(1, (p * 0.72) / 14));
    const hitRadius = Math.max(18, p * 1.05);

    for (const node of topology.nodes) {
      const isHover = node.id === hoveredNodeId;
      const dot = new THREE.Sprite(isHover ? hoverDotMat : idleDotMat);
      const sc = isHover ? hoverScale : idleScale;
      dot.scale.set(sc, sc, 1);
      dot.position.set(node.x, node.y, node.z);
      dot.renderOrder = isHover ? 19 : 14;

      if (isHover) {
        hoverOrb.position.set(node.x, node.y, node.z);
        hoverOrb.visible = true;
      }

      const hit = new THREE.Mesh(new THREE.SphereGeometry(hitRadius, 10, 8), invisibleHitMat);
      hit.position.set(node.x, node.y, node.z);
      hit.userData = { kind: 'node', id: node.id, x: node.x, y: node.y, z: node.z };

      nodeGroup.add(dot, hit);
      nodeVisuals.set(node.id, dot);
      nodeHitMeshes.push(hit);
    }
    return nodeHitMeshes;
  }

  function highlightRail(railSpec, mode = 'delete') {
    clearGroup(railHighlightGroup);
    if (!railSpec) return;

    const { axis, u, v, lo, hi, profile = 20 } = railSpec;
    const [uAx, vAx] = ['x', 'y', 'z'].filter((k) => k !== axis);
    const pos = { x: 0, y: 0, z: 0 };
    pos[axis] = (lo + hi) / 2;
    pos[uAx] = u;
    pos[vAx] = v;

    const len = Math.max(10, (hi - lo) - profile + 6);
    const thick = profile + 6;
    const dims =
      axis === 'x' ? [len, thick, thick] :
      axis === 'y' ? [thick, len, thick] :
                     [thick, thick, len];

    const isAdd = mode === 'add';
    const geo = new THREE.BoxGeometry(...dims);
    const mesh = new THREE.Mesh(geo, isAdd ? railAddMat : railDelMat);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), isAdd ? railAddWire : railDelWire));
    railHighlightGroup.add(mesh);
  }

  function updateDrawPreview(drawState) {
    clearGroup(drawPreviewGroup);
    if (!drawState) return;

    const { step, anchor, bounds, valid } = drawState;
    const anchorMesh = new THREE.Mesh(new THREE.SphereGeometry(12, 14, 12), anchorMat);
    anchorMesh.position.set(anchor.x, anchor.y, anchor.z);
    anchorMesh.renderOrder = 20;
    drawPreviewGroup.add(anchorMesh);

    if (step === 'xy') {
      const w = Math.max(4, Math.abs(bounds.x1 - bounds.x0));
      const h = Math.max(4, Math.abs(bounds.y1 - bounds.y0));
      const geo = new THREE.BoxGeometry(w, h, 8);
      const mesh = new THREE.Mesh(geo, xyMat);
      mesh.position.set((bounds.x0 + bounds.x1) / 2, (bounds.y0 + bounds.y1) / 2, anchor.z);
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), xyWire));
      drawPreviewGroup.add(mesh);
    } else if (step === 'z') {
      const w = Math.max(4, Math.abs(bounds.x1 - bounds.x0));
      const h = Math.max(4, Math.abs(bounds.y1 - bounds.y0));
      const d = Math.max(4, Math.abs(bounds.z1 - bounds.z0));
      const geo = new THREE.BoxGeometry(w, h, d);
      const mesh = new THREE.Mesh(geo, valid ? boxValidMat : boxInvalidMat);
      mesh.position.set(
        (bounds.x0 + bounds.x1) / 2,
        (bounds.y0 + bounds.y1) / 2,
        (bounds.z0 + bounds.z1) / 2
      );
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), valid ? boxValidWire : boxInvalidWire));
      drawPreviewGroup.add(mesh);
    }
  }

  return {
    rebuildNodes,
    setHoveredNode,
    highlightRail,
    updateDrawPreview,
    getHitMeshes: () => nodeHitMeshes,
    setVisible(v) {
      nodeGroup.visible = Boolean(v);
      hoverIndicatorGroup.visible = Boolean(v);
    },
    dispose() {
      clearGroup(nodeGroup);
      clearGroup(hoverIndicatorGroup);
      clearGroup(railHighlightGroup);
      clearGroup(drawPreviewGroup);
      idleTex.dispose();
      hoverTex.dispose();
      [idleDotMat, hoverDotMat, hoverOrbMat, invisibleHitMat, railDelMat, railDelWire, railAddMat, railAddWire, xyMat, xyWire, boxValidMat, boxValidWire, boxInvalidMat, boxInvalidWire, anchorMat]
        .forEach((m) => m.dispose());
    },
  };
}