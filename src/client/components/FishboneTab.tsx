import {reviewStatusLabel} from '../../core/errorReview.ts'
import {restoreReadingFocus} from '../readingFocus.ts'
import {storyLineBudget} from '../../core/fishboneLayout.ts'
import {activityHeading} from '../../core/story/activity.ts'
import {useStoryMap,storyPaths,storyMapGroups,stepRecordGroups,storyRound,storyNodeText,recordHeading,storyNodeUpdate,storyTimeline,storyReadingText,storyVisibleUnits,storyUnitsAt} from '../storyMap.ts'
import {StoryMapReader,StoryNodeRecord,StoryMapFocus,hasFullNodeReading} from './StoryMapReader.tsx'
import {useDecisionGoal} from '../useDecisionGoal.ts'
import {GoalReadSlot} from './GoalReadSlot.tsx'
import {useDecisionLines} from './MapDecisionLens.tsx'
import {mapStructuralTitle} from '../mapStructuralTitle.ts'
import {type GoalBoundary} from '../mapGoalBoundaries.ts'
import {acceptedStageLinks} from '../acceptedStageLinks.ts'
import * as React from 'react'
import {coveredReadingTitle,mapHasModelShape,useMapModelHold,useMapReader,mapPhases,PhaseReader,ReadingDetail,AcceptedMapText,phaseHeadline,phaseOutcome,hasShellRecord,type MapReading} from './FishboneMeaning.tsx'
import {pairedTestLabels} from '../mapPhaseLandmarks.ts'
import {MapFilterBar} from './MapFilterBar.tsx'
import {MapStageTrail} from './MapStageTrail.tsx'
import {mapPhaseStyles} from '../mapPhaseStyles.ts'
import {mapPhaseTurnMarkers} from '../mapPhaseStructure.ts'
import type {CommandGrant} from './CommandDisclosure.tsx'
import {ALL_TURNS, scopedFishbone, withExpandedMatches, gapSeparates, scopeKey, type TurnScope} from '../../core/turnScope.ts'
import {TurnScopeRow, ScopedEmpty, useLocalRange, usePruneRange, usePathLevel} from './TurnScope.tsx'
import type { SnapshotResponse, SummaryLevel, SessionJourney } from '../../core/types.ts'
import {
  buildFishbone, fishbonePathKind, fishboneSummary, causalHighlight, filterFishboneResult, foldedBranchCounts, isBranchRole, type FishboneNode,
} from '../../core/fishbone.ts'
import {
  branchGlyph,
  fishboneNodePresentation,
  fishboneNodeReceiptStatusKey,
  fishboneVisibleDetailCount,
} from '../../core/fishboneView.ts'
import {
  buildFishboneDetail,
  fishboneEmptyState,
  fillTemplate,
  hiddenBranchesForParents,
  isAiRoleFilter,
  pushEscapeLayer,
  type FishboneDetailModel,
  type FishboneEmptyState,
} from '../escapeStack.ts'
import { roleClass, roleLabel, type T } from './parts.tsx'
import type { EvidenceOpenOptions } from './EvidenceDrawer.tsx'
import { coverageSummary } from '../../core/displayNarrative.ts'
import {fishboneNodeUsesAiPresentation} from '../../core/fishboneView.ts'
import {authorizedMapCompletionHeadline} from '../mapCompletion.ts'
import {readingTopic} from '../briefSurface.ts'
import {safePublicTarget} from '../../core/fileOutcome.ts'
import {settingsLang} from './settingsStrings.ts'
import {exactCallOwners} from '../briefPathRoute.ts'
import {confirmedOperationReceipt} from '../../core/summarizer/receiptFacts.ts'

export type FishboneFilter = 'all' | 'spine' | 'ruled_out' | 'branch' | 'error'

const FILTER_KEYS: FishboneFilter[] = ['all', 'spine', 'ruled_out', 'branch', 'error']

export interface FishboneTabProps {
  commandGrant?:CommandGrant
  snapshot: SnapshotResponse
  pathLevel?:SummaryLevel
  onPathLevelChange?:(v:SummaryLevel)=>void
  turnScope?:TurnScope
  onTurnScopeChange?:(s:TurnScope)=>void
  t: T
  onEvidence: (unitId: string, opts?: EvidenceOpenOptions) => void
  onOpenOverlay?: (selectedId?: string | null) => void
  /** Controlled filter; omit to use internal state. */
  filter?: FishboneFilter
  onFilterChange?: (filter: FishboneFilter) => void
  /** Controlled selection; omit to use internal state. */
  selectedId?: string | null
  onSelect?: (id: string | null) => void
  /** Ask the parent to make a selected-but-hidden node visible (filter/level). */
  onRevealSelected?: (id: string) => void
  /**
   * Optional nonce: increment when returning from the panorama to scroll the
   * retained selection into view exactly once (never on plain re-renders).
   */
  scrollToSelectedNonce?: number
}

export function FishboneChips({ filter, onChange, t, factsOnly = false, localOnly = false, modelHeld = false, pathLevel, onPathLevelChange }: {
  pathLevel?:SummaryLevel
  onPathLevelChange?:(v:SummaryLevel)=>void
  filter: FishboneFilter
  onChange: (f: FishboneFilter) => void
  t: T
  factsOnly?: boolean
  localOnly?: boolean
  modelHeld?: boolean
}) {
  return <>
    <div className="dsv-fish-filter" role="group" aria-label={t('filter.group')}>
      {FILTER_KEYS.map((f) => {
        // Facts-only never infers AI roles: spine / ruled_out / branch are
        // disabled (not fake filters that always miss) and explained below.
        const disabled = (factsOnly||localOnly||modelHeld) && isAiRoleFilter(f)
        return <button key={f} type="button"
          className={`dsv-filter-chip ${filter === f ? 'is-active' : ''} ${disabled ? 'is-disabled' : ''}`}
          aria-pressed={filter === f}
          aria-disabled={disabled ? 'true' : undefined}
          disabled={disabled}
          title={disabled ? (!factsOnly&&localOnly?(settingsLang()==='en'?'Local only: AI path classifications are not shown.':'本地整理：不显示 AI 路径归类。'):!factsOnly&&modelHeld?(settingsLang()==='en'?'AI path classifications are unavailable; records remain.':'AI 路径归类暂不可用，仍可查看记录。'):t('filter.factsOnlyNote')) : undefined}
          data-filter={f}
          data-disabled={disabled ? 'true' : 'false'}
          style={disabled ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
          onClick={() => { if (!disabled) onChange(f) }}>{t(`filter.${f}`)}</button>
      })}
    {filter==='all'&&!factsOnly&&onPathLevelChange&&pathLevel?<button type="button" className="dsv-scope-density" data-turn-density={pathLevel==='high'||pathLevel==='extreme'?'highlights':'all'} onClick={()=>onPathLevelChange(pathLevel==='high'||pathLevel==='extreme'?'medium':'high')}>{t(pathLevel==='high'||pathLevel==='extreme'?'scope.showSteps':'scope.showHighlights')}</button>:null}
    </div>
    {factsOnly||localOnly||modelHeld ? <div className="dsv-fish-filter-note dsv-muted" role="note" data-filter-note={factsOnly?'facts-only':localOnly?'local-only':'model-held'}
      style={{ fontSize: 10.5, lineHeight: 1.5, margin: '-4px 0 8px', color: 'var(--dsv-fg2)' }}>{!factsOnly&&localOnly?(settingsLang()==='en'?'Local only: AI path classifications are not shown.':'本地整理：不显示 AI 路径归类。'):!factsOnly&&modelHeld?(settingsLang()==='en'?'AI path classifications are unavailable; records remain.':'AI 路径归类暂不可用，仍可查看记录。'):t('filter.factsOnlyNote')}</div> : null}
  </>
}

/**
 * Central empty panel shared by the narrow tab and the panorama overlay.
 * Explains why nothing is shown (no hits vs facts-only vs AI not generated)
 * and offers real recovery actions instead of leaving a blank canvas.
 */
export function FishboneEmptyPanel({ state, t, onShowAll, onLocateCurrent, variant, localOnly=false, modelHeld=false }: {
  state: FishboneEmptyState
  t: T
  onShowAll: () => void
  onLocateCurrent?: () => void
  variant: 'overlay' | 'tab'
  localOnly?: boolean
  modelHeld?: boolean
}) {
  const icon = state.reason === 'facts-only' ? '◌' : state.reason === 'no-ai' ? '…' : state.reason === 'no-facts' ? '○' : '∅'
  const overlay = variant === 'overlay'
  return <div
    className={`dsv-empty-state ${overlay ? 'dsv-overlay-empty dsv-overlay-empty-panel' : 'dsv-fish-empty'}`}
    role="status" aria-live="polite"
    data-empty-filter={state.filter}
    data-empty-reason={state.reason ?? 'none'}
    data-empty-variant={variant}
    {...(overlay ? { 'data-overlay-ui': '' } : {})}
    style={overlay ? {
      position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', zIndex: 7,
      width: 'min(420px, calc(100% - 32px))', padding: '18px 16px', textAlign: 'center',
      borderRadius: 14, background: 'var(--dsv-overlay)',
      border: '1px solid color-mix(in srgb, var(--dsv-border) 55%, transparent)',
      boxShadow: '0 12px 36px color-mix(in srgb, var(--dsv-fg) 16%, transparent)',
      color: 'var(--dsv-fg)',
    } : {
      padding: '24px 14px', textAlign: 'center', borderRadius: 12,
      border: '1px dashed color-mix(in srgb, var(--dsv-border) 70%, transparent)',
      background: 'color-mix(in srgb, var(--dsv-card) 55%, transparent)', color: 'var(--dsv-fg)',
    }}>
    <div className="dsv-empty-icon dsv-overlay-empty-icon" aria-hidden="true"
      style={{ fontSize: 22, lineHeight: '28px', color: 'var(--dsv-fg2)' }}>{icon}</div>
    <div className="dsv-empty-title dsv-overlay-empty-title" style={{ fontSize: 13.5, fontWeight: 650, marginTop: 2 }}>{(localOnly||modelHeld)&&state.reason==='facts-only'?(localOnly?(settingsLang()==='en'?'AI classifications are unavailable in Local only.':'本地整理不显示 AI 路径归类。'):(settingsLang()==='en'?'AI path classifications are unavailable.':'AI 路径归类暂不可用。')):t(state.reason==='no-ai'?'map.noClassTitle':state.titleKey)}</div>
    <div className="dsv-empty-reason dsv-overlay-empty-reason" style={{ fontSize: 11.5, color: 'var(--dsv-fg2)', marginTop: 4, lineHeight: 1.6 }}>{(localOnly||modelHeld)&&state.reason==='facts-only'?(settingsLang()==='en'?'Clear the category filter to view local records.':'清除分类筛选可查看本地记录。'):t(state.reason==='no-ai'?'map.noClassReason':state.reasonKey)}</div>
    <div className="dsv-empty-hint dsv-overlay-empty-hint" style={{ fontSize: 10.5, color: 'var(--dsv-fg2)', marginTop: 4 }}>{t('overlay.empty.hint')}</div>
    <div className="dsv-empty-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 10 }}>
      {state.showAll ? <button type="button" className="dsv-btn is-primary dsv-empty-showall" onClick={onShowAll}>{t('filter.showAll')}</button> : null}
      {state.locateCurrent && onLocateCurrent ? <button type="button" className="dsv-btn dsv-empty-locate" onClick={onLocateCurrent}>{t('overlay.locateCurrent')}</button> : null}
    </div>
  </div>
}

/* ====================================================================
 * §9.2 B — error-review reading model (shared by the narrow tab, the
 * panorama canvas/selected detail and the evidence jump).
 *
 * The deterministic facts come from core (`FishboneNode.errorReview` /
 * `errorReviewCounts`, see src/core/errorReview.ts). These helpers are a
 * presentational adapter: they only derive display text/labels, never a new
 * count source. `filter === 'error'` is the only mode that uses them; every
 * other filter keeps the legacy presentation untouched.
 * ================================================================== */

export interface ErrorReviewItemView {
  key: string
  unitId: string
  turnIndex: number
  turnId?: string
  kind?: 'tool_error' | 'failed_edit' | string
  toolCallId?: string
  actionLabel?: string
  ordinal?: number
  target?: string
  targetCount?: number
  failureCount?: number
  title: string
  reason: string
  recovery: 'unresolved' | 'recovered'
  recoveryText?: string
  evidenceToolCallIds?: string[]
  neutralRetry?: {unitId:string;toolCallId:string}
  operationFailure?: 'exit-nonzero'|'test-failed'|'job-failed'
  meta?: string
  evidenceRef?: { unitId: string; toolCallId?: string }
  aiHint?: string
  recoveryLink?: string
}

export interface ErrorReviewCountsView {
  actionCount: number
  errorCount: number
  recovered: number
  unresolved: number
  hits?: number
  /** Subset of errorCount, never an additional error count. */
  operationFailureCount?:number
}

interface ErrorReviewNodeFields {
  errorReview?: ErrorReviewItemView[]
  errorReviewCounts?: Partial<ErrorReviewCountsView>
  errorReviewHeading?: string
}

export function useErrorMember(sessionId: string,journey?:SessionJourney) {
  const [focus, setFocus] = React.useState<{sid:string;key:string}|null>(null)
  const owners=React.useMemo(()=>journey?exactCallOwners(journey):undefined,[journey])
  const resolveRecoveryOwner=owners?(id:string)=>{const found=owners.get(id);return found&&confirmedOperationReceipt(found.tool)?found.unitId:undefined}:undefined
  const resolveReceiptOwner=owners?(id:string)=>owners.get(id)?.unitId:undefined
  return { memberKey: focus?.sid === sessionId ? focus.key : null, onMember: (key: string) => setFocus({sid:sessionId,key}),resolveRecoveryOwner,resolveReceiptOwner }
}
interface ErrorMemberSelection {
 memberKey?: string | null; onMember?: (key:string)=>void
 resolveRecoveryOwner?:(id:string)=>string|undefined
 resolveReceiptOwner?:(id:string)=>string|undefined
}
/** Error-review items attached to a fishbone node (always empty outside §9 data). */
export function nodeErrorReviewItems(node: FishboneNode): ErrorReviewItemView[] {
  const raw = (node as unknown as ErrorReviewNodeFields).errorReview
  return Array.isArray(raw) ? raw.filter((it): it is ErrorReviewItemView => !!it && typeof it === 'object') : []
}

export function nodeErrorReviewCounts(node: FishboneNode): ErrorReviewCountsView | undefined {
  const c = (node as unknown as ErrorReviewNodeFields).errorReviewCounts
  if (!c) return undefined
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return {
    actionCount: num(c.actionCount), errorCount: num(c.errorCount),
    recovered: num(c.recovered), unresolved: num(c.unresolved),
    ...(typeof c.hits === 'number' ? { hits: num(c.hits) } : {}),
    ...(typeof c.operationFailureCount==='number'?{operationFailureCount:Math.min(Math.max(0,num(c.operationFailureCount)),Math.max(0,num(c.errorCount)))}:{}),
  }
}

export function errorReviewUnitId(item: ErrorReviewItemView): string {
  return String(item.unitId || item.evidenceRef?.unitId || '')
}

export function errorReviewToolId(item: ErrorReviewItemView): string {
  return String(item.toolCallId || item.evidenceRef?.toolCallId || '')
}

/** Unique failed + success tool ids for one item (used to mark related rows). */
export function errorReviewEvidenceIds(item: ErrorReviewItemView): string[] {
  const out: string[] = []
  const add = (id: unknown) => { if (typeof id === 'string' && id && !out.includes(id)) out.push(id) }
  add(item.toolCallId)
  add(item.evidenceRef?.toolCallId)
  for (const id of item.evidenceToolCallIds ?? []) add(id)
  return out
}

/** The successful retry/evidence tool (distinct from the failed call when known). */
export function errorReviewRecoveryToolId(item: ErrorReviewItemView): string | undefined {
  const failed = errorReviewToolId(item)
  const ids = (item.evidenceToolCallIds ?? []).filter((id): id is string => typeof id === 'string' && id.length > 0)
  const success = ids.find((id) => id !== failed)
  if (success) return success
  return ids.length === 1 && ids[0] !== failed ? ids[0] : (failed ? undefined : ids[0])
}

/** Locale label for the recovery state (facts win over AI, never replaced). */
export function errorReviewRecoveryLabel(item: ErrorReviewItemView, t: T): string {
  return item.recovery === 'recovered' ? t('errorReview.recovered') : t('errorReview.unresolved')
}

/** Third line rebuilt from structured fields so English meta is localized. */
export function errorReviewMetaText(item: ErrorReviewItemView, t: T): string {
  const turn = typeof item.turnIndex === 'number' && Number.isFinite(item.turnIndex)
    ? fillTemplate(t('errorReview.turn'), { n: item.turnIndex })
    : ''
  const state = errorReviewRecoveryLabel(item, t)
  return turn ? `${turn} · ${state}` : state
}

/**
 * Stable display title. When several failures share the exact same title
 * (same-name commands / same-basename reads) append the deterministic ordinal
 * so every card is distinguishable without inventing a new identity.
 */
export function errorReviewDisplayTitle(item: ErrorReviewItemView, allItems: readonly ErrorReviewItemView[]): string {
  const base = (it: ErrorReviewItemView) => (String(it.title ?? '').trim() || it.actionLabel || '失败').replace(/（第 \d+ 条）$/, '')
  const title = base(item)
  const peers = allItems.filter(it => base(it) === title)
  const spansTurns = peers.some(it => it.turnIndex !== item.turnIndex)
  const inTurn = peers.filter(it => it.turnIndex === item.turnIndex)
  const loc: string[] = []
  if (spansTurns) loc.push('第 ' + item.turnIndex + ' 轮')
  // Structured titles already include any safe, identifiable target. Never display raw command arguments.
  if (inTurn.length > 1) {
    const ordinal = item.ordinal ?? inTurn.findIndex(it => it.key === item.key) + 1
    loc.push('第 ' + ordinal + ' 条')
  }
  return loc.length ? title + '（' + loc.join(' · ') + '）' : title
}

/** Aggregate error-review counts across the current filter result nodes. */
export function aggregateErrorReview(nodes: readonly FishboneNode[]): ErrorReviewCountsView & { hits: number } {
  let actionCount = 0
  let errorCount = 0
  let recovered = 0
  let unresolved = 0
  let hits = 0
  let operationFailureCount=0,hasOperationCount=false
  for (const node of nodes) {
    const items = nodeErrorReviewItems(node)
    const counts = nodeErrorReviewCounts(node)
    const hasCounts = !!counts && (counts.errorCount > 0 || counts.actionCount > 0)
    if (items.length === 0 && !hasCounts) continue
    hits += 1
    if (hasCounts && counts) {
      actionCount += counts.actionCount
      errorCount += counts.errorCount
      recovered += counts.recovered
      unresolved += counts.unresolved
      const fallbackOps=items.filter(i=>i.operationFailure).reduce((n,it)=>n+Math.max(1,typeof it.failureCount==='number'&&Number.isFinite(it.failureCount)?it.failureCount:1),0)
      if(counts.operationFailureCount!==undefined||fallbackOps>0){hasOperationCount=true;operationFailureCount+=Math.min(counts.errorCount,counts.operationFailureCount??fallbackOps)}
      continue
    }
    actionCount += new Set(items.map((it) => errorReviewUnitId(it))).size
    for (const item of items) {
      const n = Math.max(1, typeof item.failureCount === 'number' && Number.isFinite(item.failureCount) ? item.failureCount : 1)
      errorCount += n
      if(item.operationFailure){hasOperationCount=true;operationFailureCount+=n}
      if (item.recovery === 'recovered') recovered += n
      else unresolved += n
    }
  }
  return { actionCount, errorCount, recovered, unresolved, hits,...(hasOperationCount?{operationFailureCount:Math.min(errorCount,operationFailureCount)}:{}) }
}

/** Error-review summary heading (same data/copy in the narrow tab and panorama). */
export function ErrorReviewHeading({ nodes, t, variant }: { nodes: readonly FishboneNode[]; t: T; variant: 'tab' | 'overlay' }) {
  const counts = React.useMemo(() => aggregateErrorReview(nodes), [nodes])
  if (counts.actionCount <= 0 && counts.errorCount <= 0) return null
  const unconfirmed = nodes.some(n => (n.unconfirmedEditCount ?? 0) > 0)
  const op=counts.operationFailureCount??0,en=settingsLang()==='en'
  const records = op>0?(en?counts.errorCount+' review records':counts.errorCount+' 条核查记录'):fillTemplate(t(unconfirmed ? (counts.errorCount===1?'nav.flaggedOne':'nav.reviewTargets') : (counts.errorCount===1?'nav.failureOne':'nav.targets')), {n: counts.errorCount})
  const review = fillTemplate(t('nav.review'), {n: counts.unresolved})
  const recovered = fillTemplate(t('nav.recovered'), {n: counts.recovered})
  const actions = fillTemplate(t(counts.actionCount===1?'nav.actionOne':'nav.actions'), {n: counts.actionCount})
  const breakdown=op>0?(en?('Of these: '+op+' confirmed operation failure'+(op===1?'':'s')+' (not protocol errors); '+(counts.errorCount-op)+' other review records'):('其中 '+op+' 条明确操作失败（非协议工具报错） · '+(counts.errorCount-op)+' 条其他核查记录')):''
  const label = [records,breakdown, review, recovered, actions].filter(Boolean).join(' · ')
  return <div
    className={`dsv-error-heading ${variant === 'overlay' ? 'dsv-overlay-error-heading' : ''}`}
    role="status" aria-live="polite"
    data-error-heading={variant}
    data-error-action-count={String(counts.actionCount)}
    data-error-count={String(counts.errorCount)}
    data-error-recovered={String(counts.recovered)}
    data-error-unresolved={String(counts.unresolved)}
    data-operation-failure-count={counts.operationFailureCount===undefined?undefined:String(op)}
    data-other-review-count={op>0?String(counts.errorCount-op):undefined}
    title={label + '。' + t('errorReview.explain')}>
    <div className="dsv-error-heading-text" data-dsv-ledger-summary="">
      <strong data-ledger-records="">{records}</strong>
      <span className="dsv-ledger-readout"><span data-ledger-review="">{review}</span><span className="dsv-ledger-slash" aria-hidden="true"> / </span><span data-ledger-recovered="">{recovered}</span></span>
      <span className="dsv-ledger-action-count" data-ledger-actions="">{actions}</span>
    </div>
    {breakdown?<div className="dsv-error-explain" data-operation-failure-breakdown="">{breakdown}</div>:null}
    <div className="dsv-ledger-cols" aria-hidden="true"><span>{t('nav.subject')}</span><span>{t('nav.outcome')}</span><span>{t('nav.record')}</span></div>
  </div>
}

/**
 * One failure item rendered as a review card. `row` is the narrow-tab card
 * (title/reason are in a real select button; evidence buttons are siblings,
 * never nested); `extra` is an expanded additional failure; `detail` is the
 * selected-detail row in both the narrow inspector and the panorama.
 */
export function ErrorReviewItemCard({ item, allItems, t, factsOnly, variant, selected, dimmed, onSelect, onEvidence, memberKey, onMember, inTree,resolveRecoveryOwner,resolveReceiptOwner }: ErrorMemberSelection & {
  item: ErrorReviewItemView
  allItems: readonly ErrorReviewItemView[]
  t: T
  factsOnly: boolean
  variant: 'row' | 'extra' | 'detail'
  /** Inside a roving tree row: mouse-operable but not a default Tab stop. */
  inTree?: boolean
  selected?: boolean
  dimmed?: boolean
  onSelect?: () => void
  onEvidence: (unitId: string, opts?: EvidenceOpenOptions) => void
}) {
  const unitId = errorReviewUnitId(item)
  const toolId = errorReviewToolId(item)
  const state = item.recovery === 'recovered' ? 'recovered' : 'unresolved'
  const titleText = errorReviewDisplayTitle(item, allItems)
  const reasonText = String(item.reason ?? '').trim()
  const metaText = errorReviewMetaText(item, t)
  const evidenceIds = errorReviewEvidenceIds(item)
  const recoveryToolId = errorReviewRecoveryToolId(item)
  const recoveryUnitId=recoveryToolId?(resolveRecoveryOwner?resolveRecoveryOwner(recoveryToolId):unitId):undefined
  const neutralReady=item.neutralRetry&&(!resolveReceiptOwner||resolveReceiptOwner(item.neutralRetry.toolCallId)===item.neutralRetry.unitId)?item.neutralRetry:undefined
  const aiHint = !factsOnly && typeof item.aiHint === 'string' && item.aiHint.trim() ? item.aiHint.trim() : ''
  const openEvidence = (role: 'error' | 'success' | 'receipt', callId: string | undefined, targetUnit=unitId) => (ev: React.MouseEvent) => {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation()
    onMember?.(item.key)
    onEvidence(targetUnit, {
      ...(callId ? { toolCallId: callId } : {}),
      evidenceRole: role,
      evidenceToolCallIds: role==='receipt'&&callId?[callId]:evidenceIds,
    })
  }
  const titleNode = <span className="dsv-error-title" data-error-title>{titleText}</span>
  const reasonNode = reasonText && reasonText !== titleText ? <span className="dsv-error-reason" data-error-reason>{reasonText}</span> : null
  const rootClass = [
    'dsv-error-review', `is-${state}`, `is-${variant}`,
    selected ? 'is-selected' : '', dimmed ? 'is-dim' : '',
  ].filter(Boolean).join(' ')
  return <div className={rootClass}
    data-error-key={item.key}
    data-error-state={state}
    data-error-unit={unitId}
    data-error-tool={toolId}
    data-error-kind={item.kind ?? ''}
    data-operation-failure={item.operationFailure}
    data-error-recovery={state}
    data-error-variant={variant} data-current-failure={memberKey === item.key ? 'true' : undefined}>
    {(variant === 'row' && onSelect) || (variant === 'detail' && onMember)
      ? <button type="button" tabIndex={inTree ? -1 : undefined} className="dsv-error-main" aria-label={titleText+(reasonText?'；'+reasonText:'')+'；'+metaText} onClick={() => { onMember?.(item.key); onSelect?.() }} aria-pressed={variant === 'row' ? !!selected : memberKey === item.key}>
        {titleNode}
        {reasonNode}
      </button>
      : <div className="dsv-error-main is-static">
        {titleNode}
        {reasonNode}
      </div>}
    {item.operationFailure?<span className="dsv-error-meta" data-operation-failure-label="">{item.operationFailure==='job-failed'?t('evidence.backgroundFailedReceipt'):settingsLang()==='en'?(item.operationFailure==='exit-nonzero'?'Nonzero command exit (operation failure)':'Failed test result (operation failure)'):(item.operationFailure==='exit-nonzero'?'命令非零退出（操作失败）':'测试报告有失败（操作失败）')}</span>:null}
    {aiHint ? <div className="dsv-error-ai-hint" data-error-ai-hint>
      <span className="dsv-error-ai-label">{t('errorReview.aiHint')}：</span>{aiHint}
    </div> : null}
    <div className="dsv-error-foot">
      <span className="dsv-error-meta" title={metaText}><span className="dsv-ledger-state-mark" aria-hidden="true"/>{metaText}</span>
      <span className="dsv-error-actions">
        <button type="button" tabIndex={inTree ? -1 : undefined} className="dsv-error-evidence" data-error-evidence="error"
          data-error-evidence-role="error" data-tool-call-id={toolId} data-error-unit={unitId} data-error-tool={toolId}
          data-error-key={item.key}
          aria-label={t('errorReview.lookEvidence')+'：'+titleText} title={t('errorReview.lookEvidence')}
          onClick={openEvidence('error', toolId || undefined)}>
          {t('errorReview.lookEvidence')}
        </button>
        {item.recovery === 'recovered'
          ? recoveryToolId&&recoveryUnitId?<button type="button" tabIndex={inTree ? -1 : undefined} className="dsv-error-evidence is-recovery" data-error-evidence="recovery"
            data-error-evidence-role="success" data-tool-call-id={recoveryToolId} data-error-unit={recoveryUnitId}
            data-error-key={item.key}
            aria-label={t('errorReview.recoveredEvidence')+'：'+titleText} title={t('errorReview.recoveredEvidence')}
            onClick={openEvidence('success', recoveryToolId,recoveryUnitId)}>
            {t('errorReview.recoveredEvidence')}
          </button>:<span className="dsv-muted" data-evidence-unavailable="recovery">{settingsLang()==='en'?'Recovery evidence is unavailable':'恢复依据未保留'}</span>
          : neutralReady ? <button type="button" tabIndex={inTree ? -1 : undefined} className="dsv-error-evidence"
            data-error-evidence="retry" data-error-evidence-role="receipt" data-tool-call-id={neutralReady.toolCallId}
            data-error-unit={neutralReady.unitId} aria-label={t('errorReview.retryReceipt')+'：'+titleText}
            onClick={openEvidence('receipt',neutralReady.toolCallId,neutralReady.unitId)}>{t('errorReview.retryReceipt')}</button> : null}
      </span>
    </div>
  </div>
}

/** Narrow-tab card group for one error-hit node: first item + "另有 N 项失败" + extras. */
export function ErrorReviewNodeCard({ node, items, allItems, t, factsOnly, selected, dimmed, expanded, onToggleExpanded, onSelect, onEvidence, memberKey, onMember, inTree,resolveRecoveryOwner,resolveReceiptOwner }: ErrorMemberSelection & {
  node: FishboneNode
  items: ErrorReviewItemView[]
  allItems: readonly ErrorReviewItemView[]
  t: T
  factsOnly: boolean
  inTree?: boolean
  selected: boolean
  dimmed: boolean
  expanded: boolean
  onToggleExpanded: () => void
  onSelect: () => void
  onEvidence: (unitId: string, opts?: EvidenceOpenOptions) => void
}) {
  const first = items[0]
  if (!first) return null
  const extraItems = items.slice(1)
  const counts = nodeErrorReviewCounts(node)
  const nOf = (it: ErrorReviewItemView): number => Math.max(1, typeof it.failureCount === 'number' && Number.isFinite(it.failureCount) ? it.failureCount : 1)
  const totalErrors = counts?.errorCount ?? items.reduce((n, it) => n + nOf(it), 0)
  const moreCount = Math.max(0, totalErrors - nOf(first))
  const more = extraItems.length > 0
    ? Math.max(moreCount, extraItems.reduce((n, it) => n + nOf(it), 0))
    : moreCount
  const sameCallTargets = first.kind === 'failed_edit' && !!first.toolCallId && items.every(i => i.toolCallId === first.toolCallId) && items.length === totalErrors
  const listLabel = fillTemplate(t(sameCallTargets ? 'errorReview.targetList' : 'errorReview.itemList'), { n: totalErrors })
  return <div className="dsv-error-node-card" data-error-node={node.id}>
    <ErrorReviewItemCard item={first} allItems={allItems} t={t} factsOnly={factsOnly} variant="row" memberKey={memberKey} onMember={onMember} inTree={inTree} resolveRecoveryOwner={resolveRecoveryOwner} resolveReceiptOwner={resolveReceiptOwner}
      selected={selected} dimmed={dimmed} onSelect={onSelect} onEvidence={onEvidence} />
    {more > 0
      ? (extraItems.length > 0
        ? <button type="button" tabIndex={inTree ? -1 : undefined} className="dsv-error-more" aria-expanded={expanded ? true : false}
          data-error-more-for={node.id}
          onClick={(ev) => { ev.stopPropagation(); onToggleExpanded() }}>
          {expanded ? t('errorReview.showLess') : listLabel}
        </button>
        : <span className="dsv-error-more">{listLabel}</span>)
      : null}
    {expanded && extraItems.length > 0
      ? <div className="dsv-error-extras" data-error-extras-for={node.id}>
        {extraItems.map((it) => <ErrorReviewItemCard key={it.key} item={it} allItems={allItems} t={t} factsOnly={factsOnly} inTree={inTree}
          variant="extra" memberKey={memberKey} onMember={onMember} resolveRecoveryOwner={resolveRecoveryOwner} resolveReceiptOwner={resolveReceiptOwner} selected={selected} dimmed={dimmed} onEvidence={onEvidence} />)}
      </div>
      : null}
  </div>
}

/** All failures of the selected node (including group members), each with evidence. */
export function ErrorReviewDetailList({ items, allItems, t, factsOnly, onEvidence, memberKey, onMember,resolveRecoveryOwner,resolveReceiptOwner }: ErrorMemberSelection & {
  items: ErrorReviewItemView[]
  allItems: readonly ErrorReviewItemView[]
  t: T
  factsOnly: boolean
  onEvidence: (unitId: string, opts?: EvidenceOpenOptions) => void
}) {
  if (items.length === 0) return null
  return <div className="dsv-error-detail-list" data-error-detail-count={items.length}>
    {items.map((it) => <ErrorReviewItemCard key={it.key} item={it} allItems={allItems} t={t} factsOnly={factsOnly}
      variant="detail" memberKey={memberKey} onMember={onMember} resolveRecoveryOwner={resolveRecoveryOwner} resolveReceiptOwner={resolveReceiptOwner} onEvidence={onEvidence} />)}
  </div>
}

/**
 * Rail glyph per node/role. Distinguishes spine vs branch semantics:
 * start ○ / spine ● / waypoint ◆ / topic reset ◎ / goal ◉,
 * support ├ / ruled_out ✓ / detour × / tangent ┊.
 */
function railGlyph(node: FishboneNode): string {
  if (node.role === 'waypoint') return '◆'
  if (node.role === 'topic_reset') return '◎'
  if (node.role === 'goal') return '◉'
  if (node.role === 'start') return '○'
  if (node.isBranch) return branchGlyph(node.role)
  return fishbonePathKind(node)==='chronology'?'○':'●'
}

function nodeMeta(node: FishboneNode, t: T, visibleText = ''): string {
  if (node.kind === 'start') return ''
  const bits: string[] = []
  const receiptKey=fishboneNodeReceiptStatusKey(node)
  if(receiptKey){const receipt=t(receiptKey);if(!visibleText.includes(receipt))bits.push(receipt)}
  for (const badge of node.badges) {
    if (node.repeatedMax && badge.startsWith('同一文件最多修改') &&
        new RegExp('修改了?\\s*' + node.repeatedMax + '\\s*次').test(visibleText)) continue
    bits.push(badge)
  }
  if (node.isGroup && node.groupCount) bits.push(`含 ${node.groupCount} 小步`)
  // Per-card coverage watermarks are diagnostics only: the raw `coveredSeq`
  // stays on the node, while the tab shows at most one human `部分步骤尚未解读`.
  return [...new Set(bits)].join(' · ')
}

function displayRole(t: T, node: Pick<FishboneNode, 'role' | 'kind'>, factsOnly: boolean): string {
  if (factsOnly && node.kind === 'unit') return roleLabel(t, 'unclassified')
  if (node.role === 'waypoint') return t('waypoint.role')
  return roleLabel(t, node.role)
}

function roleForClass(node: Pick<FishboneNode, 'role' | 'kind'>, factsOnly: boolean): string {
  return factsOnly && node.kind === 'unit' ? 'unclassified' : node.role
}

function foldButtonText(node: FishboneNode, byId: ReadonlyMap<string, FishboneNode>, baseVisibleIds: ReadonlySet<string>, level: SnapshotResponse['preferences']['fishboneSummaryLevel'], factsOnly: boolean, t: T): { label: string; aria: string } | null {
  const counts = foldedBranchCounts(node, byId, baseVisibleIds, level, factsOnly)
  if (counts.total <= 0) return null
  if (counts.ruledOut === counts.total) {
    return { label: fillTemplate(t('fold.count'), { n: counts.total }), aria: fillTemplate(t('fold.aria'), { n: counts.total }) }
  }
  return { label: fillTemplate(t('fold.countAll'), { n: counts.total }), aria: fillTemplate(t('fold.ariaAll'), { n: counts.total }) }
}

function FishNodeButton({ node, terminalReply, stepText, stepNote, timeline, stepMode, reading, selected, dimmed, foldInfo, expanded, level, factsOnly, t, onClick, onToggleFold,acceptedVisible }: {
  terminalReply?:string
  stepNote?:string
  timeline?:ReturnType<typeof storyTimeline>
  stepText?:string
  stepMode?:boolean
  reading?:MapReading
  node: FishboneNode
  selected: boolean
  dimmed: boolean
  foldInfo: { label: string; aria: string } | null
  expanded: boolean
  level: SnapshotResponse['preferences']['fishboneSummaryLevel']
  factsOnly: boolean
  t: T
  onClick: () => void
  acceptedVisible?:boolean
  onToggleFold: () => void
}) {
  const pres = fishboneNodePresentation(node, level, factsOnly)
  const lang=settingsLang()==='en'?'en':'zh',shortAction=phaseHeadline(reading,lang),answer=phaseOutcome(reading,lang)
  const readingTitle=acceptedVisible&&!factsOnly&&reading&&(reading.primary.category==='read'||reading.primary.category==='search')
    ?coveredReadingTitle([reading],lang,level):undefined
  const step=stepMode&&node.kind==='unit'
  const interpretation=!!(timeline?.length||stepNote||node.isAi)
  const lines=storyLineBudget(level,interpretation)

  const stepHeading=step?(stepNote||stepText||activityHeading(node.tools??[],lang==='en')||(lang==='en'?'Operations':'操作记录')):undefined
  const metadata = nodeMeta(node, t, pres.subtitle)
  const reads=node.tools??[]
  const groupedReads=settingsLang()==='zh'&&node.kind==='unit'&&!fishboneNodeUsesAiPresentation(node,factsOnly)&&reads.length>1&&
    reads.every(r=>r.category==='read'&&r.targetKey&&safePublicTarget(r.targetKey)&&!r.isError)
  const retryPending=!reading?.testPair&&node.errorReview?.some(e=>e.neutralRetry&&e.recovery!=='recovered')&&node.kind==='unit'&&reads.length===2&&reads.every(r=>r.category==='test')
  const title = retryPending?(settingsLang()==='en'?'Test failed, retry unconfirmed':'测试出错，重试结果待确认'):groupedReads?'查阅'+readingTopic(reads.map(r=>r.targetKey!.split(/[\\/]/u).at(-1)??'文件')):mapStructuralTitle(node,pres.title,t)
  // `unclassified` is the absence of an AI classification, not a finding:
  // never badge every default step with it. Evidence-backed roles still show.
  const showRole = node.kind === 'unit' && node.isAi && !node.isBranch && !factsOnly && node.role !== 'unclassified'
  // Branch role flags are AI classifications; never show them in facts-only mode.
  const flag = node.isBranch && !factsOnly ? roleLabel(t,node.role) : ''
  // On the canvas only compact, high-signal lines are rendered. Full outline
  // points and the complete tool list live in the selected detail / evidence
  // drawer, so low level doesn't turn every card into a wall of parameters.
  const detailItems = level === 'low'
    ? fishboneVisibleDetailCount(node,factsOnly)
    : 0
  return <div className={`dsv-fish-node-wrap ${node.isBranch ? 'is-branch' : 'is-trunk'}`}>
    <button type="button" tabIndex={-1} className={[
      'dsv-fish-node', step&&!interpretation&&!node.waitingUser&&!node.hasHistoricalError?'is-record-only':'',node.isBranch ? 'is-branch' : 'is-trunk', roleClass(node.role),
      dimmed ? 'is-dim' : '', selected ? 'is-selected' : '',
    ].join(' ')} aria-pressed={selected} onClick={onClick} data-node-id={node.id} data-kind={node.kind} data-review-pending={node.unresolvedAtEnd} data-role={node.role} data-path-kind={fishbonePathKind(node)} data-branch={node.isBranch ? 'true' : 'false'}
      style={dimmed ? { opacity: 0.32 } : undefined}>
      {step&&timeline?.length?<span className="dsv-step-events" data-story-step-proposal="" role="list">
        {timeline.map(({seq,title,action,state,failed,branch},i)=><span role="listitem" key={seq+':'+i} data-event-seq={seq} data-step-branch={branch}>
          <small>#{seq}</small>
          <span>{branch?<small>↳ {roleLabel(t,branch)}</small>:null}<span dir="auto" data-step-context="">{title}</span>
           {action&&(level==='low'||level==='medium')&&action!==title?<small dir="auto">{action}</small>:null}
           {state&&(failed||level==='low')?<small data-failed={failed}>{state}</small>:null}
          </span>
        </span>)}
      </span>:<span className="dsv-fish-node-row">
        <span className="dsv-fish-node-title" title={stepHeading} data-story-step-kind={step?(interpretation?'reading':'record'):undefined}
          style={step?{display:'-webkit-box',WebkitBoxOrient:'vertical',WebkitLineClamp:lines,overflow:'hidden',flexBasis:'100%',minWidth:0,lineHeight:'19px',fontWeight:interpretation?600:450,color:interpretation?'var(--dsv-fg)':'var(--dsv-fg2)'}:undefined}>{stepHeading??(retryPending?title:readingTitle||shortAction||title)}</span>
        {flag ? <span className={`dsv-fish-flag is-${node.role}`} data-role-flag={node.role}>{flag}</span> : null}
        {showRole ? <span className={`dsv-role ${roleClass(node.role)}`}>{roleLabel(t, node.role)}</span> : null}
      </span>}
      {step&&!timeline?.length&&stepNote&&stepNote!==stepHeading?<span className="dsv-fish-node-meta dsv-fish-node-sub" data-story-step-update="" dir="auto">{lang==='en'?'Progress at this step: ':'当时的进展：'}{stepNote}</span>:null}
      {step?<span className="dsv-fish-node-meta">{[node.waitingUser?(lang==='en'?'Needs your decision':'需要你确认'):'',reading?.receipts?.some(r=>r.outcome.code==='branch-awaiting-reply')?(lang==='en'?'Awaiting subtask':'分工尚未返回'):'',lang==='en'?(reads.length===1?'1 operation':reads.length+' operations'):(reads.length+' 次操作'),reviewStatusLabel(node.errorReview,lang==='en')].filter(Boolean).join(' · ')}</span>:<>
      {terminalReply?<span className="dsv-fish-node-meta dsv-fish-node-sub"  data-map-final="">
        {terminalReply}
        {pres.subtitle?<><br/>{pres.subtitle}</>:null}
      </span>:!retryPending&&((answer&&answer!==shortAction)||(!answer&&!shortAction&&pres.subtitle))?<span className="dsv-fish-node-meta dsv-fish-node-sub" data-map-action-outcome={answer?'true':undefined}>{answer||pres.subtitle}</span>:null}
      {acceptedVisible&&reading&&!factsOnly?<AcceptedMapText readings={[reading]} lang={lang} level={level}/>:null}
      {pres.meta?.length ? <span className="dsv-fish-node-meta dsv-fish-node-time">{pres.meta.join(' · ')}</span> : null}
      {!shortAction&&pres.facts?.length ? <span className="dsv-fish-facts">{pres.facts.map((f, i) => <span key={i} className="dsv-fish-fact">{f}</span>)}</span> : null}
      {!shortAction&&pres.subSteps?.length ? <span className="dsv-fish-substeps">{pres.subSteps.map((s, i) => <span key={i} className="dsv-fish-substep">{s}</span>)}</span> : null}
      {!factsOnly && pres.reason ? <span className="dsv-fish-reason">{settingsLang()==='en'?'AI interpretation · ':'AI 解读 · '}{pres.reason}</span> : null}
      {detailItems > 0 ? <span className="dsv-fish-more">{fillTemplate(t('node.moreDetail'), { n: detailItems })}</span> : null}
      {metadata && !retryPending ? <span className="dsv-fish-node-meta">{metadata}</span> : null}</>}
    </button>
    {expanded ? <button type="button" tabIndex={-1} className="dsv-fish-foldbtn is-expanded"
      aria-expanded={true} aria-label={t('fold.collapse')} title={t('fold.collapse')}
      onClick={(e) => { e.stopPropagation(); onToggleFold() }}>
      {t('fold.collapse')}
    </button> : foldInfo ? <button type="button" tabIndex={-1} className="dsv-fish-foldbtn"
      aria-expanded={false} aria-label={foldInfo.aria}
      title={`${foldInfo.aria} · ${t('filter.ruled_out')}`}
      onClick={(e) => { e.stopPropagation(); onToggleFold() }}>
      {foldInfo.label}
    </button> : null}
  </div>
}

function DetailTools({ detail, t }: { detail: FishboneDetailModel; t: T }) {
  if (detail.tools.length === 0) return null
  return <div className="dsv-fish-tools dsv-fish-detail-tools" aria-label={t('evidence.toolsTitle')}>
    {detail.tools.map((tool, i) => <div key={i} className={`dsv-fish-tool ${tool.isError ? 'is-error' : ''}`}>
      <span className="dsv-fish-tool-label">{tool.label}</span>
      {tool.detail ? <span className="dsv-fish-tool-detail">参数：{tool.detail}</span> : null}
      {tool.result ? <span className="dsv-fish-tool-result">结果：{tool.result}</span> : null}
    </div>)}
  </div>
}

export function FishboneTab({
  snapshot, t, commandGrant, turnScope, onTurnScopeChange, pathLevel, onPathLevelChange, onEvidence, onOpenOverlay, filter: filterProp, onFilterChange,
  selectedId: selectedIdProp, onSelect, onRevealSelected, scrollToSelectedNonce,
}: FishboneTabProps) {
  const { journey, preferences: prefs } = snapshot
  const authorityHeld=useMapModelHold(snapshot),modelHeld=authorityHeld&&mapHasModelShape(snapshot),readMeaning=useMapReader(snapshot,authorityHeld),decisionLines=useDecisionLines(snapshot)
  const [originalView,setOriginalView]=React.useState(false)
  React.useEffect(()=>setOriginalView(false),[journey.sessionId])
  const errorMember = useErrorMember(journey.sessionId,journey)
  const [rawScope,setScope] = useLocalRange(journey.sessionId, turnScope, onTurnScopeChange)
  const [filterState, setFilterState] = React.useState<FishboneFilter>('all')
  const [selectedState, setSelectedState] = React.useState<string | null>(null)
  const [expandedIds, setExpandedIds] = React.useState<Set<string>>(() => new Set())
  const [expandedErrorIds, setExpandedErrorIds] = React.useState<Set<string>>(() => new Set())
  const filter = filterProp !== undefined ? filterProp : filterState
  const selectedId = selectedIdProp !== undefined ? selectedIdProp : selectedState
  const level = prefs.fishboneSummaryLevel
  const [viewLevel,setViewLevel]=usePathLevel(journey.sessionId,level,pathLevel,onPathLevelChange)
  const localOnly = prefs.aiParticipation==='local-only'
  const factsOnly = prefs.factsOnly||localOnly||modelHeld
  const coverage = React.useMemo(() => coverageSummary(journey, { factsOnly }), [journey, factsOnly])
  const rootRef = React.useRef<HTMLDivElement | null>(null)
  const pendingScrollRef = React.useRef<string | null>(null)
  const treeRef = React.useRef<HTMLDivElement | null>(null)
  const treeRowEl = (id: string) => Array.from(treeRef.current?.querySelectorAll<HTMLElement>('[data-tree-row]') ?? []).find((e) => e.dataset.treeRow === id) ?? null
  const [focusedRowId, setFocusedRowId] = React.useState<string | null>(null)
  const lastTreeFocusRef = React.useRef<string | null>(null)
  React.useLayoutEffect(()=>{
    const win=rootRef.current?.ownerDocument.defaultView
    const leave=()=>{lastTreeFocusRef.current=null}
    win?.addEventListener('blur',leave)
    return ()=>win?.removeEventListener('blur',leave)
  },[])
  const prevRowsRef = React.useRef<{ ids: string[]; parent: Map<string, string> }>({ ids: [], parent: new Map() })

  const setFilter = (next: FishboneFilter) => {
    if (onFilterChange) onFilterChange(next)
    if (filterProp === undefined) setFilterState(next)
  }
  const setSelectedId = (next: string | null) => {
    if (onSelect) onSelect(next)
    if (selectedIdProp === undefined) setSelectedState(next)
  }

  // Strict facts-only build: drops AI roles, branch attachments, AI grouping
  // and topic resets so the canvas never displays stale AI structure.
  const stageLinks=React.useMemo(()=>acceptedStageLinks(snapshot,!factsOnly&&typeof document!=='undefined'&&document.visibilityState!=='hidden'),[snapshot,factsOnly])
  // A type filter changes visible evidence, not the product's reading engine.
  const stories=useStoryMap(snapshot,rawScope,true,settingsLang()==='en'?'en':'zh')
  const storyGroups=React.useMemo(()=>originalView||filter!=='all'?stepRecordGroups(stories):storyMapGroups(stories),[originalView,filter,stories])
  const nodes = React.useMemo(() => stories?buildFishbone(journey,{factsOnly,storyGroups,storyPaths:storyPaths(stories),selectedIncident:selectedId}):
    (filter==='all'&&!originalView?buildFishbone(journey, { factsOnly,compactIncidents:true,selectedIncident:selectedId,stageLinks }):buildFishbone(journey, { factsOnly })), [journey, factsOnly,filter,originalView,selectedId,stageLinks,stories,storyGroups])
  const byId = React.useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const filterResult = React.useMemo(
    () => scopedFishbone(nodes, journey.turns, rawScope, filter, viewLevel, factsOnly),
    [nodes, journey.turns, rawScope, filter, viewLevel, factsOnly],
  )
  usePruneRange(rawScope,filterResult,setScope)
  const scopeIds=new Map(filterResult.shown.map(t=>[t.turnIndex,t.turnId]))
  const scoped = filterResult.range.mode==='selected'
  const unitAllowed=(id:string)=>{const n=byId.get(id);return !!n&&(!scoped||scopeIds.has(n.turnIndex))}
  const eligibleById=React.useMemo(()=>filterResult.range.mode==='all'?byId:new Map([...byId].filter(([,n])=>filterResult.shown.some(t=>t.turnIndex===n.turnIndex))),[byId,filterResult])
  const baseVisibleIds = React.useMemo(() => new Set(filterResult.nodes.map((n) => n.id)), [filterResult])
  // Local "+N" expansion applies only to the unfiltered view; global filters
  // have their own precise result sets (hits + necessary ancestors).
  const extraVisibleIds = React.useMemo(
    () => (filter === 'all' ? hiddenBranchesForParents(baseVisibleIds, eligibleById, expandedIds, viewLevel, factsOnly) : new Set<string>()),
    [filter, baseVisibleIds, eligibleById, expandedIds, viewLevel, factsOnly],
  )
  const visibleNodes = React.useMemo(
    () => (extraVisibleIds.size === 0 ? filterResult.nodes : nodes.filter((n) => baseVisibleIds.has(n.id) || extraVisibleIds.has(n.id))),
    [filterResult, extraVisibleIds, nodes, baseVisibleIds],
  )
  const result=React.useMemo(()=>withExpandedMatches(filterResult,extraVisibleIds,visibleNodes),[filterResult,extraVisibleIds,visibleNodes])
  const hitSet=new Set(result.hitIds)
  const phases=React.useMemo(()=>{const take=new Set(result.hitIds);return mapPhases(visibleNodes.filter(n=>n.kind!=='unit'||take.has(n.id)),readMeaning)},[visibleNodes,result.hitIds,readMeaning])
  const stageNodes=React.useMemo(()=>{const set=new Set(result.hitIds);return visibleNodes.filter(n=>n.kind==='unit'&&set.has(n.id))},[visibleNodes,result.hitIds])
  const pathUnits=React.useMemo(()=>new Set(stageNodes.flatMap(n=>n.unitIds)),[stageNodes])
  const storyHits=React.useMemo(()=>storyVisibleUnits(stageNodes),[stageNodes])
  const attempts=React.useMemo(()=>pairedTestLabels(journey,stageNodes),[journey,stageNodes])
  // Preserve the exact set of hits; opaque historic records stay in the original path.
  // Meaningful turns with a block, disjoint outcomes or multiple delegated calls are
  // no less eligible than two consecutive reads. Other filters keep their raw topology.
  const phaseAvailable=stories?filter==='all'&&stories.size>0&&result.hitIds.length>0:filter==='all'&&phases.some(p=>p.members.length>1||p.members.some(m=>m.critical||m.primary.memberCount>1||m.node.isBranch||!!m.testPair||attempts.has(m.node.id)))&&phases.reduce((s,p)=>s+p.members.length,0)===result.hitIds.length
  const phaseView=phaseAvailable&&!originalView
  const turnOnly=!!stories&&filter==='all'&&!result.hitCount&&result.shown.some(t=>!!stories.get(t.turnIndex)?.reading.turnHistory.length)
  // Simple turns and the step view bypass MapStageTrail. Reuse the goal's
  // subtitle and the full-path grant; never attach a reply to a filtered hit.
  const lastRound=journey.turns.at(-1)
  const terminalReply=!phaseView&&filter==='all'&&viewLevel!=='extreme'&&lastRound&&
    result.shown.some(t=>t.turnId===lastRound.turnId&&t.turnIndex===lastRound.turnIndex)
    ?(stories?(()=>{const v=stories.get(lastRound.turnIndex);return v?storyReadingText(storyRound(v,lastRound,storyUnitsAt(storyHits,lastRound.turnIndex)).outcome[0],settingsLang()==='en'?'en':'zh'):undefined})():authorizedMapCompletionHeadline(snapshot,lastRound.turnIndex,pathUnits)):undefined
  const phaseTurnMarkers=React.useMemo(()=>phaseAvailable?mapPhaseTurnMarkers(journey,result.shown,visibleNodes):undefined,[phaseAvailable,journey,result.shown,visibleNodes])
  const visibleIds = React.useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes])
  const excluded=!!selectedId&&(!unitAllowed(selectedId)||(filter!=='all'&&!visibleIds.has(selectedId)))
  const selected = selectedId && !excluded ? byId.get(selectedId) : undefined
  const selectedHidden = !!selected && !visibleIds.has(selectedId!)
  const privateCommand=hasShellRecord(snapshot,selected)
  const selectedMeaning=selected?readMeaning(selected):undefined
  const storyTitle=selected&&stories?storyNodeText(stories.get(selected.turnIndex),selected,storyUnitsAt(storyHits,selected.turnIndex),settingsLang()==='en'?'en':'zh'):undefined
  const errorMode = filter === 'error'
  // Errors in the current filter result (+ a retained hidden selection) drive
  // heading counts and title disambiguation; never the card count.
  const errorScopeNodes = React.useMemo(() => {
    const list = filterResult.nodes
    if (selected && !list.some((n) => n.id === selected.id)) return [...list, selected]
    return list
  }, [filterResult.nodes, selected])
  const allErrorItems = React.useMemo(
    () => errorScopeNodes.flatMap((n) => nodeErrorReviewItems(n)),
    [errorScopeNodes],
  )
  const selectedErrorItems = React.useMemo(
    () => (errorMode && selected ? nodeErrorReviewItems(selected) : []),
    [errorMode, selected],
  )
  const errorDetail = errorMode && selectedErrorItems.length > 0
  const rawHighlight = React.useMemo(
    () => (selectedId ? causalHighlight(nodes, selectedId, visibleNodes) : null),
    [nodes, selectedId, visibleNodes],
  )
  // Defensive all-dark guard: only apply dimming when the selected node is
  // visible and the highlight set is non-empty and actually contains it.
  const highlight = selected && !selectedHidden && rawHighlight && rawHighlight.nodes.size > 0 && rawHighlight.nodes.has(selectedId!)
    ? rawHighlight.nodes
    : null
  const detail = React.useMemo(
    () => (selected ? buildFishboneDetail(selected, level, factsOnly) : undefined),
    [selected, level, factsOnly],
  )
  const emptyState = React.useMemo(
    () => fishboneEmptyState({
      filter, hitCount: filterResult.hitCount, hasAi: filterResult.hasAi,
      factsOnly, visibleCount: visibleNodes.length,
    }),
    [filter, filterResult, factsOnly, visibleNodes],
  )
  const changeFilter = (next: FishboneFilter) => {
    // Facts-only disables the AI-role filters; ignore stale clicks.
    if (factsOnly && isAiRoleFilter(next)) return
    // A global filter replaces local "+N" expansion; the selection is kept.
    setExpandedIds(new Set())
    setExpandedErrorIds(new Set())
    setFilter(next)
  }

  // Drop selection only when the node no longer exists in the data at all.
  // Hidden-by-filter/level selection is intentionally kept (see hidden hint).
  React.useEffect(() => {
    if (selectedId && (!byId.has(selectedId)||excluded)) setSelectedId(null)
  }, [byId, selectedId, excluded])

  // Facts-only never infers AI roles: auto-fall back to `all` (controlled:
  // notify the parent with onFilterChange('all'); standalone: local state).
  React.useEffect(() => {
    if (prefs.factsOnly && isAiRoleFilter(filter)) {
      setExpandedIds(new Set())
      if (onFilterChange) onFilterChange('all')
      if (filterProp === undefined) setFilterState('all')
    }
  }, [prefs.factsOnly, filter, filterProp, onFilterChange])

  // Escape layer: if a node is selected, Escape clears the selection once.
  // With nothing selected this layer does not close the tab/page (no-op).
  const selectedIdRef = React.useRef(selectedId)
  selectedIdRef.current = selectedId
  const setSelectedIdRef = React.useRef(setSelectedId)
  setSelectedIdRef.current = setSelectedId
  React.useEffect(() => pushEscapeLayer(() => {
    if (selectedIdRef.current) {
      pendingScrollRef.current = null
      setSelectedIdRef.current(null)
    }
  }, 'fishbone-tab'), [])

  const scrollNodeIntoView = (id: string) => {
    const root = rootRef.current
    if (!root) return
    const els = root.querySelectorAll<HTMLElement>('[data-node-id]')
    for (const el of Array.from(els)) {
      if (el.dataset.nodeId === id) {
        el.scrollIntoView({ block: 'center', inline: 'nearest' })
        return
      }
    }
  }

  // Returning from the panorama: parent bumps the nonce; scroll the retained
  // selection into view once. Further manual scrolling is never overridden.
  // Only a *change* of the return nonce scrolls to the retained selection.
  // Initial mount/tab remount must keep the reader's restored scroll position
  // (ProcessSidebar owns panel scroll restoration), not re-center the node.
  const lastNonceRef = React.useRef<number | undefined>(scrollToSelectedNonce)
  React.useEffect(() => {
    if (scrollToSelectedNonce === undefined) return
    if (lastNonceRef.current === scrollToSelectedNonce) return
    if (!selectedId || !visibleIds.has(selectedId)) return
    lastNonceRef.current = scrollToSelectedNonce
    scrollNodeIntoView(selectedId)
  }, [scrollToSelectedNonce, selectedId, visibleIds])

  // After an explicit "显示所选", scroll to it once it actually becomes visible.
  React.useEffect(() => {
    const pending = pendingScrollRef.current
    if (!pending) return
    if (selectedId === pending && visibleIds.has(pending)) {
      pendingScrollRef.current = null
      scrollNodeIntoView(pending)
    }
  }, [selectedId, visibleIds])

  // ---- WAI-ARIA treeview model (roving tabindex, visible rows only) --------
  // DOM order is: each trunk row followed by its visible branch rows, then
  // orphan branch rows. Hidden-by-filter / folded rows are not in this list.
  const branchesByParent = new Map<string, FishboneNode[]>()
  const orphans: FishboneNode[] = []
  const trunk = visibleNodes.filter((n) => !n.isBranch)
  for (const n of visibleNodes) if (n.isBranch) {
    const parent = n.attachTo && visibleIds.has(n.attachTo) ? n.attachTo : undefined
    if (parent) { const arr = branchesByParent.get(parent) ?? []; arr.push(n); branchesByParent.set(parent, arr) }
    else orphans.push(n)
  }
  // Only scoped action hits contribute. Context, goal and turn markers are landmarks.
  const routes=new Map<number,Map<string,number>>()
  const verifiedRequest=useDecisionGoal(snapshot,settingsLang()==='en'?'en':'zh')
  const request=verifiedRequest&&result.shown.some(t=>t.turnId===verifiedRequest.turnId&&t.turnIndex===verifiedRequest.turn)?verifiedRequest:undefined
  const en=settingsLang()==='en'
  for(const n of nodes){
    if(n.kind!=='unit'||!hitSet.has(n.id))continue
    const counts=routes.get(n.turnIndex)??new Map<string,number>()
    const role=factsOnly||!n.isAi?'unclassified':n.role
    const categories=new Set((n.tools??[]).map(tool=>tool.category))
    const tool=categories.size===1?n.tools?.[0]?.category:undefined
    const action=tool==='read'?(en?'Read':'读取'):tool==='edit'?(en?'Edit':'编辑'):tool==='search'?(en?'Search':'搜索'):
      tool==='test'?(en?'Test':'测试'):tool==='command'?(en?'Command':'命令'):tool==='subagent'?(en?'Agent':'协作'):
      categories.size>1?(en?'Mixed':'多种操作'):(en?'Step':'步骤')
    const label=role==='spine'?(en?'Main':'主线'):role==='detour'?(en?'Detour':'其他尝试'):role==='ruled_out'?(en?'Excluded':'已排除'):
      role==='support'?(en?'Support':'辅助步骤'):role==='tangent'?(en?'Side path':'分支'):action
    counts.set(label,(counts.get(label)??0)+1)
    routes.set(n.turnIndex,counts)
  }
  // Index denotes a unit's original chronological action number within its turn.
  // Filtering does not renumber history; a grouped card starts at its first member.
  const memberOrdinals=new Map<string,number>()
  for(const turn of journey.turns)turn.units.forEach((unit,i)=>memberOrdinals.set(unit.unitId,i+1))
  const ordinals=new Map<string,number>()
  for(const n of nodes){const i=memberOrdinals.get(n.unitIds[0]);if(n.kind==='unit'&&i!==undefined)ordinals.set(n.id,i)}
  const pathSummary=fishboneSummary(visibleNodes.filter(n=>hitSet.has(n.id)))
  const firstNodeByTurn=new Map<number,string>();for(const n of trunk){if(n.turnIndex>0&&!firstNodeByTurn.has(n.turnIndex))firstNodeByTurn.set(n.turnIndex,n.id)}
  interface TreeRow { id: string; level: 1 | 2; parentId: string | null; childIds: string[]; posinset: number; setsize: number; foldable: boolean; expanded: boolean }
  const treeRows: TreeRow[] = []
  const foldInfoByTrunk = new Map<string, { label: string; aria: string } | null>()
  for (let i = 0; i < trunk.length; i += 1) {
    const node = trunk[i]
    const foldInfo = filter === 'all' ? foldButtonText(node, eligibleById, baseVisibleIds, viewLevel, factsOnly, t) : null
    foldInfoByTrunk.set(node.id, foldInfo)
    const children = branchesByParent.get(node.id) ?? []
    treeRows.push({
      id: node.id, level: 1, parentId: null, childIds: children.map((c) => c.id), posinset: i + 1, setsize: trunk.length,
      foldable: foldInfo !== null, expanded: filter === 'all' && expandedIds.has(node.id) && foldInfo !== null,
    })
    children.forEach((child, ci) => treeRows.push({ id: child.id, level: 2, parentId: node.id, childIds: [], posinset: ci + 1, setsize: children.length, foldable: false, expanded: false }))
  }
  orphans.forEach((node, oi) => treeRows.push({ id: node.id, level: 2, parentId: null, childIds: [], posinset: oi + 1, setsize: orphans.length, foldable: false, expanded: false }))
  const treeRowIds = treeRows.map((r) => r.id)
  const treeRowKey = treeRowIds.join('\u0001')
  const treeRowById = new Map(treeRows.map((r) => [r.id, r]))
  const rovingRowId = focusedRowId && treeRowById.has(focusedRowId) ? focusedRowId : (treeRowIds[0] ?? null)
  // If the focused row disappears (fold / filter / level / data change), move
  // the roving stop (and DOM focus, when the tree held it) to the parent, the
  // next/previous surviving row, or the tab container — never `body`.
  React.useLayoutEffect(() => {
    const prev = prevRowsRef.current
    prevRowsRef.current = { ids: treeRowIds, parent: new Map(treeRows.filter((r) => r.parentId).map((r) => [r.id, r.parentId!])) }
    if (focusedRowId && treeRowById.has(focusedRowId)) return
    let fallback: string | null = null
    if (focusedRowId) {
      const p = prev.parent.get(focusedRowId)
      if (p && treeRowById.has(p)) fallback = p
      if (!fallback) {
        const oi = prev.ids.indexOf(focusedRowId)
        if (oi >= 0) {
          for (let i = oi + 1; i < prev.ids.length && !fallback; i += 1) if (treeRowById.has(prev.ids[i])) fallback = prev.ids[i]
          for (let i = oi - 1; i >= 0 && !fallback; i -= 1) if (treeRowById.has(prev.ids[i])) fallback = prev.ids[i]
        }
      }
    }
    if (!fallback) fallback = treeRowIds[0] ?? null
    const heldFocus = focusedRowId !== null && lastTreeFocusRef.current === focusedRowId
    if (heldFocus) lastTreeFocusRef.current = null
    setFocusedRowId(fallback)
    if (heldFocus) {
      const row=fallback?treeRowEl(fallback):null
      restoreReadingFocus(row??rootRef.current)
    }
  }, [treeRowKey, focusedRowId])

  if (journey.turns.length === 0) return <div className="dsv-empty"><div className="dsv-empty-title">{t('empty.title')}</div><div>{t('empty.body')}</div></div>
  const hasVisibleUnit = visibleNodes.some((n) => n.kind === 'unit')
  const dimmed = (n: FishboneNode) => !!highlight && !highlight.has(n.id)
  // `未分类` is not a finding: hide the role chip on unclassified units and in
  // facts-only mode (there is no classification to report). Real roles remain.
  const selectedRoleText = selected && !(selected.kind === 'unit' && (factsOnly || selected.role === 'unclassified'))
    ? displayRole(t, selected, factsOnly) : ''
  const toggle = (id: string) => {
    pendingScrollRef.current = null
    setSelectedId(selectedId === id ? null : id)
  }
  // Clicking "+N" locally expands only this node's folded direct branches;
  // it is distinct from the global filter chips and keeps the selection.
  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const toggleErrorExpanded = (id: string) => {
    setExpandedErrorIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const revealSelected = () => {
    if (!selected) return
    pendingScrollRef.current = selected.id
    if (onRevealSelected) {
      // Local expansion is a no-op when the parent raises the density to
      // medium/low, and a safety net if it only clears the filter.
      if (selected.isBranch && selected.attachTo) setExpandedIds((prev) => new Set(prev).add(selected.attachTo!))
      onRevealSelected(selected.id)
      return
    }
    // Standalone fallback: clear the filter and locally expand the selected
    // branch's parent if the current density folds it.
    if (filter !== 'all') changeFilter('all')
    if (selected.isBranch && selected.attachTo) setExpandedIds((prev) => new Set(prev).add(selected.attachTo!))
  }

  // ---- WAI-ARIA treeview keyboard interaction ------------------------------
  const moveTreeFocus = (id: string | undefined | null) => {
    if (!id) return
    const el = treeRowEl(id); if (!el) return
    lastTreeFocusRef.current = id
    setFocusedRowId(id)
    el.focus()
  }
  const onRowKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, id: string) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
    // Never intercept keys while a modal overlay or the evidence drawer is open.
    if (typeof document !== 'undefined' && document.querySelector('.dsv-overlay-root, .dsv-evidence-root')) return
    const target = e.target as HTMLElement
    // Inner native controls (evidence/recovery/replay/buttons) own their keys:
    // arrows and Enter/Space must not be hijacked while a child button has focus.
    if (target !== e.currentTarget && target.closest('button,[role="button"],a,input,select,textarea')) return
    const meta = treeRowById.get(id); if (!meta) return
    const idx = treeRowIds.indexOf(id)
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        if (idx >= 0 && idx < treeRowIds.length - 1) moveTreeFocus(treeRowIds[idx + 1])
        return
      case 'ArrowUp':
        e.preventDefault()
        if (idx > 0) moveTreeFocus(treeRowIds[idx - 1])
        return
      case 'Home': e.preventDefault(); moveTreeFocus(treeRowIds[0]); return
      case 'End': e.preventDefault(); moveTreeFocus(treeRowIds[treeRowIds.length - 1]); return
      case 'ArrowRight':
        e.preventDefault()
        if (meta.childIds.length) { moveTreeFocus(meta.childIds[0]); return }
        if (meta.foldable && !meta.expanded) toggleExpanded(id)
        return
      case 'ArrowLeft':
        e.preventDefault()
        if (meta.parentId) { moveTreeFocus(meta.parentId); return }
        if (meta.foldable && meta.expanded) toggleExpanded(id)
        return
      case 'Enter':
      case ' ': {
        if (target !== e.currentTarget) return // inner native buttons keep their own click
        if (e.repeat) return
        e.preventDefault()
        if (e.key === ' ' && selectedId === id && meta.foldable) { toggleExpanded(id); return }
        toggle(id)
        return
      }
    }
  }
  const onRowMouseDownCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement
    if (t === e.currentTarget) return
    // The inner node/main-card controls represent the tree row itself: keep roving
    // DOM focus on the row while their click still selects the node. Other inner
    // buttons (evidence/recovery/fold) receive real focus, because the evidence
    // drawer stores its trigger and must return focus to that button on Esc.
    if (!t.closest('.dsv-fish-node, .dsv-error-main')) return
    if (t.closest('[data-error-evidence], .dsv-error-more')) return
    e.preventDefault()
    const id = e.currentTarget.dataset.treeRow; if (!id) return
    lastTreeFocusRef.current = id
    if (focusedRowId !== id) setFocusedRowId(id)
    e.currentTarget.focus({ preventScroll: true })
  }
  const onRowFocus = (e: React.FocusEvent<HTMLDivElement>, id: string) => {
    if (e.target !== e.currentTarget) return
    lastTreeFocusRef.current = id
    if (focusedRowId !== id) setFocusedRowId(id)
  }
  const onTreeBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null
    // relatedTarget === null can mean the focused row just unmounted; the
    // focus-restore effect above decides where focus goes in that case.
    if (next && !e.currentTarget.contains(next)) lastTreeFocusRef.current = null
  }

  const [locateNotice,setLocateNotice]=React.useState('')
  React.useEffect(()=>setLocateNotice(''),[journey.sessionId,filter,scopeKey(result.range)])
  const locateVisibleTurn=(id:string)=>{
    const target=visibleNodes.find(n=>n.kind==='unit'&&hitSet.has(n.id)&&scopeIds.get(n.turnIndex)===id)
    if(!target){setLocateNotice(t('map.noLocate'));return}
    setLocateNotice('');if(phaseView){setOriginalView(true);requestAnimationFrame(()=>{moveTreeFocus(target.id);scrollNodeIntoView(target.id)})}
    else{moveTreeFocus(target.id);scrollNodeIntoView(target.id)}
  }
  const turnContext=new Map<number,'topic-reset'|GoalBoundary>()
  for(const n of visibleNodes)if(!factsOnly&&n.kind==='topic_reset'&&n.isAi)turnContext.set(n.turnIndex,'topic-reset')
  return <div className="dsv-fishbone-tab" ref={rootRef} tabIndex={-1}><style>{mapPhaseStyles}</style>{stories?<StoryMapFocus scope={rootRef}/>:null}
    <div className="dsv-map-local-tools"><MapFilterBar key={journey.sessionId} result={result} lang={en?'en':'zh'} t={t} onReset={()=>{setScope(ALL_TURNS);changeFilter('all')}}>{dismiss=><>
        <FishboneChips pathLevel={viewLevel} onPathLevelChange={prefs.factsOnly?undefined:v=>{setExpandedIds(new Set());setViewLevel(v)}} filter={filter} onChange={(f) => changeFilter(f)} t={t} factsOnly={prefs.factsOnly} localOnly={localOnly} modelHeld={modelHeld} />
        <TurnScopeRow result={result} t={t} set={setScope} pickerLocate={id=>{dismiss();locateVisibleTurn(id)}} onReset={()=>{setScope(ALL_TURNS);changeFilter('all')}} />
      </>}</MapFilterBar>{phaseAvailable?<button className="dsv-map-view-toggle" data-map-view-toggle="" data-current-view={phaseView?'stages':'steps'} type="button" onClick={()=>{if(phaseView){setOriginalView(true);if(selectedId)pendingScrollRef.current=selectedId}else{setSelectedId(null);setOriginalView(false)}}}>{phaseView?(en?'Switch to steps':'按步骤'):(en?'Switch to stages':'按阶段')}</button>:null}</div>
    <GoalReadSlot snapshot={snapshot} request={request} shown={result.shown} enabled={!prefs.factsOnly&&!prefs.paused&&prefs.firstRunNoticeAck&&!snapshot.hostCapabilityWarning} mode="narrow" lang={en?'en':'zh'}/>
    
    {prefs.factsOnly && scoped ? <span className="dsv-scope-facts-note">{t('scope.facts')}</span>:null}
    
    {coverage.state === 'partial' ? <div className="dsv-coverage-note dsv-muted" role="status" data-coverage-partial="true">{t('coverage.partial')}</div> : null}
    {errorMode && !emptyState.isEmpty
      ? <ErrorReviewHeading nodes={filterResult.nodes} t={t} variant="tab" />
      : null}
    {locateNotice?<div className="dsv-fish-note" role="status" data-sidebar-locate-status="">{locateNotice}</div>:null}
    {errorMode?<div className="dsv-fish-note">{t('errorReview.explain')}</div>:phaseView||turnOnly||stories?null:
      <div className="dsv-fish-note dsv-path-explainer" data-route-explainer="">
        <strong>{t('map.timeAxis')}</strong><span>{t('map.axisMeaning')}</span>
        {pathSummary.unclassified>0?<small>{fillTemplate(t('map.pathCounts'),{a:pathSummary.trunk,b:pathSummary.branches,c:pathSummary.unclassified})}</small>:null}
      </div>}
    {filter !== 'all' && (!errorMode || filterResult.hitCount>0) ? <div className="dsv-fish-count dsv-muted" role="status">
      <span>{fillTemplate(t(errorMode ? 'errorReview.cardCount' : 'filter.hitCount'), { n: filterResult.hitCount })}</span>
    </div> : null}
    {selectedHidden ? <div className="dsv-hiddenhint dsv-fish-hiddenhint" role="status" style={{
      position: 'sticky', top: 0, zIndex: 7, marginBottom: 8, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8,
      padding: '6px 10px', borderRadius: 10, background: 'var(--dsv-overlay)',
      border: '1px solid color-mix(in srgb, var(--dsv-border) 55%, transparent)',
      boxShadow: '0 6px 20px color-mix(in srgb, var(--dsv-fg) 14%, transparent)', fontSize: 11, lineHeight: 1.5, color: 'var(--dsv-fg)',
    }}>
      <span>{t('overlay.hidden.text')}</span>
      <button type="button" className="dsv-btn is-primary dsv-hiddenhint-btn" onClick={revealSelected}>{t('overlay.reveal')}</button>
    </div> : null}
    {turnOnly&&stories?<StoryMapReader goalInHeader={journey.turnActive&&!journey.catchUp?request?.turnId:undefined} snapshot={snapshot} stories={stories} turns={result.shown} nodes={visibleNodes} hits={hitSet} lang={en?'en':'zh'} level={viewLevel} t={t} onEvidence={onEvidence} onNode={toggle}/>:scoped&&!result.hitCount?<ScopedEmpty result={result} t={t} category={t('filter.'+filter)} onTypes={()=>changeFilter('all')} onTurns={()=>setScope(ALL_TURNS)} />:emptyState.isEmpty ? <FishboneEmptyPanel variant="tab" state={emptyState} t={t} localOnly={localOnly&&!prefs.factsOnly} modelHeld={modelHeld&&!prefs.factsOnly} onShowAll={() => changeFilter('all')} /> : phaseView&&stories?<StoryMapReader goalInHeader={journey.turnActive&&!journey.catchUp?request?.turnId:undefined} snapshot={snapshot} stories={stories} turns={result.shown} nodes={visibleNodes} hits={hitSet} lang={en?'en':'zh'} level={viewLevel} t={t} onEvidence={onEvidence} onNode={toggle}/>:phaseView?<PhaseReader key={journey.sessionId} identity={journey.sessionId} phases={phases} lines={decisionLines} level={viewLevel} snapshot={snapshot} turnMarkers={phaseTurnMarkers} turnContext={turnContext} attempts={attempts} onReceipt={onEvidence} renderTrail={turn=><MapStageTrail lead s={snapshot} turn={turn} units={pathUnits} t={t} lang={en?'en':'zh'} onReceipt={onEvidence}/>} lang={en?'en':'zh'} onNode={id=>toggle(id)} selectedNode={selectedId}/>:<div className="dsv-fish" role="tree" aria-label={t('tab.fishbone')} ref={treeRef} tabIndex={-1} onBlur={onTreeBlur}>
      {trunk.map((node) => {
        const foldInfo = foldInfoByTrunk.get(node.id) ?? null
        const expanded = filter === 'all' && expandedIds.has(node.id) && foldInfo !== null
        const rowMeta = treeRowById.get(node.id)!
        const isReset = node.role === 'topic_reset'
        const rowClass = [
          'dsv-fish-row', 'is-trunk-row', roleClass(node.role),
          isReset ? 'is-topic-break' : '',
          node.role === 'waypoint' ? 'is-waypoint' : '',
          node.role === 'goal' ? 'is-goal' : '',
          node.role === 'start' ? 'is-start' : '',
        ].filter(Boolean).join(' ')
        const branches = branchesByParent.get(node.id) ?? []
        const errorItems = errorMode ? nodeErrorReviewItems(node) : []
        return <React.Fragment key={node.id}>
          {firstNodeByTurn.get(node.turnIndex)===node.id?<div className="dsv-side-turn-title" data-sidebar-route-turn={scopeIds.get(node.turnIndex)}><strong>{fillTemplate(t('map.turn'),{n:node.turnIndex})}</strong><span>{fillTemplate(t('scope.count'),{n:result.counts[scopeIds.get(node.turnIndex)??'']??0})}</span>{routes.has(node.turnIndex)?<div className="dsv-turn-path" title={en?'Counts are action nodes, excluding context':'按步骤节点计数，不含上下文'} aria-label={en?'Matching action nodes':'匹配的步骤'}>{Array.from(routes.get(node.turnIndex)!,([label,n])=><span key={label}>{label} {n}</span>)}</div>:null}</div>:null}
          {isReset ? <div className="dsv-fish-break" role="separator" aria-label={t('topicBreak')} data-break-for={node.id}>
            <span className="dsv-fish-break-rule" aria-hidden="true" />
            <span className="dsv-fish-break-label">{t('topicBreak')}</span>
          </div> : null}
          <div className={`${rowClass} ${errorItems.length > 0 ? 'is-error-row' : ''}`} role="treeitem" aria-selected={selectedId === node.id} aria-level={1}
            aria-posinset={rowMeta.posinset} aria-setsize={rowMeta.setsize} aria-expanded={rowMeta.childIds.length ? true : (rowMeta.foldable ? rowMeta.expanded : undefined)}
            tabIndex={rovingRowId === node.id ? 0 : -1} data-path-kind={fishbonePathKind(node)} data-tree-row={node.id} data-tree-level={1}
            onKeyDown={(e) => onRowKeyDown(e, node.id)} onFocus={(e) => onRowFocus(e, node.id)} onMouseDownCapture={onRowMouseDownCapture}
            data-node-id={node.id} data-result-kind={hitSet.has(node.id)?'hit':'context'} data-result-turn-id={scopeIds.get(node.turnIndex)}>
            <div className="dsv-fish-rail" aria-hidden="true">{ordinals.has(node.id)?<span className="dsv-path-index" title={fillTemplate(t('map.actionIndex'),{n:ordinals.get(node.id)!})}>{ordinals.get(node.id)}</span>:railGlyph(node)}</div>
            {errorItems.length > 0
              ? <ErrorReviewNodeCard {...errorMember} inTree node={node} items={errorItems} allItems={allErrorItems} t={t} factsOnly={factsOnly}
                selected={selectedId === node.id} dimmed={dimmed(node)}
                expanded={expandedErrorIds.has(node.id)} onToggleExpanded={() => toggleErrorExpanded(node.id)}
                onSelect={() => toggle(node.id)} onEvidence={onEvidence} />
              : <FishNodeButton node={node} timeline={hitSet.has(node.id)?storyTimeline(stories?.get(node.turnIndex),node,storyUnitsAt(storyHits,node.turnIndex),en):undefined} stepNote={prefs.aiParticipation!=='full'&&hitSet.has(node.id)?storyNodeUpdate(stories?.get(node.turnIndex),node,storyUnitsAt(storyHits,node.turnIndex))?.text:undefined} stepMode={!!stories} stepText={stories&&hitSet.has(node.id)?storyNodeText(stories.get(node.turnIndex),node,storyUnitsAt(storyHits,node.turnIndex),en?'en':'zh')||recordHeading(stories.get(node.turnIndex),node.unitIds,en?'en':'zh'):undefined} terminalReply={node.kind==='goal'&&!node.isActive&&node.status==='completed'&&node.turnIndex===lastRound?.turnIndex?terminalReply:undefined} acceptedVisible={hitSet.has(node.id)} reading={readMeaning(node)} selected={selectedId === node.id} dimmed={dimmed(node)} foldInfo={foldInfo} expanded={expanded}
                level={viewLevel} factsOnly={factsOnly} t={t} onClick={() => toggle(node.id)} onToggleFold={() => toggleExpanded(node.id)} />}
          </div>
          {branches.length > 0 ? <div className="dsv-fish-branches" role="group" aria-label={en?'Branches of '+mapStructuralTitle(node,node.title,t):mapStructuralTitle(node,node.title,t)+'的分支'}>
            {branches.map((child) => {
              const childErrors = errorMode ? nodeErrorReviewItems(child) : []
              const childMeta = treeRowById.get(child.id)!
              return <div className={`dsv-fish-row is-branch-row ${roleClass(child.role)} ${childErrors.length > 0 ? 'is-error-row' : ''}`} role="treeitem" aria-selected={selectedId === child.id} aria-level={2}
                aria-posinset={childMeta.posinset} aria-setsize={childMeta.setsize}
                tabIndex={rovingRowId === child.id ? 0 : -1} data-tree-row={child.id} data-tree-level={2} data-tree-parent={node.id}
                onKeyDown={(e) => onRowKeyDown(e, child.id)} onFocus={(e) => onRowFocus(e, child.id)} onMouseDownCapture={onRowMouseDownCapture}
                key={child.id} data-node-id={child.id} data-result-kind={hitSet.has(child.id)?'hit':'context'} data-result-turn-id={scopeIds.get(child.turnIndex)}>
                <div className="dsv-fish-rail" aria-hidden="true">{railGlyph(child)}</div>
                {childErrors.length > 0
                  ? <ErrorReviewNodeCard {...errorMember} inTree node={child} items={childErrors} allItems={allErrorItems} t={t} factsOnly={factsOnly}
                    selected={selectedId === child.id} dimmed={dimmed(child)}
                    expanded={expandedErrorIds.has(child.id)} onToggleExpanded={() => toggleErrorExpanded(child.id)}
                    onSelect={() => toggle(child.id)} onEvidence={onEvidence} />
                  : <FishNodeButton node={child} timeline={hitSet.has(child.id)?storyTimeline(stories?.get(child.turnIndex),child,storyUnitsAt(storyHits,child.turnIndex),en):undefined} stepNote={prefs.aiParticipation!=='full'&&hitSet.has(child.id)?storyNodeUpdate(stories?.get(child.turnIndex),child,storyUnitsAt(storyHits,child.turnIndex))?.text:undefined} stepMode={!!stories} stepText={stories&&hitSet.has(child.id)?storyNodeText(stories.get(child.turnIndex),child,storyUnitsAt(storyHits,child.turnIndex),en?'en':'zh')||recordHeading(stories.get(child.turnIndex),child.unitIds,en?'en':'zh'):undefined} acceptedVisible={hitSet.has(child.id)} reading={readMeaning(child)} selected={selectedId === child.id} dimmed={dimmed(child)} foldInfo={null} expanded={false}
                    level={viewLevel} factsOnly={factsOnly} t={t} onClick={() => toggle(child.id)} onToggleFold={() => {}} />}
              </div>
            })}
          </div> : null}
        </React.Fragment>
      })}
      {orphans.map((node) => {
        const orphanErrors = errorMode ? nodeErrorReviewItems(node) : []
        const orphanMeta = treeRowById.get(node.id)!
        return <div className={`dsv-fish-row is-orphan-row is-branch-row ${roleClass(node.role)} ${orphanErrors.length > 0 ? 'is-error-row' : ''}`} role="treeitem" aria-selected={selectedId === node.id} aria-level={2}
          aria-posinset={orphanMeta.posinset} aria-setsize={orphanMeta.setsize}
          tabIndex={rovingRowId === node.id ? 0 : -1} data-tree-row={node.id} data-tree-level={2}
          onKeyDown={(e) => onRowKeyDown(e, node.id)} onFocus={(e) => onRowFocus(e, node.id)} onMouseDownCapture={onRowMouseDownCapture}
          key={node.id} data-node-id={node.id} data-result-kind={hitSet.has(node.id)?'hit':'context'} data-result-turn-id={scopeIds.get(node.turnIndex)}>
          <div className="dsv-fish-rail" aria-hidden="true">{ordinals.has(node.id)?<span className="dsv-path-index" title={fillTemplate(t('map.actionIndex'),{n:ordinals.get(node.id)!})}>{ordinals.get(node.id)}</span>:railGlyph(node)}</div>
          {orphanErrors.length > 0
            ? <ErrorReviewNodeCard {...errorMember} inTree node={node} items={orphanErrors} allItems={allErrorItems} t={t} factsOnly={factsOnly}
              selected={selectedId === node.id} dimmed={dimmed(node)}
              expanded={expandedErrorIds.has(node.id)} onToggleExpanded={() => toggleErrorExpanded(node.id)}
              onSelect={() => toggle(node.id)} onEvidence={onEvidence} />
            : <FishNodeButton node={node} timeline={hitSet.has(node.id)?storyTimeline(stories?.get(node.turnIndex),node,storyUnitsAt(storyHits,node.turnIndex),en):undefined} stepNote={prefs.aiParticipation!=='full'&&hitSet.has(node.id)?storyNodeUpdate(stories?.get(node.turnIndex),node,storyUnitsAt(storyHits,node.turnIndex))?.text:undefined} stepMode={!!stories} stepText={stories&&hitSet.has(node.id)?storyNodeText(stories.get(node.turnIndex),node,storyUnitsAt(storyHits,node.turnIndex),en?'en':'zh')||recordHeading(stories.get(node.turnIndex),node.unitIds,en?'en':'zh'):undefined} acceptedVisible={hitSet.has(node.id)} reading={readMeaning(node)} selected={selectedId === node.id} dimmed={dimmed(node)} foldInfo={null} expanded={false}
              level={viewLevel} factsOnly={factsOnly} t={t} onClick={() => toggle(node.id)} onToggleFold={() => {}} />}
        </div>
      })}
    </div>}
    {!emptyState.isEmpty && !hasVisibleUnit && filter === 'all' ? <div className="dsv-note">{t('hint.noBranches')}</div> : null}
    <details className="dsv-path-key"><summary>{en?'How to read the path':'如何读图'}</summary>
    <div className="dsv-legend" aria-label={en?'Legend':'图例'}>
      <span>{t('map.indexLegend')}</span>
      {factsOnly?<span>{t('map.fact')}</span>:<><span><span style={{ color: 'var(--dsw-alias-brand-primary)' }}>●</span> {t('legend.spine')}</span>
      <span>{t('legend.support')}</span><span>○ {t('map.unclassified')}</span>
      <span>{t('legend.ruled_out')}</span>
      <span style={{ color: 'var(--dsw-alias-state-warn-primary)' }}>{t('legend.detour')}</span>
      <span>{t('legend.tangent')}</span></>}
      <span>{t('legend.waypoint')}</span>
      <span>{t('legend.topic_reset')}</span>
      <span>{t('legend.goal')}</span>
    </div>
    </details>
    {/* Docked after the list: selecting a node never inserts a card above the
        list or shifts rows. Sticky to the scrollport bottom while reading. */}
    {selected && detail ? <section className="dsv-card dsv-fish-inspector is-docked" data-selected-id={selected.id}
      aria-label={selectedRoleText ? `${selectedRoleText}：${mapStructuralTitle(selected,detail.title,t)}` : mapStructuralTitle(selected,detail.title,t)}
      style={{ position: 'sticky', bottom: 0, zIndex: 6, maxHeight: 'min(46vh, 360px)', overflowY: 'auto' }}>
      <div className="dsv-card-top">
        {selected.kind==='unit'||selected.kind==='waypoint'?<span className="dsv-route-source" data-inspector-source={fishboneNodeUsesAiPresentation(selected,factsOnly)&&!errorDetail?'ai':'facts'}>{t(fishboneNodeUsesAiPresentation(selected,factsOnly)&&!errorDetail?'map.ai':'map.fact')}</span>:null}
        {selectedRoleText ? <span className={`dsv-role ${roleClass(roleForClass(selected, factsOnly))}`}>{selectedRoleText}</span> : null}
        <span className="dsv-spacer" />
        <button type="button" className="dsv-btn is-quiet" onClick={() => setSelectedId(null)}>{t('selection.clear')}</button>
      </div>
      {stories?<StoryNodeRecord includeTurnText={filter==='all'} stories={stories} node={selected} snapshot={snapshot} units={storyUnitsAt(storyHits,selected.turnIndex)} lang={en?'en':'zh'} t={t} onEvidence={onEvidence} grant={commandGrant}/>:null}
      {stories?null:<ReadingDetail reading={readMeaning(selected)} snapshot={snapshot} lang={en?'en':'zh'} grant={commandGrant} onEvidence={onEvidence}/>}
        {!stories&&filter==='all'&&hitSet.has(selected.id)&&level!=='extreme'?<MapStageTrail s={snapshot} turn={selected.turnIndex} units={pathUnits} anchor={selected.unitIds} t={t} lang={en?'en':'zh'} onReceipt={onEvidence}/>:null}
      {errorDetail
        ? <>
          <ErrorReviewDetailList {...errorMember} items={selectedErrorItems} allItems={allErrorItems} t={t} factsOnly={factsOnly} onEvidence={onEvidence} />
          {onOpenOverlay ? <div className="dsv-detail-actions">
            <button type="button" className="dsv-btn is-quiet" onClick={() => onOpenOverlay(selected.id)}
              title={t('overlay.locate')}>{t('overlay.locate')}</button>
          </div> : null}
        </>
        : <>
          <div className="dsv-strong" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>{stories?(storyTitle?'':selected.kind==='unit'?(en?'Action records':'操作记录'):''):phaseHeadline(selectedMeaning,en?'en':'zh')||mapStructuralTitle(selected,detail.title,t)}</div>
          {selected.attachmentOrigin?<div className="dsv-route-provenance" data-route-link-source={selected.attachmentOrigin}>{t(selected.attachmentOrigin==='ai-reference'?'map.aiLink':'map.layoutLink')}</div>:null}
          {selected.tools?.some(x=>x.category==='subagent')?<div className="dsv-route-provenance" data-recorded-delegation="">{t('map.delegation')}</div>:null}
          {!stories&&!privateCommand&&detail.subtitle ? <div className="dsv-muted" style={{ fontSize: 11.5, marginTop: 2, overflowWrap: 'anywhere', lineHeight: 1.55 }}>{detail.subtitle}</div> : null}
          {!hasFullNodeReading(stories,selected,snapshot,storyUnitsAt(storyHits,selected.turnIndex))&&!privateCommand&&detail.facts.length > 0 ? <div className="dsv-fish-facts dsv-fish-detail-facts">{detail.facts.map((f, i) => <span key={i} className="dsv-fish-fact">{f}</span>)}</div> : null}
          {!hasFullNodeReading(stories,selected,snapshot,storyUnitsAt(storyHits,selected.turnIndex))&&detail.meta.length > 0 ? <div className="dsv-fish-node-meta">{detail.meta.join(' · ')}</div> : null}
          {!stories&&!privateCommand&&detail.points.length > 0 ? <div className="dsv-fish-inspector-points">{detail.points.map((b, i) => <div key={i} className="dsv-fish-inspector-point">· {b}</div>)}</div> : null}
          {!stories&&!privateCommand&&detail.members.length > 1 ? <div className="dsv-fish-members dsv-fish-detail-members" aria-label={`含 ${detail.members.length} 小步`}>
            {detail.members.map((m) => <div key={m.unitId} className="dsv-fish-member">
              <span className="dsv-muted">{m.statusLabel || m.status}</span>
              <span className="dsv-strong" style={{ fontSize: 11, overflowWrap: 'anywhere' }}>{m.title || m.factTitle}</span>
              {m.errorCount > 0 ? <span className="dsv-badge is-error">报错 {m.errorCount}</span> : null}
            </div>)}
          </div> : null}
          {!hasFullNodeReading(stories,selected,snapshot,storyUnitsAt(storyHits,selected.turnIndex))&&!privateCommand?<DetailTools detail={detail} t={t}/>:null}
          {!stories&&!factsOnly && detail.reason ? <div className="dsv-reason">{settingsLang()==='en'?'AI interpretation · ':'AI 解读 · '}{detail.reason}</div> : null}
          {nodeMeta(selected, t) ? <div className="dsv-fish-node-meta dsv-fish-detail-meta">{nodeMeta(selected, t)}</div> : null}
          {(selected.unitIds.length > 0 || onOpenOverlay) ? <div className="dsv-detail-actions">
            {!hasFullNodeReading(stories,selected,snapshot,storyUnitsAt(storyHits,selected.turnIndex))&&selected.unitIds.length === 1 ? <button type="button" className="dsv-btn" onClick={() => onEvidence(selected.unitIds[0])}>{t('evidence.view')}</button> : null}
            {!hasFullNodeReading(stories,selected,snapshot,storyUnitsAt(storyHits,selected.turnIndex))&&selected.unitIds.length > 1 ? selected.unitIds.map((uid, i) => <button type="button" className="dsv-btn" key={uid} onClick={() => onEvidence(uid)}>{fillTemplate(t('evidence.viewStep'), { n: i + 1 })}</button>) : null}
            {onOpenOverlay ? <button type="button" className={`dsv-btn ${selected.unitIds.length > 0 ? 'is-quiet' : ''}`} onClick={() => onOpenOverlay(selected.id)}
              title={selected.unitIds.length > 0 ? t('overlay.locate') : t('overlay.open')}>
              {selected.unitIds.length > 0 ? t('overlay.locate') : t('overlay.open')}
            </button> : null}
          </div> : null}
        </>}
    </section> : null}
  </div>
}

// Re-export helpers for the panorama overlay so both views share one concept of roles.
export { isBranchRole }
