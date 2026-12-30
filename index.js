/**
 * Session Cleanup — Host half.
 *
 * DSH only ARCHIVES a session: the id moves into `workspace.json`'s
 * `archivedSessionIds` and the sidebar hides the row, while the session log
 * and its projection cache stay on disk forever (the log backend has no
 * delete seam). This plugin exposes the missing maintenance surface: it reads
 * the real state from disk and, on an explicit confirmed request, removes the
 * three places a session lives:
 *
 *   1. `$DSH_HOME/sessions/<workspace-key>/session-<id>/`   (the event log)
 *   2. `$DSH_HOME/storages/session_projcache/sessions/session-<id>.json`
 *   3. `workspace.json` — detached through the registry service, so the
 *      running Host's in-memory table stays consistent with the file.
 *
 * The archive id is dropped through `workspaceRegistry.unarchiveSession()`
 * for the same reason: a hand-edited file would be overwritten by the next
 * durable write from memory.
 */
import { existsSync } from 'node:fs'
import { readdir, readFile, rm, rmdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const API_PATH = '/session-cleanup/api'
const BODY_LIMIT = 1 << 20
const SESSION_ID = /^session-[0-9a-zA-Z-]{1,80}$/

export const inject = ['webServer', 'workspaceRegistry', 'agents', 'sessions']

export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: API_PATH,
    auth: 'required',
    handler: (req, res) => handle(ctx, req, res).catch((error) => {
      sendJson(res, 500, { ok: false, error: { message: messageOf(error) } })
    }),
  }), 'session-cleanup: /session-cleanup/api route')
}

// ---------------------------------------------------------------- routing --

async function handle(ctx, req, res) {
  // 0.3.0: admission (token/peer) is enforced by webServer for auth: 'required' routes.
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: { message: 'POST only' } })
    return
  }
  const pathname = new URL(req.url || '/', 'http://dsh.internal').pathname
  const method = pathname.startsWith(`${API_PATH}/`) ? pathname.slice(API_PATH.length + 1) : ''
  if (method.includes('/')) {
    sendJson(res, 404, { ok: false, error: { message: 'unknown method' } })
    return
  }
  let payload
  try {
    payload = await readJsonBody(req)
  } catch (error) {
    sendJson(res, 400, { ok: false, error: { message: messageOf(error) } })
    return
  }
  const home = dshHome()

  if (method === 'state') {
    sendJson(res, 200, { ok: true, data: await buildState(ctx, home) })
    return
  }
  if (method === 'delete') {
    if (payload.confirm !== true) {
      sendJson(res, 400, { ok: false, error: { message: '缺少确认标记' } })
      return
    }
    const ids = Array.isArray(payload.sessionIds) ? payload.sessionIds.map(String) : []
    if (ids.length === 0) {
      sendJson(res, 400, { ok: false, error: { message: '没有选中任何会话' } })
      return
    }
    sendJson(res, 200, { ok: true, data: await deleteSessions(ctx, home, ids) })
    return
  }
  if (method === 'delete-workspace') {
    if (payload.confirm !== true) {
      sendJson(res, 400, { ok: false, error: { message: '缺少确认标记' } })
      return
    }
    try {
      const data = await deleteWorkspace(ctx, home, String(payload.workspaceId || ''), payload.deleteDirectory === true)
      sendJson(res, 200, { ok: true, data })
    } catch (error) {
      sendJson(res, 200, { ok: false, error: { message: messageOf(error) } })
    }
    return
  }
  sendJson(res, 404, { ok: false, error: { message: `unknown method "${method}"` } })
}

// ------------------------------------------------------------------ state --

async function activityOf(ctx, id) {
  try {
    const activities = await ctx.waterfall(
      'workspace/session-activity',
      { sessionId: id },
      async () => [],
    )
    return Array.isArray(activities) ? activities : []
  } catch {
    return null
  }
}

async function buildState(ctx, home) {
  const dirs = await scanSessionDirs(home)
  const workspaceFile = await readWorkspaceFile(home)
  const archived = new Set((workspaceFile?.global?.archivedSessionIds ?? []).map(String))
  const statuses = new Map()
  const statusOf = async (id) => {
    if (!statuses.has(id)) {
      const activities = await activityOf(ctx, id)
      // A failed activity query must NOT fall back to "agent present = running":
      // every session the GUI has opened stays resident in the agent registry,
      // which is exactly what made idle sessions look busy and undeletable.
      const running = activities !== null && activities.length > 0
      const loaded = ctx.sessions.get(id) !== undefined || ctx.agents.get(id) !== undefined
      statuses.set(id, { running, loaded })
    }
    return statuses.get(id)
  }
  const referenced = new Set()
  const workspaces = []

  for (const entity of ctx.workspaceRegistry.list()) {
    const sessions = []
    let bytes = 0
    let archivedCount = 0
    for (const rawId of entity.sessionIds) {
      const id = String(rawId)
      referenced.add(id)
      const status = await statusOf(id)
      const info = await describeSession(home, id, dirs.get(id), archived.has(id), status)
      bytes += info.bytes
      if (info.archived) archivedCount += 1
      sessions.push(info)
    }
    workspaces.push({
      id: String(entity.id),
      title: entity.title,
      path: entity.path,
      sessions,
      bytes,
      archivedCount,
    })
  }

  const orphans = []
  for (const [id, entry] of dirs) {
    if (referenced.has(id)) continue
    orphans.push(await describeSession(home, id, entry, archived.has(id), await statusOf(id)))
  }
  orphans.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))

  return {
    home,
    defaultWorkspaceId: workspaceFile?.global?.defaultWorkspaceId ? String(workspaceFile.global.defaultWorkspaceId) : null,
    archivedSessionIds: [...archived],
    workspaces,
    orphans,
    totals: {
      workspaces: workspaces.length,
      sessions: workspaces.reduce((sum, w) => sum + w.sessions.length, 0) + orphans.length,
      archived: archived.size,
      bytes: workspaces.reduce((sum, w) => sum + w.bytes, 0) + orphans.reduce((sum, s) => sum + s.bytes, 0),
    },
  }
}

async function describeSession(home, id, entry, archived, status) {
  let bytes = 0
  let updatedAt = null
  if (entry !== undefined) {
    const size = await dirSize(entry.dir)
    bytes = size.bytes
    updatedAt = size.mtimeMs > 0 ? Math.round(size.mtimeMs) : null
  }
  return {
    id,
    title: await readTitle(home, id),
    archived,
    running: status.running,
    loaded: status.loaded === true,
    bytes,
    updatedAt,
    onDisk: entry !== undefined,
  }
}

async function scanSessionDirs(home) {
  const root = join(home, 'sessions')
  const map = new Map()
  let keys = []
  try {
    keys = await readdir(root, { withFileTypes: true })
  } catch {
    return map
  }
  for (const key of keys) {
    if (!key.isDirectory()) continue
    let entries = []
    try {
      entries = await readdir(join(root, key.name), { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.startsWith('session-')) {
        map.set(entry.name, { key: key.name, dir: join(root, key.name, entry.name) })
      }
    }
  }
  return map
}

async function readWorkspaceFile(home) {
  const file = join(home, 'storages', 'workspace.json')
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return JSON.parse(await readFile(file, 'utf8'))
    } catch (error) {
      if (attempt === 2) return null
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
  }
  return null
}

async function readTitle(home, id) {
  const file = join(home, 'storages', 'session_projcache', 'sessions', `${id}.json`)
  try {
    const record = JSON.parse(await readFile(file, 'utf8'))
    const title = record?.record?.rows?.title?.val
    return typeof title === 'string' ? title : ''
  } catch {
    return ''
  }
}

async function dirSize(root) {
  let bytes = 0
  let mtimeMs = 0
  const stack = [root]
  while (stack.length > 0) {
    const current = stack.pop()
    let entries = []
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const next = join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(next)
      } else if (entry.isFile()) {
        try {
          const info = await stat(next)
          bytes += info.size
          if (info.mtimeMs > mtimeMs) mtimeMs = info.mtimeMs
        } catch {
          // A file removed mid-walk only makes the size slightly stale.
        }
      }
    }
  }
  return { bytes, mtimeMs }
}

// ----------------------------------------------------------------- delete --

async function deleteSessions(ctx, home, ids) {
  const result = { deleted: [], failed: [], releasedBytes: 0 }
  const touchedParents = new Set()
  const dirs = await scanSessionDirs(home)
  const workspaces = ctx.workspaceRegistry.list()

  for (const rawId of ids) {
    const id = String(rawId)
    if (!SESSION_ID.test(id)) {
      result.failed.push({ id, error: '不是合法的会话 id' })
      continue
    }
    const activities = await activityOf(ctx, id)
    if (activities !== null && activities.length > 0) {
      result.failed.push({ id, error: '会话正在运行，请先停止后再删除' })
      continue
    }
    // Merely being loaded (idle) is no longer a refusal: the log writer keeps
    // its handle while the session lives, so on Windows the removal below
    // fails with a busy error and the message tells the user exactly what to
    // close. On platforms where the unlink succeeds, the emit afterwards
    // drops the Client row, so no zombie prompt can reach the deleted log.
    const loaded = ctx.sessions.get(id) !== undefined || ctx.agents.get(id) !== undefined

    const entry = dirs.get(id)
    let bytes = 0
    if (entry !== undefined) bytes = (await dirSize(entry.dir)).bytes

    const projection = join(home, 'storages', 'session_projcache', 'sessions', `${id}.json`)
    if (existsSync(projection)) {
      try {
        await rm(projection, { force: true })
      } catch {
        // A stale projection cache is harmless; the log removal below decides.
      }
    }

    if (entry !== undefined) {
      try {
        await rm(entry.dir, { recursive: true, force: true })
      } catch (error) {
        if (loaded && isBusyError(error)) {
          result.failed.push({ id, error: '日志文件仍被 DSH 占用（该会话的聊天窗口还开着）。请先关闭该会话窗口再删除；若关闭后仍提示占用，重启 DSH 后再删' })
        } else {
          result.failed.push({ id, error: `删除日志失败：${messageOf(error)}` })
        }
        continue
      }
    }

    // Only drop the workspace membership after the log is really gone. If the
    // removal above fails, the Session must stay where it was; detaching first
    // would turn a failed delete into an "Ungrouped" sidebar row.
    let detachError
    try {
      for (const workspace of workspaces) {
        if (workspace.sessionIds.includes(id)) await workspace.detachSession(id)
      }
    } catch (error) {
      detachError = messageOf(error)
    }

    try {
      await ctx.workspaceRegistry.unarchiveSession(id)
    } catch {
      // Not archived is the normal case; the id is dropped from the table above.
    }

    // Tell the live Host (and through it every connected Client) that this
    // Session left the registry. Without it the Client keeps its summary and
    // the sidebar re-files the row under "Ungrouped" until the next restart.
    try {
      ctx.emit('api-session/removed', id)
    } catch {
      // Older compositions may not declare the event; the row then lingers
      // until a restart, which is exactly the pre-fix behaviour.
    }

    if (detachError !== undefined) {
      result.failed.push({ id, error: `从工作区移除失败：${detachError}` })
      continue
    }

    result.deleted.push(id)
    result.releasedBytes += bytes
    if (entry !== undefined) touchedParents.add(dirname(entry.dir))
  }

  // The log lives at sessions/<workspace-key>/session-<id>/. Removing the
  // session leaves that per-key folder behind as an empty shell; drop it once
  // nothing else lives in it so a cleanup really leaves nothing behind.
  const sessionsRoot = join(home, 'sessions')
  for (const parent of touchedParents) {
    if (parent === sessionsRoot || dirname(parent) !== sessionsRoot) continue
    try {
      await rmdir(parent)
    } catch {
      // Still holds other sessions (ENOTEMPTY) or is already gone.
    }
  }
  return result
}

async function deleteWorkspace(ctx, home, workspaceId, deleteDirectory) {
  const entity = ctx.workspaceRegistry.get(workspaceId)
  if (entity === undefined) throw new Error('工作区已不存在')
  const path = entity.path
  // Refuse an unsafe directory BEFORE anything is removed, so a rejected path
  // never leaves a half-deleted workspace behind.
  if (deleteDirectory) await assertSafeDirectory(path, home, ctx)

  const sessions = await deleteSessions(ctx, home, [...entity.sessionIds])
  if (sessions.failed.length > 0) {
    const detail = sessions.failed.map((item) => `${item.id}: ${item.error}`).join('；')
    throw new Error(`有 ${sessions.failed.length} 个会话无法删除，工作区登记未改动：${detail}`)
  }

  await ctx.workspaceRegistry.delete(workspaceId)

  let directoryRemoved = false
  let directoryError = null
  if (deleteDirectory) {
    try {
      await rm(path, { recursive: true, force: true })
      directoryRemoved = true
    } catch (error) {
      directoryError = messageOf(error)
    }
  }
  return { workspaceId, title: entity.title, path, sessions, directoryRemoved, directoryError }
}

/** Refuse the directories whose loss is never a workspace-deletion intent. */
async function assertSafeDirectory(target, home, ctx) {
  const normalized = target.replace(/[\\/]+$/, '')
  if (!/^[a-zA-Z]:[\\/]/.test(normalized) && !normalized.startsWith('\\\\')) {
    throw new Error('拒绝删除：不是绝对路径')
  }
  const depth = normalized.split(/[\\/]+/).filter(Boolean).length
  if (depth < 2) throw new Error('拒绝删除：驱动器根或顶层目录')
  const lower = normalized.toLowerCase()
  const under = (base, child) => child === base
    || child.startsWith(`${base}\\`)
    || child.startsWith(`${base}/`)
  const homeLower = home.replace(/[\\/]+$/, '').toLowerCase()
  const profileLower = homedir().replace(/[\\/]+$/, '').toLowerCase()
  if (lower === homeLower) throw new Error('拒绝删除：这是 DSH 数据目录')
  // A directory that CONTAINS the user profile or the DSH home is never a
  // workspace: removing it would take the profile or the Harness data with it.
  for (const guarded of [homeLower, profileLower]) {
    if (under(lower, guarded)) throw new Error('拒绝删除：该目录包含用户目录或 DSH 数据目录')
  }
  // Never wipe a directory that another registered workspace lives inside.
  for (const other of ctx.workspaceRegistry.list()) {
    const otherLower = other.path.replace(/[\\/]+$/, '').toLowerCase()
    if (otherLower === lower) continue
    if (under(lower, otherLower)) throw new Error(`拒绝删除：该目录里还有另一个工作区（${other.path}）`)
  }
  const info = await stat(normalized).catch(() => null)
  if (info === null || !info.isDirectory()) throw new Error('拒绝删除：目录不存在')
}

// ------------------------------------------------------------------ utils --

function dshHome() {
  const value = process.env.DSH_HOME
  return value !== undefined && value.trim() !== '' ? value.trim() : join(homedir(), '.dsh')
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

function isBusyError(error) {
  const code = error !== null && typeof error === 'object' ? (error.code ?? error.errno) : undefined
  return code === 'EPERM' || code === 'EBUSY' || code === 'EACCES' || code === 'ENOTEMPTY'
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > BODY_LIMIT) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(parsed !== null && typeof parsed === 'object' ? parsed : {})
      } catch {
        reject(new Error('请求体不是合法 JSON'))
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}
