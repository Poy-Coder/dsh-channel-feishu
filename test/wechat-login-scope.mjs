/**
 * Regression test for the WeChat half of issue #10: a re-scan that returns a
 * different bot.
 *
 * WeChat differs from Feishu in two ways that matter here:
 *   - the default chat is the person's `ilink_user_id`, not a conversation of one
 *     bot, so a new login must not mark it dead (only the remembered session→chat
 *     map, owner and queue belong to the previous bot);
 *   - `ilink_user_id` names the person, so a context token must be stored per bot,
 *     or two bots logged into the same WeChat user echo each other's token.
 * The pre-existing `wechat-context-tokens.json` has no account dimension and must
 * still be honoured for the single-account bot that wrote it.
 *
 * Usage: node test/wechat-login-scope.mjs
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'wechat-login-scope-'))
process.env.DSH_HOME = home
process.env.WECHAT_ACCOUNT_ID = ''
process.env.WECHAT_BOT_TOKEN = ''

const SINGLE = 'bot-one@im.bot'
const OTHER = 'bot-two@im.bot'
const USER = 'user@im.wechat'

writeFileSync(join(home, 'wechat-channel.json'), JSON.stringify({
  botToken: 'token-one', accountId: SINGLE, userId: USER, baseUrl: 'https://ilink.test',
}))
writeFileSync(join(home, 'wechat-accounts.json'), JSON.stringify({
  two: { accountId: OTHER, botToken: 'token-two' },
}, null, 2))
// A token file written before the account dimension existed.
writeFileSync(join(home, 'wechat-context-tokens.json'), JSON.stringify({ [USER]: 'ctx-legacy' }, null, 2))

const {
  apply, registerProvider, reconcileAppScope, appScopeWarnings, defaultChatIdOf,
} = await import('../index.js')
const { createWechatProvider } = await import('../providers/wechat.js')
const { createFeishuProvider } = await import('../providers/feishu.js')

// ------------------------------------------------------------- provider flags
assert.equal(createWechatProvider({}).defaultChatScopedToLogin, false, 'a WeChat default chat is a person, not one bot\'s conversation')
assert.equal(createFeishuProvider({}).defaultChatScopedToLogin, true, 'a Feishu chat_id belongs to the app that was added to it')

// --------------------------------------------------- context tokens per bot
const sent = []
globalThis.fetch = async (url, init) => {
  const href = String(url)
  const body = init?.body ? JSON.parse(String(init.body)) : {}
  if (href.includes('ilink/bot/sendmessage')) {
    sent.push(body)
    return new Response(JSON.stringify({ ret: 0, message_id: `m-${sent.length}` }), { status: 200 })
  }
  return new Response(JSON.stringify({ ret: 0 }), { status: 200 })
}

const provider = createWechatProvider({ provider: 'wechat' })
provider.parseInbound({
  message_id: 1, from_user_id: USER, context_token: 'ctx-one', session_id: 's1',
  __wechatAccountId: SINGLE,
  item_list: [{ type: 1, text_item: { text: 'hi' } }],
})

const tokenOf = (index) => sent[index]?.msg?.context_token

await provider.sendText({ chatId: USER, text: 'one' })
assert.equal(tokenOf(0), 'ctx-one', 'the bot that received the message must echo its context token')

await provider.sendText({ chatId: USER, text: 'two', accountId: OTHER })
assert.equal(tokenOf(1), undefined, 'another bot of the same WeChat user must not echo the first bot\'s token')

const stored = JSON.parse(readFileSync(join(home, 'wechat-context-tokens.json'), 'utf8'))
assert.equal(stored[`${SINGLE}|${USER}`], 'ctx-one', 'a token must be stored under its bot')
assert.equal(stored[USER], 'ctx-legacy', 'the pre-account entry must be left alone')

// The legacy entry still serves the single-account bot that wrote it, and only it.
await provider.sendText({ chatId: USER, text: 'three', accountId: OTHER })
assert.equal(tokenOf(2), undefined, 'the legacy token must not be sent by another bot')

// ------------------------------------------------------- startup scope reset
let current = { appId: SINGLE, defaultChatId: USER, userId: USER, baseUrl: 'https://ilink.test' }
registerProvider('wechat', () => ({
  id: 'wechat',
  label: '微信',
  defaultChatScopedToLogin: false,
  settings: () => current,
  settingsAsync: async () => current,
  async sendText() { return { ok: true, messageId: 'm', chatId: USER } },
  async removeReaction() {},
  parseInbound: () => ({ chatId: USER, senderId: USER, text: 'x' }),
}))

const logFile = join(home, 'wechat-scope.log')
const stateFile = join(home, 'wechat-channel-state.json')
const ctx = { tools: { register: () => () => {} }, logger: { warn() {} }, get: () => undefined }
const config = {
  provider: 'wechat', enabled: true, inboundEnabled: false,
  sessionId: 'session-w', defaultChatId: USER, logFile,
}
apply(ctx, config)

writeFileSync(stateFile, JSON.stringify({
  appId: SINGLE,
  chats: { 'session-w': { chatId: USER, senderId: USER, at: 1 } },
  owner: { openId: USER, at: 1, source: 'login' },
  pendingInbound: [{ keys: ['evt-queued'], at: 1 }],
  seenEvents: ['evt-seen'],
  readyNoticeAt: 123,
}))

// A re-scan for a different bot: same person, new bot.
current = { ...current, appId: OTHER }
assert.equal(reconcileAppScope(config), true, 'a different bot id must trigger the reset')
const reset = JSON.parse(readFileSync(stateFile, 'utf8'))
assert.equal(reset.appId, OTHER)
assert.deepEqual(reset.chats, {}, 'bindings of the previous bot must be dropped')
assert.equal(reset.owner, undefined, 'the previous bot\'s owner must be dropped')
assert.deepEqual(reset.pendingInbound, [], 'the previous bot\'s queue must be dropped')
assert.equal(reset.staleDefaultChatId || '', '', 'a WeChat default chat is the person and must not be marked stale')
assert.equal(defaultChatIdOf(config), USER, 'the person remains a usable default target')
assert.deepEqual(reset.seenEvents, ['evt-seen'], 'the dedupe set must survive')
assert.equal(reset.readyNoticeAt, 123, 'unrelated state must survive')
assert.equal(reconcileAppScope(config), false, 'the reset runs once per login change')

// ----------------------------------------------------------------- warnings
writeFileSync(stateFile, JSON.stringify({ appId: OTHER }))
const warnings = appScopeWarnings(
  { provider: 'wechat', allowedUsers: ['old-user@im.wechat'] },
  { userId: USER, defaultChatId: USER },
)
assert.equal(warnings.length, 1, `expected only the allowlist warning, saw ${JSON.stringify(warnings)}`)
assert.match(warnings[0], /微信登录账号/)
assert.match(warnings[0], /user id/)
assert.doesNotMatch(warnings[0], /open_id/, 'WeChat wording must not mention Feishu open_id')

console.log('wechat-login-scope: all assertions passed')
