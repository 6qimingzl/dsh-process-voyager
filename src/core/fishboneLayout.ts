/**
 * Deterministic panorama layout for the fishbone overlay. Pure TypeScript
 * (no React / DOM) so node:test can import it directly.
 *
 * Geometry contract:
 * - Every `box` is `{ x, y, w, h }` where `x`/`y` are the CENTER of the node.
 * - The trunk is a horizontal spine at `trunkY`; every trunk node is either
 *   centered on it (start/unit/goal) or anchored on it (waypoint diamond,
 *   topic_reset double ring) with its label card hanging below.
 * - Above branches grow UPWARD from the trunk (lane 0 closest to the spine,
 *   lane 1 above it, ...); below branches grow DOWNWARD. `trunkY`, canvas
 *   width and canvas height are all derived from the actual boxes, so an
 *   arbitrary number of branches never clips or invades the trunk.
 * - Trunk spacing is elastic: a parent with many branches reserves extra
 *   column half-width. Same-parent branches sit at the same x (plus a small
 *   deterministic stagger) and in distinct vertical lanes, so same-parent
 *   branches never overlap; neighboring parents are spaced by at least
 *   FISHBONE_TRUNK_MIN_GAP, so branches of different parents never overlap.
 * - A real AABB collision pass is still run as a safety net (branches are
 *   pushed away from the trunk; later trunk boxes are shifted right), then the
 *   whole scene is shifted so every box stays inside the padded canvas.
 * - `topic_reset` reserves FISHBONE_TOPIC_BREAK_EXTRA on both sides and draws
 *   only short dashed break stubs (never a continuous trunk line into the
 *   double ring). `breaks` carries the marker positions for 「话题断点」.
 */
import type { SummaryLevel } from './types.ts'
import type { FishboneNode, FishboneNodeKind, FishboneNodeRole } from './fishbone.ts'
import { fishboneNodePresentation } from './fishboneView.ts'

export const FISHBONE_START_W = 76
export const FISHBONE_START_H = 40
export const FISHBONE_NODE_W = 188
export const FISHBONE_NODE_MIN_H = 58
export const FISHBONE_BRANCH_W = 184
export const FISHBONE_BRANCH_MIN_H = 54
export const FISHBONE_ANCHOR_W = 196
/** Rotated diamond side length (24px); its bounding half-diagonal is ~17px. */
export const FISHBONE_DIAMOND_SIZE = 24
export const FISHBONE_DIAMOND_R = 17
/** Double-ring diameter for topic_reset. */
export const FISHBONE_RING_SIZE = 32
export const FISHBONE_RING_R = 16
/** Gap between an anchor badge (diamond/ring) and its label card. */
export const FISHBONE_ANCHOR_GAP = 6
export const FISHBONE_TRUNK_MIN_GAP = 64
export const FISHBONE_BRANCH_STAGGER = 14
export const FISHBONE_V_GAP = 34
export const FISHBONE_LANE_GAP = 14
export const FISHBONE_CANVAS_PAD = 48
export const FISHBONE_TOPIC_BREAK_EXTRA = 56
export const FISHBONE_TOPIC_STUB = 26
export const FISHBONE_TOPIC_STUB_INSET = 18
export const FISHBONE_FILTER_GAP = 24
export const FISHBONE_COLLISION_PAD = 4
export const FISHBONE_MIN_WIDTH = 860
export const FISHBONE_MIN_HEIGHT = 420

export type FishboneBranchSide = 'above' | 'below'

export interface FishboneLayoutBox {
  /** Center x. */
  x: number
  /** Center y. */
  y: number
  w: number
  h: number
  role: FishboneNodeRole
  kind: FishboneNodeKind
  side: 'trunk' | FishboneBranchSide
}

export interface FishboneLayoutWire {
  id: string
  from: string
  to: string
  d: string
  /** Space-separated semantic classes; always includes is-trunk or is-branch. */
  cls: string
  kind: 'trunk' | 'branch' | 'break'
}

export interface FishboneLayoutBreak {
  id: string
  kind: 'topic_reset' | 'filtered'
  x: number
  y: number
  from?: string
  to?: string
}

export interface FishboneLayout {
  boxes: Map<string, FishboneLayoutBox>
  wires: FishboneLayoutWire[]
  breaks: FishboneLayoutBreak[]
  width: number
  height: number
  /** Y of the horizontal spine after the dynamic top-offset. */
  trunkY: number
  trunkTop: number
  trunkBottom: number
  branchSides: Map<string, FishboneBranchSide>
  aboveLanes: number
  belowLanes: number
}

/** One line budget shared by layout and actual text. Details always retain
 * the full statement. A technical record has a smaller visual footprint. */
export function storyLineBudget(level:SummaryLevel,reading=true){
  const count={extreme:1,high:2,medium:4,low:7}[level]
  return reading?count:Math.min(count,2)
}
export const STORY_DETAIL_WIDTH=304
export const STORY_STEP_FONT=15
// Measure on layout, not on wheel events. Reserve numbering and card padding.
export function storySubstepHeight(steps:readonly string[],widthOf?:(text:string)=>number){
 if(!steps.length)return 0
 const width=STORY_DETAIL_WIDTH-32-2*STORY_STEP_FONT
 let rows=0
 for(const text of steps){
   let used=0
   rows++
   for(const glyph of text){
     const w=widthOf?.(glyph)??STORY_STEP_FONT
     if(used+w>width){rows++;used=0}
     used+=w
   }
 }
 return 14+rows*STORY_STEP_FONT*1.4+(steps.length-1)*4
}
export interface FishboneLayoutOptions {
  contributionIds?:ReadonlySet<string>
  storyCards?:ReadonlyMap<string,{reading:boolean;status:boolean;substeps?:readonly string[];substepHeight?:number}>
  /** Presentation density used to estimate card heights (default 'high'). */
  /** Pre-reserve screen-space text at the manual floor before the AABB pass. No re-layout during a wheel gesture. */
  readableFloor?: number
  level?: SummaryLevel
  factsOnly?: boolean
  /**
   * Error-filter canvas: measure cards from the dedicated 报错排查
   * presentation (title + reason + meta) so boxes reserve room even at
   * extreme/high. Default false keeps every legacy layout unchanged.
   */
  errorFilter?: boolean
  /**
   * Which side a branch grows on. Default alternates per parent
   * (slot 0 above, slot 1 below, ...). Tests / callers can force a side,
   * e.g. `() => 'above'` to stack four branches above one trunk anchor.
   */
  branchSide?: (node: FishboneNode, slot: number, parent: FishboneNode) => FishboneBranchSide
}

interface NodeSize {
  w: number
  h: number
  /** Only for anchor nodes (waypoint/topic_reset): badge radius around trunkY. */
  anchorRadius?: number
}

const NUM = (n: number): number => Math.round(n * 100) / 100

/** Strict AABB overlap test (touching edges are allowed, interiors are not). */
export function boxesOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  pad = 0,
): boolean {
  return a.x - a.w / 2 - pad < b.x + b.w / 2 && a.x + a.w / 2 + pad > b.x - b.w / 2
    && a.y - a.h / 2 - pad < b.y + b.h / 2 && a.y + a.h / 2 + pad > b.y - b.h / 2
}

function textLines(text: string, charsPerLine: number): number {
  const cpl = Math.max(4, charsPerLine)
  let lines = 0
  for (const part of text.split('\n')) lines += Math.max(1, Math.ceil(part.length / cpl))
  return lines
}

function factsRows(facts: string[], innerWidth: number): number {
  if (facts.length === 0) return 0
  let rows = 1
  let used = 0
  for (const fact of facts) {
    const wpx = fact.length * 7.6 + 14
    if (used > 0 && used + wpx > innerWidth) { rows += 1; used = wpx } else used += wpx + 4
  }
  return rows
}

/**
 * Conservative card-height estimate derived from the exact presentation that
 * will be rendered, so boxes match their content and never clip bullets/tools.
 */
function estimateCardHeight(pres: ReturnType<typeof fishboneNodePresentation>, width: number, compact: boolean, node: FishboneNode): number {
  const inner = Math.max(80, width - 22)
  const titleCpl = Math.max(6, Math.floor(inner / (compact ? 11.9 : 12.4)))
  // Deliberately generous: cards should never clip the presentation they were
  // measured for, and a few px of slack is invisible but avoids overlap.
  let h = 24 // top + bottom padding + slack
  // Canvas contract: titles clamp to at most two lines (UI/CSS line clamp).
  const titleLines = Math.min(2, textLines(pres.title || '…', titleCpl))
  h += titleLines * 19
  if (pres.subtitle) {
    const cpl = Math.max(7, Math.floor(inner / 11.2))
    h += 6 + textLines(pres.subtitle, cpl) * 16
  }
  if (pres.subSteps?.length) {
    const cpl = Math.max(6, Math.floor(inner / 11.2))
    for (const step of pres.subSteps) h += textLines(`· ${step}`, cpl) * 16
    h += 4
  }
  if (pres.bullets?.length) {
    h += 8
    const cpl = Math.max(6, Math.floor((inner - 12) / 10.9))
    for (const bullet of pres.bullets) h += textLines(`• ${bullet}`, cpl) * 16 + 3
  }
  if (pres.facts?.length) {
    h += 8 + factsRows(pres.facts, inner) * 22
  }
  if (pres.tools?.length) {
    h += 8
    const cpl = Math.max(6, Math.floor(inner / 10.9))
    for (const tool of pres.tools) {
      const text = [tool.label, tool.detail, tool.result].filter(Boolean).join(' · ')
      h += textLines(text, cpl) * 16 + 4
    }
  }
  if (pres.reason) {
    const cpl = Math.max(6, Math.floor(inner / 11.2))
    h += 6 + textLines(`归类依据：${pres.reason}`, cpl) * 16
  }
  if (pres.meta?.length) {
    const cpl = Math.max(6, Math.floor(inner / 11.2))
    h += 5 + textLines(pres.meta.join(' · '), cpl) * 16
  }
  // Badge row(s): 报错 N / 修改失败 N / 改×N / 含 N 小步 / 曾请求确认 / 等待确认 …
  // Wrapped at the card's inner width and counted as real rows so a full badge
  // line never clips at the card bottom.
  const badges = node.badges ?? []
  if (badges.length > 0) {
    let rows = 1
    let used = 0
    for (const badge of badges) {
      const wpx = badge.length * 10.2 + 16
      if (used > 0 && used + wpx > inner) { rows += 1; used = wpx } else used += wpx + 5
    }
    h += 6 + rows * 18
  }
  // Extra conservative slack for real font metrics and wrapping differences.
  return Math.ceil(h * 1.05 + 10)
}

function nodeSize(node: FishboneNode, level: SummaryLevel, factsOnly: boolean, branch: boolean, errorFilter = false): NodeSize {
  if (node.kind === 'start') return { w: FISHBONE_START_W, h: FISHBONE_START_H }
  const pres = fishboneNodePresentation(node, level, factsOnly, errorFilter ? { errorFilter: true } : undefined)
  if (node.kind === 'waypoint' || node.kind === 'topic_reset') {
    const radius = node.kind === 'waypoint' ? FISHBONE_DIAMOND_R : FISHBONE_RING_R
    const cardH = Math.max(36, estimateCardHeight(pres, FISHBONE_ANCHOR_W - 8, true, node))
    return { w: FISHBONE_ANCHOR_W, h: 2 * radius + FISHBONE_ANCHOR_GAP + cardH, anchorRadius: radius }
  }
  const w = branch ? FISHBONE_BRANCH_W : FISHBONE_NODE_W
  const minH = branch ? FISHBONE_BRANCH_MIN_H : FISHBONE_NODE_MIN_H
  let h = Math.max(minH, estimateCardHeight(pres, w, branch, node))
  // The error-filter UI renders title + reason (+ 另有 N 项) + recovery/meta at
  // every density; reserve at least the medium error card height on extreme/high.
  if (errorFilter && node.kind === 'unit' && (node.errorReviewCounts?.errorCount ?? 0) > 0) {
    const reserve = fishboneNodePresentation(node, 'medium', factsOnly, { errorFilter: true })
    h = Math.max(h, estimateCardHeight(reserve, w, branch, node))
  }
  return { w, h }
}

function topExtent(node: FishboneNode, size: NodeSize): number {
  if (node.kind === 'waypoint' || node.kind === 'topic_reset') return size.anchorRadius ?? 0
  return size.h / 2
}

function bottomExtent(node: FishboneNode, size: NodeSize): number {
  if (node.kind === 'waypoint' || node.kind === 'topic_reset') return size.h - (size.anchorRadius ?? 0)
  return size.h / 2
}

function roleClassOf(role: string): string { return `role-${role}` }

/**
 * Build the deterministic panorama geometry.
 *
 * @param nodes   Full fishbone node list (including hidden nodes; used for
 *                ordering / adjacency and to resolve fallback parents).
 * @param visible Nodes visible under the current filter (a subset of `nodes`).
 */
export function buildFishboneLayout(
  nodes: FishboneNode[],
  visibleInput: FishboneNode[],
  options: FishboneLayoutOptions = {},
): FishboneLayout {
  const level: SummaryLevel = options.level ?? 'high'
  const factsOnly = options.factsOnly ?? false
  const errorFilter = options.errorFilter === true
  const pad = FISHBONE_CANVAS_PAD
  const boxes = new Map<string, FishboneLayoutBox>()
  const wires: FishboneLayoutWire[] = []
  const breaks: FishboneLayoutBreak[] = []
  const branchSides = new Map<string, FishboneBranchSide>()

  const seen = new Set<string>()
  const visible: FishboneNode[] = []
  for (const n of visibleInput) {
    if (!n || seen.has(n.id)) continue
    seen.add(n.id)
    visible.push(n)
  }
  visible.sort((a, b) => a.order - b.order)
  const byId = new Map<string, FishboneNode>()
  for (const n of nodes) if (n && !byId.has(n.id)) byId.set(n.id, n)
  for (const n of visible) if (!byId.has(n.id)) byId.set(n.id, n)

  const trunk = visible.filter((n) => !n.isBranch).sort((a, b) => a.order - b.order)
  const branches = visible.filter((n) => n.isBranch).sort((a, b) => a.order - b.order)
  const fullTrunk = nodes.filter((n) => !n.isBranch).sort((a, b) => a.order - b.order)
  const fullIndex = new Map<string, number>()
  fullTrunk.forEach((n, i) => fullIndex.set(n.id, i))

  const sizes = new Map<string, NodeSize>()
  for (const n of trunk) sizes.set(n.id, nodeSize(n, level, factsOnly, false, errorFilter))
  for (const n of branches) sizes.set(n.id, options.contributionIds?.has(n.id)?{w:242,h:94}:nodeSize(n, level, factsOnly, true, errorFilter))

  // ---------------------------------------------------------------------
  if(options.storyCards&&!errorFilter)for(const n of visible){
    const card=options.storyCards.get(n.id)
    if(n.kind!=='unit'||!card)continue
    const size=sizes.get(n.id)!
    // Head, padding, integral lines and optional status. Do not estimate
    // Story geometry from the legacy tool/receipt/summary card.
    const compact=level==='high'||level==='extreme'
    size.w=compact?210:244
    size.h=(compact?30:48)+storyLineBudget(level,card.reading)*(compact?26:19)+(card.status?20:0)
    if(card.substeps?.length){
      size.w=Math.max(size.w,STORY_DETAIL_WIDTH)
      size.h+=card.substepHeight??storySubstepHeight(card.substeps)
    }
  }
  // Screen-space minimum: at the manual floor the compact label has one 12px title and one 11px state, with spacing.
  // Reserve BEFORE collision resolution. Keeping the envelope constant during wheel avoids anchor jumps.
  if (options.readableFloor !== undefined && Number.isFinite(options.readableFloor)) {
    const floor = Math.min(1, Math.max(.6, options.readableFloor))
    for (const node of visible) {
      const s = sizes.get(node.id)!
      if (node.kind === 'start') { s.h = Math.max(s.h, Math.ceil(22/floor)); continue }
      const anchorH = s.anchorRadius ? 2 * s.anchorRadius + FISHBONE_ANCHOR_GAP : 0
      const screenHeight = anchorH + Math.ceil(49 / floor)
      // Full-density labels at 84–100% retain the older geometry plus one full status line.
      s.h = Math.max(screenHeight, options.storyCards?.has(node.id)&&!errorFilter?s.h:s.h + 24)
    }
  }
  // Orphan fallback: no visible trunk (only possible with a hand-built
  // subset). Lay branches out in a deterministic, non-overlapping grid.
  // ---------------------------------------------------------------------
  if (trunk.length === 0) {
    if (branches.length > 0) {
      const gapX = 28
      const gapY = 28
      const maxH = Math.max(...branches.map((b) => sizes.get(b.id)!.h))
      const columnWidth = Math.max(...branches.map(b=>sizes.get(b.id)!.w))
      const cols = Math.max(1, Math.floor((FISHBONE_MIN_WIDTH - 2 * pad + gapX) / (columnWidth + gapX)))
      branches.forEach((b, i) => {
        const s = sizes.get(b.id)!
        const col = i % cols
        const row = Math.floor(i / cols)
        boxes.set(b.id, {
          x: pad + columnWidth / 2 + col * (columnWidth + gapX),
          y: pad + row * (maxH + gapY) + s.h / 2,
          w: s.w,
          h: s.h,
          role: b.role,
          kind: b.kind,
          side: 'below',
        })
      })
    }
    return finishLayout({ boxes, wires, breaks, trunkY: pad, trunkTop: pad, trunkBottom: pad, branchSides, aboveLanes: 0, belowLanes: 0 })
  }

  // ---------------------------------------------------------------------
  // 1. Resolve branch parents (visible trunk; fall back to nearest earlier
  //    visible trunk so hiding a parent via a filter never breaks layout).
  // ---------------------------------------------------------------------
  const childrenByParent = new Map<string, FishboneNode[]>()
  const parentOf = new Map<string, string>()
  for (const b of branches) {
    let parent: FishboneNode | undefined
    if (b.attachTo) parent = trunk.find((t) => t.id === b.attachTo)
    if (!parent) {
      for (const t of trunk) if (t.order < b.order) { if (!parent || t.order > parent.order) parent = t }
    }
    if (!parent) parent = trunk[0]
    parentOf.set(b.id, parent.id)
    const list = childrenByParent.get(parent.id) ?? []
    list.push(b)
    childrenByParent.set(parent.id, list)
  }

  // 2. Assign branch sides + lanes.
  const defaultSide = (_node: FishboneNode, slot: number): FishboneBranchSide => (slot % 2 === 0 ? 'above' : 'below')
  const sideFn = options.branchSide ?? defaultSide
  const plan = new Map<string, { side: FishboneBranchSide; lane: number; slot: number }>()
  let aboveLanes = 0
  let belowLanes = 0
  for (const parent of trunk) {
    const kids = childrenByParent.get(parent.id) ?? []
    let above = 0
    let below = 0
    kids.forEach((child, slot) => {
      const side = sideFn(child, slot, parent) === 'below' ? 'below' : 'above'
      const lane = side === 'above' ? above++ : below++
      plan.set(child.id, { side, lane, slot })
      branchSides.set(child.id, side)
    })
    aboveLanes = Math.max(aboveLanes, above)
    belowLanes = Math.max(belowLanes, below)
  }
  const aboveBranches = branches.filter((b) => plan.get(b.id)?.side === 'above')
  const belowBranches = branches.filter((b) => plan.get(b.id)?.side === 'below')
  const maxAboveH = aboveBranches.length ? Math.max(...aboveBranches.map((b) => sizes.get(b.id)!.h)) : 0
  const maxBelowH = belowBranches.length ? Math.max(...belowBranches.map((b) => sizes.get(b.id)!.h)) : 0

  // 3. Dynamic vertical geometry from the spine's real top/bottom extents.
  const maxTopExtent = Math.max(...trunk.map((n) => topExtent(n, sizes.get(n.id)!)))
  const maxBottomExtent = Math.max(...trunk.map((n) => bottomExtent(n, sizes.get(n.id)!)))
  const aboveZone = aboveLanes > 0 ? FISHBONE_V_GAP + aboveLanes * maxAboveH + (aboveLanes - 1) * FISHBONE_LANE_GAP : 0
  const belowZone = belowLanes > 0 ? FISHBONE_V_GAP + belowLanes * maxBelowH + (belowLanes - 1) * FISHBONE_LANE_GAP : 0
  let trunkTop = pad + aboveZone
  let trunkY = trunkTop + maxTopExtent
  let trunkBottom = trunkY + maxBottomExtent
  let height = trunkBottom + belowZone + pad

  // 4. Elastic horizontal columns. Multi-branch parents reserve more room.
  const colHalf = (node: FishboneNode): number => {
    const kids = childrenByParent.get(node.id)?.length ?? 0
    let half = sizes.get(node.id)!.w / 2
    if (kids > 0) {
      // 1–2 branches fit the base branch column; every extra branch widens it
      // a little so multi-branch anchors visually own their space.
      const elastic = Math.min(48, Math.max(0, (kids - 2) * 6))
      const branchWidth=Math.max(...childrenByParent.get(node.id)!.map(child=>sizes.get(child.id)!.w))
      half = Math.max(half, branchWidth / 2 + FISHBONE_BRANCH_STAGGER) + elastic
    }
    return half
  }
  const centers = new Map<string, number>()
  for (let i = 0; i < trunk.length; i += 1) {
    const node = trunk[i]
    if (i === 0) { centers.set(node.id, pad + colHalf(node)); continue }
    const prev = trunk[i - 1]
    const prevCenter = centers.get(prev.id)!
    const sameRun = (fullIndex.get(node.id) ?? -1) === (fullIndex.get(prev.id) ?? -2) + 1
    let extra = 0
    if (prev.role === 'topic_reset') extra += FISHBONE_TOPIC_BREAK_EXTRA
    if (node.role === 'topic_reset') extra += FISHBONE_TOPIC_BREAK_EXTRA
    if (!sameRun) extra += FISHBONE_FILTER_GAP
    centers.set(node.id, prevCenter + colHalf(prev) + FISHBONE_TRUNK_MIN_GAP + extra + colHalf(node))
  }

  // 5. Trunk boxes (centered on trunkY; anchors sit on trunkY with card below).
  for (const node of trunk) {
    const s = sizes.get(node.id)!
    const cx = centers.get(node.id)!
    const top = node.kind === 'waypoint' || node.kind === 'topic_reset'
      ? trunkY - (s.anchorRadius ?? 0)
      : trunkY - s.h / 2
    boxes.set(node.id, { x: cx, y: top + s.h / 2, w: s.w, h: s.h, role: node.role, kind: node.kind, side: 'trunk' })
  }
  // Safety: if custom content ever makes two trunk boxes overlap, shift the
  // later one right (and its column) before placing branches.
  for (let i = 1; i < trunk.length; i += 1) {
    const cur = boxes.get(trunk[i].id)!
    for (let j = 0; j < i; j += 1) {
      const other = boxes.get(trunk[j].id)!
      if (!boxesOverlap(cur, other, FISHBONE_COLLISION_PAD)) continue
      const shift = other.x + other.w / 2 + FISHBONE_COLLISION_PAD - (cur.x - cur.w / 2)
      if (shift > 0) { cur.x += shift; centers.set(trunk[i].id, cur.x) }
    }
  }

  // 6. Branch boxes, lanes first, then real AABB collision resolution.
  const placed: FishboneLayoutBox[] = Array.from(boxes.values())
  for (const b of branches) {
    const p = plan.get(b.id)
    const s = sizes.get(b.id)!
    const parentId = parentOf.get(b.id)
    const parentBox = parentId ? boxes.get(parentId) : undefined
    if (!p || !parentBox) continue
    const stagger = ((p.slot % 2 === 0) ? -1 : 1) * FISHBONE_BRANCH_STAGGER
    const bx = parentBox.x + stagger
    let by: number
    if (p.side === 'above') {
      const laneBottom = trunkTop - FISHBONE_V_GAP - p.lane * (maxAboveH + FISHBONE_LANE_GAP)
      by = laneBottom - s.h / 2
    } else {
      const laneTop = trunkBottom + FISHBONE_V_GAP + p.lane * (maxBelowH + FISHBONE_LANE_GAP)
      by = laneTop + s.h / 2
    }
    const box: FishboneLayoutBox = { x: bx, y: by, w: s.w, h: s.h, role: b.role, kind: b.kind, side: p.side }
    let guard = 0
    while (guard < 128) {
      guard += 1
      let hit: FishboneLayoutBox | undefined
      for (const other of placed) {
        if (boxesOverlap(box, other, FISHBONE_COLLISION_PAD)) { hit = other; break }
      }
      if (!hit) break
      if (p.side === 'above') box.y = Math.min(box.y, hit.y - hit.h / 2 - FISHBONE_COLLISION_PAD - box.h / 2)
      else box.y = Math.max(box.y, hit.y + hit.h / 2 + FISHBONE_COLLISION_PAD + box.h / 2)
    }
    boxes.set(b.id, box)
    placed.push(box)
  }

  // 7. Normalize the scene inside the padded canvas (collision pushes upward
  //    may have lifted the topmost branch above the top pad).
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const box of boxes.values()) {
    minX = Math.min(minX, box.x - box.w / 2)
    maxX = Math.max(maxX, box.x + box.w / 2)
    minY = Math.min(minY, box.y - box.h / 2)
    maxY = Math.max(maxY, box.y + box.h / 2)
  }
  if (boxes.size > 0) {
    const shiftX = minX < pad ? pad - minX : 0
    const shiftY = minY < pad ? pad - minY : 0
    if (shiftX !== 0 || shiftY !== 0) {
      for (const box of boxes.values()) { box.x += shiftX; box.y += shiftY }
      trunkY += shiftY
      trunkTop += shiftY
      trunkBottom += shiftY
    }
    maxX = Math.max(...Array.from(boxes.values()).map((b) => b.x + b.w / 2))
    maxY = Math.max(...Array.from(boxes.values()).map((b) => b.y + b.h / 2))
  } else {
    maxX = pad; maxY = pad
  }
  const width = Math.max(FISHBONE_MIN_WIDTH, Math.ceil(maxX + pad))
  height = Math.max(FISHBONE_MIN_HEIGHT, Math.ceil(maxY + pad))

  // ---------------------------------------------------------------------
  // 8. Wires (trunk first, then branches; final boxes only).
  // ---------------------------------------------------------------------
  const outPortX = (node: FishboneNode, box: FishboneLayoutBox): number => {
    if (node.kind === 'waypoint') return box.x + FISHBONE_DIAMOND_R
    if (node.kind === 'topic_reset') return box.x + FISHBONE_RING_R
    return box.x + box.w / 2
  }
  const inPortX = (node: FishboneNode, box: FishboneLayoutBox): number => {
    if (node.kind === 'waypoint') return box.x - FISHBONE_DIAMOND_R
    if (node.kind === 'topic_reset') return box.x - FISHBONE_RING_R
    return box.x - box.w / 2
  }
  const topicBreakMarked = new Set<string>()
  for (let i = 1; i < trunk.length; i += 1) {
    const prev = trunk[i - 1]
    const next = trunk[i]
    const a = boxes.get(prev.id)!
    const b = boxes.get(next.id)!
    const adjacent = (fullIndex.get(next.id) ?? -1) === (fullIndex.get(prev.id) ?? -2) + 1
    const prevReset = prev.role === 'topic_reset'
    const nextReset = next.role === 'topic_reset'
    const out = outPortX(prev, a)
    const inn = inPortX(next, b)
    const baseId = `trunk:${prev.id}->${next.id}`
    if (prevReset || nextReset) {
      if (nextReset) {
        const ringLeft = b.x - FISHBONE_RING_R
        const stubEnd = Math.min(out + FISHBONE_TOPIC_STUB, ringLeft - FISHBONE_TOPIC_STUB_INSET)
        if (stubEnd > out + 2) {
          wires.push({
            id: baseId, from: prev.id, to: next.id,
            d: `M ${NUM(out)} ${NUM(trunkY)} L ${NUM(stubEnd)} ${NUM(trunkY)}`,
            cls: 'is-trunk is-break is-topic-break', kind: 'break',
          })
        }
        breaks.push({
          id: `break:${next.id}`, kind: 'topic_reset',
          x: NUM((Math.max(stubEnd, out) + ringLeft) / 2), y: NUM(trunkY - 26),
          from: prev.id, to: next.id,
        })
        topicBreakMarked.add(next.id)
      }
      if (prevReset && !nextReset) {
        const ringRight = a.x + FISHBONE_RING_R
        const leadStart = Math.max(ringRight + FISHBONE_TOPIC_STUB_INSET, inn - FISHBONE_TOPIC_STUB)
        if (inn > leadStart + 2) {
          wires.push({
            id: baseId, from: prev.id, to: next.id,
            d: `M ${NUM(leadStart)} ${NUM(trunkY)} L ${NUM(inn)} ${NUM(trunkY)}`,
            cls: 'is-trunk is-break is-topic-break', kind: 'break',
          })
        }
      }
      continue
    }
    if (!adjacent) {
      wires.push({
        id: baseId, from: prev.id, to: next.id,
        d: `M ${NUM(out)} ${NUM(trunkY)} L ${NUM(inn)} ${NUM(trunkY)}`,
        cls: 'is-trunk is-break', kind: 'break',
      })
      breaks.push({ id: `break:gap:${prev.id}->${next.id}`, kind: 'filtered', x: NUM((out + inn) / 2), y: NUM(trunkY), from: prev.id, to: next.id })
      continue
    }
    wires.push({
      id: baseId, from: prev.id, to: next.id,
      d: `M ${NUM(out)} ${NUM(trunkY)} L ${NUM(inn)} ${NUM(trunkY)}`,
      cls: 'is-trunk', kind: 'trunk',
    })
  }
  // A topic_reset at the very start of a run still gets a break marker.
  for (const node of trunk) {
    if (node.role !== 'topic_reset' || topicBreakMarked.has(node.id)) continue
    const b = boxes.get(node.id)!
    breaks.push({ id: `break:${node.id}`, kind: 'topic_reset', x: NUM(b.x - FISHBONE_RING_R - 28), y: NUM(trunkY - 26), to: node.id })
  }

  // Branch wires: start at the parent card/anchor edge (never through text)
  // and end at the branch's nearest edge with a clean S-curve (fishbone rib).
  for (const b of branches) {
    const box = boxes.get(b.id)
    const parentId = parentOf.get(b.id)
    const parentBox = parentId ? boxes.get(parentId) : undefined
    const p = plan.get(b.id)
    if (!box || !parentBox || !p || !parentId) continue
    const above = p.side === 'above'
    const x1 = parentBox.x
    const x2 = box.x
    const y1 = above ? parentBox.y - parentBox.h / 2 : parentBox.y + parentBox.h / 2
    const y2 = above ? box.y + box.h / 2 : box.y - box.h / 2
    const dir = above ? -1 : 1
    const dy = Math.abs(y2 - y1)
    const c = Math.max(18, dy * 0.56)
    const yc1 = y1 + dir * c
    const yc2 = y2 - dir * c
    wires.push({
      id: `branch:${parentId}->${b.id}`, from: parentId, to: b.id,
      d: `M ${NUM(x1)} ${NUM(y1)} C ${NUM(x1)} ${NUM(yc1)}, ${NUM(x2)} ${NUM(yc2)}, ${NUM(x2)} ${NUM(y2)}`,
      cls: `is-branch ${roleClassOf(b.role)}`, kind: 'branch',
    })
  }

  return {
    boxes, wires, breaks, width, height,
    trunkY: NUM(trunkY), trunkTop: NUM(trunkTop), trunkBottom: NUM(trunkBottom),
    branchSides, aboveLanes, belowLanes,
  }
}

/**
 * Shared tail: recompute width/height from the actual boxes. Used by the
 * orphan fallback path, which creates boxes before the main pipeline.
 */
function finishLayout(input: {
  boxes: Map<string, FishboneLayoutBox>
  wires: FishboneLayoutWire[]
  breaks: FishboneLayoutBreak[]
  trunkY: number
  trunkTop: number
  trunkBottom: number
  branchSides: Map<string, FishboneBranchSide>
  aboveLanes: number
  belowLanes: number
}): FishboneLayout {
  const { boxes, wires, breaks, trunkY, trunkTop, trunkBottom, branchSides, aboveLanes, belowLanes } = input
  const pad = FISHBONE_CANVAS_PAD
  let maxX = 0
  let maxY = 0
  for (const box of boxes.values()) {
    maxX = Math.max(maxX, box.x + box.w / 2)
    maxY = Math.max(maxY, box.y + box.h / 2)
  }
  return {
    boxes, wires, breaks,
    width: Math.max(FISHBONE_MIN_WIDTH, Math.ceil(maxX + pad)),
    height: Math.max(FISHBONE_MIN_HEIGHT, Math.ceil(maxY + pad)),
    trunkY, trunkTop, trunkBottom, branchSides, aboveLanes, belowLanes,
  }
}
