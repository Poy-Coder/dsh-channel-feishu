/**
 * Card-safe markdown: an answer that embeds a picture must not break its card.
 *
 * Regression for 2026-12-18: a final answer ending in
 * `![Trellis 工作总览](</D:/tmp/trellis-desktop2.png>)` could not be written to
 * the streaming card — Feishu answered `200570 card contains invalid image
 * keys` because card markdown only renders an image_key this app uploaded. The
 * turn fell back to a plain-text message, so the chat showed the frozen card
 * *and* the full text ("两条回复").
 *
 * Usage: node test/card-images.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'dsh-feishu-card-images-'))
process.env.DSH_HOME = home
writeFileSync(join(home, 'feishu-channel.json'), JSON.stringify({ appId: 'cli_x', appSecret: 'sec_x' }))

const { cardSafeMarkdown, localImagePath, createFeishuProvider } = await import('../providers/feishu.js')
const { plainTextFromMarkdown } = await import('../index.js')
const { markdownToPost } = await import('../providers/post.js')

const dir = mkdtempSync(join(tmpdir(), 'feishu-card-image-file-'))
const png = join(dir, 'shot.png')
// The bytes only have to exist and be non-empty; nothing decodes the picture.
writeFileSync(png, Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex'))
// A second file, so the failed upload below is not answered from the cache.
const png2 = join(dir, 'shot2.png')
writeFileSync(png2, Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex'))

const calls = []
let uploadFails = false
const realFetch = globalThis.fetch
globalThis.fetch = async (url, init = {}) => {
  const u = String(url)
  calls.push({ url: u, method: init.method ?? 'GET', body: typeof init.body === 'string' ? init.body : undefined })
  const json = (payload) => ({ ok: true, status: 200, json: async () => payload })
  if (u.endsWith('/open-apis/auth/v3/tenant_access_token/internal')) {
    return json({ code: 0, tenant_access_token: 'tok', expire: 7200 })
  }
  if (u.endsWith('/open-apis/im/v1/images')) {
    if (uploadFails) return json({ code: 234001, msg: 'upload rejected' })
    return json({ code: 0, data: { image_key: 'img_v3_uploaded' } })
  }
  if (u.endsWith('/open-apis/cardkit/v1/cards')) return json({ code: 0, data: { card_id: 'card_1' } })
  return json({ code: 0, data: {} })
}
test.after(() => { globalThis.fetch = realFetch })

test('本地图片路径：GUI 写法、file:// 与普通绝对路径都能落到文件', () => {
  assert.equal(localImagePath(`<${png}>`), png)
  assert.equal(localImagePath(pathToFileURL(png).href), png)
  if (process.platform === 'win32') {
    // The GUI writes a Windows path with a leading slash; Node would read it as
    // `C:\C:\...`, so the slash has to go before the file is looked up.
    assert.equal(localImagePath(`</${png.replace(/\\/g, '/')}>`), png.replace(/\\/g, '/'))
  }
  assert.equal(localImagePath('https://example.com/a.png'), '')
  assert.equal(localImagePath('img_v3_02ad_e19fca1f'), '')
  assert.equal(localImagePath(''), '')
})

test('本地图片上传成 image_key，同一张图只上传一次', async () => {
  calls.length = 0
  const text = `第一段\n\n![Trellis 工作总览](<${png}>)\n\n最后一段`
  const first = await cardSafeMarkdown('https://open.feishu.cn', 'tok', text)
  assert.equal(first, '第一段\n\n![Trellis 工作总览](img_v3_uploaded)\n\n最后一段')
  const second = await cardSafeMarkdown('https://open.feishu.cn', 'tok', text)
  assert.equal(second, first)
  assert.equal(calls.filter((c) => c.url.endsWith('/open-apis/im/v1/images')).length, 1,
    '每次流式写入都重新上传同一张图会拖慢回答')
})

test('写不进卡片的图片降级成文字，卡片写入不会因此失败', async () => {
  assert.equal(await cardSafeMarkdown('https://open.feishu.cn', 'tok', '![截图](/nope/missing.png)'), '[图片：截图]')
  assert.equal(await cardSafeMarkdown('https://open.feishu.cn', 'tok', '![远程](https://example.com/a.png)'), '[远程](https://example.com/a.png)')
  assert.equal(await cardSafeMarkdown('https://open.feishu.cn', 'tok', '![key](img_v3_02ad_e19fca1f)'), '![key](img_v3_02ad_e19fca1f)')
  assert.equal(await cardSafeMarkdown('https://open.feishu.cn', 'tok', '没有图片'), '没有图片')
  uploadFails = true
  try {
    assert.equal(await cardSafeMarkdown('https://open.feishu.cn', 'tok', `![图](<${png2}>)`), '[图片：图]',
      '上传失败也只是少一张图，不能变成一次失败的卡片写入')
  } finally {
    uploadFails = false
  }
})

test('代码块里的图片语法是示例，不改写', async () => {
  const text = '示例：\n\n```md\n![alt](</D:/tmp/a.png>)\n```\n'
  assert.equal(await cardSafeMarkdown('https://open.feishu.cn', 'tok', text), text)
})

test('行内代码里的图片语法是示例，不改写', async () => {
  const text = '写法是 `![说明](/tmp/a.png)`，卡片里会变成图片。'
  assert.equal(await cardSafeMarkdown('https://open.feishu.cn', 'tok', text), text)
})

test('provider 写卡片前先做图片安全化，footer 写入保持原样', async () => {
  calls.length = 0
  const provider = createFeishuProvider({ provider: 'feishu', workspacePath: '/ws', accounts: [] }, {})
  const cardId = await provider.card.create({ text: `![图](<${png}>)`, summary: 's' })
  assert.equal(cardId, 'card_1')
  const created = calls.find((c) => c.url.endsWith('/open-apis/cardkit/v1/cards'))
  assert.match(created.body, /img_v3_uploaded/)
  calls.length = 0
  await provider.card.update({ cardId, content: `![图](<${png}>)`, sequence: 2 })
  const updated = calls.find((c) => c.url.includes('/elements/md_1/content'))
  assert.match(updated.body, /img_v3_uploaded/)
  calls.length = 0
  await provider.card.update({ cardId, content: '<font color="grey">完成</font>', sequence: 3, elementId: 'note_1' })
  const footer = calls.find((c) => c.url.includes('/elements/note_1/content'))
  assert.equal(JSON.parse(footer.body).content, '<font color="grey">完成</font>')
})

test('降级文本与 native 消息不再原样贴出图片语法', () => {
  assert.equal(
    plainTextFromMarkdown('看这张图\n\n![Trellis 工作总览](</D:/tmp/a.png>)\n\n**完**'),
    '看这张图\n\n[图片：Trellis 工作总览]\n\n完',
  )
  const local = markdownToPost('图：![示意图](/tmp/a.png)')
  assert.deepEqual(local.zh_cn.content[0], [
    { tag: 'text', text: '图：' },
    { tag: 'text', text: '[图片：示意图]' },
  ])
  const remote = markdownToPost('![示意图](https://example.com/a.png)')
  assert.deepEqual(remote.zh_cn.content[0], [
    { tag: 'a', text: '示意图', href: 'https://example.com/a.png' },
  ])
})

console.log('card-images: all assertions passed')
