export type DebyState = 'standby' | 'listening' | 'processing' | 'speaking';

export interface ChatMessage {
  id: number | string | null;
  role: 'user' | 'assistant' | 'system';
  content: string;
  created_at?: string | null;
  tools_used?: Array<{
    tool_name: string;
    arguments?: Record<string, unknown>;
    result_summary?: string;
  }>;
}

export interface SystemMetrics {
  os: string;
  cpu_percent: number;
  cpu_cores: number;
  ram_percent: number;
  ram_used_gb: number;
  ram_total_gb: number;
  disk_percent: number;
  disk_free_gb: number;
  disk_total_gb: number;
  battery: {
    percent: number;
    power_plugged: boolean;
  } | null;
  uptime_minutes: number;
}

export interface TaskItem {
  id: number;
  title: string;
  status: 'pending' | 'completed';
  created_at: string;
  completed_at?: string | null;
}

export interface ToolLogItem {
  id: number | null;
  tool_name: string;
  arguments_json: string;
  result_summary: string;
  created_at?: string | null;
}

export interface HealthStatus {
  status: 'ok' | 'degraded';
  ai_provider: string;
  ai_model: string;
  ai_ready: boolean;
  ai_error?: string | null;
  voice_name: string;
  database: {
    connected: boolean;
    error?: string | null;
    driver: string;
  };
}

export interface TelemetryData {
  system: SystemMetrics;
  tasks: TaskItem[];
  tool_logs: ToolLogItem[];
  health: HealthStatus;
}

export interface HudAlert {
  id: string;
  severity: 'error' | 'warning' | 'info';
  source: string;
  message: string;
}

export type ServerWsEvent =
  | {
      type: 'init_state';
      history: ChatMessage[];
      telemetry: TelemetryData;
    }
  | {
      type: 'telemetry_update';
      data: TelemetryData;
    }
  | {
      type: 'assistant_state';
      state: DebyState;
    }
  | {
      type: 'tool_executed';
      log: ToolLogItem;
    }
  | {
      type: 'assistant_message';
      message: ChatMessage;
      provider: string;
      model: string;
      tools_used: ChatMessage['tools_used'];
    }
  | {
      type: 'assistant_audio';
      audio_base64: string;
      mime_type: string;
    }
  | {
      type: 'system_alert';
      severity: 'error' | 'warning' | 'info';
      message: string;
    }
  | {
      type: 'pong';
    };
