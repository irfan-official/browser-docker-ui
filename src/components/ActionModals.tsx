import { useState, type FormEvent } from 'react'
import type {
  ContainerItem,
  CreateNetworkPayload,
  ImageItem,
  NetworkItem,
  RunContainerPayload,
} from '../types/docker'
import { PlusIcon, TrashIcon } from './Icons'
import { Modal } from './Modal'

export function RunContainerModal({
  open,
  defaultImage = '',
  images,
  networks,
  onClose,
  onSubmit,
}: {
  open: boolean
  defaultImage?: string
  images: ImageItem[]
  networks: NetworkItem[]
  onClose: () => void
  onSubmit: (payload: RunContainerPayload) => Promise<void>
}) {
  const [image, setImage] = useState(defaultImage || 'nginx:alpine')
  const [name, setName] = useState('')
  const [network, setNetwork] = useState('bridge')
  const [restartPolicy, setRestartPolicy] = useState('unless-stopped')
  const [cpus, setCpus] = useState('')
  const [memory, setMemory] = useState('')
  const [command, setCommand] = useState('')
  const [detached, setDetached] = useState(true)
  const [autoRemove, setAutoRemove] = useState(false)
  const [ports, setPorts] = useState<Array<{ hostPort: string; containerPort: string; protocol: 'tcp' | 'udp' }>>([
    { hostPort: '', containerPort: '', protocol: 'tcp' },
  ])
  const [volumes, setVolumes] = useState<Array<{ source: string; target: string; readOnly: boolean }>>([])
  const [env, setEnv] = useState<Array<{ key: string; value: string }>>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const handleClose = () => {
    setBusy(false)
    setError('')
    onClose()
  }

  // Keep image synced if modal re-opened with a different default image
  const resolvedImage = image || defaultImage

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!resolvedImage.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await onSubmit({
        image: resolvedImage.trim(),
        name: name.trim() || undefined,
        network: network || undefined,
        restartPolicy,
        cpus: cpus.trim() || undefined,
        memory: memory.trim() || undefined,
        command: command.trim() || undefined,
        detached,
        autoRemove,
        ports: ports.filter((p) => p.hostPort.trim() && p.containerPort.trim()),
        volumes: volumes.filter((v) => v.source.trim() && v.target.trim()),
        env: env.filter((en) => en.key.trim()),
      })
      setBusy(false)
      handleClose()
    } catch (err) {
      setError((err as Error)?.message || 'Failed to start container.')
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Run New Container"
      subtitle="Launch a container with optional port forwarding, resource limits, volumes, and network attachment."
      width={620}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="form-grid">
          <div className="form-field full">
            <label>Image *</label>
            <input
              className="input mono"
              list="dockdesk-image-list"
              value={resolvedImage}
              onChange={(e) => setImage(e.target.value)}
              placeholder="e.g. nginx:alpine or postgres:16-alpine"
              required
            />
            <datalist id="dockdesk-image-list">
              {images
                .filter((i) => i.ref !== '<none>')
                .map((i) => (
                  <option key={i.id} value={i.ref} />
                ))}
            </datalist>
          </div>

          <div className="form-field">
            <label>Container Name</label>
            <input
              className="input mono"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my-service"
            />
          </div>

          <div className="form-field">
            <label>Network</label>
            <select className="select" value={network} onChange={(e) => setNetwork(e.target.value)}>
              {networks.length === 0 && <option value="bridge">bridge</option>}
              {networks.map((n) => (
                <option key={n.id} value={n.name}>
                  {n.name} ({n.driver})
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label>CPU Limit (cores)</label>
            <input
              className="input mono"
              value={cpus}
              onChange={(e) => setCpus(e.target.value)}
              placeholder="e.g. 1.5"
            />
          </div>

          <div className="form-field">
            <label>Memory Limit</label>
            <input
              className="input mono"
              value={memory}
              onChange={(e) => setMemory(e.target.value)}
              placeholder="e.g. 512m or 2g"
            />
          </div>

          <div className="form-field">
            <label>Restart Policy</label>
            <select
              className="select"
              value={restartPolicy}
              onChange={(e) => setRestartPolicy(e.target.value)}
            >
              <option value="no">no</option>
              <option value="unless-stopped">unless-stopped</option>
              <option value="always">always</option>
              <option value="on-failure">on-failure</option>
            </select>
          </div>

          <div className="form-field">
            <label>Command Override</label>
            <input
              className="input mono"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="Optional startup command"
            />
          </div>
        </div>

        {/* Ports */}
        <div className="form-field">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label>Port Mappings (Host : Container)</label>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setPorts([...ports, { hostPort: '', containerPort: '', protocol: 'tcp' }])}
            >
              <PlusIcon size={13} /> Add Port
            </button>
          </div>
          {ports.map((p, idx) => (
            <div className="dynamic-row" key={idx}>
              <input
                className="input mono"
                placeholder="Host port (e.g. 8080)"
                value={p.hostPort}
                onChange={(e) =>
                  setPorts(ports.map((row, i) => (i === idx ? { ...row, hostPort: e.target.value } : row)))
                }
              />
              <input
                className="input mono"
                placeholder="Container port (e.g. 80)"
                value={p.containerPort}
                onChange={(e) =>
                  setPorts(ports.map((row, i) => (i === idx ? { ...row, containerPort: e.target.value } : row)))
                }
              />
              <button
                type="button"
                className="icon-btn icon-btn-sm danger"
                onClick={() => setPorts(ports.filter((_, i) => i !== idx))}
                aria-label="Remove port"
              >
                <TrashIcon size={14} />
              </button>
            </div>
          ))}
        </div>

        {/* Volumes */}
        <div className="form-field">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label>Volume Mounts</label>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setVolumes([...volumes, { source: '', target: '', readOnly: false }])}
            >
              <PlusIcon size={13} /> Add Mount
            </button>
          </div>
          {volumes.map((v, idx) => (
            <div className="dynamic-row" key={idx}>
              <input
                className="input mono"
                placeholder="Volume name or host path"
                value={v.source}
                onChange={(e) =>
                  setVolumes(volumes.map((row, i) => (i === idx ? { ...row, source: e.target.value } : row)))
                }
              />
              <input
                className="input mono"
                placeholder="Container path (/data)"
                value={v.target}
                onChange={(e) =>
                  setVolumes(volumes.map((row, i) => (i === idx ? { ...row, target: e.target.value } : row)))
                }
              />
              <button
                type="button"
                className="icon-btn icon-btn-sm danger"
                onClick={() => setVolumes(volumes.filter((_, i) => i !== idx))}
                aria-label="Remove mount"
              >
                <TrashIcon size={14} />
              </button>
            </div>
          ))}
        </div>

        {/* Env */}
        <div className="form-field">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label>Environment Variables</label>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setEnv([...env, { key: '', value: '' }])}
            >
              <PlusIcon size={13} /> Add Env
            </button>
          </div>
          {env.map((en, idx) => (
            <div className="dynamic-row" key={idx}>
              <input
                className="input mono"
                placeholder="KEY"
                value={en.key}
                onChange={(e) =>
                  setEnv(env.map((row, i) => (i === idx ? { ...row, key: e.target.value } : row)))
                }
              />
              <input
                className="input mono"
                placeholder="value"
                value={en.value}
                onChange={(e) =>
                  setEnv(env.map((row, i) => (i === idx ? { ...row, value: e.target.value } : row)))
                }
              />
              <button
                type="button"
                className="icon-btn icon-btn-sm danger"
                onClick={() => setEnv(env.filter((_, i) => i !== idx))}
                aria-label="Remove env"
              >
                <TrashIcon size={14} />
              </button>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
          <label className="checkbox-row">
            <input type="checkbox" checked={detached} onChange={(e) => setDetached(e.target.checked)} />
            Run detached (-d)
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={autoRemove} onChange={(e) => setAutoRemove(e.target.checked)} />
            Auto-remove on exit (--rm)
          </label>
        </div>

        {error && <div className="form-error">{error}</div>}

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={handleClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !resolvedImage.trim()}>
            {busy ? 'Starting Container…' : 'Run Container'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function PullImageModal({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean
  onClose: () => void
  onSubmit: (ref: string) => Promise<void>
}) {
  const [ref, setRef] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const handleClose = () => {
    setBusy(false)
    setError('')
    onClose()
  }

  const presets = ['nginx:alpine', 'redis:7-alpine', 'postgres:16-alpine', 'node:22-alpine', 'python:3.12-slim']

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ref.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await onSubmit(ref.trim())
      setRef('')
      handleClose()
    } catch (err) {
      setError((err as Error)?.message || 'Failed to pull image.')
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Pull Docker Image"
      subtitle="Download an image from Docker Hub or any configured container registry."
      width={480}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="form-field">
          <label>Image Reference *</label>
          <input
            className="input mono"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            placeholder="e.g. nginx:latest or ghcr.io/org/app:1.0"
            autoFocus
            required
          />
        </div>
        <div>
          <div className="muted-text" style={{ fontSize: 11.5, marginBottom: 7 }}>
            Quick picks:
          </div>
          <div className="chip-wrap">
            {presets.map((p) => (
              <button
                key={p}
                type="button"
                className="chip"
                style={{ cursor: 'pointer' }}
                onClick={() => setRef(p)}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={handleClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !ref.trim()}>
            {busy ? 'Pulling Image…' : 'Pull Image'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function CreateVolumeModal({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean
  onClose: () => void
  onSubmit: (name: string, driver: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [driver, setDriver] = useState('local')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const handleClose = () => {
    setBusy(false)
    setError('')
    onClose()
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await onSubmit(name.trim(), driver)
      setName('')
      handleClose()
    } catch (err) {
      setError((err as Error)?.message || 'Failed to create volume.')
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Create Volume"
      subtitle="Provision persistent storage that survives container restarts and removals."
      width={460}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="form-field">
          <label>Volume Name *</label>
          <input
            className="input mono"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. app_postgres_data"
            autoFocus
            required
          />
        </div>
        <div className="form-field">
          <label>Driver</label>
          <input
            className="input mono"
            value={driver}
            onChange={(e) => setDriver(e.target.value)}
            placeholder="local"
          />
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={handleClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
            {busy ? 'Creating…' : 'Create Volume'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function CreateNetworkModal({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean
  onClose: () => void
  onSubmit: (payload: CreateNetworkPayload) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [driver, setDriver] = useState<CreateNetworkPayload['driver']>('bridge')
  const [subnet, setSubnet] = useState('')
  const [gateway, setGateway] = useState('')
  const [internal, setInternal] = useState(false)
  const [attachable, setAttachable] = useState(true)
  const [enableIPv6, setEnableIPv6] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const handleClose = () => {
    setBusy(false)
    setError('')
    onClose()
  }

  const subnetPresets = [
    { label: '172.30.0.0/16', subnet: '172.30.0.0/16', gw: '172.30.0.1' },
    { label: '172.31.0.0/16', subnet: '172.31.0.0/16', gw: '172.31.0.1' },
    { label: '10.20.0.0/24', subnet: '10.20.0.0/24', gw: '10.20.0.1' },
    { label: '192.168.90.0/24', subnet: '192.168.90.0/24', gw: '192.168.90.1' },
  ]

  const driverHint: Record<CreateNetworkPayload['driver'], string> = {
    bridge: 'Standard isolated virtual switch on this host (recommended for local apps).',
    overlay: 'Multi-host Swarm network for distributed services.',
    macvlan: 'Assigns a unique MAC address directly on the physical LAN.',
    ipvlan: 'Shares host MAC with dedicated L2/L3 container IPs.',
    none: 'Complete network isolation with loopback interface only.',
  }

  const handleSubnetChange = (val: string) => {
    setSubnet(val)
    const m = val.trim().match(/^(\d{1,3}\.\d{1,3}\.\d{1,3}\.)\d{1,3}\/\d{1,2}$/)
    if (m && !gateway.trim()) {
      setGateway(`${m[1]}1`)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await onSubmit({
        name: name.trim(),
        driver,
        subnet: subnet.trim() || undefined,
        gateway: gateway.trim() || undefined,
        internal,
        attachable,
        enableIPv6,
      })
      setName('')
      setSubnet('')
      setGateway('')
      setInternal(false)
      setAttachable(true)
      setEnableIPv6(false)
      handleClose()
    } catch (err) {
      setError((err as Error)?.message || 'Failed to create network.')
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Create Docker Network"
      subtitle="Provision a new virtual network node right onto your topology canvas."
      width={530}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
        <div className="form-grid">
          <div className="form-field">
            <label>Network Name *</label>
            <input
              className="input mono"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. app_internal"
              autoFocus
              required
            />
          </div>
          <div className="form-field">
            <label>Driver</label>
            <select
              className="select"
              value={driver}
              onChange={(e) => setDriver(e.target.value as CreateNetworkPayload['driver'])}
            >
              <option value="bridge">bridge</option>
              <option value="overlay">overlay</option>
              <option value="macvlan">macvlan</option>
              <option value="ipvlan">ipvlan</option>
              <option value="none">none</option>
            </select>
          </div>
          <div className="form-field full">
            <div className="muted-text" style={{ fontSize: 12 }}>
              {driverHint[driver]}
            </div>
          </div>
          <div className="form-field">
            <label>Subnet (CIDR)</label>
            <input
              className="input mono"
              value={subnet}
              onChange={(e) => handleSubnetChange(e.target.value)}
              placeholder="e.g. 172.30.0.0/16"
            />
          </div>
          <div className="form-field">
            <label>Gateway IP</label>
            <input
              className="input mono"
              value={gateway}
              onChange={(e) => setGateway(e.target.value)}
              placeholder="e.g. 172.30.0.1"
            />
          </div>
        </div>

        <div>
          <div className="muted-text" style={{ fontSize: 11.5, marginBottom: 7 }}>
            Quick IPAM presets:
          </div>
          <div className="chip-wrap">
            {subnetPresets.map((p) => (
              <button
                key={p.subnet}
                type="button"
                className="chip"
                style={{ cursor: 'pointer' }}
                onClick={() => {
                  setSubnet(p.subnet)
                  setGateway(p.gw)
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', paddingTop: 2 }}>
          <label className="checkbox-row">
            <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
            Internal only (no outbound)
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={attachable} onChange={(e) => setAttachable(e.target.checked)} />
            Attachable
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={enableIPv6} onChange={(e) => setEnableIPv6(e.target.checked)} />
            Enable IPv6
          </label>
        </div>

        {error && <div className="form-error">{error}</div>}

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={handleClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
            {busy ? 'Creating…' : 'Create Network'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function ConnectNetworkModal({
  open,
  network,
  containers,
  onClose,
  onSubmit,
}: {
  open: boolean
  network: NetworkItem | null
  containers: ContainerItem[]
  onClose: () => void
  onSubmit: (networkId: string, containerId: string, ip?: string, alias?: string) => Promise<void>
}) {
  const attachedIds = new Set((network?.containers ?? []).map((c) => c.shortId))
  const available = containers.filter((c) => !attachedIds.has(c.shortId))
  const [containerId, setContainerId] = useState('')
  const [ip, setIp] = useState('')
  const [alias, setAlias] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const handleClose = () => {
    setBusy(false)
    setError('')
    onClose()
  }

  const selectedId = containerId || available[0]?.name || ''

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!network || !selectedId || busy) return
    setBusy(true)
    setError('')
    try {
      await onSubmit(network.id, selectedId, ip.trim() || undefined, alias.trim() || undefined)
      setIp('')
      setAlias('')
      handleClose()
    } catch (err) {
      setError((err as Error)?.message || 'Failed to connect container.')
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open && Boolean(network)}
      onClose={handleClose}
      title={`Connect Container to ${network?.name ?? ''}`}
      subtitle="Attach an existing container to this Docker network."
      width={460}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="form-field">
          <label>Container *</label>
          {available.length === 0 ? (
            <p className="muted-text" style={{ fontSize: 13, margin: 0 }}>
              Every container is already connected to this network.
            </p>
          ) : (
            <select
              className="select"
              value={selectedId}
              onChange={(e) => setContainerId(e.target.value)}
            >
              {available.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name} ({c.state})
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="form-grid">
          <div className="form-field">
            <label>Static IPv4 (optional)</label>
            <input
              className="input mono"
              value={ip}
              onChange={(e) => setIp(e.target.value)}
              placeholder="e.g. 172.20.0.25"
            />
          </div>
          <div className="form-field">
            <label>Network Alias (optional)</label>
            <input
              className="input mono"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder="e.g. api-v2"
            />
          </div>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={handleClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || available.length === 0 || !selectedId}
          >
            {busy ? 'Connecting…' : 'Connect'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
