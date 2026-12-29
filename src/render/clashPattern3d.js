// src/render/clashPattern3d.js
// Generates crisp, tileable bitonal RED + YELLOW alternating diagonal stripe
// textures so clashes, collisions, and invalid states never get confused with
// solid-red rails or solid-yellow panels.

import * as THREE from 'three';

export const CLASH_RED = '#e03c24';
export const CLASH_YELLOW = '#eab308';

/**
 * Create a seamless diagonal alternating Red + Yellow stripe CanvasTexture.
 * @param {{ repeatX?: number, repeatY?: number }} [opts]
 */
export function createBitonalClashTexture({ repeatX = 4, repeatY = 4 } = {}) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Base ochre yellow fill
  ctx.fillStyle = CLASH_YELLOW;
  ctx.fillRect(0, 0, size, size);

  // Seamless 45-degree alternating vermilion red stripes (2 periods per tile)
  const stripeW = size / 4; // 32px stripe width -> 64px period -> tiles seamlessly at 128px
  ctx.fillStyle = CLASH_RED;
  for (let offset = -size; offset < size * 2; offset += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + stripeW, 0);
    ctx.lineTo(offset + stripeW - size, size);
    ctx.lineTo(offset - size, size);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if ('colorSpace' in tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}
