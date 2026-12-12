export interface WakeLockHandle {
  release(): Promise<void>;
}

type WakeLockNavigator = Navigator & {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockHandle>;
  };
};

type AudioSessionNavigator = Navigator & {
  audioSession?: {
    type: string;
  };
};

let silentAudio: HTMLAudioElement | null = null;
let silentAudioUrl: string | null = null;

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function createSilentWavUrl(): string {
  const sampleRate = 8_000;
  const seconds = 1;
  const dataSize = sampleRate * seconds * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

/**
 * Older iOS versions ignore `navigator.audioSession`. A silent looping audio
 * element promotes the Web Audio session to playback audio, so the hardware
 * silent switch does not mute the Morse tone.
 */
export function startSilentAudioFallback(): void {
  if (
    typeof document === 'undefined' ||
    typeof navigator === 'undefined' ||
    !isIOS()
  ) {
    return;
  }
  if ((navigator as AudioSessionNavigator).audioSession) {
    return;
  }

  if (!silentAudio) {
    silentAudioUrl ??= createSilentWavUrl();
    silentAudio = document.createElement('audio');
    silentAudio.src = silentAudioUrl;
    silentAudio.loop = true;
    silentAudio.preload = 'auto';
    silentAudio.setAttribute('playsinline', '');
    silentAudio.setAttribute('aria-hidden', 'true');
    silentAudio.style.display = 'none';
    document.body.appendChild(silentAudio);
  }

  void silentAudio.play().catch(() => {
    // Playback can still be rejected; the normal unlock path will retry.
  });
}

export function stopSilentAudioFallback(): void {
  if (silentAudio) {
    silentAudio.pause();
    silentAudio.currentTime = 0;
  }
}

/**
 * Silent one-sample source used to unlock Web Audio during a user gesture.
 * Call from a click/tap handler, before starting the scheduler.
 */
export async function unlockAudioContext(context: AudioContext): Promise<void> {
  if (context.state === 'closed') {
    throw new Error('Cannot unlock a closed AudioContext.');
  }

  // Start this before any await so older iOS still associates it with the tap.
  startSilentAudioFallback();

  if (context.state !== 'running') {
    await context.resume();
  }

  const buffer = context.createBuffer(1, 1, context.sampleRate);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start(0);
}

/**
 * Ask iOS to treat Web Audio as playback audio rather than ambient audio.
 * Progressive enhancement; silently no-ops where unsupported.
 */
export function configurePlaybackAudioSession(): void {
  if (typeof navigator === 'undefined') {
    return;
  }
  const audioSession = (navigator as AudioSessionNavigator).audioSession;
  if (audioSession) {
    try {
      audioSession.type = 'playback';
    } catch {
      // Best-effort platform hint.
    }
  }
}

export async function requestScreenWakeLock(): Promise<WakeLockHandle | null> {
  if (typeof navigator === 'undefined') {
    return null;
  }
  const wakeLock = (navigator as WakeLockNavigator).wakeLock;
  if (!wakeLock) {
    return null;
  }
  try {
    return await wakeLock.request('screen');
  } catch {
    return null;
  }
}

export function isDocumentVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible';
}
