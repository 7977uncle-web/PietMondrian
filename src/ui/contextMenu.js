// src/ui/contextMenu.js
import { PANEL_MATERIALS } from '../core/panels.js';

let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .ctx-menu {
      position: fixed;
      z-index: 900;
      min-width: 275px;
      background: rgba(15, 23, 42, 0.96);
      backdrop-filter: blur(8px);
      border: 1px solid #38bdf8;
      border-radius: 9px;
      padding: 6px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
      color: #e2e8f0;
      font-size: 12px;
      user-select: none;
    }
    .ctx-menu.node-mode { border-color: #eab308; }
    .ctx-menu.rail-mode { border-color: #f59e0b; }
    .ctx-cut-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      padding: 4px 4px 2px;
    }
    .ctx-cut-actions .ctx-btn {
      justify-content: center;
      background: #1e293b;
      border: 1px solid #334155;
    }
    .ctx-cut-input {
      width: 82px;
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 5px;
      color: #f8fafc;
      padding: 3px 6px;
      font-size: 12px;
    }
    .ctx-menu.dragging { box-shadow: 0 18px 42px rgba(0, 0, 0, 0.72); }
    .ctx-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      padding: 5px 8px 6px;
      border-bottom: 1px solid #263042;
      margin-bottom: 5px;
      font-weight: 600;
      color: #f8fafc;
      cursor: grab;
      border-radius: 5px 5px 0 0;
    }
    .ctx-head:active { cursor: grabbing; }
    .ctx-grip {
      color: #64748b;
      font-size: 11px;
      letter-spacing: -1px;
      margin-right: 4px;
    }
    .ctx-back {
      background: transparent;
      color: #7dd3fc;
      padding: 2px 4px;
      font-size: 11px;
      cursor: pointer;
    }
    .ctx-back:hover { color: #fff; }
    .ctx-btn {
      width: 100%;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      text-align: left;
      background: transparent;
      color: #e2e8f0;
      padding: 7px 9px;
      border-radius: 6px;
      font-size: 12px;
    }
    .ctx-btn:hover:not(:disabled) { background: #1e293b; color: #fff; }
    .ctx-btn:disabled { opacity: 0.42; cursor: not-allowed; }
    .ctx-btn.active { background: rgba(56, 189, 248, 0.22); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.45); }
    .ctx-btn.add:hover:not(:disabled) { background: rgba(16, 185, 129, 0.22); color: #6ee7b7; }
    .ctx-btn.del:hover:not(:disabled) { background: rgba(239, 68, 68, 0.22); color: #fca5a5; }
    .ctx-sub { font-size: 11px; color: #94a3b8; font-family: ui-monospace, Consolas, monospace; }
    .ctx-sep { height: 1px; background: #263042; margin: 5px 4px; }
    .ctx-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 8px;
      border-radius: 6px;
      font-size: 11px;
      color: #cbd5e1;
    }
    .ctx-row.hoverable:hover { background: rgba(250, 204, 21, 0.14); color: #fef08a; }
    .ctx-row select { width: auto; padding: 3px 6px; font-size: 11px; }
    .ctx-pair-list { max-height: 240px; overflow-y: auto; }
    .ctx-warn {
      margin: 4px 4px 6px;
      padding: 5px 8px;
      border-radius: 6px;
      background: rgba(239, 68, 68, 0.2);
      border: 1px solid rgba(248, 113, 113, 0.55);
      color: #fecaca;
      font-size: 11px;
    }
  `;
  document.head.appendChild(style);
}

function arePairsConnected(pairs) {
  if (!pairs || pairs.length === 0) return true;
  const ids = [...new Set(pairs.flatMap((pr) => [pr.edge1, pr.edge2]).filter(Boolean))];
  if (ids.length <= 1) return true;
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (x) => (parent.get(x) === x ? x : find(parent.get(x)));
  for (const pr of pairs) {
    if (pr.type !== 'none' && pr.edge1 && pr.edge2) {
      parent.set(find(pr.edge2), find(pr.edge1));
    }
  }
  const root = find(ids[0]);
  return ids.every((id) => find(id) === root);
}

function pairOptions(selected, allowOuter) {
  return `
    <option value="none" ${selected === 'none' ? 'selected' : ''}>None (No Joint)</option>
    <option value="inner_brace" ${selected === 'inner_brace' ? 'selected' : ''}>Inner Brace</option>
    <option value="insertion" ${selected === 'insertion' ? 'selected' : ''}>Insertion (Hidden)</option>
    ${allowOuter ? `<option value="outer_brace" ${selected === 'outer_brace' ? 'selected' : ''}>Outer Brace</option>` : ''}
  `;
}

function groupOptions(selected, allowOuter) {
  const mixedOpt =
    selected === 'mixed'
      ? '<option value="mixed" selected disabled>Mixed (set all…)</option>'
      : '';
  return `
    ${mixedOpt}
    <option value="default" ${selected === 'default' ? 'selected' : ''}>Default (Minimal Inner)</option>
    <option value="default_insertion" ${selected === 'default_insertion' ? 'selected' : ''}>Default (Minimal Insertion)</option>
    <option value="inner_brace" ${selected === 'inner_brace' ? 'selected' : ''}>Inner Brace (All)</option>
    <option value="insertion" ${selected === 'insertion' ? 'selected' : ''}>Insertion (All)</option>
    ${allowOuter ? `<option value="outer_brace" ${selected === 'outer_brace' ? 'selected' : ''}>Outer Brace (Valid)</option>` : ''}
    <option value="none" ${selected === 'none' ? 'selected' : ''}>None (No Joint)</option>
  `;
}

function materialSelectOptions(selectedId) {
  const groups = [
    { key: 'unassigned', label: 'Placeholder' },
    { key: 'acrylic', label: 'Acrylic / Plastic' },
    { key: 'wood', label: 'Wood / Board' },
  ];
  return groups
    .map((g) => {
      const items = PANEL_MATERIALS.filter((m) => m.category === g.key);
      return `<optgroup label="${g.label}">${items
        .map(
          (m) =>
            `<option value="${m.id}" ${m.id === selectedId ? 'selected' : ''}>${m.name}</option>`
        )
        .join('')}</optgroup>`;
    })
    .join('');
}

function priorityOptions(priorityInfo) {
  const { override = null, effectiveAxis = null, axes = [] } = priorityInfo || {};
  const labels = {
    y: 'Y · Vertical Post',
    x: 'X · Crossbar',
    z: 'Z · Depth Rail',
  };
  const effTag = effectiveAxis ? ` (${effectiveAxis.toUpperCase()})` : '';
  return `
    <option value="default" ${!override ? 'selected' : ''}>Default${effTag}</option>
    ${axes
      .map(
        (ax) =>
          `<option value="${ax}" ${override === ax ? 'selected' : ''}>${labels[ax] || ax.toUpperCase()}</option>`
      )
      .join('')}
  `;
}

export function mountContextMenu({
  onHoverFace,
  onAddOpening,
  onDeleteOpening,
  onHoverOpening,
  onMergeCell,
  onHoverCell,
  onStartAddCell,
  onStartAddRail,
  onDeleteRail,
  onRestoreRail,
  onHoverRail,
  onSetJointType,
  onSetPairJointType,
  onSetNodeRailPriority,
  onSetFaceJointType,
  onHoverPair,
  onSelectFullRailLine,
  onTrimRail,
  onPreviewRailCut,
  onDeleteSelectedRails,
  onCopy,
  onPaste,
  onUndo,
  onClearSelection,
  onClose,
}) {
  injectStyles();

  const el = document.createElement('div');
  el.className = 'ctx-menu';
  el.hidden = true;
  document.body.appendChild(el);

  let ctx = null;
  let drag = null;

  function positionMenu() {
    if (!ctx) return;
    const pad = 10;
    const rect = el.getBoundingClientRect();
    const left = Math.min(ctx.x, window.innerWidth - rect.width - pad);
    const top = Math.min(ctx.y, window.innerHeight - rect.height - pad);
    el.style.left = `${Math.max(pad, left)}px`;
    el.style.top = `${Math.max(pad, top)}px`;
  }

  function renderRestoreList(title) {
    return `
      <div class="ctx-head" title="Drag to move">
        <button type="button" class="ctx-back" data-step="root">← Back</button>
        <span><span class="ctx-grip">⋮⋮</span>${title}</span>
      </div>
      ${ctx.restorableRails
        .map(
          (dr, idx) => `
          <button type="button" class="ctx-btn add" data-restore-idx="${idx}">
            <span>+ ${dr.axis.toUpperCase()} · ${dr.cutLength} mm</span>
            <span class="ctx-sub">${dr.dir}</span>
          </button>`
        )
        .join('')}
    `;
  }

  function render() {
    if (!ctx) {
      el.hidden = true;
      return;
    }

    el.classList.toggle('node-mode', ctx.mode === 'node');
    el.classList.toggle('rail-mode', ctx.mode === 'rail');
    const restorableCount = ctx.restorableRails?.length || 0;

    if (ctx.step === 'restore-rail') {
      el.innerHTML = renderRestoreList('Add Rail Back');
    } else if (ctx.step === 'opening-add') {
      const addable = (ctx.openings || []).filter((o) => !o.hasPanel);
      const ownerTitle =
        ctx.mode === 'node'
          ? `Node ${ctx.node.id}`
          : ctx.edgeIds.length > 1
            ? `${ctx.edgeIds.length} Rails`
            : `Rail ${ctx.edgeId}`;
      const anyOverlay = addable.some((o) => o.canOverlay);
      el.innerHTML = `
        <div class="ctx-head" title="Drag to move">
          <button type="button" class="ctx-back" data-step="root">← Back</button>
          <span><span class="ctx-grip">⋮⋮</span>Add Sheet (${ownerTitle})</span>
        </div>
        <div class="ctx-row">
          <span>Mount style</span>
          <select id="ctx-mount">
            <option value="flush" ${ctx.mount === 'flush' ? 'selected' : ''}>Flush (0 mm)</option>
            <option value="slot" ${ctx.mount === 'slot' ? 'selected' : ''}>Slot (+4 mm)</option>
            <option value="overlay" ${ctx.mount === 'overlay' ? 'selected' : ''} ${anyOverlay ? '' : 'disabled'}>Overlay ${anyOverlay ? '' : '(Exterior only)'}</option>
          </select>
        </div>
        <div class="ctx-row">
          <span>Material</span>
          <select id="ctx-material" style="max-width:168px;">${materialSelectOptions(ctx.materialId || 'unassigned')}</select>
        </div>
        <div class="ctx-pair-list">
          ${addable
            .map(
              (op) => `
              <button type="button" class="ctx-btn add" data-add-opening-key="${op.key}">
                <span>${op.label}</span>
                <span class="ctx-sub">${op.clearText}</span>
              </button>`
            )
            .join('')}
        </div>
      `;
    } else if (ctx.step === 'opening-del') {
      const deletable = (ctx.openings || []).filter((o) => o.hasPanel);
      const ownerTitle =
        ctx.mode === 'node'
          ? `Node ${ctx.node.id}`
          : ctx.edgeIds.length > 1
            ? `${ctx.edgeIds.length} Rails`
            : `Rail ${ctx.edgeId}`;
      el.innerHTML = `
        <div class="ctx-head" title="Drag to move">
          <button type="button" class="ctx-back" data-step="root">← Back</button>
          <span><span class="ctx-grip">⋮⋮</span>Delete Sheet (${ownerTitle})</span>
        </div>
        <div class="ctx-pair-list">
          ${deletable
            .map(
              (op) => `
              <button type="button" class="ctx-btn del" data-del-opening-key="${op.key}">
                <span>Panel ${op.panelLabel} · ${op.planeLabel}</span>
                <span class="ctx-sub">${op.clearText}</span>
              </button>`
            )
            .join('')}
        </div>
      `;
    } else if (ctx.mode === 'rail') {
    const multi = ctx.edgeIds.length > 1;
    const title = multi
      ? `${ctx.edgeIds.length} Rails Selected`
      : `Rail ${ctx.edgeId}${ctx.axis ? ` · ${ctx.axis.toUpperCase()}` : ''}`;
    const sub = multi ? 'multi-select' : `${ctx.lengthMm} mm`;
    const addableOpenings = (ctx.openings || []).filter((o) => !o.hasPanel);
    const deletableOpenings = (ctx.openings || []).filter((o) => o.hasPanel);

    if (ctx.step === 'root') {
      el.innerHTML = `
        <div class="ctx-head" title="Drag to move">
          <span><span class="ctx-grip">⋮⋮</span>${title}</span>
          <span class="ctx-sub">${sub}</span>
        </div>
        <button type="button" class="ctx-btn add" data-step="opening-add" ${addableOpenings.length ? '' : 'disabled'}>
          <span>+ Add Sheet</span>
          <span class="ctx-sub">${addableOpenings.length} open ▸</span>
        </button>
        <button type="button" class="ctx-btn del" data-step="opening-del" ${deletableOpenings.length ? '' : 'disabled'}>
          <span>− Delete Sheet</span>
          <span class="ctx-sub">${deletableOpenings.length} active ▸</span>
        </button>
        <div class="ctx-sep"></div>
        ${!multi ? `
          <button type="button" class="ctx-btn" data-rail-full-line="1">
            <span>↔ Select Full Line</span>
            <span class="ctx-sub">collinear run</span>
          </button>
          <button type="button" class="ctx-btn" data-step="rail-cut">
            <span>✂ Cut / Trim Rail</span>
            <span class="ctx-sub">${ctx.lengthMm} mm ▸</span>
          </button>
          <div class="ctx-sep"></div>
        ` : ''}
        <button type="button" class="ctx-btn" data-ctx-copy="rails">
          <span>⎘ Copy ${multi ? `${ctx.edgeIds.length} Rails` : 'Rail'}</span>
          <span class="ctx-sub">Ctrl+C</span>
        </button>
        <button type="button" class="ctx-btn" data-ctx-paste="1" ${ctx.canPaste ? '' : 'disabled'}>
          <span>📋 Paste</span>
          <span class="ctx-sub">${ctx.pasteLabel || 'empty'}</span>
        </button>
        <div class="ctx-sep"></div>
        <button type="button" class="ctx-btn del" data-rail-delete="1">
          <span>− Delete ${multi ? `${ctx.edgeIds.length} Rails` : 'Rail'}</span>
          <span class="ctx-sub">remove</span>
        </button>
      `;
    } else {
      el.innerHTML = `
        <div class="ctx-head" title="Drag to move">
          <button type="button" class="ctx-back" data-step="root">← Back</button>
          <span><span class="ctx-grip">⋮⋮</span>Cut Rail ${ctx.edgeId}</span>
        </div>
        <div class="ctx-row">
          <span>Cut to (mm)</span>
          <input id="ctx-cut-len" class="ctx-cut-input" type="number" min="20" step="1" value="${ctx.cutLen}" />
        </div>
        <div class="ctx-cut-actions">
            <button type="button" class="ctx-btn" data-rail-trim="start">✂ Keep Start</button>
            <button type="button" class="ctx-btn" data-rail-trim="end">✂ Keep End</button>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:10px; color:#94a3b8; padding:4px 6px 2px;">
            <span><span style="color:#4ade80;">■</span> Keep</span>
            <span><span style="color:#ffffff;">■</span> Cut line</span>
            <span><span style="color:#f87171;">■</span> Remove</span>
          </div>
      `;
    }
  } else if (ctx.mode === 'canvas') {
    el.innerHTML = `
      <div class="ctx-head" title="Drag to move">
        <span><span class="ctx-grip">⋮⋮</span>3D Studio</span>
        <span class="ctx-sub">actions</span>
      </div>
      <button type="button" class="ctx-btn" data-ctx-paste="1" ${ctx.canPaste ? '' : 'disabled'}>
        <span>📋 Paste</span>
        <span class="ctx-sub">${ctx.pasteLabel || 'empty'}</span>
      </button>
      <button type="button" class="ctx-btn" data-ctx-undo="1" ${ctx.historyCount > 0 ? '' : 'disabled'}>
        <span>↶ Undo</span>
        <span class="ctx-sub">${ctx.historyCount} left</span>
      </button>
      <div class="ctx-sep"></div>
      <button type="button" class="ctx-btn" data-ctx-clear="1">
        <span>⌧ Unselect All</span>
        <span class="ctx-sub">Dbl-click</span>
      </button>
    `;
    } else if (ctx.mode === 'node') {
      const { node, edges, pairs = [], groupType = 'default', joinShape = 'corner', railPriority = null } = ctx;
      const anyOuterAllowed = pairs.some((pr) => pr.canOuterBrace);
      const connected = arePairsConnected(pairs);
      const warnHtml = connected ? '' : '<div class="ctx-warn">⚠ Unconnected rail at this node — add a joint.</div>';
      const activeCount = pairs.filter((pr) => pr.type !== 'none').length;
      const addableOpenings = (ctx.openings || []).filter((o) => !o.hasPanel);
      const deletableOpenings = (ctx.openings || []).filter((o) => o.hasPanel);
      const canSetPriority = (railPriority?.axes?.length || 0) >= 2;

      if (ctx.step === 'root') {
        el.innerHTML = `
          <div class="ctx-head" title="Drag to move">
            <span><span class="ctx-grip">⋮⋮</span>Node ${node.id} · ${joinShape}</span>
            <span class="ctx-sub">${Math.round(node.x)}, ${Math.round(node.y)}, ${Math.round(node.z)}</span>
          </div>
          ${warnHtml}
          ${canSetPriority ? `
            <div class="ctx-row" title="Choose which rail runs continuous through this node">
              <span>Through Rail</span>
              <select id="ctx-node-priority">${priorityOptions(railPriority)}</select>
            </div>
          ` : ''}
          ${pairs.length > 0 ? `
            <div class="ctx-row">
              <span>All Connections</span>
              <select id="ctx-joint-all">${groupOptions(groupType, anyOuterAllowed)}</select>
            </div>
            <button type="button" class="ctx-btn" data-step="node-pairs">
              <span>⚙ Individual Connections</span>
              <span class="ctx-sub">${activeCount}/${pairs.length} active ▸</span>
            </button>
            <div class="ctx-sep"></div>
          ` : ''}
          <button type="button" class="ctx-btn add" data-step="opening-add" ${addableOpenings.length ? '' : 'disabled'}>
            <span>+ Add Sheet</span>
            <span class="ctx-sub">${addableOpenings.length} open ▸</span>
          </button>
          <button type="button" class="ctx-btn del" data-step="opening-del" ${deletableOpenings.length ? '' : 'disabled'}>
            <span>− Delete Sheet</span>
            <span class="ctx-sub">${deletableOpenings.length} active ▸</span>
          </button>
          <div class="ctx-sep"></div>
          <button type="button" class="ctx-btn add" data-start-add-rail="1">
            <span>+ Add Aluminum Rail</span>
            <span class="ctx-sub">X / Y / Z</span>
          </button>
          <button type="button" class="ctx-btn add" data-start-add-cell="1">
            <span>+ Add Cell (X-Y → Z)</span>
            <span class="ctx-sub">2 clicks</span>
          </button>
          <button type="button" class="ctx-btn del" data-step="del-rail" ${edges.length ? '' : 'disabled'}>
            <span>− Delete Rail</span>
            <span class="ctx-sub">${edges.length} rails ▸</span>
          </button>
          ${restorableCount > 0 ? `
            <button type="button" class="ctx-btn add" data-step="restore-rail">
              <span>+ Add Rail Back</span>
              <span class="ctx-sub">${restorableCount} removed ▸</span>
            </button>` : ''}
        `;
      } else if (ctx.step === 'node-pairs') {
        el.innerHTML = `
          <div class="ctx-head" title="Drag to move">
            <button type="button" class="ctx-back" data-step="root">← Back</button>
            <span><span class="ctx-grip">⋮⋮</span>Connections (${node.id})</span>
          </div>
          ${warnHtml}
          <div class="ctx-row">
            <span>Set All (Group)</span>
            <select id="ctx-joint-all">${groupOptions(groupType, anyOuterAllowed)}</select>
          </div>
          <div class="ctx-sep"></div>
          <div class="ctx-pair-list">
            ${pairs
              .map(
                (pr, idx) => `
                <div class="ctx-row hoverable" data-pair-idx="${idx}">
                  <span style="font-family: ui-monospace, Consolas, monospace;">${pr.label}</span>
                  <select data-pair-key="${pr.key}">${pairOptions(pr.type, pr.canOuterBrace)}</select>
                </div>`
              )
              .join('')}
          </div>
        `;
      } else {
        el.innerHTML = `
          <div class="ctx-head" title="Drag to move">
            <button type="button" class="ctx-back" data-step="root">← Back</button>
            <span><span class="ctx-grip">⋮⋮</span>Delete Rail (${node.id})</span>
          </div>
          ${edges
            .map(
              (ed, idx) => `
              <button type="button" class="ctx-btn del" data-del-rail-idx="${idx}">
                <span>${ed.axis.toUpperCase()} · ${ed.cutLength} mm</span>
                <span class="ctx-sub">${ed.dir}</span>
              </button>`
            )
            .join('')}
        `;
      }
    } else {
      const faceJoints = ctx.faceJoints || [];
      const mergeNeighbors = ctx.mergeNeighbors || [];

      if (ctx.step === 'root') {
        el.innerHTML = `
          <div class="ctx-head" title="Drag to move">
            <span><span class="ctx-grip">⋮⋮</span>Cell ${ctx.cellLabel}</span>
            <span class="ctx-sub">volume</span>
          </div>
          <button type="button" class="ctx-btn" data-step="merge-cell" ${mergeNeighbors.length ? '' : 'disabled'}>
            <span>⊕ Merge Cell</span>
            <span class="ctx-sub">${mergeNeighbors.length ? `${mergeNeighbors.length} match ▸` : 'no full neighbor'}</span>
          </button>
          <button type="button" class="ctx-btn" data-step="face-joints">
            <span>⚙ Face Connections</span>
            <span class="ctx-sub">${faceJoints.length} faces ▸</span>
          </button>
          ${restorableCount > 0 ? `
            <button type="button" class="ctx-btn add" data-step="restore-rail">
              <span>+ Add Rail Back</span>
              <span class="ctx-sub">${restorableCount} removed ▸</span>
            </button>` : ''}
            <div class="ctx-sep"></div>
        <button type="button" class="ctx-btn" data-ctx-copy="object">
          <span>⎘ Copy Frame</span>
          <span class="ctx-sub">Ctrl+C</span>
        </button>
        <button type="button" class="ctx-btn" data-ctx-paste="1" ${ctx.canPaste ? '' : 'disabled'}>
          <span>📋 Paste</span>
          <span class="ctx-sub">${ctx.pasteLabel || 'empty'}</span>
        </button>
        <button type="button" class="ctx-btn" data-ctx-undo="1" ${ctx.historyCount > 0 ? '' : 'disabled'}>
          <span>↶ Undo</span>
          <span class="ctx-sub">${ctx.historyCount} left</span>
        </button>
        `;
      } else if (ctx.step === 'merge-cell') {
        el.innerHTML = `
          <div class="ctx-head" title="Drag to move">
            <button type="button" class="ctx-back" data-step="root">← Back</button>
            <span><span class="ctx-grip">⋮⋮</span>Merge Cell ${ctx.cellLabel}</span>
          </div>
          ${mergeNeighbors
            .map(
              (nb) => `
              <button type="button" class="ctx-btn add" data-merge-target="${nb.cellId}">
                <span>Merge with Cell ${nb.label}</span>
                <span class="ctx-sub">${nb.direction}</span>
              </button>`
            )
            .join('')}
        `;
      } else if (ctx.step === 'face-joints') {
        el.innerHTML = `
          <div class="ctx-head" title="Drag to move">
            <button type="button" class="ctx-back" data-step="root">← Back</button>
            <span><span class="ctx-grip">⋮⋮</span>Face Connections (Cell ${ctx.cellLabel})</span>
          </div>
          ${faceJoints
            .map(
              (fj) => `
              <button type="button" class="ctx-btn" data-face-joint-key="${fj.key}" ${fj.totalCorners ? '' : 'disabled'}>
                <span>${fj.label}</span>
                <span class="ctx-sub">${fj.statusText} ▸</span>
              </button>`
            )
            .join('')}
        `;
      } else {
        const fj = faceJoints.find((item) => item.key === ctx.activeFaceKey);
        const methods = [
          { value: 'default', label: 'Default (Minimal Inner)', sub: 'bottom first' },
          { value: 'default_insertion', label: 'Default (Minimal Insertion)', sub: 'hidden minimal' },
          { value: 'inner_brace', label: 'Inner Brace (All)', sub: `${fj?.totalCorners || 0} corners` },
          { value: 'insertion', label: 'Insertion (All)', sub: 'hidden all' },
          ...(fj?.canOuterBrace
            ? [{ value: 'outer_brace', label: 'Outer Brace', sub: 'L / T / Cross' }]
            : []),
          { value: 'none', label: 'None (No Joint)', sub: 'clear face' },
        ];

        el.innerHTML = `
          <div class="ctx-head" title="Drag to move">
            <button type="button" class="ctx-back" data-step="face-joints">← Faces</button>
            <span><span class="ctx-grip">⋮⋮</span>Cell ${ctx.cellLabel} · ${fj?.label || ''}</span>
          </div>
          ${methods
            .map(
              (m) => `
              <button type="button" class="ctx-btn ${fj?.groupType === m.value ? 'active' : ''}" data-apply-face-joint="${m.value}">
                <span>${fj?.groupType === m.value ? '✓ ' : ''}${m.label}</span>
                <span class="ctx-sub">${m.sub}</span>
              </button>`
            )
            .join('')}
        `;
      }
    }

    el.hidden = false;
    positionMenu();
  }

  function close() {
    if (!ctx) return;
    ctx = null;
    drag = null;
    el.classList.remove('dragging');
    el.hidden = true;
    onHoverFace?.(null);
    onHoverOpening?.(null);
    onHoverCell?.(null);
    onHoverRail?.(null);
    onHoverPair?.(null);
    onPreviewRailCut?.(null);
    onClose?.();
  }

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !ctx) return;
    if (!e.target.closest('.ctx-head')) return;
    if (e.target.closest('button, select, input')) return;

    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    drag = { offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top };
    el.classList.add('dragging');
  });

  window.addEventListener('pointermove', (e) => {
    if (!drag || !ctx) return;
    const pad = 10;
    const rect = el.getBoundingClientRect();
    const maxL = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxT = Math.max(pad, window.innerHeight - rect.height - pad);
    ctx.x = Math.max(pad, Math.min(maxL, e.clientX - drag.offsetX));
    ctx.y = Math.max(pad, Math.min(maxT, e.clientY - drag.offsetY));
    el.style.left = `${ctx.x}px`;
    el.style.top = `${ctx.y}px`;
  });

  window.addEventListener('pointerup', () => {
    if (!drag) return;
    drag = null;
    el.classList.remove('dragging');
  });

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!ctx) return;
    const copyBtn = e.target.closest('[data-ctx-copy]');
    if (copyBtn) {
      const mode = copyBtn.dataset.ctxCopy;
      close();
      onCopy?.(mode);
      return;
    }

    if (e.target.closest('[data-ctx-paste]')) {
      close();
      onPaste?.();
      return;
    }

    if (e.target.closest('[data-ctx-undo]')) {
      close();
      onUndo?.();
      return;
    }

    if (e.target.closest('[data-ctx-clear]')) {
      close();
      onClearSelection?.();
      return;
    }

    if (e.target.closest('[data-rail-full-line]')) {
      const edgeId = ctx.edgeId;
      close();
      onSelectFullRailLine?.(edgeId);
      return;
    }

    if (e.target.closest('[data-rail-delete]')) {
      const ids = [...ctx.edgeIds];
      close();
      onDeleteSelectedRails?.(ids);
      return;
    }

    const trimBtn = e.target.closest('[data-rail-trim]');
    if (trimBtn) {
      const inp = el.querySelector('#ctx-cut-len');
      const targetLen = Number(inp ? inp.value : ctx.cutLen);
      const keepSide = trimBtn.dataset.railTrim;
      const edgeId = ctx.edgeId;
      if (Number.isFinite(targetLen) && targetLen > 0) {
        close();
        onTrimRail?.(edgeId, targetLen, keepSide);
      }
      return;
    }
    const stepBtn = e.target.closest('[data-step]');
    if (stepBtn) {
      ctx.step = stepBtn.dataset.step;
      if (ctx.step !== 'face-joints-detail') ctx.activeFaceKey = null;
      onHoverFace?.(null);
      onHoverOpening?.(null);
      onHoverCell?.(null);
      onHoverRail?.(null);
      onHoverPair?.(null);
      if (ctx.mode === 'rail' && ctx.step === 'rail-cut') {
        ctx.cutSide = ctx.cutSide || 'start';
        const val = Number(ctx.cutLen);
        if (Number.isFinite(val) && val > 0) {
          onPreviewRailCut?.(ctx.edgeId, val, ctx.cutSide);
        }
      } else {
        onPreviewRailCut?.(null);
      }
      render();
      return;
    }

    const mergeBtn = e.target.closest('[data-merge-target]');
    if (mergeBtn) {
      const { cellId } = ctx;
      const targetId = mergeBtn.dataset.mergeTarget;
      close();
      onMergeCell?.(cellId, targetId);
      return;
    }

    const faceJointBtn = e.target.closest('[data-face-joint-key]');
    if (faceJointBtn) {
      ctx.activeFaceKey = faceJointBtn.dataset.faceJointKey;
      ctx.step = 'face-joints-detail';
      onHoverFace?.({ cellId: ctx.cellId, faceKey: ctx.activeFaceKey, mode: 'add' });
      render();
      return;
    }

    const applyFaceJointBtn = e.target.closest('[data-apply-face-joint]');
    if (applyFaceJointBtn && ctx.activeFaceKey) {
      const method = applyFaceJointBtn.dataset.applyFaceJoint;
      const updated = onSetFaceJointType?.(ctx.cellId, ctx.activeFaceKey, method);
      if (Array.isArray(updated)) ctx.faceJoints = updated;
      render();
      return;
    }

    if (e.target.closest('[data-start-add-rail]')) {
      const node = ctx.node;
      close();
      onStartAddRail?.(node);
      return;
    }

    if (e.target.closest('[data-start-add-cell]')) {
      const node = ctx.node;
      close();
      onStartAddCell?.(node);
      return;
    }

    const railBtn = e.target.closest('[data-del-rail-idx]');
    if (railBtn) {
      const railSpec = ctx.edges[Number(railBtn.dataset.delRailIdx)];
      close();
      if (railSpec) onDeleteRail?.(railSpec);
      return;
    }

    const resBtn = e.target.closest('[data-restore-idx]');
    if (resBtn) {
      const dr = ctx.restorableRails[Number(resBtn.dataset.restoreIdx)];
      close();
      if (dr) onRestoreRail?.(dr.id);
      return;
    }

    const addOpenBtn = e.target.closest('[data-add-opening-key]');
    if (addOpenBtn) {
      const op = (ctx.openings || []).find((o) => o.key === addOpenBtn.dataset.addOpeningKey);
      const mount = ctx.mount || 'flush';
      const materialId = ctx.materialId || 'unassigned';
      close();
      if (op) onAddOpening?.(op, mount, materialId);
      return;
    }

    const delOpenBtn = e.target.closest('[data-del-opening-key]');
    if (delOpenBtn) {
      const op = (ctx.openings || []).find((o) => o.key === delOpenBtn.dataset.delOpeningKey);
      close();
      if (op) onDeleteOpening?.(op);
    }
  });


  el.addEventListener('input', (e) => {
    if (ctx && e.target.id === 'ctx-cut-len') {
      ctx.cutLen = e.target.value;
      const val = Number(ctx.cutLen);
      if (Number.isFinite(val) && val > 0) {
        onPreviewRailCut?.(ctx.edgeId, val, ctx.cutSide || 'start');
      } else {
        onPreviewRailCut?.(null);
      }
    }
  });

  el.addEventListener('change', (e) => {
    if (!ctx) return;
    if (e.target.id === 'ctx-mount') {
      ctx.mount = e.target.value;
    } else if (e.target.id === 'ctx-material') {
      ctx.materialId = e.target.value;
    } else if (e.target.id === 'ctx-node-priority') {
      const val = e.target.value;
      const refreshed = onSetNodeRailPriority?.(ctx.node.id, val);
      if (refreshed?.node) {
        ctx.node = refreshed.node;
        ctx.edges = refreshed.edges;
        ctx.pairs = refreshed.pairs.map((p) => ({ ...p }));
        ctx.groupType = refreshed.groupType;
        ctx.joinShape = refreshed.joinShape;
        ctx.openings = refreshed.openings;
        ctx.railPriority = refreshed.railPriority;
      }
      render();
    } else if (e.target.id === 'ctx-joint-all') {
      const val = e.target.value;
      if (val === 'mixed') return;
      const refreshed = onSetJointType?.(ctx.node.id, val);
      if (refreshed?.pairs) {
        ctx.pairs = refreshed.pairs.map((p) => ({ ...p }));
        ctx.groupType = refreshed.groupType;
      }
      render();
    } else if (e.target.dataset.pairKey) {
      const key = e.target.dataset.pairKey;
      const val = e.target.value;
      const refreshed = onSetPairJointType?.(ctx.node.id, key, val);
      if (refreshed?.pairs) {
        ctx.pairs = refreshed.pairs.map((p) => ({ ...p }));
        ctx.groupType = refreshed.groupType;
      }
      render();
    }
  });

  el.addEventListener('pointerover', (e) => {
    if (!ctx) return;
    const trimBtn = e.target.closest('[data-rail-trim]');
    if (trimBtn && ctx.mode === 'rail') {
      ctx.cutSide = trimBtn.dataset.railTrim;
      const val = Number(ctx.cutLen);
      if (Number.isFinite(val) && val > 0) {
        onPreviewRailCut?.(ctx.edgeId, val, ctx.cutSide);
      }
      return;
    }
    const mergeBtn = e.target.closest('[data-merge-target]');
    if (mergeBtn) {
      onHoverCell?.(mergeBtn.dataset.mergeTarget);
      return;
    }
    const pairRow = e.target.closest('[data-pair-idx]');
    if (pairRow) {
      const pr = ctx.pairs?.[Number(pairRow.dataset.pairIdx)];
      if (pr) onHoverPair?.({ node: ctx.node, d1: pr.d1, d2: pr.d2 });
      return;
    }
    const fjBtn = e.target.closest('[data-face-joint-key]');
    if (fjBtn) {
      onHoverFace?.({ cellId: ctx.cellId, faceKey: fjBtn.dataset.faceJointKey, mode: 'add' });
      return;
    }
    const railBtn = e.target.closest('[data-del-rail-idx]');
    if (railBtn) {
      onHoverRail?.(ctx.edges[Number(railBtn.dataset.delRailIdx)], 'delete');
      return;
    }
    const resBtn = e.target.closest('[data-restore-idx]');
    if (resBtn) {
      onHoverRail?.(ctx.restorableRails[Number(resBtn.dataset.restoreIdx)], 'add');
      return;
    }
    const addOpenBtn = e.target.closest('[data-add-opening-key]');
    if (addOpenBtn) {
      const op = (ctx.openings || []).find((o) => o.key === addOpenBtn.dataset.addOpeningKey);
      if (op) onHoverOpening?.(op, 'add');
      return;
    }
    const delOpenBtn = e.target.closest('[data-del-opening-key]');
    if (delOpenBtn) {
      const op = (ctx.openings || []).find((o) => o.key === delOpenBtn.dataset.delOpeningKey);
      if (op) onHoverOpening?.(op, 'delete');
      return;
    }
    if (ctx.step !== 'face-joints-detail') onHoverFace?.(null);
    onHoverOpening?.(null);
    onHoverCell?.(null);
    onHoverRail?.(null);
    onHoverPair?.(null);
  });

  el.addEventListener('pointerleave', () => {
    if (ctx?.step !== 'face-joints-detail') onHoverFace?.(null);
    onHoverOpening?.(null);
    onHoverCell?.(null);
    onHoverRail?.(null);
    onHoverPair?.(null);
  });
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('pointerdown', (e) => {
    if (ctx && !el.contains(e.target)) close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  return {
    open({
      cellId,
      cellLabel,
      faces,
      faceJoints = [],
      mergeNeighbors = [],
      restorableRails = [],
      x,
      y,
      defaultMount = 'flush',
      canPaste = false,   // <-- added
      pasteLabel = '',    // <-- added
      historyCount = 0,   // <-- added
    }) {
      ctx = {
        mode: 'cell',
        cellId,
        cellLabel,
        faces,
        faceJoints,
        mergeNeighbors,
        activeFaceKey: null,
        restorableRails,
        x,
        y,
        step: 'root',
        mount: defaultMount === 'none' ? 'flush' : defaultMount,
        canPaste,         // <-- added
        pasteLabel,       // <-- added
        historyCount,     // <-- added
      };
      render();
    },
    openNode({ node, edges, pairs = [], groupType = 'default', joinShape = 'corner', railPriority = null, restorableRails = [], openings = [], defaultMount = 'flush', defaultMaterialId = 'unassigned', x, y }) {
      ctx = {
        mode: 'node',
        node,
        edges,
        pairs: pairs.map((p) => ({ ...p })),
        groupType,
        joinShape,
        railPriority,
        restorableRails,
        openings,
        mount: defaultMount === 'none' ? 'flush' : defaultMount,
        materialId: defaultMaterialId || 'unassigned',
        x,
        y,
        step: 'root',
      };
      render();
    },
    openRail({ edgeId, edgeIds, axis, lengthMm, openings = [], defaultMount = 'flush', defaultMaterialId = 'unassigned', canPaste = false, pasteLabel = '', x, y }) {
      ctx = {
        mode: 'rail',
        edgeId,
        edgeIds: edgeIds?.length ? [...edgeIds] : [edgeId],
        axis: axis || '',
        lengthMm: Math.round(lengthMm || 0),
        cutLen: Math.round(lengthMm || 0),
        openings,
        mount: defaultMount === 'none' ? 'flush' : defaultMount,
        materialId: defaultMaterialId || 'unassigned',
        canPaste,
        pasteLabel,
        x,
        y,
        step: 'root',
      };
      render();
    },
    openCanvas({ canPaste = false, pasteLabel = '', historyCount = 0, x, y }) {
      ctx = {
        mode: 'canvas',
        canPaste,
        pasteLabel,
        historyCount,
        x,
        y,
        step: 'root',
      };
      render();
    },
    close,
  };
}