// src/ui/advancedSettings.js
// Bottom-corner Advanced Settings popover — Global Rail Priority (XYZ) only.

const AXIS_META = {
  x: { label: 'X', name: 'Width', desc: 'X crossbars' },
  y: { label: 'Y', name: 'Height', desc: 'Y posts' },
  z: { label: 'Z', name: 'Depth', desc: 'Z depth rails' },
};

const PRESETS = [
  { key: 'yxz', order: ['y', 'x', 'z'], tag: 'Default' },
  { key: 'yzx', order: ['y', 'z', 'x'], tag: 'Posts cap' },
  { key: 'xyz', order: ['x', 'y', 'z'], tag: 'X caps' },
  { key: 'xzy', order: ['x', 'z', 'y'], tag: 'Horiz cap' },
  { key: 'zyx', order: ['z', 'y', 'x'], tag: 'Z caps' },
  { key: 'zxy', order: ['z', 'x', 'y'], tag: 'Depth cap' },
];

function orderKey(order) {
  return (Array.isArray(order) ? order : ['y', 'x', 'z']).join('').toLowerCase();
}

function formatOrder(order) {
  return (Array.isArray(order) ? order : ['y', 'x', 'z']).map((a) => a.toUpperCase()).join(' > ');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function mountAdvancedSettings({
  anchorEl,
  triggerBtn,
  onSetGlobalPriority,
  onClearNodeOverrides,
  onSetStockBarLength,
}) {
  const panel = document.createElement('div');
  panel.id = 'advanced-settings-panel';
  panel.className = 'adv-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Advanced Settings');
  anchorEl.appendChild(panel);

  let isPanelOpen = false;
  let lastState = {
    frameName: 'Frame 1',
    axisPriority: ['y', 'x', 'z'],
    nodeOverrideCount: 0,
    stockBarLengthMm: 2000,
    extenderCount: 0,
  };

  function updateTrigger() {
    if (!triggerBtn) return;
    const key = orderKey(lastState.axisPriority);
    const isCustom = key !== 'yxz';
    triggerBtn.classList.toggle('is-open', isPanelOpen);
    triggerBtn.classList.toggle('is-custom', isCustom);
    triggerBtn.setAttribute('aria-expanded', isPanelOpen ? 'true' : 'false');
    const suffix = isCustom
      ? `<span class="status-adv-badge">${lastState.axisPriority.map((a) => a.toUpperCase()).join('&gt;')}</span>`
      : '';
    triggerBtn.innerHTML = `<span class="status-adv-gear" aria-hidden="true">&#9881;</span><span>Advanced</span>${suffix}`;
  }

  function renderPanel() {
    const order = lastState.axisPriority;
    const key = orderKey(order);
    const isDefault = key === 'yxz';
    const [a0, a1, a2] = order;
    const m0 = AXIS_META[a0];
    const m1 = AXIS_META[a1];
    const m2 = AXIS_META[a2];
    const ovCount = lastState.nodeOverrideCount || 0;

    panel.innerHTML = `
      <div class="adv-header">
        <div class="adv-header-left">
          <span class="adv-title">Advanced Settings</span>
          <span class="adv-frame-tag">${escapeHtml(lastState.frameName)}</span>
        </div>
        <button type="button" class="adv-close" data-adv-close="1" title="Close (Esc)">&times;</button>
      </div>

      <div class="adv-body">
        <div class="adv-section">
          <div class="adv-sec-head">
            <span class="adv-sec-title">Global Rail Priority (XYZ)</span>
            <span class="adv-sec-pill">${formatOrder(order)}</span>
          </div>
          <p class="adv-sec-desc">
            Automatically controls which bar passes continuously through intersections and caps frame corners.
          </p>

          <div class="adv-rank-strip" aria-label="Axis priority rank">
            <div class="adv-rank-card axis-${a0}">
              <span class="adv-rank-num">1st · Cap</span>
              <span class="adv-rank-axis">${m0.label}</span>
              <span class="adv-rank-sub">${m0.name}</span>
            </div>
            <button type="button" class="adv-swap-btn" data-adv-swap="0" title="Swap 1st and 2nd priority">&#8644;</button>
            <div class="adv-rank-card axis-${a1}">
              <span class="adv-rank-num">2nd · Mid</span>
              <span class="adv-rank-axis">${m1.label}</span>
              <span class="adv-rank-sub">${m1.name}</span>
            </div>
            <button type="button" class="adv-swap-btn" data-adv-swap="1" title="Swap 2nd and 3rd priority">&#8644;</button>
            <div class="adv-rank-card axis-${a2}">
              <span class="adv-rank-num">3rd · Butt</span>
              <span class="adv-rank-axis">${m2.label}</span>
              <span class="adv-rank-sub">${m2.name}</span>
            </div>
          </div>

          <div class="adv-preset-grid">
            ${PRESETS.map((p) => {
              const active = p.key === key;
              return `
                <button type="button" class="adv-preset-btn ${active ? 'active' : ''}" data-adv-preset="${p.key}">
                  <span class="adv-preset-ord">${formatOrder(p.order)}</span>
                  <span class="adv-preset-tag">${p.tag}</span>
                </button>
              `;
            }).join('')}
          </div>

          <div class="adv-rule-summary">
            <div><strong>${m0.label}</strong> (${m0.desc}) pass through &amp; cap outer corners.</div>
            <div><strong>${m1.label}</strong> (${m1.desc}) butt into ${m0.label}; <strong>${m2.label}</strong> butt into ${m0.label} &amp; ${m1.label}.</div>
          </div>

          ${
            ovCount > 0
              ? `
                <div class="adv-override-row">
                  <span><strong>${ovCount}</strong> per-node override${ovCount === 1 ? '' : 's'} take precedence.</span>
                  <button type="button" class="adv-mini-btn" data-adv-clear-ov="1">Clear All</button>
                </div>
              `
              : ''
          }

          <div class="adv-actions">
            <button type="button" class="adv-reset-btn" data-adv-reset="1" ${isDefault ? 'disabled' : ''}>
              Reset Default (Y &gt; X &gt; Z)
            </button>
          </div>
        </div>

        <div class="adv-section adv-section-stock">
          <div class="adv-sec-head">
            <span class="adv-sec-title">Stock Aluminum Bar Length</span>
            <span class="adv-sec-pill">${lastState.stockBarLengthMm} mm</span>
          </div>
          <p class="adv-sec-desc">
            Any rail longer than this stock length is automatically spliced with a Straight T-Slot Bar Extender (一字条).
          </p>
          <div class="adv-stock-row">
            <input type="number" id="adv-stock-input" class="adv-stock-input" min="300" max="6000" step="50" value="${lastState.stockBarLengthMm}" />
            <span class="adv-stock-unit">mm</span>
            <button type="button" class="adv-mini-btn" data-adv-apply-stock="1">Apply</button>
          </div>
          <div class="adv-stock-presets">
            ${[1000, 1500, 2000, 3000]
              .map(
                (v) =>
                  `<button type="button" class="adv-stock-chip ${lastState.stockBarLengthMm === v ? 'active' : ''}" data-adv-stock-preset="${v}">${v}</button>`
              )
              .join('')}
          </div>
          ${
            lastState.extenderCount > 0
              ? `<div class="adv-stock-status is-active"><strong>${lastState.extenderCount}</strong> inline bar extender${lastState.extenderCount === 1 ? '' : 's'} (一字条) active in this frame.</div>`
              : `<div class="adv-stock-status">All rails fit within ${lastState.stockBarLengthMm} mm stock bars.</div>`
          }
        </div>
      </div>
    `;
  }

  function open() {
    isPanelOpen = true;
    panel.hidden = false;
    renderPanel();
    updateTrigger();
  }

  function close() {
    if (!isPanelOpen) return;
    isPanelOpen = false;
    panel.hidden = true;
    updateTrigger();
  }

  function toggle() {
    if (isPanelOpen) close();
    else open();
  }

  function update(nextState) {
    lastState = {
      frameName: nextState?.frameName || 'Frame 1',
      axisPriority: Array.isArray(nextState?.axisPriority) ? [...nextState.axisPriority] : ['y', 'x', 'z'],
      nodeOverrideCount: Number(nextState?.nodeOverrideCount) || 0,
      stockBarLengthMm: Number(nextState?.stockBarLengthMm) || 2000,
      extenderCount: Number(nextState?.extenderCount) || 0,
    };
    updateTrigger();
    if (isPanelOpen) {
      renderPanel();
    }
  }

  for (const evt of ['pointerdown', 'mousedown', 'dblclick', 'wheel']) {
    panel.addEventListener(evt, (e) => e.stopPropagation());
  }

  panel.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target.closest('[data-adv-close]')) {
      close();
      return;
    }
    const presetBtn = e.target.closest('[data-adv-preset]');
    if (presetBtn) {
      const preset = PRESETS.find((p) => p.key === presetBtn.dataset.advPreset);
      if (preset) onSetGlobalPriority?.(preset.order);
      return;
    }
    const swapBtn = e.target.closest('[data-adv-swap]');
    if (swapBtn) {
      const idx = Number(swapBtn.dataset.advSwap);
      const next = [...lastState.axisPriority];
      if (idx === 0 || idx === 1) {
        [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
        onSetGlobalPriority?.(next);
      }
      return;
    }
    if (e.target.closest('[data-adv-reset]')) {
      onSetGlobalPriority?.(['y', 'x', 'z']);
      return;
    }
    if (e.target.closest('[data-adv-clear-ov]')) {
      onClearNodeOverrides?.();
      return;
    }
    const stockPreset = e.target.closest('[data-adv-stock-preset]');
    if (stockPreset) {
      onSetStockBarLength?.(Number(stockPreset.dataset.advStockPreset));
      return;
    }
    if (e.target.closest('[data-adv-apply-stock]')) {
      const inp = panel.querySelector('#adv-stock-input');
      if (inp) onSetStockBarLength?.(Number(inp.value));
    }
  });

  panel.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && e.target.id === 'adv-stock-input') {
      onSetStockBarLength?.(Number(e.target.value));
    }
  });

  if (triggerBtn) {
    triggerBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    triggerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggle();
    });
  }

  window.addEventListener('pointerdown', (e) => {
    if (!isPanelOpen) return;
    if (panel.contains(e.target)) return;
    if (triggerBtn && triggerBtn.contains(e.target)) return;
    close();
  });

  updateTrigger();

  return {
    open,
    close,
    toggle,
    isOpen: () => isPanelOpen,
    update,
  };
}
