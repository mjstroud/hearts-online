import { describe, expect, it } from 'vitest';
import { type Extension, type SheetRow, keptPlayingLabel, sheetRows } from './scoresheet';

const kept = (afterHand: number, from: number | null, to: number | null): Extension => ({ afterHand, from, to, at: afterHand * 1000 });
const hands = (...numbers: number[]) => numbers.map((number) => ({ number }));
/** The rows as "#5" for a hand and "after 3" for a Keep playing. */
const show = (rows: SheetRow<{ number: number }>[]) =>
  rows.map((r) => ('hand' in r ? `#${r.hand.number}` : `after ${r.kept.afterHand}`));

describe('Keep playing on the score sheet', () => {
  it('says how the limit changed', () => {
    expect(keptPlayingLabel({ from: 100, to: 150 })).toBe('Kept playing · limit 100 → 150');
    expect(keptPlayingLabel({ from: 100, to: null })).toBe('Kept playing · limit 100 → no limit');
    expect(keptPlayingLabel({ from: null, to: 200 })).toBe('Kept playing · no limit → limit 200');
    // "End now" before the limit was reached keeps it.
    expect(keptPlayingLabel({ from: 500, to: 500 })).toBe('Kept playing · limit 500');
    expect(keptPlayingLabel({ from: null, to: null })).toBe('Kept playing · no limit');
  });

  it('sits between the hand it came after and the next, newest first', () => {
    expect(show(sheetRows(hands(5, 4, 3, 2, 1), [kept(3, 100, 150)]))).toEqual(['#5', '#4', 'after 3', '#3', '#2', '#1']);
    // Just kept playing, with no hand since: at the top.
    expect(show(sheetRows(hands(3, 2, 1), [kept(1, 100, 150), kept(3, 150, null)]))).toEqual(['after 3', '#3', '#2', 'after 1', '#1']);
  });

  it('keeps two after the same hand in the order they happened, newest first', () => {
    const rows = sheetRows(hands(2, 1), [kept(2, 100, 150), kept(2, 150, 200)]);
    expect(rows.map((r) => ('kept' in r ? r.kept.to : r.hand.number))).toEqual([200, 150, 2, 1]);
  });

  it('puts one from before any hand at the bottom, and needs no hands at all', () => {
    expect(show(sheetRows(hands(2, 1), [kept(0, null, 100)]))).toEqual(['#2', '#1', 'after 0']);
    expect(show(sheetRows(hands(2, 1), []))).toEqual(['#2', '#1']);
    expect(show(sheetRows([], [kept(0, null, 100)]))).toEqual(['after 0']);
  });
});
