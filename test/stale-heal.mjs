/**
 * Regression test: a transient 230002 must not mute the channel forever.
 *
 * `forgetChatTarget()` marks the default chat stale after one failed send, but
 * Feishu can recover the chat while the socket stays ready. The marker then
 * blocked every reply until someone edited the state file by hand, and a bare
 * `/new` (which never called `rememberChat`) kept it stuck. These assertions
 * prove the channel re-checks and heals instead.
 *
 * Usage: node test/stale-heal.mjs
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'feishu-stale-heal-'))
process.env.DSH_HOME = home
const logFile = join(home, 'stale-heal.log')
const stateFile = join(home, 'staleheal-channel-state.json')

const {
  apply, handleInboundEvent, registerProvider,
  defaultChatIdOf, noteChatReachable, recoverStaleDefaultChat,
} = await import('../index.js')
const { parseInboundEvent } = await import('../providers/feishu.js')

let statusReply = {
  configured: true, tokenOk: true, appId: 'cli_test', defaultChatId: 'oc_back',
  defaultChatUsable: undefined, defaultChatError: '', error: '',
}
let statusError
let statusCalls = 0
const sent = []
registerProvider('staleheal', () => ({
  id: 'staleheal',
  label: 'staleheal',
  settings: () => ({ appId: 'cli_test', appSecret: 'x', defaultChatId: 'oc_back', region: 'feishu' }),
  settingsAsync: async () => ({ appId: 'cli_test', appSecret: 'x', defaultChatId: 'oc_back', region: 'feishu' }),
  async checkStatus() {
    statusCalls += 1
    if (statusError) throw statusError
    return { ...statusReply }
  },
  async sendText(input) {
    sent.push(input)
    return { ok: true, messageId: `om_${sent.length}` }
  },
  async removeReaction() {},
  parseInbound: parseInboundEvent,
}))

const registered = new Map()
const ctx = {
  tools: { register: (definition) => { registered.set(definition.name, definition); return () => {} } },
  logger: { warn() {} },
  get: () => undefined,
}
const config = {
  provider: 'staleheal', enabled: true, inboundEnabled: false,
  sessionId: 'session-a', defaultChatId: 'oc_back', logFile,
}
apply(ctx, config)

const readState = () => JSON.parse(readFileSync(stateFile, 'utf8'))
const writeStale = (patch = {}) => writeFileSync(stateFile, JSON.stringify({
  appId: 'cli_test', staleDefaultChatId: 'oc_back', staleDefaultChatAt: 1, chats: {}, ...patch,
}))
const readLog = () => readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
const statusTool = registered.get('staleheal_channel_status')
const sendTool = registered.get('staleheal_send_message')
assert.ok(statusTool && sendTool, 'the fake provider must register its channel tools')

// `apply` fires the "inbound disabled" notice without awaiting it; that notice
// itself is a successful send whose new success hook can clear a stale marker.
// Let it settle before seeding the stale states this test is about.
await new Promise((resolve) => { setTimeout(resolve, 20) })

// ------------------------------------------------------- status probe heals
writeStale()
statusReply = { ...statusReply, defaultChatUsable: true }
assert.equal(defaultChatIdOf(config), '', 'the stale marker blocks replies before the probe')
const report = await statusTool.execute({}, {})
assert.equal(report.defaultChatUsable, true)
assert.equal(report.warnings.some((line) => /属于上一个应用|已停止使用/.test(line)), false,
  'a usable chat must not still be reported as belonging to a previous app')
assert.equal(readState().staleDefaultChatId || '', '', 'checking status must clear the proved stale marker')
assert.equal(defaultChatIdOf(config), 'oc_back', 'the default chat is a reply target again')
assert.ok(readLog().some((line) => line.event === 'channel' && line.result === 'default-chat-recovered'
  && line.source === 'status-probe'), 'the self-heal must be visible in the diagnostics log')

// ------------------------------------ inconclusive probes must keep the marker
for (const defaultChatUsable of [false, undefined]) {
  writeStale()
  statusReply = { ...statusReply, defaultChatUsable, defaultChatError: defaultChatUsable === false ? 'Feishu 230002' : '' }
  assert.equal(await recoverStaleDefaultChat(config), false, `usable=${defaultChatUsable} must not clear the marker`)
  assert.equal(readState().staleDefaultChatId, 'oc_back')
  assert.equal(defaultChatIdOf(config), '')
}
writeStale()
statusError = new Error('temporary network failure')
assert.equal(await recoverStaleDefaultChat(config), false, 'a failed probe must not clear the marker')
assert.equal(readState().staleDefaultChatId, 'oc_back')
statusError = undefined

// A usable probe clears only the chat it actually checked.
writeStale()
assert.equal(noteChatReachable(config, '', 'oc_some_other_chat', 'test'), false,
  'another chat answering is no evidence about the stale chat')
assert.equal(readState().staleDefaultChatId, 'oc_back')
statusReply = { ...statusReply, defaultChatUsable: true, defaultChatError: '' }
assert.equal(await recoverStaleDefaultChat(config), true, 'a usable probe restores the default chat')
assert.equal(readState().staleDefaultChatId || '', '')
assert.equal(defaultChatIdOf(config), 'oc_back')
assert.ok(readLog().some((line) => line.event === 'channel' && line.result === 'default-chat-recovered'
  && line.source === 'recovery-probe'), 'the background probe must log its recovery')

// --------------------------------------------- explicit successful send heals
writeStale()
sent.length = 0
const other = await sendTool.execute({ text: 'to another chat', receiveId: 'oc_other' }, {})
assert.equal(other.ok, true)
assert.equal(readState().staleDefaultChatId, 'oc_back', 'success against another chat must not clear the marker')
const sentAgain = await sendTool.execute({ text: 'prove oc_back works', receiveId: 'oc_back' }, {})
assert.equal(sentAgain.ok, true)
assert.equal(sent.at(-1).chatId, 'oc_back')
assert.equal(readState().staleDefaultChatId || '', '', 'a successful send proves the chat is reachable')
assert.equal(defaultChatIdOf(config), 'oc_back')

// ------------------------------------- bare /new binds its new session and heals
writeStale({
  sessionId: 'session-old',
  owner: { openId: 'ou_user', at: 1 },
  chats: { 'session-old': { chatId: 'oc_back', senderId: 'ou_user', at: 1 } },
})
sent.length = 0
let createdSession
const newCtx = {
  logger: { warn() {} },
  get: () => undefined,
  agents: {
    get: () => undefined,
    create: async (options) => {
      createdSession = options.sessionId
      return {
        agent: {
          session: { id: options.sessionId, log: [] },
          followup: async () => {},
          whenIdle: async () => {},
        },
        dispose: async () => {},
      }
    },
  },
}
const newEvent = {
  header: { event_id: 'evt-new-after-recovery' },
  sender: { sender_type: 'user', sender_id: { open_id: 'ou_user' } },
  message: {
    message_id: 'om_new_after_recovery', message_type: 'text', chat_id: 'oc_back', chat_type: 'p2p',
    content: JSON.stringify({ text: '/new' }), mentions: [],
  },
}
await handleInboundEvent(newCtx, { ...config, sessionId: 'session-old', sessionMode: 'create' }, newEvent, new Set())
const afterNew = readState()
assert.match(createdSession, /^session-[0-9a-f-]{36}$/)
assert.equal(afterNew.sessionId, createdSession)
assert.equal(afterNew.staleDefaultChatId || '', '', 'a bare /new must not leave the default chat stale')
assert.equal(afterNew.chats[createdSession]?.chatId, 'oc_back', 'the new session must be bound to its origin chat right away')
assert.equal(sent.length, 1, 'the /new confirmation must be sent')
assert.equal(sent[0].chatId, 'oc_back')
assert.match(sent[0].text, /已开新会话/)

console.log('stale-heal: all assertions passed')
