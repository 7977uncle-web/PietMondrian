// src/ui/customSelect.js
// Global custom Swiss dropdown menu for every <select> in the app.
// Replaces native OS popups (which force full-width royal-blue hover bars)
// with a clean inset, mild tone-matched menu + checkmark indicator.

const CHECK_SVG = `<svg class="sw-select-check" width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2.5 7.3L5.6 10.4L11.5 3.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="square" stroke-linejoin="miter"/></svg>`;

function detectTone(selectEl) {
  if (!selectEl) return 'neutral';
  if (
    selectEl.closest(
      '.tone-panel, .panel-insp, .floating-hud.sheet-mode, .bom-mat-cell, .bom-bulk-mat, .panel-card'
    )
  ) {
    return 'panel';
  }
  if (selectEl.closest('.tone-rail, .rail-insp, .ctx-menu.rail-mode')) {
    return 'rail';
  }
  if (
    selectEl.closest(
      '.tone-cell, .floating-hud:not(.sheet-mode), .ctx-menu:not(.node-mode):not(.rail-mode)'
    )
  ) {
    return 'cell';
  }
  return 'neutral';
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let installed = false;

export function installCustomSelects() {
  if (installed) return;
  installed = true;

  const menu = document.createElement('div');
  menu.className = 'sw-select-menu';
  menu.setAttribute('role', 'listbox');
  menu.hidden = true;
  document.body.appendChild(menu);

  let activeSelect = null;
  let highlightedIdx = -1;

  // Prevent any click/pointer/wheel inside the dropdown from touching 3D canvas or closing context menus
  for (const evt of ['pointerdown', 'mousedown', 'click', 'dblclick', 'wheel']) {
    menu.addEventListener(evt, (e) => e.stopPropagation());
  }

  function getEnabledItems() {
    return [...menu.querySelectorAll('.sw-select-opt:not(.is-disabled)')];
  }

  function setHighlight(nextIdx, scrollIntoView = false) {
    const items = getEnabledItems();
    items.forEach((el) => el.classList.remove('is-hover'));
    if (items.length === 0) {
      highlightedIdx = -1;
      return;
    }
    highlightedIdx = Math.max(0, Math.min(items.length - 1, nextIdx));
    const target = items[highlightedIdx];
    target.classList.add('is-hover');
    if (scrollIntoView) {
      target.scrollIntoView({ block: 'nearest' });
    }
  }

  function close(restoreFocus = false) {
    if (!activeSelect) return;
    const prev = activeSelect;
    prev.classList.remove('is-open');
    activeSelect = null;
    highlightedIdx = -1;
    menu.hidden = true;
    menu.innerHTML = '';
    if (restoreFocus && document.contains(prev)) {
      prev.focus();
    }
  }

  function commitValue(value) {
    if (!activeSelect) return;
    const target = activeSelect;
    const changed = target.value !== value;
    target.value = value;
    close(true);
    if (changed) {
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function positionMenu(selectEl) {
    const rect = selectEl.getBoundingClientRect();
    const pad = 8;
    const minW = Math.max(rect.width, 148);
    menu.style.minWidth = `${Math.round(minW)}px`;
    menu.style.maxWidth = `${Math.min(340, window.innerWidth - pad * 2)}px`;
    menu.style.left = '0px';
    menu.style.top = '0px';
    menu.hidden = false;

    const mRect = menu.getBoundingClientRect();
    let left = rect.left;
    if (left + mRect.width > window.innerWidth - pad) {
      left = Math.max(pad, rect.right - mRect.width);
    }
    left = Math.max(pad, left);

    const spaceBelow = window.innerHeight - rect.bottom - pad;
    const spaceAbove = rect.top - pad;
    let top;
    if (spaceBelow >= mRect.height || spaceBelow >= spaceAbove) {
      top = rect.bottom + 4;
      menu.style.maxHeight = `${Math.max(120, Math.min(300, spaceBelow - 4))}px`;
    } else {
      const avail = Math.max(120, Math.min(300, spaceAbove - 4));
      menu.style.maxHeight = `${avail}px`;
      const finalH = Math.min(mRect.height, avail);
      top = Math.max(pad, rect.top - finalH - 4);
    }

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function open(selectEl) {
    if (!selectEl || selectEl.disabled) return;
    if (activeSelect === selectEl) {
      close(true);
      return;
    }
    if (activeSelect) close(false);

    activeSelect = selectEl;
    activeSelect.classList.add('is-open');
    menu.dataset.tone = detectTone(selectEl);

    const selectedVal = selectEl.value;
    const htmlParts = [];

    const renderOption = (opt) => {
      const isSelected = opt.value === selectedVal && opt.selected;
      const isDisabled = opt.disabled;
      return `
        <button
          type="button"
          class="sw-select-opt${isSelected ? ' is-selected' : ''}${isDisabled ? ' is-disabled' : ''}"
          role="option"
          aria-selected="${isSelected ? 'true' : 'false'}"
          data-val="${escapeHtml(opt.value)}"
          ${isDisabled ? 'disabled' : ''}
        >
          <span class="sw-select-opt-label">${escapeHtml(opt.textContent.trim())}</span>
          ${isSelected ? CHECK_SVG : '<span class="sw-select-check-spacer"></span>'}
        </button>
      `;
    };

    for (const child of selectEl.children) {
      if (child.tagName === 'OPTGROUP') {
        htmlParts.push(`<div class="sw-select-group">${escapeHtml(child.label)}</div>`);
        for (const opt of child.children) {
          if (opt.tagName === 'OPTION') htmlParts.push(renderOption(opt));
        }
      } else if (child.tagName === 'OPTION') {
        htmlParts.push(renderOption(child));
      }
    }

    menu.innerHTML = htmlParts.join('');
    positionMenu(selectEl);

    const enabled = getEnabledItems();
    const selIdx = enabled.findIndex((el) => el.classList.contains('is-selected'));
    if (selIdx >= 0) {
      highlightedIdx = selIdx;
      enabled[selIdx].scrollIntoView({ block: 'nearest' });
    } else {
      highlightedIdx = -1;
    }
  }

  menu.addEventListener('pointermove', (e) => {
    const optEl = e.target.closest('.sw-select-opt:not(.is-disabled)');
    if (!optEl) return;
    const items = getEnabledItems();
    const idx = items.indexOf(optEl);
    if (idx >= 0 && idx !== highlightedIdx) {
      setHighlight(idx, false);
    }
  });

  menu.addEventListener('mouseleave', () => {
    getEnabledItems().forEach((el) => el.classList.remove('is-hover'));
    highlightedIdx = -1;
  });

  menu.addEventListener('click', (e) => {
    const optEl = e.target.closest('.sw-select-opt:not(.is-disabled)');
    if (!optEl) return;
    commitValue(optEl.dataset.val);
  });

  // Intercept mousedown on any <select> before browser opens native OS dropdown
  document.addEventListener(
    'mousedown',
    (e) => {
      if (e.button !== 0) return;
      const selectEl = e.target.closest('select');
      if (selectEl) {
        if (selectEl.disabled || selectEl.multiple || selectEl.size > 1) return;
        e.preventDefault();
        e.stopPropagation();
        selectEl.focus();
        open(selectEl);
        return;
      }
      if (activeSelect && !menu.contains(e.target)) {
        close(false);
      }
    },
    true
  );

  // Keyboard support when focused on a <select> or while menu is open
  document.addEventListener(
    'keydown',
    (e) => {
      if (activeSelect) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close(true);
          return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          setHighlight(highlightedIdx < 0 ? 0 : highlightedIdx + 1, true);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          const items = getEnabledItems();
          setHighlight(highlightedIdx < 0 ? items.length - 1 : highlightedIdx - 1, true);
          return;
        }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          const items = getEnabledItems();
          const chosen = items[highlightedIdx];
          if (chosen) commitValue(chosen.dataset.val);
          else close(true);
          return;
        }
        if (e.key === 'Tab') {
          close(false);
        }
        return;
      }

      const selectEl = document.activeElement?.tagName === 'SELECT' ? document.activeElement : null;
      if (selectEl && !selectEl.disabled && (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown')) {
        e.preventDefault();
        e.stopPropagation();
        open(selectEl);
      }
    },
    true
  );

  // Close cleanly on window resize or outer scroll (not scroll inside the menu itself)
  window.addEventListener('resize', () => close(false));
  document.addEventListener(
    'scroll',
    (e) => {
      if (activeSelect && e.target !== menu) {
        close(false);
      }
    },
    true
  );
}
