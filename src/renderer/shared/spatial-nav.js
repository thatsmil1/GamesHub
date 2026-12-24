/*
 * GamesHub Shared 2D Spatial D-Pad Navigator (window.GH_SPATIAL_NAV)
 *
 * MANDATORY DEFAULT navigation engine for ALL existing and future GamesHub
 * tabs, screens, modals, and overlay panes.
 *
 * Behavior:
 * - Up / Down: jumps strictly between visual rows (closest horizontal center
 *   to preferredX), never walking sideways through buttons on the same row.
 * - Left / Right: moves strictly horizontally within the current visual row.
 * - Focus survives innerHTML re-renders via deterministic element keys.
 *
 * Conventions for HTML templates (zero extra JS wiring needed per tab):
 * - data-default-focus="1" : preferred initial button when entering a view
 * - data-nav-ignore="1"    : exclude secondary mouse-only controls (e.g. -/+)
 * - data-nav-key="..."     : optional explicit stable key across re-renders
 */
(function () {
  const STABLE_DATA_KEYS = [
    'action',
    'key',
    'preset',
    'id',
    'tool',
    'mode',
    'filter',
    'tab',
    'url',
    'gpuMode',
    'gpuPreset',
    'stepper',
    'socialMic',
    'socialDeafen',
    'socialOpen',
    'steamStatus',
    'mediaKey',
    'bridgeInstall',
    'launchTool',
    'audioFlow',
    'audioMute',
    'sessionMute',
    'rgbMode',
    'rgbColor',
    'mouseAccel',
    'padRumble',
    'caseGroupMode',
    'caseMode',
    'casePreset',
    'caseId'
  ];

  function getElementKey(el) {
    if (!el || !el.dataset) return '';
    if (el.dataset.navKey) return `nav:${el.dataset.navKey}`;
    if (el.id) return `id:${el.id}`;
    const parts = [];
    for (const k of STABLE_DATA_KEYS) {
      if (el.dataset[k] !== undefined && el.dataset[k] !== '') {
        parts.push(`${k}=${el.dataset[k]}`);
      }
    }
    if (el.dataset.val !== undefined && el.dataset.val !== '' && el.dataset.action !== 'gpu-toggle-3d') {
      parts.push(`val=${el.dataset.val}`);
    }
    return parts.join('|');
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected || el.disabled) return false;
    if (el.dataset && el.dataset.navIgnore === '1') return false;
    if (el.offsetParent === null) {
      const style = window.getComputedStyle(el);
      if (style.position !== 'fixed' || style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function getFocusRows(elements, rowTolerance = 20) {
    const items = [];
    const seen = new Set();
    for (const el of elements || []) {
      if (!el || seen.has(el) || !isElementVisible(el)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      items.push({ el, cx: r.left + r.width / 2, cy: r.top + r.height / 2 });
    }
    items.sort((a, b) => (a.cy - b.cy) || (a.cx - b.cx));

    const rows = [];
    for (const item of items) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && Math.abs(item.cy - lastRow.cy) <= rowTolerance) {
        lastRow.items.push(item);
        lastRow.cy = lastRow.items.reduce((sum, x) => sum + x.cy, 0) / lastRow.items.length;
      } else {
        rows.push({ cy: item.cy, items: [item] });
      }
    }
    for (const row of rows) {
      row.items.sort((a, b) => a.cx - b.cx);
    }
    return rows;
  }

  function createNavigator(options = {}) {
    const cfg = {
      getContainer: options.getContainer || null,
      getElements: options.getElements || null,
      selector: options.selector || 'button:not([disabled]):not([data-nav-ignore="1"]), [data-nav-focus="1"]:not([disabled]):not([data-nav-ignore="1"])',
      rowTolerance: options.rowTolerance !== undefined ? options.rowTolerance : 20,
      focusClass: options.focusClass || 'gh-pad-focus',
      clearScope: options.clearScope || 'document',
      scrollBehavior: options.scrollBehavior || 'smooth',
      wrapVertical: options.wrapVertical !== undefined ? options.wrapVertical : true,
      wrapHorizontal: options.wrapHorizontal !== undefined ? options.wrapHorizontal : true,
      onBeforeHorizontal: options.onBeforeHorizontal || null,
      onActivate: options.onActivate || null
    };

    let focusedEl = null;
    let focusedKey = '';
    let lastRowIdx = 0;
    let lastColIdx = 0;
    let preferredX = null;
    let initialized = false;

    function reset() {
      focusedEl = null;
      focusedKey = '';
      lastRowIdx = 0;
      lastColIdx = 0;
      preferredX = null;
      initialized = false;
    }

    function getRows() {
      let list = [];
      if (cfg.getElements) {
        list = cfg.getElements() || [];
      } else if (cfg.getContainer) {
        const container = cfg.getContainer();
        if (container) list = container.querySelectorAll(cfg.selector);
      }
      return getFocusRows(list, cfg.rowTolerance);
    }

    function findByEl(rows, targetEl) {
      if (!targetEl) return null;
      for (let r = 0; r < rows.length; r++) {
        for (let c = 0; c < rows[r].items.length; c++) {
          if (rows[r].items[c].el === targetEl) return { r, c, item: rows[r].items[c] };
        }
      }
      return null;
    }

    function findByKey(rows, key) {
      if (!key) return null;
      for (let r = 0; r < rows.length; r++) {
        for (let c = 0; c < rows[r].items.length; c++) {
          if (getElementKey(rows[r].items[c].el) === key) return { r, c, item: rows[r].items[c] };
        }
      }
      return null;
    }

    function findDefault(rows) {
      for (let r = 0; r < rows.length; r++) {
        for (let c = 0; c < rows[r].items.length; c++) {
          const el = rows[r].items[c].el;
          if (el.dataset && el.dataset.defaultFocus === '1') return { r, c, item: rows[r].items[c] };
        }
      }
      return null;
    }

    function clearFocusClasses() {
      const container = cfg.getContainer ? cfg.getContainer() : null;
      const scope = (cfg.clearScope === 'container' && container) ? container : document;
      scope.querySelectorAll(`.${cfg.focusClass}`).forEach(el => el.classList.remove(cfg.focusClass));
    }

    function syncFocus(targetEl = null, opts = {}) {
      const scroll = opts.scroll !== undefined ? opts.scroll : true;
      const updatePreferredX = Boolean(opts.updatePreferredX);
      clearFocusClasses();

      const rows = getRows();
      if (!rows.length) {
        focusedEl = null;
        return null;
      }

      let chosen = null;
      if (targetEl) chosen = findByEl(rows, targetEl);
      if (!chosen && focusedEl && focusedEl.isConnected) chosen = findByEl(rows, focusedEl);
      if (!chosen && focusedKey) chosen = findByKey(rows, focusedKey);
      if (!chosen && !initialized) chosen = findDefault(rows);
      if (!chosen) {
        const r = Math.max(0, Math.min(rows.length - 1, lastRowIdx));
        const c = Math.max(0, Math.min(rows[r].items.length - 1, lastColIdx));
        chosen = { r, c, item: rows[r].items[c] };
      }

      focusedEl = chosen.item.el;
      focusedKey = getElementKey(focusedEl);
      lastRowIdx = chosen.r;
      lastColIdx = chosen.c;
      initialized = true;
      if (preferredX === null || updatePreferredX) {
        preferredX = chosen.item.cx;
      }

      focusedEl.classList.add(cfg.focusClass);
      if (scroll) {
        try {
          focusedEl.scrollIntoView({ behavior: cfg.scrollBehavior, block: 'nearest' });
        } catch {}
      }
      return focusedEl;
    }

    function resolveCurrentPos(rows) {
      let pos = (focusedEl && focusedEl.isConnected) ? findByEl(rows, focusedEl) : null;
      if (!pos && focusedKey) pos = findByKey(rows, focusedKey);
      if (!pos && !initialized) pos = findDefault(rows);
      if (!pos) {
        const r = Math.max(0, Math.min(rows.length - 1, lastRowIdx));
        const c = Math.max(0, Math.min(rows[r].items.length - 1, lastColIdx));
        pos = { r, c, item: rows[r].items[c] };
      }
      return pos;
    }

    function moveVertical(dir) {
      const rows = getRows();
      if (!rows.length) return null;
      const pos = resolveCurrentPos(rows);
      if (rows.length === 1) {
        return syncFocus(pos.item.el, { scroll: true, updatePreferredX: false });
      }
      const refX = preferredX !== null ? preferredX : pos.item.cx;
      const nextR = cfg.wrapVertical
        ? (pos.r + dir + rows.length) % rows.length
        : Math.max(0, Math.min(rows.length - 1, pos.r + dir));

      let bestC = 0;
      let bestDist = Infinity;
      rows[nextR].items.forEach((it, idx) => {
        const d = Math.abs(it.cx - refX);
        if (d < bestDist) {
          bestDist = d;
          bestC = idx;
        }
      });

      preferredX = refX;
      return syncFocus(rows[nextR].items[bestC].el, { scroll: true, updatePreferredX: false });
    }

    function moveHorizontal(dir) {
      const rows = getRows();
      if (!rows.length) return null;
      let pos = (focusedEl && focusedEl.isConnected) ? findByEl(rows, focusedEl) : null;
      if (!pos) {
        syncFocus(null, { scroll: true });
        pos = (focusedEl && focusedEl.isConnected) ? findByEl(rows, focusedEl) : resolveCurrentPos(rows);
      }
      if (cfg.onBeforeHorizontal && cfg.onBeforeHorizontal(focusedEl, dir) === true) {
        return focusedEl;
      }
      const rowItems = rows[pos.r].items;
      if (rowItems.length <= 1) return focusedEl;
      const nextC = cfg.wrapHorizontal
        ? (pos.c + dir + rowItems.length) % rowItems.length
        : Math.max(0, Math.min(rowItems.length - 1, pos.c + dir));
      preferredX = rowItems[nextC].cx;
      return syncFocus(rowItems[nextC].el, { scroll: true, updatePreferredX: true });
    }

    // True when the focused element is the first item of its visual row
    // (or nothing is focused yet). Lets hosts hand focus to a side rail.
    function isAtRowStart() {
      const rows = getRows();
      if (!rows.length) return true;
      const pos = (focusedEl && focusedEl.isConnected) ? findByEl(rows, focusedEl) : null;
      return !pos || pos.c === 0;
    }

    // { row, rowCount } of the focused element (row -1 when nothing focused).
    function getRowInfo() {
      const rows = getRows();
      const pos = (focusedEl && focusedEl.isConnected) ? findByEl(rows, focusedEl) : null;
      return { row: pos ? pos.r : -1, rowCount: rows.length };
    }

    // Focus the element of row `rowIdx` (-1 = last row) closest to refX
    // (null = first item of that row).
    function focusRow(rowIdx, refX) {
      const rows = getRows();
      if (!rows.length) return null;
      const r = rowIdx < 0 ? rows.length - 1 : Math.min(rowIdx, rows.length - 1);
      let bestC = 0;
      let bestD = Infinity;
      rows[r].items.forEach((it, i) => {
        const d = refX === null || refX === undefined ? i : Math.abs(it.cx - refX);
        if (d < bestD) { bestD = d; bestC = i; }
      });
      preferredX = rows[r].items[bestC].cx;
      return syncFocus(rows[r].items[bestC].el, { scroll: true, updatePreferredX: true });
    }

    function activate() {
      const el = (focusedEl && focusedEl.isConnected) ? focusedEl : syncFocus(null, { scroll: false });
      if (!el) return false;
      if (cfg.onActivate) return cfg.onActivate(el);
      if (el.tagName === 'INPUT' || el.tagName === 'SELECT') el.focus();
      else el.click();
      return true;
    }

    function handleAction(action) {
      if (action === 'up') { moveVertical(-1); return true; }
      if (action === 'down') { moveVertical(1); return true; }
      if (action === 'left') { moveHorizontal(-1); return true; }
      if (action === 'right') { moveHorizontal(1); return true; }
      if (action === 'a') { activate(); return true; }
      return false;
    }

    return {
      reset,
      getRows,
      syncFocus,
      moveVertical,
      moveHorizontal,
      activate,
      isAtRowStart,
      getRowInfo,
      focusRow,
      handleAction,
      getFocusedElement: () => focusedEl
    };
  }

  window.GH_SPATIAL_NAV = {
    createNavigator,
    getFocusRows,
    getElementKey
  };
})();
