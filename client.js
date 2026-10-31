/**
 * Session Cleanup — Client half (Module Loader factory).
 *
 * Registers three surfaces:
 *   - `main` key `session-cleanup`        the management page
 *   - `sidebar.panellist` id `session-cleanup`  the sidebar icon that opens it
 *   - `sidebar.workspaces.session.menu.item`    a per-session "permanently delete" row
 *
 * All data and every mutation go through the Host route `/session-cleanup/api`
 * (the panel itself keeps no derived truth). The page reads a snapshot on
 * mount, after every mutation, and whenever a menu row hands it a session.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-cleanup',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'session-cleanup'
    const PANEL_ID = 'session-cleanup'
    const API = 'session-cleanup/api/'

    // ------------------------------------------------------------- locale --
    const EN = {
      title: 'Session cleanup',
      subtitle: 'Permanently delete session logs, projection caches and workspace records. Archived sessions are included.',
      refresh: 'Refresh',
      all: 'All workspaces',
      orphans: 'Unregistered sessions',
      archived: 'Archived',
      running: 'Running',
      normal: 'Active',
      missing: 'Log missing',
      empty: 'Nothing here.',
      pickWorkspace: 'Pick a workspace on the left.',
      selectAll: 'Select all deletable',
      selected: '{count} selected · {size}',
      confirmLabel: 'I understand this cannot be undone',
      delete: 'Delete permanently',
      deleting: 'Deleting…',
      done: 'Deleted {count} session(s), freed {size}.',
      partlyDone: 'Deleted {count}; {failed} failed.',
      failedOne: 'Could not delete {id}: {reason}',
      noneSelected: 'Select at least one session.',
      needConfirm: 'Tick the confirmation first.',
      runningBlocked: 'This session is running. Stop it before deleting.',
      size: 'Size',
      activity: 'Last activity',
      sessions: 'Session',
      untitled: '(untitled session)',
      wsDelete: 'Delete workspace',
      wsDeleteTitle: 'Delete workspace “{title}”',
      wsDeleteBody: 'This removes the workspace registration and its {count} session(s) ({size}).',
      wsDeleteDir: 'Also delete the directory from disk',
      wsDeleteDirWarn: 'The directory and everything inside it will be removed: {path}',
      wsDefaultWarn: 'This is the default workspace. Deleting it permanently disables automatic creation of a default workspace.',
      cancel: 'Cancel',
      wsDeleted: 'Workspace deleted.',
      dirDeleteFailed: 'But the directory could not be removed: {reason}',
      menuDelete: 'Delete permanently…',
      menuDeleteTitle: 'Delete this session permanently?',
      menuDeleteBody: '“{title}” will be gone for good: its event log, projection cache and workspace record are removed together.',
      loadFailed: 'Could not load state: {reason}',
      retry: 'Retry',
      note: 'Deletion is permanent: the session log, its projection cache and the workspace record are removed together.',
      orphanHint: 'These session logs are on disk but not listed by any workspace.',
      sessionsCount: '{count} sessions',
    }
    const ZH = {
      title: '会话清理',
      subtitle: '彻底删除会话日志、投影缓存和工作区记录。已归档的会话也会列出。',
      refresh: '刷新',
      all: '全部工作区',
      orphans: '未登记的会话',
      archived: '已归档',
      running: '运行中',
      normal: '正常',
      missing: '日志缺失',
      empty: '这里没有内容。',
      pickWorkspace: '在左侧选择一个工作区。',
      selectAll: '全选可删除项',
      selected: '已选 {count} 个 · {size}',
      confirmLabel: '我确认此操作不可恢复',
      delete: '彻底删除',
      deleting: '正在删除…',
      done: '已删除 {count} 个会话，释放 {size}。',
      partlyDone: '已删除 {count} 个，{failed} 个失败。',
      failedOne: '删除 {id} 失败：{reason}',
      noneSelected: '请先勾选会话。',
      needConfirm: '请先勾选确认项。',
      runningBlocked: '该会话正在运行，请先停止后再删除。',
      size: '大小',
      activity: '最近活动',
      sessions: '会话',
      untitled: '（无标题会话）',
      wsDelete: '删除工作区',
      wsDeleteTitle: '删除工作区「{title}」',
      wsDeleteBody: '将移除该工作区登记及其 {count} 个会话（{size}）。',
      wsDeleteDir: '同时删除磁盘上的目录',
      wsDeleteDirWarn: '该目录及其全部内容都会被删除：{path}',
      wsDefaultWarn: '这是默认工作区。删除后不会再自动创建默认工作区。',
      cancel: '取消',
      wsDeleted: '工作区已删除。',
      dirDeleteFailed: '但目录删除失败：{reason}',
      menuDelete: '彻底删除…',
      menuDeleteTitle: '彻底删除这个会话？',
      menuDeleteBody: '「{title}」将被永久移除：会话日志、投影缓存和工作区记录一起删除。',
      loadFailed: '读取状态失败：{reason}',
      retry: '重试',
      note: '删除不可恢复：会话日志、投影缓存、workspace.json 记录会一起移除。',
      orphanHint: '这些会话日志在磁盘上，但没有登记到任何工作区。',
      sessionsCount: '{count} 个会话',
    }

    const EN_DICT = EN
    const ZH_DICT = ZH

    function fallbackT(key, params) {
      let text = EN_DICT[key] ?? key
      if (params) text = text.replace(/\{(\w+)\}/g, (match, name) => (params[name] === undefined ? match : String(params[name])))
      return text
    }

    function makeT(ctx) {
      const bound = (() => {
        try {
          return ctx.locale.bind(NS)
        } catch {
          return undefined
        }
      })()
      if (typeof bound !== 'function') return fallbackT
      return (key, params) => {
        try {
          const value = bound(key, params)
          return typeof value === 'string' && value !== key ? value : fallbackT(key, params)
        } catch {
          return fallbackT(key, params)
        }
      }
    }

    // -------------------------------------------------------------- format --
    function fmtBytes(value) {
      const n = Number(value) || 0
      if (n < 1024) return `${Math.round(n)} B`
      const units = ['KB', 'MB', 'GB', 'TB']
      let size = n / 1024
      let index = 0
      while (size >= 1024 && index < units.length - 1) {
        size /= 1024
        index += 1
      }
      return `${size >= 10 ? Math.round(size) : size.toFixed(1)} ${units[index]}`
    }

    function fmtDate(ms) {
      if (!ms) return '—'
      const date = new Date(ms)
      const pad = (value) => String(value).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    // ----------------------------------------------------------------- api --
    async function call(method, body) {
      const url = new URL(API + method, document.baseURI).href
      const response = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
      })
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!response.ok) {
        const message = payload && payload.error && payload.error.message
        throw new Error(message || `HTTP ${response.status}`)
      }
      if (!payload || payload.ok !== true) {
        const message = payload && payload.error && payload.error.message
        throw new Error(message || '请求失败')
      }
      return payload.data
    }

    // --------------------------------------------------------- shared state --
    /** Bumped after any deletion so an open panel reloads its snapshot. */
    const bus = { version: 0, listeners: new Set() }
    function bump() {
      bus.version += 1
      for (const listener of [...bus.listeners]) listener()
    }
    function subscribeBus(listener) {
      bus.listeners.add(listener)
      return () => { bus.listeners.delete(listener) }
    }

    /** The one-session delete dialog shared by the sidebar menu row and its overlay. */
    const deleteStore = {
      request: null,
      busy: false,
      error: '',
      listeners: new Set(),
      emit() {
        for (const listener of [...this.listeners]) listener()
      },
      open(sessionId, title) {
        this.request = { sessionId, title: typeof title === 'string' ? title : '' }
        this.busy = false
        this.error = ''
        this.emit()
      },
      close() {
        this.request = null
        this.busy = false
        this.error = ''
        this.emit()
      },
      patch(next) {
        Object.assign(this, next)
        this.emit()
      },
      subscribe(listener) {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
      },
    }

    // --------------------------------------------------------------- style --
    const pad2 = (n) => String(n).padStart(2, '0')
    const CSS = `
.sc-root { position:relative; height:100%; min-height:0; display:flex; flex-direction:column; background:var(--dsw-alias-bg-layer-1); backdrop-filter:blur(22px) saturate(115%); color:var(--dsw-alias-label-primary); font-size:13px; }
.sc-head { display:flex; align-items:flex-start; gap:12px; padding:18px 22px 12px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.sc-body { flex:1; min-height:0; display:flex; }
.sc-side { width:250px; flex:none; border-right:1px solid var(--dsw-alias-border-l1); overflow:auto; padding:8px; }
.sc-main { flex:1; min-width:0; display:flex; flex-direction:column; }
.sc-list { flex:1; min-height:0; overflow:auto; }
.sc-ws { display:flex; align-items:center; gap:8px; width:100%; padding:8px 10px; border:0; border-radius:8px; background:transparent; color:inherit; text-align:left; cursor:pointer; font-size:13px; }
.sc-ws:hover { background:var(--dsw-alias-bg-layer-2); }
.sc-ws[data-active="true"] { background:var(--dsw-alias-bg-layer-2); }
.sc-ws-title { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sc-ws-meta { color:var(--dsw-alias-label-tertiary); font-size:11px; white-space:nowrap; }
.sc-row { display:grid; grid-template-columns:34px minmax(0,1fr) auto 86px 128px; align-items:center; gap:10px; padding:8px 18px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.sc-row:hover { background:var(--dsw-alias-bg-layer-1); }
.sc-row[data-running="true"] { opacity:.6; }
.sc-title { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sc-badge { display:inline-block; padding:1px 7px; border-radius:999px; font-size:11px; line-height:18px; border:1px solid var(--dsw-alias-border-l2); color:var(--dsw-alias-label-secondary); }
.sc-badge[data-kind="archived"] { border-color:var(--dsw-alias-border-l2); color:var(--dsw-alias-label-secondary); background:var(--dsw-alias-bg-layer-2); }
.sc-badge[data-kind="running"] { border-color:var(--dsw-alias-state-warn-primary); color:var(--dsw-alias-state-warn-primary); }
.sc-badge[data-kind="missing"] { border-color:var(--dsw-alias-state-error-primary); color:var(--dsw-alias-state-error-primary); }
.sc-foot { border-top:1px solid var(--dsw-alias-border-l1); padding:12px 18px; display:flex; align-items:center; gap:16px; flex-wrap:wrap; background:var(--dsw-alias-bg-layer-1); }
.sc-btn { border:1px solid var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); border-radius:8px; padding:7px 14px; font-size:13px; cursor:pointer; }
.sc-btn:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); }
.sc-btn:disabled { opacity:.45; cursor:not-allowed; }
.sc-btn[data-danger="true"] { border-color:var(--dsw-alias-state-error-primary); color:var(--dsw-alias-state-error-primary); }
.sc-btn[data-danger="true"]:hover:not(:disabled) { background:var(--dsw-alias-state-error-primary); color:var(--dsw-alias-bg-base); }
.sc-btn[data-quiet="true"] { border-color:transparent; background:transparent; color:var(--dsw-alias-label-secondary); padding:4px 8px; }
.sc-btn[data-quiet="true"]:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); }
.sc-check { display:inline-flex; align-items:center; gap:7px; cursor:pointer; font-size:12px; color:var(--dsw-alias-label-secondary); }
.sc-check input { accent-color: var(--dsw-alias-brand-primary); }
.sc-note { color:var(--dsw-alias-label-tertiary); font-size:12px; }
.sc-empty { padding:40px 18px; text-align:center; color:var(--dsw-alias-label-tertiary); }
.sc-notice { padding:8px 18px; font-size:12px; color:var(--dsw-alias-label-secondary); }
.sc-notice[data-error="true"] { color:var(--dsw-alias-state-error-primary); }
.sc-modal-back { position:absolute; inset:0; background:rgba(0,0,0,.55); display:flex; align-items:center; justify-content:center; z-index:40; }
.sc-modal { width:min(520px,90%); background:var(--dsw-alias-bg-layer-2); backdrop-filter:blur(30px) saturate(120%); color:var(--dsw-alias-label-primary); border:1px solid var(--dsw-alias-border-l2); border-radius:12px; padding:18px; display:flex; flex-direction:column; gap:12px; box-shadow:0 18px 50px rgba(0,0,0,.45); }
.sc-input { accent-color: var(--dsw-alias-brand-primary); }
.sc-menu { display:flex; align-items:center; gap:8px; width:100%; padding:6px 10px; border:0; background:transparent; color:var(--dsw-alias-label-primary); font-size:13px; border-radius:6px; cursor:pointer; text-align:left; }
.sc-menu:hover { background:var(--dsw-alias-bg-layer-2); }
.sc-menu[data-danger="true"] { color:var(--dsw-alias-state-error-primary); }
.sc-ovl-back { position:fixed; inset:0; z-index:2147483000; background:rgba(0,0,0,.55); display:flex; align-items:center; justify-content:center; backdrop-filter:blur(5px); pointer-events:auto; }
.sc-ovl { width:min(460px,92vw); background:var(--dsw-alias-bg-layer-2); backdrop-filter:blur(30px) saturate(120%); color:var(--dsw-alias-label-primary); border:1px solid var(--dsw-alias-border-l2); border-radius:12px; padding:18px; display:flex; flex-direction:column; gap:12px; box-shadow:0 18px 50px rgba(0,0,0,.45); }
`

    function Styles() {
      return h('style', { 'data-session-cleanup': '' }, CSS)
    }

    // ---------------------------------------------------------------- page --
    function Page(props) {
      const t = typeof props.t === 'function' ? props.t : fallbackT
      const [state, setState] = React.useState(null)
      const [error, setError] = React.useState('')
      const [loading, setLoading] = React.useState(true)
      const [selected, setSelected] = React.useState(() => new Set())
      const [confirmed, setConfirmed] = React.useState(false)
      const [activeKey, setActiveKey] = React.useState('all')
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState('')
      const [noticeError, setNoticeError] = React.useState(false)
      const [dialog, setDialog] = React.useState(null)
      const [dialogError, setDialogError] = React.useState('')

      const load = React.useCallback(async () => {
        setLoading(true)
        setError('')
        try {
          const data = await call('state', {})
          setState(data)
          setActiveKey((current) => {
            if (current === 'all') return 'all'
            if (current === 'orphans') return data.orphans.length > 0 ? 'orphans' : 'all'
            return data.workspaces.some((workspace) => workspace.id === current) ? current : 'all'
          })
          setSelected((current) => {
            const alive = new Set()
            for (const workspace of data.workspaces) {
              for (const session of workspace.sessions) alive.add(session.id)
            }
            for (const session of data.orphans) alive.add(session.id)
            return new Set([...current].filter((id) => alive.has(id)))
          })
        } catch (cause) {
          setError(String(cause && cause.message ? cause.message : cause))
        } finally {
          setLoading(false)
        }
      }, [])

      React.useEffect(() => {
        load()
      }, [load])

      React.useEffect(() => subscribeBus(() => { load() }), [load])

      const sessionsOf = (key) => {
        if (!state) return []
        if (key === 'orphans') return state.orphans
        if (key === 'all') {
          const out = []
          for (const workspace of state.workspaces) out.push(...workspace.sessions)
          out.push(...state.orphans)
          return out
        }
        const workspace = state.workspaces.find((item) => item.id === key)
        return workspace ? workspace.sessions : []
      }

      const visible = sessionsOf(activeKey)
      const deletable = visible.filter((session) => !session.running)
      const selectedSessions = (() => {
        if (!state) return []
        const byId = new Map()
        for (const workspace of state.workspaces) for (const session of workspace.sessions) byId.set(session.id, session)
        for (const session of state.orphans) byId.set(session.id, session)
        return [...selected].map((id) => byId.get(id)).filter(Boolean)
      })()
      const selectedBytes = selectedSessions.reduce((sum, session) => sum + session.bytes, 0)
      const allChecked = deletable.length > 0 && deletable.every((session) => selected.has(session.id))

      const toggle = (id) => {
        setSelected((current) => {
          const next = new Set(current)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }
      const toggleAll = () => {
        setSelected((current) => {
          const next = new Set(current)
          if (allChecked) for (const session of deletable) next.delete(session.id)
          else for (const session of deletable) next.add(session.id)
          return next
        })
      }

      const submitDelete = async () => {
        if (selectedSessions.length === 0) {
          setNotice(t('noneSelected'))
          setNoticeError(true)
          return
        }
        if (!confirmed) {
          setNotice(t('needConfirm'))
          setNoticeError(true)
          return
        }
        setBusy(true)
        setNotice('')
        try {
          const result = await call('delete', { sessionIds: [...selected], confirm: true })
          if (result.failed.length === 0) {
            setNotice(t('done', { count: result.deleted.length, size: fmtBytes(result.releasedBytes) }))
            setNoticeError(false)
          } else {
            const detail = result.failed.map((item) => t('failedOne', { id: shortId(item.id), reason: item.error })).join('；')
            setNotice(`${t('partlyDone', { count: result.deleted.length, failed: result.failed.length })} ${detail}`)
            setNoticeError(true)
          }
          // Keep the failures selected so the user can retry them directly.
          setSelected(result.failed.length > 0
            ? new Set(result.failed.map((item) => item.id))
            : new Set())
          setConfirmed(false)
          await load()
        } catch (cause) {
          setNotice(String(cause && cause.message ? cause.message : cause))
          setNoticeError(true)
        } finally {
          setBusy(false)
        }
      }

      const submitWorkspaceDelete = async (withDirectory) => {
        if (!dialog) return
        setBusy(true)
        setDialogError('')
        setNotice('')
        try {
          const result = await call('delete-workspace', {
            workspaceId: dialog.workspace.id,
            deleteDirectory: withDirectory,
            confirm: true,
          })
          const failed = result.sessions.failed.length
          if (result.directoryError) {
            setNotice(`${t('wsDeleted')} ${t('dirDeleteFailed', { reason: result.directoryError })}`)
            setNoticeError(true)
          } else {
            setNotice(failed === 0
              ? `${t('wsDeleted')} ${t('done', { count: result.sessions.deleted.length, size: fmtBytes(result.sessions.releasedBytes) })}`
              : t('partlyDone', { count: result.sessions.deleted.length, failed }))
            setNoticeError(failed > 0)
          }
          setDialog(null)
          setSelected(new Set())
          setConfirmed(false)
          await load()
        } catch (cause) {
          // The modal is on top, so an error has to be shown inside it.
          setDialogError(String(cause && cause.message ? cause.message : cause))
        } finally {
          setBusy(false)
        }
      }

      if (loading && !state) {
        return h('div', { className: 'sc-root' }, h(Styles), h('div', { className: 'sc-empty' }, t('refresh') + '…'))
      }
      if (error && !state) {
        return h('div', { className: 'sc-root' },
          h(Styles),
          h('div', { className: 'sc-empty' },
            h('div', { style: { marginBottom: 12 } }, t('loadFailed', { reason: error })),
            h('button', { className: 'sc-btn', onClick: load }, t('retry'))))
      }

      return h('div', { className: 'sc-root' },
        h(Styles),
        h('div', { className: 'sc-head' },
          h('div', { style: { flex: 1, minWidth: 0 } },
            h('div', { style: { fontSize: 16, fontWeight: 600 } }, t('title')),
            h('div', { className: 'sc-note', style: { marginTop: 4 } }, t('subtitle')),
            h('div', { className: 'sc-note', style: { marginTop: 2 } }, t('note'))),
          h('button', { className: 'sc-btn', onClick: load, disabled: loading }, loading ? '…' : t('refresh'))),

        h('div', { className: 'sc-body' },
          h('div', { className: 'sc-side' },
            workspaceButton({
              key: 'all',
              label: t('all'),
              meta: `${state.totals.sessions} · ${fmtBytes(state.totals.bytes)}`,
              active: activeKey === 'all',
              onSelect: () => setActiveKey('all'),
              t,
            }),
            state.workspaces.map((workspace) => workspaceButton({
              key: workspace.id,
              label: workspace.title || workspace.path,
              meta: `${workspace.sessions.length}${workspace.archivedCount > 0 ? ` · ${workspace.archivedCount} ${t('archived')}` : ''}`,
              active: activeKey === workspace.id,
              onSelect: () => setActiveKey(workspace.id),
              onDelete: () => { setDialogError(''); setDialog({ workspace }) },
              t,
            })),
            state.orphans.length > 0
              ? workspaceButton({
                key: 'orphans',
                label: t('orphans'),
                meta: String(state.orphans.length),
                active: activeKey === 'orphans',
                onSelect: () => setActiveKey('orphans'),
                t,
              })
              : null),

          h('div', { className: 'sc-main' },
            h('div', { className: 'sc-row', style: { borderBottom: '1px solid var(--dsw-alias-border-l2)', color: 'var(--dsw-alias-label-secondary)', fontSize: 11 } },
              h('input', {
                type: 'checkbox',
                className: 'sc-input',
                checked: allChecked,
                disabled: deletable.length === 0,
                onChange: toggleAll,
                title: t('selectAll'),
              }),
              h('span', null, t('sessions')),
              h('span', null, ''),
              h('span', { style: { textAlign: 'right' } }, t('size')),
              h('span', { style: { textAlign: 'right' } }, t('activity'))),

            h('div', { className: 'sc-list' },
              activeKey === 'orphans' && state.orphans.length > 0
                ? h('div', { className: 'sc-notice' }, t('orphanHint'))
                : null,
              visible.length === 0
                ? h('div', { className: 'sc-empty' }, activeKey === 'all' ? t('empty') : t('pickWorkspace'))
                : visible.map((session) => sessionRow({
                  key: session.id,
                  session,
                  t,
                  checked: selected.has(session.id),
                  onToggle: () => toggle(session.id),
                }))),

            h('div', { className: 'sc-foot' },
              h('span', { className: 'sc-note' }, t('selected', { count: selectedSessions.length, size: fmtBytes(selectedBytes) })),
              h('label', { className: 'sc-check' },
                h('input', {
                  type: 'checkbox',
                  checked: confirmed,
                  onChange: (event) => setConfirmed(event.target.checked),
                }),
                t('confirmLabel')),
              h('button', {
                className: 'sc-btn',
                'data-danger': 'true',
                disabled: busy || selectedSessions.length === 0 || !confirmed,
                onClick: submitDelete,
              }, busy ? t('deleting') : t('delete'))),
            notice ? h('div', { className: 'sc-notice', 'data-error': noticeError ? 'true' : 'false' }, notice) : null)),

        dialog ? h(WorkspaceDialog, { dialog, state, t, busy, error: dialogError, onCancel: () => setDialog(null), onConfirm: submitWorkspaceDelete }) : null)
    }

    function workspaceButton(options) {
      return h('div', { key: options.key, style: { display: 'flex', alignItems: 'center', gap: 2 } },
        h('button', {
          className: 'sc-ws',
          'data-active': options.active ? 'true' : 'false',
          onClick: options.onSelect,
        },
          h('span', { className: 'sc-ws-title' }, options.label),
          h('span', { className: 'sc-ws-meta' }, options.meta)),
        typeof options.onDelete === 'function'
          ? h('button', {
            type: 'button',
            title: options.t ? options.t('wsDelete') : fallbackT('wsDelete'),
            'aria-label': options.t ? options.t('wsDelete') : fallbackT('wsDelete'),
            style: {
              border: 0,
              background: 'transparent',
              color: 'var(--dsw-alias-label-tertiary)',
              cursor: 'pointer',
              fontSize: 14,
              lineHeight: 1,
              padding: '4px 6px',
              borderRadius: 6,
            },
            onClick: (event) => { event.stopPropagation(); options.onDelete() },
          }, '✕')
          : null)
    }

    function shortId(id) {
      const text = String(id || '')
      return text.length > 14 ? `${text.slice(0, 12)}…` : text
    }

    function sessionRow(options) {
      const session = options.session
      const t = options.t
      const badges = []
      if (session.archived) badges.push(h('span', { key: 'a', className: 'sc-badge', 'data-kind': 'archived' }, t('archived')))
      if (session.running) badges.push(h('span', { key: 'r', className: 'sc-badge', 'data-kind': 'running' }, t('running')))
      if (!session.onDisk) badges.push(h('span', { key: 'm', className: 'sc-badge', 'data-kind': 'missing' }, t('missing')))

      return h('div', { key: session.id, className: 'sc-row', 'data-running': session.running ? 'true' : 'false' },
        h('input', {
          type: 'checkbox',
          className: 'sc-input',
          checked: options.checked,
          disabled: session.running,
          onChange: options.onToggle,
          title: session.running ? t('running') : undefined,
        }),
        h('div', { style: { minWidth: 0 } },
          h('div', { className: 'sc-title' }, session.title || t('untitled')),
          h('div', { className: 'sc-note', style: { fontSize: 11, marginTop: 2 } }, shortId(session.id))),
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' } }, ...badges),
        h('div', { style: { textAlign: 'right', color: 'var(--dsw-alias-label-secondary)', fontVariantNumeric: 'tabular-nums' } }, fmtBytes(session.bytes)),
        h('div', { style: { textAlign: 'right', color: 'var(--dsw-alias-label-tertiary)', fontSize: 11 } }, fmtDate(session.updatedAt)))
    }

    function WorkspaceDialog(options) {
      const { dialog, state, t } = options
      const workspace = dialog.workspace
      const [withDirectory, setWithDirectory] = React.useState(false)
      const [confirmed, setConfirmed] = React.useState(false)
      const bytes = workspace.sessions.reduce((sum, session) => sum + session.bytes, 0)
      const isDefault = state.defaultWorkspaceId === workspace.id

      return h('div', { className: 'sc-modal-back', role: 'dialog', 'aria-modal': 'true' },
        h('div', { className: 'sc-modal' },
          h('div', { style: { fontSize: 15, fontWeight: 600 } }, t('wsDeleteTitle', { title: workspace.title || workspace.path })),
          h('div', { className: 'sc-note' }, t('wsDeleteBody', { count: workspace.sessions.length, size: fmtBytes(bytes) })),
          h('div', { className: 'sc-note', style: { wordBreak: 'break-all' } }, workspace.path),
          isDefault ? h('div', {
            style: {
              color: 'var(--dsw-alias-state-warn-primary)',
              border: '1px solid var(--dsw-alias-state-warn-primary)',
              borderRadius: 8,
              padding: '8px 10px',
              fontSize: 12,
              lineHeight: 1.5,
            },
          }, t('wsDefaultWarn')) : null,
          h('label', { className: 'sc-check' },
            h('input', { type: 'checkbox', checked: withDirectory, onChange: (event) => setWithDirectory(event.target.checked) }),
            t('wsDeleteDir')),
          withDirectory
            ? h('div', { className: 'sc-note', style: { color: 'var(--dsw-alias-state-error-primary)', wordBreak: 'break-all' } }, t('wsDeleteDirWarn', { path: workspace.path }))
            : null,
          h('label', { className: 'sc-check' },
            h('input', { type: 'checkbox', checked: confirmed, onChange: (event) => setConfirmed(event.target.checked) }),
            t('confirmLabel')),
          options.error
            ? h('div', { style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 12, lineHeight: 1.5, wordBreak: 'break-word' } }, options.error)
            : null,
          h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 } },
            h('button', { className: 'sc-btn', onClick: options.onCancel, disabled: options.busy }, t('cancel')),
            h('button', {
              className: 'sc-btn',
              'data-danger': 'true',
              disabled: !confirmed || options.busy,
              onClick: () => options.onConfirm(withDirectory),
            }, options.busy ? t('deleting') : t('wsDelete')))))
    }

    // --------------------------------------------------------------- menu --
    function MenuRow(props) {
      const t = typeof props.t === 'function' ? props.t : fallbackT
      const hook = props.useMenuOpenState
      let setMenuOpen = null
      if (typeof hook === 'function') {
        const pair = hook()
        if (Array.isArray(pair) && typeof pair[1] === 'function') setMenuOpen = pair[1]
      }
      return h(React.Fragment, null,
        h(Styles),
        h('button', {
          type: 'button',
          role: 'menuitem',
          className: 'sc-menu',
          'data-danger': 'true',
          onClick: () => {
            if (setMenuOpen) setMenuOpen(false)
            if (typeof props.openDelete === 'function') props.openDelete(props.sessionId, props.displayTitle)
          },
        }, h('span', null, t('menuDelete')), h('span', { style: { marginLeft: 'auto', opacity: .7 } }, '⌫')))
    }

    // ------------------------------------------------------ delete dialog --
    function DeleteDialog(props) {
      const t = typeof props.t === 'function' ? props.t : fallbackT
      const [, setTick] = React.useState(0)
      const [confirmed, setConfirmed] = React.useState(false)
      React.useEffect(() => deleteStore.subscribe(() => setTick((value) => value + 1)), [])
      const request = deleteStore.request
      React.useEffect(() => { setConfirmed(false) }, [request === null ? '' : request.sessionId])
      React.useEffect(() => {
        if (request === null) return undefined
        const onKey = (event) => {
          if (event.key === 'Escape' && !deleteStore.busy) deleteStore.close()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [request === null ? '' : request.sessionId])

      if (request === null) return null

      const run = async () => {
        if (!confirmed || deleteStore.busy) return
        deleteStore.patch({ busy: true, error: '' })
        try {
          const result = await call('delete', { sessionIds: [request.sessionId], confirm: true })
          if (result.failed.length > 0) {
            deleteStore.patch({ busy: false, error: result.failed[0].error })
            return
          }
          deleteStore.close()
          bump()
        } catch (cause) {
          deleteStore.patch({ busy: false, error: String(cause && cause.message ? cause.message : cause) })
        }
      }

      return h(React.Fragment, null,
        h(Styles),
        h('div', { className: 'sc-ovl-back' },
          h('div', { className: 'sc-ovl', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('menuDeleteTitle') },
            h('div', { style: { fontSize: 15, fontWeight: 600 } }, t('menuDeleteTitle')),
            h('div', { className: 'sc-note' }, t('menuDeleteBody', { title: request.title || t('untitled') })),
            h('div', { className: 'sc-note', style: { fontSize: 11, wordBreak: 'break-all' } }, request.sessionId),
            h('div', { className: 'sc-note' }, t('note')),
            deleteStore.error
              ? h('div', { style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 12, lineHeight: 1.5 } }, deleteStore.error)
              : null,
            h('label', { className: 'sc-check' },
              h('input', {
                type: 'checkbox',
                checked: confirmed,
                onChange: (event) => setConfirmed(event.target.checked),
              }),
              t('confirmLabel')),
            h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8 } },
              h('button', { className: 'sc-btn', disabled: deleteStore.busy, onClick: () => deleteStore.close() }, t('cancel')),
              h('button', {
                className: 'sc-btn',
                'data-danger': 'true',
                disabled: !confirmed || deleteStore.busy,
                onClick: run,
              }, deleteStore.busy ? t('deleting') : t('delete'))))))
    }

    // --------------------------------------------------------------- icons --
    function PanelIcon(props) {
      const size = props && props.size ? props.size : 16
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': 'true',
        style: { display: 'block' },
      },
        h('path', { d: 'M4 7h16', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
        h('path', { d: 'M9 7V5.2c0-.66.54-1.2 1.2-1.2h3.6c.66 0 1.2.54 1.2 1.2V7', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
        h('path', { d: 'M6.4 7l.8 11.2c.05.7.63 1.3 1.34 1.3h6.92c.71 0 1.29-.6 1.34-1.3L17.6 7', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { d: 'M10.2 11v4.6M13.8 11v4.6', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))
    }

    // ---------------------------------------------------------------- apply --
    function apply(ctx) {
      const t = makeT(ctx)

      ctx.effect(() => ctx.locale.register(NS, { en: EN_DICT, zh: ZH_DICT }), 'session-cleanup: dictionaries')

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ t }),
      }, Page))

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 4,
        label: () => t('title'),
        locale: NS,
      }, PanelIcon))

      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'session-cleanup.dialog',
        order: 900,
        locale: NS,
        inject: () => ({ t }),
      }, DeleteDialog))

      ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register({
        name: 'sidebar.workspaces.session.menu.item',
        id: 'session-cleanup.delete',
        order: 500,
        locale: NS,
        inject: () => ({ t, openDelete: (sessionId, title) => deleteStore.open(sessionId, title) }),
      }, MenuRow))
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
