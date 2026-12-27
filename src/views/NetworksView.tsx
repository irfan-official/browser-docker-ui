import { useState } from 'react'
import {
  BroomIcon,
  LinkIcon,
  ListIcon,
  NetworkIcon,
  PlayIcon,
  PlusIcon,
  ShieldIcon,
  StopIcon,
  TrashIcon,
  UnlinkIcon,
} from '../components/Icons'
import { NetworkDiagram } from '../components/NetworkDiagram'
import { stripCidr } from '../lib/format'
import type { ContainerItem, NetworkItem, VolumeItem } from '../types/docker'

export function NetworksView({
  networks,
  containers,
  volumes,
  hostname,
  searchQuery,
  onOpenCreate,
  onQuickCreateNetwork,
  onOpenRunContainer,
  onOpenCreateVolume,
  onOpenConnect,
  onQuickConnect,
  onDisconnect,
  onDeleteNetwork,
  onPruneNetworks,
  onInspectContainer,
  onContainerAction,
  onBatchNetworkAction,
}: {
  networks: NetworkItem[]
  containers: ContainerItem[]
  volumes: VolumeItem[]
  hostname: string
  searchQuery: string
  onOpenCreate: () => void
  onQuickCreateNetwork: () => void
  onOpenRunContainer: () => void
  onOpenCreateVolume: () => void
  onOpenConnect: (net: NetworkItem) => void
  onQuickConnect: (netId: string, containerId: string, ip?: string, alias?: string) => Promise<void>
  onDisconnect: (netId: string, containerId: string, containerName: string) => void
  onDeleteNetwork: (net: NetworkItem) => void
  onPruneNetworks: () => void
  onInspectContainer: (container: ContainerItem) => void
  onContainerAction: (id: string, action: 'start' | 'stop' | 'restart') => void
  onBatchNetworkAction: (network: NetworkItem, action: 'start' | 'stop') => void
}) {
  const [viewMode, setViewMode] = useState<'diagram' | 'table'>('diagram')

  const customCount = networks.filter((n) => !n.isDefault).length
  const totalAttachments = networks.reduce((s, n) => s + n.containers.length, 0)
  const internalCount = networks.filter((n) => n.internal).length

  const q = searchQuery.trim().toLowerCase()
  const filteredNets = networks.filter((n) => {
    if (!q) return true
    return (
      n.name.toLowerCase().includes(q) ||
      n.driver.toLowerCase().includes(q) ||
      n.subnet.toLowerCase().includes(q) ||
      n.containers.some((c) => c.name.toLowerCase().includes(q))
    )
  })

  return (
    <>
      {/* Compact Network Overview Strip */}
      <div className="net-stats-strip">
        <div className="net-stat-pill">
          <span className="net-stat-label">Total Networks</span>
          <span className="net-stat-value" style={{ color: 'var(--accent-bright)' }}>
            {networks.length}
          </span>
        </div>
        <div className="net-stat-pill">
          <span className="net-stat-label">Custom Bridges</span>
          <span className="net-stat-value" style={{ color: 'var(--violet)' }}>
            {customCount}
          </span>
        </div>
        <div className="net-stat-pill">
          <span className="net-stat-label">Attached Links</span>
          <span className="net-stat-value" style={{ color: 'var(--running)' }}>
            {totalAttachments}
          </span>
        </div>
        <div className="net-stat-pill">
          <span className="net-stat-label">Internal Isolated</span>
          <span className="net-stat-value" style={{ color: 'var(--amber)' }}>
            {internalCount}
          </span>
        </div>
      </div>

      {/* Main Toolbar */}
      <div className="toolbar">
        <div className="filter-pills">
          <button
            className={`filter-pill ${viewMode === 'diagram' ? 'active' : ''}`}
            onClick={() => setViewMode('diagram')}
          >
            <NetworkIcon size={14} /> Interactive Canvas
          </button>
          <button
            className={`filter-pill ${viewMode === 'table' ? 'active' : ''}`}
            onClick={() => setViewMode('table')}
          >
            <ListIcon size={14} /> Table View ({networks.length})
          </button>
        </div>

        <div className="toolbar-actions">
          <button className="btn btn-secondary btn-sm" onClick={onPruneNetworks}>
            <BroomIcon size={14} /> Prune Unused
          </button>
          <button className="btn btn-primary btn-sm" onClick={onOpenCreate}>
            <PlusIcon size={14} /> Create Network
          </button>
        </div>
      </div>

      {viewMode === 'diagram' ? (
        <NetworkDiagram
          networks={networks}
          containers={containers}
          volumes={volumes}
          hostname={hostname}
          searchQuery={searchQuery}
          onInspectContainer={onInspectContainer}
          onContainerAction={onContainerAction}
          onBatchNetworkAction={onBatchNetworkAction}
          onOpenCreate={onOpenCreate}
          onQuickCreateNetwork={onQuickCreateNetwork}
          onOpenRunContainer={onOpenRunContainer}
          onOpenCreateVolume={onOpenCreateVolume}
          onOpenConnect={onOpenConnect}
          onQuickConnect={onQuickConnect}
          onDisconnect={onDisconnect}
          onDeleteNetwork={onDeleteNetwork}
        />
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Network</th>
                  <th>Driver / Scope</th>
                  <th>Subnet / Gateway</th>
                  <th>Flags</th>
                  <th>Attached Containers</th>
                  <th style={{ textAlign: 'right' }}>Controls</th>
                </tr>
              </thead>
              <tbody>
                {filteredNets.map((net) => (
                  <tr key={net.id}>
                    <td>
                      <div className="cell-primary">{net.name}</div>
                      <div className="cell-secondary mono">{net.shortId}</div>
                    </td>
                    <td>
                      <span className="chip chip-violet">{net.driver}</span>{' '}
                      <span className="muted-text" style={{ fontSize: 11.5 }}>{net.scope}</span>
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      <div>{net.subnet || '—'}</div>
                      {net.gateway && <div className="muted-text">GW {net.gateway}</div>}
                    </td>
                    <td>
                      <div className="chip-wrap">
                        {net.isDefault && <span className="chip">default</span>}
                        {net.internal && (
                          <span className="chip chip-amber">
                            <ShieldIcon size={10} /> internal
                          </span>
                        )}
                        {net.attachable && <span className="chip chip-running">attachable</span>}
                        {net.enableIPv6 && <span className="chip chip-link">IPv6</span>}
                      </div>
                    </td>
                    <td>
                      {net.containers.length === 0 ? (
                        <span className="muted-text">No containers attached</span>
                      ) : (
                        <div className="chip-wrap">
                          {net.containers.map((c) => (
                            <span key={c.id} className="chip" style={{ gap: 6 }}>
                              <span>{c.name}</span>
                              {c.ipv4Address && (
                                <span className="muted-text">{stripCidr(c.ipv4Address)}</span>
                              )}
                              <button
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  padding: 0,
                                  cursor: 'pointer',
                                  color: 'var(--rose)',
                                  display: 'grid',
                                }}
                                title={`Disconnect ${c.name}`}
                                onClick={() => onDisconnect(net.id, c.id, c.name)}
                              >
                                <UnlinkIcon size={11} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="row-actions">
                        <button
                          className="icon-btn icon-btn-sm active-action"
                          title="Start all containers in network"
                          disabled={net.containers.length === 0}
                          onClick={() => onBatchNetworkAction(net, 'start')}
                        >
                          <PlayIcon size={13} />
                        </button>
                        <button
                          className="icon-btn icon-btn-sm"
                          title="Stop all containers in network"
                          disabled={net.containers.length === 0}
                          onClick={() => onBatchNetworkAction(net, 'stop')}
                        >
                          <StopIcon size={13} />
                        </button>
                        <button
                          className="icon-btn icon-btn-sm"
                          title="Connect container"
                          onClick={() => onOpenConnect(net)}
                        >
                          <LinkIcon size={13} />
                        </button>
                        {!net.isDefault && (
                          <button
                            className="icon-btn icon-btn-sm danger"
                            title="Delete network"
                            onClick={() => onDeleteNetwork(net)}
                          >
                            <TrashIcon size={13} />
                          </button>
                        )}
                      </div>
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
