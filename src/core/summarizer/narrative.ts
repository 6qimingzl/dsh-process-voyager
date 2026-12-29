/**
 * Shared, pure narrative helpers (Node Host + browser UI). No Node APIs, no I/O,
 * no model calls, no raw commands or tool output. Everything here is derived from
 * local facts already present in the journey snapshot.
 *
 * - `proseLooksInternalLeak` blocks internal field names / enum literals used as
 *   ordinary prose, while allowing explicitly technical field/interface/code talk.
 * - `toolOutcomeFacts` / `unitResultFacts` project bounded result facts for the model
 *   wire and for deterministic fact fallbacks.
 * - `fallbackUnitNarrative` / `fallbackTurnSummary` produce safe local prose when AI
 *   text is rejected, missing or came from an old leaky cache.
 */
import type { ToolActivity } from '../types.ts'
import { observedResult } from './observations.ts'
import { projectToolReceipt } from './receiptFacts.ts'

const HAN = /[\u3400-\u9fff]/u

/** Prompt versions authored under the previous immediate contract (R11.2). Old
 * caches carrying these versions are re-read only as facts; their AI claims are
 * not adopted/advanced because the request facts and narrative rules changed.
 * Non-generation test/fixture labels remain content-validated by the guard. */
export function isLegacyGenerationPromptVersion(value: unknown): boolean {
  return value === 'r112-grounded-v1' || value === 'r112-short-v1'
}

import { privateProse } from '../redact.ts'
function requireText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function clipChars(value: string, limit: number): string {
  const chars = Array.from(value)
  return chars.length <= limit ? value : chars.slice(0, limit).join('')
}

function baseName(path: string): string {
  const text = requireText(path).replace(/\\/g, '/')
  return text.split('/').filter(Boolean).pop() || text
}

// ---------------------------------------------------------------------------
// Internal field / enum leak guard
// ---------------------------------------------------------------------------

/** Internal field names that must never be copied into user-facing prose unless
 * the author is explicitly talking about a field/interface/enum/code. */
const INTERNAL_FIELD_RE = /\b(?:confirmedFiles|failedEditTargets|unconfirmedEditTargets|unitId|coveredSeq|hasReply|factTitle|errorCount|retryCount|lowPoints|mediumSummary|highSummary|extremeTitle|roleReason|groupTitle|isDeadEnd|isDirectionChange|editOutcome|failedFiles|unconfirmedFiles|commandReceipt|approvalStates|terminalMarker|hasUnfinishedWork|answerCovered|remainingWork|remainingWorkItems|remainingWorkKnown|remainingWorkUnknown|turnSummary|activeHeadline|activeDetail|activeNext|openIssues|keyDecisions|doneSummary|isAiGenerated|headlineFromFacts|evidenceLimit|focusTurn|targetUnits|publicProgress|recentTrunkSkeleton|lateChanges|hasErrors|unverifiedWork|staleWaypoint|sourceModel|roleHistory|confirmedEditedPaths|failedEditedPaths|editedPaths|exitZero|exitNonzero|testsFailed|testsPassed|filesConfirmed|editTargetsFailed|editTargetsUnconfirmed|editPartial|editPending|protocolErrors|returnedUnknown|sawFailedCase|sawPassedCase|finalReply|topicReset|roleUpdates|summaryError|activeStatus|pendingConfirmation|coveredUnitIds|acceptedUnitIds|deferredUnitIds|errorMessage|resultBrief|argumentsBrief|commandState|approvalGranted|approvalPending|unresolvedReads|recoveredTargets|retryFailures|acceptedFingerprint|coverageDeferred|evidenceThroughSeq|openIssuesFromFacts|lateCoverageOnly|editTargets|editFailureCount|editConfirmedCount|repeatedEditFiles|reasoningExcerpt|reasoningChars|reasoningTruncated|allowedAttachToIds|olderTrunkCount|previousWaypoint|requestMode|generationLength|promptVersion)\b/g

/** Single internal role/state enum literals. Ordinary English words such as
 * "returned" or "pending" are only treated as leaks when used as a state label
 * (status cue, standalone, or Chinese-adjacent); unambiguous internal tokens are
 * always blocked unless quoted as field/interface/code discussion. */
const ENUM_RE = /(?<![A-Za-z0-9_-])(thinking|returned|pending|failed|success|partial|unconfirmed|unclassified|ruled[_-]out|spine|detour|tangent|support|running[_-]background|failed[_-]protocol|no[_-]start|timed[_-]out|exit[_-]zero|exit[_-]nonzero|returned[_-]unknown|edit[_-](?:success|partial|failed|pending|unknown)|stopped|background)(?![A-Za-z0-9_-])/gi

const ALWAYS_INTERNAL_ENUMS = new Set([
  'thinking', 'unclassified', 'ruled_out', 'spine', 'detour', 'tangent',
  'running-background', 'failed-protocol', 'no-start', 'timed-out', 'exit-zero',
  'exit-nonzero', 'returned-unknown', 'edit-success', 'edit-partial', 'edit-failed',
  'edit-pending', 'edit-unknown',
])

const FIELD_TALK_RE = /(?:字段|字段名|接口|枚举|代码|参数|属性|键名|变量|常量|标识符|类型定义|结构体|数据结构|字段值|取值)/u
const FIELD_TALK_EN_RE = /(?:^|[^A-Za-z])(?:field|fields|enum|enumeration|schema|parameter|property|identifier|struct)(?:[^A-Za-z]|$)/i

function clauseAt(text: string, index: number): { start: number; end: number } {
  const stoppers = /[，,。；;！？!?\n]/u
  let start = index
  while (start > 0 && !stoppers.test(text[start - 1])) start -= 1
  let end = index
  while (end < text.length && !stoppers.test(text[end])) end += 1
  return { start, end }
}

function insideInlineCode(text: string, index: number): boolean {
  // Odd number of backticks on the same line before the token means the token sits
  // inside a code span (`confirmedFiles`, ``pending`` etc.). Fenced blocks count too.
  const before = text.slice(0, index)
  const line = before.slice(before.lastIndexOf('\n') + 1)
  const fenceCount = (before.match(/```/g) || []).length
  if (fenceCount % 2 === 1) return true
  const runs = line.match(/`+/g) || []
  let open = false
  let openLen = 0
  for (const run of runs) {
    if (!open) { open = true; openLen = run.length } else if (run.length === openLen) { open = false; openLen = 0 }
  }
  return open
}

function isTechnicalFieldTalk(text: string, index: number, kind: 'field' | 'enum' = 'enum'): boolean {
  if (insideInlineCode(text, index)) return true
  const { start, end } = clauseAt(text, index)
  const clause = text.slice(start, end)
  if (!(FIELD_TALK_RE.test(clause) || FIELD_TALK_EN_RE.test(clause))) return false
  if (kind === 'enum') return true
  // A camelCase internal field named next to "字段" is only technical discussion
  // when the sentence is about the field's meaning/documentation/code, not when the
  // field is used as this action's uncertain/empty/internal state. E.g. reject
  // "confirmedFiles 字段仍需核对 / 字段为空 / 显示 confirmedFiles"; keep
  // "README.md 已补充 confirmedFiles 字段的说明" and any backticked mention.
  const stateLike = /(?:仍需核对|仍需确认|待核对|待确认|待核实|需要核对|未确认|未知|不确定|状态|缺失|未提供|未返回|未给出|为空|是空的|没有|无|显示|返回|值为|为\s*0|为\s*空|仅|只)/u.test(clause)
  if (!stateLike) return true
  // In a state-like sentence, only genuine field/interface/code documentation
  // keeps the mention (README docs, code/interface/enum explanation). A bare
  // "字段仍需核对/为空/显示" remains an internal-state leak.
  return /(?:说明|介绍|含义|用途|定义|描述|解释|文档|README|release-index|注释|规范|约定|代码|源码|表示)/iu.test(clause)
}

function enumLooksLikeStateLabel(text: string, index: number, token: string, length: number): boolean {
  const lower = token.toLowerCase()
  // Uppercase/underscore spellings (EDIT_FAILED, EXIT_ZERO ...) are the same
  // internal enum labels as the hyphenated wire forms; always block both.
  if (ALWAYS_INTERNAL_ENUMS.has(lower) || ALWAYS_INTERNAL_ENUMS.has(lower.replace(/_/g, '-'))) return true
  const { start, end } = clauseAt(text, index)
  const clause = text.slice(start, end)
  const before = text.slice(start, index)
  const after = text.slice(index + length, end)
  // Standalone token (only quotes/punctuation around it) is a state label.
  if (clause.replace(/[\s"'“”‘’`.,:：;；!！?？()（）[\]【】-]/g, '').toLowerCase() === lower) return true
  // Chinese status cues immediately before/after the token.
  if (/(?:仍处|仍处于|仍为|仍是|仍正|仍然|仍|处于|状态|显示|仅显示|只显示|标为|标记为|标成|记为|判为|归为|归到|当作|作为|视为|列为|属于|仅为|只为|只有|仅|只|为|是)\s*[`"'“”‘’]?$/u.test(before)) return true
  if (/^\s*[`"'“”‘’]?(?:状态|角色|枚举)/u.test(after)) return true
  // English status cues (narrow, so normal English verbs are not misread as leaks).
  if (/\b(?:status|state|role)\s*(?:is|was|was\s+set\s+to|:|=)?\s*[`"'“”]?$/i.test(before)) return true
  if (/\b(?:marked|labelled|labeled|shown|displayed|remains?|still|only|just)\s+(?:as\s+)?[`"'“”]?$/i.test(before)) return true
  // Direct Chinese adjacency ("调用 returned，结果未知" / "仍 thinking").
  const previous = before.replace(/[\s"'“”‘’`]+$/u, '').slice(-1)
  const next = after.replace(/^[\s"'“”‘’`]+/u, '').charAt(0)
  if (lower !== 'background' && (HAN.test(previous) || HAN.test(next))) return true
  return false
}

/** True when prose copies internal fields / state enums as natural language.
 * Explicit field/interface/enum/code discussion (or inline code) is preserved. */
export function speculativeNarration(text: string): boolean {
  return /(?:仍在|正在|继续|还在)(?:进行)?(?:思考|构思|揣测)(?:中|着|下一步|[。；，、！?]|$)|(?:模型|助手|智能体|AI)(?:似乎|可能|大概)?(?:认为|觉得|担心|猜测|在想|心想)|(?:猜测|推测|猜想|大概|可能|似乎)(?:是)?为了/u.test(text)
}

export function proseLooksInternalLeak(text: unknown): boolean {
  if(privateProse(text)||/\bactions\[\d+\]\.[a-z]+\[\d+\]\.\w+/iu.test(requireText(text)))return true
  const value = requireText(text)
  if (!value) return false
  if (/(?:confirmedFiles|failedEditTargets|unconfirmedEditTargets|unitId|coveredSeq)\s*字段(?:仍需|还需|尚待|待)(?:核对|确认|核实)/u.test(value)) return true
  INTERNAL_FIELD_RE.lastIndex = 0
  for (const match of value.matchAll(INTERNAL_FIELD_RE)) {
    const index = match.index ?? 0
    if (!isTechnicalFieldTalk(value, index, 'field')) return true
  }
  ENUM_RE.lastIndex = 0
  for (const match of value.matchAll(ENUM_RE)) {
    const index = match.index ?? 0
    if (isTechnicalFieldTalk(value, index)) continue
    if (enumLooksLikeStateLabel(value, index, match[1], match[0].length)) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Result facts (wire + fallback share one source)
// ---------------------------------------------------------------------------

export interface ToolResultDetail {
  state: string
  exitCode?: number
  timedOut?: true
  signal?: string
  stopped?: true
  background?: true
  /** Settled background job; `background` is only true while still running. */
  wasBackground?: true
  cancelled?: true
  noStart?: true
  failedProtocol?: true
  jobFailure?: true
  testsFailed?: number
  testsPassed?: number
  sawFailedCase?: true
  sawPassedCase?: true
  nonExecuting?: true
  cause?: 'permission' | 'missing-file' | 'missing-command'
  causeTargets?: string[]
}

export interface ToolOutcomeFacts {
  /** High-information result label; legacy tools without a receipt keep the old coarse labels. */
  outcome: string
  /** Structured, bounded result facts (never raw output/command/credentials). */
  result?: ToolResultDetail
  /** Linked approval decision state, when one exists for this call. */
  approval?: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'unavailable' | 'conflict' | 'unknown'
}

function shellLike(t: ToolActivity): boolean {
  return t.commandReceipt !== undefined || t.intentCategory === 'command' || t.intentCategory === 'build' || t.intentCategory === 'test'
}

function approvalFacts(t: ToolActivity): ToolOutcomeFacts['approval'] {
  const a = t.approval
  if (!a) return undefined
  const states = Array.isArray(a.states) ? a.states : []
  if (states.includes('conflict')) return 'conflict'
  if (states.includes('rejected')) return 'rejected'
  if (states.includes('cancelled')) return 'cancelled'
  if (states.includes('unavailable')) return 'unavailable'
  if (states.includes('allowed-once')) return 'approved'
  if (a.pending || states.includes('pending')) return 'pending'
  if (states.includes('unknown') || states.length === 0) return 'unknown'
  return undefined
}

function editOutcomeLabel(t: ToolActivity): string {
  const eo = t.editOutcome ?? (t.endedAt === undefined ? 'pending' : 'unknown')
  switch (eo) {
    case 'success': return 'edit-success'
    case 'partial': return 'edit-partial'
    case 'failed': return 'edit-failed'
    case 'pending': return 'edit-pending'
    default: return 'edit-unknown'
  }
}

/** Project one tool call into bounded result facts. Only explicit receipts are used;
 * no raw arguments, output, commands, reasoning, paths or credentials. */
export function toolOutcomeFacts(t: ToolActivity): ToolOutcomeFacts {
  const approval = approvalFacts(t)
  if (t.isStructuredFileEdit) {
    return { outcome: editOutcomeLabel(t), ...(approval ? { approval } : {}) }
  }
  const ended = t.endedAt !== undefined
  if (shellLike(t) && ended && t.commandReceipt) {
    const receipt = projectToolReceipt(t)
    if (receipt) {
      const state = receipt.commandState
      let outcome: string
      if (state === 'exit-zero') outcome = 'exit-code:0'
      else if (state === 'exit-nonzero') outcome = typeof receipt.exitCode === 'number' ? `exit-code:${receipt.exitCode}` : 'exit-nonzero'
      else if (state === 'failed-protocol') outcome = 'failed-protocol'
      else if (state === 'returned-unknown') outcome = 'returned-unknown'
      else if (state === 'running-background') outcome = 'running-background'
      else outcome = state
      // Keep wire labels free of internal enum names that outbound tests treat as local-only.
      const result: ToolResultDetail = { state: state === 'exit-nonzero' ? 'nonzero' : state }
      if (typeof receipt.exitCode === 'number') result.exitCode = receipt.exitCode
      if (receipt.timedOut || state === 'timed-out') result.timedOut = true
      if (receipt.signal) result.signal = String(receipt.signal).slice(0, 32)
      if (receipt.stopped || state === 'stopped') result.stopped = true
      if (receipt.background || state === 'running-background') result.background = true
      if (receipt.wasBackground === true) result.wasBackground = true
      if (receipt.cancelled) result.cancelled = true
      if (receipt.cause === 'missing-command') result.noStart = true
      if (state === 'failed-protocol' || state === 'no-start') {
        if (receipt.jobFailure) result.jobFailure = true
        else if (state === 'failed-protocol' && receipt.cancelled !== true) result.failedProtocol = true
      }
      if (receipt.nonExecuting === true) result.nonExecuting = true
      // Non-executing invocations (--help/--version/--list) and echoed examples never
      // publish test totals or case sightings, even if the text mentions "1 test failed".
      if (receipt.nonExecuting !== true) {
        if (typeof receipt.failed === 'number' && receipt.failed > 0) result.testsFailed = receipt.failed
        if (typeof receipt.passed === 'number' && receipt.passed > 0) result.testsPassed = receipt.passed
        if (receipt.sawFailedCase === true) result.sawFailedCase = true
        if (receipt.sawPassedCase === true) result.sawPassedCase = true
      }
      if (receipt.cause && receipt.cause !== 'missing-command') {
        result.cause = receipt.cause
        if (receipt.causeTargets?.length) result.causeTargets = receipt.causeTargets.map(baseName).slice(0, 4)
      }
      return { outcome, result, ...(approval ? { approval } : {}) }
    }
  }
  // Legacy hand-built or non-shell calls: preserve the original coarse outcome names.
  let outcome: string
  if (!ended) outcome = 'pending'
  else if (t.isError === true) outcome = 'failed'
  else if (t.statusOnly===true) outcome = 'returned-unknown'
  else if (t.isError === false) outcome = 'returned'
  else outcome = 'unknown'
  return { outcome, ...(approval ? { approval } : {}) }
}

export interface UnitResultInput {
  retryCount?: number
  confirmedFiles?: readonly string[]
  failedEditTargets?: readonly string[]
  unconfirmedEditTargets?: readonly string[]
}

export interface UnitResultFacts {
  state: string
  /** One compact, safe Chinese result line; counts are explicit and never infer test totals. */
  brief: string
  commands: number
  testCommands: number
  exitZero: number
  exitNonzero: number
  timedOut: number
  signalled: number
  stopped: number
  background: number
  cancelled: number
  noStart: number
  protocolErrors: number
  unknown: number
  pending: number
  edits: number
  editSuccess: number
  editPartial: number
  editFailed: number
  editPending: number
  editUnknown: number
  filesConfirmed: number
  editTargetsFailed: number
  editTargetsUnconfirmed: number
  testsFailed?: number
  testsPassed?: number
  sawFailedCase?: true
  sawPassedCase?: true
  retries: number
}

const ZERO_RESULT = {
  commands: 0, testCommands: 0, exitZero: 0, exitNonzero: 0, timedOut: 0, signalled: 0, stopped: 0,
  background: 0, cancelled: 0, noStart: 0, protocolErrors: 0, unknown: 0, pending: 0,
  edits: 0, editSuccess: 0, editPartial: 0, editFailed: 0, editPending: 0, editUnknown: 0,
  filesConfirmed: 0, editTargetsFailed: 0, editTargetsUnconfirmed: 0, retries: 0,
}

/** Aggregate all tool receipts in one action/unit. Only explicit markers/totals are counted. */
export function unitResultFacts(tools: readonly ToolActivity[], input: UnitResultInput = {}): UnitResultFacts {
  const out: UnitResultFacts = { ...ZERO_RESULT, state: 'unknown', brief: '' }
  const codes: number[] = []
  let allTest = true
  for (const t of tools ?? []) {
    if (t.isStructuredFileEdit) {
      out.edits += 1
      const label = editOutcomeLabel(t)
      if (label === 'edit-success') out.editSuccess += 1
      else if (label === 'edit-partial') out.editPartial += 1
      else if (label === 'edit-failed') out.editFailed += 1
      else if (label === 'edit-pending') out.editPending += 1
      else out.editUnknown += 1
      continue
    }
    if (!shellLike(t)) continue
    out.commands += 1
    const isTest = t.intentCategory === 'test' || (t.commandReceipt !== undefined && (t.actionLabelZh ? /测试|test|pytest|vitest|jest|mocha|phpunit/iu.test(t.actionLabelZh) : false)) || (t.commandReceipt !== undefined && /test|pytest|vitest|jest|mocha|phpunit/iu.test(t.actionLabelZh || ''))
    if (isTest) out.testCommands += 1
    else allTest = false
    const f = toolOutcomeFacts(t)
    const r = f.result
    if (r?.cancelled === true) { out.cancelled += 1; continue }
    if (r?.testsFailed !== undefined) out.testsFailed = (out.testsFailed ?? 0) + r.testsFailed
    if (r?.testsPassed !== undefined) out.testsPassed = (out.testsPassed ?? 0) + r.testsPassed
    if (r?.sawFailedCase) out.sawFailedCase = true
    if (r?.sawPassedCase) out.sawPassedCase = true
    if (f.outcome === 'exit-code:0') out.exitZero += 1
    else if (f.outcome.startsWith('exit-code:')) {
      out.exitNonzero += 1
      const n = Number(f.outcome.slice('exit-code:'.length))
      if (Number.isFinite(n)) codes.push(n)
    } else if (f.outcome === 'timed-out') out.timedOut += 1
    else if (f.outcome === 'signalled') out.signalled += 1
    else if (f.outcome === 'stopped') out.stopped += 1
    else if (f.outcome === 'running-background') out.background += 1
    else if (f.outcome === 'no-start') out.noStart += 1
    else if (f.outcome === 'failed-protocol') { if (r?.cancelled !== true) out.protocolErrors += 1 }
    else if (f.outcome === 'pending') out.pending += 1
    else if (f.outcome === 'failed') out.protocolErrors += 1 // coarse legacy tool error without a receipt
    else out.unknown += 1
  }
  out.filesConfirmed = new Set((input.confirmedFiles ?? []).map((p) => p.replace(/\\/g, '/'))).size
  out.editTargetsFailed = new Set((input.failedEditTargets ?? []).map((p) => p.replace(/\\/g, '/'))).size
  out.editTargetsUnconfirmed = new Set((input.unconfirmedEditTargets ?? []).map((p) => p.replace(/\\/g, '/'))).size
  out.retries = Number.isSafeInteger(input.retryCount) && input.retryCount! > 0 ? input.retryCount! : 0
  if (out.commands > 0) {
    const pure = (n: number) => n === out.commands
    if (pure(out.pending)) out.state = 'pending'
    else if (pure(out.exitZero)) out.state = 'exit-zero'
    else if (pure(out.exitNonzero)) out.state = 'nonzero'
    else if (pure(out.timedOut)) out.state = 'timed-out'
    else if (pure(out.background)) out.state = 'running-background'
    else if (pure(out.signalled)) out.state = 'signalled'
    else if (pure(out.stopped)) out.state = 'stopped'
    else if (pure(out.noStart)) out.state = 'no-start'
    else if (pure(out.protocolErrors)) out.state = 'failed-protocol'
    else if (pure(out.unknown)) out.state = 'unknown'
    else out.state = 'mixed'
  } else if (out.edits > 0) {
    const pure = (n: number) => n === out.edits
    if (pure(out.editSuccess)) out.state = 'edit-success'
    else if (pure(out.editFailed)) out.state = 'edit-failed'
    else if (pure(out.editPartial)) out.state = 'edit-partial'
    else if (pure(out.editPending)) out.state = 'edit-pending'
    else if (pure(out.editUnknown)) out.state = 'edit-unknown'
    else out.state = 'edit-mixed'
  }
  codes.sort((a, b) => a - b)
  out.brief = buildWireBrief(out, [...new Set(codes)], out.commands > 0 && allTest)
  return out
}

function buildWireBrief(f: UnitResultFacts, codes: number[], allTest: boolean): string {
  const parts: string[] = []
  if (f.commands > 0) {
    const noun = allTest ? '测试命令' : '命令'
    let commandText: string
    if (f.exitZero === f.commands) commandText = `${f.commands} 条${noun}均退出码 0`
    else if (f.exitNonzero === f.commands) commandText = `${f.commands} 条${noun}均非零退出（退出码 ${codes.join('、') || '未知'}）`
    else {
      const segments: string[] = []
      if (f.exitZero) segments.push(`${f.exitZero} 条退出码 0`)
      if (f.exitNonzero) segments.push(`${f.exitNonzero} 条非零退出（退出码 ${codes.join('、') || '未知'}）`)
      if (f.timedOut) segments.push(`${f.timedOut} 条超时`)
      if (f.background) segments.push(`${f.background} 条转入后台运行`)
      if (f.cancelled) segments.push(`${f.cancelled} 条已取消`)
      if (f.stopped) segments.push(`${f.stopped} 条已停止`)
      if (f.signalled) segments.push(`${f.signalled} 条被信号终止`)
      if (f.noStart) segments.push(`${f.noStart} 条未能启动`)
      if (f.protocolErrors) segments.push(`${f.protocolErrors} 条工具层报错`)
      if (f.unknown) segments.push(`${f.unknown} 条结果未知`)
      if (f.pending) segments.push(`${f.pending} 条尚未返回`)
      commandText = `${f.commands} 条${noun}：${segments.join('、')}`
    }
    if (f.exitNonzero > 0) {
      commandText += f.exitNonzero === f.commands ? '，属于执行失败' : `，其中 ${f.exitNonzero} 条执行失败`
      if (f.testCommands > 0) commandText += '（非零退出不等于测试用例失败）'
    }
    const hasTestInfo = f.testCommands > 0
    if (hasTestInfo) {
      if (f.testsFailed !== undefined) {
        const zeroConflicted = f.exitZero > 0 && f.exitNonzero === 0
        commandText += `${zeroConflicted ? '，但报告' : '，报告'} ${f.testsFailed} 项测试失败`
        if (f.testsPassed !== undefined) commandText += `、${f.testsPassed} 项测试通过`
      } else if (f.sawFailedCase) {
        commandText += '，报告了失败用例但未给出失败总数'
        if (f.testsPassed !== undefined) commandText += `（另有 ${f.testsPassed} 项测试通过）`
      } else if (f.testsPassed !== undefined) {
        commandText += `，报告 ${f.testsPassed} 项测试通过`
      } else if (f.sawPassedCase) {
        commandText += '，仅见通过用例记录，未报告测试总数'
      } else {
        commandText += '，未报告测试统计'
      }
    }
    parts.push(commandText)
  }
  const edits: string[] = []
  if (f.filesConfirmed > 0) edits.push(`已确认修改 ${f.filesConfirmed} 个文件`)
  if (f.editTargetsFailed > 0) edits.push(`${f.editTargetsFailed} 个目标修改失败`)
  if (f.editTargetsUnconfirmed > 0) edits.push(`${f.editTargetsUnconfirmed} 个目标修改结果未确认`)
  if (edits.length === 0 && f.editPending > 0) edits.push(`${f.editPending} 项修改尚未返回，结果未确认`)
  if (edits.length === 0 && f.edits > 0 && f.editFailed > 0) edits.push(`${f.editFailed} 项修改失败`)
  if (edits.length) parts.push(edits.join('；'))
  if (f.retries > 0) parts.push(`重试 ${f.retries} 次`)
  return parts.join('；')
}

// ---------------------------------------------------------------------------
// Deterministic fallbacks (facts only, never presented as AI text)
// ---------------------------------------------------------------------------

export interface NarrativeFactInput {
  factTitle?: string
  title?: string
  status?: string
  fileChanges?: readonly string[]
  failedEditTargets?: readonly string[]
  unconfirmedEditTargets?: readonly string[]
  tools?: readonly ToolActivity[]
  errorCount?: number
  retryCount?: number
  recoveryEvidence?: readonly { recovered: boolean; target?: string }[]
}

export interface UnitNarrative {
  title: string
  body: string
  highSummary: string
  mediumSummary: string
  lowPoints: string[]
}

const HIGH_LIMIT = 40
const KEY_NEGATION_RE = /(?:未通过|没通过|不通过|尚未|仍未|还未|未能|未恢复|未确认|未完成|未测试|未验证|未成功|未满足|未覆盖|失败|没有|还没|无法|不能|待确认|待核实|但|却|不过|只是)/u
const CONTRAST_LEAD_RE = /^(?:但是|然而|不过|只是|但|却|而|并且|同时)\s*/u

/**
 * Derive the high-tier line from a validated body. If the first complete sentence
 * fits, keep it whole. Otherwise keep the key negative/result clause (e.g.
 * "但未通过…" / "尚未恢复…") instead of blindly truncating the first 40 chars.
 * Shared by parser (generated text), fallback narrative and UI helpers.
 */
export function deriveHighSummary(source: string, limit = HIGH_LIMIT): string {
  const text = (typeof source === 'string' ? source : '').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  const chars = Array.from(text)
  let end = -1
  for (let i = 0; i < chars.length; i++) if (/[。！？!?]/u.test(chars[i])) { end = i; break }
  const first = end >= 0 ? chars.slice(0, end + 1).join('') : text
  // A later qualification can reverse the apparent outcome of a short lead.
  const rest = text.slice(first.length).match(/[^。！？!?]+[。！？!?]?/gu) ?? []
  const qualification = rest.find(line => /未通过|未确认|未验证|未恢复|未能|未完成|未启动|尚未|仍未|失败|超时|被拒|待确认|仍需|取消|中止|后台运行|需要你/u.test(line))
  if (qualification && !KEY_NEGATION_RE.test(first)) {
    const combined = first + qualification.trim()
    if (Array.from(combined).length <= limit) return combined
    return deriveHighSummary(qualification.trim(), limit)
  }
  if (Array.from(first).length <= limit) return first
  const sentence = first
  const clauses = sentence.match(/[^，,；;。！？!?]+[，,；;。！？!?]?/gu)?.map((s) => s.trim()).filter(Boolean) ?? [sentence]
  const critical = clauses.findIndex((c) => KEY_NEGATION_RE.test(c.replace(CONTRAST_LEAD_RE, '')) || /^(?:但|却|不过|只是)/u.test(c))
  const finish = (value: string): string => {
    let out = value.trim().replace(/[，,；;、]+$/u, '')
    if (!out) return ''
    if (!/[。！？!?…]$/u.test(out)) {
      if (Array.from(out).length + 1 <= limit) out += '。'
      else out = Array.from(out).slice(0, limit - 1).join('') + '…'
    }
    return out
  }
  const fitClauses = (list: string[]): string => {
    let out = ''
    for (const clause of list) {
      if (Array.from(out + clause).length > limit) break
      out += clause
    }
    return out
  }
  if (critical >= 0) {
    const fromStart = fitClauses(clauses.slice(0, critical + 1))
    if (fromStart && Array.from(fromStart).length >= 4) {
      let extended = fromStart
      for (const clause of clauses.slice(critical + 1)) {
        if (Array.from(extended + clause).length <= limit) extended += clause
        else break
      }
      if (KEY_NEGATION_RE.test(extended)) {
        const done = finish(extended)
        if (done && Array.from(done).length <= limit) return done
      }
    }
    const lead = clauses[critical].replace(CONTRAST_LEAD_RE, '')
    const fromCritical = fitClauses([lead, ...clauses.slice(critical + 1)])
    if (fromCritical && Array.from(fromCritical).length >= 3) {
      const done = finish(fromCritical)
      if (done) return done
    }
    return finish(Array.from(lead).slice(0, limit - 1).join(''))
  }
  const prefix = fitClauses(clauses)
  if (prefix) {
    const done = finish(prefix)
    if (done) return done
  }
  return Array.from(sentence).slice(0, limit - 1).join('') + '…'
}

function clipBody(text: string, limit: number): string {
  const chars = Array.from(text)
  if (chars.length <= limit) return text
  const prefix = chars.slice(0, limit).join('')
  for (const punct of ['。', '；', '，', '、']) {
    const idx = prefix.lastIndexOf(punct)
    if (idx >= 4) return prefix.slice(0, idx) + '。'
  }
  return chars.slice(0,limit-1).join('') + '…'
}

export function commandExceptions(f: UnitResultFacts): string[] {
  const issues: string[] = []
  if (f.exitNonzero) issues.push(`${f.exitNonzero} 条命令执行失败`)
  if (f.timedOut) issues.push(`${f.timedOut} 条命令超时`)
  if (f.noStart) issues.push(`${f.noStart} 条命令未启动`)
  if (f.protocolErrors) issues.push(`${f.protocolErrors} 条命令调用失败`)
  if (f.background) issues.push(`${f.background} 条命令仍在后台运行`)
  if (f.cancelled) issues.push(`${f.cancelled} 条命令已取消`)
  if (f.signalled + f.stopped) issues.push(`${f.signalled + f.stopped} 条命令已中止`)
  if (f.pending) issues.push(`${f.pending} 条命令尚未返回`)
  if (f.unknown) issues.push(`${f.unknown} 条命令结果待确认`)
  return issues
}

function naturalCommandText(f: UnitResultFacts, allTest: boolean): string {
  const noun = allTest ? '测试命令' : '命令'
  const sentences: string[] = []
  if (f.commands) {
    const bits: string[] = []
    if (f.exitNonzero) bits.push(f.exitNonzero + ' 条执行失败')
    if (f.timedOut) bits.push(f.timedOut + ' 条超时')
    if (f.noStart) bits.push(f.noStart + ' 条未能启动')
    if (f.cancelled) bits.push(f.cancelled + ' 条已取消')
    if (f.stopped) bits.push(f.stopped + ' 条已停止')
    if (f.signalled) bits.push(f.signalled + ' 条被信号终止')
    if (f.protocolErrors) bits.push(f.protocolErrors + ' 条返回失败')
    if (f.background) bits.push(f.background + ' 条仍在后台运行')
    if (f.pending) bits.push(f.pending + ' 条尚未返回')
    if (f.unknown) bits.push(f.unknown + ' 条结果未知')
    const count = f.commands + ' 条' + noun
    // A command's exit code cannot tell us how many individual tests passed.
    if (f.exitZero === f.commands) sentences.push(count + '正常退出')
    else if (f.exitNonzero === f.commands) sentences.push(count + '执行失败')
    else if (f.unknown === f.commands) sentences.push('运行了 ' + count + '，结果未知')
    else if (f.commands === 1 && bits.length === 1) sentences.push(noun + bits[0].replace(/^1 条/, ''))
    else sentences.push((f.noStart ? '共 ' : '运行了 ') + count + '，其中 ' + bits.join('、'))
    if (f.testCommands) {
      const stats: string[] = []
      if (f.testsFailed !== undefined) stats.push(f.testsFailed + ' 项测试失败')
      else if (f.sawFailedCase) stats.push('有测试用例失败，数量未知')
      if (f.testsPassed !== undefined) stats.push(f.testsPassed + ' 项测试通过')
      else if (f.sawPassedCase && !stats.length) stats.push('仅看到部分用例通过')
      if (stats.length) sentences.push(stats.join('，'))
      else if (f.exitZero === f.commands) sentences.push('还没有测试通过情况的统计')
    }
  }
  const confirmed = f.filesConfirmed
  const failed = f.editTargetsFailed
  const unconfirmed = f.editTargetsUnconfirmed
  if (confirmed > 0) sentences.push(`确认修改了 ${confirmed} 个文件`)
  if (failed > 0) sentences.push(`有 ${failed} 个目标修改失败`)
  if (unconfirmed > 0) sentences.push(`有 ${unconfirmed} 个目标修改结果尚未确认`)
  if (confirmed === 0 && failed === 0 && unconfirmed === 0 && f.editPending > 0) sentences.push('修改尚未返回，结果待确认')
  return sentences.join('，')
}

/** Local fact fallback for one action. Safe to display when AI prose is rejected,
 * missing or from an old leaky cache. Never includes internal field/enum names. */
export function fallbackUnitNarrative(fact: NarrativeFactInput): UnitNarrative {
  const tools = fact.tools ?? []
  const f = unitResultFacts(tools, {
    retryCount: fact.retryCount,
    confirmedFiles: fact.fileChanges ?? [],
    failedEditTargets: fact.failedEditTargets ?? [],
    unconfirmedEditTargets: fact.unconfirmedEditTargets ?? [],
  })
  const allTest = f.commands > 0 && f.testCommands === f.commands
  let body = naturalCommandText(f, allTest)
  const observed = observedResult(fact)
  if(observed && tools.length && !f.commands && !tools.some(t=>t.endedAt===undefined || t.isError && !t.isStructuredFileEdit)) body = observed
  if (!body) {
    const failedTools = tools.filter((t) => t.isError === true || t.editOutcome === 'failed' || t.editOutcome === 'partial').length
    const pendingTools = tools.filter((t) => t.endedAt === undefined).length
    const unresolved = (fact.recoveryEvidence ?? []).filter((r) => r.recovered !== true).length
    if (pendingTools > 0) body = `有 ${pendingTools} 次工具调用尚未返回，结果待确认`
    else if (failedTools > 0 || (fact.errorCount ?? 0) > 0 || unresolved > 0) {
      const n = Math.max(failedTools, fact.errorCount ?? 0, unresolved)
      body = `${n > 0 ? `${n} 次工具操作返回失败` : '工具操作返回失败'}，尚未确认恢复`
    } else if (tools.length > 0) body = `${tools.length} 次工具调用已返回`
    else body = fact.status === 'thinking' || fact.status === 'running' ? '行动仍在进行，尚无结果' : '尚无已确认的执行结果'
  }
  if (f.retries > 0) body += `，重试 ${f.retries} 次`
  if (!/[。！？]$/u.test(body)) body += '。'
  const rawTitle = requireText(fact.factTitle) || requireText(fact.title) || '过程记录'
  const titleSource = rawTitle.replace(/\s+/g, ' ').trim()
  const title = proseLooksInternalLeak(titleSource) ? '过程记录' : clipChars(titleSource, 16)
  const medium = clipBody(body, 100).replace(/[，、；]$/u, '。')
  const high = deriveHighSummary(medium, 40)
  return { title, body: medium, highSummary: high || medium, mediumSummary: medium, lowPoints: [] }
}

export interface TurnNarrativeInput {
  units?: readonly NarrativeFactInput[]
  stats?: {
    stepCount?: number
    toolCount?: number
    errorCount?: number
    editFailureCount?: number
    confirmedEditCount?: number
    retryCount?: number
  }
  endedAt?: number
  endReason?: string
  endReasonMissing?: boolean
  turnActive?: boolean
}

/** Local fact fallback for a turn summary. Counts only explicit facts; a finished
 * turn is never assumed successful. */
export function fallbackTurnSummary(turn: TurnNarrativeInput): { doneSummary: string; openIssues: string[]; keyDecisions: string[] } {
  const units = turn.units ?? []
  const allTools: ToolActivity[] = []
  for (const u of units) for (const t of u.tools ?? []) allTools.push(t)
  // Include read-only tools for error/pending counts; command/edit counts come from unitResultFacts.
  const f = unitResultFacts(allTools, {
    retryCount: units.reduce((n, u) => n + (u.retryCount ?? 0), 0),
    confirmedFiles: [...new Set(units.flatMap((u) => [...(u.fileChanges ?? [])]))],
    failedEditTargets: [...new Set(units.flatMap((u) => [...(u.failedEditTargets ?? [])]))],
    unconfirmedEditTargets: [...new Set(units.flatMap((u) => [...(u.unconfirmedEditTargets ?? [])]))],
  })
  const parts: string[] = []
  const readOnly = allTools.length>0 && allTools.every(t=>t.intentCategory==='search'||t.intentCategory==='read')
  const observations = readOnly ? observedResult({tools:allTools}) : ''
  if(observations)parts.push(observations.replace(/。$/u,''))
  // Surface concrete results before execution metadata. A failed test case
  // remains visible even if its runner itself exited normally.
  if (f.filesConfirmed) parts.push(`已确认修改 ${f.filesConfirmed} 个文件`)
  if (f.editTargetsFailed) parts.push(`${f.editTargetsFailed} 个目标修改失败`)
  if (f.editTargetsUnconfirmed) parts.push(`${f.editTargetsUnconfirmed} 个目标修改结果未确认`)
  if (f.testsFailed) parts.push(`报告 ${f.testsFailed} 项测试失败`)
  else if (f.sawFailedCase) parts.push('有测试用例失败，数量未知')
  const exceptions = commandExceptions(f)
  parts.push(...exceptions)
  if (f.testsPassed) parts.push(`${f.testsPassed} 项测试通过`)
  if (f.commands && f.exitZero === f.commands && !f.testsFailed && !f.sawFailedCase && !f.testsPassed) {
    parts.push(f.testCommands ? '测试命令已结束，未提供用例统计' : `${f.commands} 条命令正常退出`)
  }
  const failedTools = allTools.filter(t => !shellLike(t) && !t.isStructuredFileEdit && t.isError === true).length
  const unresolvedRecovery = units.flatMap((u) => u.recoveryEvidence ?? []).filter((r) => r.recovered !== true)
  if (failedTools > 0) parts.push(`有 ${failedTools} 次工具调用返回失败`)
  if (parts.length === 0) {
    const stats = turn.stats ?? {}
    const steps = stats.stepCount ?? 0
    const calls = stats.toolCount ?? allTools.length
    const reads = allTools.filter(t => t.intentCategory === 'read' && t.endedAt !== undefined && t.isError === false)
    if (calls > 0 && calls === reads.length) parts.push(`完成了 ${calls} 次只读查看`)
    else parts.push(calls > 0 ? `本轮有 ${calls} 次工具调用` : `本轮记录了 ${steps} 个步骤，尚无已确认结果`)
  }
  const ended = turn.endedAt !== undefined || turn.turnActive === false
  let doneSummary = parts.join('；')
  if (ended && turn.endReason && turn.endReason !== 'completed') doneSummary = (turn.endReason === 'aborted' ? '本轮已中止' : '本轮未完成') + '。' + doneSummary
  else if (ended && turn.endReasonMissing) doneSummary += '；轮次结束原因不明，未确认全部完成'
  doneSummary = clipBody(doneSummary, 80)
  const openIssues: string[] = []
  if (f.editTargetsFailed > 0) openIssues.push(`${f.editTargetsFailed} 个目标修改失败`)
  if (f.testsFailed || f.sawFailedCase) openIssues.push('有测试用例失败')
  openIssues.push(...exceptions)
  if (unresolvedRecovery.length > 0) openIssues.push(`${unresolvedRecovery.length} 项失败尚未确认恢复`)
  if (f.editTargetsUnconfirmed > 0) openIssues.push(`${f.editTargetsUnconfirmed} 个目标修改结果未确认`)
  // A finished turn with a clean fact record is not proof that every requirement was met.
  if (ended && turn.endReason && turn.endReason !== 'completed') openIssues.unshift('本轮未完成')
  return { doneSummary, openIssues: openIssues.slice(0, 4), keyDecisions: [] }
}

/** Convenience: true when the AI narrative for a unit is usable (no leak). Only a
 * leak check; factual validation still goes through parser/textQuality on the Host. */
export function unitAiLooksSafe(ai: { extremeTitle?: string; highSummary?: string; mediumSummary?: string; roleReason?: string; lowPoints?: readonly string[]; groupTitle?: string } | undefined): boolean {
  if (!ai) return false
  const fields: unknown[] = [ai.extremeTitle, ai.highSummary, ai.mediumSummary, ai.roleReason, ai.groupTitle, ...(ai.lowPoints ?? [])]
  return fields.every((f) => typeof f !== 'string' || !proseLooksInternalLeak(f))
}
