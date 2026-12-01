import type { HealthStatus, TelemetryData } from '../types/deby';

const API_BASE = '';

export async function fetchHealth(): Promise<HealthStatus> {
  const res = await fetch(`${API_BASE}/api/health`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao verificar saúde do servidor`);
  }
  return res.json();
}

export async function fetchTelemetry(): Promise<TelemetryData> {
  const res = await fetch(`${API_BASE}/api/telemetry`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao consultar telemetria`);
  }
  return res.json();
}

export async function createTask(title: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(detail || 'Erro ao criar tarefa');
  }
}

export async function completeTask(taskId: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/tasks/${taskId}/complete`, {
    method: 'PATCH',
  });
  if (!res.ok) {
    throw new Error('Erro ao concluir tarefa');
  }
}

export async function deleteTask(taskId: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/tasks/${taskId}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error('Erro ao remover tarefa');
  }
}

export function buildWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
