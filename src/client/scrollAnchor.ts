/**
 * §9.3 C — reading-position anchor model (pure DOM measurement + bounded
 * correction controller). No React, no writes to storage; all functions are
 * pure/read-only on the DOM except `restoreReadingAnchor` and the controller,
 * which only write `scrollTop` (never innerHTML, never persisted attributes).
 *
 * Stable anchor keys (set by LiveTab / WaypointCard):
 *   unit:<unitId>        action card (UnitCard)
 *   turn:<turnId>        history / completed WaypointCard (same key collapsed+expanded)
 *   judgment:active|done current / completed judgment card
 *   turn-head:<turnId>   active turn section label
 *   group:<groupKey>     collapsed live group card (expanded groups expose unit anchors)
 * Every anchor carries data-turn-id on itself or an ancestor, so same-turn
 * fallback resolution never depends on parsing the key.
 *
 * Viewport model:
 *   scrollRect   = el.getBoundingClientRect()
 *   sticky       = visible `.dsv-compact-status` inside el (height 0 when absent)
 *   usableTop    = max(scrollRect.top, sticky.bottom) + 2
 *   usableBottom = scrollRect.bottom
 * The reading anchor is the first `[data-anchor-key]` (DOM order, not hidden)
 * whose rect.bottom > usableTop + 2 and rect.top < usableBottom - 2. Its
 * relY = rect.top - usableTop, so a partially covered first anchor records a
 * negative relY and restoring keeps the same visible start.
 */
export const ANCHOR_KEY_ATTR = 'data-anchor-key'
export const TURN_ID_ATTR = 'data-turn-id'
export const STICKY_SELECTOR = '.dsv-compact-status'
export const ANCHOR_EDGE_PAD = 2
export const RESTORE_TOP_TOLERANCE = 1
export const RESTORE_VERIFY_TOLERANCE = 0.75
export const LAYOUT_EPSILON = 0.5
export const MAX_CORRECTION_STEPS = 3
export const MAX_CORRECTION_RAF = 3

export interface ReadingAnchor {
  key: string
  /** rect.top - usableTop (may be negative when partially under the sticky bar). */
  relY: number
  turnId?: string
  /** Index in the current visible anchor list (DOM order, hidden excluded). */
  index: number
  scrollTop: number
  stickyHeight: number
  follow: boolean
}

export interface SavedScrollState {
  top: number
  follow: boolean
  anchor?: ReadingAnchor
  anchorUnits: number
  unseen: number
  savedAt?: number
}

export interface ViewportMetrics {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
  maxScroll: number
  scrollRect: { top: number; bottom: number; left: number; right: number; width: number; height: number }
  stickyHeight: number
  stickyVisible: boolean
  usableTop: number
  usableBottom: number
}

export interface AnchorEntry {
  el: HTMLElement
  key: string
  turnId?: string
  index: number
}

export interface AnchorDelta {
  anchor: ReadingAnchor | null
  target: HTMLElement | null
  metrics: ViewportMetrics
  currentRelY: number | null
  desiredRelY: number
  diff: number | null
  desiredTop: number | null
}

export interface RestoreOptions {
  /** Tolerance below which no scrollTop write happens (default 1px). */
  tolerance?: number
  /** Residual anchor relY diff considered converged after a write (default 0.75px). */
  verifyTolerance?: number
  /** Max synchronous verify/write passes (default 3). */
  maxPasses?: number
}

export interface RestoreResult {
  mode: 'anchor' | 'top' | 'none'
  applied: boolean
  top: number
  desiredTop: number
  anchor: ReadingAnchor | null
  target: HTMLElement | null
  deltaY: number | null
}

function num(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function clampTop(el: HTMLElement, value: number): number {
  const max = Math.max(0, num(el.scrollHeight) - num(el.clientHeight))
  const n = num(value)
  return Math.max(0, Math.min(max, n))
}

function isHiddenNode(node: HTMLElement): boolean {
  if (node.hidden === true) return true
  let cs: CSSStyleDeclaration | null = null
  try {
    cs = typeof getComputedStyle === 'function' ? getComputedStyle(node) : null
  } catch { cs = null }
  if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return true
  return false
}

function keyOf(node: HTMLElement): string {
  const ds = node.dataset as DOMStringMap | undefined
  const fromData = ds && typeof ds.anchorKey === 'string' ? ds.anchorKey : ''
  if (fromData) return fromData
  if (typeof node.getAttribute === 'function') return node.getAttribute(ANCHOR_KEY_ATTR) ?? ''
  return ''
}

function turnIdOf(node: HTMLElement): string | undefined {
  try {
    const holder = typeof node.closest === 'function' ? node.closest(`[${TURN_ID_ATTR}]`) : null
    if (holder) {
      const ds = (holder as HTMLElement).dataset
      const fromData = ds && typeof ds.turnId === 'string' ? ds.turnId : ''
      if (fromData) return fromData
      if (typeof holder.getAttribute === 'function') {
        const attr = holder.getAttribute(TURN_ID_ATTR)
        if (attr) return attr
      }
    }
  } catch { /* ignore */ }
  const ds = node.dataset as DOMStringMap | undefined
  if (ds && typeof ds.turnId === 'string' && ds.turnId) return ds.turnId
  return undefined
}

/** Measure the scroll container + visible sticky bar (no writes). */
export function measureViewport(el: HTMLElement): ViewportMetrics {
  const scrollTop = num(el.scrollTop)
  const scrollHeight = num(el.scrollHeight)
  const clientHeight = num(el.clientHeight)
  const maxScroll = Math.max(0, scrollHeight - clientHeight)
  const raw = el.getBoundingClientRect()
  const top = num(raw.top)
  const height = num(raw.height) || clientHeight
  const bottom = Number.isFinite(raw.bottom) ? num(raw.bottom) : top + height
  let stickyHeight = 0
  let stickyVisible = false
  let stickyBottom = top
  let sticky: Element | null = null
  try {
    sticky = typeof el.querySelector === 'function' ? el.querySelector(STICKY_SELECTOR) : null
  } catch { sticky = null }
  if (sticky) {
    const sEl = sticky as HTMLElement
    let hidden = sEl.hidden === true
    let cs: CSSStyleDeclaration | null = null
    try {
      cs = typeof getComputedStyle === 'function' ? getComputedStyle(sEl) : null
    } catch { cs = null }
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) hidden = true
    const rect = sticky.getBoundingClientRect()
    const rTop = num(rect.top)
    const rBottom = num(rect.bottom)
    const rHeight = Math.max(0, rBottom - rTop)
    const inViewport = rHeight > 0 && rBottom > top && rTop < bottom
    if (!hidden && inViewport) {
      stickyVisible = true
      stickyBottom = Math.max(top, rBottom)
      stickyHeight = Math.max(0, Math.min(rBottom, bottom) - Math.max(rTop, top))
    }
  }
  const usableTop = Math.max(top, stickyBottom) + ANCHOR_EDGE_PAD
  return {
    scrollTop, scrollHeight, clientHeight, maxScroll,
    scrollRect: {
      top, bottom,
      left: num(raw.left), right: Number.isFinite(raw.right) ? num(raw.right) : num(raw.left) + num(raw.width),
      width: num(raw.width), height,
    },
    stickyHeight, stickyVisible, usableTop, usableBottom: bottom,
  }
}

/** All non-hidden `[data-anchor-key]` elements in DOM order. */
export function collectAnchorEntries(el: HTMLElement): AnchorEntry[] {
  let nodes: HTMLElement[] = []
  try {
    const list = typeof el.querySelectorAll === 'function' ? el.querySelectorAll(`[${ANCHOR_KEY_ATTR}]`) : []
    nodes = Array.from(list as ArrayLike<Element>) as HTMLElement[]
  } catch { nodes = [] }
  const entries: AnchorEntry[] = []
  for (const node of nodes) {
    if (!node) continue
    const key = keyOf(node)
    if (!key) continue
    if (isHiddenNode(node)) continue
    entries.push({ el: node, key, turnId: turnIdOf(node), index: entries.length })
  }
  return entries
}

/** Build an anchor spec for one concrete anchor element in the current layout. */
export function anchorSpecForElement(el: HTMLElement, node: HTMLElement, opts: { relY?: number; follow?: boolean } = {}): ReadingAnchor | null {
  const entries = collectAnchorEntries(el)
  const entry = entries.find((e) => e.el === node)
  if (!entry) return null
  const m = measureViewport(el)
  const rect = node.getBoundingClientRect()
  return {
    key: entry.key,
    relY: opts.relY !== undefined && Number.isFinite(opts.relY) ? opts.relY : num(rect.top) - m.usableTop,
    turnId: entry.turnId,
    index: entry.index,
    scrollTop: m.scrollTop,
    stickyHeight: m.stickyHeight,
    follow: opts.follow === true,
  }
}

/**
 * Measure the first content anchor visible below the sticky bar/top bar.
 * Returns null when the tab has no anchors (e.g. fishbone) → caller keeps
 * `saved.top` as fallback.
 */
export function measureReadingAnchor(el: HTMLElement, opts: { follow?: boolean } = {}): ReadingAnchor | null {
  const m = measureViewport(el)
  if (!(m.usableBottom - m.usableTop > 0)) return null
  const entries = collectAnchorEntries(el)
  for (const entry of entries) {
    let rect: DOMRect | { top: number; bottom: number }
    try { rect = entry.el.getBoundingClientRect() } catch { continue }
    const top = num(rect.top)
    const bottom = Number.isFinite(rect.bottom) ? num(rect.bottom) : top + num((rect as DOMRect).height)
    if (!(bottom > m.usableTop + ANCHOR_EDGE_PAD && top < m.usableBottom - ANCHOR_EDGE_PAD)) continue
    return {
      key: entry.key,
      relY: top - m.usableTop,
      turnId: entry.turnId,
      index: entry.index,
      scrollTop: m.scrollTop,
      stickyHeight: m.stickyHeight,
      follow: opts.follow === true,
    }
  }
  return null
}

export interface CaptureAnchorOptions {
  follow?: boolean
  anchorUnits?: number
  unseen?: number
  saved?: SavedScrollState
  now?: number
}

/** Capture the complete saved state for one session+tab key (top + anchor + follow + unseen baseline). */
export function captureAnchor(el: HTMLElement, opts: CaptureAnchorOptions = {}): SavedScrollState {
  const follow = opts.follow === true
  const anchor = measureReadingAnchor(el, { follow })
  const base = opts.saved
  const anchorUnits = opts.anchorUnits !== undefined ? opts.anchorUnits : (base?.anchorUnits ?? 0)
  const unseen = follow ? 0 : (opts.unseen !== undefined ? opts.unseen : (base?.unseen ?? 0))
  return {
    top: Math.max(0, num(el.scrollTop)),
    follow,
    anchor: follow ? undefined : (anchor ?? undefined),
    anchorUnits,
    unseen,
    savedAt: opts.now !== undefined ? opts.now : Date.now(),
  }
}

type SavedOrAnchor = SavedScrollState | ReadingAnchor | null | undefined

function anchorSpecOf(saved: SavedOrAnchor): ReadingAnchor | null {
  if (!saved) return null
  if ('key' in saved) return saved as ReadingAnchor
  return (saved as SavedScrollState).anchor ?? null
}

/**
 * Resolve the element a saved anchor refers to in the current DOM:
 *   1. exact `data-anchor-key`;
 *   2. nearest visible anchor under the same turnId (spatially nearest to the
 *      saved relY, preferring the later anchor on ties);
 *   3. saved index clamped into the current visible list (next anchor at that
 *      position when available, otherwise the last / first existing one).
 * Returns null when there are no anchors at all → caller uses saved.top.
 */
export function resolveAnchorTarget(el: HTMLElement, saved: SavedOrAnchor): HTMLElement | null {
  const spec = anchorSpecOf(saved)
  if (!spec || !spec.key) return null
  const entries = collectAnchorEntries(el)
  if (entries.length === 0) return null
  const exact = entries.find((e) => e.key === spec.key)
  if (exact) return exact.el
  const m = measureViewport(el)
  const targetY = m.usableTop + num(spec.relY)
  const sameTurn = spec.turnId !== undefined ? entries.filter((e) => e.turnId === spec.turnId) : []
  if (sameTurn.length > 0) {
    let best = sameTurn[0]
    let bestDist = Infinity
    for (const entry of sameTurn) {
      const rect = entry.el.getBoundingClientRect()
      const top = num(rect.top)
      const bottom = Number.isFinite(rect.bottom) ? num(rect.bottom) : top + num((rect as DOMRect).height)
      const dist = top <= targetY && targetY <= bottom ? 0 : Math.min(Math.abs(top - targetY), Math.abs(bottom - targetY))
      if (dist <= bestDist) { best = entry; bestDist = dist }
    }
    return best.el
  }
  const rawIndex = Number.isFinite(spec.index) ? Math.trunc(spec.index) : 0
  const clamped = Math.max(0, Math.min(entries.length - 1, rawIndex))
  return entries[clamped]?.el ?? null
}

/** Current target + relY delta against the saved anchor (pure measurement, no writes). */
export function measureAnchorDelta(el: HTMLElement, saved: SavedScrollState): AnchorDelta {
  const m = measureViewport(el)
  const spec = saved.anchor ?? null
  if (!spec) {
    return { anchor: null, target: null, metrics: m, currentRelY: null, desiredRelY: 0, diff: null, desiredTop: null }
  }
  const target = resolveAnchorTarget(el, saved)
  if (!target) {
    return { anchor: spec, target: null, metrics: m, currentRelY: null, desiredRelY: spec.relY, diff: null, desiredTop: null }
  }
  const rect = target.getBoundingClientRect()
  const currentRelY = num(rect.top) - m.usableTop
  const diff = currentRelY - spec.relY
  const desiredTop = clampTop(el, m.scrollTop + diff)
  return { anchor: spec, target, metrics: m, currentRelY, desiredRelY: spec.relY, diff, desiredTop }
}

/**
 * Restore a saved reading position. Anchor mode keeps the real target at
 * saved.anchor.relY (never a hard-coded pixel offset); with no anchor/target
 * it falls back to saved.top. Synchronous passes (≤3) re-measure after each
 * write so sticky-bar height changes triggered by the scroll are absorbed.
 * Writes are skipped within `tolerance` (1px).
 */
export function restoreReadingAnchor(el: HTMLElement, saved: SavedScrollState, opts: RestoreOptions = {}): RestoreResult {
  const tolerance = opts.tolerance !== undefined ? opts.tolerance : RESTORE_TOP_TOLERANCE
  const verifyTolerance = opts.verifyTolerance !== undefined ? opts.verifyTolerance : RESTORE_VERIFY_TOLERANCE
  const maxPasses = Math.max(1, Math.min(5, Math.trunc(opts.maxPasses ?? 3)))
  const startTop = num(el.scrollTop)
  if (saved.anchor) {
    let delta = measureAnchorDelta(el, saved)
    if (delta.target) {
      let applied = false
      let passes = 0
      while (passes < maxPasses) {
        passes += 1
        if (delta.diff === null || delta.desiredTop === null) break
        if (Math.abs(delta.diff) <= verifyTolerance) break
        if (Math.abs(delta.desiredTop - num(el.scrollTop)) <= tolerance) break
        el.scrollTop = delta.desiredTop
        applied = true
        delta = measureAnchorDelta(el, saved)
      }
      if (!delta.target || delta.currentRelY === null) {
        // Target vanished between writes: fall through to the saved.top fallback.
      } else {
        const finalTop = clampTop(el, delta.desiredTop ?? num(el.scrollTop))
        return {
          mode: 'anchor',
          applied: applied || Math.abs(num(el.scrollTop) - startTop) > 0.01,
          top: num(el.scrollTop),
          desiredTop: finalTop,
          anchor: saved.anchor,
          target: delta.target,
          deltaY: delta.diff,
        }
      }
    }
  }
  // Top-only fallback (no saved anchor, target vanished, or no anchors at all).
  const desired = clampTop(el, num(saved.top))
  let applied = false
  if (Math.abs(desired - num(el.scrollTop)) > 0.5) {
    el.scrollTop = desired
    applied = true
  }
  return {
    mode: saved.anchor ? 'top' : 'top',
    applied,
    top: num(el.scrollTop),
    desiredTop: desired,
    anchor: saved.anchor ?? null,
    target: null,
    deltaY: null,
  }
}

/* ====================================================================
 * Bounded correction controller used by ProcessSidebar
 * ==================================================================== */

export interface AnchorCorrectionHooks {
  getContainer: () => HTMLElement | null
  getKey: () => string
  isFollowing: () => boolean
  getSaved: () => SavedScrollState | undefined
  setSaved: (next: SavedScrollState) => void
  getDesiredAnchor?: () => ReadingAnchor | null
  setDesiredAnchor?: (anchor: ReadingAnchor | null) => void
  onRestoringChange?: (restoring: boolean) => void
  onDiag?: (info: { key: string; relY: number }) => void
  /** Injectable frame scheduler for tests; defaults to global requestAnimationFrame. */
  requestFrame?: (cb: (time: number) => void) => number
  cancelFrame?: (id: number) => void
  maxSteps?: number
  maxFrames?: number
}

export interface AnchorCorrectionController {
  /** Begin a bounded recovery token for a fresh anchor restore. */
  start: (anchor: ReadingAnchor) => number
  /** Cancel the active token immediately (user input / tab or session change / new restore / back-to-bottom). */
  cancel: () => void
  /** True while a recovery token is active (rAF / RO corrections allowed). */
  isActive: () => boolean
  /** Monotonic token; increments on start, cancel, natural finish. */
  token: () => number
  /**
   * One-shot anchor check/correct for a manual reader (RO layout change, focus
   * return). Writes only when the real target's relY differs from the saved
   * relY by >0.5px; preserves anchorUnits/unseen/follow=false. Returns true iff
   * scrollTop was written.
   */
  correctWith: (base: SavedScrollState | undefined, anchor: ReadingAnchor) => boolean
  /**
   * ResizeObserver / layout-change entry. Following readers are never touched
   * (the caller's bottom pin owns them). During a token, the correction counts
   * against the token budget; after it ends, manual layout correction applies.
   */
  onLayout: () => boolean
  dispose: () => void
}

export function createAnchorCorrectionController(hooks: AnchorCorrectionHooks): AnchorCorrectionController {
  const maxSteps = Math.max(1, Math.trunc(hooks.maxSteps ?? MAX_CORRECTION_STEPS))
  const maxFrames = Math.max(1, Math.trunc(hooks.maxFrames ?? MAX_CORRECTION_RAF))
  let tokenCounter = 0
  let active: { token: number; anchor: ReadingAnchor; key: string; rafLeft: number; steps: number } | null = null
  let frameId: number | null = null
  let restoring = false

  const requestFrame = (cb: (time: number) => void): number => {
    if (hooks.requestFrame) return hooks.requestFrame(cb)
    if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(cb)
    return -1
  }
  const cancelFrame = (id: number): void => {
    if (hooks.cancelFrame) { hooks.cancelFrame(id); return }
    if (typeof cancelAnimationFrame === 'function') { try { cancelAnimationFrame(id) } catch { /* ignore */ } }
  }
  const setRestoring = (next: boolean): void => {
    if (restoring === next) return
    restoring = next
    hooks.onRestoringChange?.(next)
  }
  const roundRel = (n: number): number => Math.round(n * 100) / 100

  const applyCorrection = (el: HTMLElement, delta: AnchorDelta, base: SavedScrollState | undefined): boolean => {
    const spec = delta.anchor
    const target = delta.target
    if (!spec || !target || delta.desiredTop === null) return false
    const resolved = anchorSpecForElement(el, target, { relY: spec.relY, follow: false })
    const effective: ReadingAnchor = resolved ?? spec
    const before = num(el.scrollTop)
    const desired = clampTop(el, delta.desiredTop)
    if (Math.abs(desired - before) <= 0.25) return false
    el.scrollTop = desired
    const written = num(el.scrollTop)
    if (Math.abs(written - before) <= 0.01) return false
    const template: SavedScrollState = base ?? hooks.getSaved() ?? {
      top: before, follow: false, anchor: effective, anchorUnits: 0, unseen: 0,
    }
    const next: SavedScrollState = {
      top: written,
      follow: false,
      anchor: effective,
      anchorUnits: template.anchorUnits,
      unseen: template.unseen,
      savedAt: Date.now(),
    }
    hooks.setSaved(next)
    hooks.setDesiredAnchor?.(effective)
    let diag: { key: string; relY: number } = { key: effective.key, relY: roundRel(effective.relY) }
    const after = measureReadingAnchor(el, { follow: false })
    if (after) diag = { key: after.key, relY: roundRel(after.relY) }
    hooks.onDiag?.(diag)
    return true
  }

  const correctWith = (base: SavedScrollState | undefined, anchor: ReadingAnchor): boolean => {
    if (hooks.isFollowing()) return false
    const el = hooks.getContainer()
    if (!el) return false
    const template: SavedScrollState = base ?? hooks.getSaved() ?? {
      top: num(el.scrollTop), follow: false, anchor, anchorUnits: 0, unseen: 0,
    }
    const delta = measureAnchorDelta(el, { ...template, anchor })
    if (!delta.target || delta.diff === null || delta.desiredTop === null) return false
    if (Math.abs(delta.diff) <= LAYOUT_EPSILON) return false
    return applyCorrection(el, delta, base)
  }

  const finish = (token: number): void => {
    if (!active || active.token !== token) return
    active = null
    tokenCounter += 1
    if (frameId !== null) {
      cancelFrame(frameId)
      frameId = null
    }
    setRestoring(false)
  }

  const stepActive = (state: { token: number; anchor: ReadingAnchor; key: string; rafLeft: number; steps: number }): boolean => {
    if (hooks.isFollowing()) { finish(state.token); return false }
    const el = hooks.getContainer()
    if (!el || hooks.getKey() !== state.key) { finish(state.token); return false }
    const saved = hooks.getSaved()
    const base: SavedScrollState = saved ?? {
      top: num(el.scrollTop), follow: false, anchor: state.anchor, anchorUnits: 0, unseen: 0,
    }
    const delta = measureAnchorDelta(el, { ...base, anchor: state.anchor })
    if (!delta.target || delta.diff === null || delta.desiredTop === null) { finish(state.token); return false }
    if (Math.abs(delta.diff) <= LAYOUT_EPSILON) { finish(state.token); return false }
    if (state.steps >= maxSteps) { finish(state.token); return false }
    state.steps += 1
    const wrote = applyCorrection(el, delta, saved)
    if (!wrote) { finish(state.token); return false }
    return true
  }

  const schedule = (token: number): void => {
    const state = active
    if (!state || state.token !== token) return
    if (state.rafLeft <= 0 || state.steps >= maxSteps) { finish(token); return }
    frameId = null
    const run = (): void => {
      if (frameId === null) { /* may be set below for async frames */ }
      const current = active
      if (!current || current.token !== token || tokenCounter !== token) return
      frameId = null
      current.rafLeft -= 1
      stepActive(current)
      if (active && active.token === token && active.rafLeft > 0 && active.steps < maxSteps) {
        schedule(token)
      } else if (active && active.token === token) {
        finish(token)
      }
    }
    const id = requestFrame(run)
    if (id < 0) { finish(token); return }
    // Async default/queued frames: remember the handle if the callback has not
    // already run and replaced/cleared it. Synchronous test frames may have run
    // `run` inside requestFrame; then active is null or frameId holds a new id.
    if (active && active.token === token && frameId === null) frameId = id
  }

  const start = (anchor: ReadingAnchor): number => {
    if (active) { tokenCounter += 1; active = null; if (frameId !== null) { cancelFrame(frameId); frameId = null } }
    tokenCounter += 1
    const token = tokenCounter
    if (hooks.isFollowing()) {
      // A following reader is owned by the bottom pin, never by anchor recovery.
      active = null
      setRestoring(false)
      return token
    }
    active = { token, anchor: { ...anchor }, key: hooks.getKey(), rafLeft: maxFrames, steps: 0 }
    setRestoring(true)
    schedule(token)
    return token
  }

  const cancel = (): void => {
    tokenCounter += 1
    active = null
    if (frameId !== null) { cancelFrame(frameId); frameId = null }
    setRestoring(false)
  }

  const onLayout = (): boolean => {
    if (hooks.isFollowing()) return false
    const el = hooks.getContainer()
    if (!el) return false
    if (active) {
      if (hooks.getKey() !== active.key) { finish(active.token); return false }
      if (active.steps >= maxSteps) { finish(active.token); return false }
      const state = active
      const delta = measureAnchorDelta(el, {
        ...(hooks.getSaved() ?? { top: num(el.scrollTop), follow: false, anchor: state.anchor, anchorUnits: 0, unseen: 0 }),
        anchor: state.anchor,
      })
      if (!delta.target || delta.diff === null || delta.desiredTop === null) { finish(state.token); return false }
      if (Math.abs(delta.diff) <= LAYOUT_EPSILON) { finish(state.token); return false }
      state.steps += 1
      const wrote = applyCorrection(el, delta, hooks.getSaved())
      if (!wrote || state.steps >= maxSteps) finish(state.token)
      return wrote
    }
    const saved = hooks.getSaved()
    const anchor = hooks.getDesiredAnchor?.() ?? saved?.anchor
    if (!anchor) return false
    return correctWith(saved, anchor)
  }

  return {
    start,
    cancel,
    isActive: () => active !== null,
    token: () => tokenCounter,
    correctWith,
    onLayout,
    dispose: cancel,
  }
}
