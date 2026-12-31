<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { dominoBoard, dominoLines, wentBack, wouldScore } from '../../lib/dominoes-client';
  import { layoutLine, spread } from '../../lib/domino-layout';
  import type { DominoRules, Place, Tile as TileId } from '../../lib/engine/dominoes/types';
  import { fly, scale } from '../../lib/motion';
  import { createSayer, createWatcher } from '../../lib/say.svelte';
  import type { PlayerView } from '../../lib/types';
  import Frame from './Frame.svelte';
  import type { TableUi } from './kit';
  import Tile, { tileName } from './Tile.svelte';

  let { ui }: { ui: TableUi } = $props();

  const view = $derived(ui.view);
  const b = $derived(dominoBoard(view)!);
  const rules = $derived(view.rules as DominoRules);
  const me = $derived(view.me.seat);
  const n = $derived(view.players.length);
  const nameOf = (seat: number) => (seat === me ? 'You' : (view.players[seat]?.name ?? ''));
  const manual = $derived(view.tools?.botMode === 'manual');
  // Once your tile has won the game nobody is on turn, though the server hasn’t said so yet.
  const over = $derived(!view.toAct.length);
  const myTurn = $derived(!ui.ended && !over && me !== null && b.turn === me && !view.players[me]?.autopilot);
  const moves = $derived(b.handNumber * 100 + b.line.length + (28 - b.boneyard) + (b.recent.at(-1)?.type === 'pass' ? 1 : 0));

  // ----- What just happened, said over the felt; and whether the newest tile slides in.
  const watcher = createWatcher();
  const sayer = createSayer();
  let prev = untrack(() => b);
  let live = $state(false);
  $effect.pre(() => {
    const v = view.version;
    untrack(() => (live = watcher.saw(v)));
  });
  $effect(() => {
    const next = b;
    untrack(() => {
      if (next === prev) return;
      const lines = live ? dominoLines(prev, next, nameOf, me) : [];
      // A new hand, or a move taken back: what was said isn't so any more.
      if (prev.handNumber !== next.handNumber || wentBack(prev, next)) sayer.hush();
      else if (ui.ended) sayer.finish(...lines);
      else sayer.say(...lines);
      prev = next;
    });
  });
  onMount(() => {
    const back = () => !document.hidden && watcher.back();
    document.addEventListener('visibilitychange', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      sayer.hush();
    };
  });

  // ----- The line. Where each tile goes comes from the room there is, so it's drawn once that's been measured.
  let width = $state(0);
  let height = $state(0);
  const layout = $derived(width && height ? layoutLine(b.line, b.open, width, height, { maxUnit: width < 480 ? 30 : 36, margin: 4, spinner: rules.spinner }) : null);
  const at = (s: { x: number; y: number }, turn = 0) => `transform: translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -50%) rotate(${turn}deg)`;

  // ----- Playing. A tile with one place to go is played like a card: straight away with a mouse, or a tap to pick it
  // and a second to play it. With more than one, the places light up on the table and you tap one.
  let picked = $state<TileId | null>(null);
  const key = $derived(`${b.handNumber}:${b.line.length}:${myTurn}`);
  $effect(() => {
    void key;
    picked = null;
  });
  const placesOf = (tile: TileId): Place[] => (myTurn ? (b.legal.find((l) => l.tile === tile)?.places ?? []) : []);
  const places = $derived(picked ? placesOf(picked) : []);
  const pays = (tile: TileId, p: Place) => wouldScore(b, tile, p, rules);
  /** The places to tap for the picked tile, each with what it would score. */
  const goals = $derived.by(() => {
    if (!picked || !layout || places.length < 2) return [];
    const spots = places.flatMap((place) => {
      const spot = layout.open.find((o) => o.on === place.on && o.exit === place.exit);
      const points = pays(picked!, place);
      return spot ? [{ x: spot.x, y: spot.y, place, points, wide: points ? 30 + 9 * String(points).length : 32 }] : [];
    });
    return spread(spots, width, height);
  });
  const finePointer = typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  function play(tile: TileId, { on, exit }: Place) {
    if (ui.busy) return;
    picked = null;
    ui.act({ type: 'move', move: { type: 'play', tile, on, exit } });
  }
  function tap(tile: TileId) {
    const to = placesOf(tile);
    if (ui.busy || !to.length) return;
    if (to.length === 1 && (finePointer || picked === tile)) play(tile, to[0]);
    else picked = picked === tile ? null : tile;
  }

  const hint = $derived.by(() => {
    if (ui.ended) return 'That’s the hand.';
    if (me === null) return 'You are watching this game.';
    if (over) return b.myHand.length ? 'That’s the game!' : 'You’re out!';
    if (myTurn) {
      if (b.stuck) return b.stuck === 'draw' ? 'Nothing fits, so you draw…' : `Nothing fits${rules.draw ? ' and there’s nothing left to draw' : ''}, so you pass…`;
      if (picked && places.length > 1) return `Where does the ${tileName(picked)} go? Tap a spot on the table.`;
      if (picked) return `Tap the ${tileName(picked)} again to play it.`;
      if (!b.line.length) return 'You lead. Play any tile.';
      return b.drew.length ? `You drew ${b.drew.length}. Now you can play.` : 'Your turn.';
    }
    if (manual) return `${nameOf(b.turn)} is up. Move for them in the playtest tools.`;
    return `Waiting for ${nameOf(b.turn)} to play…`;
  });

  // ----- Your hand: one row while the tiles stay big enough to read, then two or three.
  const rows = $derived(b.myHand.length <= 8 ? 1 : b.myHand.length <= 18 ? 2 : 3);
  const perRow = $derived(Math.max(5, Math.ceil(b.myHand.length / rows)));
  /** A new tile comes from the side of whoever played it. */
  const from = $derived((b.line.at(-1)?.seat ?? 0) === me ? 70 : -70);
</script>

{#snippet felt()}
  <div class="board" bind:clientWidth={width} bind:clientHeight={height}>
    {#if layout}
      {#each b.line as p, i (p.tile)}
        {@const spot = layout.tiles[i]}
        <!-- The slide is inside the turn, so it's turned back to come straight up or down the screen. -->
        {@const turned = (spot.turn * Math.PI) / 180}
        <div class="put" style={`--u: ${layout.unit}px; ${at(spot, spot.turn)}`} class:newest={i === b.line.length - 1}>
          <div class="in" in:fly={{ x: from * Math.sin(turned), y: from * Math.cos(turned), duration: live ? 260 : 0 }}><Tile tile={p.tile} /></div>
        </div>
      {/each}
      {#each goals as g (`${g.place.on}.${g.place.exit}`)}
        <!-- Only points get a number: a bare pip count would look like a score. -->
        <button
          class="goal num"
          style={at(g)}
          aria-label={`On the ${tileName(b.line[g.place.on].tile)}${g.points ? `, for ${g.points}` : ''}`}
          disabled={ui.busy}
          onclick={() => play(picked!, g.place)}
        >
          <span in:scale={{ start: 0.7, duration: 140 }}>{g.points ? `+${g.points}` : ''}</span>
        </button>
      {/each}
    {/if}
    {#if !b.line.length}
      <div class="lead"><strong>{nameOf(b.leader)} {b.leader === me ? 'lead' : 'leads'}</strong><span>Any tile opens the hand</span></div>
    {/if}
  </div>
{/snippet}

{#snippet corner()}
  {#if rules.scoring !== 'none' || rules.draw}
    <div class="counter">
      <div class="tally">
        {#if rules.scoring !== 'none'}<span title="What the open ends add up to">Ends <strong class="num">{b.total}</strong></span>{/if}
        {#if rules.draw}<span title="Tiles left to draw">To draw <strong class="num">{b.boneyard}</strong></span>{/if}
      </div>
    </div>
  {/if}
{/snippet}

{#snippet beside(p: PlayerView)}
  <span class="count" class:low={b.counts[p.seat] === 1} title={`${b.counts[p.seat]} ${b.counts[p.seat] === 1 ? 'tile' : 'tiles'} left`}><i></i>{b.counts[p.seat]}</span>
{/snippet}

{#snippet action()}
  {#if picked && places.length === 1}
    {@const points = pays(picked, places[0])}
    <button class="btn btn-primary act" disabled={ui.busy} onclick={() => play(picked!, places[0])}>Play it{points ? ` for ${points}` : ''}</button>
  {/if}
{/snippet}

{#snippet hand()}
  <div class="hand tiles" style={`--per: ${perRow}; --all: ${Math.max(1, b.myHand.length)}`}>
    {#each b.myHand as tile (tile)}
      {@const to = placesOf(tile)}
      {@const can = to.length > 0}
      <!-- With more than one place to go, each spot on the table says what it's worth. -->
      {@const points = to.length === 1 ? pays(tile, to[0]) : 0}
      <button
        class="mine"
        class:picked={picked === tile}
        class:dimmed={myTurn && !b.stuck && !can}
        class:fresh={b.drew.includes(tile)}
        aria-pressed={picked === tile}
        aria-label={`${tileName(tile)}${points ? `, for ${points}` : ''}`}
        title={points ? `Scores ${points}` : undefined}
        disabled={ui.busy || !can}
        onclick={() => tap(tile)}
        in:scale={{ start: 0.6, duration: live ? 200 : 0 }}
      >
        <Tile {tile} label={false} />
      </button>
    {/each}
  </div>
{/snippet}

<Frame
  {ui}
  {moves}
  seating="row"
  {hint}
  mine={myTurn}
  line={sayer.now}
  {felt}
  {corner}
  {beside}
  action={picked && places.length === 1 ? action : false}
  {hand}
  ontray={() => (picked = null)}
/>

<style>
  .board {
    position: absolute;
    inset: 0;
  }

  /* Placed by transform alone, so the whole line glides when it's drawn smaller to make room. */
  .put {
    position: absolute;
    left: 0;
    top: 0;
    width: var(--u);
    height: calc(var(--u) * 2);
    transition: transform 0.3s var(--ease);
  }

  .in {
    width: 100%;
    height: 100%;
    border-radius: calc(var(--u) * 0.16);
    box-shadow: 0 2px 5px rgb(0 0 0 / 0.35);
  }

  .newest .in {
    box-shadow:
      0 0 0 2px var(--gold),
      0 2px 8px rgb(0 0 0 / 0.4);
  }

  /* Somewhere the picked tile can go. Bigger to tap than it looks when the tiles are small. */
  .goal {
    position: absolute;
    z-index: 2;
    left: 0;
    top: 0;
    padding: 7px;
    border: 0;
    background: none;
    font: inherit;
    cursor: pointer;
  }

  .goal span {
    display: grid;
    place-items: center;
    min-width: 32px;
    height: 32px;
    padding: 0 7px;
    border: 3px solid var(--gold);
    border-radius: 99px;
    background: #1d1b19;
    color: var(--gold);
    font-size: 14px;
    font-weight: 800;
    box-shadow: 0 4px 14px rgb(0 0 0 / 0.45);
  }

  .goal span:empty {
    background: rgb(29 27 25 / 0.3);
  }

  .goal:hover span {
    background: var(--gold);
    color: #1d1b19;
  }

  .lead {
    height: 100%;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 2px;
    color: var(--felt-ink);
    font-size: 13px;
    text-align: center;
  }

  .lead strong {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 560;
    color: var(--felt-strong);
  }

  /* One over the other, so it's narrow enough for the corners of a phone. */
  .tally {
    display: grid;
    gap: 2px;
  }

  .tally span {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }


  /* How many tiles somebody holds, beside a tiny one. */
  .count {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--muted);
  }

  .count i {
    width: 6px;
    height: 11px;
    border-radius: 1.5px;
    background: linear-gradient(var(--card-face) 45%, rgb(0 0 0 / 0.4) 45% 55%, var(--card-face) 55%);
  }

  .count.low {
    color: var(--gold);
    font-weight: 700;
  }

  .tiles {
    --gap: 6px;
    --dw: min(50px, (100cqi - (var(--per) - 1) * var(--gap)) / var(--per));
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--gap);
    margin-top: 14px;
    min-height: calc(var(--dw) * 2);
  }

  .mine {
    position: relative;
    width: var(--dw);
    height: calc(var(--dw) * 2);
    padding: 0;
    border: 0;
    border-radius: calc(var(--dw) * 0.16);
    background: none;
    cursor: pointer;
    box-shadow: var(--card-shadow);
    transition: transform 0.18s var(--ease);
  }

  .mine:disabled {
    cursor: default;
  }

  .mine.dimmed::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--card-dim);
  }

  .mine.fresh {
    outline: 2px solid var(--mint);
    outline-offset: 1px;
  }

  .mine.picked {
    transform: translateY(-10px);
    outline: 3px solid var(--gold);
    outline-offset: 0;
  }

  @media (hover: hover) {
    .mine:not(:disabled):not(.picked):hover {
      transform: translateY(-6px);
    }
  }

  /* On a phone held sideways your tiles share the bottom strip with your plaque and the button. It's wide and
     low, so they always stand in one row: two would leave each tile too small to tap. */
  @media (orientation: landscape) and (max-height: 500px) and (min-width: 540px) {
    .tiles {
      --gap: 4px;
      --dw: min((var(--band) - 6px) / 2, (100cqi - (var(--all) - 1) * var(--gap)) / var(--all));
      flex-wrap: nowrap;
      margin: 0;
      padding-top: 2px;
      align-content: center;
      min-height: var(--band);
    }
  }
</style>
