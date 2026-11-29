import type { agentToolProgressSchema } from '@study/contracts';
import type { createLocalization } from '@study/localization';

type Localization = ReturnType<typeof createLocalization>;

type Tool = Pick<typeof agentToolProgressSchema.Type, 'toolName' | 'status' | 'input' | 'output'>;

/** Settings fields the learner knows by a visible Settings label. */
const fieldLabels = { newCardsPerDay: 'NewCardsPerDay' } as const;

/** Tools that commit a change; their completed result says it was saved. */
const mutating = /^(update|create|save|select|delete|rename|set|link|unlink|archive|restore|edit)_/;

/**
 * Describes one call in the learner's terms: what it read or changed, rather than its raw JSON.
 * A settings change names the field with its previous value when an earlier call in the same
 * reply read it. Calls without a known shape fall back to their input values.
 */
export function toolDetail(
  tool: Tool,
  earlier: readonly Tool[],
  { t, count }: Pick<Localization, 't' | 'count'>
): string | undefined {
  const input = record(tool.input?.text);
  const output = record(tool.output?.text);

  switch (tool.toolName) {
    case 'read_settings':
      return output && count('section', Object.keys(output).length);
    case 'list_subjects':
      return list(output) && count('subject', list(output)!.length);
    case 'list_pages':
      return list(output) && count('page', list(output)!.length);
    case 'read_page':
    case 'create_page':
      return title(output) ?? title(input);
  }

  if (tool.toolName.startsWith('update_') && tool.toolName.endsWith('_settings') && input) {
    const previous = previousSettings(tool.toolName, earlier);
    const changes = Object.entries(input).map(([key, to]) => {
      const field = key in fieldLabels ? t(fieldLabels[key as keyof typeof fieldLabels]) : key;
      const from = previous?.[key];

      return from === undefined || from === to
        ? t('AssistantToolSetting', { field, to: display(to) })
        : t('AssistantToolSettingChange', { field, from: display(from), to: display(to) });
    });

    return changes.length ? changes.join(' · ') : undefined;
  }

  return undefined;
}

/** A completed change ends its result with the saved confirmation. */
export function toolResult(tool: Tool, lines: string | undefined, { t }: Pick<Localization, 't'>) {
  if (tool.status !== 'completed' || !mutating.test(tool.toolName)) return lines;

  return lines ? `${lines} · ${t('AssistantToolSaved')}` : t('AssistantToolSaved');
}

/** The page a completed `create_page` call made, for the result card under the activity. */
export function createdPage(tool: Tool) {
  if (tool.toolName !== 'create_page' || tool.status !== 'completed') return undefined;

  const output = record(tool.output?.text);
  const id = output?.id;
  const name = title(output);

  if ((typeof id !== 'string' && typeof id !== 'number') || !name) return undefined;

  const projectIds = Array.isArray(output?.projectIds) ? output.projectIds : [];
  const projectId = projectIds.find(
    (value): value is string | number => typeof value === 'string' || typeof value === 'number'
  );

  return { id: String(id), title: name, projectId: projectId && String(projectId) };
}

/** `read_settings` returns every section; `update_review_settings` changes `review`. */
function previousSettings(toolName: string, earlier: readonly Tool[]) {
  const section = toolName.slice('update_'.length, -'_settings'.length);
  const key = section === 'material' ? 'materials' : section === 'model' ? 'models' : section;
  const read = earlier.findLast((tool) => tool.toolName === 'read_settings' && tool.output);
  const value = record(read?.output?.text)?.[key];

  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function record(text: string | undefined) {
  if (!text) return undefined;

  try {
    const value: unknown = JSON.parse(text);

    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function list(value: Record<string, unknown> | undefined) {
  return Array.isArray(value?.items) ? value.items : undefined;
}

function title(value: Record<string, unknown> | undefined) {
  return typeof value?.title === 'string' && value.title ? value.title : undefined;
}

function display(value: unknown) {
  return typeof value === 'string' ? value : JSON.stringify(value);
}
