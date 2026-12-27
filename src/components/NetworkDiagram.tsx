import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react'
import { formatBytes, formatPercent, getStateTone, stripCidr, truncate } from '../lib/format'
import type { ContainerItem, NetworkItem, VolumeItem } from '../types/docker'
import {
  FitScreenIcon,
  GlobeIcon,
  LinkIcon,
  PlayIcon,
  StopIcon,
  UnlinkIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './Icons'

type Selection =
  | { kind: 'host' }
  | { kind: 'network'; id: string }
  | { kind: 'container'; id: string }
  | null

interface Camera {
  x: number
  y: number
  scale: number
}

const MIN_ZOOM = 0.35
const MAX_ZOOM = 2.75

// Rich non-green, non-teal network palette
const NET_COLORS = [
  '#5b6cf9', // Electric Indigo
  '#a78bfa', // Royal Violet
  '#f59e0b', // Warm Amber
  '#e879f9', // Orchid Magenta
  '#fb7185', // Coral Rose
  '#4f8dff', // Cobalt Blue
]

function clamp(val: number, min: number, max: number) {
  return Math.min(max, Math.max(min, val))
}

export function NetworkDiagram({
  networks,
  containers,
  volumes,
  hostname,
  searchQuery,
  onInspectContainer,
  onContainerAction,
  onOpenConnect,
  onDisconnect,
}: {
  networks: NetworkItem[]
  containers: ContainerItem[]
  volumes: VolumeItem[]
  hostname: string
  searchQuery: string
  onInspectContainer: (container: ContainerItem) => void
  onContainerAction: (id: string, action: 'start' | 'stop') => void
  onOpenConnect: (network: NetworkItem) => void
  onDisconnect: (networkId: string, containerId: string, containerName: string) => void
}) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [stageSize, setStageSize] = useState({ width: 960, height: 620 })
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, scale: 1 })
  const hasAutoFittedRef = useRef(false)

  const [selected, setSelected] = useState<Selection>(null)
  const [showVolumes, setShowVolumes] = useState(true)
  const [showEmptyNets, setShowEmptyNets] = useState(false)
  const [showStopped, setShowStopped] = useState(true)

  const dragRef = useRef<{
    startX: number
    startY: number
    origX: number
    origY: number
    moved: boolean
  } | null>(null)

  const containerById = useMemo(() => {
    const map = new Map<string, ContainerItem>()
    for (const c of containers) {
      map.set(c.id, c)
      map.set(c.shortId, c)
      map.set(c.name, c)
    }
    return map
  }, [containers])

  // Measure actual stage size in CSS pixels so SVG coordinates map 1:1 with pointer events
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: Math.round(rect.width), height: Math.round(rect.height) })
      }
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const layout = useMemo(() => {
    const visibleNets = networks.filter(
      (n) => showEmptyNets || n.containers.length > 0 || !n.isDefault
    )

    const netColorMap = new Map<string, string>()
    visibleNets.forEach((n, i) => netColorMap.set(n.id, NET_COLORS[i % NET_COLORS.length]))

    const centerX = 0
    const hostPos = { x: centerX, y: 0 }

    // Row 2: Networks
    const netSpacing = 250
    const netRowWidth = Math.max(0, visibleNets.length - 1) * netSpacing
    const netNodes = visibleNets.map((net, i) => ({
      net,
      x: centerX - netRowWidth / 2 + i * netSpacing,
      y: 165,
      color: netColorMap.get(net.id) ?? '#5b6cf9',
    }))
    const netNodeById = new Map(netNodes.map((nn) => [nn.net.id, nn]))

    // Determine visible containers connected to visible networks
    const visibleContainerIds = new Set<string>()
    for (const nn of netNodes) {
      for (const att of nn.net.containers) {
        const full = containerById.get(att.id) ?? containerById.get(att.shortId)
        if (!showStopped && full && full.state !== 'running' && full.state !== 'paused') continue
        visibleContainerIds.add(full ? full.id : att.id)
      }
    }

    // Order containers by average X of their attached networks to minimize edge crossings
    const containerNodesRaw = Array.from(visibleContainerIds).map((cid) => {
      const full = containerById.get(cid)
      const attachedNets = netNodes.filter((nn) =>
        nn.net.containers.some((ac) => ac.id === cid || ac.shortId === full?.shortId)
      )
      const avgX =
        attachedNets.length > 0
          ? attachedNets.reduce((s, nn) => s + nn.x, 0) / attachedNets.length
          : centerX
      return {
        id: cid,
        container: full ?? null,
        name: full?.name ?? cid.slice(0, 12),
        state: full?.state ?? 'unknown',
        avgX,
        attachedNets,
      }
    })
    containerNodesRaw.sort((a, b) => a.avgX - b.avgX)

    const cSpacing = 205
    const cRowWidth = Math.max(0, containerNodesRaw.length - 1) * cSpacing
    const stagger = containerNodesRaw.length > 5
    const containerNodes = containerNodesRaw.map((cn, idx) => ({
      ...cn,
      x: centerX - cRowWidth / 2 + idx * cSpacing,
      y: stagger && idx % 2 === 1 ? 395 : 340,
    }))
    const cNodeById = new Map(containerNodes.map((cn) => [cn.id, cn]))

    // Optional Row 4: Mounted Volumes
    const volUsage = new Map<string, Array<{ x: number; y: number; active: boolean }>>()
    if (showVolumes) {
      for (const cn of containerNodes) {
        if (!cn.container) continue
        for (const m of cn.container.mounts) {
          if (m.type === 'volume' && m.name) {
            const list = volUsage.get(m.name) ?? []
            list.push({ x: cn.x, y: cn.y, active: cn.state === 'running' })
            volUsage.set(m.name, list)
          }
        }
      }
    }

    const volumeNodes = Array.from(volUsage.entries()).map(([volName, links]) => {
      const avgX = links.reduce((s, l) => s + l.x, 0) / links.length
      const volObj = volumes.find((v) => v.name === volName) ?? null
      return {
        name: volName,
        volume: volObj,
        x: avgX,
        y: stagger ? 525 : 490,
        links,
      }
    })
    volumeNodes.sort((a, b) => a.x - b.x)
    for (let i = 1; i < volumeNodes.length; i++) {
      if (volumeNodes[i].x - volumeNodes[i - 1].x < 175) {
        volumeNodes[i].x = volumeNodes[i - 1].x + 175
      }
    }
    // Re-center volume row around centerX
    if (volumeNodes.length > 0) {
      const vMin = volumeNodes[0].x
      const vMax = volumeNodes[volumeNodes.length - 1].x
      const shift = centerX - (vMin + vMax) / 2
      if (Math.abs(shift) > 120) {
        for (const vn of volumeNodes) vn.x += shift * 0.5
      }
    }

    // Build edges
    const edges: Array<{
      id: string
      x1: number
      y1: number
      x2: number
      y2: number
      color: string
      label?: string
      active: boolean
      dashed?: boolean
      relatedIds: string[]
    }> = []

    for (const nn of netNodes) {
      const anyActive = nn.net.containers.some((c) => {
        const full = containerById.get(c.id) ?? containerById.get(c.shortId)
        return (full?.state ?? c.state) === 'running'
      })
      edges.push({
        id: `host-${nn.net.id}`,
        x1: hostPos.x,
        y1: hostPos.y + 32,
        x2: nn.x,
        y2: nn.y - 36,
        color: nn.color,
        label: nn.net.driver,
        active: anyActive && !nn.net.internal,
        dashed: nn.net.internal,
        relatedIds: ['host', nn.net.id],
      })
    }

    for (const nn of netNodes) {
      for (const att of nn.net.containers) {
        const full = containerById.get(att.id) ?? containerById.get(att.shortId)
        const cid = full ? full.id : att.id
        const cn = cNodeById.get(cid)
        if (!cn) continue
        const ip = stripCidr(att.ipv4Address)
        edges.push({
          id: `${nn.net.id}-${cid}`,
          x1: nn.x,
          y1: nn.y + 36,
          x2: cn.x,
          y2: cn.y - 36,
          color: nn.color,
          label: ip || undefined,
          active: cn.state === 'running',
          relatedIds: [nn.net.id, cid],
        })
      }
    }

    const volEdges: Array<{
      id: string
      x1: number
      y1: number
      x2: number
      y2: number
      active: boolean
    }> = []
    for (const vn of volumeNodes) {
      for (const link of vn.links) {
        volEdges.push({
          id: `vol-${vn.name}-${link.x}`,
          x1: link.x,
          y1: link.y + 36,
          x2: vn.x,
          y2: vn.y - 24,
          active: link.active,
        })
      }
    }

    const publishedPorts = containers
      .filter((c) => c.state === 'running')
      .flatMap((c) => c.ports.filter((p) => p.hostPort > 0).map((p) => p.hostPort))
    const uniquePorts = Array.from(new Set(publishedPorts)).sort((a, b) => a - b)

    // Compute exact bounding box of all rendered nodes
    let minX = hostPos.x - 135
    let maxX = hostPos.x + 135
    let minY = hostPos.y - 42
    let maxY = hostPos.y + 42

    for (const nn of netNodes) {
      minX = Math.min(minX, nn.x - 110)
      maxX = Math.max(maxX, nn.x + 110)
      minY = Math.min(minY, nn.y - 44)
      maxY = Math.max(maxY, nn.y + 44)
    }
    for (const cn of containerNodes) {
      minX = Math.min(minX, cn.x - 98)
      maxX = Math.max(maxX, cn.x + 98)
      minY = Math.min(minY, cn.y - 44)
      maxY = Math.max(maxY, cn.y + 44)
    }
    for (const vn of volumeNodes) {
      minX = Math.min(minX, vn.x - 84)
      maxX = Math.max(maxX, vn.x + 84)
      minY = Math.min(minY, vn.y - 30)
      maxY = Math.max(maxY, vn.y + 32)
    }

    return {
      hostPos,
      netNodes,
      netNodeById,
      containerNodes,
      cNodeById,
      volumeNodes,
      edges,
      volEdges,
      uniquePorts,
      bounds: { minX, maxX, minY, maxY },
    }
  }, [networks, containers, volumes, containerById, showVolumes, showEmptyNets, showStopped])

  // Real bounding-box Fit-to-View
  const fitToView = useCallback(() => {
    const { minX, maxX, minY, maxY } = layout.bounds
    const bw = Math.max(200, maxX - minX)
    const bh = Math.max(200, maxY - minY)
    const padTop = 76
    const padBottom = 78
    const padSide = 68
    const availW = Math.max(120, stageSize.width - padSide * 2)
    const availH = Math.max(120, stageSize.height - padTop - padBottom)
    const nextScale = clamp(Math.min(availW / bw, availH / bh), MIN_ZOOM, 1.25)
    const midX = (minX + maxX) / 2
    const midY = (minY + maxY) / 2
    setCamera({
      scale: Number(nextScale.toFixed(3)),
      x: stageSize.width / 2 - midX * nextScale,
      y: padTop + availH / 2 - midY * nextScale,
    })
  }, [layout.bounds, stageSize])

  // Auto-fit once on mount / stage size ready, and when topology count changes
  useEffect(() => {
    if (stageSize.width <= 0 || stageSize.height <= 0) return
    if (!hasAutoFittedRef.current) {
      hasAutoFittedRef.current = true
      fitToView()
    }
  }, [stageSize, fitToView])

  useEffect(() => {
    if (hasAutoFittedRef.current) {
      fitToView()
    }
    // Re-fit only when user toggles structural filters or node counts change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showVolumes, showEmptyNets, showStopped, layout.netNodes.length, layout.containerNodes.length])

  // CRITICAL FIX: Native non-passive wheel listener so e.preventDefault() stops page scrolling
  // and zooms smoothly centered exactly on the mouse cursor!
  useEffect(() => {
    const el = stageRef.current
    if (!el) return

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const rect = el.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top

      // Normalize deltaMode (line/page vs pixel)
      const deltaY =
        e.deltaMode === 1 ? e.deltaY * 18 : e.deltaMode === 2 ? e.deltaY * 220 : e.deltaY
      const zoomFactor = Math.exp(-deltaY * 0.0014)

      setCamera((prev) => {
        const nextScale = clamp(prev.scale * zoomFactor, MIN_ZOOM, MAX_ZOOM)
        const wx = (mx - prev.x) / prev.scale
        const wy = (my - prev.y) / prev.scale
        return {
          scale: nextScale,
          x: mx - wx * nextScale,
          y: my - wy * nextScale,
        }
      })
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Zoom around the exact center of the viewport for toolbar buttons
  const zoomBy = (factor: number) => {
    const cx = stageSize.width / 2
    const cy = stageSize.height / 2
    setCamera((prev) => {
      const nextScale = clamp(prev.scale * factor, MIN_ZOOM, MAX_ZOOM)
      const wx = (cx - prev.x) / prev.scale
      const wy = (cy - prev.y) / prev.scale
      return {
        scale: nextScale,
        x: cx - wx * nextScale,
        y: cy - wy * nextScale,
      }
    })
  }

  // Exact 1:1 screen-pixel pan handlers
  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement).closest('.topo-controls, .topo-zoom-bar, .topo-legend')) return
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: camera.x,
      origY: camera.y,
      moved: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    const dx = e.clientX - dragRef.current.startX
    const dy = e.clientY - dragRef.current.startY
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true
    }
    setCamera((prev) => ({
      ...prev,
      x: dragRef.current!.origX + dx,
      y: dragRef.current!.origY + dy,
    }))
  }

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    // Slight delay so click handler can inspect `moved`
    window.setTimeout(() => {
      dragRef.current = null
    }, 0)
  }

  const selectNode = (next: Selection) => {
    if (dragRef.current?.moved) return
    setSelected(next)
  }

  const query = searchQuery.trim().toLowerCase()
  const isHighlighted = (id: string, name: string, relatedIds?: string[]) => {
    if (query) return name.toLowerCase().includes(query)
    if (!selected) return true
    if (selected.kind === 'host') return id === 'host' || relatedIds?.includes('host')
    if (selected.kind === 'network') {
      if (id === selected.id) return true
      if (relatedIds?.includes(selected.id)) return true
      const nn = layout.netNodeById.get(selected.id)
      return Boolean(nn?.net.containers.some((c) => c.id === id || c.shortId === id.slice(0, 12)))
    }
    if (selected.kind === 'container') {
      if (id === selected.id) return true
      if (relatedIds?.includes(selected.id)) return true
      const cn = layout.cNodeById.get(selected.id)
      return Boolean(cn?.attachedNets.some((n) => n.net.id === id))
    }
    return true
  }

  const selectedNetwork =
    selected?.kind === 'network' ? networks.find((n) => n.id === selected.id) ?? null : null
  const selectedContainer =
    selected?.kind === 'container' ? containerById.get(selected.id) ?? null : null

  return (
    <div className="panel">
      <div className="topo-layout">
        <div
          ref={stageRef}
          className="topo-stage"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={(e) => {
            if (!(e.target as HTMLElement).closest('.topo-node, .topo-controls, .topo-zoom-bar')) {
              setSelected(null)
              fitToView()
            }
          }}
        >
          {/* Floating filters */}
          <div className="topo-controls">
            <button
              className={`btn btn-sm ${showVolumes ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setShowVolumes((v) => !v)}
            >
              Volumes
            </button>
            <button
              className={`btn btn-sm ${showStopped ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setShowStopped((v) => !v)}
            >
              Stopped
            </button>
            <button
              className={`btn btn-sm ${showEmptyNets ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setShowEmptyNets((v) => !v)}
            >
              Empty Networks
            </button>
            {selected && (
              <button className="btn btn-sm btn-secondary" onClick={() => setSelected(null)}>
                Clear Focus
              </button>
            )}
          </div>

          <svg
            className="topo-svg"
            viewBox={`0 0 ${stageSize.width} ${stageSize.height}`}
            width={stageSize.width}
            height={stageSize.height}
          >
            <defs>
              <filter id="glow-running" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <g transform={`translate(${camera.x}, ${camera.y}) scale(${camera.scale})`}>
              {/* Subtle layer guides */}
              <g fontSize="10" fontWeight="700" letterSpacing="1.3" fill="var(--text-3)" opacity="0.65">
                <text x={layout.bounds.minX} y={layout.hostPos.y + 4}>HOST</text>
                <text x={layout.bounds.minX} y={169}>NETWORKS</text>
                <text x={layout.bounds.minX} y={344}>CONTAINERS</text>
                {showVolumes && layout.volumeNodes.length > 0 && (
                  <text x={layout.bounds.minX} y={layout.volumeNodes[0].y + 4}>VOLUMES</text>
                )}
              </g>

              {/* Edges: Host -> Networks & Networks -> Containers */}
              {layout.edges.map((edge) => {
                const midY = (edge.y1 + edge.y2) / 2
                const d = `M ${edge.x1} ${edge.y1} C ${edge.x1} ${midY}, ${edge.x2} ${midY}, ${edge.x2} ${edge.y2}`
                const labelX = (edge.x1 + edge.x2) / 2
                const labelY = midY
                const pillW = edge.label ? Math.max(52, edge.label.length * 6.8 + 16) : 0
                const dimmed = Boolean(
                  selected &&
                    !edge.relatedIds.some((rid) =>
                      selected.kind === 'host' ? rid === 'host' : rid === selected.id
                    )
                )

                return (
                  <g key={edge.id} opacity={dimmed ? 0.14 : 1} style={{ transition: 'opacity 0.2s ease' }}>
                    <path
                      d={d}
                      fill="none"
                      stroke={edge.color}
                      strokeOpacity={edge.active ? 0.36 : 0.2}
                      strokeWidth={edge.active ? 2.4 : 1.5}
                      strokeDasharray={edge.dashed ? '4 4' : undefined}
                    />
                    {edge.active && (
                      <path
                        d={d}
                        fill="none"
                        stroke={edge.color}
                        strokeWidth={2}
                        strokeOpacity={0.92}
                        className="topo-edge-animated"
                      />
                    )}
                    {edge.label && (
                      <g transform={`translate(${labelX}, ${labelY})`}>
                        <rect
                          x={-pillW / 2}
                          y={-9.5}
                          width={pillW}
                          height={19}
                          rx={6}
                          fill="var(--surface-1)"
                          stroke="var(--border-strong)"
                          strokeWidth="1"
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize="10"
                          fontFamily="var(--font-mono)"
                          fontWeight="500"
                          fill="var(--text-2)"
                        >
                          {edge.label}
                        </text>
                      </g>
                    )}
                  </g>
                )
              })}

              {/* Volume Edges */}
              {layout.volEdges.map((ve) => {
                const midY = (ve.y1 + ve.y2) / 2
                const d = `M ${ve.x1} ${ve.y1} C ${ve.x1} ${midY}, ${ve.x2} ${midY}, ${ve.x2} ${ve.y2}`
                return (
                  <path
                    key={ve.id}
                    d={d}
                    fill="none"
                    stroke="#f59e0b"
                    strokeOpacity={ve.active ? 0.5 : 0.2}
                    strokeWidth={1.6}
                    strokeDasharray="3 4"
                  />
                )
              })}

              {/* Host Gateway Node */}
              <g
                className="topo-node"
                transform={`translate(${layout.hostPos.x}, ${layout.hostPos.y})`}
                onClick={() => selectNode({ kind: 'host' })}
              >
                <rect
                  className="topo-node-ring"
                  x={-124}
                  y={-32}
                  width={248}
                  height={64}
                  rx={15}
                  fill="var(--surface-1)"
                  stroke={selected?.kind === 'host' ? 'var(--accent-bright)' : 'var(--border-strong)'}
                  strokeWidth={selected?.kind === 'host' ? 2.6 : 1.5}
                />
                <circle cx={-94} cy={0} r={16} fill="var(--accent-soft)" stroke="var(--accent-border)" strokeWidth="1.2" />
                <text x={-94} y={1} textAnchor="middle" dominantBaseline="central" fontSize="13" fill="var(--accent-bright)">
                  ⌘
                </text>
                <text x={-68} y={-7} fontSize="13" fontWeight="700" fontFamily="var(--font-display)" fill="var(--text-1)">
                  {truncate(hostname || 'Local Host', 20)}
                </text>
                <text x={-68} y={12} fontSize="10.5" fontFamily="var(--font-mono)" fill="var(--text-3)">
                  {layout.uniquePorts.length > 0
                    ? `Ports: ${layout.uniquePorts.slice(0, 4).join(', ')}${layout.uniquePorts.length > 4 ? '…' : ''}`
                    : 'No published ports'}
                </text>
              </g>

              {/* Network Hub Nodes */}
              {layout.netNodes.map((nn) => {
                const isSel = selected?.kind === 'network' && selected.id === nn.net.id
                const dim = !isHighlighted(nn.net.id, nn.net.name)
                return (
                  <g
                    key={nn.net.id}
                    className="topo-node"
                    transform={`translate(${nn.x}, ${nn.y})`}
                    opacity={dim ? 0.22 : 1}
                    onClick={() => selectNode({ kind: 'network', id: nn.net.id })}
                  >
                    <rect
                      className="topo-node-ring"
                      x={-100}
                      y={-36}
                      width={200}
                      height={72}
                      rx={14}
                      fill="var(--surface-1)"
                      stroke={nn.color}
                      strokeOpacity={isSel ? 1 : 0.65}
                      strokeWidth={isSel ? 2.8 : 1.7}
                    />
                    <rect x={-100} y={-36} width={200} height={7} rx={3.5} fill={nn.color} opacity={0.9} />
                    <text
                      x={0}
                      y={-9}
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="700"
                      fontFamily="var(--font-display)"
                      fill="var(--text-1)"
                    >
                      {truncate(nn.net.name, 20)}
                    </text>
                    <text x={0} y={10} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" fill="var(--text-2)">
                      {nn.net.subnet || `${nn.net.driver} network`}
                    </text>
                    <text x={0} y={26} textAnchor="middle" fontSize="9.5" fill="var(--text-3)">
                      {nn.net.containers.length} attached{nn.net.internal ? ' · internal' : ''}
                    </text>
                  </g>
                )
              })}

              {/* Container Nodes */}
              {layout.containerNodes.map((cn) => {
                const isSel = selected?.kind === 'container' && selected.id === cn.id
                const dim = !isHighlighted(cn.id, cn.name)
                const tone = getStateTone(cn.state)
                const statusColor =
                  tone === 'running'
                    ? '#4f8dff'
                    : tone === 'paused'
                      ? '#f59e0b'
                      : '#f43f5e'
                const cpu = cn.container?.stats.cpuPercent ?? 0
                const mem = cn.container?.stats.memUsageBytes ?? 0

                return (
                  <g
                    key={cn.id}
                    className="topo-node"
                    transform={`translate(${cn.x}, ${cn.y})`}
                    opacity={dim ? 0.22 : 1}
                    onClick={() => selectNode({ kind: 'container', id: cn.id })}
                    onDoubleClick={() => {
                      if (!dragRef.current?.moved && cn.container) onInspectContainer(cn.container)
                    }}
                  >
                    <rect
                      className="topo-node-ring"
                      x={-88}
                      y={-36}
                      width={176}
                      height={72}
                      rx={13}
                      fill="var(--surface-1)"
                      stroke={isSel ? 'var(--accent-bright)' : statusColor}
                      strokeOpacity={isSel ? 1 : 0.6}
                      strokeWidth={isSel ? 2.8 : 1.6}
                    />
                    <circle
                      cx={-68}
                      cy={-11}
                      r={5}
                      fill={statusColor}
                      filter={tone === 'running' ? 'url(#glow-running)' : undefined}
                    />
                    <text
                      x={-55}
                      y={-7}
                      fontSize="12"
                      fontWeight="700"
                      fontFamily="var(--font-display)"
                      fill="var(--text-1)"
                    >
                      {truncate(cn.name, 16)}
                    </text>
                    <text x={-73} y={11} fontSize="9.8" fontFamily="var(--font-mono)" fill="var(--text-3)">
                      {truncate(cn.container?.image ?? 'container', 21)}
                    </text>
                    <text x={-73} y={26} fontSize="10" fontFamily="var(--font-mono)" fontWeight="500" fill="var(--text-2)">
                      CPU {formatPercent(cpu)} · {formatBytes(mem, 0)}
                    </text>
                  </g>
                )
              })}

              {/* Volume Nodes */}
              {layout.volumeNodes.map((vn) => (
                <g key={vn.name} transform={`translate(${vn.x}, ${vn.y})`}>
                  <rect
                    x={-72}
                    y={-24}
                    width={144}
                    height={48}
                    rx={11}
                    fill="var(--surface-2)"
                    stroke="#f59e0b"
                    strokeOpacity="0.58"
                    strokeWidth="1.4"
                  />
                  <text
                    x={0}
                    y={-4}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="650"
                    fontFamily="var(--font-display)"
                    fill="var(--amber)"
                  >
                    {truncate(vn.name, 17)}
                  </text>
                  <text x={0} y={13} textAnchor="middle" fontSize="9.5" fontFamily="var(--font-mono)" fill="var(--text-3)">
                    {vn.volume ? formatBytes(vn.volume.sizeBytes, 0) : 'volume'}
                  </text>
                </g>
              ))}
            </g>
          </svg>

          {/* Zoom controls */}
          <div className="topo-zoom-bar">
            <button
              className="icon-btn icon-btn-sm"
              title="Zoom out"
              onClick={() => zoomBy(0.84)}
            >
              <ZoomOutIcon size={14} />
            </button>
            <button
              className="btn btn-ghost btn-sm mono"
              style={{ minWidth: 50, padding: '4px 6px', fontSize: 11.5 }}
              title="Click to reset zoom & fit all nodes"
              onClick={fitToView}
            >
              {Math.round(camera.scale * 100)}%
            </button>
            <button
              className="icon-btn icon-btn-sm"
              title="Zoom in"
              onClick={() => zoomBy(1.19)}
            >
              <ZoomInIcon size={14} />
            </button>
            <button className="icon-btn icon-btn-sm" title="Fit diagram to view" onClick={fitToView}>
              <FitScreenIcon size={14} />
            </button>
          </div>

          <div className="topo-legend">
            <span><i className="status-dot running" /> Running</span>
            <span><i className="status-dot paused" /> Paused</span>
            <span><i className="status-dot offline" /> Stopped</span>
            <span>Scroll to zoom at cursor · Drag to pan</span>
          </div>
        </div>

        {/* Side Inspector Panel */}
        <div className="topo-inspector">
          {!selected && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontFamily: 'var(--font-display)', fontSize: 14.5 }}>
                <GlobeIcon size={17} style={{ color: 'var(--accent-bright)' }} />
                Topology Inspector
              </div>
              <p className="muted-text" style={{ fontSize: 12.5, margin: 0, lineHeight: 1.6 }}>
                Click any <strong>Host Gateway</strong>, <strong>Network</strong>, or <strong>Container</strong> node to inspect IPv4 addresses, MACs, subnets, exposed ports, and manage live connections.
              </p>
              <div className="inspector-kv" style={{ marginTop: 6 }}>
                <div className="kv-row">
                  <span className="kv-key">Visible Networks</span>
                  <span className="kv-val">{layout.netNodes.length}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Mapped Containers</span>
                  <span className="kv-val">{layout.containerNodes.length}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Active Links</span>
                  <span className="kv-val">{layout.edges.filter((e) => e.active).length}</span>
                </div>
                <div className="kv-row" style={{ borderBottom: 'none' }}>
                  <span className="kv-key">Exposed Host Ports</span>
                  <span className="kv-val">{layout.uniquePorts.length}</span>
                </div>
              </div>
              <div className="muted-text" style={{ fontSize: 11.5, lineHeight: 1.5 }}>
                Tip: Double-click any container to open its Compute & Logs drawer. Double-click empty canvas to re-fit view.
              </div>
            </div>
          )}

          {selected?.kind === 'host' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 15, fontFamily: 'var(--font-display)' }}>Host Gateway</div>
              <div className="inspector-kv">
                <div className="kv-row">
                  <span className="kv-key">Hostname</span>
                  <span className="kv-val">{hostname}</span>
                </div>
                <div className="kv-row" style={{ borderBottom: 'none' }}>
                  <span className="kv-key">Published Ports</span>
                  <span className="kv-val">{layout.uniquePorts.length}</span>
                </div>
              </div>
              <div className="chip-wrap">
                {layout.uniquePorts.map((p) => (
                  <a
                    key={p}
                    href={`http://localhost:${p}`}
                    target="_blank"
                    rel="noreferrer"
                    className="chip chip-link"
                  >
                    localhost:{p}
                  </a>
                ))}
              </div>
            </div>
          )}

          {selectedNetwork && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 15, fontFamily: 'var(--font-display)' }}>
                  {selectedNetwork.name}
                </div>
                <span className="chip chip-violet">{selectedNetwork.driver}</span>
              </div>
              <div className="inspector-kv">
                <div className="kv-row">
                  <span className="kv-key">Network ID</span>
                  <span className="kv-val">{selectedNetwork.shortId}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Subnet</span>
                  <span className="kv-val">{selectedNetwork.subnet || '—'}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Gateway</span>
                  <span className="kv-val">{selectedNetwork.gateway || '—'}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Internal Only</span>
                  <span className="kv-val">{selectedNetwork.internal ? 'Yes' : 'No'}</span>
                </div>
                <div className="kv-row" style={{ borderBottom: 'none' }}>
                  <span className="kv-key">Attachable</span>
                  <span className="kv-val">{selectedNetwork.attachable ? 'Yes' : 'No'}</span>
                </div>
              </div>

              <button className="btn btn-primary btn-sm" onClick={() => onOpenConnect(selectedNetwork)}>
                <LinkIcon size={14} /> Connect Container
              </button>

              <div style={{ fontSize: 12, fontWeight: 650, marginTop: 4 }}>
                Connected Containers ({selectedNetwork.containers.length})
              </div>
              {selectedNetwork.containers.length === 0 ? (
                <div className="muted-text" style={{ fontSize: 12 }}>No containers attached.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {selectedNetwork.containers.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        padding: 10,
                        borderRadius: 10,
                        background: 'var(--surface-2)',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontWeight: 650, fontSize: 12.5 }}>{c.name}</span>
                        <button
                          className="icon-btn icon-btn-sm danger"
                          title="Disconnect from network"
                          onClick={() => onDisconnect(selectedNetwork.id, c.id, c.name)}
                        >
                          <UnlinkIcon size={13} />
                        </button>
                      </div>
                      <span className="mono muted-text" style={{ fontSize: 11 }}>
                        IP: {stripCidr(c.ipv4Address) || '—'} · MAC: {c.macAddress || '—'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {selectedContainer && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 15, fontFamily: 'var(--font-display)' }}>
                  {selectedContainer.name}
                </div>
                <span className={`state-badge ${getStateTone(selectedContainer.state)}`}>
                  {selectedContainer.state}
                </span>
              </div>
              <div className="inspector-kv">
                <div className="kv-row">
                  <span className="kv-key">Image</span>
                  <span className="kv-val">{truncate(selectedContainer.image, 24)}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">CPU Load</span>
                  <span className="kv-val">{formatPercent(selectedContainer.stats.cpuPercent)}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Memory</span>
                  <span className="kv-val">{formatBytes(selectedContainer.stats.memUsageBytes)}</span>
                </div>
                <div className="kv-row" style={{ borderBottom: 'none' }}>
                  <span className="kv-key">Networks</span>
                  <span className="kv-val">{Object.keys(selectedContainer.networks).join(', ')}</span>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className="btn btn-primary btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => onInspectContainer(selectedContainer)}
                >
                  Open Compute Details
                </button>
                {selectedContainer.state === 'running' ? (
                  <button
                    className="icon-btn danger"
                    title="Stop container"
                    onClick={() => onContainerAction(selectedContainer.id, 'stop')}
                  >
                    <StopIcon size={14} />
                  </button>
                ) : (
                  <button
                    className="icon-btn active-action"
                    title="Start container"
                    onClick={() => onContainerAction(selectedContainer.id, 'start')}
                  >
                    <PlayIcon size={14} />
                  </button>
                )}
              </div>

              <div style={{ fontSize: 12, fontWeight: 650 }}>Network Interfaces</div>
              {Object.entries(selectedContainer.networks).map(([netName, net]) => (
                <div
                  key={netName}
                  style={{
                    padding: 10,
                    borderRadius: 10,
                    background: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                    fontSize: 11.5,
                  }}
                >
                  <div style={{ fontWeight: 650, color: 'var(--accent-bright)', marginBottom: 3 }}>
                    {netName}
                  </div>
                  <div className="mono muted-text">IP: {net.ipAddress || '—'}</div>
                  <div className="mono muted-text">GW: {net.gateway || '—'}</div>
                  <div className="mono muted-text">MAC: {net.macAddress || '—'}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
