<!--
  Everything round a game that isn't the game: the felt, the seats and their plaques, the move clock, taunts, the
  hint and button row, your hand's place and the side panels. The look and the class names are Hearts' (Table.svelte),
  so taunts (TauntLayer) and /dev/phones work here too. Each game fills in the middle through snippets.
-->
<script lang="ts">
  import { type Snippet, onMount, untrack } from 'svelte';
  import { finalHandChip } from '../../lib/diner';
  import { KINDS } from '../../lib/kinds';
  import { scale } from '../../lib/motion';
  import { SIDEWAYS } from '../../lib/phones';
  import type { Line } from '../../lib/say.svelte';
  import type { PlayerView } from '../../lib/types';
  import Avatar from '../Avatar.svelte';
  import ChatButton from '../game/ChatButton.svelte';
  import type { TableUi } from './kit';
  import Totals from './Totals.svelte';

  interface Props {
    ui: TableUi;
    /** Counts every move, so the turn ring starts again when the same seat goes twice, and chat previews make way. */
    moves: number;
    /** `round`: everyone sits round the table. `row`: the others sit along the top edge, which leaves the felt clear. */
    seating: 'round' | 'row';
    /** The line above your hand. */
    hint: string;
    /** It's about you, not about waiting for somebody. */
    mine: boolean;
    line: Line | null;
    felt: Snippet;
    /** The status cluster, bottom left. */
    corner: Snippet;
    /** Panels over the middle of the table. */
    over?: Snippet;
    /** Beside a seat's total. */
    beside?: Snippet<[PlayerView]>;
    tags?: Snippet<[PlayerView]>;
    action?: Snippet | false;
    hand: Snippet;
    side?: Snippet;
    /** The taunt tray is about to open where the game's own panels do. */
    ontray?: () => void;
  }
  let { ui, moves, seating, hint, mine, line, felt, corner, over, beside, tags, action, hand, side, ontray }: Props = $props();

  const view = $derived(ui.view);
  const me = $derived(view.me.seat);
  const n = $derived(view.players.length);

  // The playtest tools and the taunts load only when they're needed, as at a Hearts table.
  let tools: Promise<typeof import('./Tools.svelte')> | undefined;
  const loadTools = () => (tools ??= import('./Tools.svelte'));
  let Taunts = $state.raw<(typeof import('../game/TauntLayer.svelte'))['default'] | null>(null);
  let tauntsGone = $state(false);
  let tauntLayer: Promise<unknown> | undefined;
  let tauntFails = 0;
  const loadTaunts = () =>
    (tauntLayer ??= import('../game/TauntLayer.svelte').then(
      (m) => (Taunts = m.default),
      () => {
        // One more try on the next taunt or tap, in case it was a blip.
        tauntsGone = ++tauntFails >= 2;
        if (!tauntsGone) tauntLayer = undefined;
      },
    ));

  // Birthday mode (birthday.ts), as at a Hearts table.
  let Party = $state.raw<(typeof import('../game/Birthday.svelte'))['default'] | null>(null);
  const birthday = $derived(view.players.find((p) => p.birthday) ?? null);
  $effect(() => {
    if (birthday && !Party) import('../game/Birthday.svelte').then((m) => (Party = m.default), () => {});
  });

  // ----- Seats. You're at the bottom, and the others go clockwise from your left.
  const ROUND = ['at-bottom', 'at-left', 'at-top', 'at-right'];
  const anchor = $derived(me ?? 0);
  const order = $derived(view.players.map((_, i) => view.players[(anchor + i) % n]));
  const pair = (seat: number) => view.teams?.findIndex((t) => t.includes(seat)) ?? -1;

  // ----- Move timer and autopilot
  let nowMs = $state(Date.now());
  $effect(() => {
    if (ui.clockEndsAt === null) return;
    nowMs = Date.now();
    const tick = setInterval(() => (nowMs = Date.now()), 250);
    return () => clearInterval(tick);
  });
  const secondsLeft = $derived(ui.clockEndsAt === null ? null : Math.max(0, Math.ceil((ui.clockEndsAt - nowMs) / 1000)));
  const clockText = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const timed = (p: PlayerView | undefined) => secondsLeft !== null && !!p && view.toAct.includes(p.seat) && !p.isBot && !p.autopilot;
  const myself = $derived(view.players.find((p) => p.seat === me));
  const onAutopilot = $derived(!!myself?.autopilot);
  const everyoneAway = $derived(view.players.every((p) => p.isBot || p.autopilot));
  const hintNow = $derived(
    onAutopilot
      ? everyoneAway
        ? 'Everyone stepped away, so the table is paused until someone is back.'
        : 'You ran out of time, so a cat is playing for you until you’re back.'
      : hint,
  );

  // ----- Taunts: tap your own avatar for emotes, or someone else's to throw at them.
  const canTaunt = $derived(view.status === 'active' && me !== null && !tauntsGone);
  let tray = $state<number | null>(null);
  const trayFor = $derived.by(() => {
    const p = view.players.find((x) => x.userId === tray);
    return p ? { to: p.seat === me ? null : p.userId, name: p.name } : null;
  });
  function openTray(userId: number) {
    if (!canTaunt) return;
    loadTaunts();
    ontray?.();
    tray = Taunts && tray === userId ? null : userId;
  }
  $effect(() => {
    if (ui.tauntFeed.length || ui.chatFeed.length) loadTaunts();
  });
  // The end of a hand takes over the table, so the tray makes way.
  // Read through their own values: `ui` changes with every update, and the tray must stay open through those.
  const handsDone = $derived(view.round?.number ?? 0);
  const endedNow = $derived(!!ui.ended);
  $effect(() => {
    void handsDone;
    void endedNow;
    untrack(() => (tray = null));
  });

  // A phone on its side: scroll past the site header and centre the table (see Table.svelte, which does the same).
  let layoutEl: HTMLDivElement | undefined;
  let arenaEl: HTMLDivElement | undefined;
  onMount(() => {
    const sideways = window.matchMedia(SIDEWAYS);
    let again: ReturnType<typeof setTimeout> | undefined;
    const place = () => {
      let top = 0;
      if (sideways.matches && layoutEl && arenaEl) {
        const from = layoutEl.getBoundingClientRect().top + window.scrollY;
        const pad = parseFloat(getComputedStyle(layoutEl).paddingTop) || 0;
        const to = arenaEl.getBoundingClientRect().bottom + window.scrollY + pad;
        top = Math.max(from, from - (window.innerHeight - (to - from)) / 2);
      }
      window.scrollTo(0, top);
    };
    const fit = (turned: boolean) => {
      if (!sideways.matches && !turned) return;
      place();
      clearTimeout(again);
      again = setTimeout(place, 400);
    };
    const turn = () => fit(true);
    const refit = () => fit(false);
    fit(false);
    sideways.addEventListener('change', turn);
    window.addEventListener('hearts:refit', refit);
    return () => {
      sideways.removeEventListener('change', turn);
      window.removeEventListener('hearts:refit', refit);
      clearTimeout(again);
    };
  });
</script>

<svelte:window
  onpointerdown={(e) => {
    if (tray !== null && !(e.target as Element).closest?.('[data-tray]')) tray = null;
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape') tray = null;
  }}
/>

{#snippet seatOf(p: PlayerView, at: string)}
  {@const acting = view.toAct.includes(p.seat) && !ui.ended}
  {@const team = pair(p.seat)}
  <div class={`seat ${at}`} class:acting class:again={acting && moves % 2 === 1} data-user={p.userId}>
    <div class="plaque">
      <!-- During play, a tap on an avatar opens the taunt tray. It's a button whenever it can be focused. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <span
        class="seat-avatar"
        role={canTaunt ? 'button' : undefined}
        tabindex={canTaunt ? 0 : undefined}
        aria-label={canTaunt ? (p.seat === me ? 'Send an emote' : `Throw something at ${p.name}`) : undefined}
        data-tray={canTaunt || undefined}
        onpointerdown={() => canTaunt && loadTaunts()}
        onclick={() => openTray(p.userId)}
        onkeydown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault(); // Space would scroll the page
          openTray(p.userId);
        }}
      >
        <Avatar name={p.name} seed={p.username} isBot={p.isBot} src={p.avatar} size="var(--av)" />
        {#if p.birthday}<span class="hat" aria-hidden="true" data-overlay="party-hat">🎉</span>{/if}
        {#if !p.isBot}<span class="presence" class:on={p.online}></span>{/if}
      </span>
      <span class="plaque-text">
        <span class="seat-name" title={p.name}>{p.seat === me ? 'You' : p.name}</span>
        <span class="seat-score num">
          {#if team >= 0}<i class="pair" class:b={team === 1} title={team === pair(anchor) ? 'Your side' : 'The other side'}></i>{/if}
          <strong>{p.score}</strong>
          {@render beside?.(p)}
        </span>
      </span>
    </div>
    <div class="seat-tags">
      {#if p.autopilot}<span class="tag auto" title="A cat is playing for them until they’re back">🐾 Away</span>{/if}
      {#if timed(p) && secondsLeft !== null}
        <span class="tag clock num" class:low={secondsLeft <= 10} title="Time left for this move">⏱ {clockText(secondsLeft)}</span>
      {/if}
      {@render tags?.(p)}
    </div>
  </div>
{/snippet}

<div class="container wide layout" bind:this={layoutEl}>
  <div class="main" class:rows={seating === 'row'} class:many={seating === 'row' && n > 4}>
    <div class="statusbar">
      <div class="title">
        <h1 class="game-name">{view.name}</h1>
        <ChatButton unread={ui.chat.unread} open={ui.chat.open} onopen={ui.chat.show} onpreload={ui.chat.preload} />
      </div>
      <div class="chips">
        {#if view.mode === 'playtest'}<span class="badge sky">⚗ Playtest</span>{/if}
        {#if view.endAfterHand}<span class="badge gold" title="The host is ending the game when this hand is finished">⚑ {finalHandChip(view.settings.restaurant)}</span>{/if}
        <span class="badge num">Hand {view.board?.handNumber ?? view.handsPlayed}</span>
      </div>
    </div>

    <div class={`arena ${seating}`} class:diner={view.settings.restaurant} bind:this={arenaEl}>
      <div class="felt">
        <div class="center">
          {@render felt()}
          {#if line}
            {#key line}
              <div class="msg" role="status" in:scale={{ start: 0.9, duration: 180 }}>{line.pre ?? ''}<span class="nm">{line.name}</span>{line.post}</div>
            {/key}
          {/if}
        </div>
      </div>

      {@render corner()}

      {#if seating === 'row'}
        <div class="top-row">
          {#each order.slice(1) as p (p.userId)}{@render seatOf(p, 'at-row')}{/each}
        </div>
        {@render seatOf(order[0], 'at-bottom')}
      {:else}
        {#each order as p, i (p.userId)}{@render seatOf(p, ROUND[i])}{/each}
      {/if}

      {#if Party && birthday}<Party name={birthday.name} />{/if}

      <!-- Before the taunts, so the tray opens over the game's own panel and not behind it. -->
      {@render over?.()}

      {#if Taunts && canTaunt}
        <Taunts
          feed={ui.tauntFeed}
          chatFeed={ui.chatFeed}
          trickKey={String(moves)}
          tray={trayFor}
          cooldownUntil={ui.tauntCooldown}
          send={ui.sendTaunt}
          close={() => (tray = null)}
          shown={ui.tauntShown}
        />
      {/if}
    </div>

    <div class="hand-zone">
      <!-- A hint and one slot in a fixed-height row, so your hand stays put between taps. -->
      <div class="action-bar">
        <p class="hint" class:mine={mine || onAutopilot} aria-live="polite">{hintNow}</p>
        {#if onAutopilot}
          <button class="btn btn-primary act" disabled={ui.busy} onclick={() => ui.act({ type: 'resume' })}>
            I’m back<span class="act-long">, give me my seat</span>
          </button>
        {:else if action}
          {@render action()}
        {:else if timed(myself) && secondsLeft !== null}
          <span class="my-clock num act" class:low={secondsLeft <= 10} title="Time left before a cat sits in for you">⏱ {clockText(secondsLeft)}</span>
        {/if}
      </div>
      {@render hand()}
    </div>

    {#if view.tools}
      {#await loadTools() then { default: Tools }}
        <Tools {view} act={ui.act} busy={ui.busy} />
      {/await}
    {/if}
  </div>

  <aside class="side">
    <section class="panel side-panel">
      <div class="spread">
        <h2 class="panel-title">Standings</h2>
        <span class="faint num small">{view.handsPlayed} hand{view.handsPlayed === 1 ? '' : 's'} played</span>
      </div>
      <Totals {view} />
      <div class="side-links">
        <a href={`/games/${view.id}/scoreboard`}>Scoreboard</a>
        {#if view.me.isOwner}<a href={`/games/${view.id}/settings`}>Settings</a>{/if}
        {#if view.round}<button onclick={ui.onShowResult}>Last hand</button>{/if}
        {#if view.kind}<a href={KINDS[view.kind].rules}>How to play</a>{/if}
      </div>
    </section>

    <div class="prefs">
      {@render side?.()}
      <!-- The wording says what a tap does; aria-pressed carries the on/off state. -->
      <button class="btn btn-ghost btn-sm" aria-pressed={ui.notify} onclick={ui.toggleNotify}>
        {#if ui.notify}
          <span aria-hidden="true">🔔</span> Alerts on · Turn off
        {:else}
          <span aria-hidden="true">🔕</span> Alert me when it’s my turn
        {/if}
      </button>
      <!-- Only the previews on avatars: the count and the chat itself stay. -->
      <button class="btn btn-ghost btn-sm" aria-pressed={!ui.chat.muted} onclick={ui.chat.toggleMute}>
        <span aria-hidden="true">💬</span>
        {ui.chat.muted ? 'Show chat bubbles' : 'Chat bubbles on · Turn off'}
      </button>
    </div>
  </aside>
</div>

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: 24px;
    padding-top: 18px;
    padding-bottom: calc(28px + env(safe-area-inset-bottom, 0px));
  }

  .main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .statusbar {
    position: relative;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .title {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    max-width: 100%;
  }

  .game-name {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 560;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  .chips {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  /* ---------- Arena ---------- */
  .arena {
    container: arena / size;
    position: relative;
    height: clamp(340px, calc(100dvh - 420px), 580px);
  }

  .felt {
    /* Trick cards grow with the table. */
    --tw: max(56px, min(124px, 11cqw, 24cqh));
    position: absolute;
    inset: 34px 64px 30px;
    border-radius: 34px;
    background: var(--felt-bg);
    box-shadow: var(--felt-shadow);
    overflow: hidden;
  }

  /* Nobody sits at the sides, so the felt runs the full width. */
  .row .felt {
    inset: 34px 0 34px;
  }

  /* Restaurant mode, as at a Hearts table (Table.svelte): mint laminate in a chrome rim. It sets every --felt-*
     token a personal theme can. */
  .diner {
    --felt-bg: radial-gradient(ellipse at 50% 35%, #e2f2e9, #d3eadf 70%, #c9e4d6);
    --felt-shadow:
      inset 0 0 0 1px #7b858e, inset 0 0 0 2px #f3f6f8, inset 0 0 0 5px #c3cad0, inset 0 0 0 6px #8c969f,
      0 30px 70px -24px rgb(0 0 0 / 0.85);
    --felt-ink: #24443a;
    --felt-strong: #102a21;
    --felt-arrow: #b8282f;
  }

  .center {
    position: absolute;
    inset: 16px 0 0;
    display: grid;
    place-items: center;
  }

  /* Clear of the plaques along the top. */
  .row .center {
    inset: 28px 12px 12px;
  }

  .msg {
    position: absolute;
    z-index: 4;
    bottom: 17%;
    display: flex;
    max-width: min(280px, calc(100% - 24px));
    white-space: pre;
    padding: 5px 12px;
    border-radius: 99px;
    background: rgb(0 0 0 / 0.72);
    color: var(--gold);
    font-size: 13px;
    font-weight: 600;
    pointer-events: none;
  }

  .row .msg {
    bottom: 12px;
  }

  /* A name that gives way first when a line runs out of room. */
  .nm {
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* ---------- Seats ---------- */
  .seat {
    position: absolute;
    z-index: 3;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }

  .seat.at-top {
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
  }
  .seat.at-bottom {
    top: calc(100% - 54px);
    left: 50%;
    transform: translateX(-50%);
  }
  .seat.at-left {
    left: 0;
    top: calc(50% - 23px);
    align-items: flex-start;
  }
  .seat.at-right {
    right: 0;
    top: calc(50% - 23px);
    align-items: flex-end;
  }

  .top-row {
    position: absolute;
    z-index: 3;
    top: 8px;
    inset-inline: 12px;
    display: flex;
    justify-content: space-evenly;
    gap: 8px;
    pointer-events: none;
  }

  .seat.at-row {
    position: relative;
    min-width: 0;
    pointer-events: auto;
  }

  .plaque {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 9px;
    max-width: 190px;
    min-width: 0;
    padding: 3px 14px 3px 3px;
    border-radius: 99px;
    background: var(--plaque-bg);
    border: 1px solid transparent;
    color: var(--text);
    box-shadow: var(--plaque-shadow);
    transition: border-color 0.2s;
  }

  /* However many share the top edge, a long name is cut short inside its own plaque. */
  .at-row .plaque {
    max-width: 100%;
  }

  .at-row .plaque-text {
    max-width: 128px;
  }

  .at-row .seat-name {
    max-width: 100%;
  }

  /* The acting glow fades by opacity on a layer of its own. */
  .plaque::before {
    content: '';
    position: absolute;
    z-index: -1;
    inset: -1px;
    border-radius: inherit;
    box-shadow:
      0 0 0 1px var(--gold),
      0 0 22px -4px var(--gold);
    opacity: 0;
    transition: opacity 0.2s;
  }

  .acting .plaque {
    border-color: var(--gold);
  }

  .acting .plaque::before {
    opacity: 1;
  }

  .plaque-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: 1.2;
  }

  .seat-avatar {
    --av: 38px;
    position: relative;
    flex: none;
    border-radius: 50%;
    padding: 2px;
  }

  .seat-avatar[role='button'] {
    cursor: pointer;
  }

  .hat {
    position: absolute;
    z-index: 1;
    right: -4px;
    top: -6px;
    font-size: 14px;
    line-height: 1;
    pointer-events: none;
  }

  @container arena (width < 520px) {
    .seat-avatar {
      --av: 34px;
    }
  }

  /* Three turns, then it rests; each move starts it again. */
  .acting .seat-avatar::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: conic-gradient(from 0deg, var(--gold), var(--heart), var(--gold));
    animation: spin 2.6s linear 3;
    will-change: transform;
  }

  .acting.again .seat-avatar::before {
    animation-name: spin-again;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes spin-again {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .acting .seat-avatar::before,
    .acting.again .seat-avatar::before {
      animation: none;
      will-change: auto;
      background: var(--gold);
    }
  }

  .presence {
    position: absolute;
    right: 1px;
    bottom: 1px;
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: var(--faint);
    border: 2px solid var(--bg);
  }

  .presence.on {
    background: var(--mint);
  }

  .seat-name {
    max-width: 130px;
    font-size: 13.5px;
    font-weight: 650;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .acting .seat-name {
    color: var(--gold);
  }

  .seat-score {
    display: flex;
    gap: 6px;
    align-items: center;
    font-size: 12px;
    white-space: nowrap;
  }

  .seat-score strong {
    font-size: 13.5px;
  }

  /* Which side a seat is on: a filled dot, or a ring, so it doesn't rest on colour alone. */
  .pair {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--gold);
  }

  .pair.b {
    background: none;
    border: 2px solid var(--sky);
  }

  .seat-tags {
    position: relative;
    z-index: 2;
    display: flex;
    gap: 3px;
    flex-wrap: wrap;
    justify-content: center;
  }

  /* Over the plaque, not under it: the line runs right below the row, and a tag there would hide an open end. */
  .at-row .seat-tags {
    position: absolute;
    bottom: calc(100% - 1px);
    left: 50%;
    transform: translateX(-50%);
  }

  /* The games' own tags come in through a snippet, out of reach of scoped styles. */
  .seat-tags :global(.tag) {
    font-size: 10.5px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 5px;
    background: rgb(var(--lo) / 0.75);
    color: var(--text);
    white-space: nowrap;
  }

  .seat-tags :global(.tag.gold) {
    background: var(--gold);
    color: #3b2604;
  }

  .seat-tags .auto {
    color: var(--gold);
  }

  .tag.clock.low,
  .my-clock.low {
    background: rgb(240 71 91 / 0.2);
    color: #ffd0d6;
  }

  .my-clock {
    font-size: 14px;
    font-weight: 700;
    padding: 4px 10px;
    border-radius: 99px;
    background: rgb(var(--lo) / 0.5);
  }

  /* ----- The status cluster. Each game writes its own inside. ----- */
  .arena :global(.counter) {
    position: absolute;
    z-index: 2;
    left: 12%;
    bottom: 22%;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 6px 12px 6px 10px;
    border: 0;
    border-radius: 12px;
    background: var(--counter-bg);
    color: var(--counter-ink);
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.15;
  }

  .arena :global(.counter strong) {
    font-size: 24px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.02em;
  }

  .arena :global(.counter.last) {
    left: auto;
    right: 12%;
    min-height: 34px;
    cursor: pointer;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  /* With nobody at the sides, the corners below the felt are free. */
  .row :global(.counter) {
    left: 0;
    bottom: -8px;
  }

  /* ----- A panel over the middle: the bidding, the last trick. The taunt tray opens in the same spot. ----- */
  .arena :global(.insp) {
    position: absolute;
    z-index: 6;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(400px, calc(100% - 16px));
    padding: 12px;
    font-size: 13px;
  }

  /* ---------- Hand ---------- */
  .hand-zone {
    container: hand / inline-size;
    margin-top: 22px;
    touch-action: manipulation;
  }

  .action-bar {
    min-height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    text-align: center;
  }

  .hint {
    min-width: 0;
    color: var(--muted);
    font-size: 14.5px;
    line-height: 1.3;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }

  .hint.mine {
    color: var(--text);
    font-weight: 600;
  }

  .action-bar :global(.act) {
    flex: none;
    max-width: 60%;
    gap: 0;
  }

  /* ---------- Side ---------- */
  .side {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding-top: 44px;
  }

  .side-panel {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    border-radius: 18px;
  }

  .side-links {
    display: flex;
    gap: 4px;
    border-top: 1px solid var(--border);
    padding-top: 10px;
    margin-top: 2px;
  }

  .side-links > * {
    flex: 1;
    text-align: center;
    padding: 6px 4px;
    border: 0;
    border-radius: 8px;
    background: none;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
    text-decoration: none;
    cursor: pointer;
  }

  .side-links > :hover {
    color: var(--text);
    background: rgb(var(--hi) / 0.05);
  }

  .small {
    font-size: 12.5px;
  }

  .prefs {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 8px;
  }

  @media (max-width: 1080px) {
    .layout {
      grid-template-columns: minmax(0, 1fr);
    }

    .side {
      padding-top: 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      align-items: start;
    }
  }

  @media (max-width: 640px) {
    .layout {
      padding-top: 10px;
      gap: 16px;
    }

    .arena {
      height: 330px;
    }

    /* The tiles need the room more than the cards do: as tall as the phone allows with your hand still in view. */
    /* The name and the chips share a line here, which leaves room for the tags over the plaques. */
    .rows .statusbar,
    .rows .chips {
      flex-wrap: nowrap;
    }

    .rows .chips {
      flex: none;
    }

    .arena.row {
      height: clamp(318px, calc(100svh - 302px), 480px);
      margin-top: 13px;
    }

    .felt {
      inset: 30px 34px 26px;
    }

    .row .felt {
      inset: 30px 0 34px;
      border-radius: 26px;
    }

    .row .center {
      inset: 44px 8px 12px;
    }

    .top-row {
      top: -6px;
      inset-inline: 0;
      gap: 4px;
    }

    .arena :global(.counter) {
      left: -2px;
      bottom: -2px;
      padding: 5px 9px 5px 8px;
    }

    .arena :global(.counter strong) {
      font-size: 20px;
    }

    .arena :global(.counter.last) {
      right: -2px;
    }

    .act-long {
      display: none;
    }

    .hand-zone {
      margin-top: 28px;
    }

    /* Narrow tables stack each plaque: avatar over name and score. */
    .plaque {
      flex-direction: column;
      gap: 1px;
      padding: 3px 8px 4px;
      max-width: 92px;
      border-radius: 16px;
    }

    .plaque-text {
      align-items: center;
      max-width: 100%;
    }

    .seat-name {
      max-width: 76px;
      font-size: 12px;
    }

    /* Its own limit too, or a long name stretches it well past what's cut short inside, and squeezes the others. */
    .seat.at-row {
      max-width: 102px;
    }

    .at-row .plaque-text {
      max-width: min(84px, 100%);
    }

    .seat.at-top {
      top: -6px;
    }

    .seat.at-bottom {
      top: calc(100% - 64px);
    }

    /* Yours lies flat under the tiles, so it takes none of their room. */
    .row .at-bottom {
      top: calc(100% - 40px);
    }

    .row .at-bottom .plaque {
      flex-direction: row;
      gap: 6px;
      padding: 1px 12px 1px 1px;
      max-width: 150px;
      border-radius: 99px;
    }

    .row .at-bottom .plaque-text {
      align-items: flex-start;
    }

    .seat.at-left,
    .seat.at-right {
      top: calc(50% - 40px);
    }

    .seat.at-left {
      left: -4px;
    }

    .seat.at-right {
      right: -4px;
    }

    .game-name {
      font-size: 18px;
    }
  }

  /* A phone on its side: the same plan as Table.svelte's. The table fills the screen, your hand runs along its
     bottom edge, your plaque to its left, the hint and button to its right. Keep in step with SIDEWAYS in
     src/lib/phones.ts; src/lib/phones.test.ts checks. */
  @media (orientation: landscape) and (max-height: 500px) and (min-width: 540px) {
    .layout {
      --pad: clamp(8px, 5svh - 6px, 16px);
      padding-top: var(--pad);
    }

    .main {
      --hc: clamp(52px, min(19svh, 8vw), 80px);
      --band: calc(var(--hc) * 0.7 + 18px);
      gap: 0;
    }

    .statusbar {
      height: 36px;
      margin-bottom: -36px;
      padding-top: 6px;
      align-items: flex-start;
      flex-wrap: nowrap;
      pointer-events: none;
    }

    .title {
      max-width: calc(50% - 164px);
      gap: 6px;
    }

    .title :global(.chat-btn) {
      order: -1;
    }

    .game-name {
      font-size: 16px;
    }

    .chips {
      max-width: calc(50% - 164px);
      justify-content: flex-end;
      gap: 4px;
    }

    .chips :global(.badge) {
      height: 20px;
      background: var(--counter-bg);
    }

    .chips .sky,
    .chips .num {
      display: none;
    }

    .arena,
    .arena.row {
      height: calc(100svh - 2 * var(--pad) - env(safe-area-inset-bottom, 0px));
    }

    .felt,
    .row .felt {
      --tw: min(124px, (100cqh - 64px - var(--band)) / 2.75);
      inset: 26px 52px 0;
    }

    .row .felt {
      inset: 26px 0 0;
    }

    .center {
      inset: 22px 0 var(--band);
    }

    .row .center {
      inset: 25px 14px calc(var(--band) + 4px);
    }

    .msg {
      bottom: 6%;
      max-width: min(240px, 100% - 264px);
    }

    .arena :global(.counter) {
      left: 0;
      bottom: calc(var(--band) + 35px);
      padding: 4px 9px;
    }

    .arena :global(.counter.last) {
      left: auto;
      right: 0;
      bottom: calc(var(--band) + 44px);
    }

    /* The line needs the whole felt, so here it has the top corner, and the chips go under it. */
    .row :global(.counter) {
      inset: 4px 0 auto auto;
      padding: 3px 9px;
      line-height: 1.2;
    }

    .row :global(.counter strong) {
      font-size: 15px;
    }

    .rows .chips {
      margin-top: 42px;
    }

    .plaque,
    .row .at-bottom .plaque {
      flex-direction: row;
      gap: 6px;
      padding: 2px 10px 2px 2px;
      max-width: 150px;
      border-radius: 99px;
    }

    .plaque-text {
      align-items: flex-start;
    }

    .seat-name {
      max-width: 96px;
    }

    .seat-avatar {
      --av: 30px;
    }

    .seat.at-top {
      top: 6px;
    }

    /* Between the game's name and its chips, which have the corners. */
    .top-row {
      top: 9px;
      inset-inline: calc(50% - 160px);
      gap: 6px;
      justify-content: center;
    }

    .seat.at-row {
      max-width: none;
    }

    .at-row .plaque-text {
      max-width: 96px;
    }

    /* Four along the top need more of the edge than the game's name does. */
    .many .top-row {
      inset-inline: calc(50% - 210px);
    }

    .many .title,
    .many .chips {
      max-width: calc(50% - 214px);
    }

    .seat.at-left,
    .seat.at-right {
      top: max(56px, (100% - var(--band)) / 2 - 50px);
    }

    .seat.at-bottom,
    .row .at-bottom {
      top: auto;
      bottom: 4px;
      left: 0;
      transform: none;
      flex-direction: column-reverse;
      align-items: flex-start;
    }

    .seat.at-bottom .seat-tags {
      max-width: 112px;
      flex-wrap: wrap-reverse;
      justify-content: flex-start;
    }

    .hand-zone {
      position: relative;
      height: var(--band);
      margin-top: calc(-1 * var(--band));
      margin-bottom: calc(var(--pad) + env(safe-area-inset-bottom, 0px));
      padding: 0 calc(27% + 12px) 0 126px;
    }

    .action-bar {
      position: absolute;
      right: 0;
      bottom: 4px;
      max-width: 27%;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
      padding: 5px;
      border-radius: 14px;
      background: var(--counter-bg);
    }

    .hint {
      font-size: 12.5px;
    }

    .action-bar :global(.act) {
      max-width: 100%;
    }

    .act-long {
      display: none;
    }
  }
</style>
