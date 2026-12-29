import {historicalError,preciseIssues,historyConclusion} from './historyFacts.ts'
import type { SessionJourney, TurnJourney } from './types.ts'
import { resolveJourneyOutcome, resolveTurnOutcome, type TurnOutcomeFact } from './types.ts'
import { basename, formatDuration, uniquePaths } from './facts.ts'
import { linkedRecoveryNote, unitRecoverySummary, waypointStaleNotice } from './liveView.ts'
import { errorReviewForTurn } from './errorReview.ts'
import { factNarrativeForTurn, safeUnitsNarrative, turnCoverage } from './displayNarrative.ts'
import { publicTargetDisplay } from './privateTarget.ts'

export { resolveJourneyOutcome, resolveTurnOutcome } from './types.ts'
export type { TurnOutcomeFact, TurnOutcomeState } from './types.ts'

const SHIFT_LABEL: Record<string, string> = { continue: '继续', adjust: '微调', new_topic: '切换新话题' }

export interface MarkdownExportOptions {
  /**
   * Facts-only export: hides AI prose/interpretation and never emits AI
   * zero-counts. The default also omits AI counts whenever the turn waypoint
   * is not AI-generated.
   */
  factsOnly?: boolean
  /** Paused: existing AI prose stays visible, but no auto update may be promised for a stale summary. */
  paused?: boolean
  /** Opt-in localized generic reason for bare protocol tokens (e.g. ToolError)
   * in the error-review section. When omitted, existing callers/legacy
   * fixtures keep the already-sanitized short detail unchanged (B9-5). */
  lang?: 'zh' | 'en'
}

/**
 * Legacy shape kept for existing callers (liveView/fishbone). New shared
 * factual mapping lives in `resolveTurnOutcome` / `resolveJourneyOutcome`.
 * A missing reason is never success.
 */
export interface TurnOutcomeInfo { label: string; status: 'completed' | 'aborted' | 'failed' }

/** @deprecated Prefer `resolveTurnOutcome(turn, journey)` for factual exports/UI. */
export function outcomeFromEndReason(reason: string | undefined): TurnOutcomeInfo {
  const raw = typeof reason === 'string' ? reason.trim() : ''
  if (!raw) return { label: '结束状态未记录', status: 'failed' }
  if (raw === 'completed') return { label: '已完成', status: 'completed' }
  if (raw === 'aborted' || raw === 'interrupted' || raw === 'forked') return { label: '已中止', status: 'aborted' }
  if (raw === 'blocked') return { label: '已阻断', status: 'failed' }
  if (raw === 'max-tokens') return { label: '达到输出上限', status: 'failed' }
  return { label: '未完成', status: 'failed' }
}

function targetLabel(paths: string[]): string {
  const first = publicTargetDisplay(basename(paths[0] ?? ''))
  return paths.length > 1
    ? `${first} 等 ${paths.length} 个目标`
    : first
}

/** Deterministic real issues for facts-only export (never AI prose). */
function factIssuesForTurn(turn: TurnJourney): string[] {
  const out: string[] = []
  for (const u of turn.units) {
    const failed = u.failedEditTargets ?? []
    const unconfirmed = u.unconfirmedEditTargets ?? []
    if (failed.length > 0) out.push(`修改失败：${targetLabel(failed)}`)
    if (unconfirmed.length > 0) out.push(`修改结果待确认：${targetLabel(unconfirmed)}`)
    if (u.errorCount > 0 && failed.length === 0) out.push(historicalError(u))
  }
  return Array.from(new Set(out)).slice(0, 4)
}

/** Per-unit recovery notes share liveView's linked-evidence rules (A2). */
function recoveryNotesForTurn(turn: TurnJourney): string[] {
  const notes: string[] = []
  for (const u of turn.units) {
    const note = linkedRecoveryNote(u)
    if (note) {
      notes.push(`${publicTargetDisplay(u.factTitle)}：${note}`)
      continue
    }
    const summary = unitRecoverySummary(u)
    if (summary.errors > 0) notes.push(`${publicTargetDisplay(u.factTitle)}：未确认恢复（${summary.unresolved} 项待核查）`)
  }
  return notes
}

export function turnMarkdown(turn: TurnJourney, journey: SessionJourney, options: MarkdownExportOptions = {}): string {
  const factsOnly = options.factsOnly === true
  const paused = options.paused === true
  const outcome = resolveTurnOutcome(turn, journey)
  const wp = turn.waypoint
  const wpIsAi = wp?.isAiGenerated === true
  // B2: a late verified reply outran the old AI summary. Say so in the copied
  // body; factsOnly / paused must never promise an automatic update.
  const staleNotice = waypointStaleNotice(turn, { factsOnly, paused })
  // AI interpretation is shown (and clearly labelled) only when the waypoint
  // itself is AI-generated and facts-only is off. A non-AI waypoint never gets
  // fabricated "有效排除 0 · 绕路 0 · 旁支 0" counters.
  // Topic-reset and direction flags are only written by the AI patch/cache
  // paths, even if the waypoint headline itself is factual (or is absent).
  const showTopicReset = !factsOnly && turn.isTopicReset
  const showAi = !factsOnly && wpIsAi
  const files = Object.entries(turn.fileEditCounts)
  const confirmedCount = files.length
  const failedTargets = uniquePaths(turn.units.flatMap((u) => u.failedEditTargets ?? []))
  const unconfirmedTargets = uniquePaths(turn.units.flatMap((u) => u.unconfirmedEditTargets ?? []))
  const fileLine = files.length > 0
    ? `${files.map(([f, n]) => `${publicTargetDisplay(basename(f))}${n > 1 ? `（修改 ${n} 次）` : ''}`).join('、')}（确认改动 ${confirmedCount} 个文件）`
    : '确认改动 0 个文件'
  const failedLine = failedTargets.length > 0 ? `；修改失败：${targetLabel(failedTargets)}` : ''
  const unconfirmedLine = unconfirmedTargets.length > 0 ? `；修改结果待确认：${targetLabel(unconfirmedTargets)}` : ''
  const recoveryNotes = recoveryNotesForTurn(turn)
  const recoveryLine = recoveryNotes.length > 0 ? `；恢复情况：${recoveryNotes.join('；')}` : ''

  const lines: string[] = []
  const titleSuffix = outcome.state === 'completed' ? '' : ` · ${outcome.label}`
  lines.push(`### 中转节点 · 第 ${turn.turnIndex} 轮${showTopicReset ? '（新话题起点）' : ''}${titleSuffix}`)
  if (turn.userPromptBrief) lines.push(`> 用户诉求：${turn.userPromptBrief}`)
  if (outcome.state === 'active') {
    lines.push(`> **本轮状态**（事实）：${outcome.label}`)
  } else if (outcome.state === 'completed') {
    lines.push('> **本轮结果**（事实）：已完成')
  } else if (outcome.state === 'incomplete') {
    lines.push('> **本轮结果**（事实）：结束状态未记录（未确认完成）')
  } else {
    const raw = outcome.endReason
    const detail = raw && raw !== 'completed' && !outcome.label.includes(raw) ? `（${raw}）` : ''
    lines.push(`> **本轮结果**（事实）：${outcome.label}${detail}`)
  }
  lines.push('')
  if (staleNotice) {
    lines.push(`> **旧小结状态**：${staleNotice}`)
    lines.push('')
  }

  // 1. What was done (AI prose labelled AI; facts-only never presents it as fact).
  let item1: string
  let item1IsAi = false
  if (wpIsAi && factsOnly) item1 = '仅事实模式，已隐藏 AI 解读'
  else {
    // Old cached AI text is display-checked: valid prose is kept, leaked /
    // filler prose falls back to this turn's deterministic local facts.
    // Extreme unsupported claims ("所有测试命令均已失败") are checked against
    // this turn's own facts just like leaks/filler, then fall back to facts.
    const safeDone = safeUnitsNarrative(wp?.doneSummary, turn.units)
    item1 = safeDone
      || (outcome.state === 'active' ? '本轮进行中，尚无小结' : '本轮尚无汇总')
    // Label the prose by what is actually shown: a rejected AI summary falls
    // back to facts and must not still be labelled "AI 解读".
    item1IsAi = wpIsAi && safeDone !== ''
    if (!safeDone && wp?.doneSummary && factNarrativeForTurn(turn).doneSummary) {
      item1 = factNarrativeForTurn(turn).doneSummary
    }
  }
  if(!item1IsAi)item1=historyConclusion(turn,item1)
  lines.push(`1. **做了什么**${item1IsAi ? (staleNotice ? '（AI 解读 · 旧小结未覆盖新答复）' : '（AI 解读）') : '（事实汇总）'}：${item1}`)

  // 2. Files (facts only).
  lines.push(`2. **改了哪些文件**（事实）：${fileLine}${failedLine}${unconfirmedLine}${recoveryLine}`)

  // 3. Open issues (AI interpretation labelled; facts-only derives deterministic facts).
  let issues: string[]
  let issuesLabel: string
  if (showAi) {
    const rawIssues = wp?.openIssues ?? []
    const safeIssues = rawIssues.map((x) => safeUnitsNarrative(x, turn.units)).filter(Boolean)
    if (safeIssues.length > 0) { issues = safeIssues; issuesLabel = wp?.openIssuesFromFacts?'（事实）':'（AI 解读）' }
    else if (rawIssues.length > 0) { issues = factIssuesForTurn(turn); issuesLabel = '（事实）' }
    else { issues = []; issuesLabel = '（AI 解读）' }
  } else if (wp && !wpIsAi) {
    const rawIssues = wp.openIssues ?? []
    const safeIssues = rawIssues.map((x) => safeUnitsNarrative(x, turn.units)).filter(Boolean)
    issues = safeIssues.length > 0 ? safeIssues : (rawIssues.length > 0 ? factIssuesForTurn(turn) : [])
    issuesLabel = '（事实）'
  } else {
    issues = factIssuesForTurn(turn)
    issuesLabel = '（事实）'
  }
  if(issuesLabel==='（事实）')issues=preciseIssues(turn,issues)
  const issuesHiddenNote = wpIsAi && factsOnly && issues.length === 0 ? '（仅事实模式，已隐藏 AI 遗留项）' : ''
  lines.push(`3. **遗留项**${issuesLabel}：${issues.length ? issues.map((x) => `\n   - ${x}`).join('') : `${issuesHiddenNote || '无记录'}`}`)

  // 4. Direction shift.
  const shift = factsOnly ? undefined : (turn.shiftFromPrev || wp?.shiftFromPrev)
  const direction = factsOnly ? '未作判断（仅事实模式）' : (shift ? SHIFT_LABEL[shift] || shift : '继续')
  lines.push(`4. **方向变化**：${direction}${showTopicReset ? `（${turn.topicResetReason || '新话题'}）` : ''}`)

  // 5. Facts: elapsed time, execution steps, actions, tools, errors, edits.
  //    Execution steps = stats.stepCount; actions = units. AI counters never go here.
  const s = turn.stats
  const factBits = [
    `耗时 ${formatDuration(s.durationMs)}`,
    `执行步骤 ${s.stepCount}`,
    `行动 ${turn.units.length}`,
    `工具调用 ${s.toolCount}`,
    `工具报错 ${s.errorCount}`,
    `编辑失败 ${s.editFailureCount ?? 0}`,
    `重试 ${s.retryCount}`,
    `确认改动 ${confirmedCount} 个文件`,
    `反复改 ${s.repeatedEditCount}`,
  ]
  lines.push(`5. **耗时与试错/报错次数**（事实）：${factBits.join(' · ')}`)

  // 6. AI interpretation / decisions. AI-only counters live only in this block.
  if (showAi) {
    const safeDecisions = (wp?.keyDecisions ?? []).map((x) => safeUnitsNarrative(x, turn.units)).filter(Boolean)
    const decisions = safeDecisions.length ? `\n   - ${safeDecisions.join('\n   - ')}` : '暂无'
    const staleTag = staleNotice ? ' · 旧小结未覆盖新答复' : ''
    lines.push(`6. **关键决策依据**（AI 解读${staleTag}）：${decisions}`)
    lines.push(`   - **AI 分类统计**（AI 解读${staleTag}）：有效排除 ${s.ruledOutCount} · 绕路 ${s.detourCount} · 旁支 ${s.tangentCount}`)
  } else if (wpIsAi && factsOnly) {
    lines.push('6. **关键决策依据**：已隐藏（仅事实模式）')
  } else {
    lines.push('6. **关键决策依据**：无（尚未进行 AI 解读）')
  }

  // §9 B 报错排查: factual, same source as the narrow tab / panorama / detail.
  // No errors -> no section. Recovered history stays listed with its evidence;
  // the heading omits zero recovered counts so unresolved-only exports never
  // claim `已恢复`. AI hints are optional and clearly labelled (never in factsOnly).
 const errorReview = errorReviewForTurn(turn, undefined, { factsOnly, ...(options.lang ? { lang: options.lang } : {}) })
  if (errorReview.errorCount > 0) {
    lines.push(`**${errorReview.heading}**（事实）`)
    for (const item of errorReview.items) {
      const evidence = item.evidenceToolCallIds.length > 0
        ? `；证据：${item.evidenceToolCallIds.map((id, i) => {
          const seq = item.evidence?.[i]?.seq
          return typeof seq === 'number' && Number.isFinite(seq) ? `${id}（事件 #${seq}）` : id
        }).join('、')}`
        : ''
      const safeHint = !factsOnly ? safeUnitsNarrative(item.aiHint, turn.units) : ''
      const hint = safeHint ? `（AI 提示，仅供参考：${safeHint}）` : ''
      lines.push(`- ${item.title}：${item.reason}（${item.meta}${evidence}）${hint}`)
    }
  }
  lines.push('')

  // Coverage is a single human status, not a raw event watermark: only a
  // genuinely partial interpretation says `部分步骤尚未解读`; complete / none /
  // facts-only stay silent (no `#0`, no invented coverage).
  const coverage = turnCoverage(turn, { factsOnly })
  const coverageText = coverage.state === 'partial' && coverage.notice ? ` · ${coverage.notice}` : ''
  const modeNote = showAi
    ? 'AI 解读可能不完整，请以事实与证据为准'
    : wpIsAi && factsOnly
      ? '仅事实模式，已隐藏 AI 解读'
      : wp
        ? '尚未进行 AI 解读'
        : '尚未生成小结'
  lines.push(`<sub>状态：${outcome.label}${coverageText} · ${modeNote}</sub>`)
  return lines.join('\n')
}

export function journeyMarkdown(journey: SessionJourney, options: MarkdownExportOptions = {}): string {
  const lines: string[] = []
  lines.push(`# 过程领航员 · 全程复盘`)
  lines.push('')
  // Compatible snapshots may mark a refined goal as model-derived. Do not
  // expose that prose in facts-only mode; preserve the first recorded user
  // request without asserting that a later request was the original goal.
  if (options.factsOnly === true && journey.rootGoal.isAiRefined === true) {
    const firstRequest = journey.turns.find((turn) => turn.userPromptBrief.trim())?.userPromptBrief
    if (firstRequest) lines.push(`**首条已记录用户诉求**：${firstRequest}`)
  } else if (journey.rootGoal.text) lines.push(`**总目标**：${journey.rootGoal.text}`)
  lines.push('')
  for (const turn of journey.turns) {
    lines.push(turnMarkdown(turn, journey, options))
    lines.push('')
  }
  if (journey.turns.length === 0) lines.push('暂无已发生的轮次。')
  const overall = resolveJourneyOutcome(journey)
  const statusText = journey.turns.length === 0 && journey.turnActive !== true ? '尚无已发生的轮次' : overall.label
  lines.push(`<sub>状态：${statusText} · 导出时间 ${new Date().toLocaleString('zh-CN')}</sub>`)
  return lines.join('\n')
}
