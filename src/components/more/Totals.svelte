<script lang="ts">
  import type { DominoRules } from '../../lib/engine/dominoes/types';
  import { KINDS, placesOf } from '../../lib/kinds';
  import type { GameView } from '../../lib/types';
  import { signed } from '../../lib/ui';
  import Avatar from '../Avatar.svelte';

  /** The standings at a game where the highest total wins. Partners share a row. */
  let { view }: { view: GameView } = $props();

  const wins = $derived(KINDS[view.kind ?? 'hearts'].wins);
  const limit = $derived(view.settings.scoreLimit);
  // A tile can win a game of Dominoes in the middle of a hand.
  const atOnce = $derived(view.kind === 'dominoes' && (view.rules as DominoRules).scoring !== 'none');
  const rows = $derived.by(() => {
    const places = placesOf(view.players.map((p) => p.score), wins, !!view.teams);
    const groups = view.teams ?? view.players.map((p) => [p.seat]);
    return groups
      .map((seats) => ({
        key: seats[0],
        players: seats.map((s) => view.players[s]),
        place: places[seats[0]],
        score: view.players[seats[0]].score,
        last: view.round?.scores[seats[0]] ?? null,
        mine: view.me.seat !== null && seats.includes(view.me.seat),
      }))
      .sort((a, b) => a.place - b.place || a.key - b.key);
  });
</script>

<ol class="standings">
  {#each rows as r (r.key)}
    <li class:me={r.mine} class:lead={r.place === 1 && view.handsPlayed > 0}>
      <span class="rank num">{r.place}</span>
      <span class="faces">
        {#each r.players as p (p.userId)}<Avatar name={p.name} seed={p.username} isBot={p.isBot} src={p.avatar} size={26} />{/each}
      </span>
      <span class="name">
        {#each r.players as p (p.userId)}<span class="name-text" title={p.name}>{p.name}</span>{/each}
        {#if limit}<span class="bar"><span style={`width: ${Math.max(0, Math.min(100, (100 * r.score) / limit))}%`}></span></span>{/if}
      </span>
      <span class="delta num" class:up={!!r.last}>{r.last === null ? '' : signed(r.last)}</span>
      <strong class="total num">{r.score}</strong>
    </li>
  {/each}
</ol>
{#if limit}<p class="limit faint">First to {limit} wins{atOnce ? ', and the game ends right there' : ''}.</p>{/if}

<style>
  .standings {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  li {
    display: grid;
    grid-template-columns: 18px auto minmax(0, 1fr) auto 40px;
    align-items: center;
    gap: 10px;
    padding: 7px 8px;
    border-radius: 10px;
    font-size: 14px;
  }

  li.me {
    background: rgb(var(--hi) / 0.04);
  }

  .rank {
    color: var(--faint);
    font-weight: 700;
    font-size: 12px;
    text-align: center;
  }

  li.lead .rank {
    color: var(--gold);
  }

  .faces {
    display: grid;
    gap: 3px;
  }

  .name {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .name-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bar {
    display: block;
    height: 3px;
    border-radius: 2px;
    background: rgb(var(--hi) / 0.07);
    overflow: hidden;
  }

  .bar span {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, var(--mint), var(--gold));
  }

  .delta {
    font-size: 12px;
    color: var(--faint);
  }

  .delta.up {
    color: var(--mint);
  }

  .total {
    text-align: right;
    font-size: 15px;
  }

  .limit {
    font-size: 12px;
    text-align: center;
  }
</style>
