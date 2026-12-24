/*
 * Offline ISO/IEC 18004 QR Code Generator (Byte mode, ECC Level L, Versions 1-12).
 * Runs 100% locally in the browser/renderer so pairing tokens NEVER leave the PC.
 * Exposes window.GH_QR = { encode(text), toSvg(text, opts) }.
 */
(function (global) {
  'use strict';

  // GF(256) with primitive polynomial 0x11D
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11D;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  }

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsCompute(data, ecCount) {
    const gen = rsGenerator(ecCount);
    const rem = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      for (let j = 0; j < ecCount - 1; j++) {
        rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
      }
      rem[ecCount - 1] = gfMul(gen[ecCount], factor);
    }
    return rem;
  }

  // Versions 1..12, Error Correction Level L:
  // [version, dataCodewords, ecPerBlock, [[blockCount, dataCwPerBlock], ...], alignmentCenters]
  const VERSIONS_L = [
    null,
    [1,  19,  7, [[1, 19]],           []],
    [2,  34, 10, [[1, 34]],           [6, 18]],
    [3,  55, 15, [[1, 55]],           [6, 22]],
    [4,  80, 20, [[1, 80]],           [6, 26]],
    [5, 108, 26, [[1, 108]],          [6, 30]],
    [6, 136, 18, [[2, 68]],           [6, 34]],
    [7, 156, 20, [[2, 78]],           [6, 22, 38]],
    [8, 194, 24, [[2, 97]],           [6, 24, 42]],
    [9, 232, 30, [[2, 116]],          [6, 26, 46]],
    [10, 274, 18, [[2, 68], [2, 69]], [6, 28, 50]],
    [11, 324, 20, [[4, 81]],          [6, 30, 54]],
    [12, 370, 24, [[2, 92], [2, 93]], [6, 32, 58]]
  ];

  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(str));
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
      else bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    }
    return bytes;
  }

  function selectVersion(byteLen) {
    for (let v = 1; v < VERSIONS_L.length; v++) {
      const countBits = v <= 9 ? 8 : 16;
      const overheadBits = 4 + countBits;
      const capBits = VERSIONS_L[v][1] * 8;
      if (overheadBits + byteLen * 8 <= capBits) return v;
    }
    throw new Error('Testo troppo lungo per il QR (max ~367 byte)');
  }

  function buildCodewords(bytes, version) {
    const [, totalDataCw, ecPerBlock, groups] = VERSIONS_L[version];
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    // Byte mode = 0100
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    const maxBits = totalDataCw * 8;
    const term = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCw = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataCw.push(b);
    }
    const padBytes = [0xEC, 0x11];
    let pIdx = 0;
    while (dataCw.length < totalDataCw) {
      dataCw.push(padBytes[pIdx++ & 1]);
    }

    // Split into RS blocks & interleave
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [count, cwLen] of groups) {
      for (let i = 0; i < count; i++) {
        const blk = dataCw.slice(offset, offset + cwLen);
        offset += cwLen;
        dataBlocks.push(blk);
        ecBlocks.push(rsCompute(blk, ecPerBlock));
      }
    }

    const out = [];
    const maxDataLen = Math.max(...dataBlocks.map(b => b.length));
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (i < dataBlocks[b].length) out.push(dataBlocks[b][i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        out.push(ecBlocks[b][i]);
      }
    }
    return out;
  }

  function formatBits(mask) {
    // ECC Level L = 01
    const data = (0b01 << 3) | (mask & 7);
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
      if (rem & (1 << i)) rem ^= 0x537 << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function versionBits(version) {
    let rem = version << 12;
    for (let i = 17; i >= 12; i--) {
      if (rem & (1 << i)) rem ^= 0x1F25 << (i - 12);
    }
    return (version << 12) | rem;
  }

  function maskBit(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
      case 6: return (((r * c) % 2 + (r * c) % 3) % 2) === 0;
      case 7: return (((r + c) % 2 + (r * c) % 3) % 2) === 0;
      default: return false;
    }
  }

  function createBaseMatrix(version) {
    const size = version * 4 + 17;
    const mod = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mod[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    };

    const drawFinder = (tr, tc) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = tr + dr, c = tc + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const onBorder = dr === -1 || dr === 7 || dc === -1 || dc === 7;
          const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
          setFunc(r, c, !onBorder && dist !== 2);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    // Alignment patterns
    const centers = VERSIONS_L[version][4];
    for (let i = 0; i < centers.length; i++) {
      for (let j = 0; j < centers.length; j++) {
        const cr = centers[i], cc = centers[j];
        if (isFunc[cr][cc]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            setFunc(cr + dr, cc + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
          }
        }
      }
    }

    // Reserve format areas + dark module
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        setFunc(8, i, false);
        setFunc(i, 8, false);
      }
    }
    for (let i = 0; i < 8; i++) {
      setFunc(8, size - 1 - i, false);
      setFunc(size - 1 - i, 8, false);
    }
    setFunc(4 * version + 9, 8, true);

    // Version info (v >= 7)
    if (version >= 7) {
      const vb = versionBits(version);
      for (let i = 0; i < 18; i++) {
        const bit = Boolean((vb >>> i) & 1);
        const a = Math.floor(i / 3);
        const b = size - 11 + (i % 3);
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }

    return { size, mod, isFunc };
  }

  function applyFormat(mod, size, mask) {
    const bits = formatBits(mask);
    const bit = i => ((bits >>> i) & 1);
    for (let i = 0; i <= 5; i++) mod[8][i] = bit(14 - i);
    mod[8][7] = bit(8);
    mod[8][8] = bit(7);
    mod[7][8] = bit(6);
    for (let i = 9; i < 15; i++) mod[14 - i][8] = bit(14 - i);

    for (let i = 0; i < 8; i++) mod[8][size - 1 - i] = bit(i);
    for (let i = 0; i < 7; i++) mod[size - 1 - i][8] = bit(14 - i);
  }

  function placeData(mod, isFunc, size, codewords) {
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? (size - 1 - step) : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (isFunc[r][c]) continue;
          let dark = 0;
          if (bitIdx < totalBits) {
            dark = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          mod[r][c] = dark;
        }
      }
      upward = !upward;
    }
  }

  function computePenalty(mod, size) {
    let penalty = 0;
    // Rule 1: runs of 5+
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (mod[r][c] === mod[r][c - 1]) {
          run++;
          if (run === 5) penalty += 3;
          else if (run > 5) penalty += 1;
        } else run = 1;
      }
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (mod[r][c] === mod[r - 1][c]) {
          run++;
          if (run === 5) penalty += 3;
          else if (run > 5) penalty += 1;
        } else run = 1;
      }
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = mod[r][c];
        if (v === mod[r][c + 1] && v === mod[r + 1][c] && v === mod[r + 1][c + 1]) penalty += 3;
      }
    }
    // Rule 3: finder-like patterns
    const pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    const matchLine = (arr) => {
      for (let i = 0; i <= arr.length - 11; i++) {
        let m1 = true, m2 = true;
        for (let k = 0; k < 11; k++) {
          if (arr[i + k] !== pat1[k]) m1 = false;
          if (arr[i + k] !== pat2[k]) m2 = false;
          if (!m1 && !m2) break;
        }
        if (m1 || m2) penalty += 40;
      }
    };
    for (let r = 0; r < size; r++) matchLine(mod[r]);
    const col = new Uint8Array(size);
    for (let c = 0; c < size; c++) {
      for (let r = 0; r < size; r++) col[r] = mod[r][c];
      matchLine(col);
    }
    // Rule 4: dark/light balance
    let dark = 0;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (mod[r][c]) dark++;
    const pct = (dark * 100) / (size * size);
    penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return penalty;
  }

  function encode(text) {
    const bytes = toUtf8Bytes(String(text || ''));
    const version = selectVersion(bytes.length);
    const codewords = buildCodewords(bytes, version);
    const base = createBaseMatrix(version);
    placeData(base.mod, base.isFunc, base.size, codewords);

    let bestMask = 0;
    let bestScore = Infinity;
    let bestMod = null;

    for (let mask = 0; mask < 8; mask++) {
      const m = base.mod.map(row => new Uint8Array(row));
      for (let r = 0; r < base.size; r++) {
        for (let c = 0; c < base.size; c++) {
          if (!base.isFunc[r][c] && maskBit(mask, r, c)) m[r][c] ^= 1;
        }
      }
      applyFormat(m, base.size, mask);
      const score = computePenalty(m, base.size);
      if (score < bestScore) {
        bestScore = score;
        bestMask = mask;
        bestMod = m;
      }
    }

    return { version, size: base.size, mask: bestMask, modules: bestMod };
  }

  function toSvg(text, opts = {}) {
    const qr = encode(text);
    const margin = opts.margin !== undefined ? opts.margin : 3;
    const total = qr.size + margin * 2;
    const px = opts.size || 184;
    const fg = opts.fg || '#0B0714';
    const bg = opts.bg || '#FFFFFF';
    let d = '';
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          d += `M${c + margin},${r + margin}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="QR Code pairing GamesHub"><rect width="${total}" height="${total}" fill="${bg}"/><path d="${d}" fill="${fg}"/></svg>`;
  }

  const api = { encode, toSvg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) global.GH_QR = api;
})(typeof window !== 'undefined' ? window : globalThis);
