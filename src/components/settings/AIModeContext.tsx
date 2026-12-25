'use client';

import { createContext, useContext } from 'react';
import type { AISettings, MultiModelMode } from '@/types';

interface AIModeContextValue {
  settings: AISettings | null;
  onChangeMode: (nextMode: MultiModelMode) => void;
  onChangeSettings?: (next: AISettings) => void;
}

const AIModeContext = createContext<AIModeContextValue>({
  settings: null,
  onChangeMode: () => {},
});

export function AIModeProvider({
  settings,
  onChangeSettings,
  children,
}: {
  settings: AISettings;
  onChangeSettings: (next: AISettings) => boolean | void;
  children: React.ReactNode;
}) {
  const onChangeMode = (nextMode: MultiModelMode) => {
    onChangeSettings({
      ...settings,
      multiModelMode: nextMode,
      simpleMultiMode: nextMode,
      codingMultiMode: nextMode,
    });
  };

  return (
    <AIModeContext.Provider value={{ settings, onChangeMode, onChangeSettings }}>
      {children}
    </AIModeContext.Provider>
  );
}

export function useAIMode() {
  return useContext(AIModeContext);
}
