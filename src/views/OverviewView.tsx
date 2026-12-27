import { AreaSparkline, MiniBar, StackedDiskBar } from '../components/Charts'
import {
  ActivityIcon,
  ContainerIcon,
  CpuIcon,
  MemoryIcon,
  NetworkIcon,
  PlayIcon,
  PowerIcon,
  ServerIcon,
  StopIcon,
} from '../components/Icons'
import {
  formatBytes,
  formatPercent,
  getComputeTier,
  getPlatformLabel,
  getStateTone,
  truncate,
} from '../lib/format'
import type {
  ContainerItem,
  DashboardData,
  NavSection,
  ResourceSample,
} from '../types/docker'

export function OverviewView({
  data,
  history,
  demoMode,
  engineBusy,
  onStartEngine,
  onStopEngine,
  onNavigate,
  onSelectContainer,
  onContainerAction,
}: {
  data: DashboardData
  history: ResourceSample[]
  demoMode: boolean
  engineBusy: boolean
  onStartEngine: () => void
  onStopEngine: () => void
  onNavigate: (section: NavSection) => void
  onSelectContainer: (container: ContainerItem) => void
  onContainerAction: (id: string, action: 'start' | 'stop' | 'restart') => void
}) {
  const { containers, images, volumes, networks, diskUsage, engine } = data
  const running = containers.filter((c) => c.state === 'running')
  const paused = containers.filter((c) => c.state === 'paused')

  const totalCpu = running.reduce((sum, c) => sum + c.stats.cpuPercent, 0)
  const totalMemUsed = containers.reduce((sum, c) => sum + c.stats.memUsageBytes, 0)
  const memBudget = engine.info?.memoryTotalBytes || engine.host.totalMemoryBytes || 1
  const totalMemPerc = (totalMemUsed / memBudget) * 100
  const totalNetRx = containers.reduce((sum, c) => sum + c.stats.netRxBytes, 0)
  const totalNetTx = containers.reduce((sum, c) => sum + c.stats.netTxBytes, 0)
  const totalPids = running.reduce((sum, c) => sum + c.stats.pids, 0)

  const topContainers = [...containers]
    .sort((a, b) => b.stats.computeScore - a.stats.computeScore || b.stats.cpuPercent - a.stats.cpuPercent)
    .slice(0, 6)

  const hostCores = engine.info?.cpus || engine.host.cpuCount

  return (
    <>
      {/* KPI Cards */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-card-top">
            <span className="kpi-label">Active Containers</span>
            <span className="kpi-icon" style={{ background: 'var(--running-soft)', color: 'var(--running)' }}>
              <ContainerIcon size={16} />
            </span>
          </div>
          <div className="kpi-value">
            {running.length}
            <span className="muted-text" style={{ fontSize: 15, fontWeight: 500 }}> / {containers.length}</span>
          </div>
          <div className="kpi-sub">
            <span>{paused.length} paused · {containers.length - running.length - paused.length} stopped</span>
            <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('containers')} style={{ padding: '2px 6px' }}>
              View
            </button>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card-top">
            <span className="kpi-label">Total CPU Compute</span>
            <span className="kpi-icon" style={{ background: 'var(--accent-soft)', color: 'var(--accent-bright)' }}>
              <CpuIcon size={16} />
            </span>
          </div>
          <div className="kpi-value">{formatPercent(totalCpu)}</div>
          <MiniBar percent={Math.min(100, (totalCpu / Math.max(hostCores * 100, 100)) * 100)} color="var(--accent-bright)" />
          <div className="kpi-sub">
            <span>{hostCores} engine cores allocated</span>
            <span className="mono">{totalPids} PIDs</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card-top">
            <span className="kpi-label">Memory Usage</span>
            <span className="kpi-icon" style={{ background: 'var(--violet-soft)', color: 'var(--violet)' }}>
              <MemoryIcon size={16} />
            </span>
          </div>
          <div className="kpi-value">{formatBytes(totalMemUsed, 1)}</div>
          <MiniBar percent={totalMemPerc} color="var(--violet)" />
          <div className="kpi-sub">
            <span>of {formatBytes(memBudget, 1)} RAM</span>
            <span className="mono">{formatPercent(totalMemPerc)}</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card-top">
            <span className="kpi-label">Network & Resources</span>
            <span className="kpi-icon" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}>
              <ActivityIcon size={16} />
            </span>
          </div>
          <div className="kpi-value" style={{ fontSize: 21 }}>
            {formatBytes(totalNetRx, 0)} ↓
            <span className="muted-text" style={{ fontSize: 13 }}> · </span>
            {formatBytes(totalNetTx, 0)} ↑
          </div>
          <div className="kpi-sub">
            <span>{images.length} images · {volumes.length} volumes · {networks.length} nets</span>
          </div>
        </div>
      </div>

      {/* Live Compute Trends + Engine Card */}
      <div className="grid-overview-main">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h3 className="panel-title">Live Compute Telemetry</h3>
              <p className="panel-subtitle">Aggregate CPU load & memory across all running containers</p>
            </div>
            <div style={{ display: 'flex', gap: 14, fontSize: 12 }}>
              <span style={{ color: 'var(--accent-bright)', fontWeight: 600 }}>● CPU {formatPercent(totalCpu)}</span>
              <span style={{ color: 'var(--violet)', fontWeight: 600 }}>● RAM {formatPercent(totalMemPerc)}</span>
            </div>
          </div>
          <div className="panel-body">
            <div className="grid-2">
              <div>
                <div className="muted-text" style={{ fontSize: 11.5, marginBottom: 6 }}>CPU Load %</div>
                <AreaSparkline
                  values={history.map((h) => h.cpuPercent)}
                  color="var(--accent-bright)"
                  max={Math.max(100, ...history.map((h) => h.cpuPercent * 1.15))}
                  height={96}
                />
              </div>
              <div>
                <div className="muted-text" style={{ fontSize: 11.5, marginBottom: 6 }}>Memory Usage %</div>
                <AreaSparkline
                  values={history.map((h) => h.memPercent)}
                  color="var(--violet)"
                  max={100}
                  height={96}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Engine & Disk Summary */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="panel">
            <div className="panel-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ServerIcon size={16} style={{ color: 'var(--accent-bright)' }} />
                <span className="panel-title">Docker Engine</span>
              </div>
              <span className={`state-badge ${engine.running ? 'running' : engine.starting ? 'warning' : 'stopped'}`}>
                <span className={`status-dot ${engine.running ? 'running' : engine.starting ? 'starting' : 'offline'}`} />
                {engine.running ? (demoMode ? 'Preview' : 'Running') : engine.starting ? 'Starting' : 'Stopped'}
              </span>
            </div>
            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="inspector-kv">
                <div className="kv-row">
                  <span className="kv-key">Host OS</span>
                  <span className="kv-val">
                    {getPlatformLabel(engine.host.platform)} ({engine.host.arch})
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Engine Version</span>
                  <span className="kv-val">{engine.info?.serverVersion || '—'}</span>
                </div>
                <div className="kv-row" style={{ borderBottom: 'none' }}>
                  <span className="kv-key">Runtime</span>
                  <span className="kv-val">{engine.runtime.primary?.label || 'Docker Desktop'}</span>
                </div>
              </div>
              {!engine.running || demoMode ? (
                <button
                  className="btn btn-action"
                  disabled={engineBusy}
                  onClick={onStartEngine}
                >
                  <PowerIcon size={15} />
                  {engineBusy
                    ? `Starting on ${getPlatformLabel(engine.host.platform)}…`
                    : `Start Docker Engine (${getPlatformLabel(engine.host.platform)})`}
                </button>
              ) : (
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={engineBusy}
                  onClick={onStopEngine}
                >
                  <StopIcon size={14} /> Stop Docker Engine
                </button>
              )}
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <span className="panel-title">Storage Footprint</span>
              <span className="mono muted-text" style={{ fontSize: 12 }}>
                {formatBytes(diskUsage.reduce((s, d) => s + d.sizeBytes, 0))}
              </span>
            </div>
            <div className="panel-body">
              <StackedDiskBar items={diskUsage} />
            </div>
          </div>
        </div>
      </div>

      {/* Top Resource Consumers & Network Preview */}
      <div className="grid-overview-main">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h3 className="panel-title">Top Resource Consumers</h3>
              <p className="panel-subtitle">Click any container to inspect full CPU, memory, logs & I/O</p>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('containers')}>
              All Containers
            </button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Container</th>
                  <th>State</th>
                  <th>CPU</th>
                  <th>Memory</th>
                  <th>Compute</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {topContainers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="muted-text" style={{ textAlign: 'center', padding: 28 }}>
                      No containers available yet.
                    </td>
                  </tr>
                ) : (
                  topContainers.map((c) => {
                    const tier = getComputeTier(c.stats.computeScore)
                    const tone = getStateTone(c.state)
                    return (
                      <tr key={c.id} className="clickable" onClick={() => onSelectContainer(c)}>
                        <td>
                          <div className="cell-primary">{c.name}</div>
                          <div className="cell-secondary mono">{truncate(c.image, 28)}</div>
                        </td>
                        <td>
                          <span className={`state-badge ${tone}`}>{c.state}</span>
                        </td>
                        <td>
                          <div className="metric-cell">
                            <div className="metric-cell-top">
                              <span>{formatPercent(c.stats.cpuPercent)}</span>
                            </div>
                            <MiniBar
                              percent={Math.min(100, c.stats.cpuPercent)}
                              color={c.stats.cpuPercent > 70 ? 'var(--rose)' : 'var(--accent-bright)'}
                            />
                          </div>
                        </td>
                        <td>
                          <div className="metric-cell">
                            <div className="metric-cell-top">
                              <span>{formatBytes(c.stats.memUsageBytes, 0)}</span>
                              <span className="muted-text">{formatPercent(c.stats.memPercent, 0)}</span>
                            </div>
                            <MiniBar
                              percent={c.stats.memPercent}
                              color={c.stats.memPercent > 80 ? 'var(--amber)' : 'var(--violet)'}
                            />
                          </div>
                        </td>
                        <td>
                          <span className={`compute-badge ${tier.tone}`}>
                            {c.stats.computeScore} · {tier.label}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                          {c.state === 'running' ? (
                            <button
                              className="icon-btn icon-btn-sm danger"
                              title="Stop container"
                              onClick={() => onContainerAction(c.id, 'stop')}
                            >
                              <StopIcon size={13} />
                            </button>
                          ) : (
                            <button
                              className="icon-btn icon-btn-sm active-action"
                              title="Start container"
                              onClick={() => onContainerAction(c.id, 'start')}
                            >
                              <PlayIcon size={13} />
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <h3 className="panel-title">
                <NetworkIcon size={16} style={{ color: 'var(--violet)' }} />
                Network Map Snapshot
              </h3>
              <p className="panel-subtitle">Virtual bridges & attached container counts</p>
            </div>
            <button className="btn btn-primary btn-sm" onClick={() => onNavigate('networks')}>
              Open Diagram
            </button>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {networks.length === 0 ? (
              <div className="muted-text" style={{ fontSize: 13 }}>No networks found.</div>
            ) : (
              networks.slice(0, 5).map((net) => (
                <div
                  key={net.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 650, fontSize: 13 }}>{net.name}</div>
                    <div className="mono muted-text" style={{ fontSize: 11 }}>
                      {net.subnet || `${net.driver} driver`}
                      {net.internal ? ' · internal' : ''}
                    </div>
                  </div>
                  <span className="chip chip-violet">{net.containers.length} nodes</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </>
  )
}
