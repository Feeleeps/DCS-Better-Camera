import { parentPort } from 'worker_threads';
import path from 'path';
import { SmartMouseButton, SmartMouseSwitchGate } from './smartMouseGate';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const koffi = require('koffi');

const WH_KEYBOARD_LL = 13;
const WH_MOUSE_LL = 14;
const WM_KEYDOWN = 0x0100;
const WM_KEYUP = 0x0101;
const WM_SYSKEYDOWN = 0x0104;
const WM_SYSKEYUP = 0x0105;

const WM_MOUSEMOVE = 0x0200;
const WM_RBUTTONDOWN = 0x0204;
const WM_RBUTTONUP = 0x0205;
const WM_MBUTTONDOWN = 0x0207;
const WM_MBUTTONUP = 0x0208;
const WM_MOUSEWHEEL = 0x020a;
const WM_XBUTTONDOWN = 0x020b;
const WM_XBUTTONUP = 0x020c;

const PM_REMOVE = 0x0001;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const TH32CS_SNAPPROCESS = 0x00000002;
const JOY_RETURNBUTTONS = 0x0080;
const JOY_RETURNPOV = 0x0040;
const JOY_RETURNCENTERED = 0x0400;
const JOY_FLAGS = JOY_RETURNBUTTONS | JOY_RETURNPOV | JOY_RETURNCENTERED;

interface SuppressedKeyCombo {
  vkCode: number;
  modifiers: ('ctrl' | 'alt' | 'shift')[];
}

interface SuppressedMouseCombo {
  button: 'middle' | 'right' | 'x1' | 'x2';
  modifiers: ('ctrl' | 'alt' | 'shift')[];
}

interface WorkerConfig {
  suppressBoundKeys: boolean;
  wheelZoomEnabled: boolean;
  onlyWhenDcsFocused: boolean;
  nativeViewPaused: boolean;
  mouseLookButton: SmartMouseButton | null;
  mouseLookDeadzonePx: number;
  suppressedKeys: SuppressedKeyCombo[];
  suppressedMouse: SuppressedMouseCombo[];
}

let config: WorkerConfig = {
  suppressBoundKeys: true,
  wheelZoomEnabled: true,
  onlyWhenDcsFocused: true,
  nativeViewPaused: false,
  mouseLookButton: 'right',
  mouseLookDeadzonePx: 8,
  suppressedKeys: [],
  suppressedMouse: [],
};

const SYNTHETIC_MOUSE_TAG = 0x44435342;
const INPUT_MOUSE = 0;
const smartMouseGate = new SmartMouseSwitchGate();

const MOUSE_EVENT_MAP: Record<
  SmartMouseButton,
  { down: number; up: number; mouseData: number }
> = {
  right: { down: 0x0008, up: 0x0010, mouseData: 0 },
  middle: { down: 0x0020, up: 0x0040, mouseData: 0 },
  x1: { down: 0x0080, up: 0x0100, mouseData: 0x0001 },
  x2: { down: 0x0080, up: 0x0100, mouseData: 0x0002 },
};

const heldWorkerVks = new Set<number>();
const suppressedHeldVks = new Set<number>();
const suppressedHeldMouse = new Set<string>();
let recordingActive = false;
let dcsFocused = false;
let dcsRunning = false;
let lastMousePt: { x: number; y: number } | null = null;

// Load Win32 DLLs
const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');
const winmm = koffi.load('winmm.dll');
const advapi32 = koffi.load('advapi32.dll');

const HKEY_CURRENT_USER = -0x7fffffff; // (LONG)0x80000001 sign-extended for 64-bit HKEY
const HKEY_LOCAL_MACHINE = -0x7ffffffe; // (LONG)0x80000002 sign-extended for 64-bit HKEY
const RRF_RT_REG_SZ = 0x00000002;

const POINT = koffi.struct('POINT', {
  x: 'int32',
  y: 'int32',
});

const KBDLLHOOKSTRUCT = koffi.struct('KBDLLHOOKSTRUCT', {
  vkCode: 'uint32',
  scanCode: 'uint32',
  flags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'uintptr_t',
});

const MSLLHOOKSTRUCT = koffi.struct('MSLLHOOKSTRUCT', {
  pt: POINT,
  mouseData: 'uint32',
  flags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'uintptr_t',
});

const MOUSEINPUT = koffi.struct('MOUSEINPUT', {
  dx: 'int32',
  dy: 'int32',
  mouseData: 'uint32',
  dwFlags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'uintptr_t',
});

const INPUT = koffi.struct('INPUT', {
  type: 'uint32',
  mi: MOUSEINPUT,
});

const MSG = koffi.struct('MSG', {
  hwnd: 'void*',
  message: 'uint32',
  wParam: 'uintptr_t',
  lParam: 'intptr_t',
  time: 'uint32',
  pt: POINT,
});

const JOYINFOEX = koffi.struct('JOYINFOEX', {
  dwSize: 'uint32',
  dwFlags: 'uint32',
  dwXpos: 'uint32',
  dwYpos: 'uint32',
  dwZpos: 'uint32',
  dwRpos: 'uint32',
  dwUpos: 'uint32',
  dwVpos: 'uint32',
  dwButtons: 'uint32',
  dwButtonNumber: 'uint32',
  dwPOV: 'uint32',
  dwReserved1: 'uint32',
  dwReserved2: 'uint32',
});

const JOYCAPSW = koffi.struct('JOYCAPSW', {
  wMid: 'uint16',
  wPid: 'uint16',
  szPname: koffi.array('uint16', 32),
  wXmin: 'uint32',
  wXmax: 'uint32',
  wYmin: 'uint32',
  wYmax: 'uint32',
  wZmin: 'uint32',
  wZmax: 'uint32',
  wNumButtons: 'uint32',
  wPeriodMin: 'uint32',
  wPeriodMax: 'uint32',
  wRmin: 'uint32',
  wRmax: 'uint32',
  wUmin: 'uint32',
  wUmax: 'uint32',
  wVmin: 'uint32',
  wVmax: 'uint32',
  wCaps: 'uint32',
  wMaxAxes: 'uint32',
  wNumAxes: 'uint32',
  wMaxButtons: 'uint32',
  szRegKey: koffi.array('uint16', 32),
  szOEMVxD: koffi.array('uint16', 260),
});

const PROCESSENTRY32W = koffi.struct('PROCESSENTRY32W', {
  dwSize: 'uint32',
  cntUsage: 'uint32',
  th32ProcessID: 'uint32',
  th32DefaultHeapID: 'uintptr_t',
  th32ModuleID: 'uint32',
  cntThreads: 'uint32',
  th32ParentProcessID: 'uint32',
  pcPriClassBase: 'int32',
  dwFlags: 'uint32',
  szExeFile: koffi.array('uint16', 260),
});

const HOOKPROC = koffi.proto(
  'intptr_t __stdcall HOOKPROC(int nCode, uintptr_t wParam, void* lParam)'
);
const HOOKPROC_PTR = koffi.pointer(HOOKPROC);

const SetWindowsHookExW = user32.func(
  '__stdcall',
  'SetWindowsHookExW',
  'void*',
  ['int', HOOKPROC_PTR, 'void*', 'uint32']
);
const CallNextHookEx = user32.func(
  '__stdcall',
  'CallNextHookEx',
  'intptr_t',
  ['void*', 'int', 'uintptr_t', 'void*']
);
const UnhookWindowsHookEx = user32.func(
  '__stdcall',
  'UnhookWindowsHookEx',
  'bool',
  ['void*']
);
const PeekMessageW = user32.func(
  '__stdcall',
  'PeekMessageW',
  'bool',
  [koffi.out(koffi.pointer(MSG)), 'void*', 'uint32', 'uint32', 'uint32']
);
const TranslateMessage = user32.func(
  '__stdcall',
  'TranslateMessage',
  'bool',
  [koffi.pointer(MSG)]
);
const DispatchMessageW = user32.func(
  '__stdcall',
  'DispatchMessageW',
  'intptr_t',
  [koffi.pointer(MSG)]
);
const SendInput = user32.func(
  '__stdcall',
  'SendInput',
  'uint32',
  ['uint32', koffi.pointer(INPUT), 'int']
);

const GetForegroundWindow = user32.func(
  '__stdcall',
  'GetForegroundWindow',
  'void*',
  []
);
const GetWindowThreadProcessId = user32.func(
  '__stdcall',
  'GetWindowThreadProcessId',
  'uint32',
  ['void*', koffi.out('uint32*')]
);

const OpenProcess = kernel32.func(
  '__stdcall',
  'OpenProcess',
  'void*',
  ['uint32', 'bool', 'uint32']
);
const CloseHandle = kernel32.func('__stdcall', 'CloseHandle', 'bool', ['void*']);
const QueryFullProcessImageNameW = kernel32.func(
  '__stdcall',
  'QueryFullProcessImageNameW',
  'bool',
  ['void*', 'uint32', koffi.out('uint16*'), koffi.inout('uint32*')]
);
const CreateToolhelp32Snapshot = kernel32.func(
  '__stdcall',
  'CreateToolhelp32Snapshot',
  'void*',
  ['uint32', 'uint32']
);
const Process32FirstW = kernel32.func(
  '__stdcall',
  'Process32FirstW',
  'bool',
  ['void*', koffi.inout(koffi.pointer(PROCESSENTRY32W))]
);
const Process32NextW = kernel32.func(
  '__stdcall',
  'Process32NextW',
  'bool',
  ['void*', koffi.inout(koffi.pointer(PROCESSENTRY32W))]
);

const joyGetNumDevs = winmm.func('__stdcall', 'joyGetNumDevs', 'uint32', []);
const joyGetPosEx = winmm.func(
  '__stdcall',
  'joyGetPosEx',
  'uint32',
  ['uint32', koffi.inout(koffi.pointer(JOYINFOEX))]
);
const joyGetDevCapsW = winmm.func(
  '__stdcall',
  'joyGetDevCapsW',
  'uint32',
  ['uintptr_t', koffi.out(koffi.pointer(JOYCAPSW)), 'uint32']
);
const RegGetValueW = advapi32.func(
  '__stdcall',
  'RegGetValueW',
  'uint32',
  [
    'intptr_t',
    'str16',
    'str16',
    'uint32',
    'void*',
    koffi.out('uint16*'),
    koffi.inout('uint32*'),
  ]
);

let kbHookHandle: unknown = null;
let mouseHookHandle: unknown = null;

function normVk(vk: number): number {
  if (vk === 0xa0 || vk === 0xa1) return 0x10;
  if (vk === 0xa2 || vk === 0xa3) return 0x11;
  if (vk === 0xa4 || vk === 0xa5) return 0x12;
  return vk;
}

function getWorkerModifiers(): ('ctrl' | 'alt' | 'shift')[] {
  const mods: ('ctrl' | 'alt' | 'shift')[] = [];
  if (heldWorkerVks.has(0x11)) mods.push('ctrl');
  if (heldWorkerVks.has(0x12)) mods.push('alt');
  if (heldWorkerVks.has(0x10)) mods.push('shift');
  return mods;
}

function modsMatch(required: string[], held: string[]): boolean {
  if (required.length !== held.length) return false;
  return required.every((m) => held.includes(m));
}

function shouldSuppressVk(vkCode: number, isDown: boolean, isUp: boolean): boolean {
  const nvk = normVk(vkCode);
  if (isUp && suppressedHeldVks.has(nvk)) {
    suppressedHeldVks.delete(nvk);
    return true;
  }
  if (recordingActive || !config.suppressBoundKeys || config.nativeViewPaused || !dcsFocused) {
    return false;
  }
  if (isDown) {
    const heldMods = getWorkerModifiers();
    const matched = config.suppressedKeys.some(
      (c) => c.vkCode === nvk && modsMatch(c.modifiers, heldMods)
    );
    if (matched) {
      suppressedHeldVks.add(nvk);
      return true;
    }
  }
  return false;
}

function shouldSuppressMouseButton(
  btn: 'middle' | 'right' | 'x1' | 'x2',
  isDown: boolean,
  isUp: boolean
): boolean {
  if (isUp && suppressedHeldMouse.has(btn)) {
    suppressedHeldMouse.delete(btn);
    return true;
  }
  if (recordingActive || !config.suppressBoundKeys || config.nativeViewPaused || !dcsFocused) {
    return false;
  }
  if (isDown) {
    const heldMods = getWorkerModifiers();
    const matched = config.suppressedMouse.some(
      (c) => c.button === btn && modsMatch(c.modifiers, heldMods)
    );
    if (matched) {
      suppressedHeldMouse.add(btn);
      return true;
    }
  }
  return false;
}

// Keep strong module-level references so V8 GC never sweeps callbacks
const kbCallback = koffi.register(
  (nCode: number, wParam: number, lParam: unknown) => {
    if (nCode >= 0 && lParam) {
      const data = koffi.decode(lParam, KBDLLHOOKSTRUCT) as {
        vkCode: number;
      };
      const isDown = wParam === WM_KEYDOWN || wParam === WM_SYSKEYDOWN;
      const isUp = wParam === WM_KEYUP || wParam === WM_SYSKEYUP;

      if (isDown || isUp) {
        const nvk = normVk(data.vkCode);
        if (isDown) heldWorkerVks.add(nvk);
        else heldWorkerVks.delete(nvk);

        parentPort?.postMessage({
          type: isDown ? 'key_down' : 'key_up',
          vkCode: data.vkCode,
        });
        if (shouldSuppressVk(data.vkCode, isDown, isUp)) {
          return 1;
        }
      }
    }
    return CallNextHookEx(kbHookHandle, nCode, wParam, lParam);
  },
  HOOKPROC_PTR
);

function sendSyntheticMouse(
  button: SmartMouseButton,
  mode: 'down' | 'up' | 'click'
): void {
  const spec = MOUSE_EVENT_MAP[button];
  const makeInput = (dwFlags: number) => ({
    type: INPUT_MOUSE,
    mi: {
      dx: 0,
      dy: 0,
      mouseData: spec.mouseData,
      dwFlags,
      time: 0,
      dwExtraInfo: SYNTHETIC_MOUSE_TAG,
    },
  });

  if (mode === 'click') {
    SendInput(
      2,
      [makeInput(spec.down), makeInput(spec.up)],
      koffi.sizeof(INPUT)
    );
  } else {
    SendInput(
      1,
      [makeInput(mode === 'down' ? spec.down : spec.up), makeInput(0)],
      koffi.sizeof(INPUT)
    );
  }
}

function abortSmartMouseSafely(): void {
  const releaseBtn = smartMouseGate.abort();
  if (releaseBtn) {
    suppressedHeldMouse.delete(releaseBtn);
    sendSyntheticMouse(releaseBtn, 'up');
  }
}

function handleMouseButtonEvent(btn: SmartMouseButton, isDown: boolean): boolean {
  if (isDown) {
    parentPort?.postMessage({ type: 'mouse_down', button: btn });
    const suppress = shouldSuppressMouseButton(btn, true, false);
    if (
      suppress &&
      config.mouseLookButton === btn &&
      (config.mouseLookDeadzonePx ?? 0) > 0
    ) {
      smartMouseGate.beginPress(btn, Date.now());
      return true;
    }
    return suppress;
  }

  if (smartMouseGate.getActiveButton() === btn) {
    const action = smartMouseGate.endPress(btn);
    suppressedHeldMouse.delete(btn);
    parentPort?.postMessage({ type: 'mouse_up', button: btn });
    if (action === 'click') {
      sendSyntheticMouse(btn, 'click');
    } else if (action === 'release') {
      sendSyntheticMouse(btn, 'up');
    }
    return true;
  }

  parentPort?.postMessage({ type: 'mouse_up', button: btn });
  return shouldSuppressMouseButton(btn, false, true);
}

const mouseCallback = koffi.register(
  (nCode: number, wParam: number, lParam: unknown) => {
    if (nCode >= 0 && lParam) {
      const data = koffi.decode(lParam, MSLLHOOKSTRUCT) as {
        pt: { x: number; y: number };
        mouseData: number;
        dwExtraInfo: number | bigint;
      };

      if (Number(data.dwExtraInfo) === SYNTHETIC_MOUSE_TAG) {
        return CallNextHookEx(mouseHookHandle, nCode, wParam, lParam);
      }

      if (wParam === WM_MOUSEMOVE) {
        if (lastMousePt) {
          const dx = data.pt.x - lastMousePt.x;
          const dy = data.pt.y - lastMousePt.y;
          if (dx !== 0 || dy !== 0) {
            if (smartMouseGate.isActive()) {
              smartMouseGate.feedMove(dx, dy, config.mouseLookDeadzonePx ?? 8);
            }
            parentPort?.postMessage({ type: 'mouse_move', dx, dy });
          }
        }
        lastMousePt = { x: data.pt.x, y: data.pt.y };
      } else if (wParam === WM_MOUSEWHEEL) {
        const delta = ((data.mouseData >> 16) << 16) >> 16; // signed int16
        if (delta !== 0) {
          parentPort?.postMessage({ type: 'mouse_wheel', delta });
          if (!recordingActive && config.suppressBoundKeys && config.wheelZoomEnabled && !config.nativeViewPaused && dcsFocused) {
            return 1;
          }
        }
      } else if (wParam === WM_MBUTTONDOWN || wParam === WM_MBUTTONUP) {
        if (handleMouseButtonEvent('middle', wParam === WM_MBUTTONDOWN)) {
          return 1;
        }
      } else if (wParam === WM_RBUTTONDOWN || wParam === WM_RBUTTONUP) {
        if (handleMouseButtonEvent('right', wParam === WM_RBUTTONDOWN)) {
          return 1;
        }
      } else if (wParam === WM_XBUTTONDOWN || wParam === WM_XBUTTONUP) {
        const xButton = (data.mouseData >>> 16) & 0xffff;
        const btn = xButton === 1 ? 'x1' : xButton === 2 ? 'x2' : null;
        if (btn && handleMouseButtonEvent(btn, wParam === WM_XBUTTONDOWN)) {
          return 1;
        }
      }
    }
    return CallNextHookEx(mouseHookHandle, nCode, wParam, lParam);
  },
  HOOKPROC_PTR
);

function decodeUtf16Array(arr: number[]): string {
  const chars: number[] = [];
  for (const code of arr) {
    if (code === 0) break;
    chars.push(code);
  }
  return String.fromCharCode(...chars);
}

function checkForegroundDcs(): boolean {
  try {
    const hwnd = GetForegroundWindow();
    if (!hwnd) return false;
    const pidOut = [0];
    GetWindowThreadProcessId(hwnd, pidOut);
    const pid = pidOut[0];
    if (!pid) return false;
    const hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
    if (!hProc) return false;
    try {
      const buf = new Uint16Array(260);
      const sizeOut = [260];
      const ok = QueryFullProcessImageNameW(hProc, 0, buf, sizeOut);
      if (!ok) return false;
      const fullPath = String.fromCharCode(...buf.slice(0, sizeOut[0]));
      const base = path.basename(fullPath).toLowerCase();
      return base === 'dcs.exe';
    } finally {
      CloseHandle(hProc);
    }
  } catch {
    return false;
  }
}

const procEntryBuf = {
  dwSize: koffi.sizeof(PROCESSENTRY32W),
  cntUsage: 0,
  th32ProcessID: 0,
  th32DefaultHeapID: 0,
  th32ModuleID: 0,
  cntThreads: 0,
  th32ParentProcessID: 0,
  pcPriClassBase: 0,
  dwFlags: 0,
  szExeFile: new Array(260).fill(0),
};

function checkDcsProcessRunning(): boolean {
  let snap: unknown = null;
  try {
    snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (!snap) return false;
    const addr = koffi.address(snap);
    if (!addr || addr === -1n || addr === 0xffffffffffffffffn) {
      snap = null;
      return false;
    }
    procEntryBuf.dwSize = koffi.sizeof(PROCESSENTRY32W);
    if (!Process32FirstW(snap, procEntryBuf)) {
      return false;
    }
    do {
      const exeName = decodeUtf16Array(procEntryBuf.szExeFile).toLowerCase();
      if (exeName === 'dcs.exe') {
        return true;
      }
      procEntryBuf.dwSize = koffi.sizeof(PROCESSENTRY32W);
    } while (Process32NextW(snap, procEntryBuf));
    return false;
  } catch {
    return false;
  } finally {
    if (snap) {
      CloseHandle(snap);
    }
  }
}

// Track joystick states
const joyNames = new Map<number, string>();
const prevButtons = new Map<number, number>();
const prevPovDir = new Map<number, number>();

function povAngleToDir(dwPOV: number): number {
  if (dwPOV === 65535 || dwPOV > 35999) return -1;
  // 4-way quadrant: 0=Up, 1=Right, 2=Down, 3=Left
  return Math.round((dwPOV % 36000) / 9000) % 4;
}

const joyInfoBuf = {
  dwSize: koffi.sizeof(JOYINFOEX),
  dwFlags: JOY_FLAGS,
  dwXpos: 0,
  dwYpos: 0,
  dwZpos: 0,
  dwRpos: 0,
  dwUpos: 0,
  dwVpos: 0,
  dwButtons: 0,
  dwButtonNumber: 0,
  dwPOV: 65535,
  dwReserved1: 0,
  dwReserved2: 0,
};

function readRegistryString(
  rootKey: number,
  subKey: string,
  valueName: string
): string | null {
  try {
    const buf = new Uint16Array(256);
    const cbData = [buf.byteLength];
    const rc = RegGetValueW(
      rootKey,
      subKey,
      valueName,
      RRF_RT_REG_SZ,
      null,
      buf,
      cbData
    );
    if (rc !== 0) return null;
    const str = decodeUtf16Array(Array.from(buf)).trim();
    return str.length > 0 ? str : null;
  } catch {
    return null;
  }
}

function resolveJoystickName(id: number): string {
  const caps: {
    wMid?: number;
    wPid?: number;
    szPname?: number[];
    szRegKey?: number[];
  } = {};
  const capRes = joyGetDevCapsW(id, caps, koffi.sizeof(JOYCAPSW));
  if (capRes !== 0) {
    return `Joystick ${id + 1}`;
  }

  const wMid = caps.wMid ?? 0;
  const wPid = caps.wPid ?? 0;
  const szPname = caps.szPname ? decodeUtf16Array(caps.szPname).trim() : '';
  const szRegKey = caps.szRegKey ? decodeUtf16Array(caps.szRegKey).trim() : '';

  if (wMid > 0 && wPid > 0) {
    const vid = wMid.toString(16).toUpperCase().padStart(4, '0');
    const pid = wPid.toString(16).toUpperCase().padStart(4, '0');
    const vidPidKey = `VID_${vid}&PID_${pid}`;

    const oemHkcu = readRegistryString(
      HKEY_CURRENT_USER,
      `System\\CurrentControlSet\\Control\\MediaProperties\\PrivateProperties\\Joystick\\OEM\\${vidPidKey}`,
      'OEMName'
    );
    if (oemHkcu) return oemHkcu;

    const oemHklm = readRegistryString(
      HKEY_LOCAL_MACHINE,
      `SYSTEM\\CurrentControlSet\\Control\\MediaProperties\\PrivateProperties\\Joystick\\OEM\\${vidPidKey}`,
      'OEMName'
    );
    if (oemHklm) return oemHklm;
  }

  if (szRegKey) {
    const driverOem = readRegistryString(
      HKEY_CURRENT_USER,
      `System\\CurrentControlSet\\Control\\MediaResources\\Joystick\\${szRegKey}\\CurrentJoystickSettings`,
      `Joystick${id + 1}OEMName`
    );
    if (driverOem) return driverOem;
  }

  if (
    szPname &&
    szPname.toLowerCase() !== 'microsoft pc-joystick driver'
  ) {
    return szPname;
  }

  if (wMid > 0 && wPid > 0) {
    const vid = wMid.toString(16).toUpperCase().padStart(4, '0');
    const pid = wPid.toString(16).toUpperCase().padStart(4, '0');
    return `Joystick ${id + 1} (VID_${vid}&PID_${pid})`;
  }

  return `Joystick ${id + 1}`;
}

let joyScanCounter = 0;
let lastJoySignature = '';

function pollJoysticks(): void {
  const maxDevs = Math.min(joyGetNumDevs(), 16);
  joyScanCounter++;

  const connectedList: { joyId: number; name: string }[] = [];

  for (let id = 0; id < maxDevs; id++) {
    joyInfoBuf.dwSize = koffi.sizeof(JOYINFOEX);
    joyInfoBuf.dwFlags = JOY_FLAGS;
    const res = joyGetPosEx(id, joyInfoBuf);
    if (res !== 0) {
      joyNames.delete(id);
      prevButtons.delete(id);
      prevPovDir.delete(id);
      continue;
    }

    if (!joyNames.has(id) || joyScanCounter % 300 === 0) {
      joyNames.set(id, resolveJoystickName(id));
    }

    const name = joyNames.get(id) ?? `Joystick ${id + 1}`;
    connectedList.push({ joyId: id, name });

    const prevBtn = prevButtons.get(id) ?? 0;
    const curBtn = joyInfoBuf.dwButtons >>> 0;
    if (prevBtn !== curBtn) {
      for (let b = 0; b < 32; b++) {
        const mask = 1 << b;
        const wasDown = (prevBtn & mask) !== 0;
        const isDown = (curBtn & mask) !== 0;
        if (isDown && !wasDown) {
          parentPort?.postMessage({
            type: 'joy_button_down',
            joyId: id,
            deviceName: name,
            button: b + 1,
          });
        } else if (!isDown && wasDown) {
          parentPort?.postMessage({
            type: 'joy_button_up',
            joyId: id,
            deviceName: name,
            button: b + 1,
          });
        }
      }
      prevButtons.set(id, curBtn);
    }

    const prevDir = prevPovDir.get(id) ?? -1;
    const curDir = povAngleToDir(joyInfoBuf.dwPOV);
    if (prevDir !== curDir) {
      if (prevDir >= 0) {
        parentPort?.postMessage({
          type: 'joy_pov_up',
          joyId: id,
          deviceName: name,
          dir: prevDir,
        });
      }
      if (curDir >= 0) {
        parentPort?.postMessage({
          type: 'joy_pov_down',
          joyId: id,
          deviceName: name,
          dir: curDir,
        });
      }
      prevPovDir.set(id, curDir);
    }
  }

  const sig = connectedList.map((d) => `${d.joyId}:${d.name}`).join('|');
  if (sig !== lastJoySignature || joyScanCounter % 120 === 1) {
    lastJoySignature = sig;
    parentPort?.postMessage({
      type: 'joy_devices',
      devices: connectedList,
    });
  }
}

// Install hooks
kbHookHandle = SetWindowsHookExW(WH_KEYBOARD_LL, kbCallback, null, 0);
mouseHookHandle = SetWindowsHookExW(WH_MOUSE_LL, mouseCallback, null, 0);

parentPort?.postMessage({
  type: 'status',
  hooksActive: Boolean(kbHookHandle && mouseHookHandle),
  error:
    !kbHookHandle || !mouseHookHandle
      ? 'Failed to install Win32 low-level hooks'
      : null,
});

const msgBuf = {
  hwnd: null,
  message: 0,
  wParam: 0,
  lParam: 0,
  time: 0,
  pt: { x: 0, y: 0 },
};

let tickCount = 0;

// Pump Win32 messages at ~125Hz (8ms) without blocking Node's worker event loop
const pumpTimer = setInterval(() => {
  while (PeekMessageW(msgBuf, null, 0, 0, PM_REMOVE)) {
    TranslateMessage(msgBuf);
    DispatchMessageW(msgBuf);
  }

  tickCount++;
  const holdButton = smartMouseGate.tick(Date.now());
  if (holdButton) {
    // User held mouse still past the hold threshold: pass press to DCS switch/rotary
    parentPort?.postMessage({ type: 'mouse_up', button: holdButton });
    sendSyntheticMouse(holdButton, 'down');
  }

  if (tickCount % 2 === 0) {
    pollJoysticks();
  }
  if (tickCount % 15 === 0) {
    const focused = checkForegroundDcs();
    if (focused !== dcsFocused) {
      dcsFocused = focused;
      if (!focused) abortSmartMouseSafely();
      parentPort?.postMessage({ type: 'dcs_focus', focused });
    }
  }
  if (tickCount === 1 || tickCount % 125 === 0) {
    const running = dcsFocused || checkDcsProcessRunning();
    if (running !== dcsRunning) {
      dcsRunning = running;
      parentPort?.postMessage({ type: 'dcs_running', running });
    }
  }
}, 8);

parentPort?.on('message', (msg: { type: string; [key: string]: unknown }) => {
  if (msg.type === 'config') {
    config = msg.config as WorkerConfig;
  } else if (msg.type === 'recording') {
    recordingActive = Boolean(msg.active);
    if (recordingActive) abortSmartMouseSafely();
  } else if (msg.type === 'shutdown') {
    abortSmartMouseSafely();
    clearInterval(pumpTimer);
    if (kbHookHandle) UnhookWindowsHookEx(kbHookHandle);
    if (mouseHookHandle) UnhookWindowsHookEx(mouseHookHandle);
    koffi.unregister(kbCallback);
    koffi.unregister(mouseCallback);
    process.exit(0);
  }
});
