import { at, outlineFrom, oval } from '../../support/outline.ts';
import type { Stage } from '../../support/stage.ts';

export type Hair = 'short' | 'bob' | 'bun' | 'curls' | 'bald' | 'scarf';

/**
 * How one kind of hair is drawn. The bottom of the neck is at 0, 0 and the top of the bare head at
 * 0, -232, so everything here is above it, and what is left of the middle has a negative x.
 */
interface HairStyle {
  /** The room to keep free for a head with this hair, above the bottom of the neck. */
  readonly height: number;
  /** What shows around the head, as the outlines to fill, from back to front. */
  readonly behind?: readonly string[];
  /** What falls over the forehead. */
  readonly inFront?: readonly string[];
}

export const hairStyles: Record<Hair, HairStyle> = {
  bald: { height: 270 },
  short: { height: 270, inFront: [sweptFringe()] },
  bob: { height: 270, behind: [bobBehind()], inFront: [partedFringe()] },
  bun: { height: 324, behind: [oval(6, -276, 52, 48)], inFront: [combedBack()] },
  curls: {
    height: 316,
    behind: [
      oval(-92, -170, 50),
      oval(92, -170, 50),
      oval(-56, -238, 56),
      oval(56, -238, 56),
      oval(0, -258, 58)
    ],
    inFront: [
      oval(-62, -212, 34),
      oval(-14, -226, 38),
      oval(38, -220, 36),
      oval(78, -192, 28),
      oval(-90, -180, 26)
    ]
  },
  scarf: { height: 270, behind: [scarfBehind()], inFront: [scarfEdge()] }
};

/** Cropped at the ears, with a fringe that dips twice on its way across the forehead. */
function sweptFringe(): string {
  const [leftEar, rightEar] = [at(-104, -128), at(104, -126)];
  const crown = at(6, -264);

  return outlineFrom(leftEar)
    .curve({ towards: at(-122, -262), to: crown })
    .curve({ towards: at(122, -262), to: rightEar })
    .curve({ towards: at(92, -176), to: at(52, -196) })
    .curve({ towards: at(-10, -170), to: at(-74, -192) })
    .curve({ towards: at(-94, -170), to: leftEar })
    .closed();
}

/** Falls from the crown to just above the shoulders, and curls in under the chin. */
function bobBehind(): string {
  const leftTip = at(-122, -10);

  return outlineFrom(leftTip)
    .curve({ towards: at(-140, -262), to: at(0, -262) })
    .mirrored()
    .curve({ towards: at(60, 10), to: at(0, -10) })
    .curve({ towards: at(-60, 10), to: leftTip })
    .closed();
}

/** Parted on the right, and brushed over to the left. */
function partedFringe(): string {
  const leftCheek = at(-106, -96);
  const parting = at(34, -204);

  return outlineFrom(leftCheek)
    .curve({ towards: at(-122, -250), to: at(0, -250) })
    .mirrored()
    .curve({ towards: at(96, -176), to: parting })
    .curve({ towards: at(-20, -160), to: at(-90, -160) })
    .curve({ towards: at(-102, -130), to: leftCheek })
    .closed();
}

/** Combed back from a high, even hairline. */
function combedBack(): string {
  const leftEar = at(-104, -120);

  return outlineFrom(leftEar)
    .curve({ towards: at(-112, -248), to: at(0, -248) })
    .mirrored()
    .curve({ towards: at(84, -190), to: at(0, -198) })
    .curve({ towards: at(-84, -190), to: leftEar })
    .closed();
}

/** Covers the head and spreads over the shoulders. */
function scarfBehind(): string {
  const leftShoulder = at(-150, 96);

  return outlineFrom(leftShoulder)
    .curve({ towards: at(-126, 40), to: at(-118, -120) })
    .curve({ towards: at(-116, -262), to: at(0, -262) })
    .mirrored()
    .curve({ towards: at(0, 150), to: leftShoulder })
    .closed();
}

/** The edge that frames the face, down to the jaw. */
function scarfEdge(): string {
  const leftJaw = at(-112, -30);

  return outlineFrom(leftJaw)
    .curve({ towards: at(-132, -254), to: at(0, -254) })
    .mirrored()
    .curve({ towards: at(98, -196), to: at(0, -200) })
    .curve({ towards: at(-98, -196), to: leftJaw })
    .closed();
}

export function drawHair(stage: Stage, fill: string, outlines: readonly string[] = []): void {
  for (const outline of outlines) stage.shape(outline, { fill, full: true });
}
