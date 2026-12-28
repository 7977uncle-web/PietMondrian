// src/ui/panelInspector.js
import {
  PANEL_MATERIALS,
  calculatePanelCut,
  resolveOverlayLayouts,
  getMaxSlotThickness,
} from '../core/panels.js';

let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .panel-insp {
      position: absolute;
      bottom: 44px;
      left: 12px;
      z-index: 460;
      width: 268px;
      background: rgba(15, 23, 42, 0.95);
      border: 1px solid #facc15;
      border-radius: 10px;
      padding: 8px 10px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
      color: #e2e8f0;
      font-size: 12px;
      backdrop-filter: blur(8px);
      user-select: none;
    }
    .panel-insp[hidden] { display: none; }
    .pi-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 6px;
      margin-bottom: 7px;
      border-bottom: 1px solid #263042;
      font-weight: 600;
      color: #fef08a;
      cursor: grab;
    }
    .pi-head:active { cursor: grabbing; }
    .pi-close {
      background: transparent;
      border: none;
      color: #94a3b8;
      font-size: 15px;
      cursor: pointer;
      padding: 0 4px;
    }
    .pi-close:hover { color: #fff; }
    .pi-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
      font-size: 11px;
      color: #cbd5e1;
    }
    .pi-row select, .pi-row input {
      width: 158px;
      padding: 4px 6px;
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 5px;
      color: #f8fafc;
      font-size: 11px;
    }
    .pi-row input[type="number"] {
      width: 78px;
      font-family: ui-monospace, Consolas, monospace;
    }
    .pi-cut {
      font-family: ui-monospace, Consolas, monospace;
      font-size: 11px;
      color: #7dd3fc;
      background: #0f172a;
      border: 1px solid #1e293b;
      border-radius: 6px;
      padding: 5px 7px;
      margin-bottom: 7px;
    }
    .pi-warn {
      margin-bottom: 7px;
      padding: 5px 7px;
      border-radius: 6px;
      background: rgba(239, 68, 68, 0.22);
      border: 1px solid rgba(248, 113, 113, 0.6);
      color: #fecaca;
      font-size: 11px;
    }
    .pi-merge-wrap {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin-bottom: 7px;
    }
    .pi-btn {
      width: 100%;
      padding: 5px 8px;
      border-radius: 6px;
      border: 1px solid #334155;
      background: #1e293b;
      color: #e2e8f0;
      font-size: 11px;
      cursor: pointer;
      text-align: left;
    }
    .pi-btn:hover { background: #293548; color: #fff; }
    .pi-btn.merge { border-color: #34d399; color: #a7f3d0; }
    .pi-btn.merge:hover { background: rgba(16, 185, 129, 0.22); }
    .pi-btn.del { border-color: rgba(248, 113, 113, 0.5); color: #fca5a5; text-align: center; }
    .pi-btn.del:hover { background: rgba(239, 68, 68, 0.22); }
  `;
  document.head.appendChild(style);
}

function buildMaterialOptions(selectedId) {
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
          (m) => `<option value="${m.id}" ${m.id === selectedId ? 'selected' : ''}>${m.name}</option>`
        )
        .join('')}</optgroup>`;
    })
    .join('');
}

export function mountPanelInspector(
  parentEl,
  { onSetMaterial, onSetMount, onMergeOverlay, onDeletePanel, onClose }
) {
  injectStyles();

  const el = document.createElement('div');
  el.className = 'panel-insp';
  el.hidden = true;
  parentEl.appendChild(el);

  let currentPanelId = null;
  let drag = null;

  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (e.button !== 0 || !e.target.closest('.pi-head')) return;
    if (e.target.closest('button')) return;
    const pRect = parentEl.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    e.preventDefault();
    el.style.bottom = 'auto';
    el.style.left = `${rect.left - pRect.left}px`;
    el.style.top = `${rect.top - pRect.top}px`;
    drag = { offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top };
  });

  el.addEventListener('pointerup', (e) => {
    drag = null;
    e.stopPropagation();
  });
  el.addEventListener('dblclick', (e) => e.stopPropagation());
  el.addEventListener('keydown', (e) => e.stopPropagation());

  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const pRect = parentEl.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const left = Math.max(pad, Math.min(pRect.width - rect.width - pad, e.clientX - pRect.left - drag.offsetX));
    const top = Math.max(pad, Math.min(pRect.height - rect.height - pad, e.clientY - pRect.top - drag.offsetY));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  });

  window.addEventListener('pointerup', () => {
    drag = null;
  });

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!currentPanelId) return;
    if (e.target.closest('.pi-close')) {
      onClose?.();
      return;
    }
    const mergeBtn = e.target.closest('[data-merge-overlay]');
    if (mergeBtn) {
      onMergeOverlay?.(currentPanelId, mergeBtn.dataset.mergeOverlay);
      return;
    }
    if (e.target.closest('[data-pi-delete]')) {
      onDeletePanel?.(currentPanelId);
    }
  });

  el.addEventListener('change', (e) => {
    if (!currentPanelId) return;
    if (e.target.id === 'pi-mat') {
      onSetMaterial?.(currentPanelId, { materialId: e.target.value });
    } else if (e.target.id === 'pi-thick') {
      const t = Number(e.target.value);
      if (Number.isFinite(t) && t >= 1) onSetMaterial?.(currentPanelId, { thickness: t });
    } else if (e.target.id === 'pi-mount') {
      onSetMount?.(currentPanelId, e.target.value);
    }
  });

  return {
   update({ topology, selectedPanelId, mergeableOverlays = [], overlayAllowed = true, slotBlockedReason = '', validation = null, slotDepth = 5, clearance = 1 }) {
      const panel = selectedPanelId
        ? topology?.panels.find((p) => p.id === selectedPanelId && p.enabled !== false)
        : null;

      if (!panel) {
        currentPanelId = null;
        el.hidden = true;
        return;
      }

      currentPanelId = panel.id;
      const overlayLayouts = resolveOverlayLayouts(topology, { clearance });
      const cut = calculatePanelCut(panel, { topology, profile: topology.profile, slotDepth, clearance, overlayLayouts });
      const maxSlot = getMaxSlotThickness(topology.profile);
      const slotReason = slotBlockedReason || (cut.thickness > maxSlot + 0.01 ? `max ${maxSlot}mm` : '');
   const slotDisabled = Boolean(slotReason);
      const clashes = (validation?.bracePanelCollisions || []).filter((c) => c.panelId === panel.id);

      el.innerHTML = `
        <div class="pi-head" title="Drag to move">
          <span>⋮⋮ Panel ${panel.label || panel.id}</span>
          <button type="button" class="pi-close" title="Close">×</button>
        </div>
        <div class="pi-cut">
          Cut: ${cut.cutU} × ${cut.cutV} × ${cut.thickness} mm
          ${panel.mount === 'overlay' ? `<br/>Mounting rails: ${cut.claimedRails}/4` : ''}
        </div>
        ${clashes.length > 0 ? `<div class="pi-warn">⚠ ${clashes.length} brace clash(es) — use Auto-Fix or switch corners to Insertion.</div>` : ''}
        <div class="pi-row">
          <span>Material</span>
          <select id="pi-mat">${buildMaterialOptions(cut.materialId)}</select>
        </div>
        <div class="pi-row">
          <span>Thickness (mm)</span>
          <input id="pi-thick" type="number" min="1" max="40" step="0.5" value="${cut.thickness}" />
        </div>
        <div class="pi-row">
          <span>Mount</span>
          <select id="pi-mount">
            <option value="slot" ${panel.mount === 'slot' ? 'selected' : ''} ${slotDisabled ? 'disabled' : ''}>
           Slot ${slotDisabled ? `(${slotReason})` : ''}
         </option>
            <option value="flush" ${panel.mount === 'flush' ? 'selected' : ''}>Flush (Inside)</option>
           <option value="overlay" ${panel.mount === 'overlay' ? 'selected' : ''} ${!overlayAllowed ? 'disabled' : ''}>
           Overlay ${overlayAllowed ? '(Exterior)' : '(Exterior only)'}
         </option>
          </select>
        </div>
        ${mergeableOverlays.length > 0 ? `
          <div class="pi-merge-wrap">
            ${mergeableOverlays
              .map(
                (m) => `<button type="button" class="pi-btn merge" data-merge-overlay="${m.panelId}">⊕ Merge Overlay with Panel ${m.label}</button>`
              )
              .join('')}
          </div>` : ''}
        <button type="button" class="pi-btn del" data-pi-delete="1">Hide / Delete Sheet</button>
      `;

      el.hidden = false;
    },
  };
}