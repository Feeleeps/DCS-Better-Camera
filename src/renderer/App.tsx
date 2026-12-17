import React, { useEffect, useState } from 'react';
import { isTauriRuntime, startTauriWindowDrag } from './api/tauriBridge';
import { TitleBar } from './components/TitleBar';
import { CamerasPage } from './pages/CamerasPage';
import { CompactView } from './pages/CompactView';
import { FirstTimeSetupFlow } from './pages/FirstTimeSetupFlow';
import { KeybindsPage } from './pages/KeybindsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SetupPage } from './pages/SetupPage';
import { useAppStore } from './store/useAppStore';

export const App: React.FC = () => {
  const { initialized, activeTab, settings, recordingTarget, init } = useAppStore();
  const [windowFocused, setWindowFocused] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hasFocus() : false
  );

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    init().then((unsub) => {
      cleanup = unsub;
    });

    const isTextElement = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type;
        return type !== 'range' && type !== 'checkbox' && type !== 'button';
      }
      return false;
    };

    const onFocusIn = (e: FocusEvent) => {
      window.dcsCam.setTypingInInput(isTextElement(e.target));
    };
    const onFocusOut = () => {
      window.dcsCam.setTypingInInput(isTextElement(document.activeElement));
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || !isTauriRuntime()) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.drag-region') && !target.closest('.no-drag')) {
        startTauriWindowDrag();
      }
    };

    const onFocus = () => setWindowFocused(true);
    const onBlur = () => setWindowFocused(false);
    const unsubWinFocus = window.dcsCam.onWindowFocus?.((focused) => {
      setWindowFocused(focused);
    });

    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('focusout', onFocusOut);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    return () => {
      cleanup?.();
      unsubWinFocus?.();
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, [init]);

  useEffect(() => {
    if (!recordingTarget) return;
    const suppressKey = (e: KeyboardEvent) => {
      e.preventDefault();
    };
    const suppressContext = (e: MouseEvent) => {
      e.preventDefault();
    };
    window.addEventListener('keydown', suppressKey, true);
    window.addEventListener('keyup', suppressKey, true);
    window.addEventListener('keypress', suppressKey, true);
    window.addEventListener('contextmenu', suppressContext, true);
    return () => {
      window.removeEventListener('keydown', suppressKey, true);
      window.removeEventListener('keyup', suppressKey, true);
      window.removeEventListener('keypress', suppressKey, true);
      window.removeEventListener('contextmenu', suppressContext, true);
    };
  }, [recordingTarget]);

  if (!initialized) {
    return (
      <div className="h-screen w-screen bg-[#141415] flex items-center justify-center text-xs text-[#85858B]">
        Initializing DCS Better Camera
      </div>
    );
  }

  const focusRingClass = windowFocused
    ? settings.compactMode && settings.onboardingCompleted
      ? 'ring-2 ring-inset ring-sky-400/85 shadow-[inset_0_0_12px_rgba(56,189,248,0.18)]'
      : 'ring-1 ring-inset ring-sky-400/55'
    : 'ring-1 ring-inset ring-[#EDEDED]/[0.12]';

  return (
    <div className="relative h-screen w-screen bg-[#141415] text-[#EDEDED] flex flex-col overflow-hidden">
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-50 transition-all duration-150 ${focusRingClass}`}
      />
      <TitleBar />
      {!settings.onboardingCompleted ? (
        <FirstTimeSetupFlow />
      ) : settings.compactMode ? (
        <CompactView />
      ) : (
        <>
          {activeTab === 'cameras' && <CamerasPage />}
          {activeTab === 'keybinds' && <KeybindsPage />}
          {activeTab === 'settings' && <SettingsPage />}
          {activeTab === 'setup' && <SetupPage />}
        </>
      )}
    </div>
  );
};
