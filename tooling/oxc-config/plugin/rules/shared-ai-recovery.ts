/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Gives every surface that AI can block or fail the same explanation and way out.    │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Client code outside lib/ that opens the AI models settings itself, decides on its own    │
 * │ when a failure already leads there, looks a provider failure up in the copy map, or      │
 * │ shows a provider cause or a disabled AI action without the shared recovery beside it.    │
 * │ Tests and the Settings pages themselves are exempt, and the shell may import the dialog  │
 * │ it hosts. The missing-recovery checks are per .tsx file; they do not follow props into   │
 * │ other files.                                                                             │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   <AiReadinessNotice tier="medium" state={readiness} failure={kind} />                   │
 * │   <AiFailureActions kind={kind} retry={retry} />                                         │
 * │   const failures = { ...aiFailures, not_found: 'PageMissing' } as const;                 │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   <Button onClick={openAiSettings}>{t('AiReadinessOpenSettings')}</Button>               │
 * │   {readiness === 'setup' && <Notice>{t('AiReadinessSetup')}</Notice>}                    │
 * │   const cause = aiFailures[kind];                                                        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { imported, stringLiteral, transparentExpression } from '../lexical-bindings.ts';
import { propertyName } from '../syntax.ts';
import { typeOnly, webFile, webTarget } from '../web-files.ts';

const messages = {
  dialog:
    'Lead to the AI models settings with AiFailureActions, AiFailureMenuItems, aiFailureToastAction, AiSettingsNotice or AiReadinessNotice, and answer a blocked request with useModelRequest or settingsRequest from lib/model-request.ts.',
  setup:
    'Do not test readiness for setup here: pass the failure to AiReadinessNotice, or use settingsOffered from lib/ai-failure.tsx, so one place decides when Settings is already offered.',
  lookup:
    'Look a provider failure up with aiFailureMessage(kind); aiFailures may only be spread into a wider copy map or read by a fixed name.',
  failure:
    'This component names a provider failure without its way out: render AiFailureActions, AiFailureMenuItems, AiSettingsNotice or an aiFailureToastAction.',
  readiness:
    'This component reads AI readiness without saying why AI is unavailable: render AiReadinessNotice with the same state.'
};

const failure = 'lib/ai-failure';

const notice = 'lib/ai-readiness-notice';

const causes = new Set(['aiFailureMessage', 'providerRefusal']);

const recoveries = [
  'AiFailureActions',
  'AiFailureMenuItems',
  'aiFailureToastAction',
  'AiSettingsNotice'
];

/** Whether the copy map is only widened, or read by a name known while writing the code. */
function fixedUse(node: any): boolean {
  let parent = node.parent;

  // Casts and parentheses do not change what is done with the map.
  while (transparentExpression(parent)) parent = parent.parent;

  if (parent.type === 'SpreadElement' || parent.type === 'TSTypeQuery') return true;

  return (
    parent.type === 'MemberExpression' &&
    (!parent.computed || stringLiteral(parent.property) !== undefined)
  );
}

/** One explanation and one way out wherever AI is blocked or fails. */
export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const file = webFile(context.filename);

    if (file === undefined || /^(?:lib|pages\/settings)\//.test(file)) return {};

    const shell = file.startsWith('app/shell/');
    const names = new Set<string>();
    let cause: any;
    let readiness: any;

    const target = (source: unknown) =>
      typeof source === 'string' ? webTarget(context.filename, source) : undefined;

    function dialog(node: any) {
      if (
        !shell &&
        !typeOnly(node) &&
        target(stringLiteral(node.source)) === 'lib/ai-settings-dialog'
      )
        context.report({ node, message: messages.dialog });
    }

    function importedName(specifier: any) {
      if (specifier.type !== 'ImportSpecifier' || specifier.importKind === 'type') return;

      const name = propertyName(specifier.imported)!;

      names.add(name);

      if (causes.has(name)) cause ??= specifier;
    }

    return {
      ImportDeclaration(node) {
        dialog(node);

        if (!typeOnly(node) && [failure, notice].includes(target(node.source.value) ?? ''))
          for (const specifier of node.specifiers) importedName(specifier);
      },
      ExportNamedDeclaration: dialog,
      ExportAllDeclaration: dialog,
      ImportExpression: dialog,
      BinaryExpression(node) {
        if (
          ['===', '==', '!==', '!='].includes(node.operator) &&
          [node.left, node.right].some((side) => stringLiteral(side) === 'setup')
        )
          context.report({ node, message: messages.setup });
      },
      CallExpression(node) {
        if (
          imported(
            context,
            node.callee,
            (source) => target(source) === 'lib/ai-readiness',
            'useAiReadiness'
          )
        )
          readiness ??= node;
      },
      Identifier(node: any) {
        if (
          node.parent.type !== 'ImportSpecifier' &&
          imported(context, node, (source) => target(source) === failure, 'aiFailures') &&
          !fixedUse(node)
        )
          context.report({ node, message: messages.lookup });
      },
      'Program:exit'() {
        if (!file.endsWith('.tsx')) return;

        if (cause && !recoveries.some((name) => names.has(name)))
          context.report({ node: cause, message: messages.failure });

        if (readiness && !names.has('AiReadinessNotice'))
          context.report({ node: readiness, message: messages.readiness });
      }
    };
  }
});
