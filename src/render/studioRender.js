// src/render/studioRender.js
// Photorealistic real-time Studio Render engine for PietMondrian:
// - RoomEnvironment PMREM HDRI reflections + ACESFilmicToneMapping + soft shadow rig
// - Authentic extruded 2020/3030/4040 T-slot aluminum profiles (chamfers + 4 slots + center bore)
// - PBR panel materials mapped 1:1 from src/core/panels.js PANEL_MATERIALS
// - Studio hardware brackets + procedural brushed aluminum & wood-grain maps
// - High-res 2x/4x PNG snapshot & binary .glb export via GLTFExporter

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { N8AOPass } from 'n8ao';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { calculatePanelCut, resolveOverlayLayouts, computeFlushArmGeometry } from '../core/panels.js';
import { validateStructureAndJoints } from '../core/joints.js';
import {
  listInstalledAccessories,
  listInstalledRailAccessories,
  getTopologyFootLiftMm,
} from '../core/accessories.js';
import { buildAccessoryMesh3D, buildRailAccessoryMesh3D } from './accessoryGeometry3d.js';
import { getCornerInsertionSpec } from '../core/jointRegistry.js';

export const STUDIO_BACKDROPS = {
  paper: {
    id: 'paper',
    label: 'Paper',
    bgHex: 0xefede7,
    floorHex: 0xe9e6df,
    fogNear: 2800,
    fogFar: 9500,
    shadowOpacity: 0.24,
  },
  white: {
    id: 'white',
    label: 'White',
    bgHex: 0xf7f7f5,
    floorHex: 0xf4f4f2,
    fogNear: 2800,
    fogFar: 9500,
    shadowOpacity: 0.2,
  },
  charcoal: {
    id: 'charcoal',
    label: 'Charcoal',
    bgHex: 0x1b1e23,
    floorHex: 0x20242a,
    fogNear: 2600,
    fogFar: 8800,
    shadowOpacity: 0.42,
  },
};

export const STUDIO_ALUMINUM_FINISHES = {
  silver: {
    id: 'silver',
    label: 'Silver',
    color: 0x9aa3ae,
    metalness: 0.84,
    roughness: 0.3,
    envMapIntensity: 0.82,
    braceColor: 0x828b96,
    braceMetalness: 0.8,
    braceRoughness: 0.35,
    boltColor: 0x262a30,
  },
  black: {
    id: 'black',
    label: 'Matte Black',
    color: 0x121418,
    metalness: 0.42,
    roughness: 0.46,
    envMapIntensity: 0.55,
    braceColor: 0x0e1014,
    braceMetalness: 0.38,
    braceRoughness: 0.48,
    boltColor: 0x7c8490,
  },
};

/**
 * Build a photographic architectural softbox studio HDRI environment map
 * with dark studio negative-fill walls + controlled softbox highlights so
 * anodized silver reads as rich metallic silver (not white) and matte black
 * stays deep charcoal-black with crisp edge speculars.
 */
export function createStudioSoftboxEnv(renderer) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x5a5f68);

  // Mid-dark studio walls (photographer's negative fill) so metal reflects rich contrast
  const roomGeo = new THREE.BoxGeometry(20, 12, 20);
  const roomMats = [
    new THREE.MeshBasicMaterial({ color: 0x6a707a, side: THREE.BackSide }), // +X
    new THREE.MeshBasicMaterial({ color: 0x5c6370, side: THREE.BackSide }), // -X
    new THREE.MeshBasicMaterial({ color: 0x9ea3ad, side: THREE.BackSide }), // +Y ceiling
    new THREE.MeshBasicMaterial({ color: 0x2d3036, side: THREE.BackSide }), // -Y floor bounce
    new THREE.MeshBasicMaterial({ color: 0x747a84, side: THREE.BackSide }), // +Z
    new THREE.MeshBasicMaterial({ color: 0x4b5059, side: THREE.BackSide }), // -Z
  ];
  const room = new THREE.Mesh(roomGeo, roomMats);
  envScene.add(room);

  const addSoftbox = (w, h, color, intensity, pos, target) => {
    const c = new THREE.Color(color).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide });
    const geo = new THREE.PlaneGeometry(w, h);
    const panel = new THREE.Mesh(geo, mat);
    panel.position.set(...pos);
    panel.lookAt(...target);
    envScene.add(panel);
    return { geo, mat };
  };

  const panels = [
    // Warm overhead main key softbox (controlled intensity so silver never blows out)
    addSoftbox(7.5, 4.8, 0xfffaf2, 1.85, [3.5, 5.6, 3.2], [0, 0, 0]),
    // Cool-tinted left fill softbox
    addSoftbox(6.5, 4.2, 0xd8e6ff, 1.05, [-8.5, 2.4, 2.5], [0, 0, 0]),
    // Narrow high-contrast rim strip for crisp metallic edge highlights
    addSoftbox(10, 1.6, 0xffffff, 1.65, [-1.5, 4.2, -8.5], [0, 0, 0]),
    // Subtle right specular kicker
    addSoftbox(3.5, 2.4, 0xfff5e8, 0.95, [8.6, 2.6, -2.0], [0, 0, 0]),
  ];

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromScene(envScene, 0.032);
  pmrem.dispose();

  roomGeo.dispose();
  roomMats.forEach((m) => m.dispose());
  panels.forEach((p) => {
    p.geo.dispose();
    p.mat.dispose();
  });

  return envRT;
}

function createContactShadowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, size * 0.08, cx, cx, size * 0.5);
  grad.addColorStop(0, 'rgba(15, 17, 22, 0.55)');
  grad.addColorStop(0.45, 'rgba(15, 17, 22, 0.28)');
  grad.addColorStop(0.78, 'rgba(15, 17, 22, 0.07)');
  grad.addColorStop(1, 'rgba(15, 17, 22, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

// --- Procedural PBR Canvas Textures ---

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function createBrushedMetalMaps() {
  const size = 256;
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  rCtx.fillStyle = '#808080';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const rand = seededRand(20204040);
  // Fine brushed streaks along the extrusion direction
  for (let i = 0; i < 900; i++) {
    const x = Math.floor(rand() * size);
    const w = 1 + Math.floor(rand() * 2);
    const rv = Math.floor(110 + rand() * 48);
    const bv = Math.floor(108 + rand() * 44);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, 0, w, size);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, 0, w, size);
  }

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 2);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, 2);

  return { roughnessMap, bumpMap };
}

function createWoodTextures({ baseHex, grainHex, darkHex, seed = 101 }) {
  const w = 512;
  const h = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#a8a8a8';
  rCtx.fillRect(0, 0, w, h);

  const rand = seededRand(seed);

  // Broad plank tonal variation bands
  for (let i = 0; i < 18; i++) {
    const y0 = rand() * h;
    const bandH = 14 + rand() * 44;
    ctx.fillStyle = rand() > 0.5 ? grainHex : darkHex;
    ctx.globalAlpha = 0.04 + rand() * 0.06;
    ctx.fillRect(0, y0, w, bandH);
  }

  // Multi-frequency layered wood grain fibers + matching roughness variation
  for (let y = 0; y < h; y += 1.5) {
    const wave =
      Math.sin(y * 0.038 + seed) * 9 +
      Math.sin(y * 0.11 + 1.4) * 3.5 +
      Math.cos(y * 0.27) * 1.4;
    const isDark = rand() > 0.72;
    const alpha = (isDark ? 0.12 : 0.05) + rand() * 0.12;
    ctx.strokeStyle = isDark ? darkHex : grainHex;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 0.7 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.33, y + wave, w * 0.66, y - wave * 0.65, w, y + (rand() - 0.5) * 4);
    ctx.stroke();

    const bv = Math.floor(104 + rand() * 48);
    bCtx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.globalAlpha = 0.38;
    bCtx.lineWidth = 1.1;
    bCtx.beginPath();
    bCtx.moveTo(0, y);
    bCtx.bezierCurveTo(w * 0.33, y + wave, w * 0.66, y - wave * 0.65, w, y);
    bCtx.stroke();

    // Darker latewood bands slightly smoother than open pores
    const rv = isDark ? Math.floor(125 + rand() * 25) : Math.floor(165 + rand() * 42);
    rCtx.strokeStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.globalAlpha = 0.45;
    rCtx.lineWidth = 1.2;
    rCtx.beginPath();
    rCtx.moveTo(0, y);
    rCtx.bezierCurveTo(w * 0.33, y + wave, w * 0.66, y - wave * 0.65, w, y);
    rCtx.stroke();
  }

  // Fine wood pores (micro dark dashes)
  for (let i = 0; i < 650; i++) {
    const px = rand() * w;
    const py = rand() * h;
    const plen = 3 + rand() * 14;
    ctx.fillStyle = darkHex;
    ctx.globalAlpha = 0.08 + rand() * 0.1;
    ctx.fillRect(px, py, plen, 1);
    rCtx.fillStyle = '#dcdcdc';
    rCtx.globalAlpha = 0.35;
    rCtx.fillRect(px, py, plen, 1);
  }

  // Soft cathedral growth rings
  ctx.globalAlpha = 0.08;
  for (let i = 0; i < 7; i++) {
    const cx = rand() * w;
    const cy = rand() * h;
    for (let r = 16; r < 150; r += 14) {
      ctx.strokeStyle = darkHex;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 2.5, r * 0.32, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  bCtx.globalAlpha = 1;
  rCtx.globalAlpha = 1;

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;

  return { map, bumpMap, roughnessMap };
}

function createFrostedBumpMap() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const rand = seededRand(9981);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(110 + rand() * 36);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

// --- True Extruded 2020 / 3030 / 4040 T-Slot Profile Shape ---

export function createTSlotProfileShape(profile = 20) {
  const p = Number(profile) || 20;
  const h = p / 2;
  const ch = p * 0.075;      // corner chamfer (1.5 mm on 2020)
  const m = p * 0.15;        // half slot mouth opening (6.0 mm total on 2020)
  const lip = p * 0.095;     // outer lip thickness (1.9 mm on 2020)
  const cavH = p * 0.225;    // half inner T-cavity width (9.0 mm total on 2020)
  const cavD = p * 0.24;     // total slot depth (4.8 mm on 2020 -> cavFloor = 0.26*p > cavH)
  const innerLip = h - lip;
  const cavFloor = h - cavD;

  // Trace perimeter counter-clockwise starting from top-left chamfer
  const pts = [
    // Top edge (left to right, y = +h)
    [-h + ch, h],
    [-m, h],
    [-m, innerLip],
    [-cavH, innerLip],
    [-cavH, cavFloor],
    [cavH, cavFloor],
    [cavH, innerLip],
    [m, innerLip],
    [m, h],
    [h - ch, h],

    // Right edge (top to bottom, x = +h)
    [h, h - ch],
    [h, m],
    [innerLip, m],
    [innerLip, cavH],
    [cavFloor, cavH],
    [cavFloor, -cavH],
    [innerLip, -cavH],
    [innerLip, -m],
    [h, -m],
    [h, -h + ch],

    // Bottom edge (right to left, y = -h)
    [h - ch, -h],
    [m, -h],
    [m, -innerLip],
    [cavH, -innerLip],
    [cavH, -cavFloor],
    [-cavH, -cavFloor],
    [-cavH, -innerLip],
    [-m, -innerLip],
    [-m, -h],
    [-h + ch, -h],

    // Left edge (bottom to top, x = -h)
    [-h, -h + ch],
    [-h, -m],
    [-innerLip, -m],
    [-innerLip, -cavH],
    [-cavFloor, -cavH],
    [-cavFloor, cavH],
    [-innerLip, cavH],
    [-innerLip, m],
    [-h, m],
    [-h, h - ch],
  ];

  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  // Central hollow tap bore (e.g. 5mm dia on 2020)
  const boreR = p * 0.125;
  const bore = new THREE.Path();
  bore.absarc(0, 0, boreR, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  return shape;
}

function disposeGroupMeshes(group, sharedGeos, sharedMats) {
  while (group.children.length > 0) {
    const child = group.children.pop();
    child.traverse((obj) => {
      if (obj.geometry && !sharedGeos.has(obj.geometry)) {
        obj.geometry.dispose();
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!sharedMats.has(m)) m.dispose();
        }
      }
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

function buildStudioGussetGeometry(p) {
  const leg = Math.max(18, p * 0.95);
  const width = Math.max(12, p * 0.8);
  const shape2d = new THREE.Shape();
  shape2d.moveTo(0, 0);
  shape2d.lineTo(leg, 0);
  shape2d.lineTo(leg, 3.2);
  shape2d.lineTo(3.2, leg);
  shape2d.lineTo(0, leg);
  shape2d.closePath();

  const geo = new THREE.ExtrudeGeometry(shape2d, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.45,
    bevelSize: 0.35,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -width / 2);
  return geo;
}

/**
 * Create the modular Studio Render controller attached to the existing Three.js scene.
 */
export function createStudioRenderer(scene, renderer, camera) {
  const studioRoot = new THREE.Group();
  studioRoot.name = 'PietMondrian_StudioRoot';
  studioRoot.visible = false;

  const modelGroup = new THREE.Group();
  modelGroup.name = 'PietMondrian_Assembly';
  const lightsGroup = new THREE.Group();
  const backdropGroup = new THREE.Group();

  studioRoot.add(modelGroup, lightsGroup, backdropGroup);
  scene.add(studioRoot);

  let enabled = false;
  let envRT = null;
  let composer = null;
  let gtaoPass = null;
  let contactShadowTex = null;
  let contactShadowMesh = null;
  let settings = {
    aluminumFinish: 'silver', // 'silver' | 'black'
    backdrop: 'paper',        // 'paper' | 'white' | 'charcoal'
    exposure: 1.08,
    showBraces: true,
  };

  // Cached resources (created lazily when entering Studio mode)
  let resourcesReady = false;
  let brushedMaps = null;
  let birchTex = null;
  let walnutTex = null;
  let frostedBump = null;

  const shapeCache = new Map();
  const extrusionGeoCache = new Map(); // `${profile}|${cutLength}|${axis}` -> BufferGeometry
  const sharedGeos = new Set();
  const sharedMats = new Set();

  let aluminumMat = null;
  let braceMat = null;
  let boltMat = null;
  let panelMatCache = new Map();

  // Studio Lights
  const hemiLight = new THREE.HemisphereLight(0xffffff, 0xd4d0c7, 0.55);
  const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.85);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.bias = -0.00035;
  keyLight.shadow.normalBias = 1.2;
  keyLight.shadow.radius = 3.2;

  const fillLight = new THREE.DirectionalLight(0xe4eeff, 0.7);
  const rimLight = new THREE.DirectionalLight(0xffffff, 0.85);
  lightsGroup.add(hemiLight, keyLight, keyLight.target, fillLight, rimLight);

  // Seamless Studio Floor Sweep + Soft Shadow Receiver
  const floorGeo = new THREE.PlaneGeometry(24000, 24000);
  floorGeo.rotateX(-Math.PI / 2);
  sharedGeos.add(floorGeo);

  const floorMat = new THREE.MeshStandardMaterial({
    color: STUDIO_BACKDROPS.paper.floorHex,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.35,
  });
  sharedMats.add(floorMat);
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = -0.4;
  floorMesh.receiveShadow = true;

  const shadowMat = new THREE.ShadowMaterial({
    opacity: STUDIO_BACKDROPS.paper.shadowOpacity,
  });
  sharedMats.add(shadowMat);
  const shadowPlane = new THREE.Mesh(floorGeo, shadowMat);
  shadowPlane.position.y = -0.15;
  shadowPlane.receiveShadow = true;

  backdropGroup.add(floorMesh, shadowPlane);

  function ensureResources() {
    if (resourcesReady) return;
    resourcesReady = true;

    envRT = createStudioSoftboxEnv(renderer);

    // Soft grounded floor contact shadow under the cabinet footprint
    contactShadowTex = createContactShadowTexture();
    const csGeo = new THREE.PlaneGeometry(1, 1);
    csGeo.rotateX(-Math.PI / 2);
    sharedGeos.add(csGeo);
    const csMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    sharedMats.add(csMat);
    contactShadowMesh = new THREE.Mesh(csGeo, csMat);
    contactShadowMesh.position.y = -0.06;
    contactShadowMesh.renderOrder = 1;
    backdropGroup.add(contactShadowMesh);

    // Real-time N8AO Ambient Occlusion composer (darkens T-slots, corner braces, and shelf seams)
    const size = new THREE.Vector2();
    renderer.getSize(size);
    const w = Math.max(2, Math.round(size.x));
    const h = Math.max(2, Math.round(size.y));
    composer = new EffectComposer(renderer);
    composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    composer.setSize(w, h);
    composer.addPass(new RenderPass(scene, camera));

    gtaoPass = new N8AOPass(scene, camera, w, h);
    gtaoPass.configuration.aoRadius = 38;
    gtaoPass.configuration.distanceFalloff = 1.2;
    gtaoPass.configuration.intensity = 1.85;
    gtaoPass.configuration.aoSamples = 16;
    gtaoPass.configuration.denoiseSamples = 8;
    gtaoPass.configuration.denoiseRadius = 6;
    gtaoPass.configuration.halfRes = false;
    composer.addPass(gtaoPass);
    composer.addPass(new OutputPass());

    brushedMaps = createBrushedMetalMaps();
    birchTex = createWoodTextures({
      baseHex: '#d8ba96',
      grainHex: '#c49d73',
      darkHex: '#a4794f',
      seed: 421,
    });
    walnutTex = createWoodTextures({
      baseHex: '#6a442b',
      grainHex: '#50311d',
      darkHex: '#382012',
      seed: 887,
    });
    frostedBump = createFrostedBumpMap();

    aluminumMat = new THREE.MeshStandardMaterial({
      color: STUDIO_ALUMINUM_FINISHES.silver.color,
      metalness: STUDIO_ALUMINUM_FINISHES.silver.metalness,
      roughness: STUDIO_ALUMINUM_FINISHES.silver.roughness,
      roughnessMap: brushedMaps.roughnessMap,
      bumpMap: brushedMaps.bumpMap,
      bumpScale: 0.14,
      envMapIntensity: STUDIO_ALUMINUM_FINISHES.silver.envMapIntensity,
    });
    braceMat = new THREE.MeshStandardMaterial({
      color: STUDIO_ALUMINUM_FINISHES.silver.braceColor,
      metalness: STUDIO_ALUMINUM_FINISHES.silver.braceMetalness,
      roughness: STUDIO_ALUMINUM_FINISHES.silver.braceRoughness,
      envMapIntensity: 1.0,
    });
    boltMat = new THREE.MeshStandardMaterial({
      color: STUDIO_ALUMINUM_FINISHES.silver.boltColor,
      metalness: 0.85,
      roughness: 0.25,
    });

    sharedMats.add(aluminumMat, braceMat, boltMat);
    applyFinishAndBackdrop();
  }

  function applyFinishAndBackdrop() {
    const fin = STUDIO_ALUMINUM_FINISHES[settings.aluminumFinish] || STUDIO_ALUMINUM_FINISHES.silver;
    if (aluminumMat) {
      aluminumMat.color.setHex(fin.color);
      aluminumMat.metalness = fin.metalness;
      aluminumMat.roughness = fin.roughness;
      aluminumMat.envMapIntensity = fin.envMapIntensity;
      aluminumMat.needsUpdate = true;
    }
    if (braceMat) {
      braceMat.color.setHex(fin.braceColor);
      braceMat.metalness = fin.braceMetalness;
      braceMat.roughness = fin.braceRoughness;
      braceMat.needsUpdate = true;
    }
    if (boltMat) {
      boltMat.color.setHex(fin.boltColor);
      boltMat.needsUpdate = true;
    }

    const bd = STUDIO_BACKDROPS[settings.backdrop] || STUDIO_BACKDROPS.paper;
    floorMat.color.setHex(bd.floorHex);
    shadowMat.opacity = bd.shadowOpacity;
    if (contactShadowMesh) {
      contactShadowMesh.material.opacity = settings.backdrop === 'charcoal' ? 0.62 : 0.38;
    }

    if (enabled) {
      scene.background = new THREE.Color(bd.bgHex);
      scene.fog = new THREE.Fog(bd.bgHex, bd.fogNear, bd.fogFar);
      renderer.toneMappingExposure = settings.exposure;
      hemiLight.intensity = settings.backdrop === 'charcoal' ? 0.35 : 0.6;
    }
  }

  function getExtrusionGeometry(profile, cutLength, axis) {
    const roundedLen = Math.max(2, Math.round(cutLength * 100) / 100);
    const key = `${profile}|${roundedLen}|${axis}`;
    if (extrusionGeoCache.has(key)) return extrusionGeoCache.get(key);

    if (!shapeCache.has(profile)) {
      shapeCache.set(profile, createTSlotProfileShape(profile));
    }
    const shape = shapeCache.get(profile);
    const bevel = Math.min(0.35, roundedLen * 0.04);
    const innerDepth = Math.max(0.5, roundedLen - bevel * 2);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: innerDepth,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: Math.min(0.28, profile * 0.014),
      bevelSegments: 1,
      curveSegments: 12,
    });
    // Center along Z then orient to the target axis
    geo.translate(0, 0, -innerDepth / 2);
    if (axis === 'x') {
      geo.rotateY(Math.PI / 2);
    } else if (axis === 'y') {
      geo.rotateX(-Math.PI / 2);
    }
    geo.computeVertexNormals();

    extrusionGeoCache.set(key, geo);
    sharedGeos.add(geo);
    return geo;
  }

  function getStudioPanelMaterial(cut) {
    const matId = cut.materialId || 'unassigned';
    const thickKey = Math.round((cut.thickness || 5) * 10) / 10;
    const colorKey = (cut.colorHex || '').toUpperCase();
    const cacheKey = `${matId}|${thickKey}|${colorKey}`;
    if (panelMatCache.has(cacheKey)) return panelMatCache.get(cacheKey);

    let mat;
    if (matId.startsWith('acrylic_clear')) {
      const isCustom = Boolean(cut.customColorHex);
      if (isCustom) {
        const tint = new THREE.Color(cut.colorHex);
        const surfaceTint = tint.clone().lerp(new THREE.Color(0xffffff), 0.22);
        mat = new THREE.MeshPhysicalMaterial({
          color: surfaceTint,
          transmission: 0.78,
          opacity: 1,
          transparent: true,
          ior: 1.49,
          thickness: Math.max(2, cut.thickness || 3),
          roughness: 0.05,
          metalness: 0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          attenuationColor: tint,
          attenuationDistance: Math.max(12, (cut.thickness || 3) * 4.5),
          envMapIntensity: 1.35,
        });
      } else {
        mat = new THREE.MeshPhysicalMaterial({
          color: 0xf0f9ff,
          transmission: 0.9,
          opacity: 1,
          transparent: true,
          ior: 1.49,
          thickness: Math.max(2, cut.thickness || 3),
          roughness: 0.04,
          metalness: 0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          attenuationColor: new THREE.Color(0xdbeafe),
          attenuationDistance: 220,
          envMapIntensity: 1.35,
        });
      }
    } else if (matId.startsWith('acrylic_frosted')) {
      const tint = new THREE.Color(cut.customColorHex || '#f1f5f9');
      mat = new THREE.MeshPhysicalMaterial({
        color: cut.customColorHex ? tint.clone().lerp(new THREE.Color(0xffffff), 0.14) : 0xf1f5f9,
        transmission: cut.customColorHex ? 0.56 : 0.68,
        opacity: 1,
        transparent: true,
        ior: 1.49,
        thickness: Math.max(3, cut.thickness || 5),
        roughness: 0.42,
        metalness: 0,
        bumpMap: frostedBump,
        bumpScale: 0.08,
        clearcoat: 0.12,
        clearcoatRoughness: 0.4,
        attenuationColor: tint,
        attenuationDistance: cut.customColorHex ? Math.max(14, (cut.thickness || 5) * 4) : 180,
        envMapIntensity: 1.0,
      });
    } else if (matId.startsWith('acrylic_black')) {
      mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(cut.customColorHex || '#1a1d22'),
        roughness: 0.34,
        metalness: 0.02,
        clearcoat: 0.32,
        clearcoatRoughness: 0.28,
        envMapIntensity: 1.0,
      });
    } else if (matId.startsWith('acrylic_white')) {
      mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(cut.customColorHex || '#f8f8f5'),
        roughness: 0.3,
        metalness: 0.0,
        clearcoat: 0.35,
        clearcoatRoughness: 0.25,
        envMapIntensity: 0.9,
      });
    } else if (matId.startsWith('ply_birch')) {
      mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: birchTex.map,
        bumpMap: birchTex.bumpMap,
        roughnessMap: birchTex.roughnessMap,
        bumpScale: 0.24,
        roughness: 0.68,
        metalness: 0.0,
        envMapIntensity: 0.65,
      });
    } else if (matId.startsWith('walnut')) {
      mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: walnutTex.map,
        bumpMap: walnutTex.bumpMap,
        roughnessMap: walnutTex.roughnessMap,
        bumpScale: 0.26,
        roughness: 0.56,
        metalness: 0.0,
        envMapIntensity: 0.75,
      });
    } else if (matId.startsWith('melamine_white')) {
      mat = new THREE.MeshPhysicalMaterial({
        color: 0xf4f3ef,
        roughness: 0.46,
        metalness: 0.0,
        clearcoat: 0.14,
        clearcoatRoughness: 0.42,
        envMapIntensity: 0.7,
      });
    } else {
      // Unassigned placeholder: tasteful neutral translucent architectural sheet
      mat = new THREE.MeshPhysicalMaterial({
        color: 0x9aa4b2,
        transmission: 0.32,
        opacity: 0.78,
        transparent: true,
        ior: 1.45,
        thickness: Math.max(3, cut.thickness || 5),
        roughness: 0.48,
        metalness: 0.0,
        envMapIntensity: 0.85,
      });
    }

    panelMatCache.set(cacheKey, mat);
    sharedMats.add(mat);
    return mat;
  }

  function buildFrameBraces(parentGrp, topology, validation) {
    if (!settings.showBraces || !validation?.joints?.length) return;
    const p = topology.profile;
    const hp = p / 2;
    const gussetTemplate = buildStudioGussetGeometry(p);

    const bracesGrp = new THREE.Group();
    bracesGrp.name = 'Hardware_Braces';

    for (const jt of validation.joints) {
      const { node, dirs, pairs, outerPlates, nodeJointType } = jt;
      const holder = new THREE.Group();
      holder.position.set(node.x, node.y, node.z);

      // Node-level joints (Cube Blocks render as flush brushed-metal cubes with caps in Studio mode)
      if (nodeJointType === 'l_block' || nodeJointType === 'corner_block') {
        const cubeSize = Math.max(12, p - 0.12);
        const cubeMesh = new THREE.Mesh(new THREE.BoxGeometry(cubeSize, cubeSize, cubeSize), braceMat);
        cubeMesh.castShadow = true;
        cubeMesh.receiveShadow = true;
        holder.add(cubeMesh);

        const capRadius = Math.max(4.5, p * 0.31);
        const capGeo = new THREE.CylinderGeometry(capRadius, capRadius, 0.7, 20);
        for (const d of dirs || []) {
          const cap = new THREE.Mesh(capGeo, boltMat);
          const outSign = -d.sign;
          if (d.axis === 'x') {
            cap.rotation.z = Math.PI / 2;
            cap.position.set(outSign * (hp + 0.1), 0, 0);
          } else if (d.axis === 'y') {
            cap.position.set(0, outSign * (hp + 0.1), 0);
          } else {
            cap.rotation.x = Math.PI / 2;
            cap.position.set(0, 0, outSign * (hp + 0.1));
          }
          cap.castShadow = true;
          holder.add(cap);
        }
        bracesGrp.add(holder);
        continue;
      }

      if (nodeJointType === 'corner_insertion') {
        // Render the exact p × p × baseThickness die-cast cap plate at the outer corner
        const ciSpec = getCornerInsertionSpec(p);
        const baseT = ciSpec.baseThickness;
        const yDir = (dirs || []).find((d) => d.axis === 'y');
        const sy = yDir ? yDir.sign : 1;
        const capMesh = new THREE.Mesh(new THREE.BoxGeometry(p - 0.1, baseT, p - 0.1), braceMat);
        capMesh.position.set(0, -sy * (hp - baseT / 2), 0);
        capMesh.castShadow = true;
        capMesh.receiveShadow = true;
        holder.add(capMesh);
        bracesGrp.add(holder);
        continue;
      }

      for (const pr of pairs || []) {
        if (
          pr.type !== 'inner_brace' &&
          pr.type !== 'inner_brace_flush' &&
          pr.type !== 'inner_brace_overlay' &&
          pr.type !== 'insertion_holed'
        ) {
          continue;
        }
        const v1 = axisVec(pr.d1.axis, pr.d1.sign);
        const v2 = axisVec(pr.d2.axis, pr.d2.sign);
        const v3 = new THREE.Vector3().crossVectors(v1, v2);
        const rotMatrix = new THREE.Matrix4().makeBasis(v1, v2, v3);

        if (pr.type === 'inner_brace') {
          const mesh = new THREE.Mesh(gussetTemplate.clone(), braceMat);
          mesh.quaternion.setFromRotationMatrix(rotMatrix);
          mesh.position.set(
            v1.x * hp + v2.x * hp,
            v1.y * hp + v2.y * hp,
            v1.z * hp + v2.z * hp
          );
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          holder.add(mesh);
        } else if (pr.type === 'inner_brace_flush' || pr.type === 'inner_brace_overlay') {
          const recessed = pr.type === 'inner_brace_flush';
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
          const grp = new THREE.Group();
          grp.quaternion.setFromRotationMatrix(rotMatrix);
          grp.position.set(v1.x * hp + v2.x * hp, v1.y * hp + v2.y * hp, v1.z * hp + v2.z * hp);

          const mesh = new THREE.Mesh(geo, braceMat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          grp.add(mesh);

          const sideHoleGeo = new THREE.CylinderGeometry(Math.max(2.6, p * 0.14), Math.max(2.6, p * 0.14), width + 1.0, 14);
          sideHoleGeo.rotateX(Math.PI / 2);
          const sideHole = new THREE.Mesh(sideHoleGeo, boltMat);
          sideHole.position.set(boss * 0.5, boss * 0.5, 0);
          grp.add(sideHole);

          holder.add(grp);
        } else if (pr.type === 'insertion_holed') {
          const tabLeg = Math.max(13, p * 0.7);
          const tabDepth = Math.max(5.5, p * 0.3);
          const tabShape = new THREE.Shape();
          tabShape.moveTo(0, 0);
          tabShape.lineTo(tabLeg, 0);
          tabShape.lineTo(0, tabLeg);
          tabShape.closePath();
          const tabGeo = new THREE.ExtrudeGeometry(tabShape, { depth: tabDepth, bevelEnabled: false });
          tabGeo.translate(hp, hp, -tabDepth / 2);

          const tabGrp = new THREE.Group();
          tabGrp.quaternion.setFromRotationMatrix(rotMatrix);
          const tabMesh = new THREE.Mesh(tabGeo, braceMat);
          tabMesh.castShadow = true;
          tabMesh.receiveShadow = true;

          const holeGeo = new THREE.CylinderGeometry(2.3, 2.3, tabDepth + 1.2, 12);
          holeGeo.rotateX(Math.PI / 2);
          const holeMesh = new THREE.Mesh(holeGeo, boltMat);
          holeMesh.position.set(hp + tabLeg * 0.32, hp + tabLeg * 0.32, 0);

          tabGrp.add(tabMesh, holeMesh);
          holder.add(tabGrp);
        }
      }

      const armExt = Math.max(24, p * 1.35);
      const plateThick = Math.max(3.5, p * 0.2);
      const plateWidth = Math.max(16, p * 0.9);
      const halfW = plateWidth / 2;

      for (const pl of outerPlates || []) {
        const planeAxis = pl.normalAxis;
        const outSign = pickOutSignForPlane(planeAxis, node, dirs, topology.bounds);
        if (outSign === null) continue;

        const outOffset = outSign * (hp + plateThick / 2 + 0.35);
        const hubDims =
          planeAxis === 'z' ? [plateWidth, plateWidth, plateThick] :
          planeAxis === 'x' ? [plateThick, plateWidth, plateWidth] :
                              [plateWidth, plateThick, plateWidth];
        const hub = new THREE.Mesh(new THREE.BoxGeometry(...hubDims), braceMat);
        hub.position[planeAxis] = outOffset;
        hub.castShadow = true;
        hub.receiveShadow = true;
        holder.add(hub);

        for (const d of pl.dirs) {
          const dims =
            planeAxis === 'z'
              ? (d.axis === 'x' ? [armExt, plateWidth, plateThick] : [plateWidth, armExt, plateThick])
              : planeAxis === 'x'
                ? (d.axis === 'y' ? [plateThick, armExt, plateWidth] : [plateThick, plateWidth, armExt])
                : (d.axis === 'x' ? [armExt, plateThick, plateWidth] : [plateWidth, plateThick, armExt]);

          const arm = new THREE.Mesh(new THREE.BoxGeometry(...dims), braceMat);
          arm.position[planeAxis] = outOffset;
          arm.position[d.axis] = d.sign * (halfW + armExt / 2);
          arm.castShadow = true;
          arm.receiveShadow = true;
          holder.add(arm);

          const bolt = new THREE.Mesh(
            new THREE.CylinderGeometry(2.6, 2.6, plateThick + 1.8, 12),
            boltMat
          );
          if (planeAxis === 'z') bolt.rotation.x = Math.PI / 2;
          else if (planeAxis === 'x') bolt.rotation.z = Math.PI / 2;
          bolt.position[planeAxis] = outOffset;
          bolt.position[d.axis] = d.sign * (halfW + armExt * 0.55);
          bolt.castShadow = true;
          holder.add(bolt);
        }
      }

      if (holder.children.length > 0) bracesGrp.add(holder);
    }

    // Render movable flush support arms in Studio mode
    for (const panel of topology.panels || []) {
      if (panel.enabled === false || panel.mount !== 'flush' || !panel.flushArms?.length) continue;
      for (const arm of panel.flushArms) {
        const g = computeFlushArmGeometry(panel, arm, topology);
        const dims = [0, 0, 0];
        const idxOf = (ax) => (ax === 'x' ? 0 : ax === 'y' ? 1 : 2);
        dims[idxOf(g.slideAxis)] = g.armLen;
        dims[idxOf(g.inwardAxis)] = g.ledgeDepth;
        dims[idxOf(g.normalAxis)] = g.ledgeThick;

        const armMesh = new THREE.Mesh(new THREE.BoxGeometry(...dims), braceMat);
        armMesh.position.set(g.center.x, g.center.y, g.center.z);
        armMesh.castShadow = true;
        armMesh.receiveShadow = true;
        bracesGrp.add(armMesh);

        if (g.screwed) {
          const bolt = new THREE.Mesh(
            new THREE.CylinderGeometry(2.2, 2.2, g.ledgeThick + 1.4, 12),
            boltMat
          );
          if (g.normalAxis === 'x') bolt.rotation.z = Math.PI / 2;
          else if (g.normalAxis === 'z') bolt.rotation.x = Math.PI / 2;
          bolt.position.set(g.center.x, g.center.y, g.center.z);
          bolt.castShadow = true;
          bracesGrp.add(bolt);
        }
      }
    }

    gussetTemplate.dispose();
    if (bracesGrp.children.length > 0) parentGrp.add(bracesGrp);
  }

  function buildFrameObject(frameObj, opts) {
    const { topology, offset = { x: 0, y: 0, z: 0 }, name = 'Frame', validation } = frameObj;
    if (!topology) return null;

    const grp = new THREE.Group();
    grp.name = name;
    grp.position.set(offset.x || 0, offset.y || 0, offset.z || 0);

    // 1. Extruded T-slot aluminum rails
    const railsGrp = new THREE.Group();
    railsGrp.name = 'Extrusions';
    const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));

    for (const edge of topology.edges || []) {
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      if (!a || !b) continue;
      const geo = getExtrusionGeometry(edge.profile || topology.profile, edge.cutLength, edge.axis);
      const mesh = new THREE.Mesh(geo, aluminumMat);
      const pos = edge.center || {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        z: (a.z + b.z) / 2,
      };
      mesh.position.set(pos.x, pos.y, pos.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `${edge.profile}${edge.profile}_${edge.id}_${edge.cutLength}mm`;
      railsGrp.add(mesh);
    }
    grp.add(railsGrp);

    // 2. PBR Panels
    const panelsGrp = new THREE.Group();
    panelsGrp.name = 'Panels';
    const overlayLayouts = resolveOverlayLayouts(topology, { clearance: opts.clearance ?? 1 });

    for (const panel of topology.panels || []) {
      if (panel.enabled === false) continue;
      const cut = calculatePanelCut(panel, {
        topology,
        profile: topology.profile,
        slotDepth: opts.slotDepth ?? 5,
        clearance: opts.clearance ?? 1,
        overlayLayouts,
      });

      const t = cut.thickness || opts.panelThickness || 5;
      const dims =
        panel.axis === 'x' ? [t, cut.cutV, cut.cutU] :
        panel.axis === 'y' ? [cut.cutU, t, cut.cutV] :
                             [cut.cutU, cut.cutV, t];

      const geo =
        cut.filletMm > 0
          ? (() => {
              const uLen = Math.max(1, cut.cutU);
              const vLen = Math.max(1, cut.cutV);
              const cr = Math.min(cut.filletMm, uLen / 2 - 0.5, vLen / 2 - 0.5);
              if (cr <= 0.2) return new THREE.BoxGeometry(Math.max(1, dims[0]), Math.max(1, dims[1]), Math.max(1, dims[2]));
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
              const eg = new THREE.ExtrudeGeometry(sh, { depth: Math.max(1, t), bevelEnabled: false, curveSegments: 10 });
              eg.translate(0, 0, -Math.max(1, t) / 2);
              if (panel.axis === 'x') eg.rotateY(Math.PI / 2);
              else if (panel.axis === 'y') eg.rotateX(Math.PI / 2);
              return eg;
            })()
          : new THREE.BoxGeometry(
              Math.max(1, dims[0]),
              Math.max(1, dims[1]),
              Math.max(1, dims[2])
            );
      const mat = getStudioPanelMaterial(cut);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(cut.center.x, cut.center.y, cut.center.z);

      const isClearGlass = (cut.materialId || '').startsWith('acrylic_clear');
      mesh.castShadow = !isClearGlass;
      mesh.receiveShadow = true;
      mesh.name = `Panel_${panel.label || panel.id}_${cut.materialId}`;
      panelsGrp.add(mesh);
    }
    grp.add(panelsGrp);

    // 3. Hardware braces & joining plates
    const val = validation || validateStructureAndJoints(topology);
    buildFrameBraces(grp, topology, val);

    // 4. Installed floor & rail accessories (Feet, Casters, SK/SHF Bar Holders)
    const installedAcc = listInstalledAccessories(topology);
    const installedRailAcc = listInstalledRailAccessories(topology);
    if (installedAcc.length > 0 || installedRailAcc.length > 0) {
      const accGrp = new THREE.Group();
      accGrp.name = 'Hardware_Accessories';
      for (const acc of installedAcc) {
        const mesh = buildAccessoryMesh3D(acc.type, topology.profile, { studio: true });
        mesh.position.set(acc.node.x, acc.node.y, acc.node.z);
        accGrp.add(mesh);
      }
      for (const ra of installedRailAcc) {
        const mesh = buildRailAccessoryMesh3D(ra, topology.profile, { studio: true });
        accGrp.add(mesh);
      }
      grp.add(accGrp);
      const lift = getTopologyFootLiftMm(topology);
      if (lift > 0) grp.position.y += lift;
    }

    return grp;
  }

  function fitStudioLightsAndFloor() {
    const box = new THREE.Box3().setFromObject(modelGroup);
    if (box.isEmpty()) return;

    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const span = Math.max(size.x, size.y, size.z, 400);

    // Seat studio floor & soft contact shadow cleanly under lowest point (usually y = 0)
    const floorY = Math.min(0, box.min.y);
    floorMesh.position.set(center.x, floorY - 0.35, center.z);
    shadowPlane.position.set(center.x, floorY - 0.1, center.z);
    if (contactShadowMesh) {
      contactShadowMesh.position.set(center.x, floorY - 0.05, center.z);
      contactShadowMesh.scale.set(Math.max(120, size.x * 1.28), 1, Math.max(120, size.z * 1.28));
    }

    // Key light (soft architectural 45° top-front-right)
    keyLight.position.set(center.x + span * 1.35, floorY + span * 2.1, center.z + span * 1.45);
    keyLight.target.position.set(center.x, center.y, center.z);
    keyLight.target.updateMatrixWorld();

    const halfCam = span * 1.15;
    keyLight.shadow.camera.left = -halfCam;
    keyLight.shadow.camera.right = halfCam;
    keyLight.shadow.camera.top = halfCam;
    keyLight.shadow.camera.bottom = -halfCam;
    keyLight.shadow.camera.near = span * 0.2;
    keyLight.shadow.camera.far = span * 6.5;
    keyLight.shadow.camera.updateProjectionMatrix();

    // Cool fill light (left-front) + crisp rim light (back-top)
    fillLight.position.set(center.x - span * 1.6, floorY + span * 1.1, center.z + span * 0.9);
    rimLight.position.set(center.x - span * 0.4, floorY + span * 1.7, center.z - span * 1.8);
  }

  function rebuild(frames, opts = {}) {
    if (!enabled) return;
    ensureResources();
    disposeGroupMeshes(modelGroup, sharedGeos, sharedMats);

    for (const f of frames || []) {
      const grp = buildFrameObject(f, opts);
      if (grp) modelGroup.add(grp);
    }

    fitStudioLightsAndFloor();
  }

  function setEnabled(nextEnabled, frames, opts = {}) {
    enabled = Boolean(nextEnabled);
    studioRoot.visible = enabled;

    if (enabled) {
      ensureResources();
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = settings.exposure;
      scene.environment = envRT.texture;
      applyFinishAndBackdrop();
      rebuild(frames, opts);
    } else {
      renderer.shadowMap.enabled = false;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.toneMappingExposure = 1.0;
      scene.environment = null;
      scene.fog = null;
      scene.background = new THREE.Color(0xf2f2f4);
    }
  }

  function resize(w, h) {
    if (!composer || w <= 0 || h <= 0) return;
    composer.setSize(Math.round(w), Math.round(h));
    if (gtaoPass) gtaoPass.setSize(Math.round(w), Math.round(h));
  }

  function render() {
    if (!enabled) return false;
    if (composer) {
      composer.render();
      return true;
    }
    renderer.render(scene, camera);
    return true;
  }

  function updateSettings(patch, frames, opts = {}) {
    const prevBraces = settings.showBraces;
    settings = { ...settings, ...patch };
    if (resourcesReady) {
      applyFinishAndBackdrop();
      if (enabled && prevBraces !== settings.showBraces && frames) {
        rebuild(frames, opts);
      }
    }
  }

  function exportPNG({ scale = 2, filename = '' } = {}) {
    if (!enabled) return false;
    const prevSize = new THREE.Vector2();
    renderer.getSize(prevSize);
    const prevPR = renderer.getPixelRatio();

    const maxTex = Math.min(4096, renderer.capabilities.maxTextureSize || 4096);
    const targetW = Math.min(maxTex, Math.round(prevSize.x * scale));
    const targetH = Math.min(maxTex, Math.round(prevSize.y * scale));
    const clampedScale = Math.min(targetW / Math.max(1, prevSize.x), targetH / Math.max(1, prevSize.y));

    try {
      const w = Math.max(1, Math.round(prevSize.x * clampedScale));
      const h = Math.max(1, Math.round(prevSize.y * clampedScale));
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      camera.aspect = prevSize.x / Math.max(1, prevSize.y);
      camera.updateProjectionMatrix();
      if (composer) {
        composer.setPixelRatio(1);
        composer.setSize(w, h);
        if (gtaoPass) gtaoPass.setSize(w, h);
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      const dataUrl = renderer.domElement.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename || `pietmondrian-studio-${scale}x.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return true;
    } finally {
      renderer.setPixelRatio(prevPR);
      renderer.setSize(prevSize.x, prevSize.y, false);
      camera.aspect = prevSize.x / Math.max(1, prevSize.y);
      camera.updateProjectionMatrix();
      if (composer) {
        composer.setPixelRatio(prevPR);
        composer.setSize(prevSize.x, prevSize.y);
        if (gtaoPass) gtaoPass.setSize(prevSize.x, prevSize.y);
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    }
  }

  function exportGLB({ filename = 'pietmondrian-model.glb' } = {}) {
    return new Promise((resolve, reject) => {
      if (!enabled) {
        reject(new Error('Switch to Studio Render mode before exporting .glb'));
        return;
      }
      const exporter = new GLTFExporter();
      exporter.parse(
        modelGroup,
        (result) => {
          const blob = new Blob([result], { type: 'model/gltf-binary' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          resolve(true);
        },
        (err) => reject(err),
        { binary: true }
      );
    });
  }

  function dispose() {
    disposeGroupMeshes(modelGroup, sharedGeos, sharedMats);
    for (const g of sharedGeos) g.dispose();
    for (const m of sharedMats) m.dispose();
    extrusionGeoCache.clear();
    panelMatCache.clear();
    shapeCache.clear();
    brushedMaps?.roughnessMap?.dispose();
    brushedMaps?.bumpMap?.dispose();
    birchTex?.map?.dispose();
    birchTex?.bumpMap?.dispose();
    birchTex?.roughnessMap?.dispose();
    walnutTex?.map?.dispose();
    walnutTex?.bumpMap?.dispose();
    walnutTex?.roughnessMap?.dispose();
    frostedBump?.dispose();
    contactShadowTex?.dispose();
    gtaoPass?.dispose?.();
    composer?.dispose?.();
    envRT?.dispose();
    scene.remove(studioRoot);
  }

  return {
    isEnabled: () => enabled,
    getSettings: () => ({ ...settings }),
    setEnabled,
    rebuild,
    updateSettings,
    resize,
    render,
    exportPNG,
    exportGLB,
    dispose,
  };
}
