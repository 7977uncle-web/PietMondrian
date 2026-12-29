// src/ui/jointSelectionWindow.js
// Dedicated, draggable & manually resizable Joint Selection window with live 3D Assembly Preview.

import {
  JOINT_CATALOG,
  JOINT_CATEGORIES,
  JOINT_KITS,
  DEFAULT_ENABLED_JOINTS,
  normalizeEnabledJointTypes,
  detectActiveKitId,
  countEnabledJointTypes,
} from '../core/jointRegistry.js';
import { createJointPreview3D } from '../render/jointPreview3d.js';
import { getPricing, getJointUnitPrice, setJointUnitPrice } from '../core/pricing.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function mountJointSelectionWindow({
  onToggleJointType,
  onApplyJointKit,
}) {
  const win = document.createElement('div');
  win.id = 'joint-selection-window';
  win.className = 'jdb-win';
  win.hidden = true;
  win.setAttribute('role', 'dialog');
  win.setAttribute('aria-label', 'Project Joints');
  win.innerHTML = `
    <div class="jdb-header" id="jdb-drag-head" title="Drag to move · Double-click to maximize/restore">
      <div class="jdb-header-left">
        <span class="jdb-grip" aria-hidden="true">&#8942;&#8942;</span>
        <span class="jdb-title">Project Joints</span>
        <span id="jdb-count-pill" class="jdb-count-pill"></span>
      </div>
      <div class="jdb-header-ctrls">
        <button type="button" class="jdb-head-btn" data-jdb-max="1" title="Maximize / Restore">&#10530;</button>
        <button type="button" class="jdb-head-btn" data-jdb-close="1" title="Close (Esc)">&times;</button>
      </div>
    </div>

    <div class="jdb-content">
      <div class="jdb-left">
        <p class="jdb-desc">
          Choose which structural connectors &amp; slot gaskets this project allows. Hover any row to inspect its 3D assembly.
        </p>
        <div id="jdb-kit-row" class="adv-kit-row" role="group" aria-label="Hardware kit presets"></div>
        <div id="jdb-joint-list" class="jdb-joint-list"></div>
      </div>

      <div class="jdb-right">
        <div class="jdb-preview-head">
          <div class="jdb-preview-meta">
            <span class="jp-win-kicker">3D ASSEMBLY</span>
            <span id="jdb-jp-title" class="jp-title">Inner Corner Gusset</span>
          </div>
          <div class="jp-sizes" role="group" aria-label="Profile size">
            <button type="button" class="jp-size-btn active" data-jp-size="20">2020</button>
            <button type="button" class="jp-size-btn" data-jp-size="30">3030</button>
            <button type="button" class="jp-size-btn" data-jp-size="40">4040</button>
          </div>
        </div>
        <div id="jdb-jp-desc" class="jdb-preview-desc">Hover any joint to inspect its exploded assembly.</div>
        <div id="jdb-jp-slot" class="jdb-preview-slot"></div>
        <div class="jp-controls">
          <button type="button" id="jdb-jp-play" class="jp-play-btn">⏸ Pause</button>
          <input type="range" id="jdb-jp-scrub" class="jp-scrub" min="0" max="100" value="0" title="Scrub Exploded / Assembled view" />
          <span id="jdb-jp-phase" class="jp-phase-badge">Assembled</span>
        </div>
      </div>
    </div>

    <div class="jdb-resize-e" data-jdb-resize="e" title="Drag to widen"></div>
    <div class="jdb-resize-s" data-jdb-resize="s" title="Drag to heighten"></div>
    <div class="jdb-resize-se" data-jdb-resize="se" title="Drag corner to enlarge / resize"></div>
  `;
  document.body.appendChild(win);

  let isOpen = false;
  let isMaximized = false;
  let savedRect = null;
  let hasPlaced = false;
  let preview3d = null;
  let previewJointId = 'inner_brace';
  let previewProfile = 20;
  let dragState = null;
  let resizeState = null;

  let lastState = {
    profile: 20,
    enabledJointTypes: { ...DEFAULT_ENABLED_JOINTS },
  };

  function ensurePreviewWidget() {
    if (!preview3d) {
      const slot = win.querySelector('#jdb-jp-slot');
      if (slot) {
        const host = document.createElement('div');
        host.className = 'jp-canvas-host jdb-canvas-host';
        slot.appendChild(host);
        preview3d = createJointPreview3D(host);
        preview3d.setOnPhaseChange((e) => {
          const slider = win.querySelector('#jdb-jp-scrub');
          const phaseBadge = win.querySelector('#jdb-jp-phase');
          if (slider && preview3d?.isPlaying()) {
            slider.value = String(Math.round(e * 100));
          }
          if (phaseBadge) {
            phaseBadge.textContent = e < 0.12 ? 'Assembled' : e > 0.88 ? 'Exploded' : 'Animating';
          }
        });
      }
    }
    return preview3d;
  }

  function syncPreviewUI() {
    const def = JOINT_CATALOG.find((j) => j.id === previewJointId) || JOINT_CATALOG[0];
    const titleEl = win.querySelector('#jdb-jp-title');
    const descEl = win.querySelector('#jdb-jp-desc');
    if (titleEl && def) titleEl.textContent = def.shortLabel || def.name;
    if (descEl && def) descEl.textContent = def.description;
    win.querySelectorAll('[data-jp-size]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.jpSize) === previewProfile);
    });
    win.querySelectorAll('[data-jdb-preview-row]').forEach((row) => {
      row.classList.toggle('is-previewing', row.dataset.jdbPreviewRow === previewJointId);
    });
    const playBtn = win.querySelector('#jdb-jp-play');
    if (playBtn && preview3d) {
      playBtn.textContent = preview3d.isPlaying() ? '⏸ Pause' : '▶ Play';
    }
    preview3d?.setJoint(previewJointId, previewProfile);
  }

  function renderList() {
    const enabledJoints = normalizeEnabledJointTypes(lastState.enabledJointTypes);
    const activeKitId = detectActiveKitId(enabledJoints);
    const jointCounts = countEnabledJointTypes(enabledJoints);

    const pill = win.querySelector('#jdb-count-pill');
    if (pill) pill.textContent = `${jointCounts.enabled} / ${jointCounts.total}`;

    const kitRow = win.querySelector('#jdb-kit-row');
    if (kitRow) {
      kitRow.innerHTML = JOINT_KITS.map((k) => {
        const active = k.id === activeKitId;
        return `
          <button type="button" class="adv-kit-btn ${active ? 'active' : ''}" data-jdb-kit="${k.id}" title="${escapeHtml(k.shortDesc)}">
            ${escapeHtml(k.name)}
          </button>
        `;
      }).join('');
    }

    const listEl = win.querySelector('#jdb-joint-list');
    if (listEl) {
      listEl.innerHTML = JOINT_CATEGORIES.map((cat) => {
        const items = JOINT_CATALOG.filter((j) => j.category === cat.id);
        if (items.length === 0) return '';
        return `
          <div class="adv-joint-cat">
            <div class="adv-joint-cat-title">${escapeHtml(cat.label)}</div>
            ${items
              .map((j) => {
                const checked = Boolean(enabledJoints[j.id]);
                const isPrev = j.id === previewJointId;
                const badges = [];
                if (j.requiresTapping) badges.push('<span class="adv-jbadge tap">Tap Req.</span>');
                if (j.topologyScope === 'accessory') badges.push('<span class="adv-jbadge acc">Slot Seal</span>');
                if (j.clearances.supportsFlushPanel) badges.push('<span class="adv-jbadge flush">Flush Mount</span>');
                if (j.clearances.supportsOverlayPanel) badges.push('<span class="adv-jbadge overlay">Overlay Mount</span>');
                if (
                  j.topologyScope !== 'accessory' &&
                  !j.clearances.blocksSlot &&
                  !j.clearances.blocksFlush &&
                  !j.clearances.blocksOverlay
                ) {
                  badges.push('<span class="adv-jbadge clear">Zero Clash</span>');
                }
                const unitSuffix = j.topologyScope === 'accessory' ? '/m' : '/pc';
                const unitPrice = getJointUnitPrice(j.id);
                const cur = getPricing().currency || '$';
                return `
                  <label class="adv-joint-row ${checked ? 'is-enabled' : ''} ${j.requiresTapping ? 'is-tap' : ''} ${isPrev ? 'is-previewing' : ''}" data-jdb-preview-row="${j.id}">
                    <input type="checkbox" data-jdb-joint-id="${j.id}" ${checked ? 'checked' : ''} />
                    <span class="adv-joint-info">
                      <span class="adv-joint-top">
                        <span class="adv-joint-name">${escapeHtml(j.name)}</span>
                        <span class="adv-joint-badges">${badges.join('')}</span>
                      </span>
                      <span class="adv-joint-desc">${escapeHtml(j.description)}</span>
                      <span class="unit-price-row" data-stop-label="1">
                        <span class="unit-price-lbl">Unit price:</span>
                        <span class="unit-price-cur">${escapeHtml(cur)}</span>
                        <input
                          type="number"
                          class="unit-price-input"
                          data-jdb-price-id="${j.id}"
                          min="0"
                          step="0.05"
                          placeholder="0.00"
                          value="${unitPrice > 0 ? unitPrice : ''}"
                          title="Unit price (${cur}${unitSuffix}) included in Workshop BOM"
                        />
                        <span class="unit-price-unit">${unitSuffix}</span>
                      </span>
                    </span>
                  </label>
                `;
              })
              .join('')}
          </div>
        `;
      }).join('');
    }
  }

  function centerInitial() {
    const w = Math.min(840, Math.max(540, window.innerWidth - 64));
    const h = Math.min(600, Math.max(420, window.innerHeight - 96));
    win.style.width = `${w}px`;
    win.style.height = `${h}px`;
    win.style.left = `${Math.max(16, Math.round((window.innerWidth - w) / 2))}px`;
    win.style.top = `${Math.max(52, Math.round((window.innerHeight - h) / 2))}px`;
    hasPlaced = true;
  }

  function toggleMaximize() {
    if (!isMaximized) {
      const r = win.getBoundingClientRect();
      savedRect = { left: r.left, top: r.top, width: r.width, height: r.height };
      isMaximized = true;
      win.classList.add('is-maximized');
      win.style.left = '20px';
      win.style.top = '52px';
      win.style.width = `${window.innerWidth - 40}px`;
      win.style.height = `${window.innerHeight - 72}px`;
    } else {
      isMaximized = false;
      win.classList.remove('is-maximized');
      if (savedRect) {
        win.style.left = `${savedRect.left}px`;
        win.style.top = `${savedRect.top}px`;
        win.style.width = `${savedRect.width}px`;
        win.style.height = `${savedRect.height}px`;
      }
    }
  }

  function open() {
    ensurePreviewWidget();
    isOpen = true;
    win.hidden = false;
    previewProfile = Number(lastState.profile) || 20;
    if (!hasPlaced) centerInitial();
    renderList();
    syncPreviewUI();
    preview3d?.start();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    win.hidden = true;
    preview3d?.stop();
  }

  function toggle() {
    if (isOpen) close();
    else open();
  }

  function update(nextState) {
    lastState = {
      profile: Number(nextState?.profile) || 20,
      enabledJointTypes: normalizeEnabledJointTypes(nextState?.enabledJointTypes),
    };
    if (isOpen) {
      renderList();
    }
  }

  // Contain all events so clicks/scrolls never hit 3D viewport
  for (const evt of ['pointerdown', 'mousedown', 'dblclick', 'wheel', 'keydown']) {
    win.addEventListener(evt, (e) => e.stopPropagation());
  }

  // Drag to move window
  const dragHead = win.querySelector('#jdb-drag-head');
  dragHead?.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button') || isMaximized) return;
    e.preventDefault();
    const r = win.getBoundingClientRect();
    dragState = {
      startX: e.clientX,
      startY: e.clientY,
      origLeft: r.left,
      origTop: r.top,
      width: r.width,
      height: r.height,
    };
    win.classList.add('is-dragging');
  });

  dragHead?.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    toggleMaximize();
  });

  // Drag edges/corner to manually enlarge or shrink
  win.querySelectorAll('[data-jdb-resize]').forEach((handle) => {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      isMaximized = false;
      win.classList.remove('is-maximized');
      const r = win.getBoundingClientRect();
      resizeState = {
        dir: handle.dataset.jdbResize,
        startX: e.clientX,
        startY: e.clientY,
        origLeft: r.left,
        origTop: r.top,
        origW: r.width,
        origH: r.height,
      };
      document.body.style.cursor =
        resizeState.dir === 'e' ? 'ew-resize' : resizeState.dir === 's' ? 'ns-resize' : 'nwse-resize';
    });
  });

  window.addEventListener('pointermove', (e) => {
    if (dragState) {
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;
      const maxL = Math.max(8, window.innerWidth - dragState.width - 8);
      const maxT = Math.max(8, window.innerHeight - dragState.height - 8);
      win.style.left = `${Math.max(8, Math.min(maxL, dragState.origLeft + dx))}px`;
      win.style.top = `${Math.max(8, Math.min(maxT, dragState.origTop + dy))}px`;
      return;
    }
    if (resizeState) {
      const dx = e.clientX - resizeState.startX;
      const dy = e.clientY - resizeState.startY;
      const maxW = window.innerWidth - resizeState.origLeft - 8;
      const maxH = window.innerHeight - resizeState.origTop - 8;
      if (resizeState.dir.includes('e')) {
        const nextW = Math.max(480, Math.min(maxW, resizeState.origW + dx));
        win.style.width = `${Math.round(nextW)}px`;
      }
      if (resizeState.dir.includes('s')) {
        const nextH = Math.max(340, Math.min(maxH, resizeState.origH + dy));
        win.style.height = `${Math.round(nextH)}px`;
      }
    }
  });

  window.addEventListener('pointerup', () => {
    if (dragState) {
      dragState = null;
      win.classList.remove('is-dragging');
    }
    if (resizeState) {
      resizeState = null;
      document.body.style.cursor = '';
    }
  });

  win.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target.closest('[data-stop-label]')) {
      e.preventDefault();
      if (e.target.matches('input')) e.target.focus();
      return;
    }
    if (e.target.closest('[data-jdb-close]')) {
      close();
      return;
    }
    if (e.target.closest('[data-jdb-max]')) {
      toggleMaximize();
      return;
    }
    const kitBtn = e.target.closest('[data-jdb-kit]');
    if (kitBtn) {
      onApplyJointKit?.(kitBtn.dataset.jdbKit);
      return;
    }
    const szBtn = e.target.closest('[data-jp-size]');
    if (szBtn) {
      previewProfile = Number(szBtn.dataset.jpSize) || 20;
      syncPreviewUI();
      return;
    }
    if (e.target.closest('#jdb-jp-play')) {
      if (preview3d) {
        preview3d.setPlaying(!preview3d.isPlaying());
        syncPreviewUI();
      }
    }
  });

  win.addEventListener('input', (e) => {
    e.stopPropagation();
    if (e.target.dataset.jdbPriceId) {
      setJointUnitPrice(e.target.dataset.jdbPriceId, e.target.value);
      return;
    }
    if (e.target.id === 'jdb-jp-scrub' && preview3d) {
      const val = Number(e.target.value) / 100;
      preview3d.setExplosionManual(val);
      const playBtn = win.querySelector('#jdb-jp-play');
      if (playBtn) playBtn.textContent = '▶ Play';
    }
  });

  win.addEventListener('pointerover', (e) => {
    const row = e.target.closest('[data-jdb-preview-row]');
    if (row && row.dataset.jdbPreviewRow !== previewJointId) {
      previewJointId = row.dataset.jdbPreviewRow;
      syncPreviewUI();
    }
  });

  win.addEventListener('change', (e) => {
    e.stopPropagation();
    const cb = e.target.closest('[data-jdb-joint-id]');
    if (cb) {
      onToggleJointType?.(cb.dataset.jdbJointId, cb.checked);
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
