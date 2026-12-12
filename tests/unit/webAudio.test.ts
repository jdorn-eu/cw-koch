import { describe, expect, it, vi } from 'vitest';
import type { ScheduledCharacter } from '../../src/lib/audio/types';
import { WebAudioOutput } from '../../src/lib/audio/webAudio';

class MockGainParam {
  value = 0;
  setValueAtTime = vi.fn((value: number) => {
    this.value = value;
  });
}

class MockGainNode {
  gain = new MockGainParam();
  connect = vi.fn();
  disconnect = vi.fn();
}

class MockAudioBuffer {
  readonly data: Float32Array;

  constructor(length: number) {
    this.data = new Float32Array(length);
  }

  getChannelData(): Float32Array {
    return this.data;
  }
}

class MockBufferSource {
  buffer: MockAudioBuffer | null = null;
  connect = vi.fn();
  start = vi.fn((_when?: number) => {});
  stop = vi.fn();
  onended: (() => void) | null = null;
}

class MockAudioContext {
  currentTime = 1;
  sampleRate = 48_000;
  state: AudioContextState = 'running';
  destination = {};
  readonly gains: MockGainNode[] = [];
  readonly buffers: MockAudioBuffer[] = [];
  readonly sources: MockBufferSource[] = [];
  private readonly listeners = new Set<() => void>();

  createGain(): MockGainNode {
    const gain = new MockGainNode();
    this.gains.push(gain);
    return gain;
  }

  createBuffer(_channels: number, length: number): MockAudioBuffer {
    const buffer = new MockAudioBuffer(length);
    this.buffers.push(buffer);
    return buffer;
  }

  createBufferSource(): MockBufferSource {
    const source = new MockBufferSource();
    this.sources.push(source);
    return source;
  }

  async resume(): Promise<void> {
    this.state = 'running';
  }

  async suspend(): Promise<void> {
    this.state = 'suspended';
  }

  async close(): Promise<void> {
    this.state = 'closed';
  }

  addEventListener(_type: string, listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: string, listener: () => void): void {
    this.listeners.delete(listener);
  }

  emitStateChange(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

function asContext(context: MockAudioContext): AudioContext {
  return context as unknown as AudioContext;
}

function character(overrides: Partial<ScheduledCharacter> = {}): ScheduledCharacter {
  return {
    index: 0,
    char: 'K',
    groupIndex: 0,
    indexInGroup: 0,
    startTime: 2,
    duration: 0.9,
    gapAfter: 0.3,
    wpm: 12,
    toneHz: 600,
    ...overrides,
  };
}

describe('WebAudioOutput', () => {
  it('creates a buffer and schedules a source at the requested time', () => {
    const context = new MockAudioContext();
    const output = new WebAudioOutput(asContext(context), { volume: 0.4 });

    output.schedule(character());

    expect(context.buffers).toHaveLength(1);
    expect(context.buffers[0].data).toHaveLength(43_200);
    expect(context.buffers[0].data.some((sample) => sample !== 0)).toBe(true);
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].buffer).toBe(context.buffers[0]);
    expect(context.sources[0].start).toHaveBeenCalledWith(2);
    expect(context.sources[0].connect).toHaveBeenCalledWith(context.gains[0]);
    expect(context.gains[0].gain.value).toBe(0.4);
    expect(output.scheduledSourceCount).toBe(1);
  });

  it('uses unity master gain by default', () => {
    const context = new MockAudioContext();
    new WebAudioOutput(asContext(context));
    expect(context.gains[0].gain.value).toBe(1);
  });

  it('clamps past start times to just after the current time', () => {
    const context = new MockAudioContext();
    context.currentTime = 5;
    const output = new WebAudioOutput(asContext(context));
    output.schedule(character({ startTime: 1 }));
    expect(context.sources[0].start).toHaveBeenCalledWith(5.005);
  });

  it('stops and forgets sources', () => {
    const context = new MockAudioContext();
    const output = new WebAudioOutput(asContext(context));
    output.schedule(character());
    output.schedule(character({ index: 1, startTime: 3 }));

    output.stop();

    expect(context.sources[0].stop).toHaveBeenCalled();
    expect(context.sources[1].stop).toHaveBeenCalled();
    expect(output.scheduledSourceCount).toBe(0);
  });

  it('removes a source when it ends', () => {
    const context = new MockAudioContext();
    const output = new WebAudioOutput(asContext(context));
    output.schedule(character());
    expect(output.scheduledSourceCount).toBe(1);
    context.sources[0].onended?.();
    expect(output.scheduledSourceCount).toBe(0);
  });

  it('sets volume and validates it', () => {
    const context = new MockAudioContext();
    const output = new WebAudioOutput(asContext(context));
    output.setVolume(0.8);
    expect(context.gains[0].gain.setValueAtTime).toHaveBeenCalledWith(0.8, 1);
    expect(() => output.setVolume(2)).toThrow(RangeError);
    expect(() => new WebAudioOutput(asContext(context), { volume: -1 })).toThrow(
      RangeError,
    );
  });

  it('exposes and subscribes to context state', async () => {
    const context = new MockAudioContext();
    context.state = 'suspended';
    const output = new WebAudioOutput(asContext(context));
    expect(output.state).toBe('suspended');

    const listener = vi.fn();
    const unsubscribe = output.onStateChange(listener);
    context.emitStateChange();
    expect(listener).toHaveBeenCalledWith('suspended');
    unsubscribe();
    context.emitStateChange();
    expect(listener).toHaveBeenCalledTimes(1);

    await output.resume();
    expect(context.state).toBe('running');
    await output.suspend();
    expect(context.state).toBe('suspended');
  });

  it('unlocks the context', async () => {
    const context = new MockAudioContext();
    context.state = 'suspended';
    const output = new WebAudioOutput(asContext(context));

    await output.unlock();

    expect(context.state).toBe('running');
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].start).toHaveBeenCalledWith(0);
  });

  it('closes the context', async () => {
    const context = new MockAudioContext();
    const output = new WebAudioOutput(asContext(context));
    output.schedule(character());

    await output.close();

    expect(context.sources[0].stop).toHaveBeenCalled();
    expect(context.gains[0].disconnect).toHaveBeenCalled();
    expect(context.state).toBe('closed');
  });
});
