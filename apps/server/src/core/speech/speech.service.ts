import { Injectable } from '@nestjs/common';
import { errorKindSchema, StudyError } from '@study/contracts';
import { z } from 'zod';

export interface SpeechInput {
  readonly samples: readonly number[];
  readonly modelPath: string;
  readonly vadPath: string;
  readonly filterSilence: boolean;
  readonly denoise?: boolean;
}

const workerResult = z.union([z.object({ text: z.string() }), z.object({ kind: errorKindSchema })]);

const worker = Bun.fileURLToPath(new URL('./speech-worker.ts', import.meta.url));

/**
 * Local speech recognition with installed model files. Each transcription runs in its own Bun
 * process, so native failures and blocking inference never reach the server; aborting kills it.
 */
@Injectable()
export class SpeechService {
  async transcribe(input: SpeechInput, cancellation: AbortSignal): Promise<{ text: string }> {
    const child = Bun.spawn([process.execPath, worker], {
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'ignore'
    });
    const stop = () => child.kill('SIGKILL');

    cancellation.addEventListener('abort', stop, { once: true });

    try {
      cancellation.throwIfAborted();
      child.stdin.write(JSON.stringify(input));
      await child.stdin.end();

      const output = await new Response(child.stdout).text();
      const exit = await child.exited;

      if (cancellation.aborted) throw new StudyError('cancelled', 'Dictation was cancelled');

      if (!output)
        throw new StudyError(
          'model_unavailable',
          'Speech recognition process exited without a result'
        );

      const result = decode(output);

      if ('kind' in result) throw new StudyError(result.kind, 'Speech recognition failed');

      if (exit !== 0)
        throw new StudyError('model_unavailable', 'Speech recognition process failed');

      return result;
    } catch (cause) {
      if (cancellation.aborted) throw new StudyError('cancelled', 'Dictation was cancelled');

      throw cause;
    } finally {
      cancellation.removeEventListener('abort', stop);
      child.kill();
      await child.exited;
    }
  }
}

function decode(output: string): z.output<typeof workerResult> {
  try {
    return workerResult.parse(JSON.parse(output));
  } catch (cause) {
    throw new StudyError(
      'model_unavailable',
      'Speech recognition process returned an invalid result',
      {
        cause
      }
    );
  }
}
