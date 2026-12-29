import {activityHeading} from '../../core/story/activity.ts'
import {storyReadingEnabled} from '../storyPreview.ts'
import * as React from 'react'
import {CommandDisclosure,type CommandScope,type CommandGrant} from './CommandDisclosure.tsx'
import {scopedCommandRef,hideLegacyCommandArgs} from '../commandScope.ts'
import {settingsLang} from './settingsStrings.ts'
import {ChildProgress} from './ChildProgress.tsx'
import {TaskBriefCard,r12BriefCopy} from './TaskBriefCard.tsx'
import type {BriefRef} from '../../core/taskBrief.ts'
import type {EvidenceOpenOptions} from './EvidenceDrawer.tsx'
import type {
  IntentUnit, PluginPreferences, ProcessAlert, SessionJourney, SnapshotResponse, SummaryLevel, TurnJourney, UnitBranchRole,
} from '../../core/types.ts'
import { basename } from '../../core/facts.ts'
import { roleClass, roleLabel, timeRange, TurnOutcome, JumpButton, clock, type T } from './parts.tsx'
import { AlertRow } from './parts.tsx'
import {historyReadings} from '../acceptedUnitReading.ts'
import {acceptedStageLinks} from '../acceptedStageLinks.ts'
import {stageGoalSeqs} from '../../core/presentationStages.ts'
import { WaypointCard } from './WaypointCard.tsx'
import { formatSummaryOrigin } from '../provenance.ts'
import { journeyMarkdown } from '../../core/markdown.ts'
import { factLines } from '../../core/summarizer/observations.ts'
import { coverageSummary } from '../../core/displayNarrative.ts'
import {
  activeFocusView, completedResultCard, groupDensityView, groupUnitsForLive, isUnitOpen, liveAlerts, liveGroupKey,
  liveUnitKey, unitDensityView, unitDetailView, visibleAlertsForLive, visibleUnitsForLevel,
  effectiveGroupOpen, effectiveUnitOpen, toggleGroupOpen, toggleUnitOpen,
  type ActiveFocusView, type CompletedResultCard, type GroupDensityView, type LiveUnitGroup, type UnitDensityView,
  type UnitDetailTool, type UnitDetailView,
} from '../../core/liveView.ts'

/**
 * True only for an unresolved confirmation on the *active* turn. Historical
 * `hasUserWait` never becomes a current "需要你确认" prompt.
 */
function unitNeedsConfirm(journey: SessionJourney, unit: IntentUnit): boolean {
  if (journey.turnActive !== true || !journey.pendingConfirmation) return false
  if (unit.unitId === journey.activeUnitId) return true
  if (isUnitOpen(unit) && unit.status === 'waiting_user') return true
  return (unit.tools ?? []).some((tool) => tool.endedAt === undefined && tool.intentCategory === 'ask_user')
}

function groupNeedsConfirm(journey: SessionJourney, group: LiveUnitGroup): boolean {
  if (journey.turnActive !== true || !journey.pendingConfirmation) return false
  return group.units.some((unit) => unitNeedsConfirm(journey, unit))
}

interface UnitCardProps {
  commandGrant?:CommandGrant
  unit: IntentUnit
  turn: TurnJourney
  journey: SessionJourney
  level: SummaryLevel
  factsOnly: boolean
  now: number
  t: T
  expanded: boolean
  pendingNow: boolean
  pendingLabel?: string
  onToggle: () => void
  onEvidence: (unitId: string) => void
}

/** Keep AI behaviour classifications separate from tool errors. */
function liveRoleText(t: T, role: UnitBranchRole): string {
  return role === 'detour' ? 'AI 其他尝试' : roleLabel(t, role)
}

/** Manual-expanded tool line: the only place parameters / raw results render. */
function DetailToolLine({tool,protectedArguments,commandScope,commandGrant}:{tool:UnitDetailTool;protectedArguments:boolean;commandScope?:CommandScope;commandGrant?:CommandGrant}) {
  return <div className={`dsv-tool is-${tool.state} ${tool.state === 'error' ? 'is-error' : ''}`} data-tool-id={tool.toolCallId} data-tool-state={tool.state}>
    <span className="dsv-tool-icon" aria-hidden="true">{tool.glyph}</span>
    <div className="dsv-tool-main">
      <div className="dsv-tool-title">
        <span className="dsv-tool-action">{tool.actionLabelZh}</span>
        <span className="dsv-tool-cat">{tool.categoryLabel}</span>
        <span className={`dsv-tool-state is-${tool.state}`}>{tool.statusText}</span>
        <span className="dsv-tool-duration">{tool.durationText}</span>
      </div>
      {(!protectedArguments&&tool.targetText) || tool.flags.length > 0 ? <div className="dsv-tool-sub">
        {!protectedArguments&&tool.targetText ? <span className="dsv-tool-target">{tool.targetText}</span> : null}
        {tool.flags.map((flag) => <span className="dsv-tool-flag" key={flag}>{flag}</span>)}
      </div> : null}
      {protectedArguments?<CommandDisclosure scope={commandScope} grant={commandGrant} lang={settingsLang()}/>:tool.argumentsBrief ? <div className="dsv-tool-sub dsv-tool-args"><span className="dsv-tool-field">参数</span>{tool.argumentsBrief}</div> : null}
      {tool.resultBrief ? <div className="dsv-tool-sub dsv-tool-result"><span className="dsv-tool-field">返回</span>{tool.resultBrief}</div> : null}
      {tool.errorMessage || tool.errorCode ? <div className="dsv-tool-sub dsv-tool-error" style={{ color: 'var(--dsw-alias-state-error-primary)' }}>
        <span className="dsv-tool-field">报错</span>{tool.errorMessage}{tool.errorCode ? `（${tool.errorCode}）` : ''}
      </div> : null}
    </div>
  </div>
}

/**
 * One live action card.
 *
 * Default density is purely a function of `level` + deterministic facts:
 *   extreme -> title + one status line
 *   high    -> + one non-repeating result sentence
 *   medium  -> + full-name tool-type stats, success/failure/pending counts and
 *              the latest 2-3 short actions
 *   low     -> + per-tool Chinese action rows (short result + useful brief)
 * Nothing is auto-expanded (not even the active/high/low unit). Clicking the
 * header or the level-specific button toggles manual detail via the module
 * store (`effectiveUnitOpen` / `toggleUnitOpen`), so the choice survives
 * refreshes and tab switches. AI lowPoints/roleReason, raw parameters and raw
 * results exist only in the manual detail and only when not facts-only.
 */
function UnitCard({ commandGrant,unit, turn, journey, level, factsOnly, now, t, expanded, pendingNow, pendingLabel, onToggle, onEvidence }: UnitCardProps) {
  const d: UnitDensityView = unitDensityView(unit, level, factsOnly, now, { pendingNow, pendingLabel, expanded })
  const detail: UnitDetailView | undefined = expanded ? unitDetailView(unit, level, factsOnly, now, { pendingNow }) : undefined
  const tools = unit.tools ?? []
  const logOnly=storyReadingEnabled()&&!d.pendingNow&&tools.length>0
  const logTitle=logOnly?activityHeading(tools,settingsLang()==='en'):''
  const protectedArgs=(id:string)=>tools.some(x=>x.toolCallId===id&&hideLegacyCommandArgs(x))
  const active = journey.turnActive === true && unit.unitId === journey.activeUnitId
  const classNames = ['dsv-unit', `is-density-${level}`]
  if (expanded) classNames.push('is-open')
  if (unit.importance === 'high') classNames.push('is-important')
  if (unit.importance === 'low') classNames.push('is-low')
  if (active) classNames.push('is-active')
  if (d.pendingNow) classNames.push('is-waiting-user')
  if (d.role && ['support', 'ruled_out', 'detour', 'tangent'].includes(d.role)) classNames.push('is-branch', `is-${d.role}`)
  const firstToolStep = (() => {
    const firstTool = tools[0]
    if (!firstTool) return undefined
    const m = /:s(\d+)$/.exec(firstTool.stepId)
    return m ? Number(m[1]) : undefined
  })()
  const showStats = level === 'medium' || level === 'low'

  return <div className={classNames.join(' ')} data-unit-id={unit.unitId} data-density={level}
    data-expanded={expanded ? 'true' : 'false'}
    data-anchor-key={`unit:${unit.unitId}`} data-turn-id={turn.turnId}
    data-unit-state={d.pendingNow ? 'waiting_user' : (d.activeNow ? 'active' : unit.status)}>
    <button type="button" className="dsv-unit-head" aria-expanded={expanded} onClick={onToggle}>
      <span className="dsv-chevron" aria-hidden="true">{expanded ? '▾' : '▸'}</span>
      <span className="dsv-unit-content">
        <span className="dsv-unit-toprow">
          <span className="dsv-unit-title">{logTitle||d.title}</span>
          {d.role ? <span className={`dsv-role ${roleClass(d.role)}`}>{liveRoleText(t, d.role)}</span> : null}
          {d.isDirectionChange ? <span className="dsv-badge is-warn">转折</span> : null}
        </span>
        {!logOnly&&d.resultLine ? <span className="dsv-unit-result" style={{ display: 'block' }}>{d.resultLine}</span> : null}
        <span className={`dsv-unit-status ${d.pendingNow ? 'dsv-needs-confirm' : ''}`}>
          <span className="dsv-unit-status-line">{d.statusLine}</span>
          {d.recoveryNote ? <span className="dsv-badge is-compact dsv-recovery dsv-unit-recovery">{d.recoveryNote}</span> : null}
          {d.badges.map((badge, i) => <span className="dsv-badge is-error is-compact dsv-unit-badge" key={`${badge}-${i}`}>{badge}</span>)}
        </span>
      </span>
    </button>

    {!expanded && showStats ? <div className="dsv-unit-compact">
      {d.toolStats.length > 0 ? <div className="dsv-toolstats" aria-label="工具类型统计">
        {d.toolStats.map((stat) => <span className="dsv-toolstat" key={stat.key} data-tool-cat={stat.key}>{stat.label} {stat.count}</span>)}
      </div> : null}
      {d.countsLine ? <div className="dsv-unit-counts">{d.countsLine}</div> : null}
      {level === 'medium' && (!logOnly||expanded) && d.recentActions.length > 0 ? <ul className="dsv-actions dsv-recent-actions">
        {d.recentActions.map((action) => <li key={action.toolCallId} className={`dsv-action is-${action.state}`} data-tool-id={action.toolCallId} data-tool-state={action.state}>
          <span className={`dsv-action-dot is-${action.state}`} aria-hidden="true" />
          <span className="dsv-action-text">{action.text}</span>
        </li>)}
      </ul> : null}
      {level === 'low' && (!logOnly||expanded) && d.actions.length > 0 ? <ul className="dsv-actions dsv-action-list">
        {d.actions.map((action) => <li key={action.toolCallId} className={`dsv-action is-${action.state}`} data-tool-id={action.toolCallId} data-tool-state={action.state}>
          <span className="dsv-action-glyph" aria-hidden="true">{action.glyph}</span>
          <span className="dsv-action-main">
            <span className="dsv-action-head">
              <span className="dsv-action-name">{action.actionLabelZh}</span>
              <span className={`dsv-action-state is-${action.state}`}>{action.statusText}</span>
              <span className="dsv-action-duration">{action.durationText}</span>
            </span>
            {(!protectedArgs(action.toolCallId)&&action.briefText) || action.resultText !== '已返回' ? <span className="dsv-action-sub">
              {action.resultText !== '已返回' ? <span className="dsv-action-result">{action.resultText}</span> : null}
              {!protectedArgs(action.toolCallId)&&action.briefText ? <span className="dsv-action-brief">{action.briefText}</span> : null}
            </span> : null}
          </span>
        </li>)}
      </ul> : null}
      {level === 'low' && d.hiddenActionCount > 0 ? <button type="button" className="dsv-btn is-quiet dsv-more-actions"
        aria-expanded={expanded} onClick={onToggle}>查看其余工具（{d.hiddenActionCount}）</button> : null}
    </div> : null}

    {expanded && detail ? <div className="dsv-detail" data-detail-unit-id={unit.unitId}>
      {!logOnly&&detail.summary ? <div className="dsv-detail-summary">
        <span className="dsv-detail-label">{detail.summaryIsAi ? '完整解读（AI）' : '事实摘要'}</span>{detail.summary}
      </div> : null}
      {!logOnly&&detail.lowPoints.length > 0 ? <div className="dsv-detail-block">
        <div className="dsv-detail-label">要点（AI 解读）</div>
        <ul className="dsv-lowpoints">{detail.lowPoints.map((point, i) => <li key={i}>{point}</li>)}</ul>
      </div> : null}
      {!logOnly&&detail.roleReason ? <div className="dsv-reason"><span className="dsv-detail-label">归类依据（AI 解读）</span>{detail.roleReason}</div> : null}
      {detail.recoveryNote ? <div className="dsv-recovery-note">
        <span className="dsv-muted">{detail.recoveryNote === '已恢复'
          ? '已关联同操作、同目标、同检查范围的后续成功依据；报错记录仍保留'
          : '部分错误已关联后续成功依据，仍有错误需要检查，不视为已恢复'}</span>
      </div> : null}
      {detail.waitNote ? <div className="dsv-waitnote">{detail.waitNote}<span className="dsv-muted">（历史记录，非当前阻塞）</span></div> : null}
      {detail.repeatedEditFiles.length > 0 ? <div className="dsv-note">同一文件多次修改：{detail.repeatedEditFiles.map(([file, n]) => `${basename(file)} ${n} 次`).join('、')}</div> : null}
      <div className="dsv-detail-tools">
        {detail.tools.length > 0
          ? detail.tools.map((tool) => <DetailToolLine key={tool.toolCallId} tool={tool} commandGrant={commandGrant} protectedArguments={protectedArgs(tool.toolCallId)} commandScope={protectedArgs(tool.toolCallId)?scopedCommandRef(journey,turn.turnId,unit.unitId,tool.toolCallId):undefined}/>)
          : <div className="dsv-note">此步骤还没有操作记录。</div>}
      </div>
      <div className="dsv-detail-actions">
        <button type="button" className="dsv-btn" onClick={(e) => { e.stopPropagation(); onEvidence(unit.unitId) }}>{t('evidence.view')}</button>
        <JumpButton sessionId={journey.sessionId} turn={turn.turnIndex} step={firstToolStep} seq={unit.seqRange?.[1] ?? unit.seqRange?.[0]} label={t('jumpChat')} t={t} />
      </div>
    </div> : null}

    <div className="dsv-unit-foot">
      <button type="button" className="dsv-btn is-quiet dsv-unit-toggle" aria-expanded={expanded} onClick={onToggle}>{d.toggleLabel}</button>
    </div>
  </div>
}

function GroupCard({ commandGrant,group, turn, journey, level, factsOnly, now, t, expanded, pendingNow, pendingLabel, onToggle, childExpanded, onToggleChild, onEvidence }: {
  commandGrant?:CommandGrant
  group: LiveUnitGroup
  turn: TurnJourney
  journey: SessionJourney
  level: SummaryLevel
  factsOnly: boolean
  now: number
  t: T
  expanded: boolean
  pendingNow: boolean
  pendingLabel?: string
  onToggle: () => void
  childExpanded: (unit: IntentUnit) => boolean
  onToggleChild: (unit: IntentUnit) => void
  onEvidence: (unitId: string) => void
}) {
  const gd: GroupDensityView = groupDensityView(group, level, factsOnly, now, { pendingNow, pendingLabel })
  const active = journey.turnActive === true && group.units.some((u) => u.unitId === journey.activeUnitId)
  const classNames = ['dsv-unit', 'dsv-group', `is-density-${level}`]
  if (expanded) classNames.push('is-open')
  if (active) classNames.push('is-active')
  if (gd.activeCount > 0) classNames.push('is-group-active')
  if (group.status === 'failed' || gd.failedCount > 0) classNames.push('is-group-failed')
  if (gd.pendingNow) classNames.push('is-waiting-user')
  return <div className={classNames.join(' ')} data-group-key={group.key} data-unit-count={group.units.length}
    data-turn-id={turn.turnId}
    data-anchor-key={expanded ? undefined : `group:${group.key}`}
    data-group-status={group.status} data-density={level} data-expanded={expanded ? 'true' : 'false'}>
    <button type="button" className="dsv-unit-head dsv-group-head" aria-expanded={expanded} onClick={onToggle}>
      <span className="dsv-chevron" aria-hidden="true">{expanded ? '▾' : '▸'}</span>
      <span className="dsv-unit-content">
        <span className="dsv-unit-toprow">
          <span className="dsv-unit-title">{storyReadingEnabled()&&!pendingNow?activityHeading(group.tools,settingsLang()==='en')||gd.title:gd.title}</span>
          {gd.role ? <span className={`dsv-role ${roleClass(gd.role)}`}>{liveRoleText(t, gd.role)}</span> : null}
          {gd.isGroup ? <span className="dsv-badge is-fact dsv-group-count">{gd.actionCountLabel}</span> : null}
          {gd.isDirectionChange ? <span className="dsv-badge is-warn">转折</span> : null}
        </span>
        {(!storyReadingEnabled()||pendingNow)&&gd.resultLine ? <span className="dsv-unit-result" style={{ display: 'block' }}>{gd.resultLine}</span> : null}
        <span className={`dsv-unit-status ${gd.pendingNow ? 'dsv-needs-confirm' : ''}`}>
          <span className="dsv-unit-status-line">{gd.statusLine}</span>
          {gd.recoveryNote ? <span className="dsv-badge is-compact dsv-recovery dsv-group-recovery">{gd.recoveryNote}</span> : null}
          {gd.badges.map((badge, i) => <span className={`dsv-badge is-compact dsv-group-badge ${badge.includes('失败') ? 'is-error' : badge.includes('进行中') ? 'is-fact' : 'is-warn'}`} key={`${badge}-${i}`}>{badge}</span>)}
        </span>
      </span>
    </button>
    <div className="dsv-unit-foot dsv-group-foot">
      <button type="button" className="dsv-btn is-quiet dsv-unit-toggle dsv-group-toggle" aria-expanded={expanded} onClick={onToggle}>
        {expanded ? '收起本组' : `展开查看 ${group.units.length} 个步骤`}
      </button>
    </div>
    {expanded ? <div className="dsv-group-children">
      {group.hasUserWait && !gd.pendingNow ? <div className="dsv-waitnote dsv-group-waitnote">曾请求确认<span className="dsv-muted">（历史记录，非当前阻塞）</span></div> : null}
      {group.units.map((unit) => <UnitCard commandGrant={commandGrant} key={unit.unitId} unit={unit} turn={turn} journey={journey} level={level}
        factsOnly={factsOnly} now={now} t={t} expanded={childExpanded(unit)}
        pendingNow={unitNeedsConfirm(journey, unit)} pendingLabel={pendingLabel}
        onToggle={() => onToggleChild(unit)} onEvidence={onEvidence} />)}
    </div> : null}
  </div>
}

function severityClass(alert: ProcessAlert | undefined): string {
  if (!alert) return ''
  return alert.severity === 'critical' ? 'is-critical' : 'is-alert'
}

/**
 * Result card at the top of the completed Live view.
 * - Headline is the concrete outcome (real AI doneSummary, or deterministic
 *   facts such as "完成 N 个执行步骤…"); the status phrase appears exactly once.
 * - Stats distinguish raw execution steps from curated actions.
 * - `工具报错 N` (turn tool facts) and `AI 解读请求失败 N 次（本会话累计）`
 *   (session usage) are rendered as separate counters.
 * - `已确认改动` counts confirmed paths only; failed/unconfirmed edits become
 *   explicit per-unit notices, plus a separate turn-wide confirmed summary.
 * - A completed turn never shows a current confirmation blocker.
 */
function CompletedJudgment({ journey, turn, prefs, t, showToast, onOpenOverlay, onCopyJourney }: {
  journey: SessionJourney
  turn: TurnJourney
  prefs: PluginPreferences
  t: T
  showToast: (s: string) => void
  onOpenOverlay?: () => void
  onCopyJourney?: () => void | Promise<void>
}) {
  const card: CompletedResultCard = completedResultCard(turn, {
    factsOnly: prefs.factsOnly,
    paused: prefs.paused,
    fallbackStatus: journey.activeStatus,
    usage: journey.usage,
  })
  // Historical waiting alerts are dropped; a finished turn has no current blocker.
  const alerts = visibleAlertsForLive({
    turnActive: journey.turnActive,
    pendingConfirmation: journey.pendingConfirmation,
    alerts: journey.alerts,
  })
  const retained = factLines(turn.units).filter(row=>!card.headline.includes(row.text.replace(/。$/u,'')))
  const sourceIsAi = card.headlineIsAi
  const metaTime = journey.activeHeadlineUpdatedAt
  return <section
    className={`dsv-card dsv-judgment dsv-judgment-done is-${card.tone}`}
    data-outcome={card.stateKey}
    data-anchor-key="judgment:done" data-turn-id={turn.turnId}
    data-status-placement={card.statusPlacement}
    aria-label={t('result.kicker')}
  >
    <div className="dsv-card-top">
      <span className="dsv-kicker">{t('result.kicker')}</span>
      <span className="dsv-spacer" />
      {sourceIsAi
        ? <span className="dsv-badge is-ai" title={!prefs.factsOnly ? formatSummaryOrigin(turn.waypoint, t) : undefined}>{prefs.paused ? t('pausedTag') : metaTime ? `${t('aiTag')} · ${t('updateTo')} ${clock(metaTime)}` : t('aiTag')}</span>
        : <span className="dsv-badge is-fact">{prefs.paused ? t('pausedTag') : t('factTag')}</span>}
    </div>
    <h3 className="dsv-judgment-title">{card.headline}</h3>
    {retained.length ? <div className="dsv-verified-facts" data-dsv-verified-facts="true">{retained.map(row=><p key={row.unitId+row.text} className="dsv-judgment-detail" data-dsv-fact-unit={row.unitId} data-dsv-call-ids={JSON.stringify(row.callIds)}>{row.text}</p>)}</div> : null}
    {card.staleNotice ? <div className="dsv-stale-notice" data-stale="true" role="status">{card.staleNotice}</div> : null}
    {card.editNotices.length > 0 ? <div className="dsv-editnotice is-warn" role="status">
      {card.editNotices.map((notice, i) => <span key={`${notice.unitId ?? 'turn'}-${notice.kind}-${i}`} className={`dsv-editnotice-item is-${notice.kind}`}>{notice.text}</span>)}
    </div> : null}
    {card.editNotices.length > 0 && card.editOutcome.confirmedSummary
      ? <div className="dsv-result-confirmed">{card.editOutcome.confirmedSummary}</div> : null}
    <div className="dsv-statusrow dsv-resultrow">
      {card.showStatePill
        ? <span className={`dsv-status-pill state-${card.stateKey}`}><span className="dsv-dot" />{card.stateLabel}</span>
        : null}
      <span className="dsv-result-stats">
        {card.stats.map((stat) => <span className="dsv-result-stat" key={stat.key} data-stat={stat.key}>
          {stat.label} <span className="dsv-result-stat-value">{stat.value}</span>
          {stat.hint ? <span className="dsv-result-stat-hint">（{stat.hint}）</span> : null}
        </span>)}
        {card.aiFailures ? <span className="dsv-result-stat is-ai-fail dsv-ai-failures">
          {card.aiFailures.label} <span className="dsv-result-stat-value">{card.aiFailures.value}</span> 次<span className="dsv-result-stat-hint">（{card.aiFailures.note}）</span>
        </span> : null}
      </span>
    </div>
    {card.openIssues.length > 0 ? <div className="dsv-result-issues">
      <div className="dsv-result-issues-label">未解决 / 待关注{card.openIssuesIsAi ? `（${t('aiTag')}）` : turn.waypoint?.openIssuesFromFacts ? `（${t('factTag')}）` : ''}</div>
      <ul className="dsv-result-issue-list">
        {card.openIssues.map((issue, i) => <li key={i} className="dsv-result-issue">{issue}</li>)}
      </ul>
    </div> : null}
    {(onOpenOverlay || onCopyJourney) ? <div className="dsv-detail-actions dsv-judgment-actions">
      {onOpenOverlay ? <button type="button" className="dsv-btn" onClick={() => onOpenOverlay()}>查看全图 ↗</button> : null}
      {onCopyJourney ? <button type="button" className="dsv-btn is-quiet" onClick={() => void onCopyJourney()}>{t('copyJourney')}</button> : null}
    </div> : null}
    {alerts.map((a, i) => <AlertRow key={`${a.type}-${i}`} alert={a} t={t} showToast={showToast} />)}
    {!prefs.factsOnly && journey.summaryError && !journey.summaryInFlight ? <div className="dsv-meta-line" role="status"><span>解读暂不可用，已回退为事实骨架：{journey.summaryError}</span></div> : null}
  </section>
}

/**
 * "What is happening right now" card.
 *
 * The primary headline/detail always come from `activeFocusView` structured
 * facts: pending confirmation, an actually open tool, retrying, background,
 * the latest fact title/progress, or the terminal outcome. AI prose never
 * occupies the primary slot:
 * - fresh AI is a clearly-labelled secondary `.dsv-ai-context` block;
 * - stale AI only exists inside the expired collapsible `.dsv-stale-ai` block;
 * - `factsOnly` hides both.
 * - Wait and turn duration are separate: when the headline already contains
 *   `已等 X`, the status row shows only the status + `本轮 Y`.
 */
function JudgmentCard({ journey, prefs, now, t, showToast, displayUnit, onEvidence, onOpenOverlay, onCopyJourney }: {
  journey: SessionJourney; prefs: PluginPreferences; now: number; t: T; showToast: (s: string) => void; displayUnit?: IntentUnit
  onEvidence: (id: string) => void; onOpenOverlay?: () => void; onCopyJourney?: () => void | Promise<void>
}) {
  const activeTurn = journey.turnActive === true
  const turn = journey.turns[journey.turns.length - 1]
  if (!activeTurn && turn) {
    return <CompletedJudgment journey={journey} turn={turn} prefs={prefs} t={t} showToast={showToast} onOpenOverlay={onOpenOverlay} onCopyJourney={onCopyJourney} />
  }
  const focus: ActiveFocusView = activeFocusView(journey, displayUnit, { now, factsOnly: prefs.factsOnly, paused: prefs.paused })
  const pendingNow = focus.pendingNow
  // The pending blocker already owns the headline and status pill; do not
  // repeat the same "需要你确认：…" prompt again as an alert row.
  const alerts = liveAlerts(journey).filter((a) => !(pendingNow && a.type === 'waiting_user' && a.message.startsWith('需要你确认')))
  const rawAlert = journey.activeAlert
  const alert = rawAlert && (rawAlert.type !== 'waiting_user' || pendingNow) ? rawAlert : undefined
  const baseStatus = TurnOutcome(journey)
  // "需要你确认" appears only for a live turn with an unresolved pending
  // confirmation. waiting_user without one is shown as a neutral wait, never green.
  let statusLabel = baseStatus.label
  if (pendingNow) statusLabel = '需要你确认'
  else if (journey.activeStatus === 'waiting_user') statusLabel = '等待确认结果'
  const paused = prefs.paused
  const metaTime = journey.activeHeadlineUpdatedAt
  const stale = focus.mode === 'ai_stale' ? focus.stale : undefined
  const aiContext = prefs.factsOnly ? undefined : focus.aiContext
  const activeOrigin = !prefs.factsOnly && journey.activeHeadlineSource === 'ai'
    ? formatSummaryOrigin({provenance: journey.activeHeadlineProvenance}, t) : undefined
  // Fresh AI is secondary context only. It renders as a compact, collapsed
  // one-line summary (label + truncated headline) so the structured wait and
  // the active action stay on the first screen; <details> reveals the full
  // AI detail/next on demand. A4: it never replaces the primary slot.
  const aiPreview = aiContext ? (aiContext.headline || aiContext.detail) : ''
  // The wait duration lives in the headline whenever the headline IS the wait;
  // the status row only renders a wait label if it is not already the headline.
  const showWaitInRow = !!focus.waitLabel && focus.waitLabel !== focus.headline && !pendingNow
  const statusTone = pendingNow ? 'is-pending' : journey.activeStatus === 'waiting_user' ? 'is-wait-neutral' : ''
  return <section className={`dsv-card dsv-judgment ${severityClass(alert)}`} aria-label={t('nowDoing')}
    data-anchor-key="judgment:active" data-turn-id={turn?.turnId}
    data-focus-mode={focus.mode} data-primary-source={focus.primarySource}
    data-pending={pendingNow ? 'true' : 'false'} data-has-wait={focus.waitLabel ? 'true' : 'false'}
    data-wait-ms={focus.waitMs !== undefined ? String(focus.waitMs) : undefined}
    data-paused={focus.paused ? 'true' : 'false'} data-has-ai-context={aiContext ? 'true' : 'false'}>
    <div className="dsv-card-top">
      <span className="dsv-brief-kicker">{turn ? <span className="dsv-brief-turn">{t('nav.turn').replace('{n}',String(turn.turnIndex))}</span> : null}<span className="dsv-kicker">{t('nav.current')}</span></span>
      <span className="dsv-spacer" />
      <span className="dsv-badge is-fact">{paused ? t('pausedTag') : t('factTag')}</span>
    </div>
    <h3 className="dsv-judgment-title">{focus.headline}</h3>
    {focus.detail ? <p className="dsv-judgment-detail" data-dsv-fact-unit={displayUnit?.unitId}>{focus.detail}</p> : null}
    {focus.branchReceipts?.map(row=><p key={row.unitId+row.callIds[0]} className="dsv-judgment-detail" data-dsv-fact-unit={row.unitId} data-dsv-call-ids={JSON.stringify(row.callIds)}>{row.text}</p>)}
    <div className="dsv-brief-strip"><div className="dsv-statusrow">
      <span className={`dsv-status-pill state-${journey.activeStatus} ${statusTone}`}>
        <span className={`dsv-dot ${activeTurn ? 'is-live' : ''}`} />{statusLabel}
      </span>
      {showWaitInRow ? <span className="dsv-wait-label">· {focus.waitLabel}</span> : null}
      {focus.turnElapsedLabel ? <span className="dsv-turn-elapsed">· {focus.turnElapsedLabel}</span> : null}
      <span className="dsv-spacer" />
      {journey.summaryInFlight ? <span className="dsv-status-pill"><span className="dsv-spinner" aria-hidden="true" /> 正在更新解读…</span> : null}
      {pendingNow && activeTurn && turn ? <JumpButton sessionId={journey.sessionId} turn={turn.turnIndex} label="去看看" t={t} quiet /> : null}
      </div>
      {!pendingNow && displayUnit?.unitId && displayUnit.unitId === journey.activeUnitId
        ? <button type="button" className="dsv-brief-evidence" data-dsv-brief-evidence={displayUnit.unitId} onClick={()=>onEvidence(displayUnit.unitId)}>{t('nav.evidence')}<span aria-hidden="true"> ›</span></button> : null}
    </div>
    {aiContext ? <details className="dsv-ai-context" data-ai-context="true" aria-label="AI 解读（仅供参考，不替代当前状态）">
      <summary className="dsv-ai-context-summary" title={activeOrigin ? aiPreview + ' · ' + activeOrigin : aiPreview}>
        <span className="dsv-badge is-ai is-compact" title={activeOrigin}>{aiContext.label}</span>
        <span className="dsv-ai-context-preview">{aiPreview}</span>
        <span className="dsv-ai-context-hint">仅供参考</span>
      </summary>
      <div className="dsv-ai-context-body">
        {activeOrigin ? <div className="dsv-ai-origin dsv-muted">{activeOrigin}</div> : null}
        {aiContext.headline && aiContext.detail && aiContext.detail !== aiContext.headline
          ? <p className="dsv-ai-context-detail"><span className="dsv-ai-context-tag">AI 解读</span>{aiContext.detail}</p> : null}
        {aiContext.next ? <p className="dsv-ai-context-next"><span className="dsv-strong">下一步（AI 推测，仅供参考）：</span>{aiContext.next}</p> : null}
        <div className="dsv-ai-context-meta-line">
          <span className="dsv-muted">{aiContext.label} · 仅供参考，不替代当前状态与执行结果</span>
          {metaTime ? <span className="dsv-muted dsv-ai-context-meta"> · 更新于 {clock(metaTime)}</span> : null}
        </div>
      </div>
    </details> : null}
    {stale ? <div className="dsv-stale-ai" data-stale-covered-seq={stale.coveredSeq !== undefined ? String(stale.coveredSeq) : undefined}>
      <div className="dsv-stale-hint" role="status">有新进展，当前为最新事实；上次 AI 解读已过期</div>
      <details className="dsv-stale-details">
        <summary className="dsv-stale-summary" title={activeOrigin}>上次解读（已过期 · 仅历史）</summary>
        <div className="dsv-stale-body">
          {activeOrigin ? <div className="dsv-ai-origin dsv-muted">{activeOrigin}</div> : null}
          {stale.headline ? <p className="dsv-stale-headline"><span className="dsv-stale-tag">已过期 · 仅历史</span>{stale.headline}</p> : null}
          {stale.detail ? <p className="dsv-stale-detail"><span className="dsv-stale-tag">已过期 · 仅历史</span>{stale.detail}</p> : null}
          {stale.next ? <p className="dsv-stale-next"><span className="dsv-strong">下一步（AI 推测 · 已过期，仅历史）：</span>{stale.next}</p> : null}
        </div>
      </details>
    </div> : null}
    {alerts.map((a, i) => <AlertRow key={`${a.type}-${i}`} alert={a} t={t} showToast={showToast} />)}
    {!prefs.factsOnly && journey.summaryError && !journey.summaryInFlight ? <div className="dsv-meta-line" role="status"><span>解读暂不可用，已回退为事实骨架：{journey.summaryError}</span></div> : null}
  </section>
}

export function LiveTab({ commandGrant,onBriefLevel,snapshot, t, now, showToast, onEvidence, onOpenOverlay, onCopyJourney, historyOpen: suppliedHistory, onHistoryChange, onPath,selectedTurnId,onChooseTurn,suppressBrief = false,readingVisible=true,returnOwner }: {
  commandGrant?:CommandGrant
  onBriefLevel?:(level:SummaryLevel)=>void
  selectedTurnId?:string
  onChooseTurn?:(turnId?:string)=>void
  /** P022: while the compact return brief is the default first screen, do not
   *  repeat the same current request/facts in the full task brief below. */
  suppressBrief?:boolean
  returnOwner?:{from:number;to:number;actionId?:string}
  readingVisible?:boolean
  historyOpen?: boolean
  onHistoryChange?: (open:boolean)=>void
  onPath?: (ref:BriefRef)=>void
  snapshot: SnapshotResponse
  t: T
  now: number
  showToast: (s: string) => void
  onEvidence: (unitId: string, options?: EvidenceOpenOptions) => void
  onOpenOverlay?: () => void
  onCopyJourney?: () => void | Promise<void>
}) {
  const { journey, preferences: prefs } = snapshot
  const [localHistory,setLocalHistory]=React.useState(false),[technical,setTechnical]=React.useState(false)
  const [localStoryTurn,setLocalStoryTurn]=React.useState<string|undefined>()
  const history=suppliedHistory??localHistory,copy=r12BriefCopy(),historyId=React.useId()
  React.useEffect(()=>{if(!history)setTechnical(false)},[history])
  const toggleHistory=()=>{if(onHistoryChange)onHistoryChange(!history);else setLocalHistory(!history);if(history)setTechnical(false)}
  // Persistent expand/collapse state lives in the module store keyed by
  // sessionId; this only forces a re-render after mutating the store. No
  // scroll logic lives here — ProcessSidebar owns scroll position/follow.
  const [, rerender] = React.useReducer((n: number) => n + 1, 0)
  if (journey.turns.length === 0) return <div className="dsv-empty"><div className="dsv-empty-title">{t('empty.title')}</div><div>{t('empty.body')}</div></div>
  const sessionId = journey.sessionId
  const last = journey.turns[journey.turns.length - 1]
  const desiredTurn=onChooseTurn?selectedTurnId:localStoryTurn
  const storyTurn=journey.turns.some(turn=>turn.turnId===desiredTurn)?desiredTurn!:last.turnId
  const chooseStoryTurn=(id?:string)=>onChooseTurn?onChooseTurn(id):setLocalStoryTurn(id)
  const otherTurns=journey.turns.filter(turn=>turn.turnId!==storyTurn)
  const en=settingsLang()==='en'
  const activeTurn = journey.turnActive === true
  const activeUnit = journey.activeUnitId ? last.units.find((u) => u.unitId === journey.activeUnitId) : undefined
  const displayUnit = activeUnit ?? last.units[last.units.length - 1]
  const level = prefs.liveSummaryLevel
  // §7.3: NO automatic expansion at any level (active / important / low
  // included). Every card starts collapsed; manual open/collapse is persisted
  // in the module store keyed by session + turn + unit/group.
  const childExpanded = (turn: TurnJourney, unit: IntentUnit) => effectiveUnitOpen(sessionId, liveUnitKey(turn.turnId, unit.unitId), false)
  const toggleChild = (turn: TurnJourney, unit: IntentUnit) => {
    toggleUnitOpen(sessionId, liveUnitKey(turn.turnId, unit.unitId), false)
    rerender()
  }
  const pendingLabel = journey.pendingConfirmation?.label
  // One human coverage note for the whole view instead of a watermark per card.
  const coverage = coverageSummary(journey, { factsOnly: prefs.factsOnly })
  return <div className="dsv-stack">
    {!storyReadingEnabled()&&coverage.state === 'partial' ? <div className="dsv-coverage-note dsv-muted" role="status" data-coverage-partial="true">{t('coverage.partial')}</div> : null}
      {suppressBrief ? null : <TaskBriefCard key={storyTurn} actionView={storyReadingEnabled()?{open:history,toggle:toggleHistory}:undefined} returnOwner={returnOwner} readingVisible={readingVisible} commandGrant={commandGrant} onBriefLevel={suppliedHistory?undefined:onBriefLevel} snapshot={snapshot} now={now} t={t} onEvidence={onEvidence} onPath={onPath} selectedTurnId={storyTurn===last.turnId?undefined:storyTurn} onChooseTurn={chooseStoryTurn}/>}
      {suppressBrief ? null : <ChildProgress snapshot={snapshot} />}
    {!storyReadingEnabled()&&<button type="button" className="dsv-history-enter" aria-expanded={history} aria-controls={historyId} data-r12-history-toggle="" onClick={toggleHistory}><span>{storyReadingEnabled()?(en?(history?'Hide turn history':'Turn history'):(history?'收起历史记录':'历史记录')):(history?copy.closeHistory:copy.history)}</span><span aria-hidden="true">{history?"−":"+"}</span></button>}
    <div className="dsv-r12-history" id={historyId} hidden={!history} data-r12-history="" style={!history?{display:"none"}:undefined}>
    {history&&(!storyReadingEnabled()||!suppressBrief)?<>
    {!storyReadingEnabled()&&otherTurns.map(turn=><div key={turn.turnId} className="dsv-waypoint is-history-compact" data-turn-id={turn.turnId} data-anchor-key={'turn:'+turn.turnId} data-story-turn-row=""><div className="dsv-history-row">
      <span className="dsv-waypoint-glyph" aria-hidden="true">◆</span>
      <span className="dsv-history-summary"><span className="dsv-history-title">{t('nav.turn').replace('{n}',String(turn.turnIndex))}</span></span>
      <button type="button" className="dsv-btn dsv-history-toggle" onClick={()=>{chooseStoryTurn(turn===last?undefined:turn.turnId);toggleHistory()}}>{en?'View this turn':'查看本轮进展'}</button>
    </div></div>)}
    <details className="dsv-history-technical" open={technical} onToggle={e=>setTechnical(e.currentTarget.open)}><summary>{storyReadingEnabled()?(settingsLang()==='en'?'Advanced diagnostics':'高级诊断'):copy.detail}</summary>{technical?<><JudgmentCard journey={journey} prefs={prefs} now={now} t={t} showToast={showToast} displayUnit={displayUnit} onEvidence={onEvidence}
      onOpenOverlay={onOpenOverlay} onCopyJourney={onCopyJourney} />    {journey.turns.map((turn, i) => {
      const isLast = i === journey.turns.length - 1
      if (!activeTurn) {
        // Completed session: every turn is a level-aware summary card. The last
        // turn opens its action list by default at low only; six-item panels are
        // manual everywhere. All toggles survive tab/session switches.
        return <WaypointCard key={turn.turnId} archived={readingVisible&&!prefs.factsOnly&&!prefs.paused&&!isLast?historyReadings(snapshot,turn.turnId,now):undefined} turn={turn} journey={journey} t={t} showToast={showToast}
          factsOnly={prefs.factsOnly} paused={prefs.paused} fallbackStatus={journey.activeStatus} level={level} isLast={isLast} onEvidence={onEvidence} />
      }
      if (!isLast) {
        return <WaypointCard key={turn.turnId} archived={readingVisible&&!prefs.factsOnly&&!prefs.paused&&!isLast?historyReadings(snapshot,turn.turnId,now):undefined} turn={turn} journey={journey} t={t} showToast={showToast}
          factsOnly={prefs.factsOnly} paused={prefs.paused} fallbackStatus={journey.activeStatus} level={level} isLast={false}
          compactHistory={activeTurn} onEvidence={onEvidence} />
      }
      const visible = visibleUnitsForLevel(turn.units, level, journey, prefs.factsOnly)
      // A6: filter by level first, then fold consecutive AI groups; facts-only ignores AI grouping.
      const groups = groupUnitsForLive(visible, { allowAi: !prefs.factsOnly,sourceUnits:turn.units,goalSeq:turn.publicUserGoal?.seq,compactStages:true,stageGoals:stageGoalSeqs(journey,turn),stageLinks:acceptedStageLinks(snapshot,readingVisible&&typeof document!=='undefined'&&document.visibilityState!=='hidden',now) })
      const topicReset = !prefs.factsOnly && turn.isTopicReset
      return <React.Fragment key={turn.turnId}>
        <div className="dsv-section-label" data-anchor-key={`turn-head:${turn.turnId}`} data-turn-id={turn.turnId}>{topicReset ? `${t('newTopic')} · ` : ''}第 {turn.turnIndex} 轮 · 当前进行中{prefs.factsOnly ? ` · ${t('factsOnly')}` : ''}</div>
        {visible.length === 0 ? <div className="dsv-card dsv-muted" style={{ fontSize: 11.5 }}>正在准备第一步；还没有可显示的步骤。</div> : null}
        <div className="dsv-units">
          {groups.map((group) => {
            if (group.isGroup) {
              const groupKey = liveGroupKey(turn.turnId, group.key)
              const groupExpanded = effectiveGroupOpen(sessionId, groupKey, false)
              return <GroupCard commandGrant={commandGrant} key={group.key} group={group} turn={turn} journey={journey} level={level}
                factsOnly={prefs.factsOnly} now={now} t={t} expanded={groupExpanded}
                pendingNow={groupNeedsConfirm(journey, group)} pendingLabel={pendingLabel}
                onToggle={() => { toggleGroupOpen(sessionId, groupKey, false); rerender() }}
                childExpanded={(unit) => childExpanded(turn, unit)}
                onToggleChild={(unit) => toggleChild(turn, unit)}
                onEvidence={onEvidence} />
            }
            const unit = group.units[0]
            return <UnitCard commandGrant={commandGrant} key={unit.unitId} unit={unit} turn={turn} journey={journey} level={level}
              factsOnly={prefs.factsOnly} now={now} t={t} expanded={childExpanded(turn, unit)}
              pendingNow={unitNeedsConfirm(journey, unit)} pendingLabel={pendingLabel}
              onToggle={() => toggleChild(turn, unit)} onEvidence={onEvidence} />
          })}
        </div>
      </React.Fragment>
    })}</>:null}</details></>:null}</div>
  </div>
}

export function copyJourneyText(journey: SessionJourney, options: { factsOnly?: boolean; paused?: boolean } = {}): string {
  return journeyMarkdown(journey, options)
}
