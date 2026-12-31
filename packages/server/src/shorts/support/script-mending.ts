import { scenePresets } from '../scenes/support/scenes.ts';
import type { SceneName } from '../scenes/support/scenes.ts';

type Fields = Readonly<Record<string, unknown>>;

/** A script whose scenes nobody has checked yet. */
interface UncheckedScript {
  readonly title: string;
  readonly scenes: readonly unknown[];
}

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isLeftOut = (value: unknown) =>
  value === null || value === undefined || (typeof value === 'string' && !value.trim());

/** Whether an entry of a list was never filled in. A number by itself always means something. */
function isEmptyEntry(entry: unknown): boolean {
  if (Array.isArray(entry)) return entry.every(isEmptyEntry);

  if (!isFields(entry)) return isLeftOut(entry);

  const values = Object.values(entry);

  return (
    values.every((value) => value === 0 || value === false || isEmptyEntry(value)) &&
    (!values.length || values.some(isEmptyEntry))
  );
}

const withoutEmptyEnd = (list: readonly unknown[]) =>
  list.slice(0, list.findLastIndex((entry) => !isEmptyEntry(entry)) + 1).map(withoutPadding);

/** Models fill in every field and pad their lists: what they leave out comes as null or as ''. */
function withoutPadding(value: unknown): unknown {
  if (Array.isArray(value)) return withoutEmptyEnd(value);

  if (!isFields(value)) return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([, field]) => !isLeftOut(field))
      .map(([name, field]) => [name, withoutPadding(field)])
  );
}

const plain = (name: string) => name.toLowerCase().replaceAll(/[^a-z0-9]/g, '');

const presetNames = new Map(
  Object.keys(scenePresets).map((name) => [plain(name), name as SceneName])
);

/** The preset a scene names, also when it is written as "Bold claim" or "bold-claim". */
export const presetNamed = (name: unknown): SceneName | undefined =>
  typeof name === 'string' ? presetNames.get(plain(name)) : undefined;

function mendScene(written: unknown): unknown {
  const fields = withoutPadding(written);

  if (!isFields(fields)) return fields;

  const scene = presetNamed(fields.scene);

  return scene ? { ...fields, scene, ...scenePresets[scene].mend?.(fields) } : fields;
}

/**
 * Puts right the slips that only one answer makes sense for, so that no writer is bothered with
 * them. It never adds a fact, cuts a text or guesses an answer: those are for the writer to mend.
 */
export const mendScript = ({ title, scenes }: UncheckedScript) => ({
  title: title.trim(),
  scenes: withoutEmptyEnd(scenes).map(mendScene)
});
