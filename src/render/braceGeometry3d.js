// src/render/braceGeometry3d.js
import * as THREE from 'three';
import { createBitonalClashTexture, CLASH_RED, CLASH_YELLOW } from './clashPattern3d.js';
import { listInstalledAccessories, listInstalledRailAccessories } from '../core/accessories.js';
import { buildAccessoryMesh3D, buildRailAccessoryMesh3D } from './accessoryGeometry3d.js';
import { getCornerInsertionSpec, getInlineExtenderSpec } from '../core/jointRegistry.js';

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

  // Bitonal RED + YELLOW alternating striped circular warning badge (opaque, crisp black perimeter)
  ctx.save();
  ctx.beginPath();
  ctx.arc(64, 64, 44, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = CLASH_YELLOW;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = CLASH_RED;
  const stripeW = 16;
  for (let offset = -128; offset < 256; offset += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + stripeW, 0);
    ctx.lineTo(offset + stripeW - 128, 128);
    ctx.lineTo(offset - 128, 128);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Crisp black perimeter
  ctx.beginPath();
  ctx.arc(64, 64, 44, 0, Math.PI * 2);
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#111111';
  ctx.stroke();

  // Solid black inner disc with crisp white "!" for instant readability
  ctx.beginPath();
  ctx.arc(64, 64, 21, 0, Math.PI * 2);
  ctx.fillStyle = '#111111';
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 32px "Helvetica Neue", Helvetica, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', 64, 65);

  const tex = new THREE.CanvasTexture(canvas);
  if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createBraceRenderer(scene) {
  const group = new THREE.Group();
  const pairHighlightGroup = new THREE.Group();
  scene.add(group, pairHighlightGroup);

  const warnBlobTex = makeWarningBlobTexture();
  const clashStripeTex = createBitonalClashTexture({ repeatX: 2, repeatY: 2 });
  const warnOrbTex = createBitonalClashTexture({ repeatX: 3, repeatY: 2 });
  const warnBlobSpriteMat = new THREE.SpriteMaterial({
    map: warnBlobTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  const mats = {
    inner_brace: new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.45, roughness: 0.3 }),
    inner_brace_flush: new THREE.MeshStandardMaterial({ color: 0x0ea5e9, metalness: 0.5, roughness: 0.28 }),
    inner_brace_overlay: new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.5, roughness: 0.28 }),
    insertion: new THREE.MeshStandardMaterial({ color: 0xc084fc, metalness: 0.5, roughness: 0.28 }),
    insertion_holed: new THREE.MeshStandardMaterial({ color: 0x14b8a6, metalness: 0.48, roughness: 0.28 }),
    outer_slot_insertion: new THREE.MeshStandardMaterial({ color: 0x10b981, metalness: 0.52, roughness: 0.28 }),
    corner_insertion: new THREE.MeshStandardMaterial({ color: 0x818cf8, metalness: 0.52, roughness: 0.26 }),
    outer_brace: new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.45, roughness: 0.3 }),
    l_block: new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.62, roughness: 0.26 }),
    corner_block: new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.62, roughness: 0.26 }),
    cubeCap: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.2, roughness: 0.55 }),
    // Bitonal RED + YELLOW opaque stripes for colliding braces
    collision: new THREE.MeshStandardMaterial({
      map: clashStripeTex,
      roughness: 0.3,
      metalness: 0.1,
    }),
    bolt: new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.4 }),
    highlight: new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.7, depthTest: false }),
    // Less transparent bitonal RED + YELLOW orb for unconnected node warnings
    warnOrb: new THREE.MeshBasicMaterial({
      map: warnOrbTex,
      transparent: true,
      opacity: 0.88,
      depthTest: false,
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

  // Stepped inner L-brace (2020C-14 recessed flush mount vs 2020C-20 full-width overlay mount)
  function addSteppedInnerBrace(holder, d1, d2, p, mat, { recessed = true } = {}) {
    const hp = p / 2;
    const v1 = axisVec(d1.axis, d1.sign);
    const v2 = axisVec(d2.axis, d2.sign);
    const v3 = new THREE.Vector3().crossVectors(v1, v2);
    const rotMatrix = new THREE.Matrix4().makeBasis(v1, v2, v3);

    const totalLen = Math.max(38, p * 1.98);
    const boss = Math.max(19, p * 1.0);
    const flange = Math.max(4.5, p * 0.25);
    const width = recessed ? Math.max(10, p - 6) : p;

    const shape2d = new THREE.Shape();
    shape2d.moveTo(0, 0);
    shape2d.lineTo(totalLen, 0);
    shape2d.lineTo(totalLen, flange);
    shape2d.lineTo(boss, flange);
    shape2d.lineTo(boss, boss);
    shape2d.lineTo(flange, boss);
    shape2d.lineTo(flange, totalLen);
    shape2d.lineTo(0, totalLen);
    shape2d.closePath();

    const geo = new THREE.ExtrudeGeometry(shape2d, { depth: width, bevelEnabled: false });
    geo.translate(0, 0, -width / 2);

    const braceGrp = new THREE.Group();
    braceGrp.quaternion.setFromRotationMatrix(rotMatrix);
    braceGrp.position.set(
      v1.x * hp + v2.x * hp,
      v1.y * hp + v2.y * hp,
      v1.z * hp + v2.z * hp
    );

    const mesh = new THREE.Mesh(geo, mat);
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), outlineMat));
    braceGrp.add(mesh);

    // Side M6 threaded hole (for flush or overlay sheet screw)
    const sideHoleGeo = new THREE.CylinderGeometry(Math.max(2.6, p * 0.14), Math.max(2.6, p * 0.14), width + 1.0, 12);
    sideHoleGeo.rotateX(Math.PI / 2);
    const sideHole = new THREE.Mesh(sideHoleGeo, mats.bolt);
    sideHole.position.set(boss * 0.5, boss * 0.5, 0);
    braceGrp.add(sideHole);

    // Two rail mounting bolts on the outer flanges
    const boltGeo = new THREE.CylinderGeometry(Math.max(2.0, p * 0.11), Math.max(2.0, p * 0.11), flange + 1.2, 10);
    const b1 = new THREE.Mesh(boltGeo, mats.bolt);
    b1.position.set(totalLen - (totalLen - boss) * 0.5, flange * 0.5, 0);
    const b2 = new THREE.Mesh(boltGeo, mats.bolt);
    b2.rotation.z = Math.PI / 2;
    b2.position.set(flange * 0.5, totalLen - (totalLen - boss) * 0.5, 0);
    braceGrp.add(b1, b2);

    holder.add(braceGrp);
  }

  function addInsertionPair(holder, d1, d2, p, mat, { withHole = false } = {}) {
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

    // Insertion brace WITH screw hole: add triangular corner mounting tab + M5 screw hole
    if (withHole) {
      const tabLeg = Math.max(13, p * 0.7);
      const tabDepth = Math.max(5.5, p * 0.3);
      const tabShape = new THREE.Shape();
      tabShape.moveTo(0, 0);
      tabShape.lineTo(tabLeg, 0);
      tabShape.lineTo(0, tabLeg);
      tabShape.closePath();

      const tabGeo = new THREE.ExtrudeGeometry(tabShape, { depth: tabDepth, bevelEnabled: false });
      tabGeo.translate(hp, hp, -tabDepth / 2);
      const tabMesh = new THREE.Mesh(tabGeo, mat);
      tabMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(tabGeo), outlineMat));

      const holeGeo = new THREE.CylinderGeometry(2.3, 2.3, tabDepth + 1.2, 12);
      holeGeo.rotateX(Math.PI / 2);
      const holeMesh = new THREE.Mesh(holeGeo, mats.bolt);
      holeMesh.position.set(hp + tabLeg * 0.32, hp + tabLeg * 0.32, 0);

      pairGrp.add(tabMesh, holeMesh);
    }

    holder.add(pairGrp);
  }

  // Reusable primitive: Internal 3-Way Corner Insertion Brace (2020: 5mm, 3030: 6mm, 4040: 9.5mm base)
  function addCornerInsertion3Way(holder, dirs, p, mat) {
    const hp = p / 2;
    const ciSpec = getCornerInsertionSpec(p);
    const baseT = ciSpec.baseThickness;
    const armLen = ciSpec.horizProngLen || Math.max(15, p * 0.8);
    const vertLen = ciSpec.verticalProngLen || Math.max(15, p * 0.8);
    const slotW = Math.max(5.5, p * 0.3);
    const stripThick = 2.0;

    const dirByAxis = {};
    for (const d of dirs || []) dirByAxis[d.axis] = d.sign;
    const sx = dirByAxis.x || 1;
    const sy = dirByAxis.y || 1;
    const sz = dirByAxis.z || 1;

    // Exact p × p × baseThickness square base plate capping the shortened Y post end
    const baseY = -sy * (hp - baseT / 2);
    const collarGeo = new THREE.BoxGeometry(p - 0.1, baseT, p - 0.1);
    const collar = new THREE.Mesh(collarGeo, mat);
    collar.position.set(0, baseY, 0);
    collar.add(new THREE.LineSegments(new THREE.EdgesGeometry(collarGeo), outlineMat));
    holder.add(collar);

    // 3 orthogonal T-slot insertion prongs + set screws anchored to the base plate
    const makeProng = (dims, pos, screwPos, screwRotAxis) => {
      const geo = new THREE.BoxGeometry(...dims);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...pos);
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), outlineMat));
      holder.add(mesh);

      const sGeo = new THREE.CylinderGeometry(1.5, 1.5, 1.8, 8);
      if (screwRotAxis === 'x') sGeo.rotateX(Math.PI / 2);
      else if (screwRotAxis === 'z') sGeo.rotateZ(Math.PI / 2);
      const screw = new THREE.Mesh(sGeo, mats.bolt);
      screw.position.set(...screwPos);
      holder.add(screw);
    };

    // X prong (slides into X rail slot from base plate)
    makeProng(
      [armLen, stripThick, slotW],
      [sx * (hp + armLen / 2), baseY, 0],
      [sx * (hp + armLen * 0.65), baseY + sy * 0.5, 0],
      null
    );
    // Z prong (slides into Z rail slot from base plate)
    makeProng(
      [slotW, stripThick, armLen],
      [0, baseY, sz * (hp + armLen / 2)],
      [0, baseY + sy * 0.5, sz * (hp + armLen * 0.65)],
      null
    );
    // Y dual-slot vertical prongs (rise from base plate into shortened Y post inner slots)
    const vStart = -sy * (hp - baseT);
    makeProng(
      [stripThick, vertLen, slotW],
      [sx * (hp - stripThick * 0.4), vStart + sy * (vertLen / 2), 0],
      [sx * (hp + 0.1), vStart + sy * (vertLen * 0.6), 0],
      'z'
    );
    makeProng(
      [slotW, vertLen, stripThick],
      [0, vStart + sy * (vertLen / 2), sz * (hp - stripThick * 0.4)],
      [0, vStart + sy * (vertLen * 0.6), sz * (hp + 0.1)],
      'x'
    );
  }

  // Reusable primitive: Flush p×p×p Cube Block (2-Way L-Block & 3-Way Corner Block, Photos 2 & 3)
  function addCubeBlock(holder, dirs, p, mat) {
    const hp = p / 2;
    const cubeSize = Math.max(12, p - 0.15);
    const cubeGeo = new THREE.BoxGeometry(cubeSize, cubeSize, cubeSize);
    const cube = new THREE.Mesh(cubeGeo, mat);
    cube.add(new THREE.LineSegments(new THREE.EdgesGeometry(cubeGeo), outlineMat));
    holder.add(cube);

    // Snap-in cap discs on each exposed outer face opposite a connected rail direction
    const capRadius = Math.max(4.5, p * 0.31);
    const capThick = 0.9;
    const capGeo = new THREE.CylinderGeometry(capRadius, capRadius, capThick, 18);

    for (const d of dirs || []) {
      const cap = new THREE.Mesh(capGeo, mats.cubeCap);
      const outSign = -d.sign;
      if (d.axis === 'x') {
        cap.rotation.z = Math.PI / 2;
        cap.position.set(outSign * (hp + 0.15), 0, 0);
      } else if (d.axis === 'y') {
        cap.position.set(0, outSign * (hp + 0.15), 0);
      } else {
        cap.rotation.x = Math.PI / 2;
        cap.position.set(0, 0, outSign * (hp + 0.15));
      }
      holder.add(cap);
    }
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

      // 0a. Inline T-Slot Bar Extender (一字条) bridging an auto-split oversized rail
      if (jt.inlineExtender && jt.inlineAxis) {
        const extSpec = getInlineExtenderSpec(p);
        const ax = jt.inlineAxis;
        const barLen = extSpec.length || 100;
        const slotW = Math.max(5.5, p * 0.3);
        const stripT = 2.4;
        const extMat = mats.corner_insertion || mats.insertion;

        const dims =
          ax === 'x' ? [barLen, stripT, slotW] :
          ax === 'y' ? [stripT, barLen, slotW] :
                       [slotW, stripT, barLen];
        const barGeo = new THREE.BoxGeometry(...dims);
        const bar = new THREE.Mesh(barGeo, extMat);
        if (ax === 'x') bar.position.set(0, hp + 0.4, 0);
        else if (ax === 'y') bar.position.set(hp + 0.4, 0, 0);
        else bar.position.set(0, hp + 0.4, 0);
        bar.add(new THREE.LineSegments(new THREE.EdgesGeometry(barGeo), outlineMat));
        holder.add(bar);

        const sGeo = new THREE.CylinderGeometry(1.6, 1.6, 2.2, 8);
        if (ax === 'y') sGeo.rotateZ(Math.PI / 2);
        for (const frac of [-0.36, -0.14, 0.14, 0.36]) {
          const s = new THREE.Mesh(sGeo, mats.bolt);
          if (ax === 'x') s.position.set(barLen * frac, hp + 0.8, 0);
          else if (ax === 'y') s.position.set(hp + 0.8, barLen * frac, 0);
          else s.position.set(0, hp + 0.8, barLen * frac);
          holder.add(s);
        }
      }

      // 0. Node-level joints (3-Way Corner Insertion, 2-Way L-Block, 3-Way Corner Block)
      if (jt.nodeJointType) {
        const nodeMat = isCollision ? mats.collision : mats[jt.nodeJointType] || mats.corner_block;
        if (jt.nodeJointType === 'corner_insertion') {
          addCornerInsertion3Way(holder, dirs, p, nodeMat);
        } else if (jt.nodeJointType === 'l_block' || jt.nodeJointType === 'corner_block') {
          addCubeBlock(holder, dirs, p, nodeMat);
        }
        group.add(holder);
        continue;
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
        } else if (pr.type === 'inner_brace_flush') {
          addSteppedInnerBrace(holder, pr.d1, pr.d2, p, mat, { recessed: true });
        } else if (pr.type === 'inner_brace_overlay') {
          addSteppedInnerBrace(holder, pr.d1, pr.d2, p, mat, { recessed: false });
        } else if (pr.type === 'insertion') {
          addInsertionPair(holder, pr.d1, pr.d2, p, mat, { withHole: false });
        } else if (pr.type === 'insertion_holed') {
          addInsertionPair(holder, pr.d1, pr.d2, p, mat, { withHole: true });
        } else if (pr.type === 'outer_slot_insertion') {
          // Flush outer-slot anchor block + axial pull bolt riding inside the outer T-slot
          const v1 = axisVec(pr.d1.axis, pr.d1.sign);
          const v2 = axisVec(pr.d2.axis, pr.d2.sign);
          const v3 = new THREE.Vector3().crossVectors(v1, v2);
          const rotMatrix = new THREE.Matrix4().makeBasis(v1, v2, v3);
          const grp = new THREE.Group();
          grp.quaternion.setFromRotationMatrix(rotMatrix);

          const blockLen = Math.max(20, p * 1.05);
          const slotW = Math.max(5.5, p * 0.3);
          const blkGeo = new THREE.BoxGeometry(blockLen, slotW, 2.2);
          const blk = new THREE.Mesh(blkGeo, mat);
          blk.position.set(hp + blockLen / 2 + 1, 0, hp + 0.15);
          blk.add(new THREE.LineSegments(new THREE.EdgesGeometry(blkGeo), outlineMat));
          grp.add(blk);

          const sGeo = new THREE.CylinderGeometry(1.6, 1.6, 2.6, 8);
          sGeo.rotateX(Math.PI / 2);
          for (const frac of [0.32, 0.7]) {
            const s = new THREE.Mesh(sGeo, mats.bolt);
            s.position.set(hp + 1 + blockLen * frac, 0, hp + 0.3);
            grp.add(s);
          }
          holder.add(grp);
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

    // 3. Installed floor accessories (Leveling Feet & Locking Swivel Casters)
    const installedAcc = listInstalledAccessories(topology);
    for (const acc of installedAcc) {
      const accMesh = buildAccessoryMesh3D(acc.type, p, { studio: false, outlineMat });
      accMesh.position.set(acc.node.x, acc.node.y, acc.node.z);
      accMesh.userData = { kind: 'accessory', nodeId: acc.node.id, accessoryType: acc.type };
      group.add(accMesh);
    }

    // 4. Installed rail accessories (SK Side Bar Holders & SHF Front Bar Holders)
    const railAccs = listInstalledRailAccessories(topology);
    for (const ra of railAccs) {
      const raMesh = buildRailAccessoryMesh3D(ra, p, { studio: false, outlineMat });
      raMesh.userData = { kind: 'rail_accessory', id: ra.id, accessoryType: ra.type };
      group.add(raMesh);
    }

    gussetTemplate.dispose();
  }

  function highlightPair(topology, pairInfo) {
    clearGroup(pairHighlightGroup);
    if (!topology || !pairInfo || !pairInfo.node) return;

    const { node, d1, d2, pairs, previewType } = pairInfo;
    const p = topology.profile;
    const hp = p / 2;
    const pairList = Array.isArray(pairs) && pairs.length > 0 ? pairs : d1 && d2 ? [{ d1, d2 }] : [];
    if (pairList.length === 0) return;

    const holder = new THREE.Group();
    holder.position.set(node.x, node.y, node.z);

    const uniqueDirs = [];
    const seenDir = new Set();
    for (const pr of pairList) {
      for (const d of [pr.d1, pr.d2]) {
        const k = `${d.axis}:${d.sign}`;
        if (!seenDir.has(k)) {
          seenDir.add(k);
          uniqueDirs.push(d);
        }
      }
    }

    const type = previewType || 'inner_brace';

    const addGussetPreview = (pr, wireOnly = false) => {
      const v1 = axisVec(pr.d1.axis, pr.d1.sign);
      const v2 = axisVec(pr.d2.axis, pr.d2.sign);
      const v3 = new THREE.Vector3().crossVectors(v1, v2);
      const rotMatrix = new THREE.Matrix4().makeBasis(v1, v2, v3);
      const geo = buildGussetGeometry(p * 1.15);
      if (wireOnly) {
        const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo), highlightWire);
        wire.quaternion.setFromRotationMatrix(rotMatrix);
        wire.position.set(v1.x * hp + v2.x * hp, v1.y * hp + v2.y * hp, v1.z * hp + v2.z * hp);
        wire.renderOrder = 22;
        holder.add(wire);
        geo.dispose();
        return;
      }
      const mesh = new THREE.Mesh(geo, mats.highlight);
      mesh.quaternion.setFromRotationMatrix(rotMatrix);
      mesh.position.set(v1.x * hp + v2.x * hp, v1.y * hp + v2.y * hp, v1.z * hp + v2.z * hp);
      mesh.renderOrder = 22;
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), highlightWire));
      holder.add(mesh);
    };

    const addOuterPlatePreview = (pr) => {
      const planeAxis = ['x', 'y', 'z'].find((ax) => ax !== pr.d1.axis && ax !== pr.d2.axis);
      if (!planeAxis) return;
      const outSign = pickOutSignForPlane(planeAxis, node, uniqueDirs, topology.bounds) ?? 1;
      const plateThick = Math.max(4, p * 0.22);
      const plateWidth = p * 0.92;
      const halfW = plateWidth / 2;
      const armExt = p * 1.6;
      const outOffset = outSign * (hp + plateThick / 2 + 0.8);

      const hubDims =
        planeAxis === 'z' ? [plateWidth, plateWidth, plateThick] :
        planeAxis === 'x' ? [plateThick, plateWidth, plateWidth] :
                            [plateWidth, plateThick, plateWidth];
      const hubGeo = new THREE.BoxGeometry(...hubDims);
      const hub = new THREE.Mesh(hubGeo, mats.highlight);
      hub.position[planeAxis] = outOffset;
      hub.add(new THREE.LineSegments(new THREE.EdgesGeometry(hubGeo), highlightWire));
      holder.add(hub);

      for (const d of [pr.d1, pr.d2]) {
        const dims =
          planeAxis === 'z'
            ? (d.axis === 'x' ? [armExt, plateWidth, plateThick] : [plateWidth, armExt, plateThick])
            : planeAxis === 'x'
              ? (d.axis === 'y' ? [plateThick, armExt, plateWidth] : [plateThick, plateWidth, armExt])
              : (d.axis === 'x' ? [armExt, plateThick, plateWidth] : [plateWidth, plateThick, armExt]);
        const armGeo = new THREE.BoxGeometry(...dims);
        const arm = new THREE.Mesh(armGeo, mats.highlight);
        arm.position[planeAxis] = outOffset;
        arm.position[d.axis] = d.sign * (halfW + armExt / 2);
        arm.add(new THREE.LineSegments(new THREE.EdgesGeometry(armGeo), highlightWire));
        holder.add(arm);
      }
    };

    if (type === 'corner_insertion') {
      addCornerInsertion3Way(holder, uniqueDirs, p, mats.highlight);
    } else if (type === 'l_block' || type === 'corner_block') {
      addCubeBlock(holder, uniqueDirs, p, mats.highlight);
    } else {
      for (const pr of pairList) {
        if (type === 'none') {
          addGussetPreview(pr, true);
        } else if (type === 'inner_brace_flush') {
          addSteppedInnerBrace(holder, pr.d1, pr.d2, p, mats.highlight, { recessed: true });
        } else if (type === 'inner_brace_overlay') {
          addSteppedInnerBrace(holder, pr.d1, pr.d2, p, mats.highlight, { recessed: false });
        } else if (type === 'insertion' || type === 'default_insertion') {
          addInsertionPair(holder, pr.d1, pr.d2, p, mats.highlight, { withHole: false });
        } else if (type === 'insertion_holed') {
          addInsertionPair(holder, pr.d1, pr.d2, p, mats.highlight, { withHole: true });
        } else if (type === 'outer_brace') {
          addOuterPlatePreview(pr);
        } else {
          addGussetPreview(pr, false);
        }
      }
    }

    holder.traverse((obj) => {
      if (obj.isMesh || obj.isLineSegments) obj.renderOrder = 22;
    });
    pairHighlightGroup.add(holder);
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
      clashStripeTex.dispose();
      warnOrbTex.dispose();
      warnBlobSpriteMat.dispose();
      Object.values(mats).forEach((m) => m.dispose());
      outlineMat.dispose();
      highlightWire.dispose();
    },
  };
}