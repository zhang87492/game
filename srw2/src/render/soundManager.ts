import type { GameSettings } from '../types/game';
export type SoundCue = 'tap' | 'attack' | 'explosion' | 'heal' | 'spirit' | 'mapWeapon' | 'alert';
const files: Record<SoundCue, string> = { tap: 'pushbutton.mp3', attack: 'huoqiu.mp3', explosion: 'boom.mp3', heal: 'recover.mp3', spirit: 'dian.mp3', mapWeapon: 'weapon66.mp3', alert: 'dididi.mp3' };
/** Local effects only. No network requests, background music, or generated melodies. */
export class SoundManager {
  private context: AudioContext | null = null;
  private active = new Set<HTMLAudioElement>();
  private master: GainNode | null = null;
  private enabled: boolean;
  constructor(settings: Pick<GameSettings, 'soundEnabled'>) { this.enabled = settings.soundEnabled; }
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.master && this.context) this.master.gain.setValueAtTime(enabled ? 0.12 : 0, this.context.currentTime);
    if (!enabled) { for (const audio of this.active) { audio.pause(); audio.currentTime = 0; } this.active.clear(); }
  }
  unlock(): void {
    if (!this.enabled) return;
    try { this.ensureContext(); void this.context?.resume().catch(() => {}); } catch { /* Audio is optional. */ }
  }
  play(cue: SoundCue): void {
    if (!this.enabled) return;
    const audio = new Audio(`${import.meta.env.BASE_URL}assets/audio/wav/${files[cue]}`);
    audio.volume = 0.45; this.active.add(audio);
    const clean = () => { this.active.delete(audio); audio.onended = null; audio.onerror = null; };
    const fallback = () => { clean(); if (this.enabled) this.click(cue === 'alert' ? 280 : 640); };
    audio.onended = clean; audio.onerror = fallback;
    try { void audio.play().catch(() => { if (this.active.has(audio)) fallback(); }); } catch { fallback(); }
  }
  private ensureContext(): void {
    if (this.context || typeof AudioContext === 'undefined') return;
    this.context = new AudioContext(); this.master = this.context.createGain(); this.master.gain.value = this.enabled ? 0.12 : 0;
    this.master.connect(this.context.destination);
  }
  /** A short nonmusical UI tick is the decoding/autoplay fallback. */
  private click(frequency: number): void {
    if (!this.enabled) return;
    try {
      this.ensureContext(); const context = this.context; if (!context || !this.master || context.state !== 'running') return;
      const oscillator = context.createOscillator(); const envelope = context.createGain();
      oscillator.type = 'triangle'; oscillator.frequency.value = frequency;
      envelope.gain.setValueAtTime(0.7, context.currentTime); envelope.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.045);
      oscillator.connect(envelope); envelope.connect(this.master); oscillator.start(); oscillator.stop(context.currentTime + 0.05);
      oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
    } catch { /* Silent fallback for devices without Web Audio support. */ }
  }
  destroy(): void { this.setEnabled(false); void this.context?.close().catch(() => {}); }
}
