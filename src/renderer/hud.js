(function () {
  const api = window.gameshub;
  let mode = 'off';
  let position = 'top-left';
  function setText(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }
  function applyState(s) {
    if (s && typeof s === 'object') {
      if (s.mode) mode = s.mode;
      if (s.position) position = s.position;
    } else if (typeof s === 'string') {
      mode = s;
    }
    const wrap = document.getElementById('hudWrap');
    if (wrap) {
      const isRight = position.includes('right');
      const isBottom = position.includes('bottom');
      wrap.classList.toggle('justify-end', isRight);
      wrap.classList.toggle('justify-start', !isRight);
      wrap.classList.toggle('items-end', isBottom);
      wrap.classList.toggle('items-start', !isBottom);
    }
    const compact = document.getElementById('hudCompact');
    const full = document.getElementById('hudFull');
    if (compact) compact.classList.toggle('hidden', mode !== 'compact');
    if (full) full.classList.toggle('hidden', mode !== 'full');
  }
  function update(t) {
    if (!t) return;
    const g = t.gpu || {};
    const c = t.cpu || {};
    const fps = g.fps ? String(g.fps) : '--';
    setText('hcFps', fps);
    setText('hcGpu', `${g.usagePct ?? '--'}%`);
    setText('hcGpuT', `${g.tempEdgeC ?? '--'}°`);
    setText('hcCpu', `${c.loadPct ?? t.cpuUsage ?? 0}%`);
    setText('hcCpuT', c.tempC !== null && c.tempC !== undefined ? `${Math.round(c.tempC)}°` : '--°');
    setText('hcWatt', g.tbpW !== null && g.tbpW !== undefined ? `${g.tbpW}W` : '--W');

    setText('hfFps', fps);
    setText('hfGpu', `${g.usagePct ?? '--'}%`);
    setText('hfGpuT', `${g.tempEdgeC ?? '--'}°C`);
    setText('hfHot', `${g.tempHotspotC ?? '--'}°`);
    setText('hfVramT', `${g.tempVramC ?? '--'}°`);
    setText('hfClk', g.gpuClockMHz ? `${g.gpuClockMHz}M` : '--');
    setText('hfWatt', g.tbpW !== null && g.tbpW !== undefined ? `${g.tbpW}W` : '--W');
    setText('hfCpu', `${c.loadPct ?? t.cpuUsage ?? 0}%`);
    setText('hfCpuT', c.tempC !== null && c.tempC !== undefined ? `${Math.round(c.tempC)}°C` : '--°C');
    setText('hfCpuW', c.powerW ? `${Math.round(c.powerW)}W` : '--W');
    setText('hfCpuClk', c.coreClockMHz ? `${c.coreClockMHz}M` : '--');
    setText('hfRam', t.ramUsedGb ? `${t.ramUsedGb}G` : '--');
    setText('hfVram', g.vramUsedMB ? `${(g.vramUsedMB / 1024).toFixed(1)}G` : '--');
  }
  if (api) {
    api.onTelemetry(update);
    api.cmd('hudGetState').then(s => { if (s) applyState(s); }).catch(() => {});
    if (api.onHudMode) api.onHudMode(s => applyState(s));
  }
})();
