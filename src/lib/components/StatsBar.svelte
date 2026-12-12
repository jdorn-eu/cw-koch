<script lang="ts">
  import type { ScoringStats } from '../core/scoring';

  let { stats }: { stats: ScoringStats } = $props();

  const score = $derived(Math.round(stats.score * 100));
</script>

<div class="stats-bar">
  <div class="stat stat-primary">
    <span>Score</span>
    <strong>{score}%</strong>
  </div>
  <div class="stat">
    <span>Correct</span>
    <strong class="ok">{stats.correct}</strong>
  </div>
  <div class="stat">
    <span>Wrong</span>
    <strong class="bad">{stats.wrong}</strong>
  </div>
  <div
    class="stat"
    title="Characters heard but not correctly transcribed, including omitted and not-yet-entered characters."
  >
    <span>Missing</span>
    <strong class="muted">{stats.omitted}</strong>
  </div>
</div>
