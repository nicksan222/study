import type { ModuleMetadata, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModuleBuilder } from '@nestjs/testing';
import { createStudyClient } from '@study/server/api';
import type { StudyClient } from '@study/server/api';
import { sql } from 'drizzle-orm';

import { Clock } from '#core/clock';
import type { StudyOptions } from '#core/config';
import { DatabaseService } from '#core/database';
import { HttpFetch } from '#core/http';
import type { Fetch } from '#core/http';
import { denoisePcm, FileVoiceModels } from '#core/speech/bun';

// Plain Bun scripts load this entry without server decorators, so avoid the AI barrel.
import { AI_CREDENTIALS } from '../../src/core/ai/ai.tokens.ts';
import type { ChatGptAccount } from '../../src/core/ai/ai.tokens.ts';
import type { SpeechAsset } from '../../src/core/speech/voice-models.types.ts';
import {
  selectSpeechRecognitionStrategy,
  SpeechRecognitionStrategy
} from '../../src/voice/strategies/speech-recognition.strategy.ts';
import { removeDatabase, temporaryDatabase } from './database-files.ts';

export { SocketOwnershipService as OwnershipService } from '#core/database/bun';
export { denoisePcm };
export { speechRecognitionStrategies } from '../../src/voice/strategies/speech-recognition.strategy.ts';
export { TestClock } from './test-clock.ts';

/** Downloads and verifies `assets` into `root/ready`, as an explicit install would. */
export function prepareSpeechFixture(root: string, assets: readonly SpeechAsset[]): Promise<void> {
  return new FileVoiceModels(root, assets).install(new AbortController().signal);
}

export interface TestAppOptions extends Partial<Omit<StudyOptions, 'databasePath'>> {
  /** Defaults to a fresh file removed when the application closes. */
  readonly databasePath?: string;
  readonly port?: number;
  readonly clock?: Clock;
  /** Applies native Nest test overrides before compilation. */
  readonly configure?: (builder: TestingModuleBuilder) => void;
  /** A registered speech model to dictate with instead of the default one. */
  readonly speechModelId?: string;
  /** Answers every outbound HTTP request, such as ChatGPT sign-in, catalogs and releases. */
  readonly fetch?: Fetch;
  /** The ChatGPT account model work runs on; omitted, the application stays signed out. */
  readonly account?: ChatGptAccount;
  /** Extra modules compiled with the application, such as test-only providers it discovers. */
  readonly imports?: ModuleMetadata['imports'];
}

export interface TestApp extends AsyncDisposable {
  readonly url: string;
  readonly databasePath: string;
  readonly client: StudyClient;
  get<T>(token: Type<T>): T;
  /** Reading the row of `table` whose `id` matches fails until disposed. */
  failRowReads(table: 'notes' | 'projects', id: bigint): Promise<AsyncDisposable>;
  /** Saving workspace preferences fails until disposed. */
  rejectWorkspacePreferenceWrites(): Promise<AsyncDisposable>;
  /** Restart on the same database file, as a relaunched process would. */
  reopen(): Promise<TestApp>;
  close(): Promise<void>;
}

/** Installs temporary SQL objects on the application's connection; disposing drops them. */
async function fault(
  database: DatabaseService,
  statements: readonly string[]
): Promise<AsyncDisposable> {
  await database.transaction([], async (tx) => {
    for (const statement of statements) await tx.run(sql.raw(statement));
  });

  return {
    [Symbol.asyncDispose]: async () =>
      database.transaction([], async (tx) => {
        for (const statement of statements) {
          const [, kind, object] = /CREATE TEMP (VIEW|TRIGGER) (\S+)/.exec(statement) ?? [];

          if (kind && object) await tx.run(sql.raw(`DROP ${kind} IF EXISTS temp.${object}`));
        }
      })
  };
}

/** The full application on loopback over its own SQLite database. */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const owned = options.databasePath === undefined;
  const databasePath = options.databasePath ?? temporaryDatabase();

  return start({ ...options, databasePath }, owned);
}

type ResolvedOptions = TestAppOptions & { readonly databasePath: string };

async function listenTestApp(options: ResolvedOptions) {
  const {
    clock,
    port,
    configure,
    speechModelId,
    fetch,
    account,
    imports = [],
    ...settings
  } = options;
  // Loaded on first use: scripts that only take `OwnershipService` never evaluate feature decorators.
  const [{ AppModule }, { BunModule }, { applicationOptions, listen }] = await Promise.all([
    import('../../src/app.module.ts'),
    import('../../src/bun.module.ts'),
    import('../../src/bootstrap.ts')
  ]);
  let builder = Test.createTestingModule({
    imports: [AppModule.forRoot(settings, BunModule), ...imports]
  });

  if (clock) builder = builder.overrideProvider(Clock).useValue(clock);

  if (speechModelId !== undefined)
    builder = builder
      .overrideProvider(SpeechRecognitionStrategy)
      .useValue(selectSpeechRecognitionStrategy(speechModelId));

  if (fetch) builder = builder.overrideProvider(HttpFetch).useValue({ fetch });

  if (account)
    builder = builder.overrideProvider(AI_CREDENTIALS).useValue({
      issuer: 'https://auth.openai.com',
      account: () => Promise.resolve(account),
      saveRefresh: () => Promise.resolve()
    });

  configure?.(builder);

  const module = await builder.compile();
  const app = module.createNestApplication(applicationOptions);

  return listen(app, port);
}

async function start(options: ResolvedOptions, owned: boolean): Promise<TestApp> {
  const server = await listenTestApp(options).catch(async (error: unknown) => {
    if (owned) await removeDatabase(options.databasePath);

    throw error;
  });
  const { app } = server;
  let closed: Promise<void> | undefined;
  let reopened: Promise<TestApp> | undefined;
  const close = (cleanup: boolean) =>
    (closed ??= server
      .close()
      .then(() => (cleanup ? removeDatabase(options.databasePath) : undefined)));

  const dispose = () => close(owned);

  return {
    url: server.url,
    databasePath: options.databasePath,
    client: createStudyClient({ url: server.url }),
    get: (token) => app.get(token),
    failRowReads: async (table, id) =>
      fault(app.get(DatabaseService), [
        `CREATE TEMP VIEW "${table}" AS SELECT * FROM main."${table}"
          WHERE CASE WHEN id = ${id} THEN json('unreadable') ELSE 1 END`
      ]),
    rejectWorkspacePreferenceWrites: async () =>
      fault(
        app.get(DatabaseService),
        (['INSERT', 'UPDATE', 'DELETE'] as const).map(
          (event) => `CREATE TEMP TRIGGER reject_workspace_preferences_${event.toLowerCase()}
            BEFORE ${event} ON main.preferences
            WHEN ${event === 'INSERT' ? 'NEW' : 'OLD'}.scope = 'workspace'
            BEGIN SELECT RAISE(ABORT, 'workspace preferences are read-only'); END`
        )
      ),
    reopen: () => {
      if (reopened) return reopened;

      if (closed) return Promise.reject(new Error('Cannot reopen a closed test application'));

      return (reopened = close(false).then(() => start(options, owned)));
    },
    close: dispose,
    [Symbol.asyncDispose]: dispose
  };
}
