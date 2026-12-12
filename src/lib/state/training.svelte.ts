import {
  AudioEngine,
  type AudioEngineOptions,
  type EngineState,
  type EngineStatus,
} from '../audio/engine';
import type { ScheduledCharacter } from '../audio/types';
import {
  CHARACTERS_PER_ROUND,
  DEFAULT_PREFERENCES,
  GROUP_SIZE,
  ORDER_ID,
  ORDER_IDS,
  ORDER_PRESETS,
  snapToneHz,
  STAGE_COUNT,
  type OrderId,
  WPM_MAX,
  WPM_MIN,
} from '../config';
import type { AlignmentOp } from '../core/aligner';
import { getActiveSet, getAddedCharacters } from '../core/koch';
import { hasMorseCode } from '../core/morse';
import {
  PREFERENCES_VERSION,
  clearPreferences,
  createDefaultPreferences,
  loadPreferences,
  savePreferences,
  type StorageLike,
} from '../core/prefs';
import { ScoringSession, type ScoringStats } from '../core/scoring';
import {
  SESSION_SNAPSHOT_VERSION,
  clearSessionSnapshot,
  loadSessionSnapshot,
  saveSessionSnapshot,
  type SessionRecovery,
  type SessionSnapshot,
} from '../core/sessionStore';
import { buildGroupViews, type GroupView } from '../ui/groupView';

const EMPTY_STATS: ScoringStats = {
  heard: 0,
  typed: 0,
  correct: 0,
  wrong: 0,
  omitted: 0,
  score: 0,
  attemptAccuracy: 0,
};

const SCHEDULE_WINDOW = 100;
const GROUP_WINDOW = 2;
const SYNC_INTERVAL_MS = 50;
const ROUND_GRACE_MS = 10_000;

export interface TrainingControllerOptions {
  /** Injectable for tests; defaults to window.localStorage when available. */
  settingsStorage?: StorageLike | null;
  /** Injectable for tests; defaults to window.sessionStorage when available. */
  sessionStorage?: StorageLike | null;
  now?: () => number;
  /** Injectable for tests; defaults to the real Web Audio engine. */
  engineFactory?: (options: AudioEngineOptions) => AudioEngine;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolveStorage(
  provided: StorageLike | null | undefined,
  kind: 'local' | 'session',
): StorageLike | null {
  if (provided !== undefined) {
    return provided;
  }
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * UI-facing training controller. Owns the audio engine, scorer, display
 * models, input handling, and the two UI timers.
 */
export class TrainingController {
  phase = $state<EngineState>('idle');
  error = $state<string | undefined>(undefined);

  orderId = $state<OrderId>(ORDER_ID);
  stage = $state<number>(DEFAULT_PREFERENCES.kochStage);
  wpm = $state<number>(DEFAULT_PREFERENCES.wpm);
  toneHz = $state<number>(DEFAULT_PREFERENCES.toneHz);

  stats = $state<ScoringStats>({ ...EMPTY_STATS });
  outcomes = $state<AlignmentOp[]>([]);
  recoveredSession = $state<SessionRecovery | null>(null);
  roundsCompleted = $state(0);
  roundResultOpen = $state(false);
  roundStarting = $state(false);
  roundEnding = $state(false);
  roundEndsIn = $state(0);
  scheduled = $state<ScheduledCharacter[]>([]);
  activeSet = $state<string[]>([]);
  audioGroupIndex = $state(-1);
  inputNotice = $state('');

  private engine: AudioEngine | null = null;
  private scoring: ScoringSession | null = null;
  private uiTimer: ReturnType<typeof setInterval> | null = null;
  private roundEndTimer: ReturnType<typeof setTimeout> | null = null;
  private roundEndDeadline = 0;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private prefsSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private lastHeardIndex = 0;
  private lastCompletedIndex = -1;
  private startedAt = 0;
  private endedAt = 0;
  private sessionActive = false;
  private disposed = false;
  private sessionEpoch = 0;

  private completedHeard = 0;
  private completedCorrect = 0;
  private completedWrong = 0;
  private completedOmitted = 0;
  private roundFinalized = false;

  private readonly settingsStorage: StorageLike | null;
  private readonly sessionStorage: StorageLike | null;
  private readonly now: () => number;
  private readonly engineFactory: (options: AudioEngineOptions) => AudioEngine;
  private pageHideHandler: (() => void) | null = null;

  constructor(options: TrainingControllerOptions = {}) {
    this.settingsStorage = resolveStorage(options.settingsStorage, 'local');
    this.sessionStorage = resolveStorage(options.sessionStorage, 'session');
    this.now = options.now ?? (() => Date.now());
    this.engineFactory =
      options.engineFactory ?? ((engineOptions) => new AudioEngine(engineOptions));

    const preferences = this.settingsStorage
      ? loadPreferences(this.settingsStorage, {
          orderId: ORDER_ID,
          allowedOrderIds: ORDER_IDS,
          stageCount: STAGE_COUNT,
        })
      : createDefaultPreferences({
          orderId: ORDER_ID,
          stageCount: STAGE_COUNT,
        });

    this.orderId = preferences.orderId as OrderId;
    this.stage = preferences.kochStage;
    this.wpm = preferences.wpm;
    this.toneHz = preferences.toneHz;

    this.restoreSession();

    if (typeof window !== 'undefined') {
      this.pageHideHandler = () => {
        this.savePreferencesNow();
        this.persistSession();
      };
      window.addEventListener('pagehide', this.pageHideHandler);
    }
  }

  get activeOrder(): readonly string[] {
    return ORDER_PRESETS[this.orderId];
  }

  get previewCharacters(): readonly string[] {
    return getActiveSet(this.activeOrder, this.stage);
  }

  get groupsHeard(): number {
    return Math.ceil(this.stats.heard / GROUP_SIZE);
  }

  get durationSeconds(): number {
    if (this.startedAt === 0) {
      return 0;
    }
    const end = this.endedAt === 0 ? this.now() : this.endedAt;
    return Math.max(0, (end - this.startedAt) / 1000);
  }

  get displayGroups(): GroupView[] {
    return buildGroupViews({
      scheduled: this.scheduled,
      outcomes: this.outcomes,
      currentGroupIndex: this.audioGroupIndex,
      groupWindow: GROUP_WINDOW,
    });
  }

  get stageAddedCharacters(): readonly string[] {
    return getAddedCharacters(this.activeOrder, this.stage);
  }

  private aggregateStats(round: ScoringStats | null): ScoringStats {
    const roundHeard = round?.heard ?? 0;
    const roundCorrect = round?.correct ?? 0;
    const roundWrong = round?.wrong ?? 0;
    const roundOmitted = round?.omitted ?? 0;
    const heard = this.completedHeard + roundHeard;
    const correct = this.completedCorrect + roundCorrect;
    const wrong = this.completedWrong + roundWrong;
    const omitted = this.completedOmitted + roundOmitted;
    const attempted = correct + wrong;

    return {
      heard,
      typed: correct + wrong,
      correct,
      wrong,
      omitted,
      score: heard === 0 ? 0 : correct / heard,
      attemptAccuracy: attempted === 0 ? 0 : correct / attempted,
    };
  }

  private addRoundToCompleted(round: ScoringStats): void {
    this.completedHeard += round.heard;
    this.completedCorrect += round.correct;
    this.completedWrong += round.wrong;
    this.completedOmitted += round.omitted;
  }

  private finalizeCurrentRound(countAsCompleted: boolean): void {
    if (this.roundFinalized || !this.scoring) {
      return;
    }
    this.scoring.finalize();
    const round = this.scoring.getStats();
    this.addRoundToCompleted(round);
    this.roundFinalized = true;
    if (countAsCompleted) {
      this.roundsCompleted += 1;
    }
    this.outcomes = [...this.scoring.getOutcomes()];
    this.stats = this.aggregateStats(null);
  }

  private clearRoundEnd(): void {
    if (this.roundEndTimer !== null) {
      globalThis.clearTimeout(this.roundEndTimer);
      this.roundEndTimer = null;
    }
    this.roundEnding = false;
    this.roundEndsIn = 0;
  }

  private beginRoundEnd = (): void => {
    if (this.roundEnding || this.roundResultOpen || this.roundFinalized) {
      return;
    }
    if (this.isFinalExpectedResolved()) {
      this.finishRound();
      return;
    }

    this.roundEnding = true;
    this.roundEndDeadline = this.now() + ROUND_GRACE_MS;
    this.roundEndsIn = Math.ceil(ROUND_GRACE_MS / 1000);
    this.roundEndTimer = globalThis.setTimeout(() => {
      this.roundEndTimer = null;
      this.finishRound();
    }, ROUND_GRACE_MS);
  };

  private isFinalExpectedResolved(): boolean {
    const finalIndex = CHARACTERS_PER_ROUND - 1;
    return (
      this.scoring !== null &&
      this.scoring.getExpected().length > finalIndex &&
      this.scoring.isExpectedResolved(finalIndex)
    );
  }

  private finishRound = (): void => {
    if (this.roundResultOpen || this.roundFinalized || !this.scoring) {
      return;
    }
    this.clearRoundEnd();
    this.stopLoops();
    this.finalizeCurrentRound(true);
    this.roundResultOpen = true;
    this.roundStarting = false;
    this.inputNotice = '';
    this.persistSession();
    void this.engine?.pause();
  };

  start = async (): Promise<void> => {
    if (this.disposed) {
      return;
    }
    if (
      this.phase === 'starting' ||
      this.phase === 'running' ||
      this.phase === 'paused'
    ) {
      return;
    }

    const epoch = ++this.sessionEpoch;
    this.stopLoops();
    this.clearRoundEnd();
    if (this.engine) {
      await this.closeEngine();
    }
    if (epoch !== this.sessionEpoch) {
      return;
    }
    this.sessionActive = false;
    this.error = undefined;
    this.inputNotice = '';
    this.outcomes = [];
    this.recoveredSession = null;
    this.scheduled = [];
    this.audioGroupIndex = -1;
    this.lastHeardIndex = 0;
    this.lastCompletedIndex = -1;
    this.roundsCompleted = 0;
    this.roundResultOpen = false;
    this.roundStarting = false;
    this.roundFinalized = false;
    this.completedHeard = 0;
    this.completedCorrect = 0;
    this.completedWrong = 0;
    this.completedOmitted = 0;
    this.activeSet = [...getActiveSet(this.activeOrder, this.stage)];
    this.scoring = new ScoringSession();
    this.stats = this.aggregateStats(null);
    this.startedAt = this.now();
    this.endedAt = 0;
    if (this.sessionStorage) {
      clearSessionSnapshot(this.sessionStorage);
    }
    this.savePreferencesNow();

    try {
      const engine = this.engineFactory({
        activeSet: this.activeSet,
        wpm: this.wpm,
        toneHz: this.toneHz,
        maxCharacters: CHARACTERS_PER_ROUND,
        onStatus: this.handleEngineStatus,
      });
      this.engine = engine;
      await engine.start();

      if (this.disposed || epoch !== this.sessionEpoch) {
        await engine.close();
        return;
      }

      if (engine.state === 'running' || engine.state === 'paused') {
        this.sessionActive = true;
        if (engine.state === 'running') {
          this.startLoops();
          this.syncHeard();
        }
      }
    } catch (error) {
      if (epoch !== this.sessionEpoch) {
        return;
      }
      this.sessionActive = false;
      this.phase = 'error';
      this.error = error instanceof Error ? error.message : String(error);
    }
  };

  restartAfterPause = async (): Promise<void> => {
    if (this.roundStarting) {
      return;
    }
    if (!this.engine) {
      await this.start();
      return;
    }

    const epoch = ++this.sessionEpoch;
    this.stopLoops();
    this.clearRoundEnd();
    this.scoring = new ScoringSession();
    this.outcomes = [];
    this.scheduled = [];
    this.audioGroupIndex = -1;
    this.lastHeardIndex = 0;
    this.lastCompletedIndex = -1;
    this.roundsCompleted = 0;
    this.roundResultOpen = false;
    this.roundStarting = true;
    this.roundFinalized = false;
    this.completedHeard = 0;
    this.completedCorrect = 0;
    this.completedWrong = 0;
    this.completedOmitted = 0;
    this.activeSet = [...getActiveSet(this.activeOrder, this.stage)];
    this.stats = this.aggregateStats(null);
    this.startedAt = this.now();
    this.endedAt = 0;
    this.inputNotice = '';
    this.recoveredSession = null;
    if (this.sessionStorage) {
      clearSessionSnapshot(this.sessionStorage);
    }

    try {
      await this.engine.restart();
      if (epoch !== this.sessionEpoch) {
        return;
      }
      if (this.engine.state === 'running') {
        this.roundStarting = false;
        this.sessionActive = true;
        this.startLoops();
        this.syncHeard();
        this.savePreferencesNow();
      } else {
        this.roundStarting = false;
      }
    } catch (error) {
      if (epoch !== this.sessionEpoch) {
        return;
      }
      this.roundStarting = false;
      this.sessionActive = false;
      this.phase = 'error';
      this.error = error instanceof Error ? error.message : String(error);
    }
  };

  stop = async (): Promise<void> => {
    if (this.phase !== 'running' && this.phase !== 'paused') {
      return;
    }
    this.stopLoops();
    this.syncHeard();
    this.clearRoundEnd();
    this.finalizeCurrentRound(false);
    this.endedAt = this.now();
    this.roundResultOpen = false;
    this.roundStarting = false;
    this.inputNotice = '';
    await this.engine?.stop();
    this.sessionActive = false;
    this.persistSession();
  };

  continueRound = async (): Promise<void> => {
    if (!this.roundResultOpen || this.roundStarting || !this.engine) {
      return;
    }

    const epoch = ++this.sessionEpoch;
    this.roundStarting = true;
    this.clearRoundEnd();
    this.scoring = new ScoringSession();
    this.roundFinalized = false;
    this.outcomes = [];
    this.scheduled = [];
    this.audioGroupIndex = -1;
    this.lastHeardIndex = 0;
    this.lastCompletedIndex = -1;
    this.inputNotice = '';
    this.stats = this.aggregateStats(null);

    try {
      await this.engine.restart();
      if (epoch !== this.sessionEpoch) {
        return;
      }
      if (this.engine.state === 'running') {
        this.roundResultOpen = false;
        this.roundStarting = false;
        this.sessionActive = true;
        this.startLoops();
        this.syncHeard();
        this.savePreferencesNow();
      } else {
        this.roundResultOpen = false;
        this.roundStarting = false;
      }
    } catch (error) {
      if (epoch !== this.sessionEpoch) {
        return;
      }
      this.roundResultOpen = false;
      this.roundStarting = false;
      this.sessionActive = false;
      this.phase = 'error';
      this.error = error instanceof Error ? error.message : String(error);
    }
  };

  newSession = async (): Promise<void> => {
    if (this.disposed) {
      return;
    }
    this.sessionEpoch += 1;
    this.stopLoops();
    this.clearRoundEnd();
    await this.closeEngine();
    this.sessionActive = false;
    this.scoring = null;
    this.stats = { ...EMPTY_STATS };
    this.outcomes = [];
    this.recoveredSession = null;
    this.scheduled = [];
    this.activeSet = [];
    this.audioGroupIndex = -1;
    this.lastHeardIndex = 0;
    this.lastCompletedIndex = -1;
    this.roundsCompleted = 0;
    this.roundResultOpen = false;
    this.roundStarting = false;
    this.roundFinalized = false;
    this.completedHeard = 0;
    this.completedCorrect = 0;
    this.completedWrong = 0;
    this.completedOmitted = 0;
    this.startedAt = 0;
    this.endedAt = 0;
    this.error = undefined;
    this.inputNotice = '';
    if (this.sessionStorage) {
      clearSessionSnapshot(this.sessionStorage);
    }
    this.phase = 'idle';
  };

  dispose = (): void => {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.sessionEpoch += 1;
    this.stopLoops();
    this.clearRoundEnd();
    if (this.noticeTimer !== null) {
      globalThis.clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
    if (this.prefsSaveTimer !== null) {
      globalThis.clearTimeout(this.prefsSaveTimer);
      this.prefsSaveTimer = null;
    }
    this.savePreferencesNow();
    this.persistSession();
    if (this.pageHideHandler && typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pageHideHandler);
      this.pageHideHandler = null;
    }
    const engine = this.engine;
    this.engine = null;
    this.scoring = null;
    if (engine) {
      void engine.close();
    }
  };

  setOrder(value: string): void {
    if (
      this.phase === 'starting' ||
      this.phase === 'running' ||
      this.phase === 'paused'
    ) {
      return;
    }
    if (!(value in ORDER_PRESETS) || this.orderId === value) {
      return;
    }
    this.orderId = value as OrderId;
    this.stage = 1;
    this.schedulePreferencesSave();
  }

  setStage(value: number): void {
    if (
      this.phase === 'starting' ||
      this.phase === 'running' ||
      this.phase === 'paused'
    ) {
      return;
    }
    if (!Number.isFinite(value)) {
      return;
    }
    this.stage = clamp(Math.round(value), 1, STAGE_COUNT);
    this.schedulePreferencesSave();
  }

  setWpm(value: number): void {
    if (!Number.isFinite(value)) {
      return;
    }
    this.wpm = clamp(Math.round(value), WPM_MIN, WPM_MAX);
    this.engine?.setWpm(this.wpm);
    this.schedulePreferencesSave();
  }

  setToneHz(value: number): void {
    if (!Number.isFinite(value)) {
      return;
    }
    this.toneHz = snapToneHz(value, this.toneHz);
    this.engine?.setToneHz(this.toneHz);
    this.schedulePreferencesSave();
  }

  typeCharacter = (char: string): void => {
    if (this.phase !== 'running' || !this.scoring) {
      return;
    }
    const normalized = char.toUpperCase();
    if (normalized.length !== 1 || !hasMorseCode(normalized)) {
      return;
    }

    // Ensure every character whose audio has started is in the expected
    // stream before accepting the key. Otherwise a skipped character can be
    // misread as a wrong attempt at the previous character.
    this.syncHeard();
    if (this.roundResultOpen || this.roundFinalized) {
      return;
    }

    if (this.isFinalExpectedResolved()) {
      if (this.roundEnding) {
        this.finishRound();
      } else {
        this.showNotice('Wait for the round to end');
      }
      return;
    }

    if (this.scoring.getTyped().length >= this.scoring.getExpected().length) {
      this.showNotice('Wait for the next character');
      return;
    }

    const minimumInputIndex =
      this.audioGroupIndex <= 0
        ? 0
        : (this.audioGroupIndex - 1) * GROUP_SIZE;
    if (!this.scoring.canAcceptTyped(normalized, minimumInputIndex)) {
      this.showNotice('Too far behind — current or previous group only');
      return;
    }

    if (this.scoring.addTyped(normalized)) {
      // Reconcile immediately so skipped characters resolve as omissions
      // instead of a wrong match on the previous slot.
      this.applyOutcomes();
      if (this.roundEnding && this.isFinalExpectedResolved()) {
        this.finishRound();
      }
    } else {
      this.showNotice('Wait for the next character');
    }
  };

  handleInputKeydown = (event: KeyboardEvent): void => {
    if (this.phase !== 'running') {
      return;
    }
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (event.key === 'Backspace') {
      event.preventDefault();
      this.showNotice('Backspace is disabled');
      return;
    }
    if (event.key === ' ') {
      event.preventDefault();
    }
  };

  private handleEngineStatus = (status: EngineStatus): void => {
    if (this.disposed) {
      return;
    }
    // Resuming goes through "starting"; keep the pause overlay visible until
    // the engine is actually running again.
    if (status.state === 'starting' && this.sessionActive) {
      return;
    }
    this.phase = status.state;
    this.error = status.error;
    // Leaving the app (or losing the audio engine) during the finishing
    // window follows the same anti-cheat rule as any other interruption: the
    // round is not completed and starting again resets the session.
    if (status.state !== 'running' && this.roundEnding && !this.roundResultOpen) {
      this.clearRoundEnd();
    }
    if (status.state === 'error') {
      this.sessionActive = false;
      this.stopLoops();
    }
  };

  private startLoops(): void {
    this.stopLoops();
    this.uiTimer = globalThis.setInterval(this.syncHeard, SYNC_INTERVAL_MS);
  }

  private stopLoops(): void {
    if (this.uiTimer !== null) {
      globalThis.clearInterval(this.uiTimer);
      this.uiTimer = null;
    }
  }

  private syncHeard = (): void => {
    const engine = this.engine;
    const scoring = this.scoring;
    if (!engine || !scoring || this.roundFinalized || this.roundResultOpen) {
      return;
    }
    const scheduler = engine.getScheduler();
    if (!scheduler) {
      return;
    }

    const now = scheduler.now();
    const events = scheduler.getScheduled();
    for (const event of events) {
      if (event.index < this.lastHeardIndex) {
        continue;
      }
      if (event.startTime <= now) {
        scoring.addHeard(event.char);
        this.lastHeardIndex = event.index + 1;
      }
    }

    this.scheduled = events.slice(-SCHEDULE_WINDOW);
    this.audioGroupIndex = scheduler.getCurrent(now)?.groupIndex ?? -1;

    let latestCompleted = this.lastCompletedIndex;
    for (const event of events) {
      if (event.index <= latestCompleted) {
        continue;
      }
      if (event.startTime + event.duration <= now) {
        latestCompleted = event.index;
      }
    }

    // Reconcile once per completed character, not on a wall-clock cadence.
    // This keeps the group display from revealing several characters at once.
    if (latestCompleted > this.lastCompletedIndex) {
      this.lastCompletedIndex = latestCompleted;
      this.applyOutcomes();
      this.persistSession();
      if (latestCompleted >= CHARACTERS_PER_ROUND - 1) {
        this.beginRoundEnd();
      }
    }

    if (this.roundEnding) {
      this.roundEndsIn = Math.max(
        0,
        Math.ceil((this.roundEndDeadline - this.now()) / 1000),
      );
    }
  };

  private applyOutcomes(): void {
    if (!this.scoring || this.roundFinalized) {
      return;
    }
    this.scoring.reconcile();
    const round = this.scoring.getStats();
    this.stats = this.aggregateStats(round);
    this.outcomes = [...this.scoring.getOutcomes()];
  }

  resetPreferences(): void {
    if (
      this.phase === 'starting' ||
      this.phase === 'running' ||
      this.phase === 'paused'
    ) {
      return;
    }
    if (this.prefsSaveTimer !== null) {
      globalThis.clearTimeout(this.prefsSaveTimer);
      this.prefsSaveTimer = null;
    }
    if (this.settingsStorage) {
      try {
        clearPreferences(this.settingsStorage);
      } catch {
        // Storage may be unavailable.
      }
    }
    const defaults = createDefaultPreferences({
      orderId: ORDER_ID,
      stageCount: STAGE_COUNT,
    });
    this.orderId = ORDER_ID;
    this.stage = defaults.kochStage;
    this.wpm = defaults.wpm;
    this.toneHz = defaults.toneHz;
    this.savePreferencesNow();
  }

  private restoreSession(): void {
    if (!this.sessionStorage) {
      return;
    }
    const snapshot = loadSessionSnapshot(this.sessionStorage, {
      orderId: ORDER_ID,
      allowedOrderIds: ORDER_IDS,
      stageCount: STAGE_COUNT,
    });
    if (!snapshot) {
      clearSessionSnapshot(this.sessionStorage);
      return;
    }
    if (snapshot.stats.heard === 0) {
      clearSessionSnapshot(this.sessionStorage);
      return;
    }

    this.orderId = snapshot.orderId as OrderId;
    this.stage = snapshot.stage;
    this.wpm = snapshot.wpm;
    this.toneHz = snapshot.toneHz;
    this.stats = snapshot.stats;
    this.activeSet = [...getActiveSet(this.activeOrder, snapshot.stage)];
    this.startedAt = snapshot.startedAt;
    this.endedAt = snapshot.endedAt;
    this.recoveredSession = snapshot.completed ? 'completed' : 'interrupted';
    this.phase = 'stopped';
    this.savePreferencesNow();
  }

  private savePreferencesNow(): void {
    if (!this.settingsStorage) {
      return;
    }
    try {
      savePreferences(this.settingsStorage, {
        version: PREFERENCES_VERSION,
        orderId: this.orderId,
        wpm: this.wpm,
        toneHz: this.toneHz,
        kochStage: this.stage,
      });
    } catch {
      // Storage may be unavailable or full.
    }
  }

  private schedulePreferencesSave(): void {
    if (!this.settingsStorage) {
      return;
    }
    if (this.prefsSaveTimer !== null) {
      globalThis.clearTimeout(this.prefsSaveTimer);
    }
    this.prefsSaveTimer = globalThis.setTimeout(() => {
      this.prefsSaveTimer = null;
      this.savePreferencesNow();
    }, 200);
  }

  private persistSession(): void {
    if (!this.sessionStorage || !this.scoring || this.startedAt === 0) {
      return;
    }
    const snapshot: SessionSnapshot = {
      version: SESSION_SNAPSHOT_VERSION,
      orderId: this.orderId,
      completed: this.phase === 'stopped',
      stage: this.stage,
      wpm: this.wpm,
      toneHz: this.toneHz,
      startedAt: this.startedAt,
      endedAt: this.endedAt === 0 ? this.now() : this.endedAt,
      stats: this.stats,
    };
    saveSessionSnapshot(this.sessionStorage, snapshot);
  }

  private async closeEngine(): Promise<void> {
    const engine = this.engine;
    this.engine = null;
    if (engine) {
      await engine.close();
    }
  }

  private showNotice(message: string): void {
    this.inputNotice = message;
    if (this.noticeTimer !== null) {
      globalThis.clearTimeout(this.noticeTimer);
    }
    this.noticeTimer = globalThis.setTimeout(() => {
      this.inputNotice = '';
      this.noticeTimer = null;
    }, 1_200);
  }
}
