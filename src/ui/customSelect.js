// src/ui/customSelect.js
// Global custom Swiss dropdown menu for every <select> in the app.
// Replaces native OS popups (which force full-width royal-blue hover bars)
// with a clean inset, mild tone-matched menu + checkmark indicator.
// Also shows a 3D animated joint assembly preview popover when hovering a
// joint option for > 0.4s.
import { getJointDef } from '../core/jointRegistry.js';
import { createJointPreview3D } from '../render/jointPreview3d.js';

const CHECK_SVG = `<svg class="sw-select-check" width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2.5 7.3L5.6 10.4L11.5 3.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="square" stroke-linejoin="miter"/></svg>`;
const JOINT_HOVER_DELAY_MS = 400;

function resolveJointPreview(selectEl, value) {
  if (!value) return null;
  if (value === 'arm_screwed') {
    return {
      jointId: 'arm_screwed',
      title: 'Flush Arms (Screw Hole)',
      def: {
        description:
          'T-slot support arm with threaded hole — screws directly through the flush sheet into the rail.',
      },
    };
  }
  if (value === 'arm_screwless') {
    return {
      jointId: 'arm_screwless',
      title: 'Flush Arms (Screwless)',
      def: {
        description:
          'Clamp-style T-slot support arm cradling the flush sheet without drilling through the panel.',
      },
    };
  }

  const direct = getJointDef(value);
  if (direct) return { jointId: direct.id, def: direct, title: direct.shortLabel || direct.name };

  if (!selectEl) return null;
  const isJointSelect = [...selectEl.options].some((o) => Boolean(getJointDef(o.value)));
  if (!isJointSelect) return null;

  if (value === 'default_insertion') {
    const def = getJointDef('insertion');
    return def ? { jointId: def.id, def, title: 'Default (Minimal Insertion)' } : null;
  }
  if (value === 'default') {
    const def = getJointDef('inner_brace');
    return def ? { jointId: def.id, def, title: 'Default (Minimal)' } : null;
  }
  return null;
}

function detectTone(selectEl) {
  if (!selectEl) return 'neutral';
  if (
    selectEl.closest(
      '.tone-panel, .panel-insp, .floating-hud.sheet-mode, .ctx-menu.panel-mode, .bom-mat-cell, .bom-bulk-mat, .panel-card'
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

  // Lazy-initialized floating 3D joint preview popover (shown after 0.4s hover)
  const jointPop = document.createElement('div');
  jointPop.className = 'sw-joint-hover-pop';
  jointPop.hidden = true;
  jointPop.innerHTML = `
    <div class="sw-jhp-head">
      <span class="sw-jhp-title"></span>
      <span class="sw-jhp-badge">3D</span>
    </div>
    <div class="sw-jhp-stage"></div>
    <div class="sw-jhp-desc"></div>
  `;
  document.body.appendChild(jointPop);

  const jointPopTitle = jointPop.querySelector('.sw-jhp-title');
  const jointPopStage = jointPop.querySelector('.sw-jhp-stage');
  const jointPopDesc = jointPop.querySelector('.sw-jhp-desc');

  let jointPreview3d = null;
  let jointHoverTimer = null;
  let jointHoverOptEl = null;

  function cancelJointHoverTimer() {
    if (jointHoverTimer) {
      clearTimeout(jointHoverTimer);
      jointHoverTimer = null;
    }
  }

  function hideJointPreview() {
    cancelJointHoverTimer();
    jointHoverOptEl = null;
    if (!jointPop.hidden) {
      jointPop.hidden = true;
      jointPreview3d?.stop();
    }
  }

  function showJointPreview(optEl, info) {
    if (!activeSelect || menu.hidden || !optEl || !document.contains(optEl) || !info) return;
    jointPopTitle.textContent = info.title;
    jointPopDesc.textContent = info.def?.description || '';

    const menuRect = menu.getBoundingClientRect();
    const optRect = optEl.getBoundingClientRect();
    const pad = 8;
    const popW = 240;
    const popH = 228;

    let left = menuRect.right + 8;
    if (left + popW > window.innerWidth - pad) {
      left = menuRect.left - popW - 8;
    }
    left = Math.max(pad, Math.min(window.innerWidth - popW - pad, left));

    let top = optRect.top - 28;
    top = Math.max(pad, Math.min(window.innerHeight - popH - pad, top));

    jointPop.style.left = `${Math.round(left)}px`;
    jointPop.style.top = `${Math.round(top)}px`;
    jointPop.hidden = false;

    if (!jointPreview3d) {
      jointPreview3d = createJointPreview3D(jointPopStage);
    }
    jointPreview3d.setJoint(info.jointId, 20);
    jointPreview3d.setPlaying(true);
    jointPreview3d.start();
  }

  function scheduleJointHover(optEl) {
    if (optEl === jointHoverOptEl) return;
    hideJointPreview();
    jointHoverOptEl = optEl;
    if (!optEl || !activeSelect) return;
    const info = resolveJointPreview(activeSelect, optEl.dataset.val);
    if (!info) return;
    jointHoverTimer = setTimeout(() => {
      jointHoverTimer = null;
      if (jointHoverOptEl === optEl && activeSelect && !menu.hidden) {
        showJointPreview(optEl, info);
      }
    }, JOINT_HOVER_DELAY_MS);
  }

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
    hideJointPreview();
    if (!activeSelect) return;
    const prev = activeSelect;
    prev.classList.remove('is-open');
    activeSelect = null;
    highlightedIdx = -1;
    menu.hidden = true;
    menu.innerHTML = '';
    prev.dispatchEvent(new CustomEvent('sw-select-hover', { bubbles: true, detail: { value: null } }));
    prev.dispatchEvent(new CustomEvent('sw-select-close', { bubbles: true }));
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
    if (!optEl) {
      hideJointPreview();
      return;
    }
    const items = getEnabledItems();
    const idx = items.indexOf(optEl);
    if (idx >= 0 && idx !== highlightedIdx) {
      setHighlight(idx, false);
      activeSelect?.dispatchEvent(
        new CustomEvent('sw-select-hover', { bubbles: true, detail: { value: optEl.dataset.val } })
      );
    }
    scheduleJointHover(optEl);
  });

  menu.addEventListener('mouseleave', () => {
    hideJointPreview();
    getEnabledItems().forEach((el) => el.classList.remove('is-hover'));
    highlightedIdx = -1;
    activeSelect?.dispatchEvent(
      new CustomEvent('sw-select-hover', { bubbles: true, detail: { value: null } })
    );
  });

  menu.addEventListener('scroll', () => {
    hideJointPreview();
  });

  menu.addEventListener('click', (e) => {
    hideJointPreview();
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
