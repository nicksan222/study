/// <reference lib="webworker" />
import { servePort } from '@study/server/port';
import sampleLibrary from 'study:sample-library';

// The page calls as soon as the worker exists; hold those calls until the server answers.
const early: MessageEvent[] = [];

const hold = (event: MessageEvent) => early.push(event);

addEventListener('message', hold);

await servePort(self, { databasePath: '/library.db', sampleLibrary });

removeEventListener('message', hold);

for (const { data } of early) dispatchEvent(new MessageEvent('message', { data }));
