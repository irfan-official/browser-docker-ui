# DockDesk — Web-Based Docker Desktop UI

A modern, dark-first web dashboard for managing local Docker **containers, images, volumes, networks, live compute telemetry (CPU / Memory / I/O / PIDs), and cross-platform Docker Engine startup** on **Windows, macOS, and Linux**.

## Features

- **Cross-Platform Start Docker Engine Button** — One-click engine startup from the sidebar, header, offline banner, or Engine & System page:
  - **Windows**: Launches `Docker Desktop.exe` (Program Files / LocalAppData), with `docker desktop start` and PowerShell `Start-Process` fallbacks.
  - **macOS**: Runs `open -a Docker`, with fallbacks for `docker desktop start`, OrbStack, Rancher Desktop, and Colima.
  - **Linux**: Tries `docker desktop start`, `systemctl --user start docker-desktop`, and `systemctl start docker`.
- **Overview & Live Compute Telemetry** — Real-time CPU load, memory consumption vs. engine RAM, Network/Block I/O, active PIDs, live SVG area sparklines, top resource-consuming containers, and disk usage breakdown.
- **Containers Manager** — Table and Card views, state filters, live CPU% / Memory% / Net I/O / Block I/O / PIDs / Compute Pressure Score, clickable published ports, Run Container modal, Prune Stopped, and a slide-over **Container Detail Drawer** with:
  - Live radial gauges & sparklines (CPU, Memory, Compute score)
  - Filterable, downloadable monospace Logs viewer
  - Attached Networks & Ports
  - Volume Mounts & Environment Variables (with secret masking toggle)
  - Raw `docker inspect` JSON viewer
- **Images Manager** — Pull images with quick presets, tag images, filter by In Use / Unused / Dangling, size distribution bars, quick Run from image, prune unused, and remove.
- **Volumes Manager** — Create volumes, see mounted container links (RW/RO), copy mountpoints, filter unused, prune unused, and remove.
- **Interactive Visual Network Topology Diagram** — Pan/zoom SVG diagram displaying:
  - Host Gateway node & published host ports
  - Color-coded Docker Network hubs (subnet, gateway, driver, internal flags)
  - Container nodes with live status glow, CPU & RAM badges, and animated active traffic edges labeled with IPv4 addresses
  - Optional mounted Volume nodes & stopped/empty toggles
  - Click any node to inspect IP/MAC/gateway/ports, connect or disconnect containers, or start/stop directly from the Inspector panel
- **Demo Preview Mode** — Explore the full UI, live-animated charts, and network topology even when Docker Engine is stopped.
- **Zero-Dependency Local API Server** — Built with Node.js built-ins (`node:http`, `node:child_process`, `node:os`), using safe `execFile` invocations (no shell interpolation) and bound to `127.0.0.1:4141`.

## Quick Start

Requires **Node.js 20+** and **Docker CLI / Docker Desktop**.

```bash
# Install dependencies (only React + Vite + TypeScript)
npm install

# Start both the DockDesk API server (127.0.0.1:4141) and Vite UI (localhost:5173)
npm run dev
```

Or build and serve everything from the single Node.js server:

```bash
npm run build
npm start
# Open http://127.0.0.1:4141
```

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts API server + Vite dev server together (Windows/macOS/Linux) |
| `npm run dev:api` | Starts only the local Docker API server on `http://127.0.0.1:4141` |
| `npm run dev:ui` | Starts only the Vite frontend on `http://localhost:5173` |
| `npm run build` | Type-checks (`tsc -b`) and builds production assets into `dist/` |
| `npm start` | Serves the production build and `/api/*` endpoints on `http://127.0.0.1:4141` |
| `npm run lint` | Runs ESLint across the project |

## API Endpoints

- `GET /api/dashboard` — Aggregated engine status, containers (with stats & inspect), images, volumes, networks, and disk usage
- `GET /api/engine/status` — Host OS specs, runtime detection, and Docker daemon info
- `POST /api/engine/start` — Start Docker Engine (Windows / macOS / Linux)
- `POST /api/engine/stop` — Stop Docker Engine
- `GET /api/containers`, `POST /api/containers`, `POST /api/containers/prune`
- `POST /api/containers/:id/{start,stop,restart,pause,unpause}`, `DELETE /api/containers/:id`
- `GET /api/containers/:id/logs`, `GET /api/containers/:id/inspect`
- `GET /api/images`, `POST /api/images/pull`, `POST /api/images/prune`, `POST /api/images/:id/tag`, `DELETE /api/images/:id`
- `GET /api/volumes`, `POST /api/volumes`, `POST /api/volumes/prune`, `DELETE /api/volumes/:name`
- `GET /api/networks`, `POST /api/networks`, `POST /api/networks/prune`, `DELETE /api/networks/:id`
- `POST /api/networks/:id/connect`, `POST /api/networks/:id/disconnect`
