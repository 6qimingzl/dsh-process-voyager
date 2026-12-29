import {historyConclusion,preciseIssues} from '../../core/historyFacts.ts'
import { formatSummaryOrigin } from '../provenance.ts'
import * as React from 'react'
import type { RunStatus, SessionJourney, SummaryLevel, TurnJourney, UnitBranchRole } from '../../core/types.ts'
import { basename, formatDuration } from '../../core/facts.ts'
import { turnMarkdown } from '../../core/markdown.ts'
import {
  compactHistoryView, defaultStepsOpen, effectiveHistoryOpen, effectiveStepsOpen, effectiveSummaryOpen, loadMoreSteps,
  toggleHistoryOpen, toggleStepsOpen, toggleSummaryOpen, turnJumpSeq, turnSteps, turnSummaryView, visibleStepsForTurn,
  type TurnStepRow, type TurnSummaryView,
} from '../../core/liveView.ts'
import { fillTemplate } from '../escapeStack.ts'
import { CopyJourneyButton, JumpButton, roleClass, roleLabel, type T } from './parts.tsx'

export interface WaypointCardProps {
  archived?: import('../acceptedUnitReading.ts').AcceptedUnitReading[]
  turn: TurnJourney
  journey: SessionJourney
  t: T
  showToast: (s: string) => void
  /** Legacy hint kept for source compatibility; the six-item panel is now always a manual toggle. */
  defaultOpen?: boolean
  /** Defensive: never show AI waypoint prose when facts-only is on. */
  factsOnly?: boolean
  /** Paused: a stale old summary must not promise automatic updates. */
  paused?: boolean
  /** Journey status used when the turn has no endReason (e.g. restored mid-turn log). */
  fallbackStatus?: RunStatus
  /** Live compression level; controls the depth of the completion summary. */
  level?: SummaryLevel
  /** The final turn is the only one whose step list opens by default (at low level). */
  isLast?: boolean
  /** Open the evidence drawer for one unit (used by the low-level step rows). */
  onEvidence?: (unitId: string) => void
  /**
   * C: earlier turns of an ACTIVE live view default to one compact history row.
   * Completed sessions never pass this; their level-aware previews are unchanged.
   * The reader can still expand the full preview via "展开小结" (persisted per
   * sessionId + turnId) and collapse it again via "收起小结".
   */
  compactHistory?: boolean
  /** Optional controlled expanded state for the compact history row. */
  historyExpanded?: boolean
  /** Optional controlled toggle handler; defaults to the persisted module store. */
  onToggleHistory?: () => void
}

function safeDomId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_-]/g, '_')
}

/** Keep AI behaviour classifications separate from tool errors. */
function liveRoleText(t: T, role: UnitBranchRole): string {
  return role === 'detour' ? 'AI 其他尝试' : roleLabel(t, role)
}

function StepMeta({ step, t }: { step: TurnStepRow; t: T }) {
  return <span className="dsv-steprow-content">
    <span className="dsv-steprow-top">
      <span className={`dsv-steprow-state is-${step.stateKey}`}>{step.stateLabel}</span>
      <span className="dsv-steprow-title">{step.title}</span>
      {step.role ? <span className={`dsv-role ${roleClass(step.role)}`}>{liveRoleText(t, step.role)}</span> : null}
    </span>
    <span className="dsv-steprow-meta">
      <span>{step.timeText}</span>
      {step.sourceStepRangeLabel ? <span className="dsv-steprow-range" title="该步骤覆盖的原始执行步骤范围">{step.sourceStepRangeLabel}</span> : null}
      {step.toolCount > 0 ? <span>{step.toolCount} 次工具</span> : null}
      {step.errorLabel ? <span className="dsv-badge is-error is-compact dsv-steprow-error">{step.errorLabel}</span> : null}
      {step.recoveryNote ? <span className="dsv-badge is-compact dsv-steprow-recovery dsv-recovery">{step.recoveryNote}</span> : null}
      {step.editSummary ? <span className="dsv-steprow-edit">{step.editSummary}</span> : null}
      {step.waitNote ? <span className="dsv-steprow-wait">{step.waitNote}</span> : null}
      {step.pendingNow ? <span className="dsv-badge is-warn is-compact dsv-needs-confirm">需要你确认</span> : null}
    </span>
  </span>
}

/**
 * Per-turn summary card for the completed Live view.
 *
 * Every level renders a level-specific preview (extreme: conclusion + open
 * issues; high: + key results/numbers; medium: + key steps & recovery; low:
 * + full paginated steps with evidence). The six-item review panel and the
 * full step list are manual toggles whose state is persisted per session in
 * the module store, so unmounting the Live tab or receiving a new snapshot
 * never resets the reader's choices.
 */
export function WaypointCard(props: WaypointCardProps) {
  const { turn, journey, t, showToast, factsOnly = false, paused = false, fallbackStatus, level = 'high', isLast = false, onEvidence, compactHistory = false, onToggleHistory } = props
  const [, rerender] = React.useReducer((n: number) => n + 1, 0)
  const sessionId = journey.sessionId
  const stats = turn.stats
  const view: TurnSummaryView = turnSummaryView(turn, { level, factsOnly, paused, fallbackStatus, maxKeySteps: 6 })

  // Preserve an actual AI waypoint, never present a lone later action as
  // the conclusion of the entire turn. Only replace generic progress counts.
  const conclusion = !view.conclusionIsAi&&view.status==='completed'?historyConclusion(turn,view.conclusion):view.conclusion
  const issues = view.openIssuesIsAi?view.openIssues:preciseIssues(turn,view.openIssues)
  const archive=!factsOnly&&!paused&&!view.staleNotice?props.archived?.filter(r=>r.turnId===turn.turnId&&r.text!==conclusion):undefined
  const previous=archive?.at(-1)
  // Persisted UI state (module store keyed by sessionId + turnId).
  const summaryOpen = effectiveSummaryOpen(sessionId, turn.turnId, false)
  const stepsDefault = defaultStepsOpen(level, isLast)
  const stepsOpen = effectiveStepsOpen(sessionId, turn.turnId, stepsDefault)
  const historyOpen = compactHistory && (props.historyExpanded !== undefined ? props.historyExpanded === true : effectiveHistoryOpen(sessionId, turn.turnId, false))
  const allSteps = stepsOpen ? turnSteps(turn, { factsOnly }) : []
  const shownSteps = stepsOpen ? visibleStepsForTurn(allSteps, sessionId, turn.turnId) : undefined
  // A failed-edit sentence already rendered in the preview notices must not be
  // repeated verbatim inside every step row / key step of the same card.
  const noticeUnitIds = new Set(view.editNotices.map((n) => n.unitId).filter((id): id is string => typeof id === 'string' && id !== ''))
  const editTextFor = (step: TurnStepRow): string => (noticeUnitIds.has(step.unitId) ? '' : step.editSummary)

  const sixId = `dsv-waypoint-six-${safeDomId(turn.turnId)}`
  const stepsId = `dsv-waypoint-steps-${safeDomId(turn.turnId)}`
  const previewId = `dsv-waypoint-preview-${safeDomId(turn.turnId)}`

  const toggleSix = () => {
    toggleSummaryOpen(sessionId, turn.turnId, false)
    rerender()
  }
  const toggleSteps = () => {
    toggleStepsOpen(sessionId, turn.turnId, stepsDefault)
    rerender()
  }
  const moreSteps = () => {
    loadMoreSteps(sessionId, turn.turnId, view.stepsTotal)
    rerender()
  }
  const toggleHistory = () => {
    if (!compactHistory) return
    if (onToggleHistory) { onToggleHistory(); return }
    toggleHistoryOpen(sessionId, turn.turnId, false)
    rerender()
  }

  const fileEntries = Object.entries(view.six.fileEditCounts ?? {})
  const fileLine = fileEntries.length > 0
    // Natural wording: a per-file count, never the ambiguous `×N` shorthand
    // that readers could mistake for N different files.
    ? fileEntries.map(([f, n]) => `${basename(f)}${n > 1 ? `（修改 ${n} 次）` : ''}`).join('、')
    : view.six.filesChanged.length > 0
      ? view.six.filesChanged.map((f) => basename(f)).join('、')
      : '无'
  const topicLabel = view.topicReset ? ` · ${t('newTopic')}` : ''
  const turnLabel = fillTemplate(t('waypoint.summary'), { n: turn.turnIndex })
  const hasSteps = view.stepsTotal > 0
  const showKeySteps = view.keySteps.length > 0 && (level === 'medium' || level === 'low')

  if (compactHistory && !historyOpen) {
    const compact = compactHistoryView(turn, { factsOnly, paused, fallbackStatus })
    const compactTitle = turnLabel.replace(/\s*(小结|summary)$/i, '')
    return <section
      className={`dsv-waypoint is-history-compact ${compact.tone === 'critical' ? 'is-failed' : compact.tone === 'warn' ? 'is-aborted' : ''} ${view.topicReset ? 'is-topic-reset' : ''}`}
      aria-label={turnLabel}
      data-turn-id={turn.turnId}
      data-anchor-key={`turn:${turn.turnId}`}
      data-turn-index={turn.turnIndex}
      data-level={level}
      data-history-compact="true"
      data-history-open="false"
      data-history-status={compact.status}
      data-turn-state={compact.status}
      data-has-anomaly={compact.hasAnomaly ? 'true' : 'false'}
    >
      <div className="dsv-history-row">
        <span className="dsv-waypoint-glyph" aria-hidden="true">{view.topicReset ? '◎' : '◆'}</span>
        <span className="dsv-history-summary">
          <span className="dsv-history-title">{compactTitle}</span>
          <span className={`dsv-history-state is-${compact.status}`}>{compact.shortLabel}</span>
          <span className="dsv-history-conclusion" title={conclusion}>{conclusion}</span>
          {previous?<span className="dsv-f5-archived" data-f5-archived={previous.unitId}>当时的 AI 解读 · {previous.text}</span>:null}
          <span className="dsv-history-meta">{compact.metaText}</span>
          {compact.anomalyLabels.map((label) => <span className={`dsv-history-anomaly ${label.startsWith('遗留') ? 'is-warn' : 'is-error'}`} key={label}>{label}</span>)}
          {compact.staleNotice ? <span className="dsv-history-anomaly is-warn" title={compact.staleNotice}>旧小结未覆盖新答复</span> : null}
          {compact.recoveryNote ? <span className="dsv-badge is-compact dsv-recovery dsv-history-recovery">{compact.recoveryNote}</span> : null}
        </span>
        <button
          type="button"
          className="dsv-btn dsv-history-toggle"
          aria-expanded={false}
          aria-controls={previewId}
          title="展开该轮完整小结（步骤、六项、复制与跳转）"
          onClick={toggleHistory}
        >展开小结</button>
      </div>
    </section>
  }

  const historyClasses = compactHistory ? `is-history-compact ${historyOpen ? 'is-history-expanded' : ''}` : ''
  return <section
    className={`dsv-waypoint ${view.topicReset ? 'is-topic-reset' : ''} ${summaryOpen ? 'is-open' : ''} ${historyClasses}`}
    aria-label={turnLabel}
    data-open={summaryOpen ? 'true' : 'false'}
    data-turn-id={turn.turnId}
    data-anchor-key={`turn:${turn.turnId}`}
    data-turn-index={turn.turnIndex}
    data-level={level}
    data-steps-open={stepsOpen && hasSteps ? 'true' : 'false'}
    data-history-compact={compactHistory ? 'true' : undefined}
    data-history-open={compactHistory ? (historyOpen ? 'true' : 'false') : undefined}
  >
    <button
      type="button"
      className="dsv-waypoint-head"
      aria-expanded={summaryOpen}
      aria-controls={sixId}
      title={summaryOpen ? '收起六项小结' : '查看六项小结'}
      onClick={toggleSix}
    >
      <span className="dsv-waypoint-glyph" aria-hidden="true">{view.topicReset ? '◎' : '◆'}</span>
      <span className="dsv-waypoint-title">{turnLabel}{topicLabel}</span>
      {view.status !== 'completed' && !view.conclusion.includes(view.stateLabel)
        ? <span className={`dsv-badge ${view.status === 'aborted' ? 'is-fact' : 'is-error'}`}>{view.stateLabel}</span>
        : null}
      <span className="dsv-waypoint-meta" hidden={level!=='extreme'&&!summaryOpen}>
        {formatDuration(stats.durationMs)} · 执行步骤 {stats.stepCount} · 整理为 {view.actionCount} 个步骤 · 工具 {stats.toolCount}
        {stats.errorCount > 0 ? ` · 工具报错 ${stats.errorCount}` : ''}
        {view.editOutcome.confirmedFileCount > 0 ? ` · 已确认改${view.editOutcome.confirmedFileCount}文件` : ''}
      </span>
      <span className="dsv-chevron" aria-hidden="true" style={{ flex: '0 0 auto' }}>{summaryOpen ? '▾' : '▸'}</span>
    </button>

    <div className="dsv-waypoint-preview" id={previewId}>
      {archive?.length?<details className="dsv-f5-archived"><summary>当时的 AI 解读（{archive.length}）</summary>{archive.map(a=><button key={a.unitId} type="button" className="dsv-btn" data-f5-archived={a.unitId} onClick={()=>onEvidence?.(a.unitId)}>{a.text} · 查看依据</button>)}</details>:null}
      {view.staleNotice ? <div className="dsv-stale-notice" data-stale="true" role="status">{view.staleNotice}</div> : null}
      <div className="dsv-waypoint-conclusion-row">
        <p className="dsv-waypoint-conclusion">{conclusion}</p>
        <span title={view.conclusionIsAi && !factsOnly ? formatSummaryOrigin(turn.waypoint, t) : undefined} className={`dsv-badge ${view.conclusionIsAi ? 'is-ai' : 'is-fact'}`}>{view.conclusionIsAi ? t('aiTag') : t('factTag')}</span>
      </div>

      {view.editNotices.length > 0 ? <div className="dsv-editnotice is-warn" role="status">
        {view.editNotices.map((notice, i) => <span key={`${notice.unitId ?? 'turn'}-${notice.kind}-${i}`} className={`dsv-editnotice-item is-${notice.kind}`}>{notice.text}</span>)}
      </div> : null}
      {view.editNotices.length > 0 && view.editOutcome.confirmedSummary
        ? <div className="dsv-waypoint-confirmed">{view.editOutcome.confirmedSummary}</div> : null}
      {view.recoveryNote ? <div className="dsv-waypoint-recovery-note">
        <span className={`dsv-badge is-compact dsv-recovery dsv-waypoint-recovery`}>{view.recoveryNote}</span>
      </div> : null}

      {issues.length > 0 ? <div className="dsv-waypoint-issues">
        <div className="dsv-waypoint-sublabel">未解决 / 待关注{view.openIssuesIsAi ? `（${t('aiTag')}）` : turn.waypoint?.openIssuesFromFacts ? `（${t('factTag')}）` : ''}</div>
        <ul className="dsv-waypoint-issue-list">
          {issues.map((issue, i) => <li key={i}>{issue}</li>)}
        </ul>
      </div> : null}

      {level !== 'extreme' ? <div className="dsv-waypoint-high">
        {view.keyDecisions.length > 0 ? <div className="dsv-waypoint-decisions">
          <div className="dsv-waypoint-sublabel">主要成果与关键决策 <span className="dsv-badge is-ai is-compact">{t('aiTag')}</span></div>
          <ul className="dsv-waypoint-decision-list">
            {view.keyDecisions.map((decision, i) => <li key={i}>{decision}</li>)}
          </ul>
        </div> : view.keyResult ? <div className="dsv-waypoint-result">
          <span className="dsv-waypoint-sublabel">主要成果</span>
          <span className="dsv-waypoint-result-text">{view.keyResult}</span>
        </div> : null}
        <div className="dsv-waypoint-numbers" aria-label="关键数字">
          {view.keyNumbers.map((stat) => <span className={`dsv-waypoint-number is-${stat.key}`} key={stat.key}>
            <span className="dsv-waypoint-number-label">{stat.label}</span>
            <span className="dsv-waypoint-number-value">{stat.value}</span>
          </span>)}
        </div>
      </div> : null}

      {showKeySteps ? <div className="dsv-waypoint-keysteps">
        <div className="dsv-waypoint-sublabel">关键步骤与失败恢复</div>
        <ol className="dsv-keysteps">
          {view.keySteps.map((step) => <li key={step.unitId} className={`dsv-keystep is-${step.stateKey} ${step.isError ? 'is-error' : ''}`} data-unit-id={step.unitId} data-state={step.stateKey}>
            <span className="dsv-keystep-main">
              <span className={`dsv-keystep-state is-${step.stateKey}`}>{step.stateLabel}</span>
              <span className="dsv-keystep-title">{step.title}</span>
              {step.sourceStepRangeLabel ? <span className="dsv-keystep-range">{step.sourceStepRangeLabel}</span> : null}
            </span>
            {step.errorLabel || step.recoveryNote || editTextFor(step) || step.waitNote ? <span className="dsv-keystep-meta">
              {step.errorLabel ? <span className="dsv-badge is-error is-compact">{step.errorLabel}</span> : null}
              {step.recoveryNote ? <span className="dsv-badge is-compact dsv-recovery dsv-keystep-recovery">{step.recoveryNote}</span> : null}
              {editTextFor(step) ? <span className="dsv-keystep-edit">{editTextFor(step)}</span> : null}
              {step.waitNote ? <span className="dsv-keystep-wait">{step.waitNote}</span> : null}
            </span> : null}
          </li>)}
        </ol>
        {view.stepsTotal > view.keySteps.length
          ? <div className="dsv-note">关键步骤 {view.keySteps.length} / 共 {view.actionCount} 个步骤；完整步骤见下方“查看步骤（{view.actionCount}）”。</div>
          : null}
      </div> : null}

      <div className="dsv-waypoint-toggles">
        {compactHistory ? <button
          type="button"
          className="dsv-btn dsv-history-toggle is-open"
          aria-expanded={true}
          aria-controls={previewId}
          onClick={toggleHistory}
        >收起小结</button> : null}
        {hasSteps ? <button
          type="button"
          className={`dsv-btn dsv-steps-toggle ${stepsOpen ? 'is-open' : ''}`}
          aria-expanded={stepsOpen && hasSteps}
          aria-controls={stepsId}
          onClick={toggleSteps}
        >{stepsOpen ? '收起步骤' : `查看步骤（${view.actionCount}）`}</button> : null}
        <button
          type="button"
          className={`dsv-btn dsv-six-toggle ${summaryOpen ? 'is-open' : ''}`}
          aria-expanded={summaryOpen}
          aria-controls={sixId}
          onClick={toggleSix}
        >{summaryOpen ? '收起六项小结' : '查看六项小结'}</button>
      </div>
    </div>

    {hasSteps && stepsOpen && shownSteps ? <div className="dsv-steps" id={stepsId}>
      <div className="dsv-steps-head">
        <span className="dsv-steps-title">本轮步骤</span>
        <span className="dsv-steps-count">已显示 {shownSteps.shownCount} / {shownSteps.total} 个步骤</span>
        {shownSteps.hasMore ? <span className="dsv-steps-remaining">还有 {shownSteps.remaining} 个步骤未加载</span> : null}
      </div>
      <ol className="dsv-steprows">
        {shownSteps.rows.map((step: TurnStepRow) => {
          const editText = editTextFor(step)
          const rowStep: TurnStepRow = editText === step.editSummary ? step : { ...step, editSummary: editText }
          return <li key={step.unitId} className={`dsv-steprow is-state-${step.stateKey} ${step.isError ? 'is-error' : ''} ${step.stateKey === 'active' || step.stateKey === 'waiting_user' ? 'is-active' : ''}`} data-unit-id={step.unitId} data-state={step.stateKey} data-action-id={step.actionId}>
          <StepMeta step={rowStep} t={t} />
          {onEvidence ? <button
            type="button"
            className="dsv-btn is-quiet dsv-steprow-evidence"
            data-action="evidence"
            aria-label={`${t('evidence.view')}：${step.title}`}
            onClick={() => onEvidence(step.unitId)}
          >{t('evidence.view')}</button> : null}
        </li>
        })}
      </ol>
      {shownSteps.hasMore ? <button type="button" className="dsv-btn dsv-steps-more" onClick={moreSteps}>
        加载更多步骤（剩余 {shownSteps.remaining}）
      </button> : null}
      <div className="dsv-note dsv-steps-foot">已显示 {shownSteps.shownCount} / {shownSteps.total} 个步骤{shownSteps.hasMore ? `，还有 ${shownSteps.remaining} 个步骤` : '，已全部显示'}。</div>
    </div> : null}

    {summaryOpen ? <div className="dsv-waypoint-body dsv-waypoint-six" id={sixId}>
      <ol className="dsv-six">
        <li><span className="dsv-six-label">做了什么</span><span className="dsv-six-value">{view.six.doneSummary} <span className="dsv-muted">（{view.six.doneSummaryIsAi ? 'AI 解读' : '事实汇总'}）</span></span></li>
        <li><span className="dsv-six-label">改了哪些文件</span><span className="dsv-six-value">{fileLine}
          {view.six.editNotices.length > 0 ? <span className="dsv-six-sub">{view.six.editNotices.map((n, i) => <span key={`${n.unitId ?? 'turn'}-${n.kind}-${i}`} className={`dsv-editnotice-item is-${n.kind}`}>{n.text}</span>)}</span> : null}
          {view.six.editNotices.length > 0 && view.six.confirmedEditSummary ? <span className="dsv-six-sub dsv-six-confirmed">{view.six.confirmedEditSummary}</span> : null}
          {' '}<span className="dsv-muted">（事实）</span></span></li>
        <li><span className="dsv-six-label">遗留项</span><span className="dsv-six-value">{view.six.openIssues.length > 0
          ? <span className="dsv-six-sub">{view.six.openIssues.map((x, i) => <span key={i}>· {x}</span>)}</span>
          : <span className="dsv-muted">无记录</span>}{view.six.openIssues.length > 0 && (view.six.openIssuesIsAi || turn.waypoint?.openIssuesFromFacts) ? <span className="dsv-muted">{view.six.openIssuesIsAi?'（AI 解读）':'（事实）'}</span> : null}</span></li>
        <li><span className="dsv-six-label">方向变化</span><span className="dsv-six-value">{view.six.shiftLabel}{view.topicReset ? `（${view.topicResetReason || '新话题'}）` : ''}</span></li>
        <li><span className="dsv-six-label">耗时与试错</span><span className="dsv-six-value">{formatDuration(stats.durationMs)} · 执行步骤 {stats.stepCount} · 整理为 {view.actionCount} 个步骤 · 工具 {stats.toolCount} · 工具报错 {stats.errorCount} · 重试 {stats.retryCount}{!factsOnly ? ` · 有效排除 ${stats.ruledOutCount} · AI 其他尝试 ${stats.detourCount} · 分支 ${stats.tangentCount}` : ''} <span className="dsv-muted">（事实）</span></span></li>
        <li><span className="dsv-six-label">关键决策依据</span><span className="dsv-six-value">{view.six.keyDecisions.length > 0
          ? <span className="dsv-six-sub">{view.six.keyDecisions.map((d, i) => <span key={i}>· {d}</span>)}</span>
          : <span className="dsv-muted">暂无</span>}{view.six.keyDecisions.length > 0 && view.six.keyDecisionsIsAi ? <span className="dsv-muted">（AI 解读）</span> : null}</span></li>
      </ol>
      <div className="dsv-detail-actions dsv-waypoint-actions" style={{ paddingLeft: 0 }}>
        <CopyJourneyButton text={turnMarkdown(turn, journey, { factsOnly, paused })} label="复制 Markdown 小结" t={t} showToast={showToast} />
        <JumpButton sessionId={journey.sessionId} turn={turn.turnIndex}
          seq={turnJumpSeq(turn)} t={t} quiet />
        {/* Coverage is summarised once at the view level (`部分步骤尚未解读`);
            the per-turn watermark is diagnostics only and never printed here. */}
        {view.six.timeText ? <span className="dsv-note" style={{ marginLeft: 'auto', alignSelf: 'center' }}>本轮结束 {view.six.timeText}</span> : null}
      </div>
    </div> : null}
  </section>
}
