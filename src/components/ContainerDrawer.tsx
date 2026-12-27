import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { getDemoLogs } from '../lib/demo-data'
import {
  formatBytes,
  formatPercent,
  formatRelativeTime,
  getComputeTier,
  getStateTone,
} from '../lib/format'
import type { ContainerItem, ResourceSample } from '../types/docker'
import { AreaSparkline, RadialGauge } from './Charts'
import {
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  RestartIcon,
  StopIcon,
  TrashIcon,
  XIcon,
} from './Icons'

type DrawerTab = 'compute' | 'logs' | 'network' | 'mounts' | 'inspect'

export function ContainerDrawer({
  container,
  history,
  demoMode,
  hostCpuCount,
  onClose,
  onAction,
  onDelete,
  onToast,
}: {
  container: ContainerItem | null
  history: ResourceSample[]
  demoMode: boolean
  hostCpuCount: number
  onClose: () => void
  onAction: (id: string, action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause') => void
  onDelete: (container: ContainerItem) => void
  onToast: (kind: 'success' | 'error' | 'info', title: string, message?: string) => void
}) {
  const [tab, setTab] = useState<DrawerTab>('compute')
  const [logs, setLogs] = useState('')
  const [logTail, setLogTail] = useState(250)
  const [logFilter, setLogFilter] = useState('')
  const [logsLoading, setLogsLoading] = useState(false)
  const [inspectData, setInspectData] = useState<Record<string, unknown> | null>(null)
  const [inspectLoading, setInspectLoading] = useState(false)
  const [revealSecrets, setRevealSecrets] = useState(false)

  useEffect(() => {
    if (!container) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [container, onClose])

  useEffect(() => {
    if (!container || tab !== 'logs') return
    let active = true
    const load = async () => {
      setLogsLoading(true)
      try {
        if (demoMode) {
          if (active) setLogs(getDemoLogs(container.name))
        } else {
          const res = await api.getContainerLogs(container.id, logTail)
          if (active) setLogs(res.logs || 'No log output available.')
        }
      } catch (err) {
        if (active) setLogs(`Failed to load logs: ${(err as Error).message}`)
      } finally {
        if (active) setLogsLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [container, tab, logTail, demoMode])

  useEffect(() => {
    if (!container || (tab !== 'inspect' && tab !== 'mounts')) return
    let active = true
    const load = async () => {
      setInspectLoading(true)
      try {
        if (demoMode) {
          if (active) {
            setInspectData({
              Id: container.id,
              Name: `/${container.name}`,
              Image: container.image,
              State: { Status: container.state, Health: container.health ? { Status: container.health } : undefined },
              Config: {
                Cmd: container.command,
                Env: [
                  'NODE_ENV=production',
                  `SERVICE_NAME=${container.name}`,
                  'LOG_LEVEL=info',
                  'DATABASE_PASSWORD=super-secret-demo-value',
                ],
                Labels: container.labels,
              },
              HostConfig: {
                RestartPolicy: { Name: container.restartPolicy },
                CpuShares: container.cpuShares,
                NanoCpus: Math.round(container.cpuLimitCores * 1e9),
                Memory: container.memoryLimitConfigBytes,
              },
              Mounts: container.mounts,
              NetworkSettings: { Networks: container.networks, Ports: container.ports },
            })
          }
        } else {
          const res = await api.inspectContainer(container.id)
          if (active) setInspectData(res.inspect)
        }
      } catch {
        if (active) setInspectData(null)
      } finally {
        if (active) setInspectLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [container, tab, demoMode])

  if (!container) return null

  const tone = getStateTone(container.state)
  const tier = getComputeTier(container.stats.computeScore)
  const cpuMax = Math.max(100, hostCpuCount * 100, ...history.map((h) => h.cpuPercent))
  const memMax = Math.max(container.stats.memLimitBytes || 1, ...history.map((h) => h.memUsageBytes))

  const filteredLogs = logFilter.trim()
    ? logs
        .split('\n')
        .filter((line) => line.toLowerCase().includes(logFilter.toLowerCase()))
        .join('\n')
    : logs

  const envVars: string[] = Array.isArray((inspectData as { Config?: { Env?: string[] } } | null)?.Config?.Env)
    ? ((inspectData as { Config: { Env: string[] } }).Config.Env)
    : []

  const copyText = (text: string, label: string) => {
    void navigator.clipboard.writeText(text)
    onToast('info', 'Copied', `${label} copied to clipboard`)
  }

  const downloadLogs = () => {
    const blob = new Blob([logs], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${container.name}-logs.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="drawer-backdrop" onMouseDown={onClose} role="dialog" aria-modal="true">
      <div className="drawer-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{container.name}</h2>
              <span className={`state-badge ${tone}`}>
                <span className={`status-dot ${tone === 'stopped' ? 'offline' : tone}`} />
                {container.state}
              </span>
              {container.health && <span className="chip chip-running">{container.health}</span>}
            </div>
            <div className="muted-text mono" style={{ fontSize: 12, marginTop: 4 }}>
              {container.image} · {container.shortId}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {container.state === 'running' ? (
              <>
                <button
                  className="icon-btn"
                  title="Pause"
                  onClick={() => onAction(container.id, 'pause')}
                >
                  <PauseIcon size={15} />
                </button>
                <button
                  className="icon-btn"
                  title="Restart"
                  onClick={() => onAction(container.id, 'restart')}
                >
                  <RestartIcon size={15} />
                </button>
                <button
                  className="icon-btn danger"
                  title="Stop"
                  onClick={() => onAction(container.id, 'stop')}
                >
                  <StopIcon size={15} />
                </button>
              </>
            ) : container.state === 'paused' ? (
              <button
                className="icon-btn active-action"
                title="Unpause"
                onClick={() => onAction(container.id, 'unpause')}
              >
                <PlayIcon size={15} />
              </button>
            ) : (
              <button
                className="icon-btn active-action"
                title="Start"
                onClick={() => onAction(container.id, 'start')}
              >
                <PlayIcon size={15} />
              </button>
            )}
            <button
              className="icon-btn danger"
              title="Delete container"
              onClick={() => onDelete(container)}
            >
              <TrashIcon size={15} />
            </button>
            <button className="icon-btn" title="Close" onClick={onClose}>
              <XIcon size={16} />
            </button>
          </div>
        </div>

        <div className="drawer-tabs">
          {(
            [
              ['compute', 'Compute & Metrics'],
              ['logs', 'Logs'],
              ['network', 'Network & Ports'],
              ['mounts', 'Mounts & Env'],
              ['inspect', 'Inspect JSON'],
            ] as Array<[DrawerTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              className={`drawer-tab ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="drawer-body">
          {tab === 'compute' && (
            <>
              <div className="panel" style={{ padding: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-around', flexWrap: 'wrap', gap: 18 }}>
                  <RadialGauge
                    value={container.stats.cpuPercent}
                    max={Math.max(100, (container.cpuLimitCores || hostCpuCount) * 100)}
                    color="var(--accent-bright)"
                    label={formatPercent(container.stats.cpuPercent)}
                    sublabel="CPU Load"
                  />
                  <RadialGauge
                    value={container.stats.memPercent}
                    max={100}
                    color="var(--violet)"
                    label={formatPercent(container.stats.memPercent)}
                    sublabel="Memory"
                  />
                  <RadialGauge
                    value={container.stats.computeScore}
                    max={100}
                    color={
                      tier.tone === 'critical'
                        ? 'var(--rose)'
                        : tier.tone === 'high'
                          ? 'var(--amber)'
                          : 'var(--violet)'
                    }
                    label={`${container.stats.computeScore}`}
                    sublabel={`Compute (${tier.label})`}
                  />
                </div>
              </div>

              <div className="grid-2">
                <div className="panel">
                  <div className="panel-header">
                    <span className="panel-title">CPU Usage Trend</span>
                    <span className="mono" style={{ fontSize: 12, color: 'var(--accent-bright)' }}>
                      {formatPercent(container.stats.cpuPercent)}
                    </span>
                  </div>
                  <div className="panel-body">
                    <AreaSparkline
                      values={history.map((h) => h.cpuPercent)}
                      color="var(--accent-bright)"
                      max={cpuMax}
                      height={92}
                    />
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-header">
                    <span className="panel-title">Memory Consumption</span>
                    <span className="mono" style={{ fontSize: 12, color: 'var(--violet)' }}>
                      {formatBytes(container.stats.memUsageBytes)}
                    </span>
                  </div>
                  <div className="panel-body">
                    <AreaSparkline
                      values={history.map((h) => h.memUsageBytes)}
                      color="var(--violet)"
                      max={memMax}
                      height={92}
                    />
                  </div>
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <span className="panel-title">Compute & Resource Allocation</span>
                  <span className={`compute-badge ${tier.tone}`}>{tier.label} Pressure</span>
                </div>
                <div className="panel-body">
                  <div className="inspector-kv">
                    <div className="kv-row">
                      <span className="kv-key">CPU Limit</span>
                      <span className="kv-val">
                        {container.cpuLimitCores > 0
                          ? `${container.cpuLimitCores.toFixed(2)} cores`
                          : `Unbounded (${hostCpuCount} host cores)`}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">CPU Shares (Weight)</span>
                      <span className="kv-val">{container.cpuShares || 1024}</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Memory Usage / Limit</span>
                      <span className="kv-val">
                        {formatBytes(container.stats.memUsageBytes)} /{' '}
                        {container.stats.memLimitBytes > 0
                          ? formatBytes(container.stats.memLimitBytes)
                          : 'Host RAM'}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Network I/O (RX / TX)</span>
                      <span className="kv-val">
                        {formatBytes(container.stats.netRxBytes)} ↓ / {formatBytes(container.stats.netTxBytes)} ↑
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Block I/O (Read / Write)</span>
                      <span className="kv-val">
                        {formatBytes(container.stats.blockReadBytes)} / {formatBytes(container.stats.blockWriteBytes)}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Active PIDs / Threads</span>
                      <span className="kv-val">{container.stats.pids}</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Restart Policy</span>
                      <span className="kv-val">{container.restartPolicy}</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Status / Started</span>
                      <span className="kv-val">
                        {container.status} ({formatRelativeTime(container.startedAt)})
                      </span>
                    </div>
                    <div className="kv-row" style={{ borderBottom: 'none' }}>
                      <span className="kv-key">Command</span>
                      <span className="kv-val">{container.command || '—'}</span>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'logs' && (
            <>
              <div className="toolbar">
                <input
                  className="input"
                  style={{ maxWidth: 260 }}
                  placeholder="Filter log lines…"
                  value={logFilter}
                  onChange={(e) => setLogFilter(e.target.value)}
                />
                <div className="toolbar-actions">
                  <select
                    className="select"
                    style={{ width: 120 }}
                    value={logTail}
                    onChange={(e) => setLogTail(Number(e.target.value))}
                  >
                    <option value={100}>Tail 100</option>
                    <option value={250}>Tail 250</option>
                    <option value={500}>Tail 500</option>
                    <option value={1000}>Tail 1000</option>
                  </select>
                  <button
                    className="icon-btn"
                    title="Refresh logs"
                    onClick={() => setLogTail((prev) => prev)}
                  >
                    <RefreshIcon size={15} className={logsLoading ? 'spin' : ''} />
                  </button>
                  <button className="icon-btn" title="Copy logs" onClick={() => copyText(filteredLogs, 'Logs')}>
                    <CopyIcon size={15} />
                  </button>
                  <button className="icon-btn" title="Download logs" onClick={downloadLogs}>
                    <DownloadIcon size={15} />
                  </button>
                </div>
              </div>
              <div className="log-console">
                {logsLoading ? 'Fetching logs…' : filteredLogs || 'No matching log lines.'}
              </div>
            </>
          )}

          {tab === 'network' && (
            <>
              <div className="panel">
                <div className="panel-header">
                  <span className="panel-title">Published Port Mappings</span>
                  <span className="chip">{container.ports.length}</span>
                </div>
                <div className="panel-body">
                  {container.ports.length === 0 ? (
                    <div className="muted-text" style={{ fontSize: 13 }}>
                      No ports exposed for this container.
                    </div>
                  ) : (
                    <div className="chip-wrap">
                      {container.ports.map((p, idx) =>
                        p.hostPort > 0 ? (
                          <a
                            key={idx}
                            className="chip chip-link"
                            href={`http://localhost:${p.hostPort}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {p.hostIp || '0.0.0.0'}:{p.hostPort} → {p.containerPort}/{p.protocol}
                            <ExternalLinkIcon size={11} />
                          </a>
                        ) : (
                          <span key={idx} className="chip">
                            {p.containerPort}/{p.protocol} (internal)
                          </span>
                        )
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <span className="panel-title">Attached Networks</span>
                  <span className="chip chip-violet">{Object.keys(container.networks).length}</span>
                </div>
                <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {Object.entries(container.networks).length === 0 ? (
                    <div className="muted-text" style={{ fontSize: 13 }}>
                      Not attached to any Docker network.
                    </div>
                  ) : (
                    Object.entries(container.networks).map(([netName, net]) => (
                      <div
                        key={netName}
                        style={{
                          background: 'var(--surface-2)',
                          border: '1px solid var(--border)',
                          borderRadius: 10,
                          padding: 12,
                        }}
                      >
                        <div style={{ fontWeight: 650, marginBottom: 8, color: 'var(--accent-bright)' }}>
                          {netName}
                        </div>
                        <div className="inspector-kv">
                          <div className="kv-row">
                            <span className="kv-key">IPv4 Address</span>
                            <span className="kv-val">{net.ipAddress || '—'}</span>
                          </div>
                          <div className="kv-row">
                            <span className="kv-key">Gateway</span>
                            <span className="kv-val">{net.gateway || '—'}</span>
                          </div>
                          <div className="kv-row">
                            <span className="kv-key">MAC Address</span>
                            <span className="kv-val">{net.macAddress || '—'}</span>
                          </div>
                          <div className="kv-row" style={{ borderBottom: 'none' }}>
                            <span className="kv-key">DNS Aliases</span>
                            <span className="kv-val">
                              {net.aliases.length > 0 ? net.aliases.join(', ') : '—'}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'mounts' && (
            <>
              <div className="panel">
                <div className="panel-header">
                  <span className="panel-title">Volume & Bind Mounts</span>
                  <span className="chip">{container.mounts.length}</span>
                </div>
                <div className="panel-body">
                  {container.mounts.length === 0 ? (
                    <div className="muted-text" style={{ fontSize: 13 }}>
                      No mounts attached.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {container.mounts.map((m, idx) => (
                        <div
                          key={idx}
                          style={{
                            padding: 11,
                            background: 'var(--surface-2)',
                            borderRadius: 8,
                            border: '1px solid var(--border)',
                            fontSize: 12.5,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                            <span className="chip chip-violet">{m.type}</span>
                            <span className={m.rw ? 'chip chip-running' : 'chip chip-amber'}>
                              {m.rw ? 'Read/Write' : 'Read-Only'}
                            </span>
                          </div>
                          <div className="mono" style={{ fontSize: 11.5, wordBreak: 'break-all' }}>
                            {m.name || m.source} → {m.destination}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <span className="panel-title">Environment Variables</span>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => setRevealSecrets((s) => !s)}
                  >
                    {revealSecrets ? <EyeOffIcon size={14} /> : <EyeIcon size={14} />}
                    {revealSecrets ? 'Hide values' : 'Reveal secrets'}
                  </button>
                </div>
                <div className="panel-body">
                  {inspectLoading ? (
                    <div className="muted-text">Loading environment…</div>
                  ) : envVars.length === 0 ? (
                    <div className="muted-text">No environment variables returned.</div>
                  ) : (
                    <div className="inspector-kv">
                      {envVars.map((entry, idx) => {
                        const eq = entry.indexOf('=')
                        const key = eq >= 0 ? entry.slice(0, eq) : entry
                        const val = eq >= 0 ? entry.slice(eq + 1) : ''
                        const looksSecret = /pass|secret|token|key|auth/i.test(key)
                        return (
                          <div className="kv-row" key={idx}>
                            <span className="kv-key mono">{key}</span>
                            <span className="kv-val">
                              {looksSecret && !revealSecrets ? '••••••••••••' : val || '""'}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'inspect' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="muted-text" style={{ fontSize: 12.5 }}>
                  Raw Docker inspect payload
                </span>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => copyText(JSON.stringify(inspectData, null, 2), 'Inspect JSON')}
                >
                  <CopyIcon size={14} /> Copy JSON
                </button>
              </div>
              <pre className="json-console">
                {inspectLoading ? 'Loading inspect JSON…' : JSON.stringify(inspectData, null, 2)}
              </pre>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
