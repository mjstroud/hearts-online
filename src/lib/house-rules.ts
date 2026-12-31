/**
 * A game's house rules in plain words, for its waiting room and its scoreboard (every game but Hearts, whose
 * lines have pieces of their own). Shared by the server's pages and the browser.
 */
import { moveTimerLabel } from './engine/rules';
import { tilesEach } from './engine/dominoes/line';
import type { DominoRules } from './engine/dominoes/types';
import type { EuchreRules } from './engine/euchre/types';
import { KINDS, type OtherKind } from './kinds';

/** The game types a host can pick for Dominoes, by what the open ends pay. */
export const DOMINO_TYPES: Readonly<Record<DominoRules['scoring'], { name: string; pays: string }>> = {
  both: { name: 'Threes and Fives', pays: 'Ends that add up to a multiple of three or five score that many points, and double for 15, 30, 45 and so on.' },
  fives: { name: 'All Fives', pays: 'Ends that add up to a multiple of five score that many points.' },
  threes: { name: 'All Threes', pays: 'Ends that add up to a multiple of three score that many points.' },
  none: { name: 'Straight Dominoes', pays: 'Nothing scores until the hand ends.' },
};

export const SPINNER_WORDS: Readonly<Record<DominoRules['spinner'], string>> = {
  first: 'The first double can be played on from all four sides, and any double after it only from its two pip ends.',
  every: 'Every double can be played on from all four sides.',
  none: 'Doubles don’t open up. The line only ever has two ends.',
};

/** How a double's own two ends score, after the words above. */
const TIPS_COUNT: Readonly<Record<DominoRules['spinner'], string>> = {
  first: ' Each pip end of a double counts until somebody plays on it.',
  every: ' Each pip end of a double counts until somebody plays on it.',
  none: '',
};

const inPairs = (r: DominoRules, players: number): boolean => r.teams && players === 4;

function dominoLines(r: DominoRules, players: number): string[] {
  const pairs = inPairs(r, players);
  const each = tilesEach(r, players);
  return [
    `${DOMINO_TYPES[r.scoring].name}. ${DOMINO_TYPES[r.scoring].pays}`,
    // With nothing scored from the ends, or no ends to play on, there's nothing to count.
    `${SPINNER_WORDS[r.spinner]}${r.scoring === 'none' ? '' : TIPS_COUNT[r.spinner]}`,
    `Double-six tiles, ${each} each with ${players} players.`,
    !r.draw
      ? `Can’t go? You pass.${each * players < 28 ? ' The tiles nobody was dealt stay face down.' : ''}`
      : each * players >= 28
        ? 'Can’t go? You pass, as every tile is dealt.'
        : 'Can’t go? You draw until you can play, or pass once there’s nothing left to draw.',
    !r.leftovers
      ? 'Going out ends the hand but scores nothing itself.'
      : pairs
        ? 'Go out and your pair scores all the pips the other pair has left. If nobody can go, the pair with the fewest pips scores the other pair’s.'
        : 'Go out and you score all the pips left in everyone else’s hands. If nobody can go, whoever has the fewest pips scores everyone else’s.',
    ...(pairs
      ? ['Two pairs. Partners sit opposite and share a score.']
      : r.teams
        ? ['Partners if four of you play. With any other number, everyone plays for themselves.']
        : []),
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

export function houseRules(kind: OtherKind, rules: DominoRules | EuchreRules, settings: { scoreLimit: number | null; moveTimer: number | null }, seated: number): string[] {
  // Before enough have sat down, as it would be with the fewest who can play.
  const players = Math.min(Math.max(seated, KINDS[kind].min), KINDS[kind].max);
  const own = kind === 'dominoes' ? dominoLines(rules as DominoRules, players) : euchreLines(rules as EuchreRules);
  const pairs = kind === 'euchre' || inPairs(rules as DominoRules, players);
  // The open ends score as the tiles go down, so a game can be won in the middle of a hand.
  const atOnce = kind === 'dominoes' && (rules as DominoRules).scoring !== 'none';
  return [
    ...own,
    settings.scoreLimit ? `First ${pairs ? 'pair' : 'player'} to ${settings.scoreLimit} wins${atOnce ? ', and the game ends the moment they get there' : ''}.` : 'No score limit. The host ends the game after a finished hand.',
    settings.moveTimer ? `${moveTimerLabel(settings.moveTimer)} per move. Run out of time and a cat sits in for you until you’re back.` : 'No move timer. The table waits for everyone.',
  ];
}
