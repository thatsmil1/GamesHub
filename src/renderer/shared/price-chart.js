window.GH_PRICE_CHART = (function () {
  function fmtPrice(val, currency) {
    const n = Number(val || 0);
    if (n <= 0) return 'GRATIS';
    return currency === 'USD' ? `$${n.toFixed(2)}` : `${n.toFixed(2).replace('.', ',')} €`;
  }

  function fmtDate(ts, tf, spanMs) {
    const d = new Date(ts);
    if (tf === '1D') {
      return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    }
    if (tf === 'MAX') {
      const multiYear = (spanMs || 0) > 2 * 365 * 86400 * 1000;
      return d.toLocaleDateString('it-IT', { month: '2-digit', year: multiYear ? 'numeric' : '2-digit' });
    }
    return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
  }

  function slicePoints(allPoints, tf) {
    const now = Date.now();
    const pts = (Array.isArray(allPoints) ? allPoints : []).slice().sort((a, b) => a.ts - b.ts);
    if (!pts.length) return [];
    let start = 0;
    if (tf === '1D') start = now - 86400 * 1000;
    else if (tf === '1W') start = now - 7 * 86400 * 1000;
    else if (tf === '1M') start = now - 30 * 86400 * 1000;
    else if (tf === 'YTD') start = new Date(new Date().getFullYear(), 0, 1).getTime();
    else return pts;

    const before = pts.filter(p => p.ts <= start);
    const inside = pts.filter(p => p.ts > start);
    const anchor = before.length ? before[before.length - 1] : (inside[0] || pts[0]);
    const out = [{ ...anchor, ts: start }];
    for (const p of inside) out.push(p);
    if (out.length === 1) {
      out.push({ ...anchor, ts: now });
    }
    return out;
  }

  function mount(containerEl, historyData, opts = {}) {
    if (!containerEl) return { setTimeframe() {}, destroy() {} };
    let timeframe = opts.timeframe || 'MAX';
    let hoverIdx = -1;
    let rafId = 0;
    const onReadout = typeof opts.onReadout === 'function' ? opts.onReadout : null;
    const currency = (historyData && historyData.currency) || 'EUR';
    const allPoints = (historyData && historyData.points) || [];
    const regularPrice = Number(historyData?.regularPrice || 0);
    const allTimeLow = historyData?.allTimeLow !== undefined ? Number(historyData.allTimeLow) : null;
    const isPartial = Boolean(historyData && historyData.isPartialHistory);

    containerEl.innerHTML = '';
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.cursor = 'crosshair';
    containerEl.appendChild(canvas);

    let series = slicePoints(allPoints, timeframe);
    let coords = [];

    function draw() {
      const rect = containerEl.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(160, Math.floor(rect.height));
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Background
      ctx.fillStyle = '#07040F';
      ctx.fillRect(0, 0, w, h);

      const padL = 14;
      const padR = 68;
      const padT = 18;
      const padB = 26;
      const cw = w - padL - padR;
      const ch = h - padT - padB;

      series = slicePoints(allPoints, timeframe);
      if (!series.length) {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = '12px Saira, sans-serif';
        ctx.fillText('Nessuno storico prezzi disponibile', padL + 10, h / 2);
        return;
      }

      const values = series.map(p => p.price);
      if (regularPrice > 0) values.push(regularPrice);
      if (allTimeLow !== null && allTimeLow >= 0) values.push(allTimeLow);
      const minRaw = Math.min(...values);
      const maxRaw = Math.max(...values);
      const span = Math.max(1, maxRaw - minRaw);
      const minP = Math.max(0, minRaw - span * 0.12);
      const maxP = maxRaw + span * 0.12;
      const minTs = series[0].ts;
      const maxTs = Math.max(minTs + 1, series[series.length - 1].ts);

      const xOf = ts => padL + ((ts - minTs) / (maxTs - minTs)) * cw;
      const yOf = p => padT + (1 - (p - minP) / (maxP - minP)) * ch;

      // Grid lines & price axis
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.10)';
      ctx.lineWidth = 1;
      ctx.font = '10px Saira, sans-serif';
      ctx.fillStyle = 'rgba(242, 240, 250, 0.55)';
      ctx.textAlign = 'left';
      for (let i = 0; i <= 4; i++) {
        const val = minP + ((maxP - minP) * i) / 4;
        const y = yOf(val);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
        ctx.fillText(fmtPrice(val, currency), w - padR + 6, y + 3);
      }

      // Date axis ticks
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(242, 240, 250, 0.50)';
      for (let i = 0; i <= 4; i++) {
        const ts = minTs + ((maxTs - minTs) * i) / 4;
        const x = xOf(ts);
        ctx.fillText(fmtDate(ts, timeframe, maxTs - minTs), x, h - 8);
      }

      // Regular price dashed baseline
      if (regularPrice > 0) {
        const yReg = yOf(regularPrice);
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.beginPath();
        ctx.moveTo(padL, yReg);
        ctx.lineTo(w - padR, yReg);
        ctx.stroke();
        ctx.restore();
      }

      // Historical low dashed line + pill
      if (allTimeLow !== null && allTimeLow >= 0) {
        const yAtl = yOf(allTimeLow);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
        ctx.beginPath();
        ctx.moveTo(padL, yAtl);
        ctx.lineTo(w - padR, yAtl);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = 'rgba(251, 191, 36, 0.92)';
        ctx.fillRect(w - padR + 2, yAtl - 8, padR - 4, 16);
        ctx.fillStyle = '#090612';
        ctx.textAlign = 'left';
        ctx.font = 'bold 9px Saira, sans-serif';
        ctx.fillText(fmtPrice(allTimeLow, currency), w - padR + 5, yAtl + 3);
      }

      // Price line + fill (honest dotted guide for partial verified points vs continuous stepped line)
      coords = series.map(p => ({ x: xOf(p.ts), y: yOf(p.price), point: p }));
      const grad = ctx.createLinearGradient(0, padT, 0, padT + ch);
      grad.addColorStop(0, isPartial ? 'rgba(167, 139, 250, 0.12)' : 'rgba(167, 139, 250, 0.34)');
      grad.addColorStop(1, 'rgba(167, 139, 250, 0.01)');

      ctx.beginPath();
      ctx.moveTo(coords[0].x, padT + ch);
      ctx.lineTo(coords[0].x, coords[0].y);
      if (isPartial) {
        for (let i = 1; i < coords.length; i++) ctx.lineTo(coords[i].x, coords[i].y);
      } else {
        for (let i = 1; i < coords.length; i++) {
          ctx.lineTo(coords[i].x, coords[i - 1].y);
          ctx.lineTo(coords[i].x, coords[i].y);
        }
      }
      ctx.lineTo(coords[coords.length - 1].x, padT + ch);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.save();
      if (isPartial) {
        ctx.setLineDash([4, 5]);
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.58)';
        ctx.lineWidth = 1.8;
      } else {
        ctx.strokeStyle = '#A78BFA';
        ctx.lineWidth = 2.2;
      }
      ctx.beginPath();
      ctx.moveTo(coords[0].x, coords[0].y);
      if (isPartial) {
        for (let i = 1; i < coords.length; i++) ctx.lineTo(coords[i].x, coords[i].y);
      } else {
        for (let i = 1; i < coords.length; i++) {
          ctx.lineTo(coords[i].x, coords[i - 1].y);
          ctx.lineTo(coords[i].x, coords[i].y);
        }
      }
      ctx.stroke();
      ctx.restore();

      // Draw circular markers for every verified point in partial mode
      if (isPartial) {
        for (const c of coords) {
          const kind = c.point.kind || '';
          const col = kind === 'atl' ? '#FBBF24' : (kind === 'day1' ? '#38BDF8' : (kind === 'current' ? '#34D399' : '#A78BFA'));
          ctx.beginPath();
          ctx.arc(c.x, c.y, 5, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
          ctx.strokeStyle = '#07040F';
          ctx.lineWidth = 1.8;
          ctx.stroke();

          if (kind === 'day1' || kind === 'atl' || kind === 'current') {
            const tag = kind === 'day1' ? 'Day 1' : (kind === 'atl' ? 'ATL' : 'Oggi');
            ctx.font = 'bold 9px Saira, sans-serif';
            ctx.fillStyle = col;
            ctx.textAlign = kind === 'day1' ? 'left' : (kind === 'current' ? 'right' : 'center');
            const tx = kind === 'day1' ? c.x + 6 : (kind === 'current' ? c.x - 6 : c.x);
            const ty = Math.max(padT + 10, c.y - 10);
            ctx.fillText(tag, tx, ty);
          }
        }
      }

      // Active last node
      const last = coords[coords.length - 1];
      ctx.beginPath();
      ctx.arc(last.x, last.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#34D399';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Crosshair
      if (hoverIdx >= 0 && coords[hoverIdx]) {
        const c = coords[hoverIdx];
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(c.x, padT);
        ctx.lineTo(c.x, padT + ch);
        ctx.moveTo(padL, c.y);
        ctx.lineTo(w - padR, c.y);
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.arc(c.x, c.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = '#A78BFA';
        ctx.lineWidth = 2;
        ctx.stroke();

        if (onReadout) onReadout(c.point, timeframe);
      } else if (onReadout && last) {
        onReadout(last.point, timeframe);
      }
    }

    function pickNearestX(clientX) {
      if (!coords.length) return;
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < coords.length; i++) {
        const d = Math.abs(coords[i].x - mx);
        if (d < bestDist) { bestDist = d; best = i; }
      }
      if (best !== hoverIdx) {
        hoverIdx = best;
        draw();
      }
    }

    function onMove(ev) { pickNearestX(ev.clientX); }
    function onTouch(ev) {
      if (ev.touches && ev.touches[0]) pickNearestX(ev.touches[0].clientX);
    }

    function onLeave() {
      hoverIdx = -1;
      draw();
    }

    function onResize() {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(draw);
    }

    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mouseleave', onLeave);
    canvas.addEventListener('touchstart', onTouch, { passive: true });
    canvas.addEventListener('touchmove', onTouch, { passive: true });
    canvas.addEventListener('touchend', onLeave, { passive: true });
    window.addEventListener('resize', onResize);
    rafId = requestAnimationFrame(draw);

    return {
      setTimeframe(tf) {
        timeframe = tf;
        hoverIdx = -1;
        draw();
      },
      destroy() {
        cancelAnimationFrame(rafId);
        canvas.removeEventListener('mousemove', onMove);
        canvas.removeEventListener('mouseleave', onLeave);
        canvas.removeEventListener('touchstart', onTouch);
        canvas.removeEventListener('touchmove', onTouch);
        canvas.removeEventListener('touchend', onLeave);
        window.removeEventListener('resize', onResize);
      }
    };
  }

  return { mount, fmtPrice };
})();
