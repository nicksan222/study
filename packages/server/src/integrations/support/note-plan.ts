/** Turns the notes an adapter read into a plan, reporting everything the import leaves behind. */
import { integrationPlanSchema } from '../entities/integration-plan.entity.ts';
import type {
  IntegrationInput,
  IntegrationNote,
  IntegrationPlan,
  IntegrationWarning
} from '../entities/integration-plan.entity.ts';
import type { MarkdownReferences } from './markdown-references.ts';

export type ReadNote = Pick<IntegrationNote, 'key' | 'title' | 'text' | 'metadata'>;

type NotePlanInput = {
  readonly notes: readonly ReadNote[];
  readonly files: IntegrationInput['files'];
  references(note: ReadNote): MarkdownReferences;
};

const maximumNoteLength = 100000;

export function noteTitle(value: string) {
  return [...value.trim()].slice(0, 200).join('');
}

/** Study shows the title above the text, so an opening heading that repeats it would appear twice. */
function withoutTitle(note: ReadNote): ReadNote {
  const heading = /^#{1,6} +(.+)\n+/.exec(note.text);

  return heading && noteTitle(heading[1]!) === note.title
    ? { ...note, text: note.text.slice(heading[0].length) }
    : note;
}

export function notePlan({ notes: written, files, references }: NotePlanInput): IntegrationPlan {
  const notes = written.map(withoutTitle);
  const warnings: IntegrationWarning[] = [];
  const accepted: IntegrationNote[] = [];

  for (const note of notes) {
    if (!note.text || note.text.length > maximumNoteLength) {
      warnings.push({
        code: note.text ? 'oversized_note' : 'empty_note',
        path: note.key,
        target: null
      });
      continue;
    }

    const found = references(note);

    warnings.push(...found.warnings);
    accepted.push({ ...note, links: found.links, attachments: found.attachments });
  }

  const read = new Set(notes.map((note) => note.key));
  const used = new Set(accepted.flatMap((note) => [note.key, ...note.attachments]));

  for (const file of files)
    if (!used.has(file.path) && !read.has(file.path))
      warnings.push({ code: 'unsupported_file', path: file.path, target: null });

  return integrationPlanSchema.parse({
    notes: accepted,
    files: files.filter((file) => used.has(file.path)),
    warnings
  });
}
