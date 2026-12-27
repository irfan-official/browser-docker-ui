import { useState } from 'react'
import { MiniBar } from '../components/Charts'
import {
  BroomIcon,
  ContainerIcon,
  ExternalLinkIcon,
  GridIcon,
  ListIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RestartIcon,
  StopIcon,
  TerminalIcon,
  TrashIcon,
} from '../components/Icons'
import {
  formatBytes,
  formatPercent,
  getComputeTier,
  getStateTone,
  truncate,
} from '../lib/format'
import type { ContainerItem } from '../types/docker'

export function ContainersView({
  containers,
  searchQuery,
  onOpenRun,
  onSelectContainer,
  onAction,
  onDelete,
  onPrune,
}: {
  containers: ContainerItem[]
  searchQuery: string
  onOpenRun: () => void
  onSelectContainer: (container: ContainerItem) => void
  onAction: (id: string, action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause') => void
  onDelete: (container: ContainerItem) => void
  onPrune: () => void
}) {
  const [filter, setFilter] = useState<'all' | 'running' | 'paused' | 'stopped'>('all')
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table')

  const q = searchQuery.trim().toLowerCase()
  const filtered = containers.filter((c) => {
    if (filter === 'running' && c.state !== 'running') return false
    if (filter === 'paused' && c.state !== 'paused') return false
    if (filter === 'stopped' && (c.state === 'running' || c.state === 'paused')) return false
    if (!q) return true
    return (
      c.name.toLowerCase().includes(q) ||
      c.image.toLowerCase().includes(q) ||
      c.shortId.toLowerCase().includes(q)
    )
  })

  const counts = {
    all: containers.length,
    running: containers.filter((c) => c.state === 'running').length,
    paused: containers.filter((c) => c.state === 'paused').length,
    stopped: containers.filter((c) => c.state !== 'running' && c.state !== 'paused').length,
  }

  return (
    <>
      <div className="toolbar">
        <div className="filter-pills">
          {(['all', 'running', 'paused', 'stopped'] as const).map((key) => (
            <button
              key={key}
              className={`filter-pill ${filter === key ? 'active' : ''}`}
              onClick={() => setFilter(key)}
            >
              <span style={{ textTransform: 'capitalize' }}>{key}</span>
              <span className="mono muted-text" style={{ fontSize: 11 }}>{counts[key]}</span>
            </button>
          ))}
        </div>

        <div className="toolbar-actions">
          <div className="filter-pills">
            <button
              className={`filter-pill ${viewMode === 'table' ? 'active' : ''}`}
              onClick={() => setViewMode('table')}
              title="Table view"
            >
              <ListIcon size={14} />
            </button>
            <button
              className={`filter-pill ${viewMode === 'cards' ? 'active' : ''}`}
              onClick={() => setViewMode('cards')}
              title="Card view"
            >
              <GridIcon size={14} />
            </button>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={onPrune}>
            <BroomIcon size={14} /> Prune Stopped
          </button>
          <button className="btn btn-primary btn-sm" onClick={onOpenRun}>
            <PlusIcon size={15} /> Run Container
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="panel empty-state">
          <div className="empty-icon">
            <ContainerIcon size={24} />
          </div>
          <h3>No containers match</h3>
          <p>Launch a new container from any local or registry image, or adjust your search filter.</p>
          <button className="btn btn-primary btn-sm" onClick={onOpenRun}>
            <PlusIcon size={14} /> Run Container
          </button>
        </div>
      ) : viewMode === 'table' ? (
        <div className="panel">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name / Image</th>
                  <th>State</th>
                  <th>CPU %</th>
                  <th>Memory</th>
                  <th>Net I/O</th>
                  <th>Block I/O</th>
                  <th>PIDs</th>
                  <th>Compute</th>
                  <th>Ports</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => {
                  const tone = getStateTone(c.state)
                  const tier = getComputeTier(c.stats.computeScore)
                  return (
                    <tr key={c.id} className="clickable" onClick={() => onSelectContainer(c)}>
                      <td>
                        <div className="cell-primary">{c.name}</div>
                        <div className="cell-secondary mono">
                          {truncate(c.image, 26)} · {c.shortId}
                        </div>
                      </td>
                      <td>
                        <span className={`state-badge ${tone}`}>
                          <span className={`status-dot ${tone === 'stopped' ? 'offline' : tone}`} />
                          {c.state}
                        </span>
                      </td>
                      <td>
                        <div className="metric-cell">
                          <div className="metric-cell-top">
                            <span>{formatPercent(c.stats.cpuPercent)}</span>
                            {c.cpuLimitCores > 0 && (
                              <span className="muted-text">/{c.cpuLimitCores}c</span>
                            )}
                          </div>
                          <MiniBar
                            percent={Math.min(100, c.stats.cpuPercent)}
                            color={c.stats.cpuPercent > 75 ? 'var(--rose)' : 'var(--accent-bright)'}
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
                      <td className="mono" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
                        <div>{formatBytes(c.stats.netRxBytes, 0)} ↓</div>
                        <div className="muted-text">{formatBytes(c.stats.netTxBytes, 0)} ↑</div>
                      </td>
                      <td className="mono" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
                        <div>{formatBytes(c.stats.blockReadBytes, 0)} R</div>
                        <div className="muted-text">{formatBytes(c.stats.blockWriteBytes, 0)} W</div>
                      </td>
                      <td className="mono">{c.stats.pids}</td>
                      <td>
                        <span className={`compute-badge ${tier.tone}`}>
                          {c.stats.computeScore}
                        </span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="chip-wrap" style={{ maxWidth: 150 }}>
                          {c.ports.filter((p) => p.hostPort > 0).length === 0 ? (
                            <span className="muted-text">—</span>
                          ) : (
                            c.ports
                              .filter((p) => p.hostPort > 0)
                              .slice(0, 2)
                              .map((p, i) => (
                                <a
                                  key={i}
                                  href={`http://localhost:${p.hostPort}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="chip chip-link"
                                >
                                  :{p.hostPort}
                                  <ExternalLinkIcon size={10} />
                                </a>
                              ))
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <div className="row-actions">
                          <button
                            className="icon-btn icon-btn-sm"
                            title="Logs & Details"
                            onClick={() => onSelectContainer(c)}
                          >
                            <TerminalIcon size={13} />
                          </button>
                          {c.state === 'running' ? (
                            <>
                              <button
                                className="icon-btn icon-btn-sm"
                                title="Pause"
                                onClick={() => onAction(c.id, 'pause')}
                              >
                                <PauseIcon size={13} />
                              </button>
                              <button
                                className="icon-btn icon-btn-sm"
                                title="Restart"
                                onClick={() => onAction(c.id, 'restart')}
                              >
                                <RestartIcon size={13} />
                              </button>
                              <button
                                className="icon-btn icon-btn-sm danger"
                                title="Stop"
                                onClick={() => onAction(c.id, 'stop')}
                              >
                                <StopIcon size={13} />
                              </button>
                            </>
                          ) : c.state === 'paused' ? (
                            <button
                              className="icon-btn icon-btn-sm active-action"
                              title="Unpause"
                              onClick={() => onAction(c.id, 'unpause')}
                            >
                              <PlayIcon size={13} />
                            </button>
                          ) : (
                            <button
                              className="icon-btn icon-btn-sm active-action"
                              title="Start"
                              onClick={() => onAction(c.id, 'start')}
                            >
                              <PlayIcon size={13} />
                            </button>
                          )}
                          <button
                            className="icon-btn icon-btn-sm danger"
                            title="Delete"
                            onClick={() => onDelete(c)}
                          >
                            <TrashIcon size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="cards-grid">
          {filtered.map((c) => {
            const tone = getStateTone(c.state)
            const tier = getComputeTier(c.stats.computeScore)
            return (
              <div key={c.id} className="container-card" onClick={() => onSelectContainer(c)}>
                <div className="container-card-head">
                  <div style={{ minWidth: 0 }}>
                    <div className="cell-primary" style={{ fontSize: 14.5 }}>{c.name}</div>
                    <div className="cell-secondary mono">{truncate(c.image, 30)}</div>
                  </div>
                  <span className={`state-badge ${tone}`}>{c.state}</span>
                </div>

                <div className="container-card-metrics">
                  <div>
                    <div className="muted-text" style={{ fontSize: 11, marginBottom: 4 }}>
                      CPU · <span className="mono">{formatPercent(c.stats.cpuPercent)}</span>
                    </div>
                    <MiniBar percent={Math.min(100, c.stats.cpuPercent)} color="var(--accent-bright)" />
                  </div>
                  <div>
                    <div className="muted-text" style={{ fontSize: 11, marginBottom: 4 }}>
                      RAM · <span className="mono">{formatBytes(c.stats.memUsageBytes, 0)}</span>
                    </div>
                    <MiniBar percent={c.stats.memPercent} color="var(--violet)" />
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-2)' }}>
                    Net: {formatBytes(c.stats.netRxBytes, 0)}↓ / {formatBytes(c.stats.netTxBytes, 0)}↑
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-2)', textAlign: 'right' }}>
                    PIDs: {c.stats.pids} · Score: <span className={`compute-badge ${tier.tone}`}>{c.stats.computeScore}</span>
                  </div>
                </div>

                <div className="container-card-footer" onClick={(e) => e.stopPropagation()}>
                  <div className="chip-wrap">
                    {Object.keys(c.networks).slice(0, 2).map((n) => (
                      <span key={n} className="chip chip-violet">{n}</span>
                    ))}
                  </div>
                  <div className="row-actions">
                    {c.state === 'running' ? (
                      <>
                        <button
                          className="icon-btn icon-btn-sm"
                          title="Restart"
                          onClick={() => onAction(c.id, 'restart')}
                        >
                          <RestartIcon size={13} />
                        </button>
                        <button
                          className="icon-btn icon-btn-sm danger"
                          title="Stop"
                          onClick={() => onAction(c.id, 'stop')}
                        >
                          <StopIcon size={13} />
                        </button>
                      </>
                    ) : (
                      <button
                        className="icon-btn icon-btn-sm active-action"
                        title="Start"
                        onClick={() => onAction(c.id, 'start')}
                      >
                        <PlayIcon size={13} />
                      </button>
                    )}
                    <button
                      className="icon-btn icon-btn-sm danger"
                      title="Delete"
                      onClick={() => onDelete(c)}
                    >
                      <TrashIcon size={13} />
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
