import { describe, expect, it } from 'vitest';
import { kindName, resultWords, sortGames } from './games-list';
import type { GameListItem } from './types';

const item = (id: string, some: Partial<GameListItem> = {}): GameListItem => ({
  id,
  name: id,
  status: 'active',
  mode: 'normal',
  isOwner: true,
  joinCode: 'ABCDEF',
  handsPlayed: 3,
  players: ['Ann', 'Bob', 'Cal', 'Dee'].map((name, seat) => ({ name, isBot: false, score: 10 * (seat + 1), isMe: seat === 1, avatar: null })),
  yourTurn: false,
  waitingOn: [],
  updatedAt: 0,
  ...some,
});
const ids = (games: GameListItem[]) => games.map((g) => g.id);

describe('the Your games page', () => {
  it('puts what needs you first, then a section a game, then finished and playtests, and each game in one place', () => {
    const games = [
      item('euchre room', { kind: 'euchre', status: 'lobby' }),
      item('sandbox', { mode: 'playtest', yourTurn: true }),
      item('hearts room', { status: 'lobby' }),
      item('dominoes', { kind: 'dominoes' }),
      item('done', { status: 'finished', kind: 'dominoes' }),
      item('my dominoes', { kind: 'dominoes', yourTurn: true }),
      item('season'),
      item('my hearts', { yourTurn: true }),
      item('from the future', { kind: null }),
      item('second season'),
    ];
    const list = sortGames(games);
    expect(ids(list.turn)).toEqual(['my dominoes', 'my hearts']);
    // Hearts first, whatever moved last. In a section, tables being played come before waiting rooms.
    expect(list.kinds.map((k) => [k.title, ids(k.items)])).toEqual([
      ['Hearts', ['season', 'second season', 'hearts room']],
      ['Dominoes', ['dominoes']],
      ['Euchre', ['euchre room']],
      ['Other games', ['from the future']],
    ]);
    expect(ids(list.finished)).toEqual(['done']);
    expect(ids(list.playtests)).toEqual(['sandbox']);
    const shown = [...list.turn, ...list.kinds.flatMap((k) => k.items), ...list.finished, ...list.playtests];
    expect(ids(shown).sort()).toEqual(ids(games).sort());
  });

  it('leaves out a game with nothing going on', () => {
    expect(sortGames([item('season')]).kinds.map((k) => k.title)).toEqual(['Hearts']);
    expect(sortGames([]).kinds).toEqual([]);
  });

  it('names every game', () => {
    expect([item('a'), item('b', { kind: 'euchre' }), item('c', { kind: null })].map(kindName)).toEqual(['Hearts', 'Euchre', 'Another game']);
  });

  it('says who won: the lowest at Hearts, the highest elsewhere, with you first', () => {
    const scored = (scores: number[], some: Partial<GameListItem> = {}) => {
      const game = item('x', { status: 'finished', ...some });
      return resultWords({ ...game, players: game.players.map((p, i) => ({ ...p, score: scores[i] })) });
    };
    expect(scored([10, 20, 30, 40])).toBe('Ann won');
    expect(scored([50, 20, 30, 40])).toBe('You won');
    expect(scored([10, 20, 30, 40], { kind: 'dominoes' })).toBe('Dee won');
    expect(scored([10, 4, 10, 4], { kind: 'euchre', teams: [[0, 2], [1, 3]] })).toBe('Ann and Cal won');
    expect(scored([10, 10, 10, 40])).toBe('You, Ann and Cal won');
    expect(scored([0, 0, 0, 0], { handsPlayed: 0 })).toBe('No hands finished');
    // Dominoes can be won in the middle of the first hand.
    expect(scored([0, 100, 0, 0], { handsPlayed: 0, kind: 'dominoes' })).toBe('You won');
  });
});
