// src/ui/wheelNumberInput.js
// Global mouse-wheel scrubbing for every numeric input in the app
// (<input type="number"> and decimal quick-move inputs like #ddh-input).
// Hover any number field and scroll to increment/decrement without zooming the 3D canvas.

let installed = false;

function roundClean(n, decimals = 3) {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function parseNumericValue(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/−/g, '-')
    .replace(/\s+/g, '');
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function getStepForInput(inp, e) {
  const rawStep = inp.getAttribute('step');
  let baseStep = Number(rawStep);
  if (!Number.isFinite(baseStep) || baseStep <= 0) {
    // Quick-move delta input defaults to 10mm per tick; generic number inputs default to 1
    baseStep = inp.id === 'ddh-input' ? 10 : 1;
  }

  if (e.altKey) {
    return baseStep >= 5 ? 1 : roundClean(baseStep / 2, 2);
  }
  if (e.shiftKey) {
    return roundClean(baseStep * 5, 2);
  }
  return baseStep;
}

function formatForInput(inp, val) {
  const clean = roundClean(val, 2);
  if (inp.id === 'ddh-input') {
    if (Math.abs(clean) < 0.05) return '0';
    return clean > 0 ? `+${clean}` : `${clean}`;
  }
  return String(clean);
}

export function installWheelNumberInputs() {
  if (installed) return;
  installed = true;

  document.addEventListener(
    'wheel',
    (e) => {
      const inp = e.target?.closest?.('input[type="number"], input#ddh-input, input[data-wheel-number]');
      if (!inp || inp.disabled || inp.readOnly) return;
      if (Math.abs(e.deltaY) < 0.5) return;

      const cur = parseNumericValue(inp.value);
      if (cur === null) return;

      e.preventDefault();
      e.stopPropagation();

      const dir = e.deltaY < 0 ? 1 : -1;
      const step = getStepForInput(inp, e);
      let next = roundClean(cur + dir * step, 3);

      const minAttr = inp.getAttribute('min');
      const maxAttr = inp.getAttribute('max');
      const minVal = minAttr !== null && minAttr !== '' ? Number(minAttr) : -Infinity;
      const maxVal = maxAttr !== null && maxAttr !== '' ? Number(maxAttr) : Infinity;

      if (Number.isFinite(minVal)) next = Math.max(minVal, next);
      if (Number.isFinite(maxVal)) next = Math.min(maxVal, next);

      if (Math.abs(next - cur) < 1e-6) return;

      inp.value = formatForInput(inp, next);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      if (inp.id !== 'ddh-input') {
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      }
    },
    { passive: false, capture: true }
  );
}
