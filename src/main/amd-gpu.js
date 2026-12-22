let koffi = null;
try {
  koffi = require('koffi');
} catch {
  koffi = null;
}

const GPU_CURVE_PRESETS = {
  silent: {
    zeroRpm: true,
    points: [
      { tempC: 35, speedPct: 20 },
      { tempC: 55, speedPct: 30 },
      { tempC: 68, speedPct: 42 },
      { tempC: 80, speedPct: 65 },
      { tempC: 88, speedPct: 95 }
    ]
  },
  balanced: {
    zeroRpm: true,
    points: [
      { tempC: 30, speedPct: 25 },
      { tempC: 50, speedPct: 38 },
      { tempC: 65, speedPct: 55 },
      { tempC: 78, speedPct: 78 },
      { tempC: 86, speedPct: 100 }
    ]
  },
  turbo: {
    zeroRpm: false,
    points: [
      { tempC: 30, speedPct: 45 },
      { tempC: 50, speedPct: 60 },
      { tempC: 65, speedPct: 75 },
      { tempC: 76, speedPct: 90 },
      { tempC: 84, speedPct: 100 }
    ]
  }
};

// Pre-defined Koffi structs & COM vtable prototypes (declared ONCE at module load)
let ADLX_IntRange = null;
let PROTOS = null;
if (koffi) {
  ADLX_IntRange = koffi.struct('ADLX_IntRange', {
    minValue: 'int',
    maxValue: 'int',
    step: 'int'
  });

  PROTOS = {
    release: koffi.proto('adlx_release', 'long', ['void*']),
    qi: koffi.proto('adlx_qi', 'int', ['void*', 'const uint16*', '_Out_ void**']),
    outPtr: koffi.proto('adlx_out_ptr', 'int', ['void*', '_Out_ void**']),
    size: koffi.proto('adlx_size', 'uint', ['void*']),
    atPtr: koffi.proto('adlx_at_ptr', 'int', ['void*', 'uint', '_Out_ void**']),
    outStr: koffi.proto('adlx_out_str', 'int', ['void*', '_Out_ const char**']),
    outUint: koffi.proto('adlx_out_uint', 'int', ['void*', '_Out_ uint*']),
    outInt: koffi.proto('adlx_out_int', 'int', ['void*', '_Out_ int*']),
    outDouble: koffi.proto('adlx_out_double', 'int', ['void*', '_Out_ double*']),
    outBool: koffi.proto('adlx_out_bool', 'int', ['void*', '_Out_ uint8*']),
    outRange: koffi.proto('adlx_out_range', 'int', ['void*', '_Out_ ADLX_IntRange*']),
    setInt: koffi.proto('adlx_set_int', 'int', ['void*', 'int']),
    setBool: koffi.proto('adlx_set_bool', 'int', ['void*', 'uint8']),
    gpuOutPtr: koffi.proto('adlx_gpu_out_ptr', 'int', ['void*', 'void*', '_Out_ void**']),
    gpuOutBool: koffi.proto('adlx_gpu_out_bool', 'int', ['void*', 'void*', '_Out_ uint8*']),
    gpuOnly: koffi.proto('adlx_gpu_only', 'int', ['void*', 'void*']),
    noArgsInt: koffi.proto('adlx_no_args_int', 'int', ['void*']),
    ranges: koffi.proto('adlx_fan_ranges', 'int', ['void*', '_Out_ ADLX_IntRange*', '_Out_ ADLX_IntRange*']),
    isValidStates: koffi.proto('adlx_valid_states', 'int', ['void*', 'void*', '_Out_ int*']),
    setStates: koffi.proto('adlx_set_states', 'int', ['void*', 'void*'])
  };
}

function callVtbl(objPtr, slotIdx, proto, ...args) {
  const vtblPtr = koffi.decode(objPtr, 'void*');
  const slots = koffi.decode(vtblPtr, koffi.array('void*', slotIdx + 1));
  const fn = koffi.decode(slots[slotIdx], proto);
  return fn(objPtr, ...args);
}

function safeRelease(objPtr) {
  if (!objPtr || !PROTOS) return;
  try {
    callVtbl(objPtr, 1, PROTOS.release);
  } catch {}
}

class AmdGpuController {
  constructor() {
    this.adlxAvailable = false;
    this.adlxLib = null;
    this.adlxTerminate = null;
    this.sysPtr = null;
    this.discreteGpu = null;
    this.pmServices = null;
    this.tuningServices = null;
    this.settings3D = null;
    this.settings3DVersion = 0;
    this.gpuName = 'AMD Radeon RX 9070 XT';
    this.totalVramMB = 16304;
    this.speedRange = { minValue: 15, maxValue: 100, step: 1 };
    this.tempRange = { minValue: 25, maxValue: 100, step: 1 };
    this.zeroRpmSupported = false;
    this.manualFanSupported = false;

    this.mode = 'auto';
    this.preset = 'balanced';
    this.targetPct = 50;
    this.zeroRpm = true;
    this.hasUserOverride = false;

    // Optional ADL2 supplement for VRAM temp & fan %
    this.adlAvailable = false;
    this.adlCtx = null;
    this.adlAdapterIdx = -1;
    this.adlDestroy = null;
    this.adlQueryPM = null;
    this.adlMallocCb = null;

    this._initAdlx();
    this._initAdl2();
  }

  _initAdlx() {
    if (!koffi || !PROTOS) return;
    try {
      const lib = koffi.load('amdadlx64.dll');
      const qFull = lib.func('int ADLXQueryFullVersion(_Out_ uint64* ver)');
      const init = lib.func('int ADLXInitialize(uint64 ver, _Out_ void** sys)');
      const term = lib.func('int ADLXTerminate()');

      const ver = [0n];
      if (qFull(ver) !== 0) return;

      const sysRef = [null];
      if (init(ver[0], sysRef) !== 0 || !sysRef[0]) return;

      this.adlxLib = lib;
      this.adlxTerminate = term;
      this.sysPtr = sysRef[0];

      const gpusRef = [null];
      if (callVtbl(this.sysPtr, 1, PROTOS.outPtr, gpusRef) !== 0 || !gpusRef[0]) return;
      const gpus = gpusRef[0];
      const count = callVtbl(gpus, 3, PROTOS.size);
      let chosen = null;

      for (let i = 0; i < count; i++) {
        const gRef = [null];
        if (callVtbl(gpus, 11, PROTOS.atPtr, i, gRef) !== 0 || !gRef[0]) continue;
        const g = gRef[0];
        const nameRef = [null];
        const vramRef = [0];
        const typeRef = [0];
        callVtbl(g, 7, PROTOS.outStr, nameRef);
        callVtbl(g, 11, PROTOS.outUint, vramRef);
        callVtbl(g, 5, PROTOS.outInt, typeRef);

        if (!chosen && (/9070|RX\s*\d/i.test(String(nameRef[0])) || typeRef[0] === 2)) {
          chosen = g;
          this.gpuName = String(nameRef[0] || this.gpuName);
          this.totalVramMB = vramRef[0] || this.totalVramMB;
        } else {
          safeRelease(g);
        }
      }
      safeRelease(gpus);

      if (!chosen) return;
      this.discreteGpu = chosen;

      const pmRef = [null];
      if (callVtbl(this.sysPtr, 9, PROTOS.outPtr, pmRef) === 0 && pmRef[0]) {
        this.pmServices = pmRef[0];
        try {
          callVtbl(this.pmServices, 11, PROTOS.noArgsInt); // StartPerformanceMetricsTracking
        } catch {}
      }

      const tunRef = [null];
      if (callVtbl(this.sysPtr, 8, PROTOS.outPtr, tunRef) === 0 && tunRef[0]) {
        this.tuningServices = tunRef[0];
        const supFan = [0];
        if (callVtbl(this.tuningServices, 10, PROTOS.gpuOutBool, this.discreteGpu, supFan) === 0) {
          this.manualFanSupported = Boolean(supFan[0]);
        }
        if (this.manualFanSupported) {
          const fanRef = [null];
          if (callVtbl(this.tuningServices, 16, PROTOS.gpuOutPtr, this.discreteGpu, fanRef) === 0 && fanRef[0]) {
            const fan = fanRef[0];
            try {
              const sRange = {};
              const tRange = {};
              if (callVtbl(fan, 3, PROTOS.ranges, sRange, tRange) === 0) {
                if (sRange.minValue >= 0 && sRange.maxValue <= 100) this.speedRange = sRange;
                if (tRange.minValue >= 0 && tRange.maxValue <= 110) this.tempRange = tRange;
              }
              const zSup = [0];
              if (callVtbl(fan, 8, PROTOS.outBool, zSup) === 0) {
                this.zeroRpmSupported = Boolean(zSup[0]);
              }
              const zState = [0];
              if (this.zeroRpmSupported && callVtbl(fan, 9, PROTOS.outBool, zState) === 0) {
                this.zeroRpm = Boolean(zState[0]);
              }
            } finally {
              safeRelease(fan);
            }
          }
        }
      }

      const s3Ref = [null];
      if (callVtbl(this.sysPtr, 7, PROTOS.outPtr, s3Ref) === 0 && s3Ref[0]) {
        const base = s3Ref[0];
        const tryQI = (name, ver) => {
          const outR = [null];
          const r = callVtbl(base, 2, PROTOS.qi, Buffer.from(name + '\0', 'utf16le'), outR);
          if (r === 0 && outR[0]) {
            this.settings3D = outR[0];
            this.settings3DVersion = ver;
            return true;
          }
          return false;
        };
        if (tryQI('IADLX3DSettingsServices3', 3) ||
            tryQI('IADLX3DSettingsServices2', 2) ||
            tryQI('IADLX3DSettingsServices1', 1)) {
          safeRelease(base);
        } else {
          this.settings3D = base;
          this.settings3DVersion = 0;
        }
      }

      this.adlxAvailable = true;
    } catch {
      this.adlxAvailable = false;
    }
  }

  _initAdl2() {
    if (!koffi) return;
    try {
      const msvcrt = koffi.load('msvcrt.dll');
      const mallocFn = msvcrt.func('void* malloc(size_t size)');
      const MallocProto = koffi.proto('adl_malloc_cb', 'void*', ['int']);
      this.adlMallocCb = koffi.register(sz => mallocFn(sz), koffi.pointer(MallocProto));

      const adl = koffi.load('atiadlxx.dll');
      const create = adl.func('int ADL2_Main_Control_Create(adl_malloc_cb* cb, int enumConnected, _Out_ void** ctx)');
      const destroy = adl.func('int ADL2_Main_Control_Destroy(void* ctx)');
      const numAdapters = adl.func('int ADL2_Adapter_NumberOfAdapters_Get(void* ctx, _Out_ int* count)');
      const queryPM = adl.func('int ADL2_New_QueryPMLogData_Get(void* ctx, int adapterIndex, void* output)');

      const ctxRef = [null];
      if (create(this.adlMallocCb, 1, ctxRef) !== 0 || !ctxRef[0]) return;
      this.adlCtx = ctxRef[0];
      this.adlDestroy = destroy;
      this.adlQueryPM = queryPM;

      const countRef = [0];
      if (numAdapters(this.adlCtx, countRef) !== 0 || countRef[0] <= 0) return;

      const buf = Buffer.alloc(2052);
      for (let idx = 0; idx < countRef[0]; idx++) {
        buf.fill(0);
        buf.writeInt32LE(2052, 0);
        if (queryPM(this.adlCtx, idx, buf) === 0) {
          // ADLPMLogDataOutput: size(4), sensors[256] of { supported(4), value(4) }
          const edgeSup = buf.readInt32LE(4 + 8 * 8);
          const edgeVal = buf.readInt32LE(4 + 8 * 8 + 4);
          if (edgeSup && edgeVal > 0) {
            this.adlAdapterIdx = idx;
            this.adlAvailable = true;
            break;
          }
        }
      }
    } catch {
      this.adlAvailable = false;
    }
  }

  _readAdl2Supplement() {
    const out = { tempVramC: null, fanPct: null, fanRpm: null };
    if (!this.adlAvailable || !this.adlQueryPM || this.adlAdapterIdx < 0) return out;
    try {
      const buf = Buffer.alloc(2052);
      buf.writeInt32LE(2052, 0);
      if (this.adlQueryPM(this.adlCtx, this.adlAdapterIdx, buf) !== 0) return out;
      const readSensor = id => {
        const off = 4 + id * 8;
        if (buf.readInt32LE(off)) return buf.readInt32LE(off + 4);
        return null;
      };
      const vramT = readSensor(9);
      const fanPct = readSensor(15);
      const fanRpm = readSensor(14);
      if (vramT !== null && vramT > 0 && vramT < 130) out.tempVramC = vramT;
      if (fanPct !== null && fanPct >= 0 && fanPct <= 100) out.fanPct = fanPct;
      if (fanRpm !== null && fanRpm >= 0) out.fanRpm = fanRpm;
    } catch {}
    return out;
  }

  getGpuTelemetry() {
    const adl = this._readAdl2Supplement();
    const res = {
      available: this.adlxAvailable || this.adlAvailable,
      name: this.gpuName,
      totalVramMB: this.totalVramMB,
      usagePct: null,
      gpuClockMHz: null,
      vramClockMHz: null,
      tempEdgeC: null,
      tempHotspotC: null,
      tempVramC: adl.tempVramC,
      tbpW: null,
      voltageMv: null,
      vramUsedMB: null,
      fanRpm: adl.fanRpm,
      fanPct: adl.fanPct,
      fps: null,
      manualFanSupported: this.manualFanSupported,
      zeroRpmSupported: this.zeroRpmSupported,
      zeroRpm: this.zeroRpm,
      speedRange: this.speedRange,
      mode: this.mode,
      preset: this.preset,
      targetPct: this.targetPct,
      emergencyActive: false
    };

    if (this.adlxAvailable && this.pmServices && this.discreteGpu) {
      let m = null;
      let fpsObj = null;
      try {
        const mRef = [null];
        if (callVtbl(this.pmServices, 18, PROTOS.gpuOutPtr, this.discreteGpu, mRef) === 0 && mRef[0]) {
          m = mRef[0];
          const dVal = [0];
          const iVal = [0];
          if (callVtbl(m, 4, PROTOS.outDouble, dVal) === 0) res.usagePct = Math.round(dVal[0]);
          if (callVtbl(m, 5, PROTOS.outInt, iVal) === 0) res.gpuClockMHz = iVal[0];
          if (callVtbl(m, 6, PROTOS.outInt, iVal) === 0) res.vramClockMHz = iVal[0];
          if (callVtbl(m, 7, PROTOS.outDouble, dVal) === 0) res.tempEdgeC = Math.round(dVal[0]);
          if (callVtbl(m, 8, PROTOS.outDouble, dVal) === 0) res.tempHotspotC = Math.round(dVal[0]);
          if (callVtbl(m, 10, PROTOS.outDouble, dVal) === 0) res.tbpW = Math.round(dVal[0]);
          if (callVtbl(m, 11, PROTOS.outInt, iVal) === 0) res.fanRpm = iVal[0];
          if (callVtbl(m, 12, PROTOS.outInt, iVal) === 0) res.vramUsedMB = iVal[0];
          if (callVtbl(m, 13, PROTOS.outInt, iVal) === 0) res.voltageMv = iVal[0];
        }

        const fpsRef = [null];
        if (callVtbl(this.pmServices, 20, PROTOS.outPtr, fpsRef) === 0 && fpsRef[0]) {
          fpsObj = fpsRef[0];
          const fVal = [0];
          if (callVtbl(fpsObj, 4, PROTOS.outInt, fVal) === 0 && fVal[0] > 0) {
            res.fps = fVal[0];
          }
        }
      } catch {} finally {
        safeRelease(m);
        safeRelease(fpsObj);
      }
    }

    if ((res.tempHotspotC !== null && res.tempHotspotC >= 90) ||
        (res.tempEdgeC !== null && res.tempEdgeC >= 85)) {
      res.emergencyActive = true;
    }

    return res;
  }

  _buildCurvePoints({ mode, preset, targetPct }) {
    const minS = this.speedRange.minValue || 15;
    const maxS = this.speedRange.maxValue || 100;
    const clampS = v => Math.max(minS, Math.min(maxS, Math.round(v)));

    if (mode === 'manual') {
      const pct = clampS(targetPct);
      return [
        { tempC: 30, speedPct: pct },
        { tempC: 50, speedPct: pct },
        { tempC: 68, speedPct: pct },
        { tempC: 82, speedPct: Math.max(pct, 85) },
        { tempC: 90, speedPct: 100 }
      ];
    }

    const p = GPU_CURVE_PRESETS[preset] || GPU_CURVE_PRESETS.balanced;
    return p.points.map(pt => ({ tempC: pt.tempC, speedPct: clampS(pt.speedPct) }));
  }

  _applyCurveToAdlx(points, zeroRpm, dryRun = false) {
    if (!this.adlxAvailable || !this.tuningServices || !this.discreteGpu || !this.manualFanSupported) {
      return { ok: false, error: 'ADLX manual fan tuning non disponibile.' };
    }

    let fan = null;
    let stateList = null;
    try {
      const fanRef = [null];
      const rFan = callVtbl(this.tuningServices, 16, PROTOS.gpuOutPtr, this.discreteGpu, fanRef);
      if (rFan !== 0 || !fanRef[0]) return { ok: false, error: `GetManualFanTuning err ${rFan}` };
      fan = fanRef[0];

      const stListRef = [null];
      const rList = callVtbl(fan, 4, PROTOS.outPtr, stListRef);
      if (rList !== 0 || !stListRef[0]) return { ok: false, error: `GetFanTuningStates err ${rList}` };
      stateList = stListRef[0];

      const count = callVtbl(stateList, 3, PROTOS.size);
      const n = Math.min(count, points.length);
      for (let i = 0; i < n; i++) {
        const ptRef = [null];
        if (callVtbl(stateList, 11, PROTOS.atPtr, i, ptRef) !== 0 || !ptRef[0]) continue;
        const pt = ptRef[0];
        try {
          callVtbl(pt, 4, PROTOS.setInt, points[i].speedPct);
          callVtbl(pt, 6, PROTOS.setInt, points[i].tempC);
        } finally {
          safeRelease(pt);
        }
      }

      const errIdx = [-1];
      const rValid = callVtbl(fan, 6, PROTOS.isValidStates, stateList, errIdx);
      if (rValid !== 0) {
        return { ok: false, error: `Curva non valida (code=${rValid}, idx=${errIdx[0]})` };
      }

      if (dryRun) {
        return { ok: true, dryRun: true, points };
      }

      if (this.zeroRpmSupported) {
        callVtbl(fan, 10, PROTOS.setBool, zeroRpm ? 1 : 0);
      }
      const rSet = callVtbl(fan, 7, PROTOS.setStates, stateList);
      if (rSet !== 0) return { ok: false, error: `SetFanTuningStates err ${rSet}` };
      return { ok: true, points };
    } catch (err) {
      return { ok: false, error: err.message };
    } finally {
      safeRelease(stateList);
      safeRelease(fan);
    }
  }

  validateCurveReadOnly(opts) {
    const pts = this._buildCurvePoints(opts);
    return this._applyCurveToAdlx(pts, Boolean(opts.zeroRpm), true);
  }

  setGpuFanControl({ mode = 'auto', targetPct = 50, preset = 'balanced', zeroRpm } = {}) {
    if (!this.adlxAvailable || !this.tuningServices || !this.discreteGpu) {
      return { ok: false, error: 'ADLX non disponibile.' };
    }

    if (mode === 'auto') {
      try {
        const r = callVtbl(this.tuningServices, 5, PROTOS.gpuOnly, this.discreteGpu); // ResetToFactory
        this.mode = 'auto';
        this.hasUserOverride = false;
        this.zeroRpm = true;
        return { ok: r === 0 || r === 2, mode: 'auto', code: r };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }

    const usePreset = GPU_CURVE_PRESETS[preset] ? preset : 'balanced';
    const nextZeroRpm = mode === 'manual'
      ? false
      : (typeof zeroRpm === 'boolean' ? zeroRpm : GPU_CURVE_PRESETS[usePreset].zeroRpm);

    const points = this._buildCurvePoints({ mode, preset: usePreset, targetPct });
    const res = this._applyCurveToAdlx(points, nextZeroRpm, false);
    if (res.ok) {
      this.mode = mode;
      this.preset = usePreset;
      this.targetPct = Math.max(this.speedRange.minValue, Math.min(this.speedRange.maxValue, Math.round(targetPct)));
      this.zeroRpm = nextZeroRpm;
      this.hasUserOverride = true;
    }
    return {
      ...res,
      mode: this.mode,
      preset: this.preset,
      targetPct: this.targetPct,
      zeroRpm: this.zeroRpm
    };
  }

  _with3DIface(slot, useGpu, fn) {
    if (!this.adlxAvailable || !this.settings3D || !this.discreteGpu) return null;
    let iface = null;
    try {
      const ref = [null];
      const r = useGpu
        ? callVtbl(this.settings3D, slot, PROTOS.gpuOutPtr, this.discreteGpu, ref)
        : callVtbl(this.settings3D, slot, PROTOS.outPtr, ref);
      if (r !== 0 || !ref[0]) return null;
      iface = ref[0];
      return fn(iface);
    } catch {
      return null;
    } finally {
      safeRelease(iface);
    }
  }

  _readToggle(slot, useGpu, supSlot = 3, enSlot = 4) {
    return this._with3DIface(slot, useGpu, iface => {
      const sup = [0], en = [0];
      const r1 = callVtbl(iface, supSlot, PROTOS.outBool, sup);
      if (r1 !== 0 || !sup[0]) return { supported: false, enabled: false };
      callVtbl(iface, enSlot, PROTOS.outBool, en);
      return { supported: true, enabled: Boolean(en[0]) };
    }) || { supported: false, enabled: false };
  }

  _setToggle(slot, useGpu, enabled, setSlot = 5) {
    return this._with3DIface(slot, useGpu, iface => {
      const r = callVtbl(iface, setSlot, PROTOS.setBool, enabled ? 1 : 0);
      return r === 0 || r === 2;
    }) || false;
  }

  get3DSettings() {
    const out = {
      available: Boolean(this.adlxAvailable && this.settings3D),
      version: this.settings3DVersion,
      fsr4: { supported: false, enabled: false },
      fsrFg: { supported: false, enabled: false },
      afmf2: { supported: false, enabled: false },
      antiLag: { supported: false, enabled: false },
      rsr: { supported: false, enabled: false },
      boost: { supported: false, enabled: false },
      ris: { supported: false, enabled: false, sharpness: 50 },
      enhancedSync: { supported: false, enabled: false },
      frtc: { supported: false, enabled: false, fps: 60 },
      chill: { supported: false, enabled: false, minFps: 75, maxFps: 140 }
    };
    if (!out.available) return out;

    out.antiLag = this._readToggle(3, true, 3, 4);
    out.boost = this._readToggle(5, true, 3, 4);
    out.enhancedSync = this._readToggle(7, true, 3, 4);
    out.rsr = this._readToggle(14, false, 3, 4);
    if (this.settings3DVersion >= 1) out.afmf2 = this._readToggle(17, false, 3, 4);
    if (this.settings3DVersion >= 3) {
      out.fsr4 = this._readToggle(19, true, 3, 4);
      // IADLX3DFidelityFXFrameGenUpgrade: IsSupported=5, IsEnabled=6, SetEnabled=7
      out.fsrFg = this._readToggle(20, true, 5, 6);
    }

    const ris = this._with3DIface(6, true, iface => {
      const sup = [0], en = [0], sh = [50];
      if (callVtbl(iface, 3, PROTOS.outBool, sup) !== 0 || !sup[0]) return null;
      callVtbl(iface, 4, PROTOS.outBool, en);
      callVtbl(iface, 6, PROTOS.outInt, sh);
      return { supported: true, enabled: Boolean(en[0]), sharpness: sh[0] };
    });
    if (ris) out.ris = ris;

    const frtc = this._with3DIface(9, true, iface => {
      const sup = [0], en = [0], fps = [60];
      if (callVtbl(iface, 3, PROTOS.outBool, sup) !== 0 || !sup[0]) return null;
      callVtbl(iface, 4, PROTOS.outBool, en);
      callVtbl(iface, 6, PROTOS.outInt, fps);
      return { supported: true, enabled: Boolean(en[0]), fps: fps[0] };
    });
    if (frtc) out.frtc = frtc;

    const chill = this._with3DIface(4, true, iface => {
      const sup = [0], en = [0], mn = [75], mx = [140];
      if (callVtbl(iface, 3, PROTOS.outBool, sup) !== 0 || !sup[0]) return null;
      callVtbl(iface, 4, PROTOS.outBool, en);
      callVtbl(iface, 6, PROTOS.outInt, mn);
      callVtbl(iface, 7, PROTOS.outInt, mx);
      return { supported: true, enabled: Boolean(en[0]), minFps: mn[0], maxFps: mx[0] };
    });
    if (chill) out.chill = chill;

    return out;
  }

  update3DSettings(patch = {}) {
    if (!this.adlxAvailable || !this.settings3D) {
      return { ok: false, error: 'ADLX 3D Settings non disponibili.' };
    }
    try {
      // Respect AMD driver mutual exclusion (Chill vs Anti-Lag/Boost)
      if (patch.chill === true) {
        this._setToggle(3, true, false, 5);
        this._setToggle(5, true, false, 7);
      } else if (patch.antiLag === true || patch.boost === true) {
        this._setToggle(4, true, false, 8);
      }

      if (typeof patch.antiLag === 'boolean') this._setToggle(3, true, patch.antiLag, 5);
      if (typeof patch.boost === 'boolean') this._setToggle(5, true, patch.boost, 7);
      if (typeof patch.enhancedSync === 'boolean') this._setToggle(7, true, patch.enhancedSync, 5);
      if (typeof patch.rsr === 'boolean') this._setToggle(14, false, patch.rsr, 5);
      if (this.settings3DVersion >= 1 && typeof patch.afmf2 === 'boolean') this._setToggle(17, false, patch.afmf2, 5);
      if (this.settings3DVersion >= 3) {
        if (typeof patch.fsr4 === 'boolean') this._setToggle(19, true, patch.fsr4, 5);
        if (typeof patch.fsrFg === 'boolean') this._setToggle(20, true, patch.fsrFg, 7);
      }
      if (typeof patch.ris === 'boolean' || patch.risSharpness !== undefined) {
        this._with3DIface(6, true, iface => {
          if (typeof patch.ris === 'boolean') callVtbl(iface, 7, PROTOS.setBool, patch.ris ? 1 : 0);
          if (patch.risSharpness !== undefined) {
            const s = Math.max(10, Math.min(100, Math.round(Number(patch.risSharpness) || 50)));
            callVtbl(iface, 8, PROTOS.setInt, s);
          }
        });
      }
      if (typeof patch.frtc === 'boolean' || patch.frtcFps !== undefined) {
        this._with3DIface(9, true, iface => {
          if (patch.frtcFps !== undefined) {
            const f = Math.max(30, Math.min(300, Math.round(Number(patch.frtcFps) || 60)));
            callVtbl(iface, 8, PROTOS.setInt, f);
          }
          if (typeof patch.frtc === 'boolean') callVtbl(iface, 7, PROTOS.setBool, patch.frtc ? 1 : 0);
        });
      }
      if (typeof patch.chill === 'boolean' || patch.chillMin !== undefined || patch.chillMax !== undefined) {
        this._with3DIface(4, true, iface => {
          if (patch.chillMin !== undefined) callVtbl(iface, 9, PROTOS.setInt, Math.max(30, Math.min(300, Math.round(Number(patch.chillMin) || 60))));
          if (patch.chillMax !== undefined) callVtbl(iface, 10, PROTOS.setInt, Math.max(30, Math.min(300, Math.round(Number(patch.chillMax) || 90))));
          if (typeof patch.chill === 'boolean') callVtbl(iface, 8, PROTOS.setBool, patch.chill ? 1 : 0);
        });
      }
      return { ok: true, settings: this.get3DSettings() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  apply3DPreset(presetId) {
    const presets = {
      default: { fsr4: true, fsrFg: false, afmf2: false, antiLag: true, rsr: false, boost: false, ris: false, enhancedSync: false, frtc: false, chill: false },
      'hypr-rx': { fsr4: true, fsrFg: true, afmf2: true, antiLag: true, rsr: true, boost: true, ris: true, risSharpness: 60, enhancedSync: false, frtc: false, chill: false },
      'quality-4k': { fsr4: true, fsrFg: true, afmf2: false, antiLag: true, rsr: false, boost: false, ris: true, risSharpness: 40, enhancedSync: false, frtc: false, chill: false },
      competitive: { fsr4: true, fsrFg: false, afmf2: false, antiLag: true, rsr: false, boost: false, ris: true, risSharpness: 50, enhancedSync: false, frtc: true, frtcFps: 157, chill: false },
      'eco-silent': { fsr4: true, fsrFg: false, afmf2: false, antiLag: false, rsr: false, boost: false, ris: false, enhancedSync: false, frtc: false, chill: true, chillMin: 60, chillMax: 90 }
    };
    const p = presets[presetId] || presets.default;
    return this.update3DSettings(p);
  }

  resetShaderCache() {
    const ok = this._with3DIface(15, true, iface => {
      const sup = [0];
      if (callVtbl(iface, 3, PROTOS.outBool, sup) !== 0 || !sup[0]) return false;
      return callVtbl(iface, 4, PROTOS.noArgsInt) === 0;
    });
    return { ok: Boolean(ok) };
  }

  shutdown({ resetFans = true } = {}) {
    if (resetFans && this.hasUserOverride && this.adlxAvailable && this.tuningServices && this.discreteGpu) {
      try {
        callVtbl(this.tuningServices, 5, PROTOS.gpuOnly, this.discreteGpu);
      } catch {}
      this.hasUserOverride = false;
      this.mode = 'auto';
    }
    if (this.pmServices) {
      try { callVtbl(this.pmServices, 12, PROTOS.noArgsInt); } catch {}
      safeRelease(this.pmServices);
      this.pmServices = null;
    }
    safeRelease(this.tuningServices); this.tuningServices = null;
    safeRelease(this.settings3D); this.settings3D = null;
    this.settings3DVersion = 0;
    safeRelease(this.discreteGpu); this.discreteGpu = null;
    this.sysPtr = null;
    if (this.adlxTerminate) {
      try { this.adlxTerminate(); } catch {}
      this.adlxTerminate = null;
    }
    this.adlxAvailable = false;

    if (this.adlDestroy && this.adlCtx) {
      try { this.adlDestroy(this.adlCtx); } catch {}
      this.adlCtx = null;
      this.adlAvailable = false;
    }
  }
}

module.exports = {
  AmdGpuController,
  GPU_CURVE_PRESETS
};
