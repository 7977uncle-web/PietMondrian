// src/ui/icons.js
// Unified 1.25px geometric inline SVG icon set for PietMondrian Pure Swiss UI.
// Zero unicode glyph substitutes anywhere in the interface.

const svg = (paths, size = 14) =>
  `<svg class="sw-ico" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${paths}</svg>`;

export const ICONS = {
  undo: svg('<path d="M4 6.5H10.5C12.2 6.5 13.5 7.8 13.5 9.5C13.5 11.2 12.2 12.5 10.5 12.5H7.5"/><path d="M6.5 4L3.8 6.5L6.5 9"/>'),
  redo: svg('<path d="M12 6.5H5.5C3.8 6.5 2.5 7.8 2.5 9.5C2.5 11.2 3.8 12.5 5.5 12.5H8.5"/><path d="M9.5 4L12.2 6.5L9.5 9"/>'),
  split: svg('<path d="M8 2V14"/><path d="M2 5H5.5"/><path d="M10.5 5H14"/><path d="M2 11H5.5"/><path d="M10.5 11H14"/>'),
  merge: svg('<rect x="2.5" y="3" width="11" height="10"/><path d="M5.5 8H10.5"/><path d="M8 5.5V10.5"/>'),
  copy: svg('<rect x="5.5" y="5.5" width="8" height="8"/><path d="M3.5 10.5H2.5V2.5H10.5V3.5"/>'),
  paste: svg('<rect x="3.5" y="3.5" width="9" height="10.5"/><path d="M6 2H10V4.5H6Z"/>'),
  settings: svg('<circle cx="8" cy="8" r="2.2"/><path d="M8 2V3.8M8 12.2V14M2 8H3.8M12.2 8H14M3.7 3.7L5 5M11 11L12.3 12.3M12.3 3.7L11 5M5 11L3.7 12.3"/>'),
  joints: svg('<path d="M3 13V5H11"/><path d="M6 13V8H11"/><path d="M11 5V8"/><path d="M3 13H6"/>'),
  bom: svg('<rect x="2.5" y="2.5" width="11" height="11"/><path d="M5 6H11M5 8.5H11M5 11H8.5"/>'),
  plus: svg('<path d="M8 3V13M3 8H13"/>'),
  minus: svg('<path d="M3 8H13"/>'),
  close: svg('<path d="M4 4L12 12M12 4L4 12"/>'),
  trash: svg('<path d="M3 4.5H13"/><path d="M6 4.5V2.5H10V4.5"/><path d="M4.5 4.5L5 13.5H11L11.5 4.5"/>'),
  cut: svg('<path d="M2.5 8H13.5"/><path d="M8 2.5V13.5" stroke-dasharray="2 2"/>'),
  fullLine: svg('<path d="M2.5 8H13.5"/><path d="M4.8 5.5L2.3 8L4.8 10.5M11.2 5.5L13.7 8L11.2 10.5"/>'),
  cap: svg('<path d="M3 4H13"/><path d="M8 6.5V13.5"/><path d="M5.5 9L8 6.5L10.5 9"/>'),
  reset: svg('<path d="M3.5 8A4.5 4.5 0 1 1 4.8 11.2"/><path d="M3.5 4.5V8H7"/>'),
  pin: svg('<path d="M5.5 2.5H10.5L10 6.5L12 8.5V10H8.75V14H7.25V10H4V8.5L6 6.5L5.5 2.5Z"/>', 12),
  grip: svg('<circle cx="5.5" cy="4.5" r="0.8" fill="currentColor" stroke="none"/><circle cx="10.5" cy="4.5" r="0.8" fill="currentColor" stroke="none"/><circle cx="5.5" cy="8" r="0.8" fill="currentColor" stroke="none"/><circle cx="10.5" cy="8" r="0.8" fill="currentColor" stroke="none"/><circle cx="5.5" cy="11.5" r="0.8" fill="currentColor" stroke="none"/><circle cx="10.5" cy="11.5" r="0.8" fill="currentColor" stroke="none"/>', 12),
  back: svg('<path d="M10.5 3.5L6 8L10.5 12.5"/>', 12),
  chevronRight: svg('<path d="M6 3.5L10.5 8L6 12.5"/>', 11),
  snap: svg('<circle cx="8" cy="8" r="4.5"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/>'),
  sidebar: svg('<rect x="2" y="2.5" width="12" height="11"/><path d="M10 2.5V13.5"/>'),
  check: svg('<path d="M3 8.2L6.3 11.5L13 4.5"/>', 12),
};

export function domainDot(kind) {
  return `<span class="sw-dot sw-dot-${kind}" aria-hidden="true"></span>`;
}
