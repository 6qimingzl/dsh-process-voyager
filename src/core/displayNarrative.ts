/**
 * R11.4.4 C — display-layer narrative safety, deterministic fact fallbacks and
 * coverage summaries. Pure data only (no React / DOM / Node APIs), shared by
 * the fishbone view model, live view model, evidence drawer and Markdown copy.
 *
 * Internal-field / state-enum detection is delegated to the single shared
 * rule in `summarizer/narrative.ts` (`proseLooksInternalLeak`) so old-cache
 * display policy and new-generation validation never drift apart. This module
 * adds only the display-specific guards the generation path does not need:
 * empty filler / placeholder / raw coverage-sequence prose, plus a safe
 * fallback to local facts for old cached AI text.
 *
 * Old caches are never rewritten: every fallback here is computed on the fly
 * from the same snapshot's deterministic facts and is never written back as AI
 * evidence or allowed to advance coverage.
 */
import type { IntentUnit, SessionJourney, ToolActivity, TurnJourney } from './types.ts'
import type { FishboneNode } from './fishbone.ts'
import { speculativeNarration, fallbackTurnSummary, fallbackUnitNarrative, proseLooksInternalLeak, type UnitNarrative } from './summarizer/narrative.ts'

export type NarrativeIssue = 'empty' | 'leak' | 'filler' | 'placeholder' | 'coverage'

export interface NarrativeCheck {
  ok: boolean
  issue?: NarrativeIssue
}

const HAN = /[\u3400-\u9fff]/u

/** Raw tool / status tokens that must not be copied into prose. */
const BARE_STATUS_RE = /(?<![A-Za-z0-9_-])(thinking|returned|pending|completed|failed|aborted|idle|unclassified|spine|support|ruled_out|detour|tangent)(?![A-Za-z0-9_-])/g
const CODE_TALK_RE = /(?:字段|字段名|接口|枚举|代码|参数|属性|变量|类型定义|结构体|键名|标识符)/u

/** Whole-answer filler that carries no fact at all. */
const FILLER_EXACT_RE = /^(?:暂无(?:更多)?(?:信息|内容|说明|结果|更新|变化)?|没有(?:更多)?(?:信息|内容|说明|结果|更新|变化)?|无(?:更多)?(?:信息|内容|说明|结果|更新|变化)?|信息不足|缺少足够(?:的)?信息|没有足够(?:的)?信息|证据不足|尚不明确|无法确认|无法判断|无法确定|暂无法确认|暂无法判断|待确认|待核实|待补充|不明确|未知|已完成?|已处理|已返回|处理完成|操作完成|任务完成|已完成任务|已成功|成功|进行中|正在处理中?|正在执行中?|检查中|继续|无变化|没有变化|暂无更新|等待中|待处理|好的|收到|明白|ok|okay|done|yes|no)$/iu
/** A sentence whose only content is a hedge (no actor, object, count or event). */
const HEDGE_ONLY_RE = /^(?:目前|当前|暂时?|由于|因为|因)?[^。！？!?]{0,24}(?:没有?(?:足够|更多)?(?:的)?(?:信息|证据|数据)|信息不足|证据不足|无法(?:确认|判断|确定)|不能(?:确认|判断|确定)|难以(?:确认|判断|确定))[^。！？!?]{0,24}[。.!！]?$/u
/** Concrete fact cues. A hedge that mentions one of these still carries information. */
const CONCRETE_CUE_RE = /[0-9A-Za-z]|失败|报错|错误|异常|修改|读取|写入|运行|测试|构建|通过|文件|命令|审批|恢复|等待|待批|未确认|已确认/u
/** Raw coverage/watermark phrasing must not reach user-visible prose. */
const COVERAGE_RE = /(?:解读|汇总|摘要|AI)?\s*(?:已)?覆盖(?:到|至)?\s*(?:第\s*)?\d+\s*(?:条|个)?\s*(?:记录|事件)|覆盖(?:到|至)?\s*第?\s*0\s*(?:条|个)?|覆盖序号|(?:解读|汇总|摘要)?\s*覆盖(?:至|到)?\s*事件\s*#\s*\d+|(?:解读|汇总)。{0,4}覆盖到第/u
const PLACEHOLDER_RE = /^(?:undefined|null|nan|n\/?a|todo|tbd|\[object object\])$/i
const PLACEHOLDER_ADJACENT_RE = /(?:为|是|显示|返回|结果)\s*[:：]?\s*(?:undefined|null|nan|\[object Object\])/u

function insideBackticks(text: string, index: number): boolean {
  const before = text.slice(0, index)
  const line = before.slice(before.lastIndexOf('\n') + 1)
  const fences = (before.match(/```/g) ?? []).length
  if (fences % 2 === 1) return true
  const runs = line.match(/`+/g) ?? []
  let open = false
  let openLen = 0
  for (const run of runs) {
    if (!open) { open = true; openLen = run.length } else if (run.length === openLen) { open = false; openLen = 0 }
  }
  return open
}

function clauseAt(text: string, index: number): string {
  let start = index
  while (start > 0 && !/[，,。；;！？!?\n]/u.test(text[start - 1])) start -= 1
  let end = index
  while (end < text.length && !/[，,。；;！？!?\n]/u.test(text[end])) end += 1
  return text.slice(start, end)
}

/**
 * Supplement to `proseLooksInternalLeak`: single English status words that a
 * Chinese sentence uses as a state label ("已 completed", "测试 failed 了").
 * Ordinary English prose and explicit code/field/interface talk are left alone.
 */
function bareStatusLeak(text: string): boolean {
  if (!HAN.test(text)) return false
  BARE_STATUS_RE.lastIndex = 0
  for (const match of text.matchAll(BARE_STATUS_RE)) {
    const index = match.index ?? 0
    if (insideBackticks(text, index)) continue
    if (CODE_TALK_RE.test(clauseAt(text, index))) continue
    const before = text.slice(Math.max(0, index - 6), index).replace(/[\s"'“”‘’`（(]+$/u, '')
    const after = text.slice(index + match[0].length, index + match[0].length + 6).replace(/^[\s"'“”‘’`）)]+/u, '')
    if (HAN.test(before.slice(-1)) || HAN.test(after.slice(0, 1))) return true
  }
  return false
}

function looksRepeated(text: string): boolean {
  const normalized = text.normalize('NFKC').toLowerCase().trim()
  const terms = normalized.match(/[\p{L}\p{N}_.-]+/gu) ?? []
  if (terms.length >= 3 && new Set(terms).size === 1) return true
  const atoms = normalized.split(/(?:[，。！？；;,.!?]\s*|\s+)/u).filter(Boolean)
  if (atoms.length >= 3 && new Set(atoms).size === 1) return true
  if (atoms.length === 2 && atoms[0].length >= 6 && atoms[0] === atoms[1]) return true
  // Repeated phrases only: a long uniform run (e.g. a synthetic title) is not
  // treated as filler, otherwise real short titles could be misread.
  const phrase = /^([\p{L}\p{N}_.-]{2,24})\1{2,}$/u.exec(normalized)
  return !!phrase && new Set(phrase[1]).size > 1
}

function looksFiller(text: string): boolean {
  const trimmed = text.trim()
  const bare = trimmed.replace(/[。.!！?？,，;；:：\s]/gu, '')
  if (!bare) return true
  if (FILLER_EXACT_RE.test(bare)) return true
  if (HEDGE_ONLY_RE.test(trimmed) && !CONCRETE_CUE_RE.test(trimmed)) return true
  if (looksRepeated(trimmed)) return true
  return false
}

/**
 * Classify one user-visible narrative string. `ok: false` means the caller
 * must not show it as natural language: drop it or fall back to local facts.
 */
export function narrativeCheck(text: unknown): NarrativeCheck {
  if (typeof text !== 'string') return { ok: false, issue: 'empty' }
  const trimmed = text.replace(/\s+/gu, ' ').trim()
  if (!trimmed) return { ok: false, issue: 'empty' }
  if (PLACEHOLDER_RE.test(trimmed) || PLACEHOLDER_ADJACENT_RE.test(trimmed)) return { ok: false, issue: 'placeholder' }
  if (speculativeNarration(trimmed)) return { ok: false, issue: 'filler' }
  if (proseLooksInternalLeak(trimmed) || bareStatusLeak(trimmed)) return { ok: false, issue: 'leak' }
  if (COVERAGE_RE.test(trimmed)) return { ok: false, issue: 'coverage' }
  if (looksFiller(trimmed)) return { ok: false, issue: 'filler' }
  return { ok: true }
}

/** True when the text may be shown to a reader as natural language. */
export function narrativeIsSafe(text: unknown): boolean {
  return narrativeCheck(text).ok
}

/** Trimmed text when safe, otherwise '' (never rewrites or repairs the text). */
export function safeNarrative(text: unknown): string {
  if (typeof text !== 'string') return ''
  const trimmed = text.replace(/\s+/gu, ' ').trim()
  if (!trimmed) return ''
  return narrativeCheck(trimmed).ok ? trimmed : ''
}

/** Filter a list of user-visible narrative strings; empty entries are dropped. */
export function safeNarrativeList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    const text = safeNarrative(item)
    if (text) out.push(text)
  }
  return out
}

// ---------------------------------------------------------------------------
// Extreme claims against local facts (old-cache false "all failed / all passed"
// prose). The generation path validates this before adopting AI text; an old
// cache accepted before that guard can still hold it, so display checks the
// same claim shape against the action's / turn's own deterministic facts and
// falls back to local fact prose when the claim cannot be supported.
// ---------------------------------------------------------------------------

export type ExtremeClaimKind = 'all-failed' | 'all-passed' | 'task-impossible'

export interface ClaimFacts {
  toolCount: number
  failedTools: number
  pendingTools: number
  anyFailure: boolean
  /** Every test command explicitly exited 0 with pass totals and no failure. */
  allTestsVerifiedPass: boolean
  pendingApproval: boolean
}

const ALL_FAILED_CLAIM_RE = /(?:所有|全部|一切|全都|统统)[^。！？!?]{0,14}(?:测试|命令|工具|步骤|尝试|用例|检查)[^。！？!?]{0,12}(?:均已|都已|全部|都|均|已)?[^。！？!?]{0,6}(?:失败|出错|报错)/u
const ALL_PASSED_CLAIM_RE = /(?:所有|全部|一切|全都|统统)[^。！？!?]{0,14}(?:测试|检查|验证|校验|用例|检查项|验证项)[^。！？!?]{0,12}(?:均已|都已|全部|都|均|已)?[^。！？!?]{0,4}(?:通过|成功)|(?:^|[，,；;。]\s*)(?:全部|所有|一切)(?:均|都)?(?:已)?(?:通过|成功)(?:[。.!！]|$)/u
const TASK_IMPOSSIBLE_CLAIM_RE = /(?:任务|本轮|目标|整体|流程)[^。！？!?]{0,8}(?:无法继续|无法完成|不能继续|被迫终止)|(?:无法继续|不能继续)(?:执行|推进|处理)/u

function toolHardFailed(tool: ToolActivity): boolean {
  if (tool.isError === true || tool.editOutcome === 'failed') return true
  const r = tool.commandReceipt
  if (!r) return false
  if (r.jobFailure === true || r.noStart === true || r.timedOut === true || r.stopped === true || r.cancelled === true || r.signal) return true
  return typeof r.exitCode === 'number' && r.exitCode !== 0
}

function toolPending(tool: ToolActivity): boolean {
  if (tool.endedAt === undefined) return true
  const r = tool.commandReceipt
  return r?.background === true && typeof r.exitCode !== 'number'
}

/** Deterministic claim facts derived from one action's own tools only. */
export function unitClaimFacts(unit: IntentUnit): ClaimFacts {
  const tools = unit.tools ?? []
  const failedTools = tools.filter(toolHardFailed).length
  const pendingTools = tools.filter(toolPending).length
  const tests = tools.filter((t) => t.intentCategory === 'test')
  const allTestsVerifiedPass = tests.length > 0 && tests.every((t) => {
    const r = t.commandReceipt
    return !!r && r.exitCode === 0 && (r.failed ?? 0) === 0
      && typeof r.passed === 'number' && r.passed > 0 && t.isError !== true
  })
  return {
    toolCount: tools.length,
    failedTools,
    pendingTools,
    anyFailure: failedTools > 0 || (unit.failedEditTargets?.length ?? 0) > 0
      || (unit.editFailureCount ?? 0) > 0 || (unit.errorCount ?? 0) > 0,
    allTestsVerifiedPass,
    pendingApproval: unit.status === 'waiting_user'
      || tools.some((t) => t.intentCategory === 'ask_user' && t.endedAt === undefined),
  }
}

/** Aggregate claim facts over a turn / group's own units. */
export function claimFactsForUnits(units: readonly IntentUnit[]): ClaimFacts {
  let toolCount = 0
  let failedTools = 0
  let pendingTools = 0
  let anyFailure = false
  let pendingApproval = false
  let sawTests = false
  let allTestsVerifiedPass = true
  for (const unit of units) {
    const f = unitClaimFacts(unit)
    toolCount += f.toolCount
    failedTools += f.failedTools
    pendingTools += f.pendingTools
    anyFailure = anyFailure || f.anyFailure
    pendingApproval = pendingApproval || f.pendingApproval
    const tests = (unit.tools ?? []).filter((t) => t.intentCategory === 'test')
    if (tests.length > 0) {
      sawTests = true
      if (!f.allTestsVerifiedPass) allTestsVerifiedPass = false
    }
  }
  return { toolCount, failedTools, pendingTools, anyFailure, allTestsVerifiedPass: sawTests && allTestsVerifiedPass, pendingApproval }
}

/** Deterministic claim facts from a fishbone node's own aggregated fields. */
export function nodeClaimFacts(node: FishboneNode): ClaimFacts {
  const tools = node.tools ?? []
  const stats = node.toolStats ?? {}
  const fromStats = Object.values(stats).reduce((n, v) => n + (typeof v === 'number' && v > 0 ? v : 0), 0)
  const toolCount = Math.max(tools.length, fromStats)
  const failedTools = tools.filter((t) => t.isError === true).length
  return {
    toolCount,
    failedTools,
    pendingTools: 0,
    anyFailure: (node.errorCount ?? 0) > 0 || (node.failedEditCount ?? 0) > 0
      || (node.failedEditTargetCount ?? 0) > 0,
    // Node tool digests carry no receipt totals: an all-passed claim is never
    // verifiable from them, so it falls back rather than being trusted.
    allTestsVerifiedPass: false,
    pendingApproval: node.status === 'waiting_user' || node.waitingUser === true,
  }
}

/** True when `text` makes an extreme claim the local facts do not support. */
export function extremeClaimUnsupported(text: string, facts: ClaimFacts): ExtremeClaimKind | undefined {
  if (TASK_IMPOSSIBLE_CLAIM_RE.test(text) && !facts.pendingApproval) return 'task-impossible'
  if (ALL_FAILED_CLAIM_RE.test(text)) {
    const allFailed = facts.toolCount > 0 && facts.failedTools === facts.toolCount && facts.pendingTools === 0
    if (!allFailed) return 'all-failed'
  }
  if (ALL_PASSED_CLAIM_RE.test(text)) {
    if (!(facts.allTestsVerifiedPass && !facts.anyFailure && facts.pendingTools === 0)) return 'all-passed'
  }
  return undefined
}

/** Display-safe text with both syntax safety and fact-supported extreme claims. */
export function safeNarrativeForFacts(text: unknown, facts: ClaimFacts): string {
  const safe = safeNarrative(text)
  if (!safe) return ''
  return extremeClaimUnsupported(safe, facts) ? '' : safe
}

export function safeUnitNarrative(text: unknown, unit: IntentUnit): string {
  return safeNarrativeForFacts(text, unitClaimFacts(unit))
}

export function safeUnitsNarrative(text: unknown, units: readonly IntentUnit[]): string {
  return safeNarrativeForFacts(text, claimFactsForUnits(units))
}

export function safeNodeNarrative(text: unknown, node: FishboneNode): string {
  return safeNarrativeForFacts(text, nodeClaimFacts(node))
}

export function unitAiList(value: unknown, unit: IntentUnit): string[] {
  return Array.isArray(value) ? value.map((item) => safeUnitNarrative(item, unit)).filter(Boolean) : []
}

export function nodeAiList(value: unknown, node: FishboneNode): string[] {
  return Array.isArray(value) ? value.map((item) => safeNodeNarrative(item, node)).filter(Boolean) : []
}

// ---------------------------------------------------------------------------
// Coverage — one human summary at most; never a per-card watermark.
// ---------------------------------------------------------------------------

export const PARTIAL_COVERAGE_NOTICE = '部分步骤尚未解读'

export type CoverageState = 'none' | 'partial' | 'complete'

export interface CoverageSummary {
  state: CoverageState
  /** True when any AI interpretation exists in the inspected turns. */
  hasAi: boolean
  totalUnits: number
  coveredUnits: number
  /** `部分步骤尚未解读` only when AI exists and some steps remain uncovered. */
  notice?: string
}

function unitCovered(unit: IntentUnit): boolean {
  const ai = unit.ai
  if (!ai || typeof ai.coveredSeq !== 'number' || !Number.isFinite(ai.coveredSeq)) return false
  const seq = unit.seqRange
  const end = Array.isArray(seq) && typeof seq[1] === 'number' && Number.isFinite(seq[1]) ? seq[1] : undefined
  return end === undefined ? true : ai.coveredSeq >= end
}

/**
 * True state of interpretation coverage for a set of turns. A group's maximum
 * seq is never used to claim every member is covered: each unit is checked
 * against its own seq range. No AI at all -> `none` (nothing to promise);
 * facts-only -> no notice; some AI but uncovered steps -> a single human
 * `部分步骤尚未解读`; every step covered -> `complete` (no notice needed).
 */
export function coverageSummary(
  journey: Pick<SessionJourney, 'turns'>,
  options: { factsOnly?: boolean } = {},
): CoverageSummary {
  const units: IntentUnit[] = []
  for (const turn of journey.turns ?? []) for (const unit of turn.units ?? []) units.push(unit)
  const hasAi = units.some((u) => !!u.ai) || (journey.turns ?? []).some((t) => t.waypoint?.isAiGenerated === true)
  const coveredUnits = units.filter(unitCovered).length
  const totalUnits = units.length
  let state: CoverageState
  if (options.factsOnly === true || !hasAi || totalUnits === 0) state = 'none'
  else state = coveredUnits === totalUnits ? 'complete' : 'partial'
  return {
    state,
    hasAi,
    totalUnits,
    coveredUnits,
    ...(state === 'partial' ? { notice: PARTIAL_COVERAGE_NOTICE } : {}),
  }
}

/** Per-turn slice of the same rule (used by the Markdown export footer). */
export function turnCoverage(turn: TurnJourney, options: { factsOnly?: boolean } = {}): CoverageSummary {
  return coverageSummary({ turns: [turn] }, options)
}

// ---------------------------------------------------------------------------
// Deterministic fallbacks for rejected / missing / old-cache AI prose.
// ---------------------------------------------------------------------------

/** Local-fact narrative for one unit (never AI-labelled, never advances coverage). */
export function factNarrativeForUnit(unit: IntentUnit): UnitNarrative {
  return fallbackUnitNarrative({
    factTitle: unit.factTitle,
    status: unit.status,
    fileChanges: unit.fileChanges,
    failedEditTargets: unit.failedEditTargets,
    unconfirmedEditTargets: unit.unconfirmedEditTargets,
    tools: unit.tools,
    errorCount: unit.errorCount,
    retryCount: unit.retryCount,
    recoveryEvidence: unit.recoveryEvidence,
  })
}

/** Local-fact narrative for a turn summary (old cached waypoint fallback). */
export function factNarrativeForTurn(turn: TurnJourney): { doneSummary: string; openIssues: string[]; keyDecisions: string[] } {
  return fallbackTurnSummary({
    units: (turn.units ?? []).map((unit) => ({
      factTitle: unit.factTitle,
      status: unit.status,
      fileChanges: unit.fileChanges,
      failedEditTargets: unit.failedEditTargets,
      unconfirmedEditTargets: unit.unconfirmedEditTargets,
      tools: unit.tools,
      errorCount: unit.errorCount,
      retryCount: unit.retryCount,
      recoveryEvidence: unit.recoveryEvidence,
    })),
    stats: turn.stats,
    endedAt: turn.endedAt,
    endReason: turn.endReason,
    endReasonMissing: turn.endReasonMissing,
  })
}

/**
 * Aggregate local-fact narrative for several units (an AI group whose cached
 * summaries were rejected). Counts only the members' own deterministic facts.
 */
export function factNarrativeForUnits(units: readonly IntentUnit[]): string {
  if (units.length === 0) return ''
  if (units.length === 1) return factNarrativeForUnit(units[0]).mediumSummary
  const tools = units.flatMap((u) => u.tools ?? [])
  return fallbackTurnSummary({
    units: units.map((unit) => ({
      factTitle: unit.factTitle,
      status: unit.status,
      fileChanges: unit.fileChanges,
      failedEditTargets: unit.failedEditTargets,
      unconfirmedEditTargets: unit.unconfirmedEditTargets,
      tools: unit.tools,
      errorCount: unit.errorCount,
      retryCount: unit.retryCount,
      recoveryEvidence: unit.recoveryEvidence,
    })),
    stats: {
      stepCount: units.reduce((n, u) => n + (u.stepIds?.length ?? 0), 0),
      toolCount: tools.length,
      errorCount: units.reduce((n, u) => n + Math.max(0, u.errorCount ?? 0), 0),
      editFailureCount: units.reduce((n, u) => n + Math.max(0, u.editFailureCount ?? 0), 0),
      retryCount: units.reduce((n, u) => n + Math.max(0, u.retryCount ?? 0), 0),
    },
  }).doneSummary
}

/**
 * Local-fact narrative for a fishbone node. Built nodes carry `factNarrative`
 * computed from their real member units at build time; hand-built nodes fall
 * back to the deterministic one-line result / summary already on the node.
 */
export function factNarrativeForFishboneNode(node: FishboneNode): string {
  const carried = safeNarrative(node.factNarrative)
  if (carried) return carried
  // No deterministic evidence at all -> no body (title only, never invented).
  if (!nodeHasFactEvidence(node)) return ''
  return safeNarrative(node.factSummary)
}

/** True when the node carries at least one concrete deterministic fact. */
export function nodeHasFactEvidence(node: FishboneNode): boolean {
  const stats = node.toolStats ?? {}
  const anyStat = Object.values(stats).some((n) => typeof n === 'number' && n > 0)
  return anyStat || (node.tools?.length ?? 0) > 0 || (node.filesChanged?.length ?? 0) > 0
    || (node.confirmedFileCount ?? 0) > 0 || (node.failedEditCount ?? 0) > 0
    || (node.unconfirmedEditCount ?? 0) > 0 || (node.errorCount ?? 0) > 0
    || (node.retryCount ?? 0) > 0 || node.hadUserWait === true || node.waitingUser === true
    || (node.editTargetCount ?? 0) > 0
}

/** True when one action carries at least one concrete deterministic fact. */
export function unitHasFactEvidence(unit: Pick<IntentUnit,
  'tools' | 'fileChanges' | 'failedEditTargets' | 'unconfirmedEditTargets' | 'errorCount' | 'retryCount' | 'hasUserWait'>): boolean {
  return (unit.tools?.length ?? 0) > 0 || (unit.fileChanges?.length ?? 0) > 0
    || (unit.failedEditTargets?.length ?? 0) > 0 || (unit.unconfirmedEditTargets?.length ?? 0) > 0
    || (unit.errorCount ?? 0) > 0 || (unit.retryCount ?? 0) > 0 || unit.hasUserWait === true
}

/** Facts-first title fallback for a fishbone node whose AI title is unusable. */
export function fishboneTitleFallback(node: Pick<FishboneNode, 'factTitle'>): string {
  const fact = safeNarrative(node.factTitle)
  if (fact) return fact
  return '事实记录'
}

/** Facts-first title fallback for one live unit. */
export function unitTitleFallback(unit: Pick<IntentUnit, 'factTitle'>): string {
  const fact = safeNarrative(unit.factTitle)
  if (fact) return fact
  return '过程记录'
}
