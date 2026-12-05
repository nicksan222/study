import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModuleBuilder } from '@nestjs/testing';
import { createStudyClient } from '@study/contracts';
import type { StudyClient } from '@study/contracts';

import { AGENT_INVOCATIONS } from '../../src/core/ai/agent-invocations.tokens.ts';
import type { AgentInvocations } from '../../src/core/ai/agent-invocations.tokens.ts';
import { AI_CREDENTIALS } from '../../src/core/ai/ai.tokens.ts';
import type { ChatGptAccount } from '../../src/core/ai/ai.tokens.ts';
import { Clock } from '../../src/core/clock/clock.service.ts';
import type { StudyOptions } from '../../src/core/config/study-options.ts';
import { DatabaseService } from '../../src/core/database/database.service.ts';
import { sql } from '../../src/core/database/index.ts';
import { HttpFetch } from '../../src/core/http/http-fetch.service.ts';
import type { Fetch } from '../../src/core/http/http-fetch.service.ts';
import { SPEECH_FETCH } from '../../src/core/speech/voice-models.service.ts';
import { VoiceModels } from '../../src/core/speech/voice-models.ts';
import type { SpeechAsset, SpeechFetch } from '../../src/core/speech/voice-models.ts';
import {
  removeDatabase,
  temporaryDatabase
} from '../../src/core/workflows/testing/database-files.ts';
import { selectSpeechRecognitionStrategy } from '../../src/voice/strategies/speech-recognition.strategy.ts';
import { SPEECH_RECOGNITION } from '../../src/voice/voice.service.ts';

export { OwnershipService } from '../../src/core/database/ownership.service.ts';
export { denoisePcm } from '../../src/core/speech/denoise.ts';
export { speechRecognitionStrategies } from '../../src/voice/strategies/speech-recognition.strategy.ts';

/** Downloads and verifies `assets` into `root/ready`, as an explicit install would. */
export function prepareSpeechFixture(root: string, assets: readonly SpeechAsset[]): Promise<void> {
  return new VoiceModels(root, assets).install(new AbortController().signal);
}

/** A clock that only moves when a test moves it. */
export class TestClock extends Clock {
  constructor(private millis = 0) {
    super();
  }

  override now(): number {
    return this.millis;
  }

  set(millis: number): void {
    this.millis = millis;
  }

  adjust(millis: number): void {
    this.millis += millis;
  }

  /** The time `millis` before now, for seeding rows that are already old. */
  ago(millis: number): number {
    return this.millis - millis;
  }
}

export interface TestAppOptions extends Partial<Omit<StudyOptions, 'databasePath'>> {
  /** Defaults to a fresh file removed when the application closes. */
  readonly databasePath?: string;
  readonly port?: number;
  readonly clock?: Clock;
  /** Providers replaced for this application, such as a strategy that would reach the network. */
  readonly overrides?: readonly TestOverride[];
  /** Applies native Nest test overrides before compilation. */
  readonly configure?: (builder: TestingModuleBuilder) => void;
  /** A registered speech model to dictate with instead of the default one. */
  readonly speechModelId?: string;
  /** Delivers speech model downloads instead of the network. */
  readonly speechFetch?: SpeechFetch;
  /** Answers model and tool calls, such as `createAiMock().runtime` from `@study/testing`. */
  readonly ai?: AgentInvocations;
  /** Answers every outbound HTTP request, such as ChatGPT sign-in, catalogs and releases. */
  readonly fetch?: Fetch;
  /** The ChatGPT account model work runs on; omitted, the application stays signed out. */
  readonly account?: ChatGptAccount;
}

export interface TestOverride {
  readonly provide: Type | string | symbol;
  readonly useValue: unknown;
}

export interface TestApp extends AsyncDisposable {
  readonly app: INestApplication;
  readonly url: string;
  readonly databasePath: string;
  readonly client: StudyClient;
  get<T>(token: Type<T>): T;
  /** Reading the row of `table` whose `id` matches fails until disposed. */
  failRowReads(table: string, id: bigint | number | string): Disposable;
  /** Saving workspace preferences fails until disposed. */
  rejectWorkspacePreferenceWrites(): Disposable;
  /** Restart on the same database file, as a relaunched process would. */
  reopen(): Promise<TestApp>;
  close(): Promise<void>;
}

function sqlLiteral(value: bigint | number | string): string {
  return typeof value === 'string' ? `'${value.replaceAll("'", "''")}'` : String(value);
}

/** Installs temporary SQL objects on the application's connection; disposing drops them. */
function fault(database: DatabaseService, statements: readonly string[]): Disposable {
  database.transaction([], (tx) => {
    for (const statement of statements) tx.orm.run(sql.raw(statement));
  });

  return {
    [Symbol.dispose]: () =>
      database.transaction([], (tx) => {
        for (const statement of statements) {
          const [, kind, object] = /CREATE TEMP (VIEW|TRIGGER) (\S+)/.exec(statement) ?? [];

          if (kind && object) tx.orm.run(sql.raw(`DROP ${kind} IF EXISTS temp.${object}`));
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
    overrides = [],
    configure,
    speechModelId,
    speechFetch,
    ai,
    fetch,
    account,
    ...settings
  } = options;
  // Loaded on first use: scripts that only take `OwnershipService` never evaluate feature decorators.
  const [{ AppModule }, { applicationOptions, listen }] = await Promise.all([
    import('../../src/app.module.ts'),
    import('../../src/bootstrap.ts')
  ]);
  let builder = Test.createTestingModule({ imports: [AppModule.forRoot(settings)] });

  if (clock) builder = builder.overrideProvider(Clock).useValue(clock);

  if (speechModelId !== undefined)
    builder = builder
      .overrideProvider(SPEECH_RECOGNITION)
      .useValue(selectSpeechRecognitionStrategy(speechModelId));

  if (speechFetch) builder = builder.overrideProvider(SPEECH_FETCH).useValue(speechFetch);

  if (ai) builder = builder.overrideProvider(AGENT_INVOCATIONS).useValue(ai);

  if (fetch) builder = builder.overrideProvider(HttpFetch).useValue({ fetch });

  if (account)
    builder = builder.overrideProvider(AI_CREDENTIALS).useValue({
      issuer: 'https://auth.openai.com',
      account: () => Promise.resolve(account),
      saveRefresh: () => Promise.resolve()
    });

  for (const { provide, useValue } of overrides)
    builder = builder.overrideProvider(provide).useValue(useValue);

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
    app,
    url: server.url,
    databasePath: options.databasePath,
    client: createStudyClient({ url: server.url }),
    get: (token) => app.get(token),
    failRowReads: (table, id) =>
      fault(app.get(DatabaseService), [
        `CREATE TEMP VIEW "${table}" AS SELECT * FROM main."${table}"
          WHERE CASE WHEN id = ${sqlLiteral(id)} THEN json('unreadable') ELSE 1 END`
      ]),
    rejectWorkspacePreferenceWrites: () =>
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
