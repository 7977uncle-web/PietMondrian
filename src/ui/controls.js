// src/ui/controls.js

const round1 = (n) => Math.round(n * 10) / 10;

export function mountFloatingHud(container, callbacks) {
  container.innerHTML = `
    <div id="hud-cell-view">
      <div class="float-head">
        <div>
          <strong id="hud-cell-title">Cell A</strong>
          <span class="muted" style="margin-left:6px; font-size:11px;">Clear Interior (mm)</span>
        </div>
        <span id="hud-cell-outer" class="mono muted" style="font-size:11px;"></span>
      </div>

      <div class="float-dims">
        <label class="dim-w">W
          <input type="number" id="hud-w" min="20" step="10" />
        </label>
        <label class="dim-d">D
          <input type="number" id="hud-d" min="20" step="10" />
        </label>
        <label class="dim-h">H
          <input type="number" id="hud-h" min="20" step="10" />
        </label>
      </div>

      <div id="hud-merge-row" class="merge-list" style="margin-top:8px;" hidden></div>

      <div class="float-actions">
        <button id="hud-btn-split-toggle" class="btn-secondary">Split Guide: Off</button>
        <button id="hud-btn-remove" class="btn-danger">Remove Cell</button>
      </div>
    </div>

    <div id="hud-panel-view" hidden>
      <div class="float-head">
        <strong id="hud-panel-title" style="color:#fde047;">Panel I</strong>
        <button id="hud-btn-close-panel" class="btn-secondary" style="padding:2px 7px; font-size:11px;">Back to Cell</button>
      </div>
      <div id="hud-panel-meta" class="mono muted" style="font-size:11.5px; margin:6px 0 8px;"></div>
      <div class="selected-sheet-actions">
        <select id="hud-panel-mount">
          <option value="flush">Flush (0 mm)</option>
          <option value="slot">Slot (+4 mm)</option>
          <option value="overlay">Overlay</option>
        </select>
        <button id="hud-btn-delete-panel" class="btn-danger">Delete Sheet</button>
      </div>
    </div>

    <div id="hud-error" class="error-banner" style="margin:8px 0 0;" hidden></div>
  `;

  const el = {
    cellView: container.querySelector('#hud-cell-view'),
    cellTitle: container.querySelector('#hud-cell-title'),
    cellOuter: container.querySelector('#hud-cell-outer'),
    inputW: container.querySelector('#hud-w'),
    inputD: container.querySelector('#hud-d'),
    inputH: container.querySelector('#hud-h'),
    mergeRow: container.querySelector('#hud-merge-row'),
    btnSplitToggle: container.querySelector('#hud-btn-split-toggle'),
    btnRemove: container.querySelector('#hud-btn-remove'),

    panelView: container.querySelector('#hud-panel-view'),
    panelTitle: container.querySelector('#hud-panel-title'),
    panelMeta: container.querySelector('#hud-panel-meta'),
    panelMount: container.querySelector('#hud-panel-mount'),
    btnClosePanel: container.querySelector('#hud-btn-close-panel'),
    btnDeletePanel: container.querySelector('#hud-btn-delete-panel'),
    error: container.querySelector('#hud-error'),
  };

  let activePanelId = null;

  const commitDim = (axis, input) => {
    const val = Number(input.value);
    if (!Number.isNaN(val)) callbacks.onResizeCell(axis, val);
  };

  el.inputW.addEventListener('change', () => commitDim('x', el.inputW));
  el.inputD.addEventListener('change', () => commitDim('z', el.inputD));
  el.inputH.addEventListener('change', () => commitDim('y', el.inputH));

  el.mergeRow.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-merge-target]');
    if (btn) callbacks.onMerge(btn.dataset.mergeTarget);
  });

  el.btnSplitToggle.addEventListener('click', () => callbacks.onToggleSplitGuide());
  el.btnRemove.addEventListener('click', () => callbacks.onRemoveCell());

  el.btnClosePanel.addEventListener('click', () => callbacks.onSelectPanel(null));
  el.panelMount.addEventListener('change', () => {
    if (activePanelId) callbacks.onPanelMountChange(activePanelId, el.panelMount.value);
  });
  el.btnDeletePanel.addEventListener('click', () => {
    if (activePanelId) callbacks.onTogglePanel(activePanelId, false);
  });

 function update({ topology, bom, selectedCellId, selectedPanelId, mergeNeighbors, snapMm, showSplitGuide, error, overlayAllowed = true, slotBlockedReason = '' }) {
    const panel = selectedPanelId ? bom.panels.find((p) => p.id === selectedPanelId) : null;
    const cell = !panel && selectedCellId ? topology.cells.find((c) => c.id === selectedCellId) : null;
    activePanelId = panel ? panel.id : null;

    const showCard = Boolean(panel || cell || error);
    container.hidden = !showCard;
    container.style.display = showCard ? '' : 'none';

    if (panel) {
   el.cellView.hidden = true;
   el.panelView.hidden = false;
   container.classList.add('sheet-mode');
   el.panelTitle.textContent = `Panel ${panel.label}`;

   const topoPanel = topology?.panels?.find((p) => p.id === panel.id);
   const clearText =
     typeof panel.clearOpening === 'string'
       ? panel.clearOpening
       : topoPanel?.clearOpening
         ? `${topoPanel.clearOpening.u} × ${topoPanel.clearOpening.v} mm`
         : '';
   const cutText =
     panel.cutSize ||
     (panel.cutU != null && panel.cutV != null
       ? `${panel.cutU} × ${panel.cutV} × ${panel.thickness ?? ''} mm`
       : '');
   const stageText = panel.installStage ? ` · ${panel.installStage}` : '';
   el.panelMeta.innerHTML = `${clearText ? `clear ${clearText}<br/>` : ''}${cutText ? `cut <strong>${cutText}</strong>` : ''}${stageText}`;

   const slotOpt = el.panelMount.querySelector('option[value="slot"]');
   if (slotOpt) {
     if (!slotOpt.dataset.baseLabel) slotOpt.dataset.baseLabel = slotOpt.textContent;
     slotOpt.disabled = Boolean(slotBlockedReason);
     slotOpt.textContent = slotBlockedReason
       ? `Slot (${slotBlockedReason})`
       : slotOpt.dataset.baseLabel;
   }
   const overlayOpt = el.panelMount.querySelector('option[value="overlay"]');
   if (overlayOpt) {
     if (!overlayOpt.dataset.baseLabel) overlayOpt.dataset.baseLabel = overlayOpt.textContent;
     overlayOpt.disabled = !overlayAllowed;
     overlayOpt.textContent = overlayAllowed
       ? overlayOpt.dataset.baseLabel
       : 'Overlay (Exterior only)';
   }

   el.panelMount.value = panel.mount;
 } else if (cell) {
      el.cellView.hidden = false;
      el.panelView.hidden = true;
      container.classList.remove('sheet-mode');

      const b = cell.bounds;
      const p = topology.profile;
      const cw = round1(b.x1 - b.x0 - p);
      const cd = round1(b.z1 - b.z0 - p);
      const ch = round1(b.y1 - b.y0 - p);
      const step = snapMm > 0 ? snapMm : 1;

      el.cellTitle.textContent = `Cell ${cell.label}`;
      el.cellOuter.textContent = `outer ${round1(cw + p * 2)}×${round1(cd + p * 2)}×${round1(ch + p * 2)}`;

      el.inputW.step = String(step);
      el.inputD.step = String(step);
      el.inputH.step = String(step);
      if (document.activeElement !== el.inputW) el.inputW.value = cw;
      if (document.activeElement !== el.inputD) el.inputD.value = cd;
      if (document.activeElement !== el.inputH) el.inputH.value = ch;

      el.btnRemove.disabled = topology.cells.length <= 1;
      el.btnSplitToggle.textContent = showSplitGuide ? 'Split Guide: On' : 'Split Guide: Off';
      el.btnSplitToggle.classList.toggle('btn-active-guide', showSplitGuide);

      if (mergeNeighbors.length > 0) {
        el.mergeRow.hidden = false;
        el.mergeRow.innerHTML = mergeNeighbors
          .map(
            (n) =>
              `<button type="button" class="btn-merge" data-merge-target="${n.cellId}">Merge ${n.label} (${n.direction})</button>`
          )
          .join('');
      } else {
        el.mergeRow.hidden = true;
        el.mergeRow.innerHTML = '';
      }
    } else {
      el.cellView.hidden = true;
      el.panelView.hidden = true;
      container.classList.remove('sheet-mode');
    }

    if (error) {
      el.error.textContent = error;
      el.error.hidden = false;
    } else {
      el.error.hidden = true;
    }
  }

  return { update };
}

export function mountSidebar(container, callbacks) {
  container.innerHTML = `
    <div class="sidebar-header">
      <h1>PietMondrian 3D Studio</h1>
      <p id="dims-subtitle" class="muted"></p>
    </div>

    <section class="card">
      <h2>Cabinet Size (mm)</h2>
      <div class="dim-grid">
        <label>W <input type="number" id="dim-w" min="60" max="5000" step="10" /></label>
        <label>D <input type="number" id="dim-d" min="60" max="5000" step="10" /></label>
        <label>H <input type="number" id="dim-h" min="60" max="5000" step="10" /></label>
        <label>Profile
          <select id="dim-profile">
            <option value="20">2020</option>
            <option value="30">3030</option>
            <option value="40">4040</option>
          </select>
        </label>
      </div>
      <div class="btn-row-2" style="margin-top:8px;">
        <button id="btn-apply-dims" class="btn-primary">Apply Size</button>
        <button id="btn-undo" class="btn-secondary">Undo</button>
      </div>
      <div id="warning-banner" class="warning-banner" style="margin-top:8px; margin-bottom:0;" hidden></div>
    </section>

    <section class="card">
      <div class="card-head-row">
        <h2>Split Cell</h2>
        <label class="inline-toggle">
          <input type="checkbox" id="toggle-preview" /> Show Split Plane
        </label>
      </div>

      <div class="field">
        <label for="cell-select">Selected Cell</label>
        <select id="cell-select"></select>
      </div>

      <div class="field">
        <label>Partition Axis</label>
        <div class="seg-group" id="axis-group">
          <button type="button" data-axis="x">X · Wall</button>
          <button type="button" data-axis="y">Y · Shelf</button>
          <button type="button" data-axis="z">Z · Depth</button>
        </div>
      </div>

      <div class="field">
        <div class="field-row">
          <label for="split-ratio">Split Position</label>
          <span id="ratio-readout" class="mono">50%</span>
        </div>
        <input type="range" id="split-ratio" min="5" max="95" step="0.5" value="50" />
        <div id="bay-preview" class="muted mono" style="font-size:11px; margin-top:4px;"></div>
      </div>

      <div class="split-opts-grid">
        <label>Snap Increment
          <select id="snap-select">
            <option value="0">Free (no snap)</option>
            <option value="1">1 mm</option>
            <option value="5">5 mm (0.5 cm)</option>
            <option value="10" selected>10 mm (1 cm)</option>
            <option value="50">50 mm (5 cm)</option>
          </select>
        </label>
        <label>Panel Mount
          <select id="split-mount">
            <option value="flush">Flush (0 mm)</option>
            <option value="slot">Slot (+4 mm)</option>
            <option value="overlay">Overlay</option>
            <option value="none">None (open frame)</option>
          </select>
        </label>
      </div>

      <div class="btn-row-2">
        <button id="btn-split" class="btn-primary">Split Cell</button>
        <button id="btn-reset-model" class="btn-danger">Clear All</button>
      </div>
    </section>

    <section class="card">
      <h2>View Controls</h2>
      <div class="controls">
        <label><input type="checkbox" id="toggle-extrusions" checked /> Extrusions</label>
        <label><input type="checkbox" id="toggle-panels" checked /> Panels</label>
        <label><input type="checkbox" id="toggle-xray" /> X-Ray</label>
        <label><input type="checkbox" id="toggle-labels" checked /> Labels</label>
        <label><input type="checkbox" id="toggle-dims" checked /> 3D Dims</label>
        <button id="btn-reset-cam" class="btn-secondary">Reset View</button>
      </div>
    </section>

    <section class="card">
      <div class="card-head-row">
        <h2 id="bom-bars-title">Extrusion Cut List</h2>
        <button type="button" id="btn-open-bom-modal" class="btn-secondary" style="padding:3px 8px; font-size:11px;" title="Open full Workshop BOM &amp; Cut List (Ctrl+B)">Full BOM</button>
      </div>
      <pre id="bom-extrusions" class="bom-pre"></pre>
    </section>

    <section class="card">
      <h2 id="bom-panels-title">Active Panels</h2>
      <div id="panel-list" class="panel-list"></div>

      <div id="open-slots-wrap" style="margin-top:12px;" hidden>
        <h2 id="open-slots-title" style="margin-bottom:6px;">Open Frame Openings (No Panel)</h2>
        <div id="open-slots-list" class="panel-list"></div>
      </div>
    </section>
  `;

  const el = {
    subtitle: container.querySelector('#dims-subtitle'),
    dimW: container.querySelector('#dim-w'),
    dimD: container.querySelector('#dim-d'),
    dimH: container.querySelector('#dim-h'),
    dimProfile: container.querySelector('#dim-profile'),
    btnApplyDims: container.querySelector('#btn-apply-dims'),
    btnUndo: container.querySelector('#btn-undo'),
    warningBanner: container.querySelector('#warning-banner'),
    chkPreview: container.querySelector('#toggle-preview'),
    cellSelect: container.querySelector('#cell-select'),
    axisButtons: [...container.querySelectorAll('#axis-group button')],
    ratioSlider: container.querySelector('#split-ratio'),
    ratioReadout: container.querySelector('#ratio-readout'),
    bayPreview: container.querySelector('#bay-preview'),
    snapSelect: container.querySelector('#snap-select'),
    mountSelect: container.querySelector('#split-mount'),
    btnSplit: container.querySelector('#btn-split'),
    btnResetModel: container.querySelector('#btn-reset-model'),
    chkExtrusions: container.querySelector('#toggle-extrusions'),
    chkPanels: container.querySelector('#toggle-panels'),
    chkXray: container.querySelector('#toggle-xray'),
    chkLabels: container.querySelector('#toggle-labels'),
    chkDims: container.querySelector('#toggle-dims'),
    btnResetCam: container.querySelector('#btn-reset-cam'),
    btnOpenBomModal: container.querySelector('#btn-open-bom-modal'),
    bomBarsTitle: container.querySelector('#bom-bars-title'),
    bomExtrusions: container.querySelector('#bom-extrusions'),
    bomPanelsTitle: container.querySelector('#bom-panels-title'),
    panelList: container.querySelector('#panel-list'),
    openSlotsWrap: container.querySelector('#open-slots-wrap'),
    openSlotsTitle: container.querySelector('#open-slots-title'),
    openSlotsList: container.querySelector('#open-slots-list'),
  };

  el.btnApplyDims.addEventListener('click', () => {
    callbacks.onApplyDims({
      width: Number(el.dimW.value),
      depth: Number(el.dimD.value),
      height: Number(el.dimH.value),
      profile: Number(el.dimProfile.value),
    });
  });

  el.btnUndo.addEventListener('click', () => callbacks.onUndo());

  el.cellSelect.addEventListener('change', () => {
    callbacks.onSelectCell(el.cellSelect.value);
  });

  el.axisButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      callbacks.onPreviewChange({ axis: btn.dataset.axis, showGuide: true });
    });
  });

  el.ratioSlider.addEventListener('input', () => {
    callbacks.onPreviewChange({ ratio: Number(el.ratioSlider.value) / 100, applySnap: true, showGuide: true });
  });

  el.snapSelect.addEventListener('change', () => {
    callbacks.onSnapChange(Number(el.snapSelect.value));
  });

  el.mountSelect.addEventListener('change', () => {
    callbacks.onPreviewChange({ mount: el.mountSelect.value });
  });

  el.btnSplit.addEventListener('click', () => callbacks.onSplit());
  el.btnResetModel.addEventListener('click', () => callbacks.onResetModel());

  const syncView = () =>
    callbacks.onViewChange({
      extrusions: el.chkExtrusions.checked,
      panels: el.chkPanels.checked,
      xray: el.chkXray.checked,
      preview: el.chkPreview.checked,
      labels: el.chkLabels.checked,
      dimLabels: el.chkDims.checked,
    });

  el.chkExtrusions.addEventListener('change', syncView);
  el.chkPanels.addEventListener('change', syncView);
  el.chkXray.addEventListener('change', syncView);
  el.chkPreview.addEventListener('change', syncView);
  el.chkLabels.addEventListener('change', syncView);
  el.chkDims.addEventListener('change', syncView);
  el.btnResetCam.addEventListener('click', () => callbacks.onResetCamera());
  el.btnOpenBomModal?.addEventListener('click', () => callbacks.onOpenBom?.());

  el.panelList.addEventListener('change', (e) => {
    const select = e.target.closest('select[data-panel-id]');
    if (select) callbacks.onPanelMountChange(select.dataset.panelId, select.value);
  });

  el.panelList.addEventListener('click', (e) => {
    const delBtn = e.target.closest('button[data-delete-panel]');
    if (delBtn) {
      callbacks.onTogglePanel(delBtn.dataset.deletePanel, false);
      return;
    }
    if (e.target.closest('select')) return;
    const card = e.target.closest('[data-select-panel]');
    if (card) callbacks.onSelectPanel(card.dataset.selectPanel);
  });

  el.openSlotsList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-add-panel]');
    if (btn) callbacks.onTogglePanel(btn.dataset.addPanel, true);
  });

  function updatePreviewReadout(topology, selectedCellId, preview, showSplitGuide) {
    const pct = round1(preview.ratio * 100);
    el.ratioReadout.textContent = `${pct}%`;
    el.ratioSlider.value = String(pct);
    el.mountSelect.value = preview.mount;
    if (typeof showSplitGuide === 'boolean') el.chkPreview.checked = showSplitGuide;

    el.axisButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.axis === preview.axis);
    });

    const cell = topology.cells.find((c) => c.id === selectedCellId);
    if (!cell) {
      el.bayPreview.textContent = '';
      return;
    }

    const b = cell.bounds;
    const p = topology.profile;
    const minK = `${preview.axis}0`;
    const maxK = `${preview.axis}1`;
    const span = b[maxK] - b[minK];
    const coord = b[minK] + span * preview.ratio;
    const clearA = round1(coord - b[minK] - p);
    const clearB = round1(b[maxK] - coord - p);
    const minClear = p;
    const valid = clearA >= minClear && clearB >= minClear;

    el.bayPreview.textContent = valid
      ? `Clear bays: ${clearA} mm  |  ${clearB} mm`
      : `Too narrow (${Math.min(clearA, clearB)} mm < ${minClear} mm min)`;
    el.bayPreview.style.color = valid ? '#94a3b8' : '#f87171';
    el.btnSplit.disabled = !valid;
  }

  function update({
    topology,
    bom,
    selectedCellId,
    selectedPanelId,
    preview,
    showSplitGuide,
    snapMm,
    canUndo,
  }) {
    const { width, depth, height } = topology.bounds;
    el.subtitle.textContent = `${round1(width)}W × ${round1(depth)}D × ${round1(height)}H mm (${topology.profile}${topology.profile})`;

    if (document.activeElement !== el.dimW) el.dimW.value = round1(width);
    if (document.activeElement !== el.dimD) el.dimD.value = round1(depth);
    if (document.activeElement !== el.dimH) el.dimH.value = round1(height);
    el.dimProfile.value = String(topology.profile);
    el.snapSelect.value = String(snapMm);
    el.chkPreview.checked = showSplitGuide;

    if (topology.warnings && topology.warnings.length > 0) {
      el.warningBanner.textContent = topology.warnings.join(' ');
      el.warningBanner.hidden = false;
    } else {
      el.warningBanner.hidden = true;
    }

    el.cellSelect.innerHTML = topology.cells
      .map((c) => {
        const b = c.bounds;
        const p = topology.profile;
        const w = round1(b.x1 - b.x0 - p);
        const h = round1(b.y1 - b.y0 - p);
        const d = round1(b.z1 - b.z0 - p);
        const sel = c.id === selectedCellId ? 'selected' : '';
        return `<option value="${c.id}" ${sel}>Cell ${c.label} (${w}W × ${d}D × ${h}H clear)</option>`;
      })
      .join('');

    updatePreviewReadout(topology, selectedCellId, preview, showSplitGuide);
    el.btnUndo.disabled = !canUndo;

    el.bomBarsTitle.textContent = `Extrusion Cut List (${bom.totalBars} bars · ${bom.totalMeters} m)`;
    el.bomExtrusions.textContent = bom.extrusions
      .map(
        (g) =>
          `${String(g.qty).padStart(2)}x  ${g.profile} @ ${String(g.cutLength).padStart(4)} mm  (${g.roles.join(', ')})`
      )
      .join('\n');

    el.bomPanelsTitle.textContent = `Active Panels (${bom.panels.length})`;
    if (bom.panels.length === 0) {
      el.panelList.innerHTML = `<div class="muted" style="font-size:12px;">No active panels.</div>`;
    } else {
      el.panelList.innerHTML = bom.panels
        .map((p) => {
          const clearTxt =
            typeof p.clearOpening === 'string'
              ? p.clearOpening
              : p.clearU != null && p.clearV != null
                ? `${p.clearU} × ${p.clearV} mm`
                : '';
          const cutTxt =
            p.cutSize ||
            (p.cutU != null && p.cutV != null
              ? `${p.cutU} × ${p.cutV} × ${p.thickness ?? ''} mm`
              : '');
          const isUnassigned = p.category === 'unassigned' || p.materialId === 'unassigned';
          const matTxt = isUnassigned
            ? `<span style="color:#fbbf24;">Unassigned (${p.thickness ?? 5} mm)</span>`
            : `<span style="color:#cbd5e1;">${p.materialName || 'Assigned'} · ${p.thickness} mm</span>`;
          return `
          <div class="panel-card mount-${p.mount} ${p.id === selectedPanelId ? 'is-selected' : ''}" data-select-panel="${p.id}">
            <div class="panel-card-top">
              <strong>Panel ${p.label}</strong>
              <div class="panel-actions">
                <select data-panel-id="${p.id}">
                  <option value="flush" ${p.mount === 'flush' ? 'selected' : ''}>Flush</option>
                  <option value="slot" ${p.mount === 'slot' ? 'selected' : ''}>Slot</option>
                  <option value="overlay" ${p.mount === 'overlay' ? 'selected' : ''}>Overlay</option>
                </select>
                <button type="button" class="btn-icon-del" data-delete-panel="${p.id}" title="Remove panel (keep frame)">Delete</button>
              </div>
            </div>
            <div class="mono panel-meta">
              clear ${clearTxt} → cut <strong>${cutTxt}</strong><br/>
              ${matTxt}
            </div>
          </div>`;
        })
        .join('');
    }

    if (bom.openSlots.length > 0) {
      el.openSlotsWrap.hidden = false;
      el.openSlotsTitle.textContent = `Open Frame Openings (${bom.openSlots.length})`;
      el.openSlotsList.innerHTML = bom.openSlots
        .map((p) => {
          const clearTxt =
            typeof p.clearOpening === 'string'
              ? p.clearOpening
              : p.clearU != null && p.clearV != null
                ? `${p.clearU} × ${p.clearV} mm`
                : '';
          return `
          <div class="panel-card open-slot">
            <div class="panel-card-top">
              <span class="muted"><strong>Panel ${p.label}</strong></span>
              <button type="button" class="btn-icon-add" data-add-panel="${p.id}">+ Add Panel</button>
            </div>
            <div class="mono panel-meta">open frame · clear ${clearTxt}</div>
          </div>`;
        })
        .join('');
    } else {
      el.openSlotsWrap.hidden = true;
      el.openSlotsList.innerHTML = '';
    }
  }

  return { update, updatePreviewReadout };
}