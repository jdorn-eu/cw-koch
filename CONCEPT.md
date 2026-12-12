# Koch Drill — Concept

A single-page, static PWA for focused Koch-method receiving practice.

Status: concept / pre-implementation  
Stack: Svelte 5 + Vite + TypeScript, plain static build

---

## 1. Summary

Koch Drill sends a continuous transmission of random 5-character code groups at a real character
speed (default 12 wpm) and lets the user transcribe it live. There is no account, no backend, no
history, and no waiting for the user.

Timing is standard ITU: 1T between elements, 3T between characters inside a group, and exactly one
7T word gap after every group of five characters. There is no Farnsworth stretching and no extra
silence.

The user types only the characters they recognize. Missed characters are not entered and are
inferred by a windowed sequence-alignment scorer that re-checks on each accepted key. Backspace is
disabled. The score is based on all characters heard, so omissions and falling behind reduce it.

### Locked decisions

| Area | Decision |
|---|---|
| Framework | Svelte 5 + Vite, TypeScript, SPA (no SvelteKit) |
| Defaults | 12 wpm, 650 Hz, Koch stage 1 (`E L`), E13 order |
| Groups | Exactly 5 characters, then a standard 7T word gap. Not configurable |
| Rounds | Exactly 12 groups; up to 10 s to finish the last group; round overlay with rounds completed and total percentage; Space/Continue or Stop |
| Main controls | No Stop or Pause button; only a touch keyboard toggle; rounds end after the finishing window |
| Gaps | 1T inside characters, 3T between characters within a group, 7T after each group |
| Speed | One parameter (`wpm`); character speed = effective speed; range 12–20 |
| Farnsworth | Not implemented, not configurable, structurally impossible |
| Backspace | Disabled |
| UI code display | Never show dits/dahs, `.`/`-` patterns, or Morse-code diagrams; learning is audible |
| Omissions | No skip control; the user simply does not type missed characters |
| Scoring | Windowed alignment on every accepted key and every completed character |
| Re-score cadence | Immediately after an accepted key and after each completed character; final pass at Stop |
| Repertoire | Fixed 41-character LCWO set, including `H` and `=` |
| Character order | Four fixed presets: E13 (default), LCWO, M32, ADFGVX; selected on the start screen |
| Weighting | None; uniform random over the active stage |
| Preferences | `localStorage`: order ID, wpm, tone, Koch stage |
| Stats | Session-only; in memory and mirrored to `sessionStorage` |
| Deployment | 100% static, offline-capable PWA, no runtime network requests |

---

## 2. Stream and timing

The only speed parameter is `wpm`. The base unit is:

```
T = 1.2 / wpm  seconds
```

At 12 wpm, `T = 100 ms`:

| Element | Units | At 12 wpm |
|---|---:|---:|
| dot | 1 | 100 ms |
| dash | 3 | 300 ms |
| gap between elements | 1 | 100 ms |
| gap between characters inside a group | 3 | 300 ms |
| gap after the fifth character (word gap) | 7 | 700 ms |

A character buffer contains only its dots/dashes and 1T intra-character gaps; it has no trailing
silence. The scheduler starts the next character 3T after the previous character's last element,
except after the fifth character of a group, where it starts 7T after.

The stream is therefore:

```
[5 characters, 3T apart] --7T--> [5 characters, 3T apart] --7T--> ...
```

No other silence is ever inserted. At 12 wpm, a group boundary is a real 700 ms word gap, not a
practice pause.

### No-Farnsworth guarantee

- The timing API accepts only `wpm`.
- There is no `eff`, `farnsworth`, `ews`, or adjustable-gap parameter in the domain model.
- Every generated schedule is asserted to contain only 1T, 3T, and 7T silent gaps.
- 7T is allowed only after every fifth character.
- Tests fail if character gaps are not 3T, if group gaps are not 7T, or if timings do not scale
  exactly with `wpm`.
- A `wpm` change takes effect at the next character boundary.

A fixed lead-in of about 1 second before the first character is allowed. It is outside the stream.

---

## 3. Repertoire, order, and stages

### Fixed repertoire

The repertoire is fixed at these 41 characters:

```
K M U R E S N A P T L W I . J Z = F O Y , V G 5 / Q 9 2 H 3 8 B ? 4 7 C 1 D 6 0 X
```

It includes `H` and `=`. `=` is a normal Morse character with the code `-...-`; it has no special
prosign handling. It is typed with the `=` key.

The repertoire set and its count are immutable. Only the **order** is configurable.

### Character orders

`src/lib/config.ts` exports:

- `REPERTOIRE` — the fixed 41-character set above;
- `ORDER_PRESETS` — four fixed orders: E13, LCWO, M32, ADFGVX; the E13, M32, and ADFGVX orders
  come from `cwkoch.lua` by Hanno Behrens, filtered to the 41-character repertoire;
- `ORDER_OPTIONS` — display labels for the start screen;
- `ORDER_ID` — the default order (E13);
- `GROUP_SIZE = 5`, `GROUPS_PER_ROUND = 12`, `CHARACTERS_PER_ROUND = 60`;
- `TONE_RAMP_MS`, `TONE_AMPLITUDE`, and the remaining tuning constants.

At startup (and in tests), `validateOrder()` asserts that **every** preset has exactly 41 entries,
no duplicates, and the same membership as `REPERTOIRE`. Any other order is rejected. The user
selects an order on the start screen; changing it resets the stage to 1. The repertoire and its
size never change.

### Stages

Stage 1 is the first two entries of the **active order**. Each later stage adds the next entry
(index N, zero-based). With the default E13 order:

```
1 E L     2 V      3 0      4 A      5 Q      6 S      7 T      8 2      9 C      10 O
11 D      12 5     13 /     14 I     15 R     16 9     17 G     18 X     19 F     20 4
21 N      22 U     23 7     24 H     25 ,     26 =     27 .     28 B     29 K     30 P
31 3      32 M     33 Y     34 J     35 W     36 Z     37 1     38 6     39 8     40 ?
```

The active set for stage N is the prefix of the active order through stage N. There are 40 stages
for a 41-character order: stage 1 has two characters, stages 2–40 add one each.

Generation is uniform random over the active set, drawn from `crypto.getRandomValues` (with a
Math.random fallback for environments without Web Crypto). There is no newest-character weighting
and no other bias.

Changing the order resets the stage to 1. If a saved order is not one of the configured presets,
preferences fall back to E13 and stage 1. WPM and tone are retained.

---

## 4. Input, omissions, and scoring

### Input

- Input goes through a hidden text sink. Start focuses it, and tapping the training area refocuses
  it, so desktop uses the hardware keyboard and mobile opens the OS keyboard. A touch-only header
  button toggles focus on the hidden input so the system keyboard can be opened or closed.
- Uppercase normalization; ignore `Ctrl`/`Meta`/`Alt` combinations and auto-repeat.
- No on-screen keypad and no typed-character echo. Feedback is only on the group cards.
- Any repertoire character is accepted; an off-stage character counts as a wrong attempt.
- Autocorrect, autocapitalize, and spellcheck are disabled on the sink.
- **No skip control.** The user types only characters they recognize. A missed character is simply
  not typed; the next recognized character is typed.
- **Backspace is disabled.** It is swallowed with a brief hint. No undo and no removal from stats.
- The typed stream is append-only.
- Keys are accepted only while `typed.length < heard`; this prevents typing ahead and guarantees
  the typed stream is never longer than the expected stream. Keys pressed while caught up are
  ignored with a subtle cue.
- Stage changes apply only while stopped. WPM and tone may change during a run and apply at the
  next character boundary.

### Alignment model

`heard` is the number of characters whose playback has started. `expected[0..heard)` is the
expected prefix. `typed` is the append-only typed sequence.

The scorer finds the lowest-cost alignment between `typed` and `expected[0..heard)` with two
operations:

- match an expected character to a typed character (cost 0 if equal, 1 if substituted);
- delete an expected character (cost 1), marking it **omitted**.

Insertions are impossible because `typed.length <= heard`. Ties are resolved deterministically,
preferring to resolve the earliest possible expected character.

The alignment runs over the unresolved span from the last committed expected character to
`heard`, plus the unmatched typed characters. The span is capped at 100 characters. Outcomes that
leave the window are committed; a user who falls behind by more than the cap can no longer rescue
the oldest characters.

### Re-scoring cadence

- Every accepted keypress appends to the typed stream and triggers an immediate windowed
  reconciliation. Without this, a skipped character can be mistaken as a wrong attempt at the
  previous slot.
- Every completed audio character also triggers one reconciliation, so the display advances one
  character at a time instead of revealing several at once on a wall-clock timer.
- A final alignment runs at Stop and is frozen.
- The immediate pass is cheap: the open alignment window is bounded (100 characters).
- Committed outcomes are never revised.

This is the "re-score every so often" step. Live statistics may improve when a late character
resolves an earlier omission, then settle as the window advances.

### Buckets and metrics

Every heard character has exactly one current outcome:

- **correct** — matched to the same character;
- **wrong** — matched to a different typed character;
- **omitted** — heard but unmatched, including not yet typed.

```
score             = correct / heard
attempt accuracy  = correct / (correct + wrong)
missing           = heard - correct - wrong
```

**Score** is the headline. **Missing** rolls omitted and not-yet-entered characters into one
simple count. Omitting or not reaching a character increases `heard` without increasing `correct`,
so it lowers the score. No latency deadline is imposed; the stream never waits.

At Stop, `heard` is frozen and the summary uses the final alignment.


---

## 5. UI

State machine: `idle → running → stopped(summary)`, plus `paused` for visibility/OS interruptions.

### Idle

- Large **Start** button; one tap starts with saved preferences.
- Settings: E13/LCWO/M32/ADFGVX order, Koch stage slider with −/+ buttons, WPM (12–20), tone (500–800 Hz in 50 Hz steps).
- Stage display: e.g. `Stage 1 · adds E L`.
- No Morse patterns and no explanatory copy; the active characters are just the characters.
- Character order is selected with four on-screen order tabs.
- Start and every Continue use a one-second lead-in before the first character.

### Running

- Always two centered 5-character group cards: the current audio group and the previous group.
  Before the first group, the previous card is an empty placeholder. No horizontal scroll.
- Unentered slots show only `·`; the expected character is never revealed until input.
- Entered slots reveal the expected character in green (correct) or red (wrong); there is no typed
  character echo and no `×`/omitted marker.
- The 7T group gap may have a subtle visual separator; it must not look like a practice pause.
- No Stop or Pause button on the main screen.
- Exactly 12 groups are played per round. After the final character is heard, input remains open
  for up to 10 seconds so the last characters can still be entered. The round overlay appears as
  soon as all 60 characters have been typed, or when the 10-second window expires. Continue
  (button or Space) starts the next 12-group round; Stop opens the full result. Each Continue has
  a one-second lead-in.
- Live stats: score, correct, wrong, missing. Counts are cumulative across rounds.
- On touch devices, a small keyboard button in the header opens or closes the system keyboard.
- Auto-pause on tab hide/interruption. Starting again discards the session and resets all
  statistics; this is separate from the normal between-round overlay.
- Screen Wake Lock while running, reacquired after each round restart.

### Summary and round overlay

- Between rounds: only completed rounds and total percentage, plus Continue and Stop.
- Final result: overall score, correct/wrong/missing counts, and duration. Nothing else.
- New session clears the session; closing the tab also clears it.

### Accessibility and mobile layout

- Mobile-first single column; the training and summary panels are centered on desktop.
- Tap targets ≥ 44 px; `touch-action: manipulation`; safe-area insets; `100dvh`; font ≥ 16 px.
- Slot titles expose correct/wrong status to assistive technology; `prefers-reduced-motion` respected;
  visible focus states.
- No `aria-live` spam during playback; announce group results and the summary politely.
- No audio autoplay; Start is an explicit gesture.

---

## 6. Audio engine

jscwlib (`/home/noa/projects/lcwo/js/jscwlib.js`, 0.3.0) is a reference, not the engine: it is a
large audio/UI monolith, pre-generates the whole timeline, uses `setTimeout` for character events,
does not reliably `resume()` after interruption, and has no visibility/wake-lock handling. Reuse
its Morse table and PARIS formulas (MIT; include the notice if code is copied); own the engine.

### Design

- One singleton `AudioContext`, created on the first Start tap, unlocked with a silent buffer,
  and `resume()`d on every start/restart.
- Synthesize each distinct character into a cached `AudioBuffer` keyed by
  `char | wpm | toneHz | sampleRate`, with a raised-cosine attack/release (~8 ms by default).
  The PCM peak is 0.8 and the master gain is unity: loud enough to copy easily, with 20%
  headroom so no part of the sine can clip.
- Schedule one `AudioBufferSourceNode` per character with a short (~1 s) look-ahead; never build
  an unbounded timeline.
- The scheduler tracks group position: 3T gaps after characters 1–4, 7T after character 5. It
  records `{ index, char, startTime, duration, groupIndex }` for the UI and scorer.
- `requestAnimationFrame` reads `ctx.currentTime` to advance `heard` and the visual position.
  Scoring is independent of typing latency.
- Pause suspends the context and scheduling. Starting again discards the paused stream, resets the
  session, and creates a new scheduler on the same context after the one-second lead-in. Stop stops
  sources and scheduling; close the context on unload.
- WPM/tone changes clear the buffer cache and apply at the next character boundary.
- Use `latencyHint: 'interactive'`; `baseLatency + outputLatency` is display-only.
- A `FakeAudioSink` + fake clock makes scoring and UI deterministic in tests.

### Mobile hardening

- Audio starts only from a user gesture; handle `suspended` and `statechange`.
- iOS silent switch: `navigator.audioSession.type = 'playback'` where available; otherwise the
  silent looping `<audio playsinline>` workaround. Always show a "No sound? Check the silent
  switch" hint and a test tone.
- Auto-pause on `visibilitychange`, `pagehide`, and audio interruptions.
- Screen Wake Lock while running.
- No background playback.
- Graceful message if Web Audio is unavailable.

---

## 7. Persistence and privacy

### Preferences (`localStorage`)

Key: `kochdrill.prefs.v2` (schema version 2)

```json
{
  "version": 2,
  "orderId": "koch",
  "wpm": 12,
  "toneHz": 650,
  "kochStage": 1
}
```

- Validate and clamp every field on read.
- Ranges: `wpm` 12–20 integer, `toneHz` 500–800 in 50 Hz detents, `kochStage` 1–40.
- An unknown `orderId` falls back to E13 and stage 1; selecting a different order resets the stage to 1.
- Write on change (debounced); provide a reset action.
- No identifiers, timestamps, or other personal data.

### Session snapshots

- In memory while running; a validated snapshot is written to `sessionStorage`
  (`kochdrill.session.v2`, schema version 2) after each completed character, on Stop, and on `dispose`/`pagehide`.
- On reload, a snapshot is restored as a **summary**, not as resumed audio: audio cannot be
  reconstructed safely, so the score, counts, and duration are preserved and the user can start a
  new session.
- Snapshots carry the order ID; incompatible or malformed snapshots are discarded.
- Cleared on tab close, New Session, and starting a new session. Never sent anywhere.

No cookies, analytics, external fonts, third-party scripts, or runtime network requests.

---

## 8. Architecture

```
koch-drill/
  index.html
  public/                     icons, maskable icons
  src/
    main.ts
    App.svelte
    lib/
      config.ts               REPERTOIRE, ORDER_PRESETS, ORDER_OPTIONS, GROUP_SIZE, GROUPS_PER_ROUND, CHARACTERS_PER_ROUND
      core/                   pure TypeScript, no browser APIs
        morse.ts              code table for the 41 characters
        koch.ts               order validation, stages, active sets
        timing.ts             T = 1.2 / wpm, gaps, invariants
        stream.ts             uniform 5-character groups
        aligner.ts            windowed DP alignment
        scoring.ts            buckets and re-score
        prefs.ts              schema, validation, localStorage
        sessionStore.ts       session snapshots + sessionStorage
      audio/
        types.ts              AudioBackend/output/clock interfaces
        synth.ts              PCM rendering + envelope
        scheduler.ts          3T/7T group scheduling
        webAudio.ts           real Web Audio backend
        fake.ts               deterministic test backend + clock
        mobile.ts             unlock, audio session, wake lock
        engine.ts             lifecycle, visibility, wake lock, timers
      ui/
        groupView.ts          pure current/previous group display models
      state/
        training.svelte.ts    runes state machine
      components/
        StartPanel.svelte
        TrainingView.svelte
        GroupStrip.svelte
        StatsBar.svelte
        Summary.svelte
        PauseOverlay.svelte
        RoundOverlay.svelte
    app.css
  tests/
    unit/
  vite.config.ts
  tsconfig.json
  package.json
  NOTICE
  README.md
```

Boundaries:

- `core/` is framework-free and 100% unit-testable.
- `audio/` implements a small interface; the UI never touches Web Audio.
- `state/training.svelte.ts` owns the state machine; components stay thin.
- `config.ts` is the only place that defines repertoire/order/group/timing policy.

Tooling: `svelte-check`, Vitest, Playwright (WebKit/iPhone + Chromium/Pixel), Biome,
`vite-plugin-pwa` (`generateSW`, auto-update, app-shell precache). No UI or CSS framework; design
tokens plus scoped component styles.

### PWA / deployment

- Manifest: standalone, relative `start_url`/`scope`, 192/512 + maskable icons, theme colors.
- Offline after first load; only the app shell is cached.
- `dist/` deploys to any static host (Cloudflare Pages, Netlify, GitHub Pages).
- Immutable caching for hashed assets; no-cache for `index.html` and the service worker; strict
  CSP (`default-src 'self'`).
- No environment variables, backend, or build-time secrets.

---

## 9. Testing

Unit (Vitest):

- **Timing:** 12 wpm → T=100 ms; gaps are exactly 1T/3T/7T; 7T occurs exactly after every fifth
  character and nowhere else; wpm scaling; invalid wpm rejected.
- **Repertoire/order:** exactly 41 unique characters including `H` and `=`; every preset is a
  permutation of `REPERTOIRE`; invalid orders rejected; all four presets produce 40 stages.
- **Stages:** stage 1 = first two characters; stage 2 adds the third; stage 40 adds the 41st;
  active sets are prefixes.
- **Stream:** groups of exactly 5; only active characters; uniform crypto-secure generation
  (seeded RNG in tests); group
  boundaries affect only the 3T/7T gap.
- **Aligner:** match, substitution, single/multiple omissions, late typing changes provisional
  outcomes, deterministic ties, window commit, no insertions, `typed.length <= heard`.
- **Scoring:** correct/wrong/omitted; score = correct/heard; attempt accuracy; missing count;
  immediate keypress and completed-character reconciliation; final re-score on Stop.
- **Input:** no backspace; no skip control; caught-up keys ignored; off-stage keys count as wrong.
- **Preferences:** defaults, clamping, corrupt JSON, unknown version, reset, allowed/unknown order IDs.
- **Session:** reload restore, cap, clear.

Audio:

- PCM sample count, zero envelope edges, spectral peak at the requested tone.
- Fake-clock scheduler produces exact start times including 7T after every fifth character.
- Optional `OfflineAudioContext` smoke test.

E2E (Playwright):

- Start, type a known sequence, see live results, stop, view summary.
- Omit a character, type the following characters, wait for the re-score, verify the omission.
- Backspace does nothing.
- Mobile system keyboard; layouts at 360×640 and 390×844.
- Preferences/session survive reload and clear appropriately.
- Service worker offline reload; manifest and icons present.

Manual mobile checklist: iOS gesture unlock, silent switch, interruption, lock screen, Bluetooth
route change; Android background/lock/wake lock; no accidental OS keyboard.

Bundle target: ≤ 60 KB gzipped JS, excluding icons.

---

## 10. Milestones

0. This document.
1. **Scaffold + pure domain.** Vite + Svelte 5 + TS strict, test setup, config/order validation,
   `morse`, `koch`, `timing`, `stream`, `aligner`, `scoring`, `prefs`, unit tests.
2. **Audio engine.** Synth, scheduler with 3T/7T groups, Web Audio sink, fake sink, mobile
   unlock/visibility/wake lock, audio tests.
3. **Training UI.** Start, two-card group strip, keyboard input, 12-group rounds with
   Continue/Stop overlay, per-character re-score, live stats, full result
   summary. No skip control.
4. **Persistence + settings.** Preferences, sessionStorage, four character orders, Koch stage slider.
5. **PWA + mobile hardening.** Manifest, service worker, offline, iOS audio session, e2e.
6. **Polish.** Accessibility, reduced motion, bundle check, docs.
