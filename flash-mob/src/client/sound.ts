import { readLocal, writeLocal } from './api.ts';

export type SoundKind = 'lock' | 'shutter' | 'print' | 'zoom' | 'scoop' | 'wind';

export class Sound {
  private audio?: AudioContext;
  private active = false;
  muted = readLocal<boolean>('mute') ?? false;

  unlock() {
    if (this.muted || document.hidden) return;
    try {
      this.audio ??= new AudioContext();
      this.active = true;
      void this.audio.resume().catch(() => undefined);
    } catch { /* Audio is optional. */ }
  }

  setMuted(value: boolean) {
    this.muted = value;
    writeLocal('mute', value);
    if (value) this.suspend();
    else this.unlock();
  }

  suspend() {
    this.active = false;
    void this.audio?.suspend().catch(() => undefined);
  }

  play(kind: SoundKind) {
    const audio = this.audio;
    if (!audio || !this.active || this.muted || document.hidden || audio.state !== 'running') return;
    const notes: Record<SoundKind, number[]> = {
      lock: [640, 880],
      shutter: [210, 118, 86],
      print: [148, 196],
      zoom: [340, 490],
      scoop: [523, 659, 784, 1046],
      wind: [280, 330],
    };
    const wave = kind === 'shutter' || kind === 'wind' ? 'triangle' : 'sine';
    for (const [index, frequency] of notes[kind].entries()) {
      const time = audio.currentTime + 0.044 * index;
      const oscillator = audio.createOscillator();
      const volume = audio.createGain();
      oscillator.type = wave;
      oscillator.frequency.setValueAtTime(frequency, time);
      volume.gain.setValueAtTime(0.002, time);
      volume.gain.exponentialRampToValueAtTime(kind === 'scoop' ? 0.13 : 0.11, time + 0.012);
      volume.gain.exponentialRampToValueAtTime(0.002, time + 0.078);
      oscillator.connect(volume).connect(audio.destination);
      oscillator.start(time);
      oscillator.stop(time + 0.086);
    }
  }
}
