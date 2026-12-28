import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * Run a command safely without shell interpolation.
 */
export function runCmd(cmd, args = [], options = {}) {
  const timeout = options.timeout ?? 25000
  const maxBuffer = options.maxBuffer ?? 20 * 1024 * 1024
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      {
        timeout,
        maxBuffer,
        windowsHide: true,
        env: options.env ?? process.env,
      },
      (error, stdout, stderr) => {
        if (error) {
          const err = new Error(
            (stderr || stdout || error.message || 'Command failed').trim()
          )
          err.code = error.code
          err.stderr = stderr?.trim() ?? ''
          err.stdout = stdout?.trim() ?? ''
          err.killed = Boolean(error.killed)
          reject(err)
          return
        }
        resolve({
          stdout: stdout ?? '',
          stderr: stderr ?? '',
        })
      }
    )
  })
}

export function runDocker(args, options = {}) {
  return runCmd('docker', args, options)
}

/**
 * Parse newline-delimited JSON objects from docker --format '{{json .}}'.
 */
export function parseJsonLines(output) {
  if (!output) return []
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line)
      } catch {
        return null
      }
    })
    .filter(Boolean)
}

const SIZE_UNITS = {
  b: 1,
  kb: 1e3,
  kib: 1024,
  mb: 1e6,
  mib: 1024 ** 2,
  gb: 1e9,
  gib: 1024 ** 3,
  tb: 1e12,
  tib: 1024 ** 4,
  pb: 1e15,
  pib: 1024 ** 5,
}

/**
 * Convert strings like "128.4MiB", "2.1GB", "450kB", "0B" to bytes.
 */
export function parseSizeToBytes(raw) {
  if (!raw || typeof raw !== 'string') return 0
  const cleaned = raw.trim().replace(/\s*\(virtual.*\)$/i, '')
  const match = cleaned.match(/^([\d.,]+)\s*([a-zA-Z]+)?$/)
  if (!match) return 0
  const num = Number.parseFloat(match[1].replace(/,/g, ''))
  if (!Number.isFinite(num)) return 0
  const unit = (match[2] ?? 'b').toLowerCase()
  const multiplier = SIZE_UNITS[unit] ?? 1
  return Math.round(num * multiplier)
}

export function parsePercent(raw) {
  if (!raw || typeof raw !== 'string') return 0
  const num = Number.parseFloat(raw.replace('%', '').trim())
  return Number.isFinite(num) ? num : 0
}

export function parsePairSizes(raw) {
  if (!raw || typeof raw !== 'string') return { left: 0, right: 0 }
  const parts = raw.split('/')
  if (parts.length < 2) return { left: 0, right: 0 }
  return {
    left: parseSizeToBytes(parts[0]),
    right: parseSizeToBytes(parts[1]),
  }
}

export function getPlatformKind() {
  switch (process.platform) {
    case 'win32':
      return 'windows'
    case 'darwin':
      return 'macos'
    case 'linux':
      return 'linux'
    default:
      return 'other'
  }
}

export function getHostInfo() {
  const cpus = os.cpus()
  return {
    platform: getPlatformKind(),
    rawPlatform: process.platform,
    arch: os.arch(),
    release: os.release(),
    hostname: os.hostname(),
    cpuCount: cpus.length || 1,
    cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
    totalMemoryBytes: os.totalmem(),
    freeMemoryBytes: os.freemem(),
    uptimeSeconds: Math.round(os.uptime()),
  }
}

/**
 * Find installed Docker Desktop / runtime binaries on Windows, macOS, and Linux.
 */
export function detectDockerRuntime() {
  const platform = getPlatformKind()
  const candidates = []

  if (platform === 'windows') {
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files'
    const programFilesX86 =
      process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
    const localAppData =
      process.env.LocalAppData || path.join(os.homedir(), 'AppData', 'Local')

    const paths = [
      path.join(programFiles, 'Docker', 'Docker', 'Docker Desktop.exe'),
      path.join(programFilesX86, 'Docker', 'Docker', 'Docker Desktop.exe'),
      path.join(localAppData, 'Docker', 'Docker Desktop.exe'),
      path.join(localAppData, 'Programs', 'Docker', 'Docker Desktop.exe'),
    ]
    for (const p of paths) {
      if (fs.existsSync(p)) {
        candidates.push({ kind: 'docker-desktop', label: 'Docker Desktop', path: p })
      }
    }
  } else if (platform === 'macos') {
    const macApps = [
      { kind: 'docker-desktop', label: 'Docker Desktop', path: '/Applications/Docker.app' },
      {
        kind: 'docker-desktop',
        label: 'Docker Desktop',
        path: path.join(os.homedir(), 'Applications', 'Docker.app'),
      },
      { kind: 'orbstack', label: 'OrbStack', path: '/Applications/OrbStack.app' },
      {
        kind: 'rancher-desktop',
        label: 'Rancher Desktop',
        path: '/Applications/Rancher Desktop.app',
      },
    ]
    for (const app of macApps) {
      if (fs.existsSync(app.path)) candidates.push(app)
    }
  } else if (platform === 'linux') {
    const linuxPaths = [
      { kind: 'docker-desktop', label: 'Docker Desktop', path: '/opt/docker-desktop/bin/docker-desktop' },
      { kind: 'docker-daemon', label: 'dockerd', path: '/usr/bin/dockerd' },
    ]
    for (const item of linuxPaths) {
      if (fs.existsSync(item.path)) candidates.push(item)
    }
  }

  return {
    platform,
    detected: candidates.length > 0,
    primary: candidates[0] ?? null,
    candidates,
  }
}

function spawnDetached(command, args = []) {
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(command, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      })
      child.once('error', reject)
      child.once('spawn', () => {
        child.unref()
        resolve(true)
      })
    } catch (err) {
      reject(err)
    }
  })
}

/**
 * Start Docker Engine cross-platform (Windows, macOS, Linux).
 */
export async function startDockerEngine() {
  const platform = getPlatformKind()
  const runtime = detectDockerRuntime()
  const attempts = []

  // First check if already running
  try {
    await runDocker(['info', '--format', '{{.ServerVersion}}'], { timeout: 6000 })
    return {
      ok: true,
      alreadyRunning: true,
      platform,
      method: 'already-running',
      message: 'Docker Engine is already running.',
      attempts,
    }
  } catch {
    // Not running — proceed to start
  }

  if (platform === 'windows') {
    // 1. Launch Docker Desktop executable directly if found
    const desktopExe = runtime.candidates.find((c) => c.kind === 'docker-desktop')
    if (desktopExe) {
      try {
        await spawnDetached(desktopExe.path, [])
        attempts.push(`Launched ${desktopExe.path}`)
        return {
          ok: true,
          alreadyRunning: false,
          platform,
          method: 'docker-desktop-exe',
          message:
            'Launching Docker Desktop on Windows. Engine usually takes 10–40 seconds to become ready.',
          attempts,
        }
      } catch (err) {
        attempts.push(`Failed launching ${desktopExe.path}: ${err.message}`)
      }
    }

    // 2. Fallback: Docker Desktop CLI plugin (`docker desktop start`)
    try {
      await runDocker(['desktop', 'start'], { timeout: 15000 })
      attempts.push('Ran docker desktop start')
      return {
        ok: true,
        alreadyRunning: false,
        platform,
        method: 'docker-desktop-cli',
        message: 'Docker Desktop start command issued on Windows.',
        attempts,
      }
    } catch (err) {
      attempts.push(`docker desktop start failed: ${err.message}`)
    }

    // 3. Fallback: PowerShell Start-Process
    try {
      await spawnDetached('powershell.exe', [
        '-NoProfile',
        '-WindowStyle',
        'Hidden',
        '-Command',
        "Start-Process 'Docker Desktop'",
      ])
      attempts.push("Triggered PowerShell Start-Process 'Docker Desktop'")
      return {
        ok: true,
        alreadyRunning: false,
        platform,
        method: 'powershell-start-process',
        message: 'Attempting to launch Docker Desktop via PowerShell.',
        attempts,
      }
    } catch (err) {
      attempts.push(`PowerShell fallback failed: ${err.message}`)
    }

    return {
      ok: false,
      platform,
      method: 'none',
      message:
        'Could not locate or start Docker Desktop on Windows. Make sure Docker Desktop is installed and accessible.',
      attempts,
    }
  }

  if (platform === 'macos') {
    // 1. Docker Desktop via macOS `open -a`
    const hasDockerApp = runtime.candidates.some((c) => c.kind === 'docker-desktop')
    if (hasDockerApp) {
      try {
        await runCmd('open', ['-a', 'Docker'], { timeout: 10000 })
        attempts.push('Ran open -a Docker')
        return {
          ok: true,
          alreadyRunning: false,
          platform,
          method: 'open-app-docker',
          message:
            'Launching Docker Desktop on macOS. Engine usually takes 5–25 seconds to become ready.',
          attempts,
        }
      } catch (err) {
        attempts.push(`open -a Docker failed: ${err.message}`)
      }
    }

    // 2. Fallback: `docker desktop start`
    try {
      await runDocker(['desktop', 'start'], { timeout: 15000 })
      attempts.push('Ran docker desktop start')
      return {
        ok: true,
        alreadyRunning: false,
        platform,
        method: 'docker-desktop-cli',
        message: 'Docker Desktop start command issued on macOS.',
        attempts,
      }
    } catch (err) {
      attempts.push(`docker desktop start failed: ${err.message}`)
    }

    // 3. Fallback: OrbStack
    if (runtime.candidates.some((c) => c.kind === 'orbstack')) {
      try {
        await runCmd('open', ['-a', 'OrbStack'], { timeout: 10000 })
        attempts.push('Ran open -a OrbStack')
        return {
          ok: true,
          alreadyRunning: false,
          platform,
          method: 'open-app-orbstack',
          message: 'Launching OrbStack on macOS.',
          attempts,
        }
      } catch (err) {
        attempts.push(`open -a OrbStack failed: ${err.message}`)
      }
    }

    // 4. Fallback: Rancher Desktop
    if (runtime.candidates.some((c) => c.kind === 'rancher-desktop')) {
      try {
        await runCmd('open', ['-a', 'Rancher Desktop'], { timeout: 10000 })
        attempts.push('Ran open -a "Rancher Desktop"')
        return {
          ok: true,
          alreadyRunning: false,
          platform,
          method: 'open-app-rancher',
          message: 'Launching Rancher Desktop on macOS.',
          attempts,
        }
      } catch (err) {
        attempts.push(`open -a Rancher Desktop failed: ${err.message}`)
      }
    }

    // 5. Fallback: Colima
    try {
      await spawnDetached('colima', ['start'])
      attempts.push('Triggered colima start')
      return {
        ok: true,
        alreadyRunning: false,
        platform,
        method: 'colima-start',
        message: 'Starting Colima Docker runtime on macOS.',
        attempts,
      }
    } catch (err) {
      attempts.push(`colima start failed: ${err.message}`)
    }

    return {
      ok: false,
      platform,
      method: 'none',
      message:
        'Could not locate Docker Desktop, OrbStack, Rancher Desktop, or Colima on macOS.',
      attempts,
    }
  }

  // Linux
  try {
    await runDocker(['desktop', 'start'], { timeout: 15000 })
    attempts.push('Ran docker desktop start')
    return {
      ok: true,
      alreadyRunning: false,
      platform,
      method: 'docker-desktop-cli',
      message: 'Starting Docker Desktop on Linux.',
      attempts,
    }
  } catch (err) {
    attempts.push(`docker desktop start failed: ${err.message}`)
  }

  try {
    await runCmd('systemctl', ['--user', 'start', 'docker-desktop'], { timeout: 15000 })
    attempts.push('Ran systemctl --user start docker-desktop')
    return {
      ok: true,
      alreadyRunning: false,
      platform,
      method: 'systemctl-user-desktop',
      message: 'Starting Docker Desktop service via systemd user unit.',
      attempts,
    }
  } catch (err) {
    attempts.push(`systemctl --user failed: ${err.message}`)
  }

  try {
    await runCmd('systemctl', ['start', 'docker'], { timeout: 15000 })
    attempts.push('Ran systemctl start docker')
    return {
      ok: true,
      alreadyRunning: false,
      platform,
      method: 'systemctl-docker',
      message: 'Starting Docker Engine daemon via systemd.',
      attempts,
    }
  } catch (err) {
    attempts.push(`systemctl start docker failed: ${err.message}`)
  }

  return {
    ok: false,
    platform,
    method: 'none',
    message:
      'Could not start Docker Engine automatically on Linux. Try running "sudo systemctl start docker" in a terminal.',
    attempts,
  }
}

/**
 * Stop Docker Desktop cleanly where supported.
 */
export async function stopDockerEngine() {
  const platform = getPlatformKind()
  try {
    await runDocker(['desktop', 'stop'], { timeout: 25000 })
    return {
      ok: true,
      platform,
      message: 'Docker Desktop stop command completed.',
    }
  } catch (err) {
    if (platform === 'macos') {
      try {
        await runCmd('osascript', ['-e', 'quit app "Docker"'], { timeout: 10000 })
        return { ok: true, platform, message: 'Sent quit signal to Docker Desktop on macOS.' }
      } catch (macErr) {
        return { ok: false, platform, message: macErr.message || err.message }
      }
    }
    if (platform === 'linux') {
      try {
        await runCmd('systemctl', ['stop', 'docker'], { timeout: 15000 })
        return { ok: true, platform, message: 'Stopped docker daemon via systemd.' }
      } catch (linErr) {
        return { ok: false, platform, message: linErr.message || err.message }
      }
    }
    return {
      ok: false,
      platform,
      message: err.message || 'Unable to stop Docker Engine.',
    }
  }
}

export function isValidDockerId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,200}$/.test(value)
}

export function isDaemonUnavailableError(err) {
  const msg = String(err?.message || '').toLowerCase()
  return (
    msg.includes('cannot connect to the docker daemon') ||
    msg.includes('error during connect') ||
    msg.includes('dockerdesktoplinuxengine') ||
    msg.includes('pipe/docker_engine') ||
    msg.includes('open //./pipe') ||
    msg.includes('is the docker daemon running') ||
    msg.includes('no such file or directory') ||
    msg.includes('failed to connect to the docker api') ||
    msg.includes('access is denied')
  )
}

export function formatPortBindings(networkSettings) {
  const raw = networkSettings?.Ports || {}
  const mappings = []
  for (const [containerPortProto, bindings] of Object.entries(raw)) {
    const [portStr, proto = 'tcp'] = containerPortProto.split('/')
    const containerPort = Number.parseInt(portStr, 10)
    if (Array.isArray(bindings) && bindings.length > 0) {
      for (const b of bindings) {
        mappings.push({
          hostIp: b.HostIp || '0.0.0.0',
          hostPort: Number.parseInt(b.HostPort, 10) || 0,
          containerPort,
          protocol: proto,
        })
      }
    } else {
      mappings.push({
        hostIp: '',
        hostPort: 0,
        containerPort,
        protocol: proto,
      })
    }
  }
  return mappings
}

export function estimateComputeScore(cpuPerc, memPerc, netBytesPerTotal, blockBytesPerTotal, pids) {
  // Weighted 0-100 compute pressure indicator for quick visual triage
  const cpuPart = Math.min(cpuPerc, 400) / 400 * 50
  const memPart = Math.min(memPerc, 100) / 100 * 35
  const pidPart = Math.min(pids, 200) / 200 * 8
  const ioMB = (netBytesPerTotal + blockBytesPerTotal) / (1024 * 1024)
  const ioPart = Math.min(ioMB, 2048) / 2048 * 7
  return Math.round(Math.min(100, cpuPart + memPart + pidPart + ioPart))
}
