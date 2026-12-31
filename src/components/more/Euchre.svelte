<!-- The live Euchre page. -->
<script lang="ts">
  import { finishEuchre, predictEuchre } from '../../lib/euchre-client';
  import type { GameView } from '../../lib/types';
  import EuchreResult from './EuchreResult.svelte';
  import EuchreTable from './EuchreTable.svelte';
  import type { Kit } from './kit';
  import Shell from './Shell.svelte';

  let { initial }: { initial: GameView } = $props();

  const kit: Kit = { Table: EuchreTable, Result: EuchreResult, predict: predictEuchre, finish: finishEuchre, holdMs: 1800, alert: 'The table is waiting on you ♠' };
</script>

<Shell {initial} {kit} />
