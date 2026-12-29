import {control,controlText,coordinationNotices,noticeText} from './coordination.ts'
/**
 * R12.2 P022 return brief v2.
 *
 * A zero-model, zero-network reading of what changed while the reader was away
 * and what still needs them now. It is derived only from public snapshot facts:
 * committed tool units, bounded public goals, addresses/callIds and counts.
 * It never reads hidden reasoning, raw tool arguments, result bodies or caches,
 * and never infers a cause, a recovery, a retry link or a "no action needed"
 * conclusion from the mere absence of waiting items in an unread delta.
 *
 * Structured distinctions are deliberate:
 *   - waiting-approval / waiting-answer are the only states that need the user;
 *   - waiting-subagent, waiting-background and waiting-command/result differ;
 *   - "happened while away" facts and "still waiting now" facts are separate;
 *   - "another run" is only named after a distinct attempted execution, while
 *     "retry" and "recovered" are reserved for an explicit recovery link;
 *   - goal changes compare an authoritative public goal trail (full digest),
 *     never a truncated display prefix or a legacy rootGoal.
 */
import type { IntentUnit, PublicGoalEntry, SessionJourney, ToolActivity, TurnJourney } from './types.ts'
import type { BriefRef } from './taskBrief.ts'
import { completionOutcomeSummary, type CompletionOutcomeSummary } from './liveView.ts'
import { redactSecrets } from './redact.ts'

export type ReturnLang = 'zh' | 'en'
export type ReturnWhen = 'before' | 'away' | 'now' | 'ongoing'
export type ReturnPhase = 'locate' | 'modify' | 'verify' | 'subtask' | 'ask' | 'other'
export type ReturnItemState =
  | 'done' | 'failed' | 'recovered' | 'partial' | 'unknown' | 'cancelled' | 'reported' | 'info'
  | 'waiting-approval' | 'waiting-answer' | 'waiting-subagent' | 'waiting-background' | 'waiting-command' | 'waiting-result'

export type ReturnStageState = 'done' | 'failed' | 'recovered' | 'partial' | 'unknown' | 'cancelled' | 'reported' | 'info' | 'waiting' | 'needs-user' | 'mixed'

export interface ReturnItem {
  key: string
  phase: ReturnPhase
  state: ReturnItemState
  text: string
  when: ReturnWhen
  /** Present only when the goal changed and this item belongs to the old goal. */
  goal?: 'old'
  ref?: BriefRef
  toolCallId?: string
  seq?: number
}

export interface ReturnStage {
  id: ReturnPhase
  phase: ReturnPhase
  title: string
  state: ReturnStageState
  stateLabel: string
  items: ReturnItem[]
}

export type ReturnWaitKind =
  | 'approval' | 'question' | 'subagent' | 'background'
  | 'test' | 'build' | 'command' | 'edit' | 'read' | 'search' | 'web' | 'other'
  | 'closed-approval'

export interface ReturnWait {
  kind: ReturnWaitKind
  /** Structured state only; never derived by scanning prose for words like "需要你". */
  needsUser: boolean
  /** Base text without the old-goal prefix. */
  text: string
  when: ReturnWhen
  goal: 'old' | 'new'
  toolCallId?: string
  unitId?: string
  ref?: BriefRef
  /** Closed approval/question state, when a tool is still open without a usable request. */
  decision?: 'rejected' | 'cancelled' | 'unavailable' | 'conflict' | 'unknown'
  /** Public child-panel projection, when this wait comes from snapshot.children. */
  source?: 'child'
  childId?: string
  attention?: boolean
  childState?: 'running' | 'confirm' | 'error' | 'unknown'
}

/** Minimal public child-panel row accepted for structured subagent state. */
export interface ReturnChildRow {
  childId?: string
  name?: string
  status?: string
  readable?: boolean
  needsAttention?: boolean
}

export interface ReturnGoal {
  changed: boolean
  /** Short display text of the current goal (only when an authorized public goal exists). */
  text?: string
  priorText?: string
  changeSeq?: number
}

export interface ReturnBrief {
  version: 'r122-return-v2'
  lang: ReturnLang
  fromSeq: number
  toSeq: number
  awayMs?: number
  now: number
  goal: ReturnGoal
  /** Notice line shown above another primary state when the goal changed. */
  goalNotice?: string
  current: {
    kind: ReturnWaitKind | 'goal' | 'working' | 'ended' | 'failed' | 'partial' | 'unknown'
    text: string
    tone: 'user' | 'waiting' | 'neutral' | 'warn'
    needsUser: boolean
  }
  action?: { label: string; text: string; toolCallId: string; ref: BriefRef }
  body: string[]
  waitingLine?: string
  waiting: ReturnWait[]
  primaryRef?: BriefRef
  primaryToolCallId?: string
  currentUnitId?: string
  stages: ReturnStage[]
  needsUser: boolean
  /** FIX14: terminal outcome summary when the displayed range includes an admitted public final reply. */
  outcome?: CompletionOutcomeSummary
}

export type ReturnBriefResult =
  | { status: 'ok'; brief: ReturnBrief }
  | { status: 'none' }
  | { status: 'unknown-position' }
  | { status: 'unauthorized' }

export interface ReturnBriefOptions {
  awayMs?: unknown
  now?: number
  authorized?: boolean
  toSeq?: unknown
  turnId?: string
  lang?: ReturnLang
  /** Optional bounded public child-panel projection from the same snapshot. */
  children?: { enabled?: boolean; available?: boolean; rows?: ReturnChildRow[] }
}

/* ------------------------------------------------------------------ */
/* Small safe text/path helpers                                        */
/* ------------------------------------------------------------------ */

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object'
const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])
const wholeSeq = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null)
const intOrUndef = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : undefined)

function clipChars(s: string, max: number): string {
  const chars = Array.from(s)
  return chars.length <= max ? s : chars.slice(0, Math.max(1, max - 1)).join('') + '…'
}

/** Bounded display text for an already-public field. Never reads bodies/args. */
function cleanText(raw: unknown, max = 80): string {
  if (typeof raw !== 'string') return ''
  let v = redactSecrets(raw).replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/gu, ' ').trim()
  // Absolute home/drive paths and long opaque identifiers are not useful in a
  // compact label; keep only the basename for path-like fields at call sites.
  v = v.replace(/\b[A-Za-z]:[\\/][^\s,，。;；"'<>]+/gu, '[路径]')
  if (/(?:^|\s|\/)(?:\.env(?:\b|\.)|\b(?:id_rsa|id_ed25519|credentials?|private[_ .-]?key)\b)/iu.test(v)) return ''
  return clipChars(v, max)
}

function cleanPathName(raw: unknown, max = 26): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim().replace(/\\/gu, '/').replace(/\/+$/u, '')
  if (!trimmed) return ''
  // Internal public placeholder for a private target (F11b): never echo the
  // ordinal/key; use the generic no-name form instead.
  if (/^私有目标#\d+-\d+$/u.test(trimmed)) return ''
  // Private credential-like targets never become display names (counts stay
  // generic; the original path is not echoed into the brief or evidence text).
  const segs = trimmed.toLowerCase().split('/')
  const baseLower = (segs[segs.length - 1] ?? '').toLowerCase()
  if (segs.some((s) => s === '.ssh' || s === '.aws' || s === '.gnupg' || s === '.env')) return ''
  if (/^\.env(?:\..*)?$/u.test(baseLower)) return ''
  if (/^(?:id_rsa|id_ed25519|id_ecdsa|id_dsa|credentials?|secrets?)(?:\..*)?$/u.test(baseLower)) return ''
  if (/\.(?:pem|key|pfx|p12|keystore)$/u.test(baseLower)) return ''
  // Display only the basename; never echo an absolute directory/home path.
  const base = trimmed.split('/').pop() ?? ''
  return cleanText(base, max)
}

function nameList(paths: readonly string[], max = 2): { text: string; more: number } {
  const names: string[] = []
  for (const p of paths) {
    const n = cleanPathName(p, 26)
    if (n && !names.includes(n)) names.push(n)
  }
  const shown = names.slice(0, max)
  return { text: shown.join('、'), more: Math.max(0, names.length - shown.length) }
}

function joinNames(paths: readonly string[], lang: ReturnLang, max = 2): string {
  const { text, more } = nameList(paths, max)
  if (!text) return ''
  if (!more) return text
  return lang === 'zh' ? `${text} 等 ${text.split('、').length + more} 个文件` : `${text} and ${more} more`
}

function uniqStrings(values: readonly unknown[]): string[] {
  const out: string[] = []
  for (const v of values) if (typeof v === 'string' && v && !out.includes(v)) out.push(v)
  return out
}

/* ------------------------------------------------------------------ */
/* Tool nodes / structured facts                                       */
/* ------------------------------------------------------------------ */

interface ToolNode {
  tool: ToolActivity
  unit: IntentUnit
  turn: TurnJourney
}

function allNodes(journey: SessionJourney): ToolNode[] {
  const out: ToolNode[] = []
  for (const turn of arr<TurnJourney>(journey.turns)) {
    if (!turn || typeof turn.turnId !== 'string') continue
    for (const unit of arr<IntentUnit>(turn.units)) {
      if (!unit || typeof unit.unitId !== 'string') continue
      for (const tool of arr<ToolActivity>(unit.tools)) {
        if (!tool || typeof tool.toolCallId !== 'string' || !tool.toolCallId) continue
        if (tool.sessionId && tool.sessionId !== journey.sessionId) continue
        if (tool.turnId && tool.turnId !== turn.turnId) continue
        out.push({ tool, unit, turn })
      }
    }
  }
  return out
}

function refOf(node: ToolNode): BriefRef {
  const ref: BriefRef = {
    turnId: node.turn.turnId,
    turnIndex: node.turn.turnIndex,
    unitId: node.unit.unitId,
    callIds: [node.tool.toolCallId],
  }
  if (typeof node.tool.resultSeq === 'number') ref.eventSeq = node.tool.resultSeq
  return ref
}

const isBgPending = (tool: ToolActivity): boolean => {
  const r = tool.commandReceipt
  return r?.terminal === 'background' || (tool.isBackground === true && tool.resultSeq === undefined)
}

/** Terminal position used to place an outcome inside the away window. */
function terminalSeqOf(tool: ToolActivity): number | undefined {
  if (isBgPending(tool)) return undefined
  const r = tool.commandReceipt
  const settled = intOrUndef((r as unknown as { settledSeq?: unknown })?.settledSeq)
  if (settled !== undefined) return settled
  if (typeof tool.resultSeq === 'number') return tool.resultSeq
  return undefined
}

function isSettled(tool: ToolActivity): boolean {
  if (isBgPending(tool)) return false
  return tool.resultSeq !== undefined || tool.endedAt !== undefined || terminalSeqOf(tool) !== undefined
}

function currentTurnActive(journey: SessionJourney): boolean {
  if (journey.turnActive === true) return true
  if (journey.turnActive === false) return false
  const turns = arr<TurnJourney>(journey.turns)
  const last = turns[turns.length - 1]
  const st = journey.activeStatus
  if (st === 'idle' || st === 'completed' || st === 'failed' || st === 'aborted') return false
  return !!last && last.endedAt === undefined
}

function categoryPhrase(tool: ToolActivity, lang: ReturnLang, nounOnly = false): string {
  const cat = tool.intentCategory
  const name = cleanPathName(tool.targetPath ?? tool.editedPaths?.[0] ?? '', 22)
  if (lang === 'zh') {
    if (cat === 'edit') return name ? `${nounOnly ? '修改' : '修改'} ${name}` : '修改文件'
    if (cat === 'test') return nounOnly ? '测试' : '运行测试'
    if (cat === 'build') return nounOnly ? '构建' : '运行构建'
    if (cat === 'command') return nounOnly ? '命令' : '执行命令'
    if (cat === 'read') return nounOnly ? '读取' : (name ? `读取 ${name}` : '读取文件')
    if (cat === 'search') return nounOnly ? '检索' : '执行检索'
    if (cat === 'web') return nounOnly ? '网页' : '获取网页结果'
    if (cat === 'subagent') return nounOnly ? '子任务' : '派发子任务'
    if (cat === 'ask_user') return nounOnly ? '提问' : '提问'
    return nounOnly ? '操作' : '执行操作'
  }
  if (cat === 'edit') return name ? `editing ${name}` : 'editing a file'
  if (cat === 'test') return nounOnly ? 'tests' : 'running tests'
  if (cat === 'build') return nounOnly ? 'the build' : 'running the build'
  if (cat === 'command') return nounOnly ? 'the command' : 'running a command'
  if (cat === 'read') return nounOnly ? 'reading' : (name ? `reading ${name}` : 'reading a file')
  if (cat === 'search') return nounOnly ? 'searching' : 'searching'
  if (cat === 'web') return nounOnly ? 'the web result' : 'fetching a web result'
  if (cat === 'subagent') return nounOnly ? 'subtask' : 'launching a subtask'
  if (cat === 'ask_user') return nounOnly ? 'question' : 'asking a question'
  return nounOnly ? 'operation' : 'performing an operation'
}

function nounOf(tool: ToolActivity, lang: ReturnLang): string {
  const bg = tool.isBackground === true || (tool.commandReceipt as unknown as { wasBackground?: boolean })?.wasBackground === true
  if (tool.intentCategory === 'test') return lang === 'zh' ? (bg ? '后台测试' : '测试') : (bg ? 'background tests' : 'tests')
  if (tool.intentCategory === 'build') return lang === 'zh' ? (bg ? '后台构建' : '构建') : (bg ? 'the background build' : 'the build')
  if (tool.intentCategory === 'command') return lang === 'zh' ? (bg ? '后台命令' : '命令') : (bg ? 'the background command' : 'the command')
  if (tool.intentCategory === 'edit') return lang === 'zh' ? '修改' : 'edit'
  if (tool.intentCategory === 'read') return lang === 'zh' ? '读取' : 'read'
  if (tool.intentCategory === 'search') return lang === 'zh' ? '检索' : 'search'
  if (tool.intentCategory === 'web') return lang === 'zh' ? '网页获取' : 'web fetch'
  if (tool.intentCategory === 'subagent') return lang === 'zh' ? '子任务' : 'subtask'
  if (tool.intentCategory === 'ask_user') return lang === 'zh' ? '提问' : 'question'
  return lang === 'zh' ? '操作' : 'operation'
}

function subagentName(tool: ToolActivity): string {
  return cleanText(tool.targetSummary ?? '', 26) || cleanPathName(tool.targetPath ?? '', 24) || ''
}

function backgroundName(tool: ToolActivity): string {
  return cleanText(tool.targetSummary ?? '', 26) || cleanPathName(tool.targetPath ?? '', 22) || ''
}

function questionText(tool: ToolActivity): string {
  return cleanText(tool.targetSummary ?? '', 36)
}

/* ------------------------------------------------------------------ */
/* Explicit recovery links (never inferred from mere ordering)         */
/* ------------------------------------------------------------------ */

function explicitRecoveryMap(nodes: readonly ToolNode[]): Map<string, string[]> {
  // failure toolCallId -> successful later toolCallIds proven by an explicit
  // retry link serialized in the unit's recovery facts.
  const out = new Map<string, string[]>()
  for (const n of nodes) {
    for (const item of arr<Record<string, any>>((n.unit as unknown as { recoveryEvidence?: unknown }).recoveryEvidence)) {
      if (!isObj(item)) continue
      if (item.recovered !== true || item.link !== 'explicit_retry') continue
      const ids = uniqStrings(arr<unknown>(item.evidenceToolCallIds))
      if (!ids.length) continue
      const failureId = typeof item.errorToolCallId === 'string' ? item.errorToolCallId : ''
      if (!failureId) continue
      const prev = out.get(failureId) ?? []
      out.set(failureId, uniqStrings([...prev, ...ids]))
    }
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Goal comparison: full public source first, display truncation later */
/* ------------------------------------------------------------------ */

const CONTINUATION_RE = /^(?:继续(?:吧|做|推进|处理|执行)?|接着(?:做|来|干)?|往下(?:做|推进)?|下一步|然后(?:呢)?|好(?:的)?|可以|行|嗯|ok(?:ay)?|go on|continue|proceed|keep going|retry|again|再试(?:一次|试)?|重试(?:一次)?|加油)[\s。.!！?？~～…]*$/iu
const REVISION_RE = /(?:改为|改成|改回|换回|恢复(?:为|到|原)|回到|还是(?:按|用|做|改|原|照)|按原来|按原(?:计划|方案|目标)|照旧|改查|改做|改去|换成|换查|换做|不要(?:再)?|别(?:管|改|动|看|做|查)|先别|先不(?:要|管|改|做|查|看)?|不是.{0,8}(?:而是|是)|而是|取消(?:刚才|之前|原来|原|这个|那个)?|撤销|重来|重做|新目标|新任务|另一个任务|另外(?:改|查|做|帮)|转而|转向|改看|change (?:it |this )?to|instead|switch to|new goal|new task|stop .{0,20} and)/iu
const INTERROGATIVE_RE = /(?:为什么|为啥|怎么|怎样|如何|是否|能否|能不能|可不可以|什么|哪里|哪边|哪个|谁|多久|多少|吗|呢)/u
const ACTION_INSTRUCTION_RE = /(?:改|修|做|写|整理|删|加|排查|处理|换|运行|看看|看一下|分析|优化|调整|实现|创建|生成|发给|核对|检查)/u
// Explicit "back to the prior plan" cues. A rephrase that only adds such a cue
// restores the prior goal; it is not a new target (R6b). Applied only when the
// substantive wording still matches the prior goal, so a different new task
// that happens to say "改回..." is not folded into the old goal.
const REVERT_CUE_RE = /(?:改回|回到|恢复(?:为|到|原)|还是按(?:原来|原先|原|旧)|按(?:原来|原先|旧)的?(?:方案|计划|目标|做法|方式)?|照旧|算了.{0,6}还是继续|原来(?:那个|那套)|原先(?:那个|那套))/u
// A revert phrase that also defers, drops or adds requirements is only a
// partial restoration (a real revision), never a net return to the prior goal.
const PARTIAL_REVERT_RE = /(?:以后再说|回头再|稍后再|先不用|不用做|先不做|先别做|暂不|暂缓|暂时不|其他.{0,6}(?:以后|再说|暂)|只先|先只|先修复.{0,12}以后|先核对.{0,12}以后|回归测试以后)/u

function normGoalText(s: string): string {
  return s.replace(/\s+/gu, ' ').trim()
}

function goalEntryValid(e: unknown, journey: SessionJourney, turnsById: Map<string, TurnJourney>): e is PublicGoalEntry {
  if (!isObj(e)) return false
  if (typeof e.sessionId !== 'string' || e.sessionId !== journey.sessionId) return false
  if (typeof e.turnId !== 'string' || !turnsById.has(e.turnId)) return false
  const seq = wholeSeq(e.seq)
  if (seq === null) return false
  if (seq > (journey.latestSeq ?? 0)) return false
  if (typeof e.text !== 'string') return false
  const t = normGoalText(e.text)
  if (!t || t.length > 80) return false
  if (/[\p{Cc}\p{Cf}]/u.test(t)) return false
  if (e.digest !== undefined && (typeof e.digest !== 'string' || !/^[0-9a-f]{32}:\d+$/u.test(e.digest))) return false
  return true
}

function collectGoalEntries(journey: SessionJourney): PublicGoalEntry[] {
  const turns = turnsById(journey)
  const trail = arr<PublicGoalEntry>(journey.publicGoalTrail).filter((e) => goalEntryValid(e, journey, turns))
  if (trail.length) {
    return [...trail].sort((a, b) => a.seq - b.seq)
  }
  // Legacy snapshots without a trail: only per-turn authorized public goals.
  // Never fall back to rootGoal (AI-refined or stale legacy text).
  const out: PublicGoalEntry[] = []
  for (const turn of turns.values()) {
    const g = turn.publicUserGoal
    if (!isObj(g)) continue
    const entry = { text: g.text, seq: g.seq, turnId: g.turnId, sessionId: g.sessionId, ...(g.truncated === true ? { truncated: true as const } : {}) }
    if (goalEntryValid(entry, journey, turns) && entry.turnId === turn.turnId && entry.sessionId === journey.sessionId) out.push(entry)
  }
  return out.sort((a, b) => a.seq - b.seq)
}

function turnsById(journey: SessionJourney): Map<string, TurnJourney> {
  const m = new Map<string, TurnJourney>()
  for (const t of arr<TurnJourney>(journey.turns)) if (t && typeof t.turnId === 'string') m.set(t.turnId, t)
  return m
}

function isPureContinuation(text: string): boolean {
  return CONTINUATION_RE.test(normGoalText(text))
}

function isQuestionFollowup(text: string): boolean {
  const t = normGoalText(text)
  // Any explicit question mark is a follow-up unless a revision marker says
  // otherwise (checked by the caller). Without one, an interrogative is a
  // question only if the message does not also instruct a new action; this
  // catches unpunctuated follow-ups like "测试为什么还是失败" without turning
  // a real task such as "排查登录页为什么白屏" into a question.
  // An explicit question mark or sentence-final question particle asks about
  // the work; even "还是按原来做吗？" / "改为 B 好吗？" is not executed as a
  // goal revision until the user actually confirms it.
  if (/[?？]\s*$/u.test(t) || /(?:吗|呢|么)\s*[?？]?\s*$/u.test(t)) return true
  if (!INTERROGATIVE_RE.test(t)) return false
  return !ACTION_INSTRUCTION_RE.test(t)
}

function hasRevisionMarker(text: string): boolean {
  return REVISION_RE.test(normGoalText(text))
}

function revertRestoresPrior(priorText: string, latestText: string): boolean {
  if (!REVERT_CUE_RE.test(latestText)) return false
  if (PARTIAL_REVERT_RE.test(latestText)) return false
  const compact = (s: string) => s.replace(/[\s。.!！?？,，、:：;；()（）]/gu, '')
  // Strip only explicit revert cues / vague wrappers from the latest phrase,
  // keeping its substantive words. Prior is compared in its full normalized form.
  const p = compact(normGoalText(priorText))
  const deCued = compact(normGoalText(latestText).replace(
    /(?:算了|还是按(?:原来|原先|原|旧)(?:的)?(?:方案|计划|目标|做法|方式)?|按(?:原来|原先|原|旧)的?(?:方案|计划|目标|做法|方式)?|原来(?:那个|那套|的)?|原先(?:那个|那套|的)?|那套|那个|改回|回到|恢复(?:为|到|原)?|照旧|还是继续|继续|还是|原来的?|原方案|原计划|方案|计划|目标|做法|方式|做|来|按|吧)/gu, '')).replace(/^[的之]+|[的之]+$/gu, '')
  if (p.length < 2) return false
  // Short cue-only restoratives ("还是按原来做吧。", "照旧。") restore prior.
  if (deCued.length < 2) return true
  // Explicit return to the prior plan, optionally with a thin paraphrase
  // wrapper ("改回原来那个…的方案"); a genuinely different partial request
  // keeps its new substance and stays a real change.
  if (deCued === p || deCued.includes(p) || p.includes(deCued)) return true
  // Thin natural paraphrase of the prior plan (same substance, slightly
  // different connectors). Bigram containment is used only with an explicit
  // revert cue; a partial restoration adds/removes requirements and falls below.
  if (deCued.length >= 6 && p.length >= 6) {
    const grams = (s: string) => { const out = new Set<string>(); for (let i = 0; i + 1 < s.length; i++) out.add(s.slice(i, i + 2)); return out }
    const a = grams(p), b = grams(deCued)
    let inter = 0
    for (const g of b) if (a.has(g)) inter++
    if (inter / Math.max(1, Math.min(a.size, b.size)) >= 0.75) return true
  }
  return false
}

/** Normalize a goal utterance for comparisons/display. A negated revert
 * ("不要改回原来的方案…", "不是改回原方案，是按新方案…") is not itself a new
 * target: only an explicit new-goal clause after it is used, otherwise the
 * utterance is a constraint on the previous goal and is not a goal statement. */
function effectiveGoalText(raw: string): string | undefined {
  const t = normGoalText(raw)
  if (!t) return undefined
  const negatedRevert = /^(?:不要|别|不用|不需要|先别|不是|并非)(?:再)?(?:改回|回到|恢复(?:到|为|原)?|按(?:原来|原先|原|旧)|照旧|用(?:原来|原先|旧))/u.test(t)
  if (!negatedRevert) return t
  const clauses = t.split(/[，,；;]/u).map((s) => s.trim()).filter(Boolean)
  for (let i = 1; i < clauses.length; i++) {
    let c = clauses[i]!.replace(/^(?:而是|但是|但|而|不过|改而)\s*/u, '').trim()
    if (/^是(?:按|用|去|改为|改成|排查|整理|修复|核对|先|只)/u.test(c)) c = c.slice(1).trim()
    if (!c) continue
    if (/^(?:改为|改成|换成|转到|转而|直接|按|用|去|排查|整理|修复|核对|先|只)/u.test(c) || REVISION_RE.test(c) || ACTION_INSTRUCTION_RE.test(c)) return c
  }
  const inline = /(?:而是|改为|改成|换成)(.+)$/u.exec(t)
  if (inline) return (inline[0] ?? inline[1])?.replace(/^(?:而是|改为|改成|换成)\s*/u, '').trim() || undefined
  return undefined
}

function goalChangedBetween(prior: PublicGoalEntry, next: PublicGoalEntry, journey: SessionJourney): boolean {
  const priorRaw = normGoalText(prior.text), nextRaw = normGoalText(next.text)
  const pt = effectiveGoalText(priorRaw) ?? ''
  const nt = effectiveGoalText(nextRaw) ?? ''
  if (!pt || !nt) return false
  if (pt === nt && (prior.digest === undefined || next.digest === undefined || prior.digest === next.digest)) return false
  if (prior.digest && next.digest && prior.digest === next.digest) return false
  if (isPureContinuation(nt)) return false
  const prevTurn = turnsById(journey).get(prior.turnId)
  const nextTurn = turnsById(journey).get(next.turnId)
  const sameTurn = !!prevTurn && !!nextTurn && prevTurn.turnId === nextTurn.turnId
  // A negated-revert + explicit new clause ("不是改回原方案，是按新方案…")
  // was re-parsed into a new goal statement; that transition is itself a
  // clear revision signal even if the extracted clause says "按新方案…".
  const marker = hasRevisionMarker(nt) || (!!nt && nt !== nextRaw)
  if (isQuestionFollowup(nt)) return false
  if (sameTurn) {
    if (marker) return true
    // Two long goals sharing the visible 80-char prefix but differing in the
    // full-source digest are a real revision, not a follow-up.
    return prior.truncated === true && next.truncated === true
  }
  // A new turn that repeats only "continue"/ack is not a goal change; any
  // other differing authorized public goal is attributable to the new goal.
  return nt.length > 0
}

function compareGoals(journey: SessionJourney, fromSeq: number, toSeq: number, lang: ReturnLang): ReturnGoal {
  const entries = collectGoalEntries(journey).filter((e) => e.seq <= toSeq)
  if (!entries.length) return { changed: false }
  // Candidates exclude bare continuations; the latest prior goal is the last
  // goal statement at/before the reading position.
  const goalTextOf = (e: PublicGoalEntry): string => {
    const t = normGoalText(e.text)
    if (!t || isPureContinuation(t)) return ''
    const eff = effectiveGoalText(t)
    if (!eff) return ''
    if (isQuestionFollowup(eff)) return ''
    return eff
  }
  const isGoalStatement = (e: PublicGoalEntry) => {
    return !!goalTextOf(e)
  }
  const priorCandidates = entries.filter((e) => e.seq <= fromSeq && isGoalStatement(e))
  const prior = priorCandidates[priorCandidates.length - 1]
  // The current goal at return is the LAST goal statement in the displayed
  // range; compare it with the last prior goal. A→B→A therefore ends where it
  // started (no change), and an interim B replaced by C reports C, never B.
  const nextCandidates = entries.filter((e) => e.seq > fromSeq && isGoalStatement(e))
  const latest = nextCandidates[nextCandidates.length - 1]
  const chosen = prior && latest && !revertRestoresPrior(prior.text, latest.text) && goalChangedBetween(prior, latest, journey) ? latest : undefined
  if (!prior || !chosen) return { changed: false }
  const goalText = clipChars(goalTextOf(chosen), 46)
  const priorText = clipChars(goalTextOf(prior), 46)
  return {
    changed: true,
    text: goalText,
    priorText,
    changeSeq: chosen.seq,
  }
}

function goalLine(goal: ReturnGoal, lang: ReturnLang): string | undefined {
  if (!goal.changed || !goal.text) return undefined
  return lang === 'zh' ? `目标已改为「${goal.text}」` : `Goal changed to “${goal.text}”`
}

/* ------------------------------------------------------------------ */
/* Current structured waiting states                                   */
/* ------------------------------------------------------------------ */

function approvalDecisionOf(tool: ToolActivity): ReturnWait['decision'] | undefined {
  const a = tool.approval
  if (!a) return undefined
  if (a.pending) return undefined
  if (a.states.includes('rejected')) return 'rejected'
  if (a.states.includes('cancelled')) return 'cancelled'
  if (a.states.includes('unavailable')) return 'unavailable'
  if (a.states.includes('conflict')) return 'conflict'
  if (a.states.includes('unknown')) return 'unknown'
  return undefined
}

function closedApprovalText(decision: NonNullable<ReturnWait['decision']>, lang: ReturnLang): string {
  if (lang === 'zh') {
    if (decision === 'rejected') return '有一项请求未获批准，尚未返回执行结果'
    if (decision === 'cancelled') return '有一项请求已取消，尚未返回结果'
    if (decision === 'unavailable') return '有一项确认当前不可用，结果尚未返回'
    if (decision === 'conflict') return '有一项确认状态冲突，结果尚未确认'
    return '有一项确认状态未明，结果尚未返回'
  }
  if (decision === 'rejected') return 'A request was not approved; no execution result yet'
  if (decision === 'cancelled') return 'A request was cancelled; no result yet'
  if (decision === 'unavailable') return 'A confirmation is currently unavailable; no result yet'
  if (decision === 'conflict') return 'A confirmation state conflicts; result is unconfirmed'
  return 'A confirmation state is unknown; no result yet'
}

function waitFromNode(
  node: ToolNode,
  kind: ReturnWaitKind,
  baseText: string,
  when: ReturnWhen,
  goal: 'old' | 'new',
  lang: ReturnLang,
  needsUser: boolean,
): ReturnWait {
  const ref = refOf(node)
  return {
    kind,
    needsUser,
    text: baseText,
    when,
    goal,
    toolCallId: node.tool.toolCallId,
    unitId: node.unit.unitId,
    ref,
    ...(kind === 'closed-approval' ? { decision: approvalDecisionOf(node.tool) } : {}),
  }
}

function openWaitKind(node: ToolNode, journey: SessionJourney, turnActive: boolean): ReturnWaitKind | undefined {
  const tool = node.tool
  if (approvalDecisionOf(tool) && !isSettled(tool)) return 'closed-approval'
  if (tool.approval?.pending === true) {
    // An approval still marked pending on a settled call is a source conflict;
    // do not ask the user to approve an already-finished action here.
    return isSettled(tool) ? undefined : 'approval'
  }
  if (tool.intentCategory === 'ask_user') {
    const pendingQ = journey.pendingConfirmation?.kind === 'question'
    if (!isSettled(tool) && (turnActive || pendingQ)) return 'question'
    return undefined
  }
  if (tool.intentCategory === 'subagent') {
    if (isSettled(tool)) return undefined
    return turnActive ? 'subagent' : undefined
  }
  if (isBgPending(tool)) return turnActive ? 'background' : undefined
  if (isSettled(tool)) return undefined
  if (!turnActive) return undefined
  if (tool.intentCategory === 'test') return 'test'
  if (tool.intentCategory === 'build') return 'build'
  if (tool.intentCategory === 'command') return 'command'
  if (tool.intentCategory === 'edit') return 'edit'
  if (tool.intentCategory === 'read') return 'read'
  if (tool.intentCategory === 'search') return 'search'
  if (tool.intentCategory === 'web') return 'web'
  return 'other'
}

function waitBaseText(node: ToolNode, kind: ReturnWaitKind, lang: ReturnLang): string {
  const tool = node.tool
  const zh = lang === 'zh'
  if (kind === 'approval') {
    const action = categoryPhrase(tool, lang)
    return zh ? `需要你批准：${action}` : `Needs your approval: ${action}`
  }
  if (kind === 'question') {
    const q = questionText(tool)
    if (zh) return q ? `需要你回答：${q}` : '需要你回答一个问题'
    return q ? `Needs your answer: ${q}` : 'Needs an answer from you'
  }
  if (kind === 'closed-approval') {
    const d = approvalDecisionOf(tool) ?? 'unknown'
    const prefix = categoryPhrase(tool, lang)
    const zhTxt = closedApprovalText(d, 'zh')
    const enTxt = closedApprovalText(d, 'en')
    return zh ? (tool.intentCategory === 'other' ? zhTxt : `${prefix}：${zhTxt}`) : (tool.intentCategory === 'other' ? enTxt : `${prefix}: ${enTxt}`)
  }
  if (kind === 'subagent') {
    const name = subagentName(tool)
    if (zh) return name ? `正在等「${name}」回复` : '正在等待子任务返回'
    return name ? `Waiting for “${name}” to reply` : 'Waiting for the subtask to return'
  }
  if (kind === 'background') {
    const name = backgroundName(tool)
    if (zh) return name ? `后台仍在执行「${name}」` : '后台任务仍在执行'
    return name ? `“${name}” is still running in the background` : 'A background task is still running'
  }
  if (kind === 'test') return zh ? '正在运行测试，尚无结果' : 'Tests are running; no result yet'
  if (kind === 'build') return zh ? '正在运行构建，尚无结果' : 'The build is running; no result yet'
  if (kind === 'command') return zh ? '正在执行命令，尚无结果' : 'A command is running; no result yet'
  if (kind === 'edit') return zh ? `正在${categoryPhrase(tool, lang)}` : `${categoryPhrase(tool, lang)} is in progress`
  if (kind === 'read') return zh ? `正在${categoryPhrase(tool, lang)}` : `${categoryPhrase(tool, lang)} is in progress`
  if (kind === 'search') return zh ? '正在检索' : 'Searching'
  if (kind === 'web') return zh ? '正在获取网页结果' : 'Fetching a web result'
  return zh ? '正在等待工具返回' : 'Waiting for a tool to return'
}

function buildCurrent(journey: SessionJourney, nodes: readonly ToolNode[], fromSeq: number, toSeq: number, goal: ReturnGoal, lang: ReturnLang, children?: ReturnBriefOptions['children']): ReturnWait[] {
  const turnActive = currentTurnActive(journey)
  const waits: ReturnWait[] = []
  const seen = new Set<string>()
  for (const node of nodes) {
    const kind = openWaitKind(node, journey, turnActive)
    if (!kind) continue
    const key = `${kind}:${node.tool.toolCallId}`
    if (seen.has(key)) continue
    seen.add(key)
    const tool = node.tool
    const settled = isSettled(tool)
    // A pending approval on a settled tool is a contradiction, not a request.
    if (kind === 'approval' && settled) continue
    const when: ReturnWhen = settled ? (tool.seq > fromSeq ? 'away' : 'before') : (tool.seq <= fromSeq ? 'before' : tool.seq <= toSeq ? 'away' : 'now')
    const wt = waitFromNode(node, kind, waitBaseText(node, kind, lang), when, 'new', lang, kind === 'approval' || kind === 'question')
    waits.push(wt)
  }
  // pendingConfirmation is only a fallback when no structured tool at all can
  // decide. A conflicting tool state wins; this prevents stale host flags
  // from inventing a user action, and avoids asking approval for a finished call.
  const pc = journey.pendingConfirmation
  if (pc && typeof pc.kind === 'string') {
    const approvalNodes = nodes.filter((n) => n.tool.approval !== undefined)
    const approvalPending = waits.some((w) => w.kind === 'approval')
    if (pc.kind === 'approval' && !approvalPending && approvalNodes.length === 0) {
      waits.push({ kind: 'approval', needsUser: true, text: lang === 'zh' ? '需要你批准一项操作' : 'Needs your approval for an operation', when: 'before', goal: 'new' })
    }
    const askNodes = nodes.filter((n) => n.tool.intentCategory === 'ask_user')
    const questionWaiting = waits.some((w) => w.kind === 'question')
    if (pc.kind === 'question' && !questionWaiting && askNodes.length === 0) {
      waits.push({ kind: 'question', needsUser: true, text: lang === 'zh' ? '需要你回答一个问题' : 'Needs an answer from you', when: 'before', goal: 'new' })
    }
  }
  // Real parent/child panels may report a running/attention child even when
  // the subagent tool itself is not open. Merge those public rows as distinct
  // structured subagent states, deduped by name against an existing open tool
  // wait. A child's "等待确认" or "发生报错" is NOT re-labelled as the user's
  // own approval/question; it remains an attention state of that subtask.
  const existingSubNames = new Set<string>()
  for (const w of waits) {
    if (w.kind !== 'subagent' || !w.toolCallId) continue
    const node = nodes.find((n) => n.tool.toolCallId === w.toolCallId)
    const n = node ? subagentName(node.tool) : ''
    if (n) existingSubNames.add(n)
  }
  const childRows = children?.available!==false && children?.enabled!==false && Array.isArray(children?.rows) ? arr<ReturnChildRow>(children!.rows) : []
  const seenChildKeys = new Set<string>()
  for (const row of childRows) {
    if (!row || row.readable !== true) continue
    const name = cleanText(row.name ?? '', 26)
    if (!name) continue
    const st = typeof row.status === 'string' ? row.status : ''
    const zh = lang === 'zh'
    let childState: ReturnWait['childState']
    let text: string
    let attention = false
    if (st === '运行中') {
      // A running row with the same name as an already-open subagent tool is
      // the same status duplicated, never two distinct red flags.
      if (existingSubNames.has(name)) continue
      childState = 'running'
      text = zh ? `正在等「${name}」回复` : `Waiting for “${name}” to reply`
    } else if (st === '等待确认') {
      // A waiting call and a child's confirmation are different facts. Equal display
      // names cannot establish identity or justify removing this independent warning.
      childState = 'confirm'
      attention = true
      text = zh ? `子任务「${name}」正在等待确认，尚未返回` : `Subtask “${name}” is waiting for confirmation and has not returned`
    } else if (st === '发生报错') {
      childState = 'error'
      attention = true
      text = zh ? `子任务「${name}」发生报错` : `Subtask “${name}” reported an error`
    } else if (st === '状态待核查') {
      childState = 'unknown'
      attention = true
      text = zh ? `子任务「${name}」状态待核查` : `Subtask “${name}” status needs checking`
    } else continue
    // Distinct child rows are identified by childId (or by being separate rows
    // when the legacy panel omits ids); never merge two children by name.
    // A same-name child error/confirm/unknown beside an open subagent tool is
    // surfaced as its own attention state instead of being swallowed.
    const childId = typeof row.childId === 'string' && row.childId.trim() ? row.childId.trim() : undefined
    const rowKey = childId ? `${childId}|${st}` : ''
    if (rowKey) {
      if (seenChildKeys.has(rowKey)) continue
      seenChildKeys.add(rowKey)
    }
    waits.push({
      kind: 'subagent', needsUser: false, text, when: 'ongoing', goal: 'new',
      source: 'child', ...(childId ? { childId } : {}), attention, childState,
    })
  }
  // Tag waits that belong to the old goal: only when an authoritative goal
  // change is established and the waiting call was initiated under the old goal.
  if (goal.changed && goal.changeSeq !== undefined) {
    for (const w of waits) {
      if (w.toolCallId) {
        const node = nodes.find((n) => n.tool.toolCallId === w.toolCallId)
        if (node && node.tool.seq <= goal.changeSeq) w.goal = 'old'
      }
    }
  }
  // Order: user-action states first (new goal before old), then active waits
  // (subagent > background > tests/build/command > edit/read/search/web/other),
  // then closed/unresolved approval states.
  const rank = (w: ReturnWait): number => {
    if (w.needsUser) return 0
    const map: Record<string, number> = { subagent: 1, background: 2, test: 3, build: 4, command: 5, edit: 6, read: 7, search: 8, web: 9, other: 10, 'closed-approval': 11 }
    return map[w.kind] ?? 12
  }
  return waits.sort((a, b) => {
    const ra = rank(a), rb = rank(b)
    if (ra !== rb) return ra - rb
    if (a.goal !== b.goal) return a.goal === 'new' ? -1 : 1
    return 0
  })
}

function displayWait(w: ReturnWait, goal: ReturnGoal, lang: ReturnLang): string {
  if (goal.changed && w.goal === 'old') {
    if (lang === 'zh') {
      if (w.kind === 'approval') return w.text.replace(/^需要你批准：/u, '旧目标下仍有一项请求等待你批准：')
      if (w.kind === 'question') return w.text.replace(/^需要你回答：?/u, '旧目标下仍有一项提问等待你回答：').replace(/：$/u, '')
      if (w.kind === 'closed-approval') return `旧目标下${w.text}`
      if (w.kind === 'subagent') return w.text.replace(/^正在等/u, '旧目标下的子任务').replace(/回复$/u, '尚未返回')
      if (w.kind === 'background') return w.text.replace(/^后台仍在执行/u, '旧目标下的后台任务仍在执行')
      return `旧目标下${w.text}`
    }
    if (w.kind === 'approval') return w.text.replace(/^Needs your approval: /u, 'The old goal still needs your approval: ')
    if (w.kind === 'question') return w.text.replace(/^Needs your answer: /u, 'The old goal still needs your answer: ').replace(/^Needs an answer from you$/u, 'The old goal still needs an answer from you')
    if (w.kind === 'closed-approval') return `Under the old goal, ${w.text.charAt(0).toLowerCase()}${w.text.slice(1)}`
    if (w.kind === 'subagent') return `${w.text.replace(/^Waiting for /u, 'Under the old goal, still waiting for ')}`
    if (w.kind === 'background') return `${w.text.replace(/still running in the background/u, 'is still running in the background under the old goal')}`
    return `Under the old goal, ${w.text.charAt(0).toLowerCase()}${w.text.slice(1)}`
  }
  return w.text
}

/* ------------------------------------------------------------------ */
/* Settled away outcomes                                               */
/* ------------------------------------------------------------------ */

interface Outcome {
  item: ReturnItem
  tool: ToolActivity
  node: ToolNode
  order: number
  editConfirmed?: string[]
  editFailed?: string[]
  editUnconfirmed?: number
  verify?: { noun: string; state: 'done' | 'failed' | 'partial' | 'unknown' | 'cancelled' | 'recovered'; passed?: number; failed?: number; failureKind?: 'error' | 'failed-cases'; isError?: boolean }
  subagentReturned?: { name: string; ok: boolean }
  locate?: { kind: 'read' | 'search' | 'web' | 'other'; state: 'done' | 'failed' | 'unknown'; names?: string[]; locations?: number; noMatch?: boolean }
  recovered?: boolean
}

function pathListNames(tool: ToolActivity, keys: readonly string[]): string[] {
  const out: string[] = []
  for (const raw of uniqStrings(keys)) {
    const n = cleanPathName(raw, 26)
    if (n && !out.includes(n)) out.push(n)
  }
  return out
}

function editItem(node: ToolNode, lang: ReturnLang, when: ReturnWhen, goalOld: boolean): Outcome {
  const tool = node.tool
  const zh = lang === 'zh'
  const requested = uniqStrings([...arr<unknown>(tool.editedPaths), ...(typeof tool.targetPath === 'string' ? [tool.targetPath] : [])])
  const confirmed = uniqStrings(arr<unknown>(tool.confirmedEditedPaths))
  const failed = uniqStrings(arr<unknown>(tool.failedEditedPaths))
  const reqNames = pathListNames(tool, requested)
  const confNames = pathListNames(tool, confirmed)
  const failNames = pathListNames(tool, failed)
  const outcome = tool.editOutcome
  let state: ReturnItem['state'] = 'unknown'
  let text: string
  let editConfirmed: string[] | undefined
  let editFailed: string[] | undefined
  let editUnconfirmed: number | undefined
  if (tool.approval?.pending === true && isSettled(tool)) {
    // A settled result while the approval ledger still says "pending" is a
    // source contradiction: never confirm the write from either side alone.
    state = 'unknown'
    text = zh ? '确认仍在等待，但已收到修改结果，来源冲突，未确认' : 'Approval still says pending while an edit result arrived; conflicting sources, unconfirmed'
  } else if (outcome === 'success') {
    state = 'done'
    const names = confNames.length ? confNames : reqNames
    editConfirmed = names
    text = zh ? (names.length ? `已修改 ${names.join('、')}` : '已确认修改文件') : (names.length ? `Edited ${names.join(', ')}` : 'Confirmed the edit')
  } else if (outcome === 'partial') {
    state = 'partial'
    editConfirmed = confNames.length ? confNames : undefined
    editFailed = failNames.length ? failNames : undefined
    const unconfirmed = requested.filter((p) => !confirmed.includes(p) && !failed.includes(p)).length
    editUnconfirmed = unconfirmed || undefined
    if (zh) {
      const bits: string[] = []
      if (confNames.length) bits.push(`已修改 ${confNames.join('、')}`)
      if (failNames.length) bits.push(`${failNames.join('、')} 修改失败`)
      if (unconfirmed) bits.push(`${unconfirmed} 个目标未确认`)
      text = bits.join('，') || '部分修改已确认，其余目标未确认'
    } else {
      const bits: string[] = []
      if (confNames.length) bits.push(`edited ${confNames.join(', ')}`)
      if (failNames.length) bits.push(`${failNames.join(', ')} failed to update`)
      if (unconfirmed) bits.push(`${unconfirmed} target${unconfirmed === 1 ? '' : 's'} unconfirmed`)
      text = bits.join(', ') || 'Some edits were confirmed; others are unconfirmed'
      if (text) text = text.charAt(0).toUpperCase() + text.slice(1)
    }
  } else if (outcome === 'failed' || tool.isError === true) {
    state = 'failed'
    editFailed = failNames.length ? failNames : reqNames
    const names = editFailed
    text = zh
      ? (names.length ? `修改 ${names.join('、')} 失败` : '修改失败')
      : (names.length ? `Failed to edit ${names.join(', ')}` : 'The edit failed')
  } else {
    state = 'unknown'
    editFailed = reqNames
    text = zh
      ? (reqNames.length ? `修改 ${reqNames.join('、')} 的结果未确认` : '修改结果未确认')
      : (reqNames.length ? `The result of editing ${reqNames.join(', ')} is unconfirmed` : 'The edit result is unconfirmed')
  }
  return {
    item: { key: `edit:${tool.toolCallId}`, phase: 'modify', state, text, when, ...(goalOld ? { goal: 'old' as const } : {}), ref: refOf(node), toolCallId: tool.toolCallId, seq: tool.seq },
    tool, node, order: tool.seq,
    ...(editConfirmed ? { editConfirmed } : {}),
    ...(editFailed ? { editFailed } : {}),
    ...(editUnconfirmed ? { editUnconfirmed } : {}),
  }
}

function verifyItem(node: ToolNode, lang: ReturnLang, when: ReturnWhen, goalOld: boolean): Outcome {
  const tool = node.tool
  const zh = lang === 'zh'
  const rec = tool.commandReceipt
  const noun = nounOf(tool, lang)
  const passed = intOrUndef(rec?.passed), failed = intOrUndef(rec?.failed)
  const exitCode = typeof rec?.exitCode === 'number' ? rec.exitCode : undefined
  const terminal = rec?.terminal
  const stopped = rec?.stopped === true || rec?.cancelled === true
  const cancelled = stopped
  const timedOut = rec?.timedOut === true || terminal === 'timeout'
  const noStart = rec?.noStart === true
  const isErr = tool.isError === true
  const jobFailure = rec?.jobFailure === true
  const sawFailCase = rec?.sawFailedCase === true
  const sawPassCase = rec?.sawPassedCase === true
  const failedCases = failed !== undefined && failed > 0 || sawFailCase
  const exitFail = exitCode !== undefined && exitCode !== 0
  const dec = approvalDecisionOf(tool)
  const decisionConflict = dec !== undefined && (dec === 'rejected' || dec === 'unavailable' || dec === 'cancelled' || dec === 'conflict' || dec === 'unknown')

  let state: NonNullable<Outcome['verify']>['state']
  let failureKind: 'error' | 'failed-cases' | undefined
  let text: string
  const bgNoun = noun

  if (tool.approval?.pending === true) {
    // Approval still pending on a settled tool is contradictory, not a user
    // action request and not a confirmed/failed outcome.
    state = 'unknown'
    text = zh ? `${bgNoun}的确认仍在等待，但已收到结果，来源冲突，未确认` : `${bgNoun} still show a pending confirmation while a result arrived; conflicting sources, unconfirmed`
  } else if (cancelled) {
    state = 'cancelled'
    text = zh ? `${bgNoun}已取消，未取得最终结果` : `${bgNoun} ${bgNoun === 'tests' || bgNoun === 'background tests' ? 'were' : 'was'} cancelled without a final result`
  } else if (decisionConflict) {
    if (dec === 'rejected' && (isErr || exitFail || failedCases || jobFailure)) {
      state = 'failed'; failureKind = failedCases ? 'failed-cases' : 'error'
      text = zh ? `${bgNoun}未获批准，随后返回错误` : `${bgNoun} was not approved and then returned an error`
    } else if (dec === 'cancelled') {
      state = 'cancelled'
      text = zh ? `${bgNoun}因请求取消而未获最终结果` : `${bgNoun} did not finish because the request was cancelled`
    } else if (!isErr && exitCode === 0 && !failedCases && !jobFailure) {
      state = 'unknown'
      text = zh ? `${bgNoun}的确认状态与成功结果冲突，未确认` : `${bgNoun} has a conflicting approval state and success result; unconfirmed`
    } else {
      state = 'unknown'
      text = zh ? `${bgNoun}未获明确确认，结果未确认` : `${bgNoun} lacks a usable confirmation; result is unconfirmed`
    }
  } else if (timedOut) {
    state = 'failed'; failureKind = 'error'
    text = zh ? `${bgNoun}运行超时` : `${bgNoun} timed out`
  } else if (noStart) {
    state = 'failed'; failureKind = 'error'
    text = zh ? `${bgNoun}未能启动` : `${bgNoun} could not start`
  } else if (isErr || exitFail || jobFailure || (failedCases && exitCode === 0)) {
    state = 'failed'
    failureKind = failedCases && !isErr && !exitFail && !jobFailure ? 'failed-cases' : 'error'
    if (failureKind === 'failed-cases') {
      const n = failed ?? undefined
      text = zh ? `${bgNoun}报告 ${n !== undefined ? `${n} 项` : ''}失败` : `${bgNoun} reported ${n !== undefined ? `${n} ` : ''}failure${(n ?? 0) === 1 ? '' : 's'}`
    } else if (isErr && failedCases) {
      const n = failed ?? undefined
      text = zh ? `${bgNoun}运行出错${n !== undefined ? `，报告 ${n} 项失败` : ''}` : `${bgNoun} failed${n !== undefined ? `; ${n} failure${n === 1 ? '' : 's'} reported` : ''}`
    } else {
      text = zh ? `${bgNoun}运行出错` : `${bgNoun} failed`
    }
    if (tool.isBackground === true && terminal !== 'background') {
      // background outcome is already marked by noun "后台测试" etc.
    }
  } else if (terminal === 'exit-code' && exitCode === 0) {
    state = 'done'
    if (passed !== undefined && passed > 0) {
      text = zh ? `${bgNoun}已正常结束，报告 ${passed} 项通过` : `${bgNoun} finished normally, reporting ${passed} passing`
    } else {
      text = zh ? `${bgNoun}已正常结束` : `${bgNoun} finished normally`
    }
  } else {
    // No trustworthy terminal marker: partial/unknown only, never "passed".
    if (passed !== undefined && passed > 0 || failed !== undefined && failed > 0 || sawPassCase || sawFailCase) {
      state = 'partial'
      const parts: string[] = []
      if (zh) {
        if (passed !== undefined && passed > 0) parts.push(`报告 ${passed} 项通过`)
        if (failed !== undefined && failed > 0) parts.push(`报告 ${failed} 项失败`)
        if (!parts.length && sawPassCase) parts.push('报告了部分通过')
        if (!parts.length && sawFailCase) parts.push('报告了失败用例')
        text = `${bgNoun}${parts.join('，')}，完整结果还没出来`
      } else {
        if (passed !== undefined && passed > 0) parts.push(`${passed} passing`)
        if (failed !== undefined && failed > 0) parts.push(`${failed} failing`)
        if (!parts.length && sawPassCase) parts.push('some passing cases')
        if (!parts.length && sawFailCase) parts.push('failing cases')
        text = `${bgNoun} reported ${parts.join(', ')}; the complete result is not available yet`
      }
    } else {
      state = 'unknown'
      text = zh ? `${bgNoun}已返回，整体是否成功未确认` : `${bgNoun} returned, but overall success is unconfirmed`
    }
  }
  return {
    item: { key: `verify:${tool.toolCallId}`, phase: 'verify', state, text, when, ...(goalOld ? { goal: 'old' as const } : {}), ref: refOf(node), toolCallId: tool.toolCallId, seq: tool.seq },
    tool, node, order: tool.seq,
    verify: { noun, state, ...(passed !== undefined ? { passed } : {}), ...(failed !== undefined ? { failed } : {}), ...(failureKind ? { failureKind } : {}), ...(isErr ? { isError: true } : {}) },
  }
}

function settledOutcome(node: ToolNode, lang: ReturnLang, when: ReturnWhen, goalOld: boolean): Outcome {
  const tool = node.tool
  const zh = lang === 'zh'
  const cat = tool.intentCategory
  if (cat === 'edit') return editItem(node, lang, when, goalOld)
  if (cat === 'test' || cat === 'build' || cat === 'command') return verifyItem(node, lang, when, goalOld)
  if (cat === 'read' || cat === 'search' || cat === 'web') {
    const isErr = tool.isError === true
    if (cat === 'read') {
      const name = cleanPathName(tool.targetPath ?? '', 26)
      const state: Outcome['locate'] = { kind: 'read', state: isErr ? 'failed' : 'done', ...(name ? { names: [name] } : {}) }
      const text = zh ? (isErr ? `读取${name ? ` ${name}` : ''}失败` : `已读取${name ? ` ${name}` : '文件'}`) : (isErr ? `Failed to read${name ? ` ${name}` : ''}` : `Read${name ? ` ${name}` : ' a file'}`)
      return { item: { key: `locate:${tool.toolCallId}`, phase: 'locate', state: isErr ? 'failed' : 'done', text, when, ...(goalOld ? { goal: 'old' as const } : {}), ref: refOf(node), toolCallId: tool.toolCallId, seq: tool.seq }, tool, node, order: tool.seq, locate: state }
    }
    if (cat === 'search') {
      const r = tool.searchReceipt
      const n = r?.locations?.length ?? 0
      const noMatch = r?.noMatch === true
      const state: Outcome['locate'] = { kind: 'search', state: isErr ? 'failed' : noMatch || n > 0 ? 'done' : 'unknown', ...(n ? { locations: n } : {}), ...(noMatch ? { noMatch: true } : {}) }
      let text: string
      if (isErr) text = zh ? '检索失败' : 'Search failed'
      else if (noMatch) text = zh ? '检索未找到命中（仅限此次检索）' : 'No matches in this search'
      else if (n > 0) text = zh ? `检索到 ${n} 处命中` : `Found ${n} match${n === 1 ? '' : 'es'}`
      else text = zh ? '检索已返回，命中情况未确认' : 'Search returned; matches are unconfirmed'
      return { item: { key: `locate:${tool.toolCallId}`, phase: 'locate', state: state.state === 'failed' ? 'failed' : state.state === 'done' ? 'done' : 'unknown', text, when, ...(goalOld ? { goal: 'old' as const } : {}), ref: refOf(node), toolCallId: tool.toolCallId, seq: tool.seq }, tool, node, order: tool.seq, locate: state }
    }
    // web
    const state: Outcome['locate'] = { kind: 'web', state: isErr ? 'failed' : 'done' }
    const text = zh ? (isErr ? '获取网页结果失败' : '已获取网页结果') : (isErr ? 'Failed to fetch the web result' : 'Fetched the web result')
    return { item: { key: `locate:${tool.toolCallId}`, phase: 'locate', state: isErr ? 'failed' : 'done', text, when, ...(goalOld ? { goal: 'old' as const } : {}), ref: refOf(node), toolCallId: tool.toolCallId, seq: tool.seq }, tool, node, order: tool.seq, locate: state }
  }
  if (cat === 'subagent') {
    const name = subagentName(tool)
    if(control(tool)&&tool.isError!==true){
      const text=controlText(tool,name||(zh?'子任务':'Subtask'),!zh)
      return {item:{key:'subtask:'+tool.toolCallId,phase:'subtask',state:'unknown',text,when,ref:refOf(node),toolCallId:tool.toolCallId,seq:tool.seq},tool,node,order:tool.seq}
    }
    const ok = tool.isError !== true
    const text = zh
      ? (ok ? (name ? `子任务「${name}」已返回，其结论未独立核验` : '子任务已返回，其结论未独立核验') : (name ? `子任务「${name}」返回错误` : '子任务返回错误'))
      : (ok ? (name ? `Subtask “${name}” returned; its conclusion is not independently verified` : 'The subtask returned; its conclusion is not independently verified') : (name ? `Subtask “${name}” returned an error` : 'The subtask returned an error'))
    return {
      item: { key: `subtask:${tool.toolCallId}`, phase: 'subtask', state: ok ? 'reported' : 'failed', text, when, ...(goalOld ? { goal: 'old' as const } : {}), ref: refOf(node), toolCallId: tool.toolCallId, seq: tool.seq },
      tool, node, order: tool.seq, subagentReturned: { name: name || (zh ? '子任务' : 'subtask'), ok },
    }
  }
  if (cat === 'ask_user') {
    const ok = tool.isError !== true
    const text = zh
      ? (ok ? '一次提问已收到回答' : '一次提问已结束，尚未取得回答')
      : (ok ? 'An answer to the question was received' : 'The question ended without a usable answer')
    return {
      item: { key: `ask:${tool.toolCallId}`, phase: 'ask', state: ok ? 'info' : 'unknown', text, when, ...(goalOld ? { goal: 'old' as const } : {}), ref: refOf(node), toolCallId: tool.toolCallId, seq: tool.seq },
      tool, node, order: tool.seq,
    }
  }
  const isErr = tool.isError === true
  const text = zh ? (isErr ? '操作返回错误' : '已完成一项操作') : (isErr ? 'The operation returned an error' : 'Completed an operation')
  return {
    item: { key: `other:${tool.toolCallId}`, phase: 'other', state: isErr ? 'failed' : 'done', text, when, ...(goalOld ? { goal: 'old' as const } : {}), ref: refOf(node), toolCallId: tool.toolCallId, seq: tool.seq },
    tool, node, order: tool.seq,
  }
}

/* ------------------------------------------------------------------ */
/* Composition of the compact body                                     */
/* ------------------------------------------------------------------ */

function actionNounZhForOutcome(o: Outcome, lang: ReturnLang): string {
  return o.verify?.noun ?? nounOf(o.tool, lang)
}

function focusNoun(tool: ToolActivity, lang: ReturnLang): string {
  return nounOf(tool, lang)
}

// Only group public display labels. Preserve the original tool receipts in the expanded stages.
function editOverview(names:string[],lang:ReturnLang){
 const zh=lang==='zh'
 if(names.length<=3&&names.join('').length<54)return names.join(zh?'、':', ')
 const types=new Map<string,number>()
 for(const n of names){
  const ext=/\.([a-zA-Z0-9]{1,7})$/u.exec(n)?.[1]?.toLowerCase()??''
  const k=({svg:'SVG',png:'PNG',jpg:'JPEG',jpeg:'JPEG',webp:'WebP',md:'Markdown',pdf:'PDF',csv:'CSV',json:'JSON',html:'HTML',css:'CSS',ts:'TypeScript',tsx:'TypeScript',py:'Python',js:'JavaScript',mjs:'JavaScript',cjs:'JavaScript'} as Record<string,string>)[ext]??''
  types.set(k,(types.get(k)??0)+1)
 }
 if(types.size>3||types.has(''))return zh?names.length+' 个文件':names.length+' files'
 return Array.from(types,([k,n])=>zh?n+' 个 '+k+' 文件':n+' '+k+' file'+(n===1?'':'s')).join(zh?'、':', ')
}

function editClause(outcomes: Outcome[], lang: ReturnLang): { progress?: string; outcome?: string; separate?: boolean } {
  const zh = lang === 'zh'
  const confirmed: string[] = []
  const failed: string[] = []
  const unknown: string[] = []
  let unconfirmed = 0
  let hasEdit = false
  for (const o of outcomes) {
    if (o.item.phase !== 'modify') continue
    hasEdit = true
    const st: string = o.item.state
    if (st === 'done') {
      for (const n of o.editConfirmed ?? []) if (!confirmed.includes(n)) confirmed.push(n)
    } else if (st === 'partial') {
      for (const n of o.editConfirmed ?? []) if (!confirmed.includes(n)) confirmed.push(n)
      for (const n of o.editFailed ?? []) if (!failed.includes(n)) failed.push(n)
      if (o.editUnconfirmed) unconfirmed += o.editUnconfirmed
    } else if (st === 'failed') {
      for (const n of o.editFailed ?? []) if (!failed.includes(n)) failed.push(n)
    } else if (st === 'unknown') {
      for (const n of o.editFailed ?? []) if (!unknown.includes(n)) unknown.push(n)
    }
  }
  if (!hasEdit) return {}
  // Distinguish attempts, not “the last one won”. Basenames alone cannot prove a retry.
  if (confirmed.length+failed.length+unknown.length>=4||failed.some(n=>confirmed.includes(n))) {
    const clauses:string[]=[]
    if(confirmed.length)clauses.push((zh?'已修改 ':'Edited ')+editOverview(confirmed,lang))
    if(failed.length){
      const same=new Set<string>()
      const paths=(v:Outcome,ok:boolean)=>ok?v.tool?.confirmedEditedPaths:v.tool?.failedEditedPaths
      const records=new Map<string,Set<string>>()
      for(const o of outcomes)for(const ok of [true,false])for(const path of paths(o,ok)??[]){
        const name=cleanPathName(path)
        if(!name)continue
        if(!records.has(name))records.set(name,new Set())
        records.get(name)!.add(path)
      }
      for(const name of failed){
        if(!confirmed.includes(name)||records.get(name)?.size!==1)continue
        const path=Array.from(records.get(name)!)[0]
        const complete=outcomes.filter(o=>paths(o,true)?.includes(path)),errors=outcomes.filter(o=>paths(o,false)?.includes(path))
        if(complete.length!==1||errors.length!==1||complete[0].node.turn!==errors[0].node.turn)continue
        const before=complete[0].tool!,after=errors[0].tool!
        if(before.resultSeq!=null&&before.resultSeq<after.seq){
          same.add(name)
          clauses.push(zh?name+' 的后一次修改失败，之前的改动已记录':name+' was edited, but a later edit failed')
        }else if(after.resultSeq!=null&&after.resultSeq<before.seq){
          same.add(name)
          clauses.push(zh?name+' 有一次修改失败，之后又有改动':name+' had a failed edit followed by a confirmed change')
        }
      }
      const separate=failed.filter(n=>!confirmed.includes(n))
      const overlap=failed.length-separate.length-same.size
      if(overlap)clauses.push(zh?overlap+' 个文件名同时出现在改动和失败记录中':overlap+' matching names also have failed edits')
      if(separate.length)clauses.push(zh?editOverview(separate,lang)+' 修改失败':'Failed to edit '+editOverview(separate,lang))
    }
    if(unconfirmed||unknown.length)clauses.push(zh?'还有 '+(unconfirmed+unknown.length)+' 个目标的修改结果待确认':(unconfirmed+unknown.length)+' edit targets still unconfirmed')
    const text=clauses.join(zh?'。':'. ')
    return failed.length||unconfirmed||unknown.length?{outcome:text}:{progress:text,separate:true}
  }
  if (confirmed.length && !failed.length && !unconfirmed && !unknown.length) {
    return { progress: zh ? `已修改 ${confirmed.join('、')}` : `Edited ${confirmed.join(', ')}`, separate: true }
  }
  const parts: string[] = []
  if (confirmed.length) parts.push(zh ? `已修改 ${confirmed.join('、')}` : `edited ${confirmed.join(', ')}`)
  if (failed.length) parts.push(zh ? `${failed.join('、')} 修改失败` : failed.length === 1 ? `failed to edit ${failed[0]}` : `failed to edit ${failed.join(', ')}`)
  if (unconfirmed) parts.push(zh ? `另有 ${unconfirmed} 个目标未确认` : `${unconfirmed} target${unconfirmed === 1 ? '' : 's'} unconfirmed`)
  if (unknown.length) parts.push(zh ? `修改 ${unknown.join('、')} 的结果未确认` : `the edit to ${unknown.join(', ')} is unconfirmed`)
  if (!parts.length) return { outcome: zh ? '修改结果未确认' : 'The edit result is unconfirmed' }
  if (zh) return { outcome: `${parts.join('，')}` }
  let s = parts.join(', ')
  s = s.charAt(0).toUpperCase() + s.slice(1)
  return { outcome: s }
}

function verifyClauseForGroup(items: Outcome[], lang: ReturnLang, noun: string): string {
  const zh = lang === 'zh'
  const all = items.filter((o) => o.verify)
  if (!all.length) return ''
  const failed = all.filter((o) => o.verify!.state === 'failed')
  const recovered = all.filter((o) => o.verify!.state === 'recovered')
  const cancelled = all.filter((o) => o.verify!.state === 'cancelled')
  const done = all.filter((o) => o.verify!.state === 'done')
  const partial = all.filter((o) => o.verify!.state === 'partial')
  const unknown = all.filter((o) => o.verify!.state === 'unknown')
  const clauses: string[] = []

  if (recovered.length && !failed.length) {
    clauses.push(zh ? `${noun}此前出错，显式重试已有成功回执` : `${noun} failed earlier; an explicitly linked retry has a success receipt`)
  }
  if (failed.length) {
    const count = failed.length
    const allFailedCases = failed.every((o) => o.verify!.failureKind === 'failed-cases')
    if (allFailedCases && count === 1) {
      clauses.push(failed[0].item.text.replace(/^测试报告/u, '测试曾报告').replace(/^后台测试报告/u, '后台测试曾报告').replace(/^构建报告/u, '构建曾报告').replace(/^命令报告/u, '命令曾报告'))
    } else if (count === 1) {
      clauses.push(zh ? `${noun}运行出错` : `${noun} failed`)
    } else {
      clauses.push(zh ? `${noun}曾 ${count} 次出错` : `${noun} failed ${count} times`)
    }
    // A distinct later execution can be named "another run" only when there
    // really is another distinct settled attempt after a failure.
    const lastFailIdx = all.reduce((last, o, i) => (failed.includes(o) ? i : last), -1)
    const later = all.slice(lastFailIdx + 1)
    const laterOutcome = later[later.length - 1]
    if (laterOutcome) {
      const v = laterOutcome.verify!
      if (v.state === 'done') {
        const counts = v.passed !== undefined && v.passed > 0 ? (zh ? `，报告 ${v.passed} 项通过` : `, reporting ${v.passed} passing`) : ''
        clauses.push(zh ? `另一次执行已正常结束${counts}` : `another run finished normally${counts}`)
      } else if (v.state === 'partial') {
        clauses.push(zh ? `另一次执行${partialPhrase(laterOutcome, true, true)}` : `another run ${partialPhrase(laterOutcome, false, true)}`)
      } else if (v.state === 'unknown') {
        clauses.push(zh ? '另一次执行已返回，整体是否成功未确认' : 'another run returned; overall success is unconfirmed')
      } else if (v.state === 'cancelled') {
        clauses.push(zh ? '另一次执行已取消' : 'another run was cancelled')
      }
    }
  } else if (!recovered.length) {
    // No failure: report the latest settled state of this command kind.
    const last = all[all.length - 1]
    const v = last.verify!
    if (v.state === 'done') {
      const passed = v.passed !== undefined && v.passed > 0 ? (zh ? `，报告 ${v.passed} 项通过` : `, reporting ${v.passed} passing`) : ''
      clauses.push(zh ? `${noun}已正常结束${passed}` : `${noun} finished normally${passed}`)
    } else if (v.state === 'partial') {
      clauses.push(zh ? `${noun}${partialPhrase(last, true, false)}` : `${noun} ${partialPhrase(last, false, false)}`)
    } else if (v.state === 'cancelled') {
      clauses.push(zh ? `${noun}已取消` : `${noun} was cancelled`)
    } else {
      clauses.push(zh ? `${noun}已返回，整体是否成功未确认` : `${noun} returned; overall success is unconfirmed`)
    }
  }
  // Mention earlier non-failure outcomes that remain materially different from
  // the chosen failure/recovery sentence only in detail stages, not here.
  return clauses.filter(Boolean).join(zh ? '，' : ', ')
}

function partialPhrase(o: Outcome, zh: boolean, withNoun: boolean): string {
  const v = o.verify!
  const parts: string[] = []
  if (zh) {
    if (v.failed !== undefined && v.failed > 0 && v.passed !== undefined && v.passed > 0) {
      parts.push(`报告 ${v.passed} 项通过、${v.failed} 项失败`)
    } else if (v.passed !== undefined && v.passed > 0) {
      parts.push(`报告 ${v.passed} 项通过`)
    } else if (v.failed !== undefined && v.failed > 0) {
      parts.push(`报告 ${v.failed} 项失败`)
    } else {
      return '只收到了部分结果，整次运行的结果还不能确定'
    }
    return `${parts.join('，')}，完整结果还没出来`
  }
  if (v.failed !== undefined && v.failed > 0 && v.passed !== undefined && v.passed > 0) {
    parts.push(`reported ${v.passed} passing and ${v.failed} failing`)
  } else if (v.passed !== undefined && v.passed > 0) {
    parts.push(`reported ${v.passed} passing`)
  } else if (v.failed !== undefined && v.failed > 0) {
    parts.push(`reported ${v.failed} failing`)
  } else {
    return 'returned only a partial result; the run’s overall outcome is still unknown'
  }
  return `${parts.join(', ')}; the complete result is not available yet`
}

function locateClause(items: Outcome[], lang: ReturnLang): string | undefined {
  const zh = lang === 'zh'
  const reads: string[] = []
  let searches = 0, searchNoMatch = false, searchUnknown = 0, web = 0, webFailed = 0, readFailed = 0, searchFailed = 0
  for (const o of items) {
    const l = o.locate
    if (!l) continue
    if (l.kind === 'read') {
      if (l.state === 'done') {
        // Duplicate/same-name reads are deduplicated silently; only a real
        // non-done read counts as a failure (a dangling else previously turned
        // a repeated done read into "读取失败 1 次").
        for (const n of l.names ?? []) if (!reads.includes(n)) reads.push(n)
      } else readFailed += 1
    } else if (l.kind === 'search') {
      if (l.state === 'done') {
        if (l.noMatch) searchNoMatch = true
        else searches += l.locations ?? 0
      } else if (l.state === 'failed') searchFailed += 1
      else searchUnknown += 1
    } else {
      if (l.state === 'done') web += 1
      else webFailed += 1
    }
  }
  const bits: string[] = []
  if (zh) {
    if (reads.length) bits.push('已读取 '+editOverview(reads,lang))
    if (readFailed) bits.push(`读取失败 ${readFailed} 次`)
    if (searchNoMatch) bits.push('检索未找到命中（仅限此次检索）')
    if (searches) bits.push(`检索到 ${searches} 处命中`)
    if (searchFailed) bits.push('检索失败')
    if (searchUnknown) bits.push('检索结果未确认')
    if (web) bits.push('已获取网页结果')
    if (webFailed) bits.push('网页获取失败')
    return bits.length ? bits.join('，') : undefined
  }
  if (reads.length) bits.push(`read ${reads.join(', ')}`)
  if (readFailed) bits.push(`${readFailed} read${readFailed === 1 ? '' : 's'} failed`)
  if (searchNoMatch) bits.push('no matches in this search')
  if (searches) bits.push(`found ${searches} match${searches === 1 ? '' : 'es'}`)
  if (searchFailed) bits.push('search failed')
  if (searchUnknown) bits.push('search matches are unconfirmed')
  if (web) bits.push('fetched a web result')
  if (webFailed) bits.push('a web fetch failed')
  return bits.length ? bits.join(', ') : undefined
}

type GroupClauses = { separateProgress?: string; flat: string[] }

function groupClauses(outcomes: Outcome[], lang: ReturnLang,goal:ReturnGoal): GroupClauses {
  const zh = lang === 'zh'
  const flat: string[] = []
  const edit = editClause(outcomes, lang)
  const separate = edit.progress
  if (edit.outcome) flat.push(edit.outcome)

  // Verify outcomes grouped by noun in first-seen order.
  const verifyOutcomes = outcomes.filter((o) => o.verify)
  const nounOrder: string[] = []
  const byNoun = new Map<string, Outcome[]>()
  for (const o of verifyOutcomes) {
    const noun = o.verify!.noun
    if (!byNoun.has(noun)) { byNoun.set(noun, []); nounOrder.push(noun) }
    byNoun.get(noun)!.push(o)
  }
  for (const noun of nounOrder) {
    // A generic shell return adds nothing to a list of concrete changes. Keep it
    // in the trace. Never omit failures, tests, builds or uncertain edits.
    const bucket=byNoun.get(noun)!
    if(!goal.changed&&outcomes.some(o=>o.item.phase==='modify'&&o.editConfirmed?.length)&&
       bucket.every(o=>o.tool.intentCategory==='command'&&o.verify?.state==='unknown'&&!o.tool.isError&&
        !o.tool.commandReceipt?.terminalMarker&&!o.tool.commandReceipt?.cancelled&&!o.tool.commandReceipt?.stopped&&
        !o.tool.commandReceipt?.timedOut&&!o.tool.commandReceipt?.signal&&!o.tool.commandReceipt?.jobFailure))continue
    const c = verifyClauseForGroup(byNoun.get(noun)!, lang, noun)
    if (c) flat.push(c)
  }

  // Subtask returns / errors.
  const subagent = outcomes.filter((o) => o.subagentReturned)
  const subOk = subagent.filter((o) => o.subagentReturned!.ok)
  const subFail = subagent.filter((o) => !o.subagentReturned!.ok)
  if (subFail.length) {
    const names = uniqStrings(subFail.map((o) => o.subagentReturned!.name))
    flat.push(zh ? `子任务${names.length ? `「${names.join('」「')}」` : ''}返回错误` : `subtask${names.length ? ` “${names.join('”, “')}”` : ''} returned an error`)
  }
  if (subOk.length) {
    const names = uniqStrings(subOk.map((o) => o.subagentReturned!.name))
    if (zh) flat.push(names.length ? `子任务「${names.join('」「')}」已返回，其结论未独立核验` : '子任务已返回，其结论未独立核验')
    else flat.push(names.length ? `subtask “${names.join('”, “')}” returned; its conclusion is not independently verified` : 'a subtask returned; its conclusion is not independently verified')
  }

  // Locate successes are key only when nothing stronger happened. Locate
  // failures are always worth naming.
  const locateFailures = outcomes.some((o) => o.locate && o.locate.state === 'failed')
  const otherFlat = flat.length > 0
  if (outcomes.some((o) => o.locate)) {
    if ((!otherFlat&&!separate) || locateFailures) {
      const onlyLocate = outcomes.filter((o) => o.locate)
      const c = locateClause(locateFailures ? onlyLocate : onlyLocate, lang)
      if (c) flat.push(c)
    }
  }

  // Ask-answered / generic info only when neither edits nor verified results
  // nor subtask returns carry the summary.
  if (!flat.length && !separate) {
    const asks = outcomes.filter((o) => o.item.phase === 'ask')
    if (asks.length) flat.push(zh ? '一次提问已收到回答' : 'An answer to a question was received')
    const other = outcomes.filter((o) => o.item.phase === 'other')
    if (other.length) {
      if (other.some((o) => o.item.state === 'failed')) flat.push(zh ? '有一项操作返回错误' : 'An operation returned an error')
      else flat.push(zh ? '已完成一项操作' : 'Completed an operation')
    }
  }
  // If only edit progress exists and no verify etc, separate is enough.
  return { ...(separate ? { separateProgress: separate } : {}), flat }
}

function composeBodyForGroup(outcomes: Outcome[], goal: ReturnGoal, group: 'all' | 'old' | 'new', lang: ReturnLang): { progress?: string; sentences: string[] } {
  const zh = lang === 'zh'
  const g = groupClauses(outcomes, lang,goal)
  const prefix = goal.changed && group === 'old' ? (zh ? '旧目标下' : 'Under the old goal, ') : goal.changed && group === 'new' ? (zh ? '新目标下' : 'Under the new goal, ') : ''
  const sentences: string[] = []
  let progress: string | undefined
  if (g.separateProgress) {
    if (goal.changed) {
      // One sentence per goal keeps old and new attributable.
      const all = [g.separateProgress, ...g.flat]
      sentences.push(`${prefix}${all.join(zh ? '，' : ', ')}${zh ? '。' : '.'}`)
      return { sentences }
    }
    progress = g.separateProgress
    sentences.push(`${g.separateProgress}${zh ? '。' : '.'}`)
    if (g.flat.length) sentences.push(`${g.flat.join(zh ? '，' : ', ')}${zh ? '。' : '.'}`)
    return { progress, sentences }
  }
  if (!g.flat.length) return { sentences: [] }
  if (goal.changed) {
    sentences.push(`${prefix}${g.flat.join(zh ? '，' : ', ')}${zh ? '。' : '.'}`)
    return { sentences }
  }
  if (g.flat.length === 1) {
    sentences.push(`${g.flat[0]}${zh ? '。' : '.'}`)
  } else {
    sentences.push(`${g.flat[0]}${zh ? '。' : '.'}`)
    sentences.push(`${g.flat.slice(1).join(zh ? '，' : ', ')}${zh ? '。' : '.'}`)
  }
  return { sentences }
}

function composeBody(outcomes: Outcome[], goal: ReturnGoal, lang: ReturnLang): string[] {
  const finish = (xs: string[]): string[] => lang === 'en'
    ? xs.map((s) => s && /^[a-z]/u.test(s) ? s[0].toUpperCase() + s.slice(1) : s)
    : xs
  if (!goal.changed) {
    return finish(composeBodyForGroup(outcomes, goal, 'all', lang).sentences)
  }
  const old = outcomes.filter((o) => o.item.goal === 'old')
  const next = outcomes.filter((o) => o.item.goal !== 'old')
  const out: string[] = []
  if (old.length) out.push(...composeBodyForGroup(old, goal, 'old', lang).sentences)
  if (next.length) out.push(...composeBodyForGroup(next, goal, 'new', lang).sentences)
  // Bound to at most two sentences: keep old/new separation; a third is
  // impossible by construction (one sentence per goal group).
  return finish(out.slice(0, 2))
}

/* ------------------------------------------------------------------ */
/* Task-object semantic projection for non-programming work            */
/* ------------------------------------------------------------------ */

// Generic action→object phrases, not task/file templates. The resulting words
// always come from the public goal and are only used when a confirmed edit
// target matches that public object, so no purpose or completion is invented.
const GOAL_OBJECT_ACTION_RE = /(整理|汇总|比较|对比|核对|审阅|评审|梳理|分析|统计|评估|筛选|编写|撰写|起草|生成|制作|编制|准备|更新|修改|完善|确认|检查|排查)(?:成|为)?(?:一下|下)?/gu
const OBJECT_TRAIL_RE = /(?:并且|同时|然后|最后|重点|以便|用于|发给|给|需要|必须|之后|以后|并|再)/u
const OBJECT_SUFFIX_RE = /(?:表格|文档|文件|报告|清单|纪要|方案|意见|结果|记录|说明|摘要|草稿|成品|材料|资料|表)$/u
const WAIT_VERB_RE = /^(核对|检查|排查|整理|分析|比较|对比|确认|验证|汇总|审阅|评审|评估|筛选|起草|撰写|准备|处理|生成|梳理|统计|检查)(.+)$/u

function semanticGoalText(journey: SessionJourney, toSeq: number): string {
  const entries = collectGoalEntries(journey).filter((e) => e.seq <= toSeq)
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!
    const t = normGoalText(e.text)
    if (!t || isPureContinuation(t)) continue
    const eff = effectiveGoalText(t)
    if (!eff || isQuestionFollowup(eff)) continue
    return eff
  }
  return ''
}

function objectCandidatesFromGoal(goal: string): string[] {
  const out: string[] = []
  GOAL_OBJECT_ACTION_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = GOAL_OBJECT_ACTION_RE.exec(goal)) !== null) {
    const tail = goal.slice(m.index + m[0].length)
    const stop = tail.search(/[，,。；;.!！?？\n]/u)
    let raw = stop >= 0 ? tail.slice(0, stop) : tail
    raw = raw.split(OBJECT_TRAIL_RE)[0] ?? raw
    raw = raw.replace(/^(?:一下|下|好|一份|一个|一页|一项|成|为)/u, '').replace(/(?:的工作|的内容|等)$/u, '').trim()
    if (raw.length < 2 || raw.length > 24) continue
    if (/[「」“”"'`]/u.test(raw)) continue
    if (!out.includes(raw)) out.push(raw)
  }
  return out
}

function compactObjectCore(s: string): string {
  return s.toLowerCase().replace(/[\\/]/gu, '/').replace(/\.[a-z0-9]{1,8}$/iu, '').replace(OBJECT_SUFFIX_RE, '')
}

function matchObjectToEditedPaths(objects: string[], paths: string[]): string | undefined {
  let best: { object: string; score: number } | undefined
  for (const object of objects) {
    const oc = compactObjectCore(object)
    if (oc.length < 2) continue
    for (const p of paths) {
      const base = p.replace(/\\/gu, '/').split('/').pop() ?? ''
      const fc = compactObjectCore(base)
      if (!fc) continue
      let score = 0
      if (object.toLowerCase().includes(fc) || fc.includes(object.toLowerCase())) score = 120 + Math.min(fc.length, object.length)
      else if (oc.includes(fc) || fc.includes(oc)) score = 100 + Math.min(oc.length, fc.length)
      else {
        let hits = 0
        for (let i = 0; i + 1 < oc.length; i++) if (fc.includes(oc.slice(i, i + 2))) hits++
        if (hits >= 2) score = 60 + hits * 5
      }
      if (score > 0 && (!best || score > best.score)) best = { object, score }
    }
  }
  return best?.object
}

function semanticWaitPhrase(wait: ReturnWait, lang: ReturnLang): string | undefined {
  if (wait.kind !== 'subagent' || wait.attention) return undefined
  const m = /「([^」]+)」/u.exec(wait.text) ?? /“([^”]+)”/u.exec(wait.text)
  const name = m?.[1]?.trim()
  if (!name) return undefined
  if (lang === 'en') return `“${name}” to return`
  const v = WAIT_VERB_RE.exec(name)
  if (v) return `${v[2]}的${v[1]}结果`
  return `「${name}」的返回结果`
}

/** Compact task-object sentence used only when ALL away outcomes are confirmed
 * edits or successful locating/read work, the public goal names a matching
 * editable task object, and any current wait is a plain running subagent.
 * Failures, partial/unknown results, approvals, goal changes and mixed child
 * states always keep the existing fact-preserving composition. */
function semanticTaskBody(outcomes: Outcome[], waits: ReturnWait[], journey: SessionJourney, toSeq: number, goal: ReturnGoal, lang: ReturnLang): string[] | undefined {
  if (goal.changed || !outcomes.length) return undefined
  const goalText = semanticGoalText(journey, toSeq)
  if (!goalText) return undefined
  const editPaths: string[] = []
  for (const o of outcomes) {
    if (o.item.phase === 'modify') {
      if (o.item.state !== 'done') return undefined
      for (const p of arr<string>(o.tool?.confirmedEditedPaths)) if (typeof p === 'string' && p.trim()) editPaths.push(p)
      continue
    }
    // Only successful read/search/web locating (or a returned informational
    // subagent) may accompany the task-object sentence. Errors/partial keep
    // the ordinary clause composition.
    if (o.locate && o.locate.state === 'done') continue
    if (o.item.phase === 'locate' && o.item.state === 'done') continue
    if (o.subagentReturned && o.subagentReturned.ok && o.item.state === 'reported') continue
    if (o.item.phase === 'other' && o.item.state === 'done' && !o.verify) continue
    return undefined
  }
  if (!editPaths.length) return undefined
  const objects = objectCandidatesFromGoal(goalText)
  const object = matchObjectToEditedPaths(objects, editPaths)
  if (!object) return undefined
  // Every current wait must be a plain running subagent to merge it into the
  // task sentence; approvals, questions, backgrounds, failing/confirming
  // children remain in the factual/current parts instead.
  const waitPhrases: string[] = []
  for (const w of waits) {
    if (w.kind !== 'subagent' || w.attention) return undefined
    const phrase = semanticWaitPhrase(w, lang)
    if (phrase) waitPhrases.push(phrase)
  }
  if (lang === 'zh') {
    const done = `已更新${object}`
    return [`${done}${waitPhrases.length ? `，正在等待${uniqStrings(waitPhrases).join('、')}` : ''}。`]
  }
  const done = `Updated ${object}`
  return [`${done}${waitPhrases.length ? `; waiting for ${uniqStrings(waitPhrases).join(', ')}` : ''}.`]
}

/* ------------------------------------------------------------------ */
/* Stage building                                                      */
/* ------------------------------------------------------------------ */

const PHASE_TITLE: Record<ReturnPhase, [string, string]> = {
  locate: ['排查定位', 'Explored'],
  modify: ['修改', 'Edited'],
  verify: ['运行与验证', 'Ran and verified'],
  subtask: ['子任务', 'Subtask'],
  ask: ['询问与确认', 'Questions and confirmations'],
  other: ['其他操作', 'Other actions'],
}

const PHASE_ORDER: ReturnPhase[] = ['locate', 'modify', 'verify', 'subtask', 'ask', 'other']

function stageLabels(state: ReturnStageState, lang: ReturnLang, hasWaiting: boolean, hasFailed: boolean): string {
  const zh = lang === 'zh'
  if (state === 'needs-user') return zh ? '等待你确认' : 'Needs your confirmation'
  if (state === 'waiting') {
    if (hasFailed) return zh ? '等待中，另有失败' : 'Waiting; a failure remains'
    return zh ? '等待中' : 'Waiting'
  }
  if (state === 'done') return zh ? '已完成' : 'Done'
  if (state === 'failed') return zh ? '失败' : 'Failed'
  if (state === 'recovered') return zh ? '已恢复（显式关联）' : 'Recovered (explicit link)'
  if (state === 'partial') return zh ? '部分结果，未确认' : 'Partial; unconfirmed'
  if (state === 'unknown') return zh ? '未确认' : 'Unconfirmed'
  if (state === 'cancelled') return zh ? '已取消' : 'Cancelled'
  if (state === 'reported') return zh ? '已返回（未核验）' : 'Returned (not verified)'
  if (state === 'info') return zh ? '信息' : 'Info'
  return zh ? '含失败与其它结果' : 'Failed with other results'
}

function stageStateOf(items: ReturnItem[]): { state: ReturnStageState; hasWaiting: boolean; hasFailed: boolean } {
  const states = new Set(items.map((i) => i.state))
  const waiting = items.filter((i) => i.state.startsWith('waiting-'))
  const hasFailed = states.has('failed')
  if (waiting.length) {
    if (waiting.some((i) => i.state === 'waiting-approval' || i.state === 'waiting-answer')) return { state: 'needs-user', hasWaiting: true, hasFailed }
    return { state: 'waiting', hasWaiting: true, hasFailed }
  }
  const nonInfo = new Set([...states].filter((s) => s !== 'info'))
  if (states.has('failed')) {
    const others = [...nonInfo].some((s) => s !== 'failed')
    return { state: others ? 'mixed' : 'failed', hasWaiting: false, hasFailed }
  }
  if (states.has('recovered')) {
    const others = [...nonInfo].some((s) => s !== 'recovered')
    return { state: others ? 'mixed' : 'recovered', hasWaiting: false, hasFailed }
  }
  if (states.has('partial')) {
    const others = [...states].some((s) => s !== 'partial' && s !== 'failed')
    return { state: others ? 'mixed' : 'partial', hasWaiting: false, hasFailed }
  }
  if (states.has('unknown')) {
    const others = [...states].some((s) => s !== 'unknown' && s !== 'info')
    return { state: others ? 'mixed' : 'unknown', hasWaiting: false, hasFailed }
  }
  if (states.has('cancelled')) {
    const others = [...states].some((s) => s !== 'cancelled' && s !== 'info')
    return { state: others ? 'mixed' : 'cancelled', hasWaiting: false, hasFailed }
  }
  if (states.has('reported')) {
    const others = [...states].some((s) => s !== 'reported' && s !== 'info')
    return { state: others ? 'mixed' : 'reported', hasWaiting: false, hasFailed }
  }
  if (states.has('done')) return { state: 'done', hasWaiting: false, hasFailed }
  return { state: 'info', hasWaiting: false, hasFailed }
}

/* ------------------------------------------------------------------ */
/* Public entry                                                        */
/* ------------------------------------------------------------------ */

export function returnBriefForJourney(journey: SessionJourney, fromSeq: unknown, options: ReturnBriefOptions = {}): ReturnBriefResult {
  if (options.authorized === false) return { status: 'unauthorized' }
  const lang: ReturnLang = options.lang === 'en' ? 'en' : 'zh'
  const zh = lang === 'zh'
  const from = wholeSeq(fromSeq)
  const latest = wholeSeq(journey.latestSeq) ?? 0
  if (from === null) return { status: 'unknown-position' }
  if (from > latest || from <= 0) return { status: 'unknown-position' }
  let to: number
  if (options.toSeq === undefined) {
    if (latest <= from) return { status: 'none' }
    to = latest
  } else {
    const rawTo = wholeSeq(options.toSeq)
    if (rawTo === null) return { status: 'unknown-position' }
    if (rawTo > latest) return { status: 'unknown-position' }
    if (rawTo < from) return { status: 'unknown-position' }
    if (rawTo === from) return { status: 'none' }
    to = rawTo
  }
  const now = typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : 0
  const awayRaw = options.awayMs
  const awayMs = typeof awayRaw === 'number' && Number.isFinite(awayRaw) && awayRaw > 0 ? awayRaw : undefined

  const nodes = allNodes(journey)
  const goal = compareGoals(journey, from, to, lang)
  const observedWaits = buildCurrent(journey, nodes, from, to, goal, lang, options.children)
  const byCall=new Map(nodes.map(n=>[n.unit.unitId+'\0'+n.tool.toolCallId,n]))
  const lastTurn=journey.turns.at(-1)
  const lastUnit=lastTurn?.units.at(-1)
  const lastStep=lastUnit?.stepIds?.at(-1)
  // A missing receipt does not mean a foreground call from a previous step is still running.
  // Keep questions, approvals, delegated and background work independent.
  const earlier=new Set(observedWaits.filter(w=>{
    if(!w.toolCallId||!['read','search','web','other','command','edit','test','build'].includes(w.kind))return false
    const n=byCall.get(w.unitId+'\0'+w.toolCallId)
    if(!n||n.tool.isBackground||n.tool.approval||n.unit.unitId!==w.unitId)return false
    return n.turn!==lastTurn||n.unit.endedAt!==undefined||!!(lastStep&&n.tool.stepId&&n.tool.stepId!==lastStep&&n.unit.stepIds?.includes(n.tool.stepId)&&lastUnit?.tools?.some(t=>t.stepId===lastStep&&t.seq>n.tool.seq))
  }))
  const currentWaits=observedWaits.filter(w=>!earlier.has(w))
  const recoveryMap = explicitRecoveryMap(nodes)
  const consumed = new Set<string>()
  for (const ids of recoveryMap.values()) for (const id of ids) consumed.add(id)

  // Settled outcomes whose authoritative terminal position lies inside the
  // displayed unread range. A pre-existing background job that settles during
  // the window is included via its terminal seq; a result arriving after the
  // displayed range is never folded into "while away".
  const outcomes: Outcome[] = []
  for (const node of nodes) {
    const t = node.tool
    if (isBgPending(t)) continue
    // Member settlements are their own public native notifications, not
    // the result of the launch tool. Each belongs to its true away window.
    if(t.sessionId===journey.sessionId&&t.turnId===node.turn.turnId){
      const notices=coordinationNotices(t)
      for(const n of notices)if(n.seq>from&&n.seq<=to&&t.resultSeq===notices[0]?.activationSeq){
        const ref={...refOf(node),eventSeq:n.seq,coordinationNoticeSeq:n.seq}
        outcomes.push({item:{key:'member-notice:'+t.toolCallId+':'+n.seq,phase:'subtask',state:'reported',text:noticeText(n,subagentName(t)||(zh?'子任务':'Subtask'),!zh),when:'away',ref,toolCallId:t.toolCallId,seq:n.seq},tool:t,node,order:n.seq})
      }
    }
    const terminal = terminalSeqOf(t)
    if (terminal === undefined) continue
    if (!isSettled(t)) continue
    if (!(terminal > from && terminal <= to)) continue
    const when: ReturnWhen = 'away'
    const goalOld = goal.changed && goal.changeSeq !== undefined && t.seq <= goal.changeSeq
    if (consumed.has(t.toolCallId)) continue
    // Explicit recovery turns the original failure into a recovered item; its
    // proven later success is consumed so the fact appears once.
    const recIds = recoveryMap.get(t.toolCallId)
    if (recIds && recIds.length && t.isError === true) {
      const laterText = zh ? '显式重试已有成功回执' : 'an explicitly linked retry has a success receipt'
      const noun = t.intentCategory === 'edit' ? (zh ? '修改' : 'edit') : nounOf(t, lang)
      const text = zh ? `${noun}此前出错，${laterText}` : `${noun} failed earlier; ${laterText}`
      outcomes.push({
        item: { key: `recovered:${t.toolCallId}`, phase: t.intentCategory === 'edit' ? 'modify' : 'verify', state: 'recovered', text, when, ...(goalOld ? { goal: 'old' as const } : {}), ref: refOf(node), toolCallId: t.toolCallId, seq: t.seq },
        tool: t, node, order: t.seq,
        ...(t.intentCategory === 'edit' ? { editConfirmed: pathListNames(t, uniqStrings(t.confirmedEditedPaths ?? [])) } : { verify: { noun, state: 'recovered' as const } }),
      })
      continue
    }
    outcomes.push(settledOutcome(node, lang, when, goalOld))
  }
  outcomes.sort((a, b) => a.order - b.order || (a.item.key < b.item.key ? -1 : a.item.key > b.item.key ? 1 : 0))

  // Stage items: away outcomes + current waits (including pending requests
  // that predate the reading position). Each fact appears once per stage set.
  interface StageNode { item: ReturnItem; order: number }
  const stageNodes: StageNode[] = outcomes.map((o) => ({ item: o.item, order: o.order }))
  const seenWaitItem = new Set<string>()
  let childOrder = 1_000_000_000
  for (const w of observedWaits) {
    if (!w.toolCallId) {
      if (w.source !== 'child') continue
      const ck = `child:${w.text}`
      if (seenWaitItem.has(ck)) continue
      seenWaitItem.add(ck)
      childOrder += 1
      const state: ReturnItem['state'] = w.childState === 'error' ? 'failed' : w.childState === 'unknown' ? 'unknown' : 'waiting-subagent'
      stageNodes.push({
        order: childOrder,
        item: {
          key: ck, phase: 'subtask', state, text: w.text, when: 'ongoing',
          ...(w.ref ? { ref: w.ref } : {}),
        },
      })
      continue
    }
    if (seenWaitItem.has(w.toolCallId)) continue
    seenWaitItem.add(w.toolCallId)
    const node = byCall.get(w.unitId+'\0'+w.toolCallId)
    if (!node) continue
    const phase: ReturnPhase = node.tool.intentCategory === 'ask_user' || w.kind === 'approval' || w.kind === 'closed-approval' ? 'ask'
      : node.tool.intentCategory === 'subagent' ? 'subtask'
        : node.tool.intentCategory === 'edit' ? 'modify'
          : node.tool.intentCategory === 'test' || node.tool.intentCategory === 'build' || node.tool.intentCategory === 'command' ? 'verify'
            : node.tool.intentCategory === 'read' || node.tool.intentCategory === 'search' || node.tool.intentCategory === 'web' ? 'locate' : 'other'
    const stateMap: Record<ReturnWaitKind, ReturnItem['state']> = {
      approval: 'waiting-approval', question: 'waiting-answer', 'closed-approval': 'unknown',
      subagent: 'waiting-subagent', background: 'waiting-background', test: 'waiting-command', build: 'waiting-command', command: 'waiting-command',
      edit: 'waiting-command', read: 'waiting-result', search: 'waiting-result', web: 'waiting-result', other: 'waiting-result',
    }
    // `closed-approval` is not a waiting-for-user state; represent it as unknown
    // in detail stages while the current line explains the closed decision.
    const state: ReturnItem['state'] = w.kind === 'closed-approval' ? 'unknown' : (stateMap[w.kind] ?? 'waiting-result')
    stageNodes.push({
      order: node.tool.seq,
      item: {
        key: `wait:${w.toolCallId}`, phase, state:earlier.has(w)?'unknown':state, text:earlier.has(w)?(zh?'此前的操作没有可核实的结果':'Earlier operation without a verified result'):w.text, when: w.when,
        ...(w.goal === 'old' ? { goal: 'old' as const } : {}),
        ...(w.ref ? { ref: w.ref } : {}), toolCallId: w.toolCallId, seq: node.tool.seq,
      },
    })
  }
  stageNodes.sort((a, b) => a.order - b.order)
  const byPhase = new Map<ReturnPhase, ReturnItem[]>()
  for (const sn of stageNodes) {
    if (!byPhase.has(sn.item.phase)) byPhase.set(sn.item.phase, [])
    byPhase.get(sn.item.phase)!.push(sn.item)
  }
  const stages: ReturnStage[] = []
  for (const phase of PHASE_ORDER) {
    const items = byPhase.get(phase)
    if (!items || !items.length) continue
    const { state, hasWaiting, hasFailed } = stageStateOf(items)
    stages.push({
      id: phase, phase, title: zh ? PHASE_TITLE[phase][0] : PHASE_TITLE[phase][1],
      state, stateLabel: stageLabels(state, lang, hasWaiting, hasFailed), items,
    })
  }

  // Current status line.
  const needsUser = currentWaits.some((w) => w.needsUser)
  let current: ReturnBrief['current']
  let action: ReturnBrief['action']
  let waitingLine: string | undefined
  let primaryWait: ReturnWait | undefined
  let goalNotice: string | undefined
  const gl = goalLine(goal, lang)

  if (currentWaits.length) {
    primaryWait = currentWaits[0]
    const primaryText = displayWait(primaryWait, goal, lang)
    current = {
      kind: primaryWait.kind, text: primaryText,
      tone: primaryWait.needsUser ? 'user' : currentWaits.some((w) => w.attention) || primaryWait.attention || primaryWait.kind === 'closed-approval' ? 'warn' : 'waiting',
      needsUser: primaryWait.needsUser,
    }
    if (primaryWait.needsUser && primaryWait.ref && primaryWait.toolCallId) {
      action = {
        label: primaryWait.kind === 'approval' ? (zh ? '查看请求' : 'View request') : (zh ? '查看问题' : 'View question'),
        text: categoryPhrase(nodes.find((n) => n.tool.toolCallId === primaryWait!.toolCallId)!.tool, lang),
        toolCallId: primaryWait.toolCallId,
        ref: primaryWait.ref,
      }
    }
    const rest=currentWaits.slice(1)
    const routine=(w:ReturnWait)=>w.goal!=='old'&&!w.attention&&!w.needsUser&&['read','search','web','other'].includes(w.kind)
    const extras=rest.filter(w=>!routine(w)).map(w=>displayWait(w,goal,lang))
    const simple=rest.filter(routine)
    if(simple.length===1&&simple[0].text!==primaryWait.text)extras.push(displayWait(simple[0],goal,lang))
    else if(simple.length)extras.push(zh?simple.length+' 项操作还没有结果':simple.length+' more pending')
    if(routine(primaryWait)&&simple.length>=2&&simple.every(w=>w.kind===primaryWait!.kind)){
      current.text=zh?'正在处理 '+(simple.length+1)+' 项'+({read:'读取请求',search:'检索请求',web:'网页请求',other:'操作'} as Record<string,string>)[primaryWait.kind]:'Processing '+(simple.length+1)+' requests'
      extras.pop()
    }
    if (extras.length) {
      waitingLine = zh ? `另有：${extras.join('，')}。` : `Also waiting: ${extras.join(', ')}.`
    }
    if (goal.changed && gl) goalNotice = gl
  } else if (goal.changed && gl) {
    current = { kind: 'goal', text: gl, tone: 'neutral', needsUser: false }
  } else {
    const hasFailure = outcomes.some((o) => o.item.state === 'failed')
    const hasPartial = outcomes.some((o) => ['partial', 'unknown', 'cancelled'].includes(o.item.state))
    const hasRecovered = outcomes.some((o) => o.item.state === 'recovered')
    const active = currentTurnActive(journey)
    if (active) {
      current = { kind: 'working', text: zh ? '正在继续处理' : 'Continuing to work', tone: 'neutral', needsUser: false }
    } else if (hasFailure) {
      current = { kind: 'failed', text: zh ? '本轮已结束，仍有失败未恢复' : 'The turn ended with unresolved failures', tone: 'warn', needsUser: false }
    } else if (hasPartial) {
      current = { kind: 'partial', text: zh ? '本轮已结束，结果尚未确认' : 'The turn ended; results are unconfirmed', tone: 'warn', needsUser: false }
    } else if (hasRecovered) {
      current = { kind: 'ended', text: zh ? '本轮已结束，显式重试已有成功回执' : 'The turn ended; an explicit retry has a success receipt', tone: 'neutral', needsUser: false }
    } else if (outcomes.length) {
      current = { kind: 'ended', text: zh ? '本轮已结束' : 'The turn ended', tone: 'neutral', needsUser: false }
    } else {
      current = { kind: 'working', text: zh ? '正在继续处理' : 'Continuing to work', tone: 'neutral', needsUser: false }
    }
    if (goal.changed && gl) {
      current = { kind: 'goal', text: gl, tone: 'neutral', needsUser: false }
    }
  }

  const semanticBody = semanticTaskBody(outcomes, currentWaits, journey, to, goal, lang)
  const body = semanticBody ?? composeBody(outcomes, goal, lang)
  // Lead with confirmed work. The command remains a separate pending fact.
  if(!semanticBody&&!goal.changed&&!needsUser&&currentTurnActive(journey)&&lastTurn&&
     currentWaits.length<=1&&(!primaryWait||['command','read','search','other','web'].includes(primaryWait.kind))&&
     outcomes.length&&outcomes.every(o=>o.node.turn===lastTurn)&&!outcomes.some(o=>o.item.phase!=='modify'&&['failed','cancelled','partial'].includes(o.item.state))){
    const files=new Set(outcomes.flatMap(o=>o.editConfirmed??[]))
    if(files.size>=4&&body[0]&&zh&&!body[0].includes('…')){
      const prefix='已修改 '
      const line=body[0].split('。')[0]
      if(line.startsWith(prefix)&&line.length<=58){
        current.text=line
        if(outcomes.some(o=>o.item.state==='failed'||o.item.state==='partial'))current.tone='warn'
        const next=body[0].slice(line.length).replace(/^(?:。|\. )/u,'')
        if(next)body[0]=next
        else body.shift()
        if(primaryWait)waitingLine=primaryWait.kind==='command'?'还有一条命令没有返回结果。':displayWait(primaryWait,goal,lang)+'。'
      }
    }
  }
  // Nothing to say: no away outcome, no goal change, no current waiting state.
  if (!outcomes.length && !goal.changed && !currentWaits.length) {
    if (!currentTurnActive(journey) && journey.activeStatus && latest > from) {
      // A quiet return with no observable fact still must not invent a card.
      return { status: 'none' }
    }
    return { status: 'none' }
  }
  // A simple read-only return with no current waiting and no edit/outcome is
  // allowed as a one-line brief only when at least one locating outcome exists.
  if (!outcomes.length && !goal.changed && !currentWaits.length) return { status: 'none' }

  const primary = currentWaits[0]
  // FIX14: a terminal turn with an admitted public final reply contributes a
  // deterministic outcome summary (conclusion first, never files/tool counts).
  // Attached only when the reply lies inside the displayed away range.
  const outcomeTurn = (options.turnId !== undefined ? journey.turns.find((t) => t.turnId === options.turnId) : journey.turns.at(-1))
  const outcomeSeq = outcomeTurn?.finalAnswer?.seq
  let outcome: CompletionOutcomeSummary | undefined
  if (outcomeTurn && outcomeTurn.endedAt !== undefined && typeof outcomeSeq === 'number' && outcomeSeq > 0 && outcomeSeq <= to) {
    outcome = completionOutcomeSummary(outcomeTurn,{fallbackStatus:journey.activeStatus,throughSeq:to})
  }
  // A public final reply supersedes the old receipt-only "outcome unknown"
  // status line; the conclusion block below becomes the primary content.
  if (outcome && !currentWaits.length && (current.kind === 'partial' || current.kind === 'ended')) {
    current = {
      kind: 'ended', tone: 'neutral', needsUser: false,
      text: zh ? '本轮已结束；最终结论见公开答复（未独立核实）' : 'The turn ended; see the public final reply below (not independently verified)',
    }
  }
  const primaryRef = action?.ref ?? primary?.ref ?? outcomes.find((o) => o.item.ref)?.item.ref ?? stages.flatMap((s) => s.items).find((i) => i.ref)?.ref
  const primaryToolCallId = action?.toolCallId ?? primary?.toolCallId ?? outcomes.find((o) => o.tool)?.tool.toolCallId
  const currentUnitId = primary?.unitId ?? (action?.ref.unitId) ?? journey.activeUnitId ?? outcomes[outcomes.length - 1]?.node.unit.unitId ?? stages.flatMap((s) => s.items).find((i) => i.ref)?.ref?.unitId

  const brief: ReturnBrief = {
    version: 'r122-return-v2', lang, fromSeq: from, toSeq: to,
    ...(awayMs !== undefined ? { awayMs } : {}),
    now, goal,
    ...(goalNotice ? { goalNotice } : {}),
    current,
    ...(action ? { action } : {}),
    body,
    ...(waitingLine ? { waitingLine } : {}),
    waiting: currentWaits,
    ...(primaryRef ? { primaryRef } : {}),
    ...(primaryToolCallId ? { primaryToolCallId } : {}),
    ...(currentUnitId ? { currentUnitId } : {}),
    stages,
    needsUser,
    ...(outcome ? { outcome } : {}),
  }
  return { status: 'ok', brief }
}
