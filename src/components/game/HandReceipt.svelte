<!-- Only ever loaded with import(), at a restaurant table, so its code and CSS come in their own chunk. -->
<svelte:options css="injected" />

<script lang="ts">
  import type { HandSummary } from '../../lib/engine/view';
  import { orderUp, receiptLines } from '../../lib/restaurant';
  import type { PlayerView } from '../../lib/types';

  // Restaurant mode's hand result: the hand as a diner check, in place of HandResult's score table.
  // The numbers are the same; it only reads the public summary, so it shows nothing the table didn't see.
  interface Props {
    gameId: string;
    summary: HandSummary;
    players: PlayerView[];
    /** Who played each seat this hand, by seat (HandResult works it out). */
    names: string[];
    /** Your seat, or null for none: then there's no check of your own, only the table's tab. */
    me: number | null;
    /** The table's name, printed at the top like a diner's. */
    table?: string;
  }
  let { gameId, summary, players, names, me, table = '' }: Props = $props();

  const best = $derived(Math.min(...summary.scores));
  // Your own check, unless your seat has changed hands since this hand was played.
  const mine = $derived(me !== null && names[me] === players[me]?.name ? receiptLines(summary, me) : null);
  const served = $derived(orderUp(gameId, summary.number));
  // A real minus sign, as on the rest of the site's −10s.
  const amount = (n: number) => (n < 0 ? `−${-n}` : `${n}`);
  const signed = (n: number) => (n > 0 ? `+${n}` : amount(n));
</script>

<div class="slip">
  <header>
    {#if table}<p class="biz">{table}</p>{/if}
    <p>Hand {summary.number} · {summary.passOffset ? `Passed ${summary.passLabel.toLowerCase()}` : 'No pass'}</p>
  </header>

  {#if served}
    <p class="up">Order up! <span>Hand {summary.number} is served</span></p>
  {/if}

  {#if mine}
    <section aria-labelledby="receipt-mine">
      <h3 id="receipt-mine">Your check</h3>
      <ul>
        {#each mine.lines as line, i}
          {#if line.side && !mine.lines[i - 1]?.side}<li class="sub">Side order: the crib</li>{/if}
          <li class="item" class:side={line.side}>
            <span>{line.label}</span><span class="lead"></span><span class="amt">{amount(line.amount)}</span>
          </li>
        {/each}
      </ul>
      <p class="item total"><span>Your total</span><span class="lead"></span><span class="amt">{signed(mine.total)}</span></p>
    </section>
  {/if}

  <section aria-labelledby="receipt-tab">
    <h3 id="receipt-tab">The table’s tab</h3>
    <table>
      <thead>
        <tr><th>Guest</th><th class="n">Hand</th><th class="n">Total</th></tr>
      </thead>
      <tbody>
        {#each players as p}
          {@const score = summary.scores[p.seat]}
          <tr class:best={score === best}>
            <td>
              <span class="who">
                <span class="nm" title={names[p.seat]}>{names[p.seat]}</span>
                {#if summary.cribWinner === p.seat}<span class="tag" title="Won the crib">Crib</span>{/if}
              </span>
            </td>
            <td class="n" class:pts={score > 0} class:good={score < 0}>{signed(score)}</td>
            <td class="n">{amount(p.score)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </section>

  <p class="bye">Thanks, come again</p>
</div>

<style>
  /* A paper slip in CSS alone: cream stock, typewriter-ish figures, dashed rules and torn edges. */
  .slip {
    --paper: #f7f1e3;
    --ink: #2b2520;
    --ink-faint: #75695b;
    --rule: 1px dashed rgb(43 37 32 / 0.35);
    --tooth: 6px;
    position: relative;
    /* Receipt-narrow on a wide or sideways screen; the dialog's full width on an upright phone. */
    align-self: center;
    width: 100%;
    max-width: 380px;
    margin: var(--tooth) 0;
    padding: 14px 16px;
    background: var(--paper);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: 13px;
    font-weight: 500;
    line-height: 1.45;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  /*
   * Torn edges: a row of paper triangles, points out, just past the top and bottom. Each overlaps the
   * slip by a pixel so no seam shows between them.
   */
  .slip::before,
  .slip::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    height: calc(var(--tooth) + 1px);
    background: conic-gradient(from -45deg at bottom, var(--paper) 90deg, #0000 0) 0 0 / calc(2 * var(--tooth)) 100%;
  }

  .slip::before {
    bottom: calc(100% - 1px);
    rotate: 180deg;
  }

  .slip::after {
    top: calc(100% - 1px);
  }

  header {
    text-align: center;
    color: var(--ink-faint);
    padding-bottom: 10px;
    border-bottom: var(--rule);
  }

  .biz {
    color: var(--ink);
    font-size: 15px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    overflow-wrap: anywhere;
  }

  .up {
    text-align: center;
    color: #b3261e;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    padding: 6px 0;
    border: 1px solid currentColor;
    border-radius: 4px;
  }

  .up span {
    display: block;
    font-size: 12px;
    letter-spacing: 0.04em;
    text-transform: none;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-bottom: 10px;
    border-bottom: var(--rule);
  }

  h3 {
    font: inherit;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-faint);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* Label, dotted leader, amount. The label may wrap; the amount always stays on the right. */
  .item {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }

  .item span:first-child {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .lead {
    flex: 1 1 1ch;
    min-width: 1ch;
    border-bottom: 2px dotted rgb(43 37 32 / 0.3);
  }

  .amt {
    flex-shrink: 0;
    min-width: 3ch;
    text-align: right;
  }

  .sub {
    margin-top: 4px;
    color: var(--ink-faint);
  }

  .side {
    padding-left: 2ch;
  }

  .total {
    margin-top: 4px;
    padding-top: 6px;
    border-top: var(--rule);
    font-size: 15px;
  }

  /* A fixed layout, so a long name is cut short rather than pushing the numbers off the slip. */
  table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
  }

  th {
    font-weight: inherit;
    text-align: left;
    color: var(--ink-faint);
  }

  th,
  td {
    padding: 3px 4px;
  }

  .n {
    width: 6ch;
    text-align: right;
    white-space: nowrap;
  }

  /* Season totals can run to five figures, or below zero. */
  th.n:last-child {
    width: 8ch;
  }

  .who {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
  }

  .nm {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .tag {
    flex-shrink: 0;
    font-size: 11px;
    padding: 0 4px;
    border: 1px solid currentColor;
    border-radius: 3px;
    color: var(--ink-faint);
  }

  /* The best hand, marked like a highlighter on the paper. */
  tr.best td {
    background: rgb(47 208 138 / 0.22);
  }

  .pts {
    color: #b3261e;
  }

  .good {
    color: #17714a;
  }

  .bye {
    text-align: center;
    color: var(--ink-faint);
  }
</style>
