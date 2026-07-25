// The end-of-round reveal. This is where the game teaches, so it is the
// wordiest screen on purpose: every flag named, the shared trait stated plainly.

import { RESULT } from '../state.js';
import { hasProperty } from '../uniqueness.js';

/**
 * Plain English for each property: a verb, what follows it, and — where the
 * plural does not simply become the singular — an override. One entry serves
 * every form the reveal needs ("All three have a crescent", "Japan has a
 * crescent", "Japan does not have a crescent") instead of hand-written strings
 * that drift apart.
 *
 * Nothing here is shown before the reveal.
 */
const PHRASES = {
  crescent: ['have', 'a crescent'],
  star_single: ['have', 'exactly one star'],
  stars_multiple: ['have', 'more than one star'],
  sun: ['have', 'a sun'],
  cross: ['have', 'a cross'],
  canton: ['carry', 'a device in the top corner nearest the flagpole'],
  contains_animal: ['show', 'an animal'],
  coat_of_arms: ['carry', 'a coat of arms'],
  contains_text: ['have', 'writing on them', 'writing on it'],
  triband_horizontal: ['be', 'plain horizontal tribands', 'a plain horizontal triband'],
  triband_vertical: ['be', 'plain vertical tribands', 'a plain vertical triband'],
  two_colours: ['use', 'only two colours'],
  single_emblem_centered: ['have', 'a single emblem centred on a plain field'],
  diagonal_element: ['have', 'a diagonal stripe or cross'],
  contains_circle: ['have', 'a circle on them', 'a circle on it'],
  landlocked: ['be', 'landlocked'],
  island: ['be', 'islands with no land border', 'an island with no land border'],
  africa: ['be', 'in Africa'],
  asia: ['be', 'in Asia'],
  europe: ['be', 'in Europe'],
  north_america: ['be', 'in North America'],
  south_america: ['be', 'in South America'],
  oceania: ['be', 'in Oceania'],
};

const THIRD_PERSON = { be: 'is', have: 'has', carry: 'carries', show: 'shows', use: 'uses' };

function parts(property) {
  return PHRASES[property] ?? ['share', property.replace(/_/g, ' ')];
}

/** "have a crescent" / "are in Africa" — for "All three …". */
export function pluralPhrase(property) {
  const [verb, rest] = parts(property);
  return `${verb === 'be' ? 'are' : verb} ${rest}`;
}

/** "has a crescent" / "does not have a crescent" — for a single country. */
export function singularPhrase(property, negated = false) {
  const [verb, plural, singular] = parts(property);
  const rest = singular ?? plural;
  if (verb === 'be') return `${negated ? 'is not' : 'is'} ${rest}`;
  return `${negated ? `does not ${verb}` : (THIRD_PERSON[verb] ?? verb)} ${rest}`;
}

/**
 * How the odd one out is denied. "are in Africa" needs "is not", everything
 * else needs "does not" — getting this from the verb rather than hardcoding
 * "does not" is the difference between "Burundi is not" and "Burundi does not".
 */
function denial(property) {
  return parts(property)[0] === 'be' ? 'is not' : 'does not';
}

const VERDICT = {
  [RESULT.FIRST_TRY]: 'Got it first try',
  [RESULT.SECOND_TRY]: 'Got it on the second try',
  [RESULT.HINTED]: 'Solved with a hint',
  [RESULT.FAILED]: 'Missed',
};

const NUMBER_WORD = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];

/**
 * Render the review list.
 *
 * @param {HTMLElement} list
 * @param {Array} round               the five puzzles
 * @param {number[]} results
 * @param {object} world              for country names and the battery
 */
export function renderReview(list, round, results, world) {
  list.replaceChildren();

  round.forEach((puzzle, i) => {
    const nameOf = (id) => world.byId.get(id)?.name ?? id;
    const answerName = nameOf(puzzle.answer);
    const item = document.createElement('li');
    item.className = 'review-item';

    const heading = document.createElement('h3');
    heading.textContent = `${i + 1}. ${VERDICT[results[i]] ?? 'Missed'}`;
    item.append(heading);

    const explanation = document.createElement('p');
    const sharerCount = puzzle.board.length - 1;
    explanation.textContent =
      `All ${NUMBER_WORD[sharerCount] ?? sharerCount} of these ` +
      `${pluralPhrase(puzzle.property)} — ${answerName} ${denial(puzzle.property)}.`;
    item.append(explanation);

    const flags = document.createElement('ul');
    flags.className = 'review-flags';
    for (const id of puzzle.board) {
      const li = document.createElement('li');
      li.dataset.role = id === puzzle.answer ? 'answer' : 'sharer';

      const img = document.createElement('img');
      img.src = `flags/${id}.svg`;
      img.alt = nameOf(id); // Safe now: the puzzle is over.
      img.width = 300;
      img.height = 200;

      const label = document.createElement('span');
      label.textContent = nameOf(id);

      li.append(img, label);
      flags.append(li);
    }
    item.append(flags);

    // Lead with the intended property; mention a correlated one after it.
    const also = puzzle.supporting?.[0];
    if (also) {
      // It isolates the answer, but it may do so by being the only flag that
      // HAS the trait or the only one that LACKS it. Say which.
      const answerHasIt = hasProperty(world.battery, also, puzzle.answer);
      const line = document.createElement('p');
      line.className = 'also';
      line.textContent =
        `Also true: ${answerName} is the only one here that ` +
        `${singularPhrase(also, !answerHasIt)}.`;
      item.append(line);
    }

    list.append(item);
  });
}
