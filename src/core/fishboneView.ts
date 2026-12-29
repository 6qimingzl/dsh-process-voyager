/**
 * Pure view-model helpers shared by the narrow Fishbone tab and the panorama
 * overlay. No React / DOM here so node:test can import this directly.
 *
 * Density rules follow plan 3.3 + the rework contract:
 * - Canvas nodes are short. Deterministic facts show a one-line Chinese result
 *   ("读取成功 · 4 个文件", "修改失败 · 涉及 4 个目标", "报错 1 · 已继续") plus
 *   a full-name tool-category digest; raw tool arguments/results, AI outlines
 *   (lowPoints) and the classification reason never flood the card at any
 *   level. They live in `fishboneNodeDetail()` for the inspector/evidence view.
 * - AI mode: extreme=title; high=title+highSummary; medium=+mediumSummary+
 *   digest; low=+short reason+subSteps+digest.
 * - Facts-only / no-AI: extreme=title; high=title+result line; medium/low=+
 *   full-name digest+duration. Facts-only never reads an AI-authored field.
 * - Facts-only and no-AI nodes are never folded or demoted by AI roles.
 */
import type { RunStatus, SessionJourney, SummaryLevel, ToolIntentCategory, ToolActivity } from './types.ts'
import { confirmedOperationReceipt, operationFailureOf } from './summarizer/receiptFacts.ts'
import type { FishboneNode, FishboneNodeRole, FishboneToolDigest } from './fishbone.ts'
import type { ErrorReviewCounts, ErrorReviewItem } from './errorReview.ts'
import { formatDuration } from './facts.ts'
import {
  factNarrativeForFishboneNode, fishboneTitleFallback, nodeAiList, safeNarrative, safeNarrativeList, safeNodeNarrative,
} from './displayNarrative.ts'

/** Explicit overview labels (never reuse the evidence drawer label). */
export const FISHBONE_OVERVIEW_LABEL = '放大全景'
export const FISHBONE_VIEW_IN_OVERVIEW_LABEL = '在放大全景中查看'

export const FISHBONE_STATUS_LABELS: Record<RunStatus, string> = {
  thinking: '执行中',
  waiting_tool: '等待工具',
  waiting_background: '后台执行',
  retrying: '重试中',
  waiting_user: '等待确认',
  idle: '空闲',
  completed: '已完成',
  failed: '失败',
  aborted: '已中止',
}

/** Independent command receipt projection for a fishbone action. Structural
 * RunStatus (used by navigation, grouping and rendering geometry) is unchanged.
 * Do not infer terminal evidence from a shortened result brief or tool count. */
export type CommandReceiptDisplayState = 'pending'|'background'|'unknown'|'not-executed'|'failed'|'confirmed'|'mixed'
const COMMAND_KINDS = new Set<ToolIntentCategory>(['test','build','command'])
export function commandReceiptDisplayState(tool:ToolActivity):CommandReceiptDisplayState|undefined {
  if (!COMMAND_KINDS.has(tool.intentCategory) && !tool.commandReceipt) return
  const r=tool.commandReceipt
  if (operationFailureOf(tool)) return 'failed'
  const ended=typeof tool.endedAt==='number'&&Number.isFinite(tool.endedAt)
  if (!ended) return tool.closedWithoutResult?'unknown':tool.isBackground||r?.terminal==='background' ? 'background' : 'pending'
  if (tool.isError===true || tool.errorCode) return 'failed'
  if (confirmedOperationReceipt(tool)) return 'confirmed'
  if (r?.nonExecuting===true || r?.noStart===true) return 'not-executed'
  if (r?.terminal==='background'||(tool.isBackground&&!r?.terminalMarker)) return 'background'
  return 'unknown'
}
/** Non-shell tool receipt, independent of the structural status of its unit.
 * A tool count is a call count. Never promote a missing or unavailable receipt
 * to success when a step/turn ends (including host recovery after interruption).
 * Shell receipts retain their existing, stricter command-specific projection. */
export type ToolReceiptDisplayState = 'pending'|'background'|'unknown'|'failed'|'confirmed'
export function nonShellReceiptDisplayState(tool:ToolActivity):ToolReceiptDisplayState|undefined {
  if(COMMAND_KINDS.has(tool.intentCategory)||tool.commandReceipt)return
  const ended=typeof tool.endedAt==='number'&&Number.isFinite(tool.endedAt)
  if(!ended)return tool.closedWithoutResult?'unknown':tool.isBackground?'background':'pending'
  if(tool.isError===true||tool.errorCode)return 'failed'
  if(tool.statusOnly||tool.isBackground)return 'unknown'
  return confirmedOperationReceipt(tool)?'confirmed':'unknown'
}
/** Explicit per-call pending/unknown proof is carried on all fresh digests.
 * Legacy compact hand-made nodes with no receipt projection use their legacy
 * representation; real rebuilt journey nodes always carry the projection. */
export function incompleteNonShellReceiptLine(tools:readonly FishboneToolDigest[]|undefined,includeFailure=false):string {
  const relevant=(tools??[]).filter(t=>t.operationReceiptState!==undefined)
  if(!relevant.some(t=>t.operationReceiptState==='pending'||t.operationReceiptState==='background'||t.operationReceiptState==='unknown'||(includeFailure&&t.operationReceiptState==='failed')))return ''
  const groups=new Map<ToolIntentCategory,Partial<Record<ToolReceiptDisplayState,number>>>()
  for(const t of relevant){const k=t.category??'other',r=groups.get(k)??{};const state=t.operationReceiptState!;r[state]=(r[state]??0)+1;groups.set(k,r)}
  const labels:Record<ToolReceiptDisplayState,string>={confirmed:'已确认回执',failed:'失败',pending:'尚未收到回执',background:'后台结果未确认',unknown:'结果未确认'}
  const states:ToolReceiptDisplayState[]=['confirmed','failed','pending','background','unknown']
  return [...groups].map(([category,counts])=>TOOL_CATEGORY_LABELS[category]+'：'+states.filter(k=>counts[k]).map(k=>labels[k]+' '+counts[k]+' 次').join('；')).join('；')
}
const COMMAND_STATES=['confirmed','failed','pending','background','not-executed','unknown','mixed'] as const
function commandCounts(tools:readonly FishboneToolDigest[]|undefined,stats?:Partial<Record<ToolIntentCategory,number>>,category?:ToolIntentCategory):Partial<Record<CommandReceiptDisplayState,number>> {
  const relevant=(tools??[]).filter(t=>category?t.category===category:t.commandReceiptState!==undefined||COMMAND_KINDS.has(t.category??'other'))
  const counts:Partial<Record<CommandReceiptDisplayState,number>>={}
  for(const t of relevant){const state=t.commandReceiptState??'unknown';counts[state]=(counts[state]??0)+1}
  // Old compact node/digest records may lack tools or receiptState. They prove
  // only requests, never exits. Missing entries are unknown without allocating
  // an array from an untrusted historical count.
  const finite=(n:number|undefined)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0?n:0
  const expected=category?finite(stats?.[category]):[...COMMAND_KINDS].reduce((n,k)=>n+finite(stats?.[k]),0)
  if(expected>relevant.length)counts.unknown=(counts.unknown??0)+expected-relevant.length
  return counts
}
export function commandReceiptStatus(tools:readonly FishboneToolDigest[]|undefined,stats?:Partial<Record<ToolIntentCategory,number>>):CommandReceiptDisplayState|undefined {
  const counts=commandCounts(tools,stats),states=COMMAND_STATES.filter(s=>(counts[s]??0)>0)
  return states.length===1?states[0]:states.length>1?'mixed':undefined
}
const RECEIPT_LABELS:Record<CommandReceiptDisplayState,string>={
  pending:'未收到回执',background:'后台结果未确认',unknown:'结果未确认','not-executed':'未执行检查',
  failed:'有操作失败',confirmed:'已确认正常退出',mixed:'存在不同回执状态',
}
export function commandReceiptStatusZh(state:CommandReceiptDisplayState):string {return RECEIPT_LABELS[state]}
export function fishboneNodeReceiptState(node:FishboneNode):CommandReceiptDisplayState|undefined {
  return node.kind==='unit'?commandReceiptStatus(node.tools,node.toolStats):undefined
}
/** Preserve unrelated and neutral AI analysis. An old AI sentence explicitly
 * claiming command/test/build success or completion cannot override a missing
 * or contradictory receipt. Reject the entire unsupported claim, never
 * manufacture a replacement by editing the sentence. */
/** Keep independent, neutral purpose/action explanations. Cached affirmative
 * result claims cannot settle a non-shell action with an unverified or failed
 * receipt. Per-member checks use that member's own fresh receipt projection. */
function unprovenNonShellAssertion(text:string):boolean {
  const operation='(?:读取|读完|查阅|查看|检索|搜索|查询|找到|获取|拿到|取得|核对|验证|修改|写入|处理|访问|打开|下载|上传|委派|启动|收到|返回|交付|执行|解决|修复|完成)'
  const claim=new RegExp('(?:已(?:经)?|成功|全部|均已|完成)\\s*'+operation+'|'+operation+'(?:任务|操作|文件|工作|结果)?\\s*(?:已(?:经)?完成|成功|完成|通过|已(?:经)?返回|成功返回)|(?:全部|全都|均|整体)\\s*(?:已(?:经)?)?(?:完成|成功|通过|解决|修复)|\\b(?:successfully|succeeded|completed|all done|fully completed|has been read|have been read|has been returned)\\b','giu')
  for(const clause of text.split(/[，。；！？,;!?\n]+|(?:但是|然而|而后|随后|但)|\b(?:but|however|then)\b/iu)){
    for(const m of clause.matchAll(claim)){
      const i=m.index??0, prefix=clause.slice(0,i), suffix=clause.slice(i+m[0].length)
      // A request/question or an explicitly qualified negative is not a claim.
      if(/(?:尚未|还未|未|没有|不能|无法|不代表|不意味着|并非|是否|能否|核对是否|检查是否|确认是否|计划|拟|待|准备)\s*$/u.test(prefix)||/\b(?:not|never|cannot|can't|whether|if|to)\s*$/iu.test(prefix)||/^\s*(?:尚未|仍未|未|无法|不能|还需|待)(?:被)?(?:确认|核实|验证|证明)|^\s*(?:is|are|was|were)\s+not\s+(?:confirmed|verified)/iu.test(suffix))continue
      return true
    }
  }
  return false
}
function safeReceiptNarrative(value:unknown,node:FishboneNode,memberNonShellIssue?:boolean):string {
  const safe=safeNodeNarrative(value,node)
  if(!safe)return safe
  const nonShellIssue=memberNonShellIssue??!!incompleteNonShellReceiptLine(node.tools,true)
  if(nonShellIssue&&unprovenNonShellAssertion(safe))return ''
  const state=fishboneNodeReceiptState(node)
  if(!state||state==='confirmed')return safe
  // Evaluate each result predicate independently. A negation in one clause
  // cannot license an affirmative assertion in the next. Keep the original
  // sentence verbatim when it only says a result is absent/negative/unknown.
  const subjects=/(?:测试|用例|回归|检查|验证|校验|构建|命令|执行|运行|\b(?:tests?|checks?|builds?|commands?|execution|runner)\b)/giu
  const outcomes=/(?:正常退出|完成|通过|成功|\b(?:completed|passed|succeeded|exited normally)\b)/giu
  const zhNeg=/(?:尚|暂|仍|还|并|也|曾)?(?:未|不|没有|没|不能|无法|不可|不应|未能|不能够|不等于|不代表|不意味着|并非|不足以|尚不能|暂不能|缺乏证据|没有证据|无证据|尚无证据|是否|能否)(?:能|够|收到|确认|核实|证实|验证|判明|判定|判为|判断|推断|认定|认为|宣称|说明|表明|视为|视作|达到|证明|得出|算作|保证|知晓)?(?:是|为|已|已经|都|均|全部|所有|任何|最终|完整|完全|正常|确实|真的|实际|本次|本轮|该|此|这些|这个|这次|\s)*(?:测试|用例|回归|检查|验证|校验|构建|命令|执行|运行)?(?:均|都|全部|所有|已|已经|确实|正常|\s)*$/u
  const enNeg=/(?:\b(?:not|never|cannot|can't|could not|did not|has not|have not|is not|are not|no evidence|unknown whether|whether|not yet)\b)(?:\s+(?:yet|all|any|the|this|that|confirm|verify|determine|conclude|establish|prove|know|confirmed|verified|known|to|have|has|be|been|already|actually|necessarily|of|tests?|checks?|builds?|commands?|execution|runner))*\s*$/iu
  const suffixNeg=/^\s*(?:与否|情况|结果|性|一事)?\s*(?:(?:尚|暂|仍|还|并|也)?(?:未|不能|无法|不应|没有|并非)(?:能|得到|获得|被)?(?:确认|核实|证实|判定|明确|证明|知道|表明)|(?:has|have|is|are)\s+not\s+(?:yet\s+)?(?:confirmed|verified|known|proven))/iu
  // Ellipsis across short coordinated clauses: "测试未通过，但已完成"
  // still has a positive predicate about that operation. Do not borrow the
  // subject for a separate concrete object, e.g. "测试尚未通过，文档已完成".
  const implicitPrefix=/^(?:\s|仍|还|也|又|都|均|已|已经|确实|最终|实际|随后|后来|则|暂|尚|未|没有|不|没|能|不能|无法|判|为|确认|核实|证实|判断|视作|证明|完全|全部|直接|正常|actually|already|yet|not|then|have|has|was|were|is|are|all)*$/iu
  let previousSubject=false
  for(const sentence of safe.split(/[。；！？!?;\n]+|(?<=[a-z0-9])\.(?=\s|$)/iu)){
    previousSubject=false
    for(const clause of sentence.split(/[,，、：:()（）]|(?:但(?:是|仍)?|然而|不过|而且|随后|却)|\b(?:but|however|then)\b/iu)){
      const ss=[...clause.matchAll(subjects)],oo=[...clause.matchAll(outcomes)]
      for(const result of oo){
        const at=result.index??0,end=at+result[0].length
        const prefix=clause.slice(0,at),suffix=clause.slice(end)
        const shellSubject=ss.some(x=>{const i=x.index??0,e=i+x[0].length;return (e<=at&&at-e<=32)||(i>=end&&i-end<=14)})
        const ellipsis=previousSubject&&!ss.length&&implicitPrefix.test(prefix)&&/^\s*(?:了|的|与否|情况|结果|吗|了吗|(?:已|已经|确已|得到|已被)?(?:确认|核实|证实))?\s*$/u.test(suffix)
        if(!shellSubject&&!ellipsis)continue
        if(zhNeg.test(prefix)||enNeg.test(prefix)||suffixNeg.test(suffix)||/^\s*(?:吗|了吗|了没有|与否)\s*$/u.test(suffix))continue
        return ''
      }
      if(ss.length)previousSubject=true
    }
  }
  return safe
}
export function fishboneVisibleDetailCount(node:FishboneNode,factsOnly:boolean):number {
  const detail=fishboneNodeDetail(node,'low',factsOnly)
  return detail.bullets.length+detail.tools.length
}
export function fishboneNodeUsesAiPresentation(node:FishboneNode,factsOnly=false):boolean {
  if(factsOnly||!node.isAi)return false
  const state=fishboneNodeReceiptState(node)
  if((!state||state==='confirmed')&&!incompleteNonShellReceiptLine(node.tools,true))return true
  return [node.title,node.extremeTitle,node.highSummary,node.mediumSummary].some(x=>!!safeReceiptNarrative(x,node))
}
export function fishboneNodeReceiptStatusKey(node:FishboneNode):string|undefined {
  // Waiting for user / actual running / abort retain their structural status.
  // The completed step itself cannot prove any command outcome.
  if(node.status!=='completed')return
  const state=fishboneNodeReceiptState(node)
  const projected=(node.tools??[]).map(t=>t.operationReceiptState).filter((x):x is ToolReceiptDisplayState=>!!x)
  if(projected.some(x=>x!=='confirmed')){const all=new Set<string>([...projected,...(state?[state]:[])]);return 'map.receipt.'+(all.size===1?[...all][0]:'mixed')}
  return state?'map.receipt.'+state:undefined
}
function commandFactResult(node:FishboneNode,category:'test'|'build'|'command'):string {
  const label={test:'测试',build:'构建',command:'命令'}[category]
  const counts=commandCounts(node.tools,node.toolStats,category)
  const cnt=(state:CommandReceiptDisplayState)=>counts[state]??0
  const entries=COMMAND_STATES.filter(s=>cnt(s)>0)
  if(!entries.length)return label+'结果未确认'
  const labels:Record<CommandReceiptDisplayState,string>={confirmed:'命令正常退出',failed:'操作失败',pending:'未收到回执',background:'后台结果未确认','not-executed':'未执行检查',unknown:'结果未确认',mixed:'回执状态不同'}
  if(entries.length===1)return label+(category==='command'&&entries[0]==='confirmed'?'正常退出':labels[entries[0]])+' · '+cnt(entries[0])+' 次调用'
  return label+'：'+entries.map(s=>labels[s]+' '+cnt(s)).join(' · ')
}
/** Preserve the independent shell outcome when soft receipts remain open. */
function existingShellReceiptLine(node:FishboneNode):string {
  const state=fishboneNodeReceiptState(node)
  if(!state)return ''
  const stats=normalizedToolStats(node)
  const groups=(['test','build','command'] as const).filter(k=>(stats[k]??0)>0||(node.tools??[]).some(t=>t.category===k&&t.commandReceiptState!==undefined))
  return '命令回执：'+(state==='mixed'&&groups.length?groups.map(k=>commandFactResult(node,k)).join('；'):commandReceiptStatusZh(state))
}

/** Full Chinese category names. Never emit single-character abbreviations. */
export const TOOL_CATEGORY_LABELS: Record<ToolIntentCategory, string> = {
  read: '读取', search: '搜索', edit: '修改', test: '测试', build: '构建',
  command: '命令', web: '联网', subagent: '子任务', ask_user: '询问', other: '其他',
}

const TOOL_CATEGORY_ORDER: Array<[ToolIntentCategory, string]> = [
  ['read', '读取'], ['search', '搜索'], ['edit', '修改'], ['test', '测试'], ['build', '构建'],
  ['command', '命令'], ['web', '联网'], ['subagent', '子任务'], ['ask_user', '询问'], ['other', '其他'],
]

export function formatToolCategories(stats: Partial<Record<ToolIntentCategory, number>> | undefined): string {
  if (!stats) return ''
  const parts: string[] = []
  for (const [category, label] of TOOL_CATEGORY_ORDER) {
    const n = stats[category] ?? 0
    if (n > 0) parts.push(`${label} ${n}`)
  }
  return parts.join(' · ')
}

/**
 * Canvas presentation. `bullets` / `tools` are kept only as deprecated,
 * always-undefined fields so older consumers still type-check; use
 * `fishboneNodeDetail()` for the complete outline and tool list.
 */
export interface FishbonePresentation {
  title: string
  subtitle?: string
  /** @deprecated never populated on canvas; see `fishboneNodeDetail().bullets`. */
  bullets?: string[]
  /** @deprecated never populated on canvas; see `fishboneNodeDetail().tools`. */
  tools?: FishboneToolDigest[]
  /** Short member/sub-step labels (AI low or facts low for a group). */
  subSteps?: string[]
  /** Short deterministic fact rows/chips. */
  facts?: string[]
  /** Short classification reason (AI low only, <=35 chars). */
  reason?: string
  meta?: string[]
}

/** Optional presentation mode. `errorFilter` switches a failing node to the
 * dedicated 报错排查 layout: title = first error title, subtitle = reason,
 * facts = `另有 N 项` (multi), meta = `第 N 轮 · 状态 · 查看证据`. It never
 * repeats the generic `修改失败 · 涉及 N 个目标` / `报错 1 · 已继续` lines. */
export interface FishbonePresentationOptions {
  errorFilter?: boolean
}

export interface FishboneDetailMember {
  unitId: string
  title: string
  factTitle: string
  status: RunStatus
  statusLabel: string
  errorCount: number
  failedEditCount: number
  hadUserWait: boolean
  waitingUser: boolean
  coveredSeq?: number
}

export interface FishboneDetail {
  title: string
  subtitle?: string
  /** AI lowPoints; always empty in facts-only mode. */
  bullets: string[]
  /** Full deterministic tool list (label / short detail / short result / error flag). */
  tools: FishboneToolDigest[]
  /** AI classification reason; undefined in facts-only mode. */
  reason?: string
  /** Complete deterministic fact lines for the inspector. */
  facts: string[]
  meta: string[]
  coverage?: number
  /** Per-step rows for grouped nodes (all members, ordered). */
  members?: FishboneDetailMember[]
  /** Error review items (same source as the narrow tab / panorama / Markdown). */
  errorReview?: ErrorReviewItem[]
  errorReviewHeading?: string
}

function durationText(ms: number | undefined): string | undefined {
  if (ms === undefined || !Number.isFinite(ms) || ms <= 0) return undefined
  return `耗时 ${formatDuration(ms)}`
}

function normalizedToolStats(node: FishboneNode): Partial<Record<ToolIntentCategory, number>> {
  const stats: Partial<Record<ToolIntentCategory, number>> = {}
  let any = false
  for (const [category, count] of Object.entries(node.toolStats ?? {}) as Array<[ToolIntentCategory, number]>) {
    if (typeof count === 'number' && count > 0) { stats[category] = count; any = true }
  }
  if (any) return stats
  for (const tool of node.tools ?? []) {
    const category = tool.category ?? 'other'
    stats[category] = (stats[category] ?? 0) + 1
  }
  return stats
}

function toolDigestOf(node: FishboneNode): string {
  if (node.factDigest) return node.factDigest
  if (node.toolStats) {
    const formatted = formatToolCategories(node.toolStats)
    if (formatted) return formatted
  }
  if (node.tools?.length) return formatToolCategories(normalizedToolStats(node))
  return ''
}

/** Distinct read targets when the tool digest still carries short details. */
function readFileCount(node: FishboneNode, fallback: number): number {
  const reads = (node.tools ?? []).filter((t) => (t.category ?? 'other') === 'read')
  if (reads.length === 0) return fallback
  // Count distinct full target paths when known (same basename in different
  // folders are different files); hand-built digests without targetKey fall
  // back to the read-call count, matching the fact-title convention.
  const distinct = new Set(reads.map((t) => (t.targetKey ?? '').trim()).filter((d) => d.length > 0))
  return distinct.size > 0 ? distinct.size : reads.length
}

/**
 * One-line deterministic fact result used on canvas nodes. It never claims a
 * successful edit when the structured edit facts say otherwise. Does not read
 * any AI field.
 */
export function factResultLine(node: FishboneNode): string {
  if (node.kind !== 'unit') return node.subtitle || node.title
  const status = node.status
  const errorCount = node.errorCount ?? 0
  const failedEdits = node.failedEditCount ?? 0
  const failedTargets = node.failedEditTargetCount ?? failedEdits
  const unconfirmed = node.unconfirmedEditCount ?? 0
  const confirmed = node.confirmedFileCount ?? node.fileCount ?? node.filesChanged?.length ?? 0
  const unresolvedToolReceipts=incompleteNonShellReceiptLine(node.tools,true)

  if (failedEdits > 0) return `修改失败 · 涉及 ${failedTargets || failedEdits} 个目标`
  if (unconfirmed > 0 && status !== 'failed' && status !== 'aborted') {
    return `修改结果未确认 · 涉及 ${unconfirmed} 个目标`
  }
  if (errorCount > 0) {
    const tail = status === 'failed' ? '未完成'
      : status === 'aborted' ? '已中止'
        : status === 'completed' ? '已继续'
          : (FISHBONE_STATUS_LABELS[status] ?? status)
    return `报错 ${errorCount} · ${tail}`
  }
  if (status === 'failed') return '执行失败 · 未完成'
  if (status === 'aborted') return '已中止'
  if (status === 'waiting_user') return '需要你确认 · 尚未完成'
  if (status === 'retrying') return '正在重试'
  if (status === 'thinking') return '进行中'
  if (status === 'waiting_tool') return '进行中 · 等待工具'
  if (status === 'waiting_background') return '进行中 · 后台执行'
  if (status === 'idle') return '等待开始'
  // Preserve specific errors and execution/approval states above; only the
  // generic success-by-count path is blocked by a missing/failed receipt.
  if(status==='completed'&&unresolvedToolReceipts){const shell=existingShellReceiptLine(node);return shell?shell+'；'+unresolvedToolReceipts:unresolvedToolReceipts}

  const stats = normalizedToolStats(node)
  const editOps = stats.edit ?? 0
  const hasEdit = editOps > 0 || (node.editTargetCount ?? 0) > 0 || confirmed > 0
  if (hasEdit) {
    if (confirmed > 0) return `修改成功 · ${confirmed} 个文件`
    if ((node.editTargetCount ?? 0) > 0) return `修改成功 · ${node.editTargetCount} 个目标`
    return '修改完成 · 未确认改动文件'
  }
  // Priority must follow what the fact title describes: tests/builds first,
  // then research (search/web), then reads, then subagent/ask, and only last
  // the fallback "command"/"other" buckets. A unit that reads files and also
  // runs shell commands is a read result, not "命令完成".
  // A read that also used a web helper is still a read; only fall back to web
  // when there is no read/search evidence at all.
  const pick = (['test', 'build', 'search', 'read', 'web', 'subagent', 'ask_user', 'command', 'other'] as const)
    .find((category) => (stats[category] ?? 0) > 0)
  switch (pick) {
    case 'test': case 'build': case 'command': return commandFactResult(node,pick)
    case 'search': return `搜索完成 · ${stats.search} 次`
    case 'read': return `读取成功 · ${readFileCount(node, stats.read ?? 1)} 个文件`
    case 'web': return `联网完成 · ${stats.web} 次`
    case 'subagent': return `子任务完成 · ${stats.subagent} 个`
    case 'ask_user': return '已询问用户'
    case 'other': return `工具完成 · ${stats.other} 次`
    default: break
  }
  if (node.factSummary) return node.factSummary
  return status === 'completed' ? '分析完成 · 未调用工具' : `状态 ${FISHBONE_STATUS_LABELS[status] ?? status}`
}

function errorReviewOf(node: FishboneNode): ErrorReviewItem[] {
  return Array.isArray(node.errorReview) ? node.errorReview : []
}

function errorFilterPresentation(items: ErrorReviewItem[], level: SummaryLevel): FishbonePresentation {
  const first = items[0]
  const extra = items.length > 1 ? [`另有 ${items.length - 1} 项`] : undefined
  const facts = extra ? [...extra] : undefined
  if (level === 'extreme') {
    return { title: first.title, ...(facts ? { facts } : {}) }
  }
  if (level === 'high') {
    return { title: first.title, subtitle: first.reason, ...(facts ? { facts } : {}) }
  }
  return {
    title: first.title,
    subtitle: first.reason,
    ...(facts ? { facts } : {}),
    meta: [first.meta],
  }
}

function subStepsFor(node: FishboneNode, factsOnly = false): string[] | undefined {
  const members = node.groupMembers
  if (!members || members.length < 2) return undefined
  // A member title is AI-authored unless we are in facts-only mode; an
  // unusable title falls back to that member's own deterministic fact title.
  const labels = members.map((m) =>
    (factsOnly ? '' : safeReceiptNarrative(m.title,node,m.nonShellReceiptChecked?!!m.nonShellReceiptSummary:undefined)) || safeNarrative(m.factTitle) || '').filter(Boolean)
  return labels.length > 0 ? labels.slice(0, 4) : undefined
}

/**
 * Presentation for one fishbone node at the requested density. Deterministic
 * and side-effect free. `factsOnly` always wins over AI layers; `!node.isAi`
 * drops to facts even in AI mode (unclassified / facts skeleton nodes).
 */
export function fishboneNodePresentation(
  node: FishboneNode,
  level: SummaryLevel,
  factsOnly = false,
  options: FishbonePresentationOptions = {},
): FishbonePresentation {
  // Synthetic frame nodes (start / waypoint / topic reset / goal) have no unit
  // facts. In extreme / facts-only they are title-only; otherwise keep their
  // short subtitle (waypoint recap / reset reason / goal status line).
  if (node.kind !== 'unit') {
    if (level === 'extreme' || factsOnly) return { title: node.title }
    const rawSubtitle = typeof node.subtitle === 'string' ? node.subtitle.trim() : ''
    // An old cached AI waypoint conclusion that fails display safety falls back
    // to the turn's local fact narrative; an absent subtitle stays absent.
    const subtitle = (rawSubtitle ? safeNodeNarrative(rawSubtitle, node) : '') || (rawSubtitle ? safeNarrative(node.factNarrative) : '')
    return { title: node.title, ...(subtitle ? { subtitle } : {}) }
  }

  if (options.errorFilter === true) {
    const review = errorReviewOf(node)
    if (review.length > 0) return errorFilterPresentation(review, level)
  }

  const factMode = !fishboneNodeUsesAiPresentation(node,factsOnly)
  const digest = toolDigestOf(node)
  const dur = durationText(node.durationMs)

  if (factMode) {
    // Never use the AI title in facts-only mode: if a hand-built node lacks
    // `factTitle`, fall back to a deterministic tool label or a neutral word.
    let title = node.factTitle || (!node.isAi ? node.title : '') || node.tools?.[0]?.label || '事实小步'
    if (level === 'extreme') return { title }
    const result = factResultLine(node)
    // Old bug: failed-edit facts put the same `修改失败 · 涉及 N 个目标` sentence
    // in title AND subtitle. Keep the legacy result line, but give a distinct
    // title from the structured error review when one exists.
    if (title === result) {
      const reviewTitle = errorReviewOf(node)[0]?.title
      if (reviewTitle && reviewTitle !== result) title = reviewTitle
    }
    const subtitle = result && result !== title ? result : undefined
    if (level === 'high') return { title, ...(subtitle ? { subtitle } : {}) }
    const facts = digest ? [`工具：${digest}`] : []
    const subSteps = level === 'low' ? subStepsFor(node,factsOnly||!node.isAi) : undefined
    return {
      title,
      ...(subtitle ? { subtitle } : {}),
      ...(subSteps ? { subSteps } : {}),
      ...(facts.length > 0 ? { facts } : {}),
      ...(dur ? { meta: [dur] } : {}),
    }
  }

  // AI mode. The title falls back to the fact title when AI did not supply one.
  // Every AI-authored string is display-checked; a rejected title uses the
  // next safe AI field and finally the deterministic fact title (never blank).
  const rawHigh = typeof node.highSummary === 'string' ? node.highSummary.trim() : ''
  const rawMedium = typeof node.mediumSummary === 'string' ? node.mediumSummary.trim() : ''
  const hadAiSummary = rawHigh !== '' || rawMedium !== ''
  // Old-cache prose that makes an unsupported extreme claim ("所有测试均已失败"
  // etc.) is rejected against this node's aggregate facts, exactly like leaky
  // or filler text, so the card falls back to its local fact narrative.
  const safeExtreme = safeReceiptNarrative(node.extremeTitle, node)
  const safeHigh = safeReceiptNarrative(rawHigh, node)
  const safeMedium = safeReceiptNarrative(rawMedium, node)
  const title = safeReceiptNarrative(node.title, node) || safeExtreme || safeHigh || safeMedium || fishboneTitleFallback(node)
  if (level === 'extreme') return { title: safeExtreme || title }

  // Deterministic local fact narrative: shown only when the cached AI prose is
  // unusable (a field existed but was rejected), so a card is never left with
  // an empty body when facts exist. A node with no AI summary keeps its old
  // compact shape instead of inventing a body.
  const pendingReceipt=fishboneNodeReceiptState(node)
  const factFallback = (pendingReceipt&&pendingReceipt!=='confirmed')||incompleteNonShellReceiptLine(node.tools,true)?factResultLine(node):hadAiSummary ? factNarrativeForFishboneNode(node) : ''
  const subtitle = safeMedium || safeHigh || factFallback

  const facts = level === 'medium' || level === 'low'
    ? (digest ? [`工具：${digest}`] : [])
    : []
  const meta = level === 'medium' || level === 'low'
    ? (dur ? [dur] : undefined)
    : undefined

  if (level === 'high') {
    const highSubtitle = safeHigh || safeMedium || factFallback
    return { title, ...(highSubtitle && highSubtitle !== title ? { subtitle: highSubtitle } : {}) }
  }
  if (level === 'medium') {
    return {
      title,
      ...(subtitle && subtitle !== title ? { subtitle } : {}),
      ...(facts.length > 0 ? { facts } : {}),
      ...(meta ? { meta } : {}),
    }
  }
  // low: short AI summary + short reason + short sub-step labels/digest. The
  // full outline and tool records are detail-only (never rendered on canvas).
  const subSteps = subStepsFor(node, false)
  const reason = safeReceiptNarrative(node.roleReason, node)
  return {
    title,
    ...(subtitle && subtitle !== title ? { subtitle } : {}),
    ...(subSteps ? { subSteps } : {}),
    ...(facts.length > 0 ? { facts } : {}),
    ...(reason ? { reason } : {}),
    ...(meta ? { meta } : {}),
  }
}

/**
 * Dedicated 报错排查 presentation for the error filter. Equivalent to
 * `fishboneNodePresentation(node, level, factsOnly, { errorFilter: true })`.
 */
export function fishboneErrorPresentation(node: FishboneNode, level: SummaryLevel, factsOnly = false): FishbonePresentation {
  return fishboneNodePresentation(node, level, factsOnly, { errorFilter: true })
}

/**
 * Complete content for the inspector / evidence drawer. Never rendered as the
 * canvas card body. `factsOnly` strips every AI-authored text (title,
 * summary, bullets, reason, member AI titles) while keeping deterministic
 * facts and the full tool list.
 */
export function fishboneNodeDetail(node: FishboneNode, level: SummaryLevel = 'low', factsOnly = false): FishboneDetail {
  const dur = durationText(node.durationMs)
  const meta: string[] = []
  if (dur) meta.push(dur)
  if (node.kind !== 'unit') {
    const facts: string[] = []
    const statusLabel = FISHBONE_STATUS_LABELS[node.status] ?? node.status
    if (node.kind !== 'start') facts.push(`状态 ${statusLabel}`)
    // Coverage seq stays in the structured `coverage` field for diagnostics;
    // the visible detail no longer prints a per-card watermark.
    const rawSubtitle = typeof node.subtitle === 'string' ? node.subtitle.trim() : ''
    // Facts-only waypoint subtitles are deterministic stats lines and stay
    // visible; an AI subtitle that fails safety falls back to local turn facts.
    const subtitle = (rawSubtitle ? safeNodeNarrative(rawSubtitle, node) : '')
      || (rawSubtitle ? safeNarrative(node.factNarrative) : '')
    const nodeTitle = safeNodeNarrative(node.title, node) || fishboneTitleFallback(node)
    return {
      title: nodeTitle,
      ...(subtitle ? { subtitle } : {}),
      bullets: [],
      tools: [],
      facts,
      meta,
      ...(node.coveredSeq !== undefined ? { coverage: node.coveredSeq } : {}),
    }
  }
  const receiptState=fishboneNodeReceiptState(node)
  const unresolvedToolReceipts=incompleteNonShellReceiptLine(node.tools)
  const nonShellIssues=incompleteNonShellReceiptLine(node.tools,true)
  const projectedFailure=(node.tools??[]).some(t=>t.operationReceiptState==='failed')
  const useAi = fishboneNodeUsesAiPresentation(node,factsOnly)
  const hadAiSummary = ((node.highSummary ?? '') + (node.mediumSummary ?? '')).trim() !== ''
  const title = useAi
    ? (safeReceiptNarrative(node.title, node) || safeReceiptNarrative(node.extremeTitle, node) || safeReceiptNarrative(node.highSummary, node)
      || safeReceiptNarrative(node.mediumSummary, node) || fishboneTitleFallback(node))
    : (node.factTitle || node.tools?.[0]?.label || '事实小步')
  const subtitle = useAi
    ? (safeReceiptNarrative(node.mediumSummary, node) || safeReceiptNarrative(node.highSummary, node) || ((receiptState&&receiptState!=='confirmed')||nonShellIssues?factResultLine(node):hadAiSummary ? factNarrativeForFishboneNode(node) : ''))
    : factResultLine(node)
  const bullets = useAi ? nodeAiList(node.lowPoints, node).map(x=>safeReceiptNarrative(x,node)).filter(Boolean) : []
  const tools = (node.tools ?? []).map((t) => ({ ...t }))
  const reason = useAi ? (safeReceiptNarrative(node.roleReason, node) || undefined) : undefined
  const digest = toolDigestOf(node)
  const facts: string[] = []
  const hasFault = projectedFailure || (node.errorCount ?? 0) > 0 || (node.failedEditCount ?? 0) > 0 || (node.unconfirmedEditCount ?? 0) > 0
  if (node.status==='completed'&&unresolvedToolReceipts) {
    facts.push('步骤已结束，仍有工具结果未确认')
    if(hasFault)facts.push('步骤已结束（有报错，见下方结果）')
  } else if (node.status==='completed'&&receiptState) {
    facts.push(`回执：${commandReceiptStatusZh(receiptState)}`)
    if(hasFault)facts.push('步骤已结束（有报错，见下方结果）')
  } else if (node.status === 'completed' && hasFault) facts.push('步骤已结束（有报错，见下方结果）')
  else facts.push(`状态 ${FISHBONE_STATUS_LABELS[node.status] ?? node.status}`)
  if(nonShellIssues&&!subtitle?.includes(nonShellIssues))facts.push(nonShellIssues)
  if(nonShellIssues){const shell=existingShellReceiptLine(node);if(shell&&!subtitle?.includes(shell))facts.push(shell)}
  if (node.waitingUser) facts.push('当前：等待你确认')
  if (node.hadUserWait) facts.push('曾请求确认')
  if ((node.errorCount ?? 0) > 0) facts.push(`报错 ${node.errorCount} 次`)
  if ((node.failedEditCount ?? 0) > 0) {
    facts.push(`修改失败 · 涉及 ${node.failedEditTargetCount || node.failedEditCount} 个目标`)
  }
  if ((node.unconfirmedEditCount ?? 0) > 0) facts.push(`修改结果未确认 · 涉及 ${node.unconfirmedEditCount} 个目标`)
  const confirmed = node.confirmedFileCount ?? node.fileCount ?? node.filesChanged?.length ?? 0
  if (confirmed > 0) facts.push(`确认改动 ${confirmed} 个文件`)
  else if ((node.editTargetCount ?? 0) > 0 || (node.failedEditCount ?? 0) > 0) facts.push('确认改动 0 个文件')
  if (node.isGroup && node.unitIds.length > 1) facts.push(`含 ${node.unitIds.length} 小步`)
  const review = errorReviewOf(node)
  if (review.length > 0) {
    if (node.errorReviewHeading) facts.push(node.errorReviewHeading)
    for (const item of review) facts.push(`${item.title}：${item.reason}（${item.recoveryText}）`)
  }
  if (digest) facts.push(`工具：${digest}`)
  const members: FishboneDetailMember[] | undefined = node.groupMembers?.length
    ? node.groupMembers.map((m) => ({
      unitId: m.unitId,
      title: useAi ? (safeReceiptNarrative(m.title, node,m.nonShellReceiptChecked?!!m.nonShellReceiptSummary:undefined) || safeNarrative(m.factTitle) || m.factTitle) : m.factTitle,
      factTitle: m.factTitle,
      status: m.status,
      statusLabel: m.status==='completed'&&m.nonShellUnresolvedSummary
        ? ((m.errorCount>0||m.failedEditCount>0)?`步骤已结束 · 有报错；${m.nonShellUnresolvedSummary}`:m.nonShellUnresolvedSummary)
        : m.status==='completed'&&m.commandReceiptState?commandReceiptStatusZh(m.commandReceiptState):m.errorCount > 0 || m.failedEditCount > 0
        ? `${FISHBONE_STATUS_LABELS[m.status] ?? m.status} · 有报错`
        : m.status==='completed'&&m.nonShellReceiptSummary?m.nonShellReceiptSummary:(FISHBONE_STATUS_LABELS[m.status] ?? m.status),
      errorCount: m.errorCount,
      failedEditCount: m.failedEditCount,
      hadUserWait: m.hadUserWait,
      waitingUser: m.waitingUser,
      ...(m.coveredSeq !== undefined ? { coveredSeq: m.coveredSeq } : {}),
    }))
    : undefined
  return {
    title,
    ...(subtitle ? { subtitle } : {}),
    bullets,
    tools,
    ...(reason ? { reason } : {}),
    facts,
    meta,
    ...(node.coveredSeq !== undefined ? { coverage: node.coveredSeq } : {}),
    ...(members ? { members } : {}),
    ...(review.length > 0 ? { errorReview: review.map((item) => ({
      ...item,
      ...(item.aiHint ? { aiHint: safeNarrative(item.aiHint) || undefined } : {}),
      evidenceToolCallIds: [...item.evidenceToolCallIds],
    })) } : {}),
    ...(node.errorReviewHeading ? { errorReviewHeading: node.errorReviewHeading } : {}),
  }
}

/**
 * Shared level/facts visibility used by both the filter and the folded-branch
 * counters. `factsOnly` keeps every fact step; nodes without an AI
 * interpretation (and `unclassified` ones) are never demoted by AI-only
 * levels. `medium` / `low` keep everything.
 */
export function isFishboneNodeVisibleAtLevel(node: FishboneNode, level: SummaryLevel, factsOnly: boolean): boolean {
  if (factsOnly) return true
  if (node.kind !== 'unit') return true
  // No AI interpretation yet (or no AI at all): deterministic fact trunk stays
  // visible at every level; never guess main/branch roles.
  if (!node.isAi || node.role === 'unclassified') return true
  const branch = node.isBranch || isBranchRoleName(node.role)
  if (level === 'medium' || level === 'low') return true
  if (level === 'extreme') {
    // Milestones only: trunk spine units; every branch is folded.
    return !branch && node.role === 'spine'
  }
  // high: keep spine/trunk + support + detour; fold ruled_out and error-free
  // tangent. Any branch carrying a real structured error stays visible so it
  // can be noticed without switching filters.
  if (branch) {
    if (nodeHasStructuredError(node)) return true
    return node.role !== 'ruled_out' && node.role !== 'tangent'
  }
  return node.role === 'spine'
}

function isBranchRoleName(role: FishboneNodeRole | string): boolean {
  return role === 'support' || role === 'ruled_out' || role === 'detour' || role === 'tangent'
}

/** Structured error signal: tool errors and/or failed structured edits. */
export function nodeHasStructuredError(node: FishboneNode): boolean {
  return (node.errorCount ?? 0) > 0
    || (node.failedEditCount ?? 0) > 0
    || (node.unconfirmedEditCount ?? 0) > 0
    || (node.errorReviewCounts?.errorCount ?? 0) > 0
    || (node.errorReview?.length ?? 0) > 0
    || node.hasHistoricalError === true
}

export interface FoldedBranchCounts {
  /** Hidden direct `ruled_out` branches. */
  ruledOut: number
  /** Hidden direct `tangent` branches. */
  tangent: number
  /** Hidden direct branches of any other role (support/detour at extreme). */
  other: number
  /** All hidden direct branches. */
  total: number
  /** Hidden branches that carry a structured error (so folding never hides it silently). */
  errorCount: number
  hiddenIds: string[]
}

/**
 * Count direct branches hidden by the current level/filter. AI mode only:
 * facts-only and medium/low never fold. `visibleIds` must be the ids produced
 * by the active filter.
 */
export function foldedBranchCounts(
  node: FishboneNode,
  byId: ReadonlyMap<string, FishboneNode>,
  visibleIds: ReadonlySet<string>,
  level: SummaryLevel,
  factsOnly: boolean,
): FoldedBranchCounts {
  const empty: FoldedBranchCounts = { ruledOut: 0, tangent: 0, other: 0, total: 0, errorCount: 0, hiddenIds: [] }
  if (factsOnly || level === 'medium' || level === 'low') return empty
  const out: FoldedBranchCounts = { ...empty, hiddenIds: [] }
  for (const id of node.childrenIds) {
    const child = byId.get(id)
    if (!child || visibleIds.has(id)) continue
    if (!child.isBranch && !isBranchRoleName(child.role)) continue
    out.total += 1
    out.hiddenIds.push(id)
    if (nodeHasStructuredError(child)) out.errorCount += 1
    if (child.role === 'ruled_out') out.ruledOut += 1
    else if (child.role === 'tangent') out.tangent += 1
    else out.other += 1
  }
  return out
}

/**
 * Count "ruled_out" branches folded into a trunk node at the current density.
 * Matches the filter: high/extreme hold back ruled_out (unless it carries a
 * structured error, which stays visible); medium/low and facts-only never
 * fold. Kept for existing callers; prefer `foldedBranchCounts` for totals.
 */
export function foldedRuledOutCount(
  node: FishboneNode,
  byId: ReadonlyMap<string, FishboneNode>,
  visibleIds: ReadonlySet<string>,
  level: SummaryLevel,
  factsOnly: boolean,
): number {
  return foldedBranchCounts(node, byId, visibleIds, level, factsOnly).ruledOut
}

export function branchGlyph(role: FishboneNodeRole | string): string {
  switch (role) {
    case 'ruled_out': return '✓'
    case 'detour': return '×'
    case 'tangent': return '┊'
    case 'support': return '├'
    default: return '├'
  }
}

export function branchFlag(role: FishboneNodeRole | string): string {
  switch (role) {
    case 'support': return '辅助推进'
    case 'ruled_out': return '✓ 已排除'
    case 'detour': return '× 绕路'
    case 'tangent': return '┊ 旁支'
    default: return ''
  }
}

export interface FishboneJumpTarget {
  callId?: string
  turn: number
  step?: number
  seq?: number
}

/**
 * Where "跳回聊天" should land for a selected node. Unit nodes resolve the
 * first tool step when possible; waypoint / topic_reset / goal (no unitIds)
 * fall back to the node's turnIndex so they can still jump.
 */
export function fishboneJumpTarget(node: FishboneNode, journey: SessionJourney): FishboneJumpTarget {
  const turn = node.turnIndex > 0 ? node.turnIndex : 1
  let step: number | undefined
  if (node.kind === 'unit') {
    const turnData = journey.turns.find((t) => t.turnIndex === node.turnIndex)
    const unit = turnData?.units.find((u) => node.unitIds.includes(u.unitId))
      ?? turnData?.units.find((u) => u.unitId === node.id)
    if (unit) {
      // Only a single-call node has one unambiguous chat destination.
      const only=node.unitIds.length===1&&unit.tools?.length===1?unit.tools[0]:undefined
      if(only?.toolCallId&&only.sessionId===journey.sessionId&&only.turnId===turnData?.turnId){
        const match=/:s(\d+)$/.exec(only.stepId)
        return {turn,callId:only.toolCallId,seq:only.seq,...(match?{step:Number(match[1])}:{})}
      }
      for (const tool of unit.tools ?? []) {
        const m = /:s(\d+)$/.exec(tool.stepId ?? '')
        if (m) { step = Number(m[1]); break }
      }
      if (step === undefined) {
        for (const sid of unit.stepIds ?? []) {
          const m = /:s(\d+)$/.exec(sid)
          if (m) { step = Number(m[1]); break }
        }
      }
    }
  }
  return {
    turn,
    ...(step !== undefined ? { step } : {}),
    ...(node.coveredSeq !== undefined ? { seq: node.coveredSeq } : {}),
  }
}
