import { AlertTriangle, X, Info } from 'lucide-react';
import type { HudAlert } from '../types/deby';

interface StatusAlertBarProps {
  alerts: HudAlert[];
  onDismiss: (id: string) => void;
}

export function StatusAlertBar({ alerts, onDismiss }: StatusAlertBarProps) {
  if (alerts.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5 px-4 pt-2">
      {alerts.map((alert) => {
        const isError = alert.severity === 'error';
        const isWarning = alert.severity === 'warning';
        const borderClass = isError
          ? 'border-rose-500/45 bg-rose-950/35 text-rose-200'
          : isWarning
          ? 'border-amber-400/45 bg-amber-950/30 text-amber-200'
          : 'border-[#00F0FF]/35 bg-[#00F0FF]/10 text-cyan-100';

        return (
          <div
            key={alert.id}
            className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs backdrop-blur-md ${borderClass}`}
          >
            <div className="flex items-center gap-2">
              {isError || isWarning ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              ) : (
                <Info className="h-4 w-4 shrink-0 text-[#00F0FF]" />
              )}
              <span className="font-mono uppercase tracking-wider text-[10px] opacity-80">
                [{alert.source}]
              </span>
              <span>{alert.message}</span>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(alert.id)}
              className="rounded p-0.5 opacity-70 transition hover:bg-white/10 hover:opacity-100"
              aria-label="Fechar alerta"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
