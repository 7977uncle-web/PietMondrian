// src/ui/editor2d.js
import {
  createBoxTopology,
  cloneTopology,
  splitCell,
  moveCellFace,
  mergeCells,
  resizeCabinet,
  snapSplitRatio,
  getMergeableNeighbors,
} from '../core/topology.js';

const EPS = 0.01;
const round1 = (n) => Math.round(n * 10) / 10;

let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .ed2d-root {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      background: #0f172a;
      color: #e2e8f0;
      user-select: none;
    }
    .ed2d-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 54px 16px 10px;
      background: #131c2e;
      border-bottom: 1px solid #263042;
      font-size: 12px;
    }
    .ed2d-group {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .ed2d-dim {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: #94a3b8;
      font-size: 11px;
    }
    .ed2d-dim input {
      width: 64px;
      padding: 4px 6px;
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 5px;
      color: #f8fafc;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 12px;
    }
    .ed2d-bar select {
      width: auto;
      padding: 4px 7px;
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 5px;
      color: #e2e8f0;
      font-size: 11px;
    }
    .ed2d-btn {
      padding: 5px 10px;
      border-radius: 6px;
      border: 1px solid #334155;
      background: #1e293b;
      color: #e2e8f0;
      font-size: 12px;
      cursor: pointer;
    }
    .ed2d-btn:hover:not(:disabled) { background: #293548; color: #fff; }
    .ed2d-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .ed2d-btn.active {
      background: #0284c7;
      border-color: #38bdf8;
      color: #fff;
      font-weight: 600;
    }
    .ed2d-btn.danger.active {
      background: #b91c1c;
      border-color: #f87171;
      color: #fff;
    }
    .ed2d-btn.apply {
      background: #059669;
      border-color: #34d399;
      color: #fff;
      font-weight: 600;
    }
    .ed2d-btn.apply:hover { background: #10b981; }
    .ed2d-canvas-wrap {
      position: relative;
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }
    .ed2d-canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
    .ed2d-status {
      padding: 7px 16px;
      background: #131c2e;
      border-top: 1px solid #263042;
      font-size: 12px;
      color: #94a3b8;
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
    .ed2d-status.err { color: #fca5a5; }
  `;
  document.head.appendChild(style);
}

export function mountEditor2D(container, { onAddObjectTo3D }) {
  injectStyles();

  container.innerHTML = `
    <div class="ed2d-root">
      <div class="ed2d-bar">
        <div class="ed2d-group">
          <label class="ed2d-dim">W <input id="ed2d-w" type="number" min="80" step="10" /></label>
          <label class="ed2d-dim">H <input id="ed2d-h" type="number" min="80" step="10" /></label>
          <label class="ed2d-dim">D <input id="ed2d-d" type="number" min="80" step="10" /></label>
          <select id="ed2d-profile" title="Aluminum profile size">
            <option value="20" selected>2020</option>
            <option value="30">3030</option>
            <option value="40">4040</option>
          </select>
          <button type="button" id="ed2d-size-apply" class="ed2d-btn">Resize</button>
        </div>

        <div class="ed2d-group">
          <button type="button" class="ed2d-btn active" data-tool="drag" title="Drag any inner partition line">↔ Drag</button>
          <button type="button" class="ed2d-btn" data-tool="split-x" title="Click inside a cell to add a vertical partition">| Split V</button>
          <button type="button" class="ed2d-btn" data-tool="split-y" title="Click inside a cell to add a horizontal partition">— Split H</button>
          <button type="button" class="ed2d-btn danger" data-tool="merge" title="Click a partition line to merge the two cells">✕ Merge / Delete Line</button>
        </div>

        <div class="ed2d-group">
          <select id="ed2d-snap" title="Snap increment">
            <option value="5">Snap 5mm</option>
            <option value="10" selected>Snap 10mm</option>
            <option value="20">Snap 20mm</option>
            <option value="0">No Snap</option>
          </select>
          <select id="ed2d-mount" title="Panel style for new partitions">
            <option value="none">Frame Only</option>
            <option value="flush" selected>Flush Panels</option>
            <option value="slot">Slot Panels</option>
            <option value="overlay">Overlay Panels</option>
          </select>
          <button type="button" id="ed2d-undo" class="ed2d-btn" disabled>Undo</button>
          <button type="button" id="ed2d-blank" class="ed2d-btn">New Blank</button>
          <button type="button" id="ed2d-drop" class="ed2d-btn apply">+ Add to 3D as New Object →</button>
        </div>
      </div>

      <div class="ed2d-canvas-wrap">
        <canvas id="ed2d-canvas" class="ed2d-canvas"></canvas>
      </div>

      <div id="ed2d-status" class="ed2d-status">
        <span id="ed2d-msg">Standalone 2D Object Builder — split cells, drag partitions, then add as a new 3D object.</span>
        <span id="ed2d-meta"></span>
      </div>
    </div>
  `;

  const wInput = container.querySelector('#ed2d-w');
  const hInput = container.querySelector('#ed2d-h');
  const dInput = container.querySelector('#ed2d-d');
  const profileSelect = container.querySelector('#ed2d-profile');
  const snapSelect = container.querySelector('#ed2d-snap');
  const mountSelect = container.querySelector('#ed2d-mount');
  const undoBtn = container.querySelector('#ed2d-undo');
  const statusEl = container.querySelector('#ed2d-status');
  const msgEl = container.querySelector('#ed2d-msg');
  const metaEl = container.querySelector('#ed2d-meta');
  const canvasWrap = container.querySelector('.ed2d-canvas-wrap');
  const canvas = container.querySelector('#ed2d-canvas');
  const ctx = canvas.getContext('2d');

  // Independent 2D workspace (never synced from 3D)
  let draft = createBoxTopology({ width: 600, height: 800, depth: 400, profile: 20 });
  let undoStack = [];
  let tool = 'drag'; // 'drag' | 'split-x' | 'split-y' | 'merge'
  let snapMm = 10;
  let hoveredDivider = null;
  let hoveredMergePair = null; // { cellA, cellB } | null
  let hoveredSplit = null; // { cell, axis, ratio, coord, clearA, clearB, valid }
  let dragState = null;

  function setStatus(text, isErr = false) {
    msgEl.textContent = text;
    statusEl.classList.toggle('err', Boolean(isErr));
  }

  function syncToolbar() {
    wInput.value = Math.round(draft.bounds.width);
    hInput.value = Math.round(draft.bounds.height);
    dInput.value = Math.round(draft.bounds.depth);
    profileSelect.value = String(draft.profile);
    undoBtn.disabled = undoStack.length === 0;
    metaEl.textContent = `${draft.cells.length} cells · ${draft.profile}×${draft.profile} · vertical beams through`;
    container.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    });
  }

  function pushUndo(snapshot) {
    undoStack.push(snapshot);
    if (undoStack.length > 40) undoStack.shift();
  }

  function getTransform() {
    const cw = canvasWrap.clientWidth || 600;
    const ch = canvasWrap.clientHeight || 400;
    const W = draft.bounds.width;
    const H = draft.bounds.height;
    const pad = 64;
    const scale = Math.max(0.05, Math.min((cw - pad * 2) / W, (ch - pad * 2) / H));
    const ox = (cw - W * scale) / 2;
    const oy = (ch - H * scale) / 2;
    return {
      cw,
      ch,
      W,
      H,
      scale,
      toX: (mmX) => ox + mmX * scale,
      toY: (mmY) => oy + (H - mmY) * scale,
      toWorldX: (sx) => (sx - ox) / scale,
      toWorldY: (sy) => H - (sy - oy) / scale,
    };
  }

  function getInternalDividers(topo) {
    const p = topo.profile;
    const hp = p / 2;
    const W = topo.bounds.width;
    const H = topo.bounds.height;
    const list = [];
    const seen = new Set();

    for (const c of topo.cells) {
      const b = c.bounds;
      if (b.x1 < W - hp - EPS) {
        const key = `x|${round1(b.x1)}|${round1(b.y0)}|${round1(b.y1)}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push({ axis: 'x', coord: b.x1, span0: b.y0, span1: b.y1, cellId: c.id });
        }
      }
      if (b.y1 < H - hp - EPS) {
        const key = `y|${round1(b.y1)}|${round1(b.x0)}|${round1(b.x1)}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push({ axis: 'y', coord: b.y1, span0: b.x0, span1: b.x1, cellId: c.id });
        }
      }
    }
    return list;
  }

  function findMergePairForDivider(topo, div) {
    if (!div) return null;
    const wantDir = div.axis === 'x' ? 'right' : 'above';
    const neighbors = getMergeableNeighbors(topo, div.cellId);
    const direct = neighbors.find((n) => n.axis === div.axis && n.direction === wantDir);
    if (direct) {
      const cellA = topo.cells.find((c) => c.id === div.cellId);
      const cellB = topo.cells.find((c) => c.id === direct.cellId);
      if (cellA && cellB) return { cellA, cellB };
    }

    // Fallback: check any cell pair sharing an exact face at this divider coordinate
    for (const c of topo.cells) {
      const maxK = `${div.axis}1`;
      if (Math.abs(c.bounds[maxK] - div.coord) > EPS) continue;
      const spanAxis = div.axis === 'x' ? 'y' : 'x';
      const ov = Math.min(c.bounds[`${spanAxis}1`], div.span1) - Math.max(c.bounds[`${spanAxis}0`], div.span0);
      if (ov <= EPS) continue;
      const nb = getMergeableNeighbors(topo, c.id).find((n) => n.axis === div.axis && n.direction === wantDir);
      if (nb) {
        const cellB = topo.cells.find((o) => o.id === nb.cellId);
        if (cellB) return { cellA: c, cellB };
      }
    }
    return null;
  }

  function hitTestDivider(sx, sy, tf) {
    const pPx = draft.profile * tf.scale;
    const hitTol = Math.max(11, pPx * 0.6 + 5);
    const divs = getInternalDividers(draft);
    let best = null;

    for (const d of divs) {
      if (d.axis === 'x') {
        const lx = tf.toX(d.coord);
        const yTop = tf.toY(d.span1);
        const yBot = tf.toY(d.span0);
        if (sy >= yTop - 4 && sy <= yBot + 4) {
          const dist = Math.abs(sx - lx);
          if (dist <= hitTol && (!best || dist < best.dist)) {
            best = { ...d, dist };
          }
        }
      } else {
        const ly = tf.toY(d.coord);
        const xLeft = tf.toX(d.span0);
        const xRight = tf.toX(d.span1);
        if (sx >= xLeft - 4 && sx <= xRight + 4) {
          const dist = Math.abs(sy - ly);
          if (dist <= hitTol && (!best || dist < best.dist)) {
            best = { ...d, dist };
          }
        }
      }
    }
    return best;
  }

  function hitTestCell(wx, wy) {
    return (
      draft.cells.find(
        (c) => wx >= c.bounds.x0 && wx <= c.bounds.x1 && wy >= c.bounds.y0 && wy <= c.bounds.y1
      ) || null
    );
  }

  function computeSplitAt(sx, sy, tf) {
    const wx = tf.toWorldX(sx);
    const wy = tf.toWorldY(sy);
    const cell = hitTestCell(wx, wy);
    if (!cell) return null;

    const axis = tool === 'split-x' ? 'x' : 'y';
    const b = cell.bounds;
    const p = draft.profile;
    const minK = `${axis}0`;
    const maxK = `${axis}1`;
    const span = b[maxK] - b[minK];
    if (span <= p * 2) return null;

    const rawRatio = ((axis === 'x' ? wx : wy) - b[minK]) / span;
    const ratio = snapSplitRatio(cell, axis, Math.max(0.05, Math.min(0.95, rawRatio)), p, snapMm);
    const coord = b[minK] + span * ratio;
    const clearA = round1(coord - b[minK] - p);
    const clearB = round1(b[maxK] - coord - p);
    const valid = clearA >= p && clearB >= p;

    return { cell, axis, ratio, coord, clearA, clearB, valid };
  }

  function draw() {
    if (!draft) return;
    const cw = canvasWrap.clientWidth;
    const ch = canvasWrap.clientHeight;
    if (cw < 2 || ch < 2) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.floor(cw * dpr) || canvas.height !== Math.floor(ch * dpr)) {
      canvas.width = Math.floor(cw * dpr);
      canvas.height = Math.floor(ch * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const tf = getTransform();
    const p = draft.profile;
    const hp = p / 2;
    const frontZ = draft.bounds.depth - hp;
    const nodeMap = new Map(draft.nodes.map((n) => [n.id, n]));

    // Subtle background grid (50mm spacing)
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.28)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= tf.W + EPS; x += 50) {
      const px = tf.toX(x);
      ctx.beginPath();
      ctx.moveTo(px, tf.toY(tf.H));
      ctx.lineTo(px, tf.toY(0));
      ctx.stroke();
    }
    for (let y = 0; y <= tf.H + EPS; y += 50) {
      const py = tf.toY(y);
      ctx.beginPath();
      ctx.moveTo(tf.toX(0), py);
      ctx.lineTo(tf.toX(tf.W), py);
      ctx.stroke();
    }

    // 1. Cells (clear interior openings)
    for (const c of draft.cells) {
      const b = c.bounds;
      const x0 = tf.toX(b.x0 + hp);
      const x1 = tf.toX(b.x1 - hp);
      const yTop = tf.toY(b.y1 - hp);
      const yBot = tf.toY(b.y0 + hp);
      const rw = Math.max(0, x1 - x0);
      const rh = Math.max(0, yBot - yTop);

      const inMergeHighlight =
        tool === 'merge' &&
        hoveredMergePair &&
        (c.id === hoveredMergePair.cellA.id || c.id === hoveredMergePair.cellB.id);

      if (inMergeHighlight) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
      } else if (hoveredSplit?.cell?.id === c.id) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      } else {
        ctx.fillStyle = 'rgba(30, 41, 59, 0.86)';
      }
      ctx.fillRect(x0, yTop, rw, rh);
      ctx.strokeStyle = inMergeHighlight ? '#f87171' : '#334155';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0, yTop, rw, rh);

      const clearW = round1(b.x1 - b.x0 - p);
      const clearH = round1(b.y1 - b.y0 - p);
      const cx = (x0 + x1) / 2;
      const cy = (yTop + yBot) / 2;

      if (rw > 34 && rh > 28) {
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 14px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(c.label || c.id, cx, cy - (rh > 48 ? 9 : 0));

        if (rh > 48 && rw > 62) {
          ctx.fillStyle = '#94a3b8';
          ctx.font = '11px ui-monospace, Consolas, monospace';
          ctx.fillText(`${clearW} × ${clearH}`, cx, cy + 10);
        }
      }
    }

    // 2. Real trimmed physical beams on the front plane (vertical beams pass cleanly through nodes)
    const frontEdges = draft.edges.filter((edge) => {
      if (edge.axis !== 'x' && edge.axis !== 'y') return false;
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      return a && b && Math.abs(a.z - frontZ) < EPS && Math.abs(b.z - frontZ) < EPS;
    });

    // Draw horizontal X rails first, then continuous vertical Y beams on top
    const orderedEdges = [
      ...frontEdges.filter((e) => e.axis === 'x'),
      ...frontEdges.filter((e) => e.axis === 'y'),
    ];

    for (const edge of orderedEdges) {
      const c = edge.center;
      const halfLen = edge.cutLength / 2;
      let rx, ry, rw, rh;

      if (edge.axis === 'y') {
        rx = tf.toX(c.x - hp);
        ry = tf.toY(c.y + halfLen);
        rw = p * tf.scale;
        rh = edge.cutLength * tf.scale;
        ctx.fillStyle = edge.role === 'post' ? '#94a3b8' : '#cbd5e1';
      } else {
        rx = tf.toX(c.x - halfLen);
        ry = tf.toY(c.y + hp);
        rw = edge.cutLength * tf.scale;
        rh = p * tf.scale;
        ctx.fillStyle = edge.role === 'frame' ? '#94a3b8' : '#cbd5e1';
      }

      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.25;
      ctx.strokeRect(rx, ry, rw, rh);
    }

    // 3. Highlight active/hovered internal divider cleanly (trimmed to beam faces)
    const activeDiv = dragState
      ? getInternalDividers(draft).find(
          (d) => d.axis === dragState.axis && Math.abs(d.coord - dragState.lastTarget) < 1 && d.cellId === dragState.cellId
        )
      : hoveredDivider;

    if (activeDiv) {
      let color = '#facc15';
      if (tool === 'merge') color = hoveredMergePair ? '#ef4444' : '#f97316';

      ctx.fillStyle = color;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;

      if (activeDiv.axis === 'x') {
        const rx = tf.toX(activeDiv.coord - hp);
        const ry = tf.toY(activeDiv.span1);
        const rw = p * tf.scale;
        const rh = (activeDiv.span1 - activeDiv.span0) * tf.scale;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
      } else {
        const rx = tf.toX(activeDiv.span0 + hp);
        const ry = tf.toY(activeDiv.coord + hp);
        const rw = Math.max(2, (activeDiv.span1 - activeDiv.span0 - p) * tf.scale);
        const rh = p * tf.scale;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
      }
    }

    // 4. Live split preview line
    if (hoveredSplit) {
      const { cell, axis, coord, clearA, clearB, valid } = hoveredSplit;
      const b = cell.bounds;
      ctx.save();
      ctx.strokeStyle = valid ? '#38bdf8' : '#ef4444';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      if (axis === 'x') {
        const px = tf.toX(coord);
        ctx.moveTo(px, tf.toY(b.y1 - hp));
        ctx.lineTo(px, tf.toY(b.y0 + hp));
      } else {
        const py = tf.toY(coord);
        ctx.moveTo(tf.toX(b.x0 + hp), py);
        ctx.lineTo(tf.toX(b.x1 - hp), py);
      }
      ctx.stroke();
      ctx.restore();

      ctx.font = 'bold 11px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = valid ? '#7dd3fc' : '#fca5a5';
      if (axis === 'x') {
        const cy = tf.toY((b.y0 + b.y1) / 2);
        ctx.fillText(`${clearA}`, tf.toX((b.x0 + coord) / 2), cy - 22);
        ctx.fillText(`${clearB}`, tf.toX((coord + b.x1) / 2), cy - 22);
      } else {
        const cx = tf.toX((b.x0 + b.x1) / 2);
        ctx.fillText(`${clearA}`, cx, tf.toY((b.y0 + coord) / 2));
        ctx.fillText(`${clearB}`, cx, tf.toY((coord + b.y1) / 2));
      }
    }

    // 5. Outer W & H dimension labels
    const fx0 = tf.toX(0);
    const fy0 = tf.toY(tf.H);
    const fw = tf.W * tf.scale;
    const fh = tf.H * tf.scale;

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 12px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`W ${Math.round(tf.W)} mm`, fx0 + fw / 2, fy0 - 12);

    ctx.save();
    ctx.translate(fx0 - 16, fy0 + fh / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'bottom';
    ctx.fillText(`H ${Math.round(tf.H)} mm`, 0, 0);
    ctx.restore();
  }

  function pointerToCanvas(e) {
    const rect = canvas.getBoundingClientRect();
    return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !draft) return;
    const { sx, sy } = pointerToCanvas(e);
    const tf = getTransform();

    if (tool === 'drag') {
      const hit = hitTestDivider(sx, sy, tf);
      if (!hit) return;
      canvas.setPointerCapture(e.pointerId);
      dragState = {
        baseDraft: cloneTopology(draft),
        cellId: hit.cellId,
        axis: hit.axis,
        startCoord: hit.coord,
        lastTarget: hit.coord,
        changed: false,
      };
      setStatus(`Dragging ${hit.axis === 'x' ? 'vertical' : 'horizontal'} partition…`);
      draw();
      return;
    }

    if (tool === 'split-x' || tool === 'split-y') {
      const sp = computeSplitAt(sx, sy, tf);
      if (!sp || !sp.valid) {
        setStatus('Click inside a cell with enough room to split.', true);
        return;
      }
      const prev = cloneTopology(draft);
      try {
        splitCell(draft, sp.cell.id, sp.axis, sp.ratio, {
          mount: mountSelect.value,
        });
        pushUndo(prev);
        hoveredSplit = computeSplitAt(sx, sy, tf);
        setStatus('Split cell! Switch to Drag to fine-tune, or click + Add to 3D as New Object →.');
        syncToolbar();
        draw();
      } catch (err) {
        draft = prev;
        setStatus(err.message, true);
      }
      return;
    }

    if (tool === 'merge') {
      const hit = hitTestDivider(sx, sy, tf);
      if (!hit) return;
      const pair = findMergePairForDivider(draft, hit);
      if (!pair) {
        setStatus('Cannot delete yet — delete the smaller sub-partition touching this line first.', true);
        return;
      }
      const prev = cloneTopology(draft);
      try {
        mergeCells(draft, pair.cellA.id, pair.cellB.id);
        pushUndo(prev);
        hoveredDivider = null;
        hoveredMergePair = null;
        setStatus(`Merged Cell ${pair.cellA.label} + Cell ${pair.cellB.label}.`);
        syncToolbar();
        draw();
      } catch (err) {
        draft = prev;
        setStatus(err.message, true);
      }
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!draft) return;
    const { sx, sy } = pointerToCanvas(e);
    const tf = getTransform();

    if (dragState) {
      const p = draft.profile;
      const rawCoord = dragState.axis === 'x' ? tf.toWorldX(sx) : tf.toWorldY(sy);
      const baseCell = dragState.baseDraft.cells.find((c) => c.id === dragState.cellId);
      if (!baseCell) return;

      const hp = p / 2;
      const a0 = `${dragState.axis}0`;
      let targetCoord = snapMm > 0
        ? hp + Math.round((rawCoord - hp) / snapMm) * snapMm
        : Math.round(rawCoord);
      const minValid = baseCell.bounds[a0] + p * 2;
      if (targetCoord < minValid) {
        targetCoord = snapMm > 0
          ? hp + Math.ceil((minValid - hp) / snapMm) * snapMm
          : Math.ceil(minValid);
      }
      if (Math.abs(targetCoord - dragState.lastTarget) < EPS) return;

      const attempt = cloneTopology(dragState.baseDraft);
      try {
        moveCellFace(attempt, dragState.cellId, dragState.axis, 'max', targetCoord);
        draft = attempt;
        dragState.lastTarget = targetCoord;
        dragState.changed = true;
        setStatus(`Position: ${round1(targetCoord)} mm (clear ${round1(targetCoord - baseCell.bounds[a0] - p)} mm)`);
        syncToolbar();
        draw();
      } catch {
        // Hold at nearest valid clearance limit
      }
      return;
    }

    if (tool === 'drag') {
      hoveredSplit = null;
      hoveredMergePair = null;
      hoveredDivider = hitTestDivider(sx, sy, tf);
      canvas.style.cursor = hoveredDivider
        ? (hoveredDivider.axis === 'x' ? 'ew-resize' : 'ns-resize')
        : 'default';
      draw();
      return;
    }

    if (tool === 'merge') {
      hoveredSplit = null;
      hoveredDivider = hitTestDivider(sx, sy, tf);
      hoveredMergePair = hoveredDivider ? findMergePairForDivider(draft, hoveredDivider) : null;
      if (hoveredMergePair) {
        canvas.style.cursor = 'pointer';
        setStatus(`Click to merge Cell ${hoveredMergePair.cellA.label} + Cell ${hoveredMergePair.cellB.label}.`);
      } else if (hoveredDivider) {
        canvas.style.cursor = 'not-allowed';
        setStatus('Merge smaller sub-partitions touching this line first.', true);
      } else {
        canvas.style.cursor = 'default';
      }
      draw();
      return;
    }

    // Split preview mode
    hoveredDivider = null;
    hoveredMergePair = null;
    hoveredSplit = computeSplitAt(sx, sy, tf);
    canvas.style.cursor = hoveredSplit ? (hoveredSplit.valid ? 'crosshair' : 'not-allowed') : 'default';
    draw();
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!dragState) return;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    if (dragState.changed) {
      pushUndo(dragState.baseDraft);
      setStatus('Partition moved. Click + Add to 3D as New Object → when ready.');
    }
    dragState = null;
    syncToolbar();
    draw();
  });

  canvas.addEventListener('pointerleave', () => {
    if (dragState) return;
    hoveredDivider = null;
    hoveredMergePair = null;
    hoveredSplit = null;
    draw();
  });

  container.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      tool = btn.dataset.tool;
      hoveredDivider = null;
      hoveredMergePair = null;
      hoveredSplit = null;
      syncToolbar();
      draw();
    });
  });

  function applyResize() {
    const width = Number(wInput.value);
    const height = Number(hInput.value);
    const depth = Number(dInput.value);
    const profile = Number(profileSelect.value);
    const prev = cloneTopology(draft);
    try {
      resizeCabinet(draft, { width, height, depth, profile, snapMm });
      pushUndo(prev);
      setStatus(`Resized 2D object to ${width}W × ${height}H × ${depth}D (${profile}${profile}).`);
      syncToolbar();
      draw();
    } catch (err) {
      draft = prev;
      setStatus(err.message, true);
      syncToolbar();
    }
  }

  container.querySelector('#ed2d-size-apply').addEventListener('click', applyResize);
  profileSelect.addEventListener('change', applyResize);
  [wInput, hInput, dInput].forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyResize();
    });
  });

  snapSelect.addEventListener('change', () => {
    snapMm = Number(snapSelect.value);
  });

  undoBtn.addEventListener('click', () => {
    if (undoStack.length === 0) return;
    draft = undoStack.pop();
    setStatus('Undid last 2D edit.');
    syncToolbar();
    draw();
  });

  container.querySelector('#ed2d-blank').addEventListener('click', () => {
    pushUndo(cloneTopology(draft));
    draft = createBoxTopology({
      width: draft.bounds.width,
      height: draft.bounds.height,
      depth: draft.bounds.depth,
      profile: draft.profile,
    });
    setStatus('Started a fresh blank 2D object.');
    syncToolbar();
    draw();
  });

  container.querySelector('#ed2d-drop').addEventListener('click', () => {
    onAddObjectTo3D?.(cloneTopology(draft));
  });

  const ro = new ResizeObserver(() => draw());
  ro.observe(canvasWrap);

  syncToolbar();

  return {
    open() {
      syncToolbar();
      requestAnimationFrame(() => draw());
    },
    destroy() {
      ro.disconnect();
    },
  };
}