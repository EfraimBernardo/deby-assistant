import { useCallback, useEffect, useRef, useState } from 'react';
import { Database, Cpu as BrainIcon, Wifi, WifiOff } from 'lucide-react';
import { ClapDetector } from './audio/clapDetector';
import { playActivationBeep, playStandbyTone } from './audio/soundEffects';
import { SpeechEngine } from './audio/speechEngine';
import { ChatTerminal } from './components/ChatTerminal';
import { DebyCore } from './components/DebyCore';
import { StatusAlertBar } from './components/StatusAlertBar';
import { TelemetryPanel } from './components/TelemetryPanel';
import { TriggerBadges } from './components/TriggerBadges';
import {
  buildWebSocketUrl,
  completeTask,
  createTask,
  deleteTask,
  fetchTelemetry,
} from './services/api';
import type {
  ChatMessage,
  DebyState,
  HudAlert,
  ServerWsEvent,
  TelemetryData,
} from './types/deby';

export default function App() {
  const [debyState, setDebyState] = useState<DebyState>('standby');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
  const [alerts, setAlerts] = useState<HudAlert[]>([]);
  const [wsConnected, setWsConnected] = useState(false);

  const [voiceMuted, setVoiceMuted] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [wakeWordActive, setWakeWordActive] = useState(false);
  const [clapSensorActive, setClapSensorActive] = useState(false);
  const [clapPulse, setClapPulse] = useState<'none' | 'single' | 'double'>('none');
  const [clapSensitivity, setClapSensitivity] = useState(65);
  const [micLevel, setMicLevel] = useState(0);
  const [interimTranscript, setInterimTranscript] = useState('');

  const [micAnalyser, setMicAnalyser] = useState<AnalyserNode | null>(null);
  const [playbackAnalyser, setPlaybackAnalyser] = useState<AnalyserNode | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const clapDetectorRef = useRef<ClapDetector | null>(null);
  const speechEngineRef = useRef<SpeechEngine | null>(null);
  const voiceMutedRef = useRef(voiceMuted);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);

  voiceMutedRef.current = voiceMuted;

  const upsertAlert = useCallback(
    (id: string, severity: HudAlert['severity'], source: string, message: string) => {
      setAlerts((prev) => {
        const filtered = prev.filter((a) => a.id !== id);
        return [...filtered, { id, severity, source, message }];
      });
    },
    []
  );

  const removeAlert = useCallback((id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const syncHealthAlerts = useCallback(
    (data: TelemetryData) => {
      const { health } = data;
      if (!health.database.connected) {
        upsertAlert(
          'db-offline',
          'error',
          'POSTGRESQL',
          health.database.error || 'Falha de conexão com PostgreSQL.'
        );
      } else {
        removeAlert('db-offline');
      }

      if (!health.ai_ready) {
        upsertAlert(
          'ai-config',
          'warning',
          health.ai_provider.toUpperCase(),
          health.ai_error || 'Provedor de IA não configurado corretamente.'
        );
      } else {
        removeAlert('ai-config');
      }
    },
    [removeAlert, upsertAlert]
  );

  const sendCommandToBackend = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean) return;

    setMessages((prev) => [
      ...prev,
      {
        id: `local-${Date.now()}`,
        role: 'user',
        content: clean,
        created_at: new Date().toISOString(),
      },
    ]);
    setInterimTranscript('');

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      setDebyState('processing');
      ws.send(
        JSON.stringify({
          type: 'user_message',
          text: clean,
          tts_enabled: !voiceMutedRef.current,
        })
      );
    } else {
      upsertAlert(
        'ws-offline',
        'error',
        'WEBSOCKET',
        'Sem conexão ativa com o backend Python. Aguardando reconexão...'
      );
    }
  }, [upsertAlert]);

  const stopAudioPlayback = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = '';
      audioElRef.current = null;
    }
    speechEngineRef.current?.setAssistantSpeaking(false);
    clapDetectorRef.current?.setPaused(false);
    setPlaybackAnalyser(null);
    setDebyState('standby');
  }, []);

  const playAssistantAudio = useCallback(
    (base64Audio: string, mimeType: string) => {
      if (voiceMutedRef.current) {
        setDebyState('standby');
        return;
      }

      stopAudioPlayback();
      const audio = new Audio(`data:${mimeType};base64,${base64Audio}`);
      audioElRef.current = audio;

      // Connect playback element to AnalyserNode so DEBY CORE syncs with FranciscaNeural
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          const ctx = playbackCtxRef.current || new AudioCtx();
          playbackCtxRef.current = ctx;
          if (ctx.state === 'suspended') {
            void ctx.resume();
          }
          const src = ctx.createMediaElementSource(audio);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);
          analyser.connect(ctx.destination);
          setPlaybackAnalyser(analyser);
        }
      } catch {
        // Fallback: audio still plays cleanly even if WebAudio hook fails
      }

      speechEngineRef.current?.setAssistantSpeaking(true);
      clapDetectorRef.current?.setPaused(true);
      setDebyState('speaking');

      audio.onended = () => {
        stopAudioPlayback();
      };
      audio.onerror = () => {
        stopAudioPlayback();
      };

      void audio.play().catch(() => {
        stopAudioPlayback();
        upsertAlert(
          'tts-autoplay',
          'info',
          'VOZ',
          'Clique em qualquer ponto da interface para liberar reprodução automática de áudio.'
        );
      });
    },
    [stopAudioPlayback, upsertAlert]
  );

  // WebSocket Connection & Auto-Reconnect
  useEffect(() => {
    let disposed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      const ws = new WebSocket(buildWebSocketUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        removeAlert('ws-offline');
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as ServerWsEvent;
          switch (payload.type) {
            case 'init_state':
              setMessages(payload.history);
              setTelemetry(payload.telemetry);
              syncHealthAlerts(payload.telemetry);
              break;
            case 'telemetry_update':
              setTelemetry(payload.data);
              syncHealthAlerts(payload.data);
              break;
            case 'assistant_state':
              setDebyState(payload.state);
              break;
            case 'tool_executed':
              setTelemetry((prev) =>
                prev
                  ? {
                      ...prev,
                      tool_logs: [payload.log, ...prev.tool_logs].slice(0, 15),
                    }
                  : prev
              );
              break;
            case 'assistant_message':
              setMessages((prev) => [
                ...prev,
                { ...payload.message, tools_used: payload.tools_used },
              ]);
              break;
            case 'assistant_audio':
              playAssistantAudio(payload.audio_base64, payload.mime_type);
              break;
            case 'system_alert':
              upsertAlert(
                `srv-${Date.now()}`,
                payload.severity,
                'CORE',
                payload.message
              );
              break;
            case 'pong':
              break;
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!disposed) {
          upsertAlert(
            'ws-offline',
            'warning',
            'CONEXÃO',
            'Conexão WebSocket perdida. Reconectando ao núcleo Python...'
          );
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [playAssistantAudio, removeAlert, syncHealthAlerts, upsertAlert]);

  // Update clap sensitivity dynamically
  useEffect(() => {
    clapDetectorRef.current?.setSensitivity(clapSensitivity);
  }, [clapSensitivity]);

  // Cleanup audio pipelines on unmount
  useEffect(() => {
    return () => {
      speechEngineRef.current?.stop();
      clapDetectorRef.current?.detach();
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const triggerClapFlash = useCallback((kind: 'single' | 'double') => {
    setClapPulse(kind);
    window.setTimeout(() => setClapPulse('none'), kind === 'double' ? 950 : 420);
  }, []);

  const toggleMicrophone = async () => {
    if (micEnabled) {
      speechEngineRef.current?.stop();
      clapDetectorRef.current?.detach();
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
      setMicAnalyser(null);
      setMicEnabled(false);
      setWakeWordActive(false);
      setClapSensorActive(false);
      setMicLevel(0);
      setDebyState('standby');
      playStandbyTone();
      return;
    }

    try {
      // Single microphone permission shared across ClapDetector + DEBY CORE + SpeechRecognition
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      micStreamRef.current = stream;
      removeAlert('mic-error');

      const speechEngine = new SpeechEngine({
        onWakeWord: (inlineCommand) => {
          playActivationBeep('wake');
          if (inlineCommand) {
            sendCommandToBackend(inlineCommand);
          } else {
            setDebyState('listening');
          }
        },
        onCommand: (transcript) => {
          sendCommandToBackend(transcript);
        },
        onInterim: (text) => {
          setInterimTranscript(text);
        },
        onModeChange: (mode) => {
          setDebyState((curr) =>
            curr === 'processing' || curr === 'speaking' ? curr : mode
          );
          if (mode === 'standby') setInterimTranscript('');
        },
        onStatusChange: (active, error) => {
          setWakeWordActive(active);
          if (error) {
            upsertAlert('speech-err', 'warning', 'VOZ', error);
          } else {
            removeAlert('speech-err');
          }
        },
      });
      speechEngineRef.current = speechEngine;

      const clapDetector = new ClapDetector({
        onSingleClap: () => triggerClapFlash('single'),
        onDoubleClap: () => {
          triggerClapFlash('double');
          playActivationBeep('clap');
          setDebyState('listening');
          speechEngine.activateCommandMode(8000);
        },
        onLevel: (lvl) => setMicLevel(lvl),
      });
      clapDetector.setSensitivity(clapSensitivity);
      await clapDetector.attachStream(stream);
      clapDetectorRef.current = clapDetector;

      setMicAnalyser(clapDetector.getAnalyser());
      setClapSensorActive(true);
      setMicEnabled(true);
      speechEngine.start();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Permissão de microfone negada ou dispositivo indisponível.';
      upsertAlert('mic-error', 'error', 'MICROFONE', msg);
    }
  };

  const handleCoreClick = () => {
    if (!micEnabled) {
      void toggleMicrophone();
      return;
    }
    if (debyState === 'speaking') {
      stopAudioPlayback();
      return;
    }
    playActivationBeep('wake');
    setDebyState('listening');
    speechEngineRef.current?.activateCommandMode(8000);
  };

  const handleToggleMute = () => {
    setVoiceMuted((prev) => {
      const next = !prev;
      if (next) stopAudioPlayback();
      return next;
    });
  };

  const refreshTelemetryNow = async () => {
    try {
      const data = await fetchTelemetry();
      setTelemetry(data);
      syncHealthAlerts(data);
    } catch {
      // Handled by WS status
    }
  };

  const handleAddTask = async (title: string) => {
    try {
      await createTask(title);
      await refreshTelemetryNow();
    } catch (err) {
      upsertAlert(
        'task-err',
        'error',
        'TAREFAS',
        err instanceof Error ? err.message : 'Erro ao criar tarefa'
      );
    }
  };

  const handleCompleteTask = async (id: number) => {
    try {
      await completeTask(id);
      await refreshTelemetryNow();
    } catch {
      upsertAlert('task-err', 'error', 'TAREFAS', 'Não foi possível concluir a tarefa.');
    }
  };

  const handleDeleteTask = async (id: number) => {
    try {
      await deleteTask(id);
      await refreshTelemetryNow();
    } catch {
      upsertAlert('task-err', 'error', 'TAREFAS', 'Não foi possível remover a tarefa.');
    }
  };

  const health = telemetry?.health;

  return (
    <div className="flex min-h-screen flex-col bg-[#0A0E17] text-slate-100 lg:h-screen lg:overflow-hidden">
      {/* Top HUD Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#00F0FF]/15 bg-[#0A0E17]/90 px-5 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/10 shadow-cyan">
            <span className="font-mono text-xs font-bold text-[#00F0FF]">DB</span>
          </div>
          <div>
            <h1 className="font-mono text-sm font-semibold tracking-[0.22em] text-slate-100">
              D.E.B.Y. <span className="text-[#00F0FF]">HUD</span>
            </h1>
            <p className="font-mono text-[10px] text-slate-400">
              ASSISTENTE AUTÔNOMA LOCAL // PORTUGUÊS BR
            </p>
          </div>
        </div>

        <TriggerBadges
          micEnabled={micEnabled}
          wakeWordActive={wakeWordActive}
          clapSensorActive={clapSensorActive}
          clapPulse={clapPulse}
          onToggleMic={() => void toggleMicrophone()}
        />

        {/* Subsystem status pills */}
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span
            className={`flex items-center gap-1 rounded border px-2 py-1 ${
              wsConnected
                ? 'border-[#00F0FF]/30 bg-[#00F0FF]/10 text-[#00F0FF]'
                : 'border-rose-500/40 bg-rose-950/30 text-rose-300'
            }`}
          >
            {wsConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {wsConnected ? 'WS ONLINE' : 'WS OFFLINE'}
          </span>

          <span
            className={`flex items-center gap-1 rounded border px-2 py-1 ${
              health?.database.connected
                ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-400/40 bg-amber-950/30 text-amber-300'
            }`}
          >
            <Database className="h-3 w-3" />
            {health?.database.connected ? 'PGSQL OK' : 'PGSQL OFF'}
          </span>

          <span className="hidden sm:flex items-center gap-1 rounded border border-slate-700 bg-slate-900/70 px-2 py-1 text-slate-300">
            <BrainIcon className="h-3 w-3 text-[#00F0FF]" />
            {health ? `${health.ai_provider.toUpperCase()} · ${health.ai_model}` : 'IA'}
          </span>
        </div>
      </header>

      {/* Non-breaking HUD alerts */}
      <StatusAlertBar alerts={alerts} onDismiss={removeAlert} />

      {/* Main Tactical Grid */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        {/* Left/Center Core + Chat Terminal */}
        <div className="flex min-h-0 flex-col gap-4 lg:col-span-8">
          <div className="flex items-center justify-center rounded-xl border border-[#00F0FF]/20 bg-[#0F1624]/60 px-4 py-2 backdrop-blur-md">
            <DebyCore
              state={debyState}
              micAnalyser={micAnalyser}
              playbackAnalyser={playbackAnalyser}
              clapFlash={clapPulse !== 'none'}
              interimTranscript={interimTranscript}
              onCoreClick={handleCoreClick}
            />
          </div>

          <div className="min-h-0 flex-1">
            <ChatTerminal
              messages={messages}
              voiceMuted={voiceMuted}
              isProcessing={debyState === 'processing'}
              onToggleMute={handleToggleMute}
              onSendMessage={sendCommandToBackend}
            />
          </div>
        </div>

        {/* Right Telemetry Sidebar */}
        <div className="min-h-0 lg:col-span-4">
          <TelemetryPanel
            telemetry={telemetry}
            clapSensitivity={clapSensitivity}
            micLevel={micLevel}
            onSensitivityChange={setClapSensitivity}
            onAddTask={handleAddTask}
            onCompleteTask={handleCompleteTask}
            onDeleteTask={handleDeleteTask}
          />
        </div>
      </main>
    </div>
  );
}
