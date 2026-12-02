import { defaultAgentRules } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exposes schema-checked settings capabilities and their agent-facing usage          │
 * │ guides.                                                                                  │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Reuses Settings service reads and writes with validated partial updates.               │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Feature services retain persistence policy; the agent runner provides dependencies and   │
 * │ tool execution.                                                                          │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';

import { settingsTools } from './settings.ts';
import { subjectTools } from './subjects.ts';

const environment = { language: 'en', searchSources: () => Effect.succeed([]) };

test.server.stable(
  'settings patches preserve unrelated preferences and reject values outside canonical bounds',
  async ({ feature, expect }) => {
    const { run } = await feature(Layer.empty);
    const before = await run(settingsTools.read_settings.execute({}, environment));
    const updated = await run(
      settingsTools.update_general_settings.execute({ appearance: 1 }, environment)
    );

    expect(updated).toStrictEqual({ ...before.general, appearance: 1 });
    await run(
      settingsTools.update_workspace_settings.execute(
        { sidebarCompactNavigation: true },
        environment
      )
    );
    await run(
      settingsTools.update_custom_instructions.execute(
        { pages: 'Include worked examples.' },
        environment
      )
    );
    const after = await run(settingsTools.read_settings.execute({}, environment));

    expect(after.general).toStrictEqual(updated);
    expect(after.workspace).toStrictEqual({
      ...before.workspace,
      sidebarCompactNavigation: true
    });
    expect(after.instructions).toStrictEqual({
      ...defaultAgentRules,
      pages: 'Include worked examples.'
    });

    for (const [input, value] of [
      [settingsTools.update_general_settings.input, { zoomPercent: 999 }],
      [settingsTools.update_general_settings.input, { appearance: 'dark' }],
      [settingsTools.update_custom_instructions.input, { replies: 'a'.repeat(8001) }]
    ] as const)
      expect(Schema.is(input)(value)).toBe(false);
  }
);

test.server.stable(
  'subject creation reuses exact names and branded IDs round-trip through JSON tool schemas',
  async ({ feature, expect }) => {
    const { run } = await feature(Layer.empty);
    const subject = await run(
      subjectTools.create_subject.execute({ name: '  Biology  ' }, environment)
    );
    const repeated = await run(
      subjectTools.create_subject.execute({ name: 'Biology' }, environment)
    );

    expect(repeated.id).toBe(subject.id);
    expect(
      (await run(subjectTools.list_subjects.execute({ limit: 100 }, environment))).items
    ).toHaveLength(1);
    const decoded = await run(
      Schema.decodeUnknownEffect(Schema.toCodecJson(subjectTools.read_subject.input))({
        id: String(subject.id)
      })
    );

    expect(decoded.id).toBe(subject.id);
    expect(
      await run(
        subjectTools.set_subject_exam.execute({ id: decoded.id, examOn: '2027-01-20' }, environment)
      )
    ).toBe(true);
    expect((await run(subjectTools.read_subject.execute(decoded, environment))).examOn).toBe(
      '2027-01-20'
    );
    const encoded = await run(
      Schema.encodeUnknownEffect(Schema.toCodecJson(subjectTools.create_subject.output))(subject)
    );

    expect(JSON.stringify(encoded)).toContain(String(subject.id));
    // @ts-expect-error tool inputs retain canonical branded IDs
    subjectTools.read_subject.execute({ id: '1' }, environment);
  }
);
