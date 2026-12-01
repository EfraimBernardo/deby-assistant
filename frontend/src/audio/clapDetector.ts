/**
 * Real-time Double-Clap Detector using Web Audio API AnalyserNode.
 *
 * Detection rules:
 * - Sudden transient amplitude/energy peak above adaptive threshold
 * - Short transient duration (< 150 ms) to reject continuous speech/music
 * - High-frequency spectral presence typical of sharp hand claps
 * - Two valid claps separated by 150 ms .. 700 ms trigger onDoubleClap()
 */

export interface ClapDetectorCallbacks {
  onSingleClap?: () => void;
  onDoubleClap: () => void;
  onLevel?: (level: number) => void;
}

export class ClapDetector {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private rafId: number | null = null;

  private timeData = new Float32Array(1024);
  private freqData = new Uint8Array(512);

  private sensitivity = 65; // 1..100
  private paused = false;

  // Adaptive noise floor & transient state machine
  private noiseFloor = 0.012;
  private inBurst = false;
  private burstStartMs = 0;
  private burstInvalidated = false;
  private lastClapEndMs = 0;
  private firstClapTimeMs: number | null = null;

  private callbacks: ClapDetectorCallbacks;

  constructor(callbacks: ClapDetectorCallbacks) {
    this.callbacks = callbacks;
  }

  public setSensitivity(value: number): void {
    this.sensitivity = Math.min(100, Math.max(1, value));
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.inBurst = false;
      this.burstInvalidated = false;
      this.firstClapTimeMs = null;
    }
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public async attachStream(stream: MediaStream): Promise<void> {
    this.detach();

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API não suportada neste navegador.');
    }

    this.audioCtx = new AudioCtx();
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    this.source = this.audioCtx.createMediaStreamSource(stream);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.15;

    this.source.connect(this.analyser);
    this.timeData = new Float32Array(this.analyser.fftSize);
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

    this.startLoop();
  }

  public detach(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.analyser) {
      this.analyser.disconnect();
      this.analyser = null;
    }
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
    this.inBurst = false;
    this.firstClapTimeMs = null;
  }

  private computeThresholds(): { peakThreshold: number; rmsThreshold: number } {
    // Higher sensitivity => lower threshold required to trigger
    // sensitivity 1 -> very insensitive (0.48 peak); sensitivity 100 -> very sensitive (0.09 peak)
    const norm = (100 - this.sensitivity) / 99; // 0 (most sensitive) .. 1 (least sensitive)
    const basePeak = 0.09 + norm * 0.38;
    const dynamicPeak = Math.max(basePeak, this.noiseFloor * (2.6 + norm * 1.8));
    const dynamicRms = Math.max(0.028 + norm * 0.12, this.noiseFloor * 2.2);
    return { peakThreshold: dynamicPeak, rmsThreshold: dynamicRms };
  }

  private startLoop(): void {
    const tick = () => {
      if (!this.analyser || !this.audioCtx) return;

      this.analyser.getFloatTimeDomainData(this.timeData);
      this.analyser.getByteFrequencyData(this.freqData);

      let sumSq = 0;
      let peak = 0;
      for (let i = 0; i < this.timeData.length; i++) {
        const abs = Math.abs(this.timeData[i]);
        if (abs > peak) peak = abs;
        sumSq += abs * abs;
      }
      const rms = Math.sqrt(sumSq / this.timeData.length);
      this.callbacks.onLevel?.(Math.min(1, peak * 2.2));

      if (!this.paused) {
        this.processFrame(peak, rms, performance.now());
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private hasClapSpectralProfile(): boolean {
    if (!this.audioCtx || !this.analyser) return true;
    const nyquist = this.audioCtx.sampleRate / 2;
    const binHz = nyquist / this.freqData.length;
    const midBinStart = Math.floor(900 / binHz);
    const highBinEnd = Math.min(this.freqData.length - 1, Math.floor(6500 / binHz));

    let lowEnergy = 0;
    let midHighEnergy = 0;
    for (let i = 1; i < this.freqData.length; i++) {
      const val = this.freqData[i];
      if (i < midBinStart) {
        lowEnergy += val;
      } else if (i <= highBinEnd) {
        midHighEnergy += val;
      }
    }
    const avgLow = lowEnergy / Math.max(1, midBinStart - 1);
    const avgHigh = midHighEnergy / Math.max(1, highBinEnd - midBinStart + 1);
    // Hand claps carry strong energy above 900Hz relative to sub-bass hum/speech
    return avgHigh >= 22 && avgHigh >= avgLow * 0.42;
  }

  private processFrame(peak: number, rms: number, now: number): void {
    const { peakThreshold, rmsThreshold } = this.computeThresholds();

    // Clear stale first clap if > 700 ms passed
    if (this.firstClapTimeMs !== null && now - this.firstClapTimeMs > 700) {
      this.firstClapTimeMs = null;
    }

    const isAbove = peak >= peakThreshold && rms >= rmsThreshold * 0.65;

    if (!this.inBurst) {
      // Smoothly adapt ambient noise floor when quiet
      this.noiseFloor = this.noiseFloor * 0.96 + rms * 0.04;

      // 45ms decay guard to avoid reverb re-triggering
      if (isAbove && now - this.lastClapEndMs > 45 && this.hasClapSpectralProfile()) {
        this.inBurst = true;
        this.burstStartMs = now;
        this.burstInvalidated = false;
      }
      return;
    }

    // Currently inside a transient burst
    const duration = now - this.burstStartMs;
    if (duration >= 150) {
      // Continuous sound (speech, music, applause) -> reject!
      this.burstInvalidated = true;
    }

    // Burst ended when signal drops well below peak threshold
    if (peak < peakThreshold * 0.55) {
      this.inBurst = false;
      this.lastClapEndMs = now;

      if (!this.burstInvalidated && duration < 150) {
        this.registerValidClap(this.burstStartMs);
      }
    }
  }

  private registerValidClap(clapTimeMs: number): void {
    if (this.firstClapTimeMs === null) {
      this.firstClapTimeMs = clapTimeMs;
      this.callbacks.onSingleClap?.();
      return;
    }

    const gap = clapTimeMs - this.firstClapTimeMs;
    if (gap >= 150 && gap <= 700) {
      this.firstClapTimeMs = null;
      this.callbacks.onSingleClap?.();
      this.callbacks.onDoubleClap();
    } else if (gap > 700) {
      this.firstClapTimeMs = clapTimeMs;
      this.callbacks.onSingleClap?.();
    }
  }
}
