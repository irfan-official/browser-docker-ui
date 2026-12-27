import { useState } from 'react'
import {
  BroomIcon,
  LinkIcon,
  ListIcon,
  NetworkIcon,
  PlusIcon,
  ShieldIcon,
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
  onOpenConnect,
  onDisconnect,
  onDeleteNetwork,
  onPruneNetworks,
  onInspectContainer,
  onContainerAction,
}: {
  networks: NetworkItem[]
  containers: ContainerItem[]
  volumes: VolumeItem[]
  hostname: string
  searchQuery: string
  onOpenCreate: () => void
  onOpenConnect: (net: NetworkItem) => void
  onDisconnect: (netId: string, containerId: string, containerName: string) => void
  onDeleteNetwork: (net: NetworkItem) => void
  onPruneNetworks: () => void
  onInspectContainer: (container: ContainerItem) => void
  onContainerAction: (id: string, action: 'start' | 'stop') => void
}) {
  const [viewMode, setViewMode] = useState<'diagram' | 'table'>('diagram')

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
      <div className="toolbar">
        <div className="filter-pills">
          <button
            className={`filter-pill ${viewMode === 'diagram' ? 'active' : ''}`}
            onClick={() => setViewMode('diagram')}
          >
            <NetworkIcon size={14} /> Visual Topology Diagram
          </button>
          <button
            className={`filter-pill ${viewMode === 'table' ? 'active' : ''}`}
            onClick={() => setViewMode('table')}
          >
            <ListIcon size={14} /> Networks Table ({networks.length})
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
          onOpenConnect={onOpenConnect}
          onDisconnect={onDisconnect}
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
                  <th style={{ textAlign: 'right' }}>Actions</th>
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
                        <span className="muted-text">—</span>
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
