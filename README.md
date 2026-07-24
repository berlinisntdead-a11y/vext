# Oddflag

A daily flag-deduction game. Five puzzles a day; each shows four flags (six in
hard mode) where all but one share some property — a crescent, a landlocked
country, a coat of arms. Tap the odd one out.

Static files only. No backend, no build step, no runtime network access, no
accounts, no analytics. Deploy by dragging the folder onto Netlify.

> `Oddflag` is a placeholder. The name appears in every share string; it lives
> in one constant so it is a one-line change.

## Running

```bash
npm test
```

That is the only npm script. There is nothing to install and nothing to build —
open `index.html` over any static server.

The scripts in `scripts/` run once on a developer machine and their output is
committed:

| script | what it does |
| --- | --- |
| `build-data.mjs` | writes `data/countries.json` from the curated roster |
| `fetch-flags.mjs` | downloads SVGs from flagcdn.com into `flags/` (idempotent) |
| `build-properties.mjs` | assembles `data/properties.json` from the reference lists |
| `verify-data.mjs` | asserts every invariant the generator relies on |

## The roster

194 entries: the UN member list plus Vatican City and Palestine, minus Israel.

This mirrors the sibling `flagle` project so the two games ask about the same
countries — it is a deliberate choice, not the plain UN-member rule. Also
excluded: **Taiwan**, **Kosovo**, **Western Sahara**.

Changing the roster means editing the list in `scripts/build-data.mjs`, running
`build-data` → `fetch-flags` → `build-properties` → `verify-data`, and adding or
removing the country from the reference lists in `build-properties.mjs`.

## The property battery

`data/properties.json` is the artifact the whole game runs on. A wrong tag does
not cause a cosmetic glitch; it creates an unsolvable puzzle.

Nothing is auto-detected from the SVGs. Every tag comes from a hand-curated
reference list in `scripts/build-properties.mjs`.

### The tri-state

Each property has a YES list and an UNSURE list:

- **YES** — unambiguously true. The flag may be used as a *sharer*.
- **UNSURE** — genuinely borderline. The flag is used in *neither* role.
- **neither** — unambiguously false. The flag may be used as the *odd one out*.

UNSURE exists because a false negative is not free. The generator draws the odd
flag from the countries that lack the property, so an untagged flag that really
does have a crescent becomes an unsolvable puzzle. When in doubt, a country goes
in UNSURE — removed from both pools rather than silently served as a wrong
answer.

### Properties cut from the spec's vocabulary

Each fell below the six-member floor, which would leave hard mode serving the
same board every time:

- `nordic_cross` — only 5 UN members have one (DK, SE, NO, FI, IS). Replaced by
  `cross`, a prominent cross of any arrangement.
- `union_flag_canton` — only 4 (AU, NZ, FJ, TV).
- `bicolour` (two bands) — only 4 (ID, MC, PL, UA). Replaced by `two_colours`,
  which counts distinct colours rather than bands.

## The uniqueness checker

`js/uniqueness.js` is the core. A puzzle is ambiguous when the player can point
at a flag other than the intended answer and defend it.

Evaluate every property against the board. If a property's split isolates
exactly one flag (`k === 1` or `k === n - 1`), that flag must be the answer;
otherwise reject the board. Splits that isolate nobody are ignored. The rule is
stated in terms of `n`, so the same function serves the 4-flag and 6-flag
boards.

The answer being isolated by several correlated properties is fine — that only
makes the puzzle easier. The failure is any property fingering a *different*
single flag.

## Layout

```
index.html
css/style.css
js/    main round generate uniqueness rng state share  +  ui/
data/  countries.json properties.json
flags/ 194 SVGs
scripts/ one-time data prep
test/  node:test
```

`uniqueness.js`, `generate.js`, `rng.js` and the streak core in `state.js` are
pure: no DOM, no `localStorage`, no implicit `Date.now()`. They take arguments
and return values, because that is where every bug lives.
