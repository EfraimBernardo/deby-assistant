import { useEffect, useRef } from 'react';
import type { DebyState } from '../types/deby';

interface DebyCoreProps {
  state: DebyState;
  micAnalyser: AnalyserNode | null;
  playbackAnalyser: AnalyserNode | null;
  clapFlash: boolean;
  interimTranscript: string;
  onCoreClick: () => void;
}

const STATE_LABELS: Record<DebyState, string> = {
  standby: 'STANDBY // AGUARDANDO PALMA OU "DEBY"',
  listening: 'ATIVA // OUVINDO COMANDO',
  processing: 'PROCESSANDO // NÚCLEO COGNITIVO',
  speaking: 'TRANSMITINDO VOZ // FRANCISCA NEURAL',
};

export function DebyCore({
  state,
  micAnalyser,
  playbackAnalyser,
  clapFlash,
  interimTranscript,
  onCoreClick,
}: DebyCoreProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<DebyState>(state);
  const micAnalyserRef = useRef<AnalyserNode | null>(micAnalyser);
  const playbackAnalyserRef = useRef<AnalyserNode | null>(playbackAnalyser);
  const clapFlashRef = useRef<boolean>(clapFlash);

  stateRef.current = state;
  micAnalyserRef.current = micAnalyser;
  playbackAnalyserRef.current = playbackAnalyser;
  clapFlashRef.current = clapFlash;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const freqBuffer = new Uint8Array(128);
    let rotation = 0;

    const render = (timeMs: number) => {
      const dpr = window.devicePixelRatio || 1;
      const size = 310;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const activeState = stateRef.current;
      const isClap = clapFlashRef.current;

      // Pick live frequency source
      const analyser =
        activeState === 'speaking'
          ? playbackAnalyserRef.current
          : micAnalyserRef.current;

      let avgEnergy = 0;
      if (analyser) {
        const temp = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(temp);
        const step = Math.max(1, Math.floor(temp.length / freqBuffer.length));
        let sum = 0;
        for (let i = 0; i < freqBuffer.length; i++) {
          const val = temp[Math.min(temp.length - 1, i * step)];
          freqBuffer[i] = val;
          sum += val;
        }
        avgEnergy = sum / (freqBuffer.length * 255);
      } else {
        freqBuffer.fill(0);
      }

      const primaryRgb = isClap ? '245, 158, 11' : '0, 240, 255';
      const secondaryRgb =
        activeState === 'listening'
          ? '56, 189, 248'
          : activeState === 'processing'
          ? '245, 158, 11'
          : '0, 240, 255';

      // Speed depends on state
      const rotSpeed =
        activeState === 'processing'
          ? 0.055
          : activeState === 'listening'
          ? 0.02
          : activeState === 'speaking'
          ? 0.015
          : 0.005;
      rotation += rotSpeed;

      // Ambient outer glow
      const baseRadius = 78 + (activeState === 'standby' ? Math.sin(timeMs * 0.002) * 3 : avgEnergy * 18);
      const glow = ctx.createRadialGradient(cx, cy, baseRadius * 0.3, cx, cy, baseRadius * 1.85);
      glow.addColorStop(0, `rgba(${primaryRgb}, ${0.14 + avgEnergy * 0.28})`);
      glow.addColorStop(0.6, `rgba(${primaryRgb}, 0.05)`);
      glow.addColorStop(1, 'rgba(10, 14, 23, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 1.85, 0, Math.PI * 2);
      ctx.fill();

      // Outer segmented HUD ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rotation);
      const segments = activeState === 'processing' ? 8 : 4;
      const gap = 0.22;
      const arcSpan = (Math.PI * 2) / segments - gap;
      ctx.lineWidth = activeState === 'processing' ? 2.8 : 1.6;
      ctx.strokeStyle = `rgba(${secondaryRgb}, ${activeState === 'standby' ? 0.38 : 0.78})`;
      for (let i = 0; i < segments; i++) {
        const start = i * (arcSpan + gap);
        ctx.beginPath();
        ctx.arc(0, 0, 126, start, start + arcSpan);
        ctx.stroke();
      }
      ctx.restore();

      // Counter-rotating fine tick ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-rotation * 0.7);
      ctx.strokeStyle = `rgba(${primaryRgb}, 0.28)`;
      ctx.lineWidth = 1;
      for (let i = 0; i < 48; i++) {
        const angle = (i / 48) * Math.PI * 2;
        const inner = i % 4 === 0 ? 105 : 109;
        const outer = 114;
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
        ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
        ctx.stroke();
      }
      ctx.restore();

      // Reactive radial spectrum bars
      const bars = 64;
      for (let i = 0; i < bars; i++) {
        const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
        const bin = freqBuffer[(i * 2) % freqBuffer.length] / 255;

        let magnitude = 4;
        if (activeState === 'standby') {
          magnitude = 3 + bin * 14 + Math.sin(timeMs * 0.003 + i * 0.3) * 2;
        } else if (activeState === 'listening') {
          magnitude = 6 + bin * 34;
        } else if (activeState === 'processing') {
          magnitude = 6 + Math.abs(Math.sin(timeMs * 0.009 + i * 0.35)) * 22;
        } else if (activeState === 'speaking') {
          magnitude = 6 + bin * 36;
        }

        const r1 = 68;
        const r2 = r1 + magnitude;
        ctx.strokeStyle = `rgba(${primaryRgb}, ${0.35 + Math.min(0.65, magnitude / 38)})`;
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
        ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
        ctx.stroke();
      }

      // Inner core sphere ring
      ctx.beginPath();
      ctx.arc(cx, cy, 56 + avgEnergy * 6, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${primaryRgb}, ${isClap ? 0.95 : 0.72})`;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 46, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10, 14, 23, 0.88)';
      ctx.fill();
      ctx.strokeStyle = `rgba(${primaryRgb}, 0.32)`;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const badgeTone = clapFlash
    ? 'text-amber-300 border-amber-400/50 bg-amber-500/15'
    : state === 'listening'
    ? 'text-[#00F0FF] border-[#00F0FF]/50 bg-[#00F0FF]/15'
    : state === 'processing'
    ? 'text-amber-200 border-amber-400/40 bg-amber-500/10'
    : state === 'speaking'
    ? 'text-cyan-200 border-[#00F0FF]/45 bg-[#00F0FF]/10'
    : 'text-slate-300 border-[#00F0FF]/20 bg-slate-900/70';

  return (
    <div className="relative flex flex-col items-center justify-center py-2 select-none">
      <button
        type="button"
        onClick={onCoreClick}
        title="Clique para ativar escuta manual de comando"
        className="group relative flex items-center justify-center rounded-full focus:outline-none"
      >
        <canvas
          ref={canvasRef}
          className="h-[290px] w-[290px] sm:h-[310px] sm:w-[310px] transition-transform duration-300 group-hover:scale-[1.015]"
        />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span
            className={`font-mono text-xs tracking-[0.35em] transition-colors ${
              clapFlash ? 'text-amber-300' : 'text-[#00F0FF]'
            }`}
          >
            D.E.B.Y.
          </span>
          <span className="mt-1 font-mono text-[10px] uppercase tracking-widest text-slate-400">
            {state}
          </span>
        </div>
      </button>

      <div
        className={`mt-2 rounded-full border px-4 py-1 font-mono text-[11px] tracking-wider transition-colors ${badgeTone}`}
      >
        {STATE_LABELS[state]}
      </div>

      {interimTranscript && (
        <p className="mt-2 max-w-md truncate rounded-md border border-[#00F0FF]/20 bg-[#0F1624]/80 px-3 py-1 font-mono text-xs text-cyan-200">
          “{interimTranscript}”
        </p>
      )}
    </div>
  );
}
