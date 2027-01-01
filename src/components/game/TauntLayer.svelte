<!-- Only ever loaded with import(), so its CSS comes in its own JS chunk rather than on every game page. -->
<svelte:options css="injected" />

<script lang="ts">
  import { untrack } from 'svelte';
  import type { ChatShow } from '../../lib/chat-client';
  import { SIDEWAYS } from '../../lib/phones';
  import {
    BUBBLE_R,
    COVER,
    EMOTE_PX,
    type Obstacle,
    type Rect,
    type Spot,
    THROW_PX,
    type TauntShow,
    beside,
    covers,
    flightOf,
    lob,
  } from '../../lib/taunt-client';
  import { EMOTES, TAUNT_SHOW_MS, THROWS, type Taunt, tauntById } from '../../lib/taunts';
  import TauntArt from './TauntArt.svelte';

  interface Props {
    /** Taunts to draw, newest last (Game.svelte keeps them). */
    feed: TauntShow[];
    /** Chat previews to draw on their senders' avatars, newest last. */
    chatFeed?: ChatShow[];
    /** Changes with every card played to the trick, so a bubble a card lands under makes way. */
    trickKey?: string;
    /** The tray: your own emotes (`to` null), or throws at someone, or closed. */
    tray: { to: number | null; name: string } | null;
    /** When you may taunt again, on this device's clock. */
    cooldownUntil: number;
    send: (taunt: string, to: number | null) => void;
    close: () => void;
    /** Told each time a taunt is actually drawn, with who sent it. */
    shown?: (from: number) => void;
  }
  let { feed, chatFeed = [], trickKey = '', tray, cooldownUntil, send, close, shown }: Props = $props();

  // ----- What's on screen: a bubble by an avatar, or a throw (in the air, then stuck on its target). A timer
  // takes each away (reduced motion finishes animations at once, so never animationend). A bubble moves, or
  // goes early, if a card lands under it, and turning the phone clears them all.
  interface Item {
    key: number;
    taunt: Taunt;
    cls: string;
    style: string;
    /** A throw's turn in the air (taunt-client's FLIGHTS); none for an emote. */
    move?: string;
    /** Whose avatar an emote is beside. */
    from: number;
  }
  let items = $state<Item[]>([]);
  /** Where each emote sits and each throw will stick, so the next bubble keeps off it. Plain, not $state: place() reads it. */
  const taken = new Map<number, Rect>();
  let layer: HTMLDivElement;
  let seen = 0;
  let keys = 0;
  const px = (n: number) => `${Math.round(n)}px`;
  /** The rank corners nothing may cover: the trick's, and your hand's. */
  const CORNERS = '.trick .played .index > *, .hand .pc .index > *, .hand .mine';

  /** What a bubble should keep off, as things stand when it's placed (sideways, the name, chips and hand lie over the table). */
  function obstacles(box: DOMRect, sender: number): Obstacle[] {
    const table = layer.closest('.layout') ?? document;
    const all = (selector: string, weight: number | ((e: Element) => number)) =>
      [...table.querySelectorAll(selector)].map((e) => {
        const r = e.getBoundingClientRect();
        const w = typeof weight === 'number' ? weight : weight(e);
        return { left: r.left - box.left, top: r.top - box.top, right: r.right - box.left, bottom: r.bottom - box.top, weight: w };
      });
    const whose = (e: Element) => (e.closest<HTMLElement>('[data-user]')?.dataset.user === String(sender) ? COVER.own : COVER.plaque);
    return [
      ...all(CORNERS, COVER.corner),
      ...all('.action-bar, .goal', COVER.button),
      ...all('.seat .plaque', whose),
      ...all('.msg, .counter, .statusbar .game-name, .statusbar .badge, .statusbar .chat-btn', COVER.message),
      ...all('.seat-tags .tag, .board .put', COVER.tag),
    ];
  }

  /** Another preview, emote or stuck throw already up: a new bubble goes elsewhere rather than on top of it. */
  const OTHER = 30;

  /** Those, but for `self`. A throw counts where it sticks, even while it's still in the air: it lands well within a bubble's time. */
  function others(box: DOMRect, self?: HTMLElement): Obstacle[] {
    const up = [...layer.querySelectorAll<HTMLElement>('.note')]
      .filter((o) => o !== self && o.style.visibility === 'visible')
      .map((o) => {
        const q = o.getBoundingClientRect();
        return { left: q.left - box.left, top: q.top - box.top, right: q.right - box.left, bottom: q.bottom - box.top };
      });
    return [...up, ...taken.values()].map((q) => ({ ...q, weight: OTHER }));
  }

  /**
   * Where a bubble may go: the table, plus the bit of screen just around it that you can see. Upright,
   * that's the name and chips above the top seats; never under the site's header, and never far off the table.
   */
  function room(box: DOMRect): Rect {
    const header = document.querySelector('.site-header')?.getBoundingClientRect();
    const MORE = 60;
    return {
      left: Math.max(-box.left, -MORE),
      top: Math.max(Math.max(0, header?.bottom ?? 0) - box.top, -MORE),
      right: Math.min(innerWidth - box.left, box.width + MORE),
      bottom: Math.min(innerHeight - box.top, box.height + MORE),
    };
  }

  const around = (x: number, y: number, r: number): Rect => ({ left: x - r, top: y - r, right: x + r, bottom: y + r });

  /** Take a taunt off the table: its time is up, or there's nowhere left for it. */
  function remove(key: number) {
    items = items.filter((i) => i.key !== key);
    taken.delete(key);
  }

  /** Someone's avatar, measured from the layer's corner: it covers the arena exactly, and the seats are its siblings. */
  function spot(box: DOMRect, id: number | null): Spot | null {
    const r = id === null ? null : layer.parentElement?.querySelector(`[data-user="${id}"] .seat-avatar`)?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top, size: r.width } : null;
  }

  /** The best place for an emote's bubble as things stand, and what it covers there. */
  function bubble(box: DOMRect, from: Spot, sender: number) {
    const b = beside(from, { width: box.width, height: box.height }, [...obstacles(box, sender), ...others(box)], room(box));
    const origin = `${Math.round(50 - b.ux * 50)}% ${Math.round(50 - b.uy * 50)}%`;
    return {
      cost: b.cost,
      at: around(b.x, b.y, BUBBLE_R),
      style: `left:${px(b.x)};top:${px(b.y)};transform-origin:${origin};--ms:${TAUNT_SHOW_MS}ms`,
    };
  }

  // Your own taunt, just sent from the tray: it always shows (ground rule 1), even past the cap below.
  let mine: { taunt: string; to: number | null } | null = null;

  function start(s: TauntShow) {
    const t = tauntById(s.taunt);
    const own = mine?.taunt === s.taunt && mine.to === s.to;
    if (own) mine = null;
    // A few at once is plenty: any more would bury the table.
    if (!t || (items.length >= 6 && !own)) return;
    const box = layer.getBoundingClientRect();
    const from = spot(box, s.from);
    const to = t.kind === 'throw' ? spot(box, s.to) : null;
    // Someone who's just left the table has no avatar to start from or aim at.
    if (!from || (t.kind === 'throw' && !to)) return;
    const key = ++keys;
    let item: Item;
    if (to) {
      // A lob onto the target's avatar, where it sticks, then slides off. With reduced motion the same item
      // shows only its landed state (every animation off), for a moment.
      const f = flightOf(t.id);
      const l = lob(from, to, box.width, f.lift);
      const dir = to.x < from.x ? -1 : 1;
      item = {
        key,
        taunt: t,
        from: s.from,
        cls: f.splat ? 't splat' : 't',
        move: f.move,
        style:
          `--x0:${px(from.x)};--y0:${px(from.y)};--x:${px(to.x)};--y:${px(to.y)};--h:${px(-l.h)};` +
          `--s0:${l.launch};--s1:${l.peak.toFixed(2)};--k:${l.land.toFixed(2)};--spin:${dir * f.turns * 360}deg;--tilt:${dir * 16}deg;` +
          `--f:${f.fly}ms;--d:${f.fly + f.stick}ms;--o:${f.off}ms`,
      };
      taken.set(key, around(to.x, to.y, to.size / 2));
    } else {
      // An emote: a bubble beside the sender's avatar.
      const { at, style } = bubble(box, from, s.from);
      taken.set(key, at);
      item = { key, taunt: t, from: s.from, cls: 'b', style };
    }
    items.push(item);
    setTimeout(() => remove(key), TAUNT_SHOW_MS);
    shown?.(s.from);
  }

  // Each new arrival starts once. A tab that loads this late (on the first taunt) still plays that one.
  $effect(() => {
    const list = feed;
    untrack(() => {
      for (const s of list) {
        if (s.id <= seen) continue;
        seen = s.id;
        if (Date.now() - s.at < 3000) start(s);
      }
    });
  });

  // ----- Chat previews: a new message, cut short, beside its sender's avatar for a few seconds. One per person
  // at a time (a newer one replaces it), and placed once it's drawn, when its size is known.
  interface Note {
    key: number;
    from: number;
    text: string;
    ms: number;
  }
  let notes = $state<Note[]>([]);
  let seenChat = 0;

  function startNote(s: ChatShow) {
    // As long as a taunt, and a little more to read two full lines.
    const ms = Math.max(TAUNT_SHOW_MS, Math.min(7000, 3500 + s.text.length * 40));
    const key = ++keys;
    // Four at most: everyone else at a table of five.
    notes = [...notes.filter((n) => n.from !== s.from).slice(-3), { key, from: s.from, text: s.text, ms }];
    setTimeout(() => (notes = notes.filter((n) => n.key !== key)), ms);
  }

  $effect(() => {
    const list = chatFeed;
    untrack(() => {
      for (const s of list) {
        if (s.id <= seenChat) continue;
        seenChat = s.id;
        if (Date.now() - s.at < 3000) startNote(s);
      }
    });
  });

  /** Beside its sender's avatar, clear of rank corners. If every spot would cover one, it isn't shown: the count on the chat button still says there's a message. */
  function place(el: HTMLElement, from: number): boolean {
    const box = layer.getBoundingClientRect();
    const a = spot(box, from);
    // Its laid-out size: the box on screen is still scaled down by the animation's first frame. The width is
    // fixed at that, so moving it near an edge can't make it wrap onto more lines than were measured.
    if (!a || !el.offsetWidth) return false;
    el.style.width ||= px(el.offsetWidth + 1);
    const half = { x: el.offsetWidth / 2, y: el.offsetHeight / 2 };
    const b = beside(a, { width: box.width, height: box.height }, [...obstacles(box, from), ...others(box, el)], room(box), half);
    if (b.cost >= COVER.corner) return false;
    el.style.left = px(b.x - half.x);
    el.style.top = px(b.y - half.y);
    el.style.transformOrigin = `${Math.round(50 - b.ux * 50)}% ${Math.round(50 - b.uy * 50)}%`;
    el.style.visibility = 'visible';
    return true;
  }

  // A card played after a bubble went up may land under it, or your hand close up under it: once the cards
  // have moved, any bubble over a rank corner moves off it, or goes if there's nowhere clear (the count on the
  // chat button still says there's a message).
  $effect(() => {
    void trickKey;
    const timer = setTimeout(() => {
      if (!notes.length && !items.length) return;
      const corners = [...(layer.closest('.layout') ?? document).querySelectorAll(CORNERS)].map((c) => c.getBoundingClientRect());
      const box = layer.getBoundingClientRect();
      for (const el of layer.querySelectorAll<HTMLElement>('.note, .b')) {
        const q = el.getBoundingClientRect();
        const item = items.find((i) => i.key === Number(el.dataset.key));
        const half = item ? null : { x: q.width / 2, y: q.height / 2 };
        if (!corners.some((c) => covers(q.left + q.width / 2, q.top + q.height / 2, c, half))) continue;
        if (!item) {
          const note = notes.find((n) => n.key === Number(el.dataset.key));
          if (note && !place(el, note.from)) notes = notes.filter((n) => n !== note);
          continue;
        }
        taken.delete(item.key);
        const from = spot(box, item.from);
        const b = from && bubble(box, from, item.from);
        if (!b || b.cost >= COVER.corner) {
          remove(item.key);
          continue;
        }
        taken.set(item.key, b.at);
        item.style = b.style;
      }
    }, 450);
    return () => clearTimeout(timer);
  });

  // Turning a phone moves every avatar, and what's up would sit where they were.
  $effect(() => {
    const query = matchMedia(SIDEWAYS);
    const clear = () => {
      items = [];
      notes = [];
      taken.clear();
    };
    query.addEventListener('change', clear);
    return () => query.removeEventListener('change', clear);
  });

  // ----- The tray. While the cooldown runs it counts down, once a second, only while it's open.
  let now = $state(Date.now());
  $effect(() => {
    const until = cooldownUntil;
    if (!tray) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      now = Date.now();
      const rest = until - now;
      if (rest > 0) timer = setTimeout(tick, rest % 1000 || 1000);
    };
    tick();
    return () => clearTimeout(timer);
  });
  const left = $derived(Math.max(0, Math.ceil((cooldownUntil - now) / 1000)));

  /** Focus moves into the tray, so Tab reaches its buttons and Escape closes it without reaching the hand result's. */
  function own(el: HTMLElement) {
    // The avatar that opened it gets focus back when it closes, so a keyboard player isn't sent back to the top.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    el.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    el.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('keydown', key);
      const lost = !document.activeElement || document.activeElement === document.body || el.contains(document.activeElement);
      if (lost && opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    };
  }
</script>

<!-- Everything drawn here is marked data-overlay, so /dev/phones can see it over a rank corner (src/lib/phone-check.ts).
     Each taunt draws in TauntArt's square. The CSS writes out taunt-client's sizes: a bubble is BUBBLE_R × 2 across and
     a throw's .up is THROW_PX square (taunt-art.test.ts checks). -->
<div class="taunts" bind:this={layer} aria-hidden="true">
  {#each items as it (it.key)}{#if it.move}<span class={it.cls} style={it.style} data-overlay="throw"
        ><span class="up"><span class="g {it.move}"><TauntArt taunt={it.taunt} px={THROW_PX} at="table" /></span></span></span
      >{:else}<span class={it.cls} data-key={it.key} style={it.style} data-overlay="bubble"><TauntArt taunt={it.taunt} px={EMOTE_PX} at="table" /></span>{/if}{/each}
  {#each notes as n (n.key)}<span class="note" data-key={n.key} data-overlay="chat-preview" style={`--ms: ${n.ms}ms`} {@attach (el) => void place(el, n.from)}
      ><span>{n.text}</span></span
    >{/each}
</div>

{#if tray}
  {@const to = tray.to}
  <div
    class="taunt-tray panel"
    data-tray
    role="dialog"
    aria-label={to === null ? 'Send an emote' : `Throw at ${tray.name}`}
    tabindex="-1"
    {@attach own}
  >
    <p class="head">
      {#if to === null}<span class="nm">Send an emote</span>{:else}Throw at&nbsp;<span class="nm">{tray.name}</span>{/if}
      {#if left}<span class="wait num">Ready in {left}s</span>{/if}
    </p>
    <div class="grid">
      {#each to === null ? EMOTES : THROWS as t (t.id)}
        <button
          aria-label={t.label}
          title={t.label}
          disabled={left > 0}
          onclick={() => {
            mine = { taunt: t.id, to };
            send(t.id, to);
            close();
          }}><TauntArt taunt={t} px={EMOTE_PX} at="tray" /></button
        >
      {/each}
    </div>
  </div>
{/if}

<style>
  /* One overlay for every bubble and throw: over the seats (3) and the message slot (4), under the trick
     inspector and the tray (6). Outside the felt, so nothing is clipped, and taps go straight through. */
  .taunts {
    position: absolute;
    inset: 0;
    z-index: 5;
    pointer-events: none;
  }

  /* An emote: a small light bubble that pops out of the avatar, holds, and fades. */
  .b {
    position: absolute;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin: -22px 0 0 -22px;
    border-radius: 50%;
    background: var(--card-face);
    box-shadow: var(--plaque-shadow);
    animation: pop var(--ms) var(--ease) both;
  }

  /* In and out as quick as ever; the time in between is the hold. */
  @keyframes pop {
    from {
      opacity: 0;
      transform: scale(0.3);
    }
    5% {
      opacity: 1;
      transform: scale(1.08);
    }
    9%,
    92% {
      opacity: 1;
      transform: none;
    }
    to {
      opacity: 0;
      transform: scale(0.85);
    }
  }

  /* A throw, in three layers. .t is a point that goes straight from the thrower's avatar centre to the
     target's at a steady pace (with nothing of its own to widen the page), squashes as it lands, sticks,
     then slides off. .up lifts it on a parabola and brings it nearer at the top; .g turns it its own way
     (taunt-client's FLIGHTS). Each layer's own style is its landed state, which is all reduced motion shows. */
  .t {
    position: absolute;
    left: 0;
    top: 0;
    transform: translate(var(--x), var(--y));
    animation:
      fly var(--f) linear both,
      off var(--o) ease-in var(--d) forwards;
  }

  .splat {
    animation:
      fly var(--f) linear both,
      squash 0.3s ease-out var(--f),
      off var(--o) ease-in var(--d) forwards;
  }

  /* Drawn at its largest (taunt-client's THROW_PX) and only ever scaled down, so it stays sharp. */
  .up {
    position: absolute;
    left: -19px;
    top: -19px;
    width: 38px;
    height: 38px;
    transform: scale(var(--k));
    animation: up var(--f) both;
  }

  .g {
    display: grid;
    place-items: center;
    height: 100%;
  }

  /* A drawn throw lands (taunt-art.ts) as a splat squashes. Reduced motion: landed only. */
  .t :global([data-state='air']) {
    opacity: 0;
    animation: art-air 0.12s linear var(--f) backwards;
  }

  .t :global([data-state='landed']) {
    animation: art-landed 0.12s linear var(--f) backwards;
  }

  @keyframes art-air {
    from {
      opacity: 1;
    }
  }

  @keyframes art-landed {
    from {
      opacity: 0;
    }
  }

  .tumble {
    animation: tumble var(--f) linear both;
  }

  .frisbee {
    animation: frisbee var(--f) linear both;
  }

  .flop {
    animation: flop var(--f) ease-in-out both;
  }

  /* The rose lands tilted, the way it came. */
  .sway {
    transform: rotate(var(--tilt));
    animation: sway var(--f) ease-in-out both;
  }

  @keyframes fly {
    from {
      opacity: 0;
      transform: translate(var(--x0), var(--y0));
    }
    8% {
      opacity: 1;
    }
    to {
      transform: translate(var(--x), var(--y));
    }
  }

  /* An exact parabola: easing out to the top at halfway, then in again (the halves of y = 4t(1 − t)). */
  @keyframes up {
    from {
      transform: translateY(0) scale(var(--s0));
      animation-timing-function: cubic-bezier(0.333, 0.667, 0.667, 1);
    }
    50% {
      transform: translateY(var(--h)) scale(var(--s1));
      animation-timing-function: cubic-bezier(0.333, 0, 0.667, 0.333);
    }
    to {
      transform: translateY(0) scale(var(--k));
    }
  }

  /* 1.25 wide at most: taunt-client's STUCK keeps that within the avatar, and its tests check it. */
  @keyframes squash {
    from,
    to {
      transform: translate(var(--x), var(--y)) scale(1);
    }
    30% {
      transform: translate(var(--x), var(--y)) scale(1.25, 0.75);
    }
    65% {
      transform: translate(var(--x), var(--y)) scale(0.95, 1.05);
    }
  }

  @keyframes off {
    from {
      opacity: 1;
      transform: translate(var(--x), var(--y));
    }
    to {
      opacity: 0;
      transform: translate(var(--x), calc(var(--y) + 10px));
    }
  }

  /* End over end, whole turns, so it lands the right way up. */
  @keyframes tumble {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(var(--spin));
    }
  }

  /* Spinning flat, seen from a little above, then turning to face its target just before it lands. */
  @keyframes frisbee {
    from {
      transform: scale(1, 0.45) rotate(0deg);
    }
    75% {
      transform: scale(1, 0.5) rotate(calc(var(--spin) * 0.85));
    }
    to {
      transform: scale(1, 1) rotate(var(--spin));
    }
  }

  /* Flipping over and back twice, wiggling as it goes. */
  @keyframes flop {
    from {
      transform: rotate(-20deg) scaleX(1);
    }
    25% {
      transform: rotate(18deg) scaleX(-1);
    }
    50% {
      transform: rotate(-16deg) scaleX(1);
    }
    75% {
      transform: rotate(14deg) scaleX(-1);
    }
    to {
      transform: rotate(0deg) scaleX(1);
    }
  }

  @keyframes sway {
    from {
      transform: rotate(-14deg);
    }
    35% {
      transform: rotate(12deg);
    }
    70% {
      transform: rotate(-8deg);
    }
    to {
      transform: rotate(var(--tilt));
    }
  }

  /* A chat preview: two lines at most, cut short with "…". Hidden until it's placed (TauntLayer's place()). */
  .note {
    position: absolute;
    left: 0;
    top: 0;
    visibility: hidden;
    max-width: min(176px, 56%);
    padding: 6px 10px;
    border-radius: 12px;
    background: var(--card-face);
    box-shadow: var(--plaque-shadow);
    color: #1d1b19;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.3;
    animation: note var(--ms, 4s) var(--ease) both;
  }

  /* Clamped inside the padding, so a third line can't show through it. */
  .note > span {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  /* Grows out of the avatar (transform-origin points at it), holds, and fades. */
  @keyframes note {
    from {
      opacity: 0;
      transform: scale(0.6);
    }
    6% {
      opacity: 1;
      transform: none;
    }
    90% {
      opacity: 1;
    }
    to {
      opacity: 0;
    }
  }

  /* Reduced motion: a still bubble, or a throw already stuck on its target, taken away by its timer. Every
     animated class is here, or the global rule would finish it at once and leave it invisible. */
  @media (prefers-reduced-motion: reduce) {
    .b,
    .note,
    .t,
    .splat,
    .up,
    .g,
    .tumble,
    .frisbee,
    .flop,
    .sway,
    .t :global([data-state]) {
      animation: none;
    }
  }

  /* Opens where the trick inspector does, over the middle of the table. */
  .taunt-tray {
    position: absolute;
    z-index: 6;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(240px, calc(100% - 16px));
    padding: 10px;
    font-size: 12px;
    outline: none;
    animation: tray-in 0.12s ease-out;
  }

  /* Fades in like the inspector (reduced motion: the global rule makes it instant). */
  @keyframes tray-in {
    from {
      opacity: 0;
    }
  }

  .head {
    display: flex;
    white-space: nowrap;
    color: var(--muted);
  }

  /* A 32-character name is cut short. "Ready in 12s" never is. */
  .nm {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .wait {
    flex: none;
    margin-left: auto;
    padding-left: 8px;
    color: var(--gold);
    font-weight: 600;
  }

  /* Four to a row: two rows of emotes, one of throws. Each button is a full 44px tap or more. */
  .grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(44px, 1fr));
    gap: 6px;
    margin-top: 8px;
  }

  .grid button {
    display: grid;
    place-items: center;
    height: 48px;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: rgb(var(--lo) / 0.25);
    cursor: pointer;
    transition: transform 0.15s var(--ease);
  }

  .grid button:hover:not(:disabled) {
    border-color: var(--border-strong);
    background: rgb(var(--hi) / 0.06);
  }

  .grid button:active:not(:disabled) {
    transform: scale(0.92);
  }

  .grid button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
</style>
