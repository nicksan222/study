/** A script long enough to scroll, with one line wider than any reader. */
const measurements = `"""Summarise the mitotic index of each slide in the onion root tip practical."""

from __future__ import annotations

import csv
from dataclasses import dataclass
from pathlib import Path
from statistics import mean, stdev

PHASES = ("prophase", "metaphase", "anaphase", "telophase")
MINIMUM_CELLS = 200  # Smaller samples are too noisy to compare between slides.


@dataclass(frozen=True)
class Slide:
    label: str
    interphase: int
    dividing: dict[str, int]

    @property
    def total(self) -> int:
        return self.interphase + sum(self.dividing.values())

    @property
    def mitotic_index(self) -> float:
        """Share of the counted cells that were dividing."""
        if self.total == 0:
            raise ValueError(f"slide {self.label!r} has no counted cells")

        return sum(self.dividing.values()) / self.total


def read_slides(path: Path) -> list[Slide]:
    with path.open(newline="", encoding="utf-8") as file:
        return [
            Slide(
                label=row["slide"],
                interphase=int(row["interphase"]),
                dividing={phase: int(row[phase]) for phase in PHASES},
            )
            for row in csv.DictReader(file)
        ]


def report(slides: list[Slide]) -> str:
    counted = [slide for slide in slides if slide.total >= MINIMUM_CELLS]
    indexes = [slide.mitotic_index for slide in counted]

    return f"{len(counted)} of {len(slides)} slides counted at least {MINIMUM_CELLS} cells; mean mitotic index {mean(indexes):.3f}, standard deviation {stdev(indexes):.3f}"


if __name__ == "__main__":
    print(report(read_slides(Path("counts.csv"))))
`;

const transfer = `/** Move money between two accounts, or change neither. */
export async function transfer(db: Database, { from, to, cents }: Transfer): Promise<Receipt> {
  if (cents <= 0) throw new RangeError('Transfer a positive amount');

  return db.transaction(async (tx) => {
    const debited = await tx
      .update(accounts)
      .set({ balance: sql\`balance - \${cents}\` })
      .where(and(eq(accounts.id, from), gte(accounts.balance, cents)));

    // No row means the account is missing or would be overdrawn.
    if (debited.rowsAffected !== 1) throw new InsufficientFunds(from);

    await tx.update(accounts).set({ balance: sql\`balance + \${cents}\` }).where(eq(accounts.id, to));

    return { from, to, cents, committed: true };
  });
}
`;

const page = `<!doctype html>
<html lang="en">
  <head>
    <title>Water cycle</title>
    <style>
      figure { max-width: 40rem; color: #0a3069; }
    </style>
  </head>
  <body>
    <!-- The caption repeats what the diagram shows. -->
    <figure id="cycle" class="diagram">
      <img src="cycle.svg" alt="Evaporation, condensation and rain" />
      <figcaption>Water returns to the sea &mdash; slowly.</figcaption>
    </figure>
  </body>
</html>
`;

const plan = `# Revision plan: cell division

Work through these **before Thursday**, then compare answers with [the marking guide](https://example.com/guide). The slide counts in part two come from our own practical, so check them against the lab notebook rather than the textbook figures.

## Phases to recognise

1. *Prophase*: chromosomes condense
2. *Metaphase*: chromosomes line up at the equator

- [x] Label the onion root tip slides
- [ ] Redraw anaphase from memory

> The mitotic index is the share of cells that are dividing.

| Slide | Counted | Dividing |
| ----- | ------: | -------: |
| A     |     212 |       31 |
| B     |     240 |       28 |

\`\`\`python
index = dividing / counted
\`\`\`
`;

const handout = `OSMOSIS IN POTATO CORES - PRACTICAL NOTES

Aim: find the sucrose concentration at which potato tissue neither gains nor loses mass, and use it to estimate the water potential of the cells.

Conc. (mol/dm3)    Start (g)    End (g)
0.0                2.41         2.79
0.2                2.38         2.52
0.4                2.44         2.31

Blot every core the same way before weighing. Surface water adds up to 0.05 g.
`;

export const codeMaterials = {
  python: { name: 'mitotic_index.py', code: measurements },
  typescript: { name: 'transfer.ts', code: transfer },
  html: { name: 'water-cycle.html', code: page },
  markdown: { name: 'revision-plan.md', code: plan },
  text: { name: 'osmosis-notes.txt', code: handout }
};
