import { parentPort } from 'worker_threads';
import path from 'path';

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
  suppressedKeys: SuppressedKeyCombo[];
  suppressedMouse: SuppressedMouseCombo[];
}

let config: WorkerConfig = {
  suppressBoundKeys: true,
  wheelZoomEnabled: true,
  onlyWhenDcsFocused: true,
  nativeViewPaused: false,
  suppressedKeys: [],
  suppressedMouse: [],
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

const mouseCallback = koffi.register(
  (nCode: number, wParam: number, lParam: unknown) => {
    if (nCode >= 0 && lParam) {
      const data = koffi.decode(lParam, MSLLHOOKSTRUCT) as {
        pt: { x: number; y: number };
        mouseData: number;
      };

      if (wParam === WM_MOUSEMOVE) {
        if (lastMousePt) {
          const dx = data.pt.x - lastMousePt.x;
          const dy = data.pt.y - lastMousePt.y;
          if (dx !== 0 || dy !== 0) {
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
        const isDown = wParam === WM_MBUTTONDOWN;
        parentPort?.postMessage({
          type: isDown ? 'mouse_down' : 'mouse_up',
          button: 'middle',
        });
        if (shouldSuppressMouseButton('middle', isDown, !isDown)) {
          return 1;
        }
      } else if (wParam === WM_RBUTTONDOWN || wParam === WM_RBUTTONUP) {
        const isDown = wParam === WM_RBUTTONDOWN;
        parentPort?.postMessage({
          type: isDown ? 'mouse_down' : 'mouse_up',
          button: 'right',
        });
        if (shouldSuppressMouseButton('right', isDown, !isDown)) {
          return 1;
        }
      } else if (wParam === WM_XBUTTONDOWN || wParam === WM_XBUTTONUP) {
        const xButton = (data.mouseData >>> 16) & 0xffff;
        const btn = xButton === 1 ? 'x1' : xButton === 2 ? 'x2' : null;
        if (btn) {
          const isDown = wParam === WM_XBUTTONDOWN;
          parentPort?.postMessage({
            type: isDown ? 'mouse_down' : 'mouse_up',
            button: btn,
          });
          if (shouldSuppressMouseButton(btn, isDown, !isDown)) {
            return 1;
          }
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

let joyScanCounter = 0;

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
      const caps: { szPname: number[] } = { szPname: new Array(32).fill(0) };
      const capRes = joyGetDevCapsW(id, caps, koffi.sizeof(JOYCAPSW));
      const name =
        capRes === 0
          ? decodeUtf16Array(caps.szPname) || `Joystick ${id + 1}`
          : `Joystick ${id + 1}`;
      joyNames.set(id, name);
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

  if (joyScanCounter % 120 === 1) {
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
  if (tickCount % 2 === 0) {
    pollJoysticks();
  }
  if (tickCount % 15 === 0) {
    const focused = checkForegroundDcs();
    if (focused !== dcsFocused) {
      dcsFocused = focused;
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
  } else if (msg.type === 'shutdown') {
    clearInterval(pumpTimer);
    if (kbHookHandle) UnhookWindowsHookEx(kbHookHandle);
    if (mouseHookHandle) UnhookWindowsHookEx(mouseHookHandle);
    koffi.unregister(kbCallback);
    koffi.unregister(mouseCallback);
    process.exit(0);
  }
});
