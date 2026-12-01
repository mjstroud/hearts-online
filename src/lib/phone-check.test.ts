import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { OVERLAYS, catTaunts, coverName, coveredBy, seeingOverlays } from './phone-check';

// Just enough of the DOM for the checks: elements with classes, attributes, opacity and a parent, and
// selectors that are classes, attributes, tags, :not() and lists of those.
class El {
  parentElement: El | null = null;
  kids: El[] = [];
  constructor(
    readonly tagName: string,
    readonly classes: string[] = [],
    readonly attrs: Record<string, string> = {},
    readonly opacity = 1,
    readonly textContent = '',
  ) {}

  get classList() {
    return this.classes;
  }

  add(...kids: El[]): this {
    for (const k of kids) {
      k.parentElement = this;
      this.kids.push(k);
    }
    return this;
  }

  contains(other: El | null): boolean {
    for (let e = other; e; e = e.parentElement) if (e === this) return true;
    return false;
  }

  matches(selector: string): boolean {
    const one = (s: string): boolean => {
      const not = /^(.+):not\((.+)\)$/.exec(s);
      if (not) return one(not[1]) && !one(not[2]);
      if (s.startsWith('.')) return this.classes.includes(s.slice(1));
      const attr = /^\[([\w-]+)\]$/.exec(s);
      return attr ? attr[1] in this.attrs : this.tagName === s;
    };
    return selector.split(',').some((s) => one(s.trim()));
  }

  closest(selector: string): El | null {
    for (let e: El | null = this; e; e = e.parentElement) if (e.matches(selector)) return e;
    return null;
  }

  querySelector(selector: string): El | null {
    for (const k of this.kids) {
      if (k.matches(selector)) return k;
      const deeper = k.querySelector(selector);
      if (deeper) return deeper;
    }
    return null;
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
}

/** A document whose every point has `stack` on it, topmost first, and a window that reads each El's opacity. */
function page(stack: El[]) {
  const styles: { textContent: string; removed: boolean }[] = [];
  const doc = {
    elementsFromPoint: () => stack,
    createElement: () => {
      const style = { textContent: '', removed: false, remove: () => (style.removed = true) };
      return style;
    },
    head: { append: (s: (typeof styles)[number]) => styles.push(s) },
  };
  const win = { getComputedStyle: (el: El) => ({ opacity: String(el.opacity) }) };
  return { doc: doc as unknown as Document, win: win as unknown as Window, styles };
}

// A card in your hand, with its rank corner: what the check looks at.
function handCard() {
  const rank = new El('span');
  const card = new El('div', ['pc']).add(new El('div', ['index']).add(rank));
  new El('div', ['hand']).add(card);
  return { card, rank };
}

describe('what covers a rank corner', () => {
  it('is a bubble or a throw drawn on top, named by its overlay mark', () => {
    const { card, rank } = handCard();
    const glyph = new El('span', ['art']);
    const throwEl = new El('span', ['t'], { 'data-overlay': 'throw' }).add(new El('span', ['up']).add(new El('span', ['g']).add(glyph)));
    const { doc, win } = page([glyph, rank, card]);
    const top = coveredBy(doc, win, card as unknown as Element, 0, 0);
    expect(top).toBe(glyph);
    expect(coverName(top as unknown as Element)).toBe('the “throw” overlay');
    expect(throwEl.contains(glyph)).toBe(true);
  });

  it('looks past an overlay that has faded right out (a throw sliding off), to whatever is under it', () => {
    const { card, rank } = handCard();
    const glyph = new El('span', ['art']);
    new El('span', ['t'], { 'data-overlay': 'throw' }, 0).add(glyph);
    const { doc, win } = page([glyph, rank, card]);
    expect(coveredBy(doc, win, card as unknown as Element, 0, 0)).toBeNull();
    // Half faded still covers it.
    const half = new El('span', ['art']);
    new El('span', ['t'], { 'data-overlay': 'throw' }, 0.5).add(half);
    expect(coveredBy(page([half, rank, card]).doc, win, card as unknown as Element, 0, 0)).toBe(half);
  });

  it('names a seat’s overlay by whose it is, with a long name cut short', () => {
    const { card, rank } = handCard();
    const ray = new El('path');
    const seat = new El('div', ['seat']).add(
      new El('div', ['plaque']).add(
        new El('span', ['seat-avatar']).add(new El('svg', ['glow'], { 'data-overlay': 'watch-glow' }).add(new El('g').add(ray))),
        new El('span', ['seat-name'], {}, 1, 'Wolfeschlegelsteinhausenbergerd'),
      ),
    );
    const { doc, win } = page([ray, rank, card]);
    expect(coverName(coveredBy(doc, win, card as unknown as Element, 0, 0) as unknown as Element)).toBe('Wolfeschlege…’s “watch-glow” overlay');
    expect(seat.querySelector('.seat-name')).not.toBeNull();
  });

  it('is nothing when the card itself is on top, or the tray is open over it', () => {
    const { card, rank } = handCard();
    expect(coveredBy(page([rank, card]).doc, page([]).win, card as unknown as Element, 0, 0)).toBeNull();
    const button = new El('button');
    new El('div', ['taunt-tray', 'panel']).add(button);
    expect(coveredBy(page([button, rank, card]).doc, page([]).win, card as unknown as Element, 0, 0)).toBeNull();
  });

  it('is off the screen when nothing is at the point', () => {
    const { card } = handCard();
    expect(coveredBy(page([]).doc, page([]).win, card as unknown as Element, -5, 900)).toBe('offscreen');
  });
});

describe('seeing overlays', () => {
  it('turns them on only while it looks, even if the look fails', () => {
    const { doc, styles } = page([]);
    const seen = seeingOverlays(doc, () => {
      expect(styles).toHaveLength(1);
      expect(styles[0].textContent).toBe(OVERLAYS);
      expect(styles[0].removed).toBe(false);
      return 'looked';
    });
    expect(seen).toBe('looked');
    expect(styles[0].removed).toBe(true);
    expect(() =>
      seeingOverlays(doc, () => {
        throw new Error('no frame');
      }),
    ).toThrow('no frame');
    expect(styles[1].removed).toBe(true);
  });

  it('counts an svg by its painted shapes, not its whole box', () => {
    // The later rule wins for the <svg> itself; its shapes keep the first.
    expect(OVERLAYS).toMatch(/^\[data-overlay\],\[data-overlay\] \*\{pointer-events:auto!important\}/);
    expect(OVERLAYS).toMatch(/svg\[data-overlay\],\[data-overlay\] svg\{pointer-events:none!important\}$/);
  });
});

describe('the overlay marks', () => {
  const read = (file: string) => readFileSync(fileURLToPath(new URL(`../components/game/${file}`, import.meta.url)), 'utf8');

  // So a mark that's dropped (or a renamed one) is noticed: without it, the check can't see that overlay.
  it('are on everything drawn over the table that lets taps through', () => {
    const layer = read('TauntLayer.svelte');
    for (const name of ['throw', 'bubble', 'chat-preview']) expect(layer).toContain(`data-overlay="${name}"`);
    expect(read('Table.svelte')).toMatch(/<svg class="hat"[^>]*data-overlay="party-hat"/);
    expect(read('WatchGlow.svelte')).toMatch(/<svg class=\{`glow[^>]*data-overlay="watch-glow"/);
    expect(read('Birthday.svelte')).toContain('data-overlay="confetti"');
  });

  it('are never on a layer that spans the table, which would cover every corner', () => {
    expect(read('TauntLayer.svelte')).not.toMatch(/<div class="taunts"[^>]*data-overlay/);
    expect(read('Birthday.svelte')).not.toMatch(/<div class="confetti"[^>]*data-overlay/);
  });
});

describe('the taunts /dev/phones puts on the table', () => {
  const EMOTES = ['laugh', 'cool', 'shock', 'sob', 'devil', 'sleepy', 'clap', 'heart'];
  const THROWS = ['tomato', 'rose', 'fish', 'pie'];

  it('throw something at every seat, each from a cat other than its target, and every cat sends an emote', () => {
    // You in seat 0, four cats.
    const seats = [1, 2, 3, 4, 5].map((userId) => ({ userId, cat: userId !== 1 }));
    const { throws, emotes } = catTaunts(seats, EMOTES, THROWS);
    expect(throws.map((t) => t.to)).toEqual([1, 2, 3, 4, 5]);
    for (const t of throws) {
      expect(t.as).not.toBe(t.to);
      expect(seats.find((s) => s.userId === t.as)?.cat).toBe(true);
    }
    // Every kind of throw is seen.
    expect(new Set(throws.map((t) => t.taunt))).toEqual(new Set(THROWS));
    expect(emotes).toEqual([2, 3, 4, 5].map((as, i) => ({ taunt: EMOTES[i], to: null, as })));
    // Within the six taunts the table draws at once, each round.
    expect(throws.length).toBeLessThanOrEqual(6);
    expect(emotes.length).toBeLessThanOrEqual(6);
  });

  it('never sends as a person, and skips a seat no cat can throw at', () => {
    // You, a second person and one cat: the cat can't throw at itself, and nobody else may throw for it.
    const seats = [
      { userId: 1, cat: false },
      { userId: 2, cat: false },
      { userId: 3, cat: true },
    ];
    const { throws, emotes } = catTaunts(seats, EMOTES, THROWS);
    expect(throws.map((t) => [t.as, t.to])).toEqual([
      [3, 1],
      [3, 2],
    ]);
    expect(emotes.map((e) => e.as)).toEqual([3]);
  });
});
