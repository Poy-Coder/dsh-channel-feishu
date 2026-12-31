/**
 * The stale marker must heal without anyone calling a tool.
 *
 * When the inbound runtime starts with a leftover `staleDefaultChatId`, it asks
 * the provider once. A positive `defaultChatUsable` result clears the marker;
 * no user message, status call, or DSH restart is needed at that point.
 *
 * Usage: node test/stale-heal-auto.mjs
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'feishu-stale-auto-'))
process.env.DSH_HOME = home
const logFile = join(home, 'stale-auto.log')
const stateFile = join(home, 'staleauto-channel-state.json')
writeFileSync(stateFile, JSON.stringify({
  appId: 'cli_test', staleDefaultChatId: 'oc_back', staleDefaultChatAt: 1, chats: {},
}))

const { apply, defaultChatIdOf, registerProvider } = await import('../index.js')
const { parseInboundEvent } = await import('../providers/feishu.js')

let statusCalls = 0
const connectCalls = []
registerProvider('staleauto', () => ({
  id: 'staleauto',
  label: 'staleauto',
  settings: () => ({ appId: 'cli_test', appSecret: 'x', defaultChatId: 'oc_back', region: 'feishu' }),
  settingsAsync: async () => ({ appId: 'cli_test', appSecret: 'x', defaultChatId: 'oc_back', region: 'feishu' }),
  async checkStatus() {
    statusCalls += 1
    return { configured: true, tokenOk: true, defaultChatId: 'oc_back', defaultChatUsable: true, defaultChatError: '' }
  },
  connect(options) {
    connectCalls.push(options)
    return () => {}
  },
  async sendText() { return { ok: true, messageId: 'om_unused' } },
  async removeReaction() {},
  parseInbound: parseInboundEvent,
}))

const disposers = []
const scoped = {
  effect(fn) {
    const cleanup = fn()
    if (typeof cleanup === 'function') disposers.push(cleanup)
    return cleanup
  },
  on() { return () => {} },
  agents: { list: () => [] },
  get: () => undefined,
}
const ctx = {
  tools: { register: () => () => {} },
  logger: { warn() {} },
  get: () => undefined,
  inject(_services, callback) { callback(scoped) },
}
const config = {
  provider: 'staleauto', enabled: true, inboundEnabled: true, reconcile: false,
  sessionId: 'session-a', defaultChatId: 'oc_back', logFile,
}

assert.equal(defaultChatIdOf(config), '', 'precondition: the stale marker blocks replies')
apply(ctx, config)
await new Promise((resolve) => { setTimeout(resolve, 30) })

assert.ok(connectCalls.length >= 1, 'inbound runtime must start')
assert.ok(statusCalls >= 1, 'startup must probe the stale default chat without waiting for a timer or a tool call')
assert.equal(readFileSync(stateFile, 'utf8').includes('"staleDefaultChatId": ""'), true,
  'a positive startup probe must clear the stale marker')
assert.equal(defaultChatIdOf(config), 'oc_back')
const log = readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
assert.ok(log.some((line) => line.event === 'channel' && line.result === 'default-chat-recovered'
  && line.source === 'recovery-probe'), 'startup self-heal must be logged')
const callsAfterHeal = statusCalls
await new Promise((resolve) => { setTimeout(resolve, 30) })
assert.equal(statusCalls, callsAfterHeal, 'a healed channel must not keep probing the API on a timer')

for (const dispose of disposers.reverse()) {
  try { dispose() } catch { /* already disposed */ }
}
console.log('stale-heal-auto: all assertions passed')
