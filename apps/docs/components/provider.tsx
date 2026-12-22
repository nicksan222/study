'use client';
import { RootProvider } from 'fumadocs-ui/provider/next';
import type { ComponentProps, ReactNode } from 'react';

import { Search } from './search.tsx';

interface ProviderProps {
  i18n: ComponentProps<typeof RootProvider>['i18n'];
  children: ReactNode;
}

export function Provider({ i18n, children }: ProviderProps) {
  return (
    <RootProvider i18n={i18n} search={{ SearchDialog: Search }}>
      {children}
    </RootProvider>
  );
}
