import { z } from 'zod';

import { StudyError } from '../../api/errors.ts';
/** Process boundary that keeps blocking native inference and native failures out of the server. */
import { dictationInputSchema } from '../../voice/dto/transcribe.dto.ts';
import { denoisePcm } from './denoise.ts';
import { probeNative, transcribeNative } from './native.ts';

const inputSchema = dictationInputSchema.extend({
  modelPath: z.string(),
  vadPath: z.string(),
  filterSilence: z.boolean(),
  denoise: z.boolean().optional()
});

try {
  const probe = Bun.argv.length === 3 && Bun.argv[2] === '--probe';

  if (Bun.argv.length > 2 && !probe)
    throw new StudyError('invalid_input', 'Invalid speech worker arguments');

  if (probe) {
    probeNative();
    await denoisePcm(new Float32Array(1));
    await Bun.write(Bun.stdout, JSON.stringify({ initialized: true }));
  } else {
    const input = inputSchema.parse(await Bun.stdin.json());
    const pcm = Float32Array.from(input.samples, (sample) => sample / 32768);
    const text = transcribeNative(
      input.modelPath,
      input.vadPath,
      input.denoise ? await denoisePcm(pcm) : pcm,
      input.filterSilence
    );

    await Bun.write(Bun.stdout, JSON.stringify({ text }));
  }
} catch (cause) {
  const kind = cause instanceof StudyError ? cause.kind : 'model_unavailable';

  await Bun.write(Bun.stdout, JSON.stringify({ kind }));
  process.exitCode = 1;
}
