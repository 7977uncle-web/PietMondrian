// src/render/braceGeometry3d.js
import * as THREE from 'three';

function clearGroup(group) {
  while (group.children.length > 0) {
    const child = group.children.pop();
    child.traverse((obj) => {
      if (obj.geometry && !obj.isSprite) obj.geometry.dispose();
    });
  }
}

function axisVec(axis, sign) {
  return new THREE.Vector3(
    axis === 'x' ? sign : 0,
    axis === 'y' ? sign : 0,
    axis === 'z' ? sign : 0
  );
}

function pickOutSignForPlane(normalAxis, node, dirs, bounds) {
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

function makeWarningBlobTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  // Soft glowing red aura
  const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  grad.addColorStop(0, 'rgba(239, 68, 68, 0.96)');
  grad.addColorStop(0.45, 'rgba(239, 68, 68, 0.58)');
  grad.addColorStop(0.75, 'rgba(220, 38, 38, 0.22)');
  grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.fill();

  // Solid red core badge with crisp border and bold exclamation mark
  ctx.beginPath();
  ctx.arc(64, 64, 28, 0, Math.PI * 2);
  ctx.fillStyle = '#dc2626';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#fecaca';
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', 64, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createBraceRenderer(scene) {
  const group = new THREE.Group();
  const pairHighlightGroup = new THREE.Group();
  scene.add(group, pairHighlightGroup);

  const warnBlobTex = makeWarningBlobTexture();
  const warnBlobSpriteMat = new THREE.SpriteMaterial({
    map: warnBlobTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  const mats = {
    inner_brace: new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.45, roughness: 0.3 }),
    insertion: new THREE.MeshStandardMaterial({ color: 0xc084fc, metalness: 0.5, roughness: 0.28 }),
    outer_brace: new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.45, roughness: 0.3 }),
    collision: new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.7,
      roughness: 0.25,
    }),
    bolt: new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.4 }),
    highlight: new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.7, depthTest: false }),
    warnOrb: new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.38,
      depthTest: false,
      depthWrite: false,
    }),
  };
  const outlineMat = new THREE.LineBasicMaterial({ color: 0x0f172a });
  const highlightWire = new THREE.LineBasicMaterial({ color: 0xfacc15 });

  function buildGussetGeometry(p) {
    const leg = Math.max(18, p * 0.95);
    const width = Math.max(12, p * 0.8);
    const shape2d = new THREE.Shape();
    shape2d.moveTo(0, 0);
    shape2d.lineTo(leg, 0);
    shape2d.lineTo(leg, 3);
    shape2d.lineTo(3, leg);
    shape2d.lineTo(0, leg);
    shape2d.closePath();

    const geo = new THREE.ExtrudeGeometry(shape2d, { depth: width, bevelEnabled: false });
    geo.translate(0, 0, -width / 2);
    return geo;
  }

  function addInsertionPair(holder, d1, d2, p, mat) {
    const hp = p / 2;
    const v1 = axisVec(d1.axis, d1.sign);
    const v2 = axisVec(d2.axis, d2.sign);
    const v3 = new THREE.Vector3().crossVectors(v1, v2);
    const rotMatrix = new THREE.Matrix4().makeBasis(v1, v2, v3);

    const armLen = Math.max(20, p * 1.15);
    const slotW = Math.max(5.5, p * 0.3);
    const stripThick = 1.4;

    const pairGrp = new THREE.Group();
    pairGrp.quaternion.setFromRotationMatrix(rotMatrix);

    const arm1Geo = new THREE.BoxGeometry(armLen, stripThick, slotW);
    const arm1 = new THREE.Mesh(arm1Geo, mat);
    arm1.position.set(hp + armLen / 2, hp + 0.1, 0);
    arm1.add(new THREE.LineSegments(new THREE.EdgesGeometry(arm1Geo), outlineMat));

    const arm2Geo = new THREE.BoxGeometry(stripThick, armLen, slotW);
    const arm2 = new THREE.Mesh(arm2Geo, mat);
    arm2.position.set(hp + 0.1, hp + armLen / 2, 0);
    arm2.add(new THREE.LineSegments(new THREE.EdgesGeometry(arm2Geo), outlineMat));

    const screwGeo = new THREE.CylinderGeometry(1.5, 1.5, 1.6, 8);
    const s1 = new THREE.Mesh(screwGeo, mats.bolt);
    s1.position.set(hp + armLen * 0.68, hp + 0.45, 0);
    const s2 = new THREE.Mesh(screwGeo, mats.bolt);
    s2.rotation.z = Math.PI / 2;
    s2.position.set(hp + 0.45, hp + armLen * 0.68, 0);

    pairGrp.add(arm1, arm2, s1, s2);
    holder.add(pairGrp);
  }

  function renderBraces(topology, validation) {
    clearGroup(group);
    if (!topology || !validation?.joints) return;

    const p = topology.profile;
    const hp = p / 2;
    const gussetTemplate = buildGussetGeometry(p);

    for (const jt of validation.joints) {
      const { node, dirs, pairs, outerPlates, nodeId } = jt;
      const isCollision = validation.collidingJointIds?.has(nodeId);
      const isUnconnected = validation.unconnectedJointIds?.has(nodeId);

      const holder = new THREE.Group();
      holder.position.set(node.x, node.y, node.z);

      // Idiot-proof visual: glowing red blob + hovering "!" badge over any unconnected node
      if (isUnconnected) {
        const orbGeo = new THREE.SphereGeometry(Math.max(17, p * 0.9), 18, 14);
        const orb = new THREE.Mesh(orbGeo, mats.warnOrb);
        orb.renderOrder = 23;
        holder.add(orb);

        const blob = new THREE.Sprite(warnBlobSpriteMat);
        const blobSize = Math.max(46, p * 2.4);
        blob.scale.set(blobSize, blobSize, 1);
        blob.position.set(0, Math.max(24, p * 1.35), 0);
        blob.renderOrder = 26;
        holder.add(blob);
      }

      // 1. Per-pair Inner Braces & Hidden Insertions (skips 'none')
      for (const pr of pairs || []) {
        if (pr.type === 'none' || pr.type === 'outer_brace') continue;
        const mat = isCollision ? mats.collision : mats[pr.type] || mats.inner_brace;

        if (pr.type === 'inner_brace') {
          const v1 = axisVec(pr.d1.axis, pr.d1.sign);
          const v2 = axisVec(pr.d2.axis, pr.d2.sign);
          const v3 = new THREE.Vector3().crossVectors(v1, v2);
          const rotMatrix = new THREE.Matrix4().makeBasis(v1, v2, v3);

          const geo = gussetTemplate.clone();
          const mesh = new THREE.Mesh(geo, mat);
          mesh.quaternion.setFromRotationMatrix(rotMatrix);
          mesh.position.set(
            v1.x * hp + v2.x * hp,
            v1.y * hp + v2.y * hp,
            v1.z * hp + v2.z * hp
          );
          mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), outlineMat));
          holder.add(mesh);
        } else if (pr.type === 'insertion') {
          addInsertionPair(holder, pr.d1, pr.d2, p, mat);
        }
      }

      // 2. Planar Outer Brace plates ONLY on physically unobstructed planes (L / T / Cross)
      const armExt = Math.max(24, p * 1.35);
      const plateThick = Math.max(3.5, p * 0.2);
      const plateWidth = Math.max(16, p * 0.9);
      const halfW = plateWidth / 2;

      for (const pl of outerPlates || []) {
        const planeAxis = pl.normalAxis;
        const outSign = pickOutSignForPlane(planeAxis, node, dirs, topology.bounds);
        if (outSign === null) continue;

        const mat = isCollision ? mats.collision : mats.outer_brace;
        const outOffset = outSign * (hp + plateThick / 2 + 0.6);

        const hubDims =
          planeAxis === 'z' ? [plateWidth, plateWidth, plateThick] :
          planeAxis === 'x' ? [plateThick, plateWidth, plateWidth] :
                              [plateWidth, plateThick, plateWidth];
        const hubGeo = new THREE.BoxGeometry(...hubDims);
        const hub = new THREE.Mesh(hubGeo, mat);
        hub.position[planeAxis] = outOffset;
        hub.add(new THREE.LineSegments(new THREE.EdgesGeometry(hubGeo), outlineMat));
        holder.add(hub);

        for (const d of pl.dirs) {
          const dims =
            planeAxis === 'z'
              ? (d.axis === 'x' ? [armExt, plateWidth, plateThick] : [plateWidth, armExt, plateThick])
              : planeAxis === 'x'
                ? (d.axis === 'y' ? [plateThick, armExt, plateWidth] : [plateThick, plateWidth, armExt])
                : (d.axis === 'x' ? [armExt, plateThick, plateWidth] : [plateWidth, plateThick, armExt]);

          const armGeo = new THREE.BoxGeometry(...dims);
          const arm = new THREE.Mesh(armGeo, mat);
          arm.position[planeAxis] = outOffset;
          arm.position[d.axis] = d.sign * (halfW + armExt / 2);
          arm.add(new THREE.LineSegments(new THREE.EdgesGeometry(armGeo), outlineMat));
          holder.add(arm);

          const boltGeo = new THREE.CylinderGeometry(2.4, 2.4, plateThick + 1.4, 10);
          const bolt = new THREE.Mesh(boltGeo, mats.bolt);
          if (planeAxis === 'z') bolt.rotation.x = Math.PI / 2;
          else if (planeAxis === 'x') bolt.rotation.z = Math.PI / 2;
          bolt.position[planeAxis] = outOffset;
          bolt.position[d.axis] = d.sign * (halfW + armExt * 0.55);
          holder.add(bolt);
        }
      }

      group.add(holder);
    }

    gussetTemplate.dispose();
  }

  function highlightPair(topology, pairInfo) {
    clearGroup(pairHighlightGroup);
    if (!topology || !pairInfo) return;

    const { node, d1, d2 } = pairInfo;
    const p = topology.profile;
    const hp = p / 2;
    const v1 = axisVec(d1.axis, d1.sign);
    const v2 = axisVec(d2.axis, d2.sign);
    const v3 = new THREE.Vector3().crossVectors(v1, v2);
    const rotMatrix = new THREE.Matrix4().makeBasis(v1, v2, v3);

    const geo = buildGussetGeometry(p * 1.15);
    const mesh = new THREE.Mesh(geo, mats.highlight);
    mesh.quaternion.setFromRotationMatrix(rotMatrix);
    mesh.position.set(
      node.x + v1.x * hp + v2.x * hp,
      node.y + v1.y * hp + v2.y * hp,
      node.z + v1.z * hp + v2.z * hp
    );
    mesh.renderOrder = 22;
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), highlightWire));
    pairHighlightGroup.add(mesh);
  }

  return {
    renderBraces,
    highlightPair,
    setVisible(v) {
      group.visible = Boolean(v);
    },
    dispose() {
      clearGroup(group);
      clearGroup(pairHighlightGroup);
      warnBlobTex.dispose();
      warnBlobSpriteMat.dispose();
      Object.values(mats).forEach((m) => m.dispose());
      outlineMat.dispose();
      highlightWire.dispose();
    },
  };
}