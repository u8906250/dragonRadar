/** 小遊戲的音效（滅鼠行動 2026-12-28、守住果菜市場 2027-01-01）：都是現算的（沒有音檔）；可以關，記在這個瀏覽器 */
const LS_MUTE = 'dr.ratMute';

export type RatSound = 'squeak' | 'puff' | 'net' | 'seal' | 'bite' | 'bag' | 'empty' | 'reload' | 'go' | 'win' | 'lose' | 'tick' | 'buy' | 'pop' | 'bark' | 'shout';
export class RatSounds {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private jet: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  muted = ((): boolean => {
    try {
      return localStorage.getItem(LS_MUTE) === '1';
    } catch {
      return false;
    }
  })();

  /** 按了「開始」才能出聲（瀏覽器規定） */
  unlock(): void {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.out = this.ctx.createGain();
        this.out.gain.value = this.muted ? 0 : 0.5;
        this.out.connect(this.ctx.destination);
        this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }
  toggle(): boolean {
    this.muted = !this.muted;
    if (this.out) this.out.gain.value = this.muted ? 0 : 0.5;
    try {
      localStorage.setItem(LS_MUTE, this.muted ? '1' : '0');
    } catch {
      /* 記不住就這次有效 */
    }
    return this.muted;
  }
  private tone(type: OscillatorType, f0: number, f1: number, at: number, dur: number, vol: number): void {
    const c = this.ctx!;
    const [o, g] = [c.createOscillator(), c.createGain()];
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.012, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(this.out!);
    o.start(at);
    o.stop(at + dur + 0.02);
  }
  private hiss(freq: number, q: number, at: number, dur: number, vol: number, type: BiquadFilterType = 'bandpass'): void {
    const c = this.ctx!;
    const [s, f, g] = [c.createBufferSource(), c.createBiquadFilter(), c.createGain()];
    s.buffer = this.noise;
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f).connect(g).connect(this.out!);
    s.start(at, Math.random() * 0.5);
    s.stop(at + dur + 0.02);
  }
  /** 水槍一直噴的時候的沙沙聲 */
  spraying(on: boolean): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    if (on && !this.jet) {
      const [src, f, gain] = [c.createBufferSource(), c.createBiquadFilter(), c.createGain()];
      src.buffer = this.noise;
      src.loop = true;
      f.type = 'bandpass';
      f.frequency.value = 2600;
      f.Q.value = 0.8;
      gain.gain.setValueAtTime(0.0001, c.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.16, c.currentTime + 0.04);
      src.connect(f).connect(gain).connect(this.out!);
      src.start();
      this.jet = { src, gain };
    } else if (!on && this.jet) {
      this.jet.gain.gain.cancelScheduledValues(c.currentTime);
      this.jet.gain.gain.setTargetAtTime(0.0001, c.currentTime, 0.03);
      this.jet.src.stop(c.currentTime + 0.2);
      this.jet = null;
    }
  }
  play(s: RatSound, vol = 1): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || this.muted) return;
    const t = c.currentTime;
    switch (s) {
      case 'squeak':
        this.tone('triangle', 2100 + Math.random() * 500, 3000, t, 0.07, 0.12 * vol);
        this.tone('triangle', 2700, 1900, t + 0.08, 0.08, 0.1 * vol);
        break;
      case 'puff':
        this.hiss(900, 0.6, t, 0.22, 0.4 * vol);
        this.tone('sine', 420, 880, t, 0.12, 0.22 * vol);
        break;
      case 'net':
        this.tone('sine', 520, 130, t, 0.18, 0.3);
        this.hiss(1500, 0.7, t, 0.16, 0.25);
        break;
      case 'seal':
        for (let k = 0; k < 4; k++) this.hiss(4200 + k * 500, 5, t + k * 0.05, 0.05, 0.4);
        this.tone('square', 660, 990, t + 0.2, 0.16, 0.1);
        break;
      case 'bite':
        for (let k = 0; k < 3; k++) this.hiss(5200, 7, t + k * 0.06, 0.04, 0.5);
        break;
      case 'bag':
        this.hiss(3000, 0.7, t, 0.3, 0.2);
        this.tone('sine', 500, 750, t + 0.14, 0.14, 0.16);
        break;
      case 'empty':
        this.tone('square', 240, 200, t, 0.04, 0.08);
        break;
      case 'reload':
        this.hiss(700, 1.4, t, 0.9, 0.16);
        this.tone('sine', 300, 700, t + 0.15, 0.9, 0.05);
        break;
      case 'tick':
        this.tone('sine', 880, 880, t, 0.09, 0.2);
        break;
      case 'go':
        this.tone('sine', 1320, 1320, t, 0.28, 0.24);
        break;
      case 'buy':
        this.tone('square', 990, 990, t, 0.06, 0.08);
        this.tone('square', 1480, 1480, t + 0.07, 0.12, 0.08);
        break;
      case 'pop':
        this.tone('sine', 620 + Math.random() * 160, 180, t, 0.09, 0.16 * vol);
        break;
      case 'bark':
        for (const k of [0, 0.16]) {
          this.tone('sawtooth', 620, 300, t + k, 0.09, 0.1 * vol);
          this.hiss(1100, 1.2, t + k, 0.08, 0.16 * vol);
        }
        break;
      case 'shout':
        this.tone('square', 190, 150, t, 0.5, 0.1 * vol);
        this.hiss(700, 0.9, t, 0.5, 0.2 * vol);
        break;
      case 'win':
        [523, 659, 784, 1046].forEach((f, k) => this.tone('triangle', f, f, t + k * 0.12, 0.22, 0.24));
        break;
      case 'lose':
        [440, 370, 311].forEach((f, k) => this.tone('triangle', f, f * 0.97, t + k * 0.2, 0.28, 0.2));
        break;
    }
  }
  close(): void {
    this.spraying(false);
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }
}
