import {StepList} from './StepList.tsx'
import {reviewStatusLabel} from '../../core/errorReview.ts'
import {useMapCamera} from '../useMapCamera.ts'
import {storyLineBudget,storySubstepHeight,STORY_STEP_FONT} from '../../core/fishboneLayout.ts'
import {activityHeading} from '../../core/story/activity.ts'
import {useStoryMap,storyPaths,storyMapGroups,stepRecordGroups,storyRound,storyNodeText,recordHeading,storyNodeUpdate,storyStepTitle,storyForks,storySubsteps,storyReadingText,storyVisibleUnits,storyUnitsAt} from '../storyMap.ts'
import {StoryMapReader,StoryNodeRecord,StoryMapFocus,hasFullNodeReading} from './StoryMapReader.tsx'
import {evidenceOwnerLease,evidenceTargetActive,type EvidenceTargetScope} from '../evidenceOwnerScope.ts'
import {layoutDelegationLeaves} from '../mapDelegationLeaves.ts'
import {useDecisionGoal} from '../useDecisionGoal.ts'
import {GoalReadSlot} from './GoalReadSlot.tsx'
import {actionStage,DecisionMap,useDecisionLines} from './MapDecisionLens.tsx'
import {mapStructuralTitle} from '../mapStructuralTitle.ts'
import {MapFilterBar} from './MapFilterBar.tsx'
import {MapStageTrail} from './MapStageTrail.tsx'
import {authorizedMapCompletionHeadline} from '../mapCompletion.ts'
import {mapPhaseStyles} from '../mapPhaseStyles.ts'
import {coveredReadingTitle,mapHasModelShape,useMapModelHold,useMapReader,mapPhases,turnPhaseText,ReadingDetail,AcceptedMapText,phaseHeadline,phaseOutcome,hasShellRecord,type MapReading} from './FishboneMeaning.tsx'
import {meaningText} from '../actionMeaning.ts'
import type {CommandGrant} from './CommandDisclosure.tsx'
import {PlaybackControl} from './PlaybackPanel.tsx'
import {acceptedStageLinks} from '../acceptedStageLinks.ts'
import * as React from 'react'
import {ALL_TURNS, scopedFishbone, withExpandedMatches, turnMatchMetrics, gapSeparates, scopeKey, type TurnScope} from '../../core/turnScope.ts'
import {scopeLocateActionLabel, scopeLocateEffectText, scopeLocateReasonText,graphDetailSurface} from '../mapPresentation.ts'
import { coverageSummary } from '../../core/displayNarrative.ts'
import {TurnScopeRow, ScopedEmpty, useLocalRange, usePruneRange, usePathLevel} from './TurnScope.tsx'
import {TurnRouteList} from './TurnRouteList.tsx'
import type {BriefRef} from '../../core/taskBrief.ts'
import {briefPathKey,resolveBriefPath,temporaryBriefScope,briefLinkedReceipts,nextBriefPathEscape,type BriefPathResolution,type BriefLinkedReceipt} from '../briefPathRoute.ts'
import {settingsLang} from './settingsStrings.ts'
import * as ReactDOM from 'react-dom'
import type { SummaryLevel, SnapshotResponse } from '../../core/types.ts'
import {
  buildFishbone, fishbonePathKind, causalHighlight, filterFishboneResult, foldedBranchCounts, type FishboneNode,
} from '../../core/fishbone.ts'
import {
  buildFishboneLayout,
  FISHBONE_ANCHOR_GAP,
  FISHBONE_DIAMOND_R,
  FISHBONE_DIAMOND_SIZE,
  FISHBONE_RING_R,
  FISHBONE_RING_SIZE,
  type FishboneLayoutBox,
  type FishboneLayoutWire,
} from '../../core/fishboneLayout.ts'
import {
  fishboneJumpTarget,
  fishboneNodePresentation,
  fishboneNodeReceiptStatusKey,
  type FishbonePresentation,
  fishboneVisibleDetailCount,
} from '../../core/fishboneView.ts'
import {
  activeTurnIndices,
  boundsOfBoxes,
  boxIntersectsUsable,
  buildFishboneDetail,
  buildTurnOverview,
  chooseInitialFocus,
  computeFitView,
  computeFocusView,
  computeTurnFocusView,
  fishboneEmptyState,
  fillTemplate,
  hiddenBranchesForParents,
  isAiRoleFilter,
  overviewTurnRange,
  overviewViewportRect,
  pickVisibleFocusTarget,
  pushEscapeLayer,
  readableZoom,
  resolveFocusTargetId,
  shouldActivateOverview,
  shouldShowTurnOverview,
  zoomAroundView,
  type FishboneDetailModel,
  type TurnOverviewItem,
  type ViewState,
} from '../escapeStack.ts'
import { clock, roleClass, roleLabel, JumpButton, LevelSelector, type T } from './parts.tsx'
import { EvidenceDrawer, type EvidenceOpenOptions } from './EvidenceDrawer.tsx'
import {
  useErrorMember, ErrorReviewDetailList, ErrorReviewHeading, FishboneChips, FishboneEmptyPanel,
  errorReviewDisplayTitle, errorReviewRecoveryLabel, errorReviewToolId, errorReviewUnitId,
  nodeErrorReviewCounts, nodeErrorReviewItems,
  type ErrorReviewItemView, type FishboneFilter,
} from './FishboneTab.tsx'

export interface FishboneOverlayProps {
  evidenceOwnerVisible?:boolean
  commandGrant?:CommandGrant
  snapshot: SnapshotResponse
  /** A task-brief jump opens a disposable reading context, not saved filters. */
  pathRef?: BriefRef
  pathLevel?:SummaryLevel
  onPathLevelChange?:(v:SummaryLevel)=>void
  turnScope?:TurnScope
  onTurnScopeChange?:(s:TurnScope)=>void
  t: T
  /** Historical selection to focus on open (uncontrolled fallback / explicit reopen). */
  initialSelectedId?: string | null
  onClose: () => void
  onLevelChange: (level: SummaryLevel) => void
  /** Controlled filter; omit to keep the overlay's internal filter state. */
  filter?: FishboneFilter
  onFilterChange?: (filter: FishboneFilter) => void
  /** Controlled selection; takes precedence over initialSelectedId. */
  selectedId?: string | null
  onSelect?: (id: string | null) => void
  /** Optional: let the parent own the evidence drawer. Omit for the internal sheet. */
  onEvidence?: (unitId: string, opts?: EvidenceOpenOptions) => void
  /** Ask the parent to reveal a selected node hidden by the current filter/level. */
  onRevealSelected?: (id: string) => void
}

function shapeGlyph(node: FishboneNode): string {
  if (node.kind === 'start') return '○'
  if (node.role === 'goal') return '◉'
  if (node.isBranch) {
    if (node.role === 'ruled_out') return '✓'
    if (node.role === 'detour') return '×'
    if (node.role === 'tangent') return '┊'
    return '├'
  }
  return fishbonePathKind(node)==='chronology'?'○':'●'
}

/**
 * Compact canvas body shared by regular cards and anchor cards. Only the
 * high-signal lines given by the current presentation are rendered here;
 * full outline points and tool records live in the selected detail / evidence
 * drawer (never dumped into the canvas card at low density).
 */
function NodeBody({ node, reading, tier, storyLabel, storyNote, storyProposal, pres, t, factsOnly, moreCount,projection,turnSummary,completionHeadline,completionPreviewLines,level,showAccepted }: {
  projection?:ReturnType<typeof actionStage>;storyLabel?:string;storyNote?:string;storyProposal?:string;turnSummary?:string;completionHeadline?:string;completionPreviewLines?:0|1|2;level:SummaryLevel;showAccepted:boolean
  reading?:MapReading
  tier?:'stage'|'action'|'detail'
  node: FishboneNode
  pres: FishbonePresentation
  t: T
  factsOnly: boolean
  moreCount: number
}) {
  const reviewCount = node.errorReviewCounts?.errorCount || 0
  const receiptKey=fishboneNodeReceiptStatusKey(node)
  // A completed step is not a successful operation; a command receipt is not
  // an edit/subtask outcome. Which operation a line describes stays explicit.
  const state=node.unresolvedAtEnd?t('goal.ended'):receiptKey?fillTemplate(t('map.commandState'),{state:t(receiptKey)}):
    node.kind==='unit'&&node.status==='completed'?t('map.actionEnded'):t('map.status.'+node.status)
  const lang=settingsLang()==='en'?'en':'zh'
  if(storyLabel){
   const issues=reviewStatusLabel(node.errorReview,lang==='en')
   const waiting=node.tools?.filter(t=>t.commandReceiptState==='pending'||t.operationReceiptState==='pending').length??0
   const body=storyProposal||storyNote||storyLabel
   const reading=!!(storyProposal||storyNote||node.isAi)
   const lines=storyLineBudget(level,reading)
   return <>
    <span className="dsv-node-title" data-story-node="" data-story-fact-heading={storyLabel} data-story-node-proposal={storyProposal?'':undefined}
      style={{fontSize:'var(--dsv-map-title-size)',fontWeight:reading?600:450,lineHeight:'1.3',color:reading?'var(--dsv-fg)':'var(--dsv-fg2)',display:'-webkit-box',WebkitBoxOrient:'vertical',WebkitLineClamp:`min(${lines},var(--dsv-card-lines))`,overflow:'hidden',whiteSpace:'pre-line',flexShrink:0,minWidth:0,maxWidth:'100%'}} title={body} dir="auto">{body}</span>
    {tier!=='stage'&&(issues||waiting)?<span className="dsv-node-meta" style={{flexShrink:0,lineHeight:'16px',WebkitLineClamp:1}} data-story-action-status="">{[issues,waiting?(lang==='en'?'Awaiting: ':'等待返回 ')+waiting:''].filter(Boolean).join(' · ')}</span>:null}
   </>}
  if(node.kind==='waypoint'&&turnSummary){return <><span className="dsv-node-title">{mapStructuralTitle(node,pres.title,t)}</span><span className="dsv-node-meta dsv-map-line" data-p027-turn-boundary="">{node.status==='completed'?(lang==='en'?'Turn ended':'本轮已结束'):state}</span><span className="dsv-node-meta dsv-map-line" data-p027-turn-outcome="">{turnSummary}</span></>}
  const phaseReading=showAccepted&&!factsOnly&&tier==='detail'&&reading&&projection?.source!=='model-reading'&&projection?.source!=='public-note'&&projection?.source!=='local-evidence'
   ?coveredReadingTitle([reading],lang,level):undefined
  const explicitStage=showAccepted&&!factsOnly?reading?.stageTitle:undefined
  const stageHeading=node.displayStage?(explicitStage??node.stageCaption?.[lang]):undefined
  const action=stageHeading||phaseReading||(reading?.delegated?(lang==='en'?'Delegated work':'分工进展'):projection?.headline||phaseHeadline(reading,lang))
  const result=node.displayStage?(explicitStage?node.stageCaption?.[lang]:''):(reading?.delegated?(lang==='en'?'Replies and pending calls are separate records.':'已回复和待回的任务分别记录。'):(projection?.detail??phaseOutcome(reading,lang)))
  const attrib=projection?.source==='public-note'?(lang==='en'?'As reported: ':'已知信息：'):''
  const subSource=projection?.basis.find(b=>b.text===result)?.source,detailAttrib=subSource==='public-note'?(lang==='en'?'As reported: ':'已知信息：'):subSource==='model-reading'?(lang==='en'?'AI reading: ':'AI 解读：'):''

  if(action&&reading){
    // Structured historic failure counts remain visible even when a newer
    // semantic title takes over the card. Do not surface path/AI strings or
    // treat a review count as a confirmed command failure.
    const failureBadges=node.badges.flatMap(b=>{const m=/^(报错|修改失败) ([1-9]\d*)$/u.exec(b);if(!m)return [];return [lang==='en'?(m[1]==='报错'?'Error records: ':'Failed edit records: ')+m[2]:m[1]+'记录 '+m[2]]})
    const note=tier==='detail'&&!node.displayStage?(reading.primary.purpose??reading.primary.reported):undefined
    const why=meaningText(note,lang),noteLabel=note===reading.primary.reported?(lang==='en'?'As reported: ':'当时的说明：'):(lang==='en'?'Publicly stated purpose: ':'公开用意：')
    return <><span className="dsv-node-title">{attrib}{action}</span>
      {result&&result!==action&&(tier!=='stage'||reading.critical)?<span className="dsv-node-meta dsv-map-line" data-map-action-outcome="">{detailAttrib}{result}</span>:null}
      {showAccepted&&!factsOnly?<AcceptedMapText readings={[reading]} lang={lang} level={level}/>:null}
      {why?<span className="dsv-node-meta dsv-map-line">{noteLabel}{why}</span>:null}
      {reading.critical&&!result?<span className="dsv-screen-status">{state}</span>:null}
      {failureBadges.length?<span className="dsv-node-badges">{failureBadges.map(b=><span key={b} className="dsv-badge is-compact is-error" data-historical-failure="">{b}</span>)}</span>:reviewCount>0?<span className="dsv-node-meta">{fillTemplate(t('map.reviewCount'),{n:reviewCount})}</span>:null}</>
  }
  return <>
    <span className="dsv-node-title">{mapStructuralTitle(node,pres.title,t)}</span>
    {node.kind !== 'start' ? <span className="dsv-screen-status" data-map-final-entry={completionHeadline?'':undefined} title={completionHeadline?(lang==='en'?'Turn summary: ':'本轮小结：')+completionHeadline:state}>{reviewCount > 0 ? (fillTemplate(t('map.reviewCount'),{n:reviewCount}) + ' · ') : ''}{state}</span> : null}
    {pres.subtitle ? <span className="dsv-node-meta">{pres.subtitle}</span> : null}
    {completionHeadline&&(completionPreviewLines??0)>0&&level!=='extreme'&&tier!=='stage'?<span className="dsv-node-meta dsv-map-line" style={{WebkitLineClamp:completionPreviewLines,flexShrink:0}} data-map-final-preview="" title={(lang==='en'?'Turn summary: ':'本轮小结：')+completionHeadline}>{completionHeadline}</span>:null}
    {pres.meta?.length ? <span className="dsv-node-meta dsv-node-time">{pres.meta.join(' · ')}</span> : null}
    {pres.facts?.length ? <span className="dsv-node-facts">{pres.facts.map((f, i) => <span key={i} className="dsv-node-fact">{f}</span>)}</span> : null}
    {pres.subSteps?.length ? <span className="dsv-node-substeps">{pres.subSteps.map((s, i) => <span key={i} className="dsv-node-substep">{s}</span>)}</span> : null}
    {!factsOnly && pres.reason ? <span className="dsv-node-reason">归类依据：{pres.reason}</span> : null}
    {moreCount > 0 ? <span className="dsv-node-meta dsv-node-more">{fillTemplate(t('node.moreDetail'), { n: moreCount })}</span> : null}
    {(node.isGroup && node.groupCount) || node.badges.length > 0 ? <span className="dsv-node-badges">
      {node.isGroup && node.groupCount ? <span className="dsv-badge is-compact">含 {node.groupCount} 小步</span> : null}
      {node.badges.slice(0, 4).map((b, i) => <span key={i} className={`dsv-badge is-compact ${b.startsWith('报错') ? 'is-error' : b.includes('同一文件') || b === '回滚' ? 'is-warn' : ''}`}>{b}</span>)}
    </span> : null}
  </>
}

const mapTitleSize=(zoom:number)=>Math.max(13.5,13/Math.max(.60,zoom))
function OverlayNode({ zoom, node, reading, tier, projection,storyLabel,storyNote,storyProposal,substeps,substepHeight,substepCount,turnSummary,completionHeadline,resultKind, resultTurnId, showClassification, box, pres, selected, dimmed, highlightActive, factsOnly, level, t, onSelect, errorMode, errorItems, allErrorItems }: {
  node: FishboneNode
  projection?:ReturnType<typeof actionStage>;storyLabel?:string;storyNote?:string;storyProposal?:string;substeps?:readonly string[];substepHeight?:number;substepCount?:number;turnSummary?:string;completionHeadline?:string;reading?:MapReading; tier?:'stage'|'action'|'detail'
  resultKind?:string; resultTurnId?:string; showClassification?:boolean
  zoom:number
  box: FishboneLayoutBox
  pres: FishbonePresentation
  selected: boolean
  dimmed: boolean
  highlightActive: boolean
  factsOnly: boolean
  level: SummaryLevel
  t: T
  onSelect: (id: string) => void
  errorMode?: boolean
  errorItems?: ErrorReviewItemView[]
  allErrorItems?: readonly ErrorReviewItemView[]
}) {
  const moreCount = level === 'low' ? fishboneVisibleDetailCount(node,factsOnly) : 0
  const firstError = errorMode && errorItems && errorItems.length > 0 ? errorItems[0] : undefined
  const errorState = firstError ? (firstError.recovery === 'recovered' ? 'recovered' : 'unresolved') : undefined
  const errorTotal = firstError
    ? (nodeErrorReviewCounts(node)?.errorCount ?? 0)
    : 0
  const errorMore = firstError && errorItems
    ? Math.max(0, (errorTotal || errorItems.reduce((n, it) => n + Math.max(1, Number(it.failureCount) || 1), 0))
      - Math.max(1, Number(firstError.failureCount) || 1))
    : 0
  const sameCallTargets = firstError?.kind === 'failed_edit' && !!firstError.toolCallId && errorItems?.every(it => it.toolCallId === firstError.toolCallId)
  const completionPreviewLines:0|1|2=completionHeadline?(box.h>=132?2:box.h>=100?1:0):0
  const className = [
    'dsv-node',
    node.kind === 'waypoint' ? 'dsv-anchor-node is-waypoint' : '',
    node.kind === 'topic_reset' ? 'dsv-anchor-node is-topic-reset' : '',
    node.isBranch ? 'is-branch' : 'is-trunk-node',
    roleClass(node.role),
    selected ? 'is-selected' : '',
    dimmed ? 'is-dim' : '',
    firstError ? 'dsv-error-review dsv-error-canvas' : '',
    errorState ? `is-${errorState}` : '',
  ].filter(Boolean).join(' ')
  // While a selection is active, highlighted nodes stay at 100% (even in
  // overview mode); only dimmed nodes drop to 32%. With no selection the
  // overview CSS opacity remains in charge.
  const compact=tier==='stage'
  const lineHeight=mapTitleSize(zoom)*1.3
  const status=!compact&&(!!node.errorReview?.length||node.tools?.some(r=>[r.commandReceiptState,r.operationReceiptState].some(s=>s==='failed'||s==='pending')))
  const room=box.h-(compact?12:42)-(status?20:0)-(substepHeight??0)-((substepCount??0)>(substeps?.length??0)?20:0)
  const style: React.CSSProperties & {'--dsv-card-lines':number} = {
    '--dsv-card-lines':Math.max(1,Math.floor(room/lineHeight)),
    left: box.x - box.w / 2, top: box.y - box.h / 2, width: box.w, height: box.h,
    ...(highlightActive ? { opacity: dimmed ? 0.32 : 1 } : {}),
  }
  const common = {
    type: 'button' as const,
    'data-node-id': node.id,
    'data-result-kind': resultKind, 'data-result-turn-id':resultTurnId, 'data-map-class':showClassification?resultKind:undefined,
    'data-kind': node.kind,
    'data-role': node.role, 'data-path-kind':fishbonePathKind(node), 'data-attach-origin':node.attachmentOrigin,
    'data-status': node.status,
    'data-review-pending': node.unresolvedAtEnd,
    'data-branch': node.isBranch ? 'true' : 'false',
    className,
    style,
    'aria-pressed': selected,
    // The tooltip is the same displayed action and exact same projection as
    // its detail; an older AI grouping title must not masquerade as the
    // selected fact. Error-mode titles remain receipt-specific.
    title: firstError?.title || storyProposal || storyNote || storyLabel || phaseHeadline(reading,settingsLang()==='en'?'en':'zh') || mapStructuralTitle(node,pres.title,t),
    ...(firstError ? {
      'data-error-key': firstError.key,
      'data-error-state': errorState,
      'data-error-unit': errorReviewUnitId(firstError),
      'data-error-tool': errorReviewToolId(firstError),
      'data-error-kind': firstError.kind ?? '',
      'data-error-variant': 'canvas',
    } : {}),
    onClick: (ev: React.MouseEvent<HTMLButtonElement>) => { ev.stopPropagation(); onSelect(node.id) },
    onPointerDown: (ev: React.PointerEvent<HTMLButtonElement>) => ev.stopPropagation(),
  }
  if(node.kind==='start')return <button key={node.id} {...common} data-map-start=""><span aria-hidden="true">{shapeGlyph(node)}</span><span>{mapStructuralTitle(node,pres.title,t)}</span></button>
  if (node.kind === 'waypoint') {
    // Diamond badge centered on the spine (trunkY = wrapper top + DIAMOND_R);
    // its compact label card hangs below the diamond. Child opacity is pinned
    // so only the parent node dims (no multiplicative 0.32 * 0.3 stacking).
    return <button key={node.id} {...common} data-anchor="waypoint">
      <span className="dsv-anchor-diamond" aria-hidden="true"
        style={{
          position: 'absolute', left: '50%', top: FISHBONE_DIAMOND_R,
          width: FISHBONE_DIAMOND_SIZE, height: FISHBONE_DIAMOND_SIZE,
          marginLeft: -FISHBONE_DIAMOND_SIZE / 2, marginTop: -FISHBONE_DIAMOND_SIZE / 2,
          transform: 'rotate(45deg)', ...(dimmed ? { opacity: 1 } : {}),
        }}>
        <span className="dsv-anchor-diamond-core" aria-hidden="true" />
      </span>
      <span className="dsv-anchor-card" style={{
        position: 'absolute', left: '50%', top: 2 * FISHBONE_DIAMOND_R + FISHBONE_ANCHOR_GAP,
        transform: 'translateX(-50%)', width: box.w - 8,
        display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 2,
        ...(dimmed ? { opacity: 1 } : {}),
      }}>
        <NodeBody node={node} storyLabel={storyLabel} storyNote={storyNote} storyProposal={storyProposal} reading={reading} tier={tier} projection={projection} turnSummary={turnSummary} completionHeadline={completionHeadline} completionPreviewLines={completionPreviewLines} pres={pres} t={t} factsOnly={factsOnly} moreCount={moreCount} level={level} showAccepted={resultKind==='hit'} />
      </span>
    </button>
  }
  if (node.kind === 'topic_reset') {
    // Double ring stands alone in the break gap; the label card hangs below.
    return <button key={node.id} {...common} data-anchor="topic-reset">
      <svg className="dsv-anchor-ring" viewBox="0 0 32 32" width={FISHBONE_RING_SIZE} height={FISHBONE_RING_SIZE} aria-hidden="true"
        style={{
          position: 'absolute', left: '50%', top: FISHBONE_RING_R,
          marginLeft: -FISHBONE_RING_SIZE / 2, marginTop: -FISHBONE_RING_SIZE / 2,
          ...(dimmed ? { opacity: 1 } : {}),
        }}>
        <circle className="dsv-ring-outer" cx="16" cy="16" r="13" fill="none" stroke="currentColor" strokeWidth="2.2" />
        <circle className="dsv-ring-inner" cx="16" cy="16" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
        <circle className="dsv-ring-dot" cx="16" cy="16" r="2" fill="currentColor" />
      </svg>
      <span className="dsv-anchor-card" style={{
        position: 'absolute', left: '50%', top: 2 * FISHBONE_RING_R + FISHBONE_ANCHOR_GAP,
        transform: 'translateX(-50%)', width: box.w - 8,
        display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 2,
        ...(dimmed ? { opacity: 1 } : {}),
      }}>
        <NodeBody node={node} storyLabel={storyLabel} storyNote={storyNote} storyProposal={storyProposal} reading={reading} tier={tier} projection={projection} turnSummary={turnSummary} completionHeadline={completionHeadline} completionPreviewLines={completionPreviewLines} pres={pres} t={t} factsOnly={factsOnly} moreCount={moreCount} level={level} showAccepted={resultKind==='hit'} />
      </span>
    </button>
  }
  return <button key={node.id} {...common}>
    {firstError
      ? <>
        <span className="dsv-node-head dsv-error-canvas-head">{showClassification?<span className={'dsv-map-family-tag '+(resultKind==='hit'?'is-hit':'is-context')}>{t(resultKind==='hit'?'map.hit':'map.context')}</span>:null}
          <span className={`dsv-node-shape is-${node.role}`} aria-hidden="true">{shapeGlyph(node)}</span>
          {!factsOnly && node.kind==='unit' && fishbonePathKind(node)!=='chronology' ? <span className={`dsv-fish-flag is-${node.role}`} data-role-flag={node.role}>{roleLabel(t,node.role)}</span> : null}
        </span>
        <span className="dsv-error-title" data-error-title>{errorReviewDisplayTitle(firstError, allErrorItems ?? errorItems ?? [firstError])}</span>
        <span className="dsv-error-meta dsv-error-canvas-meta">
          {fillTemplate(t('errorReview.turn'), { n: firstError.turnIndex })}
          {' · '}
          <span className={`dsv-error-state is-${errorState}`} data-error-state-text>{errorReviewRecoveryLabel(firstError, t)}</span>
          {errorMore > 0 ? <span className="dsv-error-more-inline">{' · '}{fillTemplate(t(sameCallTargets ? 'errorReview.targetCount' : 'errorReview.itemList'), { n: errorTotal || errorItems?.length || 1 })}</span> : null}
        </span>
        {firstError.reason ? <span className="dsv-error-reason" data-error-reason>{firstError.reason}</span> : null}
      </>
      : <>
        <span className="dsv-node-head">{showClassification?<span className={'dsv-map-family-tag '+(resultKind==='hit'?'is-hit':'is-context')}>{t(resultKind==='hit'?'map.hit':'map.context')}</span>:null}
          <span className={`dsv-node-shape is-${node.role}`} aria-hidden="true">{shapeGlyph(node)}</span>
          {!factsOnly && node.kind==='unit' && fishbonePathKind(node)!=='chronology' ? <span className={`dsv-fish-flag is-${node.role}`} data-role-flag={node.role}>{roleLabel(t,node.role)}</span> : null}
        </span>
        <NodeBody node={node} storyLabel={storyLabel} storyNote={storyNote} storyProposal={storyProposal} reading={reading} tier={tier} projection={projection} turnSummary={turnSummary} completionHeadline={completionHeadline} completionPreviewLines={completionPreviewLines} pres={pres} t={t} factsOnly={factsOnly} moreCount={moreCount} level={level} showAccepted={resultKind==='hit'} />
        <StepList steps={substeps}/>
        {!!substepCount&&substepCount>(substeps?.length??0)?<span className="dsv-more-steps">{substeps?.length?'+ '+(substepCount-substeps.length):substepCount} {settingsLang()==='en'?(substeps?.length?'more':'steps'):(substeps?.length?'项':'个步骤')}</span>:null}
      </>}
  </button>
}

function DetailTools({ detail, t }: { detail: FishboneDetailModel; t: T }) {
  if (detail.tools.length === 0) return null
  return <div className="dsv-node-tools dsv-detail-tools" aria-label={t('evidence.toolsTitle')}>
    {detail.tools.map((tool, i) => <div key={i} className={`dsv-node-tool dsv-detail-tool ${tool.isError ? 'is-error' : ''}`}>
      <span className="dsv-node-tool-label">{tool.label}</span>
      {tool.detail ? <span className="dsv-node-tool-detail">参数：{tool.detail}</span> : null}
      {tool.result ? <span className="dsv-node-tool-result">结果：{tool.result}</span> : null}
    </div>)}
  </div>
}

/**
 * Independent, screen-pixel turn overview for the explicit fit/overview mode
 * (e.g. 3–40% fit of a long journey). Labels stay at fixed px sizes; each lane
 * maps the turn's visible trunk range into the overview track, marks errors in
 * red and draws the current viewport window. Clicking a lane calls
 * `focusTurn(turn)` (readable scale ~95% and leaves overview).
 *
 * Interaction contract:
 * - The panel lives INSIDE `.dsv-overlay-viewport`; the dialog header, filter
 *   chips, level selector and zoom controls stay outside it and clickable.
 * - Only the HEADER carries `data-overlay-ui` (return button, zoom readout), so
 *   wheel events over the lanes still reach the viewport zoom listener (wheel
 *   up / pinch-out leaves overview; the lanes list scrolls natively while it
 *   can).
 * - The lanes list is the inner scroll container; the panel itself does not
 *   scroll or swallow pointer events outside its bounds.
 */
function TurnOverviewPanel({ items, phaseForTurn, view, viewportSize, activeTurns, selectedTurnIndex, worldWidth, onFocusTurn, onReturn, nudge, returnBtnRef, t }: {
  items: TurnOverviewItem[]
  phaseForTurn?:(n:number)=>string
  view: ViewState
  viewportSize: { w: number; h: number }
  activeTurns: Set<number>
  selectedTurnIndex?: number
  worldWidth: number
  onFocusTurn: (turnIndex: number) => void
  onReturn: () => void
  nudge: boolean
  returnBtnRef: React.RefObject<HTMLButtonElement | null>
  t: T
}) {
  const rectW = viewportSize.w || 720
  const trackW = Math.max(120, rectW - 44)
  const vp = overviewViewportRect(view, rectW, worldWidth, trackW)
  return <section className="dsv-turn-overview" data-overview="true" data-overview-mode="turns"
    role="region" aria-label={t('overview.title')}
    style={{
      position: 'absolute', inset: 10, zIndex: 3, display: 'flex', flexDirection: 'column', gap: 8, overflow: 'hidden',
      padding: '10px 12px', borderRadius: 14, color: 'var(--dsv-fg)',
      background: 'color-mix(in srgb, var(--dsv-overlay) 94%, transparent)',
      border: '1px solid color-mix(in srgb, var(--dsv-border) 55%, transparent)',
      boxShadow: '0 10px 30px color-mix(in srgb, var(--dsv-fg) 12%, transparent)',
    }}>
    <header className="dsv-turn-overview-head" data-overlay-ui style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flexShrink: 0 }}>
      <span className="dsv-turn-overview-title" style={{ fontSize: 13, fontWeight: 650 }}>{t('overview.title')}</span>
      <span className="dsv-turn-overview-note" role="status" aria-live="polite" data-overview-note="true" data-overview-nudge={nudge ? 'true' : 'false'} style={{ fontSize: 11.5, color: 'var(--dsv-fg2)' }}>{nudge ? t('overview.stayNote') : t('overlay.overviewNote')}</span>
      <span className="dsv-spacer" />
      <span className="dsv-turn-overview-zoom" style={{ fontSize: 11.5, color: 'var(--dsv-fg2)', fontVariantNumeric: 'tabular-nums' }}>{Math.round(view.k * 100)}%</span>
      <button ref={returnBtnRef} type="button" className="dsv-btn is-primary dsv-overview-return" data-overview-return="true" data-overlay-ui
        aria-label={t('overview.returnAria')} title={t('overview.returnTitle')}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); onReturn() }}>
        {t('overview.return')}
      </button>
    </header>
    <div className="dsv-turn-overview-lanes" role="group" aria-label={t('overview.title')}
      style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 auto', minHeight: 0, overflowY: 'auto', touchAction: 'pan-y', paddingRight: 2 }}>
      {items.map((item) => {
        const range = overviewTurnRange(item, worldWidth, trackW)
        const active = item.hasVisible && activeTurns.has(item.turnIndex)
        const selectedTurn = selectedTurnIndex === item.turnIndex
        const errorCount = item.errorCount
        return <button key={`${item.turnId}:${item.turnIndex}`} type="button"
          className={`dsv-turn-overview-turn ${active ? 'is-active' : ''} ${selectedTurn ? 'is-selected-turn' : ''} ${item.hasVisible ? '' : 'is-muted'}`}
          data-turn-index={item.turnIndex}
          data-has-visible={item.hasVisible ? 'true' : 'false'}
          data-selected-turn={selectedTurn ? 'true' : 'false'}
          data-range-min={item.minX ?? ''} data-range-max={item.maxX ?? ''}
          disabled={!item.hasVisible}
          aria-pressed={active}
          aria-label={fillTemplate(t('overview.turnAria'), { n: item.turnIndex, steps: item.stepCount, tools: item.toolCount, errors: errorCount })}
          title={item.hasVisible ? t('overlay.turnHint') : t('overlay.turnHidden')}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); if (item.hasVisible) onFocusTurn(item.turnIndex) }}
          style={{
            display: 'flex', flexDirection: 'column', gap: 4, width: '100%', textAlign: 'left',
            border: selectedTurn ? '1px solid var(--dsv-accent)' : '1px solid color-mix(in srgb, var(--dsv-border) 50%, transparent)',
            borderRadius: 10, padding: '6px 8px', color: 'var(--dsv-fg)',
            background: active ? 'color-mix(in srgb, var(--dsv-accent) 9%, transparent)' : 'color-mix(in srgb, var(--dsv-card) 55%, transparent)',
            cursor: item.hasVisible ? 'pointer' : 'default', opacity: item.hasVisible ? 1 : 0.55,
          }}>
          <span className="dsv-turn-overview-label" style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', fontSize: 12, lineHeight: '16px' }}>
            <span className="dsv-turn-overview-turn-title" style={{ fontSize: 12.5, fontWeight: 640 }}>{fillTemplate(t('overlay.turn'), { n: item.turnIndex })}</span>
            {phaseForTurn?.(item.turnIndex)?<span className="dsv-map-phase-summary" data-map-turn-phase={item.turnIndex}>{phaseForTurn(item.turnIndex)}</span>:null}
            <span className="dsv-turn-overview-meta" style={{ fontSize: 11.5, color: 'var(--dsv-fg2)' }}>{fillTemplate(t('overlay.turnMeta'), { steps: item.stepCount, tools: item.toolCount, errors: errorCount })}</span>
            {errorCount > 0 ? <span className="dsv-turn-overview-error" data-error-badge="true"
              style={{ fontSize: 11, fontWeight: 650, color: 'var(--dsv-err)', background: 'color-mix(in srgb, var(--dsv-err) 12%, transparent)', padding: '1px 6px', borderRadius: 999, lineHeight: '16px' }}>
              {fillTemplate(t('overview.errorBadge'), { n: errorCount })}
            </span> : null}
            {!item.hasVisible ? <span className="dsv-turn-overview-hidden" style={{ fontSize: 10.5, color: 'var(--dsv-fg2)' }}>{t('overlay.turnHidden')}</span> : null}
          </span>
          <span className="dsv-turn-overview-track" aria-hidden="true"
            style={{ position: 'relative', display: 'block', height: 16, borderRadius: 999, background: 'color-mix(in srgb, var(--dsv-fg2) 14%, transparent)', overflow: 'hidden' }}>
            {range ? <span className="dsv-turn-overview-range" data-turn-range="true" data-min-x={item.minX} data-max-x={item.maxX}
              style={{ position: 'absolute', top: 4, bottom: 4, left: range.left, width: range.width, borderRadius: 999, background: active ? 'var(--dsv-accent)' : 'color-mix(in srgb, var(--dsv-accent) 58%, transparent)' }}>
              <span className="dsv-overview-start-marker" data-marker="start" style={{ position: 'absolute', left: 0, top: -2, bottom: -2, width: 2, background: 'var(--dsv-fg)' }} />
              <span className="dsv-overview-end-marker" data-marker="end" style={{ position: 'absolute', right: 0, top: -2, bottom: -2, width: 2, background: 'var(--dsv-fg)' }} />
            </span> : null}
            <span className="dsv-overview-viewport" data-overview-viewport="true"
              style={{ position: 'absolute', top: 0, bottom: 0, left: vp.left, width: vp.width, border: '1.5px solid var(--dsv-accent)', borderRadius: 6, background: 'color-mix(in srgb, var(--dsv-accent) 10%, transparent)', boxSizing: 'border-box' }} />
          </span>
        </button>
      })}
    </div>
  </section>
}

interface BriefOverlayContext {
 resolution:BriefPathResolution
 nodes:FishboneNode[]
 linked:BriefLinkedReceipt[]
 autoSelected:boolean
 focusNonce:number
 relocate:()=>void
}
type OverlayViewProps=FishboneOverlayProps & {briefView?:BriefOverlayContext;localTextLevel?:SummaryLevel}

/** Keep the existing normal pane contract unchanged. A brief jump owns a
 * short-lived scope, category, selection, path and text density. The parent
 * has not consented to changing any of those persisted/shared values. */
export function FishboneOverlay(props:FishboneOverlayProps){
 return props.pathRef
  ? <TemporaryBriefOverlay key={briefPathKey(props.pathRef)} {...props} pathRef={props.pathRef}/>
  : <FishboneOverlayView {...props}/>
}

function TemporaryBriefOverlay(props:FishboneOverlayProps & {pathRef:BriefRef}){
 const {snapshot,pathRef}=props
 const authorityHeld=useMapModelHold(snapshot),modelHeld=authorityHeld&&mapHasModelShape(snapshot)
 const factsOnly=snapshot.preferences.factsOnly||snapshot.preferences.aiParticipation==='local-only'||modelHeld
 const nodes=React.useMemo(()=>buildFishbone(snapshot.journey,{factsOnly}),[snapshot.journey,factsOnly])
 const resolution=React.useMemo(()=>resolveBriefPath(snapshot.journey,nodes,pathRef),[snapshot.journey,nodes,pathRef])
 const [scope,setScope]=React.useState<TurnScope>(()=>temporaryBriefScope(resolution))
 const [filter,setFilter]=React.useState<FishboneFilter>('all')
 const [pathLevel,setPathLevel]=React.useState<SummaryLevel>('medium')
 const [textLevel,setTextLevel]=React.useState(snapshot.preferences.fishboneSummaryLevel)
 const initialPathSelection=React.useRef(resolution.nodeId??null)
 const [selection,setSelection]=React.useState<string|null>(initialPathSelection.current)
 const [userSelected,setUserSelected]=React.useState(false)
 const chooseSelection=(id:string|null)=>{setUserSelected(true);setSelection(id)}
 const [focusNonce,requestFocus]=React.useState(0)
 // A presentation preference is not a new snapshot; keep its native read identity.
 const relocate=()=>{setScope(temporaryBriefScope(resolution));setFilter('all');setPathLevel('medium');setSelection(resolution.nodeId??null);setUserSelected(false);requestFocus(n=>n+1)}
 const linked=React.useMemo(()=>briefLinkedReceipts(snapshot.journey,nodes,resolution),[snapshot.journey,nodes,resolution])
 const context={resolution,nodes,linked,autoSelected:!userSelected&&!!selection&&selection===resolution.nodeId,focusNonce,relocate}
 return <FishboneOverlayView {...props} snapshot={snapshot} localTextLevel={textLevel}
   turnScope={scope} onTurnScopeChange={setScope}
   pathLevel={pathLevel} onPathLevelChange={setPathLevel}
   selectedId={selection} initialSelectedId={initialPathSelection.current}
   onSelect={chooseSelection} filter={filter} onFilterChange={setFilter}
   onLevelChange={setTextLevel} onRevealSelected={undefined} onEvidence={undefined} briefView={context}/>
}

function BriefPathBar({context,t,onEvidence}:{context:BriefOverlayContext;t:T;onEvidence:(id:string,opts?:EvidenceOpenOptions)=>void}){
 const r=context.resolution,en=settingsLang()==='en',say=(zh:string,english:string)=>en?english:zh
 const turnLabel=say('临时查看第 '+r.turnIndex+' 轮','Temporary view · turn '+r.turnIndex)
 const missing=r.reason==='turn-unavailable'?say('这轮已不可用，未替你选择其他轮次。','This turn is unavailable; another turn was not substituted.')
  :r.reason==='ambiguous'?say('此依据有多个匹配，无法准确定位。','This reference is ambiguous and cannot be located exactly.')
  :r.reason?say('指定步骤或调用已不可用；不会定位到别的依据。','The specified action or call is unavailable. Another reference will not be substituted.')
  :r.unitId?say('已找到指定步骤，可查看其原始依据。','Exact action found; its evidence is available.')
  :say('这是轮次定位，没有代替你选择某个步骤。','Turn located; no action was selected on your behalf.')
 const node=context.nodes.find(n=>n.id===r.nodeId)
 const reviewIds=new Set(node?.errorReview?.map(i=>i.toolCallId).filter(Boolean)??[])
 return <div className="dsv-scope-notice" data-dsv-brief-route="" data-brief-route-status={r.reason??'ready'} data-brief-turn-id={r.turnId??''} data-brief-node-id={r.nodeId??''}
    role="region" aria-label={turnLabel} tabIndex={-1} data-overlay-ui>
   <strong>{turnLabel}</strong><span>{say('原选轮和分类保持；返回简报即结束这次查看。','Your original turns and filters are kept; closing returns to the brief.')}</span>
   <span role="status" data-brief-route-note="">{missing}</span>
   {r.turnId?<button type="button" className="dsv-btn" data-brief-relocate="" onClick={context.relocate}>{r.nodeId?say('定位此步骤','Locate this action'):say('定位此轮','Locate this turn')}</button>:null}
   {!r.reason&&r.unitId?r.calls.length?r.calls.map((c,i)=>{
     const role=c.tool.isError||reviewIds.has(c.id)?'error':'receipt'
     return <button key={c.id} type="button" className="dsv-btn" data-brief-call-id={c.id} onClick={()=>onEvidence(r.unitId!,{toolCallId:c.id,evidenceRole:role,evidenceToolCallIds:r.calls.map(v=>v.id)})}>
       {say(r.calls.length>1?'查看调用 '+(i+1):'查看这次调用',r.calls.length>1?'View call '+(i+1):'View this call')}
     </button>
   }):<button type="button" className="dsv-btn" data-brief-unit-evidence="" onClick={()=>onEvidence(r.unitId!)}>{say('查看步骤依据','View action evidence')}</button>:null}
   {context.linked.map((link,i)=><button type="button" className="dsv-btn" key={link.unitId+':'+link.callId} data-brief-linked-call-id={link.callId} data-brief-linked-role={link.role} onClick={()=>onEvidence(link.unitId,{toolCallId:link.callId,evidenceRole:link.role,evidenceToolCallIds:link.relatedIds})}>{link.role==='success'?say('查看确认恢复依据','View confirmed recovery evidence'):say('查看重试回执','View retry receipt')}{context.linked.length>1?' '+(i+1):''}</button>)}
 </div>
}

function FishboneOverlayView({
  snapshot, t, turnScope, onTurnScopeChange, pathLevel, onPathLevelChange, initialSelectedId, onClose, onLevelChange,
  filter: filterProp, onFilterChange, selectedId: selectedIdProp, onSelect, onEvidence, onRevealSelected,briefView,commandGrant,evidenceOwnerVisible=true,localTextLevel,
}: OverlayViewProps) {
  const { journey, preferences: prefs } = snapshot
  const authorityHeld=useMapModelHold(snapshot),modelHeld=authorityHeld&&mapHasModelShape(snapshot),readMeaning=useMapReader(snapshot,authorityHeld),decisionLines=useDecisionLines(snapshot),mapLang=settingsLang()==='en'?'en':'zh'
  const playbackActive=React.useRef(false)
  const setPlayback=React.useCallback((v:boolean)=>{playbackActive.current=v},[])
  const errorMember = useErrorMember(journey.sessionId,journey)
  const [rawScope,setScope] = useLocalRange(journey.sessionId, turnScope, onTurnScopeChange)
  const level = localTextLevel??prefs.fishboneSummaryLevel
  const [viewLevel,setViewLevel]=usePathLevel(journey.sessionId,level,pathLevel,onPathLevelChange)
  const localOnly = prefs.aiParticipation==='local-only'
  const factsOnly = prefs.factsOnly||localOnly||modelHeld

  // ---- controlled / uncontrolled filter + selection -----------------------
  const [filterState, setFilterState] = React.useState<FishboneFilter>('all')
  const [selectedState, setSelectedState] = React.useState<string | null>(initialSelectedId ?? null)
  const [expandedIds, setExpandedIds] = React.useState<Set<string>>(() => new Set())
  const filter = filterProp !== undefined ? filterProp : filterState
  const selectedId = selectedIdProp !== undefined ? selectedIdProp : selectedState

  const evidenceLease=evidenceOwnerLease(snapshot,journey.sessionId,Date.now(),evidenceOwnerVisible)
  const [evidenceTarget, setEvidenceTarget] = React.useState<(EvidenceOpenOptions & EvidenceTargetScope) | null>(null)
  const visibleEvidenceTarget=evidenceTargetActive(evidenceTarget,journey.sessionId,snapshot,evidenceLease)?evidenceTarget:null
  const evidenceOpener=React.useRef<HTMLElement|null>(null)
  const evidenceGeneration=React.useRef(0)
  const evidenceReturnPending=React.useRef<{restore:HTMLElement|null;overlayRoot:Element|null|undefined;generation:number}|null>(null)
  React.useLayoutEffect(()=>{
    if(evidenceTarget&&!visibleEvidenceTarget){
      evidenceGeneration.current++;evidenceOpener.current=null;evidenceReturnPending.current=null
      setEvidenceTarget(old=>old===evidenceTarget?null:old)
    }
  },[evidenceTarget,visibleEvidenceTarget])
  const {view,viewRef,layer,applyView,move,stepView,visibleView}=useMapCamera()
  const locateRequestedNode=React.useRef<string|null>(null)
  const previousQuery=React.useRef('')
  const [outsideTurn,setOutsideTurn]=React.useState<string|null>(null)
  // Synchronous mirror + guard: a stale confirmation prompt can never execute
  // after Esc, Cancel, a category switch, a scope change or another request.
  const outsideTurnRef=React.useRef<string|null>(null)
  const setOutside=React.useCallback((id:string|null)=>{outsideTurnRef.current=id;setOutsideTurn(id)},[])
  const clearOutside=React.useCallback(()=>{outsideTurnRef.current=null;locateRequestedNode.current=null;setOutsideTurn(null)},[])
  const noticeReturnRef=React.useRef<HTMLElement|null>(null)
  const postLocateFocusRef=React.useRef<string|null>(null)
  const captureNoticeReturn=()=>{
    const active=typeof document!=='undefined'?document.activeElement:null
    const root=typeof document!=='undefined'?document.querySelector('.dsv-overlay-root'):null
    noticeReturnRef.current=active instanceof HTMLElement&&active!==document.body&&root?.contains(active)?active:null
  }
  const cancelOutside=React.useCallback(()=>{
    const target=noticeReturnRef.current;noticeReturnRef.current=null
    clearOutside()
    if(target&&target.isConnected){try{target.focus({preventScroll:true})}catch{/* ignore */}}
  },[clearOutside])
  const cancelOutsideRef=React.useRef(cancelOutside)
  cancelOutsideRef.current=cancelOutside
  const [fitMode, setFitModeState] = React.useState(false)
  // Explicit overview session: entered ONLY by an explicit Fit whose fitted
  // scale is below the readable threshold (see fit()/shouldActivateOverview).
  // Manual zoom, drag and non-fit level/filter changes never set it.
  const [overviewActive, setOverviewActiveState] = React.useState(false)
  const [overviewNudge, setOverviewNudge] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const [focusTick, setFocusTick] = React.useState(0)
  const [viewportSize, setViewportSize] = React.useState({ w: 0, h: 0 })
  const detailSurface=graphDetailSurface(viewportSize.w,viewportSize.h)
  // Alternative presentation only. The filter/scope/selection stores and the exact result above
  // remain authoritative. No model calls, writes, or localStorage from changing this lens.
  const [modeOverride,setModeOverride]=React.useState<'list'|'graph'|null>(null)
  const listMode=(modeOverride??((viewportSize.w||((typeof window!=='undefined'&&window.innerWidth)||1024))<=520?'list':'graph'))==='list'
  const listPanel=React.useRef<HTMLDivElement|null>(null),listScroll=React.useRef(0),listQuery=React.useRef('')
  const [listLocated,setListLocated]=React.useState<{id:string;turn:number;tick:number}|null>(null)
  const [listScrollTick,setListScrollTick]=React.useState(0)
  const listPending=React.useRef<string|null>(null)
  const explicitListLocate=(id:string,turn:number)=>{listPending.current=id;setListLocated(p=>({id,turn,tick:(p?.tick??0)+1}));setListScrollTick(v=>v+1)}


  const dialogScope=React.useRef<HTMLDivElement|null>(null)
  const viewportRef = React.useRef<HTMLDivElement | null>(null)
  const detailRef = React.useRef<HTMLDivElement | null>(null)
  const fitModeRef = React.useRef(false)
  const overviewActiveRef = React.useRef(false)
  const overviewVisibleRef = React.useRef(false)
  const isEmptyRef = React.useRef(false)
  const returnBtnRef = React.useRef<HTMLButtonElement | null>(null)
  const fitBtnRef = React.useRef<HTMLButtonElement | null>(null)
  const sizeRef = React.useRef({ w: 0, h: 0 })
  const drag = React.useRef<{ pointerId: number; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null)
  const openerRef = React.useRef<HTMLElement | null>(null)
  const closeBtnRef = React.useRef<HTMLButtonElement | null>(null)
  const priorDensity=React.useRef(level)
  const prevLayoutRef = React.useRef<ReturnType<typeof buildFishboneLayout> | null>(null)
  const initializedRef = React.useRef(false)
  const pendingFocusRef = React.useRef<string | null>(null)
  const stageKeyboardFocusRef=React.useRef<string|null>(null)
  const pendingTurnRef = React.useRef<number | null>(null)
  const revealPendingRef = React.useRef<string | null>(null)
  const prevEmptyRef = React.useRef(false)
  const pendingShowAllRef = React.useRef(false)
  const pendingLocateRef = React.useRef(false)

  // ---- derived data -------------------------------------------------------
  // Strict facts-only build: drops AI roles, branch attachments, AI grouping
  // and topic resets so the panorama never displays stale AI structure.
  const stageLinks=React.useMemo(()=>acceptedStageLinks(snapshot,!factsOnly&&typeof document!=='undefined'&&document.visibilityState!=='hidden'),[snapshot,factsOnly])
  const stories=useStoryMap(snapshot,rawScope,true,mapLang,evidenceOwnerVisible)
  const storyGroups=React.useMemo(()=>filter==='all'?storyMapGroups(stories):stepRecordGroups(stories),[stories,filter])
  const nodes = React.useMemo(() => briefView?.nodes ?? (stories?buildFishbone(journey,{factsOnly,storyGroups,storyPaths:storyPaths(stories),selectedIncident:selectedId}):
     filter==='all'?buildFishbone(journey, { factsOnly,compactIncidents:true,selectedIncident:selectedId,stageLinks }):buildFishbone(journey, { factsOnly })), [journey, factsOnly,filter,selectedId,briefView?.nodes,stageLinks,stories,storyGroups])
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
  // Local "+N" expansion is only applied in the unfiltered view; a global
  // filter has its own precise result (hits + necessary ancestors).
  const extraVisibleIds = React.useMemo(
    () => (filter === 'all' ? hiddenBranchesForParents(baseVisibleIds, eligibleById, expandedIds, viewLevel, factsOnly) : new Set<string>()),
    [filter, baseVisibleIds, eligibleById, expandedIds, viewLevel, factsOnly],
  )
  const visible = React.useMemo(
    () => (extraVisibleIds.size === 0 ? filterResult.nodes : nodes.filter((n) => baseVisibleIds.has(n.id) || extraVisibleIds.has(n.id))),
    [filterResult, extraVisibleIds, nodes, baseVisibleIds],
  )
  const result=React.useMemo(()=>withExpandedMatches(filterResult,extraVisibleIds,visible),[filterResult,extraVisibleIds,visible])
  const hitSet=new Set(result.hitIds)
  const pathUnits=React.useMemo(()=>{const hits=new Set(result.hitIds);return new Set(visible.filter(n=>n.kind==='unit'&&hits.has(n.id)).flatMap(n=>n.unitIds))},[visible,result.hitIds])
  const storyHits=React.useMemo(()=>{const hits=new Set(result.hitIds);return storyVisibleUnits(visible.filter(n=>hits.has(n.id)))},[visible,result.hitIds])
  const phaseByTurn=React.useMemo(()=>{const ids=new Set(result.hitIds),m=new Map<number,ReturnType<typeof mapPhases>>;for(const p of mapPhases(visible.filter(n=>n.kind!=='unit'||ids.has(n.id)),readMeaning)){const a=m.get(p.turn)??[];a.push(p);m.set(p.turn,a)}return m},[visible,result.hitIds,readMeaning])
  const verifiedRequest=useDecisionGoal(snapshot,settingsLang()==='en'?'en':'zh')
  const request=verifiedRequest&&result.shown.some(t=>t.turnId===verifiedRequest.turnId&&t.turnIndex===verifiedRequest.turn)?verifiedRequest:undefined
  const storyRounds=React.useMemo(()=>new Map(result.shown.flatMap(t=>{
    const v=stories?.get(t.turnIndex);return v?[[t.turnIndex,storyRound(v,t,storyUnitsAt(storyHits,t.turnIndex),filter==='all'&&!briefView)] as const]:[]
  })),[stories,result.shown,storyHits,filter,briefView])
  const phaseForTurn=(index:number)=>{
    if(!stories)return turnPhaseText(phaseByTurn.get(index)??[],mapLang)
    const r=storyRounds.get(index)
    return storyReadingText(r?.outcome[0]??[...(r?.chapters.flatMap(c=>c.lines)??[]),...(r?.turnLines??[])].filter(l=>l.interpretation!=='model-proposal').sort((a,b)=>b.seq-a.seq)[0],mapLang)||''
  }
  const storyNode=(n:FishboneNode)=>{
    if(!stories||n.kind!=='unit')return
    const v=stories.get(n.turnIndex)
    return (hitSet.has(n.id)&&(storyNodeText(v,n,storyUnitsAt(storyHits,n.turnIndex),mapLang)||recordHeading(v,n.unitIds,mapLang)))||activityHeading(n.tools??[],mapLang==='en')||(mapLang==='en'?'Action records':'操作记录')
  }
  // Structural goal nodes are context anchors rather than result hits. The
  // whole scoped turn must be present; selecting a filtered hit cannot borrow
  // the latest answer. Brief-linked temporary routes remain unchanged.
  const latestTurn=journey.turns.at(-1)
  const completionGoal=filter==='all'&&!briefView&&latestTurn&&result.shown.some(t=>t.turnId===latestTurn.turnId&&t.turnIndex===latestTurn.turnIndex)?visible.find(n=>n.kind==='goal'&&!n.isActive&&n.status==='completed'&&n.turnIndex===latestTurn.turnIndex):undefined
  const storyProposalFor=(n:FishboneNode)=>hitSet.has(n.id)?storyStepTitle(stories?.get(n.turnIndex),n,storyUnitsAt(storyHits,n.turnIndex),level==='medium'?'high':level):undefined
  const completionHeadline=completionGoal?(stories?storyReadingText(storyRounds.get(completionGoal.turnIndex)?.outcome[0],mapLang):authorizedMapCompletionHeadline(snapshot,completionGoal.turnIndex,pathUnits)):undefined
  const visibleIds = React.useMemo(() => new Set(visible.map((n) => n.id)), [visible])
  const errorMode = filter === 'error'
  const glyphWidth=React.useMemo(()=>{
    const ctx=document.createElement('canvas').getContext('2d')
    if(!ctx)return
    ctx.font=STORY_STEP_FONT+'px "Segoe UI","Microsoft YaHei UI",sans-serif'
    const widths=new Map<string,number>()
    return (char:string)=>{
      let w=widths.get(char)
      if(w===undefined){w=Math.ceil(ctx.measureText(char).width);widths.set(char,w)}
      return w
    }
  },[])
  const {forks,inline}=React.useMemo(()=>storyForks(filter==='all'&&!factsOnly&&!briefView?stories:undefined,visible,hitSet),[stories,visible,hitSet,filter,factsOnly,briefView])
  const diagram=React.useMemo(()=>forks.size?visible.concat([...forks.values()].map(f=>f.node)):visible,[visible,forks])
  const storyCards=React.useMemo(()=>stories?new Map(visible.filter(n=>n.kind==='unit').map(n=>{
    const shown=storyUnitsAt(storyHits,n.turnIndex)
    const reading=n.isAi||!!storyProposalFor(n)||hitSet.has(n.id)&&!!storyNodeUpdate(stories.get(n.turnIndex),n,shown)
    const status=!!n.errorReview?.length||!!n.tools?.some(t=>[t.commandReceiptState,t.operationReceiptState].some(v=>v==='pending'||v==='failed'))
    const all=hitSet.has(n.id)?storySubsteps(stories.get(n.turnIndex),n,shown):[]
    const body=inline.get(n.id)??all
    const substeps=level==='low'?body:level==='medium'?body.slice(0,2):[]
    return [n.id,{reading,status:status||body.length>substeps.length,substeps,all,substepCount:body.length,substepHeight:storySubstepHeight(substeps,glyphWidth)}] as const
  })):undefined,[visible,stories,hitSet,storyHits,glyphWidth,level,inline])
  const layout = React.useMemo(
    () => buildFishboneLayout(nodes, diagram, { level, factsOnly, contributionIds:new Set(forks.keys()), storyCards,readableFloor: 0.6, ...(errorMode ? { errorFilter: true } : {}) }),
    [nodes, diagram, forks, level, factsOnly, errorMode,storyCards],
  )
  const receiptLeaves=React.useMemo(()=>{if(filter!=='all'||briefView)return [];const hit=new Set(result.hitIds);return layoutDelegationLeaves(visible.flatMap(n=>{if(n.kind!=='unit'||!hit.has(n.id))return [];const r=readMeaning(n);return r?.delegated?[r]:[]}),layout.boxes,layout.width,layout.height)},[filter,briefView,visible,result.hitIds,readMeaning,layout])
  const jump = selectedId && byId.get(selectedId) ? fishboneJumpTarget(byId.get(selectedId)!, journey) : undefined
  const excluded=!!selectedId&&(!unitAllowed(selectedId)||(filter!=='all'&&!visibleIds.has(selectedId)))
  const selected = selectedId && !excluded ? byId.get(selectedId) : undefined
  const selectedVisible = !!selectedId && visibleIds.has(selectedId)
  const errorScopeNodes = React.useMemo(() => {
    if (selected && !visible.some((n) => n.id === selected.id)) return [...visible, selected]
    return visible
  }, [visible, selected])
  const allErrorItems = React.useMemo(
    () => (errorMode ? errorScopeNodes.flatMap((n) => nodeErrorReviewItems(n)) : []),
    [errorMode, errorScopeNodes],
  )
  const selectedErrorItems = React.useMemo(
    () => (errorMode && selected ? nodeErrorReviewItems(selected) : []),
    [errorMode, selected],
  )
  const errorDetail = errorMode && selectedErrorItems.length > 0
  const detail = React.useMemo(
    () => (selected ? buildFishboneDetail(selected, level, factsOnly) : undefined),
    [selected, level, factsOnly],
  )
  // Zero-hit / nothing-visible state is distinct from "an anchor survived":
  // the view renders a central explanation + recovery actions instead of the
  // blank grid, and never dims the world layer globally.
  const placedVisibleCount = React.useMemo(
    () => visible.reduce((n, node) => n + (layout.boxes.has(node.id) ? 1 : 0), 0),
    [visible, layout],
  )
  const emptyState = React.useMemo(
    () => fishboneEmptyState({
      filter, hitCount: filterResult.hitCount, hasAi: filterResult.hasAi,
      factsOnly, visibleCount: placedVisibleCount,
    }),
    [filter, filterResult, factsOnly, placedVisibleCount],
  )
  const isEmpty = emptyState.isEmpty || (scoped && !result.hitCount)

  // Core's causal highlight gives both nodes and exact hot wire ids for the
  // visible subset. Defensive all-dark guard: apply dim only when the selected
  // node is visible and the highlight set is non-empty and contains it.
  const rawHighlight = React.useMemo(
    () => (selectedId ? causalHighlight(nodes, selectedId, visible) : null),
    [nodes, selectedId, visible],
  )
  const highlight = selectedVisible && rawHighlight && rawHighlight.nodes.size > 0 && rawHighlight.nodes.has(selectedId!)
    ? rawHighlight
    : null

  const turnItems = React.useMemo(
    // Under an explicit scope/category, lane counts and geometry come only from real hits. A context trunk cannot stand in for a branch hit.
    () => scoped||filter!=='all' ? buildTurnOverview(turnMatchMetrics(journey.turns,nodes,result),visible,layout.boxes,new Set(result.hitIds)) : buildTurnOverview(journey.turns,visible,layout.boxes),
    [journey.turns,nodes,result,visible,layout,scoped,filter],
  )
  const listScopeKey=scopeKey(filterResult.range)+'|'+filter+'|'+journey.sessionId
  // On returning to list restore the reader’s scroll point. Only a changed query
  // or an explicit Locate scrolls to another result; neither performs selection.
  React.useLayoutEffect(()=>{
    const el=listPanel.current;if(!listMode||!el)return
    const previous=listQuery.current,changed=previous!==listScopeKey
    const wanted=listPending.current??(changed?(selectedVisible?selectedId:filter!=='all'?result.orderedHitIds[0]:null):null)
    listQuery.current=listScopeKey;listPending.current=null
    if(wanted){const target=Array.from(el.querySelectorAll<HTMLElement>('[data-node-id]')).find(e=>e.dataset.nodeId===wanted)
      if(target){const box=el.getBoundingClientRect(),targ=target.getBoundingClientRect();el.scrollTop+=targ.top-box.top-Math.max(6,Math.min(50,el.clientHeight/5));listScroll.current=el.scrollTop;return}}
    el.scrollTop=changed?0:listScroll.current
  },[listMode,listScopeKey,listScrollTick])
  const routeStarts=React.useMemo(()=>{const first=new Map<number,FishboneNode>();for(const n of visible){if(n.kind!=='unit')continue;const prior=first.get(n.turnIndex);if(!prior||prior.isBranch&&!n.isBranch)first.set(n.turnIndex,n)}return first},[visible])
  const activeTurns = React.useMemo(
    () => activeTurnIndices(turnItems, view, viewportSize.w || 1200, viewportSize.h || 640),
    [turnItems, view, viewportSize],
  )
  // Explicit fit/overview state. The forced turn overview is shown ONLY for an
  // explicit Fit whose fitted scale is below the readable threshold on a
  // non-empty world; manual zoom, drag, filter and level changes never enter
  // it. The legacy `.is-overview` class now mirrors the actual overview only,
  // so it can never hide card text during a manual 30–59% zoom.
  const overviewActiveNow = overviewActive && fitMode && !isEmpty
  const showTurnOverview = shouldShowTurnOverview(fitMode, overviewActive, view.k, isEmpty)
  const isOverview = showTurnOverview
  const selectedTurnIndex = selected?.turnIndex
  isEmptyRef.current = isEmpty
  overviewVisibleRef.current = showTurnOverview

  // ---- latest-value refs for stable listeners / layers --------------------
  const briefAutoRef=React.useRef(false);briefAutoRef.current=briefView?.autoSelected===true
  const selectedIdRef = React.useRef(selectedId)
  selectedIdRef.current = selectedId
  const filterRef = React.useRef(filter)
  filterRef.current = filter
  const nodesRef = React.useRef(nodes)
  nodesRef.current = nodes
  const visibleRef = React.useRef(visible)
  visibleRef.current = visible
  const layoutRef = React.useRef(layout)
  layoutRef.current = layout
  const filterResultRef = React.useRef(filterResult)
  filterResultRef.current = filterResult
  const visibleIdsRef = React.useRef(visibleIds)
  visibleIdsRef.current = visibleIds
  const onCloseRef = React.useRef(onClose)
  onCloseRef.current = onClose
  const changeSelectedRef = React.useRef<(id: string | null) => void>(() => {})
  const onEvidenceRef = React.useRef(onEvidence)
  onEvidenceRef.current = onEvidence

  const setFitMode = (on: boolean) => {
    fitModeRef.current = on
    setFitModeState(on)
  }
  const setOverviewActive = (on: boolean) => {
    overviewActiveRef.current = on
    setOverviewActiveState(on)
    if (!on) setOverviewNudge(false)
  }

  const changeFilter = (next: FishboneFilter) => {
    // Facts-only disables the AI-role filters; ignore stale clicks.
    if (factsOnly && isAiRoleFilter(next)) return
    setExpandedIds(new Set())
    clearOutside()
    if (onFilterChange) onFilterChange(next)
    if (filterProp === undefined) setFilterState(next)
  }
  const [forkId,setForkId]=React.useState<string>()
  const focusFork=forkId?forks.get(forkId):undefined
  const activeFork=focusFork&&focusFork.owner===selectedId?focusFork:undefined
  const changeSelected = (next: string | null,fork?:string) => {
    setForkId(fork)
    if (onSelect) onSelect(next)
    if (selectedIdProp === undefined) setSelectedState(next)
  }
  changeSelectedRef.current = changeSelected

  const readRect = (): { width: number; height: number } | null => {
    const el = viewportRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    if (!rect || rect.width < 10 || rect.height < 10) return null
    return { width: rect.width, height: rect.height }
  }
  const readRectRef = React.useRef(readRect)
  readRectRef.current = readRect

  const focusNode = (id: string, opts: { bottomReserve?: boolean; xRatio?: number; force?: boolean } = {}) => {
    const rect = readRectRef.current()
    if (!rect) return
    const lay = layoutRef.current
    const box = lay.boxes.get(id)
    if (!box) return
    const k = readableZoom(rect.width, rect.height, lay.width, lay.height)
    // Measure the real detail card (it is rendered in the same commit) so the
    // located node always sits above it, whatever the content height is.
    const cardH = opts.bottomReserve && detailRef.current ? detailRef.current.getBoundingClientRect().height : 0
    const bottomReserve = opts.bottomReserve
      ? Math.max(16, Math.min(rect.height - 72, (cardH > 0 ? cardH + 28 : 16)))
      : 16
    const next = computeFocusView(rect.width, rect.height, box, k, { xRatio: opts.xRatio ?? 0.36, bottomReserve })
    applyView(next)
    setFitMode(false)
    setOverviewActive(false)
  }
  const focusNodeRef = React.useRef(focusNode)
  focusNodeRef.current = focusNode

  const focusLatest = (hasSelected = !!selectedIdRef.current) => {
    const vis = [...visibleRef.current].filter((n) => !n.isBranch).sort((a, b) => a.order - b.order)
    let target = vis[vis.length - 1]
    if (!target) target = visibleRef.current[visibleRef.current.length - 1]
    if (!target || !layoutRef.current.boxes.has(target.id)) return
    // Latest trunk/goal sits in the readable RIGHT zone (≈78%), so the
    // adjacent history stays visible to its left instead of leaving the right
    // half of the viewport blank. A visible selection keeps the 36% anchor.
    focusNodeRef.current(target.id, { xRatio: 0.78, bottomReserve: hasSelected })
  }
  const focusLatestRef = React.useRef(focusLatest)
  focusLatestRef.current = focusLatest

  /**
   * Move the first hit of the active filter into the readable zone (left-centre
   * 36%, above the detail card). Used after empty → non-empty transitions and
   * as the visibility-validation fallback. Returns false when there is no hit
   * (e.g. `all` with only frame nodes).
   */
  const focusFirstHit = () => {
    const lay = layoutRef.current
    const visIds = visibleIdsRef.current
    const hit = filterResultRef.current.hitIds.find((id) => visIds.has(id) && lay.boxes.has(id))
    if (hit) {
      focusNodeRef.current(hit, { xRatio: 0.36, bottomReserve: !!selectedIdRef.current })
      return true
    }
    const unit = [...visibleRef.current].filter((n) => n.kind === 'unit').sort((a, b) => a.order - b.order)
      .find((n) => lay.boxes.has(n.id))
    if (unit) {
      focusNodeRef.current(unit.id, { xRatio: 0.36, bottomReserve: !!selectedIdRef.current })
      return true
    }
    return false
  }
  const focusFirstHitRef = React.useRef(focusFirstHit)
  focusFirstHitRef.current = focusFirstHit

  const focusTurn = (turnIndex: number) => {
    const rect = readRectRef.current()
    if (!rect) return false
    const lay = layoutRef.current
    const vis = visibleRef.current
    const hitIds = new Set(filterResultRef.current.hitIds)
    // Target the turn's visible HIT units first (error filter → error nodes;
    // ruled_out → ruled-out nodes), falling back to visible units of the turn.
    let targets = vis.filter((n) => n.turnIndex === turnIndex && n.kind === 'unit' && hitIds.has(n.id) && lay.boxes.has(n.id))
    if (filterRef.current === 'all') {
      const trunk = targets.filter((n) => !n.isBranch)
      if (trunk.length > 0) targets = trunk
    }
    if (targets.length === 0) {
      const trunk = vis.filter((n) => n.turnIndex === turnIndex && n.kind === 'unit' && !n.isBranch && lay.boxes.has(n.id))
      targets = trunk.length > 0 ? trunk : vis.filter((n) => n.turnIndex === turnIndex && n.kind === 'unit' && lay.boxes.has(n.id))
    }
    if (targets.length === 0) return false
    const bounds = boundsOfBoxes(targets.map((n) => n.id), lay.boxes)
    if (!bounds) return false
    const cardH = selectedIdRef.current && detailRef.current ? detailRef.current.getBoundingClientRect().height : 0
    const reserve = selectedIdRef.current
      ? Math.max(16, Math.min(rect.height - 72, (cardH > 0 ? cardH + 28 : 16)))
      : 16
    applyView(computeTurnFocusView(rect.width, rect.height, lay.width, lay.height, bounds, reserve))
    setFitMode(false)
    setOverviewActive(false)
    return true
  }

  const fit = () => {
    const rect = readRectRef.current()
    if (!rect) return
    const lay = layoutRef.current
    // Fit the whole map into the area ABOVE the selected-detail card, so a
    // fit with a selection never hides the located node under the card.
    const selectedNow = selectedIdRef.current
    const cardH = selectedNow && detailRef.current ? detailRef.current.getBoundingClientRect().height : 0
    const bottomReserve = selectedNow
      ? Math.max(16, Math.min(rect.height - 72, (cardH > 0 ? cardH + 28 : 16)))
      : 0
    const next = computeFitView(rect.width, rect.height, lay.width, lay.height, { bottomReserve })
    applyView(next)
    // Fit is the ONLY entry into the forced turn overview: below the readable
    // threshold on a non-empty world. A fit >= 60% keeps the readable world.
    setOverviewActive(shouldActivateOverview(next.k, isEmptyRef.current))
  }

  /**
   * Post-layout visibility validation (only from the layout effect — never a
   * timer / polling loop). At least one hit / visible unit must intersect the
   * usable viewport (margins + above the detail card); if none does, move the
   * first hit once. A still-visible selected node keeps its screen position
   * unless the card/relayout pushed it out of the readable area.
   */
  const validateView = (): boolean => {
    const rect = readRectRef.current()
    const lay = layoutRef.current
    if (!rect || !lay || lay.boxes.size === 0) return false
    // An active fit/overview session intentionally shows the whole map at a
    // scale below the readable threshold; never let readability validation
    // hijack it into a focused view.
    if (fitModeRef.current && overviewActiveRef.current) return false
    const current = viewRef.current
    const selectedNow = selectedIdRef.current
    const cardH = selectedNow && detailRef.current ? detailRef.current.getBoundingClientRect().height : 0
    const reserve = selectedNow
      ? Math.max(16, Math.min(rect.height - 72, (cardH > 0 ? cardH + 28 : 16)))
      : 16
    const visIds = visibleIdsRef.current
    if (selectedNow && visIds.has(selectedNow)) {
      const box = lay.boxes.get(selectedNow)
      if (box) {
        if (boxIntersectsUsable(box, current, rect.width, rect.height, { bottomReserve: reserve })) return false
        focusNodeRef.current(selectedNow, { xRatio: 0.36, bottomReserve: true })
        return true
      }
    }
    const hitCandidates = filterResultRef.current.hitIds.filter((id) => visIds.has(id))
    const candidates = hitCandidates.length > 0
      ? hitCandidates
      : [...visibleRef.current].filter((n) => n.kind === 'unit' && !n.isBranch).sort((a, b) => a.order - b.order).map((n) => n.id)
    const choice = pickVisibleFocusTarget(candidates, lay.boxes, current, rect.width, rect.height, { bottomReserve: reserve })
    if (choice.visible) return false
    if (choice.targetId) {
      focusNodeRef.current(choice.targetId, { xRatio: 0.36, bottomReserve: !!selectedNow })
      return true
    }
    return false
  }
  const validateViewRef = React.useRef(validateView)
  validateViewRef.current = validateView

  /**
   * Leave fit/overview for a readable, interactive world at readableZoom
   * (≥86%): keep a visible selected node focused (selection preserved), else
   * focus the first hit of the active filter, else re-centre the viewport at
   * readableZoom. Always clears fitMode + overviewActive so the world becomes
   * visible, interactive and never gets pulled back into overview. Used by the
   * 「放大查看步骤」button, +/wheel-up/pinch-out, lane focus, dragging the
   * overview background, Escape, and the second click on 「适应屏幕」.
   */
  const returnToReadable = (): boolean => {
    const rect = readRectRef.current()
    const lay = layoutRef.current
    setFitMode(false)
    setOverviewActive(false)
    if (!rect || !lay) return false
    const selectedNow = selectedIdRef.current
    if (selectedNow && visibleIdsRef.current.has(selectedNow) && lay.boxes.has(selectedNow)) {
      focusNodeRef.current(selectedNow, { bottomReserve: true })
      return true
    }
    if (focusFirstHitRef.current()) return true
    const current = viewRef.current
    const k = readableZoom(rect.width, rect.height, lay.width, lay.height)
    const cx = rect.width / 2
    const cy = rect.height / 2
    const wx = (cx - current.x) / current.k
    const wy = (cy - current.y) / current.k
    applyView({ k, x: cx - wx * k, y: cy - wy * k })
    return true
  }
  const returnToReadableRef = React.useRef(returnToReadable)
  returnToReadableRef.current = returnToReadable

  const focusInitial = (preferredId?: string | null) => {
    // `null` (no pending focus) must fall back to the controlled/current
    // selection, not be treated as "focus nothing". This was the cause of the
    // panorama always jumping to the latest turn instead of the selected step.
    const id = resolveFocusTargetId(preferredId, selectedIdRef.current)
    const visibleSet = new Set(visibleRef.current.map((n) => n.id))
    const allSet = new Set(nodesRef.current.map((n) => n.id))
    const trunks = [...visibleRef.current].filter((n) => !n.isBranch).sort((a, b) => a.order - b.order).map((n) => n.id)
    const focus = chooseInitialFocus(id, visibleSet, allSet, trunks)
    const lay = layoutRef.current
    if (focus.kind === 'selected' && focus.id && lay.boxes.has(focus.id)) {
      focusNodeRef.current(focus.id, { bottomReserve: true })
    } else {
      // Hidden selection: keep it selected (hidden hint + detail stay), don't
      // dim the canvas, and present a readable view of the latest trunk.
      focusLatest(!!id && allSet.has(id))
    }
  }

  // ---- mount: opener focus + single Escape layer --------------------------
  React.useEffect(() => {
    const active = typeof document !== 'undefined' ? document.activeElement : null
    openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null
    try { closeBtnRef.current?.focus({ preventScroll: true }) } catch { closeBtnRef.current?.focus() }
    const dispose = pushEscapeLayer(() => {
      if(playbackActive.current)return
      // One Escape handles only the top layer: selection first, then the
      // explicit overview (back to the readable world), then closing the
      // overlay. No extra Escape layer is registered for overview.
      const action=nextBriefPathEscape({outside:!!outsideTurnRef.current,selected:!!selectedIdRef.current,autoSelected:briefAutoRef.current,overview:overviewVisibleRef.current})
      if(action==='cancel-locate')cancelOutsideRef.current()
      else if(action==='clear-selection')changeSelectedRef.current(null)
      else if(action==='return-overview')returnToReadableRef.current()
      else onCloseRef.current()
    }, 'fishbone-overlay')
    return () => {
      dispose()
      const opener = openerRef.current
      if (opener && opener.isConnected) {
        try { opener.focus({ preventScroll: true }) } catch { try { opener.focus() } catch { /* ignore */ } }
      }
    }
  }, [])

  // Explicit "open with this selection" request after mount: null → id.
  const prevInitialRef = React.useRef<string | null>(initialSelectedId ?? null)
  React.useEffect(() => {
    const next = initialSelectedId ?? null
    const prev = prevInitialRef.current
    prevInitialRef.current = next
    if (next && next !== prev) {
      if (selectedIdProp === undefined) setSelectedState(next)
      pendingFocusRef.current = next
      setFocusTick((x) => x + 1)
    }
  }, [initialSelectedId, selectedIdProp])

  const prevBriefFocus=React.useRef(briefView?.focusNonce??0)
  React.useEffect(()=>{
    const n=briefView?.focusNonce??0;if(n===prevBriefFocus.current)return;prevBriefFocus.current=n
    const target=briefView?.resolution;if(!target?.turnId)return
    if(target.nodeId){pendingFocusRef.current=target.nodeId;if(listMode)explicitListLocate(target.nodeId,target.turnIndex)}
    else{pendingTurnRef.current=target.turnIndex;if(listMode){const first=result.orderedHitIds.find(id=>byId.get(id)?.turnIndex===target.turnIndex);if(first)explicitListLocate(first,target.turnIndex)}}
    setFocusTick(x=>x+1)
  },[briefView?.focusNonce])

  // Drop selection only if the node vanished from the data; hidden-by-filter
  // selection is deliberately kept.
  React.useEffect(() => {
    if (selectedId && (!byId.has(selectedId)||excluded)) changeSelectedRef.current(null)
  }, [byId, selectedId, excluded])

  // Facts-only never infers AI roles: if the current filter is an AI-role
  // filter, fall back to `all` (controlled: notify the parent via
  // onFilterChange('all'); standalone: local state). The empty state also
  // offers "查看全部" for a parent that does not accept the change.
  React.useEffect(() => {
    if (prefs.factsOnly && isAiRoleFilter(filter)) changeFilter('all')
  }, [prefs.factsOnly, filter])

  // ---- initial focus + layout anchoring / refit + visibility validation ----
  React.useLayoutEffect(() => {
    const rect = readRectRef.current()
    const query=journey.sessionId+'|'+filter+'|'+scopeKey(filterResult.range),queryChanged=previousQuery.current!==query
    previousQuery.current=query
    const densityChanged=priorDensity.current!==level
    priorDensity.current=level
    const prevLayout = prevLayoutRef.current
    prevLayoutRef.current = layout
    const wasEmpty = prevEmptyRef.current
    prevEmptyRef.current = isEmpty

    if (!initializedRef.current) {
      initializedRef.current = true
      const pending = pendingFocusRef.current
      pendingFocusRef.current = null
      focusInitial(pending)
      if (!isEmpty) validateView()
      return
    }
    const pending = pendingFocusRef.current
    if (pending) {
      pendingFocusRef.current = null
      focusInitial(pending)
      if (!isEmpty) validateView()
      if(stageKeyboardFocusRef.current===pending){
        stageKeyboardFocusRef.current=null
        const target=Array.from(viewportRef.current?.querySelectorAll<HTMLElement>('[data-node-id]')??[]).find(el=>el.dataset.nodeId===pending)
        target?.focus({preventScroll:true})
      }
      return
    }
    if (isEmpty) {
      // Empty state owns the viewport (central panel); pending navigation /
      // recovery requests must not leak into the next non-empty layout.
      pendingTurnRef.current = null
      pendingShowAllRef.current = false
      pendingLocateRef.current = false
      return
    }
    if (pendingTurnRef.current !== null) {
      const turnIndex = pendingTurnRef.current
      pendingTurnRef.current = null
      focusTurn(turnIndex)
      return
    }
    // Explicit "显示所选" request: once the node is visible in the new layout,
    // locate it instead of merely preserving the old viewport center.
    const revealId = revealPendingRef.current
    if (revealId && visibleIds.has(revealId) && layout.boxes.has(revealId)) {
      revealPendingRef.current = null
      focusNodeRef.current(revealId, { bottomReserve: true })
      return
    }
    const locateNow = pendingLocateRef.current
    const showAllNow = pendingShowAllRef.current
    pendingLocateRef.current = false
    pendingShowAllRef.current = false
    if (queryChanged && !locateNow && !showAllNow && !fitModeRef.current && rect && prevLayout) {
      const view = viewRef.current, k = Math.max(.60,view.k), chosen = selectedIdRef.current
      const ids=filterResultRef.current.orderedHitIds
      const anchor= [ ...(chosen && visibleIds.has(chosen)?[chosen]:[]), ...ids ].find(id=>{
        const b=prevLayout.boxes.get(id);if(!b||!layout.boxes.has(id))return false
        const x=b.x*view.k+view.x,y=b.y*view.k+view.y
        return x>=16&&x<rect.width-16&&y>=16&&y<rect.height-32
      })
      const old=anchor&&prevLayout.boxes.get(anchor),now=anchor&&layout.boxes.get(anchor)
      if(old&&now){applyView({k,x:view.x+old.x*view.k-now.x*k,y:view.y+old.y*view.k-now.y*k});validateView();return}
      const target=ids.find(id=>layout.boxes.has(id));if(target){
        applyView(computeFocusView(rect.width,rect.height,layout.boxes.get(target)!,k,{xRatio:.36,bottomReserve:16}));return
      }
    }
    // Empty → non-empty: always exit the empty state with content in view.
    // A selection that became visible wins; otherwise the first hit is focused
    // (or latest trunk for the "show all" / "locate current" recovery actions),
    // then the readability check guarantees a hit intersects the viewport.
    if (wasEmpty) {
      // Leaving an empty state while in fit mode (e.g. 查看全部 or a filter
      // change): refit and re-evaluate fitK, so the new non-empty world shows
      // the overview (<60%) or the readable fit world (>=60%).
      if (fitModeRef.current) {
        fit()
        validateView()
        return
      }
      const selectedNow = selectedIdRef.current
      if (selectedNow && visibleIds.has(selectedNow) && layout.boxes.has(selectedNow)) {
        focusNodeRef.current(selectedNow, { bottomReserve: true })
      } else if (locateNow || (!showAllNow && filterRef.current === 'all')) {
        focusLatestRef.current(!!selectedNow)
      } else if (!focusFirstHitRef.current()) {
        focusLatestRef.current(!!selectedNow)
      }
      validateView()
      return
    }
    if (locateNow) {
      focusLatestRef.current(!!selectedIdRef.current)
      validateView()
      return
    }
    if (showAllNow) {
      if (!focusFirstHitRef.current()) focusLatestRef.current(!!selectedIdRef.current)
      validateView()
      return
    }
    // "适应屏幕" mode: every layout change (level/filter) re-fits the whole map
    // above the detail card, then still validates readability.
    if (fitModeRef.current) {
      fit()
      validateView()
      return
    }
    if (!prevLayout || prevLayout === layout || !rect) {
      validateView()
      return
    }
    const oldView = viewRef.current
    const preserveAnchor=(before:{x:number;y:number},after:{x:number;y:number})=>{
      const dx=before.x-after.x,dy=before.y-after.y
      if(dx||dy)applyView({k:oldView.k,x:oldView.x+dx*oldView.k,y:oldView.y+dy*oldView.k})
    }
    const selectedNow = selectedIdRef.current
    const oldBox = selectedNow ? prevLayout.boxes.get(selectedNow) : undefined
    const newBox = selectedNow ? layout.boxes.get(selectedNow) : undefined
    if (oldBox && newBox) {
      // Keep the selected node at the same screen position across relayouts
      // (e.g. switching density keeps the anchor in view).
      preserveAnchor(oldBox,newBox)
    } else {
      // No selected anchor. Keep a *visible node* that existed before the
      // relayout at its old screen position (nearest to the viewport centre).
      // Preserving an arbitrary world point went blank when switching from a
      // filtered error view to the full map at 132%.
      const cx = rect.width / 2
      const cy = rect.height / 2
      let anchorId: string | null = null
      let best = Infinity
      for (const [id, oldBox] of prevLayout.boxes) {
        if (!layout.boxes.has(id) || !visibleIds.has(id)) continue
        const sx = oldView.x + oldBox.x * oldView.k
        const sy = oldView.y + oldBox.y * oldView.k
        const d = Math.abs(sx - cx) + Math.abs(sy - cy) * 0.7
        if (d < best) { best = d; anchorId = id }
      }
      if (anchorId) {
        const oldBox = prevLayout.boxes.get(anchorId)!
        const newBox = layout.boxes.get(anchorId)!
        preserveAnchor(oldBox,newBox)
      } else if (prevLayout.width !== layout.width || prevLayout.height !== layout.height) {
        focusLatestRef.current(false)
      }
    }
    // Keep a fitting upper branch visible after changing density.
    if(densityChanged&&stories&&!selectedNow&&layout.boxes.size){
      const v=viewRef.current
      let top=Infinity,bottom=-Infinity
      for(const b of layout.boxes.values()){
        top=Math.min(top,(b.y-b.h/2)*v.k)
        bottom=Math.max(bottom,(b.y+b.h/2)*v.k)
      }
      if(bottom-top<=rect.height-28){
        const y=Math.min(rect.height-14-bottom,Math.max(14-top,v.y))
        if(y!==v.y)applyView({...v,y})
      }
    }
    // Final readability guard after every filter / level / factsOnly / data
    // relayout: at least one hit (or visible unit) must intersect the usable
    // viewport. Only one adjustment is made here; state changes do not retrigger
    // this effect because its deps (layout/filter/level/factsOnly/empty) stay put.
    validateView()
  }, [layout, focusTick, isEmpty, filter, level, factsOnly])

  // A user may select a node at the bottom of a small graph. The detail is
  // measured after commit; correct the camera only if that exact node would
  // be outside the remaining usable rectangle, keeping the user's zoom.
  // Do not rerun this effect on pan or ordinary polling.
  React.useLayoutEffect(()=>{
    if(listMode||showTurnOverview||!selectedId||!visibleIdsRef.current.has(selectedId))return
    const rect=readRectRef.current(),box=layoutRef.current.boxes.get(selectedId),card=detailRef.current
    if(!rect||!box||!card)return
    const cardHeight=card.getBoundingClientRect().height,reserve=Math.max(14,Math.min(rect.height-48,cardHeight+detailSurface.inset+10))
    const current=viewRef.current,spaceY=rect.height-reserve,centerX=current.x+box.x*current.k,centerY=current.y+box.y*current.k
    const halfW=box.w*current.k/2,halfH=box.h*current.k/2
    if(centerX-halfW>=6&&centerX+halfW<=rect.width-6&&centerY-halfH>=6&&centerY+halfH<=spaceY-6)return
    // Keep the user's zoom when the card fits; on a genuinely short canvas
    // it can be geometrically impossible at the prior zoom. Reduce zoom only
    // enough to fit this card above the detail (never below the readable .60).
    const fitK=Math.min((rect.width-12)/box.w,(spaceY-12)/box.h)
    const k=Math.min(current.k,Math.max(.6,fitK))
    const next=computeFocusView(rect.width,rect.height,box,k,{xRatio:.5,bottomReserve:reserve})
    if(next.k!==current.k||next.x!==current.x||next.y!==current.y)applyView(next)
  },[selectedId,listMode,showTurnOverview,viewportSize.w,viewportSize.h])

  // ---- resize: refit only in fit mode; also keep active-turn highlight fresh
  React.useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onResize = () => {
      const rect = readRectRef.current()
      if (rect && (sizeRef.current.w !== rect.width || sizeRef.current.h !== rect.height)) {
        sizeRef.current = { w: rect.width, h: rect.height }
        setViewportSize({ w: rect.width, h: rect.height })
      }
      if (fitModeRef.current) fit()
    }
    window.addEventListener('resize', onResize)
    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(onResize)
      observer.observe(el)
    }
    onResize()
    return () => {
      window.removeEventListener('resize', onResize)
      observer?.disconnect()
    }
  }, [])

  // ---- wheel zoom around pointer ------------------------------------------
  React.useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (ev: WheelEvent) => {
      // Let the detail card / hint / overlay controls scroll natively instead
      // of hijacking their wheel events into canvas zoom.
      const target = ev.target as Element | null
      if (target && typeof target.closest === 'function' && target.closest('[data-overlay-ui]')) return
      // Explicit overview: the wheel still reaches the viewport. Zoom-in intent
      // (wheel up / trackpad pinch-out, incl. ctrl+wheel) leaves the overview at
      // a readable, interactive scale. Zoom-out intent never shrinks it further
      // into an unrecoverable tiny world; it stays in overview and shows how to
      // leave. While the lanes list can still scroll in that direction, let it
      // scroll natively instead.
      if (overviewVisibleRef.current) {
        if (target && typeof target.closest === 'function') {
          const lanes = target.closest('.dsv-turn-overview-lanes') as HTMLElement | null
          if (lanes) {
            const canScrollDown = ev.deltaY > 0 && lanes.scrollTop + lanes.clientHeight < lanes.scrollHeight - 1
            const canScrollUp = ev.deltaY < 0 && lanes.scrollTop > 0
            if (canScrollDown || canScrollUp) return
          }
        }
        ev.preventDefault()
        if (ev.deltaY < 0) returnToReadableRef.current()
        else setOverviewNudge(true)
        return
      }
      ev.preventDefault()
      const rect = el.getBoundingClientRect()
      if (rect.width < 10 || rect.height < 10) return
      const factor = Math.exp(-ev.deltaY * 0.0012)
      const px = ev.clientX - rect.left
      const py = ev.clientY - rect.top
      // Manual zoom: clamped at MIN_MANUAL_ZOOM (0.60) by zoomAroundView, so it
      // never hides labels and never enters the forced overview. Any manual
      // navigation exits fit mode.
      move(zoomAroundView(visibleView(), factor, px, py),true)
      setFitMode(false)
      setOverviewActive(false)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // ---- overview focus: keyboard reachability + restoration -----------------
  // Entering the overview moves focus to the 「放大查看步骤」button so Enter /
  // Space work immediately; leaving it (when focus was on the now-unmounted
  // return button or fell back to <body>) restores focus to the 「适应屏幕」
  // button. Never steals focus from other controls (e.g. + / −).
  const prevOverviewShownRef = React.useRef(false)
  React.useEffect(() => {
    const was = prevOverviewShownRef.current
    prevOverviewShownRef.current = showTurnOverview
    if (showTurnOverview && !was) {
      const btn = returnBtnRef.current
      if (btn) {
        try { btn.focus({ preventScroll: true }) } catch { try { btn.focus() } catch { /* ignore */ } }
      }
    } else if (!showTurnOverview && was && typeof document !== 'undefined') {
      const active = document.activeElement
      if (!active || active === returnBtnRef.current || active === document.body) {
        const btn = fitBtnRef.current
        if (btn) {
          try { btn.focus({ preventScroll: true }) } catch { try { btn.focus() } catch { /* ignore */ } }
        }
      }
    }
  }, [showTurnOverview])

  // ---- controls ------------------------------------------------------------
  const zoomBy = (factor: number) => {
    const rect = readRectRef.current()
    if (!rect) return
    if (overviewVisibleRef.current) {
      // '+' / zoom-in leaves the overview for a readable hit; '−' / zoom-out
      // stays in the whole-map overview (never shrinks to an unrecoverable
      // scale) and surfaces feedback via the overview note.
      if (factor > 1) returnToReadableRef.current()
      else setOverviewNudge(true)
      return
    }
    stepView(zoomAroundView(viewRef.current, factor, rect.width / 2, rect.height / 2))
    setFitMode(false)
    setOverviewActive(false)
  }
  const fitClick = () => {
    // Fit toggles: the first click fits the whole map (entering the explicit
    // overview when fitK < 60%); clicking Fit again while already fitted /
    // overviewing returns to a readable world instead of silently re-fitting
    // to the same tiny scale.
    if (fitModeRef.current) {
      returnToReadable()
      return
    }
    setFitMode(true)
    fit()
  }
  const openEvidence = (unitId: string, opts?: EvidenceOpenOptions) => {
    if (onEvidenceRef.current) onEvidenceRef.current(unitId, opts)
    else {
      if(opts?.coordinationNoticeSeq!==undefined&&!evidenceLease)return
      const openEpoch=++evidenceGeneration.current,focused=document.activeElement
      evidenceOpener.current=focused instanceof HTMLElement?focused:null
      setEvidenceTarget({ ...(opts ?? {}), unitId,sessionId:journey.sessionId,ownerLease:evidenceLease,openEpoch })
    }
  }
  const closeEvidence=()=>{
    const restore=evidenceOpener.current,overlayRoot=viewportRef.current?.closest('.dsv-overlay-root')
    evidenceOpener.current=null;const generation=++evidenceGeneration.current
    evidenceReturnPending.current={restore,overlayRoot,generation};setEvidenceTarget(null)
  }
  React.useLayoutEffect(()=>{
    const pending=evidenceReturnPending.current;if(evidenceTarget||!pending)return
    evidenceReturnPending.current=null
    const {restore,overlayRoot,generation}=pending
    // Restore only after React committed the removal. A rapid reopen or other
    // layer must not be robbed of focus by an earlier evidence close.
    if(evidenceGeneration.current!==generation||!overlayRoot?.isConnected||overlayRoot.querySelector('.dsv-evidence-root'))return
    const target=restore?.isConnected&&overlayRoot.contains(restore)?restore:overlayRoot.querySelector<HTMLElement>('[data-dsv-brief-route]')
    if(target&&document.activeElement!==target)target.focus({preventScroll:true})
  },[evidenceTarget])
  const revealSelected = () => {
    const id = selectedIdRef.current
    if (!id) return
    revealPendingRef.current = id
    const node = nodesRef.current.find((n) => n.id === id)
    // Expanding the branch's parent locally covers density folding in both
    // the standalone fallback and a parent callback that only clears filter.
    if (onRevealSelected) {
      if (node && node.isBranch && node.attachTo) setExpandedIds((prev) => new Set(prev).add(node.attachTo!))
      onRevealSelected(id)
      return
    }
    // Local fallback for standalone/uncontrolled usage: clear the filter and
    // let the local expansion reveal a folded branch.
    if (filterRef.current !== 'all') changeFilter('all')
    if (node && node.isBranch && node.attachTo) setExpandedIds((prev) => new Set(prev).add(node.attachTo!))
  }
  // Anything that explicitly navigates out of fit mode.
  const locateSelected = () => {
    const id = selectedIdRef.current
    if(id&&visibleIds.has(id)){if(listMode)explicitListLocate(id,byId.get(id)!.turnIndex);else focusNodeRef.current(activeFork?.node.id??id,{bottomReserve:true})}
  }
  const onSetScope=(next:TurnScope)=>{clearOutside();pendingTurnRef.current=null;setScope(next)}
  const requestTurnLocate=(id:string)=>{
   locateRequestedNode.current=null
   const turn=filterResult.turns.find(t=>t.turnId===id);if(!turn)return
   if(!scopeIds.has(turn.turnIndex)||!result.hitIds.some(h=>byId.get(h)?.turnIndex===turn.turnIndex)){captureNoticeReturn();setOutside(id);return}
   clearOutside()
   if(listMode){const first=result.orderedHitIds.find(h=>byId.get(h)?.turnIndex===turn.turnIndex);if(first)explicitListLocate(first,turn.turnIndex)}
   else focusTurn(turn.turnIndex)
  }
  const expandForLocate=(id:string)=>{
   // Only the exact prompt that is still on screen may run. Any cancel, Esc,
   // filter/scope switch or newer request invalidated this id synchronously.
   if(outsideTurnRef.current!==id)return
   const turn=filterResult.turns.find(t=>t.turnId===id);if(!turn)return
   postLocateFocusRef.current=turn.turnId
   noticeReturnRef.current=null
   if(filterResult.range.mode==='selected'&&!filterResult.range.ids.includes(id))setScope({mode:'selected',ids:[...filterResult.range.ids,id].sort()})
   const nodeId=locateRequestedNode.current
   if(filter!=='all'&&(!result.counts[id]||(nodeId&&!hitSet.has(nodeId))))changeFilter('all')
   if(nodeId){const n=byId.get(nodeId);if(n?.isBranch&&n.attachTo)setExpandedIds(existing=>new Set(existing).add(n.attachTo!));pendingFocusRef.current=nodeId}
   else pendingTurnRef.current=turn.turnIndex
   if(listMode){const located=nodeId??nodes.find(n=>n.turnIndex===turn.turnIndex&&n.kind==='unit')?.id;if(located)explicitListLocate(located,turn.turnIndex)}
   clearOutside();setFocusTick(n=>n+1)
  }
  const expandExplanation = (id:string) => {
   const turn=filterResult.turns.find(t=>t.turnId===id)
   const addTurn=filterResult.range.mode==='selected'&&!filterResult.range.ids.includes(id)
   const nodeId=locateRequestedNode.current
   const clearType=filter!=='all'&&(!result.counts[id]||!!(nodeId&&!hitSet.has(nodeId)))
   return scopeLocateActionLabel({addTurn,clearType,nodeLevel:!!nodeId,scopeAll:filterResult.range.mode==='all',turnIndex:turn?.turnIndex??0},t)
  }
  const locateCurrent=()=>{
   const last=journey.turns[journey.turns.length-1];if(!last)return
   const current=nodes.find(n=>journey.activeUnitId&&n.unitIds.includes(journey.activeUnitId))??[...nodes].reverse().find(n=>n.kind==='unit'&&n.turnIndex===last.turnIndex)
   if(!scopeIds.has(last.turnIndex)||(current&&!hitSet.has(current.id))||!result.counts[last.turnId]){locateRequestedNode.current=current?.id??null;captureNoticeReturn();outsideTurnRef.current=last.turnId;setOutsideTurn(last.turnId);return}
   clearOutside()
   if(listMode){const id=current&&hitSet.has(current.id)?current.id:result.orderedHitIds.find(h=>byId.get(h)?.turnIndex===last.turnIndex);if(id)explicitListLocate(id,last.turnIndex)}
   else if(current&&visibleIds.has(current.id))focusNodeRef.current(current.id);else focusLatestRef.current()
  }

  // ---- locate confirmation copy (reason + exact effect, never silent) ------
  const outsideInfo = outsideTurn ? filterResult.turns.find(t=>t.turnId===outsideTurn) : undefined
  const outsideNodeId = locateRequestedNode.current
  const outsideAddTurn = !!outsideInfo && filterResult.range.mode==='selected' && !filterResult.range.ids.includes(outsideInfo.turnId)
  const outsideClearType = filter!=='all' && (outsideNodeId
    ? (!hitSet.has(outsideNodeId) || !(outsideInfo && result.counts[outsideInfo.turnId]))
    : !!(outsideInfo && !result.counts[outsideInfo.turnId]))
  const outsideReason: 'out-range'|'zero-hit'|'out-range-zero'|'node-outside'|'node-outside-range'|'' = !outsideInfo ? ''
    : outsideNodeId ? (outsideAddTurn ? 'node-outside-range' : (outsideClearType ? 'node-outside' : ''))
    : outsideAddTurn ? (outsideClearType ? 'out-range-zero' : 'out-range')
    : (outsideClearType ? 'zero-hit' : '')
  const outsideCategory = t('filter.'+filter)
  const outsideReasonText = scopeLocateReasonText(outsideReason,{turnIndex:outsideInfo?.turnIndex??0,category:outsideCategory},t)
  const outsideEffectText = outsideInfo ? scopeLocateEffectText({addTurn:outsideAddTurn,clearType:outsideClearType,nodeLevel:!!outsideNodeId,scopeAll:filterResult.range.mode==='all',turnIndex:outsideInfo.turnIndex,category:outsideCategory},t) : ''
  const outsideAction = outsideInfo ? scopeLocateActionLabel({addTurn:outsideAddTurn,clearType:outsideClearType,nodeLevel:!!outsideNodeId,scopeAll:filterResult.range.mode==='all',turnIndex:outsideInfo.turnIndex},t) : ''

  // After an explicit confirmation moved the viewport / list, keep keyboard
  // focus on the located turn's chip instead of dropping it to <body>.
  React.useEffect(() => {
    const id=postLocateFocusRef.current;if(!id)return
    postLocateFocusRef.current=null
    const target=Array.from(document.querySelectorAll<HTMLElement>('.dsv-overlay-root [data-turn-scope-id]')).find(e=>e.dataset.turnScopeId===id)
    if(target){try{target.focus({preventScroll:true})}catch{/* ignore */}}
  }, [focusTick, filterResult])

  // ---- drag / blank click ---------------------------------------------------
  const onPointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0) return
    const targetEl = ev.target as HTMLElement
    if (targetEl.closest('.dsv-node') || targetEl.closest('[data-overlay-ui]') || targetEl.closest('.dsv-topic-break-marker')) return
    drag.current = { pointerId: ev.pointerId, sx: ev.clientX, sy: ev.clientY, vx: viewRef.current.x, vy: viewRef.current.y, moved: false }
    try { ev.currentTarget.setPointerCapture?.(ev.pointerId) } catch { /* ignore */ }
    setDragging(true)
  }
  const onPointerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.pointerId !== ev.pointerId) return
    const dx = ev.clientX - d.sx
    const dy = ev.clientY - d.sy
    if (!d.moved && Math.abs(dx) + Math.abs(dy) > 3) {
      d.moved = true
      const start=visibleView()
      d.vx=start.x
      d.vy=start.y
      if(start!==viewRef.current)move(start)
      setFitMode(false)
      setOverviewActive(false)
      if (overviewVisibleRef.current) {
        // Dragging on the overview background must never deadlock the view
        // (the old code panned the hidden tiny world while the overview stayed
        // on top). Leave for the readable world first, then continue this same
        // drag as a normal world pan from the new readable view.
        returnToReadableRef.current()
        d.vx = viewRef.current.x
        d.vy = viewRef.current.y
        d.sx = ev.clientX
        d.sy = ev.clientY
        return
      }
    }
    if (d.moved) move({ k: viewRef.current.k, x: d.vx + dx, y: d.vy + dy })
  }
  const endDrag = (ev: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current
    if (!d || d.pointerId !== ev.pointerId) return
    drag.current = null
    if(d.moved)applyView(viewRef.current)
    setDragging(false)
    try { ev.currentTarget.releasePointerCapture?.(ev.pointerId) } catch { /* ignore */ }
    if (cancelled || d.moved) return
    const targetEl = ev.target as HTMLElement
    if (targetEl.closest('.dsv-node') || targetEl.closest('[data-overlay-ui]') || targetEl.closest('.dsv-topic-break-marker')) return
    // A plain blank click inside the overview (its background / lanes gaps)
    // must not silently drop the selection or close the overlay.
    if (overviewVisibleRef.current) return
    changeSelected(null)
  }

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const dimmed = (id: string) => !!highlight && !highlight.nodes.has(id)
  const isHotWire = (w: FishboneLayoutWire) => !!highlight && (w.to===activeFork?.node.id || highlight.wires.has(w.id) || (highlight.nodes.has(w.from) && highlight.nodes.has(w.to)))
  const isDimWire = (w: FishboneLayoutWire) => !!highlight && !isHotWire(w)
  const displayRole = selected ? (factsOnly && selected.kind === 'unit' ? 'unclassified' : selected.role) : undefined
  // `未分类` is the absence of a classification, not evidence: never chip every
  // unclassified unit (or every unit in facts-only mode) with it.
  const hideRole = !!selected && selected.kind === 'unit' && (factsOnly || selected.role === 'unclassified')
  const displayRoleText = selected && !hideRole ? (selected.role === 'waypoint' ? t('waypoint.role') : roleLabel(t, displayRole ?? selected.role)) : ''
  const coverage = coverageSummary(journey, { factsOnly })
  const selectedTitle = (selected?storyNode(selected)||phaseHeadline(readMeaning(selected),mapLang):'')||(detail ? mapStructuralTitle(selected,detail.title,t) : (selected ? mapStructuralTitle(selected,selected.title,t) : ''))
  const privateCommand=hasShellRecord(snapshot,selected)
  const foldButtons: Array<{ id: string; label: string; aria: string; expanded: boolean; style: React.CSSProperties }> = []
  if ((listMode||!isOverview) && !isEmpty && filter === 'all') {
    for (const node of visible) {
      if (node.isBranch) continue
      const box = layout.boxes.get(node.id)
      if (!box) continue
      // Counts are against the base (pre-local-expansion) visibility so an
      // expanded parent keeps a stable collapse affordance.
      const counts = foldedBranchCounts(node, byId, baseVisibleIds, viewLevel, factsOnly)
      if (counts.total <= 0) continue
      const expanded = expandedIds.has(node.id)
      const label = expanded
        ? t('fold.collapse')
        : counts.ruledOut === counts.total
          ? fillTemplate(t('fold.count'), { n: counts.total })
          : fillTemplate(t('fold.countAll'), { n: counts.total })
      const aria = expanded
        ? t('fold.collapse')
        : counts.ruledOut === counts.total
          ? fillTemplate(t('fold.aria'), { n: counts.total })
          : fillTemplate(t('fold.ariaAll'), { n: counts.total })
      foldButtons.push({
        id: node.id,
        label,
        aria,
        expanded,
        style: {
          position: 'absolute',
          left: view.x + (box.x - box.w / 2) * view.k + 6,
          top: view.y + (box.y + box.h / 2) * view.k - 1,
          zIndex: 4,
        },
      })
    }
  }

  const root = <div className="dsv-overlay-root dsv-scope" role="presentation">
    <div ref={dialogScope} className={`dsv-overlay-dialog ${listMode ? 'dsv-route-reading' : ''} ${isOverview&&!listMode ? 'is-overview' : ''}`} data-map-presentation={listMode?'list':'graph'} role="dialog" aria-modal="true" aria-label={t('overlay.title')}
      data-fit-mode={fitMode ? 'true' : 'false'}
      data-overview-active={overviewActiveNow ? 'true' : 'false'}
      data-overview-mode={showTurnOverview ? 'turns' : 'world'}>
      <style>{mapPhaseStyles}</style>{stories?<StoryMapFocus scope={dialogScope} obscured={!!visibleEvidenceTarget}/>:null}<header className="dsv-overlay-head" data-overlay-ui>
        <span className="dsv-overlay-title"><span className="dsv-map-wide-title">{t('overlay.title')}</span><span className="dsv-map-short-title">{t('map.shortTitle')}</span></span>
        <GoalReadSlot snapshot={snapshot} request={request} shown={result.shown} enabled={!prefs.factsOnly&&!prefs.paused&&prefs.firstRunNoticeAck&&!snapshot.hostCapabilityWarning} mode="panorama" lang={mapLang}/>
        <span className="dsv-spacer" />
        <PlaybackControl snapshot={snapshot} t={t} onActiveChange={setPlayback}/>
        <div role="group" className="dsv-map-switch" aria-label={t('map.mode')}>
          <button type="button" data-map-mode="list" aria-pressed={listMode} onClick={()=>setModeOverride('list')}>{t('map.list')}</button>
          <button type="button" data-map-mode="graph" aria-pressed={!listMode} onClick={()=>setModeOverride('graph')}>{t('map.graph')}</button>
        </div>
        <span className="dsv-muted" style={{ fontSize: 11 }}>{clock(snapshot.serverNow)}</span>
        <button ref={closeBtnRef} type="button" className="dsv-iconbtn" aria-label={t('close')} title={t('close')} onClick={onClose}>×</button>
      </header>
      <div className="dsv-overlay-controls" data-overlay-ui>
        <MapFilterBar key={journey.sessionId} result={result} lang={mapLang} t={t} onReset={()=>{onSetScope(ALL_TURNS);changeFilter('all')}}>{dismiss=><>
        <FishboneChips pathLevel={viewLevel} onPathLevelChange={prefs.factsOnly?undefined:v=>{setExpandedIds(new Set());setViewLevel(v)}} filter={filter} onChange={(f) => changeFilter(f)} t={t} factsOnly={prefs.factsOnly} localOnly={localOnly} modelHeld={modelHeld} />
        <TurnScopeRow result={result} active={listMode?new Set(listLocated&&visibleIds.has(listLocated.id)?[listLocated.turn]:[]):activeTurns} t={t} set={onSetScope} onReset={()=>{onSetScope(ALL_TURNS);changeFilter('all')}} locate={id=>{dismiss();requestTurnLocate(id)}} />
      </>}</MapFilterBar>
        {filter !== 'all' && (!errorMode || filterResult.hitCount>0) ? <span className="dsv-overlay-filter-count dsv-muted" role="status" style={{ whiteSpace: 'normal' }}>
          {fillTemplate(t(errorMode ? 'errorReview.cardCount' : 'filter.hitCount'), { n: filterResult.hitCount })}
        </span> : null}
        <LevelSelector level={level} onChange={(lv) => onLevelChange(lv)} t={t} textOnly />
        <div className="dsv-zoom">
          {!listMode?<>
          <button type="button" className="dsv-btn" data-zoom-step="out" onClick={() => zoomBy(1 / 1.18)} title={t('zoomOut')} aria-label={t('zoomOut')}>−</button>
          <span className="dsv-zoom-read" aria-live="polite" data-zoom-read>{Math.round(view.k * 100)}%</span>
          <button type="button" className="dsv-btn" data-zoom-step="in" onClick={() => zoomBy(1.18)} title={t('zoomIn')} aria-label={t('zoomIn')}>+</button>
          <button ref={fitBtnRef} type="button" className={`dsv-btn ${fitMode ? 'is-on' : ''}`} aria-pressed={fitMode} data-overview-fit="true" data-fit-mode={fitMode ? 'true' : 'false'} onClick={fitClick}>{t('fit')}</button></>:null}
          <button type="button" className="dsv-btn dsv-locate-btn" onClick={locateCurrent} title={t('overlay.locateCurrent')} aria-label={t('overlay.locateCurrent')}>{t('overlay.locateCurrent')}</button>
        </div>
      </div>
      {!isEmpty&&!listMode&&filter==='all'&&!briefView&&viewportSize.w>=650?stories?<StoryMapReader panorama selectedId={selectedId} goalInHeader={journey.turnActive&&!journey.catchUp?request?.turnId:undefined} snapshot={snapshot} stories={stories} turns={result.shown} nodes={visible} hits={hitSet} lang={mapLang} level={viewLevel} t={t} onEvidence={openEvidence} onNode={id=>{if(!visibleIds.has(id)||!layout.boxes.has(id))return;changeSelected(id);pendingFocusRef.current=id;stageKeyboardFocusRef.current=id;setFocusTick(n=>n+1)}}/>:<DecisionMap snapshot={snapshot} turns={phaseByTurn} lang={mapLang} lines={decisionLines} level={viewLevel} onSelect={id=>{if(!hitSet.has(id)||!visibleIds.has(id)||!layout.boxes.has(id))return; changeSelected(id);pendingFocusRef.current=id;stageKeyboardFocusRef.current=id;setFocusTick(n=>n+1)}} report={journey.turnActive&&journey.turns.at(-1)?<MapStageTrail lead s={snapshot} turn={journey.turns.at(-1)!.turnIndex} units={pathUnits} t={t} lang={mapLang} onReceipt={openEvidence}/>:null}/>:null}
      {errorMode && !isEmpty ? <div className="dsv-overlay-error-bar" data-overlay-ui>
        <ErrorReviewHeading nodes={visible} t={t} variant="overlay" />
        <span className="dsv-error-explain">{t('errorReview.explain')}</span>
      </div> : null}
      {briefView?<BriefPathBar context={briefView} t={t} onEvidence={openEvidence}/>:null}
      
      {prefs.factsOnly && scoped?<span className="dsv-scope-facts-note">{t('scope.facts')}</span>:null}
      {outsideInfo?<div className="dsv-scope-notice" role="group" aria-label={t('scope.noticeLabel')} data-locate-outside data-locate-reason={outsideReason||'unknown'} data-locate-for={outsideInfo.turnId}>
       <span role="status" data-locate-reason-text>{outsideReasonText}</span>
       {outsideEffectText?<span data-locate-effect>{outsideEffectText}</span>:null}
       <button type="button" className="dsv-btn" data-expand-for-locate onClick={()=>expandForLocate(outsideInfo.turnId)}>{outsideAction||expandExplanation(outsideInfo.turnId)}</button>
       <button type="button" className="dsv-btn is-quiet" data-cancel-locate onClick={()=>cancelOutside()}>{t('scope.cancelLocate')}</button>
      </div>:null}
      <div ref={viewportRef}
        className={`dsv-overlay-viewport ${dragging ? 'is-dragging' : ''} ${isOverview ? 'is-overview' : ''} ${showTurnOverview ? 'is-turn-overview' : ''} ${isEmpty ? 'is-empty' : ''}`}
        data-overview={showTurnOverview ? 'true' : 'false'}
        data-overview-active={overviewActiveNow ? 'true' : 'false'}
        data-view-k={view.k.toFixed(4)}
        data-view-x={view.x.toFixed(2)}
        data-view-y={view.y.toFixed(2)}
        data-semantic-zoom={showTurnOverview||view.k<.84?'stage':view.k>=1.14?'detail':'action'} data-detail-density={!showTurnOverview && view.k < .84 ? 'compact' : 'full'}
        data-empty={isEmpty ? 'true' : 'false'}
        data-empty-filter={isEmpty ? filter : undefined}
        style={isEmpty ? { backgroundImage: 'none', cursor: 'default' } : (showTurnOverview ? { backgroundImage: 'none' } : undefined)}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={(e) => endDrag(e, false)} onPointerCancel={(e) => endDrag(e, true)} onLostPointerCapture={e=>endDrag(e,true)}>
        <div ref={layer} style={listMode?{display:'contents'}:{position:'absolute',inset:0,transformOrigin:'0 0'}} >
        {listMode?<div className="dsv-world dsv-route-index" data-overlay-ui data-map-lanes role="region" aria-label={t('map.route')}
          ref={listPanel} onScroll={e=>{listScroll.current=e.currentTarget.scrollTop}}>{!isEmpty?
            <TurnRouteList substeps={n=>storyCards?.get(n.id)?.all} storyNode={stories?storyNode:undefined} storyProposal={stories?storyProposalFor:undefined} readMeaning={readMeaning} phaseForTurn={phaseForTurn} terminalCompletion={completionHeadline&&completionGoal?{nodeId:completionGoal.id,text:completionHeadline}:undefined} mapLang={mapLang} result={result} nodes={visible} selected={selectedId} located={listLocated?.id} factsOnly={factsOnly} level={level} t={t}
             filter={filter} onSelect={id=>changeSelected(selectedId===id?null:id)} folds={foldButtons} onFold={toggleExpanded}/>:null}</div>:
        <div className="dsv-world" aria-hidden={isEmpty || showTurnOverview ? true : undefined}
          data-view-k={view.k.toFixed(4)} data-view-x={view.x.toFixed(2)} data-view-y={view.y.toFixed(2)}
          style={{ '--dsv-map-title-size': mapTitleSize(view.k) + 'px', '--dsv-map-status-size': Math.max(11.5, 11.5 / Math.max(.60, view.k)) + 'px', width: layout.width, height: layout.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, visibility: isEmpty || showTurnOverview ? 'hidden' : undefined } as React.CSSProperties}>
          <svg className="dsv-world-svg" width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true">
            {receiptLeaves.map(x=><path key={'receipt:'+x.r.call} d={x.wire} data-p027-receipt-wire={x.r.call} className="dsv-p027-receipt-wire" fill="none"/>)}
            {layout.wires.filter(w=>{if(!scoped||forks.has(w.to))return true;const a=byId.get(w.from),b=byId.get(w.to);return !!a&&!!b&&!gapSeparates(result.gaps,a.turnIndex,b.turnIndex)&&(!b.isBranch||!b.attachTo||b.attachTo===w.from)}).map((w) => <path key={w.id} d={w.d} data-wire-kind={w.kind} data-wire-origin={w.kind==='branch'?(forks.get(w.to)?.node.attachmentOrigin??byId.get(w.to)?.attachmentOrigin??'layout'):(byId.get(w.from)?.role==='unclassified'||byId.get(w.to)?.role==='unclassified'?'chronology':'axis')}
              data-wire-hot={isHotWire(w) ? 'true' : 'false'} data-wire-dim={isDimWire(w) ? 'true' : 'false'}
              className={`dsv-wire ${w.cls} ${isDimWire(w) ? 'is-dim' : ''} ${isHotWire(w) ? 'is-hot' : ''}`} />)}
          </svg>
          {layout.breaks.filter((br) => br.kind === 'topic_reset').map((br) => (
            <span key={br.id} className="dsv-topic-break-marker" data-break-for={br.to}
              style={{ position: 'absolute', left: br.x, top: br.y, transform: 'translate(-50%, -50%)', pointerEvents: 'none' }} aria-hidden="true">
              <span className="dsv-topic-break-rule" />
              <span className="dsv-topic-break-text">{t('topicBreak')}</span>
            </span>
          ))}
          {!isEmpty&&!showTurnOverview&&viewportSize.w>=570?result.shown.map(tr=>{
            const first=routeStarts.get(tr.turnIndex),box=first&&layout.boxes.get(first.id)
            return box?<span key={tr.turnId} aria-hidden="true" data-map-turn-marker={tr.turnId} className="dsv-map-turn-marker" style={{left:box.x-box.w/2,top:Math.max(0,box.y-box.h/2-22)}}>{fillTemplate(t('map.turn'),{n:tr.turnIndex})}</span>:null
          }):null}
          {visible.map((node) => {
            const box = layout.boxes.get(node.id)
            if (!box) return null
            const pres = fishboneNodePresentation(node, level, factsOnly)
            const errorItems = errorMode ? nodeErrorReviewItems(node) : undefined
            return <OverlayNode substepCount={storyCards?.get(node.id)?.substepCount} substepHeight={storyCards?.get(node.id)?.substepHeight} substeps={storyCards?.get(node.id)?.substeps} zoom={view.k} storyLabel={storyNode(node)} storyProposal={storyProposalFor(node)} storyNote={snapshot.preferences.aiParticipation!=='full'&&hitSet.has(node.id)?storyNodeUpdate(stories?.get(node.turnIndex),node,storyUnitsAt(storyHits,node.turnIndex))?.text:undefined} projection={!stories&&hitSet.has(node.id)?actionStage(readMeaning(node),mapLang,decisionLines,snapshot):undefined} turnSummary={node.kind==='waypoint'&&filter==='all'?phaseForTurn(node.turnIndex):undefined} completionHeadline={completionGoal?.id===node.id?completionHeadline:undefined} reading={readMeaning(node)} tier={view.k<.84?'stage':view.k>=1.14?'detail':'action'} showClassification={filter!=='all'} resultKind={hitSet.has(node.id)?'hit':'context'} resultTurnId={scopeIds.get(node.turnIndex)} key={node.id} node={node} box={box} pres={pres}
              selected={!activeFork&&selectedId === node.id} dimmed={dimmed(node.id)} factsOnly={factsOnly} level={level} t={t}
              highlightActive={!!highlight} errorMode={errorMode} errorItems={errorItems} allErrorItems={allErrorItems}
              onSelect={(id) => changeSelected(selectedId === id ? null : id)} />
          })}
          {[...forks.values()].map(({node,owner,line})=>{
            const box=layout.boxes.get(node.id)!
            return <button type="button" key={node.id} data-overlay-ui data-story-fork={node.role}
              className="dsv-story-fork" aria-pressed={activeFork?.node.id===node.id} title={line.text}
              style={{left:box.x-box.w/2,top:box.y-box.h/2,width:box.w,height:box.h}}
              onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();activeFork?.node.id===node.id?changeSelected(null):changeSelected(owner,node.id)}}>
              <small>{roleLabel(t,node.role)} · #{line.focusSeq??line.seq}</small>
              <strong dir="auto">{line.heading}</strong>
            </button>
          })}
          {receiptLeaves.map(({r,scope,box,more})=><button key={r.call} type="button" className="dsv-p027-canvas-leaf" data-p027-receipt-leaf={r.call} data-p027-receipt-owner={scope} data-p027-receipt-state={r.state} data-overlay-ui
            style={{position:'absolute',left:box.x-box.w/2,top:box.y-box.h/2,width:box.w,height:box.h}}
            onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();openEvidence(r.owner,{toolCallId:r.call,...(r.state==='waiting'?{}:{evidenceRole:'receipt'}),evidenceToolCallIds:[r.call]})}}
            title={(mapLang==='en'?'Open this delegated call: ':'查看这项分工的调用记录：')+meaningText(r.outcome,mapLang)}>
            <small><span aria-hidden="true">{r.state==='waiting'?'◷':'✓'}</span>{mapLang==='en'?'Delegated call':'分工记录'}{more>0?(mapLang==='en'?' · selected records':' · 节选'):''}</small>
            <strong>{meaningText(r.outcome,mapLang)}</strong>
          </button>)}
        </div>}
        {/* Folded ruled-out counts stay clickable on the canvas (non-overview). */}
        {!listMode&&foldButtons.map((b) => <button key={b.id} type="button" className={`dsv-fish-foldbtn dsv-node-foldbtn ${b.expanded ? 'is-expanded' : ''}`} data-overlay-ui
          style={b.style} aria-label={b.aria} aria-expanded={b.expanded}
          title={`${b.aria} · ${b.expanded ? t('filter.all') : t('filter.ruled_out')}`}
          onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); toggleExpanded(b.id) }}>
          {b.label}
        </button>)}
        </div>
        {selected && !selectedVisible ? <div className="dsv-hiddenhint dsv-overlay-hiddenhint" role="status" data-overlay-ui
          style={{
            position: 'absolute', top: 8, left: '50%', transform: 'translateX(-50%)', zIndex: 8,
            display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, maxWidth: 'calc(100% - 24px)',
            padding: '6px 10px', borderRadius: 10, background: 'var(--dsv-overlay)',
            border: '1px solid color-mix(in srgb, var(--dsv-border) 55%, transparent)',
            boxShadow: '0 6px 20px color-mix(in srgb, var(--dsv-fg) 14%, transparent)', fontSize: 11, lineHeight: 1.5, color: 'var(--dsv-fg)', whiteSpace: 'normal',
          }}>
          <span>{t('overlay.hidden.text')}</span>
          <button type="button" className="dsv-btn is-primary dsv-hiddenhint-btn" onClick={revealSelected}>{t('overlay.reveal')}</button>
        </div> : null}
        {!listMode&&showTurnOverview ? <TurnOverviewPanel items={turnItems} view={view} viewportSize={viewportSize} phaseForTurn={phaseForTurn}
          activeTurns={activeTurns} selectedTurnIndex={selectedTurnIndex} worldWidth={layout.width}
          onFocusTurn={(turnIndex) => { focusTurn(turnIndex) }}
          onReturn={() => { returnToReadableRef.current() }}
          nudge={overviewNudge} returnBtnRef={returnBtnRef} t={t} /> : null}
        {scoped&&!result.hitCount?<ScopedEmpty result={result} t={t} category={t('filter.'+filter)} onTypes={()=>changeFilter('all')} onTurns={()=>onSetScope(ALL_TURNS)} overlay/>:isEmpty ? <FishboneEmptyPanel variant="overlay" state={emptyState} t={t} localOnly={localOnly&&!prefs.factsOnly} modelHeld={modelHeld&&!prefs.factsOnly} 
          onShowAll={() => { pendingShowAllRef.current = true; changeFilter('all') }}
          onLocateCurrent={locateCurrent} /> : null}
        {selected && detail ? <div ref={detailRef} className="dsv-card dsv-detail-card" data-overlay-ui data-graph-detail-docked={!listMode&&detailSurface.compact?'true':undefined} style={{
          position:'absolute',left:listMode?16:detailSurface.inset,bottom:listMode?16:detailSurface.inset,zIndex:6,
          maxWidth:!listMode&&detailSurface.compact?'calc(100% - 16px)':'min(460px, calc(100% - 32px))',
          ...(!listMode&&detailSurface.compact?{width:'calc(100% - 16px)'}:{}),
          ...(!listMode&&detailSurface.maxHeight!==undefined?{maxHeight:'min(46vh, '+detailSurface.maxHeight+'px)'}:{}),
          boxShadow:'0 8px 28px color-mix(in srgb, var(--dsw-alias-label-primary) 16%, transparent)'
        }}
          onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
          <div className="dsv-card-top">
            {activeFork?<span className="dsv-role">{roleLabel(t,activeFork.node.role)}</span>:displayRoleText ? <span className={`dsv-role ${roleClass(displayRole ?? selected.role)}`}>{displayRoleText}</span> : null}
            <span className="dsv-spacer" />
            <button type="button" className="dsv-btn is-quiet" onClick={() => changeSelected(null)}>{t('selection.clear')}</button>
            {selectedVisible ? <button type="button" className="dsv-btn is-quiet dsv-locate-selected-btn" onClick={locateSelected} title={t('selection.locate')}>{t('selection.locate')}</button> : null}
          </div>
          {stories?<StoryNodeRecord focusLine={activeFork?.line} includeTurnText={filter==='all'&&!briefView} stories={stories} node={selected} snapshot={snapshot} units={storyUnitsAt(storyHits,selected.turnIndex)} lang={mapLang} t={t} onEvidence={openEvidence} grant={commandGrant}/>:null}
          {stories?null:<ReadingDetail reading={readMeaning(selected)} snapshot={snapshot} lang={mapLang} grant={commandGrant} onEvidence={openEvidence}/>}
        {stories?null:completionHeadline&&completionGoal?.id===selected.id&&selectedVisible?<MapStageTrail lead s={snapshot} turn={selected.turnIndex} units={pathUnits} t={t} lang={mapLang} onReceipt={openEvidence}/>:filter==='all'&&hitSet.has(selected.id)&&level!=='extreme'?<MapStageTrail s={snapshot} turn={selected.turnIndex} units={pathUnits} anchor={selected.unitIds} t={t} lang={mapLang} onReceipt={openEvidence}/>:null}
          {selected.attachmentOrigin?<div className="dsv-route-provenance" data-route-link-source={selected.attachmentOrigin}>{t(selected.attachmentOrigin==='ai-reference'?'map.aiLink':'map.layoutLink')}</div>:null}
          {selected.tools?.some(x=>x.category==='subagent')?<div className="dsv-route-provenance" data-recorded-delegation="">{t('map.delegation')}</div>:null}
          {errorDetail
            ? <>
              <ErrorReviewDetailList {...errorMember} items={selectedErrorItems} allItems={allErrorItems} t={t} factsOnly={factsOnly} onEvidence={openEvidence} />
              {jump ? <div className="dsv-detail-actions">
                <JumpButton sessionId={journey.sessionId} turn={jump.turn} step={jump.step} seq={jump.seq} callId={jump.callId} label={fillTemplate(t('errorReview.jumpTurn'), { n: jump.turn })} t={t} quiet
                  onResult={(ok) => { if (ok) onCloseRef.current?.() }} />
              </div> : null}
            </>
            : <>
              <div className="dsv-strong" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>{stories?'':selectedTitle}</div>
              {!hasFullNodeReading(stories,selected,snapshot,storyUnitsAt(storyHits,selected.turnIndex))&&!privateCommand&&detail.facts.length > 0 ? <div className="dsv-node-facts dsv-detail-facts">{detail.facts.map((f, i) => <span key={i} className="dsv-node-fact">{f}</span>)}</div> : null}
              {!stories&&!privateCommand&&detail.subtitle ? <div className="dsv-detail-sub">{detail.subtitle}</div> : null}
              {!hasFullNodeReading(stories,selected,snapshot,storyUnitsAt(storyHits,selected.turnIndex))&&detail.meta.length > 0 ? <div className="dsv-detail-sub">{detail.meta.join(' · ')}</div> : null}
              {!stories&&!privateCommand&&detail.points.length > 0 ? <div className="dsv-detail-bullets">{detail.points.map((b, i) => <div key={i} className="dsv-detail-bullet">· {b}</div>)}</div> : null}
              {!stories&&!privateCommand&&detail.members.length > 1 ? <div className="dsv-detail-members" aria-label={`含 ${detail.members.length} 小步`}>
                {detail.members.map((m) => <div key={m.unitId} className="dsv-detail-member">
                  <span className="dsv-muted">{m.statusLabel || m.status}</span>
                  <span className="dsv-strong" style={{ fontSize: 11, overflowWrap: 'anywhere' }}>{m.title || m.factTitle}</span>
                  {m.errorCount > 0 ? <span className="dsv-badge is-error">报错 {m.errorCount}</span> : null}
                </div>)}
              </div> : null}
              {!hasFullNodeReading(stories,selected,snapshot,storyUnitsAt(storyHits,selected.turnIndex))&&!privateCommand?<DetailTools detail={detail} t={t}/>:null}
              {!stories&&!factsOnly && detail.reason ? <div className="dsv-reason">归类依据（AI 解读）：{detail.reason}</div> : null}
              {selected.badges.length > 0 ? <div className="dsv-badges">{selected.badges.map((b, i) => <span key={i} className="dsv-badge is-compact">{b}</span>)}</div> : null}
              {(selected.unitIds.length > 0 || jump) ? <div className="dsv-detail-actions">
                {!hasFullNodeReading(stories,selected,snapshot,storyUnitsAt(storyHits,selected.turnIndex))&&selected.unitIds.length === 1 ? <button type="button" className="dsv-btn" onClick={() => openEvidence(selected.unitIds[0])}>{t('evidence.view')}</button> : null}
                {!hasFullNodeReading(stories,selected,snapshot,storyUnitsAt(storyHits,selected.turnIndex))&&selected.unitIds.length > 1 ? selected.unitIds.map((uid, i) => <button type="button" className="dsv-btn" key={uid} onClick={() => openEvidence(uid)} title={fillTemplate(t('evidence.viewStep'), { n: i + 1 })}>{fillTemplate(t('evidence.viewStep'), { n: i + 1 })}</button>) : null}
                {jump ? <JumpButton sessionId={journey.sessionId} turn={jump.turn} step={jump.step} seq={jump.seq} callId={jump.callId} label={jump.callId?(mapLang==='en'?'Locate in chat #':'在对话中定位 #')+jump.seq:t('jumpChat')} t={t} quiet
                  onResult={(ok) => { if (ok) onCloseRef.current?.() }} /> : null}
              </div> : null}
            </>}
        </div> : null}
      </div>
      <footer className="dsv-overlay-legend">
        <span data-route-explainer="">{showTurnOverview ? t(overviewNudge ? 'overview.stayNote' : 'overlay.overviewNote') : t('map.axisMeaning')}</span>
        {coverage.state === 'partial' ? <span role="status" data-coverage-partial="true">{t('coverage.partial')}</span> : null}
        <span className="dsv-spacer" />
        <span>{t('map.timeAxis')}</span>{!factsOnly?<span>{t('map.aiRoutePrefix')}{t('legend.spine')}</span>:null}
        {factsOnly?<span>{t('map.fact')}</span>:<><span>{t('legend.support')}</span>
        <span>{t('legend.ruled_out')}</span>
        <span>{t('legend.detour')}</span>
        <span>{t('legend.tangent')}</span></>}
        <span>{t('legend.waypoint')}</span>
      </footer>
    </div>
    {visibleEvidenceTarget ? <EvidenceDrawer key={visibleEvidenceTarget.openEpoch} ownerLease={visibleEvidenceTarget.ownerLease} noticeSnapshot={snapshot} sessionId={journey.sessionId} unitId={visibleEvidenceTarget.unitId} factsOnly={factsOnly||authorityHeld} mode="sheet" t={t}
      focusToolCallId={visibleEvidenceTarget.toolCallId} focusRole={visibleEvidenceTarget.evidenceRole} focusCoordinationNoticeSeq={visibleEvidenceTarget.coordinationNoticeSeq}
      evidenceToolCallIds={visibleEvidenceTarget.evidenceToolCallIds}
      onClose={closeEvidence} onChatJump={()=>onCloseRef.current()} /> : null}
  </div>
  return ReactDOM.createPortal(root, document.body)
}
