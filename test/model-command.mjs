/**
 * `/model` lists the catalog with an index and switches by that index.
 *
 * The list is what a user reads in the chat: without a number there is no short
 * way to switch (`/model provider/model` is long and easy to mistype). The index
 * must line up with the printed order, so this pins the exact numbering, the
 * current-route marker, and the range error.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { modelCommand, takeListedModelPick } from '../index.js'

const CATALOG = { a: ['m1', 'm2'], b: ['m3'] }

function harness(current = { provider: 'a', model: 'm1' }) {
  const selected = []
  const llm = {
    async listProviders() {
      return Object.keys(CATALOG).map((id) => ({ id }))
    },
    async listModels(providerId) {
      return (CATALOG[providerId] ?? []).map((id) => ({ id, name: id }))
    },
    async resolveModelInfo(provider, model) {
      if (!CATALOG[provider]?.includes(model)) throw new Error(`unknown ${provider}/${model}`)
      return { reasoning: { efforts: [] } }
    },
  }
  const agent = {
    model: {
      current: () => current,
      select: (next) => selected.push(next),
    },
  }
  const ctx = {
    get: (name) => (name === 'llm' ? llm : undefined),
    agents: { get: () => agent },
  }
  return { ctx, config: { sessionId: 's1' }, selected }
}

test('the listing numbers every row and marks the current route', async () => {
  const { ctx, config } = harness()
  const text = await modelCommand(ctx, config, '')
  const lines = text.split('\n')
  assert.match(text, /当前：a\/m1/)
  assert.match(text, /可用（3）/)
  assert.equal(lines[2], '1. a/m1  ← 当前')
  assert.equal(lines[3], '2. a/m2')
  assert.equal(lines[4], '3. b/m3')
})

test('a bare number switches to the row printed under it', async () => {
  const { ctx, config, selected } = harness()
  assert.equal(await modelCommand(ctx, config, '2'), '已切到 a/m2')
  assert.deepEqual(selected, [{ provider: 'a', model: 'm2' }])
})

test('an out-of-range number is refused instead of guessed', async () => {
  const { ctx, config, selected } = harness()
  assert.match(await modelCommand(ctx, config, '99'), /超出范围（1-3）/)
  assert.match(await modelCommand(ctx, config, '0'), /超出范围（1-3）/)
  assert.deepEqual(selected, [], 'no switch happens on a bad index')
})

test('provider/model and a bare model id still work', async () => {
  const { ctx, config, selected } = harness()
  assert.equal(await modelCommand(ctx, config, 'b/m3'), '已切到 b/m3')
  assert.equal(await modelCommand(ctx, config, 'm2'), '已切到 a/m2')
  assert.deepEqual(selected, [
    { provider: 'b', model: 'm3' },
    { provider: 'a', model: 'm2' },
  ])
})

test('an unknown name names the list instead of silently failing', async () => {
  const { ctx, config } = harness()
  assert.match(await modelCommand(ctx, config, 'nope'), /找不到模型 nope/)
})

test('a bare number after the listing picks the printed row', async () => {
  const { ctx, config } = harness()
  await modelCommand(ctx, config, '', 'chat-1')
  assert.deepEqual(takeListedModelPick('chat-1', '2'), { provider: 'a', id: 'm2', name: 'm2' })
  assert.equal(takeListedModelPick('chat-1', '2'), undefined, 'the listing answers once')
})

test('the listing is spent by whatever comes next', async () => {
  const { ctx, config } = harness()
  await modelCommand(ctx, config, '', 'chat-2')
  assert.equal(takeListedModelPick('chat-2', '好的'), undefined)
  assert.equal(takeListedModelPick('chat-2', '1'), undefined, 'not the next message any more')
})

test('an out-of-range digit spends the listing without a pick', async () => {
  const { ctx, config } = harness()
  await modelCommand(ctx, config, '', 'chat-3')
  assert.equal(takeListedModelPick('chat-3', '99'), undefined)
  assert.equal(takeListedModelPick('chat-3', '1'), undefined)
})

test('a listing belongs to its own chat', async () => {
  const { ctx, config } = harness()
  await modelCommand(ctx, config, '', 'chat-4')
  assert.equal(takeListedModelPick('chat-5', '1'), undefined)
  assert.deepEqual(takeListedModelPick('chat-4', '1'), { provider: 'a', id: 'm1', name: 'm1' })
})
