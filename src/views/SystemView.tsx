import { StackedDiskBar } from '../components/Charts'
import {
  LaptopIcon,
  PowerIcon,
  ServerIcon,
  SparkleIcon,
  StopIcon,
} from '../components/Icons'
import { formatBytes, formatUptime, getPlatformLabel } from '../lib/format'
import type { DashboardData } from '../types/docker'

export function SystemView({
  data,
  demoMode,
  engineBusy,
  onStartEngine,
  onStopEngine,
  onToggleDemo,
}: {
  data: DashboardData
  demoMode: boolean
  engineBusy: boolean
  onStartEngine: () => void
  onStopEngine: () => void
  onToggleDemo: () => void
}) {
  const { engine, diskUsage } = data
  const platformLabel = getPlatformLabel(engine.host.platform)

  return (
    <>
      {/* Cross-Platform Engine Control Hero Card */}
      <div className="panel">
        <div className="panel-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ServerIcon size={18} style={{ color: 'var(--accent-bright)' }} />
            <div>
              <h3 className="panel-title">Cross-Platform Docker Engine Control</h3>
              <p className="panel-subtitle">
                One-click startup for Windows, macOS, and Linux — auto-detects Docker Desktop, OrbStack, Rancher Desktop, Colima, or systemd.
              </p>
            </div>
          </div>
          <span className={`state-badge ${engine.running && !demoMode ? 'running' : engine.starting ? 'warning' : 'stopped'}`}>
            <span className={`status-dot ${engine.running && !demoMode ? 'running' : engine.starting ? 'starting' : 'offline'}`} />
            {demoMode ? 'Demo Preview Active' : engine.running ? 'Engine Running' : engine.starting ? 'Starting…' : 'Engine Offline'}
          </span>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              className="btn btn-action"
              disabled={engineBusy || (engine.running && !demoMode)}
              onClick={onStartEngine}
            >
              <PowerIcon size={16} />
              {engineBusy
                ? `Starting Docker Engine on ${platformLabel}…`
                : `Start Docker Engine (${platformLabel})`}
            </button>
            <button
              className="btn btn-danger"
              disabled={engineBusy || !engine.running || demoMode}
              onClick={onStopEngine}
            >
              <StopIcon size={15} /> Stop Engine
            </button>
            <button className="btn btn-secondary" onClick={onToggleDemo}>
              <SparkleIcon size={15} />
              {demoMode ? 'Switch to Live Docker' : 'Preview Sample Data'}
            </button>
          </div>

          <div className="grid-2">
            <div style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
              <div style={{ fontWeight: 650, fontSize: 13, marginBottom: 8 }}>Windows Startup Strategy</div>
              <p className="muted-text" style={{ fontSize: 12.5, margin: 0, lineHeight: 1.55 }}>
                Launches <span className="mono">Docker Desktop.exe</span> from Program Files or LocalAppData, falling back to <span className="mono">docker desktop start</span> and PowerShell <span className="mono">Start-Process</span>.
              </p>
            </div>
            <div style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
              <div style={{ fontWeight: 650, fontSize: 13, marginBottom: 8 }}>macOS & Linux Startup Strategy</div>
              <p className="muted-text" style={{ fontSize: 12.5, margin: 0, lineHeight: 1.55 }}>
                On macOS runs <span className="mono">open -a Docker</span> (with OrbStack, Rancher Desktop & Colima fallbacks). On Linux tries <span className="mono">docker desktop start</span> and <span className="mono">systemctl</span>.
              </p>
            </div>
          </div>

          {engine.error && !demoMode && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 10,
                background: 'var(--rose-soft)',
                border: '1px solid rgba(244, 63, 94, 0.35)',
                color: 'var(--rose)',
                fontSize: 12.5,
                fontFamily: 'var(--font-mono)',
              }}
            >
              {engine.error}
            </div>
          )}
        </div>
      </div>

      <div className="grid-2">
        {/* HostSpecs */}
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">
              <LaptopIcon size={16} style={{ color: 'var(--orchid)' }} /> Host Machine Specifications
            </span>
            <span className="os-chip">{platformLabel}</span>
          </div>
          <div className="panel-body">
            <div className="inspector-kv">
              <div className="kv-row">
                <span className="kv-key">Hostname</span>
                <span className="kv-val">{engine.host.hostname}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">OS / Release</span>
                <span className="kv-val">{engine.host.rawPlatform} {engine.host.release}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Architecture</span>
                <span className="kv-val">{engine.host.arch}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">CPU Cores</span>
                <span className="kv-val">{engine.host.cpuCount} ({engine.host.cpuModel})</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Total RAM</span>
                <span className="kv-val">{formatBytes(engine.host.totalMemoryBytes)}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Free RAM</span>
                <span className="kv-val">{formatBytes(engine.host.freeMemoryBytes)}</span>
              </div>
              <div className="kv-row" style={{ borderBottom: 'none' }}>
                <span className="kv-key">Host Uptime</span>
                <span className="kv-val">{formatUptime(engine.host.uptimeSeconds)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Docker Daemon Specs */}
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">Docker Daemon Details</span>
            <span className="chip">{engine.cliVersion ? 'CLI Ready' : 'CLI Missing'}</span>
          </div>
          <div className="panel-body">
            <div className="inspector-kv">
              <div className="kv-row">
                <span className="kv-key">CLI Version</span>
                <span className="kv-val">{engine.cliVersion || 'Not installed'}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Detected Runtime</span>
                <span className="kv-val">{engine.runtime.primary?.path || 'Not detected'}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Server Version</span>
                <span className="kv-val">{engine.info?.serverVersion || '—'}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Kernel Version</span>
                <span className="kv-val">{engine.info?.kernelVersion || '—'}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Storage Driver</span>
                <span className="kv-val">{engine.info?.storageDriver || '—'}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Cgroup Driver</span>
                <span className="kv-val">{engine.info?.cgroupDriver || '—'}</span>
              </div>
              <div className="kv-row" style={{ borderBottom: 'none' }}>
                <span className="kv-key">Docker Root Dir</span>
                <span className="kv-val">{engine.info?.dockerRootDir || '—'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Disk Usage Breakdown */}
      <div className="panel">
        <div className="panel-header">
          <span className="panel-title">Detailed Storage Breakdown</span>
          <span className="mono muted-text" style={{ fontSize: 12 }}>
            Reclaimable: {formatBytes(diskUsage.reduce((s, d) => s + d.reclaimableBytes, 0))}
          </span>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <StackedDiskBar items={diskUsage} />
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Total</th>
                  <th>Active</th>
                  <th>Size</th>
                  <th>Reclaimable</th>
                </tr>
              </thead>
              <tbody>
                {diskUsage.map((row) => (
                  <tr key={row.type}>
                    <td className="cell-primary">{row.type}</td>
                    <td className="mono">{row.totalCount}</td>
                    <td className="mono">{row.active}</td>
                    <td className="mono">{row.sizeFormatted}</td>
                    <td className="mono muted-text">{row.reclaimableFormatted}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  )
}
