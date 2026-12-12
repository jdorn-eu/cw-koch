<script lang="ts">
  import {
    ORDER_OPTIONS,
    STAGE_COUNT,
    TONE_MAX_HZ,
    TONE_MIN_HZ,
    TONE_STEP_HZ,
    WPM_MAX,
    WPM_MIN,
  } from '../config';
  import type { TrainingController } from '../state/training.svelte';
  import { autofocus } from '../ui/focus';

  let {
    controller,
    onstart,
  }: { controller: TrainingController; onstart: () => void } = $props();

  const stageLabel = $derived(String(controller.stage).padStart(2, '0'));
  const wpmFill = $derived(
    ((controller.wpm - WPM_MIN) / (WPM_MAX - WPM_MIN)) * 100,
  );
  const toneFill = $derived(
    ((controller.toneHz - TONE_MIN_HZ) / (TONE_MAX_HZ - TONE_MIN_HZ)) * 100,
  );
  const stageFill = $derived(
    ((controller.stage - 1) / (STAGE_COUNT - 1)) * 100,
  );
  const emptyTiles = $derived(
    Math.max(0, STAGE_COUNT + 2 - controller.previewCharacters.length),
  );

  const wpmTicks = Array.from({ length: 9 }, (_, index) => index);
  const toneTicks = Array.from({ length: 7 }, (_, index) => index);
</script>

<section class="panel start-panel">
  <div class="setup">
    <section class="setup-block">
      <div class="setup-head">
        <span class="setup-label">Order</span>
      </div>
      <div class="order-tabs" role="group" aria-label="Character order">
        {#each ORDER_OPTIONS as option}
          <button
            class="order-tab"
            class:active={controller.orderId === option.id}
            type="button"
            onclick={() => controller.setOrder(option.id)}
          >
            {option.label}
          </button>
        {/each}
      </div>
    </section>

    <section class="setup-block">
      <div class="setup-head">
        <span class="setup-label">Stage</span>
        <span class="setup-value">{stageLabel} / {STAGE_COUNT}</span>
      </div>
      <div class="stage-control">
        <button
          class="stepper"
          type="button"
          aria-label="Previous Koch stage"
          disabled={controller.stage <= 1}
          onclick={() => controller.setStage(controller.stage - 1)}
        >
          −
        </button>
        <input
          class="range"
          type="range"
          min="1"
          max={STAGE_COUNT}
          step="1"
          value={controller.stage}
          style={`--fill: ${stageFill}%`}
          aria-label="Koch stage"
          oninput={(event) => controller.setStage(Number(event.currentTarget.value))}
        />
        <button
          class="stepper"
          type="button"
          aria-label="Next Koch stage"
          disabled={controller.stage >= STAGE_COUNT}
          onclick={() => controller.setStage(controller.stage + 1)}
        >
          +
        </button>
      </div>
    </section>

    <div class="setup-pair">
      <section class="setup-block">
        <div class="setup-head">
          <span class="setup-label">Speed</span>
          <span class="setup-value">{controller.wpm} WPM</span>
        </div>
        <div class="calibration" style={`--fill: ${wpmFill}%`}>
          <input
            class="range"
            type="range"
            min={WPM_MIN}
            max={WPM_MAX}
            step="1"
            value={controller.wpm}
            aria-label="Speed in words per minute"
            oninput={(event) => controller.setWpm(Number(event.currentTarget.value))}
          />
          <div class="calibration-ticks" aria-hidden="true">
            {#each wpmTicks as tick (tick)}
              <span></span>
            {/each}
          </div>
          <div class="calibration-labels" aria-hidden="true">
            <span>{WPM_MIN}</span>
            <span>{(WPM_MIN + WPM_MAX) / 2}</span>
            <span>{WPM_MAX}</span>
          </div>
        </div>
      </section>

      <section class="setup-block">
        <div class="setup-head">
          <span class="setup-label">Tone</span>
          <span class="setup-value">{controller.toneHz} Hz</span>
        </div>
        <div class="calibration" style={`--fill: ${toneFill}%`}>
          <input
            class="range"
            type="range"
            min={TONE_MIN_HZ}
            max={TONE_MAX_HZ}
            step={TONE_STEP_HZ}
            value={controller.toneHz}
            aria-label="Tone frequency in hertz"
            oninput={(event) => controller.setToneHz(Number(event.currentTarget.value))}
          />
          <div class="calibration-ticks" aria-hidden="true">
            {#each toneTicks as tick (tick)}
              <span></span>
            {/each}
          </div>
          <div class="calibration-labels" aria-hidden="true">
            <span>{TONE_MIN_HZ}</span>
            <span>{(TONE_MIN_HZ + TONE_MAX_HZ) / 2}</span>
            <span>{TONE_MAX_HZ}</span>
          </div>
        </div>
      </section>
    </div>

    <section class="setup-block">
      <div class="setup-head">
        <span class="setup-label">Characters</span>
      </div>
      <div class="char-rail" aria-label="Active characters">
        {#each controller.previewCharacters as char}
          <span class="char-tile">{char}</span>
        {/each}
        {#each Array.from({ length: emptyTiles }, (_, index) => index) as index (index)}
          <span class="char-tile empty" aria-hidden="true"></span>
        {/each}
      </div>
    </section>
  </div>

  <div class="start-row">
    <button
      class="primary start-button"
      type="button"
      onclick={onstart}
      disabled={controller.phase === 'starting'}
      use:autofocus
    >
      Start <span aria-hidden="true">→</span>
    </button>
    <button class="link-button" type="button" onclick={() => controller.resetPreferences()}>
      Reset
    </button>
  </div>
</section>
