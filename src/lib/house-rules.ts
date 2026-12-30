/**
 * A game's house rules in plain words, for its waiting room and its scoreboard (every game but Hearts, whose
 * lines have pieces of their own). Shared by the server's pages and the browser.
 */
import { moveTimerLabel } from './engine/rules';
import { tilesEach } from './engine/dominoes/line';
import type { DominoRules } from './engine/dominoes/types';
import type { EuchreRules } from './engine/euchre/types';
import type { OtherKind } from './kinds';

/** The game types a host can pick for Dominoes, by what the open ends pay. */
export const DOMINO_TYPES: Readonly<Record<DominoRules['scoring'], { name: string; pays: string }>> = {
  both: { name: 'Threes and Fives', pays: 'Ends that add up to a multiple of three or five score that many points, and double for 15, 30, 45 and so on.' },
  fives: { name: 'All Fives', pays: 'Ends that add up to a multiple of five score that many points.' },
  threes: { name: 'All Threes', pays: 'Ends that add up to a multiple of three score that many points.' },
  none: { name: 'Straight Dominoes', pays: 'Nothing scores until the hand ends.' },
};

export const SPINNER_WORDS: Readonly<Record<DominoRules['spinner'], string>> = {
  first: 'The first double is the spinner: it can be played on from all four sides.',
  every: 'Every double can be played on from all four sides.',
  none: 'No spinner. The line only ever has two ends.',
};

const inPairs = (r: DominoRules, players: number): boolean => r.teams && players === 4;

function dominoLines(r: DominoRules, players: number): string[] {
  const pairs = inPairs(r, players);
  return [
    `${DOMINO_TYPES[r.scoring].name}. ${DOMINO_TYPES[r.scoring].pays}`,
    SPINNER_WORDS[r.spinner],
    `Double-six tiles, ${tilesEach(r, players)} each with ${players} players.`,
    r.draw ? 'Can’t go? You draw until you can play.' : 'Can’t go? You pass.',
    !r.leftovers
      ? 'Going out ends the hand but scores nothing itself.'
      : pairs
        ? 'Go out and your pair scores the other pair’s pips, less any your partner still holds. If nobody can go, the pair with the fewest scores the difference.'
        : 'Go out and you score the pips left in everyone else’s hands. If nobody can go, the lowest hand scores the difference.',
    ...(pairs ? ['Two pairs. Partners sit opposite and share a score.'] : []),
  ];
}

function euchreLines(r: EuchreRules): string[] {
  return [
    'Two pairs, five cards each from a 24-card deck (9 to ace). Partners sit opposite.',
    'Trumps run jack, the other jack of that colour, then ace down to nine.',
    'Call trump and take three or four tricks for 1 point, or all five for 2. Take all five alone for 4.',
    'Call it and fall short, and you’re euchred: 2 points to the other side.',
    r.stickDealer ? 'Stick the dealer: if everyone passes twice, the dealer has to name trump.' : 'If everyone passes twice, the hand is thrown in and the next dealer deals.',
  ];
}

export function houseRules(kind: OtherKind, rules: DominoRules | EuchreRules, settings: { scoreLimit: number | null; moveTimer: number | null }, players: number): string[] {
  const own = kind === 'dominoes' ? dominoLines(rules as DominoRules, players) : euchreLines(rules as EuchreRules);
  const pairs = kind === 'euchre' || inPairs(rules as DominoRules, players);
  return [
    ...own,
    settings.scoreLimit ? `First ${pairs ? 'pair' : 'player'} to ${settings.scoreLimit} wins, once the hand is finished.` : 'No score limit. The host ends the game after a finished hand.',
    settings.moveTimer ? `${moveTimerLabel(settings.moveTimer)} per move. Run out of time and a cat sits in for you until you’re back.` : 'No move timer. The table waits for everyone.',
  ];
}
