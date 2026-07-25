// One-time: assembles data/properties.json from the hand-curated reference
// lists below.
//   node scripts/build-properties.mjs
//
// NOTHING here is auto-detected from the SVGs. A crescent detector that is 95%
// accurate poisons one puzzle in twenty, which is worse than no detector.
//
// THE TRI-STATE. Each property has a YES list and an UNSURE list.
//   YES     — the property is unambiguously true. Eligible as a "sharer".
//   UNSURE  — genuinely borderline (the device is tiny, the claim is
//             disputable, the colours coincide without the heritage).
//             Eligible for NEITHER role.
//   neither — unambiguously false. Eligible as the "odd one out".
//
// UNSURE exists because a false negative is NOT cheap. The generator picks the
// odd flag from the countries that lack the property, so an untagged flag that
// actually *does* have a crescent becomes an unsolvable puzzle. When in doubt,
// put it in UNSURE — that removes it from both pools instead of silently
// making it a wrong answer.

import { readFile, writeFile } from 'node:fs/promises';

const countries = JSON.parse(
  await readFile(new URL('../data/countries.json', import.meta.url), 'utf8'),
);
const ids = new Set(countries.map((c) => c.id));

// --- Visual properties -----------------------------------------------------

const VISUAL = {
  // A crescent moon device.
  crescent: {
    tier: 'easy',
    yes: ['az', 'dz', 'km', 'ly', 'mr', 'mv', 'my', 'pk', 'sg', 'tm', 'tn', 'tr', 'uz'],
    // np: stylised moon-with-rays in the upper pennant; bn/mn: crescent buried
    // inside a busy emblem.
    unsure: ['np', 'bn', 'mn'],
  },

  // Exactly one star.
  star_single: {
    tier: 'medium',
    yes: [
      'az', 'bf', 'cf', 'cl', 'cm', 'cu', 'cd', 'dj', 'et', 'gh', 'gw', 'jo',
      'kp', 'lr', 'ly', 'mh', 'mr', 'ma', 'mz', 'mm', 'my', 'nr', 'pk', 'sn',
      'so', 'ss', 'sr', 'tg', 'tl', 'tn', 'tr', 'vn', 'zw',
    ],
    // Star(s) only inside an emblem, or a sun that reads as a star.
    unsure: ['ao', 'gq', 'cr', 'py', 'si', 'na'],
  },

  // Two or more stars.
  stars_multiple: {
    tier: 'medium',
    yes: [
      'au', 'ba', 'bi', 'br', 'cv', 'cn', 'dm', 'fm', 'gd', 'hn', 'km', 'kn',
      'nz', 'pa', 'pg', 'ph', 'st', 'sb', 'sg', 'sy', 'tj', 'tm', 'tv', 'us',
      'uz', 've', 'ws',
    ],
    unsure: ['si', 'gq', 'cr', 'py', 'ec'],
  },

  // A sun, drawn with rays or a face.
  sun: {
    tier: 'easy',
    yes: ['ag', 'ar', 'kg', 'ki', 'kz', 'mk', 'mw', 'na', 'np', 'ph', 'rw', 'uy'],
    // jp/bd/ne/pw: a plain disc, no rays — symbolically a sun, visually not.
    unsure: ['jp', 'bd', 'ne', 'pw', 'mn', 'ec'],
  },

  // A prominent cross as the flag's main device. (`nordic_cross` was cut — only
  // five UN members have one, below the six-member floor. See README.)
  cross: {
    tier: 'easy',
    yes: ['ch', 'dk', 'do', 'fi', 'ge', 'gr', 'is', 'no', 'se', 'to', 'gb'],
    // au/nz/fj/tv: Union Jack crosses, unreadable at thumbnail size.
    // mt: the George Cross is a medal. va: a cross atop the tiara.
    unsure: ['au', 'nz', 'fj', 'tv', 'mt', 'va'],
  },

  // A device confined to the upper-hoist corner.
  canton: {
    tier: 'medium',
    yes: ['au', 'cf', 'cl', 'cn', 'gr', 'lr', 'my', 'nz', 'fj', 'tg', 'to', 'tv', 'us', 'ws'],
    // pa: a quarter rather than a canton. cu: a hoist triangle.
    // om: the khanjar sits in the corner but bleeds past it.
    unsure: ['pa', 'cu', 'om'],
  },

  // A recognisable creature.
  contains_animal: {
    tier: 'easy',
    yes: [
      'al', 'bt', 'dm', 'ec', 'eg', 'gt', 'ki', 'kz', 'lk', 'md', 'me', 'mx',
      'pg', 'rs', 'ug', 'zm', 'zw',
    ],
    // Animals present but sub-thumbnail, inside a shield, or stylised past
    // recognition (vu's boar tusk, mn's soyombo fish).
    unsure: ['ad', 'bo', 'es', 'fj', 'hr', 'mn', 'vu'],
  },

  // A heraldic shield or comparably busy emblem.
  coat_of_arms: {
    tier: 'medium',
    yes: [
      'ad', 'af', 'ao', 'bo', 'bz', 'cr', 'hr', 'do', 'ec', 'sv', 'gq', 'fj',
      'gt', 'ht', 'va', 'ke', 'ki', 'me', 'mx', 'md', 'ni', 'pt', 'py', 'sm',
      'rs', 'sk', 'si', 'es', 'sz',
    ],
    unsure: ['al', 'br', 'eg', 'er', 'ir', 'lk', 'ls', 'mn', 'mt', 'om', 'tj'],
  },

  // Legible writing in any script.
  contains_text: {
    tier: 'easy',
    yes: ['af', 'br', 'bn', 'do', 'gt', 'ht', 'iq', 'ir', 'ni', 'py', 'sa', 'sm', 'sv'],
    // Motto scrolls too small to read at tile size.
    unsure: ['ad', 'bo', 'cr', 'es', 'fj', 'gq', 'ec'],
  },

  // Three horizontal bands, nothing else on them. Hard rather than medium:
  // with the colour heritages gone the hard tier needs stripe orientation to
  // carry it, and telling a horizontal triband from a vertical one at a glance
  // is exactly the "subtle" the spec asks the hard tier for.
  triband_horizontal: {
    tier: 'hard',
    yes: ['am', 'bg', 'co', 'de', 'ee', 'ga', 'hu', 'lt', 'lu', 'nl', 'ru', 'sl', 'ye'],
    // at/lv: three bands but only two colours. gm: thin fimbriations make five.
    unsure: ['at', 'lv', 'gm'],
  },

  // Three vertical bands, nothing else on them.
  triband_vertical: {
    tier: 'hard',
    yes: ['be', 'ci', 'fr', 'gn', 'ie', 'it', 'ml', 'ng', 'pe', 'ro', 'td'],
    unsure: ['mx', 'gt'],
  },

  // Exactly two distinct colours anywhere on the flag.
  // (`bicolour` — two bands — was cut at four members. See README.)
  two_colours: {
    tier: 'hard',
    yes: [
      'al', 'at', 'bd', 'bh', 'ca', 'ch', 'cn', 'dk', 'fi', 'fm', 'ge', 'gr',
      'hn', 'id', 'jp', 'kg', 'kz', 'lv', 'mc', 'mk', 'ma', 'ng', 'pe', 'pk',
      'pl', 'pw', 'qa', 'sa', 'se', 'sg', 'so', 'tn', 'to', 'tr', 'ua', 'vn',
    ],
    // Shades that could be argued as a third colour.
    unsure: ['cy', 'mn', 'nr'],
  },

  // One device, centred, on an otherwise plain field.
  single_emblem_centered: {
    tier: 'hard',
    yes: ['al', 'bd', 'ca', 'cy', 'in', 'jp', 'kg', 'kh', 'lb', 'ma', 'me', 'so', 'tn', 'vn'],
    unsure: ['pw', 'kz', 'mr', 'ao', 'tr', 'bt', 'lk'],
  },

  // A diagonal band, saltire or division.
  diagonal_element: {
    tier: 'medium',
    yes: [
      'ba', 'bi', 'bn', 'bt', 'cd', 'cg', 'gb', 'jm', 'kn', 'mk', 'na', 'sb',
      'sc', 'tt', 'tz',
    ],
    // Hoist triangles read as diagonal to some players and not to others.
    unsure: ['au', 'nz', 'fj', 'tv', 'gy', 'mz', 'gd', 'ps', 'jo', 'sd'],
  },

  // A full circle or disc.
  contains_circle: {
    tier: 'easy',
    yes: [
      'ar', 'bd', 'br', 'et', 'in', 'jp', 'kg', 'kp', 'kr', 'la', 'mk', 'mw',
      'na', 'ne', 'pw', 'rw', 'tn',
    ],
    unsure: ['kz', 'ph', 'uy', 'pt', 'ag', 'sc', 'mn'],
  },
};

// --- Factual properties ----------------------------------------------------

// The 44 landlocked UN members plus Vatican City. Azerbaijan, Kazakhstan and
// Turkmenistan count: the Caspian has no ocean outlet.
const LANDLOCKED = [
  'af', 'ad', 'am', 'at', 'az', 'by', 'bt', 'bo', 'bw', 'bf', 'bi', 'cf', 'td',
  'cz', 'sz', 'et', 'hu', 'kz', 'kg', 'la', 'ls', 'li', 'lu', 'mw', 'ml', 'md',
  'mn', 'np', 'ne', 'mk', 'py', 'rw', 'sm', 'rs', 'sk', 'ss', 'ch', 'tj', 'tm',
  'ug', 'uz', 'va', 'zm', 'zw',
];

// Island states with no land border at all. Ireland, Haiti, the Dominican
// Republic, the UK, Indonesia, Brunei and Timor-Leste all share a land border,
// so they are excluded rather than argued about.
const ISLAND = [
  'ag', 'au', 'bs', 'bh', 'bb', 'cv', 'km', 'cu', 'cy', 'dm', 'fj', 'gd', 'is',
  'jm', 'jp', 'ki', 'mg', 'mv', 'mh', 'mt', 'mu', 'fm', 'nr', 'nz', 'pw', 'ph',
  'ws', 'st', 'sc', 'sg', 'sb', 'lk', 'kn', 'lc', 'vc', 'to', 'tt', 'tv', 'vu',
];
const ISLAND_UNSURE = ['ie', 'gb', 'id', 'ht', 'do', 'bn', 'tl'];

// The pan-colour heritages (pan_african, pan_arab, pan_slavic) were curated and
// then cut. The spec marked them optional and warned they were "a frequent
// source of disputable puzzles"; measurement showed they were worse than that.
//
// Because the uniqueness rule vetoes a board when ANY property isolates the
// wrong flag, a property earns its place only if players would actually reason
// with it. These three vetoed more boards than anything else in the battery —
// pan_arab alone killed 77% of candidate `crescent` boards — while being the
// properties nobody spontaneously reasons about. Removing all three roughly
// tripled the number of valid boards and is what made `crescent`,
// `contains_animal`, `contains_text` and `contains_circle` usable at all.
// See README, "Why there are no pan-colour properties".

const REGION_TAG = {
  Africa: 'africa',
  Asia: 'asia',
  Europe: 'europe',
  'North America': 'north_america',
  'South America': 'south_america',
  Oceania: 'oceania',
};

// --- Look-alike guard ------------------------------------------------------

// Pairs/groups a player cannot reliably tell apart in a 160px tile. The
// generator rejects any board holding two members of the same group.
const NEAR_IDENTICAL = [
  ['mc', 'id'],
  ['ro', 'td'],
  ['ie', 'ci'],
  ['ml', 'gn'],
  ['nl', 'lu'],
  ['au', 'nz'],
  ['sk', 'si'],
  ['no', 'is'],
  ['ps', 'jo'], // identical but for Jordan's white star
];

// Layout families. Three or more from one family on the same board is an
// unfair "spot the colour order" puzzle rather than a deduction.
//
// Each family names the property it is essentially a restatement of. When that
// property is the puzzle's target the guard stands down: a `triband_vertical`
// puzzle is *supposed* to show three vertical tribands, and refusing them makes
// the property ungeneratable.
const FAMILIES = {
  hband3: {
    property: 'triband_horizontal',
    members: ['am', 'bg', 'co', 'de', 'ee', 'ga', 'hu', 'lt', 'lu', 'nl', 'ru', 'sl', 'ye', 'at', 'lv', 'gm', 'ir', 'iq', 'sy', 'eg', 'in', 'ne'],
  },
  vband3: {
    property: 'triband_vertical',
    members: ['be', 'ci', 'fr', 'gn', 'ie', 'it', 'ml', 'ng', 'ro', 'td', 'pe', 'mx', 'gt', 'ad', 'sn', 'cm'],
  },
  nordic: {
    property: 'cross',
    members: ['dk', 'fi', 'is', 'no', 'se'],
  },
  unionjack: {
    property: 'canton',
    members: ['au', 'nz', 'fj', 'tv'],
  },
  // No property restates this one now that pan_arab is gone, so the guard never
  // stands down for it: three Arab-Revolt bands on one board are unreadable
  // whatever the puzzle is about.
  arabband: {
    property: null,
    members: ['ae', 'eg', 'iq', 'jo', 'kw', 'sd', 'sy', 'ye', 'ps'],
  },
};

// --- Assemble --------------------------------------------------------------

const meta = {};
const tags = {};
const unsure = {};

for (const c of countries) {
  tags[c.id] = { visual: [], factual: [] };
}

function addUnsure(id, prop) {
  if (!ids.has(id)) throw new Error(`unsure list references unknown id "${id}" for ${prop}`);
  (unsure[id] ??= []).push(prop);
}

function apply(prop, kind, tier, yes, maybe = []) {
  meta[prop] = { kind, tier };
  for (const id of yes) {
    if (!ids.has(id)) throw new Error(`${prop}: unknown id "${id}"`);
    if (tags[id][kind].includes(prop)) throw new Error(`${prop}: duplicate id "${id}"`);
    tags[id][kind].push(prop);
  }
  for (const id of maybe) {
    if (yes.includes(id)) throw new Error(`${prop}: "${id}" is in both yes and unsure`);
    addUnsure(id, prop);
  }
}

for (const [prop, def] of Object.entries(VISUAL)) {
  apply(prop, 'visual', def.tier, def.yes, def.unsure);
}
apply('landlocked', 'factual', 'medium', LANDLOCKED);
apply('island', 'factual', 'medium', ISLAND, ISLAND_UNSURE);
for (const tag of Object.values(REGION_TAG)) {
  apply(
    tag,
    'factual',
    'medium',
    countries.filter((c) => REGION_TAG[c.region] === tag).map((c) => c.id),
  );
}

for (const id of Object.keys(tags)) {
  tags[id].visual.sort();
  tags[id].factual.sort();
}

const families = {};
const familyProperty = {};
for (const [family, def] of Object.entries(FAMILIES)) {
  if (def.property !== null && !meta[def.property]) {
    throw new Error(`family ${family}: unknown property ${def.property}`);
  }
  if (def.property !== null) familyProperty[family] = def.property;
  for (const id of def.members) {
    if (!ids.has(id)) continue; // excluded roster entries are tolerated here
    families[id] = family;
  }
}

const out = {
  meta,
  countries: tags,
  unsure,
  similar: {
    nearIdentical: NEAR_IDENTICAL.filter((g) => g.every((id) => ids.has(id))),
    families,
    familyProperty,
  },
};

await writeFile(
  new URL('../data/properties.json', import.meta.url),
  `${JSON.stringify(out, null, 2)}\n`,
  'utf8',
);

const counts = Object.keys(meta)
  .map((p) => {
    const n = countries.filter((c) => tags[c.id].visual.includes(p) || tags[c.id].factual.includes(p)).length;
    const u = countries.filter((c) => (unsure[c.id] ?? []).includes(p)).length;
    return { prop: p, tier: meta[p].tier, members: n, unsure: u, pool: countries.length - n - u };
  })
  .sort((a, b) => a.members - b.members);
console.table(counts);
console.log(`properties.json: ${Object.keys(meta).length} properties over ${countries.length} countries`);
