import { Mic, MicOff, Sparkles, Radio } from 'lucide-react';

interface TriggerBadgesProps {
  micEnabled: boolean;
  wakeWordActive: boolean;
  clapSensorActive: boolean;
  clapPulse: 'none' | 'single' | 'double';
  onToggleMic: () => void;
}

export function TriggerBadges({
  micEnabled,
  wakeWordActive,
  clapSensorActive,
  clapPulse,
  onToggleMic,
}: TriggerBadgesProps) {
  const clapFlashing = clapPulse !== 'none';

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        onClick={onToggleMic}
        className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium tracking-wide transition ${
          micEnabled
            ? 'border-[#00F0FF]/60 bg-[#00F0FF]/15 text-[#00F0FF] shadow-cyan'
            : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-[#00F0FF]/40 hover:text-[#00F0FF]'
        }`}
      >
        {micEnabled ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
        <span>{micEnabled ? 'Escuta Ativa' : 'Ativar Microfone'}</span>
      </button>

      {/* Wake Word Badge */}
      <div
        className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-mono transition ${
          wakeWordActive
            ? 'border-[#00F0FF]/40 bg-[#00F0FF]/10 text-cyan-200'
            : 'border-slate-800 bg-slate-900/50 text-slate-500'
        }`}
      >
        <span
          className={`h-2 w-2 rounded-full ${
            wakeWordActive ? 'animate-pulse bg-[#00F0FF]' : 'bg-slate-600'
          }`}
        />
        <Radio className="h-3 w-3" />
        <span>Wake Word: Deby</span>
      </div>

      {/* Clap Sensor Badge */}
      <div
        className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-mono transition-all duration-200 ${
          clapFlashing
            ? 'scale-105 border-amber-400 bg-amber-500/25 text-amber-200 shadow-amber'
            : clapSensorActive
            ? 'border-amber-400/35 bg-amber-500/10 text-amber-200/90'
            : 'border-slate-800 bg-slate-900/50 text-slate-500'
        }`}
      >
        <span
          className={`h-2 w-2 rounded-full transition ${
            clapFlashing
              ? 'bg-amber-300 shadow-[0_0_10px_#F59E0B]'
              : clapSensorActive
              ? 'bg-amber-400/80'
              : 'bg-slate-600'
          }`}
        />
        <Sparkles className="h-3 w-3" />
        <span>
          Sensor de Palmas
          {clapPulse === 'single' && ' • 1ª palma'}
          {clapPulse === 'double' && ' • ATIVADO!'}
        </span>
      </div>
    </div>
  );
}
