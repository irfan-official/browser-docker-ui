export type PlatformKind = 'windows' | 'macos' | 'linux' | 'other'

export type NavSection =
  | 'overview'
  | 'containers'
  | 'images'
  | 'volumes'
  | 'networks'
  | 'system'

export interface HostInfo {
  platform: PlatformKind
  rawPlatform: string
  arch: string
  release: string
  hostname: string
  cpuCount: number
  cpuModel: string
  totalMemoryBytes: number
  freeMemoryBytes: number
  uptimeSeconds: number
}

export interface RuntimeCandidate {
  kind: string
  label: string
  path: string
}

export interface RuntimeDetection {
  platform: PlatformKind
  detected: boolean
  primary: RuntimeCandidate | null
  candidates: RuntimeCandidate[]
}

export interface EngineInfo {
  serverVersion: string
  operatingSystem: string
  osType: string
  architecture: string
  kernelVersion: string
  cpus: number
  memoryTotalBytes: number
  storageDriver: string
  cgroupDriver: string
  dockerRootDir: string
  containersTotal: number
  containersRunning: number
  containersPaused: number
  containersStopped: number
  imagesCount: number
  name: string
}

export interface EngineStatus {
  running: boolean
  starting: boolean
  cliInstalled: boolean
  cliVersion: string | null
  host: HostInfo
  runtime: RuntimeDetection
  error: string | null
  daemonUnavailable?: boolean
  lastStartAttempt?: {
    timestamp: number
    method: string
    message: string
  } | null
  info: EngineInfo | null
}

export interface PortMapping {
  hostIp: string
  hostPort: number
  containerPort: number
  protocol: string
}

export interface ContainerNetworkAttachment {
  networkId: string
  ipAddress: string
  gateway: string
  macAddress: string
  ipv6Address: string
  aliases: string[]
}

export interface ContainerMount {
  type: string
  name: string
  source: string
  destination: string
  mode: string
  rw: boolean
}

export interface ContainerStats {
  cpuPercent: number
  memUsageBytes: number
  memLimitBytes: number
  memPercent: number
  netRxBytes: number
  netTxBytes: number
  blockReadBytes: number
  blockWriteBytes: number
  pids: number
  computeScore: number
}

export interface ContainerItem {
  id: string
  shortId: string
  name: string
  image: string
  state: 'running' | 'exited' | 'paused' | 'restarting' | 'created' | 'dead' | string
  status: string
  health: string | null
  createdAt: string
  startedAt: string
  finishedAt: string
  command: string
  ports: PortMapping[]
  networks: Record<string, ContainerNetworkAttachment>
  mounts: ContainerMount[]
  envCount: number
  restartPolicy: string
  cpuShares: number
  cpuLimitCores: number
  memoryLimitConfigBytes: number
  stats: ContainerStats
  labels: Record<string, string>
}

export interface ImageItem {
  id: string
  shortId: string
  repository: string
  tag: string
  ref: string
  digest: string
  sizeBytes: number
  sizeFormatted: string
  createdAt: string
  createdSince: string
  inUseCount: number
}

export interface VolumeUsage {
  containerId: string
  containerName: string
  state: string
  destination: string
  rw: boolean
}

export interface VolumeItem {
  name: string
  driver: string
  scope: string
  mountpoint: string
  createdAt: string
  labels: Record<string, string>
  options: Record<string, string>
  sizeBytes: number
  sizeFormatted: string
  links: number
  usedBy: VolumeUsage[]
}

export interface NetworkAttachedContainer {
  id: string
  shortId: string
  name: string
  image: string
  state: string
  ipv4Address: string
  ipv6Address: string
  macAddress: string
  ports: PortMapping[]
  cpuPercent: number
  memUsageBytes: number
}

export interface NetworkItem {
  id: string
  shortId: string
  name: string
  driver: string
  scope: string
  createdAt: string
  internal: boolean
  attachable: boolean
  ingress: boolean
  enableIPv6: boolean
  subnet: string
  gateway: string
  ipamDriver: string
  options: Record<string, string>
  labels: Record<string, string>
  containers: NetworkAttachedContainer[]
  isDefault: boolean
}

export interface DiskUsageItem {
  type: string
  totalCount: number
  active: number
  sizeFormatted: string
  sizeBytes: number
  reclaimableFormatted: string
  reclaimableBytes: number
}

export interface DashboardData {
  engine: EngineStatus
  containers: ContainerItem[]
  images: ImageItem[]
  volumes: VolumeItem[]
  networks: NetworkItem[]
  diskUsage: DiskUsageItem[]
  timestamp: number
}

export interface ResourceSample {
  t: number
  cpuPercent: number
  memUsageBytes: number
  memPercent: number
  netRxBytes: number
  netTxBytes: number
  blockReadBytes: number
  blockWriteBytes: number
}

export interface EngineActionResponse {
  ok: boolean
  alreadyRunning?: boolean
  platform: PlatformKind
  method?: string
  message: string
  attempts?: string[]
}

export interface ToastItem {
  id: string
  kind: 'success' | 'error' | 'info' | 'warning'
  title: string
  message?: string
}

export interface RunContainerPayload {
  image: string
  name?: string
  network?: string
  restartPolicy?: string
  cpus?: string
  memory?: string
  command?: string
  detached?: boolean
  autoRemove?: boolean
  ports: Array<{ hostPort: string; containerPort: string; protocol: 'tcp' | 'udp' }>
  volumes: Array<{ source: string; target: string; readOnly: boolean }>
  env: Array<{ key: string; value: string }>
}

export interface CreateNetworkPayload {
  name: string
  driver: 'bridge' | 'overlay' | 'macvlan' | 'ipvlan' | 'none'
  subnet?: string
  gateway?: string
  internal?: boolean
  attachable?: boolean
  enableIPv6?: boolean
}
