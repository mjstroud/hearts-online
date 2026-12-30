<script lang="ts">
  import { totalsAfter } from '../../lib/dominoes-client';
  import type { DominoRules, DominoSummary } from '../../lib/engine/dominoes/types';
  import type { GameView } from '../../lib/types';
  import { signed } from '../../lib/ui';
  import type { Round } from './kit';
  import Tile from './Tile.svelte';

  let { view, round, names }: { view: GameView; round: Round; names: string[] } = $props();

  const s = $derived(round as DominoSummary);
  const rules = $derived(view.rules as DominoRules);
  const me = $derived(view.me.seat);
  const totals = $derived(totalsAfter(view, s.number));
  const best = $derived(Math.max(...s.scores));
  const who = (seat: number) => (seat === me ? 'You' : names[seat]);
  const bonusLine = $derived.by(() => {
    const mine = s.winner === me;
    if (view.teams) return `${mine ? 'Your' : `${names[s.winner!]}’s`} pair scores ${s.bonus} for the pips the other pair has left.`;
    const other = 1 - s.winner!;
    const from = names.length > 2 ? 'in everyone else’s hands' : `in ${other === me ? 'your' : `${names[other]}’s`} hand`;
    return `${who(s.winner!)} ${mine ? 'score' : 'scores'} ${s.bonus} for the pips left ${from}.`;
  });
</script>

<div>
  <span class="eyebrow">Hand {s.number}</span>
  <h2 class="display">
    {#if s.how === 'out' && s.winner !== null}{who(s.winner)} went out
    {:else if s.how === 'limit' && s.winner !== null}{who(s.winner)} reached the score limit
    {:else if s.winner !== null}Nobody can go. {#if view.teams}{s.winner === me ? 'Your' : `${names[s.winner]}’s`} pair has{:else}{who(s.winner)} {s.winner === me ? 'have' : 'has'}{/if} the fewest pips
    {:else}Nobody can go, and it’s a tie{/if}
  </h2>
  {#if s.bonus > 0 && s.winner !== null}<p class="muted">{bonusLine}</p>
  {:else if s.how === 'limit'}<p class="muted">That ends the game on the spot, so the tiles still in hand score nothing.</p>{/if}
</div>

<div class="table-wrap hand-table">
  <table class="data">
    <thead>
      <tr>
        <th>Player</th>
        {#if rules.scoring !== 'none'}<th>Ends</th>{/if}
        <th>Left over</th>
        <th>Hand</th>
        <th>Total</th>
      </tr>
    </thead>
    <tbody>
      {#each view.players as p (p.seat)}
        <tr class:best={s.scores[p.seat] === best && best > 0}>
          <td><span class="nm" title={names[p.seat]}>{p.seat === me ? 'You' : names[p.seat]}</span></td>
          {#if rules.scoring !== 'none'}<td>{s.played[p.seat] || '·'}</td>{/if}
          <td>
            {#if s.left[p.seat].length}
              <span class="left" title={`${s.pips[p.seat]} pips`}>{#each s.left[p.seat] as t (t)}<i><Tile tile={t} /></i>{/each}<b class="num">{s.pips[p.seat]}</b></span>
            {:else}·{/if}
          </td>
          <td><strong>{signed(s.scores[p.seat])}</strong></td>
          <td><strong>{totals[p.seat]}</strong></td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  /* Everyone's leftover tiles, face up now, wrapping rather than widening the table. */
  .left {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: 3px;
    max-width: 150px;
  }

  .left i {
    width: 14px;
    height: 28px;
  }

  .left b {
    margin-left: 4px;
    color: var(--muted);
  }

  /* All five columns inside a 360px phone, whatever anyone's called. */
  @media (max-width: 520px) {
    .hand-table {
      --nm: 5.5em;
    }

    .hand-table :is(th, td) {
      padding-inline: 6px;
    }

    .hand-table th {
      white-space: normal;
    }

    .left {
      max-width: 74px;
    }
  }
</style>
