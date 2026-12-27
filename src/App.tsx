import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ConnectNetworkModal,
  CreateNetworkModal,
  CreateVolumeModal,
  PullImageModal,
  RunContainerModal,
} from './components/ActionModals'
import { ContainerDrawer } from './components/ContainerDrawer'
import {
  AlertIcon,
  ContainerIcon,
  DashboardIcon,
  DockLogoIcon,
  LayersIcon,
  MoonIcon,
  NetworkIcon,
  PowerIcon,
  RefreshIcon,
  SearchIcon,
  ServerIcon,
  SparkleIcon,
  SunIcon,
  VolumeIcon,
} from './components/Icons'
import { ConfirmDialog, ToastStack } from './components/Modal'
import { api } from './lib/api'
import { createDemoDashboard } from './lib/demo-data'
import { getPlatformLabel } from './lib/format'
import type {
  ContainerItem,
  CreateNetworkPayload,
  DashboardData,
  ImageItem,
  NavSection,
  NetworkItem,
  ResourceSample,
  RunContainerPayload,
  ToastItem,
  VolumeItem,
} from './types/docker'
import { ContainersView } from './views/ContainersView'
import { ImagesView } from './views/ImagesView'
import { NetworksView } from './views/NetworksView'
import { OverviewView } from './views/OverviewView'
import { SystemView } from './views/SystemView'
import { VolumesView } from './views/VolumesView'

const MAX_HISTORY = 32

const EMPTY_DATA: DashboardData = {
  engine: {
    running: false,
    starting: false,
    cliInstalled: false,
    cliVersion: null,
    host: {
      platform: 'windows',
      rawPlatform: 'win32',
      arch: 'x64',
      release: '',
      hostname: 'localhost',
      cpuCount: 8,
      cpuModel: '',
      totalMemoryBytes: 16 * 1024 ** 3,
      freeMemoryBytes: 8 * 1024 ** 3,
      uptimeSeconds: 0,
    },
    runtime: {
      platform: 'windows',
      detected: false,
      primary: null,
      candidates: [],
    },
    error: null,
    info: null,
  },
  containers: [],
  images: [],
  volumes: [],
  networks: [],
  diskUsage: [],
  timestamp: 0,
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Overview',
  containers: 'Containers',
  images: 'Images',
  volumes: 'Volumes',
  networks: 'Networks & Topology',
  system: 'Engine & System',
}

export function App() {
  const [section, setSection] = useState<NavSection>('overview')
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('dockdesk-theme')
    return saved === 'light' ? 'light' : 'dark'
  })
  const [data, setData] = useState<DashboardData>(EMPTY_DATA)
  const [demoMode, setDemoMode] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [loading, setLoading] = useState(false)
  const [apiUnreachable, setApiUnreachable] = useState(false)
  const [engineBusy, setEngineBusy] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [history, setHistory] = useState<ResourceSample[]>([])
  const [containerHistory, setContainerHistory] = useState<Record<string, ResourceSample[]>>({})

  const [selectedContainerId, setSelectedContainerId] = useState<string | null>(null)
  const [runModalOpen, setRunModalOpen] = useState(false)
  const [runDefaultImage, setRunDefaultImage] = useState('')
  const [pullModalOpen, setPullModalOpen] = useState(false)
  const [createVolumeOpen, setCreateVolumeOpen] = useState(false)
  const [createNetworkOpen, setCreateNetworkOpen] = useState(false)
  const [connectNetTarget, setConnectNetTarget] = useState<NetworkItem | null>(null)

  const [confirmState, setConfirmState] = useState<{
    open: boolean
    title: string
    message: string
    confirmLabel: string
    onConfirm: () => Promise<void>
  }>({
    open: false,
    title: '',
    message: '',
    confirmLabel: 'Delete',
    onConfirm: async () => {},
  })
  const [confirmBusy, setConfirmBusy] = useState(false)

  const [toasts, setToasts] = useState<ToastItem[]>([])
  const demoRef = useRef<DashboardData | undefined>(undefined)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('dockdesk-theme', theme)
  }, [theme])

  const pushToast = useCallback(
    (kind: ToastItem['kind'], title: string, message?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [...prev.slice(-3), { id, kind, title, message }])
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id))
      }, 4500)
    },
    []
  )

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const recordSamples = useCallback((snapshot: DashboardData) => {
    const running = snapshot.containers.filter((c) => c.state === 'running')
    const totalCpu = running.reduce((s, c) => s + c.stats.cpuPercent, 0)
    const totalMem = snapshot.containers.reduce((s, c) => s + c.stats.memUsageBytes, 0)
    const memBudget =
      snapshot.engine.info?.memoryTotalBytes || snapshot.engine.host.totalMemoryBytes || 1
    const sample: ResourceSample = {
      t: snapshot.timestamp || Date.now(),
      cpuPercent: Number(totalCpu.toFixed(1)),
      memUsageBytes: totalMem,
      memPercent: Number(((totalMem / memBudget) * 100).toFixed(1)),
      netRxBytes: snapshot.containers.reduce((s, c) => s + c.stats.netRxBytes, 0),
      netTxBytes: snapshot.containers.reduce((s, c) => s + c.stats.netTxBytes, 0),
      blockReadBytes: snapshot.containers.reduce((s, c) => s + c.stats.blockReadBytes, 0),
      blockWriteBytes: snapshot.containers.reduce((s, c) => s + c.stats.blockWriteBytes, 0),
    }

    setHistory((prev) => [...prev.slice(-(MAX_HISTORY - 1)), sample])
    setContainerHistory((prev) => {
      const next: Record<string, ResourceSample[]> = { ...prev }
      for (const c of snapshot.containers) {
        const list = next[c.id] ?? []
        next[c.id] = [
          ...list.slice(-(MAX_HISTORY - 1)),
          {
            t: sample.t,
            cpuPercent: c.stats.cpuPercent,
            memUsageBytes: c.stats.memUsageBytes,
            memPercent: c.stats.memPercent,
            netRxBytes: c.stats.netRxBytes,
            netTxBytes: c.stats.netTxBytes,
            blockReadBytes: c.stats.blockReadBytes,
            blockWriteBytes: c.stats.blockWriteBytes,
          },
        ]
      }
      return next
    })
  }, [])

  const fetchDashboard = useCallback(async () => {
    if (demoMode) {
      const next = createDemoDashboard(demoRef.current, data.engine.host)
      demoRef.current = next
      setData(next)
      recordSamples(next)
      return
    }

    setLoading(true)
    try {
      const snap = await api.getDashboard()
      setApiUnreachable(false)
      setData(snap)
      if (snap.engine.running) {
        recordSamples(snap)
      }
    } catch (err) {
      setApiUnreachable(true)
      setData((prev) => ({
        ...prev,
        engine: {
          ...prev.engine,
          running: false,
          error: `Local Docker API server is unreachable (${(err as Error).message}). Start with "npm run dev".`,
        },
      }))
    } finally {
      setLoading(false)
    }
  }, [demoMode, data.engine.host, recordSamples])

  // Initial load + polling interval
  useEffect(() => {
    void fetchDashboard()
    if (!autoRefresh) return
    const interval = window.setInterval(() => {
      void fetchDashboard()
    }, 3000)
    return () => window.clearInterval(interval)
  }, [autoRefresh, demoMode, fetchDashboard])

  const selectedContainer = useMemo(
    () => data.containers.find((c) => c.id === selectedContainerId) ?? null,
    [data.containers, selectedContainerId]
  )

  const handleToggleDemo = () => {
    if (!demoMode) {
      const snap = createDemoDashboard(undefined, data.engine.host)
      demoRef.current = snap
      setDemoMode(true)
      setHistory([])
      setContainerHistory({})
      setData(snap)
      recordSamples(snap)
      pushToast('info', 'Demo Preview Enabled', 'Showing sample containers, metrics & network topology.')
    } else {
      demoRef.current = undefined
      setDemoMode(false)
      setHistory([])
      setContainerHistory({})
      setSelectedContainerId(null)
      pushToast('info', 'Live Mode', 'Reconnecting to your local Docker Engine.')
    }
  }

  const handleStartEngine = async () => {
    setEngineBusy(true)
    try {
      const res = await api.startEngine()
      if (res.alreadyRunning) {
        pushToast('success', 'Docker Engine Ready', 'Docker Engine is already running.')
        if (demoMode) setDemoMode(false)
      } else {
        pushToast(
          'info',
          `Starting Docker on ${getPlatformLabel(res.platform)}`,
          res.message
        )
        if (demoMode) setDemoMode(false)
      }
      await fetchDashboard()
    } catch (err) {
      pushToast(
        'error',
        'Could Not Start Docker Engine',
        (err as Error).message
      )
    } finally {
      setEngineBusy(false)
    }
  }

  const handleStopEngine = () => {
    setConfirmState({
      open: true,
      title: 'Stop Docker Engine?',
      message:
        'Stopping Docker Engine will halt all running containers until you start it again.',
      confirmLabel: 'Stop Engine',
      onConfirm: async () => {
        setEngineBusy(true)
        try {
          const res = await api.stopEngine()
          pushToast('info', 'Docker Engine Stopped', res.message)
          await fetchDashboard()
        } catch (err) {
          pushToast('error', 'Failed to Stop Engine', (err as Error).message)
        } finally {
          setEngineBusy(false)
        }
      },
    })
  }

  const runConfirm = async () => {
    setConfirmBusy(true)
    try {
      await confirmState.onConfirm()
      setConfirmState((s) => ({ ...s, open: false }))
    } finally {
      setConfirmBusy(false)
    }
  }

  // Container actions
  const handleContainerAction = async (
    id: string,
    action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause'
  ) => {
    if (demoMode) {
      setData((prev) => {
        const nextContainers = prev.containers.map((c) => {
          if (c.id !== id) return c
          const stateMap = {
            start: 'running',
            stop: 'exited',
            restart: 'running',
            pause: 'paused',
            unpause: 'running',
          }
          const nextState = stateMap[action]
          return {
            ...c,
            state: nextState,
            stats:
              nextState === 'running'
                ? c.stats
                : { ...c.stats, cpuPercent: 0, computeScore: nextState === 'paused' ? 4 : 0 },
          }
        })
        const updated = { ...prev, containers: nextContainers }
        demoRef.current = updated
        return updated
      })
      pushToast('success', `Container ${action}`, 'Applied in demo preview mode.')
      return
    }
    try {
      await api.containerAction(id, action)
      pushToast('success', `Container ${action}`, `Action "${action}" succeeded.`)
      await fetchDashboard()
    } catch (err) {
      pushToast('error', `Failed to ${action}`, (err as Error).message)
    }
  }

  const handleDeleteContainer = (container: ContainerItem) => {
    setConfirmState({
      open: true,
      title: `Remove container "${container.name}"?`,
      message: `This will forcefully stop (if running) and permanently remove ${container.shortId}.`,
      confirmLabel: 'Remove',
      onConfirm: async () => {
        if (demoMode) {
          setData((prev) => {
            const updated = {
              ...prev,
              containers: prev.containers.filter((c) => c.id !== container.id),
            }
            demoRef.current = updated
            return updated
          })
          if (selectedContainerId === container.id) setSelectedContainerId(null)
          pushToast('success', 'Container removed', 'Removed from preview.')
          return
        }
        try {
          await api.removeContainer(container.id, true)
          if (selectedContainerId === container.id) setSelectedContainerId(null)
          pushToast('success', 'Container removed', container.name)
          await fetchDashboard()
        } catch (err) {
          pushToast('error', 'Remove failed', (err as Error).message)
        }
      },
    })
  }

  const handleRunContainer = async (payload: RunContainerPayload) => {
    if (demoMode) {
      pushToast('info', 'Demo Preview', `Would launch "${payload.image}". Start Docker Engine to run live containers.`)
      return
    }
    try {
      const res = await api.runContainer(payload)
      pushToast('success', 'Container Started', res.id.slice(0, 12))
      await fetchDashboard()
    } catch (err) {
      pushToast('error', 'Run Failed', (err as Error).message)
      throw err
    }
  }

  const handlePruneContainers = () => {
    setConfirmState({
      open: true,
      title: 'Prune stopped containers?',
      message: 'All exited and stopped containers will be permanently deleted.',
      confirmLabel: 'Prune',
      onConfirm: async () => {
        if (demoMode) {
          setData((prev) => {
            const updated = {
              ...prev,
              containers: prev.containers.filter((c) => c.state === 'running' || c.state === 'paused'),
            }
            demoRef.current = updated
            return updated
          })
          pushToast('success', 'Pruned stopped containers', 'Preview updated.')
          return
        }
        try {
          const res = await api.pruneContainers()
          pushToast('success', 'Containers Pruned', res.output || 'Done')
          await fetchDashboard()
        } catch (err) {
          pushToast('error', 'Prune Failed', (err as Error).message)
        }
      },
    })
  }

  // Image actions
  const handlePullImage = async (ref: string) => {
    if (demoMode) {
      pushToast('info', 'Demo Preview', `Would pull "${ref}".`)
      return
    }
    try {
      await api.pullImage(ref)
      pushToast('success', 'Image Pulled', ref)
      await fetchDashboard()
    } catch (err) {
      pushToast('error', 'Pull Failed', (err as Error).message)
      throw err
    }
  }

  const handleTagImage = async (id: string, target: string) => {
    if (demoMode) {
      pushToast('info', 'Demo Preview', `Would tag image as "${target}".`)
      return
    }
    try {
      await api.tagImage(id, target)
      pushToast('success', 'Image Tagged', target)
      await fetchDashboard()
    } catch (err) {
      pushToast('error', 'Tag Failed', (err as Error).message)
      throw err
    }
  }

  const handleDeleteImage = (img: ImageItem) => {
    setConfirmState({
      open: true,
      title: `Remove image "${img.ref}"?`,
      message: `Image ID ${img.shortId} will be removed from local storage.`,
      confirmLabel: 'Remove',
      onConfirm: async () => {
        if (demoMode) {
          setData((prev) => {
            const updated = { ...prev, images: prev.images.filter((i) => i.id !== img.id) }
            demoRef.current = updated
            return updated
          })
          pushToast('success', 'Image removed', 'Preview updated.')
          return
        }
        try {
          await api.removeImage(img.id, true)
          pushToast('success', 'Image Removed', img.ref)
          await fetchDashboard()
        } catch (err) {
          pushToast('error', 'Remove Failed', (err as Error).message)
        }
      },
    })
  }

  const handlePruneImages = () => {
    setConfirmState({
      open: true,
      title: 'Prune unused images?',
      message: 'All dangling images not referenced by any container will be removed.',
      confirmLabel: 'Prune',
      onConfirm: async () => {
        if (demoMode) {
          setData((prev) => {
            const updated = { ...prev, images: prev.images.filter((i) => i.repository !== '<none>') }
            demoRef.current = updated
            return updated
          })
          pushToast('success', 'Images pruned', 'Preview updated.')
          return
        }
        try {
          const res = await api.pruneImages(false)
          pushToast('success', 'Images Pruned', res.output || 'Done')
          await fetchDashboard()
        } catch (err) {
          pushToast('error', 'Prune Failed', (err as Error).message)
        }
      },
    })
  }

  // Volume actions
  const handleCreateVolume = async (name: string, driver: string) => {
    if (demoMode) {
      pushToast('info', 'Demo Preview', `Would create volume "${name}".`)
      return
    }
    try {
      await api.createVolume(name, driver)
      pushToast('success', 'Volume Created', name)
      await fetchDashboard()
    } catch (err) {
      pushToast('error', 'Create Failed', (err as Error).message)
      throw err
    }
  }

  const handleDeleteVolume = (vol: VolumeItem) => {
    setConfirmState({
      open: true,
      title: `Remove volume "${vol.name}"?`,
      message: 'All data stored inside this volume will be permanently lost.',
      confirmLabel: 'Delete Volume',
      onConfirm: async () => {
        if (demoMode) {
          setData((prev) => {
            const updated = { ...prev, volumes: prev.volumes.filter((v) => v.name !== vol.name) }
            demoRef.current = updated
            return updated
          })
          pushToast('success', 'Volume removed', vol.name)
          return
        }
        try {
          await api.removeVolume(vol.name, true)
          pushToast('success', 'Volume Removed', vol.name)
          await fetchDashboard()
        } catch (err) {
          pushToast('error', 'Remove Failed', (err as Error).message)
        }
      },
    })
  }

  const handlePruneVolumes = () => {
    setConfirmState({
      open: true,
      title: 'Prune unused volumes?',
      message: 'All anonymous and unmounted volumes will be permanently removed.',
      confirmLabel: 'Prune',
      onConfirm: async () => {
        if (demoMode) {
          setData((prev) => {
            const updated = { ...prev, volumes: prev.volumes.filter((v) => v.usedBy.length > 0) }
            demoRef.current = updated
            return updated
          })
          pushToast('success', 'Volumes pruned', 'Preview updated.')
          return
        }
        try {
          const res = await api.pruneVolumes()
          pushToast('success', 'Volumes Pruned', res.output || 'Done')
          await fetchDashboard()
        } catch (err) {
          pushToast('error', 'Prune Failed', (err as Error).message)
        }
      },
    })
  }

  // Network actions
  const handleCreateNetwork = async (payload: CreateNetworkPayload) => {
    if (demoMode) {
      pushToast('info', 'Demo Preview', `Would create network "${payload.name}".`)
      return
    }
    try {
      await api.createNetwork(payload)
      pushToast('success', 'Network Created', payload.name)
      await fetchDashboard()
    } catch (err) {
      pushToast('error', 'Create Failed', (err as Error).message)
      throw err
    }
  }

  const handleDeleteNetwork = (net: NetworkItem) => {
    setConfirmState({
      open: true,
      title: `Remove network "${net.name}"?`,
      message: 'Ensure no active containers require this network before removing.',
      confirmLabel: 'Delete Network',
      onConfirm: async () => {
        if (demoMode) {
          setData((prev) => {
            const updated = { ...prev, networks: prev.networks.filter((n) => n.id !== net.id) }
            demoRef.current = updated
            return updated
          })
          pushToast('success', 'Network removed', net.name)
          return
        }
        try {
          await api.removeNetwork(net.id)
          pushToast('success', 'Network Removed', net.name)
          await fetchDashboard()
        } catch (err) {
          pushToast('error', 'Remove Failed', (err as Error).message)
        }
      },
    })
  }

  const handlePruneNetworks = () => {
    setConfirmState({
      open: true,
      title: 'Prune unused networks?',
      message: 'Removes all custom Docker networks with no attached containers.',
      confirmLabel: 'Prune',
      onConfirm: async () => {
        if (demoMode) {
          pushToast('info', 'Demo Preview', 'All custom demo networks are currently attached.')
          return
        }
        try {
          const res = await api.pruneNetworks()
          pushToast('success', 'Networks Pruned', res.output || 'Done')
          await fetchDashboard()
        } catch (err) {
          pushToast('error', 'Prune Failed', (err as Error).message)
        }
      },
    })
  }

  const handleConnectNetwork = async (
    netId: string,
    containerId: string,
    ip?: string,
    alias?: string
  ) => {
    if (demoMode) {
      pushToast('info', 'Demo Preview', `Would connect ${containerId} to selected network.`)
      return
    }
    try {
      await api.connectNetwork(netId, containerId, { ip, alias })
      pushToast('success', 'Connected', `${containerId} attached to network.`)
      await fetchDashboard()
    } catch (err) {
      pushToast('error', 'Connect Failed', (err as Error).message)
      throw err
    }
  }

  const handleDisconnectNetwork = (netId: string, containerId: string, containerName: string) => {
    if (demoMode) {
      setData((prev) => {
        const updated = {
          ...prev,
          networks: prev.networks.map((n) =>
            n.id === netId
              ? { ...n, containers: n.containers.filter((c) => c.id !== containerId) }
              : n
          ),
        }
        demoRef.current = updated
        return updated
      })
      pushToast('info', 'Disconnected', `${containerName} detached in preview.`)
      return
    }
    void api
      .disconnectNetwork(netId, containerId)
      .then(async () => {
        pushToast('success', 'Disconnected', `${containerName} detached from network.`)
        await fetchDashboard()
      })
      .catch((err) => {
        pushToast('error', 'Disconnect Failed', (err as Error).message)
      })
  }

  const copyText = (text: string, label: string) => {
    void navigator.clipboard.writeText(text)
    pushToast('info', 'Copied', `${label} copied to clipboard.`)
  }

  const platformLabel = getPlatformLabel(data.engine.host.platform)
  const runningCount = data.containers.filter((c) => c.state === 'running').length

  return (
    <div className="app-shell">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <DockLogoIcon size={20} />
          </div>
          <div>
            <div className="brand-name">DockDesk</div>
            <div className="brand-sub">
              <span>Docker Web UI</span>
              <span className="os-chip">{platformLabel}</span>
            </div>
          </div>
        </div>

        <nav className="nav-group" aria-label="Primary navigation">
          <div className="nav-label">Workspace</div>
          {(
            [
              ['overview', 'Overview', DashboardIcon, null],
              ['containers', 'Containers', ContainerIcon, data.containers.length || null],
              ['images', 'Images', LayersIcon, data.images.length || null],
              ['volumes', 'Volumes', VolumeIcon, data.volumes.length || null],
              ['networks', 'Networks', NetworkIcon, data.networks.length || null],
              ['system', 'Engine & System', ServerIcon, null],
            ] as const
          ).map(([id, label, Icon, badge]) => (
            <button
              key={id}
              className={`nav-item ${section === id ? 'active' : ''}`}
              onClick={() => setSection(id)}
            >
              <Icon size={17} />
              <span>{label}</span>
              {badge !== null && <span className="nav-badge">{badge}</span>}
            </button>
          ))}
        </nav>

        {/* Persistent Cross-Platform Docker Engine Control Card */}
        <div className="engine-card">
          <div className="engine-card-head">
            <span className="engine-status-pill">
              <span
                className={`status-dot ${
                  data.engine.running && !demoMode
                    ? 'running'
                    : data.engine.starting
                      ? 'starting'
                      : demoMode
                        ? 'starting'
                        : 'offline'
                }`}
              />
              {demoMode
                ? 'Demo Mode'
                : data.engine.running
                  ? 'Engine Online'
                  : data.engine.starting
                    ? 'Starting…'
                    : 'Engine Offline'}
            </span>
            <span className="os-chip">{platformLabel}</span>
          </div>
          <div className="engine-meta">
            <span>{data.engine.info ? `v${data.engine.info.serverVersion}` : 'Daemon stopped'}</span>
            <span className="mono">{runningCount} running</span>
          </div>
          {!data.engine.running || demoMode ? (
            <button
              className="btn btn-action btn-sm"
              style={{ width: '100%' }}
              disabled={engineBusy}
              onClick={handleStartEngine}
            >
              <PowerIcon size={14} />
              {engineBusy ? 'Starting…' : 'Start Docker Engine'}
            </button>
          ) : (
            <button
              className="btn btn-secondary btn-sm"
              style={{ width: '100%' }}
              onClick={() => setSection('system')}
            >
              Manage Engine
            </button>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <h1 className="page-title">{SECTION_TITLES[section]}</h1>
            {demoMode && (
              <span className="demo-badge">
                <SparkleIcon size={12} /> SAMPLE DATA
              </span>
            )}
          </div>

          <div className="topbar-right">
            <div className="search-box">
              <SearchIcon size={14} />
              <input
                type="search"
                placeholder="Search containers, images…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {(!data.engine.running || demoMode) && (
              <button
                className="btn btn-action btn-sm"
                disabled={engineBusy}
                onClick={handleStartEngine}
              >
                <PowerIcon size={14} />
                {engineBusy ? 'Starting…' : `Start Engine (${platformLabel})`}
              </button>
            )}

            <button
              className={`live-toggle ${autoRefresh ? 'on' : ''}`}
              onClick={() => setAutoRefresh((v) => !v)}
              title="Toggle 3-second auto refresh"
            >
              <span className={`status-dot ${autoRefresh ? 'running' : 'offline'}`} style={{ width: 6, height: 6 }} />
              {autoRefresh ? 'Live 3s' : 'Paused'}
            </button>

            <button
              className="icon-btn"
              title="Refresh now"
              onClick={() => void fetchDashboard()}
            >
              <RefreshIcon size={15} className={loading ? 'spin' : ''} />
            </button>

            <button
              className="icon-btn"
              title="Toggle light/dark theme"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
            </button>
          </div>
        </header>

        <main className="content">
          {/* Prominent Offline Banner when Docker Engine isn't running */}
          {!data.engine.running && !demoMode && (
            <div className="offline-banner">
              <div className="offline-banner-info">
                <div className="offline-banner-icon">
                  <AlertIcon size={19} />
                </div>
                <div>
                  <h3>
                    {apiUnreachable
                      ? 'Local DockDesk API Server Not Reachable'
                      : `Docker Engine is Stopped on ${platformLabel}`}
                  </h3>
                  <p>
                    {apiUnreachable
                      ? 'Run "npm run dev" to launch both the Vite UI and cross-platform Docker API backend, or explore with sample data below.'
                      : `Click Start Docker Engine to automatically launch Docker Desktop (${platformLabel}) — or preview the full UI with sample containers and topology.`}
                  </p>
                </div>
              </div>
              <div className="offline-banner-actions">
                <button
                  className="btn btn-action"
                  disabled={engineBusy}
                  onClick={handleStartEngine}
                >
                  <PowerIcon size={15} />
                  {engineBusy
                    ? `Starting on ${platformLabel}…`
                    : `Start Docker Engine`}
                </button>
                <button className="btn btn-secondary" onClick={handleToggleDemo}>
                  <SparkleIcon size={15} /> Preview Sample Data
                </button>
              </div>
            </div>
          )}

          {section === 'overview' && (
            <OverviewView
              data={data}
              history={history}
              demoMode={demoMode}
              engineBusy={engineBusy}
              onStartEngine={handleStartEngine}
              onStopEngine={handleStopEngine}
              onNavigate={setSection}
              onSelectContainer={(c) => setSelectedContainerId(c.id)}
              onContainerAction={handleContainerAction}
            />
          )}

          {section === 'containers' && (
            <ContainersView
              containers={data.containers}
              searchQuery={searchQuery}
              onOpenRun={() => {
                setRunDefaultImage('')
                setRunModalOpen(true)
              }}
              onSelectContainer={(c) => setSelectedContainerId(c.id)}
              onAction={handleContainerAction}
              onDelete={handleDeleteContainer}
              onPrune={handlePruneContainers}
            />
          )}

          {section === 'images' && (
            <ImagesView
              images={data.images}
              searchQuery={searchQuery}
              onOpenPull={() => setPullModalOpen(true)}
              onRunImage={(ref) => {
                setRunDefaultImage(ref)
                setRunModalOpen(true)
              }}
              onDeleteImage={handleDeleteImage}
              onTagImage={handleTagImage}
              onPruneImages={handlePruneImages}
            />
          )}

          {section === 'volumes' && (
            <VolumesView
              volumes={data.volumes}
              searchQuery={searchQuery}
              onOpenCreate={() => setCreateVolumeOpen(true)}
              onDeleteVolume={handleDeleteVolume}
              onPruneVolumes={handlePruneVolumes}
              onCopy={copyText}
            />
          )}

          {section === 'networks' && (
            <NetworksView
              networks={data.networks}
              containers={data.containers}
              volumes={data.volumes}
              hostname={data.engine.host.hostname}
              searchQuery={searchQuery}
              onOpenCreate={() => setCreateNetworkOpen(true)}
              onOpenConnect={(net) => setConnectNetTarget(net)}
              onDisconnect={handleDisconnectNetwork}
              onDeleteNetwork={handleDeleteNetwork}
              onPruneNetworks={handlePruneNetworks}
              onInspectContainer={(c) => setSelectedContainerId(c.id)}
              onContainerAction={handleContainerAction}
            />
          )}

          {section === 'system' && (
            <SystemView
              data={data}
              demoMode={demoMode}
              engineBusy={engineBusy}
              onStartEngine={handleStartEngine}
              onStopEngine={handleStopEngine}
              onToggleDemo={handleToggleDemo}
            />
          )}
        </main>
      </div>

      {/* Container Detail & Compute Drawer */}
      <ContainerDrawer
        container={selectedContainer}
        history={selectedContainer ? containerHistory[selectedContainer.id] ?? [] : []}
        demoMode={demoMode}
        hostCpuCount={data.engine.info?.cpus || data.engine.host.cpuCount}
        onClose={() => setSelectedContainerId(null)}
        onAction={handleContainerAction}
        onDelete={handleDeleteContainer}
        onToast={pushToast}
      />

      {/* Action Modals */}
      <RunContainerModal
        key={runDefaultImage || 'default-run'}
        open={runModalOpen}
        defaultImage={runDefaultImage}
        images={data.images}
        networks={data.networks}
        onClose={() => setRunModalOpen(false)}
        onSubmit={handleRunContainer}
      />

      <PullImageModal
        open={pullModalOpen}
        onClose={() => setPullModalOpen(false)}
        onSubmit={handlePullImage}
      />

      <CreateVolumeModal
        open={createVolumeOpen}
        onClose={() => setCreateVolumeOpen(false)}
        onSubmit={handleCreateVolume}
      />

      <CreateNetworkModal
        open={createNetworkOpen}
        onClose={() => setCreateNetworkOpen(false)}
        onSubmit={handleCreateNetwork}
      />

      <ConnectNetworkModal
        open={Boolean(connectNetTarget)}
        network={connectNetTarget}
        containers={data.containers}
        onClose={() => setConnectNetTarget(null)}
        onSubmit={handleConnectNetwork}
      />

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        busy={confirmBusy}
        onConfirm={() => void runConfirm()}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}

export default App
