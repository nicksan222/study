/** @file Checks project identity, validation and icon updates through native HTTP RPC. */

import type { ProjectId } from '@study/contracts';
import { test } from '@study/testing';
import { Option } from 'effect';

test.server.stable(
  'project lookups and updates expose typed missing project errors',
  async ({ expect, rpc }) => {
    const id = 999n as ProjectId;

    await expect(rpc.call('projects.project', { id })).rejects.toMatchObject({ kind: 'not_found' });
    expect(Option.isNone(await rpc.call('projects.findProject', { id }))).toBe(true);
    await expect(rpc.call('projects.createProject', { name: ' ' })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    await expect(
      rpc.call('projects.setIcon', {
        id,
        icon: { kind: 'monogram', value: 'A', color: 'neutral' }
      })
    ).rejects.toMatchObject({ kind: 'not_found' });
  }
);

test.server.stable(
  'project icons survive renaming and can return to automatic',
  async ({ expect, rpc }) => {
    const automatic = { kind: 'automatic', color: 'neutral' } as const;
    const monogram = { kind: 'monogram', value: 'BIO', color: 'neutral' } as const;
    const { id, icon } = await rpc.call('projects.createProject', { name: 'Test' });

    expect(icon).toStrictEqual(automatic);
    expect((await rpc.call('projects.setIcon', { id, icon: monogram })).icon).toStrictEqual(
      monogram
    );
    expect((await rpc.call('projects.project', { id })).icon).toStrictEqual(monogram);
    await rpc.call('projects.renameProject', { id, name: 'Cell Biology' });
    expect((await rpc.call('projects.project', { id })).icon).toStrictEqual(monogram);

    const reset = await rpc.call('projects.setIcon', { id, icon: automatic });

    expect(reset.icon).toStrictEqual(automatic);
    expect(reset.name).toBe('Cell Biology');
  }
);
