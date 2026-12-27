import type { CombatVisualEvent } from '../core/types';

export type SfxName =
  | 'click'
  | 'rotate'
  | 'refresh'
  | 'lock'
  | 'sell'
  | 'merge'
  | 'bell'
  | 'cook'
  | 'process'
  | 'portal'
  | 'load'
  | 'coin'
  | 'throw'
  | 'hit'
  | 'oil'
  | 'ice'
  | 'spice'
  | 'stink'
  | 'crit'
  | 'steam'
  | 'burp'
  | 'bite'
  | 'wok'
  | 'rain'
  | 'boss'
  | 'win'
  | 'lose';

// Cheerful kitchen jazz (build) & upbeat kitchen march (combat) in MIDI semitones (C4=60)
const BUILD_MELODY = [72, 0, 76, 79, 81, 0, 79, 76, 74, 0, 77, 79, 76, 0, 72, 0];
const BUILD_BASS = [48, 0, 55, 0, 53, 0, 55, 0, 50, 0, 55, 0, 48, 0, 43, 0];
const COMBAT_MELODY = [72, 72, 76, 79, 84, 79, 76, 79, 81, 79, 77, 74, 76, 79, 72, 0];
const COMBAT_BASS = [48, 55, 48, 55, 53, 60, 53, 60, 50, 57, 55, 59, 48, 55, 48, 43];

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private voices = 0;
  private last: Partial<Record<SfxName, number>> = {};
  muted = false;
  private phase: 'build' | 'combat' = 'build';
  private musicTimer = 0;
  private stepIdx = 0;

  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 4;
      this.master.connect(comp);
      comp.connect(ctx.destination);
      this.music = ctx.createGain();
      this.music.gain.value = 0.22;
      this.music.connect(this.master);
      this.noiseBuf = this.makeNoiseBuffer(ctx, 0.5);
    } catch {
      this.ctx = null;
    }
  }

  private makeNoiseBuffer(ctx: AudioContext, sec: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.03);
    }
  }

  setPhase(phase: 'build' | 'combat'): void {
    if (this.phase === phase) return;
    this.phase = phase;
    this.stepIdx = 0;
    if (this.music && this.ctx) {
      this.music.gain.cancelScheduledValues(this.ctx.currentTime);
      this.music.gain.setTargetAtTime(phase === 'combat' ? 0.24 : 0.16, this.ctx.currentTime, 0.18);
    }
  }

  tick(dt: number): void {
    if (!this.ctx || !this.music || this.muted || this.ctx.state !== 'running') return;
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    const combat = this.phase === 'combat';
    this.musicTimer = combat ? 0.175 : 0.27;
    const idx = this.stepIdx % 16;
    const mel = (combat ? COMBAT_MELODY : BUILD_MELODY)[idx] ?? 0;
    const bass = (combat ? COMBAT_BASS : BUILD_BASS)[idx] ?? 0;
    if (mel > 0) {
      this.note(midiToHz(mel), combat ? 0.14 : 0.2, combat ? 'triangle' : 'sine', this.music, combat ? 0.14 : 0.11);
    }
    if (bass > 0) {
      this.note(midiToHz(bass), combat ? 0.15 : 0.22, 'triangle', this.music, 0.12);
    }
    if (combat && idx % 4 === 0) {
      this.kick(this.music, 0.11);
    } else if (combat && idx % 4 === 2) {
      this.noise(0.04, 2400, 'highpass', this.music, 0.05);
    }
    this.stepIdx = (this.stepIdx + 1) % 16;
  }

  consume(events: CombatVisualEvent[]): void {
    for (const ev of events) {
      switch (ev.kind) {
        case 'dish_cook':
          this.play('cook');
          break;
        case 'dish_process':
          if (ev.facilityId === 'proc_flame') this.play('spice');
          else if (ev.facilityId === 'proc_ice') this.play('ice');
          else if (ev.facilityId === 'proc_fryer') this.play('oil');
          else if (ev.facilityId === 'proc_stinky') this.play('stink');
          else this.play('process');
          break;
        case 'dish_portal':
          this.play('portal');
          break;
        case 'cat_coin':
          this.play('coin');
          break;
        case 'throw':
          this.play('throw');
          break;
        case 'hit':
          if (ev.isCrit) this.play('crit');
          else this.play('hit');
          break;
        case 'reaction':
          this.play('steam');
          break;
        case 'zombie_satisfied':
          this.play('burp');
          this.play('coin');
          break;
        case 'combo_tier':
          this.playComboBell(ev.tier);
          break;
        case 'counter_bite':
          this.play('bite');
          break;
        case 'boss_intro':
        case 'boss_roar':
        case 'boss_enrage':
          this.play('boss');
          break;
        case 'skill_wok':
          this.play('wok');
          break;
        case 'skill_rain_impact':
          this.play('oil');
          break;
        case 'merge_star':
          this.play('merge');
          break;
        default:
          break;
      }
    }
  }

  playComboBell(tier: 3 | 5 | 10): void {
    if (!this.ctx || !this.master || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if ((this.last.bell ?? 0) + 0.18 > now) return;
    this.last.bell = now;
    const hz = tier >= 10 ? 1568 : tier >= 5 ? 1318 : 1174;
    this.note(hz, 0.28, 'sine', this.master, 0.2);
    this.note(hz * 1.5, 0.22, 'triangle', this.master, 0.1, 0.04);
  }

  play(name: SfxName): void {
    if (!this.ctx || !this.master || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const cool =
      name === 'hit' || name === 'throw' || name === 'cook' || name === 'process'
        ? 0.055
        : name === 'coin'
          ? 0.07
          : 0.09;
    if ((this.last[name] ?? 0) + cool > now) return;
    if (this.voices >= 24) return;
    this.last[name] = now;
    const d = this.master;

    switch (name) {
      case 'click':
        this.sweep(520, 740, 0.055, 'triangle', d, 0.14);
        break;
      case 'rotate':
        this.sweep(320, 560, 0.07, 'sine', d, 0.12);
        this.note(760, 0.04, 'triangle', d, 0.08, 0.04);
        break;
      case 'refresh':
        this.noise(0.11, 1800, 'bandpass', d, 0.12);
        this.sweep(480, 680, 0.08, 'triangle', d, 0.1);
        break;
      case 'lock':
        this.note(880, 0.06, 'sine', d, 0.12);
        this.note(1320, 0.09, 'sine', d, 0.1, 0.05);
        break;
      case 'sell':
        this.note(988, 0.07, 'sine', d, 0.13);
        this.note(1319, 0.13, 'sine', d, 0.14, 0.055);
        break;
      case 'coin':
        this.note(1174, 0.06, 'sine', d, 0.11);
        this.note(1568, 0.14, 'sine', d, 0.12, 0.05);
        break;
      case 'merge':
        [523, 659, 784, 1046].forEach((hz, i) => {
          this.note(hz, 0.24, 'triangle', d, 0.16, i * 0.055);
        });
        break;
      case 'bell':
        this.note(1046, 0.45, 'sine', d, 0.22);
        this.note(2093, 0.35, 'triangle', d, 0.11);
        this.note(1568, 0.3, 'sine', d, 0.09, 0.03);
        break;
      case 'cook':
        this.noise(0.06, 3200, 'highpass', d, 0.045);
        this.sweep(260, 420, 0.055, 'sine', d, 0.06);
        break;
      case 'process':
        this.sweep(620, 920, 0.06, 'triangle', d, 0.07);
        break;
      case 'portal':
        this.sweep(320, 980, 0.12, 'sine', d, 0.09);
        break;
      case 'load':
        this.note(660, 0.05, 'sine', d, 0.06);
        break;
      case 'throw':
        this.sweep(680, 260, 0.08, 'sine', d, 0.09);
        break;
      case 'hit':
        this.sweep(250, 95, 0.07, 'triangle', d, 0.14);
        this.noise(0.04, 1100, 'bandpass', d, 0.08);
        break;
      case 'oil':
        this.noise(0.14, 750, 'lowpass', d, 0.12);
        this.sweep(220, 90, 0.12, 'sawtooth', d, 0.07);
        break;
      case 'ice':
        this.note(1396, 0.08, 'sine', d, 0.09);
        this.note(2093, 0.12, 'sine', d, 0.07, 0.035);
        break;
      case 'spice':
        this.noise(0.11, 1400, 'bandpass', d, 0.09);
        this.sweep(180, 320, 0.09, 'sawtooth', d, 0.055);
        break;
      case 'stink':
        this.sweep(280, 120, 0.14, 'triangle', d, 0.08);
        this.noise(0.1, 600, 'bandpass', d, 0.06);
        break;
      case 'crit':
        this.noise(0.05, 4200, 'highpass', d, 0.14);
        this.note(1046, 0.09, 'triangle', d, 0.14);
        this.note(1568, 0.16, 'triangle', d, 0.15, 0.03);
        break;
      case 'steam':
        this.noise(0.24, 2200, 'bandpass', d, 0.16);
        this.sweep(520, 180, 0.18, 'triangle', d, 0.14);
        break;
      case 'burp':
        this.sweep(130, 82, 0.18, 'sawtooth', d, 0.13);
        this.sweep(82, 118, 0.08, 'sawtooth', d, 0.09, 0.12);
        break;
      case 'bite':
        this.kick(d, 0.24);
        this.noise(0.08, 480, 'lowpass', d, 0.15);
        break;
      case 'wok':
        this.note(440, 0.22, 'triangle', d, 0.2);
        this.note(660, 0.2, 'sawtooth', d, 0.1);
        this.noise(0.26, 1600, 'bandpass', d, 0.18);
        break;
      case 'rain':
        [660, 880, 1100, 1320].forEach((hz, i) => {
          this.note(hz, 0.1, 'sine', d, 0.1, i * 0.045);
        });
        break;
      case 'boss':
        this.sweep(146, 98, 0.42, 'sawtooth', d, 0.18);
        this.sweep(196, 130, 0.38, 'triangle', d, 0.14, 0.08);
        break;
      case 'win':
        [523, 659, 784, 1046, 1319].forEach((hz, i) => {
          this.note(hz, 0.35, 'triangle', d, 0.2, i * 0.09);
        });
        break;
      case 'lose':
        [330, 294, 247, 196].forEach((hz, i) => {
          this.note(hz, 0.32, 'sawtooth', d, 0.14, i * 0.14);
        });
        break;
    }
  }

  private note(freq: number, dur: number, type: OscillatorType, dest: AudioNode, gain: number, delay = 0): void {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    osc.connect(g);
    g.connect(dest);
    this.voices += 1;
    osc.start(t0);
    osc.stop(t0 + dur + 0.01);
    osc.onended = () => {
      this.voices = Math.max(0, this.voices - 1);
    };
  }

  private sweep(f0: number, f1: number, dur: number, type: OscillatorType, dest: AudioNode, gain: number, delay = 0): void {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    osc.connect(g);
    g.connect(dest);
    this.voices += 1;
    osc.start(t0);
    osc.stop(t0 + dur + 0.01);
    osc.onended = () => {
      this.voices = Math.max(0, this.voices - 1);
    };
  }

  private kick(dest: AudioNode, gain: number): void {
    this.sweep(150, 42, 0.14, 'sine', dest, gain);
  }

  private noise(dur: number, freq: number, filterType: BiquadFilterType, dest: AudioNode, gain: number): void {
    if (!this.ctx || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    const g = this.ctx.createGain();
    const t0 = this.ctx.currentTime;
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    this.voices += 1;
    src.start(t0);
    src.stop(t0 + dur + 0.01);
    src.onended = () => {
      this.voices = Math.max(0, this.voices - 1);
    };
  }
}
