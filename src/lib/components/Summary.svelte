<script lang="ts">
  import { autofocus } from '../ui/focus';
  import type { TrainingController } from '../state/training.svelte';

  let { controller }: { controller: TrainingController } = $props();

  const score = $derived(
    controller.stats.heard === 0 ? null : Math.round(controller.stats.score * 100),
  );

  function formatDuration(seconds: number): string {
    const whole = Math.max(0, Math.round(seconds));
    const minutes = Math.floor(whole / 60);
    const rest = whole % 60;
    return `${minutes}:${rest.toString().padStart(2, '0')}`;
  }
</script>

<section class="panel summary">
  <div class="eyebrow">
    {controller.recoveredSession === 'interrupted' ? 'Session recovered' : 'Session complete'}
  </div>
  <h1>{score === null ? 'No characters heard' : `${score}% copy score`}</h1>

  <div class="summary-grid">
    <div class="summary-stat">
      <span>Correct</span>
      <strong class="ok">{controller.stats.correct}</strong>
    </div>
    <div class="summary-stat">
      <span>Wrong</span>
      <strong class="bad">{controller.stats.wrong}</strong>
    </div>
    <div class="summary-stat">
      <span>Missing</span>
      <strong class="muted">{controller.stats.omitted}</strong>
    </div>
    <div class="summary-stat">
      <span>Time</span>
      <strong>{formatDuration(controller.durationSeconds)}</strong>
    </div>
  </div>

  <button class="primary" type="button" onclick={() => controller.newSession()} use:autofocus>
    New session
  </button>
</section>
