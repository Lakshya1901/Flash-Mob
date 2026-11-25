import { readLocal, writeLocal } from './api.ts';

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

  play(kind: 'lock' | 'shutter' | 'print' | 'flip') {
    const audio = this.audio;
    if (!audio || !this.active || this.muted || document.hidden || audio.state !== 'running') return;
    const notes = { lock: [640, 835], shutter: [171, 105], print: [138, 182], flip: [325, 452] };
    for (const [index, frequency] of notes[kind].entries()) {
      const time = audio.currentTime + 0.05 * index;
      const oscillator = audio.createOscillator();
      const volume = audio.createGain();
      oscillator.type = kind === 'shutter' ? 'triangle' : 'sine';
      oscillator.frequency.setValueAtTime(frequency, time);
      volume.gain.setValueAtTime(0.002, time);
      volume.gain.exponentialRampToValueAtTime(0.12, time + 0.013);
      volume.gain.exponentialRampToValueAtTime(0.002, time + 0.076);
      oscillator.connect(volume).connect(audio.destination);
      oscillator.start(time);
      oscillator.stop(time + 0.084);
    }
  }
}
