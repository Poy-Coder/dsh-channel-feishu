/**
 * Feishu 多账号（方案 A）：一个通道行接多个飞书应用/机器人，每个账号各自
 * 独立状态文件、会话与子工作区。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'dsh-feishu-accounts-'))
process.env.DSH_HOME = home

const { channelAccounts, configForAccount } = await import('../index.js')
const { createFeishuProvider } = await import('../providers/feishu.js')

const accounts = [
  { id: 'fs1', label: '阿彻', appId: 'cli_a', appSecret: 'sec_a', defaultChatId: 'oc_chat1', allowedUsers: ['ou_1'] },
  { id: 'fs2', label: '小满', appId: 'cli_b', appSecret: 'sec_b' },
]
const base = { provider: 'feishu', workspacePath: 'C:/feishu-base' }

test('飞书账号列表包含 app 凭据与独立路径', () => {
  const list = channelAccounts({ ...base, accounts })
  assert.equal(list.length, 2)
  assert.equal(list[0].appId, 'cli_a')
  assert.equal(list[0].appSecret, 'sec_a')
  const first = configForAccount({ ...base, accounts }, list[0])
  const second = configForAccount({ ...base, accounts }, list[1])
  assert.notEqual(first.stateFile, second.stateFile)
  assert.match(first.stateFile, /fs1\.json$/)
  assert.notEqual(first.workspacePath, second.workspacePath)
  assert.match(first.workspacePath, /阿彻$/)
  assert.match(second.workspacePath, /小满$/)
  assert.equal(first.appId, 'cli_a')
  assert.equal(second.appId, 'cli_b')
  assert.equal(first.defaultChatId, 'oc_chat1')
  assert.equal(second.defaultChatId, '')
  assert.equal(first.sessionId, '', '不让多个账号继承单账号会话')
  assert.equal(first.accountId, 'fs1')
  assert.deepEqual(first.allowedUsers, ['ou_1'])
})

test('飞书账号缺凭据被跳过、重复 id 去重', () => {
  const list = channelAccounts({
    ...base,
    accounts: [
      { id: 'empty' },
      { id: 'ok', appId: 'cli_x', appSecret: 'sec_x' },
      { id: 'ok', appId: 'cli_y', appSecret: 'sec_y' },
      { id: 'apponly', appId: 'cli_z' },
    ],
  })
  assert.deepEqual(list.map((account) => account.id), ['ok', 'apponly'])
})

test('飞书 provider 按账号解析凭据，记住 chat/card 归属', async () => {
  const calls = []
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    const body = init.body ? JSON.parse(init.body) : undefined
    calls.push({ url: u, method: init.method ?? 'GET', auth: init.headers?.authorization ?? '', body })
    const json = (payload) => ({ ok: true, status: 200, json: async () => payload })
    if (u.endsWith('/open-apis/auth/v3/tenant_access_token/internal')) {
      return json({ code: 0, tenant_access_token: `tok-${body.app_id}`, expire: 7200 })
    }
    if (u.includes('/open-apis/im/v1/messages')) {
      return json({ code: 0, data: { message_id: 'om_1', chat_id: body?.receive_id ?? 'oc' } })
    }
    if (u.endsWith('/open-apis/cardkit/v1/cards')) return json({ code: 0, data: { card_id: 'card_1' } })
    return json({ code: 0, data: {} })
  }
  try {
    const provider = createFeishuProvider({ ...base, accounts }, {})
    assert.equal(provider.settings('fs1').appId, 'cli_a')
    assert.equal(provider.settings('fs2').defaultChatId, '')
    assert.equal((await provider.settingsAsync('fs2')).appSecret, 'sec_b')

    // Explicit account id: send through fs1.
    calls.length = 0
    await provider.sendText({ chatId: 'oc_chat1', text: '一', accountId: 'fs1' })
    assert.ok(calls.some((c) => c.url.endsWith('/tenant_access_token/internal') && c.body.app_id === 'cli_a'))
    const send1 = calls.find((c) => c.url.includes('/im/v1/messages'))
    assert.equal(send1.auth, 'Bearer tok-cli_a')
    assert.equal(send1.body.receive_id, 'oc_chat1')

    // Inbound tagged fs2 remembers the chat, so a later send without accountId uses fs2.
    const parsed = provider.parseInbound({
      __feishuAccountId: 'fs2',
      message: {
        message_id: 'm2', chat_id: 'oc_chat2', chat_type: 'p2p', message_type: 'text',
        content: JSON.stringify({ text: 'hi' }),
      },
      sender: { sender_id: { open_id: 'ou_2' }, sender_type: 'user' },
    })
    assert.equal(parsed.chatId, 'oc_chat2')
    calls.length = 0
    await provider.sendText({ chatId: 'oc_chat2', text: '二' })
    assert.ok(calls.some((c) => c.url.endsWith('/tenant_access_token/internal') && c.body.app_id === 'cli_b'))
    const send2 = calls.find((c) => c.url.includes('/im/v1/messages'))
    assert.equal(send2.auth, 'Bearer tok-cli_b')

    // A card created by fs1 keeps using fs1 for update/close without accountId.
    calls.length = 0
    const cardId = await provider.card.create({ text: 't', summary: 's', accountId: 'fs1' })
    assert.equal(cardId, 'card_1')
    await provider.card.update({ cardId, content: 'x', sequence: 1 })
    await provider.card.close({ cardId, sequence: 2, summary: 'done' })
    const cardCalls = calls.filter((c) => c.url.includes('/cardkit/v1/cards'))
    assert.ok(cardCalls.length >= 2)
    assert.ok(cardCalls.every((c) => c.auth === 'Bearer tok-cli_a'))

    // Native post send resolves the account through the chat map.
    calls.length = 0
    await provider.sendRichText({
      chatId: 'oc_chat2',
      post: { zh_cn: { title: '', content: [[{ tag: 'text', text: 'x' }]] } },
    })
    const post = calls.find((c) => c.url.includes('/im/v1/messages'))
    assert.equal(post.auth, 'Bearer tok-cli_b')
  } finally {
    globalThis.fetch = realFetch
  }
})
