**Field class write-up.** Data: `ecosystem-survey.csv`. Six plots, three habitats, each plot 25 m² and searched for 20 minutes. I had the clipboard; Tom and Aisha called out species.

## Raw table

| Plot | Habitat | Observed species |
| --- | --- | ---: |
| A | meadow | 14 |
| B | meadow | 17 |
| C | woodland edge | 21 |
| D | woodland edge | 19 |
| E | paved margin | 6 |
| F | paved margin | 8 |

## Means

- Meadow: $(14+17)/2 = 15.5$
- Woodland edge: $(21+19)/2 = 20$
- Paved margin: $(6+8)/2 = 7$

The two plots of a habitat differ by 2 or 3 species, while the smallest gap between two habitat means is 4.5. The ranking is consistent in this sample: *every* woodland edge plot beats every meadow plot, and every meadow plot beats both paved ones.

What I can write: "Observed richness per plot was highest at the woodland edge and lowest at the paved margin."

What I **cannot** write:

- "The meadow has 15.5 species." It is a mean of two counts, not a species list.
- "Paving reduced richness by 13 species." We compared places; we did not pave anything.
- "The meadow has 31 species." Adding the plots counts shared species twice.

About that last one: with 14 and 17 species, the meadow total lies between **17** (all of A's species are also in B) and **31** (nothing shared). The CSV has no species names, so I can't narrow it down.

## Why equal effort matters

All the plots have the same area *and* the same time, so the counts can be compared directly. If someone had searched the woodland edge for an hour, a higher number could simply mean more searching.

Dividing by minutes doesn't repair unequal effort. New species come quickly at first and then slowly, so richness is not proportional to time.

## Richness is not diversity

Exercise sheet, two invented communities with 4 species and 40 individuals each:

$$
H' = -\sum p_i \ln p_i
$$

| Community | Counts | $H'$ | Simpson $1-\sum p_i^2$ |
| --- | --- | ---: | ---: |
| 1 | 10, 10, 10, 10 | 1.39 | 0.75 |
| 2 | 34, 2, 2, 2 | 0.59 | 0.27 |

Same richness, different **evenness**. We can't calculate $H'$ for our own plots because nobody counted individuals.

## Next time

1. Write species names, not only totals
2. Record weather, time of day and who searched
3. Keep an "unsure" column instead of guessing
4. More plots per habitat; two is very few

- [x] Check the CSV against my clipboard
- [ ] Bar chart *with the individual plots as points*
- [ ] One paragraph on limitations
