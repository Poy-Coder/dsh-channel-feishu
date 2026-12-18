/**
 * Regression test for issue #10: a re-scan that creates a new Feishu app.
 *
 * `scripts/feishu-login.mjs` creates a new app when the scan returns a different
 * appId. Feishu scopes open_id and chat_id to one app, so everything remembered
 * about the old one is dead — the default chat answers 230002, the bound owner and
 * allowedUsers name open_ids no message can carry — while the long connection
 * reconnects and the status reads "ready". These assertions cover each layer that
 * now notices: the login script, the provider probe, the startup reconcile, the
 * outbound dead-chat cleanup, the inbound owner fallback and the status warnings.
 *
 * Usage: node test/app-scope.mjs
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'feishu-appscope-'))
process.env.DSH_HOME = home
const logFile = join(home, 'appscope-inbound.log')
const stateFile = join(home, 'appscope-channel-state.json')

// Written before the first resolveSettings call: the provider caches the file.
writeFileSync(join(home, 'feishu-channel.json'), JSON.stringify({
  appId: 'cli_new',
  appSecret: 'test-secret',
  defaultChatId: 'oc_old',
  ownerOpenId: 'ou_new',
}))

const {
  apply, handleInboundEvent, registerProvider,
  appScopeWarnings, defaultChatIdOf, forgetChatTarget, reconcileAppScope,
} = await import('../index.js')
const { parseInboundEvent, probeChatUsable, resolveSettings } = await import('../providers/feishu.js')
const { appScopeOf } = await import('../scripts/feishu-login.mjs')

// ---------------------------------------------------------------- login script
assert.deepEqual(
  appScopeOf({ appId: 'cli_old', defaultChatId: 'oc_old', ownerOpenId: 'ou_old' }, 'cli_new'),
  { appChanged: true, previousAppId: 'cli_old' },
  'a new app must not inherit the previous app\'s default chat',
)
assert.deepEqual(
  appScopeOf({ appId: 'cli_old', defaultChatId: 'oc_old' }, 'cli_old'),
  { appChanged: false, defaultChatId: 'oc_old' },
  '--fix (same app) must keep the remembered chat',
)
assert.deepEqual(appScopeOf({}, 'cli_new'), { appChanged: false }, 'first scan has nothing to inherit')

// -------------------------------------------------------------------- provider
const settings = resolveSettings({})
assert.equal(settings.ownerOpenId, 'ou_new', 'resolveSettings must expose the scanner open_id')
assert.equal(settings.defaultChatId, 'oc_old', 'resolveSettings must still expose the remembered chat')

const jsonResponse = (payload, status = 200) => new Response(JSON.stringify(payload), { status })
let messageReply = { code: 0, data: { items: [] } }
globalThis.fetch = async (url) => {
  const href = String(url)
  if (href.includes('tenant_access_token')) {
    return jsonResponse({ code: 0, tenant_access_token: 't-test', expire: 7200 })
  }
  return jsonResponse(messageReply)
}

const probe = (appId) => probeChatUsable(
  { baseUrl: 'https://probe.test', appId, appSecret: 'secret' },
  'oc_old',
)

messageReply = { code: 0, data: { items: [] } }
assert.deepEqual(await probe('cli_probe_ok'), { usable: true, reason: '' })

messageReply = { code: 230002, msg: 'Bot/User can NOT be out of the chat.' }
const dead = await probe('cli_probe_dead')
assert.equal(dead.usable, false, '230002 must be reported as unusable')
assert.match(dead.reason, /230002/)

messageReply = { code: 99991672, msg: 'no permission' }
const unknown = await probe('cli_probe_scope')
assert.equal(unknown.usable, undefined, 'an unverifiable chat must not be reported as broken')

// -------------------------------------------------------------- startup scope
let current = { appId: 'cli_new', appSecret: 'x', defaultChatId: 'oc_old', region: 'feishu', baseUrl: '' }
registerProvider('appscope', () => ({
  id: 'appscope',
  label: 'appscope',
  settings: () => current,
  settingsAsync: async () => current,
  async sendText() { return { ok: true, messageId: 'om_1' } },
  async removeReaction() {},
  parseInbound: parseInboundEvent,
}))

const ctx = { tools: { register: () => () => {} }, logger: { warn() {} }, get: () => undefined }
const config = {
  provider: 'appscope',
  enabled: true,
  inboundEnabled: false,
  sessionId: 'session-a',
  defaultChatId: 'oc_old',
  logFile,
}
apply(ctx, config)

const readState = () => JSON.parse(readFileSync(stateFile, 'utf8'))

// State left behind by the previous app: chat map, login owner, queued message.
writeFileSync(stateFile, JSON.stringify({
  appId: 'cli_old',
  chats: { 'session-a': { chatId: 'oc_old', senderId: 'ou_old', at: 1 } },
  owner: { openId: 'ou_old', at: 1, source: 'login' },
  pendingInbound: [{ keys: ['evt-queued'], at: 1 }],
  seenEvents: ['evt-seen'],
  readyNoticeAt: 123,
}))

assert.equal(reconcileAppScope(config), true, 'a new appId must trigger the reset')
const reset = readState()
assert.equal(reset.appId, 'cli_new')
assert.deepEqual(reset.chats, {}, 'session→chat bindings of the old app must be dropped')
assert.equal(reset.owner, undefined, 'the login owner of the old app must be dropped')
assert.deepEqual(reset.pendingInbound, [], 'queued inbound of the old app must be dropped')
assert.equal(reset.staleDefaultChatId, 'oc_old', 'the old default chat must be marked stale')
assert.equal(reset.appChangedFrom, 'cli_old')
assert.deepEqual(reset.seenEvents, ['evt-seen'], 'the dedupe set is app independent and must survive')
assert.equal(reset.readyNoticeAt, 123, 'unrelated state must survive')

assert.equal(reconcileAppScope(config), false, 'the reset runs once per app change')
assert.equal(defaultChatIdOf(config), '', 'a stale default chat must not be used as a target')

// A message arriving from that chat proves the bot is in it again.
writeFileSync(stateFile, JSON.stringify({
  ...readState(),
  chats: { 'session-b': { chatId: 'oc_old', senderId: 'ou_new', at: 2 } },
}))
assert.equal(defaultChatIdOf(config), '', 'the stale marker must hold while nothing proves otherwise')
forgetChatTarget(config, 'oc_old')
assert.deepEqual(readState().chats, {}, 'forgetChatTarget must drop the dead binding')
assert.equal(readState().staleDefaultChatId, 'oc_old')

// ------------------------------------------------------------ inbound owner
current = { ...current, ownerOpenId: 'ou_new' }
writeFileSync(stateFile, JSON.stringify({ appId: 'cli_new', owner: { openId: 'ou_new', at: 1, source: 'login' } }))
const inboundConfig = {
  ...config,
  sessionId: 'session-b',
  // The allowlist still names the previous app's open_id.
  allowedUsers: ['ou_old'],
  defaultChatId: 'oc_new',
}
current = { ...current, defaultChatId: 'oc_new' }

const message = (id, openId) => ({
  message: {
    message_id: id, chat_id: 'oc_new', chat_type: 'p2p', message_type: 'text',
    content: JSON.stringify({ text: 'hello' }),
  },
  sender: { sender_id: { open_id: openId }, sender_type: 'user' },
})
const logs = () => readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))

await handleInboundEvent(ctx, inboundConfig, { header: { event_id: 'evt-owner' }, ...message('om_owner', 'ou_new') }, new Set())
assert.ok(
  logs().some((line) => line.event === 'inbound' && line.result === 'owner-allowed' && line.senderId === 'ou_new'),
  'the owner must be allowed in even when allowedUsers is stale',
)
assert.equal(
  logs().some((line) => line.event === 'inbound' && line.result === 'dropped' && line.reason === 'sender not in allowedUsers'),
  false,
  'the owner must not be dropped as an unlisted sender',
)

await handleInboundEvent(ctx, inboundConfig, { header: { event_id: 'evt-stranger' }, ...message('om_stranger', 'ou_stranger') }, new Set())
const dropped = logs().find((line) => line.event === 'inbound' && line.result === 'dropped' && line.senderId === 'ou_stranger')
assert.ok(dropped, 'an unlisted non-owner must still be dropped')
assert.equal(dropped.reason, 'sender not in allowedUsers')
assert.equal(dropped.ownerId, 'ou_new', 'the drop record must name the owner')
assert.equal(dropped.ownerAllowed, false, 'the drop record must say the owner is not in the allowlist either')

// ----------------------------------------------------------------- warnings
writeFileSync(stateFile, JSON.stringify({ appId: 'cli_new', staleDefaultChatId: 'oc_old' }))
const warnings = appScopeWarnings({ ...inboundConfig, allowedUsers: ['ou_old'] }, { ownerOpenId: 'ou_new', defaultChatId: 'oc_old' })
assert.equal(warnings.length, 2, `expected an allowlist and a default-chat warning, saw ${JSON.stringify(warnings)}`)
assert.match(warnings[0], /ou_new/)
assert.match(warnings[0], /allowedUsers/)
assert.match(warnings[1], /oc_old/)

console.log('app-scope: all assertions passed')
