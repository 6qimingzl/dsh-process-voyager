import type { ProcessAlert, SessionJourney, TurnJourney } from './types.ts'
import { basename, formatDuration } from './facts.ts'
import {
  DETOUR_STREAK_THRESHOLD, REPEATED_EDIT_THRESHOLD, REPEATED_ERROR_THRESHOLD,
  STALL_CRITICAL_MS, STALL_WARN_MS, WAIT_LONG_MS,
} from './grouping.ts'

const ALERT_RANK: Record<ProcessAlert['type'], number> = {
  waiting_user: 1,
  repeated_error: 2,
  retrying: 2,
  stalled: 3,
  repeated_edit: 4,
  detour_streak: 4,
  long_wait: 5,
}

function rankOf(alert: ProcessAlert): number {
  if (alert.type === 'stalled' && alert.since !== undefined) {
    // 90..180s is the quiet weak hint (priority 6); >=180s is priority 3.
    if (alert.severity === 'warn' && (alert.message.includes('弱提示') || alert.severity === 'warn' && alert.correctionPrompt === undefined && alert.message.indexOf('没有新进展') >= 0)) {
      // computed more precisely below by age
    }
  }
  return ALERT_RANK[alert.type]
}

function latestTurn(journey: SessionJourney): TurnJourney | undefined {
  return journey.turns[journey.turns.length - 1]
}

function cleanGoal(journey: SessionJourney): string {
  const g = (journey.rootGoal.text || '').replace(/\s+/g, ' ').trim()
  return g.length > 120 ? `${g.slice(0, 119)}…` : g
}

function latestErrorLine(turn: TurnJourney | undefined): string {
  if (!turn) return ''
  const tools = turn.units.flatMap((u) => u.tools ?? [])
  for (let i = tools.length - 1; i >= 0; i -= 1) {
    const t = tools[i]
    if (t.isError) return (t.errorMessage || t.resultBrief || `${t.toolName} 失败`).split(/\r?\n/)[0].slice(0, 110)
  }
  return ''
}

function promptPrefix(journey: SessionJourney): string {
  const goal = cleanGoal(journey)
  return goal ? `当前目标：${goal}\n` : ''
}

export function buildCorrectionPrompt(journey: SessionJourney, alert: ProcessAlert): string | undefined {
  const prefix = promptPrefix(journey)
  const turn = latestTurn(journey)
  switch (alert.type) {
    case 'repeated_error': {
      const line = latestErrorLine(turn)
      return `${prefix}我注意到同一轮里已经连续出现 ${turn?.consecutiveErrorCount ?? 2} 次工具报错${line ? `（最近一次：${line}）` : ''}。请先暂停重复尝试，简要说明：当前卡在哪、已排除哪些原因、准备改哪一个地方；再用最小改动验证。`
    }
    case 'repeated_edit': {
      const entries = Object.entries(turn?.fileEditCounts ?? {}).filter(([, n]) => n >= REPEATED_EDIT_THRESHOLD).sort((a, b) => b[1] - a[1])
      const [file, count] = entries[0] ?? ['', REPEATED_EDIT_THRESHOLD]
      return `${prefix}我注意到 ${basename(file) || '同一个文件'} 在本轮已修改 ${count} 次。请先暂停继续改同一个文件，核对：现在的假设是什么、缺哪条证据、上一次修改是否真的解决了问题；先做最小验证再继续。`
    }
    case 'detour_streak': {
      const names = (turn?.units ?? []).filter((u) => u.ai?.role === 'detour').slice(-DETOUR_STREAK_THRESHOLD).map((u) => u.ai?.extremeTitle || u.factTitle)
      return `${prefix}最近几个小步看起来在绕路${names.length ? `（${names.join(' → ')}）` : ''}。请先停下，重新陈述当前目标、已经确认的事实，以及还没有验证的关键假设；如果方向错了，请直接说明并换一条更小的验证路径。`
    }
    case 'stalled': {
      return `${prefix}已经有一段时间没有看到新的进展了。请先简要说明：当前在做什么、是否在等待外部结果、下一步准备做什么；如果卡住了，请直接说出卡点。`
    }
    case 'long_wait':
      return undefined
    default:
      return undefined
  }
}

/** Pure, deterministic: no model call, no network, no reading of UI state. */
export function computeAlerts(journey: SessionJourney, now: number): ProcessAlert[] {
  const alerts: ProcessAlert[] = []
  const turn = latestTurn(journey)
  if (!turn || journey.activeStatus === 'idle') return alerts
  const active = journey.turnActive === true
  const status = journey.activeStatus
  const activeUnit = journey.activeUnitId ? turn.units.find((u) => u.unitId === journey.activeUnitId) : undefined
  const activeTools = activeUnit?.tools ?? []

  if (status === 'waiting_user' && active) {
    const label = journey.pendingConfirmation?.label || activeTools.find((t) => t.intentCategory === 'ask_user' && t.endedAt === undefined)?.targetSummary || '继续执行'
    alerts.push({
      type: 'waiting_user', severity: 'critical', message: `需要你确认：${label}`,
      since: journey.pendingConfirmation?.since, targetUnitId: activeUnit?.unitId,
    })
  }
  if (status === 'retrying' && active && journey.retryInfo) {
    const r = journey.retryInfo
    alerts.push({
      type: 'retrying', severity: 'warn',
      message: `模型连接异常，正在重试${r.maxRetries ? ` (${r.retry}/${r.maxRetries})` : ` (${r.retry})`}`,
      since: r.at, targetUnitId: activeUnit?.unitId,
    })
  }
  if (active && turn.consecutiveErrorCount >= REPEATED_ERROR_THRESHOLD) {
    const a: ProcessAlert = {
      type: 'repeated_error', severity: 'warn',
      message: `连续 ${turn.consecutiveErrorCount} 次工具报错`,
      targetUnitId: activeUnit?.unitId,
    }
    a.correctionPrompt = buildCorrectionPrompt(journey, a)
    alerts.push(a)
  }
  const repeated = Object.entries(turn.fileEditCounts).filter(([, n]) => n >= REPEATED_EDIT_THRESHOLD).sort((a, b) => b[1] - a[1])
  if (active && repeated.length > 0) {
    const [file, count] = repeated[0]
    const target = [...turn.units].reverse().find((u) => u.fileChanges.includes(file))?.unitId ?? activeUnit?.unitId
    const a: ProcessAlert = {
      type: 'repeated_edit', severity: 'warn',
    // Natural wording: the per-file confirmed-edit count, not an ambiguous ×N.
    message: `${basename(file)} 本轮已修改 ${count} 次`,
      targetUnitId: target,
    }
    a.correctionPrompt = buildCorrectionPrompt(journey, a)
    alerts.push(a)
  }
  if (active) {
    let streak = 0
    for (let i = turn.units.length - 1; i >= 0; i -= 1) {
      if (turn.units[i].ai?.role === 'detour') streak += 1
      else break
    }
    if (streak >= DETOUR_STREAK_THRESHOLD) {
      const a: ProcessAlert = {
        type: 'detour_streak', severity: 'warn',
        message: `连续 ${streak} 个小步疑似绕路`,
        targetUnitId: activeUnit?.unitId,
      }
      a.correctionPrompt = buildCorrectionPrompt(journey, a)
      alerts.push(a)
    }
  }
  if (status === 'waiting_tool' && active) {
    const open = activeTools.filter((t) => t.endedAt === undefined).sort((a, b) => a.startedAt - b.startedAt)
    const oldest = open[0]
    if (oldest && now - oldest.startedAt > WAIT_LONG_MS) {
      alerts.push({
        type: 'long_wait', severity: 'warn',
        message: `正在等待：${oldest.actionLabelZh}（已 ${formatDuration(now - oldest.startedAt)}）`,
        since: oldest.startedAt, targetUnitId: activeUnit?.unitId,
      })
    }
  }
  if (active && status === 'thinking' && typeof journey.lastActivityAt === 'number') {
    const quietMs = now - journey.lastActivityAt
    if (quietMs >= STALL_WARN_MS) {
      const critical = quietMs >= STALL_CRITICAL_MS
      const a: ProcessAlert = {
        type: 'stalled', severity: critical ? 'critical' : 'warn',
        message: critical ? `已 ${formatDuration(quietMs)} 没有新进展` : `已 ${formatDuration(quietMs)} 没有新输出（弱提示）`,
        since: journey.lastActivityAt, targetUnitId: activeUnit?.unitId,
      }
      if (critical) a.correctionPrompt = buildCorrectionPrompt(journey, a)
      alerts.push(a)
    }
  }

  alerts.sort((a, b) => {
    const ra = a.type === 'stalled' && a.severity === 'warn' ? 6 : rankOf(a)
    const rb = b.type === 'stalled' && b.severity === 'warn' ? 6 : rankOf(b)
    return ra - rb
  })
  return alerts
}

export function pickPrimaryAlert(alerts: ProcessAlert[]): ProcessAlert | undefined {
  return alerts[0]
}
