import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createStudyClient } from '@study/contracts';
import type { StudyClient } from '@study/contracts';

import { Clock } from '../../src/core/clock/clock.service.ts';
import { studyOptions } from '../../src/core/config/study-options.ts';
import type { StudyOptions } from '../../src/core/config/study-options.ts';
import { VoiceModelsService } from '../../src/core/speech/voice-models.service.ts';
import { VoiceModels } from '../../src/core/speech/voice-models.ts';
import type { SpeechAsset, SpeechFetch } from '../../src/core/speech/voice-models.ts';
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
}

export interface TestAppOptions extends Partial<Omit<StudyOptions, 'databasePath'>> {
  /** Defaults to a fresh file removed when the application closes. */
  readonly databasePath?: string;
  readonly clock?: Clock;
  /** Providers replaced for this application, such as a strategy that would reach the network. */
  readonly overrides?: readonly TestOverride[];
  /** A registered speech model to dictate with instead of the default one. */
  readonly speechModelId?: string;
  /** Delivers speech model downloads instead of the network. */
  readonly speechFetch?: SpeechFetch;
}

export interface TestOverride {
  readonly provide: Type | string | symbol;
  readonly useValue: unknown;
}

export interface TestApp {
  readonly app: INestApplication;
  readonly url: string;
  readonly databasePath: string;
  readonly client: StudyClient;
  get<T>(token: Type<T>): T;
  /** Restart on the same database file, as a relaunched process would. */
  reopen(): Promise<TestApp>;
  close(): Promise<void>;
}

function temporaryDatabase(): string {
  return `/tmp/study-${crypto.randomUUID()}.sqlite`;
}

async function remove(path: string): Promise<void> {
  for (const file of [path, `${path}-wal`, `${path}-shm`, `${path}-journal`]) {
    const handle = Bun.file(file);

    if (await handle.exists()) await handle.delete();
  }
}

/** The full application on loopback over its own SQLite database. */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const owned = options.databasePath === undefined;
  const databasePath = options.databasePath ?? temporaryDatabase();

  return start({ ...options, databasePath }, owned);
}

async function start(
  options: TestAppOptions & { readonly databasePath: string },
  owned: boolean
): Promise<TestApp> {
  const { clock, overrides = [], speechModelId, speechFetch, ...settings } = options;
  // Loaded on first use: scripts that only take `OwnershipService` never evaluate feature decorators.
  const [{ AppModule }, { listen }] = await Promise.all([
    import('../../src/app.module.ts'),
    import('../../src/bootstrap.ts')
  ]);
  let builder = Test.createTestingModule({ imports: [AppModule.forRoot(settings)] });

  if (clock) builder = builder.overrideProvider(Clock).useValue(clock);

  if (speechModelId !== undefined)
    builder = builder
      .overrideProvider(SPEECH_RECOGNITION)
      .useValue(selectSpeechRecognitionStrategy(speechModelId));

  if (speechFetch)
    builder = builder
      .overrideProvider(VoiceModelsService)
      .useValue(new VoiceModelsService(studyOptions(settings), speechFetch));

  for (const { provide, useValue } of overrides)
    builder = builder.overrideProvider(provide).useValue(useValue);

  const module = await builder.compile();
  const app = module.createNestApplication({
    bodyParser: false,
    logger: false,
    abortOnError: false
  });
  const server = await listen(app);
  let closed: Promise<void> | undefined;
  const close = (cleanup: boolean) =>
    (closed ??= server.close().then(() => (cleanup ? remove(options.databasePath) : undefined)));

  return {
    app,
    url: server.url,
    databasePath: options.databasePath,
    client: createStudyClient({ url: server.url }),
    get: (token) => app.get(token),
    reopen: async () => {
      await close(false);

      return start(options, owned);
    },
    close: () => close(owned)
  };
}
