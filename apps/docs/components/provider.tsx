'use client';
import { RootProvider } from 'fumadocs-ui/provider/next';
import type { ComponentProps, ReactNode } from 'react';

import { BaseContext, Search } from './search.tsx';

interface ProviderProps {
  base: string;
  i18n: ComponentProps<typeof RootProvider>['i18n'];
  children: ReactNode;
}

export function Provider({ base, i18n, children }: ProviderProps) {
  return (
    <BaseContext value={base}>
      <RootProvider i18n={i18n} search={{ SearchDialog: Search }}>
        {children}
      </RootProvider>
    </BaseContext>
  );
}
