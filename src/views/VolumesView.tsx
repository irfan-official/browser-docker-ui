import { useState } from 'react'
import { MiniBar } from '../components/Charts'
import {
  BroomIcon,
  CopyIcon,
  PlusIcon,
  TrashIcon,
  VolumeIcon,
} from '../components/Icons'
import { formatBytes, formatRelativeTime, truncate } from '../lib/format'
import type { VolumeItem } from '../types/docker'

export function VolumesView({
  volumes,
  searchQuery,
  onOpenCreate,
  onDeleteVolume,
  onPruneVolumes,
  onCopy,
}: {
  volumes: VolumeItem[]
  searchQuery: string
  onOpenCreate: () => void
  onDeleteVolume: (vol: VolumeItem) => void
  onPruneVolumes: () => void
  onCopy: (text: string, label: string) => void
}) {
  const [filter, setFilter] = useState<'all' | 'in-use' | 'unused'>('all')

  const q = searchQuery.trim().toLowerCase()
  const filtered = volumes.filter((v) => {
    if (filter === 'in-use' && v.usedBy.length === 0) return false
    if (filter === 'unused' && v.usedBy.length > 0) return false
    if (!q) return true
    return v.name.toLowerCase().includes(q) || v.driver.toLowerCase().includes(q)
  })

  const totalSize = volumes.reduce((s, v) => s + v.sizeBytes, 0)
  const maxSize = Math.max(1, ...volumes.map((v) => v.sizeBytes))

  return (
    <>
      <div className="toolbar">
        <div className="filter-pills">
          {(
            [
              ['all', 'All', volumes.length],
              ['in-use', 'Mounted', volumes.filter((v) => v.usedBy.length > 0).length],
              ['unused', 'Unused', volumes.filter((v) => v.usedBy.length === 0).length],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              className={`filter-pill ${filter === id ? 'active' : ''}`}
              onClick={() => setFilter(id)}
            >
              <span>{label}</span>
              <span className="mono muted-text" style={{ fontSize: 11 }}>{count}</span>
            </button>
          ))}
        </div>

        <div className="toolbar-actions">
          <span className="chip">Total: {formatBytes(totalSize)}</span>
          <button className="btn btn-secondary btn-sm" onClick={onPruneVolumes}>
            <BroomIcon size={14} /> Prune Unused
          </button>
          <button className="btn btn-primary btn-sm" onClick={onOpenCreate}>
            <PlusIcon size={14} /> Create Volume
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="panel empty-state">
          <div className="empty-icon">
            <VolumeIcon size={24} />
          </div>
          <h3>No volumes found</h3>
          <p>Create persistent named volumes to share and preserve data across container lifecycles.</p>
          <button className="btn btn-primary btn-sm" onClick={onOpenCreate}>
            <PlusIcon size={14} /> Create Volume
          </button>
        </div>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Volume Name</th>
                  <th>Driver / Scope</th>
                  <th>Attached Containers</th>
                  <th>Mountpoint</th>
                  <th>Size</th>
                  <th>Created</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((v) => (
                  <tr key={v.name}>
                    <td>
                      <div className="cell-primary mono">{v.name}</div>
                    </td>
                    <td>
                      <span className="chip chip-violet">{v.driver}</span>{' '}
                      <span className="muted-text" style={{ fontSize: 11.5 }}>{v.scope}</span>
                    </td>
                    <td>
                      {v.usedBy.length === 0 ? (
                        <span className="chip chip-amber">Unused</span>
                      ) : (
                        <div className="chip-wrap">
                          {v.usedBy.map((u, idx) => (
                            <span key={idx} className="chip chip-running">
                              {u.containerName} ({u.rw ? 'RW' : 'RO'})
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="mono muted-text" style={{ fontSize: 11.5 }} title={v.mountpoint}>
                          {truncate(v.mountpoint || '—', 34)}
                        </span>
                        {v.mountpoint && (
                          <button
                            className="icon-btn icon-btn-sm"
                            title="Copy mountpoint"
                            onClick={() => onCopy(v.mountpoint, 'Mountpoint')}
                          >
                            <CopyIcon size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="metric-cell" style={{ minWidth: 100 }}>
                        <div className="metric-cell-top">
                          <span>{v.sizeBytes > 0 ? formatBytes(v.sizeBytes) : v.sizeFormatted}</span>
                        </div>
                        {v.sizeBytes > 0 && (
                          <MiniBar percent={(v.sizeBytes / maxSize) * 100} color="var(--amber)" />
                        )}
                      </div>
                    </td>
                    <td className="muted-text">{formatRelativeTime(v.createdAt)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        className="icon-btn icon-btn-sm danger"
                        title="Delete volume"
                        onClick={() => onDeleteVolume(v)}
                      >
                        <TrashIcon size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}
