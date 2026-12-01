import { useState } from 'react';
import {
  Activity,
  BatteryCharging,
  CheckCircle2,
  Circle,
  Cpu,
  HardDrive,
  ListTodo,
  MemoryStick,
  Plus,
  Sliders,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { TelemetryData } from '../types/deby';

interface TelemetryPanelProps {
  telemetry: TelemetryData | null;
  clapSensitivity: number;
  micLevel: number;
  onSensitivityChange: (val: number) => void;
  onAddTask: (title: string) => Promise<void>;
  onCompleteTask: (id: number) => Promise<void>;
  onDeleteTask: (id: number) => Promise<void>;
}

function MetricBar({
  label,
  value,
  sublabel,
  icon,
}: {
  label: string;
  value: number;
  sublabel: string;
  icon: React.ReactNode;
}) {
  const clamped = Math.min(100, Math.max(0, value));
  const barColor =
    clamped > 85 ? 'bg-amber-400' : 'bg-gradient-to-r from-cyan-400 to-[#00F0FF]';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 font-mono text-slate-300">
          {icon}
          {label}
        </span>
        <span className="font-mono text-[#00F0FF]">
          {clamped.toFixed(1)}% <span className="text-[10px] text-slate-400">{sublabel}</span>
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
        <div
          className={`h-full rounded-full transition-all duration-500 ${barColor}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export function TelemetryPanel({
  telemetry,
  clapSensitivity,
  micLevel,
  onSensitivityChange,
  onAddTask,
  onCompleteTask,
  onDeleteTask,
}: TelemetryPanelProps) {
  const [newTask, setNewTask] = useState('');
  const sys = telemetry?.system;
  const tasks = telemetry?.tasks ?? [];
  const logs = telemetry?.tool_logs ?? [];

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTask.trim();
    if (!trimmed) return;
    setNewTask('');
    await onAddTask(trimmed);
  };

  return (
    <aside className="flex h-full flex-col gap-3 overflow-y-auto rounded-xl border border-[#00F0FF]/20 bg-[#0F1624]/80 p-4 backdrop-blur-md">
      {/* System Telemetry */}
      <section className="space-y-3 border-b border-[#00F0FF]/15 pb-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-[#00F0FF]">
            <Activity className="h-3.5 w-3.5" />
            Telemetria do Sistema
          </h2>
          {sys && (
            <span className="font-mono text-[10px] text-slate-400">{sys.os}</span>
          )}
        </div>

        {sys ? (
          <div className="space-y-2.5">
            <MetricBar
              label="CPU"
              value={sys.cpu_percent}
              sublabel={`(${sys.cpu_cores} cores)`}
              icon={<Cpu className="h-3.5 w-3.5 text-cyan-400" />}
            />
            <MetricBar
              label="RAM"
              value={sys.ram_percent}
              sublabel={`(${sys.ram_used_gb}/${sys.ram_total_gb} GB)`}
              icon={<MemoryStick className="h-3.5 w-3.5 text-cyan-400" />}
            />
            <MetricBar
              label="DISCO"
              value={sys.disk_percent}
              sublabel={`(${sys.disk_free_gb} GB livres)`}
              icon={<HardDrive className="h-3.5 w-3.5 text-cyan-400" />}
            />
            {sys.battery && (
              <div className="flex items-center justify-between pt-0.5 text-xs font-mono text-slate-300">
                <span className="flex items-center gap-1.5">
                  <BatteryCharging className="h-3.5 w-3.5 text-amber-400" />
                  BATERIA
                </span>
                <span className="text-amber-300">
                  {sys.battery.percent}% {sys.battery.power_plugged ? '(Carregando)' : ''}
                </span>
              </div>
            )}
          </div>
        ) : (
          <p className="font-mono text-xs text-slate-500">Aguardando métricas...</p>
        )}
      </section>

      {/* Clap Sensitivity Calibration */}
      <section className="space-y-2 border-b border-[#00F0FF]/15 pb-3">
        <div className="flex items-center justify-between">
          <label
            htmlFor="clap-sensitivity"
            className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-amber-300"
          >
            <Sliders className="h-3.5 w-3.5" />
            Sensibilidade das Palmas
          </label>
          <span className="font-mono text-xs text-amber-300">{clapSensitivity}%</span>
        </div>

        <input
          id="clap-sensitivity"
          type="range"
          min={10}
          max={100}
          value={clapSensitivity}
          onChange={(e) => onSensitivityChange(Number(e.target.value))}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-amber-400"
        />

        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-slate-400">NÍVEL MIC</span>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-amber-400 transition-all duration-75"
              style={{ width: `${Math.round(micLevel * 100)}%` }}
            />
          </div>
        </div>
      </section>

      {/* Active Tasks */}
      <section className="space-y-2 border-b border-[#00F0FF]/15 pb-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-[#00F0FF]">
            <ListTodo className="h-3.5 w-3.5" />
            Tarefas Ativas ({tasks.filter((t) => t.status === 'pending').length})
          </h2>
        </div>

        <form onSubmit={handleCreateTask} className="flex gap-1.5">
          <input
            type="text"
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            placeholder="Nova tarefa rápida..."
            className="flex-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1 text-xs text-slate-200 placeholder-slate-500 focus:border-[#00F0FF]/60 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-md border border-[#00F0FF]/40 bg-[#00F0FF]/10 p-1.5 text-[#00F0FF] transition hover:bg-[#00F0FF]/20"
            title="Adicionar tarefa"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </form>

        <ul className="max-h-36 space-y-1 overflow-y-auto pr-1">
          {tasks.length === 0 ? (
            <li className="text-xs text-slate-500">Nenhuma tarefa registrada.</li>
          ) : (
            tasks.slice(0, 10).map((task) => {
              const done = task.status === 'completed';
              return (
                <li
                  key={task.id}
                  className="group flex items-center justify-between gap-2 rounded-md border border-slate-800/80 bg-[#0A0E17]/70 px-2 py-1 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => !done && void onCompleteTask(task.id)}
                    className={`flex flex-1 items-center gap-2 text-left ${
                      done ? 'text-slate-500 line-through' : 'text-slate-200 hover:text-[#00F0FF]'
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <Circle className="h-3.5 w-3.5 shrink-0 text-[#00F0FF]/70" />
                    )}
                    <span className="truncate">{task.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteTask(task.id)}
                    className="opacity-0 transition group-hover:opacity-100 text-slate-500 hover:text-rose-400"
                    title="Excluir tarefa"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </section>

      {/* Recent Tool Logs */}
      <section className="flex min-h-0 flex-1 flex-col space-y-2">
        <h2 className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-[#00F0FF]">
          <Terminal className="h-3.5 w-3.5" />
          Logs de Ações da Deby
        </h2>

        <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
          {logs.length === 0 ? (
            <p className="text-xs text-slate-500">Nenhuma ferramenta executada recentemente.</p>
          ) : (
            logs.map((log, idx) => (
              <div
                key={`${log.id ?? 'mem'}-${idx}`}
                className="rounded-md border border-[#00F0FF]/15 bg-[#0A0E17]/80 px-2.5 py-1.5 text-[11px]"
              >
                <div className="flex items-center justify-between font-mono text-[#00F0FF]">
                  <span>{log.tool_name}</span>
                  {log.created_at && (
                    <span className="text-[10px] text-slate-500">
                      {new Date(log.created_at).toLocaleTimeString('pt-BR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-2 text-slate-300">{log.result_summary}</p>
              </div>
            ))
          )}
        </div>
      </section>
    </aside>
  );
}
