# Koch Drill

A focused, static single-page Koch-method Morse receiving trainer.

This repository contains **Milestones 1–6**: the pure domain core, the audio engine, the training
UI with 12-group rounds, persistence/settings with four character orders, the PWA/mobile layer,
and final polish. The app is usable end-to-end. Preferences survive reloads, a session summary is
recovered from `sessionStorage` after an accidental reload, and the app installs as an
offline-capable PWA.

Implemented audio pieces:

- PCM character synthesis with a raised-cosine on/off slope (8 ms) per dot/dash and a
  per-character buffer cache; unixcw's default slope is 5 ms, increased slightly here to soften
  browser key-click splatter;
- a rolling look-ahead scheduler with exact 3T/7T group timing;
- a Web Audio backend and a deterministic fake backend/clock for tests;
- mobile helpers for context unlock, iOS playback audio session, silent-audio fallback, and screen
  wake lock;
- a high-level `AudioEngine` lifecycle: start, pause, restart, stop, close, visibility auto-pause,
  backend interruption handling, wake-lock acquisition/release, and live WPM/tone changes.

Implemented training UI:

- start/setup panel with E13 as the standard order, a Koch stage slider, 12–20 WPM speed bar, and 500–800 Hz tone control;
- rounds of exactly 12 groups. After the final character, input stays open for up to 10 seconds so
  the last group can be finished (the overlay appears early if all 60 characters are entered),
  then a round overlay shows completed rounds and the total percentage; Continue by button or
  Space, or Stop for the full result;
- no Stop/Pause buttons on the main training screen;
- two centered five-slot group cards at all times (a previous placeholder exists before the first
  group); unentered slots are plain dots, entered slots show the expected character in green/red;
- practice characters and the active-set strip use bundled Atkinson Hyperlegible Mono so `O/0`, `I/1`,
  `S/5`, `B/8`, and similar pairs stay distinct;
- keyboard input through a hidden sink (hardware keyboard on desktop, system keyboard on mobile);
- on touch devices, a keyboard button in the header opens or closes the system keyboard;
- disabled backspace and no skip control;
- immediate alignment after each accepted key and after each completed character; live
  score/correct/wrong/missing stats;
- input limited to the current and previous audio groups; older attempts are rejected;
- minimal full result with copy score, correct/wrong/missing counts, and duration only;
- one-second lead-in after Start and after each Continue.

Persistence:

- `localStorage` preferences: character order, Koch stage, WPM, and tone, with validation,
  clamping, and a reset action;
- `sessionStorage` session snapshots, restored after reload as a summary (audio is not resumed).

PWA, mobile hardening, and the final accessibility/polish pass are implemented. Real-device iOS
and Android verification remains (see below).

## Concept

See [CONCEPT.md](./CONCEPT.md) for the full design, timing rules, scoring model, architecture, and
milestones.

Key rules already encoded in the domain:

- groups are always 5 characters, followed by exactly one 7T word gap;
- inside a group: 1T element gaps and 3T character gaps;
- no Farnsworth, no extra pauses;
- fixed 41-character repertoire with E13 as the standard order and four selectable Koch-derived
  orders;
- 40 Koch stages, stage 1 = first two characters of the selected order;
- one speed parameter (12–20 WPM) and a 500–800 Hz tone in 50 Hz steps;
- rounds of 12 groups with a 10-second finishing window, then Continue/Stop;
- uniform random characters from the active set using `crypto.getRandomValues` by default, no
  weighting;
- no skip control and no backspace;
- scoring is windowed alignment of typed vs heard: immediate after an accepted key and after
  each completed character.

## Commands

```bash
npm install
npm run dev      # local dev server
npm test         # Vitest unit tests
npm run typecheck # fast TypeScript check
npm run check     # full svelte-check (slow on this host under load)
npm run build    # static production build in dist/
```

## Toolchain note (verified against npm)

All build/runtime dependencies are on their latest published versions: Svelte 5.60.2, Vite 8.4.2,
Vitest 5.1.2, `@sveltejs/vite-plugin-svelte` 7.3.3, `vite-plugin-pwa` 2.0.0, `@types/node`
26.6.12.

TypeScript is pinned to **6.0.3** (the latest 6.x) rather than 7.0.2. This is not an oversight:
`svelte-check` 4.8.0 declares `typescript` peer `^5.0.0 || ^6.0.0 || ^7.1.0`; its TypeScript 7
mode requires 7.1+ and is explicitly experimental. At the time of this audit, TypeScript 7.1 exists
only as `7.1.0-beta` / `7.1.1-rc`, so the supported stable choice is 6.0.3. Revisit when TypeScript
7.1 is stable (or `svelte-check` supports 7.0).

## Layout

- `src/lib/config.ts` — fixed repertoire, four character orders, group size, round size, timing.
- `src/lib/core/morse.ts` — Morse table for the 41 characters.
- `src/lib/core/koch.ts` — order validation, stages, active sets.
- `src/lib/core/timing.ts` — PARIS timing and group timelines.
- `src/lib/core/stream.ts` — uniform 5-character stream generation.
- `src/lib/core/aligner.ts` — windowed alignment primitive.
- `src/lib/core/scoring.ts` — session scoring and re-score/commit behaviour.
- `src/lib/core/prefs.ts` — validated `localStorage` preferences.
- `src/lib/core/sessionStore.ts` — validated `sessionStorage` snapshots.
- `src/lib/audio/types.ts` — scheduler/output interfaces.
- `src/lib/audio/synth.ts` — PCM synthesis and character buffer cache.
- `src/lib/audio/scheduler.ts` — look-ahead scheduler with 3T/7T gaps.
- `src/lib/audio/webAudio.ts` — real Web Audio output (browser-only).
- `src/lib/audio/fake.ts` — deterministic clock/output for tests.
- `src/lib/audio/mobile.ts` — unlock, audio-session, and wake-lock helpers.
- `src/lib/audio/engine.ts` — high-level lifecycle, visibility, wake lock, and timers.
- `src/lib/ui/groupView.ts` — pure current/previous group display models.
- `src/lib/state/training.svelte.ts` — Svelte 5 runes UI controller.
- `src/lib/components/` — StartPanel, TrainingView, GroupStrip, StatsBar, Summary,
  PauseOverlay.
- `src/App.svelte` — page composition and phase routing.
- `public/` — PWA icons and favicon.
- `vite.config.ts` — Vite + PWA manifest/service worker configuration.
- `tests/unit/` — unit tests for the above.

## PWA and mobile

Run `npm run build && npm run preview` to test the service worker; Vite's dev server intentionally
does not enable it.

- **Android/Chrome:** install from the browser menu or the install prompt.
- **iOS Safari:** Share → Add to Home Screen.
- All runtime assets — app shell, JS/CSS, the bundled practice font, manifest, and icons — are
  precached by the generated service worker. The app makes no runtime network requests.
- After the first online load, the app shell works fully offline, including the character font.
- The layout uses `viewport-fit=cover` and safe-area insets. Input uses a hidden sink: desktop gets
  the hardware keyboard, mobile gets the system keyboard; there is no on-screen keypad.
- Screen Wake Lock is requested while running and reacquired after starting again.
- Tabs/app switches auto-pause audio and show the pause overlay; starting again resets the session.
- iOS audio session uses `navigator.audioSession` where available; older iOS falls back to a
  silent looping `<audio>` element to avoid the hardware silent switch muting Web Audio.
- If no sound is heard on iPhone, check the hardware silent switch, then tap Start again.

### Offline checklist

1. Run `npm run build && npm run preview` and open the preview URL once online.
2. Confirm the service worker is activated in DevTools → Application → Service Workers.
3. Switch DevTools Network to **Offline**, reload the page, start a drill, and complete a group.
4. Install the PWA, close it, keep the network offline, and relaunch it.
5. On iOS, install to the home screen after one online launch, enable airplane mode, force-quit,
   and relaunch from the home screen.

The Vite dev server deliberately does not register the service worker; use the production preview.

### Manual mobile checklist

- iOS Safari and an installed iOS home-screen app: Start, complete a 12-group round, keep typing
  through the final group, and confirm the overlay appears as soon as all 60 characters are entered
  (or after 10 seconds if characters were omitted). Continue with Space/button and Stop for the full
  result.
- On iOS, use the keyboard button in the header to open and close the system keyboard.
- All four character orders appear on the start screen and reset the stage when changed.
- Two group cards are visible from the first group; the left card is the empty previous placeholder.
  Advancing groups should switch the accent border with no flash on the old card.
- Start and Continue open the system keyboard through the hidden sink; there is no on-screen keypad.
  The touch-only header button toggles the keyboard. Yellow input notices and the final-typing
  countdown sit at the bottom and must not move the group/stats layout.
- Silent switch on/off; screen lock/unlock; incoming call or Siri interruption; start again by tapping
  (statistics reset). Switching tabs mid-round is treated as a pause and resets the session.
- The between-round overlay preserves cumulative stats; only tab-switch/auto-pause reset does not.
- Rotate portrait/landscape; verify safe areas and that the current/previous group pair stays
  centered.
- Chrome Android: install, airplane mode after first load, relaunch offline.
- Round and pause dialogs move focus to the primary action, trap Tab, and return focus to the
  hidden input or the next screen.
- Verify preferences survive reload and New Session clears the recovered summary.

## Configuration

The repertoire set and count are fixed at 41 characters. Four character orders are built in:
E13, LCWO, M32, and ADFGVX. The three non-LCWO orders are taken from `cwkoch.lua` by Hanno
Behrens and filtered to the fixed repertoire; all four are validated as permutations at startup.

To add another order, add a preset to `ORDER_PRESETS` in `src/lib/config.ts` and include it in
`ORDER_OPTIONS`. The order must contain exactly the same 41 characters.
