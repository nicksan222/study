import type { Timeline } from '../../drawing/support/timeline.ts';
import type { Sound } from './short-renderer.ts';

/** Joins the spoken lines into one track, each where the timeline has it. */
export function voiceTrack({ pages, duration }: Timeline, lines: readonly Sound[]): Sound {
  const sampleRate = lines[0]!.sampleRate;
  const samples = new Float32Array(Math.ceil(duration * sampleRate));
  const starts = pages.flatMap(({ start, beats }) => beats.map((beat) => start + beat));

  for (const [index, start] of starts.entries())
    samples.set(lines[index]!.samples, Math.round(start * sampleRate));

  return { samples, sampleRate };
}

/** How long a recorded line lasts, in seconds. */
export const spokenSeconds = ({ samples, sampleRate }: Sound): number =>
  samples.length / sampleRate;
