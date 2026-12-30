// src/ui/accessoriesPanel.js
// Dedicated draggable Accessories window (Leveling Feet & Locking Caster Wheels).
// Users can drag an accessory card directly onto any floor leg in the 3D viewport,
// or click "Apply to All Legs" / "Clear All".

import {
  ACCESSORY_CATALOG,
  BAR_HOLDER_BORES,
  getFloorLegNodes,
  listInstalledAccessories,
  listInstalledRailAccessories,
} from '../core/accessories.js';
import { getPricing, getAccessoryUnitPrice, setAccessoryUnitPrice } from '../core/pricing.js';
import { createJointPreview3D } from '../render/jointPreview3d.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function mountAccessoriesWindow({
  onDropAccessoryOnNode,
  onApplyAllFloorLegs,
  onClearAllAccessories,
  onRemoveRailAccessory,
  onDragMoveClient,
  onDragEnd,
}) {
  const win = document.createElement('div');
  win.id = 'accessories-window';
  win.className = 'acc-win';
  win.hidden = true;
  win.setAttribute('role', 'dialog');
  win.setAttribute('aria-label', 'Accessories');
  document.body.appendChild(win);

  let isOpen = false;
  let hasPlaced = false;
  let dragWin = null;
  let activeDragAccId = null;
  let activeDragBoreMm = 8;
  let preview3d = null;
  let previewHostEl = null;
  let previewAccId = 'leveling_foot';
  const selectedBoreByType = {
    bar_holder_side: 8,
    bar_holder_front: 8,
  };
  let ghostEl = null;
  let lastState = {
    frameName: 'Frame 1',
    topology: null,
  };

  function ensurePreview() {
    if (!previewHostEl) {
      previewHostEl = document.createElement('div');
      previewHostEl.className = 'jp-canvas-host';
      preview3d = createJointPreview3D(previewHostEl);
      preview3d.setOnPhaseChange((e) => {
        const slider = win.querySelector('#acc-jp-scrub');
        const badge = win.querySelector('#acc-jp-phase');
        if (slider && preview3d?.isPlaying()) slider.value = String(Math.round(e * 100));
        if (badge) badge.textContent = e < 0.12 ? 'Assembled' : e > 0.88 ? 'Exploded' : 'Animating';
      });
    }
    return previewHostEl;
  }

  function syncPreview() {
    const def = ACCESSORY_CATALOG.find((a) => a.id === previewAccId) || ACCESSORY_CATALOG[0];
    const titleEl = win.querySelector('#acc-jp-title');
    if (titleEl && def) titleEl.textContent = def.shortLabel || def.name;
    const playBtn = win.querySelector('#acc-jp-play');
    if (playBtn && preview3d) playBtn.textContent = preview3d.isPlaying() ? '⏸ Pause' : '▶ Play';
    preview3d?.setJoint(previewAccId, lastState.topology?.profile || 20);
  }

  function placeInitial() {
    const w = 318;
    win.style.width = `${w}px`;
    win.style.left = `${Math.max(16, window.innerWidth - w - 24)}px`;
    win.style.top = '64px';
    hasPlaced = true;
  }

  function render() {
    const topo = lastState.topology;
    const floorNodes = topo ? getFloorLegNodes(topo) : [];
    const installedFloor = topo ? listInstalledAccessories(topo) : [];
    const installedRail = topo ? listInstalledRailAccessories(topo) : [];
    const countByType = {};
    for (const it of installedFloor) {
      countByType[it.type] = (countByType[it.type] || 0) + 1;
    }
    for (const it of installedRail) {
      countByType[it.type] = (countByType[it.type] || 0) + 1;
    }

    const cur = getPricing().currency || '$';
    const adapterPrice = getAccessoryUnitPrice('foot_cup_adapter');
    const floorItems = ACCESSORY_CATALOG.filter((a) => a.category === 'floor');
    const railItems = ACCESSORY_CATALOG.filter((a) => a.category === 'rail');
    const totalInstalled = installedFloor.length + installedRail.length;

    win.innerHTML = `
      <div class="acc-header" id="acc-drag-head" title="Drag to move">
        <div class="acc-header-left">
          <span class="jdb-grip" aria-hidden="true">&#8942;&#8942;</span>
          <span class="acc-title">Accessories</span>
          <span class="acc-frame-pill">${escapeHtml(lastState.frameName)}</span>
        </div>
        <button type="button" class="jdb-head-btn" data-acc-close="1" title="Close (Esc)">&times;</button>
      </div>

      <div class="acc-body" style="max-height:78vh; overflow-y:auto;">
        <div class="jp-card" style="margin-bottom:4px;">
          <div class="jp-head">
            <span class="jp-win-kicker">3D ANIMATION</span>
            <span id="acc-jp-title" class="jp-title">Leveling Foot</span>
          </div>
          <div id="acc-jp-slot" class="jp-slot" style="height:142px;"></div>
          <div class="jp-controls">
            <button type="button" id="acc-jp-play" class="jp-play-btn">⏸ Pause</button>
            <input type="range" id="acc-jp-scrub" class="jp-scrub" min="0" max="100" value="0" title="Scrub Exploded / Assembled view" />
            <span id="acc-jp-phase" class="jp-phase-badge">Assembled</span>
          </div>
        </div>

        <div class="adv-joint-cat-title">Floor Feet &amp; Casters (Drag to Floor Leg)</div>
        <div class="acc-list">
          ${floorItems.map((acc) => {
            const cnt = countByType[acc.id] || 0;
            const uPrice = getAccessoryUnitPrice(acc.id);
            return `
              <div class="acc-card ${cnt > 0 ? 'is-installed' : ''}" data-acc-drag-id="${acc.id}" title="Drag onto a floor leg in the 3D viewport">
                <div class="acc-card-top">
                  <div class="acc-card-title-wrap">
                    <span class="acc-card-icon" aria-hidden="true">${acc.icon}</span>
                    <span class="acc-card-name">${escapeHtml(acc.name)}</span>
                  </div>
                  <span class="acc-card-badge">${cnt > 0 ? `${cnt} installed` : `+${acc.dimensions.installedLiftMm} mm`}</span>
                </div>
                <p class="acc-card-desc">${escapeHtml(acc.description)}</p>
                <div class="acc-price-line">
                  <span class="unit-price-lbl">Unit price:</span>
                  <span class="unit-price-cur">${escapeHtml(cur)}</span>
                  <input
                    type="number"
                    class="unit-price-input"
                    data-acc-price-id="${acc.id}"
                    min="0"
                    step="0.1"
                    placeholder="0.00"
                    value="${uPrice > 0 ? uPrice : ''}"
                    title="Unit price per piece (included in BOM)"
                  />
                  <span class="unit-price-unit">/pc</span>
                </div>
                <div class="acc-card-actions">
                  <span class="acc-drag-pill">&#8942;&#8942; Drag to leg</span>
                  <button type="button" class="acc-apply-btn" data-acc-apply-all="${acc.id}" ${floorNodes.length === 0 ? 'disabled' : ''}>
                    Apply All (${floorNodes.length})
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="acc-adapter-price-box">
          <span class="unit-price-lbl">Foot-Cup Adapter (脚杯连接件):</span>
          <span class="unit-price-cur">${escapeHtml(cur)}</span>
          <input
            type="number"
            class="unit-price-input"
            data-acc-price-id="foot_cup_adapter"
            min="0"
            step="0.1"
            placeholder="0.00"
            value="${adapterPrice > 0 ? adapterPrice : ''}"
            title="Unit price per Foot-Cup Adapter (auto-counted 1:1 in BOM)"
          />
          <span class="unit-price-unit">/pc</span>
        </div>

        <div class="adv-joint-cat-title" style="margin-top:6px;">Rail Bar Holders (Drag onto Any Rail Face)</div>
        <div class="acc-list">
          ${railItems.map((acc) => {
            const cnt = countByType[acc.id] || 0;
            const uPrice = getAccessoryUnitPrice(acc.id);
            const bore = selectedBoreByType[acc.id] || 8;
            const prefix = acc.id === 'bar_holder_side' ? 'SK' : 'SHF';
            return `
              <div class="acc-card ${cnt > 0 ? 'is-installed' : ''}" data-acc-drag-id="${acc.id}" title="Drag onto any aluminum rail face in the 3D viewport">
                <div class="acc-card-top">
                  <div class="acc-card-title-wrap">
                    <span class="acc-card-icon" aria-hidden="true">${acc.icon}</span>
                    <span class="acc-card-name">${escapeHtml(acc.name)}</span>
                  </div>
                  <span class="acc-card-badge">${cnt > 0 ? `${cnt} placed` : `${prefix}${bore}`}</span>
                </div>
                <p class="acc-card-desc">${escapeHtml(acc.description)}</p>
                <div class="acc-price-line" style="justify-content:space-between; width:100%;">
                  <span style="display:inline-flex; align-items:center; gap:4px;">
                    <span class="unit-price-lbl">Bore:</span>
                    <select class="bom-cur-select" data-acc-bore-type="${acc.id}" title="Rod diameter (mm)">
                      ${BAR_HOLDER_BORES.map(
                        (b) => `<option value="${b}" ${bore === b ? 'selected' : ''}>${prefix}${b} (Ø${b})</option>`
                      ).join('')}
                    </select>
                  </span>
                  <span style="display:inline-flex; align-items:center; gap:3px;">
                    <span class="unit-price-cur">${escapeHtml(cur)}</span>
                    <input
                      type="number"
                      class="unit-price-input"
                      data-acc-price-id="${acc.id}"
                      min="0"
                      step="0.1"
                      placeholder="0.00"
                      value="${uPrice > 0 ? uPrice : ''}"
                      title="Unit price per holder (included in BOM)"
                    />
                    <span class="unit-price-unit">/pc</span>
                  </span>
                </div>
                <div class="acc-card-actions">
                  <span class="acc-drag-pill">&#8942;&#8942; Drag onto any rail face</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        ${
          installedRail.length > 0
            ? `<div class="acc-placed-list">
                ${installedRail
                  .map((ra) => {
                    const tag = ra.type === 'bar_holder_side' ? `SK${ra.boreMm}` : `SHF${ra.boreMm}`;
                    return `<div class="acc-placed-row">
                      <span><strong>${tag}</strong> · ${ra.railAxis.toUpperCase()} rail (${ra.mountSign > 0 ? '+' : '−'}${ra.mountAxis.toUpperCase()})</span>
                      <button type="button" class="acc-del-mini" data-del-rail-acc="${ra.id}" title="Remove">×</button>
                    </div>`;
                  })
                  .join('')}
              </div>`
            : ''
        }

        <div class="acc-footer">
          <span class="acc-foot-stat">${installedFloor.length} leg · ${installedRail.length} rail</span>
          <button type="button" class="acc-clear-btn" data-acc-clear-all="1" ${totalInstalled === 0 ? 'disabled' : ''}>
            Remove All
          </button>
        </div>
      </div>
    `;

    const slot = win.querySelector('#acc-jp-slot');
    if (slot) {
      slot.appendChild(ensurePreview());
      syncPreview();
    }
  }

  function removeGhost() {
    if (ghostEl) {
      ghostEl.remove();
      ghostEl = null;
    }
  }

  function open() {
    isOpen = true;
    win.hidden = false;
    if (!hasPlaced) placeInitial();
    render();
    preview3d?.start();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    win.hidden = true;
    preview3d?.stop();
    removeGhost();
    activeDragAccId = null;
    onDragEnd?.();
  }

  function toggle() {
    if (isOpen) close();
    else open();
  }

  function update(nextState) {
    lastState = {
      frameName: nextState?.frameName || 'Frame 1',
      topology: nextState?.topology || null,
    };
    if (isOpen) render();
  }

  // Contain viewport events
  for (const evt of ['pointerdown', 'mousedown', 'dblclick', 'wheel', 'keydown']) {
    win.addEventListener(evt, (e) => e.stopPropagation());
  }

  win.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;

    // 1. Window header drag
    if (e.target.closest('#acc-drag-head') && !e.target.closest('button')) {
      e.preventDefault();
      const r = win.getBoundingClientRect();
      dragWin = {
        startX: e.clientX,
        startY: e.clientY,
        origLeft: r.left,
        origTop: r.top,
        width: r.width,
        height: r.height,
      };
      return;
    }

    // 2. Drag accessory card onto 3D canvas (ignore clicks inside buttons, selects, or price inputs)
    const card = e.target.closest('[data-acc-drag-id]');
    if (card && !e.target.closest('button, input, select')) {
      e.preventDefault();
      const accId = card.dataset.accDragId;
      const acc = ACCESSORY_CATALOG.find((a) => a.id === accId);
      if (!acc) return;
      activeDragAccId = accId;
      activeDragBoreMm = selectedBoreByType[accId] || 8;

      removeGhost();
      ghostEl = document.createElement('div');
      ghostEl.className = 'acc-drag-ghost';
      const targetWord = acc.placementMode === 'rail_face' ? 'any rail face' : 'a floor leg';
      const tagLabel =
        acc.placementMode === 'rail_face'
          ? `${accId === 'bar_holder_side' ? 'SK' : 'SHF'}${activeDragBoreMm}`
          : acc.shortLabel;
      ghostEl.textContent = `${acc.icon} Drop ${tagLabel} on ${targetWord}`;
      ghostEl.style.left = `${e.clientX + 14}px`;
      ghostEl.style.top = `${e.clientY - 12}px`;
      document.body.appendChild(ghostEl);
      onDragMoveClient?.(e.clientX, e.clientY, accId, { boreMm: activeDragBoreMm });
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (dragWin) {
      const dx = e.clientX - dragWin.startX;
      const dy = e.clientY - dragWin.startY;
      const maxLeft = Math.max(8, window.innerWidth - dragWin.width - 8);
      const maxTop = Math.max(48, window.innerHeight - dragWin.height - 8);
      win.style.left = `${Math.max(8, Math.min(maxLeft, dragWin.origLeft + dx))}px`;
      win.style.top = `${Math.max(48, Math.min(maxTop, dragWin.origTop + dy))}px`;
      return;
    }
    if (activeDragAccId && ghostEl) {
      ghostEl.style.left = `${e.clientX + 14}px`;
      ghostEl.style.top = `${e.clientY - 12}px`;
      const hit = onDragMoveClient?.(e.clientX, e.clientY, activeDragAccId);
      ghostEl.classList.toggle('has-target', Boolean(hit));
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (dragWin) {
      dragWin = null;
      return;
    }
    if (activeDragAccId) {
      const accId = activeDragAccId;
      const boreMm = activeDragBoreMm;
      activeDragAccId = null;
      removeGhost();
      onDropAccessoryOnNode?.(e.clientX, e.clientY, accId, { boreMm });
      onDragEnd?.();
    }
  });

  win.addEventListener('pointerover', (e) => {
    const card = e.target.closest('[data-acc-drag-id]');
    if (card && card.dataset.accDragId !== previewAccId) {
      previewAccId = card.dataset.accDragId;
      syncPreview();
    }
  });

  win.addEventListener('input', (e) => {
    e.stopPropagation();
    if (e.target.id === 'acc-jp-scrub' && preview3d) {
      preview3d.setExplosionManual(Number(e.target.value) / 100);
      const btn = win.querySelector('#acc-jp-play');
      if (btn) btn.textContent = '▶ Play';
      return;
    }
    if (e.target.dataset.accPriceId) {
      setAccessoryUnitPrice(e.target.dataset.accPriceId, e.target.value);
    }
  });

  win.addEventListener('change', (e) => {
    e.stopPropagation();
    if (e.target.dataset.accBoreType) {
      selectedBoreByType[e.target.dataset.accBoreType] = Number(e.target.value) || 8;
      render();
    }
  });

  win.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target.closest('#acc-jp-play') && preview3d) {
      preview3d.setPlaying(!preview3d.isPlaying());
      syncPreview();
      return;
    }
    if (e.target.closest('[data-acc-close]')) {
      close();
      return;
    }
    const delRailBtn = e.target.closest('[data-del-rail-acc]');
    if (delRailBtn) {
      onRemoveRailAccessory?.(delRailBtn.dataset.delRailAcc);
      return;
    }
    const applyBtn = e.target.closest('[data-acc-apply-all]');
    if (applyBtn) {
      onApplyAllFloorLegs?.(applyBtn.dataset.accApplyAll);
      return;
    }
    if (e.target.closest('[data-acc-clear-all]')) {
      onClearAllAccessories?.();
    }
  });

  return {
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    update,
  };
}
