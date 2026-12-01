<svelte:options css="injected" />

<script lang="ts">
  /**
   * Birthday mode's party (birthday.ts on the server): one burst of confetti and a banner when a table with a
   * birthday opens. Loaded only at such a table, and gone again in a few seconds. Nothing loops.
   */
  import { onMount } from 'svelte';

  let { name }: { name: string } = $props();

  const COLOURS = ['#e5383b', '#ffc531', '#2fd08a', '#4aa3ff', '#ff6b4a', '#b07cff', '#f3ede2'];
  // A fixed little scatter, so it needs no randomness: the same pieces, falling at different paces.
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pieces = Array.from({ length: 64 }, (_, i) => ({
    x: next() * 100,
    w: 6 + next() * 6,
    h: 9 + next() * 8,
    dx: (next() - 0.5) * 30,
    turn: (next() - 0.5) * 1440,
    ms: 2600 + next() * 1800,
    delay: next() * 700,
    colour: COLOURS[i % COLOURS.length],
    round: i % 5 === 0,
  }));

  let confetti = $state(false);
  let banner = $state(true);
  onMount(() => {
    confetti = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t1 = setTimeout(() => (confetti = false), 5400);
    const t2 = setTimeout(() => (banner = false), 7000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  });
</script>

{#if confetti}
  <div class="confetti" aria-hidden="true">
    {#each pieces as p, i (i)}
      <span
        data-overlay="confetti"
        class:round={p.round}
        style={`left: ${p.x}%; width: ${p.w}px; height: ${p.round ? p.w : p.h}px; background: ${p.colour}; --dx: ${p.dx}vw; --turn: ${p.turn}deg; animation-duration: ${p.ms}ms; animation-delay: ${p.delay}ms`}
      ></span>
    {/each}
  </div>
{/if}
{#if banner}
  <div class="banner" role="status"><span aria-hidden="true">🎂</span> Happy birthday, <strong>{name}</strong>! <span aria-hidden="true">🎉</span></div>
{/if}

<style>
  .confetti {
    position: fixed;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    z-index: 60;
  }

  .confetti span {
    position: absolute;
    top: -24px;
    border-radius: 2px;
    opacity: 0;
    animation-name: fall;
    animation-timing-function: cubic-bezier(0.3, 0.2, 0.6, 1);
    animation-fill-mode: both;
  }

  .confetti .round {
    border-radius: 50%;
  }

  @keyframes fall {
    0% {
      opacity: 1;
      transform: translate3d(0, 0, 0) rotate(0deg);
    }
    85% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      transform: translate3d(var(--dx), 105vh, 0) rotate(var(--turn));
    }
  }

  .banner {
    position: fixed;
    left: 50%;
    top: calc(env(safe-area-inset-top, 0px) + 76px);
    z-index: 61;
    max-width: calc(100vw - 32px);
    padding: 10px 18px;
    border-radius: 999px;
    background: var(--gold);
    color: #2a1a02;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    box-shadow: 0 12px 30px -10px rgb(0 0 0 / 0.7);
    pointer-events: none;
    transform: translateX(-50%);
    animation: pop 7s var(--ease) both;
  }

  @keyframes pop {
    0% {
      opacity: 0;
      transform: translate(-50%, -12px) scale(0.9);
    }
    6%,
    90% {
      opacity: 1;
      transform: translate(-50%, 0) scale(1);
    }
    100% {
      opacity: 0;
      transform: translate(-50%, -6px) scale(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .banner {
      animation: none;
    }
  }
</style>
