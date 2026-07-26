# Vext

A daily flag-deduction game. Five puzzles a day; each shows four flags (six in
hard mode) where all but one share some property — a crescent, a landlocked
country, a coat of arms. Tap the odd one out.

Static files only. No backend, no build step, no runtime network access, no
accounts, no analytics. Deploy by dragging the folder onto Netlify.

Played at **https://berlinisntdead-a11y.github.io/vext/**

The name lives in one constant, `APP_NAME` in `js/round.js`, because it appears
in every share string. The deployed URL lives in `GAME_URL` in `js/share.js` —
change that and the deploy target together.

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
| `build-puzzles.mjs` | searches the valid-board space, writes `data/puzzles.json` |
| `verify-data.mjs` | asserts every invariant the generator relies on |

Run them in that order after any data change.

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

### Why there are no pan-colour properties

`pan_african`, `pan_arab` and `pan_slavic` were curated, measured, and cut.

The uniqueness rule vetoes a board when **any** property isolates the wrong
flag. That makes each property a tax on every other property, so one earns its
place only if a player would actually reason with it. These three were the
worst offenders in the battery — `pan_arab` alone killed 77% of candidate
`crescent` boards — while being the properties nobody reasons about
spontaneously.

With all three in, **zero** easy-tier properties had a workable pool at four
flags: `crescent` admitted 48 valid boards in total, `contains_animal` 6,
`sun` 7. Removing them roughly tripled the valid space and is the only reason
`crescent`, `contains_animal`, `contains_text` and `contains_circle` are
playable. `triband_horizontal` and `single_emblem_centered` moved to the hard
tier to keep it stocked.

### Target properties vs checked properties

Every property in the battery is **checked** on every board. A property is also
usable as a **target** only if its verified pool reaches `MIN_POOL` (60).

Below that line, and so checked but never the point of a puzzle: `canton`,
`oceania`, `south_america`, `sun`. They still veto ambiguous boards; they just
never ask the question.

That leaves 19 usable target properties at each board size — 5 easy, 10 medium,
4 hard.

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

## Why the puzzles are precomputed

A random board clears the uniqueness check 0.1–0.5% of the time, and the valid
boards are not spread evenly: for several properties the entire solution space
is a few dozen boards. Searching at runtime found valid boards fine, but every
search converges on the same corner of the space, so the same four flags came
round roughly every fourth day — 23% of puzzles repeated inside 60 days.

So the search runs once, offline, and `data/puzzles.json` holds 15,559 verified
boards. At runtime a puzzle is chosen by walking its property's pool with a
prime stride, which turns "no repeat within 60 days" from luck into arithmetic:
the stride is a bijection, so consecutive uses of a property cannot collide
until the pool is exhausted.

Two consequences worth knowing:

- **Properties rotate, they are not chosen at random.** Random choice used
  `contains_animal` twice in 500 days against `island`'s 246 — and, more
  importantly, made "which use of this property is this?" unknowable, leaving
  the pool indexable only by the global slot number. Rotating per tier means
  the ordinal divides cleanly into *which property* and *which use of it*.
- **Pools are globally deduplicated.** One set of flags can be a valid board
  for two different targets — {Antigua, Barbados, Bahamas, Argentina} works as
  both `island` and `north_america` — and serving it twice is a repeat whatever
  it was about. Scarce properties claim their boards first.

The runtime still re-runs the uniqueness check on whatever it pulls from the
pool, and skips to the next entry rather than serving something unsolvable.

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
