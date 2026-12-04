/** Explicit, bounded and integrity-checked installation of a speech model's files. */
import { StudyError } from '@study/contracts';
import { $, CryptoHasher } from 'bun';

import { normalizeError } from '../errors/classify-error.ts';

export interface SpeechAsset {
  readonly filename: string;
  readonly url: string;
  readonly size: number;
  readonly sha256: string;
}

export type SpeechFetch = (url: string, options?: RequestInit) => Promise<Response>;

export interface VoiceModelStatus {
  readonly state: 'downloading' | 'ready' | 'missing';
  readonly downloadedBytes: number;
  readonly totalBytes: number;
}

async function digest(file: Bun.BunFile): Promise<string> {
  const hash = new CryptoHasher('sha256');

  for await (const chunk of file.stream()) hash.update(chunk);

  return hash.digest('hex');
}

const removeTree = (path: string) => $`rm -rf ${path}`.quiet();

function cleanupError(failure: unknown, cleanup: unknown): StudyError {
  const original = normalizeError(failure);
  const cause = new AggregateError([original, cleanup]);

  if (original.kind === 'cancelled')
    return new StudyError('internal', 'Could not remove partial speech model files', { cause });

  return new StudyError(original.kind, original.message, {
    cause,
    retryAfterMs: original.retryAfterMs,
    resource: original.resource
  });
}

/**
 * One model's files under `root/ready`. Nothing is downloaded until `install` is called; files
 * are staged in `root/installing` and become ready in one rename once every digest matches.
 */
export class VoiceModels {
  readonly totalBytes: number;
  private initialized?: Promise<void>;
  private ready = false;
  private downloading = false;
  private downloaded = 0;

  constructor(
    readonly root: string,
    private readonly assets: readonly SpeechAsset[],
    private readonly request: SpeechFetch = fetch
  ) {
    this.totalBytes = assets.reduce((sum, item) => sum + item.size, 0);
  }

  path(index: number): string {
    return `${this.root}/ready/${this.assets[index]!.filename}`;
  }

  async status(): Promise<VoiceModelStatus> {
    await this.initialize();

    return {
      state: this.downloading ? 'downloading' : this.ready ? 'ready' : 'missing',
      downloadedBytes: this.ready ? this.totalBytes : this.downloaded,
      totalBytes: this.totalBytes
    };
  }

  async install(signal: AbortSignal): Promise<void> {
    await this.initialize();

    if (this.ready) return;

    if (this.downloading)
      throw new StudyError('invalid_input', 'Speech model installation is already running');

    this.downloading = true;
    this.downloaded = 0;
    const staging = `${this.root}/installing`;

    try {
      await $`mkdir -p ${staging}`.quiet();

      for (const item of this.assets) {
        signal.throwIfAborted();
        await this.download(item, staging, signal);
      }

      signal.throwIfAborted();
      await removeTree(`${this.root}/ready`);
      signal.throwIfAborted();
      await $`mv ${staging} ${this.root}/ready`.quiet();
      this.ready = true;
    } catch (cause) {
      await this.rejectInstall(staging, signal, cause);
    } finally {
      this.downloading = false;
      this.downloaded = 0;
    }
  }

  async remove(): Promise<void> {
    await this.initialize();

    if (this.downloading)
      throw new StudyError('invalid_input', 'Cancel speech model installation before removing it');

    const wasReady = this.ready;

    this.ready = false;
    this.downloaded = 0;

    try {
      await removeTree(`${this.root}/ready`);
    } catch (cause) {
      if (wasReady)
        this.ready = await this.verify().catch(() => {
          this.initialized = undefined;

          return false;
        });

      throw cause;
    }
  }

  private initialize(): Promise<void> {
    return (this.initialized ??= (async () => {
      await removeTree(`${this.root}/installing`);
      this.ready = await this.verify();
    })().catch((cause: unknown) => {
      this.initialized = undefined;
      this.ready = false;

      throw cause;
    }));
  }

  private async verify(): Promise<boolean> {
    for (const [index, item] of this.assets.entries()) {
      const file = Bun.file(this.path(index));

      if (!(await file.exists()) || file.size !== item.size || (await digest(file)) !== item.sha256)
        return false;
    }

    return true;
  }

  private async rejectInstall(
    staging: string,
    signal: AbortSignal,
    cause: unknown
  ): Promise<never> {
    const failure = signal.aborted
      ? new StudyError('cancelled', 'Speech model installation was cancelled', { cause })
      : cause;

    try {
      await removeTree(staging);
    } catch (cleanup) {
      this.initialized = undefined;

      throw cleanupError(failure, cleanup);
    }

    throw failure;
  }

  private async download(item: SpeechAsset, staging: string, signal: AbortSignal): Promise<void> {
    const response = await this.request(item.url, { signal });

    if (!response.ok || !response.body)
      throw new StudyError('transient', 'Speech model download failed');

    const writer = Bun.file(`${staging}/${item.filename}`).writer();
    const hash = new CryptoHasher('sha256');
    let size = 0;

    try {
      for await (const bytes of response.body) {
        signal.throwIfAborted();
        size += bytes.length;

        if (size > item.size)
          throw new StudyError('invalid_input', 'Speech model exceeds its expected size');

        hash.update(bytes);
        writer.write(bytes);
        await writer.flush();
        this.downloaded += bytes.length;
      }
    } finally {
      await writer.end();
    }

    if (size !== item.size || hash.digest('hex') !== item.sha256)
      throw new StudyError('invalid_input', 'Speech model integrity check failed');
  }
}
