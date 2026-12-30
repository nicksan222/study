import { pulse, spell, sway } from '../../support/motion.ts';
import { at } from '../../support/outline.ts';
import type { Point } from '../../support/outline.ts';

export type Gesture = 'rest' | 'raise' | 'chin' | 'open' | 'heads';

interface ArmPlaces {
  readonly elbow: Point;
  readonly hand: Point;
}

/** What one arm does. Everything is given for the arm on the right, away from the body. */
interface GestureHabit extends ArmPlaces {
  /** Whether the hand touches the head and has to go where the head goes. */
  readonly onHead?: boolean;
  /** How far a raised finger is bent to the side, in degrees. Without it the hand is a fist. */
  finger?(time: number, seed: number): number;
  /** How far the elbow and the hand are off their places while they hold the gesture. */
  idle(time: number, seed: number): ArmPlaces;
}

const STILL = at(0, 0);

/** A quick movement to and fro, `times` a second. */
export const shake = (time: number, times: number) => Math.sin(time * times * Math.PI * 2);

/** Three scratches a second, in short bursts. */
const scratching = (time: number, seed: number) =>
  spell(time, { every: 2.6, share: 0.45, seed }) * shake(time, 3);

export const gestures: Record<Gesture, GestureHabit> = {
  /** Hangs down beside the body. */
  rest: {
    elbow: at(205, 260),
    hand: at(150, 430),
    idle: (time, seed) => ({ elbow: at(5 * sway(time, { every: 3.8, seed }), 0), hand: STILL })
  },
  /** Waves from the elbow in short bursts, and wanders a little between them. */
  raise: {
    elbow: at(260, 90),
    hand: at(215, -190),
    idle(time, seed) {
      const wave = spell(time, { every: 3.6, share: 0.45, seed }) * shake(time, 1.5);
      const sideways = sway(time, { every: 2.9, seed });
      const upwards = sway(time, { every: 2.3, seed: seed + 1 });

      return {
        elbow: at(4 * sideways, 5 * upwards),
        hand: at(6 * sideways + 24 * wave, 9 * upwards)
      };
    }
  },
  /** Scratches the chin for a moment, rests, and strokes along it before the next time. */
  chin: {
    elbow: at(235, 290),
    hand: at(56, 22),
    onHead: true,
    finger: (time, seed) => 6 * sway(time, { every: 1.9, seed }) + 13 * scratching(time, seed),
    idle(time, seed) {
      const stroke = sway(time, { every: 3.1, seed });
      const scratch = 6 * scratching(time, seed);

      return { elbow: at(scratch, 12 * stroke), hand: at(11 * stroke, scratch) };
    }
  },
  /** Holds an open hand out to the side, and lifts it on every point made. */
  open: {
    elbow: at(210, 270),
    hand: at(330, 170),
    idle(time, seed) {
      const weight = 0.5 + 0.5 * pulse(time, { every: 4.1, seed: seed + 1 });
      const point = weight * pulse(time, { every: 1.5, seed });

      return {
        elbow: at(0, -8 * point),
        hand: at(12 * sway(time, { every: 2.7, seed }), 10 - 34 * point)
      };
    }
  },
  /** Holds on to the head, with the elbow going in and out. */
  heads: {
    elbow: at(275, 10),
    hand: at(112, -150),
    onHead: true,
    idle: (time, seed) => ({
      elbow: at(
        10 * sway(time, { every: 1.9, seed }),
        12 * sway(time, { every: 2.4, seed: seed + 1 })
      ),
      hand: at(3 * sway(time, { every: 1.3, seed }), 0)
    })
  }
};
