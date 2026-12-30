<script lang="ts" module>
  // Where the pips go on a half, on a 3 by 3 grid numbered 0 to 8 from the top left (as in Domino.astro).
  const GRID = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
  const dot = (cx: number, cy: number) => `M${cx - 9} ${cy}a9 9 0 1 0 18 0 9 9 0 1 0-18 0`;
  /** All the pips of a tile as one path, standing up, its first half on top. */
  const pips = (tile: string) =>
    [0, 1].map((i) => GRID[Number(tile[i])].map((p) => dot(26 + (p % 3) * 24, 26 + Math.floor(p / 3) * 24 + i * 100)).join('')).join('');
  export const tileName = (tile: string) => (tile[0] === tile[1] ? `double ${tile[0]}` : `${tile[0]}-${tile[1]}`);
</script>

<script lang="ts">
  /** One domino standing up, its smaller half on top. Its colours are the card stock's. Whatever holds it turns it. */
  let { tile, label = true }: { tile: string; label?: boolean } = $props();
</script>

<svg class="tile" viewBox="0 0 100 200" role={label ? 'img' : undefined} aria-label={label ? tileName(tile) : undefined} aria-hidden={!label}>
  <rect x="1.5" y="1.5" width="97" height="197" rx="15" />
  <path class="bar" d="M14 100H86" />
  <path d={pips(tile)} />
</svg>

<style>
  .tile {
    display: block;
    width: 100%;
    height: 100%;
    fill: #1d1b19;
  }

  rect {
    fill: var(--card-face);
    stroke: rgb(0 0 0 / 0.28);
    stroke-width: 3;
  }

  .bar {
    stroke: rgb(29 27 25 / 0.35);
    stroke-width: 4;
    stroke-linecap: round;
  }
</style>
