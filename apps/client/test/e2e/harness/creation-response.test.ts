import { noteSchema, wire } from '@study/server/api';
import { assert, test } from 'vite-plus/test';

import { createdNote, creationResponse } from './creation-response.ts';

const note = noteSchema.parse({
  id: 7n,
  projectIds: [],
  title: 'River 日本語',
  titleSource: 'user',
  archivedAt: null,
  createdAt: 1n,
  updatedAt: 1n
});

test('a creation receipt is the committed note in the production wire encoding', () => {
  const body = JSON.parse(JSON.stringify(wire.serialize(note))) as unknown;

  assert.deepStrictEqual(createdNote(body), note);
  assert.throws(() => createdNote(JSON.parse(JSON.stringify(wire.serialize([note])))));
  assert.throws(() => createdNote({ json: { ...note, id: '7' }, meta: [] }));
});

test('teardown rejects an unsettled receipt and repeated arming is forbidden', async ({
  expect
}) => {
  const fault = creationResponse();
  const loss = fault.arm();

  assert.throws(() => fault.arm(), /one-shot/);
  fault.close();
  await expect(loss.held).rejects.toThrow('Creation response owner closed before commit');
  await expect(loss.drop()).rejects.toThrow('Creation response owner closed before commit');
  fault.close();
});
