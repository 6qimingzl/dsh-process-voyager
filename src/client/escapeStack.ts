/**
 * Client-wide interaction helpers for process voyager.
 *
 * 1. `pushEscapeLayer` — one shared Escape keydown listener and a LIFO stack of
 *    modal layers (evidence drawer, panorama overlay, selected node). Only the
 *    top layer consumes Escape; with no layer registered Escape is untouched.
 * 2. Pure geometry / view helpers used by the panorama overlay (fit, focus,
 *    zoom-around-point, turn overview, hidden-selection policy). Kept DOM-free
 *    so node:test can exercise them directly.
 * 3. Pure evidence helpers shared by the EvidenceDrawer (error-first ordering,
 *    error summary extraction) and fishbone node detail helpers so the full
 *    text lives in the selected detail rather than on the canvas.
 */
import type { EvidenceTool } from '../core/types.ts'
import type { FishboneNode, FishboneToolDigest } from '../core/fishbone.ts'
import * as fishboneViewModule from '../core/fishboneView.ts'
import { safeNarrative, safeNarrativeList } from '../core/displayNarrative.ts'

// ---------------------------------------------------------------------------
// 1. Escape layer stack
// ---------------------------------------------------------------------------

export type EscapeHandler = (event: KeyboardEvent) => void

interface EscapeLayer {
  kind: string
  handler: EscapeHandler
}

const escapeLayers: EscapeLayer[] = []
let listenerInstalled = false

function doc(): Document | undefined {
  return typeof document !== 'undefined' ? document : undefined
}

function onGlobalKeydown(ev: KeyboardEvent): void {
  if (ev.key !== 'Escape' && (ev as { key?: string }).key !== 'Esc') return
  const top = escapeLayers[escapeLayers.length - 1]
  // No registered layer: never swallow Escape from the host application.
  if (!top) return
  // Native playback dialog is a top-layer modal. Let its own Esc close it; never operate the canvas underneath.
  if(top.kind==='fishbone-overlay'&&typeof Element!=='undefined'&&ev.target instanceof Element&&ev.target.closest('dialog[data-pb-dialog][open]'))return
  if (typeof ev.preventDefault === 'function') ev.preventDefault()
  if (typeof ev.stopPropagation === 'function') ev.stopPropagation()
  if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation()
  top.handler(ev)
}

function installListener(): void {
  if (listenerInstalled) return
  const d = doc()
  if (!d || typeof d.addEventListener !== 'function') return
  d.addEventListener('keydown', onGlobalKeydown, true)
  listenerInstalled = true
}

function uninstallListenerIfIdle(): void {
  if (escapeLayers.length > 0 || !listenerInstalled) return
  const d = doc()
  if (d && typeof d.removeEventListener === 'function') d.removeEventListener('keydown', onGlobalKeydown, true)
  listenerInstalled = false
}

/**
 * Register a modal Escape layer. Layers are strictly LIFO: a layer only runs
 * when it is the top of the stack, and every Escape is consumed by at most one
 * layer (the top one). Returns an idempotent disposer.
 */
export function pushEscapeLayer(handler: EscapeHandler, kind = 'layer'): () => void {
  const layer: EscapeLayer = { kind, handler }
  escapeLayers.push(layer)
  installListener()
  let active = true
  return () => {
    if (!active) return
    active = false
    const idx = escapeLayers.lastIndexOf(layer)
    if (idx >= 0) escapeLayers.splice(idx, 1)
    uninstallListenerIfIdle()
  }
}

/** Kind of the current top layer (diagnostics / tests); null when empty. */
export function topEscapeLayerKind(): string | null {
  return escapeLayers.length > 0 ? escapeLayers[escapeLayers.length - 1].kind : null
}

/** Number of registered layers (diagnostics / tests). */
export function escapeStackSize(): number {
  return escapeLayers.length
}

/**
 * Resolve which node the panorama should focus on first, given the (possibly
 * hidden) selected node and the visible/trunk sets. A selected node that is
 * hidden by the current filter/level is kept selected and flagged; the view
 * falls back to the latest visible trunk node instead of clearing selection.
 */
export function chooseInitialFocus(
  selectedId: string | null | undefined,
  visibleIds: ReadonlySet<string>,
  allIds: ReadonlySet<string>,
  visibleTrunkIds: readonly string[],
): { kind: 'selected' | 'hidden' | 'latest'; id: string | null } {
  const latest = visibleTrunkIds.length > 0 ? visibleTrunkIds[visibleTrunkIds.length - 1] : null
  if (selectedId && visibleIds.has(selectedId)) return { kind: 'selected', id: selectedId }
  if (selectedId && allIds.has(selectedId)) return { kind: 'hidden', id: latest }
  return { kind: 'latest', id: latest }
}

/**
 * Resolve the node to focus on the initial layout pass. `preferredId` is the
 * explicit pending request (which is `null` on a plain mount); only a real
 * non-null request overrides the current selection. A null/undefined pending
 * request must fall back to the selected id, never suppress it.
 */
export function resolveFocusTargetId(
  preferredId: string | null | undefined,
  selectedId: string | null | undefined,
): string | null {
  return preferredId != null ? preferredId : (selectedId ?? null)
}

// ---------------------------------------------------------------------------
// 2. View geometry (panorama overlay)
// ---------------------------------------------------------------------------

export interface ViewState { k: number; x: number; y: number }
export interface BoxLike { x: number; y: number; w: number; h: number }

/**
 * Safety floor for fit only. "Fit" really contains every node of very long
 * maps (511/663 steps fit at a few percent); the independent turn overview is
 * shown for such a fit when the explicit overview state is active.
 */
export const MIN_FIT_ZOOM = 0.002
/**
 * Manual wheel / +− zoom-out floor. Manual zoom never goes below the readable
 * threshold (0.60): labels stay visible and manual zoom can never trigger the
 * forced turn overview. Kept separate from MIN_FIT_ZOOM so fit can still show
 * the whole map of a long journey.
 */
export const MIN_MANUAL_ZOOM = 0.60
/** Legacy name for the manual zoom floor (fit uses MIN_FIT_ZOOM now). */
export const MIN_ZOOM = MIN_MANUAL_ZOOM
export const MAX_ZOOM = 2.6
/**
 * Readable-label threshold for fit: a fit result below this scale is shown as
 * the screen-pixel turn overview, but ONLY while the explicit fit/overview
 * state is active (`shouldActivateOverview` / `shouldShowTurnOverview`).
 */
export const OVERVIEW_ZOOM_THRESHOLD = 0.60
/** Legacy alias kept for b34/B2 + older callers; same readable threshold. */
export const OVERVIEW_STRICT_ZOOM = OVERVIEW_ZOOM_THRESHOLD

/**
 * Pure readability predicate: is this scale below readable-label threshold?
 * NOTE: this is NOT the overview trigger anymore. Manual zoom is clamped to
 * MIN_MANUAL_ZOOM and only an explicit fit/overview session shows the overview
 * (see `shouldShowTurnOverview`).
 */
export function isTurnOverviewZoom(k: number): boolean {
  return Number.isFinite(k) && k < OVERVIEW_STRICT_ZOOM
}

/**
 * Should a fit result activate the forced turn overview? Only an explicit fit
 * whose fitted scale is below the readable threshold on a non-empty world.
 */
export function shouldActivateOverview(fitK: number, empty: boolean): boolean {
  if (empty) return false
  if (!Number.isFinite(fitK)) return false
  return fitK < OVERVIEW_ZOOM_THRESHOLD
}

/**
 * Single source of truth for showing the screen-pixel turn overview:
 * an explicit fit/overview session (`fitMode && overviewActive`) at a scale
 * below the readable threshold, on a non-empty world. Manual zoom / drag /
 * level switches clear fitMode (or never set overviewActive), so they can
 * never force the overview even if a stale/legacy caller passes k < 0.60.
 */
export function shouldShowTurnOverview(
  fitMode: boolean,
  overviewActive: boolean,
  k: number,
  empty: boolean,
): boolean {
  if (empty) return false
  if (!fitMode || !overviewActive) return false
  if (!Number.isFinite(k)) return false
  return k < OVERVIEW_ZOOM_THRESHOLD
}

export function clampNumber(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

/** Raw "fit the whole map" scale: both axes must fit, with 6% breathing room. */
export function fitZoom(rectW: number, rectH: number, layoutW: number, layoutH: number): number {
  const w = Math.max(1, layoutW)
  const h = Math.max(1, layoutH)
  const rw = Math.max(1, rectW)
  const rh = Math.max(1, rectH)
  return Math.min(rw / w, rh / h) * 0.94
}

/**
 * True fit: whole layout (all four edges, including padding) inside the
 * viewport, centered. No fixed 28%/5% floor sits above the true ratio, so long
 * maps really contain every node (a few percent; the explicit fit/overview
 * mode replaces the tiny world with the turn overview while the world stays
 * hidden). The optional reserve keeps the whole map above the detail card.
 */
export interface FitReserve {
  /** Keep the fitted map clear of chrome at the top. */
  topInset?: number
  /** Keep the fitted map clear of the selected-detail card at the bottom. */
  bottomReserve?: number
}

export function computeFitView(
  rectW: number,
  rectH: number,
  layoutW: number,
  layoutH: number,
  reserve: FitReserve = {},
): ViewState {
  const w = Math.max(1, layoutW)
  const h = Math.max(1, layoutH)
  const top = Math.max(0, reserve.topInset ?? 0)
  const bottom = Math.max(0, reserve.bottomReserve ?? 0)
  const availW = Math.max(1, rectW)
  const availH = Math.max(1, rectH - top - bottom)
  const k = Math.max(MIN_FIT_ZOOM, Math.min(availW / w, availH / h) * 0.94)
  return { k, x: (rectW - w * k) / 2, y: top + (availH - h * k) / 2 }
}

/** Default readable first view / "locate" scale: 86%..102%, clamped to fit tiny maps. */
export function readableZoom(rectW: number, rectH: number, layoutW: number, layoutH: number): number {
  return Math.min(1.02, Math.max(0.86, fitZoom(rectW, rectH, layoutW, layoutH)))
}

/**
 * Zoom around a viewport point (wheel pointer or viewport center), clamped to
 * the manual zoom range [minK, MAX_ZOOM]. The default floor is the readable
 * MIN_MANUAL_ZOOM (0.60), so wheel/− zoom can never hide labels or drop below
 * the overview threshold.
 */
export function zoomAroundView(
  view: ViewState,
  factor: number,
  anchorX: number,
  anchorY: number,
  minK: number = MIN_MANUAL_ZOOM,
  maxK: number = MAX_ZOOM,
): ViewState {
  const nextK = clampNumber(view.k * factor, minK, maxK)
  const ratio = nextK / view.k
  return {
    k: nextK,
    x: anchorX - (anchorX - view.x) * ratio,
    y: anchorY - (anchorY - view.y) * ratio,
  }
}

export interface FocusOptions {
  /** Horizontal target for the node's center as a fraction of viewport width. */
  xRatio?: number
  /** Bottom area covered by the selected-node detail card / hints. */
  bottomReserve?: number
  /** Top inset (kept clear of header chrome if root overlays controls). */
  topInset?: number
  margin?: number
}

/**
 * Place a node box in the upper part of the viewport, clear of the bottom
 * detail card. Edge nodes are clamped so the entire box stays inside the
 * viewport; very tall boxes prefer the top edge over being pushed under the
 * detail card.
 */
export function computeFocusView(
  rectW: number,
  rectH: number,
  box: BoxLike,
  k: number,
  opts: FocusOptions = {},
): ViewState {
  const margin = Math.max(0, opts.margin ?? 8)
  const topInset = Math.max(margin, opts.topInset ?? 8)
  const bottomReserve = Math.max(margin, opts.bottomReserve ?? 16)
  const xRatio = clampNumber(opts.xRatio ?? 0.36, 0.1, 0.9)
  const nodeW = Math.max(1, box.w) * k
  const nodeH = Math.max(1, box.h) * k

  const minSX = margin + nodeW / 2
  const maxSX = rectW - margin - nodeW / 2
  let sx = rectW * xRatio
  if (minSX <= maxSX) sx = clampNumber(sx, minSX, maxSX)
  else sx = rectW / 2

  const minSY = topInset + nodeH / 2
  const maxSY = rectH - bottomReserve - nodeH / 2
  let sy: number
  if (minSY <= maxSY) {
    // Node top sits 36% into the safe (non-detail) region: upper part, readable.
    const desiredTop = topInset + 0.36 * Math.max(0, rectH - bottomReserve - topInset - nodeH)
    sy = clampNumber(desiredTop + nodeH / 2, minSY, maxSY)
  } else {
    // Taller than the safe region: keep the top visible, fully inside viewport.
    sy = topInset + nodeH / 2
    const hardMax = rectH - margin - nodeH / 2
    if (sy > hardMax) sy = Math.max(margin + nodeH / 2, hardMax)
  }

  return { k, x: sx - box.x * k, y: sy - box.y * k }
}

/**
 * Screen-space bounding box of a layout box at a view. Used by tests and by
 * focus/clamp checks.
 */
export function screenBox(view: ViewState, box: BoxLike): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  const left = view.x + (box.x - box.w / 2) * view.k
  const top = view.y + (box.y - box.h / 2) * view.k
  return { left, top, right: left + box.w * view.k, bottom: top + box.h * view.k, width: box.w * view.k, height: box.h * view.k }
}

// ---------------------------------------------------------------------------
// Visibility validation (panorama filter / level / empty → non-empty)
// ---------------------------------------------------------------------------

export interface ScreenRect { left: number; top: number; right: number; bottom: number }

export interface ViewportReserve {
  /** Bottom area covered by the selected-node detail card. */
  bottomReserve?: number
  /** Top inset kept clear of floating hints. */
  topInset?: number
  /** Side margin. */
  margin?: number
}

/**
 * Part of the viewport where a node is actually readable: inside the margins
 * and above the selected-detail card (never the raw full rect, which would
 * count a node hidden underneath the detail card or the chrome as "visible").
 */
export function usableViewportRect(rectW: number, rectH: number, reserve: ViewportReserve = {}): ScreenRect {
  const margin = Math.max(0, reserve.margin ?? 8)
  const topInset = Math.max(margin, reserve.topInset ?? 8)
  const bottomReserve = Math.max(margin, reserve.bottomReserve ?? 16)
  return {
    left: margin,
    top: topInset,
    right: Math.max(margin + 1, rectW - margin),
    bottom: Math.max(topInset + 1, rectH - bottomReserve),
  }
}

export function rectsIntersect(a: ScreenRect, b: ScreenRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

/** Does the node box intersect the readable (non-detail, in-margin) viewport? */
export function boxIntersectsUsable(
  box: BoxLike,
  view: ViewState,
  rectW: number,
  rectH: number,
  reserve: ViewportReserve = {},
): boolean {
  const sb = screenBox(view, box)
  return rectsIntersect(
    { left: sb.left, top: sb.top, right: sb.right, bottom: sb.bottom },
    usableViewportRect(rectW, rectH, reserve),
  )
}

export interface VisibleFocusChoice {
  /** True when at least one candidate already intersects the usable viewport. */
  visible: boolean
  /** First intersecting candidate, or the first candidate to move to when none is visible. */
  targetId: string | null
}

/**
 * Validate that at least one hit / visible unit box is readable at the current
 * view. Callers keep the view when `visible` is true (so a node that is still
 * on screen never jumps) and otherwise focus `targetId` (first hit) once.
 */
export function pickVisibleFocusTarget(
  candidates: readonly string[],
  boxes: ReadonlyMap<string, BoxLike>,
  view: ViewState,
  rectW: number,
  rectH: number,
  reserve: ViewportReserve = {},
): VisibleFocusChoice {
  const usable = usableViewportRect(rectW, rectH, reserve)
  let first: string | null = null
  for (const id of candidates) {
    const box = boxes.get(id)
    if (!box) continue
    if (first === null) first = id
    const sb = screenBox(view, box)
    if (rectsIntersect({ left: sb.left, top: sb.top, right: sb.right, bottom: sb.bottom }, usable)) {
      return { visible: true, targetId: id }
    }
  }
  return { visible: false, targetId: first }
}

/**
 * AI-role filters: those only have meaning when the interpretation classified
 * units. Facts-only mode disables them (keeping `all` + `error`).
 */
export function isAiRoleFilter(filter: string): boolean {
  return filter === 'spine' || filter === 'ruled_out' || filter === 'branch'
}

export type FishboneEmptyReason = 'no-hits' | 'facts-only' | 'no-ai' | 'no-facts'

export interface FishboneEmptyStateInput {
  filter: string
  hitCount: number
  hasAi: boolean
  factsOnly: boolean
  visibleCount: number
}

export interface FishboneEmptyState {
  /** True when the view should render the central empty panel instead of the world. */
  isEmpty: boolean
  reason: FishboneEmptyReason | null
  titleKey: string
  reasonKey: string
  filter: string
  hitCount: number
  /** Whether "查看全部" (changeFilter('all')) is offered. */
  showAll: boolean
  /** Whether "定位当前步骤" is offered. */
  locateCurrent: boolean
}

/**
 * Distinguish "current filter has no hits" from "facts-only never infers AI
 * roles" and "AI interpretation is not generated yet". A filter with hits but
 * no placed boxes (layout/visible empty) is also treated as empty.
 */
export function fishboneEmptyState(input: FishboneEmptyStateInput): FishboneEmptyState {
  const { filter, hitCount, hasAi, factsOnly, visibleCount } = input
  const base = { filter, hitCount, showAll: false, locateCurrent: false }
  const noHitsByFilter = filter !== 'all' && hitCount <= 0
  const nothingVisible = visibleCount <= 0
  if (!noHitsByFilter && !nothingVisible) {
    return { ...base, isEmpty: false, reason: null, titleKey: '', reasonKey: '' }
  }
  if (noHitsByFilter) {
    if (isAiRoleFilter(filter) && factsOnly) {
      return {
        ...base, isEmpty: true, reason: 'facts-only',
        titleKey: 'overlay.empty.factsOnlyTitle', reasonKey: 'filter.factsOnlyNote',
        showAll: true, locateCurrent: true,
      }
    }
    if (isAiRoleFilter(filter) && !hasAi) {
      return {
        ...base, isEmpty: true, reason: 'no-ai',
        titleKey: 'overlay.empty.noAiTitle', reasonKey: 'filter.noAi',
        showAll: true, locateCurrent: true,
      }
    }
    return {
      ...base, isEmpty: true, reason: 'no-hits',
      titleKey: 'overlay.empty.title', reasonKey: `filter.empty.${filter}`,
      showAll: true, locateCurrent: true,
    }
  }
  // hitCount > 0 but nothing was placed, or `all` with no visible nodes at all.
  return {
    ...base, isEmpty: true, reason: 'no-facts',
    titleKey: 'overlay.empty.noFactsTitle', reasonKey: 'empty.body',
    showAll: filter !== 'all', locateCurrent: false,
  }
}

// ---------------------------------------------------------------------------
// Turn overview (mini-map navigation for panorama / overview mode)
// ---------------------------------------------------------------------------

export interface TurnOverviewItem {
  turnIndex: number
  turnId: string
  stepCount: number
  toolCount: number
  errorCount: number
  unitCount: number
  visibleTrunkCount: number
  hasVisible: boolean
  minX?: number
  minY?: number
  maxX?: number
  maxY?: number
  centerX?: number
  centerY?: number
}

type LooseTurn = {
  turnId?: string
  turnIndex?: number
  units?: unknown[]
  stats?: { stepCount?: number; toolCount?: number; errorCount?: number } | undefined
}

/**
 * Summarize each turn from `stats` and measure the bounding box of its visible
 * trunk nodes in layout coordinates. A turn whose trunk is folded/filtered out
 * is kept in the list (for orientation) with `hasVisible: false`.
 */
export function buildTurnOverview(
  turns: readonly LooseTurn[],
  visibleNodes: readonly FishboneNode[],
  boxes: ReadonlyMap<string, BoxLike>,
  matchingIds?:ReadonlySet<string>,
): TurnOverviewItem[] {
  return turns.map((turn, idx) => {
    const turnIndex = typeof turn.turnIndex === 'number' ? turn.turnIndex : idx + 1
    const units = Array.isArray(turn.units) ? turn.units : []
    const stats = turn.stats ?? {}
    const stepCount = typeof stats.stepCount === 'number' && Number.isFinite(stats.stepCount)
      ? stats.stepCount
      : units.length
    const toolCount = typeof stats.toolCount === 'number' && Number.isFinite(stats.toolCount) ? stats.toolCount : 0
    const errorCount = typeof stats.errorCount === 'number' && Number.isFinite(stats.errorCount) ? stats.errorCount : 0
    let minX: number | undefined
    let minY: number | undefined
    let maxX: number | undefined
    let maxY: number | undefined
    let visibleTrunkCount = 0
    for (const node of visibleNodes) {
      // Only visible unit steps count as a turn's navigable content. Frame
      // nodes (start / goal / waypoint / topic reset) are layout context: a
      // zero-hit filter keeps `[start, goal]` and must not mark the last turn
      // as having visible steps (nor context ancestors mark earlier turns).
      if (node.turnIndex !== turnIndex || node.kind !== 'unit' || (matchingIds ? !matchingIds.has(node.id) : node.isBranch)) continue
      const box = boxes.get(node.id)
      if (!box) continue
      visibleTrunkCount += 1
      const left = box.x - box.w / 2
      const top = box.y - box.h / 2
      const right = box.x + box.w / 2
      const bottom = box.y + box.h / 2
      minX = minX === undefined ? left : Math.min(minX, left)
      minY = minY === undefined ? top : Math.min(minY, top)
      maxX = maxX === undefined ? right : Math.max(maxX, right)
      maxY = maxY === undefined ? bottom : Math.max(maxY, bottom)
    }
    const hasVisible = visibleTrunkCount > 0 && minX !== undefined && minY !== undefined && maxX !== undefined && maxY !== undefined
    return {
      turnIndex,
      turnId: turn.turnId ?? `turn-${turnIndex}`,
      stepCount,
      toolCount,
      errorCount,
      unitCount: units.length,
      visibleTrunkCount,
      hasVisible,
      ...(hasVisible ? { minX, minY, maxX, maxY, centerX: (minX! + maxX!) / 2, centerY: (minY! + maxY!) / 2 } : {}),
    }
  })
}

/**
 * Turns whose visible trunk bounding box intersects the current viewport.
 * When the viewport center sits in a gap with no intersection, highlight the
 * turn whose trunk center is nearest to the viewport center.
 */
export function activeTurnIndices(
  items: readonly TurnOverviewItem[],
  view: ViewState,
  rectW: number,
  rectH: number,
): Set<number> {
  const visible = items.filter((it) => it.hasVisible && it.minX !== undefined)
  const active = new Set<number>()
  const viewLeft = (0 - view.x) / view.k
  const viewTop = (0 - view.y) / view.k
  const viewRight = (rectW - view.x) / view.k
  const viewBottom = (rectH - view.y) / view.k
  for (const it of visible) {
    if (it.maxX! < viewLeft || it.minX! > viewRight || it.maxY! < viewTop || it.minY! > viewBottom) continue
    active.add(it.turnIndex)
  }
  if (active.size > 0) return active
  const cx = (rectW / 2 - view.x) / view.k
  const cy = (rectH / 2 - view.y) / view.k
  let best: TurnOverviewItem | undefined
  let bestD = Infinity
  for (const it of visible) {
    const d = Math.hypot((it.centerX ?? 0) - cx, (it.centerY ?? 0) - cy)
    if (d < bestD) { bestD = d; best = it }
  }
  if (best) active.add(best.turnIndex)
  return active
}

/** Map a world x coordinate into overview track pixels (clamped to 0..trackW). */
export function overviewTrackX(worldX: number, worldW: number, trackW: number): number {
  const ww = Math.max(1, worldW)
  const tw = Math.max(1, trackW)
  return clampNumber(worldX / ww, 0, 1) * tw
}

export interface OverviewTrack { left: number; width: number }

/**
 * Screen-px range bar for one turn: the visible unit nodes' world minX..maxX
 * mapped onto the overview track. Null when the turn has no visible unit.
 */
export function overviewTurnRange(
  item: Pick<TurnOverviewItem, 'hasVisible' | 'minX' | 'maxX'>,
  worldW: number,
  trackW: number,
): OverviewTrack | null {
  if (!item.hasVisible || item.minX === undefined || item.maxX === undefined) return null
  const tw = Math.max(1, trackW)
  const p1 = overviewTrackX(item.minX, worldW, tw)
  const p2 = overviewTrackX(item.maxX, worldW, tw)
  const width = Math.max(2, Math.min(tw, p2 - p1))
  const left = clampNumber(p1, 0, Math.max(0, tw - width))
  return { left, width }
}

/**
 * Current viewport coverage of the world, expressed as a screen-px rect on
 * the overview track (the `.dsv-overview-viewport` indicator). Minimum 4px so
 * it stays visible when zoomed far in.
 */
export function overviewViewportRect(view: ViewState, rectW: number, worldW: number, trackW: number): OverviewTrack {
  const tw = Math.max(1, trackW)
  const ww = Math.max(1, worldW)
  const k = view.k > 0 ? view.k : 1
  const leftWorld = clampNumber((0 - view.x) / k, 0, ww)
  const rightWorld = clampNumber((rectW - view.x) / k, 0, ww)
  const p1 = overviewTrackX(leftWorld, ww, tw)
  const p2 = overviewTrackX(rightWorld, ww, tw)
  const width = Math.max(4, Math.min(tw, p2 - p1))
  const left = clampNumber(p1, 0, Math.max(0, tw - width))
  return { left, width }
}

export interface BoxBounds { minX: number; minY: number; maxX: number; maxY: number }

/** Bounding box (world coordinates) of the given placed node ids; null when none are placed. */
export function boundsOfBoxes(ids: readonly string[], boxes: ReadonlyMap<string, BoxLike>): BoxBounds | null {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity
  let any = false
  for (const id of ids) {
    const box = boxes.get(id)
    if (!box) continue
    any = true
    minX = Math.min(minX, box.x - box.w / 2)
    minY = Math.min(minY, box.y - box.h / 2)
    maxX = Math.max(maxX, box.x + box.w / 2)
    maxY = Math.max(maxY, box.y + box.h / 2)
  }
  if (!any || !Number.isFinite(minX)) return null
  return { minX, minY, maxX, maxY }
}

/**
 * Readable view for one turn / hit group: k ≈ 95%–105% (clamped accordingly),
 * bbox centred horizontally, placed in the upper safe area above the detail
 * card. Bounds should come from the turn's visible HIT nodes (or its visible
 * trunk units when unfiltered), never from unrelated context anchors.
 */
export function computeTurnFocusView(
  rectW: number,
  rectH: number,
  layoutW: number,
  layoutH: number,
  bounds: BoxBounds,
  bottomReserve = 16,
): ViewState {
  const k = clampNumber(fitZoom(rectW, rectH, layoutW, layoutH), 0.95, 1.05)
  const cx = (bounds.minX + bounds.maxX) / 2
  const cy = (bounds.minY + bounds.maxY) / 2
  const sy = Math.max(40, (rectH - Math.max(16, bottomReserve)) * 0.46)
  return { k, x: rectW * 0.5 - cx * k, y: sy - cy * k }
}

/**
 * Local fold expansion ("+N 项已排除" on one node, distinct from the global
 * filter). For each expanded, still-visible parent, collect the direct
 * branches hidden by the current level so the caller can lay them out next
 * to their parent. Never adds nodes hidden by a specific filter: callers only
 * pass `expandedParentIds` while the global filter is `all`.
 */
export function hiddenBranchesForParents(
  baseVisibleIds: ReadonlySet<string>,
  byId: ReadonlyMap<string, FishboneNode>,
  expandedParentIds: ReadonlySet<string>,
  level: string,
  factsOnly: boolean,
): Set<string> {
  const extra = new Set<string>()
  const fn = (fishboneViewModule as unknown as Record<string, unknown>).foldedBranchCounts
  if (typeof fn !== 'function' || expandedParentIds.size === 0) return extra
  const current = new Set(baseVisibleIds)
  for (let pass = 0; pass < 4; pass += 1) {
    let added = false
    for (const parentId of expandedParentIds) {
      if (!current.has(parentId)) continue
      const parent = byId.get(parentId)
      if (!parent) continue
      const counts = (fn as (n: FishboneNode, b: ReadonlyMap<string, FishboneNode>, v: ReadonlySet<string>, l: string, f: boolean) => { hiddenIds?: string[] })(
        parent, byId, current, level, factsOnly,
      )
      if (!counts || !Array.isArray(counts.hiddenIds)) continue
      for (const id of counts.hiddenIds) {
        if (!current.has(id) && !extra.has(id)) { extra.add(id); current.add(id); added = true }
      }
    }
    if (!added) break
  }
  return extra
}

// ---------------------------------------------------------------------------
// 3. Evidence helpers (error-first ordering)
// ---------------------------------------------------------------------------

export type EvidenceSectionKey = 'errors' | 'ai' | 'tools' | 'history' | 'reasoning'

/**
 * Section order for the evidence drawer. Errors (if any) always come first,
 * followed by the AI interpretation, the full tool list (failed tools first,
 * expanded), role revision history, and finally the raw reasoning text.
 */
export function evidenceSectionOrder(hasErrors: boolean): EvidenceSectionKey[] {
  return hasErrors ? ['errors', 'ai', 'tools', 'history', 'reasoning'] : ['ai', 'tools', 'history', 'reasoning']
}

type ToolWithLooseError = EvidenceTool & { error?: unknown }

export function isErrorTool(tool: EvidenceTool): boolean {
  const loose = tool as ToolWithLooseError
  if (tool.isError === true || tool.errorCode) return true
  if (loose.error !== undefined && loose.error !== null && loose.error !== false && loose.error !== '') return true
  if (typeof tool.errorMessage === 'string' && tool.errorMessage.trim().length > 0) return true
  return false
}

export function firstLine(text: string | undefined | null): string {
  if (typeof text !== 'string') return ''
  for (const raw of text.split(/\r?\n/)) {
    const s = raw.trim()
    if (s) return s
  }
  return ''
}

export interface EvidenceErrorItem {
  toolCallId: string
  toolName: string
  actionLabelZh: string
  errorCode?: string
  message: string
  target?: string
  argumentsBrief?: string
  resultBrief?: string
}

function looseErrorText(err: unknown): string {
  if (typeof err === 'string') return firstLine(err)
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>
    for (const key of ['message', 'reason', 'errorMessage', 'code']) {
      if (typeof rec[key] === 'string' && rec[key]) return firstLine(rec[key] as string)
    }
  }
  return ''
}

/** One summary row per failed tool, in original order. */
export function evidenceErrorItems(tools: readonly EvidenceTool[]): EvidenceErrorItem[] {
  const out: EvidenceErrorItem[] = []
  for (const tool of tools) {
    if (!isErrorTool(tool)) continue
    const loose = tool as ToolWithLooseError
    const message = firstLine(tool.errorMessage)
      || looseErrorText(loose.error)
      || firstLine(tool.resultBrief)
      || '工具返回错误'
    const target = (tool.targetSummary || tool.targetPath || firstLine(tool.argumentsBrief) || '').trim()
    out.push({
      toolCallId: tool.toolCallId,
      toolName: tool.toolName,
      actionLabelZh: tool.actionLabelZh,
      ...(tool.errorCode ? { errorCode: tool.errorCode } : {}),
      message,
      ...(target ? { target } : {}),
      ...(tool.argumentsBrief ? { argumentsBrief: tool.argumentsBrief } : {}),
      ...(tool.resultBrief ? { resultBrief: firstLine(tool.resultBrief) } : {}),
    })
  }
  return out
}

/** Stable partition: failing tools first (so their args/results are visible first), then the rest. */
export function orderEvidenceTools(tools: readonly EvidenceTool[]): EvidenceTool[] {
  const failed: EvidenceTool[] = []
  const ok: EvidenceTool[] = []
  for (const tool of tools) (isErrorTool(tool) ? failed : ok).push(tool)
  return [...failed, ...ok]
}

/** Replace `{name}` placeholders in a locale template. */
export function fillTemplate(template: string, vars: Record<string, string | number>): string {
  return String(template).replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? String(vars[key]) : whole))
}

// ---------------------------------------------------------------------------
// 4. Fishbone node detail + copy helpers
// ---------------------------------------------------------------------------

type Translate = (key: string) => string

/**
 * "中转节点 2" → "第 2 轮小结" (localized). Other titles (e.g. "新话题起点")
 * pass through unchanged.
 */
export function normalizeFishboneTitle(title: string, t: Translate): string {
  if (typeof title !== 'string') return ''
  const m = /^中转节点\s*(\d+)([\s\S]*)$/.exec(title)
  if (!m) return title
  return `${fillTemplate(t('waypoint.summary'), { n: m[1] })}${m[2] ?? ''}`
}

export interface FishboneDetailModel {
  title: string
  subtitle?: string
  /** Full AI outline (never populated in facts-only / non-AI mode). */
  points: string[]
  /** Deterministic tool records; always available in the selected detail. */
  tools: FishboneToolDigest[]
  /** Short deterministic facts (status, changed files, digest...). */
  facts: string[]
  meta: string[]
  /** AI classification reason; never populated in facts-only mode. */
  reason?: string
  coveredSeq?: number
  /** Per-step rows of a grouped node (all members, ordered). */
  members: FishboneDetailMemberModel[]
}

export interface FishboneDetailMemberModel {
  unitId: string
  title: string
  factTitle: string
  status: string
  statusLabel: string
  errorCount: number
  failedEditCount: number
  hadUserWait: boolean
  waitingUser: boolean
  coveredSeq?: number
}

// An empty result from the core is a decision, not a missing field. In
// particular, never fall back to raw cached points, titles or role reasons.
export function buildFishboneDetail(node: FishboneNode, level: string, factsOnly: boolean): FishboneDetailModel {
  const density = level === 'extreme' || level === 'high' || level === 'medium' ? level : 'low'
  const detail = fishboneViewModule.fishboneNodeDetail(node, density, factsOnly)
  const title = safeNarrative(detail.title) || safeNarrative(node.factTitle) || '事实记录'
  const subtitle = safeNarrative(detail.subtitle)
  const reason = factsOnly ? '' : safeNarrative(detail.reason)
  const facts = detail.facts.filter(f => !/解读已覆盖到第.*条记录|覆盖至事件/.test(f))
  const coverage = detail.coverage
  return {
    title,
    ...(subtitle ? { subtitle } : {}),
    points: factsOnly ? [] : safeNarrativeList(detail.bullets),
    tools: [...detail.tools].sort((a, b) => Number(!!b.isError) - Number(!!a.isError)),
    facts,
    meta: detail.meta,
    ...(reason ? { reason } : {}),
    ...(typeof coverage === 'number' && Number.isFinite(coverage) ? {coveredSeq: coverage} : {}),
    members: detail.members ?? [],
  }
}
