import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const apiScript = path.join(rootDir, 'server', 'index.mjs')
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js')

const children = []

function launch(name, cmd, args) {
  const child = spawn(cmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    env: process.env,
  })
  child.on('exit', (code, signal) => {
    if (signal) return
    if (code && code !== 0) {
      console.error(`[${name}] exited with code ${code}`)
    }
  })
  children.push(child)
  return child
}

console.log('Starting DockDesk (API Server + Vite Dev Server)...')
launch('API', process.execPath, [apiScript])
launch('UI', process.execPath, [viteBin])

function shutdown() {
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill('SIGTERM')
      } catch {
        // ignore
      }
    }
  }
  process.exit(0)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
process.on('exit', () => {
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill()
      } catch {
        // ignore
      }
    }
  }
})
