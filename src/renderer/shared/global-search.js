window.GH_GLOBAL_SEARCH = (function () {
  let open = false;
  let query = '';
  let storeHits = [];
  let wishlistHits = [];
  let cloudHits = [];
  let debounceTimer = null;
  let activeIdx = 0;
  let lastCtx = null;

  const esc = window.GH_ESC || (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  function ensureModal() {
    let el = document.getElementById('ghGlobalSearchModal');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'ghGlobalSearchModal';
    el.className = 'fixed inset-0 z-50 hidden bg-black/78 backdrop-blur-md flex items-start justify-center pt-[10vh] p-4';
    el.innerHTML = `
      <div class="gh-panel gh-cut-lg gh-corners w-full max-w-2xl max-h-[72vh] flex flex-col overflow-hidden border border-violet-400/40 shadow-2xl">
        <div class="p-3.5 border-b border-violet-500/25 flex items-center gap-2.5">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#A78BFA" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input id="ghGsInput" type="text" placeholder="Cerca in Libreria, Negozi, Wishlist e Cloud..." class="flex-1 bg-transparent text-sm text-white font-mono focus:outline-none placeholder:text-white/40" />
          <span class="gh-pill-key text-[10px]">Esc</span>
          <button id="ghGsClose" class="gh-cut-sm w-8 h-7 inline-flex items-center justify-center border border-rose-400/50 bg-rose-950/50 text-rose-200 text-xs font-black cursor-pointer">✕</button>
        </div>
        <div id="ghGsResults" class="flex-1 overflow-y-auto gh-scrollbar p-3 space-y-1.5 text-xs"></div>
      </div>
    `;
    document.body.appendChild(el);

    el.addEventListener('click', e => {
      if (e.target === el) close();
    });
    el.querySelector('#ghGsClose').addEventListener('click', close);
    const inp = el.querySelector('#ghGsInput');
    inp.addEventListener('input', e => {
      query = e.target.value;
      activeIdx = 0;
      renderResults();
      clearTimeout(debounceTimer);
      const q = query.trim();
      if (q.length >= 2 && lastCtx) {
        debounceTimer = setTimeout(async () => {
          const r = await lastCtx.api.cmd('storeSearch', { query: q }).catch(() => null);
          if (query.trim() === q) {
            storeHits = (r && Array.isArray(r.results)) ? r.results.slice(0, 6) : [];
            renderResults();
          }
        }, 280);
      } else {
        storeHits = [];
        renderResults();
      }
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      const rows = el.querySelectorAll('.gh-gs-row');
      if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = Math.min(rows.length - 1, activeIdx + 1); highlightRows(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = Math.max(0, activeIdx - 1); highlightRows(); }
      else if (e.key === 'Enter' && rows[activeIdx]) { e.preventDefault(); rows[activeIdx].click(); }
    });
    el.querySelector('#ghGsResults').addEventListener('click', e => {
      const btn = e.target.closest('.gh-gs-row');
      if (!btn || !lastCtx) return;
      const kind = btn.dataset.kind;
      const id = btn.dataset.id;
      close();
      if (kind === 'lib') {
        lastCtx.navigateToView('library', { showDetail: true, detailGameId: id });
      } else if (kind === 'store') {
        const hit = storeHits.find(x => x.id === id) || wishlistHits.find(x => x.id === id);
        if (hit && window.GH_TABS.store && typeof window.GH_TABS.store.openGameDetailFromLibrary === 'function') {
          lastCtx.navigateToView('store');
          window.GH_TABS.store.openGameDetailFromLibrary({ ...hit, title: hit.title, steamAppId: hit.steamAppId || null }, lastCtx);
        } else {
          lastCtx.navigateToView('store');
        }
      } else if (kind === 'cloud') {
        lastCtx.navigateToView('cloud');
      }
    });
    return el;
  }

  function highlightRows() {
    const rows = document.querySelectorAll('#ghGsResults .gh-gs-row');
    rows.forEach((r, i) => {
      r.classList.toggle('border-violet-400', i === activeIdx);
      r.classList.toggle('bg-violet-500/20', i === activeIdx);
      if (i === activeIdx) r.scrollIntoView({ block: 'nearest' });
    });
  }

  function renderResults() {
    const box = document.getElementById('ghGsResults');
    if (!box || !lastCtx) return;
    const q = query.trim().toLowerCase();
    const libHits = (lastCtx.state.games || [])
      .filter(g => !q || g.title.toLowerCase().includes(q) || (g.platform || '').toLowerCase().includes(q))
      .slice(0, q ? 6 : 4);
    const wlFiltered = wishlistHits
      .filter(w => !q || (w.title || '').toLowerCase().includes(q))
      .slice(0, q ? 4 : 2);
    const clFiltered = cloudHits
      .filter(c => !q || c.name.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q))
      .slice(0, q ? 4 : 3);

    const row = (kind, id, badge, badgeCls, title, sub) => `
      <button data-kind="${kind}" data-id="${esc(id)}" class="gh-gs-row w-full gh-cut-sm px-3 py-2.5 border border-violet-500/18 bg-black/35 hover:bg-violet-500/15 flex items-center justify-between gap-3 text-left cursor-pointer">
        <div class="min-w-0 flex items-center gap-2.5">
          <span class="px-2 py-0.5 rounded text-[9px] font-mono font-bold border shrink-0 ${badgeCls}">${badge}</span>
          <div class="min-w-0">
            <div class="font-black text-white truncate uppercase">${esc(title)}</div>
            <div class="text-[10px] font-mono text-white/55 truncate">${esc(sub)}</div>
          </div>
        </div>
        <span class="text-[10px] font-mono text-violet-300 shrink-0">↵</span>
      </button>
    `;

    const parts = [];
    if (libHits.length) {
      parts.push(`<div class="text-[10px] font-mono uppercase text-white/45 px-1 pt-1">Libreria</div>`);
      parts.push(...libHits.map(g => row('lib', g.id, 'LIBRERIA', 'border-violet-400/45 bg-violet-950/60 text-violet-200', g.title, `${g.platform}${g.hours > 0 ? ' · ' + g.hours + 'h' : ''}`)));
    }
    if (storeHits.length) {
      parts.push(`<div class="text-[10px] font-mono uppercase text-white/45 px-1 pt-2">Negozi &amp; Offerte</div>`);
      parts.push(...storeHits.map(s => row('store', s.id, 'NEGOZIO', 'border-emerald-400/45 bg-emerald-950/55 text-emerald-200', s.title, `${s.storeName || s.platform} · ${s.price > 0 ? Number(s.price).toFixed(2).replace('.', ',') + ' €' : 'GRATIS'}`)));
    }
    if (wlFiltered.length) {
      parts.push(`<div class="text-[10px] font-mono uppercase text-white/45 px-1 pt-2">Wishlist</div>`);
      parts.push(...wlFiltered.map(w => row('store', w.id, 'WISHLIST', 'border-rose-400/45 bg-rose-950/55 text-rose-200', w.title, w.lastPrice ? `${Number(w.lastPrice).toFixed(2).replace('.', ',')} €` : 'Salvato')));
    }
    if (clFiltered.length) {
      parts.push(`<div class="text-[10px] font-mono uppercase text-white/45 px-1 pt-2">Cloud &amp; Streaming</div>`);
      parts.push(...clFiltered.map(c => row('cloud', c.id, 'CLOUD', 'border-sky-400/45 bg-sky-950/55 text-sky-200', c.name, c.statusLabel || 'Streaming')));
    }
    box.innerHTML = parts.length ? parts.join('') : `<div class="p-6 text-center font-mono text-white/50">Nessun risultato trovato per "${esc(query)}".</div>`;
    highlightRows();
  }

  async function show(ctx) {
    lastCtx = ctx;
    const modal = ensureModal();
    open = true;
    query = '';
    activeIdx = 0;
    storeHits = [];
    modal.classList.remove('hidden');
    const inp = modal.querySelector('#ghGsInput');
    inp.value = '';
    setTimeout(() => inp.focus(), 20);
    renderResults();
    const [wl, cld] = await Promise.all([
      ctx.api.cmd('wishlistGet').catch(() => null),
      ctx.api.cmd('cloudGetStatus').catch(() => null)
    ]);
    wishlistHits = (wl && Array.isArray(wl.items)) ? wl.items : [];
    cloudHits = (cld && Array.isArray(cld.services)) ? cld.services : [];
    if (open) renderResults();
  }

  function close() {
    open = false;
    const modal = document.getElementById('ghGlobalSearchModal');
    if (modal) modal.classList.add('hidden');
  }

  return {
    show,
    close,
    isOpen: () => open
  };
})();
