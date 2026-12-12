<script lang="ts">
  import { autofocus, trapFocus } from '../ui/focus';
  let {
    onResume,
    onStop,
  }: {
    onResume: () => void;
    onStop: () => void;
  } = $props();
</script>

<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="pause-title" use:trapFocus>
  <div class="overlay-card">
    <div class="eyebrow">Paused</div>
    <h2 id="pause-title">Start again?</h2>
    <button class="primary" type="button" onclick={onResume} use:autofocus>
      Start again — stats reset
    </button>
    <button class="secondary" type="button" onclick={onStop}>Stop</button>
  </div>
</div>
