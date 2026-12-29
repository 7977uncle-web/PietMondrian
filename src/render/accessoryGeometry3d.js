// src/render/accessoryGeometry3d.js
// Shared Three.js geometry builder for placeable floor accessories:
// - Foot-Cup Adapter (脚杯连接件) + Adjustable Leveling Foot (M6×35, Ø40×18 mm)
// - Foot-Cup Adapter (脚杯连接件) + Locking Swivel Caster (M6-1.25", Ø32×13 mm, 43 mm H)
import * as THREE from 'three';

/**
 * Build a 3D group for one accessory attached beneath a floor leg node.
 * Local origin (0, 0, 0) is the center of the floor node; the bottom of the
 * extrusion is at y = -profile / 2, and the accessory extends downward from there.
 */
export function buildAccessoryMesh3D(type, profile = 20, { studio = false, outlineMat = null } = {}) {
  const p = Number(profile) || 20;
  const hp = p / 2;
  const grp = new THREE.Group();
  grp.name = `Accessory_${type}`;

  const metalMat = new THREE.MeshStandardMaterial({
    color: studio ? 0xcbd5e1 : 0x94a3b8,
    metalness: studio ? 0.82 : 0.58,
    roughness: studio ? 0.28 : 0.34,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.85,
    roughness: 0.22,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.08,
    roughness: 0.85,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.35,
    roughness: 0.5,
  });

  const addMesh = (geo, mat, pos, rot = null) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    if (studio) {
      m.castShadow = true;
      m.receiveShadow = true;
    } else if (outlineMat) {
      m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), outlineMat));
    }
    grp.add(m);
    return m;
  };

  // 1. Foot-Cup Adapter (脚杯连接件) — square die-cast base + 2 side T-slot tabs + center boss
  const cupH = Math.max(7, p * 0.36);
  const cupW = p + 1.5;
  addMesh(new THREE.BoxGeometry(cupW, cupH, cupW), metalMat, [0, -hp - cupH / 2, 0]);

  // Two side mounting ears hugging the bottom of the vertical post
  const earH = Math.max(12, p * 0.65);
  const earW = Math.max(7, p * 0.38);
  const earT = 2.8;
  addMesh(new THREE.BoxGeometry(earT, earH, earW), metalMat, [hp + earT / 2, -hp + earH / 2, 0]);
  addMesh(new THREE.BoxGeometry(earT, earH, earW), metalMat, [-(hp + earT / 2), -hp + earH / 2, 0]);

  // Center threaded boss underneath cup
  const bossH = 4.5;
  addMesh(
    new THREE.CylinderGeometry(Math.max(5.5, p * 0.28), Math.max(5.5, p * 0.28), bossH, 16),
    metalMat,
    [0, -hp - cupH - bossH / 2, 0]
  );

  const attachY = -hp - cupH - bossH;

  if (type === 'leveling_foot') {
    // Photo 2: M6×35 threaded stem + hex locknut + Ø40×18 mm tapered black rubber pad
    const stemExposed = 6.5;
    addMesh(new THREE.CylinderGeometry(3.0, 3.0, stemExposed, 12), steelMat, [0, attachY - stemExposed / 2, 0]);
    // Hex locknut
    addMesh(new THREE.CylinderGeometry(5.5, 5.5, 3.5, 6), steelMat, [0, attachY - 2.0, 0]);
    // Tapered rubber base pad (top Ø32 -> bottom Ø40, height 18 mm)
    const padH = 18;
    const padTopY = attachY - stemExposed;
    addMesh(new THREE.CylinderGeometry(15.5, 20.0, padH, 24), rubberMat, [0, padTopY - padH / 2, 0]);
    // Top steel washer disc on pad
    addMesh(new THREE.CylinderGeometry(11.0, 11.0, 1.2, 18), steelMat, [0, padTopY + 0.4, 0]);
  } else if (type === 'caster_wheel') {
    // Photo 3: M6-1.25" Locking Swivel Caster (Ø32×13 mm wheel, 43 mm height, single brake)
    const topPlateY = attachY - 3;
    // Swivel raceway collar
    addMesh(new THREE.CylinderGeometry(10.5, 11.5, 5.5, 20), steelMat, [0, topPlateY - 2.75, 0]);

    // Offset swivel fork housing + side arms
    const forkOffset = 6.5;
    const axleY = topPlateY - 27; // wheel radius 16 -> bottom at topPlateY - 43
    addMesh(new THREE.BoxGeometry(19, 6, 22), steelMat, [0, topPlateY - 7.5, forkOffset * 0.45]);
    addMesh(new THREE.BoxGeometry(2.6, 22, 13), steelMat, [-8.2, (topPlateY - 8 + axleY) / 2, forkOffset * 0.85]);
    addMesh(new THREE.BoxGeometry(2.6, 22, 13), steelMat, [8.2, (topPlateY - 8 + axleY) / 2, forkOffset * 0.85]);

    // Ø32 × 13 mm PU wheel (rubber tire + light hub + axle)
    addMesh(
      new THREE.CylinderGeometry(16, 16, 13, 24),
      rubberMat,
      [0, axleY, forkOffset],
      [0, 0, Math.PI / 2]
    );
    addMesh(
      new THREE.CylinderGeometry(9.5, 9.5, 13.6, 18),
      steelMat,
      [0, axleY, forkOffset],
      [0, 0, Math.PI / 2]
    );
    addMesh(
      new THREE.CylinderGeometry(3.0, 3.0, 19.8, 12),
      metalMat,
      [0, axleY, forkOffset],
      [0, 0, Math.PI / 2]
    );

    // Single locking brake lever extending off the back of the fork
    addMesh(
      new THREE.BoxGeometry(12, 3.0, 16),
      brakeMat,
      [0, topPlateY - 9.5, forkOffset + 12],
      [0.24, 0, 0]
    );
  }

  return grp;
}

function makeAxisVec(axis, sign = 1) {
  return new THREE.Vector3(
    axis === 'x' ? sign : 0,
    axis === 'y' ? sign : 0,
    axis === 'z' ? sign : 0
  );
}

/**
 * Build a 3D mesh for a rail-mounted Bar Holder:
 * - 'bar_holder_side' (SK upright split-clamp: rod runs parallel to rail face)
 * - 'bar_holder_front' (SHF flat oval flange: rod enters perpendicular to rail face)
 * Positioned at the rail centerline (x, y, z) and oriented cleanly onto (mountAxis, mountSign).
 */
export function buildRailAccessoryMesh3D(item, profile = 20, { studio = false, outlineMat = null } = {}) {
  const p = Number(profile) || 20;
  const hp = p / 2;
  const bore = Number(item.boreMm) || 8;
  const scale = Math.max(0.9, Math.min(1.5, 0.8 + bore / 25));

  const vRail = makeAxisVec(item.railAxis || 'x', 1);
  const vMount = makeAxisVec(item.mountAxis || 'y', item.mountSign || 1);
  const vSide = new THREE.Vector3().crossVectors(vRail, vMount);
  if (vSide.lengthSq() < 0.01) vSide.set(0, 0, 1);
  const rotMat = new THREE.Matrix4().makeBasis(vRail, vMount, vSide);

  const grp = new THREE.Group();
  grp.name = `RailAccessory_${item.type}_${item.id}`;
  grp.position.set(item.x, item.y, item.z);
  grp.quaternion.setFromRotationMatrix(rotMat);

  const aluMat = new THREE.MeshStandardMaterial({
    color: studio ? 0xdce3ec : 0xcbd5e1,
    metalness: studio ? 0.84 : 0.62,
    roughness: studio ? 0.24 : 0.3,
  });
  const boltMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.72,
    roughness: 0.32,
  });
  const boreMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.4,
    roughness: 0.65,
  });

  const addMesh = (geo, mat, pos, rot = null) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    if (studio) {
      m.castShadow = true;
      m.receiveShadow = true;
    } else if (outlineMat) {
      m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), outlineMat));
    }
    grp.add(m);
    return m;
  };

  if (item.type === 'bar_holder_side') {
    // SK Upright Side Bar Holder: flange along rail + upright split-clamp block + bore along local Z
    const baseLen = 40 * scale;
    const baseH = 5.5;
    const baseW = Math.max(12, Math.min(p * 0.85, 14 * scale));
    addMesh(new THREE.BoxGeometry(baseLen, baseH, baseW), aluMat, [0, hp + baseH / 2, 0]);

    // 2 mounting SHCS bolts along the rail T-slot
    const bGeo = new THREE.CylinderGeometry(2.5, 2.5, baseH + 2.2, 12);
    addMesh(bGeo, boltMat, [-baseLen * 0.36, hp + baseH / 2 + 0.8, 0]);
    addMesh(bGeo, boltMat, [baseLen * 0.36, hp + baseH / 2 + 0.8, 0]);

    // Upright clamp tower
    const towerW = Math.max(16, bore + 9);
    const towerH = Math.max(22, bore + 15);
    addMesh(
      new THREE.BoxGeometry(towerW, towerH, baseW),
      aluMat,
      [0, hp + baseH + towerH / 2, 0]
    );

    // Split clamping slot at top + M4 black pinch screw
    addMesh(
      new THREE.BoxGeometry(1.6, towerH * 0.42, baseW + 0.4),
      boreMat,
      [0, hp + baseH + towerH * 0.8, 0]
    );
    addMesh(
      new THREE.CylinderGeometry(2.4, 2.4, towerW + 3.2, 10),
      boltMat,
      [0, hp + baseH + towerH * 0.82, 0],
      [0, 0, Math.PI / 2]
    );

    // Round bore hole passing through along local Z (parallel to rail face)
    addMesh(
      new THREE.CylinderGeometry(bore / 2, bore / 2, baseW + 0.8, 20),
      boreMat,
      [0, hp + baseH + towerH * 0.46, 0],
      [Math.PI / 2, 0, 0]
    );
  } else if (item.type === 'bar_holder_front') {
    // SHF Front Flange Bar Holder (43×24×10 mm on SHF8): flat flange + bore entering along local Y
    const flangeLen = 42 * scale;
    const flangeH = 10 * Math.min(1.3, scale);
    const flangeW = Math.max(20, bore + 14);
    const wingW = Math.max(12, flangeW * 0.56);

    // Flat mounting wings along rail + central round boss
    addMesh(new THREE.BoxGeometry(flangeLen, flangeH * 0.82, wingW), aluMat, [0, hp + flangeH * 0.41, 0]);
    addMesh(
      new THREE.CylinderGeometry(flangeW / 2, flangeW / 2, flangeH, 22),
      aluMat,
      [0, hp + flangeH / 2, 0]
    );

    // 2 mounting SHCS bolts along the rail T-slot (32 mm spacing on SHF8)
    const bGeo = new THREE.CylinderGeometry(2.6, 2.6, flangeH + 1.2, 12);
    addMesh(bGeo, boltMat, [-flangeLen * 0.37, hp + flangeH * 0.45, 0]);
    addMesh(bGeo, boltMat, [flangeLen * 0.37, hp + flangeH * 0.45, 0]);

    // Round bore hole entering perpendicularly into the rail face (along local Y)
    addMesh(
      new THREE.CylinderGeometry(bore / 2, bore / 2, flangeH + 0.9, 20),
      boreMat,
      [0, hp + flangeH / 2 + 0.1, 0]
    );

    // Pinch boss + M4 black clamp screw on the side (+Z)
    addMesh(
      new THREE.BoxGeometry(10, flangeH, 6),
      aluMat,
      [0, hp + flangeH / 2, flangeW / 2 + 1.5]
    );
    addMesh(
      new THREE.CylinderGeometry(2.5, 2.5, 13, 10),
      boltMat,
      [0, hp + flangeH / 2, flangeW / 2 + 2.2],
      [0, 0, Math.PI / 2]
    );
  }

  return grp;
}
