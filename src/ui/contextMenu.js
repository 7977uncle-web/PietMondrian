// src/ui/contextMenu.js
import { PANEL_MATERIALS } from '../core/panels.js';
import { DEFAULT_ENABLED_JOINTS, normalizeEnabledJointTypes } from '../core/jointRegistry.js';
import { ICONS, domainDot } from './icons.js';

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

function pairOptions(selected, allowOuter, enabledJointTypes) {
  const en = normalizeEnabledJointTypes(enabledJointTypes);
  const opts = [`<option value="none" ${selected === 'none' ? 'selected' : ''}>None (No Joint)</option>`];
  if (en.inner_brace || selected === 'inner_brace') {
    opts.push(`<option value="inner_brace" ${selected === 'inner_brace' ? 'selected' : ''}>Inner Gusset (No Plate)</option>`);
  }
  if (en.inner_brace_flush || selected === 'inner_brace_flush') {
    opts.push(`<option value="inner_brace_flush" ${selected === 'inner_brace_flush' ? 'selected' : ''}>Inner Brace · Flush (C-14)</option>`);
  }
  if (en.inner_brace_overlay || selected === 'inner_brace_overlay') {
    opts.push(`<option value="inner_brace_overlay" ${selected === 'inner_brace_overlay' ? 'selected' : ''}>Inner Brace · Overlay (C-20)</option>`);
  }
  if (en.insertion || selected === 'insertion') {
    opts.push(`<option value="insertion" ${selected === 'insertion' ? 'selected' : ''}>Insertion (No Hole)</option>`);
  }
  if (en.insertion_holed || selected === 'insertion_holed') {
    opts.push(`<option value="insertion_holed" ${selected === 'insertion_holed' ? 'selected' : ''}>Insertion w/ Hole</option>`);
  }
  if (en.outer_slot_insertion || selected === 'outer_slot_insertion') {
    opts.push(`<option value="outer_slot_insertion" ${selected === 'outer_slot_insertion' ? 'selected' : ''}>Outer-Slot Pull Connector</option>`);
  }
  if (allowOuter && (en.outer_brace || selected === 'outer_brace')) {
    opts.push(`<option value="outer_brace" ${selected === 'outer_brace' ? 'selected' : ''}>Outer Brace</option>`);
  }
  return opts.join('');
}

function groupOptions(
  selected,
  allowOuter,
  {
    enabledJointTypes = DEFAULT_ENABLED_JOINTS,
    canCornerInsertion = false,
    canLBlock = false,
    canCornerBlock = false,
  } = {}
) {
  const en = normalizeEnabledJointTypes(enabledJointTypes);
  const mixedOpt =
    selected === 'mixed'
      ? '<option value="mixed" selected disabled>Mixed (set all…)</option>'
      : '';
  const opts = [mixedOpt, `<option value="default" ${selected === 'default' ? 'selected' : ''}>Default (Minimal)</option>`];

  if (en.insertion || en.insertion_holed) {
    opts.push(`<option value="default_insertion" ${selected === 'default_insertion' ? 'selected' : ''}>Default (Minimal Insertion)</option>`);
  }
  if (en.inner_brace || selected === 'inner_brace') {
    opts.push(`<option value="inner_brace" ${selected === 'inner_brace' ? 'selected' : ''}>Inner Gusset · No Plate (All)</option>`);
  }
  if (en.inner_brace_flush || selected === 'inner_brace_flush') {
    opts.push(`<option value="inner_brace_flush" ${selected === 'inner_brace_flush' ? 'selected' : ''}>Inner Brace · Flush C-14 (All)</option>`);
  }
  if (en.inner_brace_overlay || selected === 'inner_brace_overlay') {
    opts.push(`<option value="inner_brace_overlay" ${selected === 'inner_brace_overlay' ? 'selected' : ''}>Inner Brace · Overlay C-20 (All)</option>`);
  }
  if (en.insertion || selected === 'insertion') {
    opts.push(`<option value="insertion" ${selected === 'insertion' ? 'selected' : ''}>Insertion · No Hole (All)</option>`);
  }
  if (en.insertion_holed || selected === 'insertion_holed') {
    opts.push(`<option value="insertion_holed" ${selected === 'insertion_holed' ? 'selected' : ''}>Insertion w/ Hole (All)</option>`);
  }
  if (en.outer_slot_insertion || selected === 'outer_slot_insertion') {
    opts.push(`<option value="outer_slot_insertion" ${selected === 'outer_slot_insertion' ? 'selected' : ''}>Outer-Slot Pull Connector (All)</option>`);
  }
  if ((canCornerInsertion && en.corner_insertion) || selected === 'corner_insertion') {
    opts.push(`<option value="corner_insertion" ${selected === 'corner_insertion' ? 'selected' : ''}>3-Way Corner Insertion (Hidden)</option>`);
  }
  if (allowOuter && (en.outer_brace || selected === 'outer_brace')) {
    opts.push(`<option value="outer_brace" ${selected === 'outer_brace' ? 'selected' : ''}>Outer Brace (Valid)</option>`);
  }
  if ((canLBlock && en.l_block) || selected === 'l_block') {
    opts.push(`<option value="l_block" ${selected === 'l_block' ? 'selected' : ''}>2-Way L-Block Cube (Tap Req.)</option>`);
  }
  if ((canCornerBlock && en.corner_block) || selected === 'corner_block') {
    opts.push(`<option value="corner_block" ${selected === 'corner_block' ? 'selected' : ''}>3-Way Corner Block Cube (Tap Req.)</option>`);
  }
  opts.push(`<option value="none" ${selected === 'none' ? 'selected' : ''}>None (No Joint)</option>`);
  return opts.join('');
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
  onSplitCell,
  onPreviewSplitCell,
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
  onSetRailsCapOthers,
  onTrimRail,
  onPreviewRailCut,
  onDeleteSelectedRails,
  onCopy,
  onPaste,
  onUndo,
  onClearSelection,
  onSetPanelMaterial,
  onSetPanelMount,
  onSetPanelFlushMethod,
  onMergeOverlay,
  onDeletePanel,
  onClose,
}) {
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
        <button type="button" class="ctx-back" data-step="root">${ICONS.back} Back</button>
        <span><span class="ctx-grip">${ICONS.grip}</span>${title}</span>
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
    el.classList.toggle('panel-mode', ctx.mode === 'panel');
    const restorableCount = ctx.restorableRails?.length || 0;

    if (ctx.mode === 'panel') {
      const p = ctx.panel;
      const cut = ctx.cut;
      const mount = p.mount || 'flush';
      const flushMethod = ctx.flushMethod || 'insertion_holed';
      el.innerHTML = `
        <div class="ctx-head" title="Drag to move">
          <span>${domainDot('panel')}Panel ${p.label || p.id}</span>
          <span class="ctx-sub">${cut.cutU}×${cut.cutV}×${cut.thickness}</span>
        </div>
        <div class="ctx-row">
          <span>Material</span>
          <select id="ctx-panel-mat" style="max-width:168px;">${materialSelectOptions(cut.materialId || 'unassigned')}</select>
        </div>
        <div class="ctx-row">
          <span>Mount</span>
          <select id="ctx-panel-mount" style="max-width:168px;">
            <option value="slot" ${mount === 'slot' ? 'selected' : ''} ${ctx.slotDisabled ? 'disabled' : ''}>
              Slot ${ctx.slotDisabled ? `(${ctx.slotReason})` : ''}
            </option>
            <option value="flush" ${mount === 'flush' ? 'selected' : ''}>Flush (Inside)</option>
            <option value="overlay" ${mount === 'overlay' ? 'selected' : ''} ${!ctx.overlayAllowed ? 'disabled' : ''}>
              Overlay ${ctx.overlayAllowed ? '(Exterior)' : '(Exterior only)'}
            </option>
          </select>
        </div>
        ${
          mount === 'flush'
            ? `
          <div class="ctx-row">
            <span>Flush</span>
            <select id="ctx-panel-flush" style="max-width:168px;">
              <option value="insertion_holed" ${flushMethod === 'insertion_holed' ? 'selected' : ''}>Insertion w/ Hole</option>
              <option value="arm_screwed" ${flushMethod === 'arm_screwed' ? 'selected' : ''}>Arms (Screw Hole)</option>
              <option value="arm_screwless" ${flushMethod === 'arm_screwless' ? 'selected' : ''}>Arms (Screwless)</option>
            </select>
          </div>`
            : ''
        }
        ${
          ctx.mergeables?.length > 0
            ? `
          <div class="ctx-sep"></div>
          ${ctx.mergeables
            .map(
              (m) => `
              <button type="button" class="ctx-btn add" data-ctx-panel-merge="${m.panelId}">
                <span>${ICONS.merge} Merge Overlay w/ Panel ${m.label}</span>
                <span class="ctx-sub">combine</span>
              </button>`
            )
            .join('')}`
            : ''
        }
        <div class="ctx-sep"></div>
        <button type="button" class="ctx-btn del" data-ctx-panel-del="1">
          <span>${ICONS.trash} Hide / Delete Sheet</span>
          <span class="ctx-sub">remove</span>
        </button>
        <button type="button" class="ctx-btn" data-ctx-undo="1" ${ctx.historyCount > 0 ? '' : 'disabled'}>
          <span>${ICONS.undo} Undo</span>
          <span class="ctx-sub">${ctx.historyCount} left</span>
        </button>
      `;
    } else if (ctx.step === 'restore-rail') {
      el.innerHTML = renderRestoreList('Add Rail Back');
    } else if (ctx.step === 'opening-add') {
      const addable = (ctx.openings || []).filter((o) => !o.hasPanel);
      const ownerTitle =
        ctx.mode === 'node'
          ? `Node ${ctx.node.id}`
          : ctx.mode === 'cell'
            ? `Cell ${ctx.cellLabel}`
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
        ${
          (ctx.mount || 'flush') === 'flush'
            ? `
        <div class="ctx-row">
          <span>Flush method</span>
          <select id="ctx-flush-method">
            <option value="insertion_holed" ${(ctx.flushMethod || 'insertion_holed') === 'insertion_holed' ? 'selected' : ''}>Insertion w/ Hole</option>
            <option value="arm_screwed" ${ctx.flushMethod === 'arm_screwed' ? 'selected' : ''}>Arms (Screw Hole)</option>
            <option value="arm_screwless" ${ctx.flushMethod === 'arm_screwless' ? 'selected' : ''}>Arms (Screwless)</option>
          </select>
        </div>`
            : ''
        }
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
          : ctx.mode === 'cell'
            ? `Cell ${ctx.cellLabel}`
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
          <span>${domainDot('rail')}${title}</span>
          <span class="ctx-sub">${sub}</span>
        </div>
        <button type="button" class="ctx-btn add" data-step="opening-add" ${addableOpenings.length ? '' : 'disabled'}>
          <span>${ICONS.plus} Add Sheet</span>
          <span class="ctx-sub">${addableOpenings.length} open</span>
        </button>
        <button type="button" class="ctx-btn del" data-step="opening-del" ${deletableOpenings.length ? '' : 'disabled'}>
          <span>${ICONS.minus} Delete Sheet</span>
          <span class="ctx-sub">${deletableOpenings.length} active</span>
        </button>
        <div class="ctx-sep"></div>
        ${!multi ? `
          <button type="button" class="ctx-btn" data-rail-full-line="1">
            <span>${ICONS.fullLine} Select Full Line</span>
            <span class="ctx-sub">collinear run</span>
          </button>
        ` : ''}
        ${
          ctx.capStatus?.canCap
            ? `
          <button type="button" class="ctx-btn" data-rail-cap="cap" ${ctx.capStatus.allCapping ? 'disabled' : ''}>
            <span>${ctx.capStatus.allCapping ? ICONS.check : ICONS.cap} ${multi ? 'These Rails Cap Others' : 'This Rail Caps Others'}</span>
            <span class="ctx-sub">${
              ctx.capStatus.allCapping
                ? `all ${ctx.capStatus.totalJointNodes} joints`
                : `${ctx.capStatus.cappingCount}/${ctx.capStatus.totalJointNodes} joints`
            }</span>
          </button>
          ${
            ctx.capStatus.overrideCount > 0
              ? `
          <button type="button" class="ctx-btn" data-rail-cap="reset">
            <span>${ICONS.reset} Reset Cap Priority</span>
            <span class="ctx-sub">use global XYZ</span>
          </button>`
              : ''
          }`
            : ''
        }
        ${!multi ? `
          <button type="button" class="ctx-btn" data-step="rail-cut">
            <span>${ICONS.cut} Cut / Trim Rail</span>
            <span class="ctx-sub">${ctx.lengthMm} mm</span>
          </button>
        ` : ''}
        <div class="ctx-sep"></div>
        <button type="button" class="ctx-btn" data-ctx-copy="rails">
          <span>${ICONS.copy} Copy ${multi ? `${ctx.edgeIds.length} Rails` : 'Rail'}</span>
          <span class="ctx-sub">Ctrl+C</span>
        </button>
        <button type="button" class="ctx-btn" data-ctx-paste="1" ${ctx.canPaste ? '' : 'disabled'}>
          <span>${ICONS.paste} Paste</span>
          <span class="ctx-sub">${ctx.pasteLabel || 'empty'}</span>
        </button>
        <div class="ctx-sep"></div>
        <button type="button" class="ctx-btn del" data-rail-delete="1">
          <span>${ICONS.trash} Delete ${multi ? `${ctx.edgeIds.length} Rails` : 'Rail'}</span>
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
            <button type="button" class="ctx-btn" data-rail-trim="start">Keep Start</button>
            <button type="button" class="ctx-btn" data-rail-trim="end">Keep End</button>
          </div>
          <div class="ctx-cut-legend">
            <span><span style="color:var(--green);">■</span> Keep</span>
            <span><span style="color:var(--ink);">■</span> Cut line</span>
            <span><span style="color:var(--red);">■</span> Remove</span>
          </div>
      `;
    }
  } else if (ctx.mode === 'canvas') {
    el.innerHTML = `
      <div class="ctx-head" title="Drag to move">
        <span>${domainDot('accent')}3D Studio</span>
        <span class="ctx-sub">actions</span>
      </div>
      <button type="button" class="ctx-btn" data-ctx-paste="1" ${ctx.canPaste ? '' : 'disabled'}>
        <span>${ICONS.paste} Paste</span>
        <span class="ctx-sub">${ctx.pasteLabel || 'empty'}</span>
      </button>
      <button type="button" class="ctx-btn" data-ctx-undo="1" ${ctx.historyCount > 0 ? '' : 'disabled'}>
        <span>${ICONS.undo} Undo</span>
        <span class="ctx-sub">${ctx.historyCount} left</span>
      </button>
      <div class="ctx-sep"></div>
      <button type="button" class="ctx-btn" data-ctx-clear="1">
        <span>${ICONS.close} Unselect All</span>
        <span class="ctx-sub">Dbl-click</span>
      </button>
    `;
    } else if (ctx.mode === 'node') {
      const {
        node,
        edges,
        pairs = [],
        groupType = 'default',
        joinShape = 'corner',
        railPriority = null,
        enabledJointTypes = DEFAULT_ENABLED_JOINTS,
        canCornerInsertion = false,
        canLBlock = false,
        canCornerBlock = false,
      } = ctx;
      const anyOuterAllowed = pairs.some((pr) => pr.canOuterBrace);
      const groupOptCtx = { enabledJointTypes, canCornerInsertion, canLBlock, canCornerBlock };
      const connected = arePairsConnected(pairs);
      const warnHtml = connected ? '' : '<div class="ctx-warn">⚠ Unconnected rail at this node — add a joint.</div>';
      const activeCount = pairs.filter((pr) => pr.type !== 'none').length;
      const addableOpenings = (ctx.openings || []).filter((o) => !o.hasPanel);
      const deletableOpenings = (ctx.openings || []).filter((o) => o.hasPanel);
      const canSetPriority = (railPriority?.axes?.length || 0) >= 2;

      if (ctx.step === 'root') {
        el.innerHTML = `
          <div class="ctx-head" title="Drag to move">
            <span>${domainDot('node')}Node ${node.id} · ${joinShape}</span>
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
              <select id="ctx-joint-all">${groupOptions(groupType, anyOuterAllowed, groupOptCtx)}</select>
            </div>
            <button type="button" class="ctx-btn" data-step="node-pairs">
              <span>${ICONS.joints} Individual Connections</span>
              <span class="ctx-sub">${activeCount}/${pairs.length} active</span>
            </button>
            <div class="ctx-sep"></div>
          ` : ''}
          <button type="button" class="ctx-btn add" data-step="opening-add" ${addableOpenings.length ? '' : 'disabled'}>
            <span>${ICONS.plus} Add Sheet</span>
            <span class="ctx-sub">${addableOpenings.length} open</span>
          </button>
          <button type="button" class="ctx-btn del" data-step="opening-del" ${deletableOpenings.length ? '' : 'disabled'}>
            <span>${ICONS.minus} Delete Sheet</span>
            <span class="ctx-sub">${deletableOpenings.length} active</span>
          </button>
          <div class="ctx-sep"></div>
          <button type="button" class="ctx-btn add" data-start-add-rail="1">
            <span>${ICONS.plus} Add Aluminum Rail</span>
            <span class="ctx-sub">X / Y / Z</span>
          </button>
          <button type="button" class="ctx-btn add" data-start-add-cell="1">
            <span>${ICONS.plus} Add Cell (X-Y → Z)</span>
            <span class="ctx-sub">2 clicks</span>
          </button>
          <button type="button" class="ctx-btn del" data-step="del-rail" ${edges.length ? '' : 'disabled'}>
            <span>${ICONS.trash} Delete Rail</span>
            <span class="ctx-sub">${edges.length} rails</span>
          </button>
          ${restorableCount > 0 ? `
            <button type="button" class="ctx-btn add" data-step="restore-rail">
              <span>${ICONS.reset} Add Rail Back</span>
              <span class="ctx-sub">${restorableCount} removed</span>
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
            <select id="ctx-joint-all">${groupOptions(groupType, anyOuterAllowed, groupOptCtx)}</select>
          </div>
          <div class="ctx-sep"></div>
          <div class="ctx-pair-list">
            ${pairs
              .map(
                (pr, idx) => `
                <div class="ctx-row hoverable" data-pair-idx="${idx}">
                  <span style="font-family: ui-monospace, Consolas, monospace;">${pr.label}</span>
                  <select data-pair-key="${pr.key}">${pairOptions(pr.type, pr.canOuterBrace, enabledJointTypes)}</select>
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
      const addableOpenings = (ctx.openings || []).filter((o) => !o.hasPanel);
      const deletableOpenings = (ctx.openings || []).filter((o) => o.hasPanel);

      if (ctx.step === 'root') {
        el.innerHTML = `
          <div class="ctx-head" title="Drag to move">
            <span>${domainDot('cell')}Cell ${ctx.cellLabel}</span>
            <span class="ctx-sub">volume</span>
          </div>
          <button type="button" class="ctx-btn add" data-step="opening-add" ${addableOpenings.length ? '' : 'disabled'}>
            <span>${ICONS.plus} Add Sheet</span>
            <span class="ctx-sub">${addableOpenings.length} open</span>
          </button>
          <button type="button" class="ctx-btn del" data-step="opening-del" ${deletableOpenings.length ? '' : 'disabled'}>
            <span>${ICONS.minus} Delete Sheet</span>
            <span class="ctx-sub">${deletableOpenings.length} active</span>
          </button>
          <div class="ctx-sep"></div>
          <button type="button" class="ctx-btn" data-step="split-cell">
            <span>${ICONS.split} Split Cell</span>
            <span class="ctx-sub">X / Y / Z</span>
          </button>
          <button type="button" class="ctx-btn" data-step="merge-cell" ${mergeNeighbors.length ? '' : 'disabled'}>
            <span>${ICONS.merge} Merge Cell</span>
            <span class="ctx-sub">${mergeNeighbors.length ? `${mergeNeighbors.length} match` : 'no full neighbor'}</span>
          </button>
          <button type="button" class="ctx-btn" data-step="face-joints">
            <span>${ICONS.joints} Face Connections</span>
            <span class="ctx-sub">${faceJoints.length} faces</span>
          </button>
          ${restorableCount > 0 ? `
            <button type="button" class="ctx-btn add" data-step="restore-rail">
              <span>${ICONS.reset} Add Rail Back</span>
              <span class="ctx-sub">${restorableCount} removed</span>
            </button>` : ''}
            <div class="ctx-sep"></div>
        <button type="button" class="ctx-btn" data-ctx-copy="object">
          <span>${ICONS.copy} Copy Frame</span>
          <span class="ctx-sub">Ctrl+C</span>
        </button>
        <button type="button" class="ctx-btn" data-ctx-paste="1" ${ctx.canPaste ? '' : 'disabled'}>
          <span>${ICONS.paste} Paste</span>
          <span class="ctx-sub">${ctx.pasteLabel || 'empty'}</span>
        </button>
        <button type="button" class="ctx-btn" data-ctx-undo="1" ${ctx.historyCount > 0 ? '' : 'disabled'}>
          <span>${ICONS.undo} Undo</span>
          <span class="ctx-sub">${ctx.historyCount} left</span>
        </button>
        `;
      } else if (ctx.step === 'split-cell') {
        const sp = ctx.split || { axis: 'y', ratio: 0.5, mount: 'flush' };
        const pct = Math.round(sp.ratio * 1000) / 10;
        const b = ctx.cellBounds;
        const p = ctx.profile || 20;
        let baysHtml = '';
        let valid = true;
        if (b) {
          const minK = `${sp.axis}0`;
          const maxK = `${sp.axis}1`;
          const span = b[maxK] - b[minK];
          const coord = b[minK] + span * sp.ratio;
          const clearA = Math.round((coord - b[minK] - p) * 10) / 10;
          const clearB = Math.round((b[maxK] - coord - p) * 10) / 10;
          valid = clearA >= p && clearB >= p;
          baysHtml = valid
            ? `${clearA} mm  |  ${clearB} mm`
            : `Too narrow (< ${p} mm min)`;
        }
        el.innerHTML = `
          <div class="ctx-head" title="Drag to move">
            <button type="button" class="ctx-back" data-step="root">← Back</button>
            <span><span class="ctx-grip">⋮⋮</span>Split Cell ${ctx.cellLabel}</span>
          </div>
          <div class="ctx-split-box">
            <div class="seg-group">
              <button type="button" class="${sp.axis === 'x' ? 'active' : ''}" data-ctx-split-axis="x">X · Wall</button>
              <button type="button" class="${sp.axis === 'y' ? 'active' : ''}" data-ctx-split-axis="y">Y · Shelf</button>
              <button type="button" class="${sp.axis === 'z' ? 'active' : ''}" data-ctx-split-axis="z">Z · Depth</button>
            </div>
            <div class="ctx-split-pos-row">
              <span>Position</span>
              <strong id="ctx-split-pct" class="mono">${pct}%</strong>
            </div>
            <input id="ctx-split-ratio" type="range" min="5" max="95" step="0.5" value="${pct}" />
            <div id="ctx-split-bays" class="ctx-split-bays mono" style="color:${valid ? 'var(--blue-ink)' : 'var(--red-ink)'};">${baysHtml}</div>
            <div class="ctx-split-commit">
              <select id="ctx-split-mount" title="Panel mount">
                <option value="flush" ${sp.mount === 'flush' ? 'selected' : ''}>Flush</option>
                <option value="slot" ${sp.mount === 'slot' ? 'selected' : ''}>Slot</option>
                <option value="overlay" ${sp.mount === 'overlay' ? 'selected' : ''}>Overlay</option>
                <option value="none" ${sp.mount === 'none' ? 'selected' : ''}>Open frame</option>
              </select>
              <button type="button" id="ctx-split-apply" class="btn-primary" data-ctx-split-apply="1" ${valid ? '' : 'disabled'}>Split Cell</button>
            </div>
          </div>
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
          { value: 'insertion', label: 'Insertion · No Hole (All)', sub: 'hidden all' },
          { value: 'insertion_holed', label: 'Insertion w/ Hole (All)', sub: 'flush mount' },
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

    if (e.target.closest('[data-ctx-panel-del]') && ctx.mode === 'panel') {
      const panelId = ctx.panel.id;
      close();
      onDeletePanel?.(panelId);
      return;
    }

    const panelMergeBtn = e.target.closest('[data-ctx-panel-merge]');
    if (panelMergeBtn && ctx.mode === 'panel') {
      const panelId = ctx.panel.id;
      const targetId = panelMergeBtn.dataset.ctxPanelMerge;
      close();
      onMergeOverlay?.(panelId, targetId);
      return;
    }

    if (e.target.closest('[data-rail-full-line]')) {
      const edgeId = ctx.edgeId;
      close();
      onSelectFullRailLine?.(edgeId);
      return;
    }

    const capBtn = e.target.closest('[data-rail-cap]');
    if (capBtn) {
      const ids = [...ctx.edgeIds];
      const reset = capBtn.dataset.railCap === 'reset';
      close();
      onSetRailsCapOthers?.(ids, { reset });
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
      if (ctx.mode === 'cell' && ctx.step === 'split-cell') {
        const res = onPreviewSplitCell?.(ctx.cellId, { ...ctx.split, applySnap: true, showGuide: true });
        if (res && typeof res.ratio === 'number') ctx.split.ratio = res.ratio;
      }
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

    const splitAxisBtn = e.target.closest('[data-ctx-split-axis]');
    if (splitAxisBtn && ctx.mode === 'cell') {
      ctx.split.axis = splitAxisBtn.dataset.ctxSplitAxis;
      const res = onPreviewSplitCell?.(ctx.cellId, { axis: ctx.split.axis, applySnap: true, showGuide: true });
      if (res && typeof res.ratio === 'number') ctx.split.ratio = res.ratio;
      render();
      return;
    }

    if (e.target.closest('[data-ctx-split-apply]') && ctx.mode === 'cell') {
      const { cellId, split } = ctx;
      close();
      onSplitCell?.(cellId, { ...split });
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
      const flushMethod = mount === 'flush' ? (ctx.flushMethod || 'insertion_holed') : null;
      close();
      if (op) onAddOpening?.(op, mount, materialId, flushMethod);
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
    if (!ctx) return;
    if (e.target.id === 'ctx-split-ratio' && ctx.mode === 'cell') {
      const rawRatio = Number(e.target.value) / 100;
      const res = onPreviewSplitCell?.(ctx.cellId, { ratio: rawRatio, applySnap: true, showGuide: true });
      const snapped = res && typeof res.ratio === 'number' ? res.ratio : rawRatio;
      ctx.split.ratio = snapped;
      const pctEl = el.querySelector('#ctx-split-pct');
      if (pctEl) pctEl.textContent = `${Math.round(snapped * 1000) / 10}%`;
      if (ctx.cellBounds) {
        const p = ctx.profile || 20;
        const b = ctx.cellBounds;
        const minK = `${ctx.split.axis}0`;
        const maxK = `${ctx.split.axis}1`;
        const coord = b[minK] + (b[maxK] - b[minK]) * snapped;
        const clearA = Math.round((coord - b[minK] - p) * 10) / 10;
        const clearB = Math.round((b[maxK] - coord - p) * 10) / 10;
        const valid = clearA >= p && clearB >= p;
        const baysEl = el.querySelector('#ctx-split-bays');
        if (baysEl) {
          baysEl.textContent = valid ? `${clearA} mm  |  ${clearB} mm` : `Too narrow (< ${p} mm min)`;
          baysEl.style.color = valid ? 'var(--blue-ink)' : 'var(--red-ink)';
        }
        const applyBtn = el.querySelector('#ctx-split-apply');
        if (applyBtn) applyBtn.disabled = !valid;
      }
      return;
    }
    if (e.target.id === 'ctx-cut-len') {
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
    if (e.target.id === 'ctx-panel-mat' && ctx.mode === 'panel') {
      const refreshed = onSetPanelMaterial?.(ctx.panel.id, { materialId: e.target.value });
      if (refreshed) Object.assign(ctx, refreshed);
      render();
    } else if (e.target.id === 'ctx-panel-mount' && ctx.mode === 'panel') {
      const refreshed = onSetPanelMount?.(ctx.panel.id, e.target.value);
      if (refreshed) Object.assign(ctx, refreshed);
      render();
    } else if (e.target.id === 'ctx-panel-flush' && ctx.mode === 'panel') {
      const refreshed = onSetPanelFlushMethod?.(ctx.panel.id, e.target.value);
      if (refreshed) Object.assign(ctx, refreshed);
      render();
    } else if (e.target.id === 'ctx-split-mount' && ctx.mode === 'cell') {
      ctx.split.mount = e.target.value;
      onPreviewSplitCell?.(ctx.cellId, { mount: ctx.split.mount });
    } else if (e.target.id === 'ctx-mount') {
      ctx.mount = e.target.value;
      render();
    } else if (e.target.id === 'ctx-flush-method') {
      ctx.flushMethod = e.target.value;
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
        if (refreshed.node) ctx.node = refreshed.node;
        if (refreshed.edges) ctx.edges = refreshed.edges;
        if (refreshed.canCornerInsertion != null) ctx.canCornerInsertion = refreshed.canCornerInsertion;
        if (refreshed.canLBlock != null) ctx.canLBlock = refreshed.canLBlock;
        if (refreshed.canCornerBlock != null) ctx.canCornerBlock = refreshed.canCornerBlock;
      }
      render();
    } else if (e.target.dataset.pairKey) {
      const key = e.target.dataset.pairKey;
      const val = e.target.value;
      const refreshed = onSetPairJointType?.(ctx.node.id, key, val);
      if (refreshed?.pairs) {
        ctx.pairs = refreshed.pairs.map((p) => ({ ...p }));
        ctx.groupType = refreshed.groupType;
        if (refreshed.node) ctx.node = refreshed.node;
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
      if (el.querySelector('select.is-open')) return;
      const pr = ctx.pairs?.[Number(pairRow.dataset.pairIdx)];
      if (pr) onHoverPair?.({ node: ctx.node, d1: pr.d1, d2: pr.d2, previewType: pr.type });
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
    if (!el.querySelector('select.is-open')) {
      onHoverPair?.(null);
    }
  });

  el.addEventListener('pointerleave', () => {
    if (ctx?.step !== 'face-joints-detail') onHoverFace?.(null);
    onHoverOpening?.(null);
    onHoverCell?.(null);
    onHoverRail?.(null);
    if (!el.querySelector('select.is-open')) {
      onHoverPair?.(null);
    }
  });

  // Live 3D corner preview while hovering options inside an open joint dropdown
  el.addEventListener('sw-select-hover', (e) => {
    if (!ctx || !ctx.node) return;
    const sel = e.target;
    if (!sel || sel.tagName !== 'SELECT') return;
    const val = e.detail?.value;

    if (sel.dataset.pairKey) {
      const pr = ctx.pairs?.find((p) => p.key === sel.dataset.pairKey);
      if (!pr) return;
      const previewType = val && val !== 'mixed' ? val : pr.type;
      onHoverPair?.({ node: ctx.node, d1: pr.d1, d2: pr.d2, previewType });
      return;
    }

    if (sel.id === 'ctx-joint-all' && ctx.pairs?.length) {
      if (!val || val === 'mixed') {
        onHoverPair?.(null);
        return;
      }
      onHoverPair?.({ node: ctx.node, pairs: ctx.pairs, previewType: val });
    }
  });

  el.addEventListener('sw-select-close', () => {
    if (!el.matches(':hover')) {
      onHoverPair?.(null);
    }
  });
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('pointerdown', (e) => {
    if (ctx && !el.contains(e.target) && !e.target.closest('.sw-select-menu')) close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  return {
    open({
      cellId,
      cellLabel,
      cellBounds = null,
      profile = 20,
      preview = null,
      faces,
      faceJoints = [],
      mergeNeighbors = [],
      openings = [],
      restorableRails = [],
      x,
      y,
      defaultMount = 'flush',
      defaultFlushMethod = 'insertion_holed',
      defaultMaterialId = 'unassigned',
      canPaste = false,
      pasteLabel = '',
      historyCount = 0,
    }) {
      ctx = {
        mode: 'cell',
        cellId,
        cellLabel,
        cellBounds,
        profile,
        split: {
          axis: preview?.axis || 'y',
          ratio: typeof preview?.ratio === 'number' ? preview.ratio : 0.5,
          mount: preview?.mount || (defaultMount === 'none' ? 'flush' : defaultMount),
        },
        faces,
        faceJoints,
        mergeNeighbors,
        openings,
        activeFaceKey: null,
        restorableRails,
        x,
        y,
        step: 'root',
        mount: defaultMount === 'none' ? 'flush' : defaultMount,
        flushMethod: defaultFlushMethod || 'insertion_holed',
        materialId: defaultMaterialId || 'unassigned',
        canPaste,
        pasteLabel,
        historyCount,
      };
      render();
    },
    openNode({
      node,
      edges,
      pairs = [],
      groupType = 'default',
      joinShape = 'corner',
      railPriority = null,
      restorableRails = [],
      openings = [],
      defaultMount = 'flush',
      defaultMaterialId = 'unassigned',
      defaultFlushMethod = 'insertion_holed',
      enabledJointTypes = DEFAULT_ENABLED_JOINTS,
      canCornerInsertion = false,
      canLBlock = false,
      canCornerBlock = false,
      x,
      y,
    }) {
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
        flushMethod: defaultFlushMethod || 'insertion_holed',
        materialId: defaultMaterialId || 'unassigned',
        enabledJointTypes,
        canCornerInsertion,
        canLBlock,
        canCornerBlock,
        x,
        y,
        step: 'root',
      };
      render();
    },
    openRail({ edgeId, edgeIds, axis, lengthMm, openings = [], capStatus = null, defaultMount = 'flush', defaultMaterialId = 'unassigned', defaultFlushMethod = 'insertion_holed', canPaste = false, pasteLabel = '', x, y }) {
      ctx = {
        mode: 'rail',
        edgeId,
        edgeIds: edgeIds?.length ? [...edgeIds] : [edgeId],
        axis: axis || '',
        lengthMm: Math.round(lengthMm || 0),
        cutLen: Math.round(lengthMm || 0),
        openings,
        capStatus,
        mount: defaultMount === 'none' ? 'flush' : defaultMount,
        flushMethod: defaultFlushMethod || 'insertion_holed',
        materialId: defaultMaterialId || 'unassigned',
        canPaste,
        pasteLabel,
        x,
        y,
        step: 'root',
      };
      render();
    },
    openPanel({
      panel,
      cut,
      flushMethod = 'insertion_holed',
      slotDisabled = false,
      slotReason = '',
      overlayAllowed = false,
      mergeables = [],
      historyCount = 0,
      x,
      y,
    }) {
      ctx = {
        mode: 'panel',
        panel,
        cut,
        flushMethod,
        slotDisabled,
        slotReason,
        overlayAllowed,
        mergeables,
        historyCount,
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