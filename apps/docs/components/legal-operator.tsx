import { docsCopy } from '@study/localization';

import type { Language } from '@/lib/i18n';
import { legalUpdated, operator, repo } from '@/lib/legal';

/** The controller's identity and contact on the legal pages, from `lib/legal.ts`. */
export function LegalOperator({ language }: { language: Language }) {
  const copy = docsCopy[language].legal;
  const identity = [operator.name, operator.address, operator.vat && `${copy.vat} ${operator.vat}`]
    .filter(Boolean)
    .join(', ');
  const updated = new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(legalUpdated)
  );

  return (
    <p>
      <strong>{identity}</strong>
      <br />
      {operator.email ? (
        <>
          {copy.contact} <a href={`mailto:${operator.email}`}>{operator.email}</a>
        </>
      ) : (
        <>
          {copy.contactFallback[0]} <a href={`${repo}/issues`}>{copy.contactFallback[1]}</a>
          {copy.contactFallback[2]}
        </>
      )}
      <br />
      {copy.updated} <time dateTime={legalUpdated}>{updated}</time>
    </p>
  );
}
