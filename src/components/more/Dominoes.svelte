<!-- The live Dominoes page. -->
<script lang="ts">
  import { finishDominoes, predictDominoes } from '../../lib/dominoes-client';
  import type { GameView } from '../../lib/types';
  import DominoResult from './DominoResult.svelte';
  import DominoTable from './DominoTable.svelte';
  import type { Kit } from './kit';
  import Shell from './Shell.svelte';

  let { initial }: { initial: GameView } = $props();

  // The last tile stays up long enough to see it and read what it scored.
  const kit: Kit = { Table: DominoTable, Result: DominoResult, predict: predictDominoes, finish: finishDominoes, holdMs: 2400, alert: 'The table is waiting for your tile.' };
</script>

<Shell {initial} {kit} />
