<script lang="ts">
  import { autofocus, trapFocus } from '../ui/focus';
  let {
    rounds,
    score,
    starting,
    onContinue,
    onStop,
  }: {
    rounds: number;
    score: number;
    starting: boolean;
    onContinue: () => void;
    onStop: () => void;
  } = $props();
</script>

<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="round-title" use:trapFocus>
  <div class="overlay-card round-card">
    <div class="eyebrow" id="round-title">Round complete</div>
    <div class="round-summary">
      <div class="round-stat">
        <span>Rounds</span>
        <strong>{rounds}</strong>
      </div>
      <div class="round-stat">
        <span>Total</span>
        <strong>{score}%</strong>
      </div>
    </div>
    <button class="primary" type="button" onclick={onContinue} disabled={starting} use:autofocus>
      Continue
      <kbd>Space</kbd>
    </button>
    <button class="secondary" type="button" onclick={onStop} disabled={starting}>Stop</button>
  </div>
</div>
