/**
 * 多账号：每个微信 bot 一份状态文件、一个会话、一个子工作区。
 *
 * 单账号（不填 accounts）必须保持旧行为——文件路径、会话、工作区都不变，
 * 否则升级会让现有部署“看起来一样但读不到旧会话”。
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { channelAccounts, configForAccount } from '../index.js'

const base = { provider: 'wechat', workspacePath: 'C:/base-workspace' }
const accounts = [
  { id: 'wx1', label: '账号A', accountId: 'bot-1@im.bot', botToken: 'token-1' },
  { id: 'wx2', label: '账号B', accountId: 'bot-2@im.bot', botToken: 'token-2' },
]

test('no accounts = legacy single account, untouched config', () => {
  assert.deepEqual(channelAccounts(base), [])
  assert.equal(configForAccount(base, undefined), base)
})

test('各账号的 stateFile 与子工作区互不相同', () => {
  const list = channelAccounts({ ...base, accounts })
  assert.equal(list.length, 2)
  const first = configForAccount({ ...base, accounts }, list[0])
  const second = configForAccount({ ...base, accounts }, list[1])
  assert.notEqual(first.stateFile, second.stateFile)
  assert.match(first.stateFile, /wx1\.json$/)
  assert.match(second.stateFile, /wx2\.json$/)
  assert.notEqual(first.workspacePath, second.workspacePath)
  assert.match(first.workspacePath, /账号A$/)
  assert.match(second.workspacePath, /账号B$/)
})

test('账号条目补上自己的凭据', () => {
  const list = channelAccounts({ ...base, accounts })
  const first = configForAccount({ ...base, accounts }, list[0])
  assert.equal(first.accountId, 'bot-1@im.bot')
  assert.equal(first.botToken, 'token-1')
})

test('缺凭据的条目被跳过', () => {
  const list = channelAccounts({ ...base, accounts: [{ id: 'empty' }, { id: 'ok', accountId: 'b@im.bot' }] })
  assert.deepEqual(list.map((account) => account.id), ['ok'])
})

test('重复 id 只保留第一个', () => {
  const list = channelAccounts({ ...base, accounts: [...accounts, { id: 'wx1', accountId: 'other@im.bot' }] })
  assert.equal(list.length, 2)
  assert.equal(list[0].accountId, 'bot-1@im.bot')
})
test('账号级白名单覆盖全局', () => {
  const config = { ...base, allowedUsers: ['global-user'], accounts: [{ id: 'wx1', accountId: 'b@im.bot', allowedUsers: ['u1', 'u2'] }] }
  const list = channelAccounts(config)
  const accountConfig = configForAccount(config, list[0])
  assert.deepEqual(accountConfig.allowedUsers, ['u1', 'u2'])
})

test('账号没写白名单时继承全局', () => {
  const config = { ...base, allowedUsers: ['global-user'], accounts: [{ id: 'wx2', accountId: 'c@im.bot' }] }
  const list = channelAccounts(config)
  const accountConfig = configForAccount(config, list[0])
  assert.deepEqual(accountConfig.allowedUsers, ['global-user'])
})