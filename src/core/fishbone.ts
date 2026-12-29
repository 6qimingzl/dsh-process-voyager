import {adjacentIncidents,incidentCaption} from './incidentBatch.ts'
import {isManagedStageGroup,admissibleStagePair,adjacentRoutineStage,routineStageCaption,stageGoalSeqs,type StageDisplayKind,type StageDisplayLink} from './presentationStages.ts'
import { fileOutcomeHeadline } from './fileOutcome.ts'
import type { IntentUnit, RunStatus, SessionJourney, ToolActivity, ToolIntentCategory, UnitBranchRole } from './types.ts'
import { basename } from './facts.ts'
import { outcomeFromEndReason } from './markdown.ts'
import { factResultLine, formatToolCategories, isFishboneNodeVisibleAtLevel, nodeHasStructuredError, commandReceiptDisplayState, commandReceiptStatus, commandReceiptStatusZh, nonShellReceiptDisplayState, incompleteNonShellReceiptLine, type ToolReceiptDisplayState, type CommandReceiptDisplayState } from './fishboneView.ts'
import { fallbackUnitNarrative } from './summarizer/narrative.ts'
import { factNarrativeForTurn } from './displayNarrative.ts'
import {
  errorReviewCountsOf, errorReviewForTurn, errorReviewHeading,
  type ErrorReviewItem, type ErrorReviewSummary,
} from './errorReview.ts'
import { publicTargetDisplay } from './privateTarget.ts'
import { unconfirmedEditReviewTargets } from './liveView.ts'

export type FishboneNodeRole = 'start' | UnitBranchRole | 'waypoint' | 'topic_reset' | 'goal'
export type FishboneNodeKind = 'start' | 'unit' | 'waypoint' | 'topic_reset' | 'goal'
export type FishboneFilter = 'all' | 'spine' | 'ruled_out' | 'branch' | 'error'

/** One tool call condensed for the "low" fishbone density / detail view. */
export interface FishboneToolDigest {
  /** Chinese action label from the deterministic fact layer. */
  label: string
  /** Short parameter / target brief (never raw secrets or long args). */
  detail?: string
  /** Short result / error brief. */
  result?: string
  /** Stable target identity (full path) used only for distinct-file counting. */
  targetKey?: string
  isError?: boolean
  category?: ToolIntentCategory
  /** Projection of this call's own hard receipt, not its intent count or step status. */
  commandReceiptState?: CommandReceiptDisplayState
  /** Independent non-shell per-call receipt; request count never proves return. */
  operationReceiptState?: ToolReceiptDisplayState
}

/** One step inside a grouped fishbone node (so every member can open its own evidence). */
export interface FishboneGroupMember {
  unitId: string
  /** AI short title (or fact title when the unit has no AI interpretation). */
  title: string
  factTitle: string
  /** Effective member status: active member follows the active run; historical waiting resolves to completed. */
  status: RunStatus
  isActive: boolean
  /** Current wait: only true for the active member while a confirmation is pending. */
  waitingUser: boolean
  /** Historical wait marker; never cleared by later completion. */
  hadUserWait: boolean
  errorCount: number
  failedEditCount: number
  /** Independent of the member's structural status. */
  commandReceiptState?: CommandReceiptDisplayState
  nonShellReceiptSummary?: string
  nonShellUnresolvedSummary?: string
  /** Fresh member receipt projection; absent on old compact group fixtures. */
  nonShellReceiptChecked?: boolean
  startedAt?: number
  endedAt?: number
  coveredSeq?: number
  /** Order of the enclosing fishbone node (all members share it). */
  nodeOrder: number
}

export interface FishboneNode {
  id: string
  kind: FishboneNodeKind
  role: FishboneNodeRole
  title: string
  subtitle?: string
  roleReason?: string
  turnIndex: number
  order: number
  /** Placement only. A chronological unit is not evidence of a main-route classification. */
  isBranch: boolean
  /** Model-suggested affinity or a layout-only chronological anchor; neither is a proven dependency. */
  attachmentOrigin?: 'ai-reference' | 'layout'
  attachTo?: string
  unitIds: string[]
  childrenIds: string[]
  status: RunStatus
  isGroup: boolean
  incidentBatch?:true
  displayStage?:StageDisplayKind
  stageCaption?:{zh:string;en:string}
  groupCount?: number
  badges: string[]
  coveredSeq?: number
  isAi: boolean

  // ---- Structured fact fields (rework P1-1 / P0-2). All optional so old
  // hand-built nodes stay valid; `buildFishbone` always populates them. ----
  /** Structured tool-error count of this unit/group (tools with isError / unit.errorCount). */
  errorCount?: number
  /** Failed structured-edit count (`editFailureCount` or `failedEditTargets.length`). */
  failedEditCount?: number
  /** Failed structured-edit targets (`failedEditTargets.length`, or the failure count when no list). */
  failedEditTargetCount?: number
  /** Structured-edit results explicitly unconfirmed (no evidence of disk change). */
  unconfirmedEditCount?: number
  /** Structured-edit targets involved (editTargets, or confirmed+failed+unconfirmed). */
  editTargetCount?: number
  /** Distinct confirmed changed files. */
  confirmedFileCount?: number
  /** Historical error marker: errorCount>0 || failedEditCount>0; never cleared by later success. */
  hasHistoricalError?: boolean
  /** Terminal goal only. Whole-turn review count, independent of the map filter. */
  unresolvedAtEnd?: number
  /** Historical "asked the user" marker (from unit.hasUserWait); never cleared by completion. */
  hadUserWait?: boolean
  /** Current wait: active node AND journey.pendingConfirmation exists. */
  waitingUser?: boolean
  /** True for the currently active unit/group (contains journey.activeUnitId) or the active goal. */
  isActive?: boolean
  /** Ordered unit ids merged into this node (always [unitId] for single units). */
  groupUnitIds?: string[]
  /** Per-step facts for grouped nodes (always populated for built unit nodes). */
  groupMembers?: FishboneGroupMember[]
  /** Short display label for failed/unconfirmed edits, e.g. "修改失败 · 涉及 4 个目标". */
  failedEditLabel?: string
  /** One-line deterministic result for canvas nodes, e.g. "读取成功 · 4 个文件" / "报错 1 · 已继续". */
  factResult?: string
  /** Sum of member retry counts. */
  retryCount?: number
  /**
   * R11.4.4: maximum number of confirmed structured edits to the same file
   * among this node's members (a whole-turn per-file count, the same metric
   * the old `改×N` badge meant). Diagnostic/statistics only now: the visible
   * badge is worded naturally and retries are counted separately.
   */
  repeatedMax?: number
  /**
   * R11.4.4: local deterministic fact narrative built from the node's member
   * units. Used only as a display fallback when cached AI prose is rejected
   * (leak / filler / stale); never written back as AI evidence.
   */
  factNarrative?: string
  /** Short (<=40 chars) form of `factNarrative` for the high density. */
  factNarrativeHigh?: string

  // ---- Layered content (plan 3.3). `title` / `subtitle` above stay as the
  // compact compatibility fields; these carry the exact per-density text. ----
  /** Deterministic fact title; always safe to show in facts-only mode. */
  factTitle?: string
  /** AI ultra-short title (<=16 chars); never populated in facts-only mode. */
  extremeTitle?: string
  /** AI one-line summary (<=40 chars) shown at "high". */
  highSummary?: string
  /** AI summary (<=100 chars) shown at "medium"/"low". */
  mediumSummary?: string
  /** AI bullet outline (3..6 items) shown only in the inspector/detail view. */
  lowPoints?: string[]
  /** Deterministic status + changed-files line, e.g. "已完成 · 改 2 个文件". */
  factSummary?: string
  /** Deterministic tool category digest, e.g. "读取 3 · 修改 2 · 测试 1". */
  factDigest?: string
  /** Tool category counts backing `factDigest`. */
  toolStats?: Partial<Record<ToolIntentCategory, number>>
  /** Full Chinese tool action briefs; inspector/detail only (never canvas body). */
  tools?: FishboneToolDigest[]
  /** Sum of finished unit durations (ms), when known. */
  durationMs?: number
  /** Distinct files touched by confirmed structured edits. */
  filesChanged?: string[]
  fileCount?: number
  /** §9 B: 报错排查 items of all member units (ledger order, level-independent).
   *  Always present on built unit/group nodes (`[]` when clean); group items
   *  keep their own `unitId`/`toolCallId`/`evidenceRef` for the failing member. */
  errorReview?: ErrorReviewItem[]
  /** Aggregated counts: actionCount = distinct failing member units; errorCount
   *  = sum failureCount; hits = 1 when this node is an error-hit card. */
  errorReviewCounts?: { actionCount: number; errorCount: number; operationFailureCount?:number; recovered: number; unresolved: number; hits: number }
  /** `报错排查：…`; undefined when the node has no failure items. */
  errorReviewHeading?: string
}

const BRANCH_ROLES = new Set<UnitBranchRole>(['support', 'ruled_out', 'detour', 'tangent'])
const OPEN_STATUSES = new Set<RunStatus>(['thinking', 'waiting_tool', 'waiting_background', 'retrying', 'waiting_user'])

export function isBranchRole(role: FishboneNodeRole): boolean {
  return role === 'support' || role === 'ruled_out' || role === 'detour' || role === 'tangent'
}

/** A narrative is not a path classification. Limit graph roles to full interpretations
 * covering this unit's current facts. Keep unverified prose available for its own
 * presentation/review, but never promote it through geometry or a prior run. */
export function currentFishboneRole(unit: IntentUnit, factsOnly: boolean): UnitBranchRole {
  const ai=unit.ai
  if(factsOnly || !ai || ai.coverageDeferred || ai.provenance?.narrativeMode === 'light' ||
     /^r(?:1148|1149|12)-light/i.test(ai.provenance?.promptVersion ?? ai.promptVersion ?? '') ||
     !Number.isSafeInteger(ai.coveredSeq) || ai.coveredSeq < unit.seqRange[1]) return 'unclassified'
  return ai.role === 'spine' || BRANCH_ROLES.has(ai.role) ? ai.role : 'unclassified'
}

/** Semantic presentation is independent of the rail used to lay the node out. */
export function fishbonePathKind(node: FishboneNode): 'landmark'|'chronology'|'main'|'branch' {
  if(node.kind !== 'unit') return 'landmark'
  if(!node.isAi) return 'chronology'
  if(node.role === 'spine') return 'main'
  return isBranchRole(node.role) ? 'branch' : 'chronology'
}

/** A unit node counts as a branch when flagged or when its role is a branch role. */
function isBranchNode(node: FishboneNode): boolean {
  return node.kind === 'unit' && (node.isBranch || isBranchRole(node.role))
}

function isTrunkUnitNode(node: FishboneNode): boolean {
  return node.kind === 'unit' && !isBranchNode(node)
}

function titleForUnit(unit: IntentUnit): string {
  return unit.ai?.extremeTitle || unit.ai?.highSummary || unit.factTitle
}

function brief(text: string | undefined, max: number): string | undefined {
  if (!text) return undefined
  const flat = text.replace(/\s+/g, ' ').trim()
  if (!flat) return undefined
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

function filesForUnit(unit: IntentUnit): string[] {
  const out = new Set<string>()
  for (const file of unit.fileChanges ?? []) if (file) out.add(publicTargetDisplay(file))
  for (const file of Object.keys(unit.repeatedEditFiles ?? {})) if (file) out.add(publicTargetDisplay(file))
  return Array.from(out)
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.length > 0) : []
}

function nonNegativeInt(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0
  return n > 0 ? n : 0
}

interface UnitEditFacts {
  editTargets: string[]
  failedTargets: string[]
  unconfirmedTargets: string[]
  failedEditCount: number
  failedEditTargetCount: number
  unconfirmedCount: number
  editTargetCount: number
  confirmedCount: number
}

function editFactsForUnit(unit: IntentUnit, unconfirmedReviewTargets:readonly string[]): UnitEditFacts {
  // These structured edit-result fields are optional on IntentUnit so older
  // persisted / hand-built units stay valid; absent fields degrade to facts
  // derived from tools & confirmed fileChanges.
  const editTargets = stringList(unit.editTargets).map(publicTargetDisplay)
  const failedTargets = stringList(unit.failedEditTargets).map(publicTargetDisplay)
  const unconfirmedTargets = stringList([...unconfirmedReviewTargets]).map(publicTargetDisplay)
  const declaredFailures = nonNegativeInt(unit.editFailureCount)
  const declaredConfirmed = nonNegativeInt(unit.editConfirmedCount)
  const confirmedCount = Math.max(filesForUnit(unit).length, declaredConfirmed)
  const failedEditCount = declaredFailures > 0 ? declaredFailures : failedTargets.length
  const failedEditTargetCount = failedTargets.length > 0 ? failedTargets.length : declaredFailures
  const unconfirmedCount = unconfirmedTargets.length
  const editTargetCount = editTargets.length > 0
    ? editTargets.length
    : confirmedCount + failedEditTargetCount + unconfirmedCount
  return { editTargets, failedTargets, unconfirmedTargets, failedEditCount, failedEditTargetCount, unconfirmedCount, editTargetCount, confirmedCount }
}

function unitToolErrorCount(unit: IntentUnit): number {
  const declared = nonNegativeInt(unit.errorCount)
  const fromTools = (unit.tools ?? []).filter((t) => t && t.isError === true).length
  return Math.max(declared, fromTools)
}

function toolDigestForTool(tool: ToolActivity): FishboneToolDigest {
  const label = brief(publicTargetDisplay(tool.actionLabelZh || tool.toolName), 28) || '工具调用'
  const detail = brief(
    publicTargetDisplay(tool.targetSummary || (tool.targetPath ? basename(tool.targetPath) : undefined) || tool.argumentsBrief || ''),
    64,
  )
  const result = brief(publicTargetDisplay(tool.isError ? (tool.errorMessage || tool.resultBrief || '调用失败') : (tool.resultBrief || tool.errorMessage || '')), 64)
  return {
    label,
    ...(detail ? { detail } : {}),
    ...(result ? { result } : {}),
    ...(tool.targetPath ? { targetKey: publicTargetDisplay(tool.targetPath) } : {}),
    ...(tool.isError || tool.errorMessage ? { isError: true } : {}),
    category: tool.intentCategory ?? 'other',
    commandReceiptState: commandReceiptDisplayState(tool),
    operationReceiptState: nonShellReceiptDisplayState(tool),
  }
}

function toolDigestForUnit(unit: IntentUnit): { tools: FishboneToolDigest[]; toolStats: Partial<Record<ToolIntentCategory, number>>; digest: string } {
  const stats: Partial<Record<ToolIntentCategory, number>> = {}
  const tools: FishboneToolDigest[] = []
  for (const tool of unit.tools ?? []) {
    const category = tool.intentCategory ?? 'other'
    stats[category] = (stats[category] ?? 0) + 1
    tools.push(toolDigestForTool(tool))
  }
  return { tools, toolStats: stats, digest: formatToolCategories(stats) }
}

function factSummaryFor(status: string, fileCount: number): string {
  const label = ({
    thinking: '执行中', waiting_tool: '等待工具', waiting_background: '后台执行', retrying: '重试中',
    waiting_user: '等待确认', idle: '空闲', completed: '行动已结束', failed: '失败', aborted: '已中止',
  } as Record<string, string>)[status] ?? status
  return `${label} · ${fileCount > 0 ? `改 ${fileCount} 个文件` : '无已确认的文件修改'}`
}

function mergeText(a: string | undefined, b: string | undefined, max: number): string | undefined {
  const left = (a ?? '').trim()
  const right = (b ?? '').trim()
  if (!left) return right || undefined
  if (!right || left === right || left.includes(right)) return brief(left, max)
  if (right.includes(left)) return brief(right, max)
  return brief(`${left}；${right}`, max)
}

function mergeList(a: string[] | undefined, b: string[] | undefined, max: number): string[] | undefined {
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of [...(a ?? []), ...(b ?? [])]) {
    const text = (item ?? '').trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
    if (out.length >= max) break
  }
  return out.length > 0 ? out : undefined
}

interface BuildOptions {
  /** Scoped, read-only story ownership. Values are chapter IDs or opaque record buckets, never text or verdicts. */
  storyPaths?:ReadonlyMap<string,ReadonlyMap<string,{role:'spine'|'support'|'detour'|'ruled_out';parent?:string}>>
  storyGroups?: ReadonlyMap<string, ReadonlyMap<string,string>>
  compactIncidents?:boolean
  selectedIncident?:string|null
  stageLinks?:ReadonlyMap<string,StageDisplayLink>
  /** When true, ignore every AI role / grouping / attach / title / reason; facts only. */
  factsOnly?: boolean
}

interface AggregateContext {
  effectiveActiveUnitId?: string
  pendingUser: boolean
  journeyActiveStatus: RunStatus
  factsOnly: boolean
  /** Per-member-unit review items (computed once per turn from A's ledger). */
  reviewItemsByUnit: Map<string, ErrorReviewItem[]>
  reviewTargetsByUnit: Map<IntentUnit,string[]>
}

interface MemberState {
  unit: IntentUnit
  edit: UnitEditFacts
  files: string[]
  errorCount: number
  isActive: boolean
  waitingUser: boolean
  hadUserWait: boolean
  retryCount: number
  durationMs?: number
  coveredSeq?: number
  title: string
}

function describeMember(unit: IntentUnit, isActive: boolean, pendingUser: boolean, reviewTargets:readonly string[]): MemberState {
  const edit = editFactsForUnit(unit,reviewTargets)
  return {
    unit,
    edit,
    files: filesForUnit(unit),
    errorCount: unitToolErrorCount(unit),
    isActive,
    waitingUser: isActive && pendingUser,
    hadUserWait: unit.hasUserWait === true,
    retryCount: nonNegativeInt(unit.retryCount),
    durationMs: unit.endedAt !== undefined ? Math.max(0, unit.endedAt - unit.startedAt) : undefined,
    coveredSeq: unit.ai?.coveredSeq,
    title: titleForUnit(unit),
  }
}

function memberEffectiveStatus(member: MemberState, groupStatus: RunStatus, ctx: AggregateContext): RunStatus {
  if (!member.isActive) {
    return member.unit.status === 'failed' || member.unit.status === 'aborted' ? member.unit.status : 'completed'
  }
  if (member.waitingUser) return 'waiting_user'
  if (OPEN_STATUSES.has(ctx.journeyActiveStatus)) return ctx.journeyActiveStatus
  if (OPEN_STATUSES.has(member.unit.status)) return member.unit.status
  return groupStatus
}

/**
 * Recompute every structured fact field of a unit/group node from its member
 * units. Active state comes from the journey, historical error/wait markers
 * come from the units and are never cleared by later success.
 */
function applyAggregatedFacts(node: FishboneNode, units: IntentUnit[], ctx: AggregateContext): void {
  const members = units.map((u) => describeMember(u, u.unitId === ctx.effectiveActiveUnitId, ctx.pendingUser,ctx.reviewTargetsByUnit.get(u)??u.unconfirmedEditTargets??[]))
  const activeMember = members.find((m) => m.isActive)
  const isActive = !!activeMember
  const waitingUser = isActive && ctx.pendingUser
  const last = members[members.length - 1]

  let status: RunStatus
  if (isActive) {
    if (waitingUser) status = 'waiting_user'
    else if (OPEN_STATUSES.has(ctx.journeyActiveStatus)) status = ctx.journeyActiveStatus
    else if (activeMember && OPEN_STATUSES.has(activeMember.unit.status)) status = activeMember.unit.status
    else status = ctx.journeyActiveStatus ?? 'thinking'
  } else if (last && (last.unit.status === 'failed' || last.unit.status === 'aborted')) {
    status = last.unit.status
  } else {
    status = 'completed'
  }

  const errorCount = members.reduce((n, m) => n + m.errorCount, 0)
  const failedEditCount = members.reduce((n, m) => n + m.edit.failedEditCount, 0)
  const failedEditTargetCount = members.reduce((n, m) => n + m.edit.failedEditTargetCount, 0)
  const unconfirmedEditCount = members.reduce((n, m) => n + m.edit.unconfirmedCount, 0)
  const editTargetCount = members.reduce((n, m) => n + m.edit.editTargetCount, 0)
  const hadUserWait = members.some((m) => m.hadUserWait)
  const retryCount = members.reduce((n, m) => n + m.retryCount, 0)
  const files: string[] = []
  const fileSeen = new Set<string>()
  for (const m of members) for (const file of m.files) if (!fileSeen.has(file)) { fileSeen.add(file); files.push(file) }
  let repeatedMax = 0
  for (const m of members) {
    for (const count of Object.values(m.unit.repeatedEditFiles ?? {})) {
      if (typeof count === 'number' && count > repeatedMax) repeatedMax = count
    }
  }
  const durations = members.map((m) => m.durationMs).filter((d): d is number => d !== undefined)
  const covered = members.map((m) => m.coveredSeq).filter((c): c is number => typeof c === 'number')
  const stats: Partial<Record<ToolIntentCategory, number>> = {}
  const tools: FishboneToolDigest[] = []
  const memberDigests = new Map<string,FishboneToolDigest[]>()
  for (const unit of units) {
    const incoming = toolDigestForUnit(unit)
    memberDigests.set(unit.unitId,incoming.tools)
    for (const [category, count] of Object.entries(incoming.toolStats) as Array<[ToolIntentCategory, number]>) {
      stats[category] = (stats[category] ?? 0) + count
    }
    tools.push(...incoming.tools)
  }
  const hasHistoricalError = errorCount > 0 || failedEditCount > 0

  const groupUnitIds = units.map((u) => u.unitId)
  node.unitIds = [...groupUnitIds]
  node.groupUnitIds = [...groupUnitIds]
  node.isGroup = groupUnitIds.length > 1
  node.groupCount = node.isGroup ? groupUnitIds.length : undefined
  node.groupMembers = members.map((m) => ({
    unitId: m.unit.unitId,
    title: m.title,
    factTitle: m.unit.factTitle,
    status: memberEffectiveStatus(m, status, ctx),
    isActive: m.isActive,
    waitingUser: m.waitingUser,
    hadUserWait: m.hadUserWait,
    errorCount: m.errorCount,
    failedEditCount: m.edit.failedEditCount,
    commandReceiptState: commandReceiptStatus(memberDigests.get(m.unit.unitId)),
    nonShellReceiptSummary: incompleteNonShellReceiptLine(memberDigests.get(m.unit.unitId),true) || undefined,
    nonShellUnresolvedSummary: incompleteNonShellReceiptLine(memberDigests.get(m.unit.unitId)) || undefined,
    nonShellReceiptChecked: (memberDigests.get(m.unit.unitId)??[]).some(t=>t.operationReceiptState!==undefined),
    ...(m.unit.startedAt !== undefined ? { startedAt: m.unit.startedAt } : {}),
    ...(m.unit.endedAt !== undefined ? { endedAt: m.unit.endedAt } : {}),
    ...(m.coveredSeq !== undefined ? { coveredSeq: m.coveredSeq } : {}),
    nodeOrder: node.order,
  }))
  node.status = status
  node.errorCount = errorCount
  node.failedEditCount = failedEditCount
  node.failedEditTargetCount = failedEditTargetCount
  node.unconfirmedEditCount = unconfirmedEditCount
  node.editTargetCount = editTargetCount
  node.confirmedFileCount = files.length
  node.hasHistoricalError = hasHistoricalError
  node.hadUserWait = hadUserWait
  node.waitingUser = waitingUser
  node.isActive = isActive
  node.retryCount = retryCount
  node.isAi = !ctx.factsOnly && (node.isAi || units.some((u) => !!u.ai))
  node.filesChanged = files
  node.fileCount = files.length
  node.durationMs = durations.length > 0 ? durations.reduce((a, b) => a + b, 0) : undefined
  node.coveredSeq = covered.length > 0 ? Math.max(...covered) : undefined
  node.toolStats = stats
  node.tools = tools
  node.factDigest = formatToolCategories(stats)
  const receiptStatus=commandReceiptStatus(tools,stats)
  // Preserve structural status for navigation, but never present a step's end
  // as the operation's outcome. Older caches lacking a terminal remain unknown.
  const incompleteReceipts=incompleteNonShellReceiptLine(tools,true)
  node.factSummary = status==='completed' && incompleteReceipts && !hasHistoricalError && unconfirmedEditCount===0
    ? `步骤已结束 · ${incompleteReceipts}`
    : status==='completed' && receiptStatus
    ? `命令类回执：${commandReceiptStatusZh(receiptStatus)} · ${files.length ? `改 ${files.length} 个文件` : '无已确认的文件修改'}`
    : factSummaryFor(status, files.length)
  node.repeatedMax = repeatedMax > 0 ? repeatedMax : undefined
  // Fact fallback for a rejected old-cache AI paragraph. Only computed when
  // the members actually carry deterministic evidence; an empty action stays
  // title-only instead of inventing filler.
  const hasFactEvidence = units.some((u) =>
    (u.tools?.length ?? 0) > 0 || (u.fileChanges?.length ?? 0) > 0
    || (u.failedEditTargets?.length ?? 0) > 0 || (u.unconfirmedEditTargets?.length ?? 0) > 0
    || (u.errorCount ?? 0) > 0 || (u.retryCount ?? 0) > 0)
  if (hasFactEvidence) {
    const factNarrative = fallbackUnitNarrative({
      factTitle: node.factTitle,
      status,
      fileChanges: files,
      failedEditTargets: units.flatMap((u) => u.failedEditTargets ?? []),
      unconfirmedEditTargets: members.flatMap(m=>m.edit.unconfirmedTargets),
      tools: units.flatMap((u) => u.tools ?? []),
      errorCount,
      retryCount,
      recoveryEvidence: units.flatMap((u) => u.recoveryEvidence ?? []),
    })
    node.factNarrative = factNarrative.mediumSummary || factNarrative.body || undefined
    node.factNarrativeHigh = factNarrative.highSummary || factNarrative.mediumSummary || undefined
  }

  const badges: string[] = []
  if (errorCount > 0) badges.push(`报错 ${errorCount}`)
  if (failedEditCount > 0 && errorCount === 0) badges.push(`修改失败 ${failedEditTargetCount || failedEditCount}`)
  // Same-file repeats: "同一文件最多修改 N 次" (confirmed structured edits in
  // the turn; retries stay a separate `重试 N` badge). The raw maximum is kept
  // in `node.repeatedMax` for diagnostics/tests.
  if (repeatedMax > 0) badges.push(`同一文件最多修改 ${repeatedMax} 次`)
  if (units.some((u) => u.tools?.some((t) => t.isRevertCommand))) badges.push('回滚')
  if (retryCount > 0) badges.push(`重试 ${retryCount}`)
  if (hadUserWait) badges.push('曾请求确认')
  if (waitingUser) badges.push('等待确认')
  if (node.isGroup) badges.push(`含 ${groupUnitIds.length} 小步`)
  if (units.some((u) => u.ai?.isDirectionChange)) badges.push('转折')
  node.badges = badges

  node.failedEditLabel = failedEditCount > 0
    ? `修改失败 · 涉及 ${failedEditTargetCount || failedEditCount} 个目标`
    : unconfirmedEditCount > 0
      ? `修改结果未确认 · 涉及 ${unconfirmedEditCount} 个目标`
      : undefined

  // §9 B 报错排查: flatten member items in unit order; counts aggregate the
  // distinct failing units, never the card/node count.
  const reviewItems: ErrorReviewItem[] = []
  for (const u of units) {
    const items = ctx.reviewItemsByUnit.get(u.unitId)
    if (items && items.length > 0) reviewItems.push(...items)
  }
  const reviewCounts = errorReviewCountsOf(reviewItems, reviewItems.length > 0 ? 1 : 0)
  node.errorReview = reviewItems
  node.errorReviewCounts = reviewCounts
  node.errorReviewHeading = reviewCounts.errorCount > 0
    ? errorReviewHeading({
      actionCount: reviewCounts.actionCount,
      errorCount: reviewCounts.errorCount,
      operationFailureCount:reviewCounts.operationFailureCount,
      recovered: reviewCounts.recovered,
      unresolved: reviewCounts.unresolved,
    })
    : undefined
  node.factResult = factResultLine(node)
}

function goalTitleFor(status: RunStatus, active: boolean): string {
  switch (status) {
    case 'waiting_user': return '需要你确认'
    case 'aborted': return '已中止'
    case 'failed': return '未完成'
    case 'completed': return '本轮完成'
    case 'retrying': return '重试中'
    case 'thinking':
    case 'waiting_tool':
    case 'waiting_background':
      return '当前目标 · 进行中'
    case 'idle':
      return active ? '当前目标 · 进行中' : '本轮完成'
  }
}

/**
 * Turn units into ordered trunk / branch nodes.
 *
 * Mounting rules (rework P1-1):
 * - Per-turn logical anchor: turn 1 → `start`; a new-topic turn → its
 *   `topic_reset`; a normal follow-up turn → the previous turn's `waypoint`.
 * - A branch without a valid explicit `attachToUnitId` attaches to the latest
 *   trunk unit already built in its own turn; if the turn has none yet, to the
 *   turn anchor (so a follow-up turn's first support step hangs from the
 *   previous waypoint and a new topic's first step from the new reset).
 * - An explicit parent is honored only when it is an earlier (prefix) node,
 *   a mountable trunk unit (not a branch, not self/future), and belongs to the
 *   current topic segment (the latest topic_reset or later). Otherwise the
 *   branch falls back to the rule above; it never throws or hangs elsewhere.
 * - Grouping (`groupWithPrevId`) only merges with the immediately preceding
 *   original unit of the same turn when that unit is the last member of the
 *   current trunk anchor. Non-adjacent / cross-branch / cross-turn / cross-
 *   topic grouping is rejected.
 * - No AI => every unit is an `unclassified` trunk node; roles are never guessed.
 */
export function buildFishbone(journey: SessionJourney, options: BuildOptions = {}): FishboneNode[] {
  const factsOnly = options.factsOnly === true
  const nodes: FishboneNode[] = []
  const membersByNode = new Map<string, IntentUnit[]>()
  const nodeSegment = new Map<string, number>()
  // §9 B: one turn-wide review pass so ordinals/keys are identical to
  // errorReviewForTurn(turn) and groups just merge their members' items.
  const reviewItemsByUnit = new Map<string, ErrorReviewItem[]>()
  const reviewTargetsByUnit = new Map<IntentUnit,string[]>()
  let unresolvedAtEnd = 0
  for (const turn of journey.turns) {
    for(const unit of turn.units)reviewTargetsByUnit.set(unit,unconfirmedEditReviewTargets(unit,{turn}))
    const summary = errorReviewForTurn(turn, undefined, { factsOnly, lang: 'zh' })
    if (turn === journey.turns.at(-1)) unresolvedAtEnd = summary.unresolved
    for (const item of summary.items) {
      const list = reviewItemsByUnit.get(item.unitId) ?? []
      list.push(item)
      reviewItemsByUnit.set(item.unitId, list)
    }
  }
  let order = 0
  const push = (n: Omit<FishboneNode, 'order'>): FishboneNode => {
    const node = { ...n, order: order++ }
    nodes.push(node)
    return node
  }
  const turns = journey.turns
  const lastTurn = turns[turns.length - 1]
  const fallbackActiveUnitId = lastTurn?.units[lastTurn.units.length - 1]?.unitId
  const effectiveActiveUnitId = journey.turnActive === true ? (journey.activeUnitId ?? fallbackActiveUnitId) : undefined
  const aggregateCtx: AggregateContext = {
    effectiveActiveUnitId,
    pendingUser: journey.pendingConfirmation != null,
    journeyActiveStatus: journey.activeStatus,
    factsOnly,
    reviewItemsByUnit,
    reviewTargetsByUnit,
  }

  push({
    id: 'start', kind: 'start', role: 'start', title: '起点', turnIndex: 0, isBranch: false,
    unitIds: [], childrenIds: [], status: journey.turns[0]?.units[0]?.status ?? 'idle', isGroup: false, badges: [], isAi: false,
    factTitle: '起点',
  })
  nodeSegment.set('start', 0)

  let segment = 0
  let prevWaypointId: string | undefined
  let prevTurnAnchorId = 'start'

  for (let ti = 0; ti < turns.length; ti += 1) {
    const turn = turns[ti]
    const isLast = ti === turns.length - 1
    if (ti > 0 && turn.isTopicReset && !factsOnly) segment += 1

    let anchorId: string
    let anchorNode: FishboneNode | undefined
    if (ti === 0) {
      anchorId = 'start'
      anchorNode = nodes[0]
    } else if (turn.isTopicReset && !factsOnly) {
      const resetOutcome = outcomeFromEndReason(turn.endReason)
      const resetActive = isLast && journey.turnActive === true && turn.endReason === undefined && turn.endedAt === undefined
      const resetStatus: RunStatus = resetActive ? journey.activeStatus : resetOutcome.status
      const resetWaiting = resetActive && (journey.pendingConfirmation != null || resetStatus === 'waiting_user')
      const reset = push({
        id: `reset:${turn.turnId}`, kind: 'topic_reset', role: 'topic_reset',
        title: isLast ? '新话题起点' : `新话题起点 · 第 ${turn.turnIndex} 轮`,
        subtitle: factsOnly ? undefined : turn.topicResetReason, turnIndex: turn.turnIndex, isBranch: false,
        unitIds: [], childrenIds: [], status: resetStatus,
        isGroup: false,
        badges: resetActive
          ? (resetWaiting ? ['等待确认'] : [])
          : resetOutcome.status === 'completed' ? [] : [resetOutcome.label],
        coveredSeq: factsOnly ? undefined : turn.topicResetCoveredSeq, isAi: !factsOnly,
        factTitle: '新话题起点',
        isActive: resetActive, waitingUser: resetWaiting,
      })
      nodeSegment.set(reset.id, segment)
      anchorId = reset.id
      anchorNode = reset
    } else {
      // Normal follow-up: the previous turn's waypoint is the logical anchor.
      anchorId = prevWaypointId ?? prevTurnAnchorId ?? 'start'
      anchorNode = nodes.find((n) => n.id === anchorId) ?? nodes[0]
      anchorId = anchorNode.id
    }

    let lastTrunkInTurn: FishboneNode | undefined
    const stageGoals=options.compactIncidents?stageGoalSeqs(journey,turn):undefined

    for (let ui = 0; ui < turn.units.length; ui += 1) {
      const unit = turn.units[ui]
      const path=factsOnly?undefined:options.storyPaths?.get(turn.turnId)?.get(unit.unitId)
      const proposedRole = path?.role??currentFishboneRole(unit, factsOnly)
      const attachId=path?.parent??unit.ai?.attachToUnitId
      // A story route shows an attributed alternative only when its parent
      // actually exists in this turn. Chronological neighbors are not causes.
      const bound = !options.storyGroups?.has(turn.turnId) || !BRANCH_ROLES.has(proposedRole) ||
        !!attachId && nodes.some(n => n.turnIndex===turn.turnIndex && n.kind==='unit' && !n.isBranch && n.unitIds.includes(attachId))
      const role = bound ? proposedRole : 'unclassified'
      const branch = !factsOnly && BRANCH_ROLES.has(role)

      if (!branch) {
        // Adjacent-only grouping: the immediately preceding original unit must
        // be the last member of the current turn's latest trunk anchor.
        const prevUnit = ui > 0 ? turn.units[ui - 1] : undefined
        const prevRole = prevUnit ? (!factsOnly&&options.storyPaths?.get(turn.turnId)?.get(prevUnit.unitId)?.role || currentFishboneRole(prevUnit, factsOnly)) : 'unclassified'
        const prevWasBranch = BRANCH_ROLES.has(prevRole)
        const groupWith = factsOnly ? undefined : unit.ai?.groupWithPrevId
        const canMerge = !options.storyGroups && !isManagedStageGroup(unit) && role === 'spine' && prevRole === role && !!groupWith && !!prevUnit && !prevWasBranch
          && groupWith === prevUnit.unitId
          && !!lastTrunkInTurn && !lastTrunkInTurn.incidentBatch && !lastTrunkInTurn.displayStage && lastTrunkInTurn.kind === 'unit'
          && lastTrunkInTurn.turnIndex === turn.turnIndex
          && lastTrunkInTurn.unitIds[lastTrunkInTurn.unitIds.length - 1] === prevUnit.unitId
        const bucket=options.compactIncidents===true&&options.selectedIncident!==unit.unitId&&!!lastTrunkInTurn&&lastTrunkInTurn.unitIds.length<16&&
          !branch&&!prevWasBranch&&lastTrunkInTurn.unitIds.at(-1)===prevUnit?.unitId&&
          adjacentIncidents(prevUnit,unit,!factsOnly,turn.publicUserGoal?.seq)
        const stageEligible=options.compactIncidents===true&&options.selectedIncident!==unit.unitId&&!!lastTrunkInTurn&&
          lastTrunkInTurn.unitIds.length<16&&!lastTrunkInTurn.incidentBatch&&lastTrunkInTurn.unitIds.at(-1)===prevUnit?.unitId&&
          !prevWasBranch&&prevRole===role
        const link=!factsOnly?options.stageLinks?.get(unit.unitId):undefined
        const stageAdmitted=stageEligible&&!!link&&!!lastTrunkInTurn&&
          (lastTrunkInTurn.unitIds.length===1||lastTrunkInTurn.displayStage==='admitted'&&lastTrunkInTurn.title===link.title)&&
          admissibleStagePair(prevUnit,unit,link,stageGoals)
        const stageRoutine=stageEligible&&!!lastTrunkInTurn&&
          (lastTrunkInTurn.unitIds.length===1||lastTrunkInTurn.displayStage==='routine')&&
          adjacentRoutineStage(prevUnit,unit,!factsOnly,stageGoals)
        // Story owns the grouping in review mode. Reuse the original members, receipts,
        // anchor ID and final aggregate pass; never join across a branch, selection
        // boundary, turn or a missing owner. No inherited prose is copied across.
        const groups=options.storyGroups?.get(turn.turnId), group=groups?.get(unit.unitId)
        // A chapter may explicitly cite preceding work that carried no
        // classification yet. Only that chapter can supply the group's role.
        const adopting=path?.role==='spine'&&prevRole==='unclassified'&&
          !prevUnit?.hasUserWait&&!prevUnit?.errorCount&&!prevUnit?.ai
        if(group && prevUnit && !prevWasBranch && (prevRole===role||adopting) && group===groups?.get(prevUnit.unitId) &&
           lastTrunkInTurn?.unitIds.at(-1)===prevUnit.unitId && options.selectedIncident!==unit.unitId){
          // Preserve a selected group anchor and its disclosed members. Only an
          // explicitly selected incoming member must start a new visible node.
          if(adopting){lastTrunkInTurn!.role=role;lastTrunkInTurn!.isAi=true}
          lastTrunkInTurn!.unitIds.push(unit.unitId)
          membersByNode.get(lastTrunkInTurn!.id)!.push(unit)
          continue
        }
        if ((canMerge||!options.storyGroups&&(bucket||stageAdmitted||stageRoutine)) && lastTrunkInTurn) {
          const target = lastTrunkInTurn
          target.unitIds.push(unit.unitId)
          membersByNode.get(target.id)?.push(unit)
          if(stageAdmitted||stageRoutine){
            const members=membersByNode.get(target.id)??[unit]
            target.displayStage=stageAdmitted?'admitted':'routine'
            target.stageCaption={zh:routineStageCaption(members,'zh'),en:routineStageCaption(members,'en')}
            target.factTitle=target.stageCaption.zh
            target.title=stageAdmitted&&link?link.title:target.factTitle
            target.isAi=!!stageAdmitted
            target.extremeTitle=stageAdmitted?target.title:undefined
            // Per-member interpretations remain accessible through groupMembers.
            // A member's body cannot be promoted to a whole-stage conclusion.
            target.subtitle=target.highSummary=target.mediumSummary=target.roleReason=undefined
            target.lowPoints=undefined
            continue
          }
          if(bucket){
            target.incidentBatch=true
            target.title=target.factTitle=incidentCaption(membersByNode.get(target.id)??[unit])
            target.subtitle=undefined
            continue
          }
          if (unit.ai?.groupTitle) {
            target.title = unit.ai.groupTitle
            target.extremeTitle = unit.ai.groupTitle
          }
          target.highSummary = mergeText(target.highSummary, unit.ai?.highSummary, 120)
          target.mediumSummary = mergeText(target.mediumSummary, unit.ai?.mediumSummary, 240)
          target.subtitle = target.highSummary || target.mediumSummary
          target.lowPoints = mergeList(target.lowPoints, unit.ai?.lowPoints, 8)
          target.factTitle = mergeText(target.factTitle, unit.factTitle, 48)
          if (unit.ai?.roleReason && !target.roleReason) target.roleReason = unit.ai.roleReason
          continue
        }

        const node = push({
          id: unit.unitId, kind: 'unit', role,
          title: factsOnly ? unit.factTitle : titleForUnit(unit),
          subtitle: factsOnly ? undefined : (unit.ai?.highSummary || unit.ai?.mediumSummary),
          roleReason: role === 'unclassified' ? undefined : unit.ai?.roleReason,
          turnIndex: turn.turnIndex, isBranch: false, unitIds: [unit.unitId], childrenIds: [],
          status: unit.status, isGroup: false, groupCount: undefined, badges: [],
          coveredSeq: factsOnly ? undefined : unit.ai?.coveredSeq, isAi: !factsOnly && (!!path||!!unit.ai),
          factTitle: unit.factTitle,
          extremeTitle: factsOnly ? undefined : unit.ai?.extremeTitle,
          highSummary: factsOnly ? undefined : unit.ai?.highSummary,
          mediumSummary: factsOnly ? undefined : unit.ai?.mediumSummary,
          lowPoints: !factsOnly && unit.ai?.lowPoints?.length ? [...unit.ai.lowPoints] : undefined,
        })
        membersByNode.set(node.id, [unit])
        nodeSegment.set(node.id, segment)
        lastTrunkInTurn = node
        continue
      }

      // ---- Branch: resolve an explicit parent only when it is legal. ----
      let explicitParent: FishboneNode | undefined
      if (attachId) {
        const candidate = nodes.find((n) => n.kind === 'unit' && !n.isBranch && !isBranchRole(n.role) &&
          (!options.storyGroups?.has(turn.turnId) || n.turnIndex===turn.turnIndex) && n.unitIds.includes(attachId))
        if (candidate
          && candidate.order < order // strictly in the prefix; rejects self / future
          && (candidate.role === 'spine' || candidate.role === 'unclassified') // mountable trunk only
          && (nodeSegment.get(candidate.id) ?? -1) === segment) { // same topic segment only
          explicitParent = candidate
        }
      }
      // Rule anchor: explicit valid parent → latest trunk in this turn → turn anchor.
      const target = explicitParent ?? lastTrunkInTurn ?? anchorNode
      const node = push({
        id: unit.unitId, kind: 'unit', role, title: titleForUnit(unit),
        subtitle: unit.ai?.highSummary || unit.ai?.mediumSummary,
        roleReason: unit.ai?.roleReason,
        turnIndex: turn.turnIndex, isBranch: true, unitIds: [unit.unitId], childrenIds: [],
        status: unit.status, isGroup: false, groupCount: undefined, badges: [],
        coveredSeq: unit.ai?.coveredSeq, isAi: !!path||!!unit.ai,
        factTitle: unit.factTitle,
        extremeTitle: unit.ai?.extremeTitle,
        highSummary: unit.ai?.highSummary,
        mediumSummary: unit.ai?.mediumSummary,
        lowPoints: unit.ai?.lowPoints?.length ? [...unit.ai.lowPoints] : undefined,
      })
      membersByNode.set(node.id, [unit])
      nodeSegment.set(node.id, segment)
      if (target) {
        node.attachTo = target.id
        node.attachmentOrigin = explicitParent ? 'ai-reference' : 'layout'
        target.childrenIds.push(node.id)
      }
    }

    if (!isLast) {
      const wp = turn.waypoint
      const fileResult = factsOnly || !wp?.isAiGenerated ? fileOutcomeHeadline(turn) : ''
      const outcome = outcomeFromEndReason(turn.endReason)
      const waypoint = push({
        id: `waypoint:${turn.turnId}`, kind: 'waypoint', role: 'waypoint',
        title: `中转节点 ${turn.turnIndex}${outcome.status === 'completed' ? '' : ` · ${outcome.label}`}`,
        subtitle: fileResult || (!factsOnly && wp?.doneSummary
          ? wp.doneSummary
          : `第 ${turn.turnIndex} 轮结束 · ${turn.stats?.stepCount ?? 0} 步 / ${turn.stats?.toolCount ?? 0} 次工具`),
        // Display fallback for an old cached AI waypoint sentence: local turn facts.
        factNarrative: factNarrativeForTurn(turn).doneSummary,
        turnIndex: turn.turnIndex, isBranch: false, unitIds: [], childrenIds: [],
        status: outcome.status, isGroup: false, badges: outcome.status === 'completed' ? [] : [outcome.label],
        coveredSeq: factsOnly ? undefined : wp?.coveredSeq, isAi: !factsOnly && !!wp?.isAiGenerated,
        factTitle: `中转节点 ${turn.turnIndex}`,
      })
      nodeSegment.set(waypoint.id, segment)
      prevWaypointId = waypoint.id
    } else {
      const active = journey.turnActive === true
      const goalWaiting = active && (journey.pendingConfirmation != null || journey.activeStatus === 'waiting_user')
      const outcome = outcomeFromEndReason(turn.endReason)
      const status: RunStatus = active ? (goalWaiting ? 'waiting_user' : journey.activeStatus) : outcome.status
      const factTitle = goalTitleFor(status, active)
      const goal = push({
        id: `goal:${turn.turnId}`, kind: 'goal', role: 'goal',
        title: factTitle,
        subtitle: !active && (factsOnly || !turn.waypoint?.isAiGenerated) ? fileOutcomeHeadline(turn) || (factsOnly ? undefined : turn.waypoint?.doneSummary) : (factsOnly ? undefined : turn.waypoint?.doneSummary),
        factNarrative: factsOnly ? undefined : factNarrativeForTurn(turn).doneSummary,
        turnIndex: turn.turnIndex, isBranch: false,
        unitIds: [], childrenIds: [], status, isGroup: false,
        badges: goalWaiting ? ['等待确认'] : status === 'failed' ? ['未完成'] : status === 'aborted' ? ['已中止'] : [],
        coveredSeq: factsOnly ? undefined : turn.waypoint?.coveredSeq,
        isAi: !factsOnly && !!turn.waypoint?.isAiGenerated,
        factTitle,
        isActive: active,
        waitingUser: goalWaiting,
        ...(!active && status === 'completed' && unresolvedAtEnd > 0 ? { unresolvedAtEnd } : {}),
        hadUserWait: false,
      })
      nodeSegment.set(goal.id, segment)
      prevWaypointId = undefined
    }
    prevTurnAnchorId = anchorId
  }

  // Final deterministic pass: all structured facts / badges / statuses.
  for (const node of nodes) {
    if (node.kind !== 'unit') continue
    const units = membersByNode.get(node.id) ?? []
    if (units.length > 0) applyAggregatedFacts(node, units, aggregateCtx)
  }
  return nodes
}

// ---------------------------------------------------------------------------
// Causal highlight (plan 3.4 C + rework §1 / review item 3)
// ---------------------------------------------------------------------------

function turnIndexesOf(nodes: FishboneNode[]): number[] {
  const set = new Set<number>()
  for (const n of nodes) {
    if (n.kind === 'unit' || n.role === 'waypoint' || n.role === 'topic_reset') set.add(n.turnIndex)
  }
  return Array.from(set).sort((a, b) => a - b)
}

function waypointOfTurn(nodes: FishboneNode[], turnIndex: number): FishboneNode | undefined {
  return nodes.filter((n) => n.role === 'waypoint' && n.turnIndex === turnIndex).sort((a, b) => a.order - b.order).pop()
}

function resetOfTurn(nodes: FishboneNode[], turnIndex: number): FishboneNode | undefined {
  return nodes.filter((n) => n.role === 'topic_reset' && n.turnIndex === turnIndex).sort((a, b) => a.order - b.order).pop()
}

function trunkUnitsOfTurn(nodes: FishboneNode[], turnIndex: number): FishboneNode[] {
  return nodes.filter((n) => isTrunkUnitNode(n) && n.turnIndex === turnIndex).sort((a, b) => a.order - b.order)
}

interface SegmentRange {
  startTurn: number
  endTurn: number
  anchorId?: string
}

/** Topic segment containing `turnIndex`: latest topic_reset at/before it → next reset. */
function segmentRange(nodes: FishboneNode[], turnIndex: number): SegmentRange {
  const turns = turnIndexesOf(nodes)
  const resets = nodes.filter((n) => n.role === 'topic_reset').sort((a, b) => a.turnIndex - b.turnIndex || a.order - b.order)
  const startReset = resets.filter((r) => r.turnIndex <= turnIndex).pop()
  const nextReset = resets.find((r) => r.turnIndex > turnIndex)
  const startTurn = startReset ? startReset.turnIndex : (turns[0] ?? turnIndex)
  const ceiling = nextReset
    ? (turns.filter((t) => t < nextReset.turnIndex).pop() ?? startTurn)
    : (turns[turns.length - 1] ?? turnIndex)
  const endTurn = Math.max(startTurn, ceiling)
  return { startTurn, endTurn, anchorId: startReset?.id ?? nodes.find((n) => n.role === 'start')?.id }
}

function addTurnUnits(out: Set<string>, nodes: FishboneNode[], turnIndex: number, stopAtId?: string): void {
  const units = trunkUnitsOfTurn(nodes, turnIndex)
  for (const unit of units) {
    out.add(unit.id)
    if (stopAtId && unit.id === stopAtId) return
  }
}

/** Add the anchor chain of a turn: start / topic_reset + all preceding waypoints back to the segment start. */
function addTurnAnchorChain(out: Set<string>, nodes: FishboneNode[], turnIndex: number): void {
  const turns = turnIndexesOf(nodes)
  const start = nodes.find((n) => n.role === 'start')
  let t = turnIndex
  const visited = new Set<number>()
  while (!visited.has(t)) {
    visited.add(t)
    const reset = resetOfTurn(nodes, t)
    if (reset) { out.add(reset.id); return }
    const earlier = turns.filter((x) => x < t)
    if (earlier.length === 0) { if (start) out.add(start.id); return }
    const prevTurn = earlier[earlier.length - 1]
    const wp = waypointOfTurn(nodes, prevTurn)
    if (wp) out.add(wp.id)
    t = prevTurn
  }
  if (start) out.add(start.id)
}

/** Full trunk chain of turns [from..to] starting at the segment anchor. */
function addSegmentChain(
  out: Set<string>,
  nodes: FishboneNode[],
  from: number,
  to: number,
  anchorId: string | undefined,
  opts: { goal?: boolean; waypointAtEnd?: boolean } = {},
): void {
  if (anchorId) out.add(anchorId)
  const turns = turnIndexesOf(nodes).filter((t) => t >= from && t <= to)
  for (let i = 0; i < turns.length; i += 1) {
    const t = turns[i]
    addTurnUnits(out, nodes, t)
    if (i < turns.length - 1) {
      const wp = waypointOfTurn(nodes, t)
      if (wp) out.add(wp.id)
    }
  }
  const last = turns[turns.length - 1]
  if (last !== undefined) {
    if (opts.waypointAtEnd) { const wp = waypointOfTurn(nodes, last); if (wp) out.add(wp.id) }
    if (opts.goal) {
      // Only a goal that belongs to this segment; an earlier topic segment has
      // no goal of its own (the goal always terminates the final segment).
      for (const g of nodes.filter((n) => n.role === 'goal' && n.turnIndex >= from && n.turnIndex <= to)) out.add(g.id)
    }
  }
}

function computeCausalNodeIds(nodes: FishboneNode[], selectedId: string | null | undefined): Set<string> | null {
  if (!selectedId) return null
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const selected = byId.get(selectedId)
  if (!selected) return null
  const out = new Set<string>()
  const add = (node: FishboneNode | undefined) => { if (node) out.add(node.id) }
  const turns = turnIndexesOf(nodes)
  const firstTurn = turns[0] ?? 1

  if (selected.role === 'start') {
    add(selected)
    const firstReset = nodes.filter((n) => n.role === 'topic_reset').sort((a, b) => a.turnIndex - b.turnIndex || a.order - b.order)[0]
    const segTurns = firstReset ? turns.filter((t) => t < firstReset.turnIndex) : turns
    for (let i = 0; i < segTurns.length; i += 1) {
      addTurnUnits(out, nodes, segTurns[i])
      if (i < segTurns.length - 1) add(waypointOfTurn(nodes, segTurns[i]))
    }
    const lastSegTurn = segTurns[segTurns.length - 1]
    if (lastSegTurn !== undefined) {
      if (firstReset) add(waypointOfTurn(nodes, lastSegTurn))
      else for (const g of nodes.filter((n) => n.role === 'goal')) out.add(g.id)
    }
    return out
  }

  if (selected.role === 'goal') {
    const seg = segmentRange(nodes, selected.turnIndex)
    addSegmentChain(out, nodes, seg.startTurn, selected.turnIndex, seg.anchorId, { goal: true })
    add(selected)
    return out
  }

  if (selected.role === 'topic_reset') {
    const seg = segmentRange(nodes, selected.turnIndex)
    addSegmentChain(out, nodes, seg.startTurn, seg.endTurn, seg.anchorId ?? selected.id, { goal: true })
    add(selected)
    return out
  }

  if (selected.role === 'waypoint') {
    // Only the turns this waypoint closes: no future turns, no goal.
    const seg = segmentRange(nodes, selected.turnIndex)
    addSegmentChain(out, nodes, seg.startTurn, selected.turnIndex, seg.anchorId, { waypointAtEnd: true })
    add(selected)
    return out
  }

  if (isBranchNode(selected)) {
    // Ancestor chain of the mount parent + the branch itself; never siblings.
    const parent = selected.attachTo ? byId.get(selected.attachTo) : undefined
    if (parent && isTrunkUnitNode(parent)) {
      const seg = segmentRange(nodes, parent.turnIndex)
      add(seg.anchorId ? byId.get(seg.anchorId) : undefined)
      const segTurns = turns.filter((t) => t >= seg.startTurn && t <= parent.turnIndex)
      for (let i = 0; i < segTurns.length; i += 1) {
        const t = segTurns[i]
        if (t === parent.turnIndex) addTurnUnits(out, nodes, t, parent.id)
        else { addTurnUnits(out, nodes, t); add(waypointOfTurn(nodes, t)) }
      }
      // The branch's own turn anchor chain (e.g. attach to an earlier-turn parent).
      for (let t = parent.turnIndex; t < selected.turnIndex; t += 1) add(waypointOfTurn(nodes, t))
      add(selected)
      return out
    }
    if (parent && parent.role === 'waypoint') {
      const seg = segmentRange(nodes, parent.turnIndex)
      addSegmentChain(out, nodes, seg.startTurn, parent.turnIndex, seg.anchorId, { waypointAtEnd: true })
      for (let t = parent.turnIndex; t < selected.turnIndex; t += 1) add(waypointOfTurn(nodes, t))
      add(selected)
      return out
    }
    if (parent && (parent.role === 'topic_reset' || parent.role === 'start')) {
      add(parent)
      for (let t = parent.turnIndex; t < selected.turnIndex; t += 1) add(waypointOfTurn(nodes, t))
      add(selected)
      return out
    }
    // Unattached / dangling parent: fall back to the branch's own turn anchors.
    addTurnAnchorChain(out, nodes, selected.turnIndex)
    add(selected)
    return out
  }

  // spine / unclassified trunk unit: chain from the topic-segment anchor up to
  // this node, plus the branches mounted directly on this node.
  const seg = segmentRange(nodes, selected.turnIndex)
  add(seg.anchorId ? byId.get(seg.anchorId) : undefined)
  const segTurns = turns.filter((t) => t >= seg.startTurn && t <= selected.turnIndex)
  for (let i = 0; i < segTurns.length; i += 1) {
    const t = segTurns[i]
    if (t === selected.turnIndex) addTurnUnits(out, nodes, t, selected.id)
    else { addTurnUnits(out, nodes, t); add(waypointOfTurn(nodes, t)) }
  }
  for (const childId of selected.childrenIds) {
    const child = byId.get(childId)
    if (child && isBranchNode(child)) out.add(child.id)
  }
  add(selected)
  return out
}

function visibleIdSet(nodes: FishboneNode[], visible?: ReadonlyArray<Pick<FishboneNode, 'id'> | string> | ReadonlySet<string>): Set<string> {
  if (!visible) return new Set(nodes.map((n) => n.id))
  if (visible instanceof Set) return new Set(visible)
  const ids = new Set<string>()
  for (const item of visible as ReadonlyArray<Pick<FishboneNode, 'id'> | string>) {
    ids.add(typeof item === 'string' ? item : item.id)
  }
  return ids
}

/**
 * Wire ids that are hot for the current selection, matching the wire ids
 * produced by `buildFishboneLayout` for the same `visible` subset:
 * `trunk:<from>-><to>` and `branch:<parent>-><branch>`.
 * Returns null when nothing is selected (every wire is bright).
 */
function causalWireIds(
  nodes: FishboneNode[],
  highlighted: ReadonlySet<string>,
  visible?: ReadonlyArray<Pick<FishboneNode, 'id'> | string> | ReadonlySet<string>,
): Set<string> {
  const visIds = visibleIdSet(nodes, visible)
  const vis = nodes.filter((n) => visIds.has(n.id)).sort((a, b) => a.order - b.order)
  // Mirror buildFishboneLayout: trunk = !isBranch, branch = isBranch.
  const trunk = vis.filter((n) => !n.isBranch)
  const branches = vis.filter((n) => n.isBranch)
  const wires = new Set<string>()
  for (let i = 1; i < trunk.length; i += 1) {
    const prev = trunk[i - 1]
    const next = trunk[i]
    if (highlighted.has(prev.id) && highlighted.has(next.id)) wires.add(`trunk:${prev.id}->${next.id}`)
  }
  for (const b of branches) {
    let parent: FishboneNode | undefined
    if (b.attachTo) parent = trunk.find((t) => t.id === b.attachTo)
    if (!parent) {
      for (const t of trunk) if (t.order < b.order) { if (!parent || t.order > parent.order) parent = t }
    }
    if (!parent) parent = trunk[0]
    if (parent && highlighted.has(parent.id) && highlighted.has(b.id)) wires.add(`branch:${parent.id}->${b.id}`)
  }
  return wires
}

/** Nodes that stay bright for a selection; null = nothing selected (all bright). */
export function causalHighlightIds(nodes: FishboneNode[], selectedId: string | null | undefined): Set<string> | null {
  return computeCausalNodeIds(nodes, selectedId)
}

export interface CausalHighlight {
  /** Highlighted node ids. */
  nodes: Set<string>
  /** Hot wire ids (`trunk:<from>-><to>` / `branch:<parent>-><to>`) for the visible subset. */
  wires: Set<string>
}

/**
 * Full causal highlight: node set + wire ids.
 * @param visible optional visible subset (defaults to all nodes)
 */
export function causalHighlight(
  nodes: FishboneNode[],
  selectedId: string | null | undefined,
  visible?: ReadonlyArray<Pick<FishboneNode, 'id'> | string> | ReadonlySet<string>,
): CausalHighlight | null {
  const highlighted = computeCausalNodeIds(nodes, selectedId)
  if (!highlighted) return null
  return { nodes: highlighted, wires: causalWireIds(nodes, highlighted, visible) }
}

/** Hot wire ids for a selection, matching the wires emitted by `buildFishboneLayout`. */
export function causalHighlightEdges(
  nodes: FishboneNode[],
  selectedId: string | null | undefined,
  visible?: ReadonlyArray<Pick<FishboneNode, 'id'> | string> | ReadonlySet<string>,
): Set<string> | null {
  const highlighted = computeCausalNodeIds(nodes, selectedId)
  if (!highlighted) return null
  return causalWireIds(nodes, highlighted, visible)
}

/**
 * UI predicate for a layout wire: hot iff both endpoints are highlighted.
 * A null/undefined highlight means "no selection" → every wire is bright.
 */
export function isWireHighlighted(
  wire: { from: string; to: string },
  highlight: ReadonlySet<string> | CausalHighlight | null | undefined,
): boolean {
  if (highlight == null) return true
  const set: ReadonlySet<string> = 'nodes' in highlight ? highlight.nodes : highlight
  return set.has(wire.from) && set.has(wire.to)
}

// ---------------------------------------------------------------------------
// Filtering (rework P1-1)
// ---------------------------------------------------------------------------

export interface FishboneFilterResult {
  filter: FishboneFilter
  /** Hits (original order) → nearest context ancestors (original order) → goal last. */
  nodes: FishboneNode[]
  /** Result node ids that actually matched the filter (unit/group only, original order). */
  hitIds: string[]
  /** Alias of `hitIds` (ordered hit ids); kept explicit for callers that show counts + order. */
  orderedHitIds: string[]
  /** Non-hit context in result order: nearest ancestors first, goal last. */
  contextIds: string[]
  /** Number of matched result nodes; groups count once, context never counts. */
  hitCount: number
  /** True only when AI interpretation is present and not in facts-only mode. */
  hasAi: boolean
  /** §9 B: aggregated 报错排查 summary for the error filter (same items/counts as the nodes). */
  errorReview?: ErrorReviewSummary
}

function matchesFilter(node: FishboneNode, filter: Exclude<FishboneFilter, 'all'>, factsOnly: boolean): boolean {
  if (node.kind !== 'unit') return false
  switch (filter) {
    case 'ruled_out':
      // AI role only; facts-only / no-AI never infers "ruled out".
      return !factsOnly && fishbonePathKind(node) === 'branch' && node.role === 'ruled_out'
    case 'branch':
      // Only AI detour / tangent roles; support and ruled_out never match.
      return !factsOnly && fishbonePathKind(node) === 'branch' && (node.role === 'detour' || node.role === 'tangent')
    case 'spine':
      // A chronological position is not a main-route judgement.
      return !factsOnly && fishbonePathKind(node) === 'main'
    case 'error':
      // Structured tool errors / failed edits only; never AI detour/tangent and
      // never Chinese badge text. Works in facts-only too.
      return nodeHasStructuredError(node)
  }
}

/**
 * Nearest logical anchor of a turn: its own topic_reset when it starts a new
 * topic, otherwise the previous turn's waypoint, or `start` for the first
 * turn. Deliberately NOT recursive: filter context must stay one anchor deep.
 */
function nearestAnchorForTurn(nodes: FishboneNode[], turnIndex: number): FishboneNode | undefined {
  const reset = resetOfTurn(nodes, turnIndex)
  if (reset) return reset
  const turns = turnIndexesOf(nodes)
  const idx = turns.indexOf(turnIndex)
  if (idx <= 0) return nodes.find((n) => n.role === 'start')
  const prevTurn = turns[idx - 1]
  return waypointOfTurn(nodes, prevTurn) ?? nodes.find((n) => n.role === 'start')
}

/**
 * Structured filter with hit/context accounting and result ordering.
 *
 * - `ruled_out`: role==='ruled_out' only.
 * - `branch`: role==='detour' || role==='tangent' only (not support/ruled_out).
 * - `spine`: current AI-classified main units only; in facts-only main vs
 *   branch is never inferred, so it matches nothing (factsOnly keeps `all` and
 *   `error`; the UI disables this chip and explains why).
 * - `error`: structured tool errors (`errorCount>0` / tools isError) or failed
 *   structured edits (`failedEditCount>0`); never AI detour/tangent; works in
 *   facts-only. Group nodes match when any member has facts aggregated in.
 * - `all`: full skeleton under the level/facts visibility rules, original order.
 *
 * Specific filters ignore level folding for their hits (errors / ruled_out /
 * tangent are reachable at any level). Result order is:
 *   1. hits, by original order (never pushed down by distant ancestors);
 *   2. only the NEAREST necessary context, by original order: a hit branch's
 *      attachTo parent (trunk) plus the nearest anchor of the hit's turn (and
 *      of the parent's turn when it differs) — `resetOfTurn(t)` or the
 *      previous turn's single waypoint, or `start` for the first turn. Never
 *      the whole earlier waypoint/start chain; trunk hits only get their own
 *      nearest turn anchor;
 *   3. goal last, always.
 * `hitIds` / `orderedHitIds` follow the hit block order; `contextIds` follows
 * the context block order (including goal). Zero hits → minimal frame
 * `[start, goal]` when available, hitIds [], orderedHitIds [], hitCount 0.
 */
export function filterFishboneResult(
  nodes: FishboneNode[],
  filter: FishboneFilter,
  level: 'extreme' | 'high' | 'medium' | 'low',
  factsOnly: boolean,
): FishboneFilterResult {
  const ordered = [...nodes].sort((a, b) => a.order - b.order)
  const byId = new Map(ordered.map((n) => [n.id, n]))
  const hasAi = !factsOnly && nodes.some((n) => ['main','branch'].includes(fishbonePathKind(n)))
  const goalNodes = ordered.filter((n) => n.role === 'goal')

  if (filter === 'all') {
    const visible = ordered.filter((n) => isFishboneNodeVisibleAtLevel(n, level, factsOnly))
    const hitIds = visible.filter((n) => n.kind === 'unit').map((n) => n.id)
    const contextIds = visible.filter((n) => n.kind !== 'unit').map((n) => n.id)
    return { filter, nodes: visible, hitIds, orderedHitIds: [...hitIds], contextIds, hitCount: hitIds.length, hasAi }
  }

  const hits = ordered.filter((n) => matchesFilter(n, filter, factsOnly))
  const hitSet = new Set(hits.map((n) => n.id))
  const chosen = new Set<string>()
  if (hits.length === 0) {
    // Minimal frame only; the UI shows the empty-state copy + "查看全部" first.
    const start = ordered.find((n) => n.role === 'start')
    if (start) chosen.add(start.id)
  } else {
    for (const hit of hits) {
      chosen.add(hit.id)
      if (isBranchNode(hit) && hit.attachTo) {
        const parent = byId.get(hit.attachTo)
        if (parent) {
          chosen.add(parent.id)
        }
      }
      // Exactly one nearest anchor per hit (its own turn): resetOfTurn(t) or
      // the previous turn's single waypoint, or start for the first turn.
      const anchor = nearestAnchorForTurn(ordered, hit.turnIndex)
      if (anchor) chosen.add(anchor.id)
    }
  }
  // Hits first (original order), then nearest context ancestors (original
  // order), then goal(s) last. Hits are never displaced by deep ancestors.
  const hitNodes = ordered.filter((n) => hitSet.has(n.id))
  const contextNodes = ordered.filter((n) => chosen.has(n.id) && !hitSet.has(n.id) && n.role !== 'goal')
  const orderedHitIds = hitNodes.map((n) => n.id)
  const contextIds = [...contextNodes.map((n) => n.id), ...goalNodes.map((n) => n.id)]
  const resultNodes = [...hitNodes, ...contextNodes, ...goalNodes]
  let errorReview: ErrorReviewSummary | undefined
  if (filter === 'error') {
    const items = hitNodes.flatMap((n) => n.errorReview ?? [])
    const counts = errorReviewCountsOf(items, hitNodes.length)
    const actionIds = new Set(items.map((i) => i.unitId))
    errorReview = {
      actionCount: actionIds.size,
      errorCount: counts.errorCount,
      ...(counts.operationFailureCount?{operationFailureCount:counts.operationFailureCount}:{}),
      recovered: counts.recovered,
      unresolved: counts.unresolved,
      hits: hitNodes.length,
      items,
      heading: errorReviewHeading({
        actionCount: actionIds.size,
        errorCount: counts.errorCount,
        operationFailureCount:counts.operationFailureCount,
        recovered: counts.recovered,
        unresolved: counts.unresolved,
      }),
      factsOnly,
    }
  }
  return {
    filter, nodes: resultNodes,
    hitIds: orderedHitIds, orderedHitIds: [...orderedHitIds],
    contextIds, hitCount: orderedHitIds.length, hasAi,
    ...(errorReview ? { errorReview } : {}),
  }
}

/** Backwards-compatible wrapper: returns only the ordered result nodes. */
export function filterFishboneNodes(nodes: FishboneNode[], filter: FishboneFilter, level: 'extreme' | 'high' | 'medium' | 'low', factsOnly: boolean): FishboneNode[] {
  return filterFishboneResult(nodes, filter, level, factsOnly).nodes
}

export function fishboneSummary(nodes: FishboneNode[]): { trunk: number; branches: number; unclassified: number; groups: number; stepsWithErrors: number } {
  return {
    trunk: nodes.filter((n) => fishbonePathKind(n) === 'main').length,
    branches: nodes.filter((n) => fishbonePathKind(n) === 'branch').length,
    unclassified: nodes.filter((n) => fishbonePathKind(n) === 'chronology').length,
    groups: nodes.filter((n) => n.kind === 'unit' && n.isGroup).length,
    stepsWithErrors: nodes.filter((n) => n.kind === 'unit' && nodeHasStructuredError(n)).length,
  }
}

// Re-export the pure view-model helpers so callers can import the whole
// fishbone concept from one place. Runtime dependency is one-way:
// fishbone.ts -> fishboneView.ts (fishboneView only type-imports this file).
export {
  FISHBONE_OVERVIEW_LABEL,
  FISHBONE_VIEW_IN_OVERVIEW_LABEL,
  FISHBONE_STATUS_LABELS,
  TOOL_CATEGORY_LABELS,
  branchFlag,
  branchGlyph,
  factResultLine,
  fishboneJumpTarget,
  fishboneNodeDetail,
  fishboneNodePresentation,
  foldedBranchCounts,
  foldedRuledOutCount,
  formatToolCategories,
  isFishboneNodeVisibleAtLevel,
  nodeHasStructuredError,
  fishboneErrorPresentation,
} from './fishboneView.ts'
export type {
  FishboneDetail, FishboneDetailMember, FishboneJumpTarget, FishbonePresentation,
  FishbonePresentationOptions, FoldedBranchCounts,
} from './fishboneView.ts'
