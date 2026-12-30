import { WrapLinesIcon } from '@study/icons';
import { joined, mediaSize } from '@study/localization';
import type { Source } from '@study/server/api';
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
  codeLanguage,
  codeLines,
  IconButton
} from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useWorkspacePreferences } from '#client/lib/workspace-preferences.queries.ts';

import { ContentReadError } from '../document-presentation';
import { MaterialOpening } from './source-pdf-preview';

/** Every line is on the page at once, so larger files keep their extracted text. */
const maximumBytes = 1024 * 1024;

/** Fixed-width text sits a little smaller than prose set at the same reading size. */
const codeScale = 0.8125;

export function isReadableAsWritten({ kind, sizeBytes }: Source) {
  return (kind === 'code' || kind === 'text') && sizeBytes <= maximumBytes;
}

/** An uploaded code or text file as written, coloured by its language; `fallback` when it is not UTF-8. */
export function CodeAttachmentPreview({
  source,
  fallback
}: {
  source: Source;
  fallback: ReactNode;
}) {
  const original = useQuery(orpc.sources.sourceExport.queryOptions({ input: { id: source.id } }));
  const bytes = original.data?.bytes;
  const code = useMemo(() => bytes && decoded(bytes), [bytes]);

  if (original.error)
    return <ContentReadError error={original.error} retry={() => void original.refetch()} />;

  if (!original.data) return <MaterialOpening name={source.name} />;

  if (!code?.trim()) return fallback;

  return <CodeFile source={source} code={code} />;
}

/** The file's text, or nothing when its bytes are not UTF-8. */
function decoded(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

function CodeFile({ source, code }: { source: Source; code: string }) {
  const { t, count, locale } = useI18n();
  const { readerFontSize } = useWorkspacePreferences();
  // Prose often keeps a whole paragraph on one line; code relies on its own line breaks.
  const [wrap, setWrap] = useState(source.kind === 'text');
  const lines = useMemo(() => codeLines(code).length, [code]);

  return (
    <CodeBlock layout="file" label={source.name}>
      <CodeBlockHeader>
        <CodeBlockTitle>
          {joined([count('line', lines), mediaSize(locale, Number(source.sizeBytes))])}
        </CodeBlockTitle>
        <CodeBlockActions>
          <IconButton
            label={t('MaterialWrapLines')}
            aria-pressed={wrap}
            onClick={() => setWrap(!wrap)}
          >
            <WrapLinesIcon />
          </IconButton>
          <CodeBlockCopyButton
            value={code}
            copyLabel={t('CopyText')}
            copiedLabel={t('MaterialCopied')}
          />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent
        value={code}
        language={codeLanguage(source.name)}
        lineNumbers
        wrap={wrap}
        fontSize={readerFontSize * codeScale}
      />
    </CodeBlock>
  );
}
