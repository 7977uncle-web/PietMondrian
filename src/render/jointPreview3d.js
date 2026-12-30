// src/render/jointPreview3d.js
// Lightweight single-context Three.js mini-viewport that renders a zoomed-in
// corner with a smooth looping Exploded <-> Assembled animation for any joint
// in JOINT_CATALOG (supports 2020 / 3030 / 4040 profiles).
import * as THREE from 'three';
import { buildAccessoryMesh3D, buildRailAccessoryMesh3D } from './accessoryGeometry3d.js';

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Compute smooth looping explosion factor e in [0, 1] with brief pauses at
 * Assembled (0) and Exploded (1) so users can inspect both states clearly.
 */
function explosionCurve(elapsedSec) {
  const period = 4.6; // full cycle seconds
  const phase = (elapsedSec % period) / period;
  if (phase < 0.16) return 0; // hold assembled
  if (phase < 0.46) return easeInOutCubic((phase - 0.16) / 0.30); // explode
  if (phase < 0.64) return 1; // hold exploded
  if (phase < 0.94) return 1 - easeInOutCubic((phase - 0.64) / 0.30); // assemble
  return 0;
}

function buildSlottedRailMesh(length, p, railMat, slotMat, outlineMat) {
  const grp = new THREE.Group();
  const bodyGeo = new THREE.BoxGeometry(length, p, p);
  const body = new THREE.Mesh(bodyGeo, railMat);
  body.add(new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo), outlineMat));
  grp.add(body);

  // 4 T-slot grooves along the rail faces for crisp aluminum profile readability
  const slotW = Math.max(4.5, p * 0.28);
  const slotDepth = 0.8;
  const grooveH = new THREE.BoxGeometry(length + 0.1, slotW, slotDepth);
  const grooveV = new THREE.BoxGeometry(length + 0.1, slotDepth, slotW);

  const gFront = new THREE.Mesh(grooveH, slotMat);
  gFront.position.set(0, 0, p / 2 - slotDepth * 0.35);
  const gBack = new THREE.Mesh(grooveH, slotMat);
  gBack.position.set(0, 0, -(p / 2 - slotDepth * 0.35));
  const gTop = new THREE.Mesh(grooveV, slotMat);
  gTop.position.set(0, p / 2 - slotDepth * 0.35, 0);
  const gBot = new THREE.Mesh(grooveV, slotMat);
  gBot.position.set(0, -(p / 2 - slotDepth * 0.35), 0);

  grp.add(gFront, gBack, gTop, gBot);
  return grp;
}

function disposeObject(obj) {
  obj.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
  });
}

export function createJointPreview3D(canvasHostEl) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf8fafc);

  const camera = new THREE.PerspectiveCamera(32, 310 / 168, 1, 1000);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(310, 168, false);
  renderer.domElement.className = 'jp-canvas';
  canvasHostEl.appendChild(renderer.domElement);

  const syncSize = () => {
    const w = Math.max(120, Math.round(canvasHostEl.clientWidth || 310));
    const h = Math.max(120, Math.round(canvasHostEl.clientHeight || 168));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    renderer.render(scene, camera);
  };
  const ro = new ResizeObserver(syncSize);
  ro.observe(canvasHostEl);

  // Studio-clean 3-point lighting
  scene.add(new THREE.AmbientLight(0xffffff, 0.78));
  const key = new THREE.DirectionalLight(0xffffff, 0.95);
  key.position.set(110, 160, 140);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xdbeafe, 0.45);
  rim.position.set(-120, 60, -90);
  scene.add(rim);

  const mats = {
    rail: new THREE.MeshStandardMaterial({ color: 0xdbe2ea, metalness: 0.55, roughness: 0.32 }),
    slot: new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.3, roughness: 0.65 }),
    bracketDark: new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.45, roughness: 0.36 }),
    bracketBlue: new THREE.MeshStandardMaterial({ color: 0x0ea5e9, metalness: 0.48, roughness: 0.3 }),
    bracketPurple: new THREE.MeshStandardMaterial({ color: 0x8b5cf6, metalness: 0.5, roughness: 0.28 }),
    bracketTeal: new THREE.MeshStandardMaterial({ color: 0x14b8a6, metalness: 0.48, roughness: 0.28 }),
    bracketAmber: new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.45, roughness: 0.3 }),
    cubeMetal: new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.68, roughness: 0.24 }),
    cubeCap: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.15, roughness: 0.55 }),
    bolt: new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.28 }),
    sheetFlush: new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.52,
      roughness: 0.15,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
    sheetOverlay: new THREE.MeshPhysicalMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.52,
      roughness: 0.18,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
    outline: new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.45 }),
  };

  const root = new THREE.Group();
  scene.add(root);

  let animItems = []; // { obj, base: Vector3, offset: Vector3 }
  let currentJointId = 'inner_brace';
  let currentProfile = 20;
  let playing = true;
  let active = false;
  let rafId = null;
  let elapsed = 0;
  let lastTs = 0;
  let onPhaseChange = null;

  function registerAnim(obj, offsetVec) {
    animItems.push({
      obj,
      base: obj.position.clone(),
      offset: offsetVec.clone(),
    });
  }

  function rebuildScene() {
    while (root.children.length > 0) {
      const ch = root.children.pop();
      disposeObject(ch);
    }
    animItems = [];

    const p = currentProfile;
    const hp = p / 2;
    const railLen = p * 3.8;
    const jid = currentJointId;
    const is3Way = jid === 'corner_insertion' || jid === 'corner_block';
    const isCube = jid === 'l_block' || jid === 'corner_block';
    const isGasket = jid === 'slot_gasket_70' || jid === 'slot_gasket_90';
    const isInline = jid === 'inline_extender';
    const isFloorAcc = jid === 'leveling_foot' || jid === 'caster_wheel';
    const isRailAcc = jid === 'bar_holder_side' || jid === 'bar_holder_front';

    if (isFloorAcc) {
      // Vertical post + Foot-Cup Adapter + Leveling Foot or Locking Swivel Caster exploding downward
      const postLen = p * 3.4;
      const post = buildSlottedRailMesh(postLen, p, mats.rail, mats.slot, mats.outline);
      post.rotation.z = Math.PI / 2;
      post.position.set(0, postLen / 2 - hp, 0);
      root.add(post);

      const accMesh = buildAccessoryMesh3D(jid, p, { studio: false, outlineMat: mats.outline });
      accMesh.position.set(0, 0, 0);
      root.add(accMesh);
      registerAnim(accMesh, new THREE.Vector3(0, -p * 1.35, 0));

      const dist = p * 6.8;
      camera.position.set(dist * 0.85, dist * 0.35, dist * 1.0);
      camera.lookAt(0, -p * 0.65, 0);
      applyExplosion(explosionCurve(elapsed));
      renderer.render(scene, camera);
      return;
    }

    if (isRailAcc) {
      // Horizontal rail + SK Side or SHF Front Bar Holder + round steel shaft exploding out
      const rLen = p * 4.4;
      const rail = buildSlottedRailMesh(rLen, p, mats.rail, mats.slot, mats.outline);
      rail.position.set(0, 0, 0);
      root.add(rail);

      const holderMesh = buildRailAccessoryMesh3D(
        { type: jid, boreMm: 10, railAxis: 'x', x: 0, y: 0, z: 0, mountAxis: 'y', mountSign: 1 },
        p,
        { studio: false, outlineMat: mats.outline }
      );
      root.add(holderMesh);
      registerAnim(holderMesh, new THREE.Vector3(0, p * 0.95, 0));

      // Round steel rod demonstrating shaft orientation
      const rodGeo = new THREE.CylinderGeometry(5, 5, p * 3.4, 20);
      const rod = new THREE.Mesh(rodGeo, mats.cubeMetal);
      rod.add(new THREE.LineSegments(new THREE.EdgesGeometry(rodGeo), mats.outline));
      if (jid === 'bar_holder_side') {
        rod.rotation.x = Math.PI / 2;
        rod.position.set(0, hp + 17, 0);
        registerAnim(rod, new THREE.Vector3(0, p * 0.95, p * 1.55));
      } else {
        rod.position.set(0, hp + p * 1.7 + 4, 0);
        registerAnim(rod, new THREE.Vector3(0, p * 2.1, 0));
      }
      root.add(rod);

      const dist = p * 6.5;
      camera.position.set(dist * 0.82, dist * 0.72, dist * 1.0);
      camera.lookAt(0, p * 0.75, 0);
      applyExplosion(explosionCurve(elapsed));
      renderer.render(scene, camera);
      return;
    }

    if (isInline) {
      // Two collinear rails meeting end-to-end with straight T-slot splice bar (一字条) + 4 set screws
      const halfLen = p * 2.8;
      const leftRail = buildSlottedRailMesh(halfLen, p, mats.rail, mats.slot, mats.outline);
      leftRail.position.set(-halfLen / 2, 0, 0);
      root.add(leftRail);
      registerAnim(leftRail, new THREE.Vector3(-p * 0.55, 0, 0));

      const rightRail = buildSlottedRailMesh(halfLen, p, mats.rail, mats.slot, mats.outline);
      rightRail.position.set(halfLen / 2, 0, 0);
      root.add(rightRail);
      registerAnim(rightRail, new THREE.Vector3(p * 0.55, 0, 0));

      const barLen = p * 3.4;
      const slotW = Math.max(5.5, p * 0.3);
      const barGrp = new THREE.Group();
      const barGeo = new THREE.BoxGeometry(barLen, 3.0, slotW);
      const barMesh = new THREE.Mesh(barGeo, mats.bracketPurple);
      barMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(barGeo), mats.outline));
      barMesh.position.set(0, hp + 0.5, 0);
      barGrp.add(barMesh);

      const screwGeo = new THREE.CylinderGeometry(p * 0.11, p * 0.11, 4.0, 10);
      for (const sx of [-barLen * 0.38, -barLen * 0.14, barLen * 0.14, barLen * 0.38]) {
        const s = new THREE.Mesh(screwGeo, mats.bolt);
        s.position.set(sx, hp + 1.2, 0);
        barGrp.add(s);
      }
      root.add(barGrp);
      registerAnim(barGrp, new THREE.Vector3(0, p * 1.25, 0));

      const dist = p * 6.0;
      camera.position.set(dist * 0.65, dist * 0.62, dist * 1.05);
      camera.lookAt(0, p * 0.35, 0);
      applyExplosion(explosionCurve(elapsed));
      renderer.render(scene, camera);
      return;
    }

    if (isGasket) {
      // Single horizontal rail + thin sheet sliding into top T-slot + black rubber gasket wedging the gap
      const rLen = p * 4.2;
      const rail = buildSlottedRailMesh(rLen, p, mats.rail, mats.slot, mats.outline);
      rail.position.set(rLen * 0.25, 0, 0);
      root.add(rail);

      const sheetThick = jid === 'slot_gasket_90' ? 2.2 : 3.2;
      const sheetH = p * 2.2;
      const sheetGeo = new THREE.BoxGeometry(rLen * 0.86, sheetH, sheetThick);
      const sheet = new THREE.Mesh(sheetGeo, mats.sheetFlush);
      sheet.add(new THREE.LineSegments(new THREE.EdgesGeometry(sheetGeo), mats.outline));
      sheet.position.set(rLen * 0.25, hp + sheetH / 2 - p * 0.22, -sheetThick * 0.35);
      root.add(sheet);
      registerAnim(sheet, new THREE.Vector3(0, p * 0.85, 0));

      const gasketThick = jid === 'slot_gasket_90' ? 4.0 : 3.0;
      const gasketH = p * 0.42;
      const gasketGeo = new THREE.BoxGeometry(rLen * 0.88, gasketH, gasketThick);
      const gasket = new THREE.Mesh(gasketGeo, mats.bracketDark);
      gasket.add(new THREE.LineSegments(new THREE.EdgesGeometry(gasketGeo), mats.outline));
      gasket.position.set(rLen * 0.25, hp + gasketH * 0.15, sheetThick * 0.45 + gasketThick * 0.35);
      root.add(gasket);
      registerAnim(gasket, new THREE.Vector3(0, p * 1.55, p * 0.55));

      const dist = p * 5.4;
      camera.position.set(dist * 0.9, dist * 0.65, dist * 0.95);
      camera.lookAt(rLen * 0.22, p * 0.55, 0);
      applyExplosion(explosionCurve(elapsed));
      renderer.render(scene, camera);
      return;
    }

    // 1. Build extruded rails meeting at origin (0,0,0)
    // Vertical Y post (+Y)
    const ciBaseT = jid === 'corner_insertion' ? (p >= 35 ? 9.5 : p >= 25 ? 6.0 : 5.0) : 0;
    const yStart = isCube ? hp : jid === 'corner_insertion' ? -hp + ciBaseT : -hp;
    const yLen = railLen - (yStart + hp);
    const yRail = buildSlottedRailMesh(yLen, p, mats.rail, mats.slot, mats.outline);
    yRail.rotation.z = Math.PI / 2;
    yRail.position.set(0, yStart + yLen / 2, 0);
    root.add(yRail);
    if (isCube || jid === 'corner_insertion') {
      registerAnim(yRail, new THREE.Vector3(0, p * 0.85, 0));
    }

    // Horizontal X rail (+X)
    const xLen = railLen - hp;
    const xRail = buildSlottedRailMesh(xLen, p, mats.rail, mats.slot, mats.outline);
    xRail.position.set(hp + xLen / 2, 0, 0);
    root.add(xRail);
    registerAnim(xRail, new THREE.Vector3(p * (jid === 'corner_insertion' ? 0.85 : 0.55), 0, 0));

    // Depth Z rail (+Z) for 3-way joints
    if (is3Way) {
      const zLen = railLen - hp;
      const zRail = buildSlottedRailMesh(zLen, p, mats.rail, mats.slot, mats.outline);
      zRail.rotation.y = -Math.PI / 2;
      zRail.position.set(0, 0, hp + zLen / 2);
      root.add(zRail);
      registerAnim(zRail, new THREE.Vector3(0, 0, p * (jid === 'corner_insertion' ? 0.85 : 0.55)));
    }

    // 2. Build joint hardware + bolts + optional sheet
    if (jid === 'inner_brace') {
      const leg = Math.max(18, p * 0.98);
      const width = Math.max(13, p * 0.82);
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(leg, 0);
      shape.lineTo(leg, 3);
      shape.lineTo(3, leg);
      shape.lineTo(0, leg);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
      geo.translate(0, 0, -width / 2);
      const gusset = new THREE.Mesh(geo, mats.bracketDark);
      gusset.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), mats.outline));
      gusset.position.set(hp, hp, 0);
      root.add(gusset);
      registerAnim(gusset, new THREE.Vector3(p * 0.85, p * 0.85, 0));

      const boltGeo = new THREE.CylinderGeometry(p * 0.12, p * 0.12, p * 0.35, 12);
      const b1 = new THREE.Mesh(boltGeo, mats.bolt);
      b1.position.set(hp + leg * 0.55, hp + 2.5, 0);
      root.add(b1);
      registerAnim(b1, new THREE.Vector3(p * 0.85, p * 1.6, 0));

      const b2 = new THREE.Mesh(boltGeo, mats.bolt);
      b2.rotation.z = Math.PI / 2;
      b2.position.set(hp + 2.5, hp + leg * 0.55, 0);
      root.add(b2);
      registerAnim(b2, new THREE.Vector3(p * 1.6, p * 0.85, 0));
    } else if (jid === 'inner_brace_flush' || jid === 'inner_brace_overlay') {
      const isFlush = jid === 'inner_brace_flush';
      const totalLen = Math.max(38, p * 1.98);
      const boss = Math.max(19, p * 1.0);
      const flange = Math.max(4.5, p * 0.25);
      const width = isFlush ? Math.max(10, p - 6) : p;

      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(totalLen, 0);
      shape.lineTo(totalLen, flange);
      shape.lineTo(boss, flange);
      shape.lineTo(boss, boss);
      shape.lineTo(flange, boss);
      shape.lineTo(flange, totalLen);
      shape.lineTo(0, totalLen);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
      geo.translate(0, 0, -width / 2);

      const braceGrp = new THREE.Group();
      braceGrp.position.set(hp, hp, 0);
      const mesh = new THREE.Mesh(geo, mats.bracketDark);
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), mats.outline));
      braceGrp.add(mesh);

      const holeGeo = new THREE.CylinderGeometry(p * 0.14, p * 0.14, width + 0.8, 12);
      holeGeo.rotateX(Math.PI / 2);
      const hole = new THREE.Mesh(holeGeo, mats.bolt);
      hole.position.set(boss * 0.5, boss * 0.5, 0);
      braceGrp.add(hole);
      root.add(braceGrp);
      registerAnim(braceGrp, new THREE.Vector3(p * 0.8, p * 0.8, 0));

      // Translucent Flush or Overlay panel sliding in along +Z with mounting screw!
      const sheetThick = 3;
      const sheetW = railLen * 0.78;
      const sheetGeo = new THREE.BoxGeometry(sheetW, sheetW, sheetThick);
      const sheet = new THREE.Mesh(sheetGeo, isFlush ? mats.sheetFlush : mats.sheetOverlay);
      sheet.add(new THREE.LineSegments(new THREE.EdgesGeometry(sheetGeo), mats.outline));
      if (isFlush) {
        // Sits inside the frame opening, flush with the front face of the extrusion (resting on C-14 step)
        sheet.position.set(hp + sheetW / 2 + 0.6, hp + sheetW / 2 + 0.6, width / 2 + sheetThick / 2);
      } else {
        // Covers the exterior face of both rails + full-width C-20 bracket
        sheet.position.set(sheetW / 2 - hp * 0.7, sheetW / 2 - hp * 0.7, hp + sheetThick / 2 + 0.2);
      }
      root.add(sheet);
      registerAnim(sheet, new THREE.Vector3(0, 0, p * 1.45));

      // Side M6 panel screw sliding in along +Z
      const screwGeo = new THREE.CylinderGeometry(p * 0.13, p * 0.13, p * 0.45, 12);
      screwGeo.rotateX(Math.PI / 2);
      const pScrew = new THREE.Mesh(screwGeo, mats.bolt);
      pScrew.position.set(
        hp + boss * 0.5,
        hp + boss * 0.5,
        (isFlush ? width / 2 + sheetThick : hp + sheetThick) + p * 0.15
      );
      root.add(pScrew);
      registerAnim(pScrew, new THREE.Vector3(0, 0, p * 2.25));
    } else if (jid === 'insertion' || jid === 'insertion_holed') {
      const withHole = jid === 'insertion_holed';
      const armLen = p * 1.25;
      const slotW = p * 0.3;
      const grp = new THREE.Group();
      const mat = withHole ? mats.bracketTeal : mats.bracketPurple;

      const a1 = new THREE.Mesh(new THREE.BoxGeometry(armLen, 2.2, slotW), mat);
      a1.position.set(hp + armLen / 2, hp + 0.3, 0);
      const a2 = new THREE.Mesh(new THREE.BoxGeometry(2.2, armLen, slotW), mat);
      a2.position.set(hp + 0.3, hp + armLen / 2, 0);
      grp.add(a1, a2);

      if (withHole) {
        const tabLeg = p * 0.72;
        const tabShape = new THREE.Shape();
        tabShape.moveTo(0, 0);
        tabShape.lineTo(tabLeg, 0);
        tabShape.lineTo(0, tabLeg);
        tabShape.closePath();
        const tabGeo = new THREE.ExtrudeGeometry(tabShape, { depth: slotW, bevelEnabled: false });
        tabGeo.translate(hp, hp, -slotW / 2);
        grp.add(new THREE.Mesh(tabGeo, mat));
      }
      root.add(grp);
      registerAnim(grp, new THREE.Vector3(p * 0.75, p * 0.75, 0));

      if (withHole) {
        const sheetW = railLen * 0.76;
        const sheetGeo = new THREE.BoxGeometry(sheetW, sheetW, 3);
        const sheet = new THREE.Mesh(sheetGeo, mats.sheetFlush);
        sheet.position.set(hp + sheetW / 2 + 0.6, hp + sheetW / 2 + 0.6, slotW / 2 + 1.8);
        root.add(sheet);
        registerAnim(sheet, new THREE.Vector3(0, 0, p * 1.5));
      }
    } else if (jid === 'outer_slot_insertion') {
      // Flush anchor block in outer (+Z) T-slot of X rail + axial pull bolt + T-nut in Y rail slot
      const blockLen = Math.max(22, p * 1.15);
      const slotW = Math.max(5.5, p * 0.3);
      const blkGeo = new THREE.BoxGeometry(blockLen, slotW, 3.2);
      const blk = new THREE.Mesh(blkGeo, mats.bracketTeal);
      blk.add(new THREE.LineSegments(new THREE.EdgesGeometry(blkGeo), mats.outline));
      blk.position.set(hp + blockLen / 2 + 1, 0, hp - 0.6);
      root.add(blk);
      registerAnim(blk, new THREE.Vector3(p * 0.9, 0, p * 0.95));

      // Two set screws inside anchor block
      const sGeo = new THREE.CylinderGeometry(p * 0.1, p * 0.1, 3.8, 10);
      sGeo.rotateX(Math.PI / 2);
      for (const frac of [0.32, 0.7]) {
        const s = new THREE.Mesh(sGeo, mats.bolt);
        s.position.set(hp + 1 + blockLen * frac, 0, hp - 0.4);
        root.add(s);
        registerAnim(s, new THREE.Vector3(p * 0.9, 0, p * 1.45));
      }

      // Axial pull bolt passing through anchor block into T-nut inside Y rail
      const boltLen = blockLen + p * 0.65;
      const pullBoltGeo = new THREE.CylinderGeometry(p * 0.12, p * 0.12, boltLen, 12);
      pullBoltGeo.rotateZ(Math.PI / 2);
      const pullBolt = new THREE.Mesh(pullBoltGeo, mats.bolt);
      pullBolt.position.set(hp + boltLen / 2 - p * 0.35, 0, hp - 0.8);
      root.add(pullBolt);
      registerAnim(pullBolt, new THREE.Vector3(p * 1.95, 0, p * 0.95));

      // T-nut inside the vertical Y rail mating slot
      const tnutGeo = new THREE.BoxGeometry(p * 0.32, p * 0.48, p * 0.34);
      const tnut = new THREE.Mesh(tnutGeo, mats.cubeMetal);
      tnut.add(new THREE.LineSegments(new THREE.EdgesGeometry(tnutGeo), mats.outline));
      tnut.position.set(hp - p * 0.18, 0, hp - 0.8);
      root.add(tnut);
      registerAnim(tnut, new THREE.Vector3(0, p * 0.6, p * 0.65));
    } else if (jid === 'corner_insertion') {
      // Exact 三维连接件 assembly: p×p×baseT square base at bottom (-hp),
      // 2 horizontal prongs sliding into X & Z rail bottom T-slots,
      // 2 vertical prongs rising up into the shortened Y post's T-slots.
      const baseT = ciBaseT;
      const horizLen = p >= 35 ? 34.5 : p >= 25 ? 25 : 15;
      const vertLen = p >= 35 ? 34 : p >= 25 ? 24 : 15;
      const slotW = Math.max(5.5, p * 0.28);
      const baseY = -hp + baseT / 2;

      const grp = new THREE.Group();
      const mat = mats.bracketPurple;

      // Square base cap plate (p × baseT × p) at bottom of corner
      const baseGeo = new THREE.BoxGeometry(p - 0.1, baseT, p - 0.1);
      const base = new THREE.Mesh(baseGeo, mat);
      base.position.set(0, baseY, 0);
      base.add(new THREE.LineSegments(new THREE.EdgesGeometry(baseGeo), mats.outline));
      grp.add(base);

      // Horizontal X prong (into X rail bottom T-slot)
      const pxGeo = new THREE.BoxGeometry(horizLen, baseT * 0.72, slotW);
      const px = new THREE.Mesh(pxGeo, mat);
      px.position.set(hp + horizLen / 2, baseY, 0);
      px.add(new THREE.LineSegments(new THREE.EdgesGeometry(pxGeo), mats.outline));
      grp.add(px);

      // Horizontal Z prong (into Z rail bottom T-slot)
      const pzGeo = new THREE.BoxGeometry(slotW, baseT * 0.72, horizLen);
      const pz = new THREE.Mesh(pzGeo, mat);
      pz.position.set(0, baseY, hp + horizLen / 2);
      pz.add(new THREE.LineSegments(new THREE.EdgesGeometry(pzGeo), mats.outline));
      grp.add(pz);

      // Two vertical prongs rising straight up from the top of the square base into Y post slots
      const vTopBase = -hp + baseT;
      const py1Geo = new THREE.BoxGeometry(slotW * 0.65, vertLen, slotW);
      const py1 = new THREE.Mesh(py1Geo, mat);
      py1.position.set(hp - slotW * 0.45, vTopBase + vertLen / 2, 0);
      py1.add(new THREE.LineSegments(new THREE.EdgesGeometry(py1Geo), mats.outline));
      grp.add(py1);

      const py2Geo = new THREE.BoxGeometry(slotW, vertLen, slotW * 0.65);
      const py2 = new THREE.Mesh(py2Geo, mat);
      py2.position.set(0, vTopBase + vertLen / 2, hp - slotW * 0.45);
      py2.add(new THREE.LineSegments(new THREE.EdgesGeometry(py2Geo), mats.outline));
      grp.add(py2);

      // Set screws on prongs
      const sGeo = new THREE.CylinderGeometry(p * 0.09, p * 0.09, baseT, 8);
      const sx1 = new THREE.Mesh(sGeo, mats.bolt);
      sx1.position.set(hp + horizLen * 0.6, baseY, 0);
      const sz1 = new THREE.Mesh(sGeo, mats.bolt);
      sz1.position.set(0, baseY, hp + horizLen * 0.6);
      grp.add(sx1, sz1);

      root.add(grp);
      // Connector stays anchored at corner while X, Y, Z rails explode cleanly off the 3 prongs!
    } else if (jid === 'outer_brace') {
      const plateThick = Math.max(3.5, p * 0.2);
      const plateW = p * 0.92;
      const armExt = p * 1.4;
      const grp = new THREE.Group();
      const zOff = hp + plateThick / 2 + 0.5;
      const hub = new THREE.Mesh(new THREE.BoxGeometry(plateW, plateW, plateThick), mats.bracketAmber);
      hub.position.set(0, 0, zOff);
      const ax = new THREE.Mesh(new THREE.BoxGeometry(armExt, plateW, plateThick), mats.bracketAmber);
      ax.position.set(plateW / 2 + armExt / 2, 0, zOff);
      const ay = new THREE.Mesh(new THREE.BoxGeometry(plateW, armExt, plateThick), mats.bracketAmber);
      ay.position.set(0, plateW / 2 + armExt / 2, zOff);
      grp.add(hub, ax, ay);
      root.add(grp);
      registerAnim(grp, new THREE.Vector3(0, 0, p * 1.2));

      const boltGeo = new THREE.CylinderGeometry(p * 0.13, p * 0.13, plateThick + 2, 12);
      boltGeo.rotateX(Math.PI / 2);
      for (const [bx, by] of [
        [plateW / 2 + armExt * 0.55, 0],
        [0, plateW / 2 + armExt * 0.55],
      ]) {
        const bolt = new THREE.Mesh(boltGeo, mats.bolt);
        bolt.position.set(bx, by, zOff + 1);
        root.add(bolt);
        registerAnim(bolt, new THREE.Vector3(0, 0, p * 2.0));
      }
    } else if (jid === 'l_block' || jid === 'corner_block') {
      const cubeGeo = new THREE.BoxGeometry(p - 0.15, p - 0.15, p - 0.15);
      const cube = new THREE.Mesh(cubeGeo, mats.cubeMetal);
      cube.add(new THREE.LineSegments(new THREE.EdgesGeometry(cubeGeo), mats.outline));
      root.add(cube);

      const capGeo = new THREE.CylinderGeometry(p * 0.31, p * 0.31, 1.2, 18);
      const boltGeo = new THREE.CylinderGeometry(p * 0.15, p * 0.15, p * 0.55, 12);
      const dirs = is3Way ? ['x', 'y', 'z'] : ['x', 'y'];

      for (const ax of dirs) {
        const bolt = new THREE.Mesh(boltGeo, mats.bolt);
        const cap = new THREE.Mesh(capGeo, mats.cubeCap);
        const dirVec = new THREE.Vector3(ax === 'x' ? -1 : 0, ax === 'y' ? -1 : 0, ax === 'z' ? -1 : 0);
        if (ax === 'x') {
          bolt.rotation.z = Math.PI / 2;
          cap.rotation.z = Math.PI / 2;
        } else if (ax === 'z') {
          bolt.rotation.x = Math.PI / 2;
          cap.rotation.x = Math.PI / 2;
        }
        bolt.position.copy(dirVec).multiplyScalar(hp * 0.6);
        cap.position.copy(dirVec).multiplyScalar(hp + 0.3);
        root.add(bolt, cap);
        registerAnim(bolt, dirVec.clone().multiplyScalar(p * 0.95));
        registerAnim(cap, dirVec.clone().multiplyScalar(p * 1.65));
      }
    } else if (jid === 'arm_screwed' || jid === 'arm_screwless') {
      const isScrewed = jid === 'arm_screwed';
      const sheetT = Math.max(4, p * 0.24);
      const sheetW = p * 2.55;
      const sheetH = p * 2.25;
      const armLen = p * 1.45;
      const baseW = p * 0.62;
      const baseH = p * 0.32;
      const ledgeDepth = p * 0.58;
      const ledgeT = Math.max(3, p * 0.16);
      const armX = hp + p * 1.75;

      // Flush sheet sitting inside the frame opening
      const sheetGeo = new THREE.BoxGeometry(sheetW, sheetH, sheetT);
      const sheet = new THREE.Mesh(sheetGeo, mats.sheetFlush);
      sheet.add(new THREE.LineSegments(new THREE.EdgesGeometry(sheetGeo), mats.outline));
      sheet.position.set(hp + sheetW / 2 + 1.5, hp + sheetH / 2 + 1.5, 0);
      root.add(sheet);
      registerAnim(sheet, new THREE.Vector3(0, 0, p * 1.15));

      // Support arm group anchored into the bottom X rail T-slot
      const armGrp = new THREE.Group();
      const baseGeo = new THREE.BoxGeometry(armLen, baseH, baseW);
      const baseMesh = new THREE.Mesh(baseGeo, isScrewed ? mats.bracketBlue : mats.bracketTeal);
      baseMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(baseGeo), mats.outline));
      baseMesh.position.set(0, baseH / 2, -(sheetT / 2 + baseW / 2 - 1.5));
      armGrp.add(baseMesh);

      // Vertical back ledge cradling the rear face of the flush sheet
      const ledgeGeo = new THREE.BoxGeometry(armLen, ledgeDepth, ledgeT);
      const ledgeMesh = new THREE.Mesh(ledgeGeo, isScrewed ? mats.bracketBlue : mats.bracketTeal);
      ledgeMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(ledgeGeo), mats.outline));
      ledgeMesh.position.set(0, baseH + ledgeDepth / 2 - 0.5, -(sheetT / 2 + ledgeT / 2 + 0.4));
      armGrp.add(ledgeMesh);

      if (!isScrewed) {
        // Screwless front retaining lip that holds the sheet without drilling
        const lipH = Math.max(3.2, p * 0.18);
        const lipGeo = new THREE.BoxGeometry(armLen, lipH, sheetT + ledgeT * 2 + 0.8);
        const lipMesh = new THREE.Mesh(lipGeo, mats.bracketTeal);
        lipMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(lipGeo), mats.outline));
        lipMesh.position.set(0, baseH + lipH / 2 - 0.5, 0);
        armGrp.add(lipMesh);
      }

      armGrp.position.set(armX, hp, 0);
      root.add(armGrp);
      registerAnim(armGrp, new THREE.Vector3(0, p * 0.55, -p * 0.45));

      // Rail T-nut bolt clamping the arm onto the X rail
      const railBoltGeo = new THREE.CylinderGeometry(p * 0.11, p * 0.11, p * 0.42, 12);
      const railBolt = new THREE.Mesh(railBoltGeo, mats.bolt);
      railBolt.position.set(armX, hp + baseH + 1.5, -(sheetT / 2 + baseW / 2 - 1.5));
      root.add(railBolt);
      registerAnim(railBolt, new THREE.Vector3(0, p * 1.25, -p * 0.45));

      // Panel bolt through sheet (only for Screw Hole variant)
      if (isScrewed) {
        const pBoltGeo = new THREE.CylinderGeometry(p * 0.11, p * 0.11, sheetT + ledgeT + 3.2, 12);
        pBoltGeo.rotateX(Math.PI / 2);
        const pBolt = new THREE.Mesh(pBoltGeo, mats.bolt);
        pBolt.position.set(armX, hp + baseH + ledgeDepth * 0.52, 0.5);
        root.add(pBolt);
        registerAnim(pBolt, new THREE.Vector3(0, 0, p * 2.0));
      }
    }

    // Frame the corner cleanly
    const dist = p * (is3Way ? 6.4 : 5.8);
    camera.position.set(dist * 0.85, dist * 0.68, dist * 1.05);
    camera.lookAt(p * 0.65, p * 0.65, is3Way ? p * 0.55 : 0);
    applyExplosion(explosionCurve(elapsed));
    renderer.render(scene, camera);
  }

  function applyExplosion(e) {
    for (const item of animItems) {
      item.obj.position.copy(item.base).addScaledVector(item.offset, e);
    }
    if (onPhaseChange) {
      onPhaseChange(e);
    }
  }

  function tick(ts) {
    if (!active) {
      rafId = null;
      return;
    }
    rafId = requestAnimationFrame(tick);
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    if (playing) {
      elapsed += dt;
      const e = explosionCurve(elapsed);
      applyExplosion(e);
      // Subtle breathing orbit around the corner
      root.rotation.y = Math.sin(elapsed * 0.45) * 0.22;
    }
    renderer.render(scene, camera);
  }

  function start() {
    if (active) return;
    active = true;
    lastTs = 0;
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  function stop() {
    active = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function setJoint(jointId, profile = currentProfile) {
    const nextP = Number(profile) || 20;
    if (jointId === currentJointId && nextP === currentProfile && root.children.length > 0) return;
    currentJointId = jointId || 'inner_brace';
    currentProfile = nextP;
    elapsed = 0.7; // start right as explosion begins so user sees motion immediately
    rebuildScene();
  }

  function setPlaying(nextPlaying) {
    playing = Boolean(nextPlaying);
  }

  function setExplosionManual(val) {
    playing = false;
    applyExplosion(Math.max(0, Math.min(1, Number(val) || 0)));
    renderer.render(scene, camera);
  }

  function dispose() {
    stop();
    while (root.children.length > 0) {
      disposeObject(root.children.pop());
    }
    Object.values(mats).forEach((m) => m.dispose());
    renderer.dispose();
  }

  rebuildScene();

  return {
    setJoint,
    start,
    stop,
    setPlaying,
    isPlaying: () => playing,
    setExplosionManual,
    setOnPhaseChange(fn) {
      onPhaseChange = fn;
    },
    dispose,
  };
}
