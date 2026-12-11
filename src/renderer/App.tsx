import React, { useEffect } from 'react';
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

    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('focusout', onFocusOut);

    return () => {
      cleanup?.();
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusout', onFocusOut);
    };
  }, [init]);

  if (!initialized) {
    return (
      <div className="h-screen w-screen bg-[#0B0F17] flex items-center justify-center text-xs text-slate-400">
        Initializing DCS Better Camera...
      </div>
    );
  }

  return (
    <div className="h-screen w-screen bg-[#0B0F17] text-slate-100 flex flex-col overflow-hidden">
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
