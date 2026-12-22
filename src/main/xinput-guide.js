const EventEmitter = require('events');

const XINPUT_GAMEPAD_GUIDE = 0x0400;
const BUTTON_MAP = {
  up:    0x0001,
  down:  0x0002,
  left:  0x0004,
  right: 0x0008,
  start: 0x0010,
  back:  0x0020,
  lb:    0x0100,
  rb:    0x0200,
  a:     0x1000,
  b:     0x2000,
  x:     0x4000,
  y:     0x8000
};
const DIR_KEYS = ['up', 'down', 'left', 'right'];
const ACTION_KEYS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'start', 'back'];
const STICK_DEADZONE = 13500;
const REPEAT_INITIAL_MS = 220;
const REPEAT_INTERVAL_MS = 75;
const ERROR_SUCCESS = 0;

class XInputGuideMonitor extends EventEmitter {
  constructor() {
    super();
    this.available = false;
    this.error = null;
    this.XInputGetStateEx = null;
    this.XInputGetBatteryInformation = null;
    this.timer = null;
    this.prevGuide = [false, false, false, false];
    this.prevButtons = {};
    this.dirHoldStart = {};
    this.dirLastEmit = {};
    this.lastBatteryPoll = 0;
    this.cachedControllerName = '';
    this.detectingControllerName = false;
    this.lastStatus = {
      available: false,
      connected: false,
      slot: null,
      controllerName: '',
      batteryType: 'NONE',
      batteryLevel: null,
      batteryLabel: 'Nessun pad'
    };
    this._init();
  }

  _init() {
    try {
      const koffi = require('koffi');
      const k32 = koffi.load('kernel32.dll');
      const LoadLibraryA = k32.func('void* __stdcall LoadLibraryA(const char* name)');
      const GetProcAddress = k32.func('void* __stdcall GetProcAddress(void* hMod, uintptr_t proc)');

      const dllName = LoadLibraryA('xinput1_4.dll') ? 'xinput1_4.dll' : 'xinput1_3.dll';
      const hMod = LoadLibraryA(dllName);
      if (!hMod) throw new Error('Impossibile caricare XInput DLL');

      const fnPtr = GetProcAddress(hMod, 100);
      if (!fnPtr) throw new Error('Ordinal 100 (XInputGetStateEx) non trovato');

      const XInputGamepad = koffi.struct('GH_XINPUT_GAMEPAD', {
        wButtons: 'uint16',
        bLeftTrigger: 'uint8',
        bRightTrigger: 'uint8',
        sThumbLX: 'int16',
        sThumbLY: 'int16',
        sThumbRX: 'int16',
        sThumbRY: 'int16'
      });
      const XInputState = koffi.struct('GH_XINPUT_STATE', {
        dwPacketNumber: 'uint32',
        Gamepad: XInputGamepad
      });
      const XInputGetStateExProto = koffi.proto(
        'uint32 __stdcall GH_XInputGetStateEx(uint32 dwUserIndex, _Out_ GH_XINPUT_STATE* pState)'
      );
      this.XInputGetStateEx = koffi.decode(fnPtr, XInputGetStateExProto);

      try {
        koffi.struct('GH_XINPUT_BATTERY_INFORMATION', {
          BatteryType: 'uint8',
          BatteryLevel: 'uint8'
        });
        const xlib = koffi.load(dllName);
        this.XInputGetBatteryInformation = xlib.func(
          'uint32 __stdcall XInputGetBatteryInformation(uint32 dwUserIndex, uint8 devType, _Out_ GH_XINPUT_BATTERY_INFORMATION* pBatteryInformation)'
        );
        const XInputVibration = koffi.struct('GH_XINPUT_VIBRATION', {
          wLeftMotorSpeed: 'uint16',
          wRightMotorSpeed: 'uint16'
        });
        this.XInputSetState = xlib.func(
          'uint32 __stdcall XInputSetState(uint32 dwUserIndex, GH_XINPUT_VIBRATION* pVibration)'
        );
        this._vibrationType = XInputVibration;
      } catch {
        this.XInputGetBatteryInformation = null;
      }

      this.available = true;
      this.lastStatus.available = true;
    } catch (err) {
      this.available = false;
      this.error = err.message;
      this.lastStatus = {
        available: false,
        connected: false,
        slot: null,
        batteryType: 'UNAVAILABLE',
        batteryLevel: null,
        batteryLabel: 'Pad non rilevato'
      };
    }
  }

  _processPadNavigation(slot, gamepad, now) {
    const wButtons = gamepad.wButtons || 0;
    const lx = gamepad.sThumbLX || 0;
    const ly = gamepad.sThumbLY || 0;

    const current = {
      up:    Boolean(wButtons & BUTTON_MAP.up)    || ly > STICK_DEADZONE,
      down:  Boolean(wButtons & BUTTON_MAP.down)  || ly < -STICK_DEADZONE,
      left:  Boolean(wButtons & BUTTON_MAP.left)  || lx < -STICK_DEADZONE,
      right: Boolean(wButtons & BUTTON_MAP.right) || lx > STICK_DEADZONE
    };

    for (const dir of DIR_KEYS) {
      const id = `${slot}:${dir}`;
      if (current[dir]) {
        if (!this.dirHoldStart[id]) {
          this.dirHoldStart[id] = now;
          this.dirLastEmit[id] = now;
          this.emit('gamepad-action', { slot, action: dir });
        } else if (
          now - this.dirHoldStart[id] >= REPEAT_INITIAL_MS &&
          now - this.dirLastEmit[id] >= REPEAT_INTERVAL_MS
        ) {
          this.dirLastEmit[id] = now;
          this.emit('gamepad-action', { slot, action: dir });
        }
      } else {
        delete this.dirHoldStart[id];
        delete this.dirLastEmit[id];
      }
    }

    for (const act of ACTION_KEYS) {
      const id = `${slot}:${act}`;
      const pressed = Boolean(wButtons & BUTTON_MAP[act]);
      if (pressed && !this.prevButtons[id]) {
        this.emit('gamepad-action', { slot, action: act });
      }
      this.prevButtons[id] = pressed;
    }
  }

  pollOnce() {
    if (!this.available || !this.XInputGetStateEx) return this.lastStatus;

    const now = Date.now();
    let firstConnected = null;
    for (let slot = 0; slot < 4; slot++) {
      const state = {};
      const res = this.XInputGetStateEx(slot, state);
      if (res === ERROR_SUCCESS && state.Gamepad) {
        if (firstConnected === null) firstConnected = slot;
        const buttons = state.Gamepad.wButtons || 0;
        const guideNow = (buttons & XINPUT_GAMEPAD_GUIDE) !== 0;
        if (guideNow && !this.prevGuide[slot]) {
          this.emit('guide-pressed', { slot, timestamp: now });
        }
        this.prevGuide[slot] = guideNow;
        this._processPadNavigation(slot, state.Gamepad, now);
      } else {
        this.prevGuide[slot] = false;
        for (const dir of DIR_KEYS) {
          delete this.dirHoldStart[`${slot}:${dir}`];
          delete this.dirLastEmit[`${slot}:${dir}`];
        }
        for (const act of ACTION_KEYS) {
          this.prevButtons[`${slot}:${act}`] = false;
        }
      }
    }

    if (firstConnected === null) {
      this.cachedControllerName = '';
      this.lastStatus = {
        available: true,
        connected: false,
        slot: null,
        controllerName: '',
        batteryType: 'NONE',
        batteryLevel: null,
        batteryLabel: 'Pad scollegato'
      };
      return this.lastStatus;
    }

    if (!this.cachedControllerName && !this.detectingControllerName) {
      this._detectControllerNameAsync();
    }

    if (now - this.lastBatteryPoll < 3000 && this.lastStatus.connected && this.lastStatus.slot === firstConnected) {
      return this.lastStatus;
    }
    this.lastBatteryPoll = now;

    let batteryType = 'UNKNOWN';
    let batteryLevel = null;
    let batteryLabel = 'Pad OK';

    if (this.XInputGetBatteryInformation) {
      try {
        const b = {};
        if (this.XInputGetBatteryInformation(firstConnected, 0, b) === ERROR_SUCCESS) {
          const types = ['DISCONNECTED', 'WIRED', 'ALKALINE', 'NIMH', 'UNKNOWN'];
          const levels = ['EMPTY', 'LOW', 'MEDIUM', 'FULL'];
          batteryType = types[b.BatteryType] || 'UNKNOWN';
          batteryLevel = levels[b.BatteryLevel] || null;
          if (batteryType === 'WIRED') batteryLabel = 'Pad USB';
          else if (batteryLevel === 'FULL') batteryLabel = 'Pad 100%';
          else if (batteryLevel === 'MEDIUM') batteryLabel = 'Pad ~60%';
          else if (batteryLevel === 'LOW') batteryLabel = 'Pad Basso';
          else if (batteryLevel === 'EMPTY') batteryLabel = 'Pad Scarico';
        }
      } catch {}
    }

    this.lastStatus = {
      available: true,
      connected: true,
      slot: firstConnected,
      controllerName: this.cachedControllerName || 'Controller Xbox',
      batteryType,
      batteryLevel,
      batteryLabel
    };
    return this.lastStatus;
  }

  _detectControllerNameAsync() {
    this.detectingControllerName = true;
    try {
      const { execFile } = require('child_process');
      const ps = `
        $devs = @(Get-PnpDevice -Class HIDClass,XboxComposite,Bluetooth -Status OK -ErrorAction SilentlyContinue);
        $hit = $devs | Where-Object {
          $_.FriendlyName -match 'DualSense|DualShock|Xbox Wireless Controller|Xbox.*Controller|8BitDo|Switch Pro|Steam Controller|Gamepad|Game Controller' -and
          $_.FriendlyName -notmatch 'Synthetic|sistema|multiasse|AVRCP|Bluetooth LE'
        } | Select-Object -First 1;
        if ($hit) { [string]$hit.FriendlyName } else {
          $idHit = $devs | Where-Object { $_.InstanceId -match 'VID_054C.*PID_(0CE6|0DF2|09CC|05C4)|VID_045E.*PID_(02FF|0B12|0B13|02EA|028E)|VID_2DC8|VID_057E.*PID_2009' } | Select-Object -First 1;
          if ($idHit) {
            $id = $idHit.InstanceId;
            if ($id -match '0DF2') { 'DualSense Edge' }
            elseif ($id -match '0CE6') { 'DualSense' }
            elseif ($id -match '09CC|05C4') { 'DualShock 4' }
            elseif ($id -match '2009') { 'Switch Pro Controller' }
            elseif ($id -match '2DC8') { '8BitDo Controller' }
            else { 'Xbox Controller' }
          }
        }
      `;
      execFile('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 4500, windowsHide: true }, (_err, stdout) => {
        this.detectingControllerName = false;
        const name = String(stdout || '').trim().split(/\r?\n/)[0].trim();
        if (name) {
          this.cachedControllerName = name.replace(/\s+Wireless\s+Controller$/i, '').trim() || name;
          if (this.lastStatus && this.lastStatus.connected) {
            this.lastStatus = { ...this.lastStatus, controllerName: this.cachedControllerName };
          }
        }
      });
    } catch {
      this.detectingControllerName = false;
    }
  }

  getStatus() {
    return this.lastStatus;
  }

  pulseRumble(durationMs = 320, intensity = 38000) {
    if (!this.available || !this.XInputSetState) {
      return { ok: false, error: 'Vibrazione XInput non disponibile.' };
    }
    const slot = this.lastStatus && this.lastStatus.connected && this.lastStatus.slot !== null
      ? this.lastStatus.slot
      : 0;
    try {
      const val = Math.max(0, Math.min(65535, Math.round(intensity)));
      const res = this.XInputSetState(slot, { wLeftMotorSpeed: val, wRightMotorSpeed: Math.round(val * 0.7) });
      setTimeout(() => {
        try {
          if (this.XInputSetState) this.XInputSetState(slot, { wLeftMotorSpeed: 0, wRightMotorSpeed: 0 });
        } catch {}
      }, Math.max(100, Math.min(1200, durationMs)));
      return { ok: res === ERROR_SUCCESS, slot };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  start(intervalMs = 16) {
    if (!this.available || this.timer) return;
    this.timer = setInterval(() => this.pollOnce(), intervalMs);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

module.exports = { XInputGuideMonitor };
