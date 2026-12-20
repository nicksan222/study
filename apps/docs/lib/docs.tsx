import { privacySettingsHref } from '@study/consent';
import { consentCopy, docsCopy } from '@study/localization';
import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/docs/page';
import { createRelativeLink } from 'fumadocs-ui/mdx';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { Consent } from '@/components/consent';
import { LegalOperator } from '@/components/legal-operator';
import { getMDXComponents } from '@/components/mdx';
import { Provider } from '@/components/provider';

import { base, measured } from './base.ts';
import { interfaceCopy } from './i18n.ts';
import type { Language } from './i18n.ts';
import { repo } from './legal.ts';
import { source } from './source.ts';

import '@/app/global.css';

// Both languages' routes render through these, so the English and Italian guides differ only in
// their words and their paths.

/** The root document and sidebar of one language's guide. */
export function DocsRoot({ language, children }: { language: Language; children: ReactNode }) {
  const copy = docsCopy[language];

  return (
    <html lang={language} suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <Provider base={base} i18n={interfaceCopy.provider(language)}>
          <DocsLayout
            tree={source.getPageTree(language)}
            nav={{ title: copy.home, url: language === 'it' ? '/it/' : '/' }}
            githubUrl={repo}
            links={
              measured
                ? [
                    {
                      text: consentCopy[language].privacySettings,
                      url: privacySettingsHref,
                      active: 'none',
                      on: 'menu'
                    }
                  ]
                : []
            }
          >
            {children}
          </DocsLayout>
        </Provider>
        {measured && <Consent language={language} />}
      </body>
    </html>
  );
}

type Slug = string[] | undefined;

// MDX renders `<LegalOperator />` without props, so each language gets its own stable component.
const legalOperators: Record<Language, () => ReactNode> = {
  en: () => <LegalOperator language="en" />,
  it: () => <LegalOperator language="it" />
};

function page(language: Language, slug: Slug) {
  return source.getPage(slug, language) ?? notFound();
}

/** One page of the guide. */
export async function DocsArticle({ language, slug }: { language: Language; slug: Slug }) {
  const entry = page(language, slug);
  const { body: Body, toc } = await entry.data.load();

  return (
    <DocsPage toc={toc} full={entry.data.full}>
      <DocsTitle>{entry.data.title}</DocsTitle>
      <DocsDescription>{entry.data.description}</DocsDescription>
      <DocsBody>
        <Body
          components={getMDXComponents({
            a: createRelativeLink(source, entry),
            LegalOperator: legalOperators[language]
          })}
        />
      </DocsBody>
    </DocsPage>
  );
}

export function docsParams(language: Language) {
  return source
    .generateParams()
    .filter((params) => params.lang === language)
    .map(({ slug }) => ({ slug }));
}

export function docsMetadata(language: Language, slug: Slug): Metadata {
  const entry = page(language, slug);
  const copy = docsCopy[language];

  return {
    title: slug?.length ? `${entry.data.title} – ${copy.title}` : copy.title,
    description: entry.data.description,
    icons: { icon: `${base}/favicon.svg` }
  };
}
