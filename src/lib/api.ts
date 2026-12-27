import type {
  CreateNetworkPayload,
  DashboardData,
  EngineActionResponse,
  EngineStatus,
  RunContainerPayload,
} from '../types/docker'

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  })
  const text = await res.text()
  let data: unknown
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = { error: text || `HTTP ${res.status}` }
  }
  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : typeof data === 'object' && data !== null && 'message' in data
          ? String((data as { message: unknown }).message)
          : `Request failed with status ${res.status}`
    throw new Error(errMsg)
  }
  return data as T
}

export const api = {
  getDashboard: () => request<DashboardData>('/api/dashboard'),
  getEngineStatus: () => request<EngineStatus>('/api/engine/status'),
  startEngine: () =>
    request<EngineActionResponse>('/api/engine/start', { method: 'POST' }),
  stopEngine: () =>
    request<EngineActionResponse>('/api/engine/stop', { method: 'POST' }),

  // Containers
  containerAction: (
    id: string,
    action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause'
  ) =>
    request<{ ok: boolean }>(`/api/containers/${encodeURIComponent(id)}/${action}`, {
      method: 'POST',
    }),
  removeContainer: (id: string, force = true, volumes = false) =>
    request<{ ok: boolean }>(
      `/api/containers/${encodeURIComponent(id)}?force=${force}&volumes=${volumes}`,
      { method: 'DELETE' }
    ),
  runContainer: (payload: RunContainerPayload) =>
    request<{ ok: boolean; id: string }>('/api/containers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  pruneContainers: () =>
    request<{ ok: boolean; output: string }>('/api/containers/prune', {
      method: 'POST',
    }),
  getContainerLogs: (id: string, tail = 250) =>
    request<{ id: string; logs: string }>(
      `/api/containers/${encodeURIComponent(id)}/logs?tail=${tail}&timestamps=true`
    ),
  inspectContainer: (id: string) =>
    request<{ inspect: Record<string, unknown> | null }>(
      `/api/containers/${encodeURIComponent(id)}/inspect`
    ),

  // Images
  pullImage: (ref: string) =>
    request<{ ok: boolean; ref: string; output: string }>('/api/images/pull', {
      method: 'POST',
      body: JSON.stringify({ ref }),
    }),
  tagImage: (id: string, target: string) =>
    request<{ ok: boolean }>(`/api/images/${encodeURIComponent(id)}/tag`, {
      method: 'POST',
      body: JSON.stringify({ target }),
    }),
  inspectImage: (id: string) =>
    request<{ inspect: Record<string, unknown> | null }>(
      `/api/images/${encodeURIComponent(id)}/inspect`
    ),
  removeImage: (id: string, force = false) =>
    request<{ ok: boolean }>(
      `/api/images/${encodeURIComponent(id)}?force=${force}`,
      { method: 'DELETE' }
    ),
  pruneImages: (all = false) =>
    request<{ ok: boolean; output: string }>('/api/images/prune', {
      method: 'POST',
      body: JSON.stringify({ all }),
    }),

  // Volumes
  createVolume: (name: string, driver = 'local') =>
    request<{ ok: boolean; name: string }>('/api/volumes', {
      method: 'POST',
      body: JSON.stringify({ name, driver }),
    }),
  removeVolume: (name: string, force = false) =>
    request<{ ok: boolean }>(
      `/api/volumes/${encodeURIComponent(name)}?force=${force}`,
      { method: 'DELETE' }
    ),
  pruneVolumes: () =>
    request<{ ok: boolean; output: string }>('/api/volumes/prune', {
      method: 'POST',
    }),

  // Networks
  createNetwork: (payload: CreateNetworkPayload) =>
    request<{ ok: boolean; id: string; name: string }>('/api/networks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removeNetwork: (id: string) =>
    request<{ ok: boolean }>(`/api/networks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  pruneNetworks: () =>
    request<{ ok: boolean; output: string }>('/api/networks/prune', {
      method: 'POST',
    }),
  connectNetwork: (
    netId: string,
    containerId: string,
    opts?: { ip?: string; alias?: string }
  ) =>
    request<{ ok: boolean }>(`/api/networks/${encodeURIComponent(netId)}/connect`, {
      method: 'POST',
      body: JSON.stringify({ containerId, ...opts }),
    }),
  disconnectNetwork: (netId: string, containerId: string, force = false) =>
    request<{ ok: boolean }>(
      `/api/networks/${encodeURIComponent(netId)}/disconnect`,
      {
        method: 'POST',
        body: JSON.stringify({ containerId, force }),
      }
    ),
}
