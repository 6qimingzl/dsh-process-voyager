import {adjacentIncidents,incidentCaption} from './incidentBatch.ts'
import {isManagedStageGroup,admissibleStagePair,adjacentRoutineStage,routineStageCaption,type StageDisplayKind,type StageDisplayLink} from './presentationStages.ts'
import { observedResult, pathsForSentence, repeatsPublicGoal } from './summarizer/observations.ts'
import { fileOutcomeHeadline, safePublicTarget } from './fileOutcome.ts'
import {confirmedOperationReceipt,operationFailureOf} from './summarizer/receiptFacts.ts'
import {isPrivatePlaceholder,isPrivateTargetPath,publicTargetDisplay} from './privateTarget.ts'
import {privateProse,redactSecrets} from './redact.ts'
/**
 * Pure presentation logic for the Live ("实况") tab.
 *
 * Kept free of React so `node:test` can pin down the 4 compression levels,
 * facts-only de-duplication, AI grouping and the completed-turn summary.
 * All AI reads are gated: in facts-only mode (or when `unit.ai` is absent)
 * no AI field is read or returned, even if a stale `ai` object is present.
 */
import type {
  IntentUnit, ProcessAlert, RunStatus, SessionJourney, SummaryLevel, ToolActivity, TurnJourney, UnitBranchRole,
  WaypointSummary, RecoveryEvidenceRef, UnitRecoveryItem,
} from './types.ts'
import {
  basename, formatDuration, getToolExplicitRetryRefs, getToolRecoveryIdentity, normalizeOperationPath,
  sameExecutionScope, sameRecoveryOperation,
} from './facts.ts'
import { outcomeFromEndReason, type TurnOutcomeInfo } from './markdown.ts'
import {
  factNarrativeForTurn, factNarrativeForUnit, factNarrativeForUnits,
  safeNarrative, safeUnitNarrative, safeUnitsNarrative, unitAiList, unitHasFactEvidence,
} from './displayNarrative.ts'

const BRANCH_ROLES: ReadonlySet<UnitBranchRole> = new Set<UnitBranchRole>(['support', 'ruled_out', 'detour', 'tangent'])

/** Run statuses that mean a unit is still being worked on (never "completed"). */
const ACTIVE_UNIT_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>([
  'thinking', 'waiting_tool', 'waiting_background', 'retrying', 'waiting_user',
])

/* ---- B2: visible state for a stale waypoint ----------------------- */

export const WAYPOINT_STALE_NOTICE_AUTO = '有新答复，旧小结未覆盖（新解读覆盖后自动更新）'
export const WAYPOINT_STALE_NOTICE_HOLD = '有新答复，旧小结未覆盖（当前不会自动更新）'

export interface WaypointStaleOptions {
  factsOnly?: boolean
  /** Paused stops new AI requests, so no automatic update may be promised. */
  paused?: boolean
}

function isTurnJourney(value: TurnJourney | WaypointSummary): value is TurnJourney {
  return typeof (value as TurnJourney).turnId === 'string' && Array.isArray((value as TurnJourney).units)
}

/**
 * B2: one wording for "a new reply arrived after the old summary's coverage".
 * The flag is set by JourneyBuilder only when a verified final answer exists at
 * seq > coveredSeq, and cleared when a newer summary covers the answer. A turn
 * whose `finalAnswer` already proves coverage is never reported as stale
 * (defensive; journey clears the flag first).
 *
 * - normal: a covering re-summary will automatically update the interpretation;
 * - factsOnly / paused: no new AI requests, so never promise an auto update.
 */
export function waypointStaleNotice(
  turnOrWaypoint: TurnJourney | WaypointSummary,
  options: WaypointStaleOptions = {},
): string | undefined {
  const turn = isTurnJourney(turnOrWaypoint) ? turnOrWaypoint : undefined
  const wp = turn ? turn.waypoint : (turnOrWaypoint as WaypointSummary)
  if (!wp || wp.stale !== true) return undefined
  if (turn && turn.finalAnswer?.present === true) {
    const answerSeq = turn.finalAnswer.seq
    if (typeof answerSeq === 'number' && typeof wp.coveredSeq === 'number' && wp.coveredSeq >= answerSeq) return undefined
  }
  return options.factsOnly === true || options.paused === true
    ? WAYPOINT_STALE_NOTICE_HOLD
    : WAYPOINT_STALE_NOTICE_AUTO
}

/** A unit is still active when it has no end time or carries a live status. */
export function isUnitOpen(unit: IntentUnit): boolean {
  return unit.endedAt === undefined || ACTIVE_UNIT_STATUSES.has(unit.status)
}

function uniqueStrings(list: Array<string | undefined | null>): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of list) {
    if (typeof raw !== 'string') continue
    const value = raw.trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return out
}

function cleanText(value: string | undefined | null): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Order used by the tool digest in the meta row. */
const TOOL_CATEGORY_ORDER: ToolActivity['intentCategory'][] = [
  'read', 'search', 'edit', 'test', 'build', 'command', 'web', 'subagent', 'ask_user', 'other',
]
const TOOL_CATEGORY_LABEL: Record<ToolActivity['intentCategory'], string> = {
  read: '读', search: '搜', edit: '改', test: '测', build: '构', command: '命令', web: '网', subagent: '代理', ask_user: '问', other: '其他',
}

/** `读4 · 改2 · 已返回 5/6` — the single home for returned/total in the meta row. */
export function toolDigest(tools: ToolActivity[]): string {
  if (tools.length === 0) return ''
  const counts: Partial<Record<ToolActivity['intentCategory'], number>> = {}
  for (const tool of tools) counts[tool.intentCategory] = (counts[tool.intentCategory] ?? 0) + 1
  const parts: string[] = []
  for (const key of TOOL_CATEGORY_ORDER) {
    const n = counts[key]
    if (n) parts.push(`${TOOL_CATEGORY_LABEL[key]}${n}`)
  }
  const returned = tools.filter((t) => t.endedAt !== undefined).length
  parts.push(`已返回 ${returned}/${tools.length}`)
  return parts.join(' · ')
}

/** Foreground calls with no reply in a prior step are historical gaps, not a stopwatch.
 * Background jobs, questions, approvals and delegated work can outlive their step. */
function currentCalls(unit:IntentUnit, tools:ToolActivity[]):ToolActivity[]{
  const last=unit.stepIds?.at(-1)
  const latest=tools.reduce((n,t)=>t.stepId===last?Math.max(n,t.seq):n,0)
  return tools.filter(t=>t.endedAt!==undefined||t.isBackground||t.approval?.pending||t.intentCategory==='subagent'||
    t.intentCategory==='ask_user'||(unit.endedAt===undefined||!['read','search','other','web'].includes(t.intentCategory))&&(!last||!t.stepId||t.stepId===last||t.seq>=latest))
}
function oldestOpenTool(tools: ToolActivity[]): ToolActivity | undefined {
  return tools.filter((t) => t.endedAt === undefined).sort((a, b) => a.startedAt - b.startedAt)[0]
}

function waitText(tools: ToolActivity[], now: number): string {
  const open = oldestOpenTool(tools)
  return open ? `等待 ${open.actionLabelZh} ${formatDuration(Math.max(0, now - open.startedAt))}` : ''
}

/* ====================================================================
 * A2 / A9 — linked recovery evidence
 *
 * An action (IntentUnit) is only a time range, not a causal link. A tool
 * error or failed edit is "recovered" only when a LATER explicit success
 * proves the same operation worked again:
 *   - within the same action: same structured operation identity (toolName +
 *     trusted same cwd + full normalized command, or full canonical arguments
 *     + strict target path) — never display briefs / targetSummary;
 *   - across actions of the SAME turn: only a reliable explicit retry link
 *     (different toolCallId, retryOf/retryOfToolCallId == failed callId)
 *     forwarded by the event adapter. Unrelated following successes never
 *     recover a failure; sessions/turns/topics are never matched across.
 * Failed edits require a later successful structured edit on the exact same
 * strict target path (case preserved, relative != absolute, no basename-only
 * match). Every failure is evaluated on its own, so one retry can never mask
 * another unresolved error. Partial recovery is reported as
 * `x 项已恢复，y 项待核查`, never as `已恢复`.
 *
 * Identity is in-memory only (facts.ts WeakMap). Raw command text, arguments,
 * cwd, env and digests are never persisted or returned here.
 * ==================================================================== */

export type { RecoveryEvidenceRef, UnitRecoveryItem } from './types.ts'

export interface UnitRecoverySummary {
  errors: number
  recovered: number
  unresolved: number
  /** `已恢复` | `x 项已恢复，y 项待核查`; undefined when nothing is recovered. */
  text?: string
  items: UnitRecoveryItem[]
}

/** Same-turn context for recovery evaluation (all tools of the turn are considered). */
export interface RecoveryContext {
  turn?: TurnJourney
  units?: IntentUnit[]
  tools?: ToolActivity[]
}

/** Optional v10 metadata; old snapshots lack it and use conservative source facts. */
interface SourceRecoveryItem extends UnitRecoveryItem {
  editTargetOutcome?: 'failed' | 'unconfirmed'
}
export interface TurnRecoveryLedgerItem extends SourceRecoveryItem {
  unitId: string
  unitFactTitle: string
  /** True only when the owning action ended completed (never open/failed/aborted). */
  unitCompleted: boolean
}

export interface TurnRecoveryLedger {
  errors: number
  recovered: number
  unresolved: number
  /** `已恢复` | `x 项已恢复，y 项待核查`; undefined when nothing is recovered. */
  note?: string
  items: TurnRecoveryLedgerItem[]
}

export interface RecoveryEvidenceMatch {
  unitId: string
  unitFactTitle: string
  item: TurnRecoveryLedgerItem
  /** Failed tool record, when mapped to an observed call (for "open failure"). */
  errorTool?: ToolActivity
  /** Successful evidence tool records (for "open evidence"). */
  evidenceTools: ToolActivity[]
}

function recoveryLabel(raw: string | undefined | null, max = 80): string {
  const clean = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : ''
  if (!clean) return ''
  // P023-A: public recovery labels never carry a raw private path. A
  // placeholder is display-only; legacy/cached raw private values become
  // generic text and are never used as a matching key.
  const safe = redactFocusSecrets(publicTargetDisplay(clean))
  return safe.length > max ? `${safe.slice(0, Math.max(0, max - 1))}…` : safe
}

function recoveryToolEnded(tool: ToolActivity): boolean {
  return typeof tool.endedAt === 'number' && Number.isFinite(tool.endedAt)
}

function isStructuredEditCall(tool: ToolActivity): boolean {
  return tool.isStructuredFileEdit === true
}

/** A requested edit in its still-open owner is not an error incident.
 * A closed/interrupted owner, a returned/partial/failed receipt or an ambiguous
 * ownership never qualifies. The unit's legacy unconfirmed target aggregate
 * is derived from requests and cannot override these native lifecycle facts. */
function pendingLiveEditCalls(unit: IntentUnit, context?:RecoveryContext): Map<string,Set<string>> {
  const out = new Map<string,Set<string>>()
  const turn = context?.turn
  if (unit.endedAt !== undefined || !ACTIVE_UNIT_STATUSES.has(unit.status) ||
      (turn && (turn.endedAt !== undefined || turn.endRecorded === true || !!turn.endReason))) return out
  const tools=unit.tools ?? [], owners=new Map<string,number>()
  for (const t of tools) owners.set(t.toolCallId,(owners.get(t.toolCallId)??0)+1)
  for (const t of tools) {
    if (!isStructuredEditCall(t) || t.editOutcome !== 'pending' || t.endedAt !== undefined || t.resultSeq !== undefined ||
        t.isError === true || t.errorCode || t.statusOnly || t.commandReceipt || t.failedEditedPaths?.length || t.confirmedEditedPaths?.length ||
        owners.get(t.toolCallId)!==1 || !unit.toolCallIds?.includes(t.toolCallId) || !unit.stepIds?.includes(t.stepId) ||
        t.sessionId!==unit.sessionId || t.turnId!==unit.turnId || (t.unitId!==undefined && t.unitId!==unit.unitId)) continue
    const targets=(t.editedPaths?.length?t.editedPaths:t.targetPath?[t.targetPath]:[]).map(normalizeOperationPath).filter(Boolean)
    out.set(t.toolCallId,new Set(targets))
  }
  return out
}
/** A legacy aggregate may mix requests and unresolved edits. Only remove
 * a pending-only target, not a target also requested by a separate returned
 * or ambiguously finished edit. The per-call ledger remains authoritative. */
function pendingOnlyEditTargets(unit:IntentUnit,pending:ReadonlyMap<string,Set<string>>):Set<string>{
  const paths=new Set([...pending.values()].flatMap(targets=>[...targets]))
  if(paths.size)for(const t of unit.tools??[]) {
    if(!isStructuredEditCall(t)||pending.has(t.toolCallId)||t.editOutcome==='success')continue
    for(const path of t.editedPaths?.length?t.editedPaths:t.targetPath?[t.targetPath]:[])paths.delete(normalizeOperationPath(path))
  }
  return paths
}
export function unconfirmedEditReviewTargets(unit:IntentUnit,context?:RecoveryContext):string[]{
  const pendingOnly=pendingOnlyEditTargets(unit,pendingLiveEditCalls(unit,context))
  return (unit.unconfirmedEditTargets??[]).filter(path=>!pendingOnly.has(normalizeOperationPath(path)))
}
/** A structured edit call that ended as failed/partial (or with a tool error). */
function isFailedStructuredEditCall(tool: ToolActivity): boolean {
  if (!isStructuredEditCall(tool) || !recoveryToolEnded(tool)) return false
  if (tool.editOutcome === 'failed' || (tool.editOutcome === 'partial' && (tool.failedEditedPaths?.length ?? 0) > 0)) return true
  return tool.isError === true
}

/** Strict target path keys (case preserved; Windows drive/slashes normalized). */
function failedEditPathsOf(tool: ToolActivity): string[] {
  const raw = (tool.failedEditedPaths && tool.failedEditedPaths.length > 0)
    ? tool.failedEditedPaths
    : ((tool.editedPaths && tool.editedPaths.length > 0)
      ? tool.editedPaths
      : (tool.targetPath ? [tool.targetPath] : []))
  return uniqueStrings(raw.map((p) => normalizeOperationPath(p)).filter(Boolean))
}

/** Strict target path keys a structured edit call explicitly confirmed. */
function confirmedEditPathsOf(tool: ToolActivity): string[] {
  if (!isStructuredEditCall(tool) || !recoveryToolEnded(tool)) return []
  if (tool.isError !== false || tool.editOutcome !== 'success') return []
  const raw = (tool.confirmedEditedPaths && tool.confirmedEditedPaths.length > 0)
    ? tool.confirmedEditedPaths
    : ((tool.editedPaths && tool.editedPaths.length > 0)
      ? tool.editedPaths
      : (tool.targetPath ? [tool.targetPath] : []))
  // A placeholder is never a real target identity: it can never confirm or
  // recover a failed/unconfirmed target (live or from a historical cache).
  return uniqueStrings(raw.map((p) => normalizeOperationPath(p)).filter((p) => p && !isPrivatePlaceholder(p)))
}

/** This criterion is deliberately the same function as the host's evidence projection. */
const isExplicitRecoverySuccess = confirmedOperationReceipt

/** Runtime explicit retry link; requires a DIFFERENT candidate callId. */
function isExplicitRetryFor(evidence: ToolActivity, failure: ToolActivity): boolean {
  if (evidence === failure) return false
  const failedId = cleanText(failure.toolCallId)
  const evidenceId = cleanText(evidence.toolCallId)
  if (!failedId || !evidenceId || evidenceId === failedId) return false
  return getToolExplicitRetryRefs(evidence).includes(failedId)
}

/** Never link across sessions or turns (a new turn is also a topic boundary). */
function sameRecoveryBoundary(a: ToolActivity, b: ToolActivity): boolean {
  const as = cleanText(a.sessionId)
  const bs = cleanText(b.sessionId)
  if (as && bs && as !== bs) return false
  const at = cleanText(a.turnId)
  const bt = cleanText(b.turnId)
  if (at && bt && at !== bt) return false
  return sameExecutionScope(a, b)
}

function isLaterSuccessCandidate(candidate: ToolActivity, failure: ToolActivity, requireConfirmed=true): boolean {
  if (candidate === failure) return false
  const failedId = cleanText(failure.toolCallId)
  const candidateId = cleanText(candidate.toolCallId)
  // Duplicate delivery of the same call record can never be a retry candidate.
  if (failedId && candidateId && failedId === candidateId) return false
  if (requireConfirmed && !isExplicitRecoverySuccess(candidate)) return false
  return startsAfterResult(candidate, failure)
}

/**
 * Result and call can share a millisecond, or arrive out of wall-clock order.
 * Never credit an already in-flight sibling or an unsettled edit. When both
 * persistent positions are present their order is authoritative.
 */
function startsAfterResult(candidate: ToolActivity, source: ToolActivity): boolean {
  if (!recoveryToolEnded(source) || !Number.isFinite(candidate.startedAt) || candidate.startedAt < source.endedAt!) return false
  if (Number.isFinite(source.resultSeq) && Number.isFinite(candidate.seq)) return candidate.seq > source.resultSeq!
  return candidate.startedAt > source.endedAt!
}

function recoveryEvidenceRef(tool: ToolActivity): RecoveryEvidenceRef {
  const ref: RecoveryEvidenceRef = { toolCallId: tool.toolCallId }
  if (typeof tool.seq === 'number' && Number.isFinite(tool.seq)) ref.seq = tool.seq
  if (cleanText(tool.stepId)) ref.stepId = tool.stepId
  if (typeof tool.startedAt === 'number' && Number.isFinite(tool.startedAt)) ref.startedAt = tool.startedAt
  if (typeof tool.endedAt === 'number' && Number.isFinite(tool.endedAt)) ref.endedAt = tool.endedAt
  return ref
}

function failureLocation(tool: ToolActivity | undefined): Partial<UnitRecoveryItem> {
  if (!tool) return {}
  const out: Partial<UnitRecoveryItem> = {}
  if (typeof tool.seq === 'number' && Number.isFinite(tool.seq)) out.errorSeq = tool.seq
  if (cleanText(tool.stepId)) out.errorStepId = tool.stepId
  if (typeof tool.startedAt === 'number' && Number.isFinite(tool.startedAt)) out.errorStartedAt = tool.startedAt
  if (typeof tool.endedAt === 'number' && Number.isFinite(tool.endedAt)) out.errorEndedAt = tool.endedAt
  return out
}

function cloneRecoveryItems(items: readonly UnitRecoveryItem[]): UnitRecoveryItem[] {
  return items.map((item) => ({
    ...item,
    ...(item.neutralRetry?{neutralRetry:{...item.neutralRetry}}:{}),
    evidenceToolCallIds: [...item.evidenceToolCallIds],
    ...(item.evidence ? { evidence: item.evidence.map((ref) => ({ ...ref })) } : {}),
  }))
}

/** Tools of other actions in the SAME turn/session (cross-action evidence pool). */
function externalRecoveryTools(unit: IntentUnit, context?: RecoveryContext): ToolActivity[] {
  if (!context) return []
  const own = new Set(unit.tools ?? [])
  const out: ToolActivity[] = []
  const seen = new Set<ToolActivity>(own)
  const units = context.turn?.units ?? context.units ?? []
  const add = (tool: ToolActivity) => {
    if (!tool || seen.has(tool)) return
    seen.add(tool)
    out.push(tool)
  }
  for (const other of units) {
    if (other === unit) continue
    for (const tool of other.tools ?? []) add(tool)
  }
  for (const tool of context.tools ?? []) add(tool)
  return out
}

interface LinkedEvidence { tool: ToolActivity; link: 'explicit_retry' | 'same_action' }

function addLinkedEvidence(list: LinkedEvidence[], tool: ToolActivity, link: LinkedEvidence['link']): void {
  const existing = list.find((entry) => entry.tool.toolCallId === tool.toolCallId)
  if (existing) {
    // Explicit retry is the stronger, reliable relation; keep it when both apply.
    if (link === 'explicit_retry' && existing.link !== 'explicit_retry') existing.link = 'explicit_retry'
    return
  }
  list.push({ tool, link })
}

/**
 * Evidence for one tool-error item. Same-action candidates must match the
 * structured operation identity; candidates from another action of the same
 * turn count only with a reliable explicit retry reference.
 */
function toolErrorEvidence(failure: ToolActivity, actionTools: ToolActivity[], externalTools: ToolActivity[], requireConfirmed=true): LinkedEvidence[] {
  const out: LinkedEvidence[] = []
  for (const candidate of actionTools) {
    if (!isLaterSuccessCandidate(candidate, failure,requireConfirmed)) continue
    if (!sameRecoveryBoundary(candidate, failure)) continue
    if (isExplicitRetryFor(candidate, failure)) {
      addLinkedEvidence(out, candidate, 'explicit_retry')
    } else if (sameRecoveryOperation(candidate, failure)) {
      addLinkedEvidence(out, candidate, 'same_action')
    }
  }
  for (const candidate of externalTools) {
    if (!isLaterSuccessCandidate(candidate, failure,requireConfirmed)) continue
    if (!sameRecoveryBoundary(candidate, failure)) continue
    // Cross-action: ONLY a reliable explicit retry link, never mere same operation.
    if (isExplicitRetryFor(candidate, failure)) addLinkedEvidence(out, candidate, 'explicit_retry')
  }
  return out
}

/**
 * Evidence for one failed/unconfirmed edit target among the SAME action.
 * Anchor: latest failure for this target (or the action start for unconfirmed
 * targets). Candidates must explicitly confirm the exact strict target path.
 */
function sameActionEditEvidence(
  targetKey: string,
  failingForTarget: ToolActivity[],
  actionTools: ToolActivity[],
  unit: IntentUnit,
  explicitOnly: boolean,
  externalTools: ToolActivity[] = [],
): LinkedEvidence[] {
  let anchor: number | undefined
  if (failingForTarget.length > 0) {
    anchor = Math.max(...failingForTarget.map((t) => t.endedAt as number))
  } else if (typeof unit.startedAt === 'number' && Number.isFinite(unit.startedAt)) {
    anchor = unit.startedAt
  }
  const failingCallIds = new Set(failingForTarget.map((t) => cleanText(t.toolCallId)).filter(Boolean))
  const out: LinkedEvidence[] = []
  for (const candidate of actionTools) {
    if (failingForTarget.includes(candidate)) continue
    const candidateId = cleanText(candidate.toolCallId)
    if (candidateId && failingCallIds.has(candidateId)) continue
    if (!confirmedEditPathsOf(candidate).includes(targetKey)) continue
    const startedAt = typeof candidate.startedAt === 'number' && Number.isFinite(candidate.startedAt) ? candidate.startedAt : -Infinity
    if (anchor !== undefined && startedAt < anchor) continue
    if (failingForTarget.some(f => !startsAfterResult(candidate, f))) continue
    if (!sameRecoveryBoundary(candidate, failingForTarget[0] ?? candidate)) continue
    const explicit = failingForTarget.some((failure) => isExplicitRetryFor(candidate, failure))
    if (explicitOnly && !explicit) continue
    addLinkedEvidence(out, candidate, explicit ? 'explicit_retry' : 'same_action')
  }
  for (const candidate of externalTools) {
    if (!isStructuredEditCall(candidate)) continue
    if (!confirmedEditPathsOf(candidate).includes(targetKey)) continue
    const startedAt = typeof candidate.startedAt === 'number' && Number.isFinite(candidate.startedAt) ? candidate.startedAt : -Infinity
    if (anchor !== undefined && startedAt < anchor) continue
    if (failingForTarget.some(f => !startsAfterResult(candidate, f))) continue
    const matchesFailure = failingForTarget.some((failure) => isExplicitRetryFor(candidate, failure))
    if (!matchesFailure) continue
    if (!sameRecoveryBoundary(candidate, failingForTarget[0] ?? candidate)) continue
    addLinkedEvidence(out, candidate, 'explicit_retry')
  }
  return out
}

function recoveryCounts(items: UnitRecoveryItem[]): { errors: number; recovered: number; unresolved: number } {
  const errors = items.length
  const recovered = items.filter((item) => item.recovered).length
  return { errors, recovered, unresolved: errors - recovered }
}

// Scoped to a single synchronous pass. Index only explicit references. The
// existing validators still check timestamps, boundaries, targets and receipts.
// Never retain a turn or its hidden retry metadata between snapshots.
function turnRetryLookup(turn: TurnJourney) {
  let index: Map<string, ToolActivity[]> | undefined
  return (unit: IntentUnit, failure: ToolActivity): ToolActivity[] => {
    const id = cleanText(failure.toolCallId)
    if (!id) return []
    if (!index) {
      index = new Map()
      const seen = new Set<ToolActivity>()
      for (const other of turn.units ?? []) {
        for (const tool of other.tools ?? []) {
          if (!tool || seen.has(tool)) continue
          seen.add(tool)
          for (const ref of getToolExplicitRetryRefs(tool)) {
            const candidates = index.get(ref)
            if (candidates) candidates.push(tool)
            else index.set(ref, [tool])
          }
        }
      }
    }
    // Preserve encounter order and identity-based (not call-id) exclusion.
    return index.get(id)?.filter(candidate => !unit.tools?.includes(candidate)) ?? []
  }
}

type RetryLookup = ReturnType<typeof turnRetryLookup>

/**
 * Fresh structured recovery items for one action (optionally with same-turn
 * context for explicit-retry links across actions). Never reads display briefs.
 */
function computeRecoveryItems(unit: IntentUnit, context?: RecoveryContext, lookup?: RetryLookup): UnitRecoveryItem[] {
  const tools = unit.tools ?? []
  // Cross-action recovery is meaningful only for failures. A successful
  // unit must not scan the entire turn to construct an unused candidate list.
  let external:ToolActivity[]|undefined
  const recoveryCandidates = (failure: ToolActivity) => lookup ? lookup(unit, failure)
    : (external ??= externalRecoveryTools(unit, context))
  const items: SourceRecoveryItem[] = []

  // ---- tool errors (structured edit failures become failed_edit items) ----
  const isEditFailureCall = (t: ToolActivity) => isFailedStructuredEditCall(t) || (isStructuredEditCall(t) && t.isError === true)
  const observedErrorTools = tools.filter((t) => recoveryToolEnded(t) && (t.isError === true || !!operationFailureOf(t)))
  const failingEditTools = tools.filter(isEditFailureCall)
  for (const failure of observedErrorTools) {
    if (isEditFailureCall(failure)) continue
    const related = toolErrorEvidence(failure,tools,recoveryCandidates(failure),false)
    const evidence = related.filter(entry=>confirmedOperationReceipt(entry.tool))
    const trace = evidence.length?undefined:related.filter(entry=>entry.tool.toolCallId).sort((a,b)=>(b.tool.seq??b.tool.startedAt)-(a.tool.seq??a.tool.startedAt))[0]?.tool
    const label = recoveryLabel(cleanText(failure.targetPath) || cleanText(failure.targetSummary))
    const first = evidence[0]
    items.push({
      ...(cleanText(failure.toolCallId) ? { errorToolCallId: failure.toolCallId } : {}),
      ...failureLocation(failure),
      kind: 'tool_error',
      ...(failure.isError!==true&&operationFailureOf(failure)?{operationFailure:operationFailureOf(failure)}:{}),
      ...(label ? { target: label } : {}),
      recovered: evidence.length > 0,
      ...(evidence.length?{recoveryReceiptVersion:1 as const}:{}),
      ...(trace?{neutralRetry:{unitId:trace.unitId??unit.unitId,toolCallId:trace.toolCallId}}:{}),
      evidenceToolCallIds: evidence.map((entry) => entry.tool.toolCallId),
      ...(evidence.length > 0 ? {
        evidence: evidence.map((entry) => recoveryEvidenceRef(entry.tool)),
        link: first.link,
      } : {}),
    })
  }
  const declaredErrorCount = Math.max(0, Math.floor(Number(unit.errorCount ?? 0) || 0))
  const nonErrorEditFailures = failingEditTools.filter((t) => t.isError !== true).length
  const extraObservedErrors = Math.max(0, declaredErrorCount - observedErrorTools.filter(t=>t.isError===true).length - nonErrorEditFailures)
  for (let i = 0; i < extraObservedErrors; i++) {
    items.push({ kind: 'tool_error', recovered: false, evidenceToolCallIds: [] })
  }

  // Each edit incident belongs to a (call, target), not a unit-wide filename.
  // Keep unknown results even when a *parallel* call updated the same path.
  const coveredFailed = new Set<string>(), coveredUnknown = new Set<string>()
  const pending = pendingLiveEditCalls(unit,context)
  const pendingTargets = pendingOnlyEditTargets(unit,pending)
  const seen = new Set<string>()
  const emit = (raw: string, tool?: ToolActivity, failed = true) => {
    // Placeholders are display-only: blank match key so they are never used
    // for cross-call evidence matching, while distinct placeholders still
    // produce distinct ledger items/counts.
    const placeholder = isPrivatePlaceholder(raw)
    const key = placeholder ? '' : normalizeOperationPath(raw)
    const display = placeholder ? raw : (recoveryLabel(raw) || normalizeOperationPath(raw))
    const id = JSON.stringify([tool?.toolCallId ?? null, key || display, failed])
    if (seen.has(id)) return
    seen.add(id)
    if (raw) (failed ? coveredFailed : coveredUnknown).add(placeholder ? raw : key)
    // No source result/target: there is no evidence that a later call retried it.
    const evidence = key && tool && recoveryToolEnded(tool)
      ? sameActionEditEvidence(key, [tool], tools, unit, false, recoveryCandidates(tool)) : []
    items.push({
      kind: 'failed_edit', editTargetOutcome: failed ? 'failed' : 'unconfirmed', ...(display ? { target: display } : {}),
      ...(tool ? { errorToolCallId: tool.toolCallId, ...failureLocation(tool) } : {}),
      recovered: evidence.length > 0, evidenceToolCallIds: evidence.map(e => e.tool.toolCallId),
      ...(evidence.length ? { evidence: evidence.map(e => recoveryEvidenceRef(e.tool)), link:evidence[0].link } : {}),
    })
  }
  for (const t of tools) {
    if (!isStructuredEditCall(t) || pending.has(t.toolCallId)) continue
    const requested = uniqueStrings((t.editedPaths?.length ? t.editedPaths : t.targetPath ? [t.targetPath] : [])
      .map(normalizeOperationPath).filter(Boolean))
    const failed = isEditFailureCall(t) ? failedEditPathsOf(t) : []
    // Partial edits can confirm their *own* returned targets, but are not a successful later retry.
    const confirmed = t.editOutcome === 'partial' ? uniqueStrings((t.confirmedEditedPaths ?? []).map(normalizeOperationPath).filter(Boolean)) : confirmedEditPathsOf(t)
    for (const target of failed) emit(target, t)
    if (isEditFailureCall(t) && !failed.length) emit('', t)
    if (t.editOutcome === 'unknown' || t.editOutcome === 'pending' || t.editOutcome === 'partial' || t.editOutcome === 'failed') {
      for (const target of requested) {
        if (!failed.includes(target) && !confirmed.includes(target)) emit(target, t, false)
      }
    }
  }
  // Aggregate-only legacy snapshots: never invent an original call or link it
  // to a random sibling. Preserve unresolved targetless counts if present.
  for (const path of unit.failedEditTargets ?? []) if (!coveredFailed.has(normalizeOperationPath(path))) emit(path)
  for (const path of unit.unconfirmedEditTargets ?? []) {
    const key = normalizeOperationPath(path)
    if (key && !coveredFailed.has(key) && !coveredUnknown.has(key) && !pendingTargets.has(key)) emit(path, undefined, false)
  }
  const declaredEditFailures = Math.max(0, Math.floor(Number(unit.editFailureCount ?? 0) || 0))
  const knownFailures = failingEditTools.length + (unit.failedEditTargets ?? []).filter(path =>
    !failingEditTools.some(t => failedEditPathsOf(t).includes(normalizeOperationPath(path)))).length
  for (let n = knownFailures; n < declaredEditFailures; ++n)
    items.push({ kind: 'failed_edit', recovered:false, evidenceToolCallIds:[] })
  return items
}

function summarizeRecoveryItems(unit: IntentUnit, items: UnitRecoveryItem[]): UnitRecoverySummary {
  const { errors, recovered, unresolved } = recoveryCounts(items)
  const completed = !isUnitOpen(unit) && unit.status === 'completed'
  let text: string | undefined
  if (completed && errors > 0) {
    if (recovered > 0 && unresolved === 0) text = '已恢复'
    else if (recovered > 0 && unresolved > 0) text = `${recovered} 项已恢复，${unresolved} 项待核查`
  }
  return { errors, recovered, unresolved, text, items }
}

/**
 * Attached (`unit.recoveryEvidence`) facts are the JSON-transport fallback:
 * the client cannot see in-memory identities, so the snapshot carries the
 * already-derived ids/labels/booleans. When identities are present (host-side
 * snapshot / live state / tests), recovery is recomputed from the same source.
 */
function recoveryItemsFor(unit: IntentUnit, context?: RecoveryContext, lookup?: RetryLookup): UnitRecoveryItem[] {
  const attached = Array.isArray(unit.recoveryEvidence) ? unit.recoveryEvidence : undefined
  const unitHasIdentity = (unit.tools ?? []).some((tool) => getToolRecoveryIdentity(tool) !== undefined)
  // With an explicit same-turn context, live identities give the freshest
  // ledger. Without context, attached snapshot facts already include any
  // cross-action explicit-retry linkage (and survive JSON transport).
  if (context && unitHasIdentity) return computeRecoveryItems(unit, context, lookup)
  if (attached) {
    // Old live snapshots may have called a still-open write an unconfirmed
    // incident. Remove only its exact evidence-free, explicitly unconfirmed
    // item. Never discard historical/settled failures or linked recovery facts.
    const pending=pendingLiveEditCalls(unit,context)
    const copied=cloneRecoveryItems(attached).filter(item=>{
      if(item.kind!=='failed_edit'||item.editTargetOutcome!=='unconfirmed'||!item.errorToolCallId||
         item.recovered||item.evidenceToolCallIds.length||item.evidence?.length||item.errorEndedAt!==undefined)return true
      const paths=pending.get(item.errorToolCallId),key=item.target&&normalizeOperationPath(item.target)
      return !paths||!key||!paths.has(key)
    })
    const all = copied.some(item => item.recovered && item.kind === 'tool_error') ? (context?.turn?.units??context?.units??[unit]).flatMap(u=>(u.tools??[]).map(t=>({u,t}))) : []
    // A legacy serialized attachment may predate operation-failure facts.
    // Supplement only the exact failed receipt in this own unit, never infer
    // a linked recovery when structured identities are unavailable.
    for(const t of unit.tools??[]){const op=operationFailureOf(t);if(op&&t.isError!==true&&!copied.some(i=>i.errorToolCallId===t.toolCallId))copied.push({kind:'tool_error',errorToolCallId:t.toolCallId,...failureLocation(t),operationFailure:op,recovered:false,evidenceToolCallIds:[]})}
    return copied.map(item=>{
      // A historical cached failed-edit item whose target is a placeholder (or
      // a legacy raw private name) can never be matched/recovered as a real
      // target from public data alone.
      if(item.recovered&&item.kind==='failed_edit'&&(isPrivatePlaceholder(item.target)||(item.target&&isPrivateTargetPath(item.target))))
        return {...item,recovered:false,evidenceToolCallIds:[],evidence:[],link:undefined}
      if(!item.recovered||item.kind!=='tool_error')return item
      const exact=all.filter(x=>item.evidenceToolCallIds.includes(x.t.toolCallId)&&x.u.turnId===unit.turnId&&x.u.sessionId===unit.sessionId)
      if(!exact.length)return item.recoveryReceiptVersion===1?item:{...item,recovered:false,evidenceToolCallIds:[],evidence:[],link:undefined} // fail closed on an unresolvable, pre-versioned cache proof
      const good=exact.filter(x=>confirmedOperationReceipt(x.t))
      if(good.length===exact.length)return item
      const ids=good.map(x=>x.t.toolCallId),last=exact.at(-1)!
      return {...item,recovered:ids.length>0,evidenceToolCallIds:ids,evidence:item.evidence?.filter(e=>ids.includes(e.toolCallId)),...(!ids.length?{neutralRetry:{unitId:last.u.unitId,toolCallId:last.t.toolCallId}}:{})}
    })
  }
  return computeRecoveryItems(unit, context, lookup)
}

/**
 * Structured recovery facts for one action. Tool-error items and failed-edit
 * items are computed separately; a failed structured edit call is represented
 * by its failed target(s), never double-counted as a tool error. Any
 * `errorCount`/`editFailureCount` not backed by an observed call becomes an
 * unresolved item, so an unknown failure can never disappear behind a retry.
 * `context` (e.g. `{ turn }`) enables cross-action explicit-retry links inside
 * the same turn; without it, attached snapshot facts or same-action evidence
 * are used.
 */
export function unitRecoverySummary(unit: IntentUnit, context?: RecoveryContext): UnitRecoverySummary {
  return summarizeRecoveryItems(unit, recoveryItemsFor(unit, context))
}

/** Per-failure items for one action (same source as unitRecoverySummary / ledger / Markdown). */
export function unitRecoveryItems(unit: IntentUnit, context?: RecoveryContext): UnitRecoveryItem[] {
  return recoveryItemsFor(unit, context)
}

/**
 * `已恢复` only when every error/failed-edit item has linked success
 * evidence; partial recovery -> `x 项已恢复，y 项待核查`; otherwise undefined.
 * Never claims recovery for open/failed/aborted actions.
 */
export function linkedRecoveryNote(unit: IntentUnit, context?: RecoveryContext): string | undefined {
  return unitRecoverySummary(unit, context).text
}

function aggregateRecoveryNote(units: IntentUnit[], allowAllClaim: boolean, context?: RecoveryContext): string | undefined {
  let recovered = 0
  let unresolved = 0
  for (const unit of units) {
    const summary = unitRecoverySummary(unit, context)
    const completed = !isUnitOpen(unit) && unit.status === 'completed'
    for (const item of summary.items) {
      if (item.recovered && completed) recovered += 1
      else unresolved += 1
    }
  }
  if (recovered === 0) return undefined
  if (unresolved === 0) return allowAllClaim ? '已恢复' : undefined
  return `${recovered} 项已恢复，${unresolved} 项待核查`
}

// Use this batch path when reading every action. Single-action callers
// retain the original independent scan for partial contexts.
export function* turnRecoveryEntries(turn: TurnJourney) {
  const lookup = turnRetryLookup(turn)
  for (const unit of turn.units ?? []) {
    yield { unit, unitItems: recoveryItemsFor(unit, { turn }, lookup) }
  }
}

/**
 * Turn-wide recovery ledger (same truth source for turn note, Markdown, live
 * cards, groups, history, fishbone and evidence). Cross-action recovery is
 * only possible through a reliable explicit retry link inside the same turn;
 * everything else must match within its own action.
 */
export function turnRecoveryLedger(turn: TurnJourney, fallbackStatus?: RunStatus): TurnRecoveryLedger {
  const outcome = completedOutcomeSummary(turn, fallbackStatus ? { fallbackStatus } : {})
  const items: TurnRecoveryLedgerItem[] = []
  for (const { unit, unitItems } of turnRecoveryEntries(turn)) {
    const completed = !isUnitOpen(unit) && unit.status === 'completed'
    for (const item of unitItems) {
      items.push({ ...item, unitId: unit.unitId, unitFactTitle: unit.factTitle, unitCompleted: completed })
    }
  }
  let recovered = 0
  let unresolved = 0
  for (const item of items) {
    if (item.recovered && item.unitCompleted) recovered += 1
    else unresolved += 1
  }
  const completedTurn = outcome.status === 'completed'
  let note: string | undefined
  if (recovered > 0) {
    if (unresolved === 0) note = completedTurn ? '已恢复' : undefined
    else note = `${recovered} 项已恢复，${unresolved} 项待核查`
  }
  return { errors: items.length, recovered, unresolved, ...(note ? { note } : {}), items }
}

/** Aggregate recovery note for a whole turn (shared by WaypointCard / Markdown). */
export function turnRecoveryNote(turn: TurnJourney, fallbackStatus?: RunStatus): string | undefined {
  return turnRecoveryLedger(turn, fallbackStatus).note
}

/**
 * Locate recovery ledger items by failed or evidence toolCallId — lets B's
 * fishbone/evidence/detail jump directly to the exact failed tool (even when
 * the failure is not the first item of a group) and its success evidence.
 */
export function recoveryEvidenceFor(turn: TurnJourney, toolCallId: string): RecoveryEvidenceMatch[] {
  const id = cleanText(toolCallId)
  if (!id) return []
  const ledger = turnRecoveryLedger(turn)
  const toolsById = new Map<string, ToolActivity>()
  for (const unit of turn.units ?? []) {
    for (const tool of unit.tools ?? []) {
      if (tool.toolCallId && !toolsById.has(tool.toolCallId)) toolsById.set(tool.toolCallId, tool)
    }
  }
  const out: RecoveryEvidenceMatch[] = []
  for (const item of ledger.items) {
    const isError = cleanText(item.errorToolCallId) === id
    const isEvidence = item.evidenceToolCallIds.includes(id)
    if (!isError && !isEvidence) continue
    out.push({
      unitId: item.unitId,
      unitFactTitle: item.unitFactTitle,
      item,
      ...(item.errorToolCallId && toolsById.has(item.errorToolCallId) ? { errorTool: toolsById.get(item.errorToolCallId) } : {}),
      evidenceTools: item.evidenceToolCallIds.map((x) => toolsById.get(x)).filter((x): x is ToolActivity => !!x),
    })
  }
  return out
}

/**
 * Called by `JourneyBuilder.snapshot()` after cloning: derive safe per-unit
 * recovery facts from the in-memory identities and attach them to the cloned
 * units so the serialized journey keeps a consistent recovery view on the
 * client. Only ids, safe target labels, booleans and sequence/step numbers are
 * attached — never raw commands, arguments, cwd, env or digests.
 */
export function attachTurnRecoveryFacts(turn: TurnJourney): void {
  const ledger = turnRecoveryLedger(turn)
  const byUnit = new Map<string, UnitRecoveryItem[]>()
  for (const item of ledger.items) {
    const { unitId, unitFactTitle: _title, unitCompleted: _completed, ...clean } = item
    const list = byUnit.get(unitId) ?? []
    list.push(clean)
    byUnit.set(unitId, list)
  }
  for (const unit of turn.units ?? []) {
    const items = byUnit.get(unit.unitId)
    if (items && items.length > 0) unit.recoveryEvidence = cloneRecoveryItems(items)
    else delete unit.recoveryEvidence
  }
}

export interface LiveUnitPresentation {
  /** Header title. In facts-only / no-AI mode this is always `unit.factTitle`. */
  title: string
  /** AI classification role; undefined whenever AI is not active (including facts-only). */
  role?: UnitBranchRole
  /** AI classification rationale (detail-only); undefined unless AI is active. */
  roleReason?: string
  isDirectionChange: boolean
  /** One-line summary under the title; '' means nothing to render. Never duplicates digest counts. */
  summary: string
  summaryIsAi: boolean
  /** Whether the meta row renders `toolDigest` (medium/low only, exactly once). */
  showToolDigest: boolean
  toolDigest: string
  /** AI low points for the expanded detail; always [] in facts-only / no-AI mode. */
  lowPoints: string[]
  /** Whether expanded tool rows may show `argumentsBrief` (low level only). */
  showToolArguments: boolean
  // ---- status / error semantics shared with the reworked live cards ----
  /** Still running (open end time or live status) when rendered. */
  activeNow: boolean
  /** True only for a current, unresolved confirmation on the active turn. */
  pendingNow: boolean
  /** Tool errors are historical facts: always `工具报错 N`, never mixed with AI failures. */
  errorCount: number
  errorBadge: string
  /** `已继续` when a finished unit had tool errors but still completed. */
  recoveryNote: string | undefined
  /** Neutral historical note; never a warning badge. Empty for current pending prompts. */
  waitNote: string
}

/**
 * 4 compression levels, as decided in plan v3.1 §3.3:
 *
 * AI mode:
 *   extreme -> title + role only (lowPoints/tools remain available when expanded)
 *   high    -> title + highSummary
 *   medium  -> title + mediumSummary + tool digest (meta row) + tool action list
 *   low     -> title + mediumSummary + lowPoints + tool arguments/result (expanded)
 *
 * Facts-only / no-AI mode (all `unit.ai` fields ignored):
 *   extreme -> fact title only
 *   high    -> fact title + returned/wait status + changed-file count (no digest)
 *   medium  -> fact title + wait/file summary + tool digest/duration in meta
 *   low     -> same as medium; expanded tool rows add arguments/result
 *
 * `已返回 k/n` is printed at most once: in the high summary, or inside the
 * medium/low tool digest — never both.
 */
export function liveUnitPresentation(
  unit: IntentUnit,
  level: SummaryLevel,
  factsOnly: boolean,
  now: number,
  options: { pendingNow?: boolean } = {},
): LiveUnitPresentation {
  const tools = unit.tools ?? []
  const digest = toolDigest(tools)
  const showDigest = (level === 'medium' || level === 'low') && digest !== ''
  const ai = factsOnly ? undefined : unit.ai
  const activeNow = isUnitOpen(unit)
  const pendingNow = options.pendingNow === true && activeNow
  const facts = {
    activeNow,
    pendingNow,
    errorCount: unit.errorCount,
    errorBadge: unit.errorCount > 0 ? `工具报错 ${unit.errorCount}` : '',
    recoveryNote: linkedRecoveryNote(unit),
    waitNote: unit.hasUserWait && !pendingNow ? '曾请求确认' : '',
  }

  if (ai) {
    const safeExt = safeUnitNarrative(ai.extremeTitle, unit)
    const safeHigh = safeUnitNarrative(ai.highSummary, unit)
    const safeMed = safeUnitNarrative(ai.mediumSummary, unit)
    let summary = ''
    let summaryIsAi = false
    if (level === 'high') summary = safeHigh
    else if (level === 'medium' || level === 'low') summary = safeMed || safeHigh
    if (summary) summaryIsAi = true
    // Rejected cached prose falls back to this action's own deterministic facts
    // instead of leaving an empty body; valid old summaries pass unchanged.
    if (!summary && level !== 'extreme' && (ai.highSummary || ai.mediumSummary || ai.extremeTitle) && unitHasFactEvidence(unit)) {
      summary = factNarrativeForUnit(unit).highSummary
    }
    return {
      title: safeExt || unit.factTitle,
      role: ai.role === 'unclassified' ? undefined : ai.role,
      roleReason: safeUnitNarrative(ai.roleReason, unit) || undefined,
      isDirectionChange: ai.isDirectionChange === true,
      summary,
      summaryIsAi,
      showToolDigest: showDigest,
      // Only surface the digest when this level actually renders it; avoids
      // carrying a second copy of `已返回 k/n` in the presentation object.
      toolDigest: showDigest ? digest : '',
      lowPoints: Array.isArray(ai.lowPoints) ? unitAiList(ai.lowPoints, unit) : [],
      showToolArguments: level === 'low',
      ...facts,
    }
  }

  // Facts-only or a unit without AI: deterministic facts only.
  const returned = tools.filter((t) => t.endedAt !== undefined).length
  const wait = waitText(tools, now)
  const files = unit.fileChanges.length
  const bits: string[] = []
  if (level === 'high') {
    if (tools.length > 0) bits.push(`已返回 ${returned}/${tools.length}`)
    else bits.push(unit.endedAt ? '已完成' : '进行中')
    if (wait) bits.push(wait)
    if (files > 0) bits.push(`改 ${files} 文件`)
  } else if (level === 'medium' || level === 'low') {
    // The digest in the meta row already carries `已返回 k/n`; keep it out of the summary.
    if (wait) bits.push(wait)
    if (files > 0) bits.push(`改 ${files} 文件`)
  }
  return {
    title: unit.factTitle,
    role: undefined,
    roleReason: undefined,
    isDirectionChange: false,
    summary: bits.join(' · '),
    summaryIsAi: false,
    showToolDigest: showDigest,
    toolDigest: showDigest ? digest : '',
    lowPoints: [],
    showToolArguments: level === 'low',
    ...facts,
  }
}

/**
 * Extreme level only shows key/error/waiting/repeated-edit/active units plus
 * (in AI mode) spine milestones. Non-extreme levels show every unit.
 */
export function visibleUnitsForLevel(
  units: IntentUnit[],
  level: SummaryLevel,
  journey: Pick<SessionJourney, 'activeUnitId'>,
  factsOnly: boolean,
): IntentUnit[] {
  if (level !== 'extreme') return units
  const activeId = journey.activeUnitId
  // A current action must never disappear from the extreme view: include the
  // active unit, any unit with an open tool, and every error/failed-edit/high
  // importance unit. Deterministic facts only; no AI role is ever inferred.
  const deterministicKey = (u: IntentUnit): boolean =>
    u.importance === 'high' ||
    u.errorCount > 0 ||
    u.hasUserWait ||
    Object.keys(u.repeatedEditFiles).length > 0 ||
    (u.editFailureCount ?? 0) > 0 ||
    (u.failedEditTargets?.length ?? 0) > 0 ||
    (u.unconfirmedEditTargets?.length ?? 0) > 0 ||
    (u.tools ?? []).some((t) => t.endedAt === undefined)
  if (factsOnly || !units.some((u) => !!u.ai)) {
    const set = new Set(units.filter(deterministicKey).map((u) => u.unitId))
    if (activeId && units.some((u) => u.unitId === activeId)) set.add(activeId)
    // A restored log can lack activeUnitId; the latest still-open unit is the active action.
    for (const u of units) if (u.endedAt === undefined && (u.tools ?? []).some((t) => t.endedAt === undefined)) set.add(u.unitId)
    const lastOpen = units[units.length - 1]
    if (!activeId && lastOpen && isUnitOpen(lastOpen)) set.add(lastOpen.unitId)
    if (set.size === 0 && units.length > 0) set.add(units[units.length - 1].unitId)
    return units.filter((u) => set.has(u.unitId))
  }
  const core = units.filter((u) => u.ai?.role === 'spine')
  const chosen = new Set<IntentUnit>()
  for (const u of units) {
    if (core.includes(u) || deterministicKey(u)) chosen.add(u)
    if (u.ai?.role === 'spine') chosen.add(u)
  }
  if (activeId) {
    const active = units.find((u) => u.unitId === activeId)
    if (active) chosen.add(active)
  }
  const lastAi = units[units.length - 1]
  if (!activeId && lastAi && isUnitOpen(lastAi)) chosen.add(lastAi)
  if (chosen.size === 0) {
    const last = units[units.length - 1]
    return last ? [last] : []
  }
  return units.filter((u) => chosen.has(u))
}

export interface LiveUnitGroup {
  incidentBatch?:true
  displayStage?:StageDisplayKind
  /** Stable key: the anchor unit's unitId (never changes while the group is open). */
  key: string
  units: IntentUnit[]
  isGroup: boolean
  /** Display title: AI groupTitle when given, else anchor AI title, else anchor fact title. */
  groupTitle: string
  /** `含 N 小步` for groups, '' for single units. */
  countLabel: string
  /** Aggregated AI role (prefers spine); undefined when AI is not allowed/available. */
  role?: UnitBranchRole
  hasAi: boolean
  tools: ToolActivity[]
  errorCount: number
  retryCount: number
  repeatedEditFiles: Record<string, number>
  hasUserWait: boolean
  isDirectionChange: boolean
  fileCount: number
  aiHighSummaries: string[]
  aiMediumSummaries: string[]
  // ---- aggregated state (never trust the first member's status) ----
  /** `active` whenever any member is still open/waiting, even if earlier members finished. */
  status: LiveGroupStatus
  allCompleted: boolean
  hasActive: boolean
  activeCount: number
  completedCount: number
  failedCount: number
  abortedCount: number
  /** Any historical tool error in the group (independent from the group's current state). */
  hasError: boolean
  historicalErrorCount: number
  /** Members that once asked the user (historical `hasUserWait`). */
  waitingUserCount: number
  /** Members currently blocked on a waiting_user status (needs `pendingNow` to become a prompt). */
  pendingUser: boolean
  failedEditTargets: string[]
  unconfirmedEditTargets: string[]
  editFailureCount: number
}

export type LiveGroupStatus = 'completed' | 'failed' | 'aborted' | 'active'

export interface GroupAggregate {
  status: LiveGroupStatus
  allCompleted: boolean
  hasActive: boolean
  activeCount: number
  completedCount: number
  failedCount: number
  abortedCount: number
  hasError: boolean
  historicalErrorCount: number
  waitingUserCount: number
  pendingUser: boolean
  failedEditTargets: string[]
  unconfirmedEditTargets: string[]
  editFailureCount: number
}

/**
 * Aggregation rules for a live group:
 *   - any member still open/active/waiting  -> `active` (never `completed`)
 *   - else any failed member                -> `failed`
 *   - else any aborted member               -> `aborted`
 *   - else                                  -> `completed`
 * Historical tool errors (`errorCount`) are counted independently from the
 * group's current status, so "running" and "had an error" can both be true.
 */
export function aggregateGroupFacts(units: IntentUnit[]): GroupAggregate {
  const active = units.filter(isUnitOpen)
  const ended = units.filter((u) => !isUnitOpen(u))
  const failedCount = ended.filter((u) => u.status === 'failed').length
  const abortedCount = ended.filter((u) => u.status === 'aborted').length
  const completedCount = ended.filter((u) => u.status === 'completed').length
  const hasActive = active.length > 0
  const status: LiveGroupStatus = hasActive ? 'active' : failedCount > 0 ? 'failed' : abortedCount > 0 ? 'aborted' : 'completed'
  const historicalErrorCount = units.reduce((n, u) => n + Math.max(0, u.errorCount ?? 0), 0)
  const failedEditTargets = uniqueStrings(units.flatMap((u) => u.failedEditTargets ?? []))
  const unconfirmedEditTargets = uniqueStrings(units.flatMap((u) => u.unconfirmedEditTargets ?? []))
  return {
    status,
    allCompleted: status === 'completed' && units.length > 0 && completedCount === units.length,
    hasActive,
    activeCount: active.length,
    completedCount,
    failedCount,
    abortedCount,
    hasError: historicalErrorCount > 0,
    historicalErrorCount,
    waitingUserCount: units.filter((u) => u.hasUserWait).length,
    pendingUser: active.some((u) => u.status === 'waiting_user'),
    failedEditTargets,
    unconfirmedEditTargets,
    editFailureCount: units.reduce((n, u) => n + Math.max(0, u.editFailureCount ?? 0), 0),
  }
}

function unitTitleForGroup(unit: IntentUnit, allowAi: boolean): string {
  if (allowAi && unit.ai) return unit.ai.extremeTitle || unit.ai.highSummary || unit.factTitle
  return unit.factTitle
}

/**
 * Fold *consecutive* non-branch units into AI groups.
 * A unit joins the previous entry only when:
 *   - AI is allowed and the unit has `ai.groupWithPrevId === previousUnit.unitId`,
 *   - both the unit and the previous unit are non-branch (not support/ruled_out/detour/tangent).
 * The anchor keeps its unitId as the stable `key`. `allowAi: false` (facts-only)
 * ignores the AI object entirely, so stale AI grouping cannot leak.
 */
export function groupUnitsForLive(units: IntentUnit[], options: { allowAi?: boolean; sourceUnits?: IntentUnit[]; goalSeq?: number; compactStages?: boolean; stageGoals?:readonly number[]; stageLinks?:ReadonlyMap<string,StageDisplayLink> } = {}): LiveUnitGroup[] {
  const order=options.sourceUnits?new Map(options.sourceUnits.map((u,i)=>[u.unitId,i])):undefined
  const allowAi = options.allowAi !== false
  const out: LiveUnitGroup[] = []
  const fileSets: Array<Set<string>> = []

  for (const unit of units) {
    const ai = allowAi ? unit.ai : undefined
    const role = ai?.role
    const isBranch = role !== undefined && BRANCH_ROLES.has(role)
    const prev = out[out.length - 1]
    const prevLast = prev?.units[prev.units.length - 1]
    const prevLastAi = allowAi ? prevLast?.ai : undefined
    const prevIsBranch = !!prevLastAi && BRANCH_ROLES.has(prevLastAi.role)
    const canMerge = !isManagedStageGroup(unit) && !isBranch &&
      !!ai?.groupWithPrevId &&
      !!prev && !!prevLast &&
      prevLast.unitId === ai.groupWithPrevId &&
      !prevIsBranch

    const bucket=!!prev&&!!prevLast&&(!order||order.get(unit.unitId)===(order.get(prevLast.unitId)??-2)+1)&&(!prev.isGroup||prev.incidentBatch)&&prev.units.length<16&&adjacentIncidents(prevLast,unit,allowAi,options.goalSeq)
    const stageEligible=options.compactStages===true&&!!prev&&!!prevLast&&prev.units.length<16&&!prev.incidentBatch&&
      (!order||order.get(unit.unitId)===(order.get(prevLast.unitId)??-2)+1)
    const link=allowAi?options.stageLinks?.get(unit.unitId):undefined
    const stageAdmitted=stageEligible&&!!prev&&!!link&&
      (!prev.isGroup||prev.displayStage==='admitted'&&prev.groupTitle===link.title)&&admissibleStagePair(prevLast,unit,link,options.stageGoals??options.goalSeq)
    const stageRoutine=stageEligible&&!!prev&&(!prev.isGroup||prev.displayStage==='routine')&&adjacentRoutineStage(prevLast,unit,allowAi,options.stageGoals??options.goalSeq)
    if ((canMerge&&!prev?.incidentBatch&&!prev?.displayStage||bucket||stageAdmitted||stageRoutine) && prev) {
      const idx = out.length - 1
      prev.units.push(unit)
      prev.isGroup = true
      prev.countLabel = `含 ${prev.units.length} 小步`
      if(stageAdmitted||stageRoutine){prev.displayStage=stageAdmitted?'admitted':'routine';prev.groupTitle=stageAdmitted&&link?link.title:routineStageCaption(prev.units)}
      else if(bucket){prev.incidentBatch=true;prev.groupTitle=incidentCaption(prev.units)}
      else if (ai?.groupTitle) prev.groupTitle = ai.groupTitle
      prev.hasAi = prev.hasAi || !!ai
      if (role && (prev.role === undefined || (role === 'spine' && prev.role !== 'spine'))) prev.role = role
      prev.tools.push(...(unit.tools ?? []))
      prev.errorCount += unit.errorCount
      prev.retryCount += unit.retryCount
      for (const [f, n] of Object.entries(unit.repeatedEditFiles)) prev.repeatedEditFiles[f] = Math.max(prev.repeatedEditFiles[f] ?? 0, n)
      prev.hasUserWait = prev.hasUserWait || unit.hasUserWait
      prev.isDirectionChange = prev.isDirectionChange || (allowAi && ai?.isDirectionChange === true)
      for (const f of unit.fileChanges) fileSets[idx].add(f)
      prev.fileCount = fileSets[idx].size
      if (ai?.highSummary) prev.aiHighSummaries.push(ai.highSummary)
      if (ai?.mediumSummary) prev.aiMediumSummaries.push(ai.mediumSummary)
      continue
    }

    const files = new Set(unit.fileChanges)
    const agg = aggregateGroupFacts([unit])
    const group: LiveUnitGroup = {
      key: unit.unitId,
      units: [unit],
      isGroup: false,
      groupTitle: unitTitleForGroup(unit, allowAi),
      countLabel: '',
      role: allowAi && role && !isBranch ? role : undefined,
      hasAi: !!ai,
      tools: [...(unit.tools ?? [])],
      errorCount: unit.errorCount,
      retryCount: unit.retryCount,
      repeatedEditFiles: { ...unit.repeatedEditFiles },
      hasUserWait: unit.hasUserWait,
      isDirectionChange: allowAi && ai?.isDirectionChange === true,
      fileCount: files.size,
      aiHighSummaries: ai?.highSummary ? [ai.highSummary] : [],
      aiMediumSummaries: ai?.mediumSummary ? [ai.mediumSummary] : [],
      ...agg,
    }
    out.push(group)
    fileSets.push(files)
  }
  // Recompute aggregates after all merges so a group never inherits only the
  // anchor's status/error counts.
  for (const group of out) {
    const agg = aggregateGroupFacts(group.units)
    group.status = agg.status
    group.allCompleted = agg.allCompleted
    group.hasActive = agg.hasActive
    group.activeCount = agg.activeCount
    group.completedCount = agg.completedCount
    group.failedCount = agg.failedCount
    group.abortedCount = agg.abortedCount
    group.hasError = agg.hasError
    group.historicalErrorCount = agg.historicalErrorCount
    group.waitingUserCount = agg.waitingUserCount
    group.pendingUser = agg.pendingUser
    group.failedEditTargets = agg.failedEditTargets
    group.unconfirmedEditTargets = agg.unconfirmedEditTargets
    group.editFailureCount = agg.editFailureCount
  }
  return out
}

export interface LiveGroupPresentation {
  key: string
  title: string
  isGroup: boolean
  countLabel: string
  /** Rework label for group headers: `含 N 个行动` (never "小步"). */
  actionCountLabel: string
  role?: UnitBranchRole
  summary: string
  summaryIsAi: boolean
  showToolDigest: boolean
  toolDigest: string
  showToolArguments: boolean
  errorCount: number
  retryCount: number
  repeatedEditFiles: Array<[string, number]>
  hasUserWait: boolean
  isDirectionChange: boolean
  toolCount: number
  fileCount: number
  // ---- aggregated state / split error semantics ----
  status: LiveGroupStatus
  allCompleted: boolean
  hasActive: boolean
  activeCount: number
  completedCount: number
  failedCount: number
  abortedCount: number
  statusLabel: string
  activeLabel: string
  hasError: boolean
  historicalErrorCount: number
  errorBadge: string
  recoveryNote: string | undefined
  /** True only for a current unresolved confirmation on the active turn. */
  pendingNow: boolean
  /** Neutral historical note (`曾请求确认`), never a current blocking prompt. */
  waitNote: string
  failedEditTargets: string[]
  unconfirmedEditTargets: string[]
  editFailureCount: number
}

/** Same level rules as `liveUnitPresentation`, aggregated over a group's units. */
export function liveGroupPresentation(
  group: LiveUnitGroup,
  level: SummaryLevel,
  factsOnly: boolean,
  now: number,
  options: { pendingNow?: boolean } = {},
): LiveGroupPresentation {
  const tools = group.tools
  const digest = toolDigest(tools)
  const showDigest = (level === 'medium' || level === 'low') && digest !== ''
  const useAi = !factsOnly && group.hasAi
  const agg = aggregateGroupFacts(group.units)
  const pendingNow = options.pendingNow === true && (agg.pendingUser || agg.hasActive)
  const statusLabel = agg.status === 'completed' ? '组内全部完成'
    : agg.status === 'active' ? '组内有步骤进行中'
      : agg.status === 'failed' ? '组内含失败步骤' : '组内含中止步骤'
  let summary = ''
  let summaryIsAi = false

  if (useAi&&!group.displayStage) {
    if (level === 'high') {
      summary = safeUnitsNarrative(group.aiHighSummaries[group.aiHighSummaries.length - 1], group.units)
      summaryIsAi = summary !== ''
    } else if (level === 'medium' || level === 'low') {
      summary = safeUnitsNarrative(group.aiMediumSummaries[group.aiMediumSummaries.length - 1], group.units)
        || safeUnitsNarrative(group.aiHighSummaries[group.aiHighSummaries.length - 1], group.units)
      summaryIsAi = summary !== ''
    }
    if (!summary && level !== 'extreme' && group.units.some(unitHasFactEvidence)) summary = factNarrativeForUnits(group.units)
  } else {
    const returned = tools.filter((t) => t.endedAt !== undefined).length
    const wait = waitText(tools, now)
    const bits: string[] = []
    if (level === 'high') {
      if (tools.length > 0) bits.push(`已返回 ${returned}/${tools.length}`)
      else bits.push(group.units.every((u) => u.endedAt !== undefined) ? '已完成' : '进行中')
      if (wait) bits.push(wait)
      if (group.fileCount > 0) bits.push(`改 ${group.fileCount} 文件`)
    } else if (level === 'medium' || level === 'low') {
      if (wait) bits.push(wait)
      if (group.fileCount > 0) bits.push(`改 ${group.fileCount} 文件`)
    }
    summary = bits.join(' · ')
  }

  return {
    key: group.key,
    // Defence in depth: facts-only never shows an AI-derived group title.
    title: group.incidentBatch?incidentCaption(group.units):group.displayStage==='routine'?routineStageCaption(group.units):group.displayStage==='admitted'&&!factsOnly?group.groupTitle:factsOnly ? (group.units[0]?.factTitle ?? '') : (safeUnitsNarrative(group.groupTitle, group.units) || group.units[0]?.factTitle || ''),
    isGroup: group.isGroup,
    countLabel: group.isGroup ? group.countLabel : '',
    actionCountLabel: group.isGroup ? `含 ${group.units.length} 个行动` : '',
    role: useAi && group.role !== 'unclassified' ? group.role : undefined,
    summary,
    summaryIsAi,
    showToolDigest: showDigest,
    toolDigest: showDigest ? digest : '',
    showToolArguments: level === 'low',
    errorCount: group.errorCount,
    retryCount: group.retryCount,
    repeatedEditFiles: Object.entries(group.repeatedEditFiles),
    hasUserWait: group.hasUserWait,
    isDirectionChange: useAi && group.isDirectionChange,
    toolCount: tools.length,
    fileCount: group.fileCount,
    status: agg.status,
    allCompleted: agg.allCompleted,
    hasActive: agg.hasActive,
    activeCount: agg.activeCount,
    completedCount: agg.completedCount,
    failedCount: agg.failedCount,
    abortedCount: agg.abortedCount,
    statusLabel,
    activeLabel: agg.hasActive ? `组内 ${agg.activeCount} 项进行中` : '',
    hasError: agg.hasError,
    historicalErrorCount: agg.historicalErrorCount,
    errorBadge: agg.historicalErrorCount > 0 ? `工具报错 ${agg.historicalErrorCount}` : '',
    // Aggregate every member's items: a single recovered member never masks
    // another member's unresolved error; only an ended, fully recovered group
    // may say `已恢复`, and the group's status is never changed by the note.
    recoveryNote: aggregateRecoveryNote(group.units, agg.status === 'completed'),
    pendingNow,
    waitNote: group.hasUserWait && !pendingNow ? '曾请求确认' : '',
    failedEditTargets: agg.failedEditTargets,
    unconfirmedEditTargets: agg.unconfirmedEditTargets,
    editFailureCount: agg.editFailureCount,
  }
}

export interface OutcomeStat {
  key: 'duration' | 'steps' | 'tools' | 'errors' | 'files'
  label: string
  value: string
}

export interface CompletedOutcomeSummary {
  status: TurnOutcomeInfo['status']
  stateKey: 'completed' | 'aborted' | 'failed'
  stateLabel: string
  /** Deterministic conclusion used as the completed judgment card title. */
  conclusion: string
  tone: 'ok' | 'warn' | 'critical'
  stats: OutcomeStat[]
  statsText: string
  doneSummary: string
  doneSummaryIsAi: boolean
  /**
   * Default completed layout: the judgment card carries conclusion + stats,
   * while the waypoint card is the only place that renders `doneSummary`.
   */
  summaryPlacement: { judgment: boolean; waypoint: boolean }
  errorCount: number
  retryCount: number
  fileCount: number
  stepCount: number
  toolCount: number
  durationMs: number
  /** B2: present only when the turn's AI waypoint is stale (old summary predates the verified reply). */
  staleNotice?: string
}

/**
 * B4: when there is no active turn, the judgment card must not repeat a stale
 * `activeHeadline`. It shows a deterministic conclusion + result stats instead;
 * `doneSummary` stays in the waypoint detail (single home, no duplicate prose).
 */
export function completedOutcomeSummary(
  turn: TurnJourney,
  options: { factsOnly?: boolean; paused?: boolean; fallbackStatus?: RunStatus } = {},
): CompletedOutcomeSummary {
  const factsOnly = options.factsOnly === true
  const paused = options.paused === true
  const fallback = options.fallbackStatus
  const staleNotice = waypointStaleNotice(turn, { factsOnly, paused })
  // An ended turn carries endReason. If it is missing (e.g. a restored log that
  // stopped mid-turn), fall back to the journey status; a non-terminal status
  // such as `idle` must never be reported as completed.
  const outcome = outcomeFromEndReason(turn.endReason ?? fallback)

  // Facts-only / stale defence: never present old AI waypoint prose as the
  // current result. Facts-only hides it; a stale AI summary fell behind the
  // verified final answer and is kept only as an explicitly stale notice.
  const wp = (factsOnly && turn.waypoint?.isAiGenerated) || staleNotice !== undefined ? undefined : turn.waypoint
  const s = turn.stats
  const fileCount = Object.keys(turn.fileEditCounts).length
  const stats: OutcomeStat[] = [
    { key: 'duration', label: '耗时', value: formatDuration(s.durationMs) },
    { key: 'steps', label: '步数', value: String(s.stepCount) },
    { key: 'tools', label: '工具', value: String(s.toolCount) },
    { key: 'errors', label: '报错', value: String(s.errorCount) },
    { key: 'files', label: '改文件', value: String(fileCount) },
  ]
  const safeWpDone = safeUnitsNarrative(wp?.doneSummary, turn.units)
  const doneSummary = safeWpDone || (outcome.status === 'completed'
    ? (staleNotice !== undefined
      ? factCompletionHeadline(turn, collectEditOutcome(turn))
      : `已完成 ${s.stepCount} 步、${s.toolCount} 次工具调用。`)
    : `${outcome.label}；本轮共 ${s.stepCount} 步、${s.toolCount} 次工具调用。`)
  const conclusion = outcome.status === 'completed' ? '本轮完成' : outcome.status === 'aborted' ? '本轮已中止' : '本轮未完成'
  const tone: CompletedOutcomeSummary['tone'] = outcome.status === 'completed' ? 'ok' : outcome.status === 'aborted' ? 'warn' : 'critical'

  return {
    status: outcome.status,
    stateKey: outcome.status,
    stateLabel: outcome.label,
    conclusion,
    tone,
    stats,
    statsText: stats.map((x) => `${x.label} ${x.value}`).join(' · '),
    doneSummary,
    doneSummaryIsAi: !factsOnly && wp?.isAiGenerated === true && wp.headlineFromFacts !== true && safeWpDone !== '',
    summaryPlacement: { judgment: false, waypoint: true },
    errorCount: s.errorCount,
    retryCount: s.retryCount,
    fileCount,
    stepCount: s.stepCount,
    toolCount: s.toolCount,
    durationMs: s.durationMs,
    ...(staleNotice !== undefined ? { staleNotice } : {}),
  }
}

/* ====================================================================
 * Reworked completed-state Live helpers (P1-5).
 *
 * The legacy helpers above stay source-compatible for older tests. The
 * helpers below add the reworked result card, level-specific turn summaries,
 * paginated step rows, split error semantics and per-session UI state.
 * ================================================================== */

const GENERIC_STATUS_TEXT = /^(本轮)?(完成|已完成|已中止|未完成|已阻断|达到输出上限)[。.!！]?$/
const SHIFT_LABEL: Record<string, string> = { continue: '继续', adjust: '微调', new_topic: '切换新话题' }
const UNIT_STATE_LABEL: Partial<Record<RunStatus, string>> = {
  thinking: '进行中',
  waiting_tool: '等待工具',
  waiting_background: '后台执行中',
  retrying: '重试中',
  waiting_user: '等待确认',
  idle: '空闲',
  completed: '完成',
  failed: '失败',
  aborted: '已中止',
}

/* ---- Confirmed vs failed / unconfirmed edits ---------------------- */

export type EditNoticeKind = 'failed' | 'unconfirmed'

export interface EditNotice {
  kind: EditNoticeKind
  /** Unit this notice belongs to; undefined only for a turn-level aggregate fallback. */
  unitId?: string
  targetCount: number
  /** Confirmed changed files inside this unit only (never the turn total). */
  confirmedInUnit?: number
  targets: string[]
  text: string
}

export interface EditOutcome {
  /** Confirmed edit paths only (`fileEditCounts` / `fileChanges`). Never failed targets. */
  confirmedFiles: string[]
  confirmedFileCount: number
  failedTargets: string[]
  unconfirmedTargets: string[]
  /** Failed/partial structured edit tool calls (from `TurnStats.editFailureCount`). */
  editFailureCount: number
  /** `共确认修改 M 个文件（全轮，含其他成功操作）` — separate from failed notices. */
  confirmedSummary: string
  notices: EditNotice[]
}

/**
 * Deterministic edit accounting for a turn. Confirmed edits come only from
 * `turn.fileEditCounts` / `unit.fileChanges`; failed and unconfirmed targets
 * live in their own fields and are never counted as changed files.
 *
 * Notices are emitted per unit and only use that unit's own confirmed count;
 * the turn-wide confirmed total is reported separately via `confirmedSummary`,
 * never stuffed into a failed notice's parentheses.
 */
export function collectEditOutcome(turn: TurnJourney): EditOutcome {
  const units = turn.units ?? []
  const confirmed: string[] = []
  const seen = new Set<string>()
  const addConfirmed = (path: string): void => {
    if (typeof path !== 'string' || !path || seen.has(path)) return
    seen.add(path)
    confirmed.push(path)
  }
  for (const path of Object.keys(turn.fileEditCounts ?? {})) addConfirmed(path)
  for (const unit of units) for (const path of unit.fileChanges ?? []) addConfirmed(path)
  const failedTargets = uniqueStrings(units.flatMap((u) => u.failedEditTargets ?? []))
  const unconfirmedTargets = uniqueStrings(units.flatMap((u) => u.unconfirmedEditTargets ?? []))
  const unitFailureSum = units.reduce((n, u) => n + Math.max(0, u.editFailureCount ?? 0), 0)
  const statsFailure = turn.stats?.editFailureCount
  const editFailureCount = typeof statsFailure === 'number' && Number.isFinite(statsFailure) ? Math.max(0, statsFailure) : unitFailureSum
  const notices: EditNotice[] = []
  for (const unit of units) {
    const unitFailed = uniqueStrings(unit.failedEditTargets ?? [])
    const unitUnconfirmed = uniqueStrings(unit.unconfirmedEditTargets ?? [])
    const unitConfirmed = uniqueStrings(unit.fileChanges ?? []).length
    const unitFailureCount = Math.max(0, unit.editFailureCount ?? 0)
    if (unitFailed.length > 0) {
      notices.push({
        kind: 'failed',
        unitId: unit.unitId,
        targetCount: unitFailed.length,
        confirmedInUnit: unitConfirmed,
        targets: unitFailed,
        text: `修改失败 · 涉及 ${unitFailed.length} 个目标${unitConfirmed > 0 ? `（本行动已确认改动 ${unitConfirmed}）` : ''}`,
      })
    } else if (unitFailureCount > 0) {
      notices.push({
        kind: 'failed',
        unitId: unit.unitId,
        targetCount: unitFailureCount,
        confirmedInUnit: unitConfirmed,
        targets: [],
        text: `修改失败 ${unitFailureCount} 次${unitConfirmed > 0 ? `（本行动已确认改动 ${unitConfirmed}）` : ''}`,
      })
    }
    if (unitUnconfirmed.length > 0) {
      notices.push({
        kind: 'unconfirmed',
        unitId: unit.unitId,
        targetCount: unitUnconfirmed.length,
        confirmedInUnit: unitConfirmed,
        targets: unitUnconfirmed,
        text: `修改结果未确认 · 涉及 ${unitUnconfirmed.length} 个目标`,
      })
    }
  }
  // A stats-level failure count not attributable to any unit still gets one
  // explicit aggregate notice (never claims per-file targets).
  if (!notices.some((n) => n.kind === 'failed') && editFailureCount > 0) {
    notices.push({
      kind: 'failed',
      targetCount: editFailureCount,
      targets: [],
      text: `修改失败 ${editFailureCount} 次`,
    })
  }
  const confirmedSummary = confirmed.length > 0
    ? `共确认修改 ${confirmed.length} 个文件（全轮，含其他成功操作）`
    : ''
  return {
    confirmedFiles: confirmed,
    confirmedFileCount: confirmed.length,
    failedTargets,
    unconfirmedTargets,
    editFailureCount,
    confirmedSummary,
    notices,
  }
}

/** Short per-unit edit result line for step rows and key steps. */
export function unitEditSummaryText(unit: IntentUnit): string {
  const confirmed = uniqueStrings(unit.fileChanges ?? [])
  const failed = uniqueStrings(unit.failedEditTargets ?? [])
  const unconfirmed = uniqueStrings(unit.unconfirmedEditTargets ?? [])
  const failureCount = Math.max(0, unit.editFailureCount ?? 0)
  const bits: string[] = []
  if (failed.length > 0) bits.push(`修改失败 · 涉及 ${failed.length} 个目标${confirmed.length > 0 ? ` · 本行动已确认改动 ${confirmed.length}` : ''}`)
  else if (failureCount > 0) bits.push(`修改失败 ${failureCount} 次${confirmed.length > 0 ? ` · 本行动已确认改动 ${confirmed.length}` : ''}`)
  if (unconfirmed.length > 0) bits.push(`修改结果未确认 · 涉及 ${unconfirmed.length} 个目标`)
  if (confirmed.length > 0 && failed.length === 0 && failureCount === 0) bits.push(`确认改 ${confirmed.length} 个文件`)
  return bits.join(' · ')
}

/* ---- Actionable pending confirmation / alerts --------------------- */

export interface LiveActionHint {
  kind: 'waiting_user'
  label: string
  text: string
}

/**
 * A blocking "需要你确认" prompt exists only while the latest turn is active
 * AND the host reports an unresolved `pendingConfirmation`. A finished turn
 * (or a historical `hasUserWait`) never produces one.
 */
export function currentActionHint(
  journey: Pick<SessionJourney, 'turnActive' | 'pendingConfirmation'>,
): LiveActionHint | undefined {
  if (journey.turnActive !== true || !journey.pendingConfirmation) return undefined
  const label = cleanText(journey.pendingConfirmation.label) || '等待你的确认'
  return { kind: 'waiting_user', label, text: `需要你确认：${label}` }
}

/**
 * Alerts for the live tab. Historical `waiting_user` alerts are dropped: only
 * a current pending confirmation on an active turn may show a blocking prompt.
 */
export function visibleAlertsForLive(
  journey: Pick<SessionJourney, 'turnActive' | 'pendingConfirmation' | 'alerts'>,
): ProcessAlert[] {
  const alerts = journey.alerts ?? []
  const pending = journey.turnActive === true && !!journey.pendingConfirmation
  return alerts.filter((a) => a.type !== 'waiting_user' || pending)
}

/**
 * Alerts to render plus a deterministic fallback prompt when the host reports
 * an active pending confirmation but no `waiting_user` alert was synthesised.
 */
export function liveAlerts(
  journey: Pick<SessionJourney, 'turnActive' | 'pendingConfirmation' | 'alerts' | 'activeUnitId'>,
): ProcessAlert[] {
  const list = visibleAlertsForLive(journey)
  const hint = currentActionHint(journey)
  if (!hint) return list
  if (list.some((a) => a.type === 'waiting_user')) return list
  const pending = journey.pendingConfirmation
  return [{
    type: 'waiting_user',
    severity: 'critical',
    message: hint.text,
    since: pending?.since,
    targetUnitId: journey.activeUnitId,
  }, ...list]
}

/* ---- Completed result card (top of the Live tab) ------------------ */

export interface ResultStat {
  key: 'steps' | 'actions' | 'tools' | 'toolErrors' | 'files' | 'duration'
  label: string
  value: string
  hint?: string
}

export interface AiFailureStat {
  key: 'aiFailures'
  label: string
  value: string
  note: string
  text: string
}

export interface CompletedResultCard {
  status: 'completed' | 'aborted' | 'failed'
  stateKey: 'completed' | 'aborted' | 'failed'
  tone: 'ok' | 'warn' | 'critical'
  /** Concrete outcome headline ("what got done"), never a bare status phrase. */
  headline: string
  headlineIsAi: boolean
  headlineSource: 'ai' | 'fact'
  /**
   * Where the status phrase appears: `pill` (completed) or inside the
   * factual headline (aborted/failed) — never in both places.
   */
  statusPlacement: 'pill' | 'headline'
  /** Status pill label; suppressed when the status already lives in the headline. */
  stateLabel: string
  showStatePill: boolean
  /** Tool errors etc. are turn facts; AI summary failures are a separate cumulative counter. */
  stats: ResultStat[]
  statsText: string
  aiFailures?: AiFailureStat
  editOutcome: EditOutcome
  editNotices: EditNotice[]
  openIssues: string[]
  openIssuesIsAi: boolean
  errorCount: number
  fileCount: number
  /** Raw execution steps (`turn.stats.stepCount`). */
  executionStepCount: number
  /** Curated actions (`turn.units.length`), never mixed up with raw steps. */
  actionCount: number
  stepCount: number
  toolCount: number
  durationMs: number
  doneSummary: string
  doneSummaryIsAi: boolean
  /** B2: old-summary-not-covering-new-reply notice; absent unless the waypoint is stale. */
  staleNotice?: string
}

export interface CompletedResultOptions {
  factsOnly?: boolean
  /** Paused: existing AI stays visible, but no automatic update may be promised. */
  paused?: boolean
  fallbackStatus?: RunStatus
  /** Session-cumulative AI summary usage (`journey.usage`), never turn tool errors. */
  usage?: { failedCount?: number } | null
}

// Summarize the last explicit test report. Different runs can repeat the
// same cases, so their counts must not be added or presented as unique tests.
function testReportHeadline(turn: TurnJourney, edit: EditOutcome): string {
  const tests = turn.units.flatMap(u => u.tools ?? []).filter(t =>
    t.intentCategory === 'test' && !t.commandReceipt?.nonExecuting)
  const last = tests.at(-1)
  const r = last?.commandReceipt
  if (!last || !r || last.endedAt === undefined || r.cancelled || r.noStart) return ''
  const bits: string[] = []
  if (edit.confirmedFileCount) bits.push(`确认修改 ${edit.confirmedFileCount} 个文件`)
  if (edit.failedTargets.length) bits.push(`${edit.failedTargets.length} 个目标修改失败`)
  else if (edit.editFailureCount) bits.push(`${edit.editFailureCount} 次修改失败`)
  if (edit.unconfirmedTargets.length) bits.push(`${edit.unconfirmedTargets.length} 个目标修改结果未确认`)
  const prefix = tests.length > 1 ? '最近一次测试中，' : ''
  const outcome = countOutcome(last)
  if (hasFailedCase(last)) bits.push(prefix + (r.failed ? `${r.failed} 项测试失败` : '有测试用例失败'))
  else if (outcome === '正常退出' && r.passed && !r.beforeCases) bits.push(prefix + `${r.passed} 项测试通过`)
  else if (outcome === '失败') bits.push((tests.length > 1 ? '最近一次' : '') + '测试命令执行失败')
  else return ''
  return bits.join('，')
}

function factCompletionHeadline(turn: TurnJourney, edit: EditOutcome): string {
  const calls=turn.units.flatMap(u=>u.tools??[]),positions=new Set(calls.flatMap(c=>c.searchReceipt?.locations??[]))
  if(calls.length && calls.every(t=>t.intentCategory==='read'||t.intentCategory==='search') && calls.every(t=>t.endedAt!==undefined&&t.isError===false)){
    if(positions.size)return `找到 ${positions.size} 处可核对的引用位置。`
    if(calls.every(c=>c.searchReceipt?.noMatch))return '搜索未找到匹配项。'
    // Pure reads keep the established protected filename caption below.
  }
  const report = testReportHeadline(turn, edit) || fileOutcomeHeadline(turn)
  if (report) return report
  const s = turn.stats
  let tail: string
  if (edit.confirmedFileCount > 0) tail = `确认修改 ${edit.confirmedFileCount} 个文件`
  else if (edit.failedTargets.length > 0) tail = `修改失败 · 涉及 ${edit.failedTargets.length} 个目标`
  else if (edit.editFailureCount > 0) tail = `修改失败 ${edit.editFailureCount} 次`
  else if (edit.unconfirmedTargets.length > 0) tail = `修改结果未确认 · 涉及 ${edit.unconfirmedTargets.length} 个目标`
  else tail = '无已确认文件改动'
  return `完成 ${s.stepCount} 个执行步骤、${s.toolCount} 次工具调用，${tail}`
}

function factUnfinishedTail(turn: TurnJourney, edit: EditOutcome, status: 'aborted' | 'failed'): string {
  const s = turn.stats
  const bits = [`已进行 ${s.stepCount} 个执行步骤、${s.toolCount} 次工具调用`]
  if (edit.confirmedFileCount > 0) bits.push(`确认修改 ${edit.confirmedFileCount} 个文件`)
  else if (edit.failedTargets.length > 0) bits.push(`修改失败 · 涉及 ${edit.failedTargets.length} 个目标`)
  else if (edit.editFailureCount > 0) bits.push(`修改失败 ${edit.editFailureCount} 次`)
  if (edit.unconfirmedTargets.length > 0) bits.push(`修改结果未确认 · 涉及 ${edit.unconfirmedTargets.length} 个目标`)
  if (s.errorCount > 0) bits.push(`工具报错 ${s.errorCount} 次`)
  const label = status === 'aborted' ? '已中止' : '未完成'
  return `第 ${turn.turnIndex} 轮${label}：${bits.join('，')}`
}

/**
 * A deterministic fact waypoint is normally trusted, but a stale cached one
 * that claims a different number of changed files than the confirmed facts
 * (e.g. "修改了 4 个文件" after a failed patch) must not become the headline.
 * Fall back to the deterministic facts when it contradicts `fileEditCounts`.
 */
function factDoneIsConsistent(text: string, edit: EditOutcome): boolean {
  const claimed = /(?:修改了|改了|更新了|确认修改)\s*(\d+)\s*个?文件/.exec(text)
  if (claimed && Number(claimed[1]) !== edit.confirmedFileCount) return false
  if (edit.confirmedFileCount === 0 && (edit.editFailureCount > 0 || edit.failedTargets.length > 0) && /(?:修改了|改了)\s*\d+/.test(text)) return false
  return true
}

/**
 * Top-of-Live result card for a finished turn.
 * - Headline = the concrete outcome (a real, non-empty AI `doneSummary`, or
 *   the deterministic "完成 N 步…" fact fallback; factsOnly always takes the
 *   fallback). A bare status phrase never becomes the headline.
 * - `工具报错 N` comes from `turn.stats.errorCount`; `AI 解读请求失败 N 次
 *   （本会话累计）` comes from `usage.failedCount` — two separate counters.
 * - `改文件` counts confirmed paths only; failed/unconfirmed edits surface as
 *   `editNotices`, never as changed files.
 */
export function completedResultCard(
  turn: TurnJourney,
  options: CompletedResultOptions = {},
): CompletedResultCard {
  const factsOnly = options.factsOnly === true
  const paused = options.paused === true
  const outcome = completedOutcomeSummary(turn, { factsOnly, paused, fallbackStatus: options.fallbackStatus })
  const staleNotice = waypointStaleNotice(turn, { factsOnly, paused })
  const edit = collectEditOutcome(turn)
  const s = turn.stats
  const wp = factsOnly && turn.waypoint?.isAiGenerated ? undefined : turn.waypoint
  // Only a real, non-empty AI `doneSummary` counts as AI prose; an empty AI
  // summary must fall through to facts instead of the legacy fallback prose.
  // A stale AI summary predates the verified reply: its prose is never the
  // headline of the result card. The fact fallback + staleNotice take over.
  const aiDone = !factsOnly && staleNotice === undefined && wp?.isAiGenerated === true && wp.headlineFromFacts !== true ? safeUnitsNarrative(wp.doneSummary, turn.units) : ''
  const aiSummaryUsable = outcome.doneSummaryIsAi && staleNotice === undefined && aiDone !== '' && !GENERIC_STATUS_TEXT.test(aiDone) && !repeatsPublicGoal(aiDone,turn.goalText) && !repeatsPublicGoal(aiDone,turn.userPromptBrief)
  // Fact waypoint prose is only used by the per-turn summary; the top result
  // card uses a real AI doneSummary or the deterministic fact-fallback title
  // (so a stale cached fact sentence never becomes "what got done").

  let headline: string
  let headlineIsAi = false
  let headlineSource: 'ai' | 'fact' = 'fact'
  if (outcome.status === 'completed') {
    if (aiSummaryUsable) {
      headline = aiDone
      headlineIsAi = true
      headlineSource = 'ai'
    } else {
      headline = factCompletionHeadline(turn, edit)
    }
  } else {
    headline = factUnfinishedTail(turn, edit, outcome.status)
  }

  const stateLabel = outcome.status === 'completed' ? '本轮完成' : outcome.status === 'aborted' ? '已中止' : '未完成'
  // Status must appear exactly once in the card. If the headline already
  // carries a status phrase ("第 N 轮已中止：…" or an AI "本轮完成：…"),
  // suppress the pill; otherwise show the pill only.
  const completedStatusInHeadline = outcome.status === 'completed' && /本轮完成|已完成/.test(headline)
  const unfinishedStatusInHeadline = outcome.status !== 'completed' && headline.includes(stateLabel)
  const showStatePill = !(completedStatusInHeadline || unfinishedStatusInHeadline)
  const statusPlacement: 'pill' | 'headline' = showStatePill ? 'pill' : 'headline'

  const actionCount = (turn.units ?? []).length
  const stats: ResultStat[] = [
    { key: 'steps', label: '执行步骤', value: String(s.stepCount) },
    { key: 'actions', label: '整理为行动', value: String(actionCount) },
    { key: 'tools', label: '工具调用', value: String(s.toolCount) },
    { key: 'toolErrors', label: '工具报错', value: String(s.errorCount) },
    { key: 'files', label: '已确认改动', value: String(edit.confirmedFileCount) },
    { key: 'duration', label: '耗时', value: formatDuration(s.durationMs) },
  ]
  const failedCount = options.usage && typeof options.usage.failedCount === 'number' && Number.isFinite(options.usage.failedCount)
    ? Math.max(0, options.usage.failedCount)
    : undefined
  const aiFailures: AiFailureStat | undefined = failedCount === undefined ? undefined : {
    key: 'aiFailures',
    label: 'AI 解读请求失败',
    value: String(failedCount),
    note: '本会话累计',
    text: `AI 解读请求失败 ${failedCount} 次（本会话累计）`,
  }
  const statsText = [
    ...stats.map((stat) => `${stat.label} ${stat.value}${stat.hint ? `（${stat.hint}）` : ''}`),
    ...(aiFailures ? [aiFailures.text] : []),
  ].join(' · ')
  const rawOpenIssues = (wp?.openIssues ?? [])
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .map((x) => x.trim())
  const safeOpenIssues = rawOpenIssues.map((x) => safeUnitsNarrative(x, turn.units)).filter(Boolean)
  const openIssues = safeOpenIssues.length > 0 ? safeOpenIssues
    : (rawOpenIssues.length > 0 ? factNarrativeForTurn(turn).openIssues : [])
  return {
    status: outcome.status,
    stateKey: outcome.stateKey,
    tone: outcome.tone,
    headline,
    headlineIsAi,
    headlineSource,
    statusPlacement,
    stateLabel,
    showStatePill,
    stats,
    statsText,
    aiFailures,
    editOutcome: edit,
    editNotices: edit.notices,
    openIssues,
    openIssuesIsAi: !factsOnly && wp?.isAiGenerated === true && wp.openIssuesFromFacts!==true && safeOpenIssues.length > 0,
    errorCount: s.errorCount,
    fileCount: edit.confirmedFileCount,
    executionStepCount: s.stepCount,
    actionCount,
    stepCount: s.stepCount,
    toolCount: s.toolCount,
    durationMs: s.durationMs,
    doneSummary: outcome.doneSummary,
    doneSummaryIsAi: outcome.doneSummaryIsAi,
    ...(staleNotice !== undefined ? { staleNotice } : {}),
  }
}

/** All reader-visible text of the result card; handy for duplication tests. */
export function completedResultCardText(card: CompletedResultCard): string {
  return [
    card.headline,
    card.staleNotice ?? '',
    card.showStatePill ? card.stateLabel : '',
    card.stats.map((s) => `${s.label} ${s.value}${s.hint ? `（${s.hint}）` : ''}`).join(' '),
    card.aiFailures?.text ?? '',
    card.editNotices.length > 0 ? card.editOutcome.confirmedSummary : '',
    ...card.editNotices.map((n) => n.text),
    ...card.openIssues,
  ].filter(Boolean).join('\n')
}

/* ====================================================================
 * FIX14 completion-state outcome summary ("完成态成果总结").
 *
 * A deterministic, pure projection of an *ended* turn with an admitted public
 * final reply. It exists because a completed long task used to surface only
 * "已修改 N 个文件 / 本轮已结束，部分结果未核实" even when the public final
 * reply stated clear business conclusions. Priorities, in order:
 *   1. actual outcome / final business conclusion / key reasons
 *   2. reported deliverables and confirmed receipts
 *   3. unfinished requirements, constraints and limitations
 *   4. pending checks and (only when covered and fresh) AI interpretation
 *   5. file / tool / step counts as secondary metadata
 *
 * Certainty is never mixed:
 *   - `confirmed`: facts proven by tool receipts or the recorded public reply;
 *   - `reported`: statements made in the public final reply, not independently
 *     verified (a "tests passed" claim stays here unless a receipt proves it);
 *   - `ai-interpretation`: a covering, non-stale AI waypoint, labelled as such;
 *   - `pending`: receipts without a confirmed final outcome;
 *   - `inference`: speculation slot, never populated with fact/report text.
 * A stale or non-covering AI waypoint (late model response) never replaces the
 * public reply's conclusion. Plans in the reply are never presented as done.
 * ================================================================== */

export type CloseoutCertainty = 'confirmed' | 'reported' | 'ai-interpretation' | 'pending' | 'inference'
export type CloseoutSource = 'receipt' | 'final-reply' | 'ai-waypoint' | 'unit-ai'

export interface CloseoutLine {
  key: string
  code: string
  text: string
  certainty: CloseoutCertainty
  source: CloseoutSource
}

export interface CloseoutStats {
  files: number
  /** Count of witnessed material presentations, not confirmed file edits. */
  presentedMaterials?: number
  steps: number
  tools: number
  duration: string
  failedTargets: number
  unconfirmedTargets: number
  pendingCommands: number
  testsConfirmed: boolean
}

export interface CompletionOutcomeSummary {
  version: 'fix14-closeout-v1'
  turnId: string
  turnIndex: number
  /** Host-recorded outcome only; never inferred from the existence of a reply. */
  status: 'completed' | 'aborted' | 'failed'
  /** Terminal status wording; never in-progress wording. */
  statusLine: string
  tone: 'ok' | 'warn' | 'critical'
  /** Final business conclusion / actual outcome, in priority order. */
  headline: CloseoutLine
  /** Final business conclusions stated in the public final reply. */
  conclusions: CloseoutLine[]
  /** Key reasons / rules explicitly stated in the public final reply. */
  reasons: CloseoutLine[]
  /** Results/deliverables the reply says were produced; not independently verified. */
  deliverables: CloseoutLine[]
  /** Confirmed delivery facts (tool receipts, recorded reply). Not counts-led. */
  confirmed: CloseoutLine[]
  /** Unfinished requirements, constraints, exceptions and limitations. */
  limits: CloseoutLine[]
  /** Test / verification claims from the reply; never upgraded without evidence. */
  verification: CloseoutLine[]
  /** Plans in the reply; never presented as completed work. */
  plans: CloseoutLine[]
  /** Things that still need checking (receipts/edits without a confirmed result). */
  pending: CloseoutLine[]
  /** Evidence limitations: returned commands/tests without a confirmable result. */
  evidenceLimits: CloseoutLine[]
  /** AI interpretation, only when the waypoint covers the reply and is not stale. */
  interpretation: CloseoutLine[]
  /** Speculation slot; never populated from facts or public replies. */
  speculation: CloseoutLine[]
  reply: { present: true; seq?: number; totalChars: number; truncated: boolean; omittedChars: number; text: string }
  aiWithheld: boolean
  staleAiNotice?: string
  stats: CloseoutStats
  statsText: string
  corroboration: { testsClaimed: boolean; testsConfirmed: boolean; passClaims: string[] }
}

export interface CloseoutOutcomeOptions {
  factsOnly?: boolean
  paused?: boolean
  fallbackStatus?: RunStatus
  /** An older return horizon must not expose later presentation receipts. */
  throughSeq?: number
}

const CLOSEOUT_PLAN = /(?:接下来|下一步|随后|稍后|之后|待会儿?|下面)\s*(?:我)?\s*(?:将|会|要|再|先|去|继续|准备|计划|打算|需要)|我\s*(?:将|会|准备|打算|计划)\s*(?:再|先|继续|随后)?\s*(?:去|回读|查看|核对|修改|运行|复跑|检查|验证|生成|整理|提交|补充|处理|读取|重跑|给出|尝试|采用)|我\s*再\s*(?:查看|回读|核对|修改|运行|复跑|检查|验证|生成|整理|提交|补充|处理|读取|重跑|尝试|确认)|(?:计划|打算|准备)\s*(?:下一步|后续|再|去|进行)|^\s*(?:下一步|后续计划|计划|待办)[：:]|\b(?:next|then|afterwards|i will|i'll|i am going to|i'm going to|will then|plan to|going to|todo)\b/iu
const CLOSEOUT_VERIFY = /(?:测试|用例|断言|校验|验证|回读|核对|复算|审计|验收|unittest|pytest|vitest|jest|\btests?\b|\bassert(?:ion)?s?\b|\bverif(?:y|ied|ication)\b|\baudit\b)/iu
const CLOSEOUT_STRONG_REASON = /(?:规则|要求|口径|标准|依据|原则)\s*(?:要求|规定|必须|是|为)|按(?:照)?[^。！？!?]{0,10}(?:规则|口径|标准)|依据[^。！？!?]{0,10}/u
const CLOSEOUT_CONCLUSION = /(?:推荐|改选|选择|选定|首选|入选|结论|判定|决定|可行|不可行|可行集|暂缓|放弃|建议|优先|唯一|胜出|淘汰|落选|禁入|定场|最终|结果|因此|所以|只有|无合规|没有可行|不推荐)/u
/** Direct verdict markers used to keep only the judgment sentence of a table row. */
const CLOSEOUT_VERDICT = /(?:推荐|改选|选择|选定|首选|入选|无合规场地|没有可行方案|可行集为空|暂缓定场|暂缓|不推荐|唯一合规|定场|淘汰|落选|禁入)/u
/** Recommendation/decision markers only; used to pick the judgment sentence of
 * a table row without lifting supporting loss reasons into top conclusions. */
const CLOSEOUT_PRIMARY_VERDICT = /(?:推荐|改选|选择|选定|首选|入选|无合规场地|没有可行方案|可行集为空|暂缓定场|暂缓|不推荐)/u
const CLOSEOUT_DELIVERABLE = /(?:已(?:完成|生成|产出|交付|写入|创建|保存|输出|提交|补充|修改|修复|更新|调整)|生成|交付|报告|入口|脚本|文档)/u
const CLOSEOUT_REASON = /(?:因为|由于|因此|所以|原因|导致|为了|依据|基于|否则|只有|才|以便|从而)/u
const CLOSEOUT_LIMIT = /(?:未|没有|没(?:有|能|法|被)?|无法|不能|不可|不得|不应|不再|尚未|暂未|缺(?:乏|少)?|不足|超出|超过|超预算|超时|落选|淘汰|禁入|禁止|取消|失败|风险|限制|仅限|只在|唯一|不含|不包含|除外|不构成|无(?:合规|可行|法|保障|障碍|效)|暂缓|不推荐|不保证|勿|无需|不需要|不变|假设|初筛|不适用|忽略|忽略不计|\b(?:not|never|no|cannot|can't|without|except|limit|missing|fail(?:ed|ure)?|exceed(?:ed)?|only|unless)\b)/iu
const CLOSEOUT_PASS_CLAIM = /(?:\d+\s*\/\s*\d+|\d+\s*项|全部|均|全部通过|全过)?\s*(?:通过|passed|成功|一致|OK\b)/iu
const CLOSEOUT_GENERIC_HEAD = /^(?:本轮)?(?:已完成|完成|已结束|本轮结束|已回复|已答复|处理完成|已处理|好了|ok|done|finished)[。.!！]?$/iu
const CLOSEOUT_PROCESS_SECTION = /(?:过程|变化|经过|初选|初步|初始|历史|演进|排查|步序|阶段|取舍|尝试)/u
const FINAL_SECTION=/^(?:[一二三四五六七八九十0-9]+[、.．]\s*)?(?:最终结论|最终决定|最终结果|最终建议|最后结论|final (?:decision|conclusion|recommendation))/iu
const CLOSEOUT_CONCLUSION_SECTION = /(?:结论|结果|推荐|建议|决策|方案|摘要|判定|最终)/u

function closeoutSafe(raw: string): string {
  let s = typeof raw === 'string' ? raw : ''
  s = s.replace(/\r\n?/gu, '\n').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/[ \t]+/gu, ' ')
  // Belt and suspenders: admission already strips local-path link destinations
  // and rejects private prose. Should a legacy/other path still appear, keep
  // only the file name; a raw absolute path must never reach the view.
  s = s.replace(/!?\[([^\]\r\n]{1,240})\]\(\s*(?:<[^>\r\n]{1,500}>|[^)\r\n]{1,500})\s*\)/gu, (_w: string, label: string) => label)
  s = s.replace(/\b[A-Za-z]:[\\/][^\s，。；）)\]】<>"]+/gu, (m: string) => basename(m.replace(/\\/gu, '/')))
  return s.trim()
}

function closeoutInline(raw: string): string {
  let s = closeoutSafe(raw)
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/`{1,3}([^`\n]+)`{1,3}/gu, '$1')
    .replace(/\*\*([^*\n]+)\*\*/gu, '$1')
    .replace(/__([^_\n]+)__/gu, '$1')
    .replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/gu, '$1$2')
    .replace(/<\/?[a-zA-Z][^>\n]{0,60}>/gu, '')
    .replace(/&nbsp;/gu, ' ')
    .replace(/[ \t]+/gu, ' ')
    .trim()
  if (privateProse(s) || redactSecrets(s) !== s) return ''
  return s
}

function closeoutLen(s: string): number { return Array.from(s).length }

/** Sentence-safe clip that never drops a trailing negation/limitation clause. */
function clipCloseout(raw: string, max = 220): string {
  const text = raw.replace(/\s+/gu, ' ').trim()
  if (closeoutLen(text) <= max) return text
  const parts = text.match(/[^。！？!?]+[。！？!?]*/gu) ?? [text]
  if (parts.length <= 1) {
    const chars = Array.from(text)
    const neg = /(?:未|没有|没|无法|不能|不可|未|不得|不推荐|缺|超预算|超时|落选|淘汰|禁入|暂缓)[^。！？!?]{0,40}/u.exec(text)
    if (neg && neg.index > max - 30) {
      const tail = Array.from(text).slice(-Math.min(44, max - 24)).join('')
      return chars.slice(0, max - closeoutLen(tail) - 2).join('') + '…' + tail
    }
    return chars.slice(0, max - 1).join('') + '…'
  }
  const chosen: string[] = []
  let used = 0
  for (const p of parts) {
    const n = closeoutLen(p)
    if (used + n > max) break
    chosen.push(p); used += n
  }
  if (chosen.length === parts.length) return chosen.join('')
  const included = new Set(chosen)
  const missingNeg = parts.find((p) => !included.has(p) && CLOSEOUT_LIMIT.test(p))
  if (missingNeg) {
    const room = Math.max(0, max - closeoutLen(missingNeg) - 2)
    while (chosen.length && closeoutLen(chosen.join('')) > room) chosen.pop()
    return (chosen.join('') + ' … ' + missingNeg).trim()
  }
  return chosen.length ? chosen.join('') : Array.from(text).slice(0, max - 1).join('') + '…'
}

function splitReplySentences(text: string): string[] {
  const out: string[] = []
  for (const part of text.match(/[^。！？!?]+[。！？!?]*/gu) ?? []) {
    const t = part.trim()
    if (t) out.push(t)
  }
  return out
}

type ReplyKind = 'conclusion' | 'reason' | 'verification' | 'deliverable' | 'limit' | 'plan' | 'detail'
interface ReplySeg {
  block: number
  text: string
  section: string
  table: boolean
  tableConclusion: boolean
  bullet: boolean
  kind: ReplyKind
  isLimit: boolean
  isPlan: boolean
}

function parseReplySegments(replyText: string): ReplySeg[] {
  const lines = replyText.replace(/\r\n?/gu, '\n').split('\n')
  const rawSegs: Array<{ text: string; section: string; table: boolean; tableConclusion: boolean; bullet: boolean }> = []
  const isTable = (l: string) => /^\|.*\|\s*$/u.test(l.trim())
  const isBoldHeading = (l: string) => !/[。！？!?：:，；]/u.test(l) && !/\d/u.test(l) && !CLOSEOUT_CONCLUSION.test(l.slice(2,-2).replace(/^(?:最终结论|结论|结果|建议|推荐方案)$/u,'')) && /^\*\*([^*\r\n]{1,48})\*\*\s*$/u.test(l.trim()) && !/^\s*(?:[-*+]|\d+[.)、])\s+/u.test(l)
  const isList = (l: string) => /^\s*(?:[-*+]|\d+[.)、])\s+/u.test(l)
  const isHeading = (l: string) => /^#{1,6}\s+/u.test(l.trim())
  const isRule = (l: string) => /^(?:---+|\*\*\*+|___+)$/u.test(l.trim())
  const isSep = (cells: string[]) => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/u.test(c))
  let section = ''
  let i = 0
  while (i < lines.length) {
    const raw = lines[i]!
    const line = raw.trim()
    if(line==='…'){section='';i++;continue}
    if (!line) { i++; continue }
    if (/^(?:```|~~~)/u.test(line)) {
      i++
      while (i < lines.length && !/^(?:```|~~~)/u.test(lines[i]!.trim())) i++
      i++
      continue
    }
    const hm = /^#{1,6}\s+(.+?)\s*#*$/u.exec(line)
    if (hm) {
      section = closeoutInline(hm[1]!)
      if(/^(?:最终结论|结论|结果|决定|更正|修正|建议)[：:]\s*\S/u.test(section))
        rawSegs.push({text:section,section,table:false,tableConclusion:false,bullet:false})
      i++;continue
    }
    if (isBoldHeading(line)) {
      const bm = /^\*\*([^*\r\n]{1,48})\*\*\s*$/u.exec(line)
      if (bm) section = closeoutInline(bm[1]!)
      i++
      continue
    }
    if (isRule(line)) { i++; continue }
    if (isTable(line)) {
      const block: string[] = []
      while (i < lines.length && isTable(lines[i]!)) { block.push(lines[i]!.trim()); i++ }
      const rows = block.map((l) => l.replace(/^\|/u, '').replace(/\|$/u, '').split('|').map((c) => c.trim()))
      let header: string[] | undefined
      let start = 0
      if (rows.length && isSep(rows[0]!)) start = 1
      else if (rows.length > 1 && isSep(rows[1]!)) { header = rows[0]; start = 2 }
      const headerText = (header ?? []).join(' ')
      const tableConclusion = /(?:结论|判定|推荐|建议|结果|decision|verdict|recommend)/iu.test(headerText)
      for (let r = start; r < rows.length; r++) {
        const cells = rows[r]!
        if (!cells.length || cells.every((c) => !c || isSep(cells))) continue
        let text: string
        if (header && header.length) {
          const pairs: string[] = []
          for (let c = 0; c < cells.length; c++) {
            const cell = closeoutInline(cells[c] ?? '')
            if (!cell) continue
            const h = header[c] ? closeoutInline(header[c]!) : ''
            pairs.push(h && h !== cell ? `${h}：${cell}` : cell)
          }
          text = pairs.join('；')
        } else {
          text = cells.map((c) => closeoutInline(c)).filter(Boolean).join('；')
        }
        if (text) rawSegs.push({ text, section, table: true, tableConclusion, bullet: false })
      }
      continue
    }
    if (isList(line)) {
      const lm = /^\s*(?:[-*+]|\d+[.)、])\s+(.*)$/u.exec(raw)
      const itemLines: string[] = [lm?.[1]?.trim() ?? '']
      i++
      while (i < lines.length) {
        const t = lines[i]!.trim()
        if (!t) break
        if (t==='…'||isHeading(t) || isTable(t) || isList(t) || isRule(t) || isBoldHeading(t)) break
        itemLines.push(t); i++
      }
      const first = itemLines[0] ?? ''
      const rest = itemLines.slice(1).map(closeoutInline).filter(Boolean)
      let combined: string
      const titleOnly = /^\*\*([^*\r\n]{1,80})\*\*$/u.exec(first)
      if (titleOnly) {
        const title = closeoutInline(titleOnly[1]!)
        combined = rest.length ? `${title}：${rest.join(' ')}` : title
      } else {
        combined = [first, ...rest].map(closeoutInline).filter(Boolean).join(' ')
      }
      if (combined) rawSegs.push({ text: combined, section, table: false, tableConclusion: false, bullet: true })
      continue
    }
    // paragraph: consecutive plain lines (blockquotes allowed)
    const para: string[] = []
    while (i < lines.length) {
      const t = lines[i]!.trim()
      if (!t) break
      if (t==='…'||isHeading(t) || isTable(t) || isList(t) || isRule(t) || isBoldHeading(t)) break
      para.push(t.replace(/^\s*>\s?/u, '')); i++
    }
    const joined = para.map(closeoutInline).filter(Boolean).join(' ')
    if (joined) rawSegs.push({ text: joined, section, table: false, tableConclusion: false, bullet: false })
  }
  const out: ReplySeg[] = []
  let order = 0
  for (let block=0;block<rawSegs.length;block++) {
    const r=rawSegs[block]!
    for (const sentence of splitReplySentences(r.text)) {
      const text = sentence.replace(/\s+/gu, ' ').trim()
      if (!text || CLOSEOUT_GENERIC_HEAD.test(text) || closeoutLen(text) < 3) continue
      // Section names carry modality, not evidence that an action happened.
      // Lists under "Next steps" routinely start with an imperative verb.
      const actionSection=/^(?:[一二三四五六七八九十0-9]+[、.．]\s*)?(?:待办(?:事项)?|下一步(?:安排|计划|建议)?|后续(?:安排|计划|工作|行动)|待确认事项|尚待处理|todo|next steps?|action items?)(?:[：:（( ]|$)/iu.test(r.section)
      const isPlan = actionSection||CLOSEOUT_PLAN.test(text)
      const isStrongReason = CLOSEOUT_STRONG_REASON.test(text)
      const isConclusion = CLOSEOUT_CONCLUSION.test(text) || (!r.table && (
        (FINAL_SECTION.test(r.section)&&!isPlan&&!CLOSEOUT_VERIFY.test(text)&&!CLOSEOUT_DELIVERABLE.test(text))||
        /^(?:更正|修正|更新后|最终确认)[：:]/u.test(text) ||
        (CLOSEOUT_CONCLUSION_SECTION.test(r.section)&&/(?:合计|小计|共计|总量|累计|总计|可确认|确认范围|不计入|不纳入|无法确定)/u.test(text))
      ))
      const isDeliverable = CLOSEOUT_DELIVERABLE.test(text)
      const isReason = CLOSEOUT_REASON.test(text)
      const isLimit = CLOSEOUT_LIMIT.test(text)
      // "已完成初步核对并修改…" is a reported deliverable, not a test claim:
      // the verb 核对 alone must not pull completed work into verification.
      const isDoneDeliverable = isDeliverable && /^(?:已|并已)(?:完成|生成|交付|产出|修改|修复|更新|创建|提交|保存|补充|核对)/u.test(text) &&
        !/(?:测试|unittest|pytest|断言|校验|验证|回读|复算|验收)/u.test(text)
      // A business verdict row may mention a scenario name containing "测试"
      // (e.g. a stress-test scenario). Only explicit verification vocabulary
      // turns a conclusion-table row into a verification claim.
      const verifyStrong = /(?:测试回执|unittest|pytest|断言|回读|核对|校验|复算|审计|验收|\bassert|\btests?\b)/iu.test(text)
      const isVerification = CLOSEOUT_VERIFY.test(text) && !(r.table && r.tableConclusion && !verifyStrong)
      let kind: ReplyKind
      if (isPlan) kind = 'plan'
      else if (isDoneDeliverable) kind = 'deliverable'
      else if (isVerification) kind = 'verification'
      else if (isStrongReason) kind = 'reason'
      else if (isConclusion) kind = 'conclusion'
      else if (isDeliverable) kind = 'deliverable'
      else if (isLimit) kind = 'limit'
      else if (isReason) kind = 'reason'
      else kind = 'detail'
      out.push({ block, text, section: r.section, table: r.table, tableConclusion: r.tableConclusion, bullet: r.bullet, kind, isLimit, isPlan })
      order += 1
    }
  }
  return out
}

const cleanOutcomeLine = (raw: string, max = 220): string => {
  const t = closeoutInline(raw)
  return t ? clipCloseout(t, max) : ''
}

/**
 * Deterministic completion-state outcome view. Returns `undefined` unless the
 * turn has ended and a public final reply was admitted through the append gate,
 * so turns without a public final answer keep their existing presentation.
 */
export function completionOutcomeSummary(
  turn: TurnJourney | undefined,
  options: CloseoutOutcomeOptions = {},
): CompletionOutcomeSummary | undefined {
  if (!turn || typeof turn.turnId !== 'string') return undefined
  if (turn.endedAt === undefined && !turn.endRecorded) return undefined
  const fact = turn.finalAnswer
  const digest = fact?.outcome
  if (!fact || fact.present !== true || !digest || typeof digest.text !== 'string' || !digest.text.trim()) return undefined
  const factsOnly = options.factsOnly === true
  const paused = options.paused === true
  const outcome = outcomeFromEndReason(turn.endReason ?? options.fallbackStatus)
  const status = outcome.status
  const edit = collectEditOutcome(turn)
  const s = turn.stats
  const replyText = digest.text.split('\n').map((l) => closeoutSafe(l)).join('\n').trim()
  if (!replyText) return undefined
  const segs = parseReplySegments(replyText)

  const line = (code: string, text: string, certainty: CloseoutCertainty, source: CloseoutSource): CloseoutLine =>
    ({ key: `${code}:${text}`, code, text, certainty, source })
  const take = <T,>(arr: T[], n: number): T[] => arr.slice(0, n)

  // --- final reply: business conclusions (prioritise explicit conclusion
  // sections / verdict tables; process narration never leads) ---
  const prio = (g: ReplySeg): number => {
    const process = CLOSEOUT_PROCESS_SECTION.test(g.section)
    if (CLOSEOUT_CONCLUSION_SECTION.test(g.section) && !process) return 0
    if (!process && !g.table) return 1
    if (g.table && g.tableConclusion && !process) return 2
    return 3
  }
  const isProcess = (g: ReplySeg): boolean => CLOSEOUT_PROCESS_SECTION.test(g.section)
  const conclusionSegs = segs
    .map((g, idx) => ({ g, idx }))
    .filter(({ g }) => g.kind === 'conclusion')
    .sort((a, b) => prio(a.g) - prio(b.g) || a.idx - b.idx)
  // Table rows are supporting detail unless they are the reply's only verdict.
  // A verdict row keeps only its judgment sentence; its figures/explanation
  // move to `reasons`; parameter tables never enter the conclusions.
  const hasProseVerdict = () => conclusionSegs.some(({ g,idx }) => idx>=cutoff&&!g.table && !isProcess(g) && prio(g) <= 2)
  const primaryVerdict = (g: ReplySeg): boolean => CLOSEOUT_PRIMARY_VERDICT.test(g.text)||/^(?:更正|修正|更新后|最终确认)[：:]/u.test(g.text)
  const correction=segs.reduce((last,g,i)=>!g.table&&!isProcess(g)&&g.kind==='conclusion'&&/^(?:更正|修正|更新后|最终确认)[：:]/u.test(g.text)?i:last,-1)
  const lastFinal=segs.reduce((last,g,i)=>FINAL_SECTION.test(g.section)&&g.kind==='conclusion'&&segs[i-1]?.section!==g.section?i:last,-1)
  const cutoff=Math.max(lastFinal,correction)
  const chosen = new Set<ReplySeg>()
  const conclusions: CloseoutLine[] = []
  const seen = new Set<string>()
  for (const { g } of conclusionSegs) {
    if (isProcess(g)||cutoff>=0&&segs.indexOf(g)<cutoff) continue
    if (g.table) {
      if (hasProseVerdict()) continue
      if (!g.tableConclusion || !primaryVerdict(g)) continue
    } else if (prio(g) > 0 && !primaryVerdict(g)) {
      continue
    }
    const text = cleanOutcomeLine(g.text, 240)
    if (!text || seen.has(text)) continue
    seen.add(text); chosen.add(g)
    conclusions.push(line(g.table ? 'reply-verdict' : 'reply-conclusion', text, 'reported', 'final-reply'))
    if (conclusions.length >= 4) break
  }
  if (!conclusions.length) {
    for (const { g } of conclusionSegs) {
      if (isProcess(g) || segs.indexOf(g)<cutoff || !g.table || !primaryVerdict(g)) continue
      const text = cleanOutcomeLine(g.text, 240)
      if (!text || seen.has(text)) continue
      seen.add(text); chosen.add(g)
      conclusions.push(line('reply-verdict', text, 'reported', 'final-reply'))
      if (conclusions.length >= 4) break
    }
  }

  // A negative decision often looks like a limitation and is never picked
  // as a verdict. Only use an intact opening statement if no later verdict
  // supersedes it. Preserve the accompanying cost condition verbatim.
  const opening=segs[0]
  if(!conclusions.length&&status==='completed'&&cutoff<0&&opening&&!opening.table&&!opening.isPlan&&
     !isProcess(opening)&&!digest.truncated&&closeoutLen(opening.text)<=112&&
     !/[?？]|假设|除非|如果|原先|起初|暂定|例如|曾经|原计划|示例|是否/u.test(opening.text)&&
     /(?:不能|不得|无法|不宜|不建议|暂缓|不可)(?:直接|立即|继续)?(?:预订|下单|签约|采购|发布|上线|交付|采用|执行|通过|推荐|批准)|(?:没有|不存在|无)(?:任何)?(?:合格|可行|合规)(?:方案|路线|选项)|\b(?:cannot proceed|no viable option|do not proceed)\b/iu.test(opening.text)&&
     !segs.slice(1).some(g=>/^(?:更正|修正|最终改为|现已改为|correction|updated decision)[：:]/iu.test(g.text))){
    const takeStatement=(g:ReplySeg)=>{
      const value=cleanOutcomeLine(g.text,200)
      if(!value||seen.has(value))return
      conclusions.push(line('reply-conclusion',value,'reported','final-reply'))
      chosen.add(g);seen.add(value)
    }
    takeStatement(opening)
    const conditions=segs.slice(1).filter(g=>!g.table&&!isProcess(g)&&!g.isPlan&&
      !/假设|如果|^(?:初选|此前|原先)|压力测试|上限调整/u.test(g.text)&&
      /^(?:最低|至少|最少|仍需|还需|还差|缺口|差额|需追加|minimum|shortfall)/iu.test(g.text)&&
      /\d/u.test(g.text)&&/预算|补差|缺口|差额|shortfall|budget/iu.test(g.text))
    if(conditions.length===1)takeStatement(conditions[0]!)
  }

  // Key reasons / turning points: explicit rules/reasons plus supporting
  // sentences of verdict rows and superseded process conclusions.
  const reasons: CloseoutLine[] = []
  const seenReason = new Set<string>()
  const addReason = (code: string, raw: string, max = 220): void => {
    const text = cleanOutcomeLine(raw, max)
    if (!text || seen.has(text) || seenReason.has(text) || conclusions.some((c) => c.text === text)) return
    seenReason.add(text)
    reasons.push(line(code, text, 'reported', 'final-reply'))
  }
  for (const g of segs) {
    if (reasons.length >= 6) break
    if (cutoff>=0&&segs.indexOf(g)<cutoff&&g.kind==='conclusion')continue
    if (g.kind === 'reason') addReason('reply-reason', g.text)
    else if (g.kind === 'conclusion' && !chosen.has(g)) {
      // Table rows not chosen as top verdicts contribute their explanation;
      // prose conclusions outside the final verdict are turning points/reasons.
      const parameterRow = g.table && /^(?:服务商|供应商|候选|方案|场地|选项|项目|指标|参数)[：:]/u.test(g.text)
      if (parameterRow) continue
      if (g.table || isProcess(g)) addReason('reply-reason', g.text)
      else if (!/^(?:情景|同时在场)[：:]/u.test(g.text)) addReason('reply-reason', g.text)
    }
  }

  const deliverables: CloseoutLine[] = []
  for (const g of segs) {
    if (g.kind !== 'deliverable'||cutoff>=0&&segs.indexOf(g)<cutoff&&isProcess(g)) continue
    const text = cleanOutcomeLine(g.text, 180)
    if (!text || seen.has(text)) continue
    seen.add(text)
    deliverables.push(line('reply-deliverable', text, 'reported', 'final-reply'))
    if (deliverables.length >= 3) break
  }

  const plans: CloseoutLine[] = []
  for (const g of segs) {
    if (g.kind !== 'plan'||cutoff>=0&&segs.indexOf(g)<cutoff&&isProcess(g)) continue
    const text = cleanOutcomeLine(g.text, 160)
    if (!text) continue
    plans.push(line('reply-plan', text, 'reported', 'final-reply'))
    if (plans.length >= 3) break
  }

  // --- final reply: stated constraints / limitations (reported) ---
  const limits: CloseoutLine[] = []
  const addLimit = (code: string, raw: string, certainty: CloseoutCertainty): void => {
    const text = cleanOutcomeLine(raw, 200)
    if (!text) return
    const key = `${certainty}:${text}`
    if (limits.some((l) => l.key === key)) return
    limits.push({ key, code, text, certainty, source: certainty === 'reported' ? 'final-reply' : 'receipt' })
  }
  // A previous stage can explain a change without carrying forward
  // provisional limitations as present requirements. A dedicated constraints
  // section and every receipt-based issue retain their independent authority.
  const previousStage=(g:ReplySeg)=>{
    if(cutoff<0||segs.indexOf(g)>=cutoff)return false
    if(/限制|风险|注意事项|约束|尚待|未决|安全|待确认|风险提示|limitations?|risks?/iu.test(g.section))return false
    if(/不得|禁止|务必|严禁|必须|不得擅自/u.test(g.text))return false
    return isProcess(g)||/(?:暂定|原先|起初|当时|原计划|原本|初筛|先前|早期|旧方案|第一阶段|此前|本阶段|只按当时|暂列|初审|此时|当时|最初|早先)/u.test(g.section+g.text)
  }
  for (const g of segs) {
    if(previousStage(g))continue
    // A prose conclusion that carries explicit untouched/prohibition
    // conditions (e.g. "未修改输入数据…不得改选") also belongs to limits, so
    // those conditions remain visible even when conclusions are compacted.
    if (g.kind === 'conclusion' && !g.table && /(?:未|不得|禁止)/u.test(g.text) &&
        !/(?:没有可行|无合规场地|可行集为空|未通过.*硬条件|暂缓)/u.test(g.text)) {
      addLimit('reply-limit', g.text, 'reported')
    }
    if (g.kind === 'plan' || g.kind === 'conclusion' || g.kind === 'reason') continue
    if (!g.isLimit) continue
    const text = cleanOutcomeLine(g.text, 200)
    if (!text) continue
    // A verification sentence with an explicit failure/limitation is surfaced
    // with the limits as well; passing claims stay in `verification`.
    if (g.kind === 'verification' && !/(?:未通过|失败|未运行|未执行|未完成|无法|未能|不一致|not\s+pass|failed)/iu.test(text)) continue
    if (limits.some((l) => l.text === text)) continue
    addLimit('reply-limit', text, 'reported')
    if (limits.length >= 8) break
  }

  // --- confirmed facts / receipts ---
  const confirmed: CloseoutLine[] = []
  confirmed.push(line('reply-recorded', `已发出并记录本轮公开答复（第 ${turn.turnIndex} 轮，答复内容属公开陈述，未独立核实）`, 'confirmed', 'receipt'))
  const fileNames: string[] = []
  const seenFile = new Set<string>()
  for (const p of edit.confirmedFiles) {
    const name = basename(String(p).replace(/\\/gu, '/')).trim()
    if (!name || !safePublicTarget(name) || privateProse(name) || seenFile.has(name)) continue
    seenFile.add(name); fileNames.push(name)
  }
  if (edit.confirmedFileCount > 0) {
    const shown = fileNames.slice(0, 8)
    const more = edit.confirmedFileCount - shown.length
    const namesText = shown.length ? shown.join('、') + (more > 0 ? ` 等 ${edit.confirmedFileCount} 个文件` : '') : `${edit.confirmedFileCount} 个文件`
    confirmed.push(line('files-confirmed', `已确认修改 ${edit.confirmedFileCount} 个文件：${namesText}`, 'confirmed', 'receipt'))
  }
  const tools = turn.units.flatMap((u) => u.tools ?? [])
  const testish = (t: ToolActivity): boolean => t.intentCategory === 'test' ||
    /(?:测试|test|unittest|pytest|jest|vitest|spec)/iu.test(`${t.targetSummary ?? ''} ${t.actionLabelZh ?? ''}`)
  const testPassTools = tools.filter((t) => testish(t) && t.endedAt !== undefined && t.isError !== true &&
    confirmedOperationReceipt(t) && (t.commandReceipt?.passed ?? 0) > 0 && (t.commandReceipt?.failed ?? 0) === 0 && !t.commandReceipt?.sawFailedCase)
  const testFailTools = tools.filter((t) => operationFailureOf(t) === 'test-failed')
  const lastPass = testPassTools.at(-1)
  if (lastPass?.commandReceipt?.passed) {
    confirmed.push(line('test-receipt-confirmed', `测试回执：最近一次测试报告 ${lastPass.commandReceipt.passed} 项通过（命令正常退出，回执已记录）`, 'confirmed', 'receipt'))
  }
  const testsConfirmed = testPassTools.length > 0 || testFailTools.length > 0

  // --- pending work vs evidence limits ---------------------------------
  // `pending` is outstanding work to check (edits/requirements without a
  // confirmed result). `evidenceLimits` records what the receipts themselves
  // cannot confirm (returned commands/tests without a confirmable outcome), so
  // evidence gaps never read like new user to-dos.
  const pending: CloseoutLine[] = []
  const evidenceLimits: CloseoutLine[] = []
  const unknownCmds = tools.filter((t) => t.endedAt !== undefined && t.isError !== true &&
    ['test', 'build', 'command'].includes(t.intentCategory) &&
    !confirmedOperationReceipt(t) && !operationFailureOf(t) &&
    t.commandReceipt && !t.commandReceipt.nonExecuting && !t.commandReceipt.cancelled && !t.commandReceipt.stopped && !t.commandReceipt.timedOut)
  const knownFailedEdit = edit.failedTargets.length > 0 || (s.editFailureCount ?? 0) > 0
  if (unknownCmds.length > 0) {
    const testRuns = unknownCmds.filter(testish).length
    evidenceLimits.push(line('command-outcome-unverified',
      `证据局限：${unknownCmds.length} 次命令${testRuns ? `（含测试运行 ${testRuns} 次）` : ''}已返回，但回执未给出可确认的最终结果；其通过数/退出结果未独立核实`,
      'pending', 'receipt'))
  }
  const statusOnly = tools.filter((t) => t.statusOnly === true && t.endedAt !== undefined && t.isError !== true)
  if (statusOnly.length > 0) evidenceLimits.push(line('receipt-unverified', `证据局限：交付请求等 ${statusOnly.length} 项操作已返回，结果未独立核实`, 'pending', 'receipt'))

  // --- confirmed failures / unfinished work ---
  const remaining = fact.remainingWork
  const remainingItems = remaining?.state === 'known' ? (remaining.items ?? []) : []
  const confirmedBasis = new Set((remaining?.basis ?? []).filter((b) => b === 'failed_edit' || b === 'failed_test' || b === 'tool_error'))
  for (const item of remainingItems) {
    const text = cleanOutcomeLine(item, 160)
    if (!text) continue
    const certainty: CloseoutCertainty = confirmedBasis.size > 0 && !/(?:尚未返回|待确认|待核实|尚未结束|尚未完成)/u.test(text) ? 'confirmed' : 'pending'
    const row = { key: `${certainty}:${text}`, code: 'remaining-work', text, certainty, source: 'receipt' as const }
    if (certainty === 'pending') pending.push(row); else limits.push(row)
  }
  if (testFailTools.length > 0 && !limits.some((l) => /测试.*失败/u.test(l.text))) {
    const r = testFailTools.at(-1)?.commandReceipt
    const detail = r?.failed && r.failed > 0 ? `${r.failed} 项测试失败` : '测试回执报告测试失败'
    addLimit('test-receipt-failed', `测试回执：${detail}`, 'confirmed')
  }
  if (edit.failedTargets.length > 0 && !limits.some((l) => /修改失败/.test(l.text))) {
    const names = [...new Set(edit.failedTargets.map((p) => basename(String(p).replace(/\\/gu, '/'))).filter((n) => n && safePublicTarget(n)))]
    addLimit('edit-failed', `修改失败：${edit.failedTargets.length} 个目标${names.length ? `（${names.slice(0, 4).join('、')}${names.length > 4 ? ' 等' : ''}）` : ''}`, 'confirmed')
  }
  if (edit.unconfirmedTargets.length > 0 && !limits.some((l) => /修改结果未确认|修改结果待确认/.test(l.text))) {
    const names = [...new Set(edit.unconfirmedTargets.map((p) => basename(String(p).replace(/\\/gu, '/'))).filter((n) => n && safePublicTarget(n)))]
    const text = `修改结果未确认：${edit.unconfirmedTargets.length} 个目标${names.length ? `（${names.slice(0, 4).join('、')}${names.length > 4 ? ' 等' : ''}）` : ''}`
    if (!pending.some((l) => l.text === text)) pending.push(line('edit-unconfirmed', text, 'pending', 'receipt'))
  }
  if (s.errorCount > 0 && !knownFailedEdit && !remainingItems.some((x) => /报错|失败/.test(x))) {
    addLimit('tool-errors', `本轮工具报错 ${s.errorCount} 次（是否已恢复见操作记录）`, 'confirmed')
  }

  // --- verification claims from the reply (reported; evidence required for "pass") ---
  const passClaims: string[] = []
  const verification: CloseoutLine[] = []
  for (const g of segs) {
    if (g.kind !== 'verification') continue
    const text = cleanOutcomeLine(g.text, 220)
    if (!text) continue
    verification.push(line('reply-verification', text, 'reported', 'final-reply'))
    if (CLOSEOUT_PASS_CLAIM.test(text) && /(?:通过|passed|成功|一致)/iu.test(text) && passClaims.length < 3) passClaims.push(text)
    if (verification.length >= 4) break
  }
  const testsClaimed = passClaims.length > 0
  const corroboration = { testsClaimed, testsConfirmed, passClaims }
  if (testsClaimed && !testsConfirmed) {
    evidenceLimits.push(line('test-claim-unverified', '证据局限：最终答复提到测试通过或回读核对一致，但未找到对应的测试通过回执；通过数与核验结论尚未独立核实', 'pending', 'receipt'))
  }

  // --- AI interpretation: only a covering, fresh waypoint; never a fact ---
  const wp = turn.waypoint
  const staleNotice = waypointStaleNotice(turn, { factsOnly, paused })
  const aiWp = wp?.isAiGenerated === true
  const answerSeq = typeof fact.seq === 'number' ? fact.seq : 0
  const covers = aiWp && typeof wp?.coveredSeq === 'number' && wp.coveredSeq >= answerSeq && staleNotice === undefined && wp.stale !== true
  const interpretation: CloseoutLine[] = []
  if (aiWp && covers && !factsOnly) {
    const done = safeUnitsNarrative(wp!.doneSummary, turn.units)
    if (done && !CLOSEOUT_GENERIC_HEAD.test(done)) interpretation.push(line('ai-summary', clipCloseout(done, 160), 'ai-interpretation', 'ai-waypoint'))
    for (const d of wp!.keyDecisions ?? []) {
      const t = safeUnitsNarrative(d, turn.units)
      if (t && !interpretation.some((x) => x.text === t)) interpretation.push(line('ai-decision', clipCloseout(t, 120), 'ai-interpretation', 'ai-waypoint'))
      if (interpretation.length >= 3) break
    }
  }
  const aiWithheld = aiWp && !covers
  const speculation: CloseoutLine[] = []

  // --- headline & status: business conclusion first; counts never lead ---
  const firstSentence = (t: string, max: number): string => {
    const sentence = splitReplySentences(t)[0] ?? t
    return clipCloseout(sentence, max)
  }
  const joinHead = (parts: string[], max: number): string => {
    const out: string[] = []
    for (const p of parts) {
      const t = p.replace(/[。；;]+$/u, '').trim()
      if (!t || out.includes(t)) continue
      if (closeoutLen([...out, t].join('；')) > max) break
      out.push(t)
    }
    return out.length ? out.join('；') + '。' : ''
  }
  const planOnly = conclusions.length === 0 && deliverables.length === 0 && plans.length > 0 && confirmed.length <= 1
  let headline: CloseoutLine
  if (conclusions.length) {
    // The headline is the overall conclusion, not mechanically the first row:
    // a verdict table with scenario rows is combined into one summary line, and
    // a conclusion section with two leading findings lists both of them.
    const verdicts: string[] = []
    for (const c of conclusions) {
      for (const sentence of splitReplySentences(c.text)) {
        const m = /(?:复核结论|判定|结论|结果|verdict)[：:]\s*([^。！？!?]+)/iu.exec(sentence)
        if (!m) continue
        const verdict = m[1]!.trim()
        const scenario = /(?:情景|场景|条件|阶段|班次|时间段|组别|批次|地区|类别)[：:]\s*([^；;，,]+)/u.exec(sentence)?.[1]?.trim()
        const people = /(?:同时在场|人数|规模|数量)[：:]\s*([^；;，,]+)/u.exec(sentence)?.[1]?.trim()
        const label = scenario ? `${scenario}${people ? `（${people}）` : ''}` : ''
        if(c.code==='reply-verdict'&&!label)continue
        const piece = label ? `${label}：${verdict}` : verdict
        if (verdict && !verdicts.includes(piece)) verdicts.push(piece)
      }
    }
    let headText = ''
    if(verdicts.length){
      headText=joinHead(verdicts,118)
      // A later exception or last scenario cannot vanish behind older rows.
      if(verdicts.length>1&&headText&&!headText.includes(verdicts[verdicts.length-1]!))
        headText=joinHead([verdicts[verdicts.length-1]!],118)||'各项结果较长，请查看下方完整结论。'
    }
    if (!headText && conclusions.length >= 2 && conclusions[0]!.code === 'reply-conclusion' && conclusions[1]!.code === 'reply-conclusion') {
      headText = joinHead([conclusions[0]!.text, conclusions[1]!.text], 118)
    }
    const base = conclusions[0]!
    // Preserve the scope of a reported total and an immediately following
    // exclusion. No implied total or independent verification from a table.
    if(!base.code.includes('verdict')&&/(?:合计|小计|累计|总计|可确认|确认范围)/u.test(base.text)){
      const at=segs.findIndex(g=>g.text===base.text)
      const next=at>=0?segs[at+1]:undefined
      if(next&&!next.table&&!next.isPlan&&next.section===segs[at].section&&
         /(?:不含|不计入|不是|未纳入|未包含|不能|未知|未确认|未估算|未补|待补|未核实)/u.test(next.text)&&
         closeoutLen(base.text+next.text)<=120)headText=base.text+next.text
    }
    // A single overall verdict followed by two independently quantified
    // blockers. Keep both complete reported statements or neither. No new math.
    // Never replace the actual decision with two figures if the source is a
    // question, a hypothetical, a past plan, a negation or a revised verdict.
    // Require a categorical current conclusion; otherwise keep the usual headline.
    const currentNegativeVerdict=/(?:不可行|无法满足|不能同时(?:满足|进行)|不符合(?:要求|条件)?)[。！：:]?$/u.test(base.text)&&
      !/[?？…]|(?:原先|原来|原定|原计划|原方案|旧案|旧方案|以前|此前|曾经|曾是|当时|早先|原本|历史|假定|假设|假如|如果|若|倘|一旦|除非|可能|也许|未必|并非|并不是|不是|不一定|尚待|尚未|待核|未核|不确定|是否|未能确认|不能断言|仅当|只在|仅在|只按|不见得)/u.test(base.text)
    if(!factsOnly&&!paused&&status==='completed'&&currentNegativeVerdict){
      // Physical paragraph/list membership, not just two matching strings anywhere in a section.
      // An intervening decision or a separate option can never be erased by this shortcut.
      const at=segs.findIndex(g=>g.text===base.text)
      const first=segs[at],a=at>=0?segs[at+1]:undefined
      const b=first&&a&&a.block===first.block+1?segs.find((g,i)=>i>at+1&&g.block===a.block+1):undefined
      const blocker=(g:ReplySeg|undefined):g is ReplySeg=>!!g&&g.bullet&&!g.table&&!g.isPlan&&!isProcess(g)&&
        g.section===first?.section&&chosen.has(g)&&/^[^，。；：:]{1,12}(?:不足|超限|超支|短缺|不够|超标)[：:]/u.test(g.text)&&
        /\d/u.test(g.text)&&!/[?？…]|原先|原定|旧案|旧方案|此前|曾经|如果|假设|例如|原计划/u.test(g.text)
      if(first&&!first.bullet&&!first.table&&blocker(a)&&blocker(b)&&
        a.text.split(/[：:]/u,1)[0]!==b.text.split(/[：:]/u,1)[0]&&
        !segs.some(g=>g.section===first.section&&g!==first&&g!==a&&g!==b&&
          /(?:可以(?:举办|执行|实施|采用)|(?:方案|计划)(?:可行|通过)|改为|改期后|最终改选|更正为|修正为)/u.test(g.text))){
        const pair=[a.text,b.text]
        if(closeoutLen(pair.join(' '))>116){
          // A complete total followed by its shortfall is self-contained.
          // Only elide an arithmetic breakdown, never a qualifier.
          const m=/^([^：:]+[：:])([^；。]*[=＝][^；。]*)；([^；。]*(?:最多|合计|总计)[^；。]*比[^；。]*(?:少|多|差)\s*\d+[^；。]*。)$/u.exec(pair[0])
          if(m&&!/未|不|除非|仅限|前提|若|暂|估计/u.test(m[2]))pair[0]=m[1]+m[3]
        }
        if(closeoutLen(pair.join(' '))<=116)headText=pair.join(' ')
      }
    }
    // A report can put the operative alternative in the very next sentence.
    // Require a complete, independently presentable comparison with its own
    // explicit restriction. Never join across sections, options or corrections.
    if(!factsOnly&&!paused&&status==='completed'&&base.code==='reply-conclusion'&&
       /(?:不能|无法|不足以|不满足|不支持)/u.test(base.text)&&
       !/原先|曾经|旧方案|如果|假设|示例|是否|尚未核实|[?？…]/u.test(base.text)){
      const first=segs[0],next=segs[1]
      if(first?.text===base.text&&next&&first.block===next.block&&first.section===next.section&&
         !first.bullet&&!first.table&&!isProcess(first)&&!first.isPlan&&
         next.kind==='deliverable'&&next.isLimit&&!next.isPlan&&!next.bullet&&!next.table&&
         closeoutLen(next.text)<=116&&cleanOutcomeLine(next.text,116)===next.text&&
         /^[^；。]*\d[^；。]*；[^；。]*\d[^；。]*[。！]$/u.test(next.text)&&
         /(?:未获批|待批|未确认|未落实|不能承诺|尚未批准)/u.test(next.text)&&
         !/[?？…]|假设|示例|例如|原先|旧方案/u.test(next.text)&&
         !segs.slice(2).some(g=>{
           if(g.block===next.block)return true
           // A source-list title isn't a correction. An explicitly superseded
           // preliminary judgment applies to the earlier plan only.
           if(g.bullet&&/^(?:最终)?(?:更正|修正)通知$/u.test(g.text))return false
           if(/(?:更正|修正|改为|撤回|作废|已获批|已批准|现已|最终改选|supersed|correction)/iu.test(g.text))return true
           return /推翻/u.test(g.text)&&!/(?:阶段判断|初步判断|原先判断)[^。]*已被[^。]*推翻[；，]最终[^。]*不可/u.test(g.text)
         })){
        headText=closeoutLen(base.text+next.text)<=118?base.text+next.text:next.text
      }
    }
    headText=headText.replace(/[：:]；/gu,'：')
    headline = { ...base, key: `headline:${base.key}`, code: 'headline-conclusion', text: headText || firstSentence(base.text, 120) }
  } else if (deliverables.length) {
    const base = deliverables[0]!
    // A short verdict often precedes its quantified scope. Carry both complete
    // sentences from one explicit conclusion, never a plan or a partial table row.
    const at=segs.findIndex(g=>g.text===base.text)
    const a=segs[at],b=at>=0?segs[at+1]:undefined
    const pair=!factsOnly&&!paused&&a&&b&&at>=cutoff&&CLOSEOUT_CONCLUSION_SECTION.test(a.section)&&
      !isProcess(a)&&a.section===b.section&&!a.isPlan&&!b.isPlan&&!a.table&&!b.table&&
      b.kind==='deliverable'&&b.text===deliverables[1]?.text&&/\p{Number}/u.test(b.text)&&
      closeoutLen(base.text+' '+b.text)<=120
    headline = { ...base, key: `headline:${base.key}`, code: 'headline-deliverable', text: pair?base.text+' '+b.text:firstSentence(base.text,120) }
  } else if (verification.length) {
    const first = verification[0]!
    headline = line('headline-verification', `最终答复报告了验证结果（未独立核实）：${firstSentence(first.text, 100)}`, 'reported', 'final-reply')
  } else if (confirmed.length > 1) {
    const base = confirmed[1]!
    headline = { ...base, key: `headline:${base.key}`, code: 'headline-confirmed', text: clipCloseout(base.text, 120) }
  } else if (plans.length) {
    headline = line('headline-plan', `最终答复给出的是后续计划，尚未确认完成：${firstSentence(plans[0]!.text, 90)}`, 'reported', 'final-reply')
  } else {
    headline = line('headline-none', status === 'completed' ? '本轮已结束并记录了最终答复，但未摘录到明确结论' : '本轮已结束，尚未确认具体成果', 'pending', 'receipt')
  }
  // An opening decision can be tagged as a reason, while a calculation
  // formula is mistaken for the outcome. Promote just the intact, attributed
  // restriction. Do not derive a number or grant from a table or a fragment.
  if(status==='completed'&&!factsOnly&&!paused&&!s.errorCount&&!edit.failedTargets.length&&
     !edit.confirmedFileCount&&cutoff<=0&&segs[0]&&
     (headline.code==='headline-verification'||headline.code==='headline-none'||
       /(?:公式|核算|去重|计算方式|计算方法|计数规则|[＝=])/u.test(headline.text))){
    const index=segs.findIndex((g,i)=>i<3&&g.section===segs[0].section&&!isProcess(g)&&
      !g.bullet&&!g.table&&!g.isPlan&&/^(?:最终口径|最终决定|最终结论|修订结果|最新结论)(?:是|为)?[：:]/u.test(g.text)&&
      /(?:待[^。；]{0,8}批|未获批|未授权|没有[^。；]{0,6}授权|未批准|不可执行|尚未确认)/u.test(g.text)&&
      !/[?？…]|假设|示例|如果|原先|曾经|旧方案|草稿/u.test(g.text)&&
      closeoutLen(g.text)<=116&&cleanOutcomeLine(g.text,116)===g.text&&/[。！]$/u.test(g.text))
    if(index>=0&&!segs.slice(index+1).some(g=>
      /^(?:最终口径|最终决定|最终结论|修订结果|最新结论)|更正|作废|撤回|改为|已(?:经)?(?:获批|批准|授权)|推翻|correction|superseded/iu.test(g.text))){
      const selected=segs[index]!.text
      headline=line('headline-conclusion',selected,'reported','final-reply')
      // Preserve the complete counterfactual including its non-adoption, even
      // if the first eight table rows already filled the usual limit list.
      const alternative=segs.find((g,i)=>i>index&&!g.table&&!g.bullet&&
        /^(?:若|如果|仅当)/u.test(g.text)&&/\d/u.test(g.text)&&
        /(?:不采用|未采纳|未采用|不予采纳|尚未采纳)/u.test(g.text)&&
        !/[？?…]/u.test(g.text)&&/[。！]$/u.test(g.text)&&closeoutLen(g.text)<=160)
      if(alternative)addLimit('reply-limit',alternative.text,'reported')
    }
  }
  // A qualification referring to a different option is not self-contained.
  // Retain it in the detail; quote the intact opening verdict and its caveat.
  if(status==='completed'&&!factsOnly&&!paused&&!s.errorCount&&!edit.failedTargets.length&&
     !edit.confirmedFileCount&&cutoff<=0&&headline.certainty==='reported'&&
     /^(?:该|此|上述)(?:金额|数字|估算|方案|费用|数值)(?:只有|仅|须|需|要在)/u.test(headline.text)){
    const a=segs[0],b=segs[1]
    if(a&&b&&a.block===b.block&&a.section===b.section&&!isProcess(a)&&
       !a.table&&!b.table&&!a.bullet&&!b.bullet&&!a.isPlan&&!b.isPlan&&
       /(?:不能|无法|尚未|不可|仍有)/u.test(a.text)&&/\d/u.test(a.text)&&
       /(?:待核实|未核实|待确认|未确认|待查|待复核)/u.test(a.text)&&
       /^(?:不得|不能|不可|尚不能|不代表)/u.test(b.text)&&
       [a,b].every(g=>/[。！]$/u.test(g.text)&&cleanOutcomeLine(g.text,116)===g.text&&
         !/[?？…]|假设|示例|如果|原先|曾经|旧方案|草稿|初步|最初|此前/u.test(g.text))&&
       closeoutLen(a.text+b.text)<=116&&!segs.slice(2).some(g=>
         /(?:更正|修正|修订结果|作废|撤回|现已|已补齐全部|已全部|最终确认|取代|推翻|supersed|correction)/iu.test(g.text))){
      headline=line('headline-conclusion',a.text+b.text,'reported','final-reply')
    }
  }
  // For an authored document, the response itself is the deliverable. Quote
  // a complete opening sentence, never infer that the document was sent.
  if(headline.code==='headline-none'&&status==='completed'&&!factsOnly&&!paused&&!digest.truncated&&
     !s.errorCount&&!edit.failedTargets.length&&!edit.confirmedFileCount){
    const section=segs[0]?.section
    const isBody=/^(?:通知正文|邮件正文|公告正文|邀请函正文|正文|message body|notice|email body)$/iu
    if(section&&isBody.test(section)&&!segs.some(v=>v.section!==section&&isBody.test(v.section))){
      const sentence=segs.find(g=>g.section===section&&!g.table&&!g.bullet&&closeoutLen(g.text)>=12&&/[。！？.!?]$/u.test(g.text))
      if(sentence&&!sentence.isPlan&&!sentence.isLimit&&closeoutLen(sentence.text)<=100&&
          !/[?？…]|^>|https?:|[<>]|(?:更正|修正|更改为|作废|以此为准|correction|superseded)/iu.test(replyText)){
        const body=cleanOutcomeLine(sentence.text,100)
        if(body===sentence.text)headline=line('headline-deliverable','正文摘录 · '+body,'reported','final-reply')
      }
    }
  }
  if(digest.truncated&&replyText==='…'){
    headline=line('headline-truncated','答复过长，无法完整摘录结论。请查看原答复。','pending','receipt')
  }
  const statusLine = status === 'completed'
    ? (planOnly ? '本轮已结束；最终答复为后续计划，未确认完成' : '本轮已完成，已记录最终答复')
    : status === 'aborted' ? '本轮已中止，仅保留已记录内容' : '本轮未完成，仅保留已记录内容'
  const tone: CompletionOutcomeSummary['tone'] = status === 'completed' ? 'ok' : status === 'aborted' ? 'warn' : 'critical'
  const stats: CloseoutStats = {
    files: edit.confirmedFileCount, steps: s.stepCount, tools: s.toolCount, duration: formatDuration(s.durationMs),
    ...(Number.isSafeInteger(turn.presentedMaterialCount) && turn.presentedMaterialCount! > 0 && turn.presentedMaterialCount! <= 4096 &&
      Number.isSafeInteger(turn.presentedMaterialThroughSeq) && turn.presentedMaterialThroughSeq! > 0 &&
      (options.throughSeq === undefined || Number.isSafeInteger(options.throughSeq) && turn.presentedMaterialThroughSeq! <= options.throughSeq) ? { presentedMaterials: turn.presentedMaterialCount } : {}),
    failedTargets: edit.failedTargets.length, unconfirmedTargets: edit.unconfirmedTargets.length,
    pendingCommands: unknownCmds.length + statusOnly.length, testsConfirmed,
  }
  const statsText = `执行 ${s.stepCount} 步 · 工具调用 ${s.toolCount} 次 · 已确认改动 ${edit.confirmedFileCount} 个文件${stats.presentedMaterials !== undefined ? ` · 已记录展示 ${stats.presentedMaterials} 份材料` : ''}${edit.failedTargets.length ? ` · 失败目标 ${edit.failedTargets.length} 个` : ''} · 耗时 ${formatDuration(s.durationMs)}`
  return {
    version: 'fix14-closeout-v1', turnId: turn.turnId, turnIndex: turn.turnIndex, status, statusLine, tone,
    headline, conclusions, reasons, deliverables, confirmed, limits, verification, plans, pending, evidenceLimits,
    interpretation, speculation,
    reply: {
      present: true,
      ...(typeof fact.seq === 'number' ? { seq: fact.seq } : {}),
      totalChars: digest.totalChars, truncated: digest.truncated, omittedChars: digest.omittedChars,
      text: replyText,
    },
    aiWithheld,
    ...(aiWithheld ? { staleAiNotice: '现有 AI 小结早于最终答复或尚未覆盖最终答复，未用于完成态结论。' } : {}),
    stats, statsText, corroboration,
  }
}

/** All reader-visible text of a closeout summary (tests / copy / audit). */
export function completionOutcomeText(summary: CompletionOutcomeSummary): string {
  const lines = [
    summary.statusLine, summary.headline.text,
    ...summary.conclusions.map((l) => l.text),
    ...summary.reasons.map((l) => l.text),
    ...summary.deliverables.map((l) => l.text),
    ...summary.confirmed.map((l) => l.text),
    ...summary.limits.map((l) => l.text),
    ...summary.verification.map((l) => l.text),
    ...summary.plans.map((l) => l.text),
    ...summary.pending.map((l) => l.text),
    ...summary.evidenceLimits.map((l) => l.text),
    ...summary.interpretation.map((l) => l.text),
    ...summary.speculation.map((l) => l.text),
    summary.statsText,
  ]
  return lines.filter(Boolean).join('\n')
}

/* ---- Step rows (full list + key steps) ---------------------------- */

export type TurnStepState =
  | 'completed' | 'active' | 'failed' | 'aborted' | 'waiting_user'
  | 'error_continued' | 'edit_failed' | 'partial'

export interface TurnStepRow {
  unitId: string
  /** Stable action id (same as `unitId`); the paginated list is a list of actions, not raw steps. */
  actionId: string
  title: string
  titleIsAi: boolean
  /** AI role; undefined in facts-only / no-AI mode. */
  role?: UnitBranchRole
  status: RunStatus
  stateKey: TurnStepState
  stateLabel: string
  timeText: string
  toolCount: number
  errorCount: number
  /** `工具报错 N`; empty when no tool errors. */
  errorLabel: string
  /**
   * Shared A2 helper result for this action (`已恢复` / partial / undefined);
   * a following unit or unrelated success never counts.
   */
  recoveryNote: string | undefined
  /** Number of raw execution steps covered by this action, e.g. `步骤 1–3`. */
  sourceStepRangeLabel: string
  /** Parsed source range backing `sourceStepRangeLabel`; null when no step/seq info exists. */
  sourceStepRange: { start: number; end: number; kind: 'step' | 'seq' } | null
  /** Confirmed edits and failed/unconfirmed notices for this step; never counts failures as changed files. */
  editSummary: string
  failedEditTargets: string[]
  unconfirmedEditTargets: string[]
  /** Neutral historical note (`曾请求确认`); empty for current pending prompts. */
  waitNote: string
  /** True only when the caller passed a current pending confirmation for this unit. */
  pendingNow: boolean
  isError: boolean
}

export type TurnKeyStep = TurnStepRow

function clockText(ts: number | undefined): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '--:--'
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function stepTimeText(unit: IntentUnit): string {
  if (typeof unit.endedAt === 'number') return `${clockText(unit.startedAt)}–${clockText(unit.endedAt)}`
  return clockText(unit.startedAt)
}

export interface UnitOutcomeState {
  stateKey: TurnStepState
  stateLabel: string
  isError: boolean
  hasToolError: boolean
  hasFailedEdit: boolean
  hasUnconfirmedEdit: boolean
  isPartial: boolean
  /** Shared A2 helper result (`已恢复` / `x 项已恢复，y 项待核查` / undefined). */
  recoveryNote: string | undefined
}

function parseStepNumbers(unit: IntentUnit): number[] {
  const out: number[] = []
  for (const id of unit.stepIds ?? []) {
    if (typeof id !== 'string') continue
    const m = /:s(\d+)$/.exec(id)
    if (m) out.push(Number(m[1]))
  }
  return out
}

/** Raw execution-step range covered by an action (unit), for action rows. */
export function unitSourceStepRange(unit: IntentUnit): { label: string; range: { start: number; end: number; kind: 'step' | 'seq' } | null } {
  const nums = parseStepNumbers(unit)
  if (nums.length > 0) {
    const start = Math.min(...nums)
    const end = Math.max(...nums)
    return {
      label: start === end ? `步骤 ${start}` : `步骤 ${start}–${end}`,
      range: { start, end, kind: 'step' },
    }
  }
  const seq = Array.isArray(unit.seqRange) ? unit.seqRange : []
  const a = seq[0]
  if (typeof a === 'number' && Number.isFinite(a)) {
    const b = typeof seq[1] === 'number' && Number.isFinite(seq[1]) ? seq[1] : a
    return {
      label: a === b ? `事件 ${a}` : `事件 ${a}–${b}`,
      range: { start: a, end: b, kind: 'seq' },
    }
  }
  return { label: '', range: null }
}

/**
 * Shared outcome mapping for step rows, key steps, waypoint step rows and
 * live cards. A completed unit that had tool errors or failed edits is never
 * green "完成":
 *   failed edits + confirmed edits -> partial (`部分成功`)
 *   failed edits (none confirmed)  -> edit_failed (`修改失败`)
 *   tool errors, no failed edits   -> error_continued (`报错后继续`)
 *   clean completed                -> completed (`完成`)
 * Open units keep their live status; a stale factual status never turns green.
 */
export function unitOutcomeState(unit: IntentUnit): UnitOutcomeState {
  const confirmed = uniqueStrings(unit.fileChanges ?? [])
  const failedTargets = uniqueStrings(unit.failedEditTargets ?? [])
  const unconfirmed = uniqueStrings(unit.unconfirmedEditTargets ?? [])
  const failureCount = Math.max(0, unit.editFailureCount ?? 0)
  const hasFailedEdit = failedTargets.length > 0 || failureCount > 0
  const hasUnconfirmedEdit = unconfirmed.length > 0
  const hasToolError = (unit.errorCount ?? 0) > 0
  const hasOperationFailure=(unit.tools??[]).some(t=>!!operationFailureOf(t))
  const recoveryNote = linkedRecoveryNote(unit)
  const open = isUnitOpen(unit)
  const isError = hasToolError || hasOperationFailure || hasFailedEdit || hasUnconfirmedEdit || unit.status === 'failed'

  let stateKey: TurnStepState
  let stateLabel: string
  let isPartial = false
  if (open) {
    if (unit.status === 'waiting_user') {
      stateKey = 'waiting_user'
      stateLabel = '等待确认'
    } else {
      // An open unit is still running even if its factual status is stale
      // (e.g. restored logs without endedAt); never label it "完成".
      stateKey = 'active'
      stateLabel = ACTIVE_UNIT_STATUSES.has(unit.status) ? (UNIT_STATE_LABEL[unit.status] ?? '进行中') : '进行中'
    }
  } else if (unit.status === 'failed') {
    stateKey = 'failed'; stateLabel = '失败'
  } else if (unit.status === 'aborted') {
    stateKey = 'aborted'; stateLabel = '已中止'
  } else if (hasFailedEdit && confirmed.length > 0) {
    isPartial = true
    stateKey = 'partial'
    stateLabel = hasToolError ? '部分成功（有报错）' : '部分成功'
  } else if (hasFailedEdit) {
    stateKey = 'edit_failed'
    stateLabel = hasToolError ? '修改失败（有报错）' : '修改失败'
  } else if (hasUnconfirmedEdit && confirmed.length > 0) {
    isPartial = true
    stateKey = 'partial'
    stateLabel = hasToolError ? '部分成功（有报错）' : '部分成功'
  } else if (hasUnconfirmedEdit) {
    stateKey = 'edit_failed'
    stateLabel = '修改结果未确认'
  } else if (hasToolError || hasOperationFailure) {
    stateKey = 'error_continued'
    stateLabel = hasToolError?'报错后继续':'操作失败后继续'
  } else if (unit.status === 'completed') {
    stateKey = 'completed'; stateLabel = '完成'
  } else {
    stateKey = 'active'; stateLabel = UNIT_STATE_LABEL[unit.status] ?? '进行中'
  }
  return { stateKey, stateLabel, isError, hasToolError, hasFailedEdit, hasUnconfirmedEdit, isPartial, recoveryNote }
}

function buildStepRow(unit: IntentUnit, options: { allowAi: boolean; pendingNow: boolean }): TurnStepRow {
  const ai = options.allowAi ? unit.ai : undefined
  const aiTitle = safeUnitNarrative(ai?.extremeTitle, unit)
  const title = aiTitle || cleanText(unit.factTitle) || '未命名步骤'
  const state = unitOutcomeState(unit)
  const failedEditTargets = uniqueStrings(unit.failedEditTargets ?? [])
  const unconfirmedEditTargets = uniqueStrings(unit.unconfirmedEditTargets ?? [])
  const range = unitSourceStepRange(unit)
  return {
    unitId: unit.unitId,
    actionId: unit.unitId,
    title,
    titleIsAi: aiTitle !== '',
    role: ai?.role && ai.role !== 'unclassified' ? ai.role : undefined,
    status: unit.status,
    stateKey: state.stateKey,
    stateLabel: state.stateKey === 'waiting_user' ? (options.pendingNow ? '需要你确认' : '等待确认') : state.stateLabel,
    timeText: stepTimeText(unit),
    toolCount: (unit.tools ?? []).length,
    errorCount: unit.errorCount,
    errorLabel: unit.errorCount > 0 ? `工具报错 ${unit.errorCount}` : '',
    recoveryNote: state.recoveryNote,
    sourceStepRangeLabel: range.label,
    sourceStepRange: range.range,
    editSummary: unitEditSummaryText(unit),
    failedEditTargets,
    unconfirmedEditTargets,
    waitNote: unit.hasUserWait && !options.pendingNow ? '曾请求确认' : '',
    pendingNow: options.pendingNow,
    isError: state.isError,
  }
}

export interface TurnStepsOptions {
  factsOnly?: boolean
  /** Set for the active turn: only the unit currently waiting for confirmation gets pendingNow. */
  pendingNowUnitId?: string
}

/**
 * Complete ordered step rows for a turn. AI titles/roles are read only when
 * allowed; `factsOnly` falls back to deterministic fact titles and no roles.
 */
export function turnSteps(turn: TurnJourney, options: TurnStepsOptions = {}): TurnStepRow[] {
  const allowAi = options.factsOnly !== true
  return (turn.units ?? []).map((unit) => buildStepRow(unit, {
    allowAi,
    pendingNow: options.pendingNowUnitId !== undefined && unit.unitId === options.pendingNowUnitId,
  }))
}

/**
 * A short, ordered set of key steps (errors/recoveries, spine/high-importance
 * steps, confirmed edits, the final step). Never dumps the full list.
 */
export function turnKeySteps(turn: TurnJourney, max = 6, options: TurnStepsOptions = {}): TurnKeyStep[] {
  const limit = Math.floor(max)
  if (!Number.isFinite(limit) || limit <= 0) return []
  const units = turn.units ?? []
  const rows = turnSteps(turn, options)
  if (rows.length <= limit) return rows
  const scored = rows.map((row, index) => {
    const unit = units[index]
    let score = 0
    const failedEdits = row.failedEditTargets.length > 0 || (unit.editFailureCount ?? 0) > 0
    if (row.errorCount > 0) score += 100
    if (failedEdits) score += 100
    if (row.stateKey === 'edit_failed' || row.stateKey === 'partial') score += 100
    if (row.stateKey === 'error_continued') score += 90
    if (row.recoveryNote) score += 20
    if (row.stateKey === 'failed' || row.stateKey === 'aborted') score += 80
    const role = options.factsOnly === true ? undefined : unit.ai?.role
    if (role === 'spine') score += 60
    else if (role && BRANCH_ROLES.has(role)) score += 15
    if (unit.importance === 'high') score += 40
    if ((unit.fileChanges ?? []).length > 0) score += 35
    if ((unit.retryCount ?? 0) > 0) score += 25
    if (unit.hasUserWait) score += 15
    if (index === rows.length - 1) score += 30
    if (index === 0) score += 10
    if (row.toolCount > 0) score += 5
    return { row, index, score }
  })
  const picked = scored
    .slice()
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
  const lastIndex = rows.length - 1
  if (!picked.some((x) => x.index === lastIndex)) {
    if (picked.length >= limit) picked.pop()
    const last = scored[lastIndex]
    if (last) picked.push(last)
  }
  return picked.sort((a, b) => a.index - b.index).map((x) => x.row)
}

/* ---- Per-level turn summary (WaypointCard) ------------------------ */

export interface TurnSummaryStat {
  key: 'steps' | 'actions' | 'tools' | 'files' | 'toolErrors' | 'duration'
  label: string
  value: string
}

export interface TurnSixPanel {
  doneSummary: string
  doneSummaryIsAi: boolean
  /** Raw execution steps (`turn.stats.stepCount`). */
  executionStepCount: number
  /** Curated actions (`turn.units.length`). */
  actionCount: number
  /** Turn-wide confirmed edits, kept separate from failed notices. */
  confirmedEditSummary: string
  filesChanged: string[]
  fileEditCounts: Record<string, number>
  openIssues: string[]
  openIssuesIsAi: boolean
  shiftLabel: string
  keyDecisions: string[]
  keyDecisionsIsAi: boolean
  editNotices: EditNotice[]
  coveredSeq?: number
  endedAt?: number
  /** Time label for the summary source; deterministic turn end time when available. */
  timeText: string
  isAiGenerated: boolean
  topicReset: boolean
  topicResetReason?: string
}

export interface TurnSummaryOptions {
  level: SummaryLevel
  factsOnly?: boolean
  /** Paused: existing AI stays visible, but no automatic update may be promised. */
  paused?: boolean
  fallbackStatus?: RunStatus
  /** Key-step cap for medium/low (default 6, clamped to 4..6 by the UI). */
  maxKeySteps?: number
}

export interface TurnSummaryView {
  turnId: string
  turnIndex: number
  level: SummaryLevel
  status: 'completed' | 'aborted' | 'failed'
  stateKey: 'completed' | 'aborted' | 'failed'
  stateLabel: string
  tone: 'ok' | 'warn' | 'critical'
  // ---- always-visible preview (all levels) ----
  /** One-sentence conclusion: AI doneSummary / fact waypoint / factual fallback. */
  conclusion: string
  conclusionIsAi: boolean
  conclusionSource: 'ai' | 'fact'
  openIssues: string[]
  openIssuesIsAi: boolean
  editNotices: EditNotice[]
  editOutcome: EditOutcome
  topicReset: boolean
  topicResetReason?: string
  // ---- high and above ----
  /** `[]` at extreme. */
  keyNumbers: TurnSummaryStat[]
  /** Main outcome line distinct from `conclusion`; `''` at extreme or when nothing distinct exists. */
  keyResult: string
  keyResultIsAi: boolean
  /** `[]` at extreme. */
  keyDecisions: string[]
  // ---- medium and above ----
  /** `[]` at extreme/high; at most `maxKeySteps` short rows. */
  keySteps: TurnKeyStep[]
  /** Aggregated A2 recovery note over all units (`已恢复` only when complete). */
  recoveryNote?: string
  /** Raw execution steps (`turn.stats.stepCount`), distinct from actions. */
  executionStepCount: number
  /** Number of curated actions (`turn.units.length`); equals `stepsTotal` (legacy name). */
  actionCount: number
  // ---- low (and manual "查看本轮步骤" at any level) ----
  stepsTotal: number
  /** True for `low`; the component combines this with "is last turn" for the default. */
  defaultStepsOpen: boolean
  // ---- six-item review panel (always available via manual toggle) ----
  six: TurnSixPanel
  /** B2: old-summary-not-covering-new-reply notice; absent unless the waypoint is stale. */
  staleNotice?: string
}

/**
 * Per-level summary of a finished turn. The four levels are genuinely
 * different views of the same facts:
 *   extreme -> conclusion + open issues / edit notices only
 *   high    -> + key numbers, key decisions / main outcome
 *   medium  -> + key steps and failure/recovery lines (maxKeySteps)
 *   low     -> + full step list (rendered paginated by the component, 20/page)
 * All levels still expose the gated `six` review panel and `stepsTotal` so
 * the six-item review and manual step browsing work everywhere.
 */
export function turnSummaryView(turn: TurnJourney, options: TurnSummaryOptions): TurnSummaryView {
  const level = options.level
  const factsOnly = options.factsOnly === true
  const paused = options.paused === true
  const allowAi = !factsOnly
  const outcome = completedOutcomeSummary(turn, { factsOnly, paused, fallbackStatus: options.fallbackStatus })
  const staleNotice = waypointStaleNotice(turn, { factsOnly, paused })
  const edit = collectEditOutcome(turn)
  const s = turn.stats
  const wp = factsOnly && turn.waypoint?.isAiGenerated ? undefined : turn.waypoint
  const aiWp = allowAi && !!wp && wp.isAiGenerated === true
  // A stale AI summary is not the conclusion: fall back to the fact waypoint /
  // deterministic facts and surface the single staleNotice instead.
  const rawAiDone = allowAi && staleNotice === undefined && turn.waypoint?.isAiGenerated === true && turn.waypoint?.headlineFromFacts !== true ? cleanText(turn.waypoint?.doneSummary) : ''
  const safeAiDone = safeUnitsNarrative(rawAiDone, turn.units)
  const factWpDone = wp && (!wp.isAiGenerated || wp.headlineFromFacts === true) ? cleanText(wp.doneSummary) : ''
  const safeFactWpDone = safeNarrative(factWpDone)

  let conclusion: string
  let conclusionIsAi = false
  if (outcome.status === 'completed') {
    if (aiWp && safeAiDone !== '' && !GENERIC_STATUS_TEXT.test(safeAiDone)) {
      conclusion = safeAiDone
      conclusionIsAi = true
    } else if (testReportHeadline(turn, edit) || fileOutcomeHeadline(turn)) {
      conclusion = factCompletionHeadline(turn, edit)
    } else if (safeFactWpDone !== '' && !GENERIC_STATUS_TEXT.test(safeFactWpDone) && factDoneIsConsistent(safeFactWpDone, edit)) {
      conclusion = safeFactWpDone
    } else {
      conclusion = factCompletionHeadline(turn, edit)
    }
  } else {
    conclusion = factUnfinishedTail(turn, edit, outcome.status)
  }

  const showHigh = level !== 'extreme'
  const showMedium = level === 'medium' || level === 'low'

  const rawOpenIssues = (wp?.openIssues ?? [])
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .map((x) => x.trim())
  const safeOpenIssues = rawOpenIssues.map((x) => safeUnitsNarrative(x, turn.units)).filter(Boolean)
  // Old cached issue text is display-checked too: keep valid items, and only
  // when every item was rejected fall back to this turn's deterministic issues.
  const openIssues = safeOpenIssues.length > 0 ? safeOpenIssues
    : (rawOpenIssues.length > 0 ? factNarrativeForTurn(turn).openIssues : [])
  const openIssuesUseAi = aiWp && wp?.openIssuesFromFacts!==true && safeOpenIssues.length > 0
  // Stale AI key decisions are expired interpretation, never current results.
  const allDecisions = (staleNotice !== undefined ? [] : (wp?.keyDecisions ?? []))
    .map((x) => safeUnitsNarrative(x, turn.units))
    .filter(Boolean)
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .filter((x) => x !== conclusion)
  const keyDecisions = showHigh ? allDecisions : []

  const actionCount = (turn.units ?? []).length
  const keyNumbers: TurnSummaryStat[] = showHigh ? [
    { key: 'steps', label: '执行步骤', value: String(s.stepCount) },
    { key: 'actions', label: '整理为行动', value: String(actionCount) },
    { key: 'tools', label: '工具调用', value: String(s.toolCount) },
    { key: 'files', label: '已确认改动', value: String(edit.confirmedFileCount) },
    { key: 'toolErrors', label: '工具报错', value: String(s.errorCount) },
    { key: 'duration', label: '耗时', value: formatDuration(s.durationMs) },
  ] : []

  let keyResult = ''
  let keyResultIsAi = false
  if (showHigh && outcome.status === 'completed' && keyDecisions.length === 0) {
    if (edit.confirmedFileCount > 0) {
      const names = edit.confirmedFiles.slice(0, 3).map((f) => basename(f)).join('、')
      const line = `确认修改 ${edit.confirmedFileCount} 个文件：${names}${edit.confirmedFileCount > 3 ? ' 等' : ''}`
      if (line !== conclusion && !conclusion.includes(names)) keyResult = line
    }
  }

  const keySteps: TurnKeyStep[] = showMedium
    ? turnKeySteps(turn, options.maxKeySteps ?? 6, { factsOnly })
    : []
  const recoveryNote = aggregateRecoveryNote(turn.units ?? [], outcome.status === 'completed', { turn })

  const topicReset = !factsOnly && turn.isTopicReset === true
  const shiftRaw = factsOnly ? undefined : (turn.shiftFromPrev || wp?.shiftFromPrev)
  const shiftLabel = shiftRaw ? (SHIFT_LABEL[shiftRaw] ?? shiftRaw) : '继续'
  const timeText = typeof turn.endedAt === 'number' && Number.isFinite(turn.endedAt) ? clockText(turn.endedAt) : ''

  const six: TurnSixPanel = {
    doneSummary: conclusion,
    doneSummaryIsAi: conclusionIsAi,
    executionStepCount: s.stepCount,
    actionCount,
    confirmedEditSummary: edit.confirmedSummary,
    filesChanged: [...edit.confirmedFiles],
    fileEditCounts: { ...(turn.fileEditCounts ?? {}) },
    openIssues,
    openIssuesIsAi: openIssuesUseAi,
    shiftLabel,
    keyDecisions: allDecisions,
    keyDecisionsIsAi: aiWp && allDecisions.length > 0,
    editNotices: edit.notices,
    coveredSeq: wp?.coveredSeq,
    endedAt: turn.endedAt,
    timeText,
    isAiGenerated: aiWp && staleNotice === undefined,
    topicReset,
    topicResetReason: topicReset ? turn.topicResetReason : undefined,
  }

  return {
    turnId: turn.turnId,
    turnIndex: turn.turnIndex,
    level,
    status: outcome.status,
    stateKey: outcome.stateKey,
    stateLabel: outcome.status === 'completed' ? '本轮完成' : outcome.status === 'aborted' ? '已中止' : '未完成',
    tone: outcome.tone,
    conclusion,
    conclusionIsAi,
    conclusionSource: conclusionIsAi ? 'ai' : 'fact',
    openIssues,
    openIssuesIsAi: openIssuesUseAi,
    editNotices: edit.notices,
    editOutcome: edit,
    topicReset,
    topicResetReason: topicReset ? turn.topicResetReason : undefined,
    keyNumbers,
    keyResult,
    keyResultIsAi,
    keyDecisions,
    keySteps,
    ...(recoveryNote ? { recoveryNote } : {}),
    executionStepCount: s.stepCount,
    actionCount,
    stepsTotal: actionCount,
    defaultStepsOpen: level === 'low',
    six,
    ...(staleNotice !== undefined ? { staleNotice } : {}),
  }
}

/* ====================================================================
 * Per-session Live UI state (survives LiveTab unmount / tab switches).
 *
 * The UI state lives in a module-level Map keyed by sessionId. Defaults are
 * derived from the current level / turn order unless the reader has made an
 * explicit choice; once a reader toggles or loads more, snapshot updates
 * never reset that choice. Different sessions never share entries.
 * ================================================================== */

export const LIVE_STEP_PAGE_SIZE = 20

export interface LiveUiState {
  /** Manual override for the six-item summary panel per turnId (default: collapsed at every level). */
  summaryOpen: Record<string, boolean>
  /** Manual override for the full step list per turnId. */
  stepsOpen: Record<string, boolean>
  /** Step rows currently loaded per turnId (always a page multiple, capped at total). */
  stepsShown: Record<string, number>
  /** Manual expand/collapse overrides for active-state unit cards, keyed `${turnId}:${unitId}`. */
  unitOpen: Record<string, boolean>
  /** Manual expand/collapse overrides for active-state group cards, keyed `${turnId}:${groupKey}`. */
  groupOpen: Record<string, boolean>
  /** C: manual "展开小结/收起小结" override for compact history rows per turnId. */
  historyExpanded: Record<string, boolean>
}

const liveUiStates = new Map<string, LiveUiState>()

function emptyLiveUiState(): LiveUiState {
  return { summaryOpen: {}, stepsOpen: {}, stepsShown: {}, unitOpen: {}, groupOpen: {}, historyExpanded: {} }
}

export function getLiveUiState(sessionId: string): LiveUiState {
  const key = sessionId || ''
  let state = liveUiStates.get(key)
  if (!state) {
    state = emptyLiveUiState()
    liveUiStates.set(key, state)
  }
  return state
}

/** Test/cleanup helper: clear one session's UI state, or every session when omitted. */
export function resetLiveUiState(sessionId?: string): void {
  if (sessionId === undefined) liveUiStates.clear()
  else liveUiStates.delete(sessionId)
}

export function liveUnitKey(turnId: string, unitId: string): string { return `${turnId}:${unitId}` }
export function liveGroupKey(turnId: string, groupKey: string): string { return `${turnId}:${groupKey}` }

function readOverride(map: Record<string, boolean>, key: string, defaultOpen: boolean): boolean {
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] === true : defaultOpen
}

function writeToggle(map: Record<string, boolean>, key: string, defaultOpen: boolean): boolean {
  const next = !readOverride(map, key, defaultOpen)
  map[key] = next
  return next
}

/**
 * The six-item review panel is manual at every level (including extreme and
 * the last turn), so the default is always collapsed.
 */
export function defaultSummaryPanelOpen(): boolean { return false }

export function effectiveSummaryOpen(sessionId: string, turnId: string, defaultOpen = false): boolean {
  return readOverride(getLiveUiState(sessionId).summaryOpen, turnId, defaultOpen)
}

export function toggleSummaryOpen(sessionId: string, turnId: string, defaultOpen = false): boolean {
  return writeToggle(getLiveUiState(sessionId).summaryOpen, turnId, defaultOpen)
}

export function setSummaryOpen(sessionId: string, turnId: string, open: boolean): void {
  getLiveUiState(sessionId).summaryOpen[turnId] = open
}

/** Only the last turn defaults to an open step list, and only at `low`. */
export function defaultStepsOpen(level: SummaryLevel, isLast: boolean): boolean {
  return level === 'low' && isLast
}

export function effectiveStepsOpen(sessionId: string, turnId: string, defaultOpen = false): boolean {
  return readOverride(getLiveUiState(sessionId).stepsOpen, turnId, defaultOpen)
}

export function toggleStepsOpen(sessionId: string, turnId: string, defaultOpen = false): boolean {
  return writeToggle(getLiveUiState(sessionId).stepsOpen, turnId, defaultOpen)
}

/** Number of rows currently loaded for a turn: at least one page, capped at total. */
export function stepsShownFor(sessionId: string, turnId: string, total: number, pageSize = LIVE_STEP_PAGE_SIZE): number {
  const safeTotal = Math.max(0, Math.floor(total))
  const stored = getLiveUiState(sessionId).stepsShown[turnId]
  if (typeof stored !== 'number' || !Number.isFinite(stored) || stored <= 0) return Math.min(safeTotal, pageSize)
  return Math.min(safeTotal, Math.max(pageSize, Math.floor(stored)))
}

/** Load the next page (default 20 rows). Returns the new shown count. */
export function loadMoreSteps(sessionId: string, turnId: string, total: number, pageSize = LIVE_STEP_PAGE_SIZE): number {
  const safeTotal = Math.max(0, Math.floor(total))
  const current = stepsShownFor(sessionId, turnId, safeTotal, pageSize)
  const next = Math.min(safeTotal, current + pageSize)
  getLiveUiState(sessionId).stepsShown[turnId] = next
  return next
}

export interface StepsPageInfo {
  shownCount: number
  total: number
  remaining: number
  hasMore: boolean
}

export function stepsPageInfo(sessionId: string, turnId: string, total: number, pageSize = LIVE_STEP_PAGE_SIZE): StepsPageInfo {
  const safeTotal = Math.max(0, Math.floor(total))
  const shownCount = stepsShownFor(sessionId, turnId, safeTotal, pageSize)
  const remaining = Math.max(0, safeTotal - shownCount)
  return { shownCount, total: safeTotal, remaining, hasMore: remaining > 0 }
}

export function visibleStepsForTurn<T>(
  steps: T[],
  sessionId: string,
  turnId: string,
  pageSize = LIVE_STEP_PAGE_SIZE,
): StepsPageInfo & { rows: T[] } {
  const page = stepsPageInfo(sessionId, turnId, steps.length, pageSize)
  return { rows: steps.slice(0, page.shownCount), ...page }
}

export function effectiveUnitOpen(sessionId: string, key: string, defaultOpen: boolean): boolean {
  return readOverride(getLiveUiState(sessionId).unitOpen, key, defaultOpen)
}

export function toggleUnitOpen(sessionId: string, key: string, defaultOpen: boolean): boolean {
  return writeToggle(getLiveUiState(sessionId).unitOpen, key, defaultOpen)
}

export function effectiveGroupOpen(sessionId: string, key: string, defaultOpen: boolean): boolean {
  return readOverride(getLiveUiState(sessionId).groupOpen, key, defaultOpen)
}

export function toggleGroupOpen(sessionId: string, key: string, defaultOpen: boolean): boolean {
  return writeToggle(getLiveUiState(sessionId).groupOpen, key, defaultOpen)
}

/* ---- C: compact history rows for earlier turns of an active live view ----
 * While a turn is active, earlier turns default to one compact row (status,
 * conclusion summary, key counts incl. failures) instead of the full preview.
 * The reader can explicitly expand ("展开小结") to the existing full preview
 * with its action/six-item/copy/jump entries; "收起小结" collapses it again.
 * The choice is persisted per sessionId + turnId in the module store, so a
 * refresh, tab switch or level switch never resets it. Completed sessions
 * (journey.turnActive === false) keep the previous level-aware previews.
 * ======================================================================== */

export function defaultHistoryCompact(): boolean { return true }

export function effectiveHistoryOpen(sessionId: string, turnId: string, defaultOpen = false): boolean {
  return readOverride(getLiveUiState(sessionId).historyExpanded, turnId, defaultOpen)
}

export function toggleHistoryOpen(sessionId: string, turnId: string, defaultOpen = false): boolean {
  return writeToggle(getLiveUiState(sessionId).historyExpanded, turnId, defaultOpen)
}

export function setHistoryOpen(sessionId: string, turnId: string, open: boolean): void {
  getLiveUiState(sessionId).historyExpanded[turnId] = open
}

export interface CompactHistoryOptions {
  factsOnly?: boolean
  paused?: boolean
  fallbackStatus?: RunStatus
}

export interface CompactHistoryView {
  turnId: string
  turnIndex: number
  /** `completed` / `failed` / `aborted` (resolved via endReason / fallback). */
  status: 'completed' | 'failed' | 'aborted'
  stateKey: 'completed' | 'failed' | 'aborted'
  /** Short status label for the compact row: 完成 / 失败 / 已中止. */
  shortLabel: string
  tone: 'ok' | 'warn' | 'critical'
  /** Short conclusion (AI when fresh & allowed, otherwise deterministic facts). */
  conclusion: string
  conclusionIsAi: boolean
  stepCount: number
  actionCount: number
  toolCount: number
  errorCount: number
  retryCount: number
  /** Failed/unconfirmed edit + open issue counters stay visible in compact mode. */
  failedEditCount: number
  openIssueCount: number
  /** Neutral key counts: `执行步骤 20 · 行动 4 · 工具 20` (errors live in anomalyLabels). */
  metaText: string
  /** Explicit anomaly labels (`报错 1`, `修改失败 1`, `遗留 1`), [] when clean. */
  anomalyLabels: string[]
  hasAnomaly: boolean
  recoveryNote?: string
  staleNotice?: string
}

/**
 * Compact history projection for one earlier turn of an active view. It keeps
 * every failure signal (failed/aborted status, 工具报错, 修改失败, AI 报错/遗留)
 * visible while leaving full issues/key steps/six-item panels behind the
 * explicit "展开小结" toggle. AI prose is gated by `factsOnly` exactly like the
 * full preview (`completedOutcomeSummary`/`turnSummaryView`).
 */
export function compactHistoryView(turn: TurnJourney, options: CompactHistoryOptions = {}): CompactHistoryView {
  const factsOnly = options.factsOnly === true
  const paused = options.paused === true
  const view = turnSummaryView(turn, { level: 'extreme', factsOnly, paused, fallbackStatus: options.fallbackStatus })
  const s = turn.stats
  const failedEditCount = Math.max(0, view.editOutcome.editFailureCount || 0, view.editOutcome.failedTargets.length)
  const openIssueCount = view.openIssues.length
  const anomalyLabels: string[] = []
  if (s.errorCount > 0) anomalyLabels.push(`报错 ${s.errorCount}`)
  if (failedEditCount > 0) anomalyLabels.push(`修改失败 ${failedEditCount}`)
  if (openIssueCount > 0) anomalyLabels.push(`遗留 ${openIssueCount}`)
  const metaBits = [`执行步骤 ${s.stepCount}`, `行动 ${view.actionCount}`, `工具 ${s.toolCount}`]
  if (s.retryCount > 0) metaBits.push(`重试 ${s.retryCount}`)
  return {
    turnId: turn.turnId,
    turnIndex: turn.turnIndex,
    status: view.status,
    stateKey: view.stateKey,
    shortLabel: view.status === 'completed' ? '完成' : view.status === 'aborted' ? '已中止' : '失败',
    tone: view.tone,
    conclusion: view.conclusion,
    conclusionIsAi: view.conclusionIsAi,
    stepCount: s.stepCount,
    actionCount: view.actionCount,
    toolCount: s.toolCount,
    errorCount: s.errorCount,
    retryCount: s.retryCount,
    failedEditCount,
    openIssueCount,
    metaText: metaBits.join(' · '),
    anomalyLabels,
    hasAnomaly: view.status !== 'completed' || anomalyLabels.length > 0 || view.staleNotice !== undefined,
    ...(view.recoveryNote ? { recoveryNote: view.recoveryNote } : {}),
    ...(view.staleNotice ? { staleNotice: view.staleNotice } : {}),
  }
}

/* ---- C: scroll / follow helpers (pure, shared with ProcessSidebar) ----
 * First open of an active live turn follows the bottom until the reader
 * actually scrolls up. `unseen` counts newly arrived actions while scrolled
 * up; "查看最新 / 回到底部" resumes following.
 * ==================================================================== */

export const FOLLOW_BOTTOM_THRESHOLD = 48

export interface ScrollMetrics {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

export function isNearBottom(metrics: ScrollMetrics, threshold = FOLLOW_BOTTOM_THRESHOLD): boolean {
  return metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight < threshold
}

/** New actions that arrived since the reader scrolled away from the bottom. */
export function computeUnseen(anchorUnits: number, currentUnits: number, following: boolean): number {
  if (following) return 0
  const anchor = Number.isFinite(anchorUnits) ? Math.floor(anchorUnits) : 0
  const current = Number.isFinite(currentUnits) ? Math.floor(currentUnits) : 0
  return Math.max(0, current - anchor)
}

export interface FollowScrollState {
  following: boolean
  anchorUnits: number
  unseen: number
}

/**
 * Resolve one reader scroll event.
 *  - reaching the bottom resumes following and clears unseen;
 *  - scrolling up (or being away from the bottom) stops following and sets the
 *    baseline to the actions present at that moment (new ones become unseen);
 *  - while already away, the baseline is kept so every new action counts.
 */
export function nextFollowOnScroll(input: { atBottom: boolean; following: boolean; anchorUnits: number; currentUnits: number; scrolledUp?: boolean }): FollowScrollState {
  const current = Number.isFinite(input.currentUnits) ? Math.max(0, Math.floor(input.currentUnits)) : 0
  if (input.atBottom) return { following: true, anchorUnits: current, unseen: 0 }
  if (input.following) {
    // Only a real upward scroll stops following. A non-bottom scroll event that
    // was not an upward move (e.g. the first-run gate area scrolling down, or a
    // transient layout adjustment) keeps the reader's follow intent.
    if (input.scrolledUp === false) {
      const anchor = Number.isFinite(input.anchorUnits) ? Math.max(0, Math.floor(input.anchorUnits)) : current
      return { following: true, anchorUnits: anchor, unseen: 0 }
    }
    return { following: false, anchorUnits: current, unseen: 0 }
  }
  const anchor = Number.isFinite(input.anchorUnits) ? Math.max(0, Math.floor(input.anchorUnits)) : 0
  return { following: false, anchorUnits: anchor, unseen: computeUnseen(anchor, current, false) }
}

export interface InitialScrollInput {
  isLive: boolean
  /** `journey.turnActive === true` (an actually running turn). */
  liveActive: boolean
  hasSaved: boolean
  savedFollow?: boolean
  savedTop?: number
  /** First-run consent gate not yet acknowledged: never auto-scroll past it. */
  canAutoScroll?: boolean
}

export interface InitialScrollPlan {
  top: number
  following: boolean
  scrollToBottom: boolean
}

/**
 * Initial/restored scroll plan for a session+tab key.
 *  - first open of an active live turn → following, pinned to the bottom once
 *    layout is stable (so the sticky current-status bar + the active action are
 *    visible on the first screen);
 *  - saved state → restore the reader's position and follow flag; a reader who
 *    had scrolled up stays un-followed (unless they had returned to bottom);
 *  - completed sessions / fishbone first open → top, never auto-follow;
 *  - a completed turn never auto-pins even if it was followed while active.
 */
export function planInitialScroll(input: InitialScrollInput): InitialScrollPlan {
  const activeLive = input.isLive && input.liveActive
  if (activeLive) {
    const follow = input.hasSaved ? input.savedFollow === true : true
    return {
      top: follow ? 0 : Math.max(0, Math.floor(input.savedTop ?? 0)),
      following: follow,
      scrollToBottom: follow && input.canAutoScroll !== false,
    }
  }
  return {
    top: input.hasSaved ? Math.max(0, Math.floor(input.savedTop ?? 0)) : 0,
    following: false,
    scrollToBottom: false,
  }
}

/* ====================================================================
 * §7.2 A — "what is happening right now": latest facts vs AI coverage
 *
 * AI prose is only "fresh" while it covers the latest event seq. The moment
 * a newer tool call/result/turn event arrives, the primary headline falls
 * back to deterministic facts and the old interpretation is kept as an
 * explicitly expired "上次解读". All timers come from the caller's single
 * `now` clock; the wait duration and the turn duration are separate fields.
 * ================================================================== */

export interface ActiveFocusStale {
  headline: string
  detail: string
  next?: string
  updatedAt?: number
  coveredSeq?: number
  label: string
}

export interface ActiveFocusAiContext {
  headline: string
  detail: string
  next?: string
  updatedAt?: number
  coveredSeq?: number
  /** Always states that this is AI interpretation, e.g. `AI 解读` / `AI 解读（已暂停更新）`. */
  label: string
}

export interface ActiveFocusView {
  /**
   * AI freshness relative to `journey.latestSeq` (it never describes the
   * primary slot): `ai_fresh` = fresh AI prose is attached as secondary
   * `aiContext`; `ai_stale` = an outdated AI headline exists only in `stale`;
   * `fact` = no usable AI. The primary slot is always structured facts.
   */
  mode: 'ai_fresh' | 'fact' | 'ai_stale'
  /** Mixed delegated requests with separately identified responses; never an inference that the branch passed. */
  branchReceipts?: BranchReceiptLine[]
  /** Primary source; always `fact` (kept for compatibility). */
  source: 'ai' | 'fact'
  /** Explicit guarantee: headline/detail/next always come from structured facts. */
  primarySource: 'structured'
  headline: string
  detail: string
  /** Always undefined now; AI suggestions live only in `aiContext.next` / `stale.next`. */
  next?: string
  /** `正在执行命令 · 已等 13s` while a tool is actually open (never for pending confirmation). */
  waitLabel?: string
  waitMs?: number
  /** `本轮 28s` while a turn is active; '' otherwise. */
  turnElapsedLabel: string
  turnElapsedMs?: number
  pendingNow: boolean
  /** True when the caller passed `paused`; existing AI stays secondary only. */
  paused: boolean
  /** Fresh AI prose as a clearly-labelled secondary context, never primary. */
  aiContext?: ActiveFocusAiContext
  /** Old AI headline/detail/next, only when `!factsOnly` and `mode === 'ai_stale'`. */
  stale?: ActiveFocusStale
}

export interface ActiveFocusOptions {
  now: number
  factsOnly?: boolean
  /** Paused: callers stop requesting new AI; existing AI is context/stale only. */
  paused?: boolean
}

/** First non-empty line, secret-redacted and length-limited (for focus detail). */
export function sanitizeFocusBrief(value: string | undefined | null, max = 80): string {
  const raw = cleanText(value)
  if (!raw) return ''
  let text = firstDisplayLine(raw)
  // Prefer a short purpose over a raw JSON argument blob.
  if (/^\{.*\}$/.test(text) || /^\[.*\]$/.test(text)) {
    const m = /"(?:description|purpose|title|question|query|pattern|path|file|command)"\s*:\s*"((?:[^"\\]|\\.){2,})"/.exec(text)
    if (m) text = m[1].replace(/\\n/g, ' ').replace(/\\"/g, '"')
  }
  text = redactFocusSecrets(text).replace(/\s+/g, ' ').trim()
  return clampDisplayText(text, max)
}

function firstDisplayLine(value: string): string {
  for (const line of value.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed) return trimmed
  }
  return ''
}

function clampDisplayText(value: string, max: number): string {
  const chars = Array.from(value)
  if (chars.length <= max) return value
  return `${chars.slice(0, Math.max(0, max - 1)).join('')}…`
}

const FOCUS_SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[已隐藏]'],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[已隐藏]'],
  [/\b((?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|password|passwd|secret)\s*[=:]\s*)[^\s,;'"&]+/gi, '$1[已隐藏]'],
]

/** Redact common credential shapes from any brief text. */
export function redactFocusSecrets(value: string): string {
  let text = value
  for (const [pattern, replacement] of FOCUS_SECRET_PATTERNS) text = text.replace(pattern, replacement)
  return text
}

/** An approval is permission, never evidence that the approved operation executed. */
function openApprovalCaption(t:ToolActivity):string|undefined {
 if(!t.approval || t.endedAt!==undefined)return
 const states=t.approval.states.filter(v=>v!=='pending'),stable=states.length>0&&states.every(v=>v===states[0])?states[0]:undefined
 const file=t.isStructuredFileEdit&&t.targetPath?pathsForSentence([t.targetPath]):''
 if(t.approval.pending)return '等待批准，尚无操作回执'
 if(stable==='allowed-once')return (file?'已获准修改 '+file:'本次操作已获准')+'，尚无执行回执'
 if(stable==='cancelled')return '审批已取消，尚无操作回执'
 if(stable==='rejected')return '审批已拒绝，尚无操作回执'
 return '审批结果待核对，尚无操作回执'
}
type BranchReceiptLine={unitId:string;callIds:string[];text:string}
function mixedBranchReceipts(units:readonly IntentUnit[]):BranchReceiptLine[]{
 const rows=units.flatMap(u=>(u.tools??[]).filter(t=>!t.coordination&&/^(?:subagent|subagent_fork)$/u.test(t.toolName)).map(t=>({u,t})))
 const seen=rows.filter(x=>x.t.endedAt!==undefined&&!x.t.isBackground),waiting=rows.filter(x=>x.t.endedAt===undefined||x.t.isBackground)
 if(!seen.length||!waiting.length)return []
 // Only a public display label, never message bodies, agent prompts, raw tool results or hidden reasoning.
 const labels=rows.map(({t})=>{const s=(t.targetSummary??'').trim();return Array.from(s).length<=36&&/^[\p{L}\p{N} _.-]+$/u.test(s)&&safePublicTarget(s)&&s.split(/\s+/u).every(safePublicTarget)&&!/(?:\.env(?:\b|\.)|\b(?:credentials?|private[_ .-]?key|token|password)\b)/iu.test(s)?s:''})
 const subset=new Set([...seen.slice(-2),...waiting.slice(0,2)])
 return rows.flatMap((r,i)=>{if(!subset.has(r))return [];const n=labels[i],name=n&&labels.indexOf(n)===labels.lastIndexOf(n)?n:'第 '+(i+1)+' 项子任务';return [{unitId:r.u.unitId,callIds:[r.t.toolCallId],text:name+'：'+(r.t.isBackground?'已转入后台，最终结果待确认':r.t.endedAt===undefined?'还在等待回执':r.t.isError?'已返回错误回执':'已返回回执')+'。'}]})
}
function focusWaitHeadline(open: ToolActivity, now: number): string {
  const approval=openApprovalCaption(open)
  if(approval)return approval+' · 已等 '+formatDuration(Math.max(0,now-open.startedAt))
  const raw = cleanText(open.actionLabelZh) || (cleanText(open.toolName) ? `调用 ${cleanText(open.toolName)}` : '执行工具')
  const action = raw.startsWith('正在') ? raw : `正在${raw}`
  return `${action} · 已等 ${formatDuration(Math.max(0, now - open.startedAt))}`
}

function focusOpenPurpose(open: ToolActivity): string {
  return sanitizeFocusBrief(open.targetSummary, 80) || sanitizeFocusBrief(open.argumentsBrief, 80)
}

/* ---- C: judgment-card subline dedupe --------------------------------
 * The wait headline already names the open tool + its target (e.g.
 * `正在读取 f20.ts · 已等 4s`). The secondary detail must only carry NEW
 * information: a distinct target/purpose, additional write targets, or a
 * command's purpose/first line. It never repeats a filename/target already
 * shown in the headline, and never dumps the full raw command/arguments.
 * ==================================================================== */

const FOCUS_PURPOSE_KEYS = ['description', 'purpose', 'title', 'question', 'query'] as const
const FOCUS_COMMAND_KEYS = ['command', 'code', 'input', 'cmd', 'script'] as const
const FOCUS_COMMAND_CATEGORIES: ReadonlySet<ToolActivity['intentCategory']> = new Set<ToolActivity['intentCategory']>(['command', 'test', 'build'])

interface FocusArgumentParts {
  /** Explicit purpose/description/query from structured arguments. */
  purpose: string
  /** Command/code/input text; only its first line may be shown (redacted + clamped). */
  command: string
}

function focusArgumentParts(brief: string | undefined | null): FocusArgumentParts {
  const raw = cleanText(brief)
  if (!raw) return { purpose: '', command: '' }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      let purpose = ''
      let command = ''
      for (const key of FOCUS_PURPOSE_KEYS) {
        const value = parsed[key]
        if (typeof value === 'string' && value.trim()) { purpose = value; break }
      }
      for (const key of FOCUS_COMMAND_KEYS) {
        const value = parsed[key]
        if (typeof value === 'string' && value.trim()) { command = value; break }
      }
      return { purpose, command }
    }
  } catch {
    // Truncated / non-JSON brief: keep only its first line as a command-like hint.
  }
  return { purpose: '', command: raw }
}

/** Single-line, secret-redacted, length-limited focus detail text. */
function focusDetailText(value: string, max = 80): string {
  return clampDisplayText(redactFocusSecrets(value.replace(/\s+/g, ' ').trim()), max)
}

function focusMatchKey(value: string): string {
  return value.toLowerCase().replace(/[\s"'`“”‘’]+/g, '').replace(/[。.!！?？,，;；:：]+$/g, '')
}

/** True when `candidate` adds nothing beyond the wait headline (same target / basename / phrase). */
function focusAlreadyInHeadline(candidate: string, headline: string): boolean {
  const c = focusMatchKey(candidate)
  if (!c) return true
  const h = focusMatchKey(headline)
  if (!h) return false
  if (h.includes(c)) return true
  const base = focusMatchKey(basename(candidate.replace(/\\/g, '/')))
  if (base.length >= 3 && base !== c && h.includes(base)) return true
  return false
}

function focusIsCommandTool(open: ToolActivity): boolean {
  if (FOCUS_COMMAND_CATEGORIES.has(open.intentCategory)) return true
  // `pwsh` is a first-class shell tool in facts.SHELL_TOOLS; without this the
  // active-focus path treated a bare `pwsh` (no intentCategory from older
  // adapters) as a non-command and lost its command/purpose classification.
  return /(bash|pwsh|shell|terminal|powershell|cmd|exec|run_command)/i.test(cleanText(open.toolName))
}

function focusSplitTargets(open: ToolActivity): string[] {
  const summary = cleanText(open.targetSummary)
  const fromSummary = summary ? summary.split(/[、,，]/).map((s) => s.trim()).filter(Boolean) : []
  if (fromSummary.length > 0) return uniqueStrings(fromSummary)
  const fromPaths = (open.editedPaths ?? []).map((p) => basename(p)).filter(Boolean)
  if (fromPaths.length > 0) return uniqueStrings(fromPaths)
  const single = cleanText(open.targetPath)
  return single ? [basename(single)] : []
}

/**
 * Secondary line under the wait headline: only NEW, safe information.
 *  - read/search/...: a distinct target/purpose; '' when its filename is already in the headline.
 *  - write/edit: no repeat of targets already in the headline; remaining targets use
 *    `第 N 个目标：…` (single extra) or `其他目标：…` (several); all-distinct multi-target
 *    writes list them; all covered → purpose / ''.
 *  - command/test/build: explicit purpose first, then the purpose/first line of the
 *    command (redacted, first line only, clamped); never the full raw command.
 */
export function focusOpenDetail(open: ToolActivity, waitHeadline: string): string {
  const headline = cleanText(waitHeadline)
  const parts = focusArgumentParts(open.argumentsBrief)
  const isCommand = focusIsCommandTool(open)
  const isEdit = open.intentCategory === 'edit' || open.isStructuredFileEdit === true
  const purposeCandidates: string[] = []
  const pushCandidate = (raw: string): void => {
    const text = focusDetailText(raw, 80)
    if (!text || focusAlreadyInHeadline(text, headline) || purposeCandidates.includes(text)) return
    purposeCandidates.push(text)
  }

  if (isEdit) {
    const targets = focusSplitTargets(open)
    const remaining = targets.map((name, index) => ({ name, index })).filter(({ name }) => !focusAlreadyInHeadline(name, headline))
    if (targets.length >= 2 && remaining.length < targets.length && remaining.length > 0) {
      if (remaining.length === 1) return remaining[0].index > 0 ? `第 ${remaining[0].index + 1} 个目标：${remaining[0].name}` : remaining[0].name
      return `其他目标：${remaining.map((item) => item.name).join('、')}`
    }
    if (remaining.length === targets.length && remaining.length > 0) {
      const all = focusDetailText(remaining.map((item) => item.name).join('、'), 80)
      if (all && !focusAlreadyInHeadline(all, headline)) return all
    }
  } else if (!isCommand) {
    const targetSummary = cleanText(open.targetSummary)
    if (targetSummary) {
      const text = focusDetailText(targetSummary, 80)
      if (text && !focusAlreadyInHeadline(text, headline)) return text
    } else {
      const targetPath = cleanText(open.targetPath)
      if (targetPath) {
        const text = focusDetailText(targetPath, 80)
        if (text && !focusAlreadyInHeadline(text, headline)) return text
      }
    }
  }

  if (parts.purpose) pushCandidate(parts.purpose)

  if (isCommand) {
    if (!parts.purpose) {
      const summary = focusDetailText(cleanText(open.targetSummary), 80)
      if (summary && !/^(执行命令|运行命令|命令|运行测试|构建项目)$/.test(summary)) pushCandidate(summary)
    }
    const firstLine = firstDisplayLine(parts.command)
    if (firstLine) pushCandidate(firstLine)
    if (purposeCandidates.length > 0) return purposeCandidates[0]
    const fallbackSummary = focusDetailText(cleanText(open.targetSummary), 80)
    if (fallbackSummary && !focusAlreadyInHeadline(fallbackSummary, headline)) return fallbackSummary
    return ''
  }

  if (purposeCandidates.length > 0) return purposeCandidates[0]
  const fallback = focusDetailText(cleanText(open.targetSummary), 80)
  if (fallback && !focusAlreadyInHeadline(fallback, headline)) return fallback
  return ''
}

/** Fact progress of one unit (no wait timer, so it never duplicates `已等`). */
function commandAlert(tools: ToolActivity[]): string {
  const failedCases = tools.some(t => hasFailedCase(t))
  const failed = tools.filter(t => t.commandReceipt && !t.isError && countOutcome(t) === '失败').length
  const alerts: string[] = []
  if (failedCases) alerts.push('有测试用例失败')
  if (failed) alerts.push(`${failed} 条命令执行失败`)
  return alerts.join(' · ')
}

function hasFailedCase(t: ToolActivity): boolean {
  const r = t.commandReceipt
  return !!r && !r.nonExecuting && !r.cancelled && ((r.failed ?? 0) > 0 || r.sawFailedCase === true)
}

function focusFactProgress(unit: IntentUnit | undefined): string {
  if (!unit) return ''
  const tools = unit.tools ?? []
  if (tools.length === 0) return isUnitOpen(unit) ? '尚未产生工具调用' : ''
  const returned = tools.filter((t) => t.endedAt !== undefined).length
  const bits = [`已返回 ${returned}/${tools.length}`]
  const alert = commandAlert(tools)
  if (alert) bits.push(alert)
  if (unit.fileChanges.length > 0) bits.push(`确认改 ${unit.fileChanges.length} 文件`)
  const failed = uniqueStrings(unit.failedEditTargets ?? []).length
  if (failed > 0) bits.push(`修改失败 · 涉及 ${failed} 个目标`)
  else if ((unit.editFailureCount ?? 0) > 0) bits.push(`修改失败 ${unit.editFailureCount} 次`)
  const unconfirmed = uniqueStrings(unit.unconfirmedEditTargets ?? []).length
  if (unconfirmed > 0) bits.push(`修改结果未确认 · 涉及 ${unconfirmed} 个目标`)
  if (unit.errorCount > 0) bits.push(`工具报错 ${unit.errorCount}`)
  return bits.join(' · ')
}

/**
 * The single source of truth for the "此刻在做什么" judgment card, the
 * status capsule and the sticky compact bar.
 *
 * Freshness is NOT trust. Structured state owns the primary slot:
 *   pending confirmation > an actually open tool > retrying > waiting_background
 *   > latest fact title + returned/error progress > terminal outcome.
 * AI prose never enters `headline` / `detail` / `next`:
 *   - fresh AI (`!factsOnly`, source `ai`, coveredSeq >= latestSeq) is only
 *     `aiContext` (clearly labelled AI interpretation / context);
 *   - older AI (or no coverage) is only `stale`, labelled as expired;
 *   - `factsOnly` never exposes `aiContext` or `stale`;
 *   - `paused` keeps existing AI as context/stale only and never promotes it.
 * Wait descriptions require an actually open tool (`endedAt === undefined`);
 * a stale `waiting_tool` status with every tool returned shows no timer and
 * falls back to the latest facts. `waitLabel` is always identical to the
 * wait headline; callers render it once. All clocks come from the one `now`.
 */
export function activeFocusView(
  journey: SessionJourney,
  displayUnit?: IntentUnit,
  options: ActiveFocusOptions = { now: Date.now() },
): ActiveFocusView {
  const now = typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now()
  const factsOnly = options.factsOnly === true
  const paused = options.paused === true
  const turns = journey.turns ?? []
  const turn = turns[turns.length - 1]
  const activeTurn = journey.turnActive === true
  const unit = displayUnit ?? (activeTurn
    ? ((journey.activeUnitId ? turn?.units.find((u) => u.unitId === journey.activeUnitId) : undefined) ?? turn?.units[turn.units.length - 1])
    : turn?.units[turn.units.length - 1])
  const latestSeq = typeof journey.latestSeq === 'number' && Number.isFinite(journey.latestSeq) ? journey.latestSeq : 0
  const coveredSeq = typeof journey.activeHeadlineCoveredSeq === 'number' && Number.isFinite(journey.activeHeadlineCoveredSeq)
    ? journey.activeHeadlineCoveredSeq
    : undefined
  const aiSource = journey.activeHeadlineSource === 'ai'
  const pendingNow = activeTurn && !!journey.pendingConfirmation

  let turnElapsedMs: number | undefined
  let turnElapsedLabel = ''
  if (activeTurn && turn && typeof turn.startedAt === 'number' && Number.isFinite(turn.startedAt)) {
    turnElapsedMs = Math.max(0, now - turn.startedAt)
    turnElapsedLabel = `本轮 ${formatDuration(turnElapsedMs)}`
  }

  // Any actually open tool counts; prefer the displayed unit, then the turn.
  const open = (unit?oldestOpenTool(currentCalls(unit,unit.tools??[])):undefined) ?? oldestOpenTool((turn?.units??[]).flatMap(u=>currentCalls(u,u.tools??[])))
  const openWaitMs = open ? Math.max(0, now - open.startedAt) : undefined
  const waitHeadline = open && openWaitMs !== undefined ? focusWaitHeadline(open, now) : undefined
  const branchReceipts=activeTurn&&!pendingNow&&open&&open.intentCategory==='subagent'?mixedBranchReceipts(turn?.units??[]):[]
  const pendingLabel = cleanText(journey.pendingConfirmation?.label) || '等待你的确认'

  let headline = ''
  let detail = ''
  let waitLabel: string | undefined
  let waitMs: number | undefined

  if (!activeTurn) {
    // Terminal: the structured outcome owns the primary slot; no wait timer.
    headline = journey.activeStatus === 'completed' ? '本轮完成'
      : journey.activeStatus === 'aborted' ? '本轮已中止'
        : journey.activeStatus === 'failed' ? '本轮未完成'
          : (cleanText(unit?.factTitle) || '暂无进行中的任务')
    detail = ''
  } else if (pendingNow) {
    headline = `需要你确认：${pendingLabel}`
    detail = open ? focusOpenPurpose(open) : focusFactProgress(unit)
  } else if (open && waitHeadline && openWaitMs !== undefined) {
    // Wait text exists only while a tool is actually open.
    headline = waitHeadline
    // Only new information: never echo the filename/target already in waitLabel.
    detail = openApprovalCaption(open) ? '' : focusOpenDetail(open, waitHeadline)
    if(branchReceipts.length){headline='部分子任务已有回执';detail=''}
    waitLabel = waitHeadline
    waitMs = openWaitMs
  } else if (journey.activeStatus === 'retrying') {
    const retry = journey.retryInfo?.retry
    headline = `模型连接异常，正在重试${typeof retry === 'number' && retry > 0 ? `（第 ${retry} 次）` : ''}`
    detail = focusFactProgress(unit)
  } else if (journey.activeStatus === 'waiting_background') {
    headline = '后台执行中，等待通知'
    detail = focusFactProgress(unit)
  } else {
    // Thinking / stale waiting_tool without any open tool / no blocker:
    // retract any wait description immediately and show the latest facts.
    headline = cleanText(unit?.factTitle) || '正在准备下一步'
    const observation = unit ? observedResult(unit) : ''
    const onlyObserved = unit?.tools?.every(t => t.intentCategory==='read'||t.intentCategory==='search'||t.isStructuredFileEdit)
    detail = observation && onlyObserved ? observation : focusFactProgress(unit)
    if (unit?.fileChanges.length && /交付|验收|交接/u.test(turn?.goalText ?? '') && turn?.finalAnswer?.present !== true && observation && onlyObserved) detail += '交付结果还未确认。'
  }

  // ---- AI prose: secondary only (aiContext when fresh, stale when outdated) ----
  // Old cached AI context is display-checked: a rejected field is dropped, and
  // if every field is unusable the card remains facts-only (no stale AI block).
  const activeUnits = journey.turns[journey.turns.length - 1]?.units ?? []
  // A labelled historical claim still misleads when it contradicts a live blocker.
  const blocked = activeTurn && (pendingNow || !!open || journey.activeStatus === 'retrying' || journey.activeStatus === 'waiting_background')
  const contextLine = (value: string | undefined) => {
    const text = safeUnitsNarrative(value, activeUnits)
    if (!blocked) return text
    if (/^(?:所有|全部|本轮所有|本轮全部)(?:任务|工作|要求|步骤)?(?:均|都)?(?:已|已经)?(?:成功)?(?:完成|通过|达成|结束)[。！!，,]?/u.test(text)) return '之前的完成判断与当前进度不符'
    if (/^(?:可以收尾了|无需再操作|无需处理|可以结束任务)[。！!]?$/u.test(text)) return ''
    return text
  }
  const aiHeadline = contextLine(journey.activeHeadline)
  const aiDetail = contextLine(journey.activeDetail)
  const aiNext = contextLine(journey.activeNext)
  const hasAiText = aiHeadline !== '' || aiDetail !== '' || aiNext !== ''
  const aiEligible = !factsOnly && aiSource && hasAiText
  const freshCovered = coveredSeq !== undefined && coveredSeq >= latestSeq
  const freshAi = aiEligible && freshCovered
  const staleAi = aiEligible && !freshCovered
  const mode: ActiveFocusView['mode'] = freshAi ? 'ai_fresh' : staleAi ? 'ai_stale' : 'fact'

  let aiContext: ActiveFocusAiContext | undefined
  if (freshAi) {
    aiContext = {
      headline: aiHeadline,
      detail: aiDetail,
      ...(aiNext ? { next: aiNext } : {}),
      updatedAt: journey.activeHeadlineUpdatedAt,
      coveredSeq,
      label: paused ? 'AI 解读（已暂停更新）' : 'AI 解读',
    }
  }

  let stale: ActiveFocusStale | undefined
  if (staleAi) {
    stale = {
      headline: aiHeadline,
      detail: aiDetail,
      next: aiNext || undefined,
      updatedAt: journey.activeHeadlineUpdatedAt,
      coveredSeq: coveredSeq,
      label: '上次解读已过期',
    }
  }

  return {
    mode,
    source: 'fact',
    primarySource: 'structured',
    ...(branchReceipts.length?{branchReceipts}:{}),
    headline,
    detail,
    ...(waitLabel ? { waitLabel } : {}),
    ...(waitMs !== undefined ? { waitMs } : {}),
    turnElapsedLabel,
    ...(turnElapsedMs !== undefined ? { turnElapsedMs } : {}),
    pendingNow,
    paused,
    ...(aiContext ? { aiContext } : {}),
    ...(stale ? { stale } : {}),
  }
}

/* ====================================================================
 * §7.3 — default reading density (four levels, collapsed by default)
 *
 * `unitDensityView` is the *default* (collapsed) content of an action card:
 * it never contains AI lowPoints, roleReason, raw parameters or raw tool
 * output. `unitDetailView` is the manual-expanded detail and is the only
 * place those appear (AI-gated, so facts-only never exposes AI prose).
 * ================================================================== */

const TOOL_CATEGORY_FULL_LABEL: Record<ToolActivity['intentCategory'], string> = {
  read: '读取', search: '搜索', edit: '修改', test: '测试', build: '构建',
  command: '命令', web: '联网', subagent: '子任务', ask_user: '询问', other: '其他',
}
const TOOL_CATEGORY_GLYPH: Record<ToolActivity['intentCategory'], string> = {
  read: '▤', search: '⌕', edit: '✎', test: '▦', build: '⚒',
  command: '›_', web: '◎', subagent: '⑂', ask_user: '?', other: '·',
}

export function toolCategoryFullName(category: ToolActivity['intentCategory']): string {
  return TOOL_CATEGORY_FULL_LABEL[category] ?? '其他'
}

/**
 * Chat-jump anchor for a turn: the waypoint coverage seq when known, else the
 * last action's raw event range. Passed as `seq` to `JumpButton` so historical
 * turns can load through to their target.
 */
export function turnJumpSeq(turn: TurnJourney | undefined): number | undefined {
  if (!turn) return undefined
  const lastUnit = turn.units?.[turn.units.length - 1]
  const seq = turn.waypoint?.coveredSeq ?? lastUnit?.seqRange?.[1] ?? lastUnit?.seqRange?.[0]
  return typeof seq === 'number' && Number.isFinite(seq) ? seq : undefined
}

export interface UnitStatChip {
  key: ToolActivity['intentCategory']
  label: string
  count: number
}

export interface UnitActionLine {
  toolCallId: string
  /** Short action label, e.g. `读取 verify.ts`. */
  actionLabelZh: string
  categoryLabel: string
  glyph: string
  state: 'pending' | 'error' | 'success'
  statusText: string
  durationText: string
  /** Short Chinese result; never a raw long return. */
  resultText: string
  /** Useful, length-limited parameter (purpose / file / query), never raw JSON args. */
  briefText: string
  /** `动作 · 结果/状态 · 用时` (Chinese). */
  text: string
  isPending: boolean
  isError: boolean
}

export interface UnitDetailTool {
  toolCallId: string
  actionLabelZh: string
  categoryLabel: string
  glyph: string
  state: 'pending' | 'error' | 'success'
  statusText: string
  durationText: string
  targetText: string
  argumentsBrief: string
  resultBrief: string
  errorMessage: string
  errorCode?: string
  flags: string[]
}

export interface UnitDensityView {
  level: SummaryLevel
  title: string
  role?: UnitBranchRole
  isDirectionChange: boolean
  /** True only when AI may be read for this unit (not facts-only and `unit.ai` exists). */
  isAi: boolean
  /** High+: one non-repeating obtained-result sentence (AI highSummary or fact result). */
  resultLine: string
  /** Always: ONE line of status/progress/exception, unique facts only. */
  statusLine: string
  /** Exception facts not already present in `statusLine` (tool errors etc.). */
  badges: string[]
  /** Shared A2 recovery note for this action; undefined when nothing is recovered. */
  recoveryNote?: string
  // ---- medium / low ----
  toolStats: UnitStatChip[]
  toolStatsText: string
  countsLine: string
  // ---- medium: latest 2-3 short actions (never params/raw) ----
  recentActions: UnitActionLine[]
  // ---- low: per-tool Chinese actions (24-item rule keeps pending/errors/latest) ----
  actions: UnitActionLine[]
  hiddenActionCount: number
  // ---- manual entry ----
  toggleLabel: string
  activeNow: boolean
  pendingNow: boolean
}

export interface UnitDensityOptions {
  pendingNow?: boolean
  pendingLabel?: string
  /** Only affects `toggleLabel` (`收起细节` when open); default content is unchanged. */
  expanded?: boolean
}

export const UNIT_DETAIL_COLLAPSE_LABEL = '收起细节'
export const LOW_ACTION_PREVIEW_LIMIT = 24
export const LOW_ACTION_HEAD = 6
export const RECENT_ACTION_COUNT = 3

function actionTitleText(tool: ToolActivity, max = 26): string {
  const raw = cleanText(tool.actionLabelZh) || cleanText(tool.toolName) || '调用工具'
  return clampDisplayText(firstDisplayLine(raw), max)
}

function toolDurationLabel(tool: ToolActivity, now: number): string {
  if (tool.endedAt === undefined) return `已等 ${formatDuration(Math.max(0, now - tool.startedAt))}`
  return formatDuration(Math.max(0, tool.endedAt - tool.startedAt))
}

function hasChineseText(value: string): boolean {
  return /[\u3400-\u9fff]/.test(value)
}

function toolResultShort(tool: ToolActivity, now: number): { state: UnitActionLine['state']; statusText: string; resultText: string; durationText: string } {
  const durationText = toolDurationLabel(tool, now)
  if (tool.endedAt === undefined) {
    return { state: 'pending', statusText: '等待中', resultText: '等待返回', durationText }
  }
  if (tool.commandReceipt?.cancelled) return { state: 'error', statusText: '已中止', resultText: '已取消', durationText }
  if (tool.isError === true || tool.editOutcome === 'failed') {
    const code = cleanText(tool.errorCode)
    const msg = sanitizeFocusBrief(tool.errorMessage, 28)
    // A cancelled/aborted call is a distinct outcome from an ordinary failure:
    // it must not be presented as "失败" or as a completed operation.
    if (countOutcome(tool) === '已中止') {
      const beforeDispatch = /ABORTED_BEFORE_DISPATCH/iu.test(code)
      return { state: 'error', statusText: '已中止', resultText: beforeDispatch ? '已中止（未派发）' : '已中止', durationText }
    }
    const resultText = msg && hasChineseText(msg) ? msg : (code ? `失败（${code}）` : '执行失败')
    return { state: 'error', statusText: '失败', resultText, durationText }
  }
  // A returned tool call is not automatically a successful command. Use the
  // bounded terminal receipt captured from the full result (never raw output):
  // background/timeout/signal/nonzero must not display as "测试通过".
  const receipt = tool.commandReceipt
  if (receipt) {
    if (receipt.jobFailure === true) return { state: 'error', statusText: '失败', resultText: '后台执行失败', durationText }
    if (countOutcome(tool) === '后台运行') {
      return { state: 'pending', statusText: '后台运行中', resultText: '仅已转入后台', durationText }
    }
    if (receipt.noStart === true) return { state: 'error', statusText: '未启动', resultText: '命令未启动', durationText }
    if (receipt.timedOut === true) return { state: 'error', statusText: '超时', resultText: '命令超时', durationText }
    if (receipt.signal) return { state: 'error', statusText: '已终止', resultText: `信号 ${sanitizeFocusBrief(receipt.signal, 16)}`, durationText }
    if (receipt.stopped === true) return { state: 'error', statusText: '已停止', resultText: '命令已停止', durationText }
    if (typeof receipt.exitCode === 'number') {
      if (receipt.exitCode === 0) {
        if (hasFailedCase(tool)) return { state: 'error', statusText: '有用例失败', resultText: '命令正常退出，但有测试用例失败', durationText }
        const passed = !receipt.nonExecuting && !receipt.beforeCases && receipt.passed !== undefined && receipt.passed > 0 && !(receipt.failed !== undefined && receipt.failed > 0)
        return { state: 'success', statusText: '已返回', resultText: passed ? `${receipt.passed} 项测试通过` : '退出码 0', durationText }
      }
      return { state: 'error', statusText: '失败', resultText: `退出码 ${receipt.exitCode}`, durationText }
    }
    if (receipt.terminal === 'none' && tool.isError === false) {
      // Keep the historical neutral "已返回" wording; a test-classified tool with
      // no verified exit or totals must not claim that tests passed.
      return { state: 'success', statusText: '已返回', resultText: tool.intentCategory === 'test' ? '已返回' : toolSuccessResultText(tool), durationText }
    }
    return { state: 'pending', statusText: '已返回', resultText: '结果未确认', durationText }
  }
  // Default density never renders raw tool output. Success gets a short,
  // deterministic Chinese outcome; the raw resultBrief only appears in the
  // manually expanded detail.
  const resultText = toolSuccessResultText(tool)
  return { state: 'success', statusText: '已返回', resultText, durationText }
}

function toolSuccessResultText(tool: ToolActivity): string {
  if (tool.isRevertCommand) return '已回退'
  if (tool.isStructuredFileEdit || tool.intentCategory === 'edit') {
    if (tool.editOutcome === 'success' || (tool.confirmedEditedPaths?.length ?? 0) > 0) return '已确认改动'
    return '修改完成'
  }
  switch (tool.intentCategory) {
    case 'test': return '测试通过'
    case 'build': return '构建完成'
    case 'read': return '已读取'
    case 'search': return '已搜索'
    case 'web': return '已获取'
    case 'subagent': return '子任务已返回'
    case 'ask_user': return '已提问'
    default: return '已返回'
  }
}

function toolUsefulBrief(tool: ToolActivity): string {
  // Purpose / file / short first command line only; raw JSON arguments stay in the detail view.
  return sanitizeFocusBrief(tool.targetSummary, 48) || sanitizeFocusBrief(tool.argumentsBrief, 48)
}

/** Medium/low short action line: `动作 · 结果/状态 · 用时`, no params or raw output. */
export function unitActionLine(tool: ToolActivity, now: number): UnitActionLine {
  const actionLabelZh = actionTitleText(tool)
  const categoryLabel = toolCategoryFullName(tool.intentCategory)
  const outcome = toolResultShort(tool, now)
  const pending = tool.endedAt === undefined || outcome.state === 'pending'
  return {
    toolCallId: tool.toolCallId,
    actionLabelZh,
    categoryLabel,
    glyph: TOOL_CATEGORY_GLYPH[tool.intentCategory] ?? '·',
    state: outcome.state,
    statusText: outcome.statusText,
    durationText: outcome.durationText,
    resultText: outcome.resultText,
    briefText: toolUsefulBrief(tool),
    text: `${actionLabelZh} · ${outcome.statusText} · ${outcome.durationText}`,
    isPending: pending,
    isError: outcome.state === 'error',
  }
}

/**
 * Tools shown in the low default list. Up to 24 tools: all of them. Above 24:
 * the first 6 plus every pending tool, every error/failed tool, and the latest
 * two tools by start time — a pending wait or recent failure is never sliced
 * away by a blind `slice(0, 24)`.
 */
export function lowDefaultActionTools(tools: ToolActivity[]): { tools: ToolActivity[]; hiddenCount: number } {
  if (tools.length <= LOW_ACTION_PREVIEW_LIMIT) return { tools: [...tools], hiddenCount: 0 }
  const keep = new Set<number>()
  for (let i = 0; i < Math.min(LOW_ACTION_HEAD, tools.length); i++) keep.add(i)
  tools.forEach((tool, i) => {
    if (!['正常返回','正常退出','结果待确认'].includes(countOutcome(tool))) keep.add(i)
  })
  const latest = tools
    .map((tool, index) => ({ index, at: tool.startedAt }))
    .sort((a, b) => b.at - a.at || b.index - a.index)
    .slice(0, 2)
  for (const entry of latest) keep.add(entry.index)
  const selected = [...keep].sort((a, b) => a - b).map((i) => tools[i])
  return { tools: selected, hiddenCount: tools.length - selected.length }
}

function unitTitleLine(unit: IntentUnit, allowAi: boolean): { title: string; role?: UnitBranchRole; isDirectionChange: boolean; isAi: boolean } {
  const ai = allowAi ? unit.ai : undefined
  const aiTitle = safeUnitNarrative(ai?.extremeTitle, unit)
  return {
    title: aiTitle || cleanText(unit.factTitle) || '未命名行动',
    // `unclassified` is no classification, not something to badge.
    role: ai?.role && ai.role !== 'unclassified' ? ai.role : undefined,
    isDirectionChange: ai?.isDirectionChange === true,
    isAi: !!ai,
  }
}

function unitToolStats(tools: ToolActivity[]): UnitStatChip[] {
  const counts: Partial<Record<ToolActivity['intentCategory'], number>> = {}
  for (const tool of tools) counts[tool.intentCategory] = (counts[tool.intentCategory] ?? 0) + 1
  const out: UnitStatChip[] = []
  for (const key of TOOL_CATEGORY_ORDER) {
    const count = counts[key]
    if (count) out.push({ key, label: TOOL_CATEGORY_FULL_LABEL[key], count })
  }
  return out
}

// One outcome per tool. A completed RPC alone never certifies a shell command.
function countOutcome(tool: ToolActivity): string {
  if (tool.endedAt === undefined) return '待返回'
  const receipt = tool.commandReceipt
  if (receipt?.cancelled) return '已中止'
  if (tool.isError && (/ABORT|CANCEL/iu.test(tool.errorCode ?? '') || /AbortError|cancelled|aborted/iu.test(tool.errorMessage ?? ''))) return '已中止'
  if (tool.isError || tool.editOutcome === 'failed' || receipt?.jobFailure) return '失败'
  if (tool.editOutcome === 'partial') return '部分修改'
  if (tool.isStructuredFileEdit && tool.editOutcome !== 'success') return '结果待确认'
  if (receipt?.noStart) return '未启动'
  if (receipt?.timedOut) return '超时'
  if (receipt?.signal || receipt?.stopped) return '已中止'
  if (receipt?.terminal === 'background' && receipt.exitCode === undefined) return '后台运行'
  if (receipt?.exitCode === 0 && hasFailedCase(tool)) return '含失败用例的命令'
  if (typeof receipt?.exitCode === 'number') return receipt.exitCode === 0 ? '正常退出' : '失败'
  if (receipt || ['test', 'command', 'build'].includes(tool.intentCategory)) return '结果待确认'
  return '正常返回'
}

export function unitToolCountsLine(tools: ToolActivity[]): string {
  const counts = new Map<string, number>()
  for (const tool of tools) {
    const label = countOutcome(tool)
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return Array.from(counts, ([name,n]) => name + ' ' + n).join(' · ')
}

function unitExceptionFocus(unit: IntentUnit, now: number, tools: ToolActivity[], pendingNow: boolean, pendingLabel?: string): string {
  const open = oldestOpenTool(currentCalls(unit,tools))
  const failedTargets = uniqueStrings(unit.failedEditTargets ?? [])
  const unconfirmed = uniqueStrings(unit.unconfirmedEditTargets ?? [])
  const failureCount = Math.max(0, unit.editFailureCount ?? 0)
  if (pendingNow) return pendingLabel ? `需要你确认：${pendingLabel}` : '需要你确认'
  if (open) {
    return focusWaitHeadline(open,now)
  }
  if (failedTargets.length > 0) return `修改失败 · 涉及 ${failedTargets.length} 个目标`
  if (failureCount > 0) return `修改失败 ${failureCount} 次`
  if (unconfirmed.length > 0) return `修改结果未确认 · 涉及 ${unconfirmed.length} 个目标`
  if (unit.errorCount > 0) return `工具报错 ${unit.errorCount}`
  if ((unit.retryCount ?? 0) > 0) return `重试 ${unit.retryCount} 次`
  if (!isUnitOpen(unit)) {
    if (unit.status === 'failed') return '失败'
    if (unit.status === 'aborted') return '已中止'
  }
  return ''
}

function densityBadges(unit: IntentUnit, tools: ToolActivity[], statusLine: string): string[] {
  const badges: string[] = []
  const failedTargets = uniqueStrings(unit.failedEditTargets ?? [])
  const unconfirmed = uniqueStrings(unit.unconfirmedEditTargets ?? [])
  const failureCount = Math.max(0, unit.editFailureCount ?? 0)
  if (unit.errorCount > 0 && !statusLine.includes('工具报错')) badges.push(`工具报错 ${unit.errorCount}`)
  if (failedTargets.length > 0 && !statusLine.includes('修改失败')) badges.push(`修改失败 · 涉及 ${failedTargets.length} 个目标`)
  else if (failureCount > 0 && !statusLine.includes('修改失败')) badges.push(`修改失败 ${failureCount} 次`)
  if (unconfirmed.length > 0 && !statusLine.includes('修改结果未确认')) badges.push(`修改结果未确认 · 涉及 ${unconfirmed.length} 个目标`)
  if ((unit.retryCount ?? 0) > 0 && !statusLine.includes('重试')) badges.push(`重试 ${unit.retryCount} 次`)
  return badges
}

// Only expand the same conclusion. Never splice a different cached interpretation into it.
function expandedConclusion(short: string, full: string, expanded: boolean): string {
  if (!expanded || !full) return short
  if (!short || full.startsWith(short.replace(/[。…]$/u,''))) return full
  return short
}

function unitResultLine(unit: IntentUnit, allowAi: boolean, title: string, expanded: boolean): string {
  const ai = allowAi ? unit.ai : undefined
  const rawHigh = ai ? cleanText(ai.highSummary) : ''
  const brief = safeUnitNarrative(rawHigh, unit)
  const full = ai && (expanded||!brief||brief===title) ? safeUnitNarrative(ai.mediumSummary, unit) : ''
  // 790b5f0 preferred the complete observation. Only use a reviewed sentence
  // when the short version is absent or identical to the action title.
  if((!rawHigh||brief===title)&&full&&full!==title&&ai?.provenance&&!ai.coverageDeferred&&
    ai.provenance.coveredSeq===ai.coveredSeq&&Number.isSafeInteger(ai.coveredSeq)&&ai.coveredSeq>=unit.seqRange[1])return full
  const aiHigh = expandedConclusion(brief, full, expanded)
  if (aiHigh) return aiHigh === title ? '' : aiHigh
  // Old cached AI result was rejected (leak / filler): use this action's own
  // local facts instead of an empty high-level body or another object's prose.
  if (rawHigh && unitHasFactEvidence(unit)) {
    const fallback = factNarrativeForUnit(unit)
    const line = (expanded && fallback.mediumSummary) || fallback.highSummary || fallback.mediumSummary || ''
    if (line) return line === title ? '' : line
  }
  const confirmed = uniqueStrings(unit.fileChanges ?? [])
  if (confirmed.length > 0) {
    const names = confirmed.slice(0, 3).map((f) => basename(f)).join('、')
    const line = `已确认修改 ${confirmed.length} 个文件：${names}${confirmed.length > 3 ? ' 等' : ''}`
    return line === title ? '' : line
  }
  return ''
}

/**
 * Default collapsed content for one action card at a level.
 *
 * - extreme: title + ONE status/progress/exception line; no summary, no
 *   actions, no lowPoints/reason/params.
 * - high: + a non-repeating obtained-result sentence; only the current wait
 *   or the single latest exception (other error facts stay as compact badges).
 * - medium: + full-name tool-type stats, success/failure/pending counts and
 *   the latest 2-3 short actions.
 * - low: + per-tool Chinese actions (with short result and useful brief).
 */
export function unitDensityView(
  unit: IntentUnit,
  level: SummaryLevel,
  factsOnly: boolean,
  now: number,
  options: UnitDensityOptions = {},
): UnitDensityView {
  const allowAi = !factsOnly
  const tools = unit.tools ?? []
  const head = unitTitleLine(unit, allowAi)
  const activeNow = isUnitOpen(unit)
  const pendingNow = options.pendingNow === true && activeNow
  const returned = tools.filter((t) => t.endedAt !== undefined).length
  const hasFailedEdit = uniqueStrings(unit.failedEditTargets ?? []).length > 0 || Math.max(0, unit.editFailureCount ?? 0) > 0
  const hasUnconfirmed = uniqueStrings(unit.unconfirmedEditTargets ?? []).length > 0
  const cleanCompleted = !activeNow && unit.status === 'completed' && !hasFailedEdit && !hasUnconfirmed && unit.errorCount === 0

  const progress: string[] = []
  if (tools.length > 0) progress.push(`已返回 ${returned}/${tools.length}`)
  else if (activeNow) progress.push(unit.status === 'waiting_user' ? '等待确认结果' : '进行中')
  else if (unit.status === 'failed') progress.push('失败')
  else if (unit.status === 'aborted') progress.push('已中止')
  else if (cleanCompleted) progress.push('已完成')
  if (unit.fileChanges.length > 0) progress.push(`改 ${unit.fileChanges.length} 文件`)
  const focus = unitExceptionFocus(unit, now, tools, pendingNow, options.pendingLabel)
  const alert = level === 'extreme' || level === 'high' ? commandAlert(tools) : ''
  const statusLine = uniqueStrings([...progress, focus, alert]).join(' · ')
  const badges = densityBadges(unit, tools, statusLine)

  const highEnough = level !== 'extreme'
  const mediumEnough = level === 'medium' || level === 'low'
  const stats = mediumEnough ? unitToolStats(tools) : []
  const recentActions = level === 'medium' ? tools.slice(-RECENT_ACTION_COUNT).map((tool) => unitActionLine(tool, now)) : []
  const low = level === 'low' ? lowDefaultActionTools(tools) : { tools: [], hiddenCount: 0 }
  const actions = level === 'low' ? low.tools.map((tool) => unitActionLine(tool, now)) : []
  const recoveryNote = linkedRecoveryNote(unit)
  const expanded = options.expanded === true
  const toggleLabel = expanded ? UNIT_DETAIL_COLLAPSE_LABEL
    : level === 'extreme' ? '展开本步'
      : level === 'high' ? (tools.length > 0 ? `查看其余工具（${tools.length}）` : '展开本步')
        : level === 'medium' ? '展开全部动作'
          : '查看参数及原始结果'

  return {
    level,
    title: head.title,
    ...(head.role ? { role: head.role } : {}),
    isDirectionChange: head.isDirectionChange,
    isAi: head.isAi,
    resultLine: highEnough ? unitResultLine(unit, allowAi, head.title, mediumEnough) : '',
    statusLine,
    badges,
    ...(recoveryNote ? { recoveryNote } : {}),
    toolStats: stats,
    toolStatsText: stats.map((s) => `${s.label} ${s.count}`).join(' · '),
    countsLine: mediumEnough ? unitToolCountsLine(tools) : '',
    recentActions,
    actions,
    hiddenActionCount: low.hiddenCount,
    toggleLabel,
    activeNow,
    pendingNow,
  }
}

export interface UnitDetailView {
  isAi: boolean
  /** Full summary shown only in the manual detail: AI mediumSummary or the fact summary. */
  summary: string
  summaryIsAi: boolean
  factSummary: string
  lowPoints: string[]
  roleReason?: string
  waitNote: string
  repeatedEditFiles: Array<[string, number]>
  tools: UnitDetailTool[]
  recoveryNote: string | undefined
  outcomeStateKey: TurnStepState
  outcomeLabel: string
}

function factUnitSummary(unit: IntentUnit, now: number): string {
  const tools = unit.tools ?? []
  const bits: string[] = []
  if (tools.length > 0) bits.push(`已返回 ${tools.filter((t) => t.endedAt !== undefined).length}/${tools.length}`)
  else if (isUnitOpen(unit)) bits.push('进行中')
  else if (unit.status === 'failed') bits.push('失败')
  else if (unit.status === 'aborted') bits.push('已中止')
  if (unit.fileChanges.length > 0) bits.push(`确认改 ${unit.fileChanges.length} 文件`)
  const open = oldestOpenTool(currentCalls(unit,tools))
  if (open) bits.push(`正在${cleanText(open.actionLabelZh) || '执行工具'} · 已等 ${formatDuration(Math.max(0, now - open.startedAt))}`)
  if (unit.errorCount > 0) bits.push(`工具报错 ${unit.errorCount}`)
  const failed = uniqueStrings(unit.failedEditTargets ?? []).length
  if (failed > 0) bits.push(`修改失败 · 涉及 ${failed} 个目标`)
  else if ((unit.editFailureCount ?? 0) > 0) bits.push(`修改失败 ${unit.editFailureCount} 次`)
  const unconfirmed = uniqueStrings(unit.unconfirmedEditTargets ?? []).length
  if (unconfirmed > 0) bits.push(`修改结果未确认 · 涉及 ${unconfirmed} 个目标`)
  return bits.join(' · ')
}

function unitDetailTools(tools: ToolActivity[], now: number): UnitDetailTool[] {
  return tools.map((tool) => {
    const outcome = toolResultShort(tool, now)
    const flags: string[] = []
    if (tool.isStructuredFileEdit) flags.push('结构化修改')
    if (tool.isBackground) flags.push('后台')
    if (tool.isRevertCommand) flags.push('回退')
    return {
      toolCallId: tool.toolCallId,
      actionLabelZh: actionTitleText(tool, 60),
      categoryLabel: toolCategoryFullName(tool.intentCategory),
      glyph: TOOL_CATEGORY_GLYPH[tool.intentCategory] ?? '·',
      state: outcome.state,
      statusText: outcome.statusText,
      durationText: outcome.durationText,
      targetText: sanitizeFocusBrief(tool.targetSummary || tool.targetPath || '', 80),
      argumentsBrief: redactFocusSecrets(cleanText(tool.argumentsBrief)),
      resultBrief: cleanText(tool.resultBrief),
      errorMessage: cleanText(tool.errorMessage),
      ...(cleanText(tool.errorCode) ? { errorCode: cleanText(tool.errorCode) } : {}),
      flags,
    }
  })
}

/**
 * Manual-expanded detail for one action card. AI lowPoints/roleReason and the
 * AI medium summary are read only when `!factsOnly && unit.ai`; facts-only
 * still gets the fact summary and the full tool list with arguments/results.
 */
export function unitDetailView(
  unit: IntentUnit,
  level: SummaryLevel,
  factsOnly: boolean,
  now: number,
  options: { pendingNow?: boolean } = {},
): UnitDetailView {
  const ai = factsOnly ? undefined : unit.ai
  const factSummary = factUnitSummary(unit, now)
  const aiSummary = ai ? (safeUnitNarrative(ai.mediumSummary, unit) || safeUnitNarrative(ai.highSummary, unit)) : ''
  const outcome = unitOutcomeState(unit)
  const lowPoints = ai && Array.isArray(ai.lowPoints)
    ? unitAiList(ai.lowPoints, unit)
    : []
  const roleReason = ai ? safeUnitNarrative(ai.roleReason, unit) : ''
  return {
    isAi: !!ai,
    summary: aiSummary || factSummary,
    summaryIsAi: aiSummary !== '',
    factSummary,
    lowPoints,
    ...(roleReason ? { roleReason } : {}),
    waitNote: unit.hasUserWait && options.pendingNow !== true ? '曾请求确认' : '',
    repeatedEditFiles: Object.entries(unit.repeatedEditFiles ?? {}),
    tools: unitDetailTools(unit.tools ?? [], now),
    recoveryNote: outcome.recoveryNote,
    outcomeStateKey: outcome.stateKey,
    outcomeLabel: outcome.stateLabel,
  }
}

/* ---- Group card default header (collapsed by default, aggregate-first) ---- */

export interface GroupDensityView {
  title: string
  role?: UnitBranchRole
  isDirectionChange: boolean
  isGroup: boolean
  /** `含 N 个行动` (not "小步"). */
  actionCountLabel: string
  /** Group summary: AI highSummary when allowed; else factual confirmed-edit summary. */
  resultLine: string
  /** Aggregate progress + wait/pending/failed/error facts (never only the first unit). */
  statusLine: string
  badges: string[]
  /** Shared A2 aggregate recovery note (partial never becomes `已恢复`). */
  recoveryNote?: string
  pendingNow: boolean
  waitLabel?: string
  activeCount: number
  failedCount: number
  abortedCount: number
  hasError: boolean
  expandedDefault: false
}

/**
 * Aggregated header for a group card. A failed/active/waiting member is never
 * hidden behind a successful first unit. The group is collapsed by default at
 * every level; expanded children render as ordinary UnitCards with their own
 * persisted expand state.
 */
export function groupDensityView(
  group: LiveUnitGroup,
  level: SummaryLevel,
  factsOnly: boolean,
  now: number,
  options: { pendingNow?: boolean; pendingLabel?: string } = {},
): GroupDensityView {
  const allowAi = !factsOnly
  const agg = aggregateGroupFacts(group.units)
  const tools = group.tools ?? []
  const returned = tools.filter((t) => t.endedAt !== undefined).length
  const open = oldestOpenTool(group.units.flatMap(u=>currentCalls(u,u.tools??[])))
  const pendingNow = options.pendingNow === true && (agg.pendingUser || agg.hasActive)
  const first = group.units[0]
  const title = group.incidentBatch?incidentCaption(group.units):group.displayStage==='routine'?routineStageCaption(group.units):group.displayStage==='admitted'&&allowAi?group.groupTitle:allowAi ? (safeUnitsNarrative(group.groupTitle, group.units) || cleanText(group.units[0]?.factTitle) || '未命名行动')
    : (cleanText(first?.factTitle) || '未命名行动')

  const progress: string[] = []
  if (tools.length > 0) progress.push(`已返回 ${returned}/${tools.length}`)
  else if (!agg.hasActive) {
    if (agg.status === 'failed') progress.push('组内失败')
    else if (agg.status === 'aborted') progress.push('组内中止')
  }
  const focusBits: string[] = []
  if (pendingNow) focusBits.push(options.pendingLabel ? `需要你确认：${options.pendingLabel}` : '需要你确认')
  else if (open) {
    focusBits.push(focusWaitHeadline(open,now))
  }
  if (agg.failedEditTargets.length > 0) focusBits.push(`修改失败 · 涉及 ${agg.failedEditTargets.length} 个目标`)
  else if (agg.editFailureCount > 0) focusBits.push(`修改失败 ${agg.editFailureCount} 次`)
  if (agg.unconfirmedEditTargets.length > 0) focusBits.push(`修改结果未确认 · 涉及 ${agg.unconfirmedEditTargets.length} 个目标`)
  const alert = commandAlert(tools)
  if (alert) focusBits.push(alert)
  if (agg.historicalErrorCount > 0) focusBits.push(`工具报错 ${agg.historicalErrorCount}`)
  if (group.retryCount > 0) focusBits.push(`重试 ${group.retryCount} 次`)
  const statusLine = uniqueStrings([...progress, ...focusBits]).join(' · ')
  const badges: string[] = []
  if (agg.hasActive) badges.push(`组内 ${agg.activeCount} 项进行中`)
  if (agg.failedCount > 0) badges.push(`含 ${agg.failedCount} 个行动失败`)
  if (agg.abortedCount > 0) badges.push(`含 ${agg.abortedCount} 个行动中止`)

  let resultLine = ''
  if (allowAi&&!group.displayStage) {
    const latestHigh = group.aiHighSummaries[group.aiHighSummaries.length - 1] ?? ''
    const last = [...group.units].reverse().find(u => u.ai?.highSummary === latestHigh)
    const expanded = level === 'medium' || level === 'low'
    const aiHigh = expandedConclusion(safeUnitsNarrative(latestHigh, group.units),
      expanded && last ? safeUnitNarrative(last.ai?.mediumSummary, last) : '', expanded)
    if (aiHigh) resultLine = aiHigh === title ? '' : aiHigh
    else if (cleanText(latestHigh) && group.units.some(unitHasFactEvidence)) resultLine = factNarrativeForUnits(group.units)
    if (resultLine === title) resultLine = ''
  }
  if (!resultLine && group.isGroup && group.fileCount > 0) {
    const factFileLine = `已确认修改 ${group.fileCount} 个文件`
    if (factFileLine !== title) resultLine = factFileLine
  }
  // Wait label is part of the primary status here (group header has no AI next).
  const waitLabel = !pendingNow && open ? focusWaitHeadline(open,now) : undefined
  const recoveryNote = aggregateRecoveryNote(group.units, agg.status === 'completed')
  return {
    title,
    ...(allowAi && group.role && group.role !== 'unclassified' ? { role: group.role } : {}),
    isDirectionChange: allowAi && group.isDirectionChange,
    isGroup: group.isGroup,
    actionCountLabel: group.isGroup ? `含 ${group.units.length} 个行动` : '',
    resultLine,
    statusLine,
    badges,
    ...(recoveryNote ? { recoveryNote } : {}),
    pendingNow,
    ...(waitLabel ? { waitLabel } : {}),
    activeCount: agg.activeCount,
    failedCount: agg.failedCount,
    abortedCount: agg.abortedCount,
    hasError: agg.hasError,
    expandedDefault: false,
  }
}
