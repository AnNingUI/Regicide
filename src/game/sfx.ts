export type SfxType =
  | "play"
  | "hit_light"
  | "hit_medium"
  | "hit_heavy"
  | "drop"
  | "jester"
  | "finish"
  | "select"
  | "cancel"
  | "phase";

export class GameSfx {
  private audioContext: AudioContext | null = null;
  private enabled = true;

  public setEnabled(next: boolean): void {
    this.enabled = next;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public async unlock(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    const ctx = this.ensureContext();
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
  }

  public play(type: SfxType): void {
    if (!this.enabled) {
      return;
    }
    const ctx = this.ensureContext();
    if (ctx.state !== "running") {
      return;
    }
    switch (type) {
      case "select":
        this.playSelect(ctx);
        break;
      case "cancel":
        this.playCancel(ctx);
        break;
      case "phase":
        this.playPhase(ctx);
        break;
      case "play":
        this.playPlay(ctx);
        break;
      case "drop":
        this.playDrop(ctx);
        break;
      case "hit_light":
        this.playHit(ctx, 0.18, 140, 90);
        break;
      case "hit_medium":
        this.playHit(ctx, 0.26, 120, 70);
        break;
      case "hit_heavy":
        this.playHit(ctx, 0.34, 100, 54);
        break;
      case "jester":
        this.playJester(ctx);
        break;
      case "finish":
        this.playFinish(ctx);
        break;
      default:
        break;
    }
  }

  private ensureContext(): AudioContext {
    if (this.audioContext === null) {
      this.audioContext = new AudioContext();
    }
    return this.audioContext;
  }

  private playPlay(ctx: AudioContext): void {
    this.playOsc(ctx, "triangle", 420, 600, 0.06, 0.045);
    this.playOsc(ctx, "sine", 760, 520, 0.04, 0.028);
  }

  private playSelect(ctx: AudioContext): void {
    this.playOsc(ctx, "triangle", 510, 650, 0.045, 0.03);
  }

  private playCancel(ctx: AudioContext): void {
    this.playOsc(ctx, "sine", 420, 320, 0.05, 0.028);
  }

  private playDrop(ctx: AudioContext): void {
    this.playOsc(ctx, "square", 320, 210, 0.09, 0.055);
    this.playNoise(ctx, 0.045, 0.05, "bandpass", 1200);
  }

  private playHit(
    ctx: AudioContext,
    duration: number,
    fromFreq: number,
    toFreq: number,
  ): void {
    this.playOsc(ctx, "sawtooth", fromFreq, toFreq, duration, 0.12);
    this.playNoise(ctx, duration * 0.7, 0.06, "lowpass", 840);
  }

  private playJester(ctx: AudioContext): void {
    this.playOsc(ctx, "triangle", 520, 810, 0.15, 0.07);
    this.playOsc(ctx, "triangle", 980, 420, 0.2, 0.05);
    this.playNoise(ctx, 0.12, 0.04, "highpass", 1800);
  }

  private playFinish(ctx: AudioContext): void {
    this.playOsc(ctx, "sine", 392, 784, 0.4, 0.08);
    this.playOsc(ctx, "triangle", 587, 1174, 0.44, 0.08);
    this.playOsc(ctx, "triangle", 784, 1568, 0.5, 0.08);
  }

  private playPhase(ctx: AudioContext): void {
    this.playOsc(ctx, "triangle", 180, 120, 0.12, 0.045);
    this.playOsc(ctx, "sine", 560, 640, 0.08, 0.03);
  }

  private playOsc(
    ctx: AudioContext,
    type: OscillatorType,
    fromFreq: number,
    toFreq: number,
    duration: number,
    gainPeak: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fromFreq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(1, toFreq),
      ctx.currentTime + duration,
    );

    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration + 0.02);
  }

  private playNoise(
    ctx: AudioContext,
    duration: number,
    gainPeak: number,
    filterType: BiquadFilterType,
    filterFreq: number,
  ): void {
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * 0.72;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start();
    source.stop(ctx.currentTime + duration + 0.01);
  }
}
