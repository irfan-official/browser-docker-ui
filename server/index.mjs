import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  detectDockerRuntime,
  estimateComputeScore,
  formatPortBindings,
  getHostInfo,
  isDaemonUnavailableError,
  isValidDockerId,
  parseJsonLines,
  parsePairSizes,
  parsePercent,
  parseSizeToBytes,
  runDocker,
  startDockerEngine,
  stopDockerEngine,
} from './docker-helpers.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST_DIR = path.resolve(__dirname, '..', 'dist')
const PORT = Number.parseInt(process.env.PORT || '4141', 10)
const HOST = process.env.HOST || '127.0.0.1'

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
}

// Track engine start attempt state so UI knows if launch is in progress
let lastEngineStartAttempt = null
let cachedCliVersion = null
let dashboardInFlight = null
let lastSuccessfulDashboard = null
let cachedDfSummary = { timestamp: 0, data: [] }
let cachedVolumeDf = { timestamp: 0, map: new Map() }
const DF_CACHE_TTL_MS = 30000

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,PUT,PATCH,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  })
  res.end(body)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 2 * 1024 * 1024) {
        req.destroy()
        reject(new Error('Request body too large'))
      }
    })
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error('Invalid JSON payload'))
      }
    })
    req.on('error', reject)
  })
}

async function getDockerCliVersion() {
  if (cachedCliVersion) return cachedCliVersion
  try {
    const { stdout } = await runDocker(['--version'], { timeout: 6000 })
    const version = stdout.trim()
    if (version) cachedCliVersion = version
    return version || null
  } catch {
    return null
  }
}

async function queryDockerInfo() {
  const { stdout } = await runDocker(['info', '--format', '{{json .}}'], { timeout: 15000 })
  return JSON.parse(stdout)
}

async function getEngineStatus() {
  const host = getHostInfo()
  const runtime = detectDockerRuntime()
  const cliVersion = await getDockerCliVersion()

  try {
    let info
    try {
      info = await queryDockerInfo()
    } catch (firstErr) {
      // Retry once on transient timeout before reporting Engine Offline
      if (firstErr.killed && !isDaemonUnavailableError(firstErr)) {
        info = await queryDockerInfo()
      } else {
        throw firstErr
      }
    }
    lastEngineStartAttempt = null
    return {
      running: true,
      starting: false,
      cliInstalled: Boolean(cliVersion),
      cliVersion,
      host,
      runtime,
      error: null,
      info: {
        serverVersion: info.ServerVersion || 'Unknown',
        operatingSystem: info.OperatingSystem || host.rawPlatform,
        osType: info.OSType || 'linux',
        architecture: info.Architecture || host.arch,
        kernelVersion: info.KernelVersion || '',
        cpus: info.NCPU || host.cpuCount,
        memoryTotalBytes: info.MemTotal || host.totalMemoryBytes,
        storageDriver: info.Driver || '',
        cgroupDriver: info.CgroupDriver || '',
        dockerRootDir: info.DockerRootDir || '',
        containersTotal: info.Containers ?? 0,
        containersRunning: info.ContainersRunning ?? 0,
        containersPaused: info.ContainersPaused ?? 0,
        containersStopped: info.ContainersStopped ?? 0,
        imagesCount: info.Images ?? 0,
        name: info.Name || host.hostname,
      },
    }
  } catch (err) {
    const isStarting =
      lastEngineStartAttempt !== null &&
      Date.now() - lastEngineStartAttempt.timestamp < 90000
    return {
      running: false,
      starting: isStarting,
      cliInstalled: Boolean(cliVersion),
      cliVersion,
      host,
      runtime,
      error: err.message || 'Docker Engine is not responding',
      daemonUnavailable: isDaemonUnavailableError(err),
      lastStartAttempt: lastEngineStartAttempt,
      info: null,
    }
  }
}

async function getContainersEnriched() {
  const { stdout: psOut } = await runDocker(['ps', '-a', '--no-trunc', '--format', '{{json .}}'], {
    timeout: 15000,
  })
  const rawList = parseJsonLines(psOut)
  if (rawList.length === 0) return []

  const ids = rawList.map((c) => c.ID).filter(Boolean)
  const hasRunning = rawList.some((c) => String(c.State || '').toLowerCase() === 'running')

  // Only run `docker stats` when at least one container is actually running
  const [inspectRes, statsRes] = await Promise.allSettled([
    runDocker(['inspect', ...ids], { timeout: 20000 }),
    hasRunning
      ? runDocker(['stats', '--no-stream', '--format', '{{json .}}'], { timeout: 15000 })
      : Promise.resolve({ stdout: '' }),
  ])

  const inspectMap = new Map()
  if (inspectRes.status === 'fulfilled') {
    try {
      const inspected = JSON.parse(inspectRes.value.stdout)
      for (const item of inspected) {
        inspectMap.set(item.Id, item)
      }
    } catch {
      // ignore inspect parse failure
    }
  }

  const statsMap = new Map()
  if (statsRes.status === 'fulfilled') {
    for (const s of parseJsonLines(statsRes.value.stdout)) {
      if (s.ID) statsMap.set(s.ID.slice(0, 12), s)
      if (s.Name) statsMap.set(s.Name.replace(/^\//, ''), s)
    }
  }

  return rawList.map((item) => {
    const fullId = item.ID || ''
    const shortId = fullId.slice(0, 12)
    const name = (item.Names || '').replace(/^\//, '').split(',')[0]
    const inspect = inspectMap.get(fullId) || null
    const stat = statsMap.get(shortId) || statsMap.get(name) || null

    const memUsageStr = stat?.MemUsage || '0B / 0B'
    const memParts = parsePairSizes(memUsageStr)
    const netParts = parsePairSizes(stat?.NetIO || '0B / 0B')
    const blockParts = parsePairSizes(stat?.BlockIO || '0B / 0B')
    const cpuPercent = parsePercent(stat?.CPUPerc)
    const memPercent = parsePercent(stat?.MemPerc)
    const pids = Number.parseInt(stat?.PIDs || '0', 10) || 0

    const hostConfig = inspect?.HostConfig || {}
    const nanoCpus = hostConfig.NanoCpus || 0
    const cpuLimitCores = nanoCpus > 0 ? nanoCpus / 1e9 : 0
    const memoryLimitBytes =
      memParts.right > 0 ? memParts.right : hostConfig.Memory > 0 ? hostConfig.Memory : 0

    const networks = {}
    const rawNets = inspect?.NetworkSettings?.Networks || {}
    for (const [netName, netObj] of Object.entries(rawNets)) {
      networks[netName] = {
        networkId: netObj.NetworkID || '',
        ipAddress: netObj.IPAddress || '',
        gateway: netObj.Gateway || '',
        macAddress: netObj.MacAddress || '',
        ipv6Address: netObj.GlobalIPv6Address || '',
        aliases: Array.isArray(netObj.Aliases) ? netObj.Aliases : [],
      }
    }

    const mounts = Array.isArray(inspect?.Mounts)
      ? inspect.Mounts.map((m) => ({
          type: m.Type || 'volume',
          name: m.Name || '',
          source: m.Source || '',
          destination: m.Destination || '',
          mode: m.Mode || '',
          rw: Boolean(m.RW),
        }))
      : []

    const stateStr = (inspect?.State?.Status || item.State || 'unknown').toLowerCase()
    const health = inspect?.State?.Health?.Status || null

    const envList = Array.isArray(inspect?.Config?.Env) ? inspect.Config.Env : []
    const cmd = Array.isArray(inspect?.Config?.Cmd)
      ? inspect.Config.Cmd.join(' ')
      : item.Command || ''

    const computeScore =
      stateStr === 'running'
        ? estimateComputeScore(
            cpuPercent,
            memPercent,
            netParts.left + netParts.right,
            blockParts.left + blockParts.right,
            pids
          )
        : 0

    return {
      id: fullId,
      shortId,
      name,
      image: item.Image || inspect?.Config?.Image || '',
      state: stateStr,
      status: item.Status || stateStr,
      health,
      createdAt: inspect?.Created || item.CreatedAt || '',
      startedAt: inspect?.State?.StartedAt || '',
      finishedAt: inspect?.State?.FinishedAt || '',
      command: cmd,
      ports: formatPortBindings(inspect?.NetworkSettings),
      networks,
      mounts,
      envCount: envList.length,
      restartPolicy: hostConfig?.RestartPolicy?.Name || 'no',
      cpuShares: hostConfig?.CpuShares || 0,
      cpuLimitCores,
      memoryLimitConfigBytes: hostConfig?.Memory || 0,
      stats: {
        cpuPercent,
        memUsageBytes: memParts.left,
        memLimitBytes: memoryLimitBytes,
        memPercent,
        netRxBytes: netParts.left,
        netTxBytes: netParts.right,
        blockReadBytes: blockParts.left,
        blockWriteBytes: blockParts.right,
        pids,
        computeScore,
      },
      labels: inspect?.Config?.Labels || {},
    }
  })
}

async function getImagesEnriched(containers = []) {
  const { stdout } = await runDocker(['images', '--no-trunc', '--format', '{{json .}}'])
  const rows = parseJsonLines(stdout)

  const usageCount = new Map()
  for (const c of containers) {
    usageCount.set(c.image, (usageCount.get(c.image) || 0) + 1)
  }

  return rows.map((img) => {
    const repo = img.Repository || '<none>'
    const tag = img.Tag || '<none>'
    const fullRef = repo !== '<none>' && tag !== '<none>' ? `${repo}:${tag}` : repo
    const rawId = img.ID || ''
    const shortId = rawId.replace(/^sha256:/, '').slice(0, 12)
    return {
      id: rawId,
      shortId,
      repository: repo,
      tag,
      ref: fullRef,
      digest: img.Digest || '',
      sizeBytes: parseSizeToBytes(img.Size),
      sizeFormatted: img.Size || '0B',
      createdAt: img.CreatedAt || '',
      createdSince: img.CreatedSince || '',
      inUseCount: usageCount.get(fullRef) || usageCount.get(repo) || usageCount.get(rawId) || 0,
    }
  })
}

async function getVolumeDfMap() {
  if (Date.now() - cachedVolumeDf.timestamp < DF_CACHE_TTL_MS && cachedVolumeDf.map.size > 0) {
    return cachedVolumeDf.map
  }
  const nextMap = new Map()
  try {
    const { stdout } = await runDocker(['system', 'df', '-v', '--format', '{{json .}}'], {
      timeout: 20000,
    })
    const dfLines = parseJsonLines(stdout)
    for (const block of dfLines) {
      if (Array.isArray(block?.Volumes)) {
        for (const v of block.Volumes) {
          nextMap.set(v.Name, v)
        }
      }
    }
    cachedVolumeDf = { timestamp: Date.now(), map: nextMap }
  } catch {
    return cachedVolumeDf.map
  }
  return nextMap
}

async function getVolumesEnriched(containers = []) {
  const [lsRes, dfMap] = await Promise.all([
    runDocker(['volume', 'ls', '--format', '{{json .}}'], { timeout: 12000 }),
    getVolumeDfMap(),
  ])

  const rawVolumes = parseJsonLines(lsRes.stdout)
  if (rawVolumes.length === 0) return []

  const names = rawVolumes.map((v) => v.Name).filter(Boolean)
  let inspectMap = new Map()
  try {
    const { stdout } = await runDocker(['volume', 'inspect', ...names])
    for (const item of JSON.parse(stdout)) {
      inspectMap.set(item.Name, item)
    }
  } catch {
    // ignore
  }

  const usageMap = new Map()
  for (const c of containers) {
    for (const m of c.mounts || []) {
      if (m.type === 'volume' && m.name) {
        const list = usageMap.get(m.name) || []
        list.push({
          containerId: c.shortId,
          containerName: c.name,
          state: c.state,
          destination: m.destination,
          rw: m.rw,
        })
        usageMap.set(m.name, list)
      }
    }
  }

  return rawVolumes.map((v) => {
    const inspect = inspectMap.get(v.Name) || {}
    const dfInfo = dfMap.get(v.Name) || {}
    const usedBy = usageMap.get(v.Name) || []
    return {
      name: v.Name,
      driver: inspect.Driver || v.Driver || 'local',
      scope: inspect.Scope || v.Scope || 'local',
      mountpoint: inspect.Mountpoint || v.Mountpoint || '',
      createdAt: inspect.CreatedAt || '',
      labels: inspect.Labels || {},
      options: inspect.Options || {},
      sizeBytes: parseSizeToBytes(dfInfo.Size),
      sizeFormatted: dfInfo.Size || '—',
      links: Number.parseInt(dfInfo.Links, 10) || usedBy.length,
      usedBy,
    }
  })
}

async function getNetworksEnriched(containers = []) {
  const { stdout } = await runDocker(['network', 'ls', '--no-trunc', '--format', '{{json .}}'])
  const rawNets = parseJsonLines(stdout)
  if (rawNets.length === 0) return []

  const ids = rawNets.map((n) => n.ID).filter(Boolean)
  let inspected = []
  try {
    const { stdout: inspOut } = await runDocker(['network', 'inspect', ...ids])
    inspected = JSON.parse(inspOut)
  } catch {
    inspected = []
  }

  const containerById = new Map()
  for (const c of containers) {
    containerById.set(c.id, c)
    containerById.set(c.shortId, c)
  }

  const inspectMap = new Map(inspected.map((n) => [n.Id, n]))

  return rawNets.map((net) => {
    const insp = inspectMap.get(net.ID) || {}
    const ipamConfigs = Array.isArray(insp.IPAM?.Config) ? insp.IPAM.Config : []
    const primaryIpam = ipamConfigs[0] || {}
    const attachedRaw = insp.Containers || {}
    const attachedContainers = Object.entries(attachedRaw).map(([cid, info]) => {
      const enriched = containerById.get(cid) || containerById.get(cid.slice(0, 12))
      return {
        id: cid,
        shortId: cid.slice(0, 12),
        name: info.Name || enriched?.name || cid.slice(0, 12),
        image: enriched?.image || '',
        state: enriched?.state || 'unknown',
        ipv4Address: info.IPv4Address || '',
        ipv6Address: info.IPv6Address || '',
        macAddress: info.MacAddress || '',
        ports: enriched?.ports || [],
        cpuPercent: enriched?.stats?.cpuPercent ?? 0,
        memUsageBytes: enriched?.stats?.memUsageBytes ?? 0,
      }
    })

    return {
      id: net.ID,
      shortId: (net.ID || '').slice(0, 12),
      name: insp.Name || net.Name,
      driver: insp.Driver || net.Driver || 'bridge',
      scope: insp.Scope || net.Scope || 'local',
      createdAt: insp.Created || '',
      internal: Boolean(insp.Internal),
      attachable: Boolean(insp.Attachable),
      ingress: Boolean(insp.Ingress),
      enableIPv6: Boolean(insp.EnableIPv6),
      subnet: primaryIpam.Subnet || '',
      gateway: primaryIpam.Gateway || '',
      ipamDriver: insp.IPAM?.Driver || 'default',
      ipamConfigs,
      options: insp.Options || {},
      labels: insp.Labels || {},
      containers: attachedContainers,
      isDefault: ['bridge', 'host', 'none'].includes(insp.Name || net.Name),
    }
  })
}

async function getSystemDfSummary() {
  if (Date.now() - cachedDfSummary.timestamp < DF_CACHE_TTL_MS && cachedDfSummary.data.length > 0) {
    return cachedDfSummary.data
  }
  try {
    const { stdout } = await runDocker(['system', 'df', '--format', '{{json .}}'], { timeout: 20000 })
    const rows = parseJsonLines(stdout)
    const data = rows.map((r) => ({
      type: r.Type || '',
      totalCount: Number.parseInt(r.TotalCount, 10) || 0,
      active: Number.parseInt(r.Active, 10) || 0,
      sizeFormatted: r.Size || '0B',
      sizeBytes: parseSizeToBytes(r.Size),
      reclaimableFormatted: r.Reclaimable || '0B',
      reclaimableBytes: parseSizeToBytes(String(r.Reclaimable || '').split('(')[0]),
    }))
    cachedDfSummary = { timestamp: Date.now(), data }
    return data
  } catch {
    return cachedDfSummary.data
  }
}

async function fetchDashboardInternal() {
  const engine = await getEngineStatus()
  if (!engine.running) {
    return {
      engine,
      containers: [],
      images: [],
      volumes: [],
      networks: [],
      diskUsage: [],
      timestamp: Date.now(),
    }
  }

  let containers = []
  try {
    containers = await getContainersEnriched()
  } catch {
    containers = lastSuccessfulDashboard?.containers ?? []
  }

  const [imagesRes, volumesRes, networksRes, dfRes] = await Promise.allSettled([
    getImagesEnriched(containers),
    getVolumesEnriched(containers),
    getNetworksEnriched(containers),
    getSystemDfSummary(),
  ])

  const payload = {
    engine,
    containers,
    images: imagesRes.status === 'fulfilled' ? imagesRes.value : lastSuccessfulDashboard?.images ?? [],
    volumes: volumesRes.status === 'fulfilled' ? volumesRes.value : lastSuccessfulDashboard?.volumes ?? [],
    networks: networksRes.status === 'fulfilled' ? networksRes.value : lastSuccessfulDashboard?.networks ?? [],
    diskUsage: dfRes.status === 'fulfilled' ? dfRes.value : lastSuccessfulDashboard?.diskUsage ?? [],
    timestamp: Date.now(),
  }
  lastSuccessfulDashboard = payload
  return payload
}

async function getDashboardPayload() {
  if (dashboardInFlight) return dashboardInFlight
  dashboardInFlight = fetchDashboardInternal().finally(() => {
    dashboardInFlight = null
  })
  return dashboardInFlight
}

function buildContainerRunArgs(body) {
  const args = ['run']
  if (body.detached !== false) args.push('-d')
  if (body.autoRemove) args.push('--rm')
  if (body.name && isValidDockerId(body.name)) args.push('--name', body.name.trim())
  if (body.network && isValidDockerId(body.network)) args.push('--network', body.network.trim())
  if (body.restartPolicy && ['no', 'always', 'unless-stopped', 'on-failure'].includes(body.restartPolicy)) {
    args.push('--restart', body.restartPolicy)
  }
  if (body.cpus && Number(body.cpus) > 0) {
    args.push('--cpus', String(Number(body.cpus)))
  }
  if (body.memory && /^[0-9]+[bkmgBKMG]?$/.test(String(body.memory).trim())) {
    args.push('--memory', String(body.memory).trim())
  }
  if (Array.isArray(body.ports)) {
    for (const p of body.ports) {
      if (p.hostPort && p.containerPort) {
        const proto = p.protocol === 'udp' ? 'udp' : 'tcp'
        args.push('-p', `${String(p.hostPort).trim()}:${String(p.containerPort).trim()}/${proto}`)
      }
    }
  }
  if (Array.isArray(body.volumes)) {
    for (const v of body.volumes) {
      if (v.source && v.target) {
        const mode = v.readOnly ? ':ro' : ''
        args.push('-v', `${String(v.source).trim()}:${String(v.target).trim()}${mode}`)
      }
    }
  }
  if (Array.isArray(body.env)) {
    for (const e of body.env) {
      if (e.key) {
        args.push('-e', `${String(e.key).trim()}=${String(e.value ?? '')}`)
      }
    }
  }
  const image = String(body.image || '').trim()
  if (!image || !isValidDockerId(image)) {
    throw new Error('A valid image name is required')
  }
  args.push(image)
  if (body.command && String(body.command).trim()) {
    const cmdTokens = String(body.command).trim().match(/(?:[^\s"]+|"[^"]*")+/g) || []
    for (const tok of cmdTokens) {
      args.push(tok.replace(/^"|"$/g, ''))
    }
  }
  return args
}

function serveStaticFile(reqPath, res) {
  if (!fs.existsSync(DIST_DIR)) {
    sendJson(res, 404, { error: 'Frontend build not found. Run npm run dev or npm run build.' })
    return
  }

  const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '')
  let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath)

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html')
  }

  const ext = path.extname(filePath).toLowerCase()
  const contentType = MIME_TYPES[ext] || 'application/octet-stream'
  res.writeHead(200, { 'Content-Type': contentType })
  fs.createReadStream(filePath).pipe(res)
}

async function handleApi(req, res, urlObj) {
  const method = req.method || 'GET'
  const pathname = urlObj.pathname

  try {
    // ── Dashboard snapshot ────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/dashboard') {
      const data = await getDashboardPayload()
      return sendJson(res, 200, data)
    }

    // ── Engine Status & Cross-Platform Start / Stop ───────────────────────────
    if (method === 'GET' && pathname === '/api/engine/status') {
      const status = await getEngineStatus()
      return sendJson(res, 200, status)
    }

    if (method === 'POST' && pathname === '/api/engine/start') {
      const result = await startDockerEngine()
      if (result.ok && !result.alreadyRunning) {
        lastEngineStartAttempt = {
          timestamp: Date.now(),
          method: result.method,
          message: result.message,
        }
      }
      return sendJson(res, result.ok ? 200 : 500, result)
    }

    if (method === 'POST' && pathname === '/api/engine/stop') {
      const result = await stopDockerEngine()
      lastEngineStartAttempt = null
      return sendJson(res, result.ok ? 200 : 500, result)
    }

    // ── System / Disk usage / Events ──────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/system/df') {
      const diskUsage = await getSystemDfSummary()
      return sendJson(res, 200, { diskUsage })
    }

    // ── Containers ────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/containers') {
      const containers = await getContainersEnriched()
      return sendJson(res, 200, { containers })
    }

    if (method === 'POST' && pathname === '/api/containers') {
      const body = await readJsonBody(req)
      const args = buildContainerRunArgs(body)
      const { stdout } = await runDocker(args, { timeout: 120000 })
      return sendJson(res, 201, { ok: true, id: stdout.trim() })
    }

    if (method === 'POST' && pathname === '/api/containers/prune') {
      const { stdout } = await runDocker(['container', 'prune', '-f'])
      return sendJson(res, 200, { ok: true, output: stdout.trim() })
    }

    const containerActionMatch = pathname.match(/^\/api\/containers\/([^/]+)\/(start|stop|restart|pause|unpause)$/)
    if (method === 'POST' && containerActionMatch) {
      const id = decodeURIComponent(containerActionMatch[1])
      const action = containerActionMatch[2]
      if (!isValidDockerId(id)) return sendJson(res, 400, { error: 'Invalid container ID' })
      await runDocker([action, id], { timeout: 30000 })
      return sendJson(res, 200, { ok: true, id, action })
    }

    const containerLogsMatch = pathname.match(/^\/api\/containers\/([^/]+)\/logs$/)
    if (method === 'GET' && containerLogsMatch) {
      const id = decodeURIComponent(containerLogsMatch[1])
      if (!isValidDockerId(id)) return sendJson(res, 400, { error: 'Invalid container ID' })
      const tailParam = Number.parseInt(urlObj.searchParams.get('tail') || '250', 10)
      const tail = Number.isFinite(tailParam) ? Math.min(Math.max(tailParam, 10), 2000) : 250
      const timestamps = urlObj.searchParams.get('timestamps') !== 'false'
      const args = ['logs', '--tail', String(tail)]
      if (timestamps) args.push('--timestamps')
      args.push(id)
      const { stdout, stderr } = await runDocker(args, { timeout: 15000 })
      const combined = [stdout, stderr].filter(Boolean).join('\n')
      return sendJson(res, 200, { id, logs: combined })
    }

    const containerInspectMatch = pathname.match(/^\/api\/containers\/([^/]+)\/inspect$/)
    if (method === 'GET' && containerInspectMatch) {
      const id = decodeURIComponent(containerInspectMatch[1])
      if (!isValidDockerId(id)) return sendJson(res, 400, { error: 'Invalid container ID' })
      const { stdout } = await runDocker(['inspect', id])
      const parsed = JSON.parse(stdout)
      return sendJson(res, 200, { inspect: parsed[0] || null })
    }

    const containerMatch = pathname.match(/^\/api\/containers\/([^/]+)$/)
    if (method === 'DELETE' && containerMatch) {
      const id = decodeURIComponent(containerMatch[1])
      if (!isValidDockerId(id)) return sendJson(res, 400, { error: 'Invalid container ID' })
      const force = urlObj.searchParams.get('force') === 'true'
      const removeVolumes = urlObj.searchParams.get('volumes') === 'true'
      const args = ['rm']
      if (force) args.push('-f')
      if (removeVolumes) args.push('-v')
      args.push(id)
      await runDocker(args, { timeout: 25000 })
      return sendJson(res, 200, { ok: true, id })
    }

    // ── Images ────────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/images') {
      const containers = await getContainersEnriched().catch(() => [])
      const images = await getImagesEnriched(containers)
      return sendJson(res, 200, { images })
    }

    if (method === 'POST' && pathname === '/api/images/pull') {
      const body = await readJsonBody(req)
      const ref = String(body.ref || '').trim()
      if (!ref || !isValidDockerId(ref)) {
        return sendJson(res, 400, { error: 'Invalid image reference (e.g. nginx:latest)' })
      }
      const { stdout } = await runDocker(['pull', ref], { timeout: 180000 })
      return sendJson(res, 200, { ok: true, ref, output: stdout.trim() })
    }

    if (method === 'POST' && pathname === '/api/images/prune') {
      const body = await readJsonBody(req).catch(() => ({}))
      const args = ['image', 'prune', '-f']
      if (body.all) args.push('-a')
      const { stdout } = await runDocker(args, { timeout: 60000 })
      return sendJson(res, 200, { ok: true, output: stdout.trim() })
    }

    const imageInspectMatch = pathname.match(/^\/api\/images\/([^/]+)\/inspect$/)
    if (method === 'GET' && imageInspectMatch) {
      const id = decodeURIComponent(imageInspectMatch[1])
      if (!isValidDockerId(id)) return sendJson(res, 400, { error: 'Invalid image ID' })
      const { stdout } = await runDocker(['image', 'inspect', id])
      const parsed = JSON.parse(stdout)
      return sendJson(res, 200, { inspect: parsed[0] || null })
    }

    const imageTagMatch = pathname.match(/^\/api\/images\/([^/]+)\/tag$/)
    if (method === 'POST' && imageTagMatch) {
      const id = decodeURIComponent(imageTagMatch[1])
      const body = await readJsonBody(req)
      const target = String(body.target || '').trim()
      if (!isValidDockerId(id) || !isValidDockerId(target)) {
        return sendJson(res, 400, { error: 'Invalid image ID or target tag' })
      }
      await runDocker(['tag', id, target])
      return sendJson(res, 200, { ok: true, id, target })
    }

    const imageDeleteMatch = pathname.match(/^\/api\/images\/([^/]+)$/)
    if (method === 'DELETE' && imageDeleteMatch) {
      const id = decodeURIComponent(imageDeleteMatch[1])
      if (!isValidDockerId(id)) return sendJson(res, 400, { error: 'Invalid image ID' })
      const force = urlObj.searchParams.get('force') === 'true'
      const args = ['rmi']
      if (force) args.push('-f')
      args.push(id)
      await runDocker(args, { timeout: 30000 })
      return sendJson(res, 200, { ok: true, id })
    }

    // ── Volumes ───────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/volumes') {
      const containers = await getContainersEnriched().catch(() => [])
      const volumes = await getVolumesEnriched(containers)
      return sendJson(res, 200, { volumes })
    }

    if (method === 'POST' && pathname === '/api/volumes') {
      const body = await readJsonBody(req)
      const name = String(body.name || '').trim()
      if (!name || !isValidDockerId(name)) {
        return sendJson(res, 400, { error: 'Valid volume name is required' })
      }
      const args = ['volume', 'create']
      if (body.driver && isValidDockerId(body.driver)) {
        args.push('--driver', String(body.driver).trim())
      }
      if (body.labels && typeof body.labels === 'object') {
        for (const [k, v] of Object.entries(body.labels)) {
          if (k) args.push('--label', `${k}=${v}`)
        }
      }
      args.push(name)
      const { stdout } = await runDocker(args)
      return sendJson(res, 201, { ok: true, name: stdout.trim() })
    }

    if (method === 'POST' && pathname === '/api/volumes/prune') {
      const { stdout } = await runDocker(['volume', 'prune', '-f'])
      return sendJson(res, 200, { ok: true, output: stdout.trim() })
    }

    const volumeDeleteMatch = pathname.match(/^\/api\/volumes\/([^/]+)$/)
    if (method === 'DELETE' && volumeDeleteMatch) {
      const name = decodeURIComponent(volumeDeleteMatch[1])
      if (!isValidDockerId(name)) return sendJson(res, 400, { error: 'Invalid volume name' })
      const force = urlObj.searchParams.get('force') === 'true'
      const args = ['volume', 'rm']
      if (force) args.push('-f')
      args.push(name)
      await runDocker(args)
      return sendJson(res, 200, { ok: true, name })
    }

    // ── Networks ──────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/networks') {
      const containers = await getContainersEnriched().catch(() => [])
      const networks = await getNetworksEnriched(containers)
      return sendJson(res, 200, { networks })
    }

    if (method === 'POST' && pathname === '/api/networks') {
      const body = await readJsonBody(req)
      const name = String(body.name || '').trim()
      if (!name || !isValidDockerId(name)) {
        return sendJson(res, 400, { error: 'Valid network name is required' })
      }
      const args = ['network', 'create']
      if (body.driver && ['bridge', 'overlay', 'macvlan', 'ipvlan', 'none'].includes(body.driver)) {
        args.push('--driver', body.driver)
      }
      if (body.subnet && /^[0-9a-fA-F.:/]+$/.test(String(body.subnet).trim())) {
        args.push('--subnet', String(body.subnet).trim())
      }
      if (body.gateway && /^[0-9a-fA-F.:]+$/.test(String(body.gateway).trim())) {
        args.push('--gateway', String(body.gateway).trim())
      }
      if (body.internal) args.push('--internal')
      if (body.attachable) args.push('--attachable')
      if (body.enableIPv6) args.push('--ipv6')
      args.push(name)
      const { stdout } = await runDocker(args, { timeout: 20000 })
      return sendJson(res, 201, { ok: true, id: stdout.trim(), name })
    }

    if (method === 'POST' && pathname === '/api/networks/prune') {
      const { stdout } = await runDocker(['network', 'prune', '-f'])
      return sendJson(res, 200, { ok: true, output: stdout.trim() })
    }

    const netConnectMatch = pathname.match(/^\/api\/networks\/([^/]+)\/connect$/)
    if (method === 'POST' && netConnectMatch) {
      const netId = decodeURIComponent(netConnectMatch[1])
      const body = await readJsonBody(req)
      const containerId = String(body.containerId || '').trim()
      if (!isValidDockerId(netId) || !isValidDockerId(containerId)) {
        return sendJson(res, 400, { error: 'Invalid network or container ID' })
      }
      const args = ['network', 'connect']
      if (body.ip && /^[0-9a-fA-F.:]+$/.test(String(body.ip).trim())) {
        args.push('--ip', String(body.ip).trim())
      }
      if (body.alias && isValidDockerId(String(body.alias).trim())) {
        args.push('--alias', String(body.alias).trim())
      }
      args.push(netId, containerId)
      await runDocker(args)
      return sendJson(res, 200, { ok: true, netId, containerId })
    }

    const netDisconnectMatch = pathname.match(/^\/api\/networks\/([^/]+)\/disconnect$/)
    if (method === 'POST' && netDisconnectMatch) {
      const netId = decodeURIComponent(netDisconnectMatch[1])
      const body = await readJsonBody(req)
      const containerId = String(body.containerId || '').trim()
      if (!isValidDockerId(netId) || !isValidDockerId(containerId)) {
        return sendJson(res, 400, { error: 'Invalid network or container ID' })
      }
      const args = ['network', 'disconnect']
      if (body.force) args.push('-f')
      args.push(netId, containerId)
      await runDocker(args)
      return sendJson(res, 200, { ok: true, netId, containerId })
    }

    const netDeleteMatch = pathname.match(/^\/api\/networks\/([^/]+)$/)
    if (method === 'DELETE' && netDeleteMatch) {
      const netId = decodeURIComponent(netDeleteMatch[1])
      if (!isValidDockerId(netId)) return sendJson(res, 400, { error: 'Invalid network ID' })
      await runDocker(['network', 'rm', netId])
      return sendJson(res, 200, { ok: true, id: netId })
    }

    return sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` })
  } catch (err) {
    const isOffline = isDaemonUnavailableError(err)
    return sendJson(res, isOffline ? 503 : 500, {
      error: err.message || 'Internal server error',
      daemonUnavailable: isOffline,
    })
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,DELETE,PUT,PATCH,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    })
    res.end()
    return
  }

  const urlObj = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`)
  if (urlObj.pathname.startsWith('/api/')) {
    await handleApi(req, res, urlObj)
    return
  }

  serveStaticFile(urlObj.pathname, res)
})

server.listen(PORT, HOST, () => {
  const hostInfo = getHostInfo()
  console.log(
    `[DockDesk API] listening on http://${HOST}:${PORT} (${hostInfo.platform}/${hostInfo.arch})`
  )
})
