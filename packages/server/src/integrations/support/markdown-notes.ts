/** Shared planner for apps that keep their notes as a folder of Markdown files. */
import type { IntegrationInput, IntegrationPlan } from '../entities/integration-plan.entity.ts';
import * as featureErrors from '../errors.ts';
import type { IntegrationAdapter } from '../integration-provider.types.ts';
import { integrationFiles } from './integration-files.ts';
import { markdownReferences } from './markdown-references.ts';
import { notePlan, noteTitle } from './note-plan.ts';
import type { ReadNote } from './note-plan.ts';

type File = IntegrationInput['files'][number];

type MarkdownPlanOptions = {
  /** Reads a file as a note, or returns null when the file can only be an attachment. */
  read(file: File): ReadNote | null;
  /** Extra names that wiki links may use for a note. */
  aliases?(note: ReadNote): readonly string[];
  /** Whether a link to a page that was never written deserves a warning. */
  readonly reportMissingLinks?: boolean;
};

export function noteText(content: string) {
  try {
    return new TextDecoder('utf-8', { fatal: true })
      .decode(Uint8Array.fromBase64(content))
      .replaceAll('\r\n', '\n');
  } catch (cause) {
    throw featureErrors.invalidInput('Invalid UTF-8 note', { cause });
  }
}

export function markdownNote(file: File): ReadNote {
  const normalized = noteText(file.content);
  const frontmatter = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
  const metadata = frontmatter?.[1] ?? null;
  const declared = /^title:\s*(.+)$/m
    .exec(metadata ?? '')?.[1]
    ?.trim()
    .replace(/^(['"])(.*)\1$/, '$2');

  return {
    key: file.path,
    title: noteTitle(declared || fileStem(file.path)),
    text: normalized.slice(frontmatter?.[0].length ?? 0).trim(),
    metadata
  };
}

export function fileStem(path: string) {
  return path
    .split('/')
    .at(-1)!
    .replace(/\.[^.]+$/, '');
}

/** Drops the hidden folders that apps use for their settings and deleted notes. */
export function visibleFiles(input: IntegrationInput) {
  return [...integrationFiles(input).values()].filter(
    (file) => !file.path.split('/').some((part) => part.startsWith('.'))
  );
}

export function markdownPlan(
  selection: readonly File[],
  { read, aliases, reportMissingLinks = true }: MarkdownPlanOptions
): IntegrationPlan {
  const files = selection.toSorted((a, b) => a.path.localeCompare(b.path, 'en'));
  const notes = files.map(read).filter((note) => note !== null);
  const targets = {
    paths: files.map((file) => file.path),
    notes: new Set(notes.map((note) => note.key)),
    aliases: new Map(
      notes.flatMap((note) =>
        (aliases?.(note) ?? []).map((name) => [name.toLowerCase(), note.key] as const)
      )
    )
  };

  return notePlan({
    notes,
    files,
    references(note) {
      const found = markdownReferences(note.key, note.text, targets);

      return reportMissingLinks
        ? found
        : { ...found, warnings: found.warnings.filter(({ code }) => code !== 'missing_link') };
    }
  });
}

/** An app whose folder holds plain Markdown notes; `notes` matches the names of its note files. */
export function markdownFolder(id: string, notes: RegExp): IntegrationAdapter {
  return {
    id,
    capabilities: {
      import: {
        source: { kind: 'folder' },
        plan: (input) =>
          markdownPlan(visibleFiles(input), {
            read: (file) => (notes.test(file.path) ? markdownNote(file) : null)
          })
      }
    }
  };
}
