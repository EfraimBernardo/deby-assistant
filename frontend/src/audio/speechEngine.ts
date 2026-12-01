/**
 * Continuous Brazilian Portuguese Web Speech API engine for Wake Word ("Deby")
 * and active voice command capture.
 */

export interface SpeechEngineCallbacks {
  onWakeWord: (inlineCommand: string | null) => void;
  onCommand: (transcript: string) => void;
  onInterim?: (transcript: string) => void;
  onModeChange?: (mode: 'standby' | 'listening') => void;
  onStatusChange?: (active: boolean, error: string | null) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
}

const WAKE_WORD_REGEX =
  /\b(?:hey|ei|oi|ok|ola)?\s*(?:deby|debi|debbie|debby|debe|devy)\b[,.!?\s]*/i;

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export class SpeechEngine {
  private recognition: SpeechRecognitionLike | null = null;
  private enabled = false;
  private mode: 'standby' | 'listening' = 'standby';
  private assistantSpeaking = false;
  private commandTimeoutId: number | null = null;
  private restartTimerId: number | null = null;
  private callbacks: SpeechEngineCallbacks;

  constructor(callbacks: SpeechEngineCallbacks) {
    this.callbacks = callbacks;
  }

  public static isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }

  public start(): void {
    if (!SpeechEngine.isSupported()) {
      this.callbacks.onStatusChange?.(
        false,
        'Web Speech API (SpeechRecognition) indisponível neste navegador. Use Chrome/Edge ou o terminal de texto.'
      );
      return;
    }

    this.enabled = true;
    this.startRecognitionInstance();
  }

  public stop(): void {
    this.enabled = false;
    this.clearTimers();
    this.mode = 'standby';
    this.callbacks.onModeChange?.('standby');
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore stop errors if already stopped
      }
      this.recognition = null;
    }
    this.callbacks.onStatusChange?.(false, null);
  }

  public setAssistantSpeaking(speaking: boolean): void {
    this.assistantSpeaking = speaking;
  }

  public activateCommandMode(timeoutMs = 7500): void {
    this.clearCommandTimeout();
    this.mode = 'listening';
    this.callbacks.onModeChange?.('listening');

    this.commandTimeoutId = window.setTimeout(() => {
      if (this.mode === 'listening') {
        this.mode = 'standby';
        this.callbacks.onModeChange?.('standby');
      }
    }, timeoutMs);
  }

  public returnToStandby(): void {
    this.clearCommandTimeout();
    this.mode = 'standby';
    this.callbacks.onModeChange?.('standby');
  }

  private clearCommandTimeout(): void {
    if (this.commandTimeoutId !== null) {
      window.clearTimeout(this.commandTimeoutId);
      this.commandTimeoutId = null;
    }
  }

  private clearTimers(): void {
    this.clearCommandTimeout();
    if (this.restartTimerId !== null) {
      window.clearTimeout(this.restartTimerId);
      this.restartTimerId = null;
    }
  }

  private startRecognitionInstance(): void {
    if (!this.enabled) return;

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 2;

    rec.onstart = () => {
      this.callbacks.onStatusChange?.(true, null);
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        this.enabled = false;
        this.callbacks.onStatusChange?.(
          false,
          'Permissão de microfone negada para reconhecimento de voz.'
        );
        return;
      }
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        this.callbacks.onStatusChange?.(true, `Reconhecimento de voz: ${ev.error}`);
      }
    };

    rec.onend = () => {
      if (this.enabled) {
        this.restartTimerId = window.setTimeout(() => {
          this.startRecognitionInstance();
        }, 250);
      } else {
        this.callbacks.onStatusChange?.(false, null);
      }
    };

    rec.onresult = (event) => {
      if (this.assistantSpeaking) return;

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const rawTranscript = result[0]?.transcript?.trim() ?? '';
        if (!rawTranscript) continue;

        if (!result.isFinal) {
          if (this.mode === 'listening') {
            this.callbacks.onInterim?.(rawTranscript);
          }
          continue;
        }

        this.handleFinalTranscript(rawTranscript);
      }
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      // Already starting
    }
  }

  private handleFinalTranscript(rawTranscript: string): void {
    const normalized = normalizeText(rawTranscript);

    if (this.mode === 'listening') {
      this.returnToStandby();
      // Strip accidental wake word prefix if repeated
      const cleaned = rawTranscript.replace(WAKE_WORD_REGEX, '').trim();
      this.callbacks.onCommand(cleaned || rawTranscript);
      return;
    }

    // Standby mode: inspect for wake word variations
    const match = WAKE_WORD_REGEX.exec(normalized);
    if (!match) return;

    const afterWakeNormalized = normalized.slice(match.index + match[0].length).trim();
    if (afterWakeNormalized.length >= 3) {
      // User spoke wake word + command in a single utterance
      const inlineCommand = rawTranscript.replace(WAKE_WORD_REGEX, '').trim();
      this.callbacks.onWakeWord(inlineCommand || rawTranscript);
    } else {
      this.callbacks.onWakeWord(null);
      this.activateCommandMode();
    }
  }
}
