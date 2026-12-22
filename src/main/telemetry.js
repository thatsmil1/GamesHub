const os = require('os');
const fs = require('fs');
const { execFile, execFileSync } = require('child_process');
const store = require('./store');
const { AmdGpuController } = require('./amd-gpu');
const bridgeClient = require('./sensor-bridge-client');

let koffi = null;
try { koffi = require('koffi'); } catch { koffi = null; }

// Fast native disk free-space helper (<0.1ms, zero PowerShell spawn)
let getDiskFreeSpaceExW = null;
let setSuspendState = null;
if (koffi) {
  try {
    const k32 = koffi.load('kernel32.dll');
    getDiskFreeSpaceExW = k32.func('int GetDiskFreeSpaceExW(const uint16* dir, _Out_ uint64* freeBytesAvailable, _Out_ uint64* totalBytes, _Out_ uint64* totalFreeBytes)');
  } catch { getDiskFreeSpaceExW = null; }
  try {
    const powrprof = koffi.load('powrprof.dll');
    setSuspendState = powrprof.func('bool SetSuspendState(bool bHibernate, bool bForce, bool bWakeupEventsDisabled)');
  } catch { setSuspendState = null; }
}

const NVME_CONTROLLERS = {
  'VEN_1E4B&DEV_1602': { controller: 'Maxio MAP1602', dram: 'DRAM-less (HMB)', maxSpeed: '~7300 MB/s' },
  'VEN_1E4B&DEV_1202': { controller: 'Maxio MAP1202', dram: 'DRAM-less (HMB)', maxSpeed: '~3500 MB/s' },
  'VEN_144D&DEV_A80A': { controller: 'Samsung Elpis', dram: 'DRAM Cache', maxSpeed: '~7000 MB/s' },
  'VEN_144D&DEV_A80C': { controller: 'Samsung Pascal', dram: 'DRAM Cache', maxSpeed: '~7450 MB/s' },
  'VEN_144D&DEV_A808': { controller: 'Samsung Phoenix', dram: 'DRAM Cache', maxSpeed: '~3500 MB/s' },
  'VEN_1987&DEV_5018': { controller: 'Phison E18', dram: 'DRAM Cache', maxSpeed: '~7300 MB/s' },
  'VEN_1987&DEV_5026': { controller: 'Phison E26', dram: 'DRAM Cache', maxSpeed: '~12000 MB/s' },
  'VEN_1987&DEV_5021': { controller: 'Phison E21T', dram: 'DRAM-less (HMB)', maxSpeed: '~5000 MB/s' },
  'VEN_1987&DEV_5027': { controller: 'Phison E27T', dram: 'DRAM-less (HMB)', maxSpeed: '~7400 MB/s' },
  'VEN_15B7&DEV_5030': { controller: 'WD Polaris', dram: 'DRAM Cache', maxSpeed: '~7300 MB/s' },
  'VEN_15B7&DEV_5017': { controller: 'WD In-House', dram: 'DRAM-less (HMB)', maxSpeed: '~5150 MB/s' },
  'VEN_1C5C&DEV_174A': { controller: 'SK Hynix', dram: 'DRAM Cache', maxSpeed: '~7000 MB/s' },
  'VEN_1C5C&DEV_1959': { controller: 'SK Hynix', dram: 'DRAM Cache', maxSpeed: '~7000 MB/s' }
};

function readDiskSpaceNative(letter) {
  if (!getDiskFreeSpaceExW || !letter) return null;
  try {
    const root = `${letter}:\\`;
    const u16 = Buffer.from(root + '\0', 'utf16le');
    const freeAvail = [0n], total = [0n], totalFree = [0n];
    if (!getDiskFreeSpaceExW(u16, freeAvail, total, totalFree)) return null;
    const tBytes = Number(total[0]);
    const fBytes = Number(totalFree[0]);
    if (tBytes <= 0) return null;
    const totalGb = Math.round((tBytes / 1073741824) * 10) / 10;
    const freeGb = Math.round((fBytes / 1073741824) * 10) / 10;
    const usedGb = Math.round((totalGb - freeGb) * 10) / 10;
    const usedPct = Math.round((usedGb / totalGb) * 100);
    return { totalGb, freeGb, usedGb, usedPct };
  } catch {
    return null;
  }
}

let cachedDriveSpace = {};
let cachedDriveSpaceAt = 0;

let cachedStatic = null;
let prevCpu = os.cpus();
let gpuController = null;
let history = [];
let customCaseFanActive = false;

function getGpuCtrl() {
  if (!gpuController) {
    gpuController = new AmdGpuController();
  }
  return gpuController;
}

function getCpuUsagePercent() {
  const cur = os.cpus();
  let idleDiff = 0;
  let totalDiff = 0;
  for (let i = 0; i < cur.length; i++) {
    const p = prevCpu[i]?.times;
    const c = cur[i].times;
    if (!p) continue;
    const pTotal = p.user + p.nice + p.sys + p.idle + p.irq;
    const cTotal = c.user + c.nice + c.sys + c.idle + c.irq;
    idleDiff += c.idle - p.idle;
    totalDiff += cTotal - pTotal;
  }
  prevCpu = cur;
  if (totalDiff <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((1 - idleDiff / totalDiff) * 100)));
}

function getStaticHardwareInfo() {
  if (cachedStatic) return cachedStatic;

  let gpuName = 'AMD Radeon GPU';
  let driverVersion = 'N/D';
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        'Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion | ConvertTo-Json -Compress'
      ],
      { encoding: 'utf8', timeout: 6000, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const parsed = JSON.parse(out);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const amd = list.find(v => v && /RX\s*9070|Radeon\s+RX/i.test(v.Name)) ||
                list.find(v => v && /AMD|Radeon/i.test(v.Name)) ||
                list[0];
    if (amd) {
      gpuName = amd.Name || gpuName;
      driverVersion = amd.DriverVersion || driverVersion;
    }
  } catch {}

  const adrenalinInstalled = fs.existsSync('C:\\Program Files\\AMD\\CNext\\CNext\\RadeonSoftware.exe');
  const openRgbInstalled = fs.existsSync('C:\\Program Files\\OpenRGB');
  const fanControlInstalled =
    fs.existsSync('C:\\Program Files\\FanControl') ||
    fs.existsSync('C:\\Program Files (x86)\\FanControl');

  let ramSpec = { type: 'RAM', speedMts: null, sticks: 0, capPerStickGb: 0, brand: '', label: 'RAM' };
  let staticDrives = [];
  let moboName = '';
  try {
    const psScript = `
      $mb = Get-CimInstance Win32_BaseBoard -ErrorAction SilentlyContinue | Select-Object -First 1;
      $mbName = if ($mb) { (($mb.Manufacturer, $mb.Product) -join ' ').Trim() } else { '' };
      $ram = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object {
        @{ Manufacturer=$_.Manufacturer; CapGB=[math]::Round($_.Capacity/1GB,0); Speed=$_.Speed; Configured=$_.ConfiguredClockSpeed; Type=$_.SMBIOSMemoryType }
      });
      $nvmeCtrl = Get-PnpDevice -Class SCSIAdapter -Status OK -ErrorAction SilentlyContinue | Where-Object { $_.FriendlyName -match 'NVM Express' } | Select-Object -First 1;
      $nvmeId = if ($nvmeCtrl) { $nvmeCtrl.InstanceId } else { '' };
      $pcieGen = 0; $pcieWidth = 0;
      if ($nvmeId) {
        $g = (Get-PnpDeviceProperty -InstanceId $nvmeId -KeyName 'DEVPKEY_PciDevice_CurrentLinkSpeed' -ErrorAction SilentlyContinue).Data;
        $w = (Get-PnpDeviceProperty -InstanceId $nvmeId -KeyName 'DEVPKEY_PciDevice_CurrentLinkWidth' -ErrorAction SilentlyContinue).Data;
        if ($g) { $pcieGen = [int]$g }; if ($w) { $pcieWidth = [int]$w };
      }
      $pdisks = @(Get-PhysicalDisk -ErrorAction SilentlyContinue);
      $drives = @(Get-Disk -ErrorAction SilentlyContinue | ForEach-Object {
        $d = $_;
        $letters = @(Get-Partition -DiskNumber $d.Number -ErrorAction SilentlyContinue | Where-Object DriveLetter | Select-Object -ExpandProperty DriveLetter);
        $pd = $pdisks | Where-Object { $_.FriendlyName -eq $d.FriendlyName } | Select-Object -First 1;
        foreach ($l in $letters) {
          @{
            letter = [string]$l;
            model = [string]$d.FriendlyName;
            busType = [string]$d.BusType;
            mediaType = if ($pd) { [string]$pd.MediaType } else { 'SSD' };
            health = if ($pd) { [string]$pd.HealthStatus } else { 'Healthy' };
            firmware = if ($pd) { [string]$pd.FirmwareVersion } else { '' };
            sizeGb = [math]::Round($d.Size/1GB, 1);
            nvmeId = if ($d.BusType -eq 'NVMe') { $nvmeId } else { '' };
            pcieGen = if ($d.BusType -eq 'NVMe') { $pcieGen } else { 0 };
            pcieWidth = if ($d.BusType -eq 'NVMe') { $pcieWidth } else { 0 };
          }
        }
      });
      @{ moboName=$mbName; ram=$ram; drives=$drives } | ConvertTo-Json -Depth 4 -Compress
    `;
    const raw = execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], {
      encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore']
    });
    const parsed = JSON.parse(raw);
    moboName = String(parsed.moboName || '').replace(/\s+/g, ' ').trim();
    const ramArr = Array.isArray(parsed.ram) ? parsed.ram : (parsed.ram ? [parsed.ram] : []);
    if (ramArr.length) {
      const first = ramArr[0];
      const tCode = Number(first.Type);
      const type = tCode === 34 ? 'DDR5' : (tCode === 26 ? 'DDR4' : (tCode === 24 ? 'DDR3' : 'RAM'));
      const speedMts = Number(first.Configured || first.Speed) || null;
      const capPerStickGb = Number(first.CapGB) || 0;
      const brand = String(first.Manufacturer || '').trim();
      ramSpec = {
        type,
        speedMts,
        sticks: ramArr.length,
        capPerStickGb,
        brand,
        label: speedMts ? `${type} ${speedMts} MT/s` : type
      };
    }
    const dArr = Array.isArray(parsed.drives) ? parsed.drives : (parsed.drives ? [parsed.drives] : []);
    staticDrives = dArr.map(d => {
      const idUpper = String(d.nvmeId || '').toUpperCase();
      let meta = null;
      for (const [k, v] of Object.entries(NVME_CONTROLLERS)) {
        if (idUpper.includes(k)) { meta = v; break; }
      }
      const pcieLabel = d.busType === 'NVMe' && d.pcieGen
        ? `NVMe Gen${d.pcieGen}×${d.pcieWidth || 4}`
        : (d.busType === 'SATA' ? 'SATA III' : (d.busType || d.mediaType));
      const fallbackSpeed = d.busType === 'NVMe'
        ? (d.pcieGen >= 5 ? '~12000 MB/s' : d.pcieGen === 4 ? '~7000 MB/s' : '~3500 MB/s')
        : (d.mediaType === 'HDD' ? '~160 MB/s' : '~550 MB/s');
      return {
        letter: d.letter,
        model: d.model,
        mediaType: d.mediaType,
        busType: d.busType,
        health: d.health || 'Healthy',
        firmware: d.firmware || '',
        pcieGen: d.pcieGen || 0,
        pcieWidth: d.pcieWidth || 0,
        pcieLabel,
        controller: meta ? meta.controller : '',
        dram: meta ? meta.dram : (d.mediaType === 'HDD' ? 'HDD' : 'N/D'),
        maxSpeed: meta ? meta.maxSpeed : fallbackSpeed,
        totalGb: d.sizeGb || 0,
        usedGb: 0,
        freeGb: 0,
        usedPct: 0
      };
    });
  } catch {}

  const cpus = os.cpus();
  cachedStatic = {
    gpuName,
    driverVersion,
    cpuName: cpus[0] ? cpus[0].model.trim() : 'CPU',
    cpuCores: cpus.length,
    moboName: moboName || '',
    ramTotalGb: Math.round((os.totalmem() / 1024 / 1024 / 1024) * 10) / 10,
    ramSpec,
    staticDrives,
    hostname: os.hostname(),
    adrenalinInstalled,
    openRgbInstalled,
    fanControlInstalled
  };
  return cachedStatic;
}

async function getTelemetrySnapshot({ display, padStatus } = {}) {
  const staticInfo = getStaticHardwareInfo();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedGb = Math.round(((totalMem - freeMem) / 1024 / 1024 / 1024) * 10) / 10;
  const cpuFallback = getCpuUsagePercent();

  const gpu = getGpuCtrl().getGpuTelemetry();
  const bridgeRes = await bridgeClient.fetchSnapshot(store.DATA_DIR, gpu.tempHotspotC || gpu.tempEdgeC || 0);
  const bSnap = bridgeRes.online ? bridgeRes.snapshot : null;

  const cpuPct = (bSnap && bSnap.cpu && bSnap.cpu.loadPct !== null) ? bSnap.cpu.loadPct : cpuFallback;
  const cpuTempC = (bSnap && bSnap.cpu && bSnap.cpu.tempC !== null) ? bSnap.cpu.tempC : null;
  const fans = (bSnap && Array.isArray(bSnap.fans)) ? bSnap.fans : [];
  customCaseFanActive = fans.some(f => f && f.mode && f.mode !== 'auto');

  const emergencyActive = Boolean(gpu.emergencyActive || (bSnap && bSnap.safety && bSnap.safety.emergencyActive));
  const emergencyReason = (bSnap && bSnap.safety && bSnap.safety.reason)
    ? bSnap.safety.reason
    : (gpu.emergencyActive ? `GPU ${gpu.tempHotspotC || gpu.tempEdgeC}°C` : '');

  history.push({
    ts: Date.now(),
    cpuPct,
    gpuPct: gpu.usagePct !== null ? gpu.usagePct : 0,
    gpuTempC: gpu.tempEdgeC !== null ? gpu.tempEdgeC : 0,
    cpuTempC: cpuTempC !== null ? cpuTempC : 0,
    fps: gpu.fps || 0
  });
  if (history.length > 30) history = history.slice(history.length - 30);

  const nowMs = Date.now();
  if (nowMs - cachedDriveSpaceAt > 10000) {
    cachedDriveSpaceAt = nowMs;
    for (const d of (staticInfo.staticDrives || [])) {
      const sp = readDiskSpaceNative(d.letter);
      if (sp) cachedDriveSpace[d.letter] = sp;
    }
  }
  const bStorage = (bSnap && Array.isArray(bSnap.storage)) ? bSnap.storage : [];
  const drives = (staticInfo.staticDrives || []).map(d => {
    const sp = cachedDriveSpace[d.letter] || {};
    const matchTemp = bStorage.find(s => s && s.name && d.model && s.name.toLowerCase().includes(d.model.split(' ')[0].toLowerCase()));
    return {
      ...d,
      totalGb: sp.totalGb !== undefined ? sp.totalGb : d.totalGb,
      usedGb: sp.usedGb !== undefined ? sp.usedGb : d.usedGb,
      freeGb: sp.freeGb !== undefined ? sp.freeGb : d.freeGb,
      usedPct: sp.usedPct !== undefined ? sp.usedPct : d.usedPct,
      tempC: matchTemp && matchTemp.tempC ? matchTemp.tempC : null
    };
  });

  return {
    ...staticInfo,
    cpuUsage: cpuPct,
    ramUsedGb: usedGb,
    ramTotalGb: staticInfo.ramTotalGb,
    ramPercent: Math.round(((totalMem - freeMem) / totalMem) * 100),
    ramSpec: staticInfo.ramSpec,
    drives,
    display: display || { width: 3840, height: 2160, refreshRate: 160 },
    pad: padStatus || { available: false, connected: false, batteryLabel: 'Pad scollegato' },
    gpu,
    cpu: {
      name: (bSnap && bSnap.cpu && bSnap.cpu.name) || staticInfo.cpuName,
      loadPct: cpuPct,
      tempC: cpuTempC,
      powerW: bSnap && bSnap.cpu ? bSnap.cpu.powerW : null,
      coreClockMHz: bSnap && bSnap.cpu ? bSnap.cpu.coreClockMHz : null,
      voltageV: bSnap && bSnap.cpu ? bSnap.cpu.voltageV : null
    },
    motherboard: bSnap ? bSnap.motherboard : null,
    storage: bSnap ? bSnap.storage : [],
    network: bSnap ? bSnap.network : null,
    fans,
    bridge: {
      online: bridgeRes.online,
      elevated: Boolean(bSnap && bSnap.meta && bSnap.meta.elevated),
      taskInstalled: bridgeClient.isTaskInstalled(),
      fanControlCount: (bSnap && bSnap.meta && bSnap.meta.fanControlCount) || 0
    },
    safety: {
      emergencyActive,
      reason: emergencyReason
    },
    fanConfig: store.getConfig().fanConfig,
    history,
    timestamp: Date.now()
  };
}

function setGpuFan(opts = {}) {
  const res = getGpuCtrl().setGpuFanControl(opts);
  if (res.ok) {
    const prev = store.getConfig().fanConfig || {};
    store.saveConfig({
      fanConfig: {
        ...prev,
        gpuMode: res.mode,
        gpuPreset: res.preset || prev.gpuPreset,
        gpuTargetPct: res.targetPct !== undefined ? res.targetPct : prev.gpuTargetPct,
        gpuZeroRpm: res.zeroRpm !== undefined ? res.zeroRpm : prev.gpuZeroRpm
      }
    });
  }
  return res;
}

async function setCaseFan(opts = {}) {
  const res = await bridgeClient.setFan(store.DATA_DIR, opts);
  if (res.ok) {
    const prev = store.getConfig().fanConfig || {};
    const nextMode = opts.mode || prev.caseMode || 'auto';
    if (opts.id === 'all_case' || !opts.id) {
      store.saveConfig({
        fanConfig: {
          ...prev,
          caseMode: nextMode,
          casePreset: opts.preset || prev.casePreset,
          caseTargetPct: opts.targetPct !== undefined ? opts.targetPct : prev.caseTargetPct,
          caseSource: opts.source || prev.caseSource
        }
      });
    }
    customCaseFanActive = Array.isArray(res.fans) ? res.fans.some(f => f.mode !== 'auto') : nextMode !== 'auto';
  }
  return res;
}

async function applyGlobalFanPreset(preset) {
  if (preset === 'auto') {
    const gpuRes = setGpuFan({ mode: 'auto' });
    const caseRes = await bridgeClient.resetAllFans(store.DATA_DIR);
    const prev = store.getConfig().fanConfig || {};
    store.saveConfig({ fanConfig: { ...prev, gpuMode: 'auto', caseMode: 'auto' } });
    customCaseFanActive = false;
    return { ok: gpuRes.ok || caseRes.ok, gpuRes, caseRes };
  }
  const p = ['silent', 'balanced', 'turbo'].includes(preset) ? preset : 'balanced';
  const gpuRes = setGpuFan({ mode: 'dynamic', preset: p });
  const caseRes = await setCaseFan({ id: 'all_case', mode: 'dynamic', preset: p, source: 'max' });
  return { ok: gpuRes.ok || caseRes.ok, gpuRes, caseRes };
}

async function resetAllFans() {
  return await applyGlobalFanPreset('auto');
}

function getBridgeStatus() {
  return bridgeClient.getHealth();
}

function installBridge(appRoot) {
  return bridgeClient.installBridgeTask(appRoot, store.DATA_DIR);
}

function uninstallBridge(appRoot) {
  customCaseFanActive = false;
  return bridgeClient.uninstallBridgeTask(appRoot, store.DATA_DIR);
}

function hasActiveCustomCaseFan() {
  return customCaseFanActive;
}

async function sendCaseFanHeartbeat() {
  if (!customCaseFanActive) return;
  const gpu = getGpuCtrl().getGpuTelemetry();
  await bridgeClient.fetchSnapshot(store.DATA_DIR, gpu.tempHotspotC || gpu.tempEdgeC || 0);
}

async function shutdownTelemetry() {
  try {
    await bridgeClient.resetAllFans(store.DATA_DIR);
  } catch {}
  try {
    if (gpuController) {
      gpuController.shutdown({ resetFans: true });
      gpuController = null;
    }
  } catch {}
  customCaseFanActive = false;
}

function suspendPc() {
  if (setSuspendState) {
    setTimeout(() => {
      try { setSuspendState(false, false, false); } catch {}
    }, 300).unref();
    return { ok: true };
  }
  const ps = "Add-Type -Namespace Win32 -Name Power -MemberDefinition '[DllImport(\"powrprof.dll\")] public static extern bool SetSuspendState(bool bHibernate, bool bForce, bool bWakeupEventsDisabled);'; [void][Win32.Power]::SetSuspendState($false, $false, $false)";
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], { windowsHide: true }, () => {});
  return { ok: true };
}

function get3DSettings() {
  return getGpuCtrl().get3DSettings();
}

function update3DSettings(patch) {
  return getGpuCtrl().update3DSettings(patch);
}

function apply3DPreset(presetId) {
  return getGpuCtrl().apply3DPreset(presetId);
}

function resetShaderCache() {
  return getGpuCtrl().resetShaderCache();
}

module.exports = {
  getStaticHardwareInfo,
  getTelemetrySnapshot,
  setGpuFan,
  setCaseFan,
  applyGlobalFanPreset,
  resetAllFans,
  get3DSettings,
  update3DSettings,
  apply3DPreset,
  resetShaderCache,
  getBridgeStatus,
  installBridge,
  uninstallBridge,
  hasActiveCustomCaseFan,
  sendCaseFanHeartbeat,
  shutdownTelemetry,
  suspendPc
};
