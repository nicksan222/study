import { z } from 'zod';

/** Writers count badly, so a scene has room for a quarter more than they are asked for. */
const SPARE_ROOM = 0.25;

/** Characters as wide as they are tall: Chinese, Japanese, Korean and fullwidth forms. */
const WIDE =
  /[\u1100-\u115F\u2E80-\u303E\u3041-\uA4CF\uA960-\uA97F\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/gu;

/** How much more room a wide character takes than an ordinary one. */
const WIDER_BY = 0.5;

/** Letters broader than the small Latin ones that lengths are measured by. */
const BROAD = /[\p{Lu}\p{Script=Cyrillic}]/gu;

const count = (text: string, characters: RegExp) => text.match(characters)?.length ?? 0;

/** The room a text takes, in ordinary characters. */
const roomTaken = (text: string) => text.length + count(text, WIDE) * WIDER_BY;

/**
 * Whether a text fits a place meant for `asked` characters, with room for `spare` more. Broad
 * letters use up their share of what there is to spare.
 */
const fits = (text: string, asked: number, spare: number) =>
  roomTaken(text) <= asked + spare * (1 - count(text, BROAD) / Math.max(1, text.length));

/** What a writer is told when a text is too long. */
export const atMost = (characters: number) => `Use at most ${characters} characters.`;

const tooLong = (text: string, asked: number) =>
  count(text, WIDE) > 0
    ? `${atMost(asked)} Each Chinese, Japanese or Korean one counts as one and a half.`
    : atMost(asked);

const shortText = (asked: number, spare: number, description: string) =>
  z
    .string()
    .overwrite((text) => text.replaceAll(/\s+/gu, ' ').trim())
    .min(1)
    .superRefine((text, context) => {
      if (!fits(text, asked, spare))
        context.addIssue({
          code: 'too_big',
          origin: 'string',
          maximum: asked,
          input: text,
          message: tooLong(text, asked)
        });
    })
    // Whoever reads the schema is told the length to aim for, not how far over it still fits.
    .meta({ description, maxLength: asked });

/**
 * Text shown on screen. The writer is asked to stay within `max` characters, the most that looks
 * good, and a little more is drawn a little smaller. Words may have any length: lettering breaks
 * the ones that do not fit, and scripts written without spaces.
 */
export const shown = (max: number, description: string) =>
  shortText(max, Math.ceil(max * SPARE_ROOM), description);

/** Text for a place that has no room to spare, such as a cell of a table. */
export const shownExactly = (max: number, description: string) => shortText(max, 0, description);
