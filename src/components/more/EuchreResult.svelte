<script lang="ts">
  import { SUIT_NAME, SUIT_SYMBOL } from '../../lib/engine/cards';
  import type { EuchreSummary } from '../../lib/engine/euchre/types';
  import type { GameView } from '../../lib/types';
  import { signed } from '../../lib/ui';
  import TrickCards from '../game/TrickCards.svelte';
  import type { Round } from './kit';

  let { view, round, names }: { view: GameView; round: Round; names: string[] } = $props();

  const s = $derived(round as EuchreSummary);
  const me = $derived(view.me.seat);
  const who = (seat: number) => (seat === me ? 'You' : names[seat]);
  const toWhom = (seat: number) => (seat === me ? 'you' : names[seat]);
  const pairs = $derived([0, 1].map((side) => ({ side, seats: [side, side + 2], tricks: s.tricksWon[side] + s.tricksWon[side + 2] })));
  const makers = $derived([s.maker, (s.maker + 2) % 4]);
  const headline = $derived(
    s.result === 'euchred'
      ? `${s.maker === me ? 'You were' : `${names[s.maker]} was`} euchred!`
      : s.result === 'alone'
        ? `${who(s.maker)} took all five alone!`
        : s.result === 'march'
          ? 'All five tricks!'
          : `${who(s.maker)} made it`,
  );
</script>

<div>
  <span class="eyebrow">Hand {s.number} · {SUIT_NAME[s.trump]} {SUIT_SYMBOL[s.trump]}&#xFE0E; were trump</span>
  <h2 class="display">{headline}</h2>
  <p class="muted">
    {who(s.maker)} named trump{s.alone ? ' and went alone' : ''}. {s.points} {s.points === 1 ? 'point' : 'points'} to {toWhom(s.winners[0])} and {toWhom(s.winners[1])}.
  </p>
</div>

<div class="table-wrap">
  <table class="data">
    <thead><tr><th>Pair</th><th>Tricks</th><th>Hand</th><th>Total</th></tr></thead>
    <tbody>
      {#each pairs as p (p.side)}
        <tr class:best={s.scores[p.side] > 0}>
          <td>
            <span class="pair">
              {#each p.seats as seat (seat)}<span class="nm" title={names[seat]}>{who(seat)}</span>{/each}
              {#if makers.includes(p.side)}<span class="badge">Called it</span>{/if}
            </span>
          </td>
          <td>{p.tricks}</td>
          <td><strong>{signed(s.scores[p.side])}</strong></td>
          <td><strong>{view.players[p.side].score}</strong></td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<div class="pile">
  <span><strong>Final trick</strong><br /><span class="faint small">{who(s.finalTrick.winner ?? 0)} took it</span></span>
  <TrickCards plays={s.finalTrick.plays} winner={s.finalTrick.winner} names={names.map((_, seat) => who(seat))} />
</div>

<style>
  .pair {
    display: grid;
    justify-items: start;
    gap: 2px;
  }

  .pile {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .small {
    font-size: 13px;
  }
</style>
