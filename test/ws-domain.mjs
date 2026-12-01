/**
 * 国际版（Lark）的长连接域名。
 *
 * SDK 的 `WSClient` 把 `domain` 默认成 `Domain.Feishu`。国际版应用不传这个参数时，
 * 长连接会去连国内域名，握手直接返回 `1000040351 Incorrect domain name`：`ready`
 * 永远 false，消息一条也进不来。REST 走 `baseUrl` 所以看着正常——只有长连接坏，
 * 这正是最容易被误判成「网络问题」的形态（issue #8）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { wsDomainOf } from '../providers/feishu.js'

// 和 SDK 的 Domain 枚举同值：Feishu = 0，Lark = 1
const Domain = Object.freeze({ Feishu: 0, Lark: 1 })

test('region=lark 用国际版域名', () => {
  assert.equal(wsDomainOf('lark', Domain), Domain.Lark)
  assert.equal(wsDomainOf('Lark', Domain), Domain.Lark, '大小写不该影响结果')
})

test('region=feishu 用国内域名', () => {
  assert.equal(wsDomainOf('feishu', Domain), Domain.Feishu)
})

test('没配置 region 时退回国内（不能变成 undefined 传给 SDK）', () => {
  assert.equal(wsDomainOf(undefined, Domain), Domain.Feishu)
  assert.equal(wsDomainOf('', Domain), Domain.Feishu)
  assert.equal(wsDomainOf(null, Domain), Domain.Feishu)
})

test('返回值必须是 SDK 枚举里的成员，不能是字符串', () => {
  // 传错类型时 SDK 会拿它拼 host，拼出来的地址谁也连不上
  for (const region of ['lark', 'feishu', undefined]) {
    const value = wsDomainOf(region, Domain)
    assert.equal(typeof value, 'number', `${region} 返回了 ${typeof value}`)
    assert.ok(Object.values(Domain).includes(value))
  }
})
