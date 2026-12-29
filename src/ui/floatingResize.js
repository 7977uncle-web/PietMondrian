// src/ui/floatingResize.js
// Adds manual edge & corner resize handles to floating inspector cards
// (.rail-insp, .panel-insp, .floating-hud) anchored in the 3D viewport.

const HANDLE_DIRS = ['e', 'n', 's', 'ne', 'se'];

export function attachFloatingResizer(cardEl, parentEl, { minW = 240, minH = 150 } = {}) {
  let resize = null;

  function ensureHandles() {
    for (const dir of HANDLE_DIRS) {
      if (cardEl.querySelector(`.float-resize-${dir}`)) continue;
      const h = document.createElement('div');
      h.className = `float-resize float-resize-${dir}`;
      h.dataset.floatResize = dir;
      h.title = 'Drag to resize';
      cardEl.appendChild(h);
    }
  }

  cardEl.addEventListener(
    'pointerdown',
    (e) => {
      const handle = e.target.closest('[data-float-resize]');
      if (!handle || e.button !== 0) return;
      if (cardEl.classList.contains('is-collapsed')) return;

      e.preventDefault();
      e.stopPropagation();

      const pRect = parentEl.getBoundingClientRect();
      const rect = cardEl.getBoundingClientRect();
      const isBottomAnchored = cardEl.style.bottom !== 'auto' && cardEl.dataset.userDragged !== '1';

      resize = {
        dir: handle.dataset.floatResize,
        startX: e.clientX,
        startY: e.clientY,
        startW: rect.width,
        startH: rect.height,
        startLeft: rect.left - pRect.left,
        startTop: rect.top - pRect.top,
        isBottomAnchored,
      };
      cardEl.classList.add('is-resized');
    },
    true
  );

  window.addEventListener('pointermove', (e) => {
    if (!resize) return;
    const pRect = parentEl.getBoundingClientRect();
    const pad = 12;
    const dx = e.clientX - resize.startX;
    const dy = e.clientY - resize.startY;
    const maxW = Math.max(minW, pRect.width - resize.startLeft - pad);
    const maxH = Math.max(minH, pRect.height - pad * 2);

    let nextW = resize.startW;
    let nextH = resize.startH;
    let nextTop = resize.startTop;

    if (resize.dir.includes('e')) {
      nextW = Math.max(minW, Math.min(maxW, resize.startW + dx));
    }
    if (resize.dir.includes('s')) {
      const availS = Math.max(minH, pRect.height - resize.startTop - pad);
      nextH = Math.max(minH, Math.min(availS, resize.startH + dy));
      if (resize.isBottomAnchored) {
        cardEl.style.bottom = 'auto';
        cardEl.style.top = `${Math.round(resize.startTop)}px`;
        cardEl.dataset.userDragged = '1';
      }
    }
    if (resize.dir.includes('n')) {
      if (resize.isBottomAnchored) {
        nextH = Math.max(minH, Math.min(maxH, resize.startH - dy));
      } else {
        const bottomEdge = resize.startTop + resize.startH;
        nextTop = Math.max(pad, Math.min(bottomEdge - minH, resize.startTop + dy));
        nextH = bottomEdge - nextTop;
        cardEl.style.top = `${Math.round(nextTop)}px`;
      }
    }

    cardEl.style.width = `${Math.round(nextW)}px`;
    if (resize.dir.includes('n') || resize.dir.includes('s')) {
      cardEl.style.height = `${Math.round(nextH)}px`;
    }
  });

  window.addEventListener('pointerup', () => {
    resize = null;
  });

  ensureHandles();
  return { ensureHandles };
}
