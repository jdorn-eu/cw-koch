<script lang="ts">
  import GroupStrip from './GroupStrip.svelte';
  import StatsBar from './StatsBar.svelte';
  import type { TrainingController } from '../state/training.svelte';

  let { controller }: { controller: TrainingController } = $props();
</script>

<section class="training">
  <header class="training-head">
    <div class="training-meta">
      <span class="eyebrow">Stage {String(controller.stage).padStart(2, '0')}</span>
      <strong>{controller.wpm} WPM <span aria-hidden="true">/</span> {controller.toneHz} Hz</strong>
    </div>
    <span class="round-tag">Round {String(controller.roundsCompleted + 1).padStart(2, '0')}</span>
  </header>

  <GroupStrip groups={controller.displayGroups} />

  <StatsBar stats={controller.stats} />

  <div class="input-notice-slot">
    {#if controller.roundEnding}
      <span class="round-end-notice">Finish typing · {controller.roundEndsIn}s</span>
    {:else if controller.inputNotice}
      <span class="input-notice" role="status" aria-live="polite">{controller.inputNotice}</span>
    {/if}
  </div>
</section>
