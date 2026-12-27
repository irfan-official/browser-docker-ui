import { useId } from 'react'
import { formatBytes } from '../lib/format'
import type { DiskUsageItem } from '../types/docker'

interface AreaSparklineProps {
  values: number[]
  color?: string
  height?: number
  max?: number
  showGrid?: boolean
}

export function AreaSparkline({
  values,
  color = 'var(--accent)',
  height = 84,
  max,
  showGrid = true,
}: AreaSparklineProps) {
  const gradId = useId()
  const width = 320
  const padTop = 8
  const padBottom = 6
  const innerH = height - padTop - padBottom

  const safeValues = values.length >= 2 ? values : [0, ...(values.length ? values : [0])]
  const peak = Math.max(max ?? 0, ...safeValues, 1)

  const stepX = width / Math.max(safeValues.length - 1, 1)
  const points = safeValues.map((v, i) => {
    const x = i * stepX
    const y = padTop + innerH - (Math.min(Math.max(v, 0), peak) / peak) * innerH
    return { x, y }
  })

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ')

  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`
  const last = points[points.length - 1]

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="sparkline-svg"
      style={{ height }}
      preserveAspectRatio="none"
      role="img"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.34" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {showGrid && (
        <g stroke="var(--border-subtle)" strokeWidth="1" strokeDasharray="3 4">
          <line x1="0" y1={padTop} x2={width} y2={padTop} />
          <line x1="0" y1={padTop + innerH / 2} x2={width} y2={padTop + innerH / 2} />
          <line x1="0" y1={padTop + innerH} x2={width} y2={padTop + innerH} />
        </g>
      )}
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="2.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {last && (
        <circle
          cx={last.x}
          cy={last.y}
          r="3.2"
          fill={color}
          stroke="var(--surface-1)"
          strokeWidth="1.5"
        />
      )}
    </svg>
  )
}

interface RadialGaugeProps {
  value: number
  max?: number
  size?: number
  strokeWidth?: number
  color?: string
  label: string
  sublabel?: string
}

export function RadialGauge({
  value,
  max = 100,
  size = 112,
  strokeWidth = 10,
  color = 'var(--accent)',
  label,
  sublabel,
}: RadialGaugeProps) {
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const pct = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0
  const offset = circumference * (1 - pct)

  return (
    <div className="radial-gauge" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--surface-3)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset 0.5s ease' }}
        />
      </svg>
      <div className="radial-gauge-center">
        <span className="radial-gauge-val">{label}</span>
        {sublabel && <span className="radial-gauge-sub">{sublabel}</span>}
      </div>
    </div>
  )
}

interface MiniBarProps {
  percent: number
  color?: string
  height?: number
}

export function MiniBar({ percent, color = 'var(--accent)', height = 6 }: MiniBarProps) {
  const clamped = Math.min(Math.max(percent, 0), 100)
  return (
    <div className="mini-bar-track" style={{ height }}>
      <div
        className="mini-bar-fill"
        style={{
          width: `${clamped}%`,
          backgroundColor: color,
        }}
      />
    </div>
  )
}

const DISK_COLORS = ['#5b6cf9', '#a78bfa', '#f59e0b', '#e879f9']

export function StackedDiskBar({ items }: { items: DiskUsageItem[] }) {
  const total = items.reduce((sum, i) => sum + i.sizeBytes, 0)
  if (total <= 0) {
    return (
      <div className="muted-text" style={{ fontSize: 13 }}>
        No disk usage telemetry reported yet.
      </div>
    )
  }

  return (
    <div className="disk-usage-widget">
      <div className="disk-bar-track">
        {items.map((item, idx) => {
          const pct = (item.sizeBytes / total) * 100
          if (pct <= 0) return null
          return (
            <div
              key={item.type}
              className="disk-bar-segment"
              style={{
                width: `${Math.max(pct, 2)}%`,
                backgroundColor: DISK_COLORS[idx % DISK_COLORS.length],
              }}
              title={`${item.type}: ${formatBytes(item.sizeBytes)} (${pct.toFixed(1)}%)`}
            />
          )
        })}
      </div>
      <div className="disk-legend">
        {items.map((item, idx) => (
          <div key={item.type} className="disk-legend-item">
            <span
              className="legend-dot"
              style={{ backgroundColor: DISK_COLORS[idx % DISK_COLORS.length] }}
            />
            <span className="disk-legend-name">{item.type}</span>
            <span className="disk-legend-val mono">{formatBytes(item.sizeBytes)}</span>
            <span className="disk-legend-count muted-text">({item.totalCount})</span>
          </div>
        ))}
      </div>
    </div>
  )
}
