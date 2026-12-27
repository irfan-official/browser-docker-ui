import type { PlatformKind } from '../types/docker'

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1)
  const val = bytes / Math.pow(k, i)
  return `${val.toFixed(i === 0 ? 0 : decimals)} ${sizes[i]}`
}

export function formatPercent(value: number, decimals = 1): string {
  if (!Number.isFinite(value) || value < 0) return '0%'
  if (value >= 100) return `${value.toFixed(0)}%`
  return `${value.toFixed(decimals)}%`
}

export function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${mins}m`
  if (mins > 0) return `${mins}m`
  return `${Math.floor(seconds)}s`
}

export function formatRelativeTime(iso: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000)
  if (diffSec < 0) return 'just now'
  if (diffSec < 60) return `${diffSec}s ago`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 30) return `${diffDay}d ago`
  const diffMo = Math.floor(diffDay / 30)
  return `${diffMo}mo ago`
}

export function getPlatformLabel(platform: PlatformKind): string {
  switch (platform) {
    case 'windows':
      return 'Windows'
    case 'macos':
      return 'macOS'
    case 'linux':
      return 'Linux'
    default:
      return 'Host OS'
  }
}

export function getStateTone(state: string): 'running' | 'paused' | 'stopped' | 'warning' {
  const s = state.toLowerCase()
  if (s === 'running') return 'running'
  if (s === 'paused') return 'paused'
  if (s === 'restarting' || s === 'created') return 'warning'
  return 'stopped'
}

export function getComputeTier(score: number): {
  label: string
  tone: 'low' | 'moderate' | 'high' | 'critical'
} {
  if (score >= 75) return { label: 'Critical', tone: 'critical' }
  if (score >= 45) return { label: 'High', tone: 'high' }
  if (score >= 20) return { label: 'Moderate', tone: 'moderate' }
  return { label: 'Light', tone: 'low' }
}

export function stripCidr(ip: string): string {
  return ip ? ip.split('/')[0] : ''
}

export function truncate(str: string, max = 32): string {
  if (!str) return ''
  return str.length > max ? `${str.slice(0, max - 1)}…` : str
}
