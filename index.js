/*
 * Host half of the KM mindmap bundle: `POST /km-mindmap/save`.
 *
 * The bundle had no Host behaviour in M1a. M1b adds exactly one route, shaped
 * after the official `dsh-host-open-in-app` Host precedent (same `sendJson` /
 * `sendMethodNotAllowed` / `readBoundedBody` helpers, same `ctx.effect(() =>
 * ctx.webServer.register({ kind:'exact', auth:'required', path, handler }))`
 * registration, same `peer?.principal.kind !== 'owner'` gate).
 *
 * Design: `.pipeline/design/Q-004/design.md` §4 (save protocol), §3.3 (content
 * identity guard, Client side), §7 (risk handling). Implementation facts that
 * differ from the design text are recorded in NOTES-M1b.md and are driven by
 * inspected Host Service contracts, not by preference:
 *
 *   1. `ctx.fs.writeText(target, text, expected?, signal?, sandboxPolicy?)`
 *      takes `expected: { kind: 'replaceIfVersion', version }` — not `{ version }`.
 *   2. The Client's `bytes-complete` content carries no file version, so the
 *      concurrency token is `WorkspaceFileStat.version` (from the Client `file`
 *      resource, i.e. `ctx.fs.stat().version`) plus `baseDigest`, a sha256 of
 *      the bytes the editor opened. Both are verified; the digest closes the
 *      window where a version newer than the displayed bytes would otherwise
 *      let a save overwrite an external edit.
 *   3. Only `webServer` can be a hard dependency: this Cordis `inject` has no
 *      required/optional split (object form = intercept config), so every other
 *      service is resolved per request with `ctx.get()` and reported as
 *      `KM_DEPENDENCY_MISSING` rather than crashing the bundle.
 *
 * What this route must never do: write outside the session workspace, save a
 * non-`.km` file, overwrite the original before the backup is on disk, or
 * append anything to the Session log (this operation has no session events).
 */

import { createHash } from 'node:crypto'

/** Cordis function-plugin name; matches the bundle patch row id. */
export const name = 'km-mindmap'

/** The route carrier is the only hard dependency: without it there is no seat. */
export const inject = ['webServer']

/** The single route this bundle owns. */
const SAVE_PATH = '/km-mindmap/save'

/** Mind-map bodies, not attachments: 8 MiB is the design ceiling (§4.1). */
const MAX_BODY_BYTES = 8 * 1024 * 1024

/** The backup is a byte copy; a `.km` larger than this is refused, never half-backed-up. */
const MAX_FILE_BYTES = 32 * 1024 * 1024

/** Client `file` resource addresses: `dsh-resource://file/session/<id>/<path>`. */
const FILE_ADDRESS_PREFIX = 'dsh-resource://file/'

/** The address path prefix inside a `file` resource address. */
const SESSION_PREFIX = 'session/'

/** JSON response with the two headers every route here needs. */
function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

/** Stable error envelope: `code` is the contract, `message` is for the Client copy map. */
function fail(res, status, code, message, details) {
  sendJson(res, status, details === undefined
    ? { ok: false, code, message }
    : { ok: false, code, message, ...details })
}

/** 405 with the route's one supported method, body-less like the official precedent. */
function sendMethodNotAllowed(res, allow) {
  res.statusCode = 405
  res.setHeader('allow', allow)
  res.end()
}

/** Collect a bounded request body as UTF-8 text; null past the ceiling (stream drained). */
async function readBoundedBody(req) {
  const chunks = []
  let size = 0
  // An http server streams Buffer chunks when setEncoding was never called.
  for await (const chunk of req) {
    size += chunk.byteLength
    if (size > MAX_BODY_BYTES) {
      // Drain the remainder so the refusal is a readable response, not a socket cut.
      req.resume()
      return null
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size).toString('utf8')
}

/** True only for a non-array object literal (the shapes a `.km` document may have). */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Decode one address segment; null when the escape sequence is malformed. */
function decodeSegment(text) {
  try {
    return decodeURIComponent(text)
  } catch {
    // A body that fails to decode is exactly the "not a path I understand" case.
    return null
  }
}

/**
 * Turn a Client resource address into the path the Host should open.
 *
 * Accepted spellings: `dsh-resource://file/session/<sessionId>/<path>` and the
 * bare `session/<sessionId>/<path>`. The address may be absolute (`C:/…`,
 * `/…`) or workspace-relative; resolution and containment happen later.
 * @param address - the `address` field received on the wire.
 * @param sessionId - the session the request claims.
 * @returns the normalized path, or null when the address is not a save address.
 */
function pathFromAddress(address, sessionId) {
  let value = String(address).trim()
  if (value.startsWith(FILE_ADDRESS_PREFIX)) value = value.slice(FILE_ADDRESS_PREFIX.length)
  if (!value.startsWith(SESSION_PREFIX)) return null
  // Windows backslashes never appear in a Client-built address; refuse them here
  // so no segment check below can be walked past by a separator it cannot see.
  if (value.indexOf('\\') !== -1) return null

  const rest = value.slice(SESSION_PREFIX.length)
  const slash = rest.indexOf('/')
  if (slash <= 0) return null
  const claimed = decodeSegment(rest.slice(0, slash))
  if (claimed === null || claimed !== sessionId) return null

  const segments = rest.slice(slash + 1).split('/')
  const leadingSlash = segments.length > 1 && segments[0] === ''
  const body = leadingSlash ? segments.slice(1) : segments
  if (body.length === 0) return null
  const decoded = []
  for (const segment of body) {
    const part = decodeSegment(segment)
    // Empty (trailing `/`, doubled `/`), `.` and `..` are all refused: a save
    // target is one existing file, never a traversal.
    if (part === null || part === '' || part === '.' || part === '..') return null
    decoded.push(part)
  }
  return (leadingSlash ? '/' : '') + decoded.join('/')
}

/** True when the path names a `.km` file (case-insensitive, design §4.1 step 5). */
function isKmPath(path) {
  return path.toLowerCase().endsWith('.km')
}

/** sha256 of the given bytes, hex; the token the Client sends as `baseDigest`. */
function digestOf(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/** The one documented text encoding: UTF-8, LF, 2 spaces, one trailing newline (§4.2). */
function serialize(document) {
  return `${JSON.stringify(document, null, 2)}\n`
}

/** Stable JSON text with recursively sorted keys, for semantic (not byte) equality. */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    const keys = Object.keys(value).filter(key => value[key] !== undefined).sort()
    return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  const text = JSON.stringify(value)
  return text === undefined ? 'null' : text
}

/**
 * Merge one exported mind map onto the document that is on disk (§4.2).
 *
 * `root`, `template` and `theme` are the three keys the editor owns; every other
 * top-level key — including `version`, which the kernel would rewrite to its own
 * 1.4.43 — stays exactly as the file had it. Keys are assigned in the original's
 * order, so an untouched round trip reproduces the same byte layout.
 * @param original - the parsed document currently on disk (may be null).
 * @param incoming - the document the Client sent.
 * @returns the merged document to write.
 */
function mergeDocument(original, incoming) {
  const next = {}
  if (isPlainObject(original)) {
    for (const key of Object.keys(original)) next[key] = original[key]
  }
  next.root = incoming.root
  if (incoming.template !== undefined) next.template = incoming.template
  if (incoming.theme !== undefined) next.theme = incoming.theme
  return next
}

/** Parse a `.km` body, tolerating a leading byte-order mark (§4.2). */
function parseDocument(text) {
  try {
    const parsed = JSON.parse(text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text)
    return isPlainObject(parsed) ? parsed : null
  } catch {
    // Unparseable on-disk text is not an error for the save: it is simply not a
    // basis to merge or compare against, and the Client's document stands alone.
    return null
  }
}

/** Map a thrown filesystem rejection onto the wire contract (§4.1 table). */
function fsFailure(res, error, verb) {
  const code = error !== null && typeof error === 'object' && typeof error.code === 'string'
    ? error.code
    : ''
  const message = error !== null && typeof error === 'object' && typeof error.message === 'string'
    ? error.message
    : `failed to ${verb}`
  if (code === 'FS_STALE_VERSION') {
    fail(res, 409, 'KM_STALE', '文件已在保存过程中被外部改动，本次保存已中止。', { detail: message })
    return
  }
  if (code === 'FS_SANDBOX_DENIED') {
    // R5: the sandbox refusal travels back verbatim, with an actionable hint.
    fail(res, 403, 'FS_SANDBOX_DENIED', '当前会话的沙箱策略不允许写入这个文件。', { detail: message })
    return
  }
  if (code === 'FS_TOO_LARGE') {
    fail(res, 413, 'KM_BACKUP_FAILED', '原文件超过备份上限，已中止保存（未改动原文件）。', { detail: message })
    return
  }
  if (code === 'FS_NOT_FOUND') {
    fail(res, 409, 'KM_STALE', '目标文件已不存在，本次保存已中止。', { detail: message })
    return
  }
  if (code.startsWith('FS_')) {
    fail(res, 500, code, `文件操作失败：${verb}。`, { detail: message })
    return
  }
  fail(res, 500, 'KM_WRITE_FAILED', `文件操作失败：${verb}。`, { detail: message })
}

/** Resolve the live Session for one identity: the same lookup `workspaceFiles` uses. */
function liveSessionOf(ctx, sessionId) {
  const sessions = ctx.get('sessions')
  const live = sessions === undefined || sessions === null ? undefined : sessions.get(sessionId)
  if (live !== undefined && live !== null) return live
  // The Agent carries its Session; this is the fallback when the store service
  // is absent but agents are live.
  const agents = ctx.get('agents')
  const agent = agents === undefined || agents === null ? undefined : agents.get(sessionId)
  return agent !== undefined && agent !== null && agent.session !== undefined ? agent.session : undefined
}

/**
 * Authorized local workspace roots carried by `workspaceFiles.scopeOf()`.
 *
 * DSH 0.3 returns `{ workspaceRoot }`. DSH 0.4 returns
 * `{ roots: [{ host: { kind: 'local' }, rootDir }, ...] }` and can also name a
 * remote execution host. This plugin only writes through the local `fs`
 * service, so a scope containing a non-local (or malformed) binding is refused
 * rather than silently treated as local.
 * @param scope - the value returned by `workspaceFiles.scopeOf(sessionId)`.
 * @returns absolute local root directories, or an empty array when unsupported.
 */
function localRootsOfScope(scope) {
  if (!isPlainObject(scope)) return []
  if (typeof scope.workspaceRoot === 'string' && scope.workspaceRoot !== '') return [scope.workspaceRoot]
  if (!Array.isArray(scope.roots) || scope.roots.length === 0) return []
  const roots = []
  for (const binding of scope.roots) {
    if (!isPlainObject(binding) || !isPlainObject(binding.host) || binding.host.kind !== 'local') return []
    if (typeof binding.rootDir !== 'string' || binding.rootDir === '') return []
    roots.push(binding.rootDir)
  }
  return roots
}

/**
 * Sandbox policy for a stored Session that is not currently loaded in memory.
 *
 * DSH 0.4 can authorize a cold Session's files from its persisted header and
 * events (`workspaceFiles.scopeOf`), while `sandboxPolicy.resolve({ session })`
 * still needs a live Session object. For that case the effective mode is
 * reconstructed the same way the host does: the last persisted `sandbox/mode`
 * event, or the deployment default when the Session never switched modes.
 * The workspace root is supplied separately from the verified scope; this
 * helper never widens the mode and refuses anything it cannot prove.
 * @param ctx - Host plugin context.
 * @param sessionId - the Session the save request claims.
 * @param sandboxPolicy - the live sandboxPolicy service.
 * @returns a complete policy, or null when the cold Session cannot be proven.
 */
async function policyForColdSession(ctx, sessionId, sandboxPolicy) {
  const persistence = ctx.get('sessionPersistence')
  if (persistence === undefined || persistence === null || typeof persistence.open !== 'function') return null
  let handle
  try {
    handle = await persistence.open(sessionId, 'read')
  } catch {
    return null
  }
  try {
    const read = await handle.read()
    const events = Array.isArray(read && read.events) ? read.events : []
    let storedMode
    for (const event of events) {
      if (event !== null && typeof event === 'object' && event.type === 'sandbox/mode'
        && event.data !== null && typeof event.data === 'object' && typeof event.data.mode === 'string') {
        storedMode = event.data.mode
      }
    }
    const base = sandboxPolicy.resolve()
    if (!isPlainObject(base) || typeof base.mode !== 'string') return null
    const mode = storedMode === undefined ? base.mode : storedMode
    if (mode !== 'read-only' && mode !== 'workspace-write' && mode !== 'danger-full-access') return null
    return { ...base, mode }
  } catch {
    return null
  } finally {
    try { await handle.close() } catch { /* best effort: a read handle holds no write claim */ }
  }
}

/**
 * Register the save route.
 * @param {object} ctx - Host plugin context.
 * @param {object} config - row config (this bundle declares no Config schema).
 */
export function apply(ctx, config) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    auth: 'required',
    path: SAVE_PATH,
    handler: async (req, res, peer) => {
      // 1) owner-only. Anonymous peers never see this route's shape.
      if (peer?.principal.kind !== 'owner') {
        fail(res, 403, 'KM_NOT_OWNER', '只有本机所有者可以保存脑图文件。')
        return
      }

      // 2) method + media type (§4.1 step 2).
      if (req.method !== 'POST') {
        sendMethodNotAllowed(res, 'POST')
        return
      }
      const essence = String(req.headers['content-type']).split(';', 1)[0]?.trim().toLowerCase()
      if (essence !== 'application/json') {
        sendJson(res, 415, { ok: false, code: 'unsupported-media-type', message: 'content-type must be application/json' })
        return
      }

      // 3) bounded body + structure (§4.1 step 3).
      let text
      try {
        text = await readBoundedBody(req)
      } catch {
        // A connection that died mid-body leaves nothing to answer precisely.
        fail(res, 400, 'KM_BAD_BODY', '请求体无法读取（连接中断）。')
        return
      }
      if (text === null) {
        sendJson(res, 413, { ok: false, code: 'payload-too-large', message: `request body exceeds ${MAX_BODY_BYTES} bytes` })
        return
      }
      let body
      try {
        body = JSON.parse(text)
      } catch (error) {
        fail(res, 400, 'KM_BAD_BODY', '请求体不是合法 JSON。', { detail: String(error && error.message) })
        return
      }
      if (!isPlainObject(body)) {
        fail(res, 400, 'KM_BAD_BODY', '请求体必须是 JSON 对象。')
        return
      }
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      const address = typeof body.address === 'string' ? body.address : ''
      const document = body.document
      if (sessionId === '' || address === '') {
        fail(res, 400, 'KM_BAD_BODY', '请求体缺少 sessionId 或 address。')
        return
      }
      if (!isPlainObject(document) || !isPlainObject(document.root) || !isPlainObject(document.root.data)) {
        fail(res, 400, 'KM_BAD_BODY', 'document 结构不合法（需要 root.data）。')
        return
      }
      const baseVersion = typeof body.baseVersion === 'string' && body.baseVersion !== '' ? body.baseVersion : null
      const baseDigest = typeof body.baseDigest === 'string' && body.baseDigest !== '' ? body.baseDigest : null
      if (baseVersion === null && baseDigest === null) {
        fail(res, 400, 'KM_BAD_BODY', '请求体缺少并发凭据（baseVersion 或 baseDigest）。')
        return
      }

      // Services are resolved per request: only `webServer` is a hard dependency.
      const fs = ctx.get('fs')
      const workspaceFiles = ctx.get('workspaceFiles')
      const sandboxPolicy = ctx.get('sandboxPolicy')
      const missing = []
      if (!fs) missing.push('fs')
      if (!workspaceFiles) missing.push('workspaceFiles')
      if (!sandboxPolicy) missing.push('sandboxPolicy')
      if (missing.length !== 0) {
        fail(res, 503, 'KM_DEPENDENCY_MISSING', 'Host 缺少保存所需的服务。', { missing })
        return
      }

      // 4) Session policy + its verified workspace roots (§4.1 step 4).
      // A live Session resolves its own policy. A stored (cold) Session, which
      // DSH 0.4 can still authorize for files, replays its persisted mode.
      const session = liveSessionOf(ctx, sessionId)
      let policy
      if (session !== undefined) {
        try {
          policy = sandboxPolicy.resolve({ session })
        } catch (error) {
          fail(res, 500, 'KM_POLICY_UNAVAILABLE', '无法解析这个会话的沙箱策略，已中止保存。', {
            detail: String(error && error.message ? error.message : error),
          })
          return
        }
      } else {
        policy = await policyForColdSession(ctx, sessionId, sandboxPolicy)
        if (policy === null) {
          fail(res, 404, 'KM_NO_SESSION', '这个会话不在运行中，且无法读取它的持久化策略，无法安全保存。')
          return
        }
      }
      if (!isPlainObject(policy) || typeof policy.mode !== 'string' || typeof policy.workspaceRoot !== 'string') {
        fail(res, 500, 'KM_POLICY_UNAVAILABLE', '会话沙箱策略不完整，已中止保存（不会退回部署默认策略）。')
        return
      }
      let scope
      try {
        scope = await workspaceFiles.scopeOf(sessionId)
      } catch (error) {
        fail(res, 404, 'KM_NO_SESSION', '无法定位这个会话的工作区。', {
          detail: String(error && error.message ? error.message : error),
        })
        return
      }
      const roots = localRootsOfScope(scope)
      if (roots.length === 0) {
        fail(res, 404, 'KM_NO_SESSION', '这个会话没有可用的工作区根目录。')
        return
      }

      // 5) path whitelist: `.km` only, inside this session's workspace (§4.1 step 5).
      const relative = pathFromAddress(address, sessionId)
      if (relative === null) {
        fail(res, 403, 'KM_PATH_DENIED', '地址不是本会话工作区内的文件地址。')
        return
      }
      if (!isKmPath(relative)) {
        fail(res, 403, 'KM_PATH_DENIED', '只允许保存 .km 文件。')
        return
      }
      // Resolve against every authorized local root and keep the first one that
      // actually contains the target (DSH 0.4 Sessions may have several roots).
      let root = null
      let target = null
      let chosenRoot = ''
      for (const candidate of roots) {
        try {
          const candidateRoot = await fs.resolve(candidate)
          const candidateTarget = await fs.resolve(relative, { cwd: candidate })
          if (candidateTarget.targetKey !== candidateRoot.targetKey && fs.contains(candidateRoot, candidateTarget)) {
            root = candidateRoot
            target = candidateTarget
            chosenRoot = candidate
            break
          }
        } catch { /* try the next authorized root */ }
      }
      if (root === null || target === null) {
        fail(res, 403, 'KM_PATH_DENIED', '目标文件不在这个会话的工作区内。')
        return
      }
      // The verified scope root is the write boundary for this call; the mode
      // still comes from the live or replayed Session policy above.
      policy = { ...policy, workspaceRoot: chosenRoot }

      // 6) current version + bytes, then the concurrency guard (§4.1 step 6).
      let info
      try {
        info = await fs.stat(target)
      } catch (error) {
        fsFailure(res, error, '读取文件状态')
        return
      }
      if (info === undefined || info === null) {
        fail(res, 409, 'KM_STALE', '目标文件已不存在，本次保存已中止。')
        return
      }
      if (info.type !== 'file') {
        fail(res, 403, 'KM_PATH_DENIED', '目标不是一个普通文件。')
        return
      }
      let currentBytes
      try {
        currentBytes = await fs.readBytes(target, undefined, MAX_FILE_BYTES)
      } catch (error) {
        fsFailure(res, error, '读取原文件（备份用）')
        return
      }
      const currentDigest = digestOf(currentBytes)
      if (baseVersion !== null && baseVersion !== info.version) {
        fail(res, 409, 'KM_STALE', '文件已在外部被改动，本次保存已中止。', { currentVersion: info.version })
        return
      }
      if (baseDigest !== null && baseDigest !== currentDigest) {
        fail(res, 409, 'KM_STALE', '文件内容已在外部变化，本次保存已中止。', { currentVersion: info.version })
        return
      }

      // Merge onto the document on disk, so unknown top-level keys and `version`
      // survive even if the Client sent a document that had lost them (§4.2).
      // `readBytes` hands back a plain Uint8Array, whose own `toString` is the
      // comma-joined byte list — decode through Buffer/TextDecoder instead.
      const originalText = Buffer.from(currentBytes).toString('utf8')
      const original = parseDocument(originalText)
      const next = mergeDocument(original, document)
      const nextText = serialize(next)

      // Unchanged means unchanged: no backup, no write, no version bump (§4.1 last row).
      if (original !== null && canonicalJson(original) === canonicalJson(next)) {
        sendJson(res, 200, { ok: true, unchanged: true, version: info.version, bytes: currentBytes.byteLength })
        return
      }

      // 7) backup first, byte for byte, in the same directory (§4.1 step 7).
      let backupTarget
      try {
        backupTarget = await fs.resolve(`${fs.processPath(target)}.bak`, { cwd: chosenRoot })
      } catch (error) {
        fsFailure(res, error, '定位备份文件')
        return
      }
      if (!fs.contains(root, backupTarget)) {
        fail(res, 500, 'KM_BACKUP_FAILED', '备份文件不在工作区内，已中止保存（未改动原文件）。')
        return
      }
      try {
        await fs.writeBytes(backupTarget, currentBytes, undefined, undefined, policy)
      } catch (error) {
        // Nothing has touched the original yet: this is the whole point of the order.
        if (error !== null && typeof error === 'object' && error.code === 'FS_SANDBOX_DENIED') {
          fail(res, 403, 'KM_BACKUP_FAILED', '沙箱策略不允许写备份文件，已中止保存（未改动原文件）。', {
            detail: String(error.message || ''),
          })
        } else {
          fail(res, 500, 'KM_BACKUP_FAILED', '写备份失败，已中止保存（未改动原文件）。', {
            detail: String(error && error.message ? error.message : error),
          })
        }
        return
      }

      // 8) version-guarded overwrite, under THIS session's policy (§4.1 step 8).
      let outcome
      try {
        outcome = await fs.writeText(target, nextText, { kind: 'replaceIfVersion', version: info.version }, undefined, policy)
      } catch (error) {
        fsFailure(res, error, '写入原文件')
        return
      }

      // 9) §4.1 step 9.
      sendJson(res, 200, {
        ok: true,
        version: outcome && outcome.version !== undefined ? outcome.version : info.version,
        bytes: Buffer.byteLength(nextText, 'utf8'),
        backedUp: true,
        path: relative,
      })
    },
  }), `km-mindmap: POST ${SAVE_PATH}`)
}
