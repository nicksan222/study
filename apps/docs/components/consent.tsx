'use client';
import { startConsent } from '@study/consent';
import type { ConsentLanguage } from '@study/consent';
import { useEffect } from 'react';

/** Starts the consent banner, which loads visit statistics only once the reader allows them. */
export function Consent({ language }: { language: ConsentLanguage }) {
  useEffect(() => {
    const client = startConsent({ language });

    return () => client.dispose();
  }, [language]);

  return null;
}
