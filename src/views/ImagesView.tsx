import { useState } from 'react'
import { MiniBar } from '../components/Charts'
import {
  BroomIcon,
  DownloadIcon,
  LayersIcon,
  PlayIcon,
  TagIcon,
  TrashIcon,
} from '../components/Icons'
import { Modal } from '../components/Modal'
import { formatBytes } from '../lib/format'
import type { ImageItem } from '../types/docker'

export function ImagesView({
  images,
  searchQuery,
  onOpenPull,
  onRunImage,
  onDeleteImage,
  onTagImage,
  onPruneImages,
}: {
  images: ImageItem[]
  searchQuery: string
  onOpenPull: () => void
  onRunImage: (imageRef: string) => void
  onDeleteImage: (image: ImageItem) => void
  onTagImage: (id: string, target: string) => Promise<void>
  onPruneImages: () => void
}) {
  const [filter, setFilter] = useState<'all' | 'in-use' | 'unused' | 'dangling'>('all')
  const [tagTarget, setTagTarget] = useState<ImageItem | null>(null)
  const [newTag, setNewTag] = useState('')
  const [busy, setBusy] = useState(false)

  const q = searchQuery.trim().toLowerCase()
  const filtered = images.filter((img) => {
    const dangling = img.repository === '<none>' || img.tag === '<none>'
    if (filter === 'in-use' && img.inUseCount === 0) return false
    if (filter === 'unused' && img.inUseCount > 0) return false
    if (filter === 'dangling' && !dangling) return false
    if (!q) return true
    return (
      img.repository.toLowerCase().includes(q) ||
      img.tag.toLowerCase().includes(q) ||
      img.shortId.toLowerCase().includes(q)
    )
  })

  const totalSize = images.reduce((s, i) => s + i.sizeBytes, 0)
  const maxSize = Math.max(1, ...images.map((i) => i.sizeBytes))

  const handleTagSubmit = async () => {
    if (!tagTarget || !newTag.trim()) return
    setBusy(true)
    try {
      await onTagImage(tagTarget.id, newTag.trim())
      setTagTarget(null)
      setNewTag('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="toolbar">
        <div className="filter-pills">
          {(
            [
              ['all', 'All', images.length],
              ['in-use', 'In Use', images.filter((i) => i.inUseCount > 0).length],
              ['unused', 'Unused', images.filter((i) => i.inUseCount === 0).length],
              ['dangling', 'Dangling', images.filter((i) => i.repository === '<none>').length],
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
          <button className="btn btn-secondary btn-sm" onClick={onPruneImages}>
            <BroomIcon size={14} /> Prune Unused
          </button>
          <button className="btn btn-primary btn-sm" onClick={onOpenPull}>
            <DownloadIcon size={14} /> Pull Image
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="panel empty-state">
          <div className="empty-icon">
            <LayersIcon size={24} />
          </div>
          <h3>No images found</h3>
          <p>Pull an image from Docker Hub or another registry to get started.</p>
          <button className="btn btn-primary btn-sm" onClick={onOpenPull}>
            <DownloadIcon size={14} /> Pull Image
          </button>
        </div>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Repository</th>
                  <th>Tag</th>
                  <th>Image ID</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Size</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((img) => {
                  const dangling = img.repository === '<none>'
                  return (
                    <tr key={`${img.id}-${img.tag}`}>
                      <td className="cell-primary mono">
                        {dangling ? <span className="muted-text">&lt;dangling&gt;</span> : img.repository}
                      </td>
                      <td>
                        <span className={dangling ? 'chip chip-amber' : 'chip chip-link'}>
                          {img.tag}
                        </span>
                      </td>
                      <td className="mono muted-text">{img.shortId}</td>
                      <td>
                        {img.inUseCount > 0 ? (
                          <span className="chip chip-running">In use ({img.inUseCount})</span>
                        ) : (
                          <span className="chip">Unused</span>
                        )}
                      </td>
                      <td className="muted-text">{img.createdSince || '—'}</td>
                      <td>
                        <div className="metric-cell" style={{ minWidth: 110 }}>
                          <div className="metric-cell-top">
                            <span>{formatBytes(img.sizeBytes)}</span>
                          </div>
                          <MiniBar
                            percent={(img.sizeBytes / maxSize) * 100}
                            color={dangling ? 'var(--amber)' : 'var(--accent)'}
                          />
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="row-actions">
                          {!dangling && (
                            <button
                              className="icon-btn icon-btn-sm active-action"
                              title="Run container from image"
                              onClick={() => onRunImage(img.ref)}
                            >
                              <PlayIcon size={13} />
                            </button>
                          )}
                          <button
                            className="icon-btn icon-btn-sm"
                            title="Add tag"
                            onClick={() => {
                              setTagTarget(img)
                              setNewTag(dangling ? '' : `${img.repository}:custom`)
                            }}
                          >
                            <TagIcon size={13} />
                          </button>
                          <button
                            className="icon-btn icon-btn-sm danger"
                            title="Remove image"
                            onClick={() => onDeleteImage(img)}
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
      )}

      <Modal
        open={Boolean(tagTarget)}
        onClose={() => setTagTarget(null)}
        title="Tag Docker Image"
        subtitle={tagTarget ? `Source: ${tagTarget.ref} (${tagTarget.shortId})` : ''}
        width={440}
      >
        <div className="form-field">
          <label>New Repository:Tag</label>
          <input
            className="input mono"
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            placeholder="e.g. myuser/myapp:v1"
            autoFocus
          />
        </div>
        <div className="modal-actions">
          <button className="btn btn-secondary" onClick={() => setTagTarget(null)} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={handleTagSubmit} disabled={busy || !newTag.trim()}>
            {busy ? 'Tagging…' : 'Apply Tag'}
          </button>
        </div>
      </Modal>
    </>
  )
}
