import { once } from 'node:events'
import { createConnection, createServer } from 'node:net'
import { expect, it } from 'vitest'
import { startServer } from './harness'

/* Linux answers on all of 127.0.0.0/8; macOS only on 127.0.0.1 unless
   `sudo ifconfig lo0 alias 127.0.0.2` was run, and a connect to the missing
   address hangs instead of being refused. Without a second loopback address
   these tests cannot tell "refused" from "unreachable", so they skip. */
const hasAlternateLoopback = await new Promise<boolean>((resolve) => {
  const probe = createServer()
  probe.once('error', () => resolve(false))
  probe.listen(0, '127.0.0.2', () => probe.close(() => resolve(true)))
})
const listenTest = it.skipIf(!hasAlternateLoopback)

async function connectToAlternateLoopback(port: number): Promise<void> {
  const socket = createConnection({ host: '127.0.0.2', port })
  try {
    await once(socket, 'connect')
  } finally {
    socket.destroy()
  }
}

listenTest(
  'listens on IPv4 and IPv6 interfaces by default',
  async () => {
    const server = await startServer({ HOST: '' })
    try {
      await expect(connectToAlternateLoopback(server.port)).resolves.toBeUndefined()
      expect((await fetch(`http://[::1]:${server.port}/healthz`)).ok).toBe(true)
      expect(server.startupUrl).toBe(`http://localhost:${server.port}`)
      expect((await fetch(`${server.base}/healthz`)).ok).toBe(true)
    } finally {
      await server.stop()
    }
  },
  30_000,
)

listenTest(
  'restricts connections to the configured interface',
  async () => {
    const server = await startServer({ HOST: '127.0.0.1' })
    try {
      expect((await fetch(`${server.base}/healthz`)).ok).toBe(true)
      expect(server.startupUrl).toBe(`http://127.0.0.1:${server.port}`)
      await expect(connectToAlternateLoopback(server.port)).rejects.toMatchObject({ code: 'ECONNREFUSED' })
    } finally {
      await server.stop()
    }
  },
  30_000,
)

listenTest(
  'listens on the configured IPv6 interface and prints a valid URL',
  async () => {
    const server = await startServer({ HOST: '::1' })
    try {
      expect(server.startupUrl).toBe(`http://[::1]:${server.port}`)
      expect((await fetch(`${server.startupUrl}/healthz`)).ok).toBe(true)
      await expect(connectToAlternateLoopback(server.port)).rejects.toMatchObject({ code: 'ECONNREFUSED' })
    } finally {
      await server.stop()
    }
  },
  30_000,
)
