import React, { useEffect } from 'react';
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
  const { initialized, activeTab, settings, init } = useAppStore();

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

    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('focusout', onFocusOut);
    window.addEventListener('mousedown', onMouseDown);

    return () => {
      cleanup?.();
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [init]);

  if (!initialized) {
    return (
      <div className="h-screen w-screen bg-[#141415] flex items-center justify-center text-xs text-[#85858B]">
        Initializing DCS Better Camera
      </div>
    );
  }

  return (
    <div className="h-screen w-screen bg-[#141415] text-[#EDEDED] flex flex-col overflow-hidden">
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
