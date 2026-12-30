import {clearChatMatch,revealChatCall,revealPublicText} from './chatCall.ts'
/** Imperative glue for the few host operations that have no declarative hook. */

export const PROCESS_KIND = 'dsh-process-voyager'

let clientCtx: any = null
let sidebarRight: any = null
let sidebarRightTabs: any = null

export function initRuntime(ctx: any): void {
  clientCtx = ctx
  try { ctx.inject?.(['sidebarRight'], (s: any) => { sidebarRight = s.sidebarRight }) } catch { /* optional */ }
  try { ctx.inject?.(['sidebarRightTabs'], (s: any) => { sidebarRightTabs = s.sidebarRightTabs }) } catch { /* optional */ }
}

export function runtimeInfo(): { hasSidebarRight: boolean; hasTabs: boolean } {
  return { hasSidebarRight: !!sidebarRight, hasTabs: !!sidebarRightTabs }
}

export function openProcessPanel(): boolean {
  let opened = false
  try {
    const api = sidebarRight ?? clientCtx?.get?.('sidebarRight')
    if (api && typeof api.openTab === 'function') {
      api.openTab(PROCESS_KIND)
      opened = true
      // Selecting a main panel can collapse/recreate the right host slot. If
      // the process pane is not mounted shortly after, re-open the tab once
      // instead of leaving a blank right placeholder.
      if (typeof window !== 'undefined') {
        window.setTimeout(() => {
          if (!document.querySelector('.dsv-panel')) {
            try { api.openTab(PROCESS_KIND) } catch { /* ignore */ }
          }
        }, 180)
      }
    }
  } catch (e) { console.warn('[dsh-process-voyager] openProcessPanel', e) }
  if (opened) return true
  try { clientCtx?.get?.('layout')?.openRightbar?.(true, false) } catch { /* ignore */ }
  return false
}

export async function copyText(text: string): Promise<boolean> {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined
    const clipboard = nav?.clipboard
    if (clipboard && typeof clipboard.writeText === 'function') {
      try {
        // A resolved `false` is a failed write (some embedded browsers/mocks
        // report failure without rejecting). Only then fall through.
        const written: unknown = await clipboard.writeText(text)
        if (written !== false) return true
      } catch { /* permission denied / unavailable → execCommand fallback */ }
    }
  } catch { /* navigator getter threw → fallback */ }
  try {
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function' || !document.body) return false
    const ta = document.createElement('textarea')
    if (!ta) return false
    ta.value = text
    if (ta.style) { ta.style.position = 'fixed'; ta.style.opacity = '0' }
    document.body.appendChild(ta)
    try {
      if (typeof ta.select === 'function') ta.select()
      if (typeof document.execCommand !== 'function') return false
      return document.execCommand('copy') === true
    } finally {
      try { ta.remove?.() } catch { /* ignore */ }
    }
  } catch { return false }
}

/* ---------------------------------------------------------------------------
 * Diagnostics download outcome (B4). Creating a Blob and clicking an anchor
 * can only prove the browser was *asked* to download — never that a file was
 * saved. Callers must surface `requested` as "已请求导出…请在下载中确认保存"
 * and never as "已保存/已导出".
 * ------------------------------------------------------------------------- */

export type DownloadStatus = 'requested' | 'blocked' | 'failed'

export interface DownloadOutcome {
  status: DownloadStatus
  filename?: string
  bytes?: number
  reason?: string
}

function errorReason(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  const text = String(error ?? '')
  return text || 'unknown-error'
}

/**
 * Ask the browser to save a UTF-8 text file via a Blob + anchor download.
 * - blocked: no DOM/download capability at all (no anchor, no click, no download attr, no anchor).
 * - failed: Blob/object-URL unavailable or threw, anchor creation/click threw.
 * - requested: anchor.click() returned without throwing. This is NOT proof of a saved file.
 */
export function downloadJsonFile(filename: string, text: string, sourceSurface?: HTMLElement|null): DownloadOutcome {
  const safeName = typeof filename === 'string' && filename ? filename : 'dsh-process-voyager-diagnostics.json'
  const payload = typeof text === 'string' ? text : String(text ?? '')
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function' || !document.body) {
    return { status: 'blocked', filename: safeName, reason: 'no-dom' }
  }
  // Keep the synthetic download action inside the surface whose real button the user pressed.
  // Do not relax the document's trusted-outside-click guard or act on a replaced/closed surface.
  if (sourceSurface && (!sourceSurface.isConnected || sourceSurface.ownerDocument !== document || sourceSurface.inert)) {
    return { status: 'blocked', filename: safeName, reason: 'source-surface-closed' }
  }
  const anchorOwner = sourceSurface ?? document.body
  let anchor: HTMLAnchorElement
  try {
    anchor = document.createElement('a') as HTMLAnchorElement
  } catch (e) {
    return { status: 'failed', filename: safeName, reason: errorReason(e) }
  }
  if (!anchor || typeof anchor.click !== 'function' || !('download' in anchor)) {
    return { status: 'blocked', filename: safeName, reason: 'download-unsupported' }
  }
  if (typeof Blob === 'undefined') return { status: 'failed', filename: safeName, reason: 'blob-unavailable' }
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return { status: 'failed', filename: safeName, reason: 'object-url-unavailable' }
  }
  let blob: Blob
  try {
    blob = new Blob([payload], { type: 'application/json' })
  } catch (e) {
    return { status: 'failed', filename: safeName, reason: errorReason(e) }
  }
  let url = ''
  try {
    url = URL.createObjectURL(blob)
  } catch (e) {
    return { status: 'failed', filename: safeName, reason: errorReason(e) }
  }
  if (typeof url !== 'string' || !url) {
    try { URL.revokeObjectURL?.(url) } catch { /* ignore */ }
    return { status: 'failed', filename: safeName, reason: 'object-url-unavailable' }
  }
  let appended = false
  try {
    anchor.href = url
    anchor.download = safeName
    if (anchor.style) anchor.style.display = 'none'
    anchorOwner.appendChild(anchor)
    appended = true
    anchor.click()
    const bytes = typeof blob.size === 'number' && Number.isFinite(blob.size) ? blob.size : payload.length
    return { status: 'requested', filename: safeName, bytes }
  } catch (e) {
    return { status: 'failed', filename: safeName, reason: errorReason(e) }
  } finally {
    if (appended) { try { anchor.remove?.() } catch { /* ignore */ } }
    try {
      const timer = setTimeout(() => { try { URL.revokeObjectURL?.(url) } catch { /* ignore */ } }, 1000)
      ;(timer as unknown as { unref?: () => void })?.unref?.()
    } catch { /* ignore */ }
  }
}

function sleep(ms: number): Promise<void> { return new Promise((resolve) => setTimeout(resolve, ms)) }

function findTurnRow(turn: number): HTMLElement | null {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(`[data-chat-turn="${turn}"]`))
  if (rows.length === 0) return null
  return rows.find((r) => r.dataset?.chatFlowKind === 'user') ?? rows[0]
}

function scrollChatRow(row: HTMLElement): void {
  const scroller = row.closest<HTMLElement>('[data-conversation-scroll]')
  if (!scroller) { row.scrollIntoView({ block: 'center' }); return }
  const delta = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top
  scroller.scrollTop = Math.max(0, scroller.scrollTop + delta - 24)
}

function rowIsVisible(row: HTMLElement): boolean {
  const rect = row.getBoundingClientRect()
  if (rect.height <= 0 || rect.width <= 0) return false
  const scroller = row.closest<HTMLElement>('[data-conversation-scroll]')
  if (!scroller) return rect.bottom > 0 && rect.top < window.innerHeight
  const box = scroller.getBoundingClientRect()
  return rect.bottom > box.top + 2 && rect.top < box.bottom - 2
}

async function waitFor<T>(read: () => T | null | undefined, timeoutMs: number, intervalMs = 80): Promise<T | null> {
  const end = Date.now() + timeoutMs
  for (;;) {
    const value = read()
    if (value) return value
    if (Date.now() >= end) return null
    await sleep(intervalMs)
  }
}

let lastJumpInfo = ''
/** Compact, user-safe diagnosis shown next to a failed "jump to chat". */
export function jumpDebugInfo(): string { return lastJumpInfo }

function currentTurnNumbers(): number[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-chat-turn]'))
    .map((el) => Number(el.dataset?.chatTurn))
    .filter((n) => Number.isFinite(n) && n > 0)
}

function loadOlderButton(root: ParentNode): HTMLButtonElement | null {
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
  return buttons.find((b) => {
    const label = `${b.textContent ?? ''} ${b.getAttribute('aria-label') ?? ''}`
    return /加载更早|加载更早消息|加载历史|加载早期/.test(label)
  }) ?? null
}

/**
 * Action links require an exact match. Explicit turn navigation and the
 * built-in trajectory table keep their original navigation semantics.
 */
let activeJump:AbortController|undefined
export async function jumpToTarget(sessionId: string, target: { turn?: number; step?: number; seq?: number; callId?:string;quote?:string },owner?:AbortSignal): Promise<boolean> {
  activeJump?.abort()
  clearChatMatch()
  const controller=activeJump=new AbortController()
  if(owner?.aborted)return false
  owner?.addEventListener('abort',()=>controller.abort(),{once:true})
  const turn = typeof target.turn === 'number' && target.turn > 0 ? target.turn : undefined
  const step = typeof target.step === 'number' && target.step > 0 ? target.step : undefined
  lastJumpInfo = ''
  if (!turn) { lastJumpInfo = '缺少目标轮次'; return false }
  try {
    const layout = clientCtx?.get?.('layout')
    // The layout contract is `selectPanel(null)` to show the Conversation.
    // Passing the string "conversation" is not a valid MainPanelId here and
    // could leave the main area on a stale panel / blank right slot.
    if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(null)
  } catch { /* not fatal */ }
  try {
    const sessions = clientCtx?.get?.('sessions')
    const session = sessions?.binding?.(sessionId)?.session
    if(target.quote!==undefined){
      if(!target.seq)return false
      return await revealPublicText({sessionId,turn,seq:target.seq,text:target.quote},
        session?.loadThrough?seq=>session.loadThrough(seq):undefined,controller.signal)
    }
    if(target.callId!==undefined){
      if(!target.seq)return false
      return await revealChatCall({sessionId,turn,callId:target.callId,seq:target.seq},
        session?.loadThrough?seq=>session.loadThrough(seq):undefined,controller.signal)
    }
    const content = await waitFor(
      () => document.querySelector<HTMLElement>('[data-conversation-content]')
        ?? document.querySelector<HTMLElement>('[data-trajectory-scroll]')?.closest<HTMLElement>('[data-conversation-content]')
        ?? document.querySelector<HTMLElement>('[data-conversation-content], main'),
      1200,
    )
    if (!content) { lastJumpInfo = '聊天内容仍在加载，请稍后再试'; return false }

    const trajectory = content.querySelector<HTMLElement>('[data-trajectory-scroll]')
    if (trajectory) {
      if (step && session?.loadThrough && typeof target.seq === 'number') {
        try { await session.loadThrough(target.seq) } catch { /* DOM fallback */ }
        await sleep(180)
      }
      const rows = Array.from(trajectory.querySelectorAll<HTMLElement>('tr[data-trajectory-row-key]'))
      let hit: HTMLElement | undefined
      for (const row of rows) {
        let key = row.dataset?.trajectoryRowKey ?? ''
        try { key = decodeURIComponent(key) } catch { /* keep raw */ }
        if (step) {
          if (key === `assistant\0${turn}\0${step}` || key.startsWith(`assistant\0${turn}\0${step}\0`)) { hit = row; break }
        } else {
          const spans = Array.from(row.querySelectorAll('span'))
          if (row.dataset?.turnStart === 'true' && spans.some((s) => s.textContent === `#${turn}`)) { hit = row; break }
        }
      }
      if (!hit && session?.loadThrough && typeof target.seq === 'number') {
        try { await session.loadThrough(target.seq) } catch { /* ignore */ }
        await sleep(180)
        for (const row of Array.from(trajectory.querySelectorAll<HTMLElement>('tr[data-trajectory-row-key]'))) {
          let key = row.dataset?.trajectoryRowKey ?? ''
          try { key = decodeURIComponent(key) } catch { /* keep */ }
          if (step && (key === `assistant\0${turn}\0${step}` || key.startsWith(`assistant\0${turn}\0${step}\0`))) { hit = row; break }
        }
      }
      if (hit) { hit.scrollIntoView({ block: 'center' }); hit.click(); await sleep(80); return true }
      lastJumpInfo = `记录中未找到第 ${turn} 轮`
      return false
    }

    const tryRow = async (): Promise<boolean> => {
      const found = findTurnRow(turn)
      if (!found) return false
      scrollChatRow(found)
      await sleep(90)
      if (rowIsVisible(found)) return true
      // Virtualized lists may need one more frame after scrollTop settles.
      await sleep(120)
      if (rowIsVisible(found)) return true
      found.scrollIntoView({ block: 'center' })
      await sleep(120)
      return rowIsVisible(found)
    }

    let row = findTurnRow(turn)
    if (row && await tryRow()) return true
    const marks = Array.from(content.querySelectorAll<HTMLButtonElement>('button[data-index]'))
    const mark = marks.find((b) => {
      const m = /(\d+)/.exec(b.getAttribute('aria-label') ?? '')
      return m ? Number(m[1]) === turn : false
    })
    if (mark) {
      mark.click()
      const appeared = await waitFor(() => findTurnRow(turn), 1200)
      if (appeared && await tryRow()) return true
    }
    // 1) API: load history through the turn's seq (if the bound session is
    // available to this plugin half).  2) UI fallback: the chat's own
    // 「加载更早」 button. Virtualized chats keep only the recent window
    // mounted, so a bare query for [data-chat-turn="3"] returns nothing.
    if (session?.loadThrough && typeof target.seq === 'number') {
      try { await session.loadThrough(target.seq) } catch { /* ignore */ }
      const loaded = await waitFor(() => findTurnRow(turn), 900)
      if (loaded && await tryRow()) return true
    }
    let olderClicks = 0
    let loadOlderCalls = 0
    for (let round = 0; round < 16; round += 1) {
      row = findTurnRow(turn)
      if (row && await tryRow()) return true
      let progressed = false
      if (session?.loadOlder) {
        try {
          await session.loadOlder()
          loadOlderCalls += 1
          progressed = true
          await sleep(120)
          const appeared = await waitFor(() => findTurnRow(turn), 500)
          if (appeared && await tryRow()) return true
        } catch { /* try the UI fallback */ }
      }
      const btn = loadOlderButton(content) ?? loadOlderButton(document)
      if (btn && !btn.disabled) {
        btn.click()
        olderClicks += 1
        progressed = true
        await sleep(160)
        const appeared = await waitFor(() => findTurnRow(turn), 550)
        if (appeared && await tryRow()) return true
      }
      const scroller = content.querySelector<HTMLElement>('[data-conversation-scroll]')
      if (scroller && scroller.scrollTop > 2) {
        scroller.scrollTop = 0
        progressed = true
        await sleep(120)
      }
      if (!progressed) break
    }
    const loadedTurns = currentTurnNumbers()
    lastJumpInfo = `未找到第 ${turn} 轮（当前已显示：${loadedTurns.length ? loadedTurns.map((n) => `第${n}轮`).join('、') : '无轮次行'}；历史加载接口${session?.loadThrough ? '可用' : '不可用'}，已尝试「加载更早」${olderClicks} 次）`
    return false
  } catch (e) {
    console.warn('[dsh-process-voyager] jumpToTarget', e)
    lastJumpInfo = `定位异常：${e instanceof Error ? e.message : String(e)}`.slice(0, 160)
    return false
  }
}
