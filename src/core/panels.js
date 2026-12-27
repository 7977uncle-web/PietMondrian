// src/core/panels.js

const round2 = (n) => Math.round(n * 100) / 100;

export const PANEL_MOUNTS = {
  flush: {
    label: 'Flush (0 mm insertion)',
    installStage: 'after-frame',
    hardware: 'panel clips / L-brackets',
    edgeDelta: ({ clearance = 1 }) => -clearance,
  },
  slot: {
    label: 'Slot-inserted',
    installStage: 'during-frame',
    hardware: 'T-slot capture',
    edgeDelta: ({ slotDepth = 5, clearance = 1 }) => slotDepth - clearance,
  },
  overlay: {
    label: 'Surface overlay',
    installStage: 'after-frame',
    hardware: 'T-nuts + face bolts',
    edgeDelta: ({ profile = 20, clearance = 1 }) => profile / 2 - clearance,
  },
};

export function calculatePanelCut(panel, { profile = 20, slotDepth = 5, clearance = 1 } = {}) {
  const modeKey = panel.mount || 'flush';
  const spec = PANEL_MOUNTS[modeKey];

  if (!spec) {
    throw new Error(
      `Unknown mount mode '${modeKey}'. Valid modes: ${Object.keys(PANEL_MOUNTS).join(', ')}.`
    );
  }

  const deltaPerSide = spec.edgeDelta({ profile, slotDepth, clearance });
  const totalDelta = deltaPerSide * 2;
  const cutU = round2(panel.clearOpening.u + totalDelta);
  const cutV = round2(panel.clearOpening.v + totalDelta);

  return {
    id: panel.id,
    kind: panel.kind,
    mount: modeKey,
    mountLabel: spec.label,
    installStage: spec.installStage,
    hardware: spec.hardware,
    axes: panel.clearOpening.axes,
    clearOpening: `${panel.clearOpening.u} x ${panel.clearOpening.v} mm`,
    cutSize: `${cutU} x ${cutV} mm`,
    cutU,
    cutV,
  };
}