import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { hashRelayCredential } from '#shared/remote-runtime/relay/relay-credential-hash'
import { RELAY_TEST_INVITE, startPhoneHost } from './pockon-host'

// Serves until the file is told to stop: the director and the state on 6790, the cell on its own port.
it('serves', { timeout: 3_600_000 }, async () => {
  const cleanups: (() => Promise<void> | void)[] = []
  const h = await startPhoneHost(cleanups)
  h.cellState.dialedHosts.push('cell.test')
  const front = process.env.FRONT!
  const relay = { ...h.relay, directorUrl: front, cellUrl: front }
  Object.assign(h.relay, relay)
  const at = h.offer as { pairingUrl: string }
  const code = JSON.parse(Buffer.from(at.pairingUrl.match(/code=([^&]+)/)![1]!, 'base64url').toString())
  code.relay = { ...relay, inviteToken: RELAY_TEST_INVITE, inviteExpiresAt: 4_102_444_800_000 }
  const url = `orca://pair?code=${Buffer.from(JSON.stringify(code)).toString('base64url')}`
  let resolves = 0
  await new Promise<void>((done) => {
    createServer((q, r) => {
      let body = ''
      q.on('data', (b) => (body += b)).on('end', () => {
        const say = (s: number, v: unknown) => (r.writeHead(s, { 'content-type': 'application/json' }), r.end(JSON.stringify(v)))
        if (q.url === '/start') return say(200, { url, cell: h.cell.url })
        if (q.url === '/state') return say(200, { ...h.cellState, resolves, installs: h.installs.size, credentials: h.cell.credentials.length })
        if (q.url === '/offline') return (h.cellState.hostOffline = body === 'yes'), say(200, {})
        if (q.url === '/cut') return h.cell.cut(), say(200, {})
        if (q.url === '/v1/resolve') {
          resolves++
          const b = JSON.parse(body)
          return hashRelayCredential(b.resumeToken) === h.cellState.resumeHash && b.relayHostId === h.relay.relayHostId ? say(200, { v: 1, cellUrl: front, assignmentEpoch: 1 }) : say(401, {})
        }
        if (q.url === '/stop') return say(200, {}), done()
        say(404, {})
      })
    }).listen(6790, '127.0.0.1')
  })
  for (const c of cleanups.reverse()) await c()
})
