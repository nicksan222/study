import { createBlock } from '@study/contracts';
import * as s from '@study/db';
import { sql } from '@study/db';
import { afterEach, describe, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../../test/testing/create-test-app.ts';
import type { TestApp } from '../../../test/testing/create-test-app.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
import { OutboxDispatcher } from '../../core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../../core/workflows/workflow-control.service.ts';
import { PagesService } from '../../pages/pages.service.ts';
import { ProjectsService } from '../../projects/projects.service.ts';
import { LearningService } from '../learning.service.ts';

const apps: TestApp[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

const meta = { extractor: null, extractorVersion: 1, provider: null, durationMs: null, pageCount: null, refiners: [], waitingFor: [], corrected: false, omissions: [] };

describe('probe', () => {
  test('probe', async () => {
    const app = await createTestApp({ clock: new TestClock(1_000_000_000) });
    apps.push(app);
    const project = app.get(ProjectsService).create({ name: 'P' });
    const pages = app.get(PagesService);
    const doc = pages.create({ createKey: crypto.randomUUID(), inputs: [], citations: [], title: 'D', document: { blocks: [createBlock({ type: 'paragraph', inlines: [{ type: 'text', text: 'Practice source', marks: [] }] })], meta } });
    pages.attachProject({ pageId: doc.id, projectId: project.id });
    const learning = app.get(LearningService);
    learning.startPractice({ projectId: project.id, inputs: [{ kind: 'page', versionId: doc.version!.id }] });
    const control = app.get(WorkflowControlService);
    await app.get(OutboxDispatcher).dispatch();
    await new Promise((r) => setTimeout(r, 1500));
    await app.get(OutboxDispatcher).dispatch();
    await new Promise((r) => setTimeout(r, 3500));
    const runs = await control.list();
    const lines: string[] = [];
    for (const run of runs) lines.push(run.workflow + ' ' + run.status + ' ' + JSON.stringify((await control.status(run.id)).journal, (_k, v) => typeof v === 'bigint' ? `${v}` : v));
    lines.push(JSON.stringify(learning.practice({ projectId: project.id }).slots, (_k, v) => typeof v === 'bigint' ? `${v}n` : v));
    await Bun.write('/tmp/claude-0/s/968072420980/scratchpad/out.txt', lines.join('\n'));
    await Bun.write("/tmp/claude-0/s/968072420980/scratchpad/journal.json", JSON.stringify(await Promise.all(runs.map(async (run) => (await control.status(run.id)))), (_k, v) => typeof v === "bigint" ? `${v}` : v, 1));
    console.log(JSON.stringify(learning.practice({ projectId: project.id }).slots, (_k, v) => typeof v === 'bigint' ? `${v}n` : v));
    console.log(app.get(DatabaseService).read((tx) => tx.orm.select().from(s.workflowEvents).orderBy(sql`rowid`).all()).map((e) => e.type));
  });
});
