import type { StepOutcome } from '#core/workflows';

import type { ShortScript } from '../shorts.service.types.ts';
import { problemLines } from './problem-text.ts';
import type { ScriptProblem } from './problem-text.ts';
import type { CheckedScript, ScriptCheck } from './script-check.ts';
import type { EarlierVersion, WrittenScript } from './short-writing.ts';

/** How often a script is written before the engine makes do: it is the student's plan that pays. */
export const MOST_ROUNDS = 8;

/** The shortest a short may get by leaving out scenes: an opening, an idea and an ending. */
const LEAST_SCENES = 3;

/** What a writer sent back: a script, or something that cannot be read as one. */
export type ScriptAnswer =
  | { readonly written: WrittenScript; readonly unusable?: undefined }
  | { readonly written?: undefined; readonly unusable: UnusableAnswer };

interface UnusableAnswer {
  readonly reason: string;
  readonly answer: string;
}

/**
 * Has a script written, and sent back with everything that is wrong with it, until it can be drawn.
 * When the last round still leaves problems, the best version goes on without its broken scenes.
 */
export async function writeUntilGood(
  check: ScriptCheck,
  ask: (round: number, earlier?: EarlierVersion) => Promise<StepOutcome<ScriptAnswer>>
): Promise<StepOutcome<ShortScript>> {
  const repair = new ScriptRepair(check);

  for (let round = 1; round <= MOST_ROUNDS; round += 1) {
    const answer = await ask(round, repair.earlier);

    if (!answer.ok) return answer;

    const script = repair.take(answer.value);

    if (script) return { ok: true, value: script };
  }

  const best = repair.best();

  return best
    ? { ok: true, value: best }
    : {
        ok: false,
        kind: 'model_unavailable',
        message: `No usable script: ${repair.earlier?.problems.join('\n') ?? ''}`
      };
}

/** Remembers the versions of one script, and tells its writer what to do about the latest. */
class ScriptRepair {
  /** What the writer is told next, once there is something to correct. */
  earlier: EarlierVersion | undefined;

  private readonly versions: CheckedScript[] = [];
  /** Every scene that could be drawn in an earlier version, by its number. */
  private readonly drawable = new Map<number, unknown>();
  private latestAnswer = '';

  constructor(private readonly check: ScriptCheck) {}

  /** The script when it can be drawn. Otherwise `earlier` says what has to change. */
  take(answer: ScriptAnswer): ShortScript | undefined {
    const sameAgain = this.isSameAgain(answer);

    if (answer.unusable) {
      this.earlier = this.afterUnusable(answer.unusable, sameAgain);

      return undefined;
    }

    const checked = this.check.script(answer.written);

    this.earlier = this.afterProblems(checked, sameAgain);
    this.remember(checked);

    return checked.script;
  }

  /** The version with the fewest problems that is still a short without its broken scenes. */
  best(): ShortScript | undefined {
    return this.versions
      .toSorted((one, other) => one.problems.length - other.problems.length)
      .map((version) => this.withoutBrokenScenes(version))
      .find((script) => script !== undefined);
  }

  private withoutBrokenScenes({ written, problems, goodScenes }: CheckedScript) {
    // What is wrong with the script as a whole is not put right by leaving out a scene.
    if (goodScenes.length < LEAST_SCENES || problems.some(({ scene }) => !scene)) return undefined;

    const scenes = written.scenes.filter((_, index) => goodScenes.includes(index + 1));

    return this.check.script({ ...written, scenes }).script;
  }

  private isSameAgain(answer: ScriptAnswer) {
    const latest = JSON.stringify(answer);
    const same = latest === this.latestAnswer;

    this.latestAnswer = latest;

    return same;
  }

  private remember(checked: CheckedScript) {
    const { written, goodScenes } = checked;

    // With another number of scenes, a number no longer means the same scene.
    if (written.scenes.length !== this.versions.at(-1)?.written.scenes.length)
      this.drawable.clear();

    this.versions.push(checked);

    for (const number of goodScenes) this.drawable.set(number, written.scenes[number - 1]);
  }

  private afterProblems(checked: CheckedScript, sameAgain: boolean): EarlierVersion {
    const { written, problems, goodScenes } = checked;

    return {
      instruction: instructionFor(sameAgain),
      problems: [...problemLines(problems), ...this.newlyBroken(checked)],
      goodScenes,
      ...written
    };
  }

  /** The script from before is still the one to correct when the answer to it could not be read. */
  private afterUnusable({ reason, answer }: UnusableAnswer, sameAgain: boolean): EarlierVersion {
    const latest = this.versions.at(-1);

    return {
      instruction: instructionFor(sameAgain),
      problems: [
        `Your last answer could not be read as a script: ${reason}`,
        ...problemLines(latest?.problems ?? [])
      ],
      goodScenes: latest?.goodScenes ?? [],
      ...latest?.written,
      answer
    };
  }

  private newlyBroken({ written, problems }: CheckedScript): string[] {
    const latest = this.versions.at(-1)?.written.scenes.length;

    if (written.scenes.length !== latest) return [];

    return scenesWith(problems)
      .filter((number) => this.drawable.has(number))
      .map(
        (number) =>
          `Scene ${number}: it was good before and you broke it. Put this back: ${JSON.stringify(this.drawable.get(number))}`
      );
  }
}

const scenesWith = (problems: readonly ScriptProblem[]) => [
  ...new Set(problems.flatMap(({ scene }) => scene ?? []))
];

const instructionFor = (sameAgain: boolean) =>
  `${sameAgain ? 'You sent exactly the same answer again, and it is still wrong. Do not repeat it: change every value that a problem names. ' : ''}Correct every problem, and send back the whole script: the title and all of its scenes. Copy the scenes in goodScenes word for word.`;
