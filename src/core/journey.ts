import {storyNoteText,scopedStoryNote} from './semanticNoteProof.ts'
import {linkedPublicCall} from './publicReceiptScope.ts'
import {MemberIndex} from './coordination.ts'
import {PresentedMaterials} from './presentedMaterials.ts'
import {safeSemanticText,type SemanticPublicNote} from './summarizer/semanticTypes.ts'
import {wholeStageUpdate,scopedStageNote,generationNoteText,scopedGenerationNote,scopedSourceNote,type SourceNote} from './semanticNoteProof.ts'
import {FactPrefix,stampCacheSnapshot} from './cacheWitness.ts'
import {isIssuePlaceholder,factScopeForUnit,combineFactScopes,validateCachedUnitInterpretation,qualityText,supportsCritical,supportsRole,unsupportedExplanation} from './summarizer/textQuality.ts'
import type {
  AiSummaryPatch, AiUnitSummary, ApprovalState, CachedJourney, FinalAnswerFact, FinalReplyDigest, IntentUnit, ProcessAlert, RetryInfo, RoleRevision,
  RemainingWorkFact, RunStatus, SessionJourney, SummaryProvenance, SummaryUsageStats, ToolActivity, ToolCommandReceipt, TurnJourney, UnitBranchRole, WaypointSummary,
} from './types.ts'
import { PROMPT_VERSION, SCHEMA_VERSION, resolveTurnOutcome } from './types.ts'
import {
  attachToolRecoveryIdentity, getToolRecoveryIdentity, getToolExplicitRetryRefs, basename, classifyTool, copyToolRecoveryMeta, extractExplicitRetryRefs, factTitleForTools, digestRecoveryText,
  formatDuration, parseArguments, persistedToolOutcome, resolveEditResult, statusForToolBatch, uniquePaths,
} from './facts.ts'
import {
  MAX_STEPS_PER_UNIT, REPEATED_EDIT_THRESHOLD, isExplicitPhase, phaseFamily,
  shouldSplitOnDuration, shouldSplitOnPhase, splitReasonBeforeStep,
} from './grouping.ts'
import { computeAlerts, pickPrimaryAlert } from './alerts.ts'
import { redactSecrets, sanitizeBrief, truncateChars } from './redact.ts'
import { attachTurnRecoveryFacts, turnRecoveryEntries } from './liveView.ts'
import { observedResult, searchReceipt } from './summarizer/observations.ts'
import {bindNodeSpec,takeNodeSpec,revokeNodeSpec} from './summarizer/nodeSpecReceipt.ts'
import { captureCommandReceipt,receiptClaim } from './summarizer/receiptFacts.ts'
import {ownValue,publicBoundary,publicPart,publicUserInput,publicToolCall,resultMetadata,projectToolResult,publicAssistant,publicReplyDigest,stripLocalPathLinks} from './publicReceiptScope.ts'
import {containsPrivateTargetText,isPrivatePlaceholder,isPrivateTargetPath,scrubPrivateTargetsText} from './privateTarget.ts'

const TERMINAL: ReadonlySet<RunStatus> = new Set(['completed', 'failed', 'aborted', 'idle'])

interface BackgroundJob { jobId: string; callId?: string; startedAt: number; settled: boolean; turnId?: string; terminalApplied?: boolean }
interface ActiveApproval { id: string; toolName?: string; since: number }
/** Minimal local audit record: survives pending deletion and is linked to a tool only by exact callId. */
interface ApprovalRecord {
  id: string; toolName: string; callId?: string; asked: boolean
  askedSeq?: number; decidedSeq?: number; outcome?: ApprovalState; decisionCount?: number
}
const approvalOutcomeOf=(data:Record<string,any>):ApprovalState=>{
  const raw=data.outcome??data.decision?.kind??data.decision??(typeof data.approved==='boolean'?(data.approved?'allowed-once':'rejected'):undefined)
  return raw==='allowed-once'||raw==='rejected'||raw==='cancelled'||raw==='unavailable'?raw:'unknown'
}

function textOfContent(content: unknown): string {
  if (!Array.isArray(content)) return ''
  let out = ''
  for (const block of content) {
    if (block && typeof block === 'object' && (block as { type?: string }).type === 'text' && (block as any).hidden!==true && (block as any).visibility===undefined && (block as any).channel===undefined && typeof (block as { text?: unknown }).text === 'string') {
      out += (out ? '\n' : '') + (block as { text: string }).text
    }
  }
  return out
}

function makeZeroUsage() {
  return {
    callCount: 0, cacheHitCount: 0, failedCount: 0, tokenSource: 'estimated' as const,
    inputTokens: 0, outputTokens: 0,
  }
}

/** A legacy cache is not an authority for raw error text or arbitrary extended metadata.
 * Retain numeric counters only; the current run records its own current error. Do not rewrite old disk history.
 */
function cachedUsage(raw:CachedJourney['usage']):SummaryUsageStats{
  const out:SummaryUsageStats=makeZeroUsage()
  if(!raw||typeof raw!=='object')return out
  for(const k of ['callCount','cacheHitCount','failedCount','inputTokens','outputTokens','lastCallDurationMs'] as const){
    const v=raw[k];if(typeof v==='number'&&Number.isSafeInteger(v)&&v>=0)out[k]=v
  }
  if(raw.tokenSource==='actual')out.tokenSource='actual'
  return out
}

function makeTurn(turnId: string, index: number, startedAt: number): TurnJourney {
  return {
    turnId, turnIndex: index, userPromptBrief: '', startedAt, isTopicReset: false,
    units: [], fileEditCounts: {}, consecutiveErrorCount: 0,
    stats: {
      durationMs: 0, stepCount: 0, toolCount: 0, errorCount: 0, retryCount: 0,
      ruledOutCount: 0, detourCount: 0, tangentCount: 0, repeatedEditCount: 0,
      editFailureCount: 0, confirmedEditCount: 0,
    },
  }
}

/**
 * A unit whose edit facts are failed or unconfirmed must not adopt old cached
 * AI prose: that prose may describe a failed write as a successful edit.
 */
function hasUnsafeEditFacts(unit: IntentUnit): boolean {
  return (unit.editFailureCount ?? 0) > 0 ||
    (unit.failedEditTargets?.length ?? 0) > 0 ||
    (unit.unconfirmedEditTargets?.length ?? 0) > 0
}

// Snapshot records are acyclic JSON data. Avoid a second multi-megabyte
// JSON string just before HTTP serialization. Preserve the wire rules:
// omit undefined, copy shared occurrences and exclude private metadata.
function detachedValue(x:any):any {
  if(x===null||typeof x==='string'||typeof x==='boolean')return x
  if(typeof x==='number')return Number.isFinite(x)?x||0:null
  if(typeof x!=='object')return typeof x==='bigint'?clone(x):undefined
  if(typeof x.toJSON==='function')return clone(x)
  if(Array.isArray(x)){
    const a=new Array(x.length)
    for(let i=0;i<x.length;i++)a[i]=detachedValue(x[i])??null
    return a
  }
  const proto=Object.getPrototypeOf(x)
  if(proto!==Object.prototype&&proto!==null)return clone(x)
  const out:Record<string,unknown>={}
  for(const key of Object.keys(x)){
    const v=detachedValue(x[key])
    if(v===undefined)continue
    if(key==='__proto__')Object.defineProperty(out,key,{value:v,enumerable:true,writable:true,configurable:true})
    else out[key]=v
  }
  return out
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * A9: hidden recovery metadata lives in a WeakMap keyed by the live
 * ToolActivity object, so the JSON clone used for snapshots must explicitly
 * carry it to the cloned tool records. It stays non-enumerable/non-serialized.
 */
function carryRecoveryMetadata(source: SessionJourney, target: SessionJourney): void {
  const sourceTurns = source.turns ?? []
  const targetTurns = target.turns ?? []
  for (let ti = 0; ti < sourceTurns.length && ti < targetTurns.length; ti++) {
    const sourceUnits = sourceTurns[ti].units ?? []
    const targetUnits = targetTurns[ti].units ?? []
    for (let ui = 0; ui < sourceUnits.length && ui < targetUnits.length; ui++) {
      const sourceTools = sourceUnits[ui].tools ?? []
      const targetTools = targetUnits[ui].tools ?? []
      const byCallId = new Map(targetTools.map((tool) => [tool.toolCallId, tool]))
      for (let i = 0; i < sourceTools.length; i++) {
        const sourceTool = sourceTools[i]
        const targetTool = byCallId.get(sourceTool.toolCallId) ?? targetTools[i]
        copyToolRecoveryMeta(sourceTool, targetTool)
      }
    }
  }
}

function shortTitle(text: string, max: number): string {
  return truncateChars(redactSecrets(text).replace(/\s+/g, ' ').trim(), max).text
}

function editTargetLabel(paths: string[]): string {
  return paths.length > 1
    ? `${basename(paths[0])} 等 ${paths.length} 个目标`
    : basename(paths[0] ?? '')
}

/**
 * Independent remaining-work fact used by prompts and exports. It is derived
 * from evidence (open tools/blockers, unresolved failed edits/errors,
 * unconfirmed edits, real openIssues, an active turn) and is NEVER `!present`.
 * No evidence -> `unknown` (never asserts `none` or invents a count).
 */
function deriveRemainingWork(
  turn: TurnJourney,
  options: {
    active?: boolean
    activeStatus?: RunStatus
    blockers?: string[]
    issues?: string[]
  } = {},
): RemainingWorkFact {
  const items: string[] = []
  const basis = new Set<string>()
  const tools = turn.units.flatMap((u) => u.tools ?? [])
  for (const tool of tools) {
    if (tool.endedAt === undefined) {
      items.push(`工具尚未返回：${tool.actionLabelZh}`)
      basis.add('open_tool')
    }
  }
  for (const b of options.blockers ?? []) {
    if (typeof b === 'string' && b.trim()) {
      items.push(b.trim())
      basis.add('blocker')
    }
  }
  for (const { unit, unitItems } of turnRecoveryEntries(turn)) {
    for (const item of unitItems) {
      if (item.recovered) continue
      if (item.kind === 'failed_edit') {
        // An edit still awaiting a receipt shares this historical enum but is not a failure.
        if(item.editTargetOutcome==='unconfirmed') continue
        const target = item.target ? basename(item.target) : editTargetLabel(unit.failedEditTargets ?? [])
        items.push(`修改失败：${target || unit.factTitle}`)
        basis.add('failed_edit')
      } else {
        const tool = item.errorToolCallId ? tools.find((t) => t.toolCallId === item.errorToolCallId) : undefined
        const label = tool?.actionLabelZh || (item.target ? basename(item.target) : '') || unit.factTitle
        if (tool?.intentCategory === 'test' || /测试|test/i.test(`${tool?.actionLabelZh ?? ''} ${unit.factTitle}`)) {
          items.push(`测试未通过：${label}`)
          basis.add('failed_test')
        } else {
          items.push(`工具报错待核查：${label}`)
          basis.add('tool_error')
        }
      }
    }
    const unconfirmed = uniquePaths((unit.unconfirmedEditTargets ?? []).filter((p) => !(unit.failedEditTargets ?? []).includes(p)))
    if (unconfirmed.length > 0) {
      items.push(`修改结果待确认：${editTargetLabel(unconfirmed)}`)
      basis.add('unconfirmed_edit')
    }
  }
  for (const issue of options.issues ?? []) {
    if (typeof issue === 'string' && issue.trim()) {
      items.push(issue.trim())
      basis.add('open_issues')
    }
  }
  if (options.active === true) {
    if (options.activeStatus === 'waiting_user' && !items.includes('等待用户确认')) {
      items.push('等待用户确认')
      basis.add('blocker')
    } else if (options.activeStatus === 'retrying' && !items.some((x) => x.includes('重试'))) {
      items.push('模型连接重试中')
      basis.add('blocker')
    } else if (options.activeStatus === 'waiting_background' && !items.some((x) => x.includes('后台'))) {
      items.push('后台任务尚未结束')
      basis.add('blocker')
    } else if (items.length === 0) {
      items.push('本轮尚未结束，最终结果待确认')
      basis.add('active')
    }
  }
  const deduped = Array.from(new Set(items.filter((x) => x.length > 0)))
  return {
    state: deduped.length > 0 ? 'known' : 'unknown',
    items: deduped.slice(0, 8),
    ...(basis.size > 0 ? { basis: Array.from(basis) } : {}),
  }
}

/** Real remaining-work clauses from openIssues (missing-output assertions excluded). */
export function realRemainingIssueItems(issues: readonly string[] | undefined): string[] {
  const out: string[] = []
  for (const raw of issues ?? []) {
    if (typeof raw !== 'string') continue
    const item = raw.trim()
    if (!item) continue
    if (isMissingOutputClaim(item)) continue
    const clauses = splitIssueClauses(item)
    if (clauses.length <= 1) {
      if (isRealWorkClause(item) || !RX_UNCERTAIN_SCOPE.test(item)) out.push(item)
      continue
    }
    const realClauses = clauses
      .filter((c) => !isMissingOutputClaim(c) && isRealWorkClause(c))
      .map((c) => normalizeClause(c))
      .filter(Boolean)
    if (realClauses.length > 0) out.push(...realClauses)
    else if (isRealWorkClause(item)) out.push(item)
  }
  return out
}

/** Concatenate only visible `text` blocks; reasoning, tool-call and tool-result blocks are excluded. */
function visibleTextOfContent(content: unknown): string {
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (block && typeof block === 'object' && (block as { type?: string }).type === 'text' && (block as any).hidden!==true && (block as any).visibility===undefined && (block as any).channel===undefined && typeof (block as { text?: unknown }).text === 'string') {
      const text = (block as { text: string }).text.trim()
      if (text&&!/<\s*\/?\s*(?:think|analysis|reasoning)\b/i.test(text)) parts.push(text)
    }
  }
  return parts.join('\n')
}

const TOOL_CALL_BLOCK_TYPES = new Set(['tool-call', 'tool_use', 'tool_call', 'toolCall'])

/** Real logs use `{type:'tool-call'}` blocks; also tolerate provider-shaped tool-call fields. */
function hasToolCallContent(content: unknown, message?: any): boolean {
  if (Array.isArray(content)) {
    for (const block of content) {
      if (block && typeof block === 'object' && TOOL_CALL_BLOCK_TYPES.has(String((block as { type?: unknown }).type ?? ''))) return true
    }
  }
  if (Array.isArray(message?.toolCalls) && message.toolCalls.length > 0) return true
  if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) return true
  return false
}

// ---------------------------------------------------------------------------
// Final-answer fact -> openIssues sanitizer
// ---------------------------------------------------------------------------

const ZH_MISSING_BEFORE = '(?:尚未见|尚未看到|尚未发现|尚未|还未|还没有|没有|没见|没看到|没给出|没输出|没提供|没发现|没记录|未给出|未输出|未提供|未见|未看到|未发现|未呈现|未展示|未记录|未交付|未回复|未答复|未回答|未总结|未覆盖|未能给出|未能输出|未能提供|未能看到|无法给出|无法输出|无法提供|无法看到|看不到|缺少|缺乏|缺失|不存在|尚无|暂无)'
const ZH_MISSING_AFTER = '(?:尚未见|尚未看到|尚未发现|尚未到达|尚未出现|尚未生成|尚未产生|尚未形成|尚未给出|尚未输出|尚未提供|尚未完成|尚未撰写|尚未编写|未到达|未出现|未生成|未产生|未形成|未产出|未交付|未回复|未答复|未回答|未总结|未覆盖|未被覆盖|未被解读|未解读|未见|未给出|未输出|未提供|未发现|未记录|未呈现|未展示|缺失|缺乏|缺少|不存在|没有出现|没有给出|没有输出|没有提供|没有生成|没有产生|没有形成|没有到达|没有明确|没有了|看不到|不可见|尚无|暂无|未撰写|未编写)'
const ZH_STRONG_NOUN = [
  '最终(?:的)?(?:总结|小结|汇总|结论|答复|回答|回复|输出|说明|交代|答案|交付说明|结果说明|总结说明|用途说明)',
  '(?:各|所有|全部|七个|7\\s*个)?文件(?:用途)?(?:的)?[^，。；！？\\n]{0,14}(?:总结|说明|汇总|结论|答复|输出)',
  '(?:100|一百)\\s*字(?:内|以内|左右)?(?:的)?[^，。；！？\\n]{0,10}(?:总结|说明|汇总|结论|答复|输出)',
  '(?:各文件用途|文件用途|用途)(?:的)?(?:总结|说明|汇总|结论|答复|输出)',
  '(?:总结|小结|汇总|结论|答复|回答|回复|答案|交代|输出证据)',
].join('|')
const RX_MISSING_BEFORE_NOUN = new RegExp(`(?:${ZH_MISSING_BEFORE})[^，。；！？\\n]{0,32}(?:${ZH_STRONG_NOUN})`)
const RX_NOUN_BEFORE_MISSING = new RegExp(`(?:${ZH_STRONG_NOUN})[^，。；！？\\n]{0,16}(?:${ZH_MISSING_AFTER})`)
const RX_BARE_OUTPUT_MISSING = new RegExp(`(?:${ZH_MISSING_BEFORE})[^，。；！？\\n]{0,16}输出(?:证据|结果|内容|总结|说明|答复|结论)?`)
const RX_BARE_OUTPUT_AFTER = /输出(?:证据|结论|总结|答复)?[^，。；！？\n]{0,8}(?:尚未见|未见|未给出|未输出|未提供|缺失|缺乏|缺少|不存在)/
const RX_BARE_EXPLAIN_MISSING = new RegExp(`(?:${ZH_MISSING_BEFORE})[^，。；！？\\n]{0,16}说明`)
const RX_BARE_EXPLAIN_AFTER = /说明[^，。；！？\n]{0,8}(?:尚未见|未见|未给出|未输出|未提供|缺失|缺乏|缺少|不存在|没有出现|尚无|暂无)/
const RX_TOOL_OUTPUT_CTX = /(?:工具|命令|测试|终端|脚本|日志|stdout|stderr|报错|错误|运行|构建|编译|执行|控制台|安装)[^，。；！？\n]{0,10}输出/
const RX_FINAL_CTX = /(?:最终|最后|结尾|交付|答复|回复|回答|总结|小结|汇总|结论|用途|要求|100\s*字|百字|验收)/
const RX_DOCS_EXPLAIN_CTX = /(?:README|readme|文档|代码|注释|错误|报错|原因|用法|安装|使用|接口|函数|配置|字段|参数)[^，。；！？\n]{0,4}说明|说明(?:文档|文件|书)/
const RX_FINAL_OUTPUT_CTX = /(?:最终|最后|答复|回复|回答|总结|小结|汇总|结论)(?:的)?[^，。；！？\n]{0,6}输出/
const EN_MISSING_BEFORE = '(?:no|not|never|without|missing|lacking|absent|none|failed\\s+to\\s+(?:provide|give|output|produce|show))'
const EN_OUTPUT_NOUN = '(?:(?:final\\s+)?(?:answer|reply|response|summary|conclusion|write-?up)|(?:final\\s+)?output(?:\\s+evidence)?)'
const RX_EN_BEFORE = new RegExp(`(?:${EN_MISSING_BEFORE})[^.;\\n]{0,32}(?:${EN_OUTPUT_NOUN})`, 'i')
const RX_EN_AFTER = new RegExp(`(?:${EN_OUTPUT_NOUN})[^.;\\n]{0,20}(?:is|was|are|were)?\\s*(?:not\\s+(?:yet\\s+)?(?:seen|provided|given|shown|output|present|included|available|found|delivered|produced)|missing|absent|unavailable|never\\s+(?:provided|given|shown|output|delivered|seen)|pending)`, 'i')
const RX_STANDALONE_REPLY = /^(?:尚未|还未|没有|没|未)(?:回复|答复|回答|响应)(?:用户|对方)?[。.!！]?$/
const RX_EN_TOOL_OUTPUT = /(?:test|command|tool|shell|stdout|stderr|build|script|console|terminal|runner|error)s?[^.;\n]{0,10}output/i
const RX_EN_FINAL_CTX = /\b(?:final|reply|answer|response|summary|conclusion|deliverable|requirement|write-?up)\b/i

// ---------------------------------------------------------------------------
// A3: independent clause analysis for compound openIssues.
// A missing-output claim is only removable by itself; real work clauses inside
// the same sentence must survive verbatim (or as their independent clause).
// ---------------------------------------------------------------------------

const REAL_WORK_NOUN_ZH = '(?:回归测试|集成测试|单元测试|测试用例|测试|验收|构建|编译|类型检查|检查|校验|核验|验证|README|readme|文档|报告|代码|配置|依赖|安装|部署|要求|需求|边界|分支|参数|行为|功能|接口|页面|样式|脚本|命令|补丁|修改|编辑|提交|测试结果)'
const REAL_WORK_NEG_ZH = '(?:尚未运行|未运行|尚未执行|未执行|尚未通过|未通过|未更新|尚未更新|未附|尚未附|未包含|尚未包含|未说明|尚未说明|未核验|尚未核验|未验证|尚未验证|未满足|尚未满足|未覆盖|尚未覆盖|未完成|尚未完成|未检查|尚未检查|未测试|尚未测试|未改|未写|未补|未添加|未删除|未修复|未给出|尚未给出|未提供|尚未提供|未交付|尚未交付|未提交|尚未提交|失败|报错|错误|缺少|缺乏|待确认|待核实|待补|待核查|没有运行|没有执行|没有更新|没有附|没有包含|没有说明|没有核验|没有验证|没有满足|没有覆盖|没有完成|没有给出|没有提供)'
const RX_REAL_ZH_BEFORE = new RegExp(`${REAL_WORK_NEG_ZH}[^，。；;！？\\n]{0,12}${REAL_WORK_NOUN_ZH}`)
const RX_REAL_ZH_AFTER = new RegExp(`${REAL_WORK_NOUN_ZH}[^，。；;！？\\n]{0,10}${REAL_WORK_NEG_ZH}`)
const REAL_WORK_NOUN_EN = '(?:regression\\s+tests?|unit\\s+tests?|integration\\s+tests?|tests?|test\\s+suite|build|compile|typecheck|lint|readme|docs?|documentation|report|files?|code|config|dependencies|requirements?|criteria|acceptance|checks?|edits?|patch)'
const REAL_WORK_NEG_EN = "(?:not\\s+(?:yet\\s+)?(?:been\\s+)?(?:run|executed|passed|updated|attached|included|explained|verified|checked|met|covered|completed|fixed|added|removed|written)|failed|failing|unrun|missing|pending|never\\s+(?:run|executed|passed|updated|verified|checked)|haven['’]t|hasn['’]t|wasn['’]t|weren['’]t|isn['’]t|aren['’]t|didn['’]t|did not|no\\s+)"
const RX_REAL_EN_BEFORE = new RegExp(`${REAL_WORK_NEG_EN}[^.;\\n]{0,24}${REAL_WORK_NOUN_EN}`, 'i')
const RX_REAL_EN_AFTER = new RegExp(`${REAL_WORK_NOUN_EN}[^.;\\n]{0,16}${REAL_WORK_NEG_EN}`, 'i')
const RX_UNCERTAIN_SCOPE = /(?:是否|不确定|待核实|待核查|可能|也许|疑似|无法确认|无法确定|无法判断)/
const RX_QUOTED_MENTION = /(?:写|称|表示|声称|提到|写着|回复称|内容为|写明|说)[^，。；;]{0,8}[“"「『【(`]/

/** True when text asserts concrete unfinished/failed non-answer work (tests, docs, reports, edits, requirements). */
function isRealWorkClause(text: string): boolean {
  if (!text) return false
  if (RX_REAL_ZH_BEFORE.test(text) || RX_REAL_ZH_AFTER.test(text)) return true
  if (RX_REAL_EN_BEFORE.test(text) || RX_REAL_EN_AFTER.test(text)) return true
  return false
}

/** Whether the text matches one of the missing-output syntactic claims (no real-work guard). */
function matchesMissingOutputPattern(text: string): boolean {
  if (RX_STANDALONE_REPLY.test(text)) return true
  if (RX_MISSING_BEFORE_NOUN.test(text) || RX_NOUN_BEFORE_MISSING.test(text)) return true
  // Bare "输出": final-delivery output only; command/test/tool output is a real fact gap.
  if (RX_BARE_OUTPUT_MISSING.test(text) || RX_BARE_OUTPUT_AFTER.test(text)) {
    const finalOutput = RX_FINAL_OUTPUT_CTX.test(text) || /输出证据/.test(text) ||
      /(?:未见|未输出|没有输出|无输出|缺少|缺乏|缺失)(?:任何|明确|有效)?(?:的)?输出/.test(text)
    if (finalOutput && !(RX_TOOL_OUTPUT_CTX.test(text) && !RX_FINAL_OUTPUT_CTX.test(text))) return true
  }
  // Bare "说明": final/uses explanation only; docs/error/code explanations stay.
  if (RX_BARE_EXPLAIN_MISSING.test(text) || RX_BARE_EXPLAIN_AFTER.test(text)) {
    if (!RX_DOCS_EXPLAIN_CTX.test(text) && (RX_FINAL_CTX.test(text) || /(?:用途|文件|各文件)/.test(text))) return true
  }
  if (RX_EN_BEFORE.test(text) || RX_EN_AFTER.test(text)) {
    if (RX_EN_TOOL_OUTPUT.test(text) && !RX_EN_FINAL_CTX.test(text)) return false
    return true
  }
  return false
}

/**
 * Pure classifier: true when the whole text is a missing-output assertion
 * ("final summary/answer/output/explanation not seen/output"), not a
 * real-work statement. Compound strings containing real work are NOT treated
 * as one removable claim; `sanitizeOpenIssues` splits clauses first.
 * Tool output, failed tests/edits, pending verification and content critiques
 * ("答复未包含测试结果") are not missing-output claims.
 */
export function isMissingOutputClaim(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  const text = raw.replace(/\s+/g, ' ').trim()
  if (!text) return false
  if (RX_QUOTED_MENTION.test(text)) return false
  if (RX_UNCERTAIN_SCOPE.test(text)) return false
  if (isRealWorkClause(text)) return false
  return matchesMissingOutputPattern(text)
}

interface IssueClause {
  text: string
  missing: boolean
  real: boolean
}

const QUOTE_CLOSE: Record<string, string> = {
  '“': '”', '「': '」', '『': '』', '（': '）', '(': ')', '【': '】', '[': ']',
}
const QUOTE_ALL_CLOSE = new Set(Object.values(QUOTE_CLOSE))

/**
 * Split one openIssue into independent clauses on Chinese/English punctuation
 * and conjunctions, never inside parentheses/quotes. Returns trimmed clauses.
 */
function splitIssueClauses(raw: string): string[] {
  const text = raw.replace(/\s+/g, ' ').trim()
  const primary: string[] = []
  let buf = ''
  let quoteClose: string | null = null
  let depth = 0
  const flush = () => { const s = buf.trim(); if (s) primary.push(s); buf = '' }
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quoteClose) {
      buf += ch
      if (ch === quoteClose) quoteClose = null
      continue
    }
    if (QUOTE_CLOSE[ch]) {
      quoteClose = QUOTE_CLOSE[ch]
      if (ch === '（' || ch === '(' || ch === '【' || ch === '[') depth += 1
      buf += ch
      continue
    }
    if (QUOTE_ALL_CLOSE.has(ch) && !QUOTE_CLOSE[ch]) {
      if (ch === '）' || ch === ')' || ch === '】' || ch === ']') depth = Math.max(0, depth - 1)
      buf += ch
      continue
    }
    if (depth === 0 && /[，,；;。\n]/.test(ch)) { flush(); continue }
    buf += ch
  }
  flush()
  const out: string[] = []
  for (const part of primary) out.push(...splitConjunctions(part).flatMap(splitDunhao))
  return out.map((s) => s.trim()).filter(Boolean)
}

function looksLikeClauseStart(s: string): boolean {
  return /^(?:尚未|未|没有|没|不|还|缺|已|需|待|测试|回归|报告|README|用户|最终|the\b|no\b|not\b|tests?\b|final\b|report\b|readme\b|regression\b|build\b|requirements?\b)/i.test(s.trim())
}

function leftHasPredicate(s: string): boolean {
  return /(?:未|尚未|没有|没|缺少|失败|通过|运行|执行|更新|附|包含|说明|核验|验证|满足|覆盖|输出|总结|回复|答复|回答|完成|待|需|检查|测试|改|写|not|no|failed|missing|run|provided|given|delivered|seen|output|summary|answer|reply|updated|verified|checked)/i.test(s)
}

function splitAtConjunction(text: string, token: string, starts: (right: string) => boolean): string[] {
  const out: string[] = []
  let start = 0
  let i = 0
  const lower = text.toLowerCase()
  const isWord = /^[a-z]+$/i.test(token)
  while (i < text.length) {
    if (lower.startsWith(token.toLowerCase(), i)) {
      const beforeOk = i === 0 || (isWord ? /[^a-z0-9_]/i.test(text[i - 1]) : true)
      const afterIdx = i + token.length
      const afterOk = afterIdx >= text.length || (isWord ? /[^a-z0-9_]/i.test(text[afterIdx]) : true)
      if (beforeOk && afterOk) {
        const left = text.slice(start, i).trim()
        const right = text.slice(afterIdx).trim()
        if (left && right && leftHasPredicate(left) && starts(right)) {
          out.push(left)
          start = afterIdx
          i = afterIdx
          continue
        }
      }
    }
    i += 1
  }
  out.push(text.slice(start).trim())
  return out.filter(Boolean)
}

function splitConjunctions(text: string): string[] {
  let parts = [text]
  const zhStrong = ['并且', '以及', '而且', '但是', '不过', '同时', '或者']
  for (const token of zhStrong) parts = parts.flatMap((p) => splitAtConjunction(p, token, () => true))
  for (const token of ['且', '而', '但', '或']) parts = parts.flatMap((p) => splitAtConjunction(p, token, (r) => looksLikeClauseStart(r)))
  parts = parts.flatMap((p) => splitAtConjunction(p, '和', (r) => /^(?:未|尚未|没有|没|不|还|缺|已|需|待)/.test(r)))
  for (const token of ['while', 'but', 'and', 'or']) {
    parts = parts.flatMap((p) => splitAtConjunction(p, token, (r) => (token === 'and' || token === 'or') ? looksLikeClauseStart(r) : true))
  }
  return parts
}

function splitDunhao(part: string): string[] {
  if (!part.includes('、')) return [part]
  if (/^(?:修改失败|修改结果待确认|确认改动|本次确认改动|涉及)/.test(part.trim())) return [part]
  const pieces = part.split('、').map((s) => s.trim()).filter(Boolean)
  if (pieces.length <= 1) return [part]
  const predicateLike = (s: string) => /(?:尚未|未|没有|没|缺少|失败|通过|运行|执行|更新|附|包含|说明|核验|验证|满足|覆盖|输出|总结|回复|答复|回答|完成|待|需|检查|测试|修改)/.test(s)
  if (!pieces.every(predicateLike)) return [part]
  return pieces
}

function normalizeClause(s: string): string {
  let out = s.trim()
  out = out.replace(/^(?:(?:并且|而且|不过|但是|同时|以及|或者|且|而|但|或|和|and|while|but|or|also)\s*[，,]?\s*)+/i, '').trim()
  out = out.replace(/[，,；;。、\s]+$/g, '').trim()
  return out
}

/** Clean one openIssue item; returns kept entries ([] only when the whole item was a missing-output claim). */
function cleanCompoundIssue(item: string): string[] {
  const clauses = splitIssueClauses(item)
  if (clauses.length === 0) return [item]
  const groups: IssueClause[] = []
  for (const clause of clauses) {
    const missing = isMissingOutputClaim(clause)
    const real = !missing && isRealWorkClause(clause)
    if (!missing && !real) {
      const last = groups[groups.length - 1]
      if (last && !last.missing && !last.real) last.text = `${last.text}，${clause}`
      else groups.push({ text: clause, missing: false, real: false })
    } else {
      groups.push({ text: clause, missing, real })
    }
  }
  // A subject fragment and its missing predicate split by a comma ("最终总结，未给出").
  for (const g of groups) {
    if (!g.missing && !g.real && isMissingOutputClaim(g.text) && !isRealWorkClause(g.text)) g.missing = true
  }
  if (!groups.some((g) => g.missing)) return [item]
  const kept = groups.filter((g) => !g.missing).map((g) => normalizeClause(g.text)).filter(Boolean)
  if (kept.length === 0) {
    // Never drop a whole item that contains real work mixed inside an
    // unsplittable span (e.g. parentheses); keep it verbatim instead.
    if (isRealWorkClause(item) && !isMissingOutputClaim(item)) return [item]
    return []
  }
  // Guard against losing real work hidden in a removed group (should not happen).
  const lostReal = groups.some((g) => g.missing && isRealWorkClause(g.text))
  if (lostReal) return [item]
  return kept
}

export interface SanitizeOpenIssuesOptions {
  /** AI summary's coverage watermark (`WaypointSummary.coveredSeq` / request seq). */
  coveredSeq?: number
  /** Turn outcome (`completed` / `aborted` / `failed` / `active` / ...). */
  turnStatus?: string
  /** Explicit reply existence override (defaults to finalAnswer.hasReply ?? present). */
  hasReply?: boolean
  /** Whether the summary covers the reply seq; false/unknown never invents a covering claim. */
  answerCovered?: boolean
}

/**
 * Clean openIssues only where a verified final visible reply + completed turn
 * makes "no final summary/answer/output was seen" claims false.
 *
 * Rules:
 * - `present !== true` / explicit `hasReply=false` / non-completed status:
 *   return trimmed issues unchanged ("尚未见最终答复" stays legitimate).
 * - Compound items are split into independent clauses. Only a clause that is
 *   purely a missing-final-answer/summary/output/usage-explanation claim is
 *   removed; independent real work (failed tests, unrun regression tests,
 *   missing user-required report, unmet requirements, failed edits, pending
 *   checks) is preserved verbatim or as its own clause.
 * - Negations/qualifiers/quoted or uncertain/unsplittable items are kept (never
 *   dropped whole). Late answers (coveredSeq < reply seq) use the same cleanup;
 *   the caller marks `waypoint.stale`.
 * - Never adds, rewrites or reorders doneSummary/keyDecisions, never fabricates
 *   a completion claim, and returns [] only when the input item itself is a
 *   pure missing-output claim (or input is empty).
 */
export function sanitizeOpenIssues(
  issues: readonly string[] | undefined | null,
  finalAnswer: FinalAnswerFact | undefined,
  options: SanitizeOpenIssuesOptions = {},
): string[] {
  const kept = (Array.isArray(issues) ? issues : [])
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim())
    .filter((x) => x.length > 0)
  if (!finalAnswer || finalAnswer.present !== true) return kept
  const hasReply = options.hasReply ?? finalAnswer.hasReply ?? finalAnswer.present === true
  if (!hasReply) return kept
  const status = options.turnStatus ?? finalAnswer.turnStatus
  if (typeof status === 'string' && status !== 'completed') return kept
  const out: string[] = []
  for (const item of kept) out.push(...cleanCompoundIssue(item))
  return out
}

/** FNV-1a over the 5-field signature; stable across processes and cheap to recompute. */
export function seqSignature(firstSeq: number, lastSeq: number, count: number, recent: string[]): string {
  const raw = `${firstSeq}:${lastSeq}:${count}:${recent.slice(-5).join('|')}`
  let h = 0x811c9dc5
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `${raw}|${(h >>> 0).toString(16).padStart(8, '0')}`
}

/**
 * Deterministic reducer for one session. It only reads committed events and
 * live reasoning/tool-call deltas; it never writes session history.
 */
export class JourneyBuilder {
  readonly sessionId: string
  readonly state: SessionJourney
  private currentTurn?: TurnJourney
  private currentUnit?: IntentUnit
  private currentStepNumber?: number
  private currentStepKey?: string
  // Two observed public numbers, never event bodies. A receipt-only renderer
  // must not infer a currently open step from an orphan tool's declared number.
  // Ephemeral; only an explicit, native, non-hidden turn/start establishes a trial anchor.
  private semanticTurnStart?:{turn:number;seq:number;at:number}
  semanticTurnStartForTrial(){
    const a=this.semanticTurnStart,t=this.currentTurn
    return a&&t&&this.turnActive&&!t.endRecorded&&t.endedAt===undefined&&t.turnIndex===a.turn&&t.startedAt===a.at?{...a}:undefined
  }
  private publicOpenCommandStep?:{turn:number;step:number;seq:number}
  ownsLiveCommandStep(turn:unknown,step:unknown):boolean{
    return !!this.publicOpenCommandStep&&this.turnActive&&this.currentTurn?.turnIndex===turn&&
      this.publicOpenCommandStep.turn===turn&&this.publicOpenCommandStep.step===step
  }
  private currentPhase?: ReturnType<typeof phaseFamily>
  private phaseByUnit = new Map<string, ReturnType<typeof phaseFamily>>()
  private unitsById = new Map<string, IntentUnit>()
  private workspaceEpoch = 0
  private toolsById = new Map<string, ToolActivity>()
  /** Exact observed native invocation only; never cache event bodies or duplicate identities. */
  private publicToolOwners = new Map<string,{t:number;step:number;seq:number;tool:ToolActivity}>()
  private openToolIds = new Set<string>()
  private openJobs = new Map<string, BackgroundJob>()
  private jobByCallId = new Map<string, BackgroundJob>()
  private pendingApprovals = new Map<string, ActiveApproval>()
  private approvalRecords = new Map<string, ApprovalRecord>()
  // Exact binding, including decisions arriving before their ask. Keep original
  // insertion order when an older record is linked to a call later.
  private approvalsByCall = new Map<string, Set<ApprovalRecord>>()
  private approvalOrder = new WeakMap<ApprovalRecord, number>()
  private dirtyApprovals = new Set<string>()
  private linkApproval(rec: ApprovalRecord, prior?: string): void {
    if(!this.approvalOrder.has(rec))this.approvalOrder.set(rec,this.approvalRecords.size)
    if(prior && prior!==rec.callId){
      const set=this.approvalsByCall.get(prior)
      set?.delete(rec)
      if(!set?.size)this.approvalsByCall.delete(prior)
      this.dirtyApprovals.add(prior)
    }
    if(!rec.callId||!rec.asked)return
    let set=this.approvalsByCall.get(rec.callId)
    if(!set)this.approvalsByCall.set(rec.callId,set=new Set())
    set.add(rec)
    this.dirtyApprovals.add(rec.callId)
  }
  private retryInfo?: RetryInfo
  private pendingSplitReason?: IntentUnit['splitReason']
  private turnActive = false
  private unitCounters = new Map<string, number>()
  private stepKeysByTurn = new Map<string, Set<string>>()
  // Only bounded user-facing assistant excerpts are available to the summary
  // model through committedVisibleProgressForUnit. Never cached or exported.
  private visibleSteps = new Map<string, { seq:number; text:string }>()
  // Separate exact citation index for semantic v2; old excerpt bytes are unchanged.
  private pendingNoteLink?:{seq:number;calls:ReadonlyMap<string,string>}
  private memberIndex?:MemberIndex
  #presentedMaterials?:PresentedMaterials
  get roster(){return this.memberIndex??=new MemberIndex(this.sessionId)}
  private readonly publicFileNames=new Set<string>()
  private semanticNotes = new Map<string,SemanticPublicNote>()
  // Never send truncated goal text or turn this extra context into a UI proof.
  private generationGoal?:{turnId:string;seq:number;text:string}
  generationGoalForTurn(turnId:string|undefined,story=false):string{
    const x=this.generationGoal,t=this.currentTurn,g=t?.publicUserGoal
    return x&&t&&t===this.state.turns.at(-1)&&
      (this.turnActive&&!t.endRecorded&&t.endedAt===undefined||story&&t.endRecorded===true&&Number.isFinite(t.endedAt))&&
      t.turnId===turnId&&x.turnId===turnId&&g?.truncated&&g.seq===x.seq&&g.sessionId===this.sessionId&&
      g.turnId===turnId&&x.text.startsWith(g.text)&&g.seq<=this.state.latestSeq?x.text:''
  }
  // One native event, one current goal and the exact open step. Weak keys prevent historical text retention.
  // A whitespace-normalized progress paragraph is never a verbatim quote.
  private readonly foldedProgress = new WeakSet<SemanticPublicNote>()
  private readonly sourceMeta=new WeakMap<SemanticPublicNote,Pick<SourceNote,'time'|'goalSeq'|'stepSeq'>>()
  private liveAttempt?: NonNullable<SessionJourney['liveAttempt']>
  private recentEvents: string[] = []
  private firstSeq?: number
  private eventCount = 0
  private readonly factPrefix:FactPrefix
  // Story archives depend on admitted source events, not the UI, summary
  // prompt, classifiers or the version of the derived journey cache.
  private readonly readingPrefix:FactPrefix
  private readonly priorReadingPrefix:FactPrefix
  private cacheReadFloor=0
  private lastNow: number
  private historicalReplay = false
  private model?: { provider: string; model: string; reasoningEffort?: string }
  private activeOverride?: { provenance?: SummaryProvenance; headline?: string; detail?: string; next?: string; coveredSeq: number; generatedAt: number }
  private lastEndSignal: RunStatus = 'idle'
  /** Last visible assistant text candidate per turn (reasoning/tool-call blocks excluded). */
  private answerDrafts = new Map<string, { seq: number; time: number; excerpt: string; chars: number; hadToolCalls: boolean; outcome: FinalReplyDigest }>()
  /** Latest assistant/message seq that carried tool-call blocks, per turn. */
  private answerToolSeqs = new Map<string, number>()
  /** Missing-output issues cleaned provisionally on a text-only message; restored if work follows or the turn aborts. */
  private provisionalIssues = new Map<string, string[]>()
  /** Turns that ended while tools/jobs/approvals/retries were still open: never a final delivery. */
  private endedWithPendingWork = new Set<string>()

  #receiptRoot?:string
  bindReceiptRoot(cwd:unknown){
    if(this.eventCount===0&&typeof cwd==='string')this.#receiptRoot=cwd
  }
  constructor(sessionId: string, now = Date.now()) {
    this.sessionId = sessionId
    this.factPrefix = new FactPrefix(sessionId)
    this.readingPrefix = new FactPrefix(sessionId)
    this.priorReadingPrefix = new FactPrefix(sessionId)
    this.lastNow = now
    this.state = {
      sessionId, rootGoal: { text: '', isAiRefined: false, updatedAt: now },
      turns: [], activeStatus: 'idle', lastSeenSeq: 0, lastSeenAt: now,
      publicGoalTrail: [],
      coveredSeq: 0, latestSeq: 0, usage: makeZeroUsage(), schemaVersion: SCHEMA_VERSION,
      promptVersion: PROMPT_VERSION, live: false, alerts: [], turnActive: false,
    }
  }

  /** Only a new, unpublished builder may enter historical replay. Each native
   * apply still reduces the event, updates ownership and emits its original
   * fact witness. Presentation passes may wait for the completed hydration;
   * no snapshot or cached interpretation may observe a half-replayed builder. */
  beginHistoricalReplay(): void {
    if (this.historicalReplay || this.eventCount !== 0 || this.state.turns.length !== 0 || this.state.coveredSeq !== 0)
      throw new Error('historical replay requires a fresh builder')
    this.historicalReplay = true
  }

  private materializeReplayTurn(turn: TurnJourney, now: number): void {
    // The original reduction iterates tools in native call order. Rebuild
    // rather than accumulating in receipt-arrival order (late edit results
    // must not reorder files or alter repeated-edit thresholds).
    this.recomputeTurnEditFacts(turn)
    for (const unit of turn.units) {
      this.refreshUnitFacts(unit, now, turn)
      this.refreshUnitImportance(unit)
    }
  }

  private refreshReplayCursor(now: number): void {
    this.lastNow = now
    // Same no-turn boundary as refreshDerived: private retry/approval state
    // does not become a public journey field before a real turn exists.
    if (!this.currentTurn) return
    this.state.turnActive = this.turnActive
    this.state.retryInfo = this.retryInfo ? { ...this.retryInfo } : undefined
    this.updatePendingConfirmation()
    const unit = this.currentUnit
    if (unit) {
      unit.status = this.state.activeStatus
      if (!unit.endedAt && this.turnActive) unit.seqRange[1] = Math.max(unit.seqRange[1], this.state.latestSeq)
    }
  }

  /** Materialization precedes native-cache adoption and publishing rt.builder.
   * A rejected last row advanced the global cursor but did not update its
   * unit; preserve that exact boundary for prefix validation. */
  finishHistoricalReplay(): void {
    if (!this.historicalReplay) return
    const unit = this.currentUnit, through = unit?.seqRange[1]
    this.historicalReplay = false
    this.syncApprovalFacts()
    if (this.currentTurn) this.materializeReplayTurn(this.currentTurn, this.lastNow)
    this.refreshDerived(this.lastNow)
    if (unit && through !== undefined) unit.seqRange[1] = through
  }

  /** Both live and replay update the same call before stamping its evidence. */
  private syncDirtyApprovals():void {
    for(const callId of this.dirtyApprovals){
      const tool=this.toolsById.get(callId)
      if(!tool)continue
      delete tool.approval
      const records=[...(this.approvalsByCall.get(callId)??[])].sort((a,b)=>this.approvalOrder.get(a)!-this.approvalOrder.get(b)!)
      const states:ApprovalState[]=[]
      let requestCount=0
      for(const r of records){
        if(!r.asked||r.callId!==callId||(r.toolName&&r.toolName!==tool.toolName))continue
        requestCount++
        const state=r.outcome??'pending'
        if(!states.includes(state))states.push(state)
      }
      if(requestCount)tool.approval={pending:states.includes('pending'),states,requestCount}
    }
    this.dirtyApprovals.clear()
  }


  /** One row per committed event, drawn from the reducer's own normalized facts.
   * Never inspect messages for hidden reasoning, arbitrary metadata, credentials,
   * command/environment contents, or live stream frames to make a cache witness. */
  private witnessEvent(type:string,seq:number,sourceTime:unknown,surface:unknown,data:Record<string,any>,publicEvent:boolean):void {
    if(type==='session')return
    const t=this.currentTurn
    const scalar=(v:unknown)=>typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)?v:null
    // Exactly human-visible text only. The bounded display excerpt alone cannot
    // distinguish two different public instructions with the same opening.
    const publicText=(parts:unknown):string[]=>Array.isArray(parts)?parts.filter(b=>b?.type==='text'&&b.hidden!==true&&b.visibility===undefined&&b.channel===undefined&&typeof b.text==='string'&&!/<\/?(?:think|analysis|reasoning)>/i.test(b.text)).map(b=>redactSecrets(b.text).replace(/\s+/g,' ').trim()):[]
    let detail:unknown=null
    if(type==='tool/call'||type==='tool/result'){
      const call=type==='tool/call'?String(data.callId??`call-${seq}`):String(data.message?.toolCallId??data.message?.source?.callId??data.callId??'')
      const a=this.toolsById.get(call)
      if(!a){detail=[call,'unmatched']}else{
       const row:unknown[]=[a.toolCallId,a.turnId,a.stepId,a.unitId,a.toolName,a.intentCategory,a.isStructuredFileEdit,a.isRevertCommand,
        a.targetPath,a.targetSummary,a.editedPaths,a.editOutcome,a.confirmedEditedPaths,a.failedEditedPaths,a.resultSeq,
        a.isError,a.errorCode,a.errorMessage,a.resultBrief,a.isBackground,a.batchId,
        getToolRecoveryIdentity(a),getToolExplicitRetryRefs(a),this.workspaceEpoch]
       if(a.coordination||['list_agents','send_message','wait_agent'].includes(a.toolName))row.push(['coord19',a.coordination??a.toolName])
       // Append the new bounded fact groups only when present so the witness digest for
       // pre-existing non-shell/non-approval events stays byte-identical (old caches for
       // unrelated sessions remain reusable). Affected sessions get a new anchor and are
       // revalidated/rejected instead of silently adopting stale prose.
       if(a.commandReceipt)row.push(['receipt',a.commandReceipt.terminal,a.commandReceipt.exitCode??null,a.commandReceipt.timedOut===true,a.commandReceipt.signal??null,
          a.commandReceipt.stopped===true,a.commandReceipt.background===true,a.commandReceipt.isError??null,a.commandReceipt.failed??null,
          a.commandReceipt.passed??null,a.commandReceipt.sawFailedCase===true,a.commandReceipt.sawPassedCase===true,a.commandReceipt.noStart===true])
       if(a.approval)row.push(['approval',a.approval.pending,[...a.approval.states].sort(),a.approval.requestCount])
       detail=row
      }
    } else if(type==='deliverables/presented'){
      detail=['presented-v1',t?.presentedMaterialCount??null,t?.presentedMaterialThroughSeq??null]
    } else if(type==='agent/inbox/spliced'||type==='subagent/catalog'){
      // Hash only admitted bounded coordination facts, never inbox payload.
      detail=this.memberIndex?.witnessAt(seq)??null
    } else if(type==='user/message'){
      detail=[scalar(data.source?.kind),t?.userPromptBrief,
        publicEvent&&data.source?.kind==='user'&&data.hidden!==true&&data.visibility===undefined?publicText(data.content):null]
    } else if(type==='assistant/message'){
      const step=t?this.stepKey(t.turnIndex,typeof data.step==='number'?data.step:this.currentStepNumber??0):''
      const approved=this.visibleSteps.get(step)
      // visibleSteps is filled ONLY for redacted human-surface append text.
      // No surface replacements, hidden blocks, live stream or reasoningByStep.
      const msg=data.message,visible=publicEvent&&surface==='append'&&msg?.role==='assistant'&&msg.source?.kind==='model'&&[data,msg].every(x=>x.hidden!==true&&x.visibility===undefined&&x.channel===undefined)&&data.interrupted!==true
      // While replaying an active turn, its finalAnswer is necessarily
      // not delivered; the candidate sequence belongs to the native draft.
      // This is exactly the projection refreshed by the full path, without
      // deriving every historical unit's remaining work for this witness.
      const answer=this.historicalReplay&&t&&t.endedAt===undefined
        ?{present:false,seq:this.answerDrafts.get(t.turnId)?.seq}:t?.finalAnswer
      detail=[scalar(msg?.id),approved?.seq===seq?approved.text:null,answer?.present??false,answer?.seq,visible?publicText(msg.content):null]
    } else if(type==='approval/asked'||type==='approval/decided'){
      const row:unknown[]=[scalar(data.id),scalar(data.toolName),scalar(data.decision?.kind??data.decision),scalar(data.approved)]
      if(data.callId!==undefined)row.push(['callId',scalar(data.callId)])
      if(data.outcome!==undefined)row.push(['outcome',scalar(data.outcome)])
      detail=row
    } else if(type==='turn/end'){
      detail=[t?.endReason,t?.endReasonMissing===true,t?.endRecorded===true]
    } else if(type==='request/header'||type==='request/context'){
      detail=[this.model?.provider,this.model?.model]
    } else if(type==='llm/retry'||type==='llm/retry-started'){
      detail=[this.retryInfo?.retry,this.retryInfo?.maxRetries,this.retryInfo?.code]
    } else if(type.startsWith('job/')){
      detail=[scalar(data.jobId??data.job?.id),scalar(data.status??data.job?.status),scalar(data.toolCall?.callId)]
    }
    const base=[seq,type,scalar(sourceTime),scalar(data.turn),scalar(data.step)]
    this.factPrefix.add([...base,detail])
    this.priorReadingPrefix.add(type==='tool/result'&&data.arrivalOnly===true?
      [seq,type,'public-source-rejected-v1']:[...base,detail])
    // Only the normalized public event contributes. Never serialize a native
    // envelope, private block, credential or command into the archive.
    const msg=data.message
    const source=type==='tool/call'?[data.callId,data.name,getToolRecoveryIdentity(this.toolsById.get(data.callId)!)]:
      type==='tool/result'?[msg?.toolCallId,msg?.isError,data.statusOnly,publicText(msg?.content),data.editResult,data.error?.code]:
      type==='user/message'?[data.source?.kind,publicText(data.content)]:
      type==='assistant/message'?[scalar(msg?.id),Array.isArray(detail)?detail[4]:null]:detail
    this.readingPrefix.add([...base,source])
  }
  // A job settlement owns the terminal state. A tool result owns the
  // permitted output facts. Either event may arrive first.
  private mergeCommandReceipt(result:ToolCommandReceipt|undefined,job:ToolCommandReceipt|undefined){
    if(!job?.settledSeq)return result
    if(!result)return job
    if(!job.terminalMarker&&!job.jobFailure)return {...result,settledSeq:job.settledSeq}
    const {terminal,terminalMarker,exitCode,signal,cancelled,stopped,jobFailure,settledSeq}=job
    const conflict=typeof exitCode==='number'&&typeof result.exitCode==='number'&&result.exitCode!==exitCode
    if(conflict)return {terminal:'none' as const,terminalMarker:false,settledSeq,conflictingExit:true}
    return {...result,terminal,terminalMarker,exitCode,signal,cancelled,stopped,jobFailure,settledSeq,
      background:undefined,timedOut:undefined,noStart:undefined}
  }
  /** Recompute bounded approval facts on tools strictly from exact callId matches.
   * Decisions without a matching ask id, or asks without a matching tool call, stay unlinked. */
  private syncApprovalFacts(): void {
    const byTool = new Map<string, { states: ApprovalState[]; pending: boolean; ids: Set<string> }>()
    for (const tool of this.toolsById.values()) if (tool.approval) delete tool.approval
    for (const rec of this.approvalRecords.values()) {
      if (!rec.asked || !rec.callId) continue
      const tool = this.toolsById.get(rec.callId)
      if (!tool) continue
      // Tool name is a secondary consistency check; an exact callId with a conflicting
      // toolName is not trusted as the same action.
      if (rec.toolName && tool.toolName !== rec.toolName) continue
      let agg = byTool.get(rec.callId)
      if (!agg) { agg = { states: [], pending: false, ids: new Set() }; byTool.set(rec.callId, agg) }
      if (agg.ids.has(rec.id)) continue
      agg.ids.add(rec.id)
      const state: ApprovalState = rec.outcome ?? 'pending'
      if (state === 'pending') agg.pending = true
      if (!agg.states.includes(state)) agg.states.push(state)
    }
    for (const [callId, agg] of byTool) {
      const tool = this.toolsById.get(callId)
      if (tool) tool.approval = { pending: agg.pending, states: agg.states.slice(), requestCount: agg.ids.size }
    }
  }
  /** Write one background job's terminal facts back to the original tool receipt.
   * rc.5 `job/settled` has status + free-form detail (e.g. `exit code: 1`,
   * `signal: SIGTERM; ...`), no separate exitCode field. Unknown text stays unknown. */
  private applyJobSettlement(tool: ToolActivity, data: Record<string, any>, seq = 0): void {
    const status = typeof data.status === 'string' ? data.status.trim().toLowerCase() : ''
    const detail = typeof data.detail === 'string' ? data.detail : ''
    const prev = tool.commandReceipt
    const base: ToolCommandReceipt = prev ? { ...prev } : { terminal: 'none', terminalMarker: false, isError: tool.isError }
    delete base.timedOut; delete base.signal; delete base.stopped; delete base.background; delete base.jobFailure; delete base.noStart; delete base.cancelled
    const exitMatch = /(?:exit\s*code|exited(?:\s+with)?(?:\s+code)?|退出码)\s*[:=]?\s*(-?\d+)/iu.exec(detail)
    const signalMatch = /(?:signal|信号)\s*[:=]?\s*([A-Za-z0-9_+.-]+)/iu.exec(detail)
    let next: ToolCommandReceipt
    if (status === 'completed') {
      if (exitMatch) {
        const code = Number(exitMatch[1])
        next = { ...base, terminal: 'exit-code', terminalMarker: true, exitCode: code }
      } else if (signalMatch) {
        next = { ...base, terminal: 'signal', terminalMarker: true, signal: signalMatch[1] }
        delete next.exitCode
      } else {
        // Completed without a parseable exit code proves neither success nor failure.
        next = { ...base, terminal: 'none', terminalMarker: false }
        delete next.exitCode
      }
    } else if (status === 'killed') {
      // Cancelled by the caller: a real cancellation/stop terminal, never success.
      next = signalMatch
        ? { ...base, terminal: 'signal', terminalMarker: true, signal: signalMatch[1], stopped: true, cancelled: true }
        : { ...base, terminal: 'stopped', terminalMarker: true, stopped: true, cancelled: true }
      delete next.exitCode
    } else if (status === 'failed') {
      // Infrastructure/producer failure, not a command exit code.
      next = { ...base, terminal: 'none', terminalMarker: false, jobFailure: true }
      delete next.exitCode
    } else {
      next = { ...base, terminal: 'none', terminalMarker: false }
      delete next.exitCode
    }
    // P022: keep the authoritative terminal event position so a background
    // job that settles during an away window is attributed to that window,
    // while a pre-leave pending job remains a current wait until then.
    tool.commandReceipt = seq > 0 ? this.mergeCommandReceipt(prev,{ ...next, settledSeq: seq }) : next
  }
  cacheFactWitness():string|undefined {return this.factPrefix.peek()}
  readingWitness():string|undefined {return this.readingPrefix.peek()?.replace('public-facts-v1:','story-events-v1:')}
  legacyReadingWitness():string|undefined {return this.priorReadingPrefix.peek()}
  get historicalReadOnlyThrough():number {return this.cacheReadFloor}
  guardHistoricalPrefix(seq:number):void {if(Number.isSafeInteger(seq)&&seq>0)this.cacheReadFloor=Math.max(this.cacheReadFloor,Math.min(seq,this.state.latestSeq))}

  get modelInfo() { return this.model }

  /** Only the native replay, while it is at the named sequence, can prove the historic
   * membership of a public note, returned tool, failed edit or closed step. Keep only
   * the local projections requested by this cache, never full events or persisted text. */
  prepareCacheProofs(cache:CachedJourney|SessionJourney|undefined){
    type Scope=ReturnType<typeof factScopeForUnit>
    const wanted=new Map<number,Set<string>>(),proofs=new Map<number,Map<string,{f:Scope;legacy:string;modern:()=>string}>>()
    let count=0
    const watch=(seq:unknown,id:string)=>{if(typeof seq!=='number'||!Number.isSafeInteger(seq)||seq<1||typeof id!=='string'||count>=4096)return
      let ids=wanted.get(seq);if(!ids){ids=new Set();wanted.set(seq,ids)}if(!ids.has(id)){ids.add(id);count++}}
    for(const t of cache?.turns??[]){for(const u of t.units){
      const a=u.ai,at=a?.coverageDeferred?a.evidenceThroughSeq:a?.coveredSeq
      if(a){watch(at,u.unitId);for(const h of Array.isArray(a.roleHistory)?a.roleHistory:[])if(typeof at==='number'&&Number.isSafeInteger(h?.evidenceSeq))watch(Math.min(at,h.evidenceSeq),u.unitId)}
      if(t.waypoint?.isAiGenerated)watch(t.waypoint.evidenceThroughSeq??t.waypoint.coveredSeq,u.unitId)
    }}
    return {
      capture:(seq:unknown)=>{
        if(typeof seq!=='number'||seq!==this.state.latestSeq||!wanted.has(seq))return
        const ids=wanted.get(seq)!,rows=new Map<string,{f:Scope;legacy:string;modern:()=>string}>()
        const turn=this.currentTurn
        // Only grant a note that would fit even the smallest full R4 public-note pool.
        // In ambiguous/budget-contested old caches we can still restore independently
        // proven instrument text, never guess which public note the provider saw.
        const texts=new Map<string,SourceNote[]>();let total=0
        for(const u of turn?.units??[]){const ns=this.semanticPublicNotesForUnit(u.unitId).filter(n=>n.seq<=seq);if(ns.length){texts.set(u.unitId,ns);total+=ns.reduce((sum,n)=>sum+Array.from(n.text).length+1,0)}}
        for(const id of ids){const u=this.unitsById.get(id);if(!u)continue
          // Materialize only this requested action's native paths/errors at
          // the precise replay cutoff. Earlier closed turns were finalized;
          // refreshing their wait clocks at a later checkpoint would be wrong.
          if(this.historicalReplay&&u.turnId===turn?.turnId)this.refreshUnitFacts(u,this.lastNow,turn)
          const f=factScopeForUnit(u,'',this.state.pendingConfirmation?.kind==='approval'&&u.turnId===turn?.turnId&&(u.unitId===this.state.activeUnitId||u.hasUserWait))
          const legacy=this.committedVisibleProgressForUnit(id,seq),ns=texts.get(id)??[]
          const refs=ns.map(n=>this.semanticNotes.get(n.stepId)),one=[...new Set(ns.map(n=>n.text))].join('；')
          const candidate=total<=288&&Array.from(one).length<=144&&refs.every((r,i)=>r?.seq===ns[i].seq)?one:''
          rows.set(id,{f,legacy,modern:()=>candidate&&refs.every(r=>!!r&&this.sourceMeta.has(r))?candidate:''})
        }
        proofs.set(seq,rows)
      },
      get:(id:string,seq:number,modern:boolean):Scope|undefined=>{
        const p=proofs.get(seq)?.get(id)
        return p?{...p.f,publicPurpose:modern?p.modern():p.legacy}:undefined
      },
    }
  }

  /** Replace this builder's state with a persisted skeleton/AI cache (already validated by caller). */
  adoptCache(cache: CachedJourney | SessionJourney | undefined,replayed?:ReturnType<JourneyBuilder['prepareCacheProofs']>): boolean {
    if(this.historicalReplay)throw new Error('historical replay must finish before cache adoption')
    if (!cache || cache.sessionId !== this.sessionId || cache.schemaVersion !== SCHEMA_VERSION) return false
    // Incompatible prompt versions must not reuse old AI prose.
    if (cache.promptVersion && cache.promptVersion !== PROMPT_VERSION) return false
    // Only reusable AI interpretation and client preferences survive; facts are re-derived from the log.
    const cachedById = new Map<string, { ai?: AiUnitSummary; seqRange: [number, number] }>()
    for (const turn of cache.turns) for (const unit of turn.units) cachedById.set(unit.unitId, unit)
    // Global coverage is the ceiling for every per-unit/waypoint coverage claim. A cached
    // AI claiming more coverage than the persisted cache backs ("forged latestSeq") or a
    // zero/negative watermark is not adoptable evidence; drop it without advancing coverage.
    const persistedThrough=typeof cache.coveredSeq==='number'&&Number.isSafeInteger(cache.coveredSeq)?Math.max(0,cache.coveredSeq):0
    const validCoverage=(seq:unknown,minSeq:number,deferred=false):boolean=>{
      if(deferred)return seq===undefined||seq===null||seq===0
      return typeof seq==='number'&&Number.isSafeInteger(seq)&&seq>0&&seq<=this.state.latestSeq&&seq<=persistedThrough&&seq>=minSeq
    }
    let hits = 0, certifiedThrough=0, unsafeCachedClaim = false
    const savedAt='lastSeqHashSeq' in cache?cache.lastSeqHashSeq:'latestSeq' in cache?cache.latestSeq:undefined
    const anchored=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0&&n<=this.state.latestSeq&&(!Number.isSafeInteger(savedAt)||n<=savedAt!)
    // Re-check causality against what existed when this particular interpretation was
    // written, not merely the end of the current replay. A later error, job settlement,
    // or public note cannot retroactively justify yesterday's diagnosis. Unknown old
    // deferred cutoffs carry no positive explanatory witnesses (no paid migration).
    const r4=(...vs:unknown[])=>vs.some(v=>typeof v==='string'&&/^r12-p028-r4-(?:narrative|light2?)-v1$/.test(v))
    const scopeAt=(u:IntentUnit,f:ReturnType<typeof factScopeForUnit>,seq:unknown,modern=false)=>{
      const limit=anchored(seq)?seq:0
      const proved=replayed?.get(u.unitId,limit,modern)
      if(proved)return proved
      // A standalone/bounded-out replay cannot re-create old R4 source membership.
      // Current legacy text is not evidence it was an eligible modern wire note.
      const calls=new Map((u.tools??[]).map(t=>[t.toolCallId,t]))
      const checks=(f.checks??[]).filter(r=>{
        const t=r.toolCallId?calls.get(r.toolCallId):undefined
        return !!t&&r.returned&&r.callSeq===t.seq&&r.resultSeq===t.resultSeq&&Number.isSafeInteger(r.callSeq)&&r.callSeq!<=limit&&Number.isSafeInteger(r.resultSeq)&&r.resultSeq!<=limit&&
          (!t.commandReceipt?.settledSeq||t.commandReceipt.settledSeq<=limit)
      })
      const fileErrors=(f.fileErrors??[]).filter(r=>{
        const t=calls.get(r.toolCallId)
        return !!t&&r.returned&&r.callSeq===t.seq&&r.resultSeq===t.resultSeq&&r.callSeq<=limit&&r.resultSeq<=limit
      })
      const failedOperations=(f.failedOperations??[]).filter(r=>{
        const t=calls.get(r.toolCallId)
        return !!t&&r.returned&&t.seq===r.callSeq&&t.resultSeq===r.resultSeq&&r.callSeq<=limit&&r.resultSeq<=limit&&(!t.commandReceipt?.settledSeq||t.commandReceipt.settledSeq<=limit)
      })
      // The optional same-read public source is never persisted; for standalone
      // re-adoption use only the matching native returned tool by this cutoff.
      const publicReadSources=(f.publicReadSources??[]).filter(r=>{
        const t=calls.get(r.toolCallId)
        return !!t&&r.returned&&t.seq===r.callSeq&&t.resultSeq===r.resultSeq&&r.callSeq<=limit&&r.resultSeq<=limit
      })
      return {failed:!!failedOperations.length,pending:false,changed:false,checks,fileErrors,failedOperations,publicReadSources,operationCount:failedOperations.length,publicPurpose:modern?'':this.committedVisibleProgressForUnit(u.unitId,limit)}
    }
    for (const turn of this.state.turns) {
      const ids=new Set(turn.units.map(u=>u.unitId)),proof=new Map(turn.units.map(u=>[u.unitId,
        factScopeForUnit(u,this.committedVisibleProgressForUnit(u.unitId),this.state.pendingConfirmation?.kind==='approval'&&turn===this.state.turns.at(-1)&&(u.unitId===this.state.activeUnitId||u.hasUserWait))]))
      // Bounded prose must satisfy the normal facts validator as well as the causal guard.
      // A later nonzero receipt cannot retroactively certify even a plain ‘command failed’.
      const invalidAt=(s:string,scope:ReturnType<typeof scopeAt>)=>unsupportedExplanation(s,scope)||!!replayed&&!!qualityText(s,256,scope,ids).issue
      const turnHasEditIssue = turn.units.some(hasUnsafeEditFacts) || (turn.stats.editFailureCount ?? 0) > 0
      for (const unit of turn.units) {
        const old = cachedById.get(unit.unitId)
        // Selectively reject cached AI for units whose replayed facts show a
        // failed, partial or unconfirmed edit; clean units in the same turn keep
        // their AI. Hits only count what was actually adopted.
        if(old?.ai){
          const ai=old.ai,deferred=ai.coverageDeferred===true
          const coverageOk=validCoverage(ai.coveredSeq,unit.seqRange[0],deferred)
          const f=proof.get(unit.unitId)!,through=deferred?ai.evidenceThroughSeq:ai.coveredSeq
          if(!coverageOk||!validateCachedUnitInterpretation(ai,f,unit.unitId,ids)||hasUnsafeEditFacts(unit)){unsafeCachedClaim=true;continue}
          const modern=r4(ai.promptVersion,ai.provenance?.promptVersion),bounded=scopeAt(unit,f,through,modern),fields=[ai.extremeTitle,ai.highSummary,ai.mediumSummary,ai.groupTitle,ai.roleReason,...(ai.lowPoints??[])]
          if(fields.some(s=>s&&invalidAt(s,bounded)) || (ai.roleHistory??[]).some(h=>
            invalidAt(h.reason,scopeAt(unit,f,anchored(through)&&anchored(h.evidenceSeq)?Math.min(through,h.evidenceSeq):0,modern)))){
            unsafeCachedClaim=true;continue
          }
        }
        if (old?.ai && old.seqRange[0] === unit.seqRange[0] && !hasUnsafeEditFacts(unit)) {
          unit.ai = clone(old.ai)
          if(unit.ai.coverageDeferred===true){
            // Accepted-but-deferred prose is reusable as text, never as coverage.
            delete (unit.ai as {coveredSeq?:number}).coveredSeq
            if(unit.ai.provenance)delete (unit.ai.provenance as {coveredSeq?:number}).coveredSeq
          } else if(Number.isSafeInteger(unit.ai.coveredSeq))certifiedThrough=Math.max(certifiedThrough,unit.ai.coveredSeq)
          refreshHistoryTimestamps(unit.ai)
          hits += 1
        }
      }
      const oldTurn = cache.turns.find((t) => t.turnId === turn.turnId)
      const deferredWay=oldTurn?.waypoint?.evidenceThroughSeq!==undefined
      const wayThrough=oldTurn?.waypoint&&(deferredWay?oldTurn.waypoint.evidenceThroughSeq:oldTurn.waypoint.coveredSeq)
      const waypointCoverageOk = !!oldTurn?.waypoint && oldTurn.waypoint.isAiGenerated===true &&
        (deferredWay?oldTurn.waypoint.coveredSeq===0&&anchored(wayThrough):validCoverage(oldTurn.waypoint.coveredSeq, 0))
      if (oldTurn?.waypoint?.isAiGenerated && !waypointCoverageOk) unsafeCachedClaim=true
      if (oldTurn?.waypoint?.isAiGenerated && waypointCoverageOk && !turnHasEditIssue) {
        const lastUnitEnd = turn.units[turn.units.length - 1]?.seqRange[1] ?? 0
        const fact = this.refreshFinalAnswer(turn, this.lastNow)
        // B2: a stale waypoint deliberately stops before the verified final
        // answer (coveredSeq < finalAnswer.seq). Such a cached AI waypoint is
        // still reusable: its coverage intentionally predates the reply, and
        // replay confirms the same late answer. Without this exception the
        // `coveredSeq >= lastUnitEnd` rule drops it on reload and the stale
        // notice disappears. It is adopted only while replay still confirms a
        // verified answer after coverage; once a newer summary covers the
        // answer, `applyFinalAnswerToWaypoint` clears the flag below.
        const staleStillValid = oldTurn.waypoint.stale === true &&
          fact.present === true &&
          typeof fact.seq === 'number' &&
          wayThrough! < fact.seq
        // Never carry a finished/aborted old waypoint onto a rewritten turn. For a
        // finished turn the AI summary must also cover its final unit, not just an
        // earlier prefix of the same turn.
        const sameEnd = turn.endReasonMissing !== true &&
          oldTurn.endedAt === turn.endedAt &&
          (oldTurn.endReason ?? '') === (turn.endReason ?? '') &&
          (turn.endedAt === undefined
            ? wayThrough! <= this.state.latestSeq
            : (wayThrough! >= lastUnitEnd || staleStillValid))
        const safeArrays=[oldTurn.waypoint.openIssues,oldTurn.waypoint.keyDecisions].every(v=>v==null||Array.isArray(v)&&v.every(s=>typeof s==='string'))
        const rawIssues=Array.isArray(oldTurn.waypoint.openIssues)?oldTurn.waypoint.openIssues:[]
        // A newly verified final answer is allowed to REMOVE an obsolete “no answer”
        // clause, never to support a diagnosis or a new achievement before its own seq.
        const issueFields=sanitizeOpenIssues(rawIssues,fact,{coveredSeq:wayThrough,turnStatus:fact.turnStatus})
        const otherFields=[oldTurn.waypoint.doneSummary,...(Array.isArray(oldTurn.waypoint.keyDecisions)?oldTurn.waypoint.keyDecisions:[]),oldTurn.topicResetReason].filter((s):s is string=>typeof s==='string'&&!!s)
        const turnProof=combineFactScopes([...proof.values()])
        // Old waypoints carried a file list outside the validated prose fields. A cache may
        // never add a confirmed target: every name must exist in this replay's public edits.
        const files=oldTurn.waypoint.filesChanged
        const currentFiles=new Set(Object.keys(turn.fileEditCounts).filter(f=>!isPrivateTargetPath(f)&&!containsPrivateTargetText(f)))
        const filesMatch=Array.isArray(files)&&files.every(f=>typeof f==='string'&&currentFiles.has(f))
        const boundedWay=combineFactScopes(turn.units.map(u=>scopeAt(u,proof.get(u.unitId)!,wayThrough,r4(oldTurn.waypoint?.provenance?.promptVersion))))
        // Legacy waypoints sometimes inherited the reducer's issue lines. If the
        // source is still the exact same prefix, rebuild the ENTIRE ordered issue
        // list locally (no matching on substrings/names, no model-text exception).
        // A safe unmarked model list remains attributed to the model. Local facts
        // do not count as proof that the model itself covered the critical result.
        const ownsPrefix=anchored(wayThrough)&&turn.units.every(u=>u.seqRange[1]<=wayThrough &&
          (u.tools??[]).every(t=>Math.max(t.seq,t.resultSeq??0,t.commandReceipt?.settledSeq??0)<=wayThrough))
        const localIssues=ownsPrefix?this.factWaypointIssues(turn):[]
        const sameLocal=issueFields.length>0&&localIssues.length===issueFields.length&&localIssues.every((v,i)=>v===issueFields[i])
        const rebuildIssues=sameLocal&&(oldTurn.waypoint.openIssuesFromFacts===true||issueFields.some(v=>qualityText(v,256,turnProof,ids).issue==='unsupported-verification'))
        const fields=rebuildIssues?otherFields:[...otherFields,...issueFields]
        // Legacy summaries sometimes only reported that the published answer lists file
        // roles. That is a claim about the answer's actual contents, not the truth of its
        // file descriptions. Require a complete, already delivered, affirmative role list;
        // the request/goal, a later reply, or an old model conclusion is never enough.
        const head=oldTurn.waypoint.doneSummary,ex=fact.excerpt
        let reportedFileRoles=false
        if(!r4(oldTurn.waypoint.provenance?.promptVersion)&&typeof head==='string'&&fact.present&&fact.hasReply!==false&&
          typeof fact.seq==='number'&&fact.seq<=wayThrough!&&typeof ex==='string'&&fact.chars===Array.from(ex).length&&
          /^(?:已(?:经)?(?:分别|逐项)?(?:整理|总结|说明|列出)了?)(?:各|多个|两个|2个)(?:文件|文档)的?(?:用途|作用|职责)[。！!]?$/u.test(head)&&
          !/[“”「」『』"'？?]|(?:示例|例如|比如|假设|如果|未能|尚未|可能|不能|不是|并非|据说|不确定)/u.test(ex)){
          const lines=ex.replace(/^(?:最终)?(?:答复|回复|总结|说明)\s*[:：]\s*/u,'').split(/[，,；;。！!\n]/u).map(v=>v.trim()).filter(Boolean)
          const names=lines.map(v=>/^([A-Za-z][\w.\/\-]{0,50})\s*(?:是|用于|负责)\s*([\p{L}\p{N}][\p{L}\p{N} /_-]{1,32})$/u.exec(v)?.[1])
          reportedFileRoles=names.length>=2&&names.every(Boolean)&&new Set(names).size===names.length&&(!/两个|2个/u.test(head)||names.length===2)
        }
        const fieldSafe=(s:string)=>(!qualityText(s,256,turnProof,ids).issue&&!invalidAt(s,boundedWay))||
          (reportedFileRoles&&s===head&&qualityText(s,256,turnProof,ids).issue==='unsupported-purpose')
        const safeWay=(!oldTurn.waypoint.openIssuesFromFacts||rebuildIssues||!issueFields.length)&&safeArrays&&filesMatch&&fields.length>0&&fields.every(fieldSafe)&&
          (deferredWay||supportsCritical(turnProof,fields))
        if(sameEnd&&!safeWay){
          unsafeCachedClaim=true
          // Do not lose a real old failure or a verified statement about a final reply
          // merely because a separate historical decision was never evidenced. No such
          // partial recovery earns coverage or status as a currently accepted reading.
          if(fact.present&&safeArrays&&filesMatch&&!oldTurn.waypoint.openIssuesFromFacts&&anchored(wayThrough)){
            const safeIssues=issueFields.filter(s=>fieldSafe(s)&&receiptClaim(s,boundedWay)==='licensed-verification').slice(0,4),safeHead=typeof head==='string'&&fieldSafe(head)?head:undefined
            const useful=reportedFileRoles||safeIssues.length>0
            if(useful){
              const part:WaypointSummary={doneSummary:safeHead??'旧小结仅部分可核实',headlineFromFacts:!safeHead,
                isAiGenerated:true,coveredSeq:0,evidenceThroughSeq:wayThrough,filesChanged:[],openIssues:safeIssues,
                keyDecisions:(oldTurn.waypoint.keyDecisions??[]).filter(s=>fieldSafe(s)).slice(0,2)}
              if(oldTurn.waypoint.provenance){part.provenance={...oldTurn.waypoint.provenance};delete (part.provenance as {coveredSeq?:number}).coveredSeq}
              turn.waypoint=part;this.applyFinalAnswerToWaypoint(turn,fact,part);this.guardHistoricalPrefix(wayThrough);hits++
            }
          }
        }
        if (sameEnd && safeWay) {
          // Copy before sanitizing so the stored cache object is never mutated
          // in place; replayed finalAnswer facts clean old "no final output"
          // issues that an older plugin version wrote into the cached waypoint.
          const adopted = clone(oldTurn.waypoint)
          if(rebuildIssues){adopted.openIssues=localIssues;adopted.openIssuesFromFacts=true}
          else delete adopted.openIssuesFromFacts
          // Pre-marker cached waypoints may be decisions-only edits of the
          // original fact headline. Never credit those words to a new model.
          if (adopted.headlineFromFacts === undefined && turn.waypoint?.isAiGenerated === false &&
              adopted.doneSummary === turn.waypoint.doneSummary) adopted.headlineFromFacts = true
          turn.waypoint = adopted
          if(deferredWay)this.guardHistoricalPrefix(wayThrough!)
          else if(Number.isSafeInteger(adopted.coveredSeq))certifiedThrough=Math.max(certifiedThrough,adopted.coveredSeq)
          turn.isTopicReset = oldTurn.isTopicReset === true
          turn.topicResetReason = oldTurn.topicResetReason
          turn.topicResetCoveredSeq = oldTurn.topicResetCoveredSeq
          turn.shiftFromPrev = oldTurn.shiftFromPrev
          if (adopted.isAiGenerated === true) this.applyFinalAnswerToWaypoint(turn, fact, adopted)
          hits += 1
        }
      }
    }
    this.state.usage = cachedUsage(cache.usage)
    this.state.usage.cacheHitCount = (this.state.usage.cacheHitCount ?? 0) + hits
    this.state.lastSeenSeq = Math.max(0, Math.min(cache.lastSeenSeq ?? 0, this.state.latestSeq))
    this.state.lastSeenAt = cache.lastSeenAt || this.state.lastSeenAt
    // A disk number is not evidence of review: only actually accepted unit /
    // waypoint text can restore the reviewed prefix; never trust a rejected block.
    const verifiedThrough=!unsafeCachedClaim&&hits>0?Math.min(persistedThrough,certifiedThrough,this.state.latestSeq):0
    if(verifiedThrough>0){this.state.coveredSeq=Math.max(this.state.coveredSeq,verifiedThrough);this.state.lastSummaryAt=cache.lastSummaryAt}
    this.updatePendingConfirmation()
    return !unsafeCachedClaim && persistedThrough<=verifiedThrough
  }

  setLive(live: boolean): void {
    this.state.live = live
  }

  /** A persisted log may end in the middle of a turn because its process died. */
  markHistoricalInactive(now: number): void {
    this.lastNow = now
    if (!this.state.live && this.turnActive) {
      this.turnActive = false
      this.state.turnActive = false
      // A historical half-finished turn is not currently blocked on a request.
      this.pendingApprovals.clear()
      this.openToolIds.clear()
      if (this.currentUnit) {
        this.currentUnit.endedAt = this.lastEventAt ?? now
        this.currentUnit.status = 'idle'
      }
      if (!TERMINAL.has(this.state.activeStatus) || this.state.activeStatus === 'thinking') this.state.activeStatus = 'idle'
    }
    this.refreshDerived(now)
  }

  /**
   * Wall clock jumped by `gapMs` (machine sleep / suspend). Shift only the
   * live elapsed-time baselines so waking up is not reported as a stall or a
   * fantastically long tool wait. Durable event times are left untouched.
   */
  noteSystemWake(now: number, gapMs: number): void {
    if (!(gapMs > 0)) return
    if (typeof this.state.lastActivityAt === 'number') this.state.lastActivityAt += gapMs
    const turn = this.currentTurn
    if (turn && this.turnActive) {
      turn.startedAt += gapMs
      for (const unit of turn.units) {
        if (unit === this.currentUnit && unit.endedAt === undefined) unit.startedAt += gapMs
        for (const tool of unit.tools ?? []) if (tool.endedAt === undefined) tool.startedAt += gapMs
      }
    }
    for (const job of this.openJobs.values()) job.startedAt += gapMs
    if (this.liveAttempt) this.liveAttempt.updatedAt += gapMs
    this.lastNow = Math.max(this.lastNow, now)
    this.refreshDerived(now)
  }

  private get lastEventAt(): number | undefined { return this.state.lastEventAt }

  private touchActivity(time: number): void {
    this.state.lastActivityAt = Math.max(this.state.lastActivityAt ?? 0, time)
    this.lastNow = Math.max(this.lastNow, time)
  }

  private touchUnit(unit: IntentUnit, seq: number, time: number): void {
    unit.seqRange[1] = Math.max(unit.seqRange[1], seq)
    if (!unit.endedAt) unit.waitMs = Math.max(0, time - unit.startedAt)
  }

  private unitIdFor(turn: TurnJourney): string {
    const n = (this.unitCounters.get(turn.turnId) ?? 0) + 1
    this.unitCounters.set(turn.turnId, n)
    return `${this.sessionId}#t${turn.turnIndex}#u${n}`
  }

  private closeUnit(unit: IntentUnit | undefined, time: number, status?: RunStatus): void {
    if (!unit) return
    unit.endedAt = Math.max(unit.endedAt ?? time, time)
    unit.status = status ?? (this.turnActive ? 'completed' : this.state.activeStatus)
    this.refreshUnitFacts(unit, unit.endedAt)
    this.refreshUnitImportance(unit)
  }

  private startUnit(turn: TurnJourney, stepKey: string | undefined, reason: IntentUnit['splitReason'], at: number, seq: number, moveCurrentStep = false, linked?:{id:string;name:string}): IntentUnit {
    const old = this.currentUnit
    if (old) {
      if (moveCurrentStep && this.currentStepKey) {
        old.stepIds = old.stepIds.filter((s) => s !== this.currentStepKey)
        if (old.stepIds.length === 0 && old.toolCallIds.length === 0) {
          const idx = turn.units.indexOf(old)
          if (idx >= 0) turn.units.splice(idx, 1)
          this.unitsById.delete(old.unitId)
        } else {
          this.closeUnit(old, at, 'completed')
        }
      } else {
        this.closeUnit(old, at, 'completed')
      }
    }
    const unit: IntentUnit = {
      unitId: this.unitIdFor(turn), turnId: turn.turnId, sessionId: this.sessionId,
      stepIds: stepKey ? [stepKey] : [], toolCallIds: [], seqRange: [seq, seq],
      startedAt: at, status: this.turnActive ? 'thinking' : this.state.activeStatus, splitReason: reason,
      factTitle: '分析当前问题', fileChanges: [],
      editTargets: [], failedEditTargets: [], unconfirmedEditTargets: [],
      editFailureCount: 0, editConfirmedCount: 0,
      repeatedEditFiles: {}, errorCount: 0, retryCount: 0,
      hasUserWait: false, waitMs: 0, importance: 'normal', tools: [],
    }
    // A public statement immediately before the first call of a new phase
    // belongs to that same step. Move its proof with the step, never across
    // a receipt, a duplicate step, or a turn boundary.
    const link=this.pendingNoteLink
    if(moveCurrentStep&&linked&&link&&link.seq===seq-1&&link.calls.get(linked.id)===linked.name&&old&&stepKey&&this.currentStepKey===stepKey&&old.turnId===turn.turnId){
      const n=this.semanticNotes.get(stepKey),source=n&&this.sourceMeta.get(n)
      if(n&&source&&n.seq===seq-1&&n.unitId===old.unitId&&n.turnId===unit.turnId&&
         n.sessionId===this.sessionId&&source.stepSeq<n.seq&&source.goalSeq===turn.publicUserGoal?.seq&&
         old.seqRange[1]===n.seq&&old.seqRange[0]<n.seq&&
         !(old.tools??[]).some(t=>t.stepId===stepKey||t.seq>=n.seq||(t.resultSeq??0)>=n.seq)&&
         !turn.units.some(u=>u.stepIds.includes(stepKey))){
        const moved={...n,unitId:unit.unitId}
        if(this.foldedProgress.has(n))this.foldedProgress.add(moved)
        this.sourceMeta.set(moved,source);this.semanticNotes.set(stepKey,moved)
        unit.seqRange[0]=n.seq;old.seqRange[1]=n.seq-1
      }
    }
    turn.units.push(unit)
    this.unitsById.set(unit.unitId, unit)
    this.currentUnit = unit
    this.currentPhase = undefined
    this.state.activeUnitId = unit.unitId
    return unit
  }

  private ensureCurrentTurn(seq: number, time: number): TurnJourney {
    if (!this.currentTurn) {
      const turn = makeTurn(`${this.sessionId}#t1`, 1, time)
      this.state.turns.push(turn)
      this.currentTurn = turn
      this.stepKeysByTurn.set(turn.turnId, new Set())
    }
    return this.currentTurn
  }

  private ensureUnit(seq: number, time: number): IntentUnit {
    const turn = this.ensureCurrentTurn(seq, time)
    return this.currentUnit ?? this.startUnit(turn, this.currentStepKey, 'turn_boundary', time, seq)
  }

  private stepKey(turn: number, step: number): string { return `t${turn}:s${step}` }

  /**
   * Rebuild all deterministic edit facts of one unit from its tool records.
   * Never increments counters from events: pending, duplicate, late and
   * replayed results therefore converge on the same numbers.
   */
  private refreshUnitFacts(unit: IntentUnit, now: number, turnOverride?: TurnJourney): void {
    const tools = unit.tools ?? []
    const turn = turnOverride ?? (this.currentTurn?.turnId === unit.turnId
      ? this.currentTurn
      : this.state.turns.find((t) => t.turnId === unit.turnId))
    unit.factTitle = factTitleForTools(tools)
    unit.errorCount = tools.filter((t) => t.isError === true).length
    const rawConfirmed: string[] = []
    const rawFailed: string[] = []
    const rawTargets: string[] = []
    let editFailureCount = 0
    for (const t of tools) {
      if (!t.isStructuredFileEdit) continue
      const requested = uniquePaths(t.editedPaths ?? (t.targetPath ? [t.targetPath] : []))
      const confirmed = uniquePaths(t.confirmedEditedPaths ?? [])
      const failed = uniquePaths(t.failedEditedPaths ?? [])
      rawTargets.push(...requested, ...confirmed, ...failed)
      rawConfirmed.push(...confirmed)
      rawFailed.push(...failed)
      if (t.editOutcome === 'failed' || (t.editOutcome === 'partial' && failed.length > 0)) editFailureCount += 1
    }
    const fileChanges = uniquePaths(rawConfirmed)
    const editTargets = uniquePaths(rawTargets)
    const failedEditTargets = uniquePaths(rawFailed)
    const confirmedSet = new Set(fileChanges)
    const failedSet = new Set(failedEditTargets)
    unit.fileChanges = fileChanges
    unit.editTargets = editTargets
    unit.failedEditTargets = failedEditTargets
    unit.unconfirmedEditTargets = editTargets.filter((p) => !confirmedSet.has(p) && !failedSet.has(p))
    unit.editFailureCount = editFailureCount
    unit.editConfirmedCount = fileChanges.length
    unit.waitMs = tools.reduce((sum, t) => sum + Math.max(0, (t.endedAt ?? now) - t.startedAt), 0)
    const batch = statusForToolBatch(tools, now)
    if (batch.waitingUser) unit.hasUserWait = true
    if (turn) {
      const counts = turn.fileEditCounts
      const repeated: Record<string, number> = {}
      for (const f of fileChanges) if ((counts[f] ?? 0) >= REPEATED_EDIT_THRESHOLD) repeated[f] = counts[f]
      unit.repeatedEditFiles = repeated
    } else {
      unit.repeatedEditFiles = {}
    }
  }

  /**
   * Rebuild turn-level edit facts from confirmed tool outcomes only. One
   * successful/partial structured tool adds +1 per confirmed path; failed,
   * pending and unknown targets never enter `fileEditCounts`.
   */
  private recomputeTurnEditFacts(turn: TurnJourney): void {
    const counts: Record<string, number> = {}
    for (const unit of turn.units) {
      for (const tool of unit.tools ?? []) {
        if (!tool.isStructuredFileEdit) continue
        if (tool.editOutcome !== 'success' && tool.editOutcome !== 'partial') continue
        for (const path of uniquePaths(tool.confirmedEditedPaths ?? [])) {
          counts[path] = (counts[path] ?? 0) + 1
        }
      }
    }
    turn.fileEditCounts = counts
    turn.stats.repeatedEditCount = Object.values(counts).filter((n) => n >= REPEATED_EDIT_THRESHOLD).length
  }

  private refreshUnitImportance(unit: IntentUnit): void {
    if (
      unit.errorCount > 0 || unit.hasUserWait || unit.retryCount > 0 ||
      Object.keys(unit.repeatedEditFiles).length > 0 ||
      (unit.editFailureCount ?? 0) > 0 || (unit.failedEditTargets?.length ?? 0) > 0 ||
      (unit.unconfirmedEditTargets?.length ?? 0) > 0 ||
      unit.ai?.isDirectionChange || unit.ai?.role === 'detour'
    ) {
      unit.importance = 'high'; return
    }
    const tools = unit.tools ?? []
    if (tools.length > 0 && tools.every((t) => t.intentCategory === 'read' || t.intentCategory === 'search' || t.intentCategory === 'web')) unit.importance = 'low'
    else unit.importance = 'normal'
  }

  private refreshStatus(): void {
    if (!this.turnActive) return
    if (this.pendingApprovals.size > 0) { this.state.activeStatus = 'waiting_user'; return }
    if (this.retryInfo) { this.state.activeStatus = 'retrying'; return }
    const open = Array.from(this.openToolIds).map((id) => this.toolsById.get(id)).filter((t): t is ToolActivity => !!t)
    if (open.some((t) => t.intentCategory === 'ask_user')) { this.state.activeStatus = 'waiting_user'; return }
    if (open.length > 0) { this.state.activeStatus = 'waiting_tool'; return }
    if (this.openJobs.size > 0) { this.state.activeStatus = 'waiting_background'; return }
    this.state.activeStatus = 'thinking'
  }

  private updatePendingConfirmation(): void {
    if (!this.turnActive) { this.state.pendingConfirmation = null; return }
    if (this.pendingApprovals.size > 0) {
      const a = this.pendingApprovals.values().next().value as ActiveApproval
      this.state.pendingConfirmation = { kind: 'approval', label: a.toolName ? `工具 ${a.toolName} 请求确认` : '工具请求确认', since: a.since }
      return
    }
    const openAsk = Array.from(this.openToolIds).map((id) => this.toolsById.get(id)).find((t) => t && t.intentCategory === 'ask_user')
    if (openAsk) {
      this.state.pendingConfirmation = { kind: 'question', label: openAsk.targetSummary || '回答一个问题', since: openAsk.startedAt }
    } else this.state.pendingConfirmation = null
  }

  private refreshStats(turn: TurnJourney, now: number): void {
    const units = turn.units
    const tools = units.flatMap((u) => u.tools ?? [])
    turn.stats.stepCount = this.stepKeysByTurn.get(turn.turnId)?.size ?? 0
    turn.stats.toolCount = tools.length
    turn.stats.errorCount = tools.filter((t) => t.isError === true).length
    turn.stats.retryCount = units.reduce((n, u) => n + u.retryCount, 0)
    turn.stats.ruledOutCount = units.filter((u) => u.ai?.role === 'ruled_out').length
    turn.stats.detourCount = units.filter((u) => u.ai?.role === 'detour').length
    turn.stats.tangentCount = units.filter((u) => u.ai?.role === 'tangent').length
    turn.stats.repeatedEditCount = Object.values(turn.fileEditCounts).filter((n) => n >= REPEATED_EDIT_THRESHOLD).length
    turn.stats.editFailureCount = tools.filter((t) =>
      t.isStructuredFileEdit === true &&
      (t.editOutcome === 'failed' || (t.editOutcome === 'partial' && (t.failedEditedPaths?.length ?? 0) > 0)),
    ).length
    turn.stats.confirmedEditCount = Object.keys(turn.fileEditCounts).length
    turn.stats.durationMs = Math.max(0, (turn.endedAt ?? Math.max(turn.startedAt, now)) - turn.startedAt)
  }

  private factDetail(unit: IntentUnit, now: number): string {
    const tools = unit.tools ?? []
    if (tools.length === 0) {
      if (this.state.activeStatus === 'retrying') return '模型连接异常，等待自动重试。'
      return this.turnActive ? '本轮尚未出现可核实的行动。' : ''
    }
    const open = tools.filter((t) => t.endedAt === undefined)
    if (open.length > 0) {
      const labels = uniquePaths(open.map((t) => t.actionLabelZh)).slice(0, 2).join('、')
      const oldest = Math.min(...open.map((t) => t.startedAt))
      return `正在等待：${labels || '工具返回'}（已 ${formatDuration(Math.max(0, now - oldest))}）`
    }
    const observation = observedResult(unit)
    if (observation && !tools.some(t=>t.commandReceipt || t.isError)) return observation
    const parts: string[] = [`${tools.length} 次工具调用已返回`]
    const files = unit.fileChanges
    if (files.length > 0) parts.push(`涉及 ${files.length} 个文件`)
    if ((unit.failedEditTargets?.length ?? 0) > 0) parts.push(`修改失败 ${unit.failedEditTargets!.length} 个目标`)
    if ((unit.unconfirmedEditTargets?.length ?? 0) > 0) parts.push(`修改待确认 ${unit.unconfirmedEditTargets!.length} 个目标`)
    if (unit.errorCount > 0) parts.push(`${unit.errorCount} 次报错`)
    return `${parts.join('，')}。`
  }

  private factWaypointIssues(turn:TurnJourney):string[]{
    const issueLines: string[] = []
    for (const u of turn.units) {
      const failed = u.failedEditTargets ?? []
      const unconfirmed = u.unconfirmedEditTargets ?? []
      if (failed.length > 0) {
        const name = failed.length > 1 ? `${basename(failed[0])} 等 ${failed.length} 个目标` : basename(failed[0])
        // Give each failed call its own written-file count: a parallel unrelated
        // edit in this action does not partly confirm this call's failed target.
        const origins=(u.tools ?? []).filter(t => t.isStructuredFileEdit && (t.failedEditedPaths?.length ?? 0) > 0)
        if (!origins.length) issueLines.push(`修改失败：${name}`)
        for (const origin of origins) {
          const paths=uniquePaths(origin.failedEditedPaths ?? [])
          const target=paths.length > 1 ? `${basename(paths[0])} 等 ${paths.length} 个目标` : basename(paths[0])
          const n=uniquePaths(origin.confirmedEditedPaths ?? []).length
          issueLines.push(`修改失败：${target}，本次确认改动 ${n}`)
        }
      }
      if (unconfirmed.length > 0) {
        const name = unconfirmed.length > 1 ? `${basename(unconfirmed[0])} 等 ${unconfirmed.length} 个目标` : basename(unconfirmed[0])
        issueLines.push(`修改结果待确认：${name}`)
      }
      if (u.errorCount > 0 && failed.length === 0) issueLines.push(`${u.factTitle}：${u.errorCount} 次报错`)
    }
    return Array.from(new Set(issueLines)).slice(0, 4)
  }

  private ensureFactWaypoint(turn: TurnJourney, seq: number): WaypointSummary {
    if (turn.waypoint) return turn.waypoint
    const files = Object.keys(turn.fileEditCounts)
    const unitsWithError = turn.units.filter((u) => u.errorCount > 0)
    const failedTargets = uniquePaths(turn.units.flatMap((u) => u.failedEditTargets ?? []))
    const unconfirmedTargets = uniquePaths(turn.units.flatMap((u) => u.unconfirmedEditTargets ?? []))
    const openIssues=this.factWaypointIssues(turn)
    const endedCleanly = turn.endReason === 'completed'
    const lead = endedCleanly ? '完成' : turn.endReason === 'aborted' || turn.endReason === 'interrupted' || turn.endReason === 'forked'
      ? '本轮中止前已进行'
      : turn.endReason === undefined
        ? (turn.endedAt === undefined && this.turnActive && this.currentTurn === turn ? '本轮进行中，已进行' : '本轮结束状态未记录，已进行')
        : '本轮未完成，已进行'
    const confirmedCount = files.length
    const errorSuffix = turn.stats.errorCount > 0 ? `，报错 ${turn.stats.errorCount} 次` : ''
    let tail = ''
    if (failedTargets.length > 0) {
      tail = `本轮合计：修改失败（涉及 ${failedTargets.length} 个目标，确认改动 ${confirmedCount} 个文件）` +
        `${unconfirmedTargets.length > 0 ? `，另有 ${unconfirmedTargets.length} 个目标待确认` : ''}${errorSuffix}`
    } else if (unconfirmedTargets.length > 0) {
      tail = `本轮合计：修改结果待确认（涉及 ${unconfirmedTargets.length} 个目标，确认改动 ${confirmedCount} 个文件）${errorSuffix}`
    } else if (unitsWithError.length > 0) {
      tail = `仍有 ${unitsWithError.length} 个行动出现报错${confirmedCount > 0 ? `，确认改动 ${confirmedCount} 个文件` : ''}`
    } else if (confirmedCount > 0) {
      tail = `修改了 ${confirmedCount} 个文件`
    }
    const head = `${lead} ${turn.stats.stepCount} 个执行步骤、整理为 ${turn.units.length} 个行动、${turn.stats.toolCount} 次工具调用`
    const readResult = observedResult({tools:turn.units.flatMap(u=>u.tools??[])})
    const doneSummary = endedCleanly && readResult && !unitsWithError.length && !confirmedCount && !failedTargets.length && !unconfirmedTargets.length ? readResult : shortTitle(tail ? `${head}，${tail}` : head, 80)
    turn.waypoint = {
      doneSummary, filesChanged: files, openIssues, shiftFromPrev: turn.shiftFromPrev,
      keyDecisions: [], coveredSeq: seq, isAiGenerated: false, headlineFromFacts:true,
    }
    return turn.waypoint
  }

  private refreshDerived(now: number, activeOnly=false): void {
    this.lastNow = now
    delete this.state.activeHeadlineProvenance
    for (const turn of this.state.turns) {
      // No ended turn depends on a stream frame or new step in the open turn.
      // Late receipts, hydration, AI patches and exported snapshots use the full pass.
      if(activeOnly && turn!==this.currentTurn && turn.endedAt!==undefined)continue
      this.refreshStats(turn, now)
      const fact = this.refreshFinalAnswer(turn, now)
      // A verified final answer invalidates "no final summary/output" claims
      // in any AI waypoint of this turn (covered or late-arriving answer).
      if (fact.present) this.applyFinalAnswerToWaypoint(turn, fact)
    }
    const turn = this.currentTurn
    if (!turn) {
      this.state.activeAlert = undefined
      this.state.alerts = []
      return
    }
    for (const unit of turn.units) {
      this.refreshUnitFacts(unit, now, turn)
      this.refreshUnitImportance(unit)
      if (unit === this.currentUnit) unit.status = this.state.activeStatus
    }
    // duration/status for an open active unit
    if (this.currentUnit && !this.currentUnit.endedAt && this.turnActive) {
      this.currentUnit.status = this.state.activeStatus
      this.currentUnit.seqRange[1] = Math.max(this.currentUnit.seqRange[1], this.state.latestSeq)
    }
    this.state.activeStatus = this.state.activeStatus
    this.state.turnActive = this.turnActive
    this.state.liveAttempt = this.liveAttempt ? {
      attemptId: this.liveAttempt.attemptId, turn: this.liveAttempt.turn, step: this.liveAttempt.step,
      reasoningChars: 0, // Deprecated compatibility field; private content is never counted.
       textChars: 0, updatedAt: this.liveAttempt.updatedAt,
    } : null
    this.state.retryInfo = this.retryInfo ? { ...this.retryInfo } : undefined
    this.updatePendingConfirmation()

    const displayUnit = this.currentUnit ?? turn.units[turn.units.length - 1]
    const ai = displayUnit?.ai
    const overrideUsable = this.activeOverride && displayUnit && this.activeOverride.coveredSeq >= displayUnit.seqRange[0]
    if (this.turnActive && displayUnit && overrideUsable && this.activeOverride) {
      this.state.activeHeadline = this.activeOverride.headline
      this.state.activeDetail = this.activeOverride.detail ?? this.factDetail(displayUnit, now)
      this.state.activeNext = this.activeOverride.next
      this.state.activeHeadlineSource = 'ai'
      if (this.activeOverride.provenance) this.state.activeHeadlineProvenance = {...this.activeOverride.provenance}
      this.state.activeHeadlineUpdatedAt = this.activeOverride.generatedAt
      this.state.activeHeadlineCoveredSeq = this.activeOverride.coveredSeq
    } else if (displayUnit && this.turnActive) {
      const hasAiTitle = !!ai?.extremeTitle && ai.headlineFromFacts !== true &&
        (ai.headlineFromFacts === false || ai.extremeTitle !== shortTitle(displayUnit.factTitle, 16))
      this.state.activeHeadline = hasAiTitle ? ai!.extremeTitle : displayUnit.factTitle
      this.state.activeDetail = (hasAiTitle && ai?.highSummary) || this.factDetail(displayUnit, now)
      this.state.activeNext = undefined
      this.state.activeHeadlineSource = hasAiTitle ? 'ai' : 'fact'
      if (hasAiTitle && ai?.provenance) this.state.activeHeadlineProvenance = {...ai.provenance}
      this.state.activeHeadlineUpdatedAt = hasAiTitle ? ai?.generatedAt : undefined
      this.state.activeHeadlineCoveredSeq = hasAiTitle ? ai?.coveredSeq : undefined
    } else {
      // Latest turn is terminal (or has ended): prefer its summary, never invent a "done" tone for aborted turns.
      const wp = turn.waypoint
      const outcome = resolveTurnOutcome(turn, this.state)
      // B2: a stale AI waypoint predicates the verified final answer; never
      // promote its old doneSummary as the terminal "current" headline.
      const wpStale = wp?.stale === true
      const fallbackHeadline = outcome.state === 'completed' ? '本轮已完成'
        : outcome.state === 'aborted' ? '本轮已中止'
          : outcome.state === 'interrupted' ? '本轮已中断'
            : outcome.state === 'incomplete' ? '结束状态未记录（未确认完成）'
              : '本轮未完成'
      this.state.activeHeadline = (!wpStale && wp?.doneSummary) || fallbackHeadline
      this.state.activeDetail = outcome.state === 'aborted'
        ? '本轮已中止，仅保留已发生的事实。'
        : outcome.state === 'interrupted'
          ? '本轮已中断，仅保留已发生的事实。'
          : outcome.state === 'incomplete'
            ? '未记录结束状态，未确认完成。'
            : ''
      this.state.activeNext = undefined
      const hasAiTitle = wp?.isAiGenerated === true && wp.headlineFromFacts !== true && !!wp.doneSummary?.trim() && !wpStale
      this.state.activeHeadlineSource = hasAiTitle ? 'ai' : 'fact'
      if (hasAiTitle && wp?.provenance) this.state.activeHeadlineProvenance = {...wp.provenance}
      this.state.activeHeadlineUpdatedAt = hasAiTitle ? this.state.lastSummaryAt : undefined
      this.state.activeHeadlineCoveredSeq = wpStale ? undefined : wp?.coveredSeq
    }
    const alerts = computeAlerts(this.state, now)
    this.state.alerts = alerts
    this.state.activeAlert = pickPrimaryAlert(alerts)
  }

  /**
   * Rebuild the deterministic final-answer fact of one turn from committed
   * events only:
   * - `present` requires: turn ended with `completed`; a visible text
   *   candidate exists; that assistant message had no tool-call blocks; no
   *   tool call/result or tool-call message followed the text; no tool was
   *   still open when the turn ended; no job/approval/retry was pending then.
   * - aborted/failed/interrupted turns and active turns never present as true.
   * - intermediate visible text is still recorded as seq/time/excerpt candidate
   *   with `present:false` so callers can distinguish "text seen, not final".
   */
  // Only memoize the pure clause split, by array identity and exact contents.
  // No journey, owner, raw input stream or authorization survives here.
  private issueMemo = new WeakMap<readonly string[],{source:string[];items:string[]}>()
  private openIssueItems(issues:readonly string[]|undefined):string[]{
    if(!issues?.length)return []
    const old=this.issueMemo.get(issues)
    if(old&&issues.length===old.source.length&&old.source.every((v,i)=>v===issues[i]))return old.items.slice()
    const items=realRemainingIssueItems(issues)
    if(issues.length<=32)this.issueMemo.set(issues,{source:issues.slice(),items:items.slice()})
    return items
  }
  private refreshFinalAnswer(turn: TurnJourney, _now: number): FinalAnswerFact {
    const draft = this.answerDrafts.get(turn.turnId)
    const tools = turn.units.flatMap((u) => u.tools ?? [])
    const pendingTools = tools.filter((t) => t.endedAt === undefined)
    const lastAssistantToolSeq = this.answerToolSeqs.get(turn.turnId)
    const ended = turn.endedAt !== undefined
    const isCurrentActive = !ended && this.turnActive && this.currentTurn === turn
    const status = ended
      ? (turn.endReason ?? 'incomplete')
      : (isCurrentActive ? 'active' : 'incomplete')
    // Only an explicit host `completed` reason is a verified final delivery.
    // A missing endReason (including turn/end without reason.kind) is never success.
    const explicitCompleted = ended && turn.endReason === 'completed'
    let present = false
    if (
      explicitCompleted && draft && !draft.hadToolCalls &&
      pendingTools.length === 0 && !this.endedWithPendingWork.has(turn.turnId)
    ) {
      const toolAfterText = tools.some((t) => t.seq > draft.seq || (t.resultSeq ?? 0) > draft.seq)
      const toolMessageAfterText = lastAssistantToolSeq !== undefined && lastAssistantToolSeq > draft.seq
      present = !toolAfterText && !toolMessageAfterText
    }
    const wpCoverage = turn.waypoint && typeof turn.waypoint.coveredSeq === 'number' && Number.isFinite(turn.waypoint.coveredSeq)
      ? turn.waypoint.coveredSeq
      : undefined
    const blockers: string[] = []
    if (isCurrentActive) {
      if (this.pendingApprovals.size > 0) blockers.push('等待用户确认')
      if (this.retryInfo) blockers.push('模型连接重试中')
      if (this.openJobs.size > 0) blockers.push('后台任务尚未结束')
    }
    // AI-authored openIssues prose stays in the waypoint (AI layer) so facts-only
    // masking cannot leak it through finalAnswer; the prompt merges sanitized
    // real openIssues into remainingWorkItems. Fact waypoints are deterministic
    // and may contribute their issue text directly.
    const wpIsAi = turn.waypoint?.isAiGenerated === true
    const realIssueItems = this.openIssueItems(turn.waypoint?.openIssues)
    const remainingWork = deriveRemainingWork(turn, {
      active: isCurrentActive,
      activeStatus: this.state.activeStatus,
      blockers,
      issues: wpIsAi ? [] : realIssueItems,
    })
    if (wpIsAi && realIssueItems.length > 0) {
      remainingWork.state = 'known'
      remainingWork.basis = Array.from(new Set([...(remainingWork.basis ?? []), 'open_issues']))
    }
    const fact: FinalAnswerFact = {
      present,
      hasReply: present,
      ...(draft ? { seq: draft.seq, time: draft.time, excerpt: draft.excerpt, chars: draft.chars } : {}),
      ...(draft?.outcome ? { outcome: draft.outcome } : {}),
      turnStatus: status,
      answerCovered: present && draft !== undefined && wpCoverage !== undefined ? wpCoverage >= draft.seq : false,
      ...(wpCoverage !== undefined ? { coverageSeq: wpCoverage } : {}),
      remainingWork,
      hasUnfinishedWork: remainingWork.state === 'known',
    }
    turn.finalAnswer = fact
    return fact
  }

  /** Deterministic pending-work check used right before an assistant text is treated as delivered. */
  private hasOpenToolWork(turn: TurnJourney): boolean {
    if (this.pendingApprovals.size > 0 || this.retryInfo) return true
    for (const unit of turn.units) {
      for (const tool of unit.tools ?? []) if (tool.endedAt === undefined) return true
    }
    for (const job of this.openJobs.values()) {
      if (!job.turnId || job.turnId === turn.turnId) return true
    }
    return false
  }

  /**
   * Provisional final-answer view used while the turn is still active: a
   * text-only assistant message with no tool work after it is already a
   * delivered reply, so an in-flight AI summary that lands after the text must
   * not re-introduce "no final output" issues. Cleared/restored if a tool call
   * follows or the turn ends non-completed.
   */
  private provisionalFinalFact(turn: TurnJourney): FinalAnswerFact | undefined {
    if (turn.endedAt !== undefined || !this.turnActive || turn !== this.currentTurn) return undefined
    const draft = this.answerDrafts.get(turn.turnId)
    if (!draft || draft.hadToolCalls) return undefined
    if (this.hasOpenToolWork(turn)) return undefined
    const tools = turn.units.flatMap((u) => u.tools ?? [])
    if (tools.some((t) => t.seq > draft.seq || (t.resultSeq ?? 0) > draft.seq)) return undefined
    const lastAssistantToolSeq = this.answerToolSeqs.get(turn.turnId)
    if (lastAssistantToolSeq !== undefined && lastAssistantToolSeq > draft.seq) return undefined
    return {
      present: true, seq: draft.seq, time: draft.time, excerpt: draft.excerpt, chars: draft.chars,
      outcome: draft.outcome,
      hasReply: true, turnStatus: 'completed', answerCovered: false,
      remainingWork: { state: 'unknown', items: [] }, hasUnfinishedWork: false,
    }
  }

  private stashProvisionalIssues(turnId: string, removed: string[]): void {
    if (removed.length === 0) return
    const prior = this.provisionalIssues.get(turnId) ?? []
    this.provisionalIssues.set(turnId, Array.from(new Set([...prior, ...removed])))
  }

  /**
   * Sanitize one AI waypoint's openIssues with a verified final-answer fact.
   * `coveredSeq < fact.seq` means the answer arrived after the summary's
   * coverage: the false "not output" claims are removed and the waypoint is
   * marked stale (not rewritten, never auto-completed). With `stashRemoved`
   * the removed items are remembered so an aborted/intermediate turn can
   * restore them.
   */
  private applyFinalAnswerToWaypoint(
    turn: TurnJourney,
    fact: FinalAnswerFact,
    target: WaypointSummary | undefined = turn.waypoint,
    options: { stashRemoved?: boolean } = {},
  ): boolean {
    const wp = target
    if (!wp || wp.isAiGenerated !== true) return false
    const before = wp.openIssues ?? []
    const next = sanitizeOpenIssues(before, fact, { coveredSeq: wp.coveredSeq, turnStatus: fact.turnStatus })
    let changed = false
    if (next.length !== before.length || next.some((x, i) => x !== before[i])) {
      wp.openIssues = next
      changed = true
      if (options.stashRemoved) {
        this.stashProvisionalIssues(turn.turnId, before.filter((x) => !next.includes(x)))
      }
    }
    if (fact.present && typeof fact.seq === 'number') {
      if (wp.coveredSeq < fact.seq) {
        if (wp.stale !== true) { wp.stale = true; changed = true }
      } else if (wp.stale === true) {
        delete wp.stale
        changed = true
      }
    }
    return changed
  }

  /**
   * Undo a provisional cleanup when the turn turns out not to be delivered
   * (a tool call follows, a new step starts, or the turn aborts/fails).
   */
  private restoreProvisionalIssues(turn: TurnJourney): boolean {
    const removed = this.provisionalIssues.get(turn.turnId)
    if (!removed || removed.length === 0) return false
    this.provisionalIssues.delete(turn.turnId)
    const wp = turn.waypoint
    if (!wp || wp.isAiGenerated !== true) return false
    const existing = wp.openIssues ?? []
    const restored = Array.from(new Set([...removed.filter((x) => !existing.includes(x)), ...existing])).slice(0, 4)
    if (restored.length === existing.length && restored.every((x, i) => x === existing[i])) return false
    wp.openIssues = restored
    if (wp.stale === true) delete wp.stale
    return true
  }

  apply(eventInput: unknown, now = Date.now()): boolean {
    if (!eventInput || typeof eventInput !== 'object') return false
    let event = eventInput as { type?: string; seq?: number; time?: number; surfaceOp?: unknown; data?: Record<string, any> }
    if (typeof event.type !== 'string') return false
    const seq = typeof event.seq === 'number' ? event.seq : this.state.latestSeq
    const time = typeof event.time === 'number' ? event.time : now
    const previousLatestSeq = this.state.latestSeq
    // Repeated or reordered cursors cannot corroborate a unique human append. Invalidate only ephemeral P025 proof.
    if(event.type!=='session'&&Number.isSafeInteger(event.seq)&&seq<=previousLatestSeq){
      if(this.generationGoal?.seq===seq)this.generationGoal=undefined
      for(const n of this.semanticNotes.values())if(n.seq===seq)this.sourceMeta.delete(n)
    }
    if (event.type !== 'session') {
      this.eventCount += 1
      if (this.firstSeq === undefined || seq < this.firstSeq) this.firstSeq = seq
      if (seq > this.state.latestSeq) this.state.latestSeq = seq
      this.recentEvents.push(`${seq}:${event.type}`)
      if (this.recentEvents.length > 5) this.recentEvents.shift()
      this.state.lastSeqHash = seqSignature(this.firstSeq ?? seq, this.state.latestSeq, this.eventCount, this.recentEvents)
      this.state.lastEventAt = Math.max(this.state.lastEventAt ?? 0, time)
    }
    // Do not evaluate a body getter on any rejected event. Cursor/clock may advance,
    // but a rejected row cannot settle a call, fill a goal, schedule or restore cached prose.
    const reject=()=>{
      const mark=[seq,event.type,'public-source-rejected-v1']
      this.factPrefix.add(mark);this.priorReadingPrefix.add(mark);this.readingPrefix.add(mark)
      return false
    }
    let rawResult:unknown
    let data:Record<string,any>
    if(event.type==='tool/call'||event.type==='tool/result'||event.type==='user/message'){
      if(!publicPart(event)||!Number.isSafeInteger(event.seq)||Number(event.seq)<0||!Number.isSafeInteger(event.time))return reject()
      if(event.type==='tool/call'){
        const turn=this.currentTurn,open=this.publicOpenCommandStep
        if(!turn||!this.semanticTurnStart||!open||seq<=open.seq||!this.ownsLiveCommandStep(open.turn,open.step)||this.semanticTurnStart.turn!==open.turn||this.state.turns.filter(t=>t.turnId===turn.turnId).length!==1)return reject()
        const h=publicToolCall(event,this.sessionId,open.turn,open.step);if(!h)return reject()
        const prior=this.toolsById.get(h.id);if(prior){if(prior.seq!==seq){
          this.publicToolOwners.delete(h.id);revokeNodeSpec(prior)
          if(prior.toolName==='present'){
            const affected=this.state.turns.filter(t=>t.turnId===prior.turnId)
            for(const priorTurn of affected){delete priorTurn.presentedMaterialCount;delete priorTurn.presentedMaterialThroughSeq}
            if(affected.includes(turn))(this.#presentedMaterials??=new PresentedMaterials()).invalidate()
          }
        }return reject()}
        const args=ownValue(h.data,'arguments');if(typeof args!=='string'||args.length>524288)return reject()
        data={turn:open.turn,step:open.step,callId:h.id,name:h.name,arguments:args,...h.retry};event={type:'tool/call',seq,time,data}
      }else if(event.type==='tool/result'){
        const h=resultMetadata(event,this.sessionId);if(!h)return reject()
        const origin=this.publicToolOwners.get(h.id),tool=origin?.tool
        if(!origin||!tool||this.toolsById.get(h.id)!==tool||tool.resultSeq!==undefined||origin.t!==h.turn||origin.step!==h.step||origin.seq>=seq||tool.sessionId!==this.sessionId||tool.toolCallId!==h.id||tool.stepId!==this.stepKey(h.turn,h.step)||tool.turnId!==this.sessionId+'#t'+h.turn)return reject()
        const projected=projectToolResult(event,h,origin.seq,origin.tool,this.#receiptRoot);if(!projected)return reject()
        event=projected;data=projected.data;rawResult=data.arrivalOnly?undefined:h.d
      }else{
        const t=this.currentTurn,anchor=this.semanticTurnStart
        if(!t||!anchor||!this.turnActive||t.endRecorded||t.endedAt!==undefined||t.turnIndex!==anchor.turn||seq<=anchor.seq||this.state.turns.filter(v=>v.turnId===t.turnId).length!==1)return reject()
        const d=publicUserInput(event,this.sessionId,t.turnIndex);if(!d)return reject();data=d;event={type:'user/message',surfaceOp:'append',seq,time,data}
      }
    }else if(event.type==='assistant/message'){
      const t=this.currentTurn,anchor=this.semanticTurnStart
      if(!publicPart(event)||!t||this.state.turns.filter(v=>v.turnId===t.turnId).length!==1)return reject()
      const h=ownValue(event,'data'),n=ownValue(h,'turn'),s=ownValue(h,'step');if(n!==t.turnIndex)return reject()
      // A late public append for an already-ended turn is still native evidence
      // (B1/B42 late reply); while a turn is active it must stay inside an owned open step.
      const ended=t.endRecorded||t.endedAt!==undefined||!this.turnActive
      if(ended){if(seq<=previousLatestSeq)return reject()}
      else if(!anchor||n!==anchor.turn||seq<=anchor.seq||!this.publicOpenCommandStep||seq<=this.publicOpenCommandStep.seq||!this.ownsLiveCommandStep(n,s))return reject()
      // A newer native append on the very same open step supersedes its earlier P025 citation,
      // even when the new body is ineligible. Invalidate the old witness using envelope metadata only.
      if(!ended&&ownValue(event,'surfaceOp')==='append'&&Number.isSafeInteger(event.seq)&&seq>previousLatestSeq&&
         this.publicOpenCommandStep&&s===this.publicOpenCommandStep.step){
        const old=this.semanticNotes.get(this.stepKey(t.turnIndex,Number(s)));if(old)this.sourceMeta.delete(old)
      }
      const safe=publicAssistant(event,this.sessionId);if(!safe)return reject();data=safe;event={type:'assistant/message',surfaceOp:'append',seq,time,data}
    }else if(event.type==='deliverables/presented'){
      const turn=this.currentTurn,open=this.publicOpenCommandStep,anchor=this.semanticTurnStart
      if(!turn||!open||!anchor||!this.turnActive||anchor.turn!==turn.turnIndex||
        this.state.turns.filter(t=>t.turnId===turn.turnId).length!==1)return reject()
      const rawCall=ownValue(ownValue(event,'data'),'callId')
      const origin=typeof rawCall==='string'?this.publicToolOwners.get(rawCall):undefined
      if(!origin||origin.tool!==this.toolsById.get(rawCall)||!this.ownsLiveCommandStep(origin.t,origin.step)||origin.t!==open.turn||origin.step!==open.step)return reject()
      const observed=(this.#presentedMaterials??=new PresentedMaterials()).observe(event,this.sessionId,turn.turnIndex,origin,previousLatestSeq)
      if(!observed)return reject()
      if(observed.count===undefined){delete turn.presentedMaterialCount;delete turn.presentedMaterialThroughSeq}
      else {turn.presentedMaterialCount=observed.count;turn.presentedMaterialThroughSeq=seq}
      data={turn:turn.turnIndex}
    }else if(event.type==='subagent/catalog'||event.type==='agent/inbox/spliced'){data={}}else data=event.data??{}

    if((event.type==='subagent/catalog'||event.type==='agent/inbox/spliced')&&seq>previousLatestSeq)this.roster.observe(event,seq)
    switch (event.type) {
      case 'turn/start': {
        this.#presentedMaterials?.reset()
        this.publicOpenCommandStep=undefined
        this.semanticTurnStart=Number.isSafeInteger(data.turn)&&data.turn>=0&&Number.isSafeInteger(event.seq)&&Number(event.seq)>=0&&Number.isSafeInteger(event.time)&&
          publicBoundary(event,this.sessionId,data.turn)?
          {turn:data.turn,seq:seq,at:time}:undefined
        if(this.historicalReplay&&this.currentTurn?.endedAt){
          // At the transition the original path had refreshed this old
          // turn at the last accepted replay clock, even if a tool was
          // still pending. Freeze the same unit wait durations.
          this.materializeReplayTurn(this.currentTurn,this.lastNow)
        }
        if (this.currentTurn && !this.currentTurn.endedAt) {
          this.closeUnit(this.currentUnit, time, 'completed')
          this.finishTurn('interrupted', time, seq)
        }
        const idx = typeof data.turn === 'number' ? data.turn : this.state.turns.length + 1
        const turn = makeTurn(`${this.sessionId}#t${idx}`, idx, time)
        if(this.stepKeysByTurn.has(turn.turnId))for(const prior of this.state.turns)if(prior.turnId===turn.turnId){delete prior.presentedMaterialCount;delete prior.presentedMaterialThroughSeq}
        this.state.turns.push(turn)
        this.stepKeysByTurn.set(turn.turnId, new Set())
        this.publicFileNames.clear()
        this.currentTurn = turn; this.currentUnit = undefined; this.currentStepKey = undefined; this.currentPhase = undefined
        this.turnActive = true; this.state.activeStatus = 'thinking'; this.retryInfo = undefined
        this.activeOverride = undefined
        this.touchActivity(time)
        break
      }
      case 'step/start': {
        const turn = this.ensureCurrentTurn(seq, time)
        this.publicOpenCommandStep=!!this.semanticTurnStart&&this.semanticTurnStart.turn===turn.turnIndex&&this.semanticTurnStart.seq<seq&&turn.turnIndex===data.turn&&publicBoundary(event,this.sessionId,data.turn,data.step)?{turn:Number(data.turn),step:Number(data.step),seq}:undefined
        // A new step means the turn continues after any earlier visible text,
        // so a provisional "final answer" cleanup must be undone.
        this.restoreProvisionalIssues(turn)
        const stepNo = typeof data.step === 'number' ? data.step : (this.currentStepNumber ?? 0) + 1
        this.currentStepNumber = stepNo
        this.currentStepKey = this.stepKey(turn.turnIndex, stepNo)
        let set = this.stepKeysByTurn.get(turn.turnId)
        if (!set) { set = new Set(); this.stepKeysByTurn.set(turn.turnId, set) }
        set.add(this.currentStepKey)
        if (!this.turnActive) { this.turnActive = true; this.state.activeStatus = 'thinking' }
        const current = this.currentUnit
        let reason: IntentUnit['splitReason'] | undefined = this.pendingSplitReason
        if (!reason && current) {
          const r = splitReasonBeforeStep(current, time)
          reason = r ?? undefined
        }
        if (!current || reason) {
          this.pendingSplitReason = undefined
          this.startUnit(turn, this.currentStepKey, reason ?? 'turn_boundary', time, seq)
        } else if (!current.stepIds.includes(this.currentStepKey)) {
          current.stepIds.push(this.currentStepKey)
        }
        this.touchUnit(this.currentUnit!, seq, time)
        this.retryInfo = undefined
        this.refreshStatus(); this.touchActivity(time)
        break
      }
      case 'step/end': {
        this.publicOpenCommandStep=undefined
        if (this.currentUnit) {
          this.touchUnit(this.currentUnit, seq, time)
          this.currentUnit.waitMs = Math.max(0, time - this.currentUnit.startedAt)
        }
        this.touchActivity(time)
        break
      }
      case 'user/message': {
        if (data.source && data.source.kind === 'user') {
          const text = textOfContent(data.content).replace(/\s+/g, ' ').trim()
          if (text) {
            const brief = truncateChars(redactSecrets(text), 80).text
            const turn = this.ensureCurrentTurn(seq, time)
            if (!turn.userPromptBrief) turn.userPromptBrief = brief
      this.generationGoal=undefined
      const exact=safeSemanticText(text,typeof text==='string'?text.length:2048)
      if(exact){
        // DSH opens the first step before appending its human request.
        // The empty step envelope belongs to that request. Start its evidence
        // window at the goal, without moving any observed action across a goal.
        const first=this.currentUnit,open=this.publicOpenCommandStep
        if(!turn.publicUserGoal&&turn.units.length===1&&first&&turn.units[0]===first&&
           open?.turn===turn.turnIndex&&open.seq===first.seqRange[0]&&!first.fileChanges.length&&!first.hasUserWait&&
           first.stepIds.length===1&&!first.toolCallIds.length&&!this.semanticNotes.has(first.stepIds[0])&&seq>open.seq){
          first.seqRange=[seq,seq]
        }
        const cut=truncateChars(exact,80);turn.publicUserGoal={text:cut.text,sessionId:this.sessionId,turnId:turn.turnId,seq,...(cut.truncated?{truncated:true as const}:{})}
        if(cut.truncated&&seq>previousLatestSeq&&storyNoteText(exact))
          this.generationGoal={turnId:turn.turnId,seq,text:exact}
        // P022: compare the complete admitted public goal, never the 80-char
        // display excerpt alone. Only the bounded excerpt plus an irreversible
        // one-way digest is retained; full text stays transient here.
        const trail=(this.state.publicGoalTrail??[]).filter(e=>e.sessionId===this.sessionId&&e.seq!==seq)
        trail.push({text:cut.text,seq,turnId:turn.turnId,sessionId:this.sessionId,digest:digestRecoveryText(exact),...(cut.truncated?{truncated:true as const}:{})})
        this.state.publicGoalTrail=trail.slice(-16)
      }else delete turn.publicUserGoal
            if (!this.state.rootGoal.text) {
              this.state.rootGoal = { text: brief, isAiRefined: false, updatedAt: time }
              turn.goalText = brief
            }
            this.state.lastSeenAt = this.state.lastSeenAt || time
            this.touchActivity(time)
          }
        }
        break
      }
      case 'request/header': {
        const cfg = data.header?.config
        if (cfg && typeof cfg.provider === 'string' && typeof cfg.model === 'string') {
          this.model = { provider: cfg.provider, model: cfg.model, reasoningEffort: typeof cfg.reasoningEffort === 'string' ? cfg.reasoningEffort : undefined }
          this.state.modelLabel = `${cfg.provider}/${cfg.model}`
        }
        this.touchActivity(time)
        break
      }
      case 'request/context': {
        if (typeof data.provider === 'string' && typeof data.model === 'string') {
          this.model = { ...(this.model ?? {}), provider: data.provider, model: data.model }
          this.state.modelLabel = `${data.provider}/${data.model}`
        }
        this.touchActivity(time)
        break
      }
      case 'assistant/message': {
        const turn = this.ensureCurrentTurn(seq, time)
        const stepNo = typeof data.step === 'number' ? data.step : this.currentStepNumber ?? 0
        const key = this.stepKey(turn.turnIndex, stepNo)
        const m = data.message
        const publicEnvelope=event.surfaceOp==='append'&&
          [event as any,data,m].every(x=>x&&x.hidden!==true&&x.visibility===undefined&&x.channel===undefined)&&
          m.role==='assistant'&&m.source?.kind==='model'&&data.interrupted!==true
        const content=publicEnvelope?m.content:undefined
        // rc.2 dsh-session/src/surface.ts: only append-origin messages enter
        // the human transcript. Replacements exist on the model-only surface.
        // Never infer visibility from a role or naked text on its own.
        if (publicEnvelope&&event.surfaceOp === 'append' && (data.interrupted === undefined || data.interrupted === false) &&
            m?.role === 'assistant' && m.source?.kind === 'model' && m.hidden !== true && m.visibility === undefined &&
            data.turn === turn.turnIndex && data.step === stepNo && Array.isArray(content)) {
          // Refuse unrecognized visibility hints and giant/unclassified blocks.
          // Redaction precedes output truncation; long paragraphs and code
          // fences are not samples of a brief progress statement.
          // One bounded, complete visible block, never a concatenated or truncated quote.
          // A public append replaces the previous candidate for this step even when
          // its new content cannot be safely retained. Never inspect hidden/reasoning bodies.
          const owner=this.currentUnit,previous=this.semanticNotes.get(key)
          if (!previous||seq>=previous.seq) {
            this.semanticNotes.delete(key)
            if(owner&&owner.turnId===turn.turnId&&owner.stepIds.includes(key)&&key===this.currentStepKey&&content.length<=24){
              const visible=content.filter((x:any)=>x?.type==='text'&&x.hidden!==true&&x.visibility===undefined&&x.channel===undefined)
              const raw=visible.length===1?visible[0].text:undefined
              const verbatim=safeSemanticText(raw,288)
              // rc.1 may place blank lines between observations in one public block.
              // Never accept a partial block, a code fence, an extra visibility flag,
              // or join separate messages. Both the lines and the whole must be safe.
              let exact=verbatim|| (wholeStageUpdate(raw)?raw:'')
              if(!exact&&typeof raw==='string'&&raw.length<=288&&raw.includes('\n')&&!raw.includes('\r\r')){
                const lines=raw.split(/\r?\n/u)
                if(lines.length<=8&&lines.filter(Boolean).length>=2&&lines.every(x=>x===''||(/\p{Sentence_Terminal}$/u.test(x.trim())&&generationNoteText(x))))
                  exact=safeSemanticText(lines.filter(Boolean).join(' '),288)
              }
              if(!exact&&typeof raw==='string'){
                const whole=stripLocalPathLinks(raw).replace(/\r?\n/gu,' ').trim()
                if(storyNoteText(whole))exact=whole
              }
              if(exact){const n:SemanticPublicNote={sessionId:this.sessionId,turnId:turn.turnId,unitId:owner.unitId,stepId:key,seq,text:exact};this.semanticNotes.set(key,n)
                if(!verbatim)this.foldedProgress.add(n)
                const goal=turn.publicUserGoal,open=this.publicOpenCommandStep
                if(seq>previousLatestSeq&&Number.isSafeInteger(event.time)&&this.turnActive&&!turn.endRecorded&&turn.endedAt===undefined&&
                  goal?.sessionId===this.sessionId&&goal.turnId===turn.turnId&&open?.turn===turn.turnIndex&&open.step===stepNo&&(open.seq>=goal.seq||owner.seqRange[0]===goal.seq)&&storyNoteText(exact))
                  this.sourceMeta.set(n,{time,goalSeq:goal.seq,stepSeq:open.seq})
                if(this.semanticNotes.size>96)this.semanticNotes.delete(this.semanticNotes.keys().next().value!)}
            }
          }
          const parts: string[] = []
          for (const b of content.slice(0, 24)) {
            if (!b || b.type !== 'text' || b.hidden === true || b.visibility !== undefined || b.channel !== undefined ||
                typeof b.text !== 'string' || b.text.length > 1600 ||
                /(?:```|<\/?(?:think|analysis|reasoning)>)/i.test(b.text)) continue
            const safe = redactSecrets(b.text).replace(/\s+/g,' ').trim()
            if (safe) parts.push(truncateChars(safe,160).text)
            if (parts.length === 2) break
          }
          const text = truncateChars(parts.join('；'),220).text, prior=this.visibleSteps.get(key)
          if (text && (!prior || (seq >= prior.seq && prior.text !== text))) {
            this.visibleSteps.delete(key); this.visibleSteps.set(key,{seq,text})
            if (this.visibleSteps.size > 96) this.visibleSteps.delete(this.visibleSteps.keys().next().value!)
          }
        }
        if (this.liveAttempt && this.liveAttempt.turn === turn.turnIndex && this.liveAttempt.step === stepNo) this.liveAttempt = undefined
        this.retryInfo = undefined
        // Final-answer candidate: only visible `text` blocks count; reasoning
        // and tool-call blocks never become the final reply.
        const visible = publicEnvelope?visibleTextOfContent(content):''
        const hadToolCalls = publicEnvelope&&hasToolCallContent(content,m)
        const named=hadToolCalls&&Array.isArray(content)?content.filter((b:any)=>b?.type==='tool-call'):[]
        // A single public append can start a batch. The first actual call
        // owns the step transition, regardless of the declared call order.
        const calls=new Map<string,string>()
        for(const block of named){
          const link=linkedPublicCall(block)
          if(!link||calls.has(link.call)){calls.clear();break}
          calls.set(link.call,link.name)
        }
        this.pendingNoteLink=calls.size?{seq,calls}:undefined
        if (hadToolCalls) {
          this.answerToolSeqs.set(turn.turnId, Math.max(this.answerToolSeqs.get(turn.turnId) ?? 0, seq))
          // A message that carries tool calls is intermediate work, never the
          // final answer: undo any provisional cleanup for earlier text.
          this.restoreProvisionalIssues(turn)
        }
        if (visible) {
          const normalized = visible.replace(/\s+/g, ' ').trim()
          // FIX14: carry a bounded, path-free digest of the complete public
          // reply for the deterministic completion-state outcome summary. The
          // 160-char excerpt above stays the only public-quote lane.
          // Keep paragraph/list/table line breaks for the digest: the 160-char
          // excerpt is flat prose, but the outcome summary must read structure.
          const outcome = publicReplyDigest(visible.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim())
          this.answerDrafts.set(turn.turnId, {
            seq, time,
            excerpt: truncateChars(redactSecrets(normalized), 160).text,
            chars: Array.from(normalized).length,
            hadToolCalls,
            outcome,
          })
          const endedCompleted = turn.endedAt !== undefined && turn.endReason === 'completed'
          // Text-only message with no pending tool work is a delivered final
          // visible answer, even before the turn/end event arrives. Clean stale
          // AI waypoints right away; if work follows or the turn aborts, the
          // provisional cleanup is undone and finalAnswer.present stays false.
          const canProvisional = turn.endedAt === undefined && this.turnActive
          if (!this.historicalReplay && !hadToolCalls && !this.hasOpenToolWork(turn) && (canProvisional || endedCompleted)) {
            const provisional: FinalAnswerFact = {
              present: true, seq, time,
              hasReply: true,
              excerpt: truncateChars(redactSecrets(normalized), 160).text,
              chars: Array.from(normalized).length,
              outcome,
              turnStatus: 'completed',
              answerCovered: false,
              remainingWork: { state: 'unknown', items: [] },
              hasUnfinishedWork: false,
            }
            const realFact = this.refreshFinalAnswer(turn, time)
            if (realFact.present || canProvisional) {
              for (const t of this.state.turns) {
                if (t === turn) {
                  const fact = realFact.present ? realFact : provisional
                  this.applyFinalAnswerToWaypoint(t, fact, t.waypoint, { stashRemoved: !realFact.present })
                } else if (t.finalAnswer?.present === true) {
                  this.applyFinalAnswerToWaypoint(t, t.finalAnswer, t.waypoint)
                }
              }
            }
          }
        }
        if (this.turnActive) {
          this.refreshStatus()
          this.touchActivity(time)
          if (this.currentUnit) this.touchUnit(this.currentUnit, seq, time)
        }
        break
      }
      case 'assistant/attempt': {
        // Failed/uncommitted attempts are evidence for retries, never a final result.
        break
      }
      case 'llm/retry': {
        const retry = typeof data.retry === 'number' ? data.retry : 1
        this.retryInfo = {
          retry, maxRetries: typeof data.maxRetries === 'number' ? data.maxRetries : undefined,
          message: typeof data.failure?.message === 'string' ? redactSecrets(data.failure.message).slice(0, 140) : undefined,
          code: typeof data.failure?.code === 'string' ? data.failure.code : undefined, at: time,
        }
        if (this.currentUnit) { this.currentUnit.retryCount += 1; this.touchUnit(this.currentUnit, seq, time) }
        this.refreshStatus(); this.touchActivity(time)
        break
      }
      case 'llm/retry-started': {
        if (!this.retryInfo) this.retryInfo = { retry: typeof data.retry === 'number' ? data.retry : 1, at: time }
        this.refreshStatus(); this.touchActivity(time)
        break
      }
      case 'workspace-root/change': {
        // rc.2 working-directory records changes in local root or selected host.
        // Keep only a generation barrier: no paths, host ids or configuration.
        this.workspaceEpoch += 1
        break
      }
      case 'tool/call': {
        const callId = String(data.callId ?? `call-${seq}`)
        // Idempotent replay / duplicate delivery: the first recorded call owns
        // the tool, the unit membership and every later result merge.
        if (this.toolsById.has(callId)) { revokeNodeSpec(this.toolsById.get(callId));this.touchActivity(time); break }
        const turn = this.ensureCurrentTurn(seq, time)
        // An earlier visible text followed by a tool call was not the final answer.
        this.restoreProvisionalIssues(turn)
        const stepNo = typeof data.step === 'number' ? data.step : this.currentStepNumber ?? 0
        const stepK = this.stepKey(turn.turnIndex, stepNo)
        if (!this.currentUnit) this.startUnit(turn, stepK, this.pendingSplitReason ?? 'turn_boundary', time, seq)
        let unit = this.ensureUnit(seq, time)
        const cls = classifyTool(String(data.name ?? 'tool'), data.arguments, seq,this.publicFileNames)
        // Reuse only file names already visible on a structured operation.
        if(cls.intentCategory==='read'||cls.intentCategory==='edit'){
          for(const path of [cls.targetPath,...cls.editedPaths]){
            const leaf=path?.split(/[\\/]/u).pop()
            if(leaf&&leaf===cls.targetSummary)this.publicFileNames.add(leaf)
          }
        }
        const family = phaseFamily(cls.intentCategory)
        if (this.currentUnit === unit && (shouldSplitOnPhase(this.phaseByUnit.get(unit.unitId), family) || shouldSplitOnDuration(unit, time))) {
          const reason: IntentUnit['splitReason'] = shouldSplitOnDuration(unit, time) ? 'max_duration' : 'phase_change'
          unit = this.startUnit(turn, stepK, reason, time, seq, true,{id:callId,name:data.name})
        }
        if (isExplicitPhase(family) && !isExplicitPhase(this.phaseByUnit.get(unit.unitId))) this.phaseByUnit.set(unit.unitId, family)
        if (!isExplicitPhase(this.phaseByUnit.get(unit.unitId)) && family !== 'other') this.phaseByUnit.set(unit.unitId, family)

        const tool: ToolActivity = {
          toolCallId: callId, stepId: stepK, turnId: turn.turnId, sessionId: this.sessionId,
          toolName: String(data.name ?? 'tool'), intentCategory: cls.intentCategory,
          isStructuredFileEdit: cls.isStructuredFileEdit, isRevertCommand: cls.isRevertCommand || undefined,
          actionLabelZh: cls.actionLabelZh, ...(cls.commandLabel?{commandLabel:cls.commandLabel}:{}),targetPath: cls.targetPath, targetSummary: cls.targetSummary,...(cls.publicIntent?{publicIntent:true as const}:{}),
          editedPaths: cls.editedPaths.length > 0 ? cls.editedPaths : undefined,
          // A structured edit starts as a requested target only. Nothing is
          // added to unit/turn facts until a result confirms it.
          ...(cls.isStructuredFileEdit
            ? { editOutcome: 'pending' as const, confirmedEditedPaths: [], failedEditedPaths: [] }
            : {}),
          batchId: `${turn.turnId}#${stepK}`, startedAt: time, seq, argumentsBrief: cls.argumentsBrief, unitId: unit.unitId,
        }
        bindNodeSpec(tool,event,this.ownsLiveCommandStep(data.turn,data.step))
        if(tool.intentCategory==='subagent')this.roster.begin(tool,data.arguments)
        this.toolsById.set(callId, tool)
        if(this.approvalsByCall.has(callId))this.dirtyApprovals.add(callId)
        this.publicToolOwners.set(callId,{t:data.turn,step:data.step,seq,tool})
        this.openToolIds.add(callId)
        // A9: structured operation identity from the COMPLETE raw arguments
        // (display briefs are truncated/redacted and never used for matching).
        // Event-level explicit retry refs are accepted defensively when present.
        attachToolRecoveryIdentity(tool, data.arguments, extractExplicitRetryRefs(data), this.workspaceEpoch)
        if (!unit.toolCallIds.includes(callId)) unit.toolCallIds.push(callId)
        unit.tools ??= []
        unit.tools.push(tool)
        if (unit.seqRange[0] > seq) unit.seqRange[0] = seq
        this.touchUnit(unit, seq, time)

        // Pending edit targets may change the fact title, but never counts.
        if (cls.isStructuredFileEdit && !this.historicalReplay) this.refreshUnitFacts(unit, time, turn)
        if (cls.isRevertCommand) { this.pendingSplitReason = 'error_or_revert' }
        if (cls.intentCategory === 'ask_user') { unit.hasUserWait = true; this.pendingSplitReason = 'error_or_revert' }
        if(!this.historicalReplay)this.refreshUnitImportance(unit)
        this.refreshStatus(); this.touchActivity(time)
        break
      }
      case 'tool/result': {
        const callId = String(data.message?.toolCallId ?? data.message?.source?.callId ?? data.callId ?? '')
        const tool = this.toolsById.get(callId)
        if (!tool) break
        // Duplicate result for an already-settled call: never recount errors,
        // edit outcomes or turn aggregates.
        if (tool.resultSeq !== undefined) { this.touchActivity(time); break }
        const msg = data.message ?? {}
        const resultText = textOfContent(msg.content)
        const rawError = data.error
        const outcome = data.statusOnly===true?'unknown':persistedToolOutcome(data.message, rawError)
        if(data.statusOnly===true)tool.statusOnly=true
        tool.endedAt = time; tool.resultSeq = seq
        tool.isError = outcome === 'unknown' ? undefined : outcome === 'failed'
        // Capture bounded structured receipt facts from the COMPLETE result text before
        // the display brief truncates it. Never stores raw output/command/environment.
        if(tool.intentCategory==='subagent')this.roster.arrive(tool,rawResult,resultText)
        const safeResultText = scrubPrivateTargetsText(resultText)
        const safeArgumentsBrief = tool.argumentsBrief
        const receipt = captureCommandReceipt({
          intentCategory: tool.intentCategory, toolName: tool.toolName, isError: tool.isError,
          text: safeResultText, argumentsBrief: safeArgumentsBrief,
          errorCode: [rawError?.code, rawError?.name].find(v => typeof v === 'string' && v.trim() !== '') as string | undefined,
          errorMessage: [rawError?.reason, rawError?.name, safeResultText].find(v => typeof v === 'string' && v.trim() !== '') as string | undefined,
        })
        tool.commandReceipt=this.mergeCommandReceipt(receipt,tool.commandReceipt)
        const spec=takeNodeSpec(tool,event,tool.commandReceipt,data.statusOnly===true?rawResult:undefined);if(spec&&tool.commandReceipt)Object.assign(tool.commandReceipt,spec)
        const errorCode = [rawError?.code, rawError?.name].find(v => typeof v === 'string' && v.trim() !== '')
        const safeErrorCode = errorCode ? sanitizeBrief(errorCode, 80) : undefined
        tool.errorCode = safeErrorCode && !containsPrivateTargetText(safeErrorCode) ? safeErrorCode : undefined
        const detail = [rawError?.reason, rawError?.name, safeResultText].find(v => typeof v === 'string' && v.trim() !== '')
        const errorMessage = sanitizeBrief(detail || '工具返回失败', 160)
        tool.errorMessage = tool.isError
          ? (containsPrivateTargetText(errorMessage) ? (scrubPrivateTargetsText(errorMessage) || '工具返回失败') : errorMessage)
          : undefined
        const resultBrief = sanitizeBrief(safeResultText, 180)
        tool.resultBrief = containsPrivateTargetText(resultBrief) ? scrubPrivateTargetsText(resultBrief) : resultBrief
        const derived=Array.isArray(data.searchLocations)&&data.searchLocations.length>0?{locations:data.searchLocations.slice(0,8)}:undefined
        const search = searchReceipt(tool.toolName, safeResultText, outcome === 'success' || tool.isError === false && outcome !== 'unknown') ?? derived
        if (search) tool.searchReceipt = search
        if (tool.isStructuredFileEdit) {
          const resolved = outcome === 'unknown'
            ? { editOutcome: 'unknown' as const, confirmedEditedPaths: [], failedEditedPaths: [] }
            : resolveEditResult({
            toolName: tool.toolName,
            requestedPaths: tool.editedPaths ?? (tool.targetPath ? [tool.targetPath] : []),
            isError: tool.isError === true,
            structuredResult: data.editResult ?? msg.editResult,
            resultText: safeResultText,
          })
          // P023-A: a private target is never confirmed as a successful edit,
          // even when a safe-looking receipt or generic fallback would have
          // confirmed the requested paths. Public targets are unaffected and
          // mixed calls keep only their provable public confirmations.
          const requested = tool.editedPaths ?? (tool.targetPath ? [tool.targetPath] : [])
          const confirmed = resolved.confirmedEditedPaths.filter((p) => !isPrivatePlaceholder(p) && !isPrivateTargetPath(p) && !containsPrivateTargetText(p))
          const hasPrivateTarget = requested.some((p) => isPrivatePlaceholder(p) || isPrivateTargetPath(p))
          let editOutcome = resolved.editOutcome
          if (hasPrivateTarget || confirmed.length !== resolved.confirmedEditedPaths.length) {
            const failed = resolved.failedEditedPaths
            const publicRequested = requested.filter((p) => !isPrivatePlaceholder(p) && !isPrivateTargetPath(p))
            if (editOutcome === 'success' || editOutcome === 'partial') {
              if (confirmed.length === 0) editOutcome = failed.length > 0 ? 'failed' : 'unknown'
              else if (failed.length > 0) editOutcome = 'partial'
              else if (hasPrivateTarget || confirmed.length < publicRequested.length) editOutcome = 'partial'
              else editOutcome = 'success'
            }
          }
          tool.editOutcome = editOutcome
          tool.confirmedEditedPaths = confirmed
          tool.failedEditedPaths = resolved.failedEditedPaths
        }
        this.openToolIds.delete(callId)
        const job = this.jobByCallId.get(callId)
        if (job && !job.settled) tool.isBackground = true
        const unit = tool.unitId ? this.unitsById.get(tool.unitId) : undefined
        // A delayed result still belongs to the tool's own turn/unit, even
        // after a newer turn started or the old turn already ended.
        const turn = this.state.turns.find((t) => t.turnId === tool.turnId) ?? this.currentTurn
        if (unit) {
          this.touchUnit(unit, seq, time)
          if (turn) {
            if (tool.isError) turn.consecutiveErrorCount += 1
            else if (tool.isError === false) turn.consecutiveErrorCount = 0
          }
          if (tool.isError && unit === this.currentUnit && turn === this.currentTurn) this.pendingSplitReason = 'error_or_revert'
          // A unit AI (or live override) written before this tool result never
          // saw its outcome. Any concrete tool result can change the unit's
          // facts (a later failed test contradicts an earlier passed test even
          // though neither is an edit), so a coveredSeq that no longer reaches
          // the unit's latest fact is stale and must not stay as current prose.
          if (unit.ai && (unit.ai.coveredSeq ?? 0) < seq) delete unit.ai
          if (this.activeOverride && this.activeOverride.coveredSeq < seq) this.activeOverride = undefined
        }
        if (turn && (!this.historicalReplay || turn!==this.currentTurn || turn.endedAt!==undefined)) {
          this.recomputeTurnEditFacts(turn)
          for (const u of turn.units) {
            this.refreshUnitFacts(u, time, turn)
            this.refreshUnitImportance(u)
          }
          // Stats feed the fact waypoint wording (e.g. late error count).
          this.refreshStats(turn, time)
          // Ended turns carry a deterministic fact waypoint (or an AI waypoint
          // that predates the result). Rebuild fact prose; drop stale AI prose
          // when a delayed edit result changes what is known.
          if (turn.endedAt !== undefined && turn.waypoint) {
            const staleAi = turn.waypoint.isAiGenerated === true &&
              (tool.isStructuredFileEdit === true || seq > turn.waypoint.coveredSeq)
            if (!turn.waypoint.isAiGenerated || staleAi) {
              const covered = Math.max(turn.waypoint.coveredSeq, seq)
              delete turn.waypoint
              this.ensureFactWaypoint(turn, covered)
            }
          }
        }
        this.refreshStatus(); this.touchActivity(time)
        break
      }
      case 'job/registered': {
        const jobId = String(data.jobId ?? `job-${seq}`)
        const callId = data.toolCall?.callId ? String(data.toolCall.callId) : undefined
        const job: BackgroundJob = { jobId, callId, startedAt: typeof data.startedAt === 'number' ? data.startedAt : time, settled: false, turnId: this.currentTurn?.turnId }
        this.openJobs.set(jobId, job)
        if (callId) this.jobByCallId.set(callId, job)
        this.refreshStatus()
        this.touchActivity(time)
        break
      }
      case 'job/settled': {
        const jobId = String(data.jobId ?? '')
        const eventCallId = data.toolCall?.callId ? String(data.toolCall.callId) : undefined
        const job = this.openJobs.get(jobId) ?? (eventCallId ? this.jobByCallId.get(eventCallId) : undefined)
        const callId = job?.callId ?? eventCallId
        const tool = callId ? this.toolsById.get(callId) : undefined
        let applied = false
        if(job&&eventCallId&&job.callId!==eventCallId)break
        if (job) job.settled = true
        // One terminal settlement per job: duplicates/late conflicting statuses never rewrite
        // the first reported outcome. The terminal facts are written back to the original
        // tool by exact callId (which may belong to an earlier turn).
        if (job && tool && !job.terminalApplied && (!job.turnId || job.turnId === tool.turnId)) {
          this.applyJobSettlement(tool, data, seq)
          job.terminalApplied = true
          applied = true
        }
        this.openJobs.delete(jobId)
        if (applied && tool) {
          const unit = tool.unitId ? this.unitsById.get(tool.unitId) : undefined
          const turn = this.state.turns.find((t) => t.turnId === tool.turnId)
          if (turn && (!this.historicalReplay || turn!==this.currentTurn || turn.endedAt!==undefined)) {
            if (unit) { this.refreshUnitFacts(unit, time, turn); this.refreshUnitImportance(unit) }
            this.refreshStats(turn, time)
          }
        }
        this.touchActivity(time)
        this.refreshStatus()
        break
      }
      case 'approval/asked': {
        const id = String(data.id ?? `approval-${seq}`)
        const toolName = typeof data.toolName === 'string' ? data.toolName : ''
        const callId = typeof data.callId === 'string' && data.callId ? data.callId : undefined
        const existing = this.approvalRecords.get(id), previousCall = existing?.callId
        let resolved = false
        if (existing) {
          // Duplicate/replayed ask: idempotent. A conflicting tool binding is unlinked.
          if (!existing.asked) { existing.asked = true; existing.askedSeq ??= seq }
          if (existing.callId && callId && existing.callId !== callId) { existing.outcome = 'conflict'; existing.callId = undefined }
          else if (!existing.callId && callId) existing.callId = callId
          if (!existing.toolName && toolName) existing.toolName = toolName
          resolved = existing.outcome !== undefined && existing.outcome !== 'pending'
        } else {
          this.approvalRecords.set(id, { id, toolName, ...(callId ? { callId } : {}), asked: true, askedSeq: seq })
        }
        this.linkApproval(this.approvalRecords.get(id)!,previousCall)
        if (!resolved) this.pendingApprovals.set(id, { id, toolName, since: time })
        if (this.currentUnit) { this.currentUnit.hasUserWait = true; this.touchUnit(this.currentUnit, seq, time) }
        this.pendingSplitReason = 'error_or_revert'
        this.refreshStatus(); this.touchActivity(time)
        break
      }
      case 'approval/decided': {
        const id = String(data.id ?? '')
        this.pendingApprovals.delete(id)
        const outcome = approvalOutcomeOf(data)
        if (id) {
          const rec = this.approvalRecords.get(id)
          if (!rec) {
            // A decision for an id that was never asked (wrong id or late replay) is kept
            // as an unlinked audit record only; it never resolves any pending ask.
            this.approvalRecords.set(id, { id, toolName: '', asked: false, decidedSeq: seq, outcome, decisionCount: 1 })
          } else if (rec.decidedSeq === undefined) {
            rec.decidedSeq = seq; rec.outcome = outcome; rec.decisionCount = 1
          } else {
            rec.decisionCount = (rec.decisionCount ?? 1) + 1
            if (rec.outcome !== outcome) rec.outcome = 'conflict'
          }
          this.linkApproval(this.approvalRecords.get(id)!)
        }
        this.refreshStatus(); this.touchActivity(time)
        break
      }
      case 'turn/end': {
        this.#presentedMaterials?.reset()
        this.publicOpenCommandStep=undefined
        this.semanticTurnStart=undefined
        const turn = this.currentTurn ?? this.ensureCurrentTurn(seq, time)
        const rawReason = typeof data.reason === 'string' ? data.reason : data.reason?.kind
        const kind = typeof rawReason === 'string' && rawReason.trim() ? rawReason.trim() : undefined
        this.finishTurn(kind, time, seq)
        this.touchActivity(time)
        break
      }
      default:
        break
    }
    if(this.historicalReplay){
      this.syncDirtyApprovals()
      this.refreshReplayCursor(Math.max(now,time))
      // A late append to an ended conversation can be a genuine final
      // delivery; refresh this fact before the native witness sees it.
      if(event.type==='assistant/message'&&this.currentTurn?.endedAt!==undefined)
        this.refreshFinalAnswer(this.currentTurn,Math.max(now,time))
    }else{
      this.syncDirtyApprovals()
      const currentOnly=this.turnActive&&this.currentTurn===this.state.turns.at(-1)&&
        (event.type==='step/start'||event.type==='step/end'||event.type==='assistant/attempt'||
         event.type==='request/header'||event.type==='request/context'||event.type==='tool/call'||
         event.type==='llm/retry'||event.type==='llm/retry-started')
      this.refreshDerived(Math.max(now,time),currentOnly)
    }
    this.witnessEvent(event.type!,seq,event.time,event.surfaceOp,data,(event as any).hidden!==true&&(event as any).visibility===undefined&&(event as any).channel===undefined)
    return true
  }

  private finishTurn(kind: string | undefined, time: number, seq: number): void {
    const turn = this.currentTurn
    if (!turn) return
    this.turnActive = false
    turn.endedAt = time
    turn.endRecorded = true
    if (kind) {
      turn.endReason = kind
      delete turn.endReasonMissing
    } else {
      // A turn/end event without a usable reason.kind is NOT completed; keep
      // the reason absent and record that the end event lacked one.
      delete turn.endReason
      turn.endReasonMissing = true
    }
    // Capture work that is still open at the moment the turn ends; a turn
    // with pending tools/jobs/approvals/retries is not a completed delivery.
    if (this.hasOpenToolWork(turn)) this.endedWithPendingWork.add(turn.turnId)
    this.closeUnit(this.currentUnit, time)
    if (this.currentUnit) {
      this.currentUnit.status = kind === 'completed'
        ? 'completed'
        : (kind === 'aborted' || kind === 'interrupted' || kind === 'forked')
          ? 'aborted'
          : kind === undefined
            ? 'idle'
            : 'failed'
    }
    this.currentUnit = undefined
    this.currentStepKey = undefined
    this.state.activeUnitId = undefined
    this.retryInfo = undefined
    this.pendingApprovals.clear()
    this.openToolIds.clear()
    // An aborted/interrupted turn may never receive its job/settled events; those
    // jobs belong to the finished turn and must not keep future turns "background waiting".
    for (const [id, job] of Array.from(this.openJobs.entries())) {
      if (!job.turnId || job.turnId === turn.turnId) { job.settled = true; this.openJobs.delete(id) }
    }
    if (kind === 'completed') this.state.activeStatus = 'completed'
    else if (kind === 'aborted' || kind === 'interrupted' || kind === 'forked') this.state.activeStatus = 'aborted'
    else if (kind === undefined) this.state.activeStatus = 'idle'
    else this.state.activeStatus = 'failed'
    this.lastEndSignal = this.state.activeStatus
    this.recomputeTurnEditFacts(turn)
    for (const unit of turn.units) {
      this.refreshUnitFacts(unit, time, turn)
      this.refreshUnitImportance(unit)
    }
    this.refreshStats(turn, time)
    const fact = this.refreshFinalAnswer(turn, time)
    if (fact.present) {
      this.provisionalIssues.delete(turn.turnId)
      this.applyFinalAnswerToWaypoint(turn, fact)
    } else {
      // Aborted/failed/interrupted or incomplete delivery: a provisional text
      // cleanup must not erase legitimate "not delivered yet" issues.
      this.restoreProvisionalIssues(turn)
    }
    this.ensureFactWaypoint(turn, seq)
    if(this.historicalReplay){
      // The whole finished turn was materialized above, in event time as
      // before. Refresh its final-answer linkage after creating the waypoint;
      // do not repeatedly scan every older finished turn.
      this.refreshFinalAnswer(turn,time)
      this.refreshReplayCursor(time)
    }else this.refreshDerived(time)
  }

  /** Live stream observation; never creates durable facts or logs. */
  noteAssistantStream(payload: unknown, now = Date.now()): void {
    const frame = (payload as { frame?: any } | undefined)?.frame
    if (!frame || typeof frame !== 'object') return
    const turn = this.currentTurn
    if (!turn || !this.turnActive) return
    if (frame.type === 'start') {
      this.liveAttempt = { attemptId: String(frame.attemptId ?? ''), turn: typeof frame.turn === 'number' ? frame.turn : turn.turnIndex, step: typeof frame.step === 'number' ? frame.step : this.currentStepNumber ?? 0, reasoningChars: 0, textChars: 0, updatedAt: now }
      this.retryInfo = undefined
      this.refreshStatus(); this.touchActivity(now)
      this.refreshDerived(now,true)
      return
    }
    if (frame.type === 'chunk') {
      const chunk = frame.chunk
      if (!chunk || typeof chunk !== 'object') return
      const at = typeof frame.time === 'number' ? frame.time : now
      if (!this.liveAttempt) {
        this.liveAttempt = { attemptId: String(frame.attemptId ?? ''), turn: turn.turnIndex, step: this.currentStepNumber ?? 0, reasoningChars: 0, textChars: 0, updatedAt: at }
      }
      // A stream frame is an activity signal, never permission to inspect its
      // body. Even a text-delta can be model-only until a human-surface append.
      if (chunk.type === 'reasoning-delta' || chunk.type === 'text-delta' || chunk.type === 'tool-call-delta') {
        this.liveAttempt.updatedAt = at
        this.retryInfo = undefined
        if (this.currentUnit) this.touchUnit(this.currentUnit, this.state.latestSeq, at)
        this.refreshStatus(); this.touchActivity(at)
        this.refreshDerived(Math.max(now, at),true)
      }
      return
    }
    if (frame.type === 'end') {
      if (this.liveAttempt && frame.attemptId === this.liveAttempt.attemptId) this.liveAttempt = undefined
      this.refreshDerived(now,true)
    }
  }

  /** Single sanitized committed public note bound to its exact owning event. */
  semanticPublicNoteForUnit(unitId:string):SemanticPublicNote|undefined{
    const u=this.unitsById.get(unitId);if(!u)return
    const found=u.stepIds.map(k=>this.semanticNotes.get(k)).filter((n):n is SemanticPublicNote=>!!n&&!this.foldedProgress.has(n)&&n.sessionId===u.sessionId&&n.turnId===u.turnId&&n.unitId===unitId&&n.seq>=u.seqRange[0]&&n.seq<=u.seqRange[1]&&Array.from(n.text).length<=144).sort((a,b)=>b.seq-a.seq)[0]
    return found?{...found}:undefined
  }

  /** Active P025 witnesses: same goal, one latest native append per step. Opt-in only; never serialize/cache the index. */
  semanticPublicNotesForUnit(unitId:string):SourceNote[]{
    return this.notesForScope(unitId,scopedSourceNote)
  }
  storyNotesForUnit(unitId:string):SourceNote[]{
    return this.notesForScope(unitId,scopedStoryNote)
  }
  generationNotesForUnit(unitId:string,fullLive=false):SourceNote[]{
    return this.notesForScope(unitId,fullLive?scopedStageNote:scopedGenerationNote)
  }
  private notesForScope(unitId:string,check:typeof scopedSourceNote):SourceNote[]{
    const u=this.unitsById.get(unitId),turn=this.currentTurn
    if(!u||!turn||turn!==this.state.turns.at(-1)||u.turnId!==turn.turnId||(!this.turnActive&&check!==scopedStoryNote)||!turn.publicUserGoal)return []
    if(!this.semanticNotes.size)return []
    const out:SourceNote[]=[]
    for(const stepId of new Set(u.stepIds)){
      const n=this.semanticNotes.get(stepId),meta=n&&this.sourceMeta.get(n);if(!n||!meta||this.foldedProgress.has(n)&&check===scopedSourceNote)continue
      const value={...n,...meta}
      if(check(this.state,{turnId:u.turnId,unitId,stepId,eventSeq:n.seq},value))out.push(value)
    }
    // Bounded window; newest four are available to ranking, in original temporal order.
    return out.sort((a,b)=>a.seq-b.seq).slice(check===scopedStoryNote?0:-4)
  }

  /** Legacy bounded excerpt for the unchanged R12 production protocol. */
  committedVisibleProgressForUnit(unitId: string, through = Infinity): string {
    const unit = this.unitsById.get(unitId)
    if (!unit) return ''
    const excerpts: string[] = []
    for (let i = unit.stepIds.length - 1; i >= 0 && excerpts.length < 2; --i) {
      const entry = this.visibleSteps.get(unit.stepIds[i])
      if (entry && entry.seq<=through && !excerpts.includes(entry.text)) excerpts.unshift(entry.text)
    }
    return truncateChars(excerpts.join('；'),320).text
  }

  /** Deprecated compatibility adapters. Never obtain private model traces. */
  reasoningForUnit(_unitId: string): string { return '' }
  activeReasoningText(): string { return '' }

  /** An already open panel needs only the cursor before scheduling. Refresh
   * time-sensitive facts just like snapshot(), without copying the history or
   * projecting private recovery metadata into an unused intermediate clone. */
  refreshPanelSequence(now: number): number {
    if(this.historicalReplay)throw new Error('unfinished historical replay cannot be published')
    this.refreshDerived(now,true)
    return this.state.latestSeq
  }

  snapshot(now = Date.now()): SessionJourney {
    if(this.historicalReplay)throw new Error('unfinished historical replay cannot be published')
    this.refreshDerived(now)
    const cloned:SessionJourney = this.state.latestSeq>=1000 ? detachedValue(this.state) : clone(this.state)
    carryRecoveryMetadata(this.state, cloned)
    // Closed historical turns cannot have a live, blocking operation.
    // Leave the event log untouched so late receipts are still accepted.
    for(const turn of cloned.turns)if(turn.endRecorded||turn.endedAt!==undefined||!cloned.turnActive){
      for(const unit of turn.units)for(const tool of unit.tools??[])
        if(tool.endedAt===undefined)tool.closedWithoutResult=true
    }
    // Derive the safe per-unit recovery facts before returning; JSON transport
    // keeps them while the in-memory identities themselves are never serialized.
    for (const turn of cloned.turns) attachTurnRecoveryFacts(turn)
    stampCacheSnapshot(cloned,this.cacheFactWitness(),this.cacheReadFloor)
    return cloned
  }

  /** Rebuild unit status/facts after adoptCache when builder state is already computed. */
  afterHydration(now: number): void {
    this.refreshDerived(now)
  }

  applyAiPatch(patch: AiSummaryPatch, meta: {
    seq: number
    model: string
    generatedAt: number
    promptVersion?: string
    /** Verified at dispatch, not sampled from settings at completion. */
    provenance?: SummaryProvenance
    turnId?: string
    /**
     * Historical turn-summary backfill: only the target turn's waypoint /
     * topic-reset / shiftFromPrev fields are written. Units, roles, active
     * card, global coveredSeq and lastSummaryAt stay untouched so a low-priority
     * backfill can never mark current unsummarized content as covered.
     */
    backfill?: boolean
    waypointDeferred?: boolean
  }): void {
    const target = meta.turnId
      ? this.state.turns.find((t) => t.turnId === meta.turnId)
      : (this.currentTurn ?? this.state.turns[this.state.turns.length - 1])
    if (!target) return
    const turn = target
    const turnStillCurrent = turn === this.currentTurn
    // Only copy the declared safe fields. Do not relabel an old body/points/
    // role as output of a different route, template, language, or length.
    const p = meta.provenance
    // The resolver supplies a validated endpoint or an opaque current-profile
    // route identifier, never a credential. Canonicalize a loopback URL using
    // URL semantics; strip no secret and accidentally equate invalid routes:
    // an unverified destination remains unknown (not mergeable).
    const cleanDestination = (raw: string|undefined): string|undefined => {
      if (!raw || /[\x00-\x1f\x7f]/.test(raw) || raw.length > 512) return undefined
      const value=raw.trim()
      // Use the same route strings that the host dispatcher actually stamps.
      // Keep a prefixed local route distinct from a DSH transport.
      const local=/^(local-(?:ollama|openai)):(https?:\/\/.+)$/i.exec(value)
      const endpoint=local ? local[2] : value
      if (/^https?:/i.test(endpoint)) {
        try {
          const u=new URL(endpoint)
          if (u.username || u.password || u.search || u.hash ||
              !(u.hostname==='localhost' || u.hostname==='[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(u.hostname))) return undefined
          return (local ? local[1].toLowerCase()+':' : '') + u.origin + u.pathname.replace(/\/+$/,'')
        } catch { return undefined }
      }
      // A profile stamp is an opaque digest *prefix*, never a pathname or
      // credential. A missing host identity can be shown but cannot be merged.
      return /^DSH:[a-z0-9_.:+@/-]{1,128}(?: · (?:profile:[0-9a-f]{16}|current host))?$/i.test(value) && !value.includes('://') ? value : undefined
    }
    const destination=cleanDestination(p?.destination)
    const narrativeMode=p?.narrativeMode==='light'||p?.narrativeMode==='full'?p.narrativeMode:undefined
    const narrativeLevel=p?.narrativeLevel===1||p?.narrativeLevel===2||p?.narrativeLevel===3?p.narrativeLevel:undefined
    const source: SummaryProvenance | undefined = p ? {
      source:p.source, provider:p.provider, model:p.model, language:p.language, ...(destination ? {destination} : {}),
      length:p.length, promptVersion:p.promptVersion, coveredSeq:meta.seq,
      ...(narrativeMode?{narrativeMode}:{}), ...(narrativeLevel?{narrativeLevel}:{}),
    } : undefined
    const promptVersion = source?.promptVersion ?? meta.promptVersion ?? PROMPT_VERSION
    const sourceModel = source ? source.provider + '/' + source.model : meta.model
    // R11.4.8: light summaries never reclassify a unit. Their provenance prompt
    // version is also the authoritative contract discriminator for cached text.
    const lightSource = source?.narrativeMode === 'light' || /^r(?:1148|1149|12)-light/.test(String(promptVersion))
    const compatible = (old?: SummaryProvenance) => source && old
      ? !!source.destination && !source.destination.endsWith(' · current host') && cleanDestination(old.destination) === source.destination && old.source === source.source && old.provider === source.provider && old.model === source.model
        && old.length === source.length && old.language === source.language && old.promptVersion === source.promptVersion
        && (old.narrativeMode ?? 'full') === (source.narrativeMode ?? 'full')
        && (old.narrativeLevel ?? 3) === (source.narrativeLevel ?? 3)
      : !source && !old
    const prepare = (unit: IntentUnit): boolean => {
      const old = unit.ai
      if (!old) return true
      if (old.coveredSeq > meta.seq) return false
      if (!compatible(old.provenance) || old.sourceModel !== sourceModel || old.promptVersion !== promptVersion) delete unit.ai
      return true
    }
    const stamp = (ai: AiUnitSummary) => {
      delete ai.coverageDeferred;delete ai.evidenceThroughSeq;delete ai.acceptedFingerprint
      ai.sourceModel = sourceModel; ai.promptVersion = promptVersion; ai.coveredSeq = meta.seq
      ai.generatedAt = meta.generatedAt; ai.updatedAt = meta.generatedAt
      if (source) ai.provenance = {...source}
    }
    const makeAi = (unit: IntentUnit, role: UnitBranchRole): AiUnitSummary => {
      const fact = unit.factTitle
      return {
        sourceModel, promptVersion, coveredSeq: meta.seq,
        ...(source ? {provenance:{...source}} : {}), headlineFromFacts:true,
        generatedAt: meta.generatedAt, role, roleReason: '', extremeTitle: shortTitle(fact, 16),
        highSummary: shortTitle(fact, 40), mediumSummary: shortTitle(fact, 100), lowPoints: [], updatedAt: meta.generatedAt,
      }
    }
    const putRole = (unit: IntentUnit, newRole: UnitBranchRole, reason: string | undefined): void => {
      const old = unit.ai
      if (old && old.role !== newRole) {
        const rev: RoleRevision = {
          previousRole: old.role, newRole, reason: shortTitle(reason || old.roleReason || '补充证据后修正', 35),
          revisedAt: meta.generatedAt, evidenceSeq: meta.seq,
        }
        old.roleHistory = [...(old.roleHistory ?? []), rev].slice(-8)
      }
      if (!unit.ai) unit.ai = makeAi(unit, newRole)
      unit.ai.role = newRole
      if (reason) unit.ai.roleReason = shortTitle(reason, 35)
    }
    const applyTurnSummaryPatch = (ts: NonNullable<AiSummaryPatch['turnSummary']>): void => {
      const old = turn.waypoint
      if (old?.isAiGenerated && (Math.max(old.coveredSeq,old.evidenceThroughSeq??0)>meta.seq || meta.waypointDeferred&&old.coveredSeq===meta.seq)) return
      if (old?.isAiGenerated && !compatible(old.provenance)) {
        // Rebuild from reproducible facts; do not inherit old conclusions,
        // provisional hidden issues, topic reset, or shift as the new model's.
        delete turn.waypoint; this.provisionalIssues.delete(turn.turnId)
        turn.isTopicReset = false; delete turn.topicResetReason; delete turn.topicResetCoveredSeq; delete turn.shiftFromPrev
      }
      const wp: WaypointSummary = turn.waypoint ?? this.ensureFactWaypoint(turn, meta.seq)
      if(wp.isAiGenerated===false&&wp.openIssues.length)wp.openIssuesFromFacts=true
      const realFact = this.refreshFinalAnswer(turn, meta.generatedAt)
      const provisional = this.provisionalFinalFact(turn)
      const fact = provisional ?? realFact
      if (typeof ts.doneSummary === 'string' && ts.doneSummary.trim()) { wp.doneSummary = shortTitle(ts.doneSummary, 80); wp.headlineFromFacts = false }
      if (Array.isArray(ts.openIssues)) {
        const rawIssues = ts.openIssues.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        // Sanitize before truncation so a long false "no final output" claim
        // is still recognized and removed.
        const sanitized = sanitizeOpenIssues(rawIssues, fact, { coveredSeq: meta.seq, turnStatus: fact.turnStatus })
        if (provisional) {
          // Remember what a not-yet-ended turn hid; abort/tool-call restores it.
          this.stashProvisionalIssues(turn.turnId, rawIssues.filter((x) => !sanitized.includes(x)).map((x) => shortTitle(x, 70)))
        }
        // No optional information is not a statement that existing work is finished.
        // Keep sanitizing obsolete 'no answer' clauses: a later real answer still supersedes them.
        const inputHasIssues=rawIssues.some(x=>!isIssuePlaceholder(x))
        if(inputHasIssues)delete wp.openIssuesFromFacts
        const real=inputHasIssues ? sanitized : sanitizeOpenIssues(wp.openIssues??[],fact,{coveredSeq:meta.seq,turnStatus:fact.turnStatus})
        wp.openIssues = real.filter(x=>!isIssuePlaceholder(x)).map(x=>shortTitle(x,70)).slice(0,4)
      } else if (wp.openIssues.length > 0) {
        const sanitized = sanitizeOpenIssues(wp.openIssues, fact, { coveredSeq: meta.seq, turnStatus: fact.turnStatus })
        if (provisional) this.stashProvisionalIssues(turn.turnId, wp.openIssues.filter((x) => !sanitized.includes(x)))
        wp.openIssues = sanitized
          .map((x) => shortTitle(x, 70)).slice(0, 4)
      }
      if (Array.isArray(ts.keyDecisions)) wp.keyDecisions = ts.keyDecisions.filter((x) => typeof x === 'string' && x.trim()).map((x) => shortTitle(x, 50)).slice(0, 2)
      if (ts.shiftFromPrev) { wp.shiftFromPrev = ts.shiftFromPrev; turn.shiftFromPrev = ts.shiftFromPrev }
      if (ts.isTopicReset !== undefined) {
        turn.isTopicReset = ts.isTopicReset === true
        if (turn.isTopicReset) { turn.topicResetReason = shortTitle(ts.topicResetReason || '话题切换', 35); turn.topicResetCoveredSeq = meta.seq }
        else { delete turn.topicResetReason; delete turn.topicResetCoveredSeq }
      }
      wp.coveredSeq = meta.waypointDeferred?0:meta.seq; wp.isAiGenerated = true
      if(meta.waypointDeferred)wp.evidenceThroughSeq=meta.seq;else delete wp.evidenceThroughSeq
      if (source) {wp.provenance = {...source};if(meta.waypointDeferred)delete (wp.provenance as {coveredSeq?:number}).coveredSeq}

      // A summary whose coverage stops before a verified final answer is
      // stale: false "not output" issues are cleaned above, and the flag lets
      // later re-summary/backfill know the answer arrived after coverage.
      if (fact.present && typeof fact.seq === 'number' && meta.seq < fact.seq) wp.stale = true
      else delete wp.stale
      turn.waypoint = wp
    }
    if (meta.backfill) {
      // Independent path: backfill only touches the addressed historical turn.
      if (patch.turnSummary) applyTurnSummaryPatch(patch.turnSummary)
      this.refreshDerived(meta.generatedAt)
      return
    }
    if (!lightSource) for (const update of patch.roleUpdates ?? []) {
      const unit = this.unitsById.get(update.unitId)
      if (!unit || !update.newRole || !prepare(unit)) continue
      putRole(unit, update.newRole, update.reason)
      if (unit.ai) stamp(unit.ai)
    }
    for (const p of patch.units ?? []) {
      const unit = this.unitsById.get(p.unitId)
      if (!unit || !prepare(unit)) continue
      // Light mode preserves an existing role and leaves a new unit unclassified.
      const role = lightSource ? (unit.ai?.role ?? 'unclassified') : (p.role ?? unit.ai?.role ?? 'unclassified')
      if (!lightSource && unit.ai && unit.ai.role !== role) putRole(unit, role, p.roleReason || unit.ai.roleReason)
      if (!unit.ai) unit.ai = makeAi(unit, role)
      const ai = unit.ai
      if (p.roleReason) {
        const strong = ai.role === 'detour' || ai.role === 'ruled_out' || ai.role === 'tangent'
        // A light "why" is explanatory, not role proof: never overwrite the
        // rationale of a previously evidenced strong role.
        if (!lightSource || !strong || supportsRole(ai.role, p.roleReason, factScopeForUnit(unit, ''))) ai.roleReason = shortTitle(p.roleReason, 35)
      }
      if (p.extremeTitle?.trim()) { ai.extremeTitle = shortTitle(p.extremeTitle, 16); ai.headlineFromFacts = false }
      if (p.highSummary) ai.highSummary = shortTitle(p.highSummary, 40)
      if (p.mediumSummary) ai.mediumSummary = shortTitle(p.mediumSummary, 100)
      if (Array.isArray(p.lowPoints) && p.lowPoints.length > 0) ai.lowPoints = p.lowPoints.filter((x) => typeof x === 'string' && x.trim()).map((x) => shortTitle(x, 45)).slice(0, 6)
      if (!lightSource) {
        // A current P028 review must not re-certify a stale prior stage link
        // when its new independently checked batch did not propose one.
        if (meta.promptVersion==='r12-p028-r4-narrative-v1'&&p.groupWithPrevId===undefined){
          delete ai.groupWithPrevId;delete ai.groupTitle
        }
        if (p.groupWithPrevId !== undefined) ai.groupWithPrevId = p.groupWithPrevId || undefined
        if (p.groupTitle !== undefined) ai.groupTitle = p.groupTitle ? shortTitle(p.groupTitle, 24) : undefined
        if (p.attachToUnitId !== undefined) ai.attachToUnitId = p.attachToUnitId || undefined
        if (p.isDirectionChange !== undefined) ai.isDirectionChange = p.isDirectionChange === true
        if (p.isDeadEnd !== undefined) ai.isDeadEnd = p.isDeadEnd === true
      }
      stamp(ai)
      this.refreshUnitImportance(unit)
    }
    if (patch.turnSummary) applyTurnSummaryPatch(patch.turnSummary)
    if (patch.topicReset && patch.turnSummary?.isTopicReset === undefined &&
      (!turn.waypoint?.isAiGenerated || turn.waypoint.coveredSeq <= meta.seq)) {
      turn.isTopicReset = patch.topicReset.isTopicReset === true
      if (turn.isTopicReset) { turn.topicResetReason = shortTitle(patch.topicReset.topicResetReason || '话题切换', 35); turn.topicResetCoveredSeq = meta.seq }
      else { delete turn.topicResetReason; delete turn.topicResetCoveredSeq }
    }
    if ((patch.activeHeadline || patch.activeDetail || patch.activeNext) && turnStillCurrent &&
        (!this.activeOverride || this.activeOverride.coveredSeq <= meta.seq)) {
      this.activeOverride = {
        ...(source ? {provenance:{...source}} : {}),
        headline: patch.activeHeadline ? shortTitle(patch.activeHeadline, 24) : undefined,
        detail: patch.activeDetail ? shortTitle(patch.activeDetail, 120) : undefined,
        next: patch.activeNext ? shortTitle(patch.activeNext, 80) : undefined,
        coveredSeq: meta.seq, generatedAt: meta.generatedAt,
      }
    }
    this.state.coveredSeq = Math.max(this.state.coveredSeq, meta.seq)
    this.state.lastSummaryAt = meta.generatedAt
    this.refreshDerived(meta.generatedAt)
  }

  setCovered(seq: number): void { this.state.coveredSeq = Math.max(this.state.coveredSeq, seq) }

  activeOverrideSeq(): number | undefined { return this.activeOverride?.coveredSeq }
}

function refreshHistoryTimestamps(ai: AiUnitSummary): void {
  if (!Array.isArray(ai.roleHistory)) return
  ai.roleHistory = ai.roleHistory.filter((r) => r && typeof r.newRole === 'string').slice(-8)
}
