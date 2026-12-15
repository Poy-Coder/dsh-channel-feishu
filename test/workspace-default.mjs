/**
 * 默认工作区的落盘位置（issue #2）。
 *
 * Linux 上如果忽略 DSH_HOME，会话会被写到 `~/dsh/<slug>` —— 也就是根盘/eMMC。
 * 小主机根盘只有几个 G，微信传几张图就可能写满；而 DSH 自己的状态、凭据、日志
 * 本来就在 DSH_HOME 里，工作区没有理由落到别处。
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { defaultWorkspacePath, workspacePathFor } from '../index.js'

function withEnv(name, value, fn) {
  const saved = process.env[name]
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
  try {
    return fn()
  } finally {
    if (saved === undefined) delete process.env[name]
    else process.env[name] = saved
  }
}

test('Linux 默认工作区遵循 DSH_HOME', () => {
  withEnv('DSH_HOME', '/mnt/sda1/dsh-home', () => {
    const path = defaultWorkspacePath({ provider: 'wechat' }, 'linux')
    assert.match(path, /dsh-home/)
    assert.match(path, /wechat$/)
  })
})

test('没有 DSH_HOME 时才回落到 ~/dsh/<slug>', () => {
  withEnv('DSH_HOME', undefined, () => {
    const path = defaultWorkspacePath({ provider: 'wechat' }, 'linux')
    assert.match(path, /dsh[/\\]wechat$/)
  })
})

test('显式 workspacePath 永远优先于默认值', () => {
  withEnv('DSH_HOME', '/mnt/sda1/dsh-home', () => {
    assert.equal(workspacePathFor({ provider: 'wechat', workspacePath: '/workspace/dsh-wechat' }), '/workspace/dsh-wechat')
  })
})
