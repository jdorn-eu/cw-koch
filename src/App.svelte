<script lang="ts">
  import { onDestroy } from 'svelte';
  import PauseOverlay from './lib/components/PauseOverlay.svelte';
  import RoundOverlay from './lib/components/RoundOverlay.svelte';
  import StartPanel from './lib/components/StartPanel.svelte';
  import Summary from './lib/components/Summary.svelte';
  import TrainingView from './lib/components/TrainingView.svelte';
  import { TrainingController } from './lib/state/training.svelte';
  import { autofocus } from './lib/ui/focus';

  const controller = new TrainingController();
  let inputSink: HTMLInputElement | undefined = $state();
  let keyboardOpen = $state(false);
  let keyboardWasOpenBeforePointer = false;

  onDestroy(() => controller.dispose());

  $effect(() => {
    const phase = controller.phase;
    if (
      (controller.roundResultOpen && !controller.roundStarting) ||
      phase === 'idle' ||
      phase === 'closed' ||
      (phase === 'paused' && !controller.roundStarting) ||
      phase === 'stopped' ||
      phase === 'error'
    ) {
      inputSink?.blur();
      keyboardOpen = false;
    }
  });

  function continueRound(): void {
    focusInput();
    void controller.continueRound();
  }

  function handleGlobalKeydown(event: KeyboardEvent): void {
    if (!controller.roundResultOpen) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest('button, a')) {
      return;
    }
    if (event.key === ' ' || event.code === 'Space') {
      event.preventDefault();
      continueRound();
    }
  }

  function focusInput(): void {
    inputSink?.focus({ preventScroll: true });
    keyboardOpen = true;
  }

  function handleKeyboardPointerDown(): void {
    // Capture the state before tapping the button can blur the input.
    keyboardWasOpenBeforePointer = keyboardOpen;
  }

  function toggleKeyboard(): void {
    const wasOpen = keyboardWasOpenBeforePointer || keyboardOpen;
    keyboardWasOpenBeforePointer = false;
    if (wasOpen) {
      inputSink?.blur();
      keyboardOpen = false;
    } else {
      focusInput();
    }
  }

  function goToSetup(): void {
    if (controller.phase === 'idle' || controller.phase === 'closed') {
      return;
    }
    void controller.newSession();
  }

  function startTraining(): void {
    focusInput();
    void controller.start();
  }

  function handleInput(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const value = input.value;
    input.value = '';
    for (const char of value) {
      controller.typeCharacter(char);
    }
  }

  function handlePointerDown(event: PointerEvent): void {
    if (controller.phase !== 'running') {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest('button, input, select, textarea, a')) {
      return;
    }
    focusInput();
  }
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<main class="app-shell" onpointerdown={handlePointerDown}>
  <input
    bind:this={inputSink}
    class="input-sink"
    type="text"
    aria-label="Training input"
    autocomplete="off"
    autocapitalize="characters"
    autocorrect="off"
    spellcheck="false"
    inputmode="text"
    tabindex={-1}
    oninput={handleInput}
    onkeydown={controller.handleInputKeydown}
    onfocus={() => {
      keyboardOpen = true;
    }}
    onblur={() => {
      keyboardOpen = false;
    }}
  />

  <header class="app-head">
    <button
      class="brand-lockup"
      type="button"
      aria-label="Back to setup"
      onclick={goToSetup}
    >
      <span class="brand-mark" aria-hidden="true">K</span>
      <span class="brand">Koch Drill</span>
    </button>
    {#if controller.phase === 'running'}
      <button
        class="keyboard-toggle"
        type="button"
        aria-label={keyboardOpen ? 'Hide keyboard' : 'Show keyboard'}
        aria-pressed={keyboardOpen}
        onpointerdown={handleKeyboardPointerDown}
        onclick={toggleKeyboard}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2.5" y="6" width="19" height="12" rx="2" />
          <path d="M5.5 9.5h1M9 9.5h1M12.5 9.5h1M16 9.5h1M5.5 12.5h1M9 12.5h1M12.5 12.5h1M16 12.5h1M8 15.5h8" />
        </svg>
      </button>
    {/if}
  </header>

  {#if controller.phase === 'idle' || controller.phase === 'closed'}
    <StartPanel {controller} onstart={startTraining} />
  {:else if controller.phase === 'starting'}
    <section class="panel centered">
      <span class="spinner" role="status" aria-label="Starting audio"></span>
    </section>
  {:else if controller.phase === 'running' || controller.phase === 'paused'}
    <TrainingView {controller} />
    {#if controller.roundResultOpen}
      <RoundOverlay
        rounds={controller.roundsCompleted}
        score={Math.round(controller.stats.score * 100)}
        starting={controller.roundStarting}
        onContinue={continueRound}
        onStop={() => controller.stop()}
      />
    {:else if controller.phase === 'paused'}
      <PauseOverlay
        onResume={() => {
          focusInput();
          void controller.restartAfterPause();
        }}
        onStop={() => controller.stop()}
      />
    {/if}
  {:else if controller.phase === 'stopped'}
    <Summary {controller} />
  {:else if controller.phase === 'error'}
    <section class="panel error-panel">
      <div class="eyebrow">Audio error</div>
      <h1>Could not start audio</h1>
      <p>{controller.error ?? 'Unknown audio error.'}</p>
      <button class="primary" type="button" onclick={() => controller.newSession()} use:autofocus>
        Back to setup
      </button>
    </section>
  {/if}
</main>
