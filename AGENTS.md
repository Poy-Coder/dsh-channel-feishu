# AGENTS.md — read this before installing or configuring the plugin

This file is addressed to **the AI agent** that installs or configures the plugin on
someone's machine. The human does not need to read it, but you MUST follow it: the
plugin cannot be useful until a Feishu app, its credentials, and the inbound switch
are all in place, and only you can walk the user through that.

中文摘要：这份文件是写给**替你装插件的 Agent** 的。装完只是第一步，你必须按这里的
步骤引导用户创建**企业自建应用**、拿到凭证、验证链路，并把结果反馈给用户。
不要只装完就说"好了"。

---

## 0. The contract

1. **Never claim success until the verification checklist (§6) passes.** A bundle that
   merely installed proves nothing: inbound is off by default, and credentials are absent.
2. **Never paste an app secret into chat, a commit, or `cordis.patch.yml`.** Put it in the
   DSH credentials store or `~/.dsh/feishu-channel.json` (§4).
3. **Ask before enabling inbound.** Enabling it lets anyone in the Feishu chat drive the
   local agent, and the plugin applies its `permissionPreset` to that workspace's sessions
   (default `workspace-write`, which still lets the model write anywhere inside the workspace).
4. **Report back to the user** with what you configured, what you verified, and what they
   still must do (§7).
5. **A code change ships with its documentation.** Any behavior a user can observe — a new
   default, a new notice, a new config key, a changed message — updates `README.md` (user
   facing) and this file (agent facing) **in the same release**. A release whose notes
   describe behavior the docs do not mention is incomplete, and a doc-only fix is still a
   release: the published README on npm and the GitHub repo both come from these files.

## 1. Install

```bash
dsh plugin add dsh-channel-feishu            # after it is on npm
# or, from the source repository
dsh plugin add Poy-Coder/dsh-channel-feishu
```

If dependencies fail to resolve on a non-ASCII path, install them flat inside the
package directory: `pnpm install --node-linker=hoisted`.

After installing, the three tools exist immediately (`feishu_send_message`,
`feishu_send_file`, `feishu_channel_status`), but **inbound is disabled**:
`inboundEnabled` defaults to `false` because an unattended bidirectional channel is
an explicit choice.

**Every install or update needs a DSH restart.** The channel code is loaded once at
startup with no hot reload: running `dsh plugin add` and leaving DSH up keeps the old
build running, and the symptom is "I updated it but nothing changed". Restart DSH, then
check `feishu_channel_status` — its `pluginVersion` must name the version you installed.

## 2. Create the Feishu app — the type matters

**Your job is to finish the setup for the user, not to hand them a list of steps.** The
scan flow is built for that: it deliberately splits into a call that *starts* a run and a
call that *checks* it, because you must not hold a turn open while someone finds their
phone.

### The agent flow (do this, in order)

1. `node scripts/feishu-login.mjs --begin` — prints JSON with `url`, `qrImage`,
   `userCode`, `expiresInMinutes`. It does **not** wait.
2. **Send the code to the user yourself.** Pick the surface by what actually exists:
   - **Web GUI (the normal first-install case): the user has no channel yet — that is why
     they are installing one, so `feishu_send_file` does not exist.** Use `present` with
     the `qrImage` path so the QR is rendered in the session, and also give `url` and the
     pairing code as text. `present` displays after the turn ends, which is fine: the user
     scans, then says so in the next turn.
   - **An IM session that already works** (re-configuring, or `--fix`): send `qrImage`
     with `feishu_send_file` / `wechat_send_file`.
   - Never rely on the terminal QR alone — the user is not looking at your shell.
3. Tell them plainly: open the link (or scan the image) on their phone, confirm in Feishu,
   then say when done. Say the code expires in `expiresInMinutes`.
4. `node scripts/feishu-login.mjs --poll` — exit 0 = created and credentials saved,
   exit 2 = **still waiting, not an error** (ask again), exit 1 = failed or expired.
   Use `--poll --wait` only if you can afford to block for a few minutes.
5. After success, continue the install yourself: set `inboundEnabled: true` in the profile
   row, restart, send a test message, then run the §6 verification checklist.

`--fix` runs the same flow against the configured app to add scopes a new version needs —
offer it when the log shows a permission error, and again send the image to the user.

Two protocol constraints worth knowing when debugging: `auth_method: client_secret` is
mandatory in the `begin` body (its absence answers `invalid_request`), and a *pending*
poll answers HTTP 400 with `error=authorization_pending` — that is the normal wait state,
not a failure.

The created app is a **PersonalAgent** with `REQUIRED_SCOPES` / `REQUIRED_EVENTS` from
that script attached at creation time, and credentials land in
`~/.dsh/feishu-channel.json` (0600).

Use the console path below only when the tenant needs an admin-controlled enterprise app
instead of a personal one — and even then, walk the user through it step by step rather
than pasting the list.

Tell the user to open <https://open.feishu.cn/app> and use **创建企业自建应用**
("custom app", inside their own tenant).

- **Do not use 商店应用 / ISV / store app.** Store apps are distributed to other tenants;
  events can only reach them through an HTTP callback with a public URL, they cannot use
  the long connection, and most scopes are withheld until review.
- **Do not use 个人版/免费版 personal tenant** when the console offers an enterprise path:
  several scopes (`im:message.p2p_msg`, `contact:user.id:readonly`, `cardkit:card:write`)
  are only grantable in an enterprise (企业) tenant with an admin who can approve releases.
- The app must be **enabled for the bot** («添加应用能力 → 机器人») before Feishu will
  deliver `im.message.receive_v1`.

Required permissions (权限管理):

| Scope | Why |
|---|---|
| `im:message` | send messages |
| `im:message:send_as_bot` | send as the bot |
| `im:message.p2p_msg:readonly` | receive direct messages (or `im:message.group_at_msg:readonly` for groups) |
| `cardkit:card:write` | streaming reply card |
| `im:resource` | upload attachments for `feishu_send_file` |

Event subscription (事件与回调 → 事件配置):

1. Subscription mode: **使用长连接接收事件** (long connection). This is the official
   recommendation for custom apps and needs no public URL; a webhook would require a
   public address, signature verification, and encryption.
2. Add the event **`im.message.receive_v1`** (接收消息 v2.0).
3. Publish a version (版本管理与发布 → 创建版本 → 申请发布). Permission changes and the
   event subscription only take effect **after release is approved**.

Visibility (应用可见范围): the bot must be visible to the user who will chat with it.

## 3. Collect the credentials

In 凭证与基础信息 copy:

- **App ID** (`cli_…`)
- **App Secret**

Write them **without echoing them back to the user**:

```jsonc
// ~/.dsh/feishu-channel.json   (chmod/ACL: user-only)
{ "appId": "cli_…", "appSecret": "…", "region": "feishu" }
```

Or, preferred on this harness, store them in the DSH credentials store as the keys
`FEISHU_APP_ID` and `FEISHU_APP_SECRET`. Resolution order is: row config →
credentials store → environment → the JSON file above.

`region` is `feishu` for open.feishu.cn (China) and `lark` for open.larksuite.com.

## 4. Turn inbound on — with the user's consent

Add to the profile's `cordis.patch.yml` (or the plugin's settings form):

```yaml
- id: feishu-channel
  name: dsh-channel-feishu
  config:
    inboundEnabled: true
    sessionMode: create
    sessionId: session-<a fresh uuid>   # created on the first inbound message
    allowedUsers: ["ou_…"]              # the human's open_id; empty = first sender binds
    workspacePath: ""                   # empty → a non-system-drive default
    permissionPreset: workspace-write     # 显式固定；不写则不改会话原有策略
```

Ask the user for their **open_id** first. `feishu_channel_status` reports `ownerOpenId` once
`scripts/feishu-login.mjs` wrote one (that is the scanner, i.e. the user); otherwise the
easiest path is to have them send one message with `allowedUsers` empty, read the sender id
from `feishu-inbound.log`, then set the allowlist. An empty `allowedUsers` is not "open to
everyone": the first sender binds the channel and later senders are refused — but that
still lets a stranger take it, so prefer listing the open_id up front. The WeChat bundles
do this automatically: the account that scanned the QR is written as the owner at login.

The **owner is always allowed in**, even when it is missing from `allowedUsers`. That is not
a hole in the list (everyone else is still checked): Feishu scopes `open_id` to one app, so
after a re-scan the list names the previous app's ids and would lock the operator out of
their own bot (issue #10). A dropped stranger still logs `dropped / sender not in
allowedUsers` with `ownerId` and `ownerAllowed`, which is how you tell "not on the list"
from "the list is stale".

The three defaults are security-relevant, so state them when you enable inbound:

| Default | Meaning |
|---|---|
| `inboundEnabled: false` | nothing listens until the user opts in |
| `allowedUsers: []` | first sender (Feishu) / logged-in account (WeChat) becomes owner. Not "open to everyone", but not a safe default either: whoever speaks first in a chat that was forwarded or added to a group becomes the owner. Prefer listing the open_id. |
| `permissionPreset: workspace-write` + `applyPermissionPreset: true` | writes stay inside the workspace. The preset also carries `approval: ask`; the plugin now answers that in the chat (see below), so an out-of-workspace action asks instead of silently escalating. `danger-full-access` removes both the confinement and the prompt; a deployment that needs unattended out-of-workspace writes sets it explicitly. **Empty (the default) means "do not touch":** the session keeps whatever policy it already has, so an upgrade never changes existing behaviour. A schema default here once silently downgraded every profile that never set it (issue #4, fixed in 0.9.37). |
| `approvalPrompts: true` + `approvalTimeoutSeconds: 300` | an approval that needs permission is asked in the chat — **as an interactive card on Feishu** (buttons `允许这一次` / `拒绝`, patched in place once settled) and as a numbered text prompt on WeChat. Text replies still work on both. No reply past the timeout counts as refused — silence is never consent. Anything other than a clear yes/no is left to the agent as an ordinary message. |

## 5. What the user will see

- the agent's answer streams into a reply card (headerless, **default width** — `fill`
  leaves only the top corners rounded, so the shape reads as cut off; footer flips from
  `流式输出中` to `完成`) — **unless `answerMode: native`**, in which case the card keeps
  only the progress line and every step's answer leaves as its own native `post` message:
  copyable, searchable, forwardable, and a multi-step turn reads as several messages in
  order. `providers/post.js` converts Markdown to `post` elements, and `finalizeTurn`
  closes such a card with an empty body so the answer is never replayed into it. A
  `post` message has **no table element** (only cards do), so a markdown table degrades
  to `列1 → 列2` lines with a bold header; code blocks, bold, links and `_italic_`
  survive. `snake_case` identifiers must not become italic — the emphasis pattern is
  word-boundary anchored for that reason. Closing such a card moves **only the footer**
  (`note_1` → 完成): writing an empty body is rejected by Feishu with
  `99992402 field validation failed`, which aborts the close and leaves the card frozen
  on 回复中 — a real symptom seen on 2026-11-23;
- **a picture in the answer cannot break the card.** Card markdown renders an image only
  from an image_key this app uploaded (`im/v1/images`); a local path or an `http(s)` URL
  is accepted when the card entity is created, then rejected by every element write with
  `200570 card contains invalid image keys`. On 2026-12-18 an answer ending in
  `![Trellis 工作总览](</D:/tmp/trellis-desktop2.png>)` therefore failed to write: the card
  froze on 流式输出中, `finalizeTurn` fell back to `sendChannelText(plainTextFromMarkdown(…))`,
  and the chat showed the frozen card **and** the full text — the "两条回复" report.
  `cardSafeMarkdown()` in `providers/feishu.js` runs inside `card.create` / `card.update`
  for the answer element only (never the `note_1` footer): local files are uploaded and
  embedded as `![alt](img_…)` (cached per path+mtime+size, so a streaming turn uploads
  once), remote pictures become links, and anything unresolvable becomes `[图片：alt]`.
  Fenced code is left alone. `plainTextFromMarkdown` and `providers/post.js` never paste
  the raw `![alt](path)` syntax either — the fallback text and `native` messages say
  `[图片：alt]`;
- a separate **thinking process** message shows reasoning and tool calls (native CoT);
- the acknowledgement reaction (`reactions`, default **on**) puts a `THINKING` emoji on the
  user's own message while the turn runs. Its only job is the one or two seconds before
  the streaming card exists; after that it duplicates the card, so a user who finds it
  noisy turns it off with `reactions: false` and loses only that brief confirmation;
- slash commands: `/help`, `/status`, `/why`, `/new`, `/rename`, `/stop`, `/model`, `/think`.
  `/why` answers with live state in one line (`正在执行 read_file · 42s · 正常`); it is
  intercepted before the model, so it also works while a turn is running. `/status`
  carries the upgrade notice: `lib/update.js` asks the registry for `latest` at most
  once a day (cached in `<DSH_HOME>/<slug>-update.json`, every failure silent) and the
  status shows `新版本：X 可用（当前 Y）`. It **never updates itself** — the user
  upgrades from DSH's Plugins page, because an upgrade can break a session in use;

## 6. Verification checklist — do all of it

1. `feishu_channel_status` → `configured: true`, `tokenOk: true`, `inboundReady: true`.
2. The user sends one message from Feishu; the answer arrives as a card, and the
   conversation appears under the `飞书` workspace in the GUI (title set, preset
   `danger-full-access`).
3. `feishu-inbound.log` shows `inbound delivered` and `card closed` with `updates > 0`.
4. `/help` replies with the command list and produces **no** model turn.
5. `/model` and `/think` list the current route and effort; `/model` numbers the
   catalog and a bare number as the next message switches to that row (approvals and
   pending questions own numeric replies first); `/model provider/model` still works.
   Switching one is reflected on the next turn.

If any step fails, read the log before changing configuration:
`~/.dsh/feishu-inbound.log` (JSONL, one record per step).

## 7. Report back to the user

Tell them, in this order:

- the app id you configured (never the secret), the workspace path, and whether inbound
  is on;
- **whether you created the app by scanning or they created it in the console** — this
  decides what they still have to do;
- which checks in §6 passed;
- what they must still do (e.g. publish the app version, add a scope, set the allowlist);
- how to stop it: set `enabled: false` (tools off) or `inboundEnabled: false` (no
  connection), or disable the bundle.

If you took the scan path, one thing is worth saying explicitly: **the app was created
with the scopes and events this channel uses**, so there is no permission checklist to
work through — and if a future version needs a new scope, `--fix` adds it with one more
scan instead of a manual trip to the console.

## 8. Stability semantics (so you do not mis-diagnose)

- **History is not replayed.** A long connection receives only events from the moment it
  is established. Messages sent while DSH was off are not delivered later; the user must
  resend, or you must read the chat through the API.
- **Duplicates are suppressed.** Inbound `event_id` values are deduplicated and persisted
  in the channel state file, so a reconnect or restart cannot deliver the same event
  twice. The last 400 ids are kept.
- **One client per app.** Feishu's long connection is clustered: if two processes connect
  with the same app, each event is delivered to only one of them at random. Never run a
  second DSH (or another bot framework) against the same app id; use a second app.
- **Switching from another bot.** If the app was already connected by a third-party
  framework, stop that framework first, or the two clients will steal each other's
  events. Binding a *different* app to this plugin is safe for **sessions** (they are
  app-independent), but not for anything the channel remembered *about* the old app: see
  the next bullet.
- **`open_id` and `chat_id` belong to one app, so a re-scan that creates a new app
  invalidates everything the channel remembered.** The long connection reconnects and the
  status reads "ready" while inbound is dropped as `sender not in allowedUsers` and every
  send answers `230002 Bot/User can NOT be out of the chat` (issue #10). Three layers now
  notice: `scripts/feishu-login.mjs` refuses to inherit `defaultChatId`/`ownerOpenId` when
  the scan returns a different `appId` (and prints ⚠️ that `allowedUsers` needs the new
  ids); `reconcileAppScope()` at startup records `appId` in the state file and, when it
  changed, drops `chats`/`owner`/`pendingInbound` and marks the old `defaultChatId` as
  `staleDefaultChatId` so `defaultChatIdOf()` stops using it; and an outbound `230002` runs
  `forgetChatTarget()` (via the `guardDeadChatTargets` wrapper in `apply()`) which drops the
  dead binding and marks the default stale. `seenEvents` and session bindings survive — they
  are app-independent. The allowlist is never rewritten automatically: `/status` and
  `feishu_channel_status` report it as a ⚠️ line instead (`appScopeWarnings`).
- **Rate limits are real.** Feishu returns `230020` when a chat is written too fast; the
  card writer stays at ~200 ms per update, backs off 2 s on that error, and retries the
  final close once. Do not lower the interval.
- **One writer per card.** CardKit numbers writes per card entity: a write whose `sequence`
  is not greater than the last applied one fails with `300317 sequence number compare
  failed`. The streaming flush and the turn's closing write must never be in flight at the
  same time, so the plugin chains every write to one card. If the close loses that race
  the turn falls back to re-posting the answer, and the chat shows two cards.
- **A reconnect can come back deaf.** The SDK's `onReconnected` reports a socket that
  answers pings but no longer receives events; outbound REST keeps working, so nothing
  looks broken. Two guards cover it: a reconnect that sees no inbound event for three
  minutes rebuilds the client, and while connected the plugin polls the chat history every
  two minutes (`reconcile`). Both rely on the message-id dedupe, so a rebuilt connection
  cannot answer the same message twice.
- **Connection news is throttled, not streamed.** A drop has to last 90 s before the chat
  is told (every drop seen so far healed in 8–24 s); the "recovered" card is sent only when
  the drop was announced, so a self-healing blip produces no message at all. Connection
  notices share a 10-minute floor, and three drops inside a 10-minute window collapse into a
  single "connection unstable" card instead of a pair per drop.
- **WeChat has no history API, so it fakes one with saved cursors.** `getUpdates` ignores
  an empty cursor's backlog but DOES answer an older cursor with the messages it already
  passed (verified live), so `saveWechatCursor` keeps one cursor per minute for two days
  and `listRecentMessages` cold-reads the cursor that predates the reconcile window. That
  closes the gap the Feishu catch-up covers through the messages API. The cold read never
  writes the live cursor back, and it is throttled to one call per five minutes.
- **`region` must reach the long connection too, not just `baseUrl`.** The SDK's
  `WSClient` defaults `domain` to `Domain.Feishu`; an international app then dials the
  China host and the handshake answers `1000040351 Incorrect domain name` — `ready` stays
  false and inbound goes silent while REST keeps working, which reads like a network
  problem (issue #8). `wsDomainOf(region, Domain)` is the single mapping point;
- **The catch-up poll follows activity, not a fixed clock.** One `reconcile` run costs
  one base-API call; a free/standard Feishu tenant allows 10,000 a month shared across
  all self-built apps, so a flat 2-minute poll (21,600/month) empties the quota in about
  fourteen days and then *every* call fails with `99991403` (issue #6). `nextReconcileDelay`
  returns 2 min while the chat is active (inbound within 10 min), 10 min while warm
  (within an hour), and 30 min cold. The look-back window is independent: only the
  interval spends quota. **WeChat keeps the flat 2-minute loop**: its cold read is already
  rate-limited inside the provider (`COLD_READ_MIN_GAP_MS`), and slowing its catch-up
  would delay recovery without saving a documented budget.
  `feishu_channel_status` reports today's count and the current interval, so a user can
  see the burn rate before the quota runs out. **`reconcile: false` removes the timer
  entirely** (`reconcileEnabled`), which is how to test whether the socket alone is
  enough: with it off, `/status` says 补拉：已关闭 and no history pull is spent — at the
  cost of no longer noticing a deaf socket;
- **CoT events are byte-bounded.** The platform counts UTF-8 bytes; a long Chinese
  reasoning block must be chunked (the plugin does this). `10001 event[N] content too
  long` means the payload exceeded the budget.
- **A streaming card dies after ~10–20 minutes, so long turns must rebuild it.** The
  platform closes the streaming entity and then answers `200850 card streaming timeout`
  or `300309 streaming mode is closed` to further writes. Both codes are the same event
  and both must reach the recovery branch (`isStreamingClosed`), which drops the card,
  clears `cardFailed` (otherwise `ensureCard` refuses to build a replacement) and starts
  a fresh one — six times, about two hours. Classifying only `300309` was the bug behind
  a frozen card on a 19-minute turn (2026-11-24);
- **A plain-text channel (WeChat) gets progress on a cadence, not a stream.** With no
  editable message there is no card to update, so `providers/text-stream.js` pushes one
  progress bubble after `textProgressSeconds` (30 s), then one per gap (180 s), at most three per
  turn. The answer is ONE plain-text message at turn end (only >1800 chars split; over 4000 the
  overflow is a follow-up message). Per-segment/step pushing was tried in 0.1.40/0.1.41 and
  withdrawn in 0.1.42 because every segment became a separate noisy WeChat message; the
  `card.step` hook and `engine.flushStep` were removed with it. The `/why` hint lives **only** on the first WeChat bubble (`· /why 看状态`): a
  plain-text chat otherwise never discovers the command, while a Feishu card is already
  updating and must stay terse — do not put the hint into `progressText`, which both
  channels share. Two traps live here: a dedupe key that strips the elapsed time makes
  every later bubble look identical and suppresses the cadence entirely (that was the
  bug where only the 30 s bubble ever appeared), and the WeChat row loads a **generated
  copy** (`dsh-channel-wechat`), so editing the source alone leaves WeChat on old code —
  run `build-wechat.mjs` (or `sync-check.ps1` will report it).

- **WeChat voice is read as its transcript, not as audio (issue #6).** `item.type=3`
  is `ITEM_VOICE`; `parseInbound` takes `voice_item.text` and appends it after any
  `text_item` with a newline. A voice item with no/blank transcript sets
  `unsupported = 'voice:no-text'`, which drops the message with a log line — never an
  empty turn. The SILK audio is not downloaded or decoded.
- **WeChat outbound media must round-trip at every length (issue #7).** `aesEncrypt`
  runs `update` + `final` on ONE `aes-128-ecb` cipher. Splitting them across two
  ciphers emits only the padding block from `final()`, so any plaintext whose length is
  not a multiple of 16 loses its tail silently: `getuploadurl`/upload succeed and the
  phone opens a truncated file. `test/wechat-provider.mjs` uploads 0/1/15/16/17/20/31/
  32/33/48/64/65-byte files plus a PNG, then decrypts the captured upload body with the
  per-upload `aeskey`.

## 8b. Multi-account bounds

(`accounts` or the provider's `feishu-accounts.json`/`wechat-accounts.json` login file)
is the only multi-account mechanism: each entry owns its state file
(`<stateFile minus .json>.<id>.json`), a sub-workspace under `workspacePath/<label>`,
and its own session. `configForAccount()` clears the inherited `sessionId` and
`defaultChatId` so two accounts can never share one conversation or one default chat.
For Feishu the entry carries `appId`/`appSecret` (plus optional `region`/
`defaultChatId`/`allowedUsers`); the provider resolves credentials per account and
remembers chat/card/message/cot → account in process-local maps. `connect({accountId})`
tags inbound events with `__feishuAccountId`; the provider's `parseInbound` wrapper
records the mapping. Tools resolve the account from `exec.agent`'s session against
each account's state file (`accountIdForExec`), so one tool registration serves every
account. Never let an account fall back to the single-account credentials file: mixing
appIds/secrets/defaultChatId across apps is worse than missing credentials. Runtime
markers stay per account (`runtimeMarkerPath` keeps the `-state.<id>` suffix).
`scripts/feishu-login.mjs --account <id> [--label ...]` writes `feishu-accounts.json`
(with `ownerOpenId` when the registration returns it); the provider's `extraAccounts()`
advertises them and `startInbound` starts them within one 15 s poll — no restart. A
file-only account carries no config entry, so the provider resolves its appId/appSecret
from that file, and its `allowedUsers` comes from `ownerOpenId` when present. The
framework reads the same `ownerOpenId` (`bindOwnerFromCredentials` prefers it over the
WeChat `userId`), so a file-only account gets an owner before its first message, and an
owner bound by an earlier login is rebound when the credentials name a different
`open_id` — the app-scope reset of issue #10 relies on that.

### The login owns the state (issue #10)

`state.appId` records which login wrote the state (the Feishu appId, or the WeChat
`ilink_bot_id`). `reconcileAppScope()` compares it with the current credentials and,
when it changed, drops the session→chat map, the owner and the queued inbound while
keeping `seenEvents`. Whether the *default chat* dies with the login is the
provider's answer: `provider().defaultChatScopedToLogin`. Feishu declares `true`
(a `chat_id` belongs to the app that was added to it — 230002 after a new app);
WeChat declares `false` (the default chat is the person's `ilink_user_id`, which a
new bot may still reach). Only a `true` provider gets `staleDefaultChatId`.
WeChat context tokens are stored per bot (`<accountId>|<userId>` keys in
`wechat-context-tokens.json`); the pre-0.1.47 bare-`userId` entries are still read,
but only for the single-account bot in `wechat-channel.json`.

### A failed send must not mute the channel forever (0.9.60)

`forgetChatTarget()` writes `staleDefaultChatId` after one `230002`, which is right
when the app changed or the bot really left the chat, but that error can also be
transient. The marker is cleared as soon as the **same** chat is proved reachable
again; neither the configured `defaultChatId` nor credentials are rewritten:

- `noteChatReachable(config, chatId, source)` clears only a matching marker in the
  given scope's state file and logs `channel/default-chat-recovered`.
- `recoverStaleDefaultChat(config)` calls `provider().checkStatus()` and clears only
  on `defaultChatUsable === true`. `false`, `undefined`, a thrown error, or a
  different chat leaves the marker untouched. `startInboundForAccount` calls it
  once at startup and then only while the marker exists, at 1→2→4… minutes capped
  at 30 (one probe in flight at a time); a healthy channel spends zero calls. This probe runs even with
  `reconcile: false` because it protects outbound replies, not history catch-up.
- `statusTool` does the same when its `checkStatus` probe returns usable=true,
  and every successful guarded outbound call (`guardDeadChatTargets`) clears a
  matching stale marker.
- `switchToNewSession()` calls `rememberChat()` immediately, including bare `/new`
  (previously only a first prompt bound the new session). The inbound `/new` that
  arrived during the 2026-12-29 incident proved the chat was alive but left the
  old stale marker in place and its confirmation failed with 230002.

Tests: `test/stale-heal.mjs` (status probe, send success, inconclusive probes,
bare `/new` binding) and `test/stale-heal-auto.mjs` (startup self-heal without a
tool call, no extra probe when healthy).

### DSH 0.4.x version range (0.9.60, issue #11)

The manifest range `engines.dsh` is `>=0.2.2-rc.3 <0.5.0`. The previous upper
bound `<0.4.0` excluded formal 0.4.x releases after the alpha/beta prereleases
(`0.4.1-alpha.1` is above `0.4.0`), so Plugin Manager rejected the bundle as
`incompatible-version` even though the interfaces the plugin uses did not change.
The built-in `PLUGIN_DSH_RANGE` / `versionSatisfies` runtime-mismatch warning reads
this same manifest field, so widening the manifest covers both checks. Publish
0.9.60 (or newer) after validating against the alpha; do not ask users to pin a
version exemption for the new range.

## 9. How this differs from other Feishu plugins (tell the user if they ask)

- **Group chat is deliberately out of scope, and there is a better tool for it.** This
  plugin assumes one person, one machine, one long session; group chat inverts all three
  (many speakers, per-group isolation, flood control). `@czwjss/feishu-bot-im` already
  ships it properly — @-trigger only, group eavesdropping (last 20 messages, up to 500,
  injected as context on the next @), quoted-message context, @-tag sanitising — and
  `@michengai/dsh-im-connect` covers multi-platform groups with admission control. Point
  people there instead of re-implementing; issue #7 is the conversation that settled it.
  If someone only wants group messages archived to files (no agent in the conversation),
  that is a different, much smaller feature — ask before assuming.

- **No prompt injection**: the inbound message is delivered verbatim; no chat id, no
  "answer with tool X" preamble, so the conversation log stays clean.
- **Binds the session the user already sees** (desktop profile, `飞书` workspace,
  auto-named, unattended preset) instead of running a separate headless process.
- **Native thinking process** (Feishu CoT) plus streaming card, reactions and slash
  commands, in one small dependency-light package.

## 10. Releasing

### Keep README's 最近更新 table current

The README carries a short 最近更新 table near the top: it is the only place a casual
visitor can tell the project is still alive without reading 50 releases. Add a row for
anything a user would notice (a fixed bug, a new switch, a behaviour change) — not for
internal refactors. Keep it to the last ~6 entries; older ones belong in the release
notes, which remain the full record.

This package ships often — several times a day while a bug is being chased. That is a
deliberate trade (fast fixes over long release trains), and it moves the weight onto two
rules instead of onto a slow cadence:

- **Never publish a tarball whose contents were not checked.** `release.ps1` runs
  `pack-check.ps1` before `npm publish`: it packs the artifact and fails when
  `package/index.js`, `package/lib/`, `package/providers/` or `package/README.md` are
  missing. This exists because `dsh-channel-wechat-ilink@0.1.28` shipped without `lib/`,
  and every user who installed it got a plugin that could not load.
- **Start every release note with what it asks of the user**, so the `/status` line
  "新版本可用" is actionable without opening a changelog:

  | prefix | meaning |
  |---|---|
  | `安全：` | update now |
  | `修复：` | worth updating (a real bug) |
  | `功能：` | optional, take it if you want the feature |
  | `文档：` | can be skipped |

The version number alone never says whether an update matters; the prefix does.
