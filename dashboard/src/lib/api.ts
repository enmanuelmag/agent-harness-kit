// ─── Response types ───────────────────────────────────────────────────────────

import type { EnvironmentReport } from '../../../src/core/dashboard-environment-types'
import type { AgentStat, StatsOverview, TaskDetail, TaskSummary, TimelineEntry } from '@/schema/api'

// ─── Fetch helpers ────────────────────────────────────────────────────────────

const BASE = '/api'

async function get<T>(path: string, params?: Record<string, string>): Promise<T> {
  const url = params ? `${BASE}${path}?${new URLSearchParams(params)}` : `${BASE}${path}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`API ${path} → ${res.status}`)
  return res.json() as Promise<T>
}

export const api = {
  environment: (taskId?: number) =>
    get<EnvironmentReport>('/environment', taskId ? { taskId: String(taskId) } : undefined),
  stats: () => get<StatsOverview>('/stats'),
  tasks: () => get<TaskSummary[]>('/tasks'),
  allTasks: (includeArchived = false) =>
    get<TaskSummary[]>('/tasks', { includeArchived: String(includeArchived) }),
  task: (id: number) => get<TaskDetail>(`/tasks/${id}`),
  agentStats: () => get<AgentStat[]>('/agents/stats'),
  timeline: (limit = 50) => get<TimelineEntry[]>('/timeline', { limit: String(limit) }),
  updateTask: (
    id: number,
    data: { title?: string; description?: string | null; acceptance?: string[] }
  ) =>
    fetch(`/api/tasks/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).then((r) => r.json()),
  archiveTask: (id: number) =>
    fetch(`/api/tasks/${id}/archive`, { method: 'PATCH' }).then((r) => r.json()),
  unarchiveTask: (id: number) =>
    fetch(`/api/tasks/${id}/unarchive`, { method: 'PATCH' }).then((r) => r.json()),
}

// ─── Query keys ───────────────────────────────────────────────────────────────

export const qk = {
  environment: (taskId?: number) => ['environment', taskId] as const,
  stats: ['stats'] as const,
  tasks: ['tasks'] as const,
  allTasks: (includeArchived: boolean) => ['tasks', { includeArchived }] as const,
  task: (id: number) => ['tasks', id] as const,
  agentStats: ['agents', 'stats'] as const,
  timeline: ['timeline'] as const,
}

// ─── Format helpers ───────────────────────────────────────────────────────────

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatDuration(start: string, end: string | null): string {
  if (!end) return '—'
  const ms = new Date(end).getTime() - new Date(start).getTime()
  const s = Math.floor(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60}s`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}
