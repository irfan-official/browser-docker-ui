import type {
  ContainerItem,
  DashboardData,
  DiskUsageItem,
  EngineStatus,
  ImageItem,
  NetworkItem,
  VolumeItem,
} from '../types/docker'

const GiB = 1024 ** 3
const MiB = 1024 ** 2

const nowIso = (offsetMs: number) => new Date(Date.now() - offsetMs).toISOString()

function computeScore(cpu: number, memPerc: number, pids: number): number {
  return Math.round(
    Math.min(100, (Math.min(cpu, 400) / 400) * 52 + (memPerc / 100) * 38 + (Math.min(pids, 200) / 200) * 10)
  )
}

export function createDemoDashboard(prev?: DashboardData, baseHost?: EngineStatus['host']): DashboardData {
  const jitter = (base: number, spread: number, min = 0) =>
    Math.max(min, Number((base + (Math.random() - 0.5) * spread).toFixed(2)))

  const prevStats = new Map<string, ContainerItem['stats']>()
  if (prev) {
    for (const c of prev.containers) prevStats.set(c.id, c.stats)
  }

  const host = baseHost ?? {
    platform: 'windows',
    rawPlatform: 'win32',
    arch: 'x64',
    release: '10.0.22631',
    hostname: 'dev-workstation',
    cpuCount: 12,
    cpuModel: 'Modern Multi-Core CPU',
    totalMemoryBytes: 16 * GiB,
    freeMemoryBytes: 7.4 * GiB,
    uptimeSeconds: 184200,
  }

  const memLimit = 8 * GiB

  const containers: ContainerItem[] = [
    {
      id: 'a4c9f8b210de445a9e1f001122334455',
      shortId: 'a4c9f8b210de',
      name: 'edge-proxy',
      image: 'nginx:1.27-alpine',
      state: 'running',
      status: 'Up 3 days (healthy)',
      health: 'healthy',
      createdAt: nowIso(3 * 86400e3),
      startedAt: nowIso(3 * 86400e3),
      finishedAt: '',
      command: 'nginx -g "daemon off;"',
      ports: [
        { hostIp: '0.0.0.0', hostPort: 80, containerPort: 80, protocol: 'tcp' },
        { hostIp: '0.0.0.0', hostPort: 443, containerPort: 443, protocol: 'tcp' },
      ],
      networks: {
        frontend_net: {
          networkId: 'net-frontend',
          ipAddress: '172.20.0.2',
          gateway: '172.20.0.1',
          macAddress: '02:42:ac:14:00:02',
          ipv6Address: '',
          aliases: ['proxy', 'nginx'],
        },
      },
      mounts: [
        { type: 'bind', name: '', source: './nginx/nginx.conf', destination: '/etc/nginx/nginx.conf', mode: 'ro', rw: false },
        { type: 'volume', name: 'tls_certs', source: '/var/lib/docker/volumes/tls_certs/_data', destination: '/etc/letsencrypt', mode: 'rw', rw: true },
      ],
      envCount: 6,
      restartPolicy: 'unless-stopped',
      cpuShares: 1024,
      cpuLimitCores: 1.0,
      memoryLimitConfigBytes: 512 * MiB,
      stats: (() => {
        const cpu = jitter(6.4, 3.2, 1.2)
        const mem = Math.round(jitter(64, 8, 42) * MiB)
        const memPerc = Number(((mem / (512 * MiB)) * 100).toFixed(1))
        const prevNetRx = prevStats.get('a4c9f8b210de445a9e1f001122334455')?.netRxBytes ?? 412 * MiB
        const prevNetTx = prevStats.get('a4c9f8b210de445a9e1f001122334455')?.netTxBytes ?? 388 * MiB
        return {
          cpuPercent: cpu,
          memUsageBytes: mem,
          memLimitBytes: 512 * MiB,
          memPercent: memPerc,
          netRxBytes: prevNetRx + Math.round(Math.random() * 160 * 1024),
          netTxBytes: prevNetTx + Math.round(Math.random() * 145 * 1024),
          blockReadBytes: 28 * MiB,
          blockWriteBytes: 12 * MiB,
          pids: 9,
          computeScore: computeScore(cpu, memPerc, 9),
        }
      })(),
      labels: { 'com.docker.compose.service': 'proxy', tier: 'edge' },
    },
    {
      id: 'b8d1e7f932ca88101122334455667788',
      shortId: 'b8d1e7f932ca',
      name: 'web-dashboard',
      image: 'ghcr.io/acme/web-ui:2.4.0',
      state: 'running',
      status: 'Up 2 days (healthy)',
      health: 'healthy',
      createdAt: nowIso(2 * 86400e3),
      startedAt: nowIso(2 * 86400e3),
      finishedAt: '',
      command: 'node dist/server.js',
      ports: [{ hostIp: '0.0.0.0', hostPort: 3000, containerPort: 3000, protocol: 'tcp' }],
      networks: {
        frontend_net: {
          networkId: 'net-frontend',
          ipAddress: '172.20.0.3',
          gateway: '172.20.0.1',
          macAddress: '02:42:ac:14:00:03',
          ipv6Address: '',
          aliases: ['web'],
        },
        backend_net: {
          networkId: 'net-backend',
          ipAddress: '172.21.0.2',
          gateway: '172.21.0.1',
          macAddress: '02:42:ac:15:00:02',
          ipv6Address: '',
          aliases: ['web-ui'],
        },
      },
      mounts: [],
      envCount: 14,
      restartPolicy: 'always',
      cpuShares: 1024,
      cpuLimitCores: 2.0,
      memoryLimitConfigBytes: 1 * GiB,
      stats: (() => {
        const cpu = jitter(22.8, 12.0, 5.4)
        const mem = Math.round(jitter(368, 28, 290) * MiB)
        const memPerc = Number(((mem / GiB) * 100).toFixed(1))
        const prevNetRx = prevStats.get('b8d1e7f932ca88101122334455667788')?.netRxBytes ?? 186 * MiB
        const prevNetTx = prevStats.get('b8d1e7f932ca88101122334455667788')?.netTxBytes ?? 242 * MiB
        return {
          cpuPercent: cpu,
          memUsageBytes: mem,
          memLimitBytes: GiB,
          memPercent: memPerc,
          netRxBytes: prevNetRx + Math.round(Math.random() * 220 * 1024),
          netTxBytes: prevNetTx + Math.round(Math.random() * 290 * 1024),
          blockReadBytes: 96 * MiB,
          blockWriteBytes: 34 * MiB,
          pids: 26,
          computeScore: computeScore(cpu, memPerc, 26),
        }
      })(),
      labels: { 'com.docker.compose.service': 'web', tier: 'frontend' },
    },
    {
      id: 'c3f4a19e882b1234567890abcdef1122',
      shortId: 'c3f4a19e882b',
      name: 'api-gateway',
      image: 'ghcr.io/acme/api:4.1.2',
      state: 'running',
      status: 'Up 2 days (healthy)',
      health: 'healthy',
      createdAt: nowIso(2 * 86400e3),
      startedAt: nowIso(2 * 86400e3),
      finishedAt: '',
      command: 'python -m uvicorn app.main:app --host 0.0.0.0 --port 8000',
      ports: [{ hostIp: '0.0.0.0', hostPort: 8000, containerPort: 8000, protocol: 'tcp' }],
      networks: {
        frontend_net: {
          networkId: 'net-frontend',
          ipAddress: '172.20.0.4',
          gateway: '172.20.0.1',
          macAddress: '02:42:ac:14:00:04',
          ipv6Address: '',
          aliases: ['api'],
        },
        backend_net: {
          networkId: 'net-backend',
          ipAddress: '172.21.0.3',
          gateway: '172.21.0.1',
          macAddress: '02:42:ac:15:00:03',
          ipv6Address: '',
          aliases: ['api-gateway'],
        },
      },
      mounts: [
        { type: 'volume', name: 'api_uploads', source: '/var/lib/docker/volumes/api_uploads/_data', destination: '/app/uploads', mode: 'rw', rw: true },
      ],
      envCount: 22,
      restartPolicy: 'unless-stopped',
      cpuShares: 2048,
      cpuLimitCores: 4.0,
      memoryLimitConfigBytes: 2 * GiB,
      stats: (() => {
        const cpu = jitter(48.5, 18.0, 14.0)
        const mem = Math.round(jitter(890, 48, 760) * MiB)
        const memPerc = Number(((mem / (2 * GiB)) * 100).toFixed(1))
        const prevNetRx = prevStats.get('c3f4a19e882b1234567890abcdef1122')?.netRxBytes ?? 924 * MiB
        const prevNetTx = prevStats.get('c3f4a19e882b1234567890abcdef1122')?.netTxBytes ?? 842 * MiB
        return {
          cpuPercent: cpu,
          memUsageBytes: mem,
          memLimitBytes: 2 * GiB,
          memPercent: memPerc,
          netRxBytes: prevNetRx + Math.round(Math.random() * 520 * 1024),
          netTxBytes: prevNetTx + Math.round(Math.random() * 480 * 1024),
          blockReadBytes: 420 * MiB,
          blockWriteBytes: 318 * MiB,
          pids: 54,
          computeScore: computeScore(cpu, memPerc, 54),
        }
      })(),
      labels: { 'com.docker.compose.service': 'api', tier: 'backend' },
    },
    {
      id: 'd7a2b56c449f2233445566778899aabb',
      shortId: 'd7a2b56c449f',
      name: 'postgres-primary',
      image: 'postgres:16-alpine',
      state: 'running',
      status: 'Up 5 days (healthy)',
      health: 'healthy',
      createdAt: nowIso(5 * 86400e3),
      startedAt: nowIso(5 * 86400e3),
      finishedAt: '',
      command: 'postgres -c max_connections=200',
      ports: [{ hostIp: '127.0.0.1', hostPort: 5432, containerPort: 5432, protocol: 'tcp' }],
      networks: {
        backend_net: {
          networkId: 'net-backend',
          ipAddress: '172.21.0.4',
          gateway: '172.21.0.1',
          macAddress: '02:42:ac:15:00:04',
          ipv6Address: '',
          aliases: ['db', 'postgres'],
        },
        observability_net: {
          networkId: 'net-obs',
          ipAddress: '172.22.0.2',
          gateway: '172.22.0.1',
          macAddress: '02:42:ac:16:00:02',
          ipv6Address: '',
          aliases: ['pg-metrics'],
        },
      },
      mounts: [
        { type: 'volume', name: 'pg_data_prod', source: '/var/lib/docker/volumes/pg_data_prod/_data', destination: '/var/lib/postgresql/data', mode: 'rw', rw: true },
      ],
      envCount: 9,
      restartPolicy: 'always',
      cpuShares: 2048,
      cpuLimitCores: 2.0,
      memoryLimitConfigBytes: 2 * GiB,
      stats: (() => {
        const cpu = jitter(18.2, 8.5, 4.0)
        const mem = Math.round(jitter(1120, 35, 980) * MiB)
        const memPerc = Number(((mem / (2 * GiB)) * 100).toFixed(1))
        const prevNetRx = prevStats.get('d7a2b56c449f2233445566778899aabb')?.netRxBytes ?? 680 * MiB
        const prevNetTx = prevStats.get('d7a2b56c449f2233445566778899aabb')?.netTxBytes ?? 1.4 * GiB
        return {
          cpuPercent: cpu,
          memUsageBytes: mem,
          memLimitBytes: 2 * GiB,
          memPercent: memPerc,
          netRxBytes: prevNetRx + Math.round(Math.random() * 280 * 1024),
          netTxBytes: prevNetTx + Math.round(Math.random() * 440 * 1024),
          blockReadBytes: 2.8 * GiB,
          blockWriteBytes: 1.9 * GiB,
          pids: 38,
          computeScore: computeScore(cpu, memPerc, 38),
        }
      })(),
      labels: { 'com.docker.compose.service': 'postgres', tier: 'data' },
    },
    {
      id: 'e5c8d11277ab33445566778899ccdd00',
      shortId: 'e5c8d11277ab',
      name: 'redis-cache',
      image: 'redis:7.4-alpine',
      state: 'running',
      status: 'Up 5 days (healthy)',
      health: 'healthy',
      createdAt: nowIso(5 * 86400e3),
      startedAt: nowIso(5 * 86400e3),
      finishedAt: '',
      command: 'redis-server --appendonly yes',
      ports: [{ hostIp: '127.0.0.1', hostPort: 6379, containerPort: 6379, protocol: 'tcp' }],
      networks: {
        backend_net: {
          networkId: 'net-backend',
          ipAddress: '172.21.0.5',
          gateway: '172.21.0.1',
          macAddress: '02:42:ac:15:00:05',
          ipv6Address: '',
          aliases: ['redis', 'cache'],
        },
      },
      mounts: [
        { type: 'volume', name: 'redis_aof_data', source: '/var/lib/docker/volumes/redis_aof_data/_data', destination: '/data', mode: 'rw', rw: true },
      ],
      envCount: 4,
      restartPolicy: 'always',
      cpuShares: 512,
      cpuLimitCores: 1.0,
      memoryLimitConfigBytes: 512 * MiB,
      stats: (() => {
        const cpu = jitter(4.6, 2.5, 0.8)
        const mem = Math.round(jitter(148, 12, 110) * MiB)
        const memPerc = Number(((mem / (512 * MiB)) * 100).toFixed(1))
        const prevNetRx = prevStats.get('e5c8d11277ab33445566778899ccdd00')?.netRxBytes ?? 312 * MiB
        const prevNetTx = prevStats.get('e5c8d11277ab33445566778899ccdd00')?.netTxBytes ?? 308 * MiB
        return {
          cpuPercent: cpu,
          memUsageBytes: mem,
          memLimitBytes: 512 * MiB,
          memPercent: memPerc,
          netRxBytes: prevNetRx + Math.round(Math.random() * 190 * 1024),
          netTxBytes: prevNetTx + Math.round(Math.random() * 185 * 1024),
          blockReadBytes: 18 * MiB,
          blockWriteBytes: 240 * MiB,
          pids: 6,
          computeScore: computeScore(cpu, memPerc, 6),
        }
      })(),
      labels: { 'com.docker.compose.service': 'redis', tier: 'cache' },
    },
    {
      id: 'f1b9e22344cd445566778899ddeeff11',
      shortId: 'f1b9e22344cd',
      name: 'grafana-obs',
      image: 'grafana/grafana:11.3',
      state: 'running',
      status: 'Up 18 hours',
      health: null,
      createdAt: nowIso(18 * 3600e3),
      startedAt: nowIso(18 * 3600e3),
      finishedAt: '',
      command: '/run.sh',
      ports: [{ hostIp: '0.0.0.0', hostPort: 3001, containerPort: 3000, protocol: 'tcp' }],
      networks: {
        observability_net: {
          networkId: 'net-obs',
          ipAddress: '172.22.0.3',
          gateway: '172.22.0.1',
          macAddress: '02:42:ac:16:00:03',
          ipv6Address: '',
          aliases: ['grafana'],
        },
      },
      mounts: [
        { type: 'volume', name: 'grafana_storage', source: '/var/lib/docker/volumes/grafana_storage/_data', destination: '/var/lib/grafana', mode: 'rw', rw: true },
      ],
      envCount: 11,
      restartPolicy: 'unless-stopped',
      cpuShares: 512,
      cpuLimitCores: 1.0,
      memoryLimitConfigBytes: 1 * GiB,
      stats: (() => {
        const cpu = jitter(8.9, 4.1, 2.0)
        const mem = Math.round(jitter(245, 22, 180) * MiB)
        const memPerc = Number(((mem / GiB) * 100).toFixed(1))
        return {
          cpuPercent: cpu,
          memUsageBytes: mem,
          memLimitBytes: GiB,
          memPercent: memPerc,
          netRxBytes: 86 * MiB,
          netTxBytes: 124 * MiB,
          blockReadBytes: 112 * MiB,
          blockWriteBytes: 42 * MiB,
          pids: 21,
          computeScore: computeScore(cpu, memPerc, 21),
        }
      })(),
      labels: { 'com.docker.compose.service': 'grafana', tier: 'monitoring' },
    },
    {
      id: '90ac332177fe556677889900aabbcc22',
      shortId: '90ac332177fe',
      name: 'batch-worker',
      image: 'python:3.12-slim',
      state: 'paused',
      status: 'Up 6 hours (Paused)',
      health: null,
      createdAt: nowIso(6 * 3600e3),
      startedAt: nowIso(6 * 3600e3),
      finishedAt: '',
      command: 'python worker.py --concurrency=4',
      ports: [],
      networks: {
        backend_net: {
          networkId: 'net-backend',
          ipAddress: '172.21.0.6',
          gateway: '172.21.0.1',
          macAddress: '02:42:ac:15:00:06',
          ipv6Address: '',
          aliases: ['worker'],
        },
      },
      mounts: [],
      envCount: 8,
      restartPolicy: 'no',
      cpuShares: 512,
      cpuLimitCores: 2.0,
      memoryLimitConfigBytes: 1 * GiB,
      stats: {
        cpuPercent: 0,
        memUsageBytes: 162 * MiB,
        memLimitBytes: GiB,
        memPercent: 15.8,
        netRxBytes: 14 * MiB,
        netTxBytes: 9 * MiB,
        blockReadBytes: 48 * MiB,
        blockWriteBytes: 16 * MiB,
        pids: 12,
        computeScore: 6,
      },
      labels: { tier: 'worker' },
    },
    {
      id: '12ef998811aa667788990011223344ff',
      shortId: '12ef998811aa',
      name: 'db-migrator',
      image: 'flyway/flyway:10',
      state: 'exited',
      status: 'Exited (0) 2 days ago',
      health: null,
      createdAt: nowIso(2 * 86400e3),
      startedAt: nowIso(2 * 86400e3),
      finishedAt: nowIso(2 * 86400e3 - 15000),
      command: 'migrate -url=jdbc:postgresql://db:5432/app',
      ports: [],
      networks: {
        bridge: {
          networkId: 'net-bridge',
          ipAddress: '',
          gateway: '',
          macAddress: '',
          ipv6Address: '',
          aliases: [],
        },
      },
      mounts: [],
      envCount: 5,
      restartPolicy: 'no',
      cpuShares: 1024,
      cpuLimitCores: 0,
      memoryLimitConfigBytes: 0,
      stats: {
        cpuPercent: 0,
        memUsageBytes: 0,
        memLimitBytes: 0,
        memPercent: 0,
        netRxBytes: 0,
        netTxBytes: 0,
        blockReadBytes: 0,
        blockWriteBytes: 0,
        pids: 0,
        computeScore: 0,
      },
      labels: { tier: 'job' },
    },
  ]

  const images: ImageItem[] = [
    { id: 'sha256:aaa111', shortId: 'aaa111222333', repository: 'ghcr.io/acme/api', tag: '4.1.2', ref: 'ghcr.io/acme/api:4.1.2', digest: 'sha256:88fa...', sizeBytes: 486 * MiB, sizeFormatted: '486MB', createdAt: nowIso(4 * 86400e3), createdSince: '4 days ago', inUseCount: 1 },
    { id: 'sha256:bbb222', shortId: 'bbb222333444', repository: 'ghcr.io/acme/web-ui', tag: '2.4.0', ref: 'ghcr.io/acme/web-ui:2.4.0', digest: 'sha256:31bc...', sizeBytes: 318 * MiB, sizeFormatted: '318MB', createdAt: nowIso(5 * 86400e3), createdSince: '5 days ago', inUseCount: 1 },
    { id: 'sha256:ccc333', shortId: 'ccc333444555', repository: 'grafana/grafana', tag: '11.3', ref: 'grafana/grafana:11.3', digest: 'sha256:72de...', sizeBytes: 512 * MiB, sizeFormatted: '512MB', createdAt: nowIso(12 * 86400e3), createdSince: '12 days ago', inUseCount: 1 },
    { id: 'sha256:ddd444', shortId: 'ddd444555666', repository: 'postgres', tag: '16-alpine', ref: 'postgres:16-alpine', digest: 'sha256:19aa...', sizeBytes: 244 * MiB, sizeFormatted: '244MB', createdAt: nowIso(18 * 86400e3), createdSince: '2 weeks ago', inUseCount: 1 },
    { id: 'sha256:eee555', shortId: 'eee555666777', repository: 'nginx', tag: '1.27-alpine', ref: 'nginx:1.27-alpine', digest: 'sha256:44fe...', sizeBytes: 48 * MiB, sizeFormatted: '48MB', createdAt: nowIso(21 * 86400e3), createdSince: '3 weeks ago', inUseCount: 1 },
    { id: 'sha256:fff666', shortId: 'fff666777888', repository: 'redis', tag: '7.4-alpine', ref: 'redis:7.4-alpine', digest: 'sha256:65cd...', sizeBytes: 41 * MiB, sizeFormatted: '41MB', createdAt: nowIso(25 * 86400e3), createdSince: '3 weeks ago', inUseCount: 1 },
    { id: 'sha256:999888', shortId: '999888777666', repository: 'python', tag: '3.12-slim', ref: 'python:3.12-slim', digest: 'sha256:91ab...', sizeBytes: 132 * MiB, sizeFormatted: '132MB', createdAt: nowIso(30 * 86400e3), createdSince: '1 month ago', inUseCount: 1 },
    { id: 'sha256:777666', shortId: '777666555444', repository: 'flyway/flyway', tag: '10', ref: 'flyway/flyway:10', digest: 'sha256:20dd...', sizeBytes: 396 * MiB, sizeFormatted: '396MB', createdAt: nowIso(40 * 86400e3), createdSince: '1 month ago', inUseCount: 1 },
    { id: 'sha256:555444', shortId: '555444333222', repository: '<none>', tag: '<none>', ref: '<none>', digest: '', sizeBytes: 184 * MiB, sizeFormatted: '184MB', createdAt: nowIso(9 * 86400e3), createdSince: '9 days ago', inUseCount: 0 },
  ]

  const volumes: VolumeItem[] = [
    {
      name: 'pg_data_prod',
      driver: 'local',
      scope: 'local',
      mountpoint: '/var/lib/docker/volumes/pg_data_prod/_data',
      createdAt: nowIso(14 * 86400e3),
      labels: { env: 'local-prod', backup: 'daily' },
      options: {},
      sizeBytes: 1.84 * GiB,
      sizeFormatted: '1.84GB',
      links: 1,
      usedBy: [{ containerId: 'd7a2b56c449f', containerName: 'postgres-primary', state: 'running', destination: '/var/lib/postgresql/data', rw: true }],
    },
    {
      name: 'api_uploads',
      driver: 'local',
      scope: 'local',
      mountpoint: '/var/lib/docker/volumes/api_uploads/_data',
      createdAt: nowIso(10 * 86400e3),
      labels: { service: 'api' },
      options: {},
      sizeBytes: 428 * MiB,
      sizeFormatted: '428MB',
      links: 1,
      usedBy: [{ containerId: 'c3f4a19e882b', containerName: 'api-gateway', state: 'running', destination: '/app/uploads', rw: true }],
    },
    {
      name: 'redis_aof_data',
      driver: 'local',
      scope: 'local',
      mountpoint: '/var/lib/docker/volumes/redis_aof_data/_data',
      createdAt: nowIso(14 * 86400e3),
      labels: { service: 'redis' },
      options: {},
      sizeBytes: 94 * MiB,
      sizeFormatted: '94MB',
      links: 1,
      usedBy: [{ containerId: 'e5c8d11277ab', containerName: 'redis-cache', state: 'running', destination: '/data', rw: true }],
    },
    {
      name: 'grafana_storage',
      driver: 'local',
      scope: 'local',
      mountpoint: '/var/lib/docker/volumes/grafana_storage/_data',
      createdAt: nowIso(7 * 86400e3),
      labels: { service: 'grafana' },
      options: {},
      sizeBytes: 156 * MiB,
      sizeFormatted: '156MB',
      links: 1,
      usedBy: [{ containerId: 'f1b9e22344cd', containerName: 'grafana-obs', state: 'running', destination: '/var/lib/grafana', rw: true }],
    },
    {
      name: 'tls_certs',
      driver: 'local',
      scope: 'local',
      mountpoint: '/var/lib/docker/volumes/tls_certs/_data',
      createdAt: nowIso(30 * 86400e3),
      labels: { service: 'proxy' },
      options: {},
      sizeBytes: 12 * MiB,
      sizeFormatted: '12MB',
      links: 1,
      usedBy: [{ containerId: 'a4c9f8b210de', containerName: 'edge-proxy', state: 'running', destination: '/etc/letsencrypt', rw: true }],
    },
    {
      name: 'old_cache_scratch',
      driver: 'local',
      scope: 'local',
      mountpoint: '/var/lib/docker/volumes/old_cache_scratch/_data',
      createdAt: nowIso(45 * 86400e3),
      labels: {},
      options: {},
      sizeBytes: 312 * MiB,
      sizeFormatted: '312MB',
      links: 0,
      usedBy: [],
    },
  ]

  const networks: NetworkItem[] = [
    {
      id: 'net-frontend',
      shortId: '7f1a2b3c4d5e',
      name: 'frontend_net',
      driver: 'bridge',
      scope: 'local',
      createdAt: nowIso(14 * 86400e3),
      internal: false,
      attachable: true,
      ingress: false,
      enableIPv6: false,
      subnet: '172.20.0.0/16',
      gateway: '172.20.0.1',
      ipamDriver: 'default',
      options: {},
      labels: { tier: 'public' },
      isDefault: false,
      containers: ['edge-proxy', 'web-dashboard', 'api-gateway'].map((n) => {
        const c = containers.find((x) => x.name === n)!
        const att = c.networks.frontend_net
        return {
          id: c.id,
          shortId: c.shortId,
          name: c.name,
          image: c.image,
          state: c.state,
          ipv4Address: `${att.ipAddress}/16`,
          ipv6Address: '',
          macAddress: att.macAddress,
          ports: c.ports,
          cpuPercent: c.stats.cpuPercent,
          memUsageBytes: c.stats.memUsageBytes,
        }
      }),
    },
    {
      id: 'net-backend',
      shortId: '8c2b3d4e5f6a',
      name: 'backend_net',
      driver: 'bridge',
      scope: 'local',
      createdAt: nowIso(14 * 86400e3),
      internal: true,
      attachable: true,
      ingress: false,
      enableIPv6: false,
      subnet: '172.21.0.0/16',
      gateway: '172.21.0.1',
      ipamDriver: 'default',
      options: {},
      labels: { tier: 'private' },
      isDefault: false,
      containers: ['web-dashboard', 'api-gateway', 'postgres-primary', 'redis-cache', 'batch-worker'].map((n) => {
        const c = containers.find((x) => x.name === n)!
        const att = c.networks.backend_net
        return {
          id: c.id,
          shortId: c.shortId,
          name: c.name,
          image: c.image,
          state: c.state,
          ipv4Address: `${att.ipAddress}/16`,
          ipv6Address: '',
          macAddress: att.macAddress,
          ports: c.ports,
          cpuPercent: c.stats.cpuPercent,
          memUsageBytes: c.stats.memUsageBytes,
        }
      }),
    },
    {
      id: 'net-obs',
      shortId: '9d3c4e5f6a7b',
      name: 'observability_net',
      driver: 'bridge',
      scope: 'local',
      createdAt: nowIso(7 * 86400e3),
      internal: false,
      attachable: true,
      ingress: false,
      enableIPv6: false,
      subnet: '172.22.0.0/16',
      gateway: '172.22.0.1',
      ipamDriver: 'default',
      options: {},
      labels: { tier: 'monitoring' },
      isDefault: false,
      containers: ['postgres-primary', 'grafana-obs'].map((n) => {
        const c = containers.find((x) => x.name === n)!
        const att = c.networks.observability_net
        return {
          id: c.id,
          shortId: c.shortId,
          name: c.name,
          image: c.image,
          state: c.state,
          ipv4Address: `${att.ipAddress}/16`,
          ipv6Address: '',
          macAddress: att.macAddress,
          ports: c.ports,
          cpuPercent: c.stats.cpuPercent,
          memUsageBytes: c.stats.memUsageBytes,
        }
      }),
    },
    {
      id: 'net-bridge',
      shortId: '0a1b2c3d4e5f',
      name: 'bridge',
      driver: 'bridge',
      scope: 'local',
      createdAt: nowIso(60 * 86400e3),
      internal: false,
      attachable: false,
      ingress: false,
      enableIPv6: false,
      subnet: '172.17.0.0/16',
      gateway: '172.17.0.1',
      ipamDriver: 'default',
      options: {},
      labels: {},
      isDefault: true,
      containers: [],
    },
    {
      id: 'net-host',
      shortId: '1b2c3d4e5f60',
      name: 'host',
      driver: 'host',
      scope: 'local',
      createdAt: nowIso(60 * 86400e3),
      internal: false,
      attachable: false,
      ingress: false,
      enableIPv6: false,
      subnet: '',
      gateway: '',
      ipamDriver: 'default',
      options: {},
      labels: {},
      isDefault: true,
      containers: [],
    },
    {
      id: 'net-none',
      shortId: '2c3d4e5f6071',
      name: 'none',
      driver: 'null',
      scope: 'local',
      createdAt: nowIso(60 * 86400e3),
      internal: false,
      attachable: false,
      ingress: false,
      enableIPv6: false,
      subnet: '',
      gateway: '',
      ipamDriver: 'default',
      options: {},
      labels: {},
      isDefault: true,
      containers: [],
    },
  ]

  const diskUsage: DiskUsageItem[] = [
    { type: 'Images', totalCount: images.length, active: 8, sizeFormatted: '2.36 GB', sizeBytes: 2.36 * GiB, reclaimableFormatted: '184 MB (7%)', reclaimableBytes: 184 * MiB },
    { type: 'Containers', totalCount: containers.length, active: 6, sizeFormatted: '412 MB', sizeBytes: 412 * MiB, reclaimableFormatted: '68 MB (16%)', reclaimableBytes: 68 * MiB },
    { type: 'Local Volumes', totalCount: volumes.length, active: 5, sizeFormatted: '2.84 GB', sizeBytes: 2.84 * GiB, reclaimableFormatted: '312 MB (11%)', reclaimableBytes: 312 * MiB },
    { type: 'Build Cache', totalCount: 24, active: 0, sizeFormatted: '1.18 GB', sizeBytes: 1.18 * GiB, reclaimableFormatted: '1.18 GB (100%)', reclaimableBytes: 1.18 * GiB },
  ]

  const engine: EngineStatus = {
    running: true,
    starting: false,
    cliInstalled: true,
    cliVersion: 'Docker version 29.1.3 (Demo Mode)',
    host,
    runtime: {
      platform: host.platform,
      detected: true,
      primary: {
        kind: 'docker-desktop',
        label: 'Docker Desktop',
        path: host.platform === 'macos' ? '/Applications/Docker.app' : 'C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe',
      },
      candidates: [],
    },
    error: null,
    info: {
      serverVersion: '29.1.3',
      operatingSystem: 'Docker Desktop (Sample Preview)',
      osType: 'linux',
      architecture: host.arch,
      kernelVersion: '6.10.14-linuxkit',
      cpus: Math.max(4, host.cpuCount - 2),
      memoryTotalBytes: memLimit,
      storageDriver: 'overlayfs',
      cgroupDriver: 'cgroupfs',
      dockerRootDir: '/var/lib/docker',
      containersTotal: containers.length,
      containersRunning: containers.filter((c) => c.state === 'running').length,
      containersPaused: containers.filter((c) => c.state === 'paused').length,
      containersStopped: containers.filter((c) => c.state === 'exited').length,
      imagesCount: images.length,
      name: 'docker-desktop',
    },
  }

  return {
    engine,
    containers,
    images,
    volumes,
    networks,
    diskUsage,
    timestamp: Date.now(),
  }
}

export function getDemoLogs(name: string): string {
  const ts = (s: number) => new Date(Date.now() - s * 1000).toISOString()
  return [
    `${ts(140)} [INFO] ${name} initializing runtime configuration...`,
    `${ts(136)} [INFO] Connected to internal DNS resolver (127.0.0.11:53)`,
    `${ts(128)} [INFO] Healthcheck probe registered (interval=15s, timeout=3s)`,
    `${ts(110)} [INFO] Listening for incoming traffic on assigned interface`,
    `${ts(92)}  [OK]   GET /healthz 200 1.4ms`,
    `${ts(64)}  [OK]   Worker pool synchronized (active threads healthy)`,
    `${ts(41)}  [INFO] Telemetry flush completed — 0 dropped frames`,
    `${ts(22)}  [OK]   GET /healthz 200 1.1ms`,
    `${ts(9)}   [WARN] Sample preview mode active — start Docker Engine for live container logs`,
  ].join('\n')
}
