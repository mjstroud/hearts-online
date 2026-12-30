<!-- Only ever loaded with import(), so its CSS comes in its own JS chunk rather than on every game page. -->
<svelte:options css="injected" />

<script lang="ts">
  import type { Card } from '../../lib/engine/cards';
  import { dominoBoard } from '../../lib/dominoes-client';
  import type { DominoRules } from '../../lib/engine/dominoes/types';
  import { fits } from '../../lib/engine/dominoes/line';
  import type { BotMode, BotSpeed, GameAction, GameView } from '../../lib/types';
  import PlayingCard from '../PlayingCard.svelte';
  import Tile, { tileName } from './Tile.svelte';

  /** The playtest tools at any table but Hearts: everyone's hand, moves for any seat, the cats' speed, and undo. */
  interface Props {
    view: GameView;
    act: (a: GameAction) => Promise<boolean>;
    busy: boolean;
  }
  let { view, act, busy }: Props = $props();

  const tools = $derived(view.tools!);
  const board = $derived(view.board);
  const turn = $derived(board?.turn ?? -1);
  const dominoes = $derived(dominoBoard(view));
  const euchre = $derived(board?.kind === 'euchre' ? board : null);
  const nameOf = (seat: number) => (seat === view.me.seat ? 'You' : (view.players[seat]?.name ?? `Seat ${seat + 1}`));
  const SPEEDS: BotSpeed[] = ['fast', 'normal', 'slow'];
  const MODES: { id: BotMode; label: string }[] = [
    { id: 'auto', label: 'Cats play' },
    { id: 'manual', label: 'I play everyone' },
  ];
  const as = (seat: number, move: object) => act({ type: 'dev:act', seat, move: move as never });

  /** A tile goes wherever it first fits; the table itself is the place to choose between ends. */
  function playTile(seat: number, tile: string) {
    if (!dominoes) return;
    const place = dominoes.line.length ? dominoes.open.find((o) => fits(tile, o.pip)) : { on: -1, exit: 0 };
    if (place) as(seat, { type: 'play', tile, on: place.on, exit: place.exit });
  }
  const canPlay = (tile: string) => !!dominoes && (!dominoes.line.length || dominoes.open.some((o) => fits(tile, o.pip)));
  const stuck = $derived(!!dominoes && turn >= 0 && !!tools.hands[turn]?.length && !tools.hands[turn].some(canPlay));
  const drawable = $derived(!!dominoes && dominoes.boneyard > 0 && (view.rules as DominoRules).draw);

  const playCard = (seat: number, card: Card) => as(seat, { type: euchre?.phase === 'discard' ? 'discard' : 'play', card });
  const suits = ['C', 'D', 'S', 'H'] as const;
</script>

<section class="panel panel-pad tools">
  <div class="spread">
    <h2 class="panel-title">⚗ Playtest tools</h2>
    <button class="btn btn-sm" disabled={busy || !tools.canUndo} onclick={() => act({ type: 'dev:undo' })}>↶ Undo</button>
  </div>
  <div class="row">
    {#each MODES as m (m.id)}
      <button class="btn btn-sm" class:btn-primary={tools.botMode === m.id} aria-pressed={tools.botMode === m.id} disabled={busy} onclick={() => act({ type: 'dev:bots', botMode: m.id })}>{m.label}</button>
    {/each}
    {#each SPEEDS as speed (speed)}
      <button class="btn btn-ghost btn-sm" aria-pressed={tools.speed === speed} disabled={busy} onclick={() => act({ type: 'dev:bots', speed })}>{tools.speed === speed ? '● ' : ''}{speed}</button>
    {/each}
  </div>
  <div class="row">
    <button class="btn btn-sm" disabled={busy} onclick={() => act({ type: 'dev:ai', scope: 'move' })}>AI move</button>
    {#if euchre}<button class="btn btn-sm" disabled={busy} onclick={() => act({ type: 'dev:ai', scope: 'trick' })}>Finish the trick</button>{/if}
    <button class="btn btn-sm" disabled={busy} onclick={() => act({ type: 'dev:ai', scope: 'hand' })}>Finish the hand</button>
  </div>

  {#if stuck}
    <button class="btn btn-sm" disabled={busy} onclick={() => as(turn, { type: drawable ? 'draw' : 'pass' })}>{drawable ? 'Draw' : 'Pass'} for {nameOf(turn)}</button>
  {/if}
  {#if euchre && (euchre.phase === 'order' || euchre.phase === 'call')}
    <div class="row">
      <span class="faint">{nameOf(turn)}:</span>
      <button class="btn btn-sm" disabled={busy} onclick={() => as(turn, { type: 'pass' })}>Pass</button>
      {#if euchre.phase === 'order'}
        <button class="btn btn-sm" disabled={busy} onclick={() => as(turn, { type: 'order' })}>Order up</button>
        <button class="btn btn-sm" disabled={busy} onclick={() => as(turn, { type: 'order', alone: true })}>Order, alone</button>
      {:else}
        {#each suits.filter((s) => s !== euchre.turnedDown) as s (s)}
          <button class="btn btn-sm" disabled={busy} onclick={() => as(turn, { type: 'call', suit: s })}>{{ C: '♣', D: '♦', S: '♠', H: '♥' }[s]}&#xFE0E;</button>
        {/each}
      {/if}
    </div>
  {/if}

  {#each tools.hands as hand, seat (seat)}
    <div class="seat-hand" class:now={seat === turn}>
      <span class="nm">{nameOf(seat)}</span>
      <div class="cards">
        {#each hand as c (c)}
          {#if dominoes}
            <button class="t" aria-label={tileName(c)} disabled={busy || seat !== turn || !canPlay(c)} onclick={() => playTile(seat, c)}><Tile tile={c} label={false} /></button>
          {:else}
            <PlayingCard card={c as Card} width={40} showValue={false} onclick={() => playCard(seat, c as Card)} disabled={busy || seat !== turn || euchre?.phase === 'order' || euchre?.phase === 'call'} />
          {/if}
        {/each}
      </div>
    </div>
  {/each}
</section>

<style>
  .tools {
    display: grid;
    gap: 12px;
    margin-top: 14px;
  }

  .seat-hand {
    display: grid;
    grid-template-columns: 7em minmax(0, 1fr);
    gap: 10px;
    align-items: center;
  }

  .nm {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
  }

  .now .nm {
    color: var(--gold);
    font-weight: 700;
  }

  .cards {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .t {
    width: 26px;
    height: 52px;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
  }

  .t:disabled {
    cursor: default;
    opacity: 0.55;
  }
</style>
