import { IntegrationsService } from '../../../src/integrations/integrations.service.ts';
import { NotesService } from '../../../src/notes/notes.service.ts';
import { ProjectsService } from '../../../src/projects/projects.service.ts';
import { RecordingsService } from '../../../src/recordings/recordings.service.ts';
import { SettingsService } from '../../../src/settings/settings.service.ts';
import { SourcesService } from '../../../src/sources/sources.service.ts';
import type { World } from './world.ts';

const encoder = new TextEncoder();

/** Saved preferences, an extracted source attached to a project note, a posted recording and a finished Obsidian import. */
export async function populateSources({ app, settle }: World): Promise<void> {
  const settings = app.get(SettingsService);
  const sources = app.get(SourcesService);
  const notes = app.get(NotesService);
  const recordings = app.get(RecordingsService);
  const integrations = app.get(IntegrationsService);
  const project = app.get(ProjectsService).create({ name: 'Chemistry' });

  settings.saveReviewSettings({ newCardsPerDay: 20 });
  settings.saveAppearancePreferences({ noteWidth: 'comfortable' });

  const source = sources.create({
    name: 'bonds.md',
    bytes: encoder.encode('# Bonds\n\nCovalent bonds share electron pairs.'),
    projectId: project.id
  });

  await settle();

  const note = notes.create({ project: project.id, title: 'Chemistry lecture' });

  notes.postMessage({
    noteId: note.id,
    text: 'Reading for this lecture.',
    sourceIds: [source.id],
    requestReply: false
  });

  const recording = recordings.create(note.id);

  recordings.append({ id: recording.id, samples: [-32768, 0, 32767] });
  recordings.postRecording({ note: note.id, recording: recording.id, name: 'lecture.wav' });
  await settle();

  const preview = integrations.previewImport({
    providerId: 'obsidian',
    sourceKey: 'Chemistry vault',
    files: [
      { path: 'Acids.md', content: encoder.encode('# Acids\n\n![[table.txt]]').toBase64() },
      { path: 'table.txt', content: encoder.encode('Acids donate protons.').toBase64() }
    ]
  });

  integrations.startImport({ id: preview.id, projectId: project.id, excludedKeys: [] });
  await settle();
}
