import {
  Assistant,
  CodeBlock,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle
} from '@study/ui';
import type { ComponentProps } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import type { CodeRun } from './tool-details';

/** Shows the code a call ran and what came of it; `failure` explains a call that never finished. */
export function CodeRunDetails({ run, failure }: { run: CodeRun; failure?: string }) {
  const { t } = useI18n();
  const error = failure ?? run.error;

  return (
    <>
      <Block label={t('CodeRunCode')} value={run.code} language="javascript" />
      {run.logs && <Block label={t('CodeRunLogs')} value={run.logs} />}
      {run.result && (
        <Block
          label={t('AssistantToolOutput')}
          value={run.result}
          language={isJson(run.result) ? 'json' : undefined}
        />
      )}
      {error && <Block label={t('AssistantToolErrorLabel')} value={error} tone="error" />}
      {run.changes.length > 0 && <Changes changes={run.changes} />}
    </>
  );
}

/** A result cut for length no longer parses, so its opening bracket decides. */
function isJson(result: string) {
  return /^[[{]/u.test(result);
}

type BlockProps = { label: string } & Pick<ComponentProps<typeof CodeBlock>, 'tone'> &
  Pick<ComponentProps<typeof CodeBlockContent>, 'value' | 'language'>;

function Block({ label, tone, value, language }: BlockProps) {
  const { t } = useI18n();

  return (
    <CodeBlock tone={tone}>
      <CodeBlockHeader>
        <CodeBlockTitle>{label}</CodeBlockTitle>
        <CodeBlockCopyButton
          value={value}
          copyLabel={`${t('CopyText')}: ${label}`}
          copiedLabel={t('MaterialCopied')}
        />
      </CodeBlockHeader>
      <CodeBlockContent value={value} language={language} />
    </CodeBlock>
  );
}

function Changes({ changes }: Pick<CodeRun, 'changes'>) {
  const { t } = useI18n();
  const names = changes.map(({ name, times }) => (times > 1 ? `${name} × ${times}` : name));

  return <Assistant.ToolNames label={t('CodeRunChanges')} names={names} />;
}
