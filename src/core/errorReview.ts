import {displayActionToken} from './story/activity.ts'
/**
 * §9 B — 报错排查 (error review) fact model.
 *
 * Single deterministic source of truth for the narrow action list, panorama /
 * fishbone error filter, detail and Markdown. It is derived ONLY from:
 *   - A's `turnRecoveryLedger` (structured failure identity, evidence, link,
 *     unitCompleted), and
 *   - the failing tool's structured `actionLabelZh` / safe target / sanitized
 *     error brief.
 * Never calls an AI model, never reads AI prose to decide failure/recovery, and
 * never exposes a raw command, full argument blob, cwd or secret.
 *
 * Counting model (deliberately 1:1 with A's ledger):
 *   - every ledger item becomes EXACTLY one `ErrorReviewItem`:
 *       * `tool_error` = one failed non-edit tool call;
 *       * `failed_edit` = one failed/unconfirmed edit target;
 *     a failed structured edit call is represented by its failed target(s) and
 *     is never also counted as a `tool_error`;
 *   - `ErrorReviewItem.failureCount` is 1 per item, so
 *       `errorCount === items.length === sum(failureCount) === ledger.errors`.
 *   - `actionCount` = distinct unitIds that have at least one item (a group of
 *     two cards counts its failing member actions, never the card count).
 *   - recovered counts only evidence on an action whose unit is confirmed
 *     completed (A's `unitCompleted`): evidence on an open/failed action stays
 *     `待核查`. Recovered items remain in the list and remain error-filter hits.
 */
import type {
  IntentUnit, OperationFailure, RecoveryEvidenceRef, RunStatus, SessionJourney, ToolActivity, ToolIntentCategory, TurnJourney,
} from './types.ts'
import { basename } from './facts.ts'
import { redactSecrets } from './redact.ts'
import { redactFocusSecrets, turnRecoveryLedger, type TurnRecoveryLedger, type TurnRecoveryLedgerItem } from './liveView.ts'
import { containsPrivateTargetText, isPrivatePlaceholder, publicTargetDisplay, scrubPrivateTargetsText } from './privateTarget.ts'

export { fishboneErrorPresentation } from './fishboneView.ts'
export type { FishbonePresentationOptions } from './fishboneView.ts'

export type ErrorRecoveryState = 'unresolved' | 'recovered'

export interface ErrorReviewItem {
  /** Deterministic, level-independent identity (safe; never raw command/args). */
  key: string
  /** Owning action; for a group node this is always the failing MEMBER unit. */
  unitId: string
  turnIndex: number
  turnId: string
  kind: 'tool_error' | 'failed_edit'
  unconfirmedEdit?:boolean
  /** Separate from protocol errors, still exactly one review item. */
  operationFailure?: OperationFailure
  /** Failed call id (for direct evidence drawer jump); absent only when the source call is not available. */
  toolCallId?: string
  /** Redacted action type: 运行测试 / 运行命令 / 修改文件 / 读取文件 … */
  actionLabel: string
  /** 1-based ordinal when a title would otherwise repeat (same action type / same base title). */
  ordinal?: number
  /** Safe basename / short target summary; never a full sensitive path or raw command. */
  target?: string
  /** Number of failed edit targets represented by this item (1 for tool errors). */
  targetCount?: number
  /** Ledger failures represented by this item (always 1; errorCount = sum). */
  failureCount: number
  /** Line 1: failed action + safe target; never repeats `reason`. */
  title: string
  /** Line 2: sanitized short error reason + edit confirmation state; never repeats `title`. */
  reason: string
  recovery: ErrorRecoveryState
  recoveryText: '待核查' | '已恢复'
  /** Later successful calls (from A ledger) proving recovery of this failure. */
  evidenceToolCallIds: string[]
  neutralRetry?: {unitId:string;toolCallId:string}
  /** Same evidence with sequence/step location (safe structured facts). */
  evidence?: RecoveryEvidenceRef[]
  recoveryLink?: 'explicit_retry' | 'same_action'
  turnLabel: string
  /** Line 3: `第 N 轮 · 待核查/已恢复 · 查看证据`. */
  meta: string
  /** Direct jump to the failing item (member unit + failed call when known). */
  evidenceRef?: { unitId: string; toolCallId?: string }
  /** Optional caller-supplied AI explanation hint; never overrides facts; absent in factsOnly. */
  aiHint?: string
}

export interface ErrorReviewSummary {
  /** Distinct unitIds with at least one failure item. */
  actionCount: number
  /** Sum of failureCount === items.length === ledger errors (never duplicated). */
  errorCount: number
  /** Portion of review items which are definite operation failures without a tool protocol error. */
  operationFailureCount?: number
  recovered: number
  unresolved: number
  /** Compatible filter/action hit count: hit cards in a filter result, distinct actions otherwise. */
  hits: number
  items: ErrorReviewItem[]
  /** `报错排查：A 个行动 · E 个错误 · R 项已恢复 · U 项待核查` (zero parts omitted when empty). */
  heading: string
  factsOnly: boolean
}

/** Optional caller-supplied AI hint. Never used as a fact; sanitized; dropped in factsOnly. */
export interface ErrorAiHintInput {
  key?: string
  toolCallId?: string
  unitId?: string
  hint: string
}

export interface ErrorReviewOptions {
  factsOnly?: boolean
  aiHints?: ReadonlyArray<ErrorAiHintInput>
  /** P023: language for the generic structured-failure reason. When omitted,
   * legacy callers keep the already-sanitized short detail (e.g. ToolError)
   * so old contracts stay unchanged; user-facing callers pass an explicit
   * language and get a localized generic phrase instead of a protocol token. */
  lang?: 'zh' | 'en'
}

export interface ErrorReviewCounts {
  actionCount: number
  errorCount: number
  /** Portion of review items which are definite operation failures without a tool protocol error. */
  operationFailureCount?: number
  recovered: number
  unresolved: number
  hits: number
}

const ACTION_LABEL_BY_CATEGORY: Record<ToolIntentCategory, string> = {
  read: '读取文件',
  search: '搜索内容',
  edit: '修改文件',
  test: '运行测试',
  build: '构建项目',
  command: '运行命令',
  web: '联网检索',
  subagent: '子任务',
  ask_user: '询问用户',
  other: '调用工具',
}

const SHELL_CATEGORIES = new Set<ToolIntentCategory>(['test', 'build', 'command'])

const EXTRA_SECRET_RULES: Array<[RegExp, string]> = [
  [/\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{8,}\b/gi, '[已隐藏]'],
  [/\bAKIA[0-9A-Z]{12,}\b/g, '[已隐藏]'],
  [/\bxox[abprs]-[A-Za-z0-9-]{8,}\b/gi, '[已隐藏]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, 'Bearer [已隐藏]'],
  [/(--(?:token|secret|password|passwd|api-key|apikey|auth|authorization)\s+)(\S+)/gi, '$1[已隐藏]'],
  [/\b([A-Za-z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|APIKEY)\s*[=:]\s*)(\S+)/gi, '$1[已隐藏]'],
  [/\b[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|APIKEY)[A-Z0-9_]*\b/g, '[已隐藏]'],
  [/\b(?=[A-Za-z0-9_-]{24,}\b)(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{24,}\b/g, '[已隐藏]'],
]

/** Redact token shapes + command flags + opaque long tokens; collapse control chars. */
function sanitizeText(raw: unknown, max: number): string {
  if (typeof raw !== 'string' || !raw) return ''
  let text = raw
  try { text = redactSecrets(text) } catch { /* keep original, extra rules still run */ }
  text = redactFocusSecrets(text)
  for (const [pattern, replacement] of EXTRA_SECRET_RULES) text = text.replace(pattern, replacement)
  text = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  const chars = Array.from(text)
  return chars.length > max ? `${chars.slice(0, Math.max(0, max - 1)).join('')}…` : text
}

function safeBasename(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  const safe = sanitizeText(raw, 160)
  const base = basename(safe).replace(/^\.+$/, '')
  const display = publicTargetDisplay(base)
  if (isPrivatePlaceholder(display) || display === '私有文件') return display
  return sanitizeText(display, 40)
}

// Reference keys never become labels. Match the exact registered call in this unit;
// redaction, truncation, prefix matching and reparsing displayed text are not identities.
function scopedCallId(tools: ReadonlyMap<string, ToolActivity>, raw: unknown): string {
  return typeof raw === 'string' && raw.length > 0 && tools.has(raw) ? raw : ''
}

function truncateChars(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length > max ? `${chars.slice(0, Math.max(0, max - 1)).join('')}…` : text
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Extract the first useful line/sentence from the failing tool's error text. */
function rawErrorDetail(tool: ToolActivity | undefined): { text: string; hadRaw: boolean } {
  if (!tool) return { text: '', hadRaw: false }
  const em = typeof tool.errorMessage === 'string' ? tool.errorMessage.trim() : ''
  const rb = typeof tool.resultBrief === 'string' ? tool.resultBrief.trim() : ''
  const placeholder = em === '工具返回失败'
  const raw = !placeholder && em ? em : rb
  if (!raw) return { text: '', hadRaw: false }
  const firstLine = raw.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? ''
  if (!firstLine) return { text: '', hadRaw: false }
  let line = sanitizeText(firstLine, 160)
  if (containsPrivateTargetText(line)) line = scrubPrivateTargetsText(line)
  if (containsPrivateTargetText(line)) return { text: '', hadRaw: false }
  // First sentence: `。！？`, a period followed by whitespace/end, or a
  // semicolon followed by whitespace/end. Versions / file names stay intact.
  const sentence = /^(.{2,}?)(?:[。！？]|\.(?=\s|$)|[;；](?=\s|$))/.exec(line)
  if (sentence && sentence[1].trim().length >= 2) line = sentence[1].trim()
  line = truncateChars(line, 48).trim()
  return { text: line, hadRaw: line.length > 0 }
}

/** A bare protocol token (error type/code or one-word status), not a
 * human-readable cause. Pure syntax check on already-sanitized fields only. */
function isMachineDetail(text: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(text)
}

/** Generic localized reason from STRUCTURED facts only (safe error code +
 * tool category / commandReceipt flags). Never reads rejected prose, never
 * invents a start/exit/cause; operationFailure computes exit/test/job reasons
 * separately and keeps precedence. */
function structuredFailureReason(tool: ToolActivity | undefined, lang: 'zh' | 'en'): string {
  const zh = lang === 'zh'
  if (!tool || tool.isError !== true) return ''
  const r = tool.commandReceipt
  const shell = tool.intentCategory === 'test' || tool.intentCategory === 'build' || tool.intentCategory === 'command'
  if (shell || r) {
    if (r?.timedOut === true) return zh ? '命令执行超时' : 'Command timed out'
    if (r?.cancelled === true) return zh ? '命令已取消' : 'Command was cancelled'
    if (r?.stopped === true) return zh ? '命令已停止' : 'Command was stopped'
    if (r?.noStart === true) return zh ? '命令未能启动' : 'Command could not start'
    if (r?.signal) return zh ? '命令被信号终止' : 'Command was terminated by a signal'
    if (shell && typeof tool.errorCode === 'string' && tool.errorCode.trim() !== '') {
      return zh ? '命令执行失败' : 'Command execution failed'
    }
  }
  return zh ? '操作失败' : 'Operation failed'
}

/** Remove a leading title / action prefix so reason never repeats the title. */
function stripLeadingDuplicates(detail: string, titleBase: string, actionLabel: string): string {
  let out = detail.trim()
  if (!out) return ''
  const prefixes = new Set<string>([
    titleBase,
    titleBase.replace(/（第 \d+ 条）$/, ''),
    `${actionLabel}失败`,
    `${actionLabel} 失败`,
    actionLabel,
    '修改失败', '编辑失败', '写入失败', '执行失败', '运行失败', '工具失败', '操作失败',
    'Error', 'error', 'ERROR',
  ])
  let changed = true
  let guard = 0
  while (changed && guard++ < 8) {
    changed = false
    for (const p of prefixes) {
      if (!p) continue
      const re = new RegExp(`^${escapeRegExp(p)}(?:\\s*[:：,，;；·\\-—]\\s*|\\s+|$)`, 'i')
      if (re.test(out)) {
        out = out.replace(re, '').replace(/^[\s:：,，;；·\-—]+/, '')
        changed = true
      }
    }
    const next = out.replace(/^涉及\s*\d+\s*个(?:文件|目标)\s*[:：·,\-]?\s*/, '')
    if (next !== out) { out = next; changed = true }
  }
  return out.trim()
}

function normalizeKeyPath(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  let p = raw.trim()
  if (!p) return ''
  if (/^[A-Za-z]:[\\/]/.test(p)) p = p[0].toLowerCase() + p.slice(1)
  p = p.replace(/\\/g, '/').replace(/\/{2,}/g, '/')
  if (p.length > 1) p = p.replace(/\/+$/, '')
  return p
}

function safeShortTarget(raw: unknown, max = 24): string {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  const s = sanitizeText(raw, max)
  const display = publicTargetDisplay(s)
  if (isPrivatePlaceholder(display) || display === '私有文件') return display
  if (!display || display.length < 2) return ''
  if (/^[{[]/.test(display)) return ''
  if (/\s--\S/.test(display) || /(?:^|\s)(?:curl|wget|powershell|cmd|bash|sh)\s/i.test(display)) return ''
  return display
}

function toolErrorTarget(tool: ToolActivity | undefined, item: TurnRecoveryLedgerItem): string | undefined {
  if (!tool) return undefined
  const category = tool.intentCategory
  if (category === 'read') {
    const b = safeBasename(tool.targetPath || item.target || '')
    return b || undefined
  }
  if (category === 'search' || category === 'web' || category === 'subagent') {
    const t = safeShortTarget(tool.targetSummary || item.target || '')
    return t || undefined
  }
  // Shell/command/test/build targets are commands/args: never put them in a title.
  if (SHELL_CATEGORIES.has(category)) return undefined
  return undefined
}

function actionLabelForTool(tool: ToolActivity | undefined): string {
  if (!tool) return '调用工具'
  const token=SHELL_CATEGORIES.has(tool.intentCategory)?displayActionToken(tool):''
  if(token)return '运行 '+token
  return ACTION_LABEL_BY_CATEGORY[tool.intentCategory] ?? '调用工具'
}

function turnIndexOf(turn: TurnJourney | undefined, unit?: IntentUnit): number {
  if (turn && typeof turn.turnIndex === 'number' && Number.isFinite(turn.turnIndex) && turn.turnIndex > 0) return turn.turnIndex
  const m = /#t(\d+)/.exec(unit?.turnId ?? unit?.unitId ?? '')
  if (m) {
    const n = Number(m[1])
    if (Number.isFinite(n) && n > 0) return n
  }
  return 1
}

function pseudoTurnForUnit(unit: IntentUnit): TurnJourney {
  const ti = turnIndexOf(undefined, unit)
  return {
    turnId: unit.turnId || `${unit.sessionId}#t${ti}`,
    turnIndex: ti,
    userPromptBrief: '',
    startedAt: unit.startedAt,
    ...(unit.endedAt !== undefined ? { endedAt: unit.endedAt } : {}),
    ...(unit.status === 'completed' ? { endReason: 'completed' } : {}),
    isTopicReset: false,
    units: [unit],
    fileEditCounts: {},
    consecutiveErrorCount: 0,
    stats: {
      durationMs: 0, stepCount: 0, toolCount: 0, errorCount: 0, retryCount: 0,
      ruledOutCount: 0, detourCount: 0, tangentCount: 0, repeatedEditCount: 0,
    },
  }
}

interface DraftItem {
  ledger: TurnRecoveryLedgerItem
  unit: IntentUnit | undefined
  kind: 'tool_error' | 'failed_edit'
  unconfirmedEdit?:boolean
  /** Separate from protocol errors, still exactly one review item. */
  operationFailure?: OperationFailure
  callId: string
  actionLabel: string
  target?: string
  targetCount?: number
  baseTitle: string
  fixedOrdinal?: number
  reason: string
  recovery: ErrorRecoveryState
  evidenceToolCallIds: string[]
  neutralRetry?: {unitId:string;toolCallId:string}
  evidence?: RecoveryEvidenceRef[]
  recoveryLink?: 'explicit_retry' | 'same_action'
}

function cloneEvidence(evidence: RecoveryEvidenceRef[] | undefined): RecoveryEvidenceRef[] | undefined {
  if (!evidence || evidence.length === 0) return undefined
  return evidence.map((ref) => ({ ...ref }))
}

/**
 * Build unsuffixed drafts in ledger order. Titles/reasons are computed first
 * with the failing call's target context, then duplicate base titles receive
 * deterministic per-turn `（第 N 条）` ordinals.
 */
function buildDrafts(turn: TurnJourney, ledger: TurnRecoveryLedger, options: ErrorReviewOptions = {}): DraftItem[] {
  const unitsById = new Map<string, IntentUnit>()
  const toolsByUnit = new Map<string, Map<string, ToolActivity>>()
  for (const unit of turn.units ?? []) {
    unitsById.set(unit.unitId, unit)
    const tools = new Map<string, ToolActivity>()
    for (const tool of unit.tools ?? []) {
      if (tool && tool.toolCallId && !tools.has(tool.toolCallId)) tools.set(tool.toolCallId, tool)
    }
    toolsByUnit.set(unit.unitId, tools)
  }

  // Ledger items grouped per unit; later passes need same-call target counts.
  const items = ledger.items ?? []
  const unitItems = new Map<string, TurnRecoveryLedgerItem[]>()
  for (const li of items) {
    const arr = unitItems.get(li.unitId) ?? []
    arr.push(li)
    unitItems.set(li.unitId, arr)
  }

  const drafts: DraftItem[] = []
  const targetlessCounter = new Map<string, number>()

  for (const li of items) {
    const unit = unitsById.get(li.unitId)
    const tools = toolsByUnit.get(li.unitId) ?? new Map<string, ToolActivity>()
    const callId = scopedCallId(tools, li.errorToolCallId)
    const tool = callId ? tools.get(callId) : undefined
    const kind: 'tool_error' | 'failed_edit' = li.kind === 'failed_edit' ? 'failed_edit' : 'tool_error'
    const evidenceToolCallIds = [...(li.evidenceToolCallIds ?? [])]
    const effectiveRecovered = li.recovered === true && li.unitCompleted === true
    const recovery: ErrorRecoveryState = effectiveRecovered ? 'recovered' : 'unresolved'
    const evidence = cloneEvidence(li.evidence)
    const recoveryLink = evidenceToolCallIds.length > 0 ? li.link : undefined

    if (kind === 'tool_error') {
      const actionLabel = actionLabelForTool(tool)
      const target = toolErrorTarget(tool, li)
      const operation=li.operationFailure
      const baseTitle = operation==='job-failed'?'后台任务报告失败':operation==='test-failed'?'测试结果有失败用例':operation==='exit-nonzero'?actionLabel+' 失败':target ? `${actionLabel} ${target} 失败` : actionLabel+(tool&&SHELL_CATEGORIES.has(tool.intentCategory)&&displayActionToken(tool)?' 失败':'失败')
      const detail = rawErrorDetail(tool)
      let reason = detail.hadRaw ? stripLeadingDuplicates(detail.text, baseTitle, actionLabel) : ''
      if (!reason) reason = detail.hadRaw ? '未提供更多错误详情' : '未提供错误详情'
      else if (options.lang && isMachineDetail(reason)) {
        const generic = structuredFailureReason(tool, options.lang)
        if (generic) reason = generic
      }
      if(operation){const r=tool?.commandReceipt;reason=operation==='job-failed'?'后台生产方已报告失败；命令退出码未确认':operation==='test-failed'?(r?.failed!=null&&r.failed>0?`${r.failed} 项测试失败`:'回执报告失败用例'):`命令退出码 ${r?.exitCode??'非零'}`}
      drafts.push({
        ledger: li, unit, kind, callId, actionLabel,
        ...(operation?{operationFailure:operation}:{}),
        ...(target ? { target } : {}),
        baseTitle, reason, recovery, evidenceToolCallIds,
        ...(li.neutralRetry?{neutralRetry:{...li.neutralRetry}}:{}),
        ...(evidence ? { evidence } : {}),
        ...(recoveryLink ? { recoveryLink } : {}),
      })
      continue
    }

    // ---- failed / unconfirmed structured edit ----
    const label = sanitizeText(li.target ?? '', 160)
    const target = safeBasename(label)
    const actionLabel = '修改文件'
    if (!target) {
      // Targetless declared edit failure: `修改文件失败（第 N 项）`.
      const n = (targetlessCounter.get(turn.turnId) ?? 0) + 1
      targetlessCounter.set(turn.turnId, n)
      const detail = rawErrorDetail(tool)
      let extra = detail.hadRaw ? stripLeadingDuplicates(detail.text, '修改文件失败', actionLabel) : ''
      if (extra && !detail.hadRaw) extra = ''
      const confirm = '未确认改动'
      const base = detail.hadRaw ? (extra || '未提供更多错误详情') : '未提供错误详情'
      drafts.push({
        ledger: li, unit, kind, callId, actionLabel,
        baseTitle: `修改文件失败（第 ${n} 项）`, fixedOrdinal: n,
        reason: `${base} · ${confirm}`,
        recovery, evidenceToolCallIds,
        ...(evidence ? { evidence } : {}),
        ...(recoveryLink ? { recoveryLink } : {}),
      })
      continue
    }

    // Is this ledger item a failed target or an unconfirmed-only target?
    const unitFailedKeys = new Set((unit?.failedEditTargets ?? []).map(normalizeKeyPath).filter(Boolean))
    const failedAtSource = (origin: ToolActivity | undefined, itemTarget: string): boolean => {
      if (!origin) return unitFailedKeys.has(normalizeKeyPath(itemTarget))
      if (origin.failedEditedPaths?.length) return origin.failedEditedPaths.some(p => normalizeKeyPath(p) === normalizeKeyPath(itemTarget))
      return origin.isError === true || origin.editOutcome === 'failed'
    }
    const isFailed = li.editTargetOutcome ? li.editTargetOutcome === 'failed' : failedAtSource(tool, label)
    const members = (unitItems.get(li.unitId) ?? []).filter((other) => {
      if (other.kind !== 'failed_edit') return false
      const otherLabel = sanitizeText(other.target ?? '', 160)
      if (!safeBasename(otherLabel)) return false
      const otherCall = scopedCallId(tools, other.errorToolCallId)
      const otherFailed = other.editTargetOutcome ? other.editTargetOutcome === 'failed' : failedAtSource(otherCall ? tools.get(otherCall) : undefined, otherLabel)
      return otherCall === callId && otherFailed === isFailed
    })
    const totalTargets = Math.max(1, members.length)
    const firstOfGroup = members[0] === li
    const firstBasename = members.length > 0 ? safeBasename(sanitizeText(members[0].target ?? '', 160)) || target : target
    const sameCallConfirmed = new Set((tool?.confirmedEditedPaths ?? []).map(normalizeKeyPath).filter(Boolean))
    const sameCallTargets = new Set([...(tool?.editedPaths ?? []), ...(tool?.confirmedEditedPaths ?? []), ...(tool?.failedEditedPaths ?? [])]
      .map(normalizeKeyPath).filter(Boolean))
    // A positive aggregate is about this *one* original call; the failing
    // target still failed. Later recovery has its own label and evidence id.
    const patchProgress = tool?.editOutcome === 'partial' && sameCallConfirmed.size > 0 && sameCallConfirmed.size < sameCallTargets.size
      ? `本次补丁 ${sameCallConfirmed.size}/${sameCallTargets.size} 个目标成功` : ''

    let baseTitle: string
    let reason: string
    if (isFailed) {
      baseTitle = totalTargets > 1 && firstOfGroup
        ? `修改 ${firstBasename} 等 ${totalTargets} 个文件失败`
        : `修改 ${target} 失败`
      const detail = rawErrorDetail(tool)
      const stripped = detail.hadRaw ? stripLeadingDuplicates(detail.text, baseTitle, actionLabel) : ''
      const base = detail.hadRaw ? (stripped || '未提供更多错误详情') : '未提供错误详情'
      const confirm = patchProgress || '未确认改动'
      const countPart = totalTargets > 1 && firstOfGroup ? '涉及 ' + totalTargets + ' 个文件' : ''
      reason = [base, countPart, confirm].filter(Boolean).join(' · ')
    } else {
      baseTitle = totalTargets > 1 && firstOfGroup
        ? `修改 ${firstBasename} 等 ${totalTargets} 个文件结果未确认`
        : `修改 ${target} 结果未确认`
      const confirm = patchProgress ? '修改结果未确认 · ' + patchProgress : '修改结果未确认'
      const countPart = totalTargets > 1 && firstOfGroup ? `涉及 ${totalTargets} 个文件` : ''
      reason = [countPart, confirm].filter(Boolean).join(' · ')
    }
    drafts.push({
      ledger: li, unit, kind, callId, actionLabel, target,unconfirmedEdit:!isFailed,
      targetCount: totalTargets,
      baseTitle, reason, recovery, evidenceToolCallIds,
      ...(evidence ? { evidence } : {}),
      ...(recoveryLink ? { recoveryLink } : {}),
    })
  }
  return drafts
}

function finalizeItems(turn: TurnJourney, drafts: DraftItem[], options: ErrorReviewOptions = {}): ErrorReviewItem[] {
  // Duplicate base titles in this turn get deterministic `（第 N 条）` ordinals.
  const counts = new Map<string, number>()
  for (const d of drafts) {
    if (d.fixedOrdinal !== undefined) continue
    counts.set(d.baseTitle, (counts.get(d.baseTitle) ?? 0) + 1)
  }
  const seen = new Map<string, number>()
  const usedKeys = new Set<string>()
  const turnId = turn.turnId || 'turn' // structural key from the selected source turn, not a public label
  const turnIndex = turnIndexOf(turn)
  const turnLabel = `第 ${turnIndex} 轮`
  const out: ErrorReviewItem[] = []

  for (const d of drafts) {
    let title = d.baseTitle
    let ordinal = d.fixedOrdinal
    if (ordinal === undefined && (counts.get(d.baseTitle) ?? 0) > 1) {
      const n = (seen.get(d.baseTitle) ?? 0) + 1
      seen.set(d.baseTitle, n)
      ordinal = n
      title = `${d.baseTitle}（第 ${n} 条）`
    }
    const unitId = d.unit?.unitId || 'unknown' // d.unit is resolved by exact membership of this turn
    const targetKey = d.target ? `t:${d.target}` : (ordinal !== undefined ? `x:${ordinal}` : 'x:0')
    let key = JSON.stringify([turnId, unitId, d.kind, d.callId || '', targetKey]) // delimiter-safe, internal only
    if (usedKeys.has(key)) {
      let n = 2
      while (usedKeys.has(`${key}#${n}`)) n += 1
      key = `${key}#${n}`
    }
    usedKeys.add(key)
    const item: ErrorReviewItem = {
      key,
      unitId,
      turnIndex,
      turnId,
      kind: d.kind,
      ...(d.unconfirmedEdit?{unconfirmedEdit:true}:{}),
      ...(d.operationFailure?{operationFailure:d.operationFailure}:{}),
      ...(d.callId ? { toolCallId: d.callId } : {}),
      actionLabel: d.actionLabel,
      ...(ordinal !== undefined ? { ordinal } : {}),
      ...(d.target ? { target: d.target } : {}),
      ...(d.targetCount !== undefined ? { targetCount: d.targetCount } : {}),
      failureCount: 1,
      title,
      reason: d.reason,
      recovery: d.recovery,
      recoveryText: d.recovery === 'recovered' ? '已恢复' : '待核查',
      evidenceToolCallIds: [...d.evidenceToolCallIds],
      ...(d.neutralRetry?{neutralRetry:{...d.neutralRetry}}:{}),
      ...(d.evidence ? { evidence: d.evidence.map((ref) => ({ ...ref })) } : {}),
      ...(d.recoveryLink ? { recoveryLink: d.recoveryLink } : {}),
      turnLabel,
      meta: `${turnLabel} · ${d.recovery === 'recovered' ? '已恢复' : '待核查'} · 查看证据`,
      evidenceRef: {
        unitId,
        ...(d.callId ? { toolCallId: d.callId } : {}),
      },
    }
    out.push(item)
  }

  // Optional AI hints are labelled extras only; never override any fact.
  if (!options.factsOnly && options.aiHints && options.aiHints.length > 0) {
    for (const item of out) {
      const hint = options.aiHints.find((h) => (h.key && h.key === item.key)
        || (h.toolCallId && item.toolCallId && h.toolCallId === item.toolCallId)
        || (h.unitId && h.unitId === item.unitId))
      if (!hint) continue
      const text = sanitizeText(hint.hint, 80)
      if (text) item.aiHint = text
    }
  }
  return out
}

function buildReviewItems(turn: TurnJourney, ledger: TurnRecoveryLedger, options: ErrorReviewOptions = {}): ErrorReviewItem[] {
  return finalizeItems(turn, buildDrafts(turn, ledger, options), options)
}

/** Heading from counts; zero recovered is OMITTED so unresolved-only facts never claim `已恢复`. */
export function errorReviewHeading(counts: { actionCount: number; errorCount: number; recovered: number; unresolved: number; operationFailureCount?:number }): string {
  const actionCount = Math.max(0, Math.floor(counts.actionCount || 0))
  const errorCount = Math.max(0, Math.floor(counts.errorCount || 0))
  const recovered = Math.max(0, Math.floor(counts.recovered || 0))
  const unresolved = Math.max(0, Math.floor(counts.unresolved || 0))
  if (errorCount === 0) return '报错排查：无错误'
  const operation=Math.min(errorCount,Math.max(0,Math.floor(counts.operationFailureCount??0)))
  const parts = [`${actionCount} 个行动`, ...(operation?[(errorCount>operation?`${errorCount-operation} 个其他核查项`:''),`${operation} 项操作失败`].filter(Boolean):[`${errorCount} 个错误`])]
  if (recovered > 0) parts.push(`${recovered} 项已恢复`)
  // Always keep the pending count explicit once there are errors. Zero
  // recovered is omitted above so unresolved-only outputs never contain
  // `已恢复` (facts must not imply recovery).
  parts.push(`${unresolved} 项待核查`)
  return `报错排查：${parts.join(' · ')}`
}

function summarize(items: ErrorReviewItem[], hits: number, factsOnly: boolean): ErrorReviewSummary {
  const actionIds = new Set<string>()
  let recovered = 0
  let errorCount = 0
  let operationFailureCount=0
  for (const item of items) {
    actionIds.add(item.unitId)
    errorCount += item.failureCount
    if(item.operationFailure)operationFailureCount+=item.failureCount
    if (item.recovery === 'recovered') recovered += item.failureCount
  }
  const unresolved = Math.max(0, errorCount - recovered)
  return {
    actionCount: actionIds.size,
    errorCount,
    ...(operationFailureCount?{operationFailureCount}:{}),
    recovered,
    unresolved,
    hits,
    items,
    heading: errorReviewHeading({ actionCount: actionIds.size, errorCount, recovered, unresolved,operationFailureCount }),
    factsOnly,
  }
}

/**
 * Turn-wide error review. Reads A's `turnRecoveryLedger` only; `fallbackStatus`
 * is forwarded to the ledger (it never turns open/aborted actions into
 * recovered). Ordinals are deterministic per turn.
 */
export function errorReviewForTurn(turn: TurnJourney, fallbackStatus?: RunStatus, options: ErrorReviewOptions = {}): ErrorReviewSummary {
  const ledger = turnRecoveryLedger(turn, fallbackStatus)
  const items = buildReviewItems(turn, ledger, options)
  const summary = summarize(items, new Set(items.map((i) => i.unitId)).size, options.factsOnly === true)
  return summary
}

/** Per-failure items for one action; `turn` (preferred) keeps turn-wide ordinals identical. */
export function errorReviewItemsForUnit(unit: IntentUnit, turn?: TurnJourney, ledger?: TurnRecoveryLedger, options: ErrorReviewOptions = {}): ErrorReviewItem[] {
  if (turn) {
    const l = ledger ?? turnRecoveryLedger(turn)
    return buildReviewItems(turn, l, options).filter((item) => item.unitId === unit.unitId)
  }
  const pseudo = pseudoTurnForUnit(unit)
  return buildReviewItems(pseudo, ledger ?? turnRecoveryLedger(pseudo), options).filter((item) => item.unitId === unit.unitId)
}

/** Single-action subset of the same review model. */
export function errorReviewForUnit(unit: IntentUnit, turn?: TurnJourney, options: ErrorReviewOptions = {}): ErrorReviewSummary {
  if (turn) {
    const all = errorReviewForTurn(turn, undefined, options)
    const items = all.items.filter((item) => item.unitId === unit.unitId)
    return summarize(items, new Set(items.map((i) => i.unitId)).size, options.factsOnly === true)
  }
  const pseudo = pseudoTurnForUnit(unit)
  const items = buildReviewItems(pseudo, turnRecoveryLedger(pseudo), options).filter((item) => item.unitId === unit.unitId)
  return summarize(items, new Set(items.map((i) => i.unitId)).size, options.factsOnly === true)
}

/** Whole-session rollup (used by journey-level headings; Markdown walks turns). */
export function errorReviewForJourney(journey: SessionJourney, options: ErrorReviewOptions = {}): ErrorReviewSummary {
  const items: ErrorReviewItem[] = []
  for (const turn of journey.turns ?? []) {
    items.push(...errorReviewForTurn(turn, undefined, options).items)
  }
  return summarize(items, new Set(items.map((i) => i.unitId)).size, options.factsOnly === true)
}

/** Aggregated counts for a fishbone node/filter result; `hits` is card count. */
export function errorReviewCountsOf(items: ReadonlyArray<ErrorReviewItem>, hits = items.length > 0 ? 1 : 0): ErrorReviewCounts {
  const actionIds = new Set<string>()
  let errorCount = 0
  let operationFailureCount=0
  let recovered = 0
  for (const item of items) {
    actionIds.add(item.unitId)
    errorCount += item.failureCount
    if(item.operationFailure)operationFailureCount+=item.failureCount
    if (item.recovery === 'recovered') recovered += item.failureCount
  }
  return {
    actionCount: actionIds.size,
    errorCount,
    ...(operationFailureCount?{operationFailureCount}:{}),
    recovered,
    unresolved: Math.max(0, errorCount - recovered),
    hits: errorCount > 0 ? hits : 0,
  }
}

/** Heading for a set of items with a custom hits/card count. */
export function errorReviewHeadingForItems(items: ReadonlyArray<ErrorReviewItem>): string {
  const counts = errorReviewCountsOf(items, items.length > 0 ? 1 : 0)
  return errorReviewHeading(counts)
}

export function reviewStatusLabel(items:readonly ErrorReviewItem[]|undefined,en:boolean){
 if(!items?.length)return ''
 let failed=0,unknown=0,recovered=0
 for(const item of items){
  if(item.recovery==='recovered')recovered++
  else if(item.unconfirmedEdit)unknown++
  else failed++
 }
 return [failed&&(en?'Failed ':'失败 ')+failed,unknown&&(en?'Unconfirmed ':'待核对 ')+unknown,
   recovered&&(en?'Recovered ':'已恢复 ')+recovered].filter(Boolean).join(' · ')
}
