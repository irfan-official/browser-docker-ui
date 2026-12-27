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
  ContainerIcon,
  FitScreenIcon,
  GridIcon,
  LayersIcon,
  LinkIcon,
  NetworkIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SparkleIcon,
  StopIcon,
  TrashIcon,
  UnlinkIcon,
  VolumeIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './Icons'

type Selection =
  | { kind: 'host' }
  | { kind: 'network'; id: string }
  | { kind: 'container'; id: string }
  | null

interface Point {
  x: number
  y: number
}

interface Camera {
  x: number
  y: number
  scale: number
}

interface ConnectDrag {
  sourceKind: 'network' | 'container'
  sourceId: string
  sourceName: string
  color: string
  startWorld: Point
  currentWorld: Point
}

const STORAGE_KEY = 'dockdesk-net-positions-v1'
const MIN_ZOOM = 0.25
const MAX_ZOOM = 2.6

const HOST_W = 250
const HOST_H = 68
const NET_W = 236
const NET_H = 98
const CONT_W = 204
const CONT_H = 86
const VOL_W = 152
const VOL_H = 48

// Signature non-green, non-teal palette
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

function loadSavedPositions(): Record<string, Point> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Record<string, Point>) : {}
  } catch {
    return {}
  }
}

export function NetworkDiagram({
  networks,
  containers,
  volumes,
  hostname,
  searchQuery,
  onInspectContainer,
  onContainerAction,
  onBatchNetworkAction,
  onOpenCreate,
  onQuickCreateNetwork,
  onOpenRunContainer,
  onOpenCreateVolume,
  onOpenConnect,
  onQuickConnect,
  onDisconnect,
  onDeleteNetwork,
}: {
  networks: NetworkItem[]
  containers: ContainerItem[]
  volumes: VolumeItem[]
  hostname: string
  searchQuery: string
  onInspectContainer: (container: ContainerItem) => void
  onContainerAction: (id: string, action: 'start' | 'stop' | 'restart') => void
  onBatchNetworkAction: (network: NetworkItem, action: 'start' | 'stop') => void
  onOpenCreate: () => void
  onQuickCreateNetwork: () => void
  onOpenRunContainer: () => void
  onOpenCreateVolume: () => void
  onOpenConnect: (network: NetworkItem) => void
  onQuickConnect: (networkId: string, containerId: string, ip?: string, alias?: string) => Promise<void>
  onDisconnect: (networkId: string, containerId: string, containerName: string) => void
  onDeleteNetwork: (network: NetworkItem) => void
}) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, scale: 1 })
  const hasFittedRef = useRef(false)

  // Node position overrides (persisted so user's custom n8n layout survives reloads!)
  const [positions, setPositions] = useState<Record<string, Point>>(loadSavedPositions)
  const [pinnedContainerIds, setPinnedContainerIds] = useState<string[]>([])

  // UI toggles
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [creatorOpen, setCreatorOpen] = useState(false)
  const [connectMode, setConnectMode] = useState(false)
  const [connectSource, setConnectSource] = useState<{
    kind: 'network' | 'container'
    id: string
    name: string
  } | null>(null)
  const [paletteQuery, setPaletteQuery] = useState('')
  const [showVolumes, setShowVolumes] = useState(true)
  const [showEmptyNets, setShowEmptyNets] = useState(false)
  const [showStopped, setShowStopped] = useState(true)
  const [selected, setSelected] = useState<Selection>(null)
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConnectMode(false)
        setConnectSource(null)
        setCreatorOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Inspector inline connect form
  const [inlineContainerId, setInlineContainerId] = useState('')
  const [inlineIp, setInlineIp] = useState('')
  const [inlineAlias, setInlineAlias] = useState('')
  const [inlineBusy, setInlineBusy] = useState(false)

  // Pointer interaction refs
  const panDragRef = useRef<{
    startX: number
    startY: number
    origX: number
    origY: number
    moved: boolean
  } | null>(null)

  const nodeDragRef = useRef<{
    nodeKey: string
    startX: number
    startY: number
    origPos: Point
    moved: boolean
  } | null>(null)
  const lastDragMovedRef = useRef(false)

  const [connectDrag, setConnectDrag] = useState<ConnectDrag | null>(null)
  const connectDragRef = useRef<ConnectDrag | null>(null)
  useEffect(() => {
    connectDragRef.current = connectDrag
  }, [connectDrag])

  const cameraRef = useRef(camera)
  useEffect(() => {
    cameraRef.current = camera
  }, [camera])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(positions))
    } catch {
      // ignore quota errors
    }
  }, [positions])

  const containerById = useMemo(() => {
    const map = new Map<string, ContainerItem>()
    for (const c of containers) {
      map.set(c.id, c)
      map.set(c.shortId, c)
      map.set(c.name, c)
    }
    return map
  }, [containers])

  // Observe real DOM size of stage (fixes the screenshot clipping bug!)
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 40 && rect.height > 40) {
        setStageSize({ width: Math.round(rect.width), height: Math.round(rect.height) })
      }
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Compute smart multi-row default layout + apply user-dragged overrides
  const layout = useMemo(() => {
    const visibleNets = networks.filter(
      (n) => showEmptyNets || n.containers.length > 0 || !n.isDefault
    )

    const netColorMap = new Map<string, string>()
    visibleNets.forEach((n, i) => netColorMap.set(n.id, NET_COLORS[i % NET_COLORS.length]))

    const hostKey = 'host'
    const hostPos = positions[hostKey] ?? { x: 0, y: 0 }

    // Smart multi-row wrapping for networks (max 4 per row so 8-12 nets never stretch 3000px wide!)
    const netCols = visibleNets.length <= 4 ? Math.max(visibleNets.length, 1) : 4
    const netColGap = NET_W + 44
    const netRowGap = NET_H + 58
    const netStartY = 148
    const netRows = Math.ceil(visibleNets.length / netCols)

    const netNodes = visibleNets.map((net, i) => {
      const row = Math.floor(i / netCols)
      const col = i % netCols
      const itemsInRow = row === netRows - 1 ? visibleNets.length - row * netCols : netCols
      const rowWidth = (itemsInRow - 1) * netColGap
      const defaultPos = {
        x: -rowWidth / 2 + col * netColGap,
        y: netStartY + row * netRowGap,
      }
      const key = `net:${net.id}`
      const pos = positions[key] ?? defaultPos
      return {
        key,
        net,
        x: pos.x,
        y: pos.y,
        color: netColorMap.get(net.id) ?? '#5b6cf9',
      }
    })
    const netNodeById = new Map(netNodes.map((nn) => [nn.net.id, nn]))

    // Determine containers shown on canvas: attached to visible nets OR pinned from palette
    const visibleContainerIds = new Set<string>(pinnedContainerIds)
    for (const nn of netNodes) {
      for (const att of nn.net.containers) {
        const full = containerById.get(att.id) ?? containerById.get(att.shortId)
        if (!showStopped && full && full.state !== 'running' && full.state !== 'paused') continue
        visibleContainerIds.add(full ? full.id : att.id)
      }
    }

    const containerNodesRaw = Array.from(visibleContainerIds).map((cid) => {
      const full = containerById.get(cid)
      const attachedNets = netNodes.filter((nn) =>
        nn.net.containers.some((ac) => ac.id === cid || ac.shortId === full?.shortId)
      )
      const avgX =
        attachedNets.length > 0
          ? attachedNets.reduce((s, nn) => s + nn.x, 0) / attachedNets.length
          : 0
      return {
        id: full?.id ?? cid,
        container: full ?? null,
        name: full?.name ?? cid.slice(0, 12),
        state: full?.state ?? 'unknown',
        avgX,
        attachedNets,
      }
    })
    containerNodesRaw.sort((a, b) => a.avgX - b.avgX)

    const cCols = Math.min(Math.max(containerNodesRaw.length, 1), 5)
    const cColGap = CONT_W + 38
    const cRowGap = CONT_H + 54
    const cStartY = netStartY + Math.max(netRows, 1) * netRowGap + 56
    const cRows = Math.ceil(containerNodesRaw.length / cCols)

    const containerNodes = containerNodesRaw.map((cn, idx) => {
      const row = Math.floor(idx / cCols)
      const col = idx % cCols
      const itemsInRow = row === cRows - 1 ? containerNodesRaw.length - row * cCols : cCols
      const rowWidth = (itemsInRow - 1) * cColGap
      const defaultPos = {
        x: -rowWidth / 2 + col * cColGap,
        y: cStartY + row * cRowGap,
      }
      const key = `c:${cn.id}`
      const pos = positions[key] ?? defaultPos
      return {
        ...cn,
        key,
        x: pos.x,
        y: pos.y,
      }
    })
    const cNodeById = new Map(containerNodes.map((cn) => [cn.id, cn]))

    // Optional mounted volumes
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

    const vStartY =
      containerNodes.length > 0 ? cStartY + Math.max(cRows, 1) * cRowGap + 24 : cStartY + 20
    const volRaw = Array.from(volUsage.entries()).map(([volName, links]) => ({
      name: volName,
      volume: volumes.find((v) => v.name === volName) ?? null,
      links,
      avgX: links.reduce((s, l) => s + l.x, 0) / links.length,
    }))
    volRaw.sort((a, b) => a.avgX - b.avgX)
    const vColGap = VOL_W + 30
    const vRowWidth = Math.max(0, volRaw.length - 1) * vColGap
    const volumeNodes = volRaw.map((vn, i) => ({
      ...vn,
      x: -vRowWidth / 2 + i * vColGap,
      y: vStartY,
    }))

    // Host → Network edges (subtle routing cables)
    const hostEdges = netNodes.map((nn) => {
      const anyActive = nn.net.containers.some((c) => {
        const full = containerById.get(c.id) ?? containerById.get(c.shortId)
        return (full?.state ?? c.state) === 'running'
      })
      return {
        id: `host-${nn.net.id}`,
        x1: hostPos.x,
        y1: hostPos.y + HOST_H / 2,
        x2: nn.x,
        y2: nn.y - NET_H / 2,
        color: nn.color,
        active: anyActive && !nn.net.internal,
        dashed: nn.net.internal,
      }
    })

    // Network ↔ Container interactive wires (can be disconnected directly!)
    const edges: Array<{
      id: string
      netId: string
      netName: string
      containerId: string
      containerName: string
      x1: number
      y1: number
      x2: number
      y2: number
      color: string
      label: string
      active: boolean
    }> = []

    for (const nn of netNodes) {
      for (const att of nn.net.containers) {
        const full = containerById.get(att.id) ?? containerById.get(att.shortId)
        const cid = full ? full.id : att.id
        const cn = cNodeById.get(cid)
        if (!cn) continue
        edges.push({
          id: `${nn.net.id}__${cid}`,
          netId: nn.net.id,
          netName: nn.net.name,
          containerId: cid,
          containerName: cn.name,
          x1: nn.x,
          y1: nn.y + NET_H / 2,
          x2: cn.x,
          y2: cn.y - CONT_H / 2,
          color: nn.color,
          label: stripCidr(att.ipv4Address) || 'dhcp',
          active: cn.state === 'running',
        })
      }
    }

    const volEdges: Array<{ id: string; x1: number; y1: number; x2: number; y2: number; active: boolean }> = []
    for (const vn of volumeNodes) {
      for (const link of vn.links) {
        volEdges.push({
          id: `vol-${vn.name}-${link.x}-${link.y}`,
          x1: link.x,
          y1: link.y + CONT_H / 2,
          x2: vn.x,
          y2: vn.y - VOL_H / 2,
          active: link.active,
        })
      }
    }

    const publishedPorts = Array.from(
      new Set(
        containers
          .filter((c) => c.state === 'running')
          .flatMap((c) => c.ports.filter((p) => p.hostPort > 0).map((p) => p.hostPort))
      )
    ).sort((a, b) => a - b)

    // Bounding box of ALL visible nodes
    let minX = hostPos.x - HOST_W / 2
    let maxX = hostPos.x + HOST_W / 2
    let minY = hostPos.y - HOST_H / 2 - 28
    let maxY = hostPos.y + HOST_H / 2

    for (const nn of netNodes) {
      minX = Math.min(minX, nn.x - NET_W / 2 - 12)
      maxX = Math.max(maxX, nn.x + NET_W / 2 + 12)
      minY = Math.min(minY, nn.y - NET_H / 2 - 34)
      maxY = Math.max(maxY, nn.y + NET_H / 2 + 16)
    }
    for (const cn of containerNodes) {
      minX = Math.min(minX, cn.x - CONT_W / 2 - 12)
      maxX = Math.max(maxX, cn.x + CONT_W / 2 + 12)
      minY = Math.min(minY, cn.y - CONT_H / 2 - 28)
      maxY = Math.max(maxY, cn.y + CONT_H / 2 + 16)
    }
    for (const vn of volumeNodes) {
      minX = Math.min(minX, vn.x - VOL_W / 2 - 10)
      maxX = Math.max(maxX, vn.x + VOL_W / 2 + 10)
      minY = Math.min(minY, vn.y - VOL_H / 2 - 10)
      maxY = Math.max(maxY, vn.y + VOL_H / 2 + 16)
    }

    return {
      hostPos,
      netNodes,
      netNodeById,
      containerNodes,
      cNodeById,
      volumeNodes,
      hostEdges,
      edges,
      volEdges,
      publishedPorts,
      bounds: { minX, maxX, minY, maxY },
    }
  }, [
    networks,
    containers,
    volumes,
    containerById,
    positions,
    pinnedContainerIds,
    showVolumes,
    showEmptyNets,
    showStopped,
  ])

  const fitToView = useCallback(() => {
    if (stageSize.width <= 40 || stageSize.height <= 40) return
    const { minX, maxX, minY, maxY } = layout.bounds
    const bw = Math.max(240, maxX - minX)
    const bh = Math.max(200, maxY - minY)
    const padTop = 78
    const padBottom = 74
    const padSide = 56
    const availW = Math.max(120, stageSize.width - padSide * 2)
    const availH = Math.max(120, stageSize.height - padTop - padBottom)
    const nextScale = clamp(Math.min(availW / bw, availH / bh), MIN_ZOOM, 1.15)
    const midX = (minX + maxX) / 2
    const midY = (minY + maxY) / 2
    setCamera({
      scale: Number(nextScale.toFixed(3)),
      x: stageSize.width / 2 - midX * nextScale,
      y: padTop + availH / 2 - midY * nextScale,
    })
  }, [layout.bounds, stageSize])

  // Auto-fit once after REAL stage dimensions are measured (fixes screenshot off-center bug!)
  useEffect(() => {
    if (stageSize.width <= 40 || stageSize.height <= 40) return
    if (!hasFittedRef.current) {
      hasFittedRef.current = true
      fitToView()
    }
  }, [stageSize, fitToView])

  // Re-fit when structural filter toggles change
  useEffect(() => {
    if (hasFittedRef.current && stageSize.width > 40) {
      fitToView()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showEmptyNets, showStopped, showVolumes, paletteOpen])

  // Native non-passive wheel listener for smooth cursor-centered zoom
  useEffect(() => {
    const el = stageRef.current
    if (!el) return

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const rect = el.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const deltaY =
        e.deltaMode === 1 ? e.deltaY * 18 : e.deltaMode === 2 ? e.deltaY * 220 : e.deltaY
      const factor = Math.exp(-deltaY * 0.0014)

      setCamera((prev) => {
        const safePrevScale = Number.isFinite(prev.scale) && prev.scale > 0 ? prev.scale : 1
        const nextScale = clamp(safePrevScale * factor, MIN_ZOOM, MAX_ZOOM)
        const wx = (mx - prev.x) / safePrevScale
        const wy = (my - prev.y) / safePrevScale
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

  const clientToWorld = useCallback((clientX: number, clientY: number): Point => {
    const el = stageRef.current
    if (!el) return { x: 0, y: 0 }
    const rect = el.getBoundingClientRect()
    const cam = cameraRef.current
    return {
      x: (clientX - rect.left - cam.x) / cam.scale,
      y: (clientY - rect.top - cam.y) / cam.scale,
    }
  }, [])

  const zoomBy = (factor: number) => {
    const cx = stageSize.width / 2
    const cy = stageSize.height / 2
    setCamera((prev) => {
      const nextScale = clamp(prev.scale * factor, MIN_ZOOM, MAX_ZOOM)
      const wx = (cx - prev.x) / prev.scale
      const wy = (cy - prev.y) / prev.scale
      return { scale: nextScale, x: cx - wx * nextScale, y: cy - wy * nextScale }
    })
  }

  const autoArrange = () => {
    setPositions({})
    window.setTimeout(() => fitToView(), 30)
  }

  // Stage pointer handlers (pan canvas + wire-drag preview + node dragging!)
  const handleStagePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    if (
      (e.target as HTMLElement).closest(
        '.topo-floating-top, .topo-zoom-bar, .topo-minimap, .topo-node, .topo-edge-del, .topo-socket'
      )
    ) {
      return
    }
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: camera.x,
      origY: camera.y,
      moved: false,
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // ignore pointer capture error on synthetic/cancelled pointers
    }
  }

  const handleStagePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    // 1. Live wire dragging (n8n connect!)
    if (connectDragRef.current) {
      const pt = clientToWorld(e.clientX, e.clientY)
      setConnectDrag((prev) => (prev ? { ...prev, currentWorld: pt } : null))
      return
    }

    // 2. Dragging an individual node card
    const nodeDrag = nodeDragRef.current
    if (nodeDrag) {
      const scale = cameraRef.current.scale > 0 ? cameraRef.current.scale : 1
      const dx = (e.clientX - nodeDrag.startX) / scale
      const dy = (e.clientY - nodeDrag.startY) / scale
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) nodeDrag.moved = true
      const nextX = Math.round(nodeDrag.origPos.x + dx)
      const nextY = Math.round(nodeDrag.origPos.y + dy)
      const { nodeKey } = nodeDrag
      setPositions((prev) => ({
        ...prev,
        [nodeKey]: { x: nextX, y: nextY },
      }))
      return
    }

    // 3. Panning the canvas — capture values BEFORE calling setCamera updater!
    const panDrag = panDragRef.current
    if (panDrag) {
      const dx = e.clientX - panDrag.startX
      const dy = e.clientY - panDrag.startY
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) panDrag.moved = true
      const nextX = panDrag.origX + dx
      const nextY = panDrag.origY + dy
      setCamera((prev) => ({
        ...prev,
        x: nextX,
        y: nextY,
      }))
    }
  }

  const handleStagePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    // Complete wire drop if dragged onto a matching node
    if (connectDragRef.current) {
      const drag = connectDragRef.current
      const dropPt = clientToWorld(e.clientX, e.clientY)
      if (drag.sourceKind === 'network') {
        const hit = layout.containerNodes.find(
          (cn) =>
            Math.abs(dropPt.x - cn.x) <= CONT_W / 2 + 18 &&
            Math.abs(dropPt.y - cn.y) <= CONT_H / 2 + 18
        )
        if (hit) {
          void onQuickConnect(drag.sourceId, hit.name)
        }
      } else {
        const hit = layout.netNodes.find(
          (nn) =>
            Math.abs(dropPt.x - nn.x) <= NET_W / 2 + 18 &&
            Math.abs(dropPt.y - nn.y) <= NET_H / 2 + 18
        )
        if (hit) {
          void onQuickConnect(hit.net.id, drag.sourceName)
        }
      }
      setConnectDrag(null)
    }

    if (panDragRef.current && !panDragRef.current.moved) {
      setSelected(null)
      setSelectedEdgeId(null)
    }

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // ignore pointer release errors
    }

    // Clear immediately — safe now because no updater reads refs asynchronously
    lastDragMovedRef.current = Boolean(nodeDragRef.current?.moved)
    nodeDragRef.current = null
    panDragRef.current = null
  }

  const startNodeDrag = (e: PointerEvent, nodeKey: string, currentPos: Point) => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement).closest('.topo-socket, .topo-node-hover-bar')) return
    e.stopPropagation()
    nodeDragRef.current = {
      nodeKey,
      startX: e.clientX,
      startY: e.clientY,
      origPos: { ...currentPos },
      moved: false,
    }
    try {
      stageRef.current?.setPointerCapture(e.pointerId)
    } catch {
      // ignore pointer capture error
    }
  }

  const startConnectWire = (
    e: PointerEvent,
    sourceKind: 'network' | 'container',
    sourceId: string,
    sourceName: string,
    color: string,
    startWorld: Point
  ) => {
    e.stopPropagation()
    setConnectDrag({
      sourceKind,
      sourceId,
      sourceName,
      color,
      startWorld,
      currentWorld: startWorld,
    })
    try {
      stageRef.current?.setPointerCapture(e.pointerId)
    } catch {
      // ignore pointer capture error
    }
  }

  // Palette container toggle (bring any of the 28 containers onto the canvas!)
  const togglePinContainer = (container: ContainerItem) => {
    setPinnedContainerIds((prev) =>
      prev.includes(container.id) ? prev.filter((id) => id !== container.id) : [...prev, container.id]
    )
    setSelected({ kind: 'container', id: container.id })
  }

  const query = searchQuery.trim().toLowerCase()
  const isNodeFocused = (id: string, name: string) => {
    if (query) return name.toLowerCase().includes(query)
    if (!selected) return true
    if (selected.kind === 'host') return id === 'host' || layout.netNodes.some((n) => n.net.id === id)
    if (selected.kind === 'network') {
      if (id === selected.id) return true
      const nn = layout.netNodeById.get(selected.id)
      return Boolean(nn?.net.containers.some((c) => c.id === id || c.shortId === id.slice(0, 12)))
    }
    if (selected.kind === 'container') {
      if (id === selected.id) return true
      const cn = layout.cNodeById.get(selected.id)
      return Boolean(cn?.attachedNets.some((n) => n.net.id === id))
    }
    return true
  }

  const selectedNetwork =
    selected?.kind === 'network' ? networks.find((n) => n.id === selected.id) ?? null : null
  const selectedContainer =
    selected?.kind === 'container' ? containerById.get(selected.id) ?? null : null

  // Inline attach container inside network inspector
  const attachableContainers = selectedNetwork
    ? containers.filter(
        (c) => !selectedNetwork.containers.some((ac) => ac.shortId === c.shortId || ac.name === c.name)
      )
    : []
  const pickedInlineContainer = inlineContainerId || attachableContainers[0]?.name || ''

  const handleInlineConnect = async () => {
    if (!selectedNetwork || !pickedInlineContainer) return
    setInlineBusy(true)
    try {
      await onQuickConnect(
        selectedNetwork.id,
        pickedInlineContainer,
        inlineIp.trim() || undefined,
        inlineAlias.trim() || undefined
      )
      setInlineIp('')
      setInlineAlias('')
    } finally {
      setInlineBusy(false)
    }
  }

  // Palette list
  const onCanvasIds = new Set(layout.containerNodes.map((cn) => cn.id))
  const paletteList = containers.filter((c) => {
    const pq = paletteQuery.trim().toLowerCase()
    if (!pq) return true
    return c.name.toLowerCase().includes(pq) || c.image.toLowerCase().includes(pq)
  })

  // Minimap coordinate mapping
  const mmW = 152
  const mmH = 98
  const mmBounds = layout.bounds
  const mmSpanW = Math.max(400, mmBounds.maxX - mmBounds.minX + 120)
  const mmSpanH = Math.max(300, mmBounds.maxY - mmBounds.minY + 120)
  const mmScale = Math.min((mmW - 14) / mmSpanW, (mmH - 14) / mmSpanH)
  const mmMidX = (mmBounds.minX + mmBounds.maxX) / 2
  const mmMidY = (mmBounds.minY + mmBounds.maxY) / 2
  const toMm = (wx: number, wy: number) => ({
    x: mmW / 2 + (wx - mmMidX) * mmScale,
    y: mmH / 2 + (wy - mmMidY) * mmScale,
  })
  const vpTopLeft = toMm(
    -camera.x / (camera.scale || 1),
    -camera.y / (camera.scale || 1)
  )
  const vpBotRight = toMm(
    (stageSize.width - camera.x) / (camera.scale || 1),
    (stageSize.height - camera.y) / (camera.scale || 1)
  )

  return (
    <div className="topo-shell">
      {/* Collapsible Left Containers Palette (n8n Node Drawer!) */}
      {paletteOpen && (
        <aside className="topo-palette">
          <div className="topo-palette-head">
            <span className="topo-palette-title">
              <ContainerIcon size={15} style={{ color: 'var(--accent-bright)' }} />
              Containers ({containers.length})
            </span>
            <button
              className="icon-btn icon-btn-sm"
              onClick={() => setPaletteOpen(false)}
              title="Hide palette"
            >
              <XIcon size={13} />
            </button>
          </div>
          <div className="topo-palette-search">
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <SearchIcon
                size={13}
                style={{ position: 'absolute', left: 9, color: 'var(--text-3)', pointerEvents: 'none' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 28, paddingTop: 6, paddingBottom: 6, fontSize: 12 }}
                placeholder="Filter containers…"
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="topo-palette-list">
            {paletteList.length === 0 ? (
              <div className="muted-text" style={{ fontSize: 12, padding: 12, textAlign: 'center' }}>
                No matching containers.
              </div>
            ) : (
              paletteList.map((c) => {
                const isPinned = onCanvasIds.has(c.id)
                const tone = getStateTone(c.state)
                return (
                  <div
                    key={c.id}
                    className={`palette-item ${isPinned ? 'on-canvas' : ''}`}
                    onClick={() => togglePinContainer(c)}
                    title={isPinned ? 'Click to focus on canvas' : 'Click to place node onto canvas'}
                  >
                    <span
                      className={`status-dot ${tone === 'stopped' ? 'offline' : tone}`}
                      style={{ width: 7, height: 7 }}
                    />
                    <div className="palette-item-info">
                      <div className="palette-item-name">{c.name}</div>
                      <div className="palette-item-sub">{truncate(c.image, 24)}</div>
                    </div>
                    <span className="chip" style={{ fontSize: 10, padding: '1px 6px' }}>
                      {isPinned ? 'On Map' : '+ Add'}
                    </span>
                  </div>
                )
              })
            )}
          </div>
        </aside>
      )}

      {/* Main n8n Interactive Canvas */}
      <div
        ref={stageRef}
        className={`topo-stage ${connectDrag || connectMode ? 'connecting' : ''}`}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
        onDoubleClick={(e) => {
          if (
            !(e.target as HTMLElement).closest(
              '.topo-node, .topo-floating-top, .topo-zoom-bar, .topo-minimap'
            )
          ) {
            setSelected(null)
            fitToView()
          }
        }}
      >
        {/* Top Floating Glass Toolbar */}
        <div className="topo-floating-top">
          <div className="topo-floating-group">
            <button
              className={`topo-chip-btn ${paletteOpen ? 'active' : ''}`}
              onClick={() => setPaletteOpen((o) => !o)}
              title="Toggle containers node palette"
            >
              <ContainerIcon size={13} />
              Containers ({containers.length})
            </button>
            <button
              className={`topo-chip-btn ${showVolumes ? 'active' : ''}`}
              onClick={() => setShowVolumes((v) => !v)}
            >
              Volumes
            </button>
            <button
              className={`topo-chip-btn ${showStopped ? 'active' : ''}`}
              onClick={() => setShowStopped((v) => !v)}
            >
              Stopped
            </button>
            <button
              className={`topo-chip-btn ${showEmptyNets ? 'active' : ''}`}
              onClick={() => setShowEmptyNets((v) => !v)}
            >
              Default Nets
            </button>
            <button className="topo-chip-btn" onClick={autoArrange} title="Reset node positions to clean grid">
              <GridIcon size={13} />
              Auto-Arrange
            </button>
          </div>

          <div className="topo-creator-wrap">
            <button
              className="topo-fab-plus"
              onClick={() => setCreatorOpen((o) => !o)}
              title="Add or create nodes (like n8n)"
            >
              <PlusIcon size={15} /> Create Node
            </button>
            {creatorOpen && (
              <div className="topo-creator-menu" onMouseDown={(e) => e.stopPropagation()}>
                <div className="topo-creator-label">Networks</div>
                <button
                  className="topo-creator-item"
                  onClick={() => {
                    setCreatorOpen(false)
                    onOpenCreate()
                  }}
                >
                  <span className="topo-creator-icon" style={{ background: 'var(--accent-soft)', color: 'var(--accent-bright)' }}>
                    <NetworkIcon size={15} />
                  </span>
                  <div>
                    <div>Create Network</div>
                    <div className="topo-creator-desc">Custom driver, subnet & gateway</div>
                  </div>
                </button>
                <button
                  className="topo-creator-item"
                  onClick={() => {
                    setCreatorOpen(false)
                    onQuickCreateNetwork()
                  }}
                >
                  <span className="topo-creator-icon" style={{ background: 'var(--violet-soft)', color: 'var(--violet)' }}>
                    <SparkleIcon size={15} />
                  </span>
                  <div>
                    <div>Quick Bridge Network</div>
                    <div className="topo-creator-desc">Instant node added to canvas</div>
                  </div>
                </button>
                <div className="topo-creator-label" style={{ marginTop: 4 }}>Workloads & Storage</div>
                <button
                  className="topo-creator-item"
                  onClick={() => {
                    setCreatorOpen(false)
                    onOpenRunContainer()
                  }}
                >
                  <span className="topo-creator-icon" style={{ background: 'var(--running-soft)', color: 'var(--running)' }}>
                    <ContainerIcon size={15} />
                  </span>
                  <div>
                    <div>Run New Container</div>
                    <div className="topo-creator-desc">Launch an image onto a network</div>
                  </div>
                </button>
                <button
                  className="topo-creator-item"
                  onClick={() => {
                    setCreatorOpen(false)
                    setPaletteOpen(true)
                  }}
                >
                  <span className="topo-creator-icon" style={{ background: 'var(--orchid-soft)', color: 'var(--orchid)' }}>
                    <LayersIcon size={15} />
                  </span>
                  <div>
                    <div>Attach Existing Container</div>
                    <div className="topo-creator-desc">Pick from {containers.length} local container(s)</div>
                  </div>
                </button>
                <button
                  className="topo-creator-item"
                  onClick={() => {
                    setCreatorOpen(false)
                    onOpenCreateVolume()
                  }}
                >
                  <span className="topo-creator-icon" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}>
                    <VolumeIcon size={15} />
                  </span>
                  <div>
                    <div>Create Volume</div>
                    <div className="topo-creator-desc">Persistent mount storage</div>
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Live drag-to-connect OR click-to-connect indicator */}
        {(connectDrag || connectMode) && (
          <div className="topo-connect-banner">
            <LinkIcon size={13} />
            {connectDrag
              ? `Drop onto a ${connectDrag.sourceKind === 'network' ? 'Container' : 'Network'} node to connect "${connectDrag.sourceName}"`
              : connectSource
                ? `Now click a ${connectSource.kind === 'network' ? 'Container' : 'Network'} node to link with "${connectSource.name}" (Esc to cancel)`
                : 'Connect Mode: Click any Network node, then click any Container node (Esc to cancel)'}
          </div>
        )}

        {/* SVG Canvas */}
        <svg
          className="topo-svg"
          viewBox={`0 0 ${Math.max(stageSize.width, 1)} ${Math.max(stageSize.height, 1)}`}
          width={Math.max(stageSize.width, 1)}
          height={Math.max(stageSize.height, 1)}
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
            {/* Subtle Host -> Network routing wires */}
            {layout.hostEdges.map((he) => {
              const midY = (he.y1 + he.y2) / 2
              const d = `M ${he.x1} ${he.y1} C ${he.x1} ${midY}, ${he.x2} ${midY}, ${he.x2} ${he.y2}`
              return (
                <path
                  key={he.id}
                  d={d}
                  fill="none"
                  stroke={he.color}
                  strokeOpacity={he.active ? 0.35 : 0.16}
                  strokeWidth={he.active ? 2.2 : 1.4}
                  strokeDasharray={he.dashed ? '4 5' : undefined}
                />
              )
            })}

            {/* Volume dashed wires */}
            {layout.volEdges.map((ve) => {
              const midY = (ve.y1 + ve.y2) / 2
              const d = `M ${ve.x1} ${ve.y1} C ${ve.x1} ${midY}, ${ve.x2} ${midY}, ${ve.x2} ${ve.y2}`
              return (
                <path
                  key={ve.id}
                  d={d}
                  fill="none"
                  stroke="#f59e0b"
                  strokeOpacity={ve.active ? 0.45 : 0.22}
                  strokeWidth={1.5}
                  strokeDasharray="3 4"
                />
              )
            })}

            {/* Interactive Network <-> Container wires with midpoint Disconnect (×) */}
            {layout.edges.map((edge) => {
              const midY = (edge.y1 + edge.y2) / 2
              const d = `M ${edge.x1} ${edge.y1} C ${edge.x1} ${midY}, ${edge.x2} ${midY}, ${edge.x2} ${edge.y2}`
              const lx = (edge.x1 + edge.x2) / 2
              const ly = midY
              const isEdgeSel = selectedEdgeId === edge.id
              const pillW = Math.max(58, edge.label.length * 6.8 + 16)
              const dimmed =
                Boolean(selected) &&
                !(
                  (selected?.kind === 'network' && selected.id === edge.netId) ||
                  (selected?.kind === 'container' && selected.id === edge.containerId)
                )

              return (
                <g
                  key={edge.id}
                  className={`topo-edge-group ${isEdgeSel ? 'selected' : ''}`}
                  opacity={dimmed ? 0.16 : 1}
                  onClick={(e) => {
                    e.stopPropagation()
                    setSelectedEdgeId(isEdgeSel ? null : edge.id)
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {/* Wide invisible hit path for easy clicking/hovering */}
                  <path d={d} fill="none" stroke="transparent" strokeWidth={16} />
                  <path
                    d={d}
                    fill="none"
                    stroke={edge.color}
                    strokeOpacity={isEdgeSel ? 1 : edge.active ? 0.55 : 0.3}
                    strokeWidth={isEdgeSel ? 3.2 : edge.active ? 2.5 : 1.7}
                  />
                  {edge.active && (
                    <path
                      d={d}
                      fill="none"
                      stroke={edge.color}
                      strokeWidth={2.1}
                      strokeOpacity={0.95}
                      className="topo-edge-animated"
                    />
                  )}
                  <g transform={`translate(${lx}, ${ly})`}>
                    <rect
                      x={-pillW / 2}
                      y={-10}
                      width={pillW}
                      height={20}
                      rx={7}
                      fill="var(--surface-1)"
                      stroke={isEdgeSel ? edge.color : 'var(--border-strong)'}
                      strokeWidth="1.1"
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="9.8"
                      fontFamily="var(--font-mono)"
                      fontWeight="500"
                      fill="var(--text-2)"
                    >
                      {edge.label}
                    </text>
                    {/* Hover / Selected disconnect button */}
                    <g
                      className="topo-edge-del"
                      transform={`translate(${pillW / 2 + 12}, 0)`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onDisconnect(edge.netId, edge.containerId, edge.containerName)
                        setSelectedEdgeId(null)
                      }}
                    >
                      <circle r={9.5} fill="#f43f5e" stroke="var(--bg-elevated)" strokeWidth="1.6" />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize="11"
                        fontWeight="700"
                        fill="#ffffff"
                      >
                        ×
                      </text>
                    </g>
                  </g>
                </g>
              )
            })}

            {/* Live dragging wire preview */}
            {connectDrag && (
              <path
                d={`M ${connectDrag.startWorld.x} ${connectDrag.startWorld.y} C ${connectDrag.startWorld.x} ${(connectDrag.startWorld.y + connectDrag.currentWorld.y) / 2}, ${connectDrag.currentWorld.x} ${(connectDrag.startWorld.y + connectDrag.currentWorld.y) / 2}, ${connectDrag.currentWorld.x} ${connectDrag.currentWorld.y}`}
                fill="none"
                stroke={connectDrag.color}
                strokeWidth={2.8}
                strokeDasharray="6 6"
                className="topo-edge-animated"
                pointerEvents="none"
              />
            )}

            {/* Host Gateway Node */}
            <g
              className={`topo-node ${selected?.kind === 'host' ? 'selected' : ''}`}
              transform={`translate(${layout.hostPos.x}, ${layout.hostPos.y})`}
              onPointerDown={(e) => startNodeDrag(e, 'host', layout.hostPos)}
              onClick={(e) => {
                e.stopPropagation()
                if (!lastDragMovedRef.current) setSelected({ kind: 'host' })
                lastDragMovedRef.current = false
              }}
            >
              <rect
                x={-HOST_W / 2}
                y={-HOST_H / 2}
                width={HOST_W}
                height={HOST_H}
                rx={16}
                fill="var(--surface-1)"
                stroke={selected?.kind === 'host' ? 'var(--accent-bright)' : 'var(--border-strong)'}
                strokeWidth={selected?.kind === 'host' ? 2.6 : 1.5}
              />
              <circle
                cx={-HOST_W / 2 + 30}
                cy={0}
                r={17}
                fill="var(--accent-soft)"
                stroke="var(--accent-border)"
                strokeWidth="1.2"
              />
              <text
                x={-HOST_W / 2 + 30}
                y={1}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="14"
                fill="var(--accent-bright)"
              >
                ⌘
              </text>
              <text
                x={-HOST_W / 2 + 58}
                y={-7}
                fontSize="13.5"
                fontWeight="700"
                fontFamily="var(--font-display)"
                fill="var(--text-1)"
              >
                {truncate(hostname || 'Local Host', 18)}
              </text>
              <text
                x={-HOST_W / 2 + 58}
                y={12}
                fontSize="10.5"
                fontFamily="var(--font-mono)"
                fill="var(--text-3)"
              >
                {layout.publishedPorts.length > 0
                  ? `${layout.publishedPorts.length} exposed port(s)`
                  : 'Host Gateway · Bridge Root'}
              </text>
            </g>

            {/* n8n-Style Network Hub Cards */}
            {layout.netNodes.map((nn) => {
              const isSel = selected?.kind === 'network' && selected.id === nn.net.id
              const dim = !isNodeFocused(nn.net.id, nn.net.name)
              const runningInNet = nn.net.containers.filter((c) => c.state === 'running').length
              const isDropTarget = connectDrag?.sourceKind === 'container'

              return (
                <g
                  key={nn.net.id}
                  className={`topo-node ${isSel ? 'selected' : ''}`}
                  transform={`translate(${nn.x}, ${nn.y})`}
                  opacity={dim && !isDropTarget ? 0.24 : 1}
                  onPointerDown={(e) => startNodeDrag(e, nn.key, { x: nn.x, y: nn.y })}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (lastDragMovedRef.current) {
                      lastDragMovedRef.current = false
                      return
                    }
                    if (connectMode) {
                      if (connectSource?.kind === 'container') {
                        void onQuickConnect(nn.net.id, connectSource.name)
                        setConnectSource(null)
                        setConnectMode(false)
                      } else {
                        setConnectSource({ kind: 'network', id: nn.net.id, name: nn.net.name })
                        setSelected({ kind: 'network', id: nn.net.id })
                      }
                      return
                    }
                    setSelected({ kind: 'network', id: nn.net.id })
                  }}
                >
                  {/* Hover quick-action pill bar right above the network node (just like n8n!) */}
                  <g className="topo-node-hover-bar" transform={`translate(0, ${-NET_H / 2 - 18})`}>
                    <rect
                      x={-68}
                      y={-13}
                      width={136}
                      height={26}
                      rx={13}
                      fill="var(--surface-2)"
                      stroke="var(--border-strong)"
                      strokeWidth="1"
                    />
                    <g
                      transform="translate(-44, 0)"
                      style={{ cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpenConnect(nn.net)
                      }}
                    >
                      <title>Connect container</title>
                      <circle r={10} fill="transparent" />
                      <text textAnchor="middle" dominantBaseline="central" fontSize="14" fontWeight="700" fill="var(--accent-bright)">+</text>
                    </g>
                    <g
                      transform="translate(-14, 0)"
                      style={{ cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation()
                        onBatchNetworkAction(nn.net, 'start')
                      }}
                    >
                      <title>Start all containers in network</title>
                      <circle r={10} fill="transparent" />
                      <text textAnchor="middle" dominantBaseline="central" fontSize="10" fill="var(--running)">▶</text>
                    </g>
                    <g
                      transform="translate(16, 0)"
                      style={{ cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation()
                        onBatchNetworkAction(nn.net, 'stop')
                      }}
                    >
                      <title>Stop all containers in network</title>
                      <circle r={10} fill="transparent" />
                      <text textAnchor="middle" dominantBaseline="central" fontSize="9.5" fill="var(--amber)">■</text>
                    </g>
                    {!nn.net.isDefault && (
                      <g
                        transform="translate(45, 0)"
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation()
                          onDeleteNetwork(nn.net)
                        }}
                      >
                        <title>Delete network</title>
                        <circle r={10} fill="transparent" />
                        <text textAnchor="middle" dominantBaseline="central" fontSize="11" fill="var(--rose)">✕</text>
                      </g>
                    )}
                  </g>

                  {/* Node Card Body */}
                  <rect
                    x={-NET_W / 2}
                    y={-NET_H / 2}
                    width={NET_W}
                    height={NET_H}
                    rx={14}
                    fill="var(--surface-1)"
                    stroke={isSel || isDropTarget ? nn.color : nn.color}
                    strokeOpacity={isSel || isDropTarget ? 1 : 0.62}
                    strokeWidth={isSel || isDropTarget ? 2.8 : 1.7}
                  />
                  {/* Color Accent Header Band */}
                  <rect
                    x={-NET_W / 2}
                    y={-NET_H / 2}
                    width={NET_W}
                    height={6}
                    rx={3}
                    fill={nn.color}
                  />

                  {/* Top Icon + Name + Driver */}
                  <rect
                    x={-NET_W / 2 + 14}
                    y={-NET_H / 2 + 18}
                    width={30}
                    height={30}
                    rx={9}
                    fill={nn.color}
                    fillOpacity={0.16}
                    stroke={nn.color}
                    strokeOpacity={0.4}
                    strokeWidth="1"
                  />
                  <text
                    x={-NET_W / 2 + 29}
                    y={-NET_H / 2 + 34}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="13"
                    fill={nn.color}
                  >
                    ◈
                  </text>
                  <text
                    x={-NET_W / 2 + 53}
                    y={-NET_H / 2 + 29}
                    fontSize="12.5"
                    fontWeight="700"
                    fontFamily="var(--font-display)"
                    fill="var(--text-1)"
                  >
                    {truncate(nn.net.name, 20)}
                  </text>
                  <text
                    x={-NET_W / 2 + 53}
                    y={-NET_H / 2 + 45}
                    fontSize="10.2"
                    fontFamily="var(--font-mono)"
                    fill="var(--text-2)"
                  >
                    {nn.net.subnet || `${nn.net.driver} driver`}
                  </text>

                  {/* Footer Metadata Strip */}
                  <line
                    x1={-NET_W / 2 + 12}
                    y1={NET_H / 2 - 31}
                    x2={NET_W / 2 - 12}
                    y2={NET_H / 2 - 31}
                    stroke="var(--border-subtle)"
                    strokeWidth="1"
                  />
                  <text
                    x={-NET_W / 2 + 14}
                    y={NET_H / 2 - 13}
                    fontSize="9.8"
                    fontFamily="var(--font-mono)"
                    fill="var(--text-3)"
                  >
                    {nn.net.driver}
                    {nn.net.internal ? ' · internal' : ''}
                    {nn.net.isDefault ? ' · default' : ''}
                  </text>
                  <text
                    x={NET_W / 2 - 14}
                    y={NET_H / 2 - 13}
                    textAnchor="end"
                    fontSize="9.8"
                    fontFamily="var(--font-mono)"
                    fontWeight="600"
                    fill={runningInNet > 0 ? 'var(--running)' : 'var(--text-2)'}
                  >
                    {nn.net.containers.length} node{nn.net.containers.length === 1 ? '' : 's'}
                  </text>

                  {/* Bottom Output Socket Handle — Drag to ANY Container to connect! */}
                  <g
                    className="topo-socket"
                    transform={`translate(0, ${NET_H / 2})`}
                    onPointerDown={(e) =>
                      startConnectWire(e, 'network', nn.net.id, nn.net.name, nn.color, {
                        x: nn.x,
                        y: nn.y + NET_H / 2,
                      })
                    }
                  >
                    <title>Drag to a container to connect</title>
                    <circle r={7} fill="var(--surface-1)" stroke={nn.color} strokeWidth="2.2" />
                    <circle r={2.5} fill={nn.color} />
                  </g>
                </g>
              )
            })}

            {/* n8n-Style Container Nodes */}
            {layout.containerNodes.map((cn) => {
              const isSel = selected?.kind === 'container' && selected.id === cn.id
              const dim = !isNodeFocused(cn.id, cn.name)
              const tone = getStateTone(cn.state)
              const statusColor =
                tone === 'running' ? '#4f8dff' : tone === 'paused' ? '#f59e0b' : '#f43f5e'
              const isDropTarget = connectDrag?.sourceKind === 'network'

              return (
                <g
                  key={cn.id}
                  className={`topo-node ${isSel ? 'selected' : ''}`}
                  transform={`translate(${cn.x}, ${cn.y})`}
                  opacity={dim && !isDropTarget ? 0.24 : 1}
                  onPointerDown={(e) => startNodeDrag(e, cn.key, { x: cn.x, y: cn.y })}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (lastDragMovedRef.current) {
                      lastDragMovedRef.current = false
                      return
                    }
                    if (connectMode) {
                      if (connectSource?.kind === 'network') {
                        void onQuickConnect(connectSource.id, cn.name)
                        setConnectSource(null)
                        setConnectMode(false)
                      } else {
                        setConnectSource({ kind: 'container', id: cn.id, name: cn.name })
                        setSelected({ kind: 'container', id: cn.id })
                      }
                      return
                    }
                    setSelected({ kind: 'container', id: cn.id })
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    if (cn.container) onInspectContainer(cn.container)
                  }}
                >
                  {/* Hover quick actions above container */}
                  {cn.container && (
                    <g className="topo-node-hover-bar" transform={`translate(0, ${-CONT_H / 2 - 18})`}>
                      <rect
                        x={-44}
                        y={-12}
                        width={88}
                        height={24}
                        rx={12}
                        fill="var(--surface-2)"
                        stroke="var(--border-strong)"
                        strokeWidth="1"
                      />
                      <g
                        transform="translate(-20, 0)"
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation()
                          onContainerAction(cn.id, cn.state === 'running' ? 'stop' : 'start')
                        }}
                      >
                        <circle r={9} fill="transparent" />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize="9.5"
                          fill={cn.state === 'running' ? 'var(--rose)' : 'var(--running)'}
                        >
                          {cn.state === 'running' ? '■' : '▶'}
                        </text>
                      </g>
                      <g
                        transform="translate(16, 0)"
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation()
                          onInspectContainer(cn.container!)
                        }}
                      >
                        <circle r={9} fill="transparent" />
                        <text textAnchor="middle" dominantBaseline="central" fontSize="11" fill="var(--accent-bright)">
                          ↗
                        </text>
                      </g>
                    </g>
                  )}

                  {/* Top Input Socket Handle — Drag to ANY Network to connect! */}
                  <g
                    className="topo-socket"
                    transform={`translate(0, ${-CONT_H / 2})`}
                    onPointerDown={(e) =>
                      startConnectWire(e, 'container', cn.id, cn.name, statusColor, {
                        x: cn.x,
                        y: cn.y - CONT_H / 2,
                      })
                    }
                  >
                    <title>Drag to a network to attach</title>
                    <circle r={6.5} fill="var(--surface-1)" stroke={statusColor} strokeWidth="2" />
                    <circle r={2.2} fill={statusColor} />
                  </g>

                  <rect
                    x={-CONT_W / 2}
                    y={-CONT_H / 2}
                    width={CONT_W}
                    height={CONT_H}
                    rx={13}
                    fill="var(--surface-1)"
                    stroke={isSel || isDropTarget ? 'var(--accent-bright)' : statusColor}
                    strokeOpacity={isSel || isDropTarget ? 1 : 0.6}
                    strokeWidth={isSel || isDropTarget ? 2.6 : 1.5}
                  />
                  <circle
                    cx={-CONT_W / 2 + 20}
                    cy={-16}
                    r={5}
                    fill={statusColor}
                    filter={tone === 'running' ? 'url(#glow-running)' : undefined}
                  />
                  <text
                    x={-CONT_W / 2 + 33}
                    y={-12}
                    fontSize="12"
                    fontWeight="700"
                    fontFamily="var(--font-display)"
                    fill="var(--text-1)"
                  >
                    {truncate(cn.name, 19)}
                  </text>
                  <text
                    x={-CONT_W / 2 + 16}
                    y={8}
                    fontSize="9.8"
                    fontFamily="var(--font-mono)"
                    fill="var(--text-3)"
                  >
                    {truncate(cn.container?.image ?? 'container', 25)}
                  </text>
                  <text
                    x={-CONT_W / 2 + 16}
                    y={27}
                    fontSize="10"
                    fontFamily="var(--font-mono)"
                    fontWeight="500"
                    fill="var(--text-2)"
                  >
                    CPU {formatPercent(cn.container?.stats.cpuPercent ?? 0)} ·{' '}
                    {formatBytes(cn.container?.stats.memUsageBytes ?? 0, 0)}
                  </text>
                </g>
              )
            })}

            {/* Volume Nodes */}
            {layout.volumeNodes.map((vn) => (
              <g key={vn.name} transform={`translate(${vn.x}, ${vn.y})`}>
                <rect
                  x={-VOL_W / 2}
                  y={-VOL_H / 2}
                  width={VOL_W}
                  height={VOL_H}
                  rx={11}
                  fill="var(--surface-2)"
                  stroke="#f59e0b"
                  strokeOpacity="0.6"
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
                  {truncate(vn.name, 18)}
                </text>
                <text x={0} y={13} textAnchor="middle" fontSize="9.5" fontFamily="var(--font-mono)" fill="var(--text-3)">
                  {vn.volume ? formatBytes(vn.volume.sizeBytes, 0) : 'volume'}
                </text>
              </g>
            ))}
          </g>
        </svg>

        {/* Empty hint if no containers are attached yet */}
        {layout.containerNodes.length === 0 && containers.length > 0 && (
          <div
            style={{
              position: 'absolute',
              bottom: 66,
              left: '50%',
              transform: 'translateX(-50%)',
              background: 'color-mix(in srgb, var(--surface-1) 92%, transparent)',
              border: '1px solid var(--accent-border)',
              borderRadius: 12,
              padding: '9px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 12.5,
              zIndex: 6,
            }}
          >
            <span className="muted-text">
              None of your {containers.length} containers are currently attached to these networks.
            </span>
            <button className="btn btn-primary btn-sm" onClick={() => setPaletteOpen(true)}>
              Open Container Palette
            </button>
          </div>
        )}

        {/* Zoom Controls */}
        <div className="topo-zoom-bar">
          <button className="icon-btn icon-btn-sm" title="Zoom out" onClick={() => zoomBy(0.84)}>
            <ZoomOutIcon size={14} />
          </button>
          <button
            className="btn btn-ghost btn-sm mono"
            style={{ minWidth: 50, padding: '4px 6px', fontSize: 11.5 }}
            title="Reset zoom & fit all nodes"
            onClick={fitToView}
          >
            {Math.round(camera.scale * 100)}%
          </button>
          <button className="icon-btn icon-btn-sm" title="Zoom in" onClick={() => zoomBy(1.19)}>
            <ZoomInIcon size={14} />
          </button>
          <button className="icon-btn icon-btn-sm" title="Fit diagram to view" onClick={fitToView}>
            <FitScreenIcon size={14} />
          </button>
        </div>

        {/* n8n-Style Bottom-Center Play / Stop / Connect Action Bar */}
        <div className="topo-play-bar">
          <button
            className="topo-play-btn"
            disabled={
              selectedNetwork
                ? selectedNetwork.containers.length === 0
                : layout.netNodes.every((n) => n.net.containers.length === 0)
            }
            onClick={() => {
              if (selectedNetwork) {
                onBatchNetworkAction(selectedNetwork, 'start')
              } else {
                for (const nn of layout.netNodes) {
                  if (nn.net.containers.length > 0) onBatchNetworkAction(nn.net, 'start')
                }
              }
            }}
            title={
              selectedNetwork
                ? `Start all containers in ${selectedNetwork.name}`
                : 'Start all containers attached to visible networks'
            }
          >
            <PlayIcon size={13} />
            {selectedNetwork ? `Play ${truncate(selectedNetwork.name, 14)}` : 'Play Network'}
          </button>

          <button
            className="icon-btn icon-btn-sm danger"
            disabled={
              selectedNetwork
                ? selectedNetwork.containers.length === 0
                : layout.netNodes.every((n) => n.net.containers.length === 0)
            }
            onClick={() => {
              if (selectedNetwork) {
                onBatchNetworkAction(selectedNetwork, 'stop')
              } else {
                for (const nn of layout.netNodes) {
                  if (nn.net.containers.length > 0) onBatchNetworkAction(nn.net, 'stop')
                }
              }
            }}
            title={
              selectedNetwork
                ? `Stop all containers in ${selectedNetwork.name}`
                : 'Stop all containers attached to visible networks'
            }
          >
            <StopIcon size={13} />
          </button>

          <button
            className={`topo-connect-mode-btn ${connectMode ? 'active' : ''}`}
            onClick={() => {
              setConnectMode((m) => {
                const next = !m
                if (!next) setConnectSource(null)
                else if (selectedNetwork) {
                  setConnectSource({ kind: 'network', id: selectedNetwork.id, name: selectedNetwork.name })
                } else if (selectedContainer) {
                  setConnectSource({ kind: 'container', id: selectedContainer.id, name: selectedContainer.name })
                }
                return next
              })
            }}
            title="Click-to-connect mode: link a Network and Container node with two clicks"
          >
            <LinkIcon size={13} />
            {connectMode ? 'Connecting…' : 'Connect'}
          </button>

          <button
            className="icon-btn icon-btn-sm"
            onClick={onOpenCreate}
            title="Create new network"
          >
            <PlusIcon size={14} />
          </button>
        </div>

        {/* Interactive Minimap */}
        <div
          className="topo-minimap"
          title="Click to jump viewport"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            const mx = e.clientX - rect.left
            const my = e.clientY - rect.top
            const targetWx = mmMidX + (mx - mmW / 2) / mmScale
            const targetWy = mmMidY + (my - mmH / 2) / mmScale
            setCamera((prev) => ({
              ...prev,
              x: stageSize.width / 2 - targetWx * prev.scale,
              y: stageSize.height / 2 - targetWy * prev.scale,
            }))
          }}
        >
          <svg width={mmW} height={mmH} viewBox={`0 0 ${mmW} ${mmH}`}>
            {layout.netNodes.map((nn) => {
              const p = toMm(nn.x, nn.y)
              return (
                <rect
                  key={nn.net.id}
                  x={p.x - 6}
                  y={p.y - 3}
                  width={12}
                  height={6}
                  rx={1.5}
                  fill={nn.color}
                  opacity={0.85}
                />
              )
            })}
            {layout.containerNodes.map((cn) => {
              const p = toMm(cn.x, cn.y)
              const tone = getStateTone(cn.state)
              return (
                <circle
                  key={cn.id}
                  cx={p.x}
                  cy={p.y}
                  r={2.4}
                  fill={tone === 'running' ? '#4f8dff' : tone === 'paused' ? '#f59e0b' : '#f43f5e'}
                />
              )
            })}
            <rect
              x={vpTopLeft.x}
              y={vpTopLeft.y}
              width={Math.max(8, vpBotRight.x - vpTopLeft.x)}
              height={Math.max(8, vpBotRight.y - vpTopLeft.y)}
              fill="rgba(91, 108, 249, 0.14)"
              stroke="#818cf8"
              strokeWidth="1.2"
              rx={2}
            />
          </svg>
        </div>
      </div>

      {/* Contextual Right Inspector — Only slides in when a node is selected! */}
      {selected && (
        <aside className="topo-inspector">
          <div className="topo-inspector-head">
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 15,
                  fontWeight: 700,
                  wordBreak: 'break-word',
                }}
              >
                {selected.kind === 'host' && 'Host Gateway'}
                {selectedNetwork && selectedNetwork.name}
                {selectedContainer && selectedContainer.name}
              </div>
              <div className="muted-text mono" style={{ fontSize: 11, marginTop: 2 }}>
                {selected.kind === 'host' && hostname}
                {selectedNetwork && `${selectedNetwork.driver} · ${selectedNetwork.shortId}`}
                {selectedContainer && `${selectedContainer.shortId} · ${selectedContainer.state}`}
              </div>
            </div>
            <button
              className="icon-btn icon-btn-sm"
              onClick={() => setSelected(null)}
              title="Close inspector"
            >
              <XIcon size={14} />
            </button>
          </div>

          <div className="topo-inspector-body">
            {selected.kind === 'host' && (
              <>
                <div className="inspector-kv">
                  <div className="kv-row">
                    <span className="kv-key">Hostname</span>
                    <span className="kv-val">{hostname}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Total Networks</span>
                    <span className="kv-val">{networks.length}</span>
                  </div>
                  <div className="kv-row" style={{ borderBottom: 'none' }}>
                    <span className="kv-key">Exposed Ports</span>
                    <span className="kv-val">{layout.publishedPorts.length}</span>
                  </div>
                </div>
                <div className="chip-wrap">
                  {layout.publishedPorts.map((p) => (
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
              </>
            )}

            {selectedNetwork && (
              <>
                <div className="inspector-kv">
                  <div className="kv-row">
                    <span className="kv-key">Subnet</span>
                    <span className="kv-val">{selectedNetwork.subnet || '—'}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Gateway</span>
                    <span className="kv-val">{selectedNetwork.gateway || '—'}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Scope</span>
                    <span className="kv-val">{selectedNetwork.scope}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Internal</span>
                    <span className="kv-val">{selectedNetwork.internal ? 'Yes' : 'No'}</span>
                  </div>
                  <div className="kv-row" style={{ borderBottom: 'none' }}>
                    <span className="kv-key">Attachable</span>
                    <span className="kv-val">{selectedNetwork.attachable ? 'Yes' : 'No'}</span>
                  </div>
                </div>

                {/* Batch Network Controls */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                  <button
                    className="btn btn-action btn-sm"
                    disabled={selectedNetwork.containers.length === 0}
                    onClick={() => onBatchNetworkAction(selectedNetwork, 'start')}
                  >
                    <PlayIcon size={13} /> Start All
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={selectedNetwork.containers.length === 0}
                    onClick={() => onBatchNetworkAction(selectedNetwork, 'stop')}
                  >
                    <StopIcon size={13} /> Stop All
                  </button>
                </div>

                {/* Inline Connect Container Form */}
                <div
                  style={{
                    background: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                    borderRadius: 12,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 650 }}>Attach Container</div>
                  {attachableContainers.length === 0 ? (
                    <div className="muted-text" style={{ fontSize: 12 }}>
                      All containers are already attached.
                    </div>
                  ) : (
                    <>
                      <select
                        className="select"
                        style={{ fontSize: 12, padding: '6px 9px' }}
                        value={pickedInlineContainer}
                        onChange={(e) => setInlineContainerId(e.target.value)}
                      >
                        {attachableContainers.map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name} ({c.state})
                          </option>
                        ))}
                      </select>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <input
                          className="input mono"
                          style={{ fontSize: 11.5, padding: '6px 8px' }}
                          placeholder="Static IP (opt)"
                          value={inlineIp}
                          onChange={(e) => setInlineIp(e.target.value)}
                        />
                        <input
                          className="input mono"
                          style={{ fontSize: 11.5, padding: '6px 8px' }}
                          placeholder="Alias (opt)"
                          value={inlineAlias}
                          onChange={(e) => setInlineAlias(e.target.value)}
                        />
                      </div>
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={inlineBusy || !pickedInlineContainer}
                        onClick={() => void handleInlineConnect()}
                      >
                        <LinkIcon size={13} /> {inlineBusy ? 'Connecting…' : 'Connect to Network'}
                      </button>
                    </>
                  )}
                </div>

                {/* Attached Containers List */}
                <div style={{ fontSize: 12, fontWeight: 650 }}>
                  Connected Containers ({selectedNetwork.containers.length})
                </div>
                {selectedNetwork.containers.length === 0 ? (
                  <div className="muted-text" style={{ fontSize: 12 }}>
                    Drag from the bottom port ○ of this node onto any container, or attach one above.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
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
                            title="Disconnect"
                            onClick={() => onDisconnect(selectedNetwork.id, c.id, c.name)}
                          >
                            <UnlinkIcon size={12} />
                          </button>
                        </div>
                        <span className="mono muted-text" style={{ fontSize: 11 }}>
                          IP: {stripCidr(c.ipv4Address) || '—'} · MAC: {c.macAddress || '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {!selectedNetwork.isDefault && (
                  <button
                    className="btn btn-danger btn-sm"
                    style={{ marginTop: 4 }}
                    onClick={() => onDeleteNetwork(selectedNetwork)}
                  >
                    <TrashIcon size={14} /> Delete Network
                  </button>
                )}
              </>
            )}

            {selectedContainer && (
              <>
                <div className="inspector-kv">
                  <div className="kv-row">
                    <span className="kv-key">Image</span>
                    <span className="kv-val">{truncate(selectedContainer.image, 22)}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">CPU</span>
                    <span className="kv-val">{formatPercent(selectedContainer.stats.cpuPercent)}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Memory</span>
                    <span className="kv-val">{formatBytes(selectedContainer.stats.memUsageBytes)}</span>
                  </div>
                  <div className="kv-row" style={{ borderBottom: 'none' }}>
                    <span className="kv-key">Networks</span>
                    <span className="kv-val">{Object.keys(selectedContainer.networks).length}</span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 7 }}>
                  <button
                    className="btn btn-primary btn-sm"
                    style={{ flex: 1 }}
                    onClick={() => onInspectContainer(selectedContainer)}
                  >
                    Open Compute Drawer
                  </button>
                  {selectedContainer.state === 'running' ? (
                    <button
                      className="icon-btn danger"
                      title="Stop"
                      onClick={() => onContainerAction(selectedContainer.id, 'stop')}
                    >
                      <StopIcon size={14} />
                    </button>
                  ) : (
                    <button
                      className="icon-btn active-action"
                      title="Start"
                      onClick={() => onContainerAction(selectedContainer.id, 'start')}
                    >
                      <PlayIcon size={14} />
                    </button>
                  )}
                </div>

                <div style={{ fontSize: 12, fontWeight: 650 }}>Attached Networks</div>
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
              </>
            )}
          </div>
        </aside>
      )}
    </div>
  )
}
