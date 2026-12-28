import { Assistant, CodeBlock } from '@study/ui';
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

type BlockProps = Omit<ComponentProps<typeof CodeBlock>, 'copyLabel' | 'copiedLabel'>;

function Block(props: BlockProps) {
  const { t } = useI18n();

  return <CodeBlock {...props} copyLabel={t('CopyText')} copiedLabel={t('MaterialCopied')} />;
}

function Changes({ changes }: Pick<CodeRun, 'changes'>) {
  const { t } = useI18n();
  const names = changes.map(({ name, times }) => (times > 1 ? `${name} × ${times}` : name));

  return <Assistant.ToolNames label={t('CodeRunChanges')} names={names} />;
}
