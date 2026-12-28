import type { createLocalization } from '@study/localization';
import type { AgentToolProgress } from '@study/server/api';

type Localization = ReturnType<typeof createLocalization>;

type Tool = Pick<AgentToolProgress, 'toolName' | 'status' | 'input' | 'output'>;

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

  if (tool.toolName === 'run_code') return codeDetail(output?.status, t);

  return readDetail(tool.toolName, input, output, count) ?? settingsChange(tool, input, earlier, t);
}

/** Code that failed or was skipped still completes its call, so its row says what happened. */
function codeDetail(status: unknown, t: Localization['t']) {
  if (status === 'failed') return t('CodeResultFailed');

  return status === 'skipped' ? t('CodeResultSkipped') : undefined;
}

function readDetail(
  toolName: string,
  input: Record<string, unknown> | undefined,
  output: Record<string, unknown> | undefined,
  count: Localization['count']
) {
  switch (toolName) {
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

  return undefined;
}

/** Each changed field with its value, and its previous value when an earlier read had it. */
function settingsChange(
  tool: Tool,
  input: Record<string, unknown> | undefined,
  earlier: readonly Tool[],
  t: Localization['t']
) {
  if (!input || !/^update_\w+_settings$/.test(tool.toolName)) return undefined;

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

/** Presents a bounded tool payload as `key: value` lines plus a one-line summary of its values. */
export function toolSummary(text: string) {
  const fields = record(text);

  if (!fields) return { inline: text || undefined, lines: text || undefined };

  const entries = Object.entries(fields);

  if (!entries.length) return { inline: undefined, lines: text };

  return {
    inline: entries.map(([, value]) => display(value)).join(' · '),
    lines: entries.map(([key, value]) => `${key}: ${display(value)}`).join('\n')
  };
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
  const page = pageRef(output);
  const projectId = (Array.isArray(output?.projectIds) ? output.projectIds : []).find(isId);

  return page && { ...page, projectId: projectId === undefined ? undefined : String(projectId) };
}

/** What one `run_code` call ran and gave back; a part it did not produce is absent. */
export interface CodeRun {
  readonly code: string;
  readonly result?: string;
  readonly error?: string;
  readonly logs?: string;
  /** Each function that changed data, with how often it ran. */
  readonly changes: readonly { readonly name: string; readonly times: number }[];
}

/** Reads a `run_code` call, unless its code was cut too short to show. */
export function codeRun(tool: Tool): CodeRun | undefined {
  const code = record(tool.input?.text)?.code;

  if (tool.toolName !== 'run_code' || typeof code !== 'string') return undefined;

  const output = record(tool.output?.text);

  // A long output arrives cut and no longer parses, so it is shown as it came.
  if (!output) return { code, result: tool.output?.text || undefined, changes: [] };

  return {
    code,
    result: output.status === 'done' ? readable(output.result) : undefined,
    error: text(output.error),
    logs: text(output.logs)?.trimEnd(),
    changes: counted(output.changes)
  };
}

/** Indents a JSON result; text loses its quotes, and code that returned nothing has no result. */
function readable(result: unknown) {
  const json = text(result);

  if (json === undefined || json === 'null') return undefined;

  try {
    const value: unknown = JSON.parse(json);

    return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  } catch {
    return json;
  }
}

function counted(changes: unknown): CodeRun['changes'] {
  const times = new Map<string, number>();

  for (const name of Array.isArray(changes) ? changes.map(String) : [])
    times.set(name, (times.get(name) ?? 0) + 1);

  return [...times].map(([name, count]) => ({ name, times: count }));
}

function text(value: unknown) {
  return typeof value === 'string' && value ? value : undefined;
}

const settingsContext = {
  general: 'AssistantContextGeneralSettings',
  appearance: 'AssistantContextAppearanceSettings',
  model: 'AssistantContextModelSettings',
  workspace: 'AssistantContextWorkspaceSettings',
  quiz: 'AssistantContextQuizSettings',
  review: 'AssistantContextReviewSettings',
  material: 'AssistantContextMaterialSettings',
  concurrency: 'AssistantContextConcurrencySettings'
} as const;

/** Something a completed call drew on or changed, listed as context of the chat. */
export type ContextItem =
  | { readonly kind: 'page'; readonly key: string; readonly id: string; readonly title: string }
  | {
      readonly kind: 'settings';
      readonly key: string;
      readonly label: (typeof settingsContext)[keyof typeof settingsContext];
    };

/** A page the call read, or the settings section it changed. */
export function toolContext(tool: Tool): ContextItem | undefined {
  if (tool.status !== 'completed') return undefined;

  if (tool.toolName === 'read_page') {
    const page = pageRef(record(tool.output?.text));

    return page && { kind: 'page', key: `page:${page.id}`, ...page };
  }

  const section = /^update_(\w+)_settings$/.exec(tool.toolName)?.[1];

  return section && section in settingsContext
    ? {
        kind: 'settings',
        key: `settings:${section}`,
        label: settingsContext[section as keyof typeof settingsContext]
      }
    : undefined;
}

/** The id and title a page tool returns, when it returned both. */
function pageRef(output: Record<string, unknown> | undefined) {
  const id = output?.id;
  const name = title(output);

  return isId(id) && name ? { id: String(id), title: name } : undefined;
}

function isId(value: unknown): value is string | number {
  return typeof value === 'string' || typeof value === 'number';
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
