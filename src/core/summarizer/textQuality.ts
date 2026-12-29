/** R11: classify free text against host facts BEFORE trimming display fields.
 * This is a conservative guard for definite state claims, not a proof of arbitrary prose.
 * The fact layer, not a model, supplies task success, accounting and ownership. */
import type {AiUnitSummary,ApprovalState,IntentUnit} from '../types.ts'
import { privateProse, redactSecrets } from '../redact.ts'
import {confirmationIssue,naturalApprovalWait,maskWaitedPermissionNouns,findingIssue,directlyRevertedTargets} from './narrativeBoundaries.ts'
import type { GenerationFactScope } from './prompts.ts'
import { compoundReceiptClaim, isCommandFailureState, mergeReceiptFacts, projectReceiptFacts, receiptClaim, receiptCauseWitnesses, receiptObjectAssertion } from './receiptFacts.ts'
import { speculativeNarration, isLegacyGenerationPromptVersion, proseLooksInternalLeak } from './narrative.ts'
export type ProseIssue='contradicted-write'|'unsupported-purpose'|'shape'|'repetition'|'echo'|'unsupported-state'|'unsupported-write'|'unsupported-recovery'|'unsupported-error'|'unsupported-approval'|'unsupported-verification'|'unsupported-role'|'internal-field-leak'|'incomplete'|'foreign-id'
export function isIssuePlaceholder(s:string):boolean {
 if(/^(?:未发现|没有发现|未见)(?:任何)?(?:已修改(?:的)?文件|失败或待确认项|需要用户动作的提示或建议)[。.!！\s]*$/u.test(s.trim()))return true
 return /^(?:无|暂无|没有|无待办|无遗留(?:事项|问题)?|暂无(?:遗留|待办|问题)|不适用|无需要处理的事项|n\/?a|none|null|nil|[-—–.。…]+)[。.!！\s]*$/iu.test(s.trim())
}
export function isSubstantive(s:string):boolean {
 const key=s.trim().replace(/[。.!！?？\s]/g,'').toLowerCase()
 if(!/[\p{L}\p{N}]/u.test(key))return false
 // Bare acknowledgements / placeholders carry no result, object or change.
 // Concrete short sentences that name an object/result ("已读取 README.md",
 // "已更新发布索引") are not exact matches and remain substantive.
 return key.length>0 && !/^(?:ok|okay|yes|no|done|好的|好吧|收到|明白|了解|知道了|嗯|是|对|无|暂无|同上|无变化|没有变化|无更新|没有更新|处理中|进行中|检查中|继续|进行|已知|原样|已完成|已处理|已解决|已结束|完成了|结束|已查看|查看了一下|看了一下|已检查|已确认|已核对|已读取|已阅读|阅读完成|检查完成|正常|一切正常|无异常|没问题|完成|处理什么|在做什么|做什么|标题|动作|摘要|概括|省略|略|pending|result|background|outcome|status|returned|thinking|unknown|failed|success|unclassified|partial)$/.test(key)
}

/** Prompt-echo / ellipsis titles are never concrete objects. Used by both the
 * light and full assessors before a title can replace a factual heading. */
export function isPlaceholderTitle(value:string|undefined):boolean {
 if(typeof value!=='string')return true
 const key=value.trim().replace(/^[“"'「『]+|[”"'」』]+$/g,'').replace(/[。.!！?？:：]+$/g,'').trim().toLowerCase().replace(/\s+/g,'')
 if(!key)return true
 if(/^[.。…\-—_·~]+$/.test(key))return true
 if(/^(?:正在|当前|目前)?(?:在)?(?:处理|做|执行)?(?:什么|啥)(?:事情|事|任务|动作|内容)?$/.test(key))return true
 if(/^(?:标题|标题文本|标题内容|标题名|动作|行动|任务|结果|摘要|概括|简述|说明|一句话概括|一句话总结|一句话标题|实时标题|动作标题|本条标题|此处标题|省略号|省略)$/.test(key))return true
 if(/^(?:此处|这里)(?:填写|输入|写).*$/.test(key))return true
 if(/^(?:本|该|此)(?:动作|行动|标题|项|条)(?:的)?(?:标题|摘要|结果|说明)?$/.test(key))return true
 return /^(?:unit\s*\d*|title|action|summary|heading)$/i.test(key)
}
/** Literal empty heading labels carry no action facts. Limit the exception to
 * exact scaffolding/field tokens, including an identical repeated label. Never
 * downgrade a noisy title that contains a factual assertion to a style miss. */
export function isHarmlessHeading(value:unknown):boolean{
 if(typeof value!=='string'||value.length>96)return false
 const parts=value.trim().toLowerCase().split(/[\s\p{P}]+/u).filter(Boolean)
 if(!parts.length||new Set(parts).size!==1)return false
 return /^(?:标题|标题文本|标题内容|摘要|概括|总结|动作|行动|任务|说明|结果|heading|title|summary|action|result)$/u.test(parts[0])
}

/** The short-Han punctuation heuristic must not lose a complete, directly
 * witnessed public observation. Require the entire scoped observation, not a
 * substring of a conditional/negated statement, and an explicit predicate.
 * Callers still validate its facts, coverage, and self-review normally. */
export function punctuateWitnessedSentence(text:string,f:GenerationFactScope,managed=false):string{
 if(!/^[\p{Script=Han}]{5,12}$/u.test(text)||!telegraphicProse(text))return text
 if(!/^[\p{Script=Han}]{2,}(?:需要|必须|应当|能够|不能|可以|仍需|尚需|仍未|尚未|已经|缺少|达到|超过|低于|高于|建议|显示|表明|支持|包含)[\p{Script=Han}]{2,}$/u.test(text))return text
 const source=f.publicPurpose?.trim()
 if(source!==text&&source!==text+'。'){
   // The DSH-managed expression policy may recognize a complete public sentence
   // inside a multi-sentence observation. Never extract from conditions, quoted
   // alternatives or a surrounding negating/uncertain sentence.
   if(!managed||!source||/[“”「」『』"';；？?]|(?:如果|若|除非|并非|不是|不|未|尚|但是|然而|待核|假设|可能)/u.test(source)||
      !source.split(/[。！!]/u).map(s=>s.trim()).includes(text))return text
 }
 return text+'。'
}
/** A single explicit, complete public relationship. Do not derive a purpose
 * from an object, filename, temporal sequence, conditional, or inferred cause. */
const goalClause=/^(为了|旨在|目的(?:是|为)|以便)(.{2,100})$/u
function publicGoalPair(raw:string|undefined){
 if(!raw||raw.length>220||/[“”「」『』"';；？?\r\n]|(?:如果|除非|若|假设|是否|尚未|并非|不确定)/u.test(raw))return
 const text=raw.trim().replace(/[。！!]$/u,'')
 if(/[。！!]/u.test(text))return
 const fragments=text.split(/[，,]/u).map(s=>s.trim())
 if(fragments.length!==2||fragments.some(s=>!s))return
 const matches=fragments.map(s=>goalClause.exec(s))
 const index=matches.findIndex(m=>!!m)
 if(index<0||matches[1-index])return
 const m=matches[index]!
 return {goal:m[2].trim(),clause:fragments[index],action:fragments[1-index],index}
}
/** DSH-managed model can express the same public action and aim in either
 * order and with an equivalent purpose connector. Keep the model's selected
 * order; use the witnessed connector so the unchanged factual validator and
 * replay/cache validator can certify it. No content words or tense changed. */
export function normalizeWitnessedPurpose(text:unknown,f:GenerationFactScope):string|undefined{
 if(typeof text!=='string'||f.failed||f.pending||f.approvalPending||f.partialEdit||f.cancelled||f.anyUnresolved)return
 const src=publicGoalPair(f.publicPurpose),out=publicGoalPair(text)
 if(!src||!out||src.goal!==out.goal||src.action!==out.action||src.clause===out.clause)return
 return (out.index===0?[src.clause,out.action]:[out.action,src.clause]).join('，')+'。'
}
export function stageGroupEligible(f:GenerationFactScope):boolean{
 return !f.failed&&!f.pending&&!f.approvalPending&&!f.partialEdit&&!f.cancelled&&!f.anyUnresolved&&!f.recovered&&!(f.approvalStates?.length)&&
   !(f.failedFiles?.length)&&!(f.unconfirmedFiles?.length)&&!(f.unresolvedReads?.length)
}
/** Both actions must state the same concrete positive goal in their own scoped
 * public progress. A generic shared root task or a repeated file name is insufficient. */
export function sharedStageObjective(a:GenerationFactScope,b:GenerationFactScope):string|undefined{
 if(!stageGroupEligible(a)||!stageGroupEligible(b))return
 const x=publicGoalPair(a.publicPurpose),y=publicGoalPair(b.publicPurpose)
 if(!x||!y||x.goal!==y.goal||!isSubstantive(x.goal)||x.goal.length>24||
   !/^(?:核对|核查|检查|阅读|梳理|整理|分析|比较|设计|绘制|制定|编写|完善|验证|查找|确认)[\p{L}\p{N} ._-]{2,22}$/u.test(x.goal)||
   /(?:批准|许可|授权|费用|付费|支付|消耗|已完成|已解决|已通过|全部|成功|失败|未|不|待|暂停|取消)/u.test(x.goal))return
 return x.goal
}
/** A group heading names the *shared goal*, never an individual result.
 * Managed models also get the equivalent object-action nominal form. */
export function stageHeadingMatches(title:string,goal:string,managed=false):boolean{
 if(title===goal)return true
 if(!managed)return false
 const m=/^(核对|核查|检查|阅读|梳理|整理|分析|比较|设计|绘制|制定|编写|完善|验证|查找|确认)(.+)$/u.exec(goal)
 return !!m&&title===m[2]+m[1]
}

/** A neutral theme may describe a factually shared object. The model is free
 * to choose the order/combination of these ordinary process nouns, but cannot
 * introduce a result, rationale, actor, new place, or new object via the title. */
export function stageObjectTitle(title:string,object:string,managed=false):boolean{
 if(title===object)return true
 if(!managed||!title.includes(object)||title.split(object).length!==2)return false
 const other=title.replace(object,'').replace(/[\s：:·、与及和]/gu,'')
 return other.length>0&&/^(?:(?:资料|内容|相关|阶段|工作|现状|过程|准备|后续|核对|核查|检查|阅读|梳理|整理|分析|比较|设计|调整|验证|查找|修改|回顾|确认|处理|制作|生成|渲染|绘制|构建|测试|实现|评估|迭代|准备|研究|审查)){1,5}$/u.test(other)
}
export function commonPublicStageObject(a:GenerationFactScope,b:GenerationFactScope):string|undefined{
 if(!stageGroupEligible(a)||!stageGroupEligible(b))return
 const get=(raw:string|undefined)=>{
   const p=publicGoalPair(raw)
   const m=p&&/^(?:核对|核查|检查|阅读|梳理|整理|分析|比较|设计|绘制|制定|编写|完善|验证|查找|确认)([\p{L}\p{N} ._-]{3,18})$/u.exec(p.goal)
   return m?.[1]
 }
 const x=get(a.publicPurpose),y=get(b.publicPurpose)
 return x&&x===y&&!/(?:任务|目标|流程|工作|内容|情况|全部|所有|问题|方案|审批|授权|付费|执行)$/u.test(x)?x:undefined
}

export function managedStageGoal(raw:string|undefined,allowImperative=false):{goal:string;object:string}|undefined{
 if(!raw||privateProse(raw))return
 const safe=(s:string)=>{
  const m=/^(核对|核查|检查|阅读|梳理|整理|分析|比较|设计|绘制|生成|制作|渲染|制定|编写|完善|验证|查找|确认|研究|评估|构建)([\p{L}\p{N} ._-]{3,16})$/u.exec(s.trim())
  if(!m||/(?:任务|目标|流程|工作|内容|情况|全部|所有|问题|方案|审批|授权|收费|付费|执行|完成|成功|失败|未知|不|未|待|若|假设)$/u.test(m[2]))return
  return {goal:m[0],object:m[2]}
 }
 if(allowImperative){const direct=safe(raw.trim().replace(/[。！!]$/u,'').replace(/^(?:请|帮我|请帮我)\s*/u,''));if(direct)return direct}
 const pair=publicGoalPair(raw)
 if(pair)return safe(pair.goal)
 const sentences=raw.split(/[。；！？\n]/u).map(s=>s.trim()).filter(Boolean)
 // Use only an explicit plan/next-action utterance; a file name or a root
 // subject by itself is not a small-goal statement. Reject competing plans.
 const plans=sentences.map(s=>
    /^(?:接下来|下一步(?:是)?|开始|准备|计划|目标是|目标为)\s*[:：]?\s*([^，,]+)$/u.exec(s)?.[1]
 ).filter((s):s is string=>!!s).map(safe).filter((v):v is {goal:string;object:string}=>!!v)
 return plans.length===1?plans[0]:undefined
}
export function repeated(s:string):boolean {
  const normalized=s.normalize('NFKC').toLowerCase().trim()
  const terms=normalized.match(/[\p{L}\p{N}_.-]+/gu)??[]
  if(terms.length>=3 && new Set(terms).size===1)return true
  const atoms=normalized.split(/(?:[，。！？；;,.!?]\s*|\s+)/u).filter(Boolean)
  if(atoms.length>=3 && new Set(atoms).size===1)return true
  if(atoms.length===2&&atoms[0].length>=6&&atoms[0]===atoms[1])return true
  return /^(?:([\p{L}\p{N}_.-]{1,24})\1{2,})$/u.test(normalized) || /^(.)\1{3,}$/u.test(normalized)
}
const normPath=(p:string)=>p.replace(/\\/g,'/').replace(/^\.\//,'')
// Use a boundary and exact case: names are not implementation identifiers and not case-folded.
const paths=(s:string)=>[...s.matchAll(/(?:[A-Za-z\p{Script=Han}\d_.-]+\/)*[A-Za-z\d_][A-Za-z\d_.-]*\.[A-Za-z][A-Za-z\d_-]{0,9}\b/gu)].map(m=>normPath(m[0]))
const matchesPath=(list:string[],path:string)=>list.some(s=>normPath(s)===path||!path.includes('/')&&normPath(s).split('/').at(-1)===path)
const neg=/(?:尚未|并未|未曾|未能|并非|不代表|不意味着|没有(?:证据|记录)?(?:显示|表明|说明)?|未见(?:证据)?|无法(?:证实|确认|证明)?|不能(?:证实|确认|证明)?|还没有|等(?=用户|审批|批准|收到)|不可|不应|不等于|待(?:确认|测试|验证|核实)|是否|尚待|未|待|若|如果|需要|需先|先检查|准备|将要|计划|希望|请|可能|应当|防止|避免|not\b|no evidence|without|pending|to be|whether|not yet|verify whether)/iu
const writeAction=/(?:写入|改写|修改|改动|更改|更新|删除|新增|保存|覆盖|写进|写到|written|wrote|modified|changed|updated|deleted|saved|rewrote)/iu
const success=/(?:通过|成[功]|全绿|全过|验证无误|均已就绪|passed|succeeded|verified|all green)/iu
const complete=/(?:完成|结束|已处理完|已解决|全部交付|done\b|completed|finished|resolved)/iu
const alwaysQuant=/(?:全部|所有|各项|全数|全都|全量|所有的|统统|均已|均为|全绿|都已|every\b|all\b|entire)/iu
const taskSubject=/(?:任务|目标|目标文件|要求|需求|工作|所有事项|全部事项|全局|task|requirements?|work\b)/iu
const validation=/(?:测试|验证|验收|校验|核验|检查项|测试用例|tests?|validation|checks?|suite)/iu
const failure=/(?:失败|报错|出错|错误|拒绝|异常|error|failed|denied)/iu

const approvalContext=/(?:审批|批准|授权|获准|许可|同意|approval|approved|authorized|granted)/iu
const approvalRequestContext=/(?:这次|该|此|本次)?(?:请求|申请)[^，,。；;\n]{0,8}(?:拒绝|驳回|否决|批准|同意|授权|获准)/iu

// ---------------------------------------------------------------------------
// Bounded failure evidence and edit-count evidence (R11.4.4)
//
// Old rules matched any `E[A-Z_]{3,}` case-insensitively, so README.md,
// release-index.md, returned and confirmedFiles all counted as "a failure".
// Failure evidence is now limited to (a) a known error code attached to THIS
// action, matched as a whole token, or (b) explicit failure wording that is not
// negated, hypothetical, about an earlier/other action, or merely an object
// ("失败原因", "error.log"). Funding counts must match explicit local facts.
// ---------------------------------------------------------------------------
const COUNT_WORDS: Record<string, number> = {零:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10}
function countValue(raw: string): number | undefined {
  if (/^\d{1,4}$/.test(raw)) return Number(raw)
  if (Object.hasOwn(COUNT_WORDS, raw)) return COUNT_WORDS[raw]
  const m = /^([一二两三四五六七八九])?十([一二三四五六七八九])?$/u.exec(raw)
  if (m) return (m[1] ? COUNT_WORDS[m[1]] : 1) * 10 + (m[2] ? COUNT_WORDS[m[2]] : 0)
  return undefined
}
function escapeRegex(value: string): string { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
const NUM_TOKEN = '(\\d{1,4}|[一二两三四五六七八九十]{1,3})'
const EDIT_TARGET_NOUN = '(?:目标文件|文件|目标|文档|条目|路径)'
const EDIT_VERB = '(?:修改|改动|更改|更新|写入|编辑|修复|改)'
const MODIFIED_COUNT_PATTERNS: RegExp[] = [
  new RegExp('(?:已(?:经)?|成功|共|总共|合计|共计|确认|实际|最终)?\\s*' + EDIT_VERB + '(?:了|过)?\\s*' + NUM_TOKEN + '\\s*(?:个|份|项|处|条)?\\s*' + EDIT_TARGET_NOUN, 'gu'),
  new RegExp(NUM_TOKEN + '\\s*(?:个|份|项|处|条)?\\s*' + EDIT_TARGET_NOUN + '\\s*(?:已(?:经)?|均|都)?\\s*(?:被)?\\s*(?:成功)?\\s*' + EDIT_VERB + '(?!\\s*(?:失败|未成功|未通过|没成功|没通过))(?:成功|完成|了)?', 'gu'),
]
const FAILED_COUNT_PATTERNS: RegExp[] = [
  new RegExp('(?:有|共|其中|包含|存在)?\\s*' + NUM_TOKEN + '\\s*(?:个|份|项|处|条)?\\s*(?:目标文件|文件|目标|文档|改动|修改|写入|更新|编辑|修复)(?:的)?\\s*(?:修改|改动|更改|更新|写入|编辑|修复)?\\s*(?:失败|未成功|未通过|没成功|没通过)', 'gu'),
  new RegExp('(?:修改|改动|更改|更新|写入|编辑|修复)(?:目标文件|目标|文件|文档)?(?:失败|未成功|未通过)\\s*(?:了)?\\s*' + NUM_TOKEN + '\\s*(?:个|份|项|处|条)?', 'gu'),
  new RegExp('(?:失败|未成功|未通过)(?:的)?(?:目标文件|目标|文件|修改|写入|改动)?\\s*(?:有|共|为)?\\s*' + NUM_TOKEN + '\\s*(?:个|份|项|处|条)', 'gu'),
]
const AGGREGATE_EDIT_RE = /(?:(?:部分|一部分)[^，,。；;]{0,8}(?:成功|完成)|(?:更新|修改|改动|写入|编辑)[^，,。；;]{0,6}(?:仅|只|只有|其中)[^，,。；;]{0,5}(?:成功|完成|失败|未成功))/u
function claimedModifiedCounts(text: string): number[] {
  const out: number[] = []
  for (const re of MODIFIED_COUNT_PATTERNS) for (const m of text.matchAll(re)) {
    const n = countValue(m[1] ?? '')
    if (n !== undefined) out.push(n)
  }
  return out
}
function claimedFailedCounts(text: string): number[] {
  const out: number[] = []
  for (const re of FAILED_COUNT_PATTERNS) for (const m of text.matchAll(re)) {
    const n = countValue(m[1] ?? '')
    if (n !== undefined) out.push(n)
  }
  return out
}
/** Numeric edit claims must equal explicit facts. No path listing is required for an
 * accurate aggregate ("已修改 14 个文件；有 1 个目标修改失败"), but no count may be
 * invented, inflated, summed/subtracted with failure targets, or claim all success. */
function editCountIssue(q: string, f: GenerationFactScope): 'unsupported-write' | undefined {
  const count = (list: readonly string[] | undefined) => new Set((list ?? []).map(normPath)).size
  const confirmed = count(f.confirmedFiles)
  const failed = count(f.failedFiles)
  if (AGGREGATE_EDIT_RE.test(q)) {
    // A fully backed partial aggregate ("两处更新仅一处成功", "改动部分成功") is allowed
    // only when the total and successful/failed parts equal the local facts.
    return backedPartialAggregate(q, f) ? undefined : 'unsupported-write'
  }
  for (const n of claimedModifiedCounts(q)) if (!f.changed || n !== confirmed) return 'unsupported-write'
  for (const n of claimedFailedCounts(q)) if (n !== failed) return 'unsupported-write'
  return undefined
}

/**
 * Validate command-count claims against the explicit local receipts. A mixed
 * sentence such as "4 条测试命令中 1 条失败，另有 1 条超时、1 条后台运行、1 条取消"
 * must be checked per category, not with an all-exit-0 rule. "1 个测试用例失败" is
 * not a command count and is handled separately by receiptClaim's explicit-total rule.
 */
function commandCountIssue(text: string, f: GenerationFactScope): 'unsupported-verification' | undefined {
  // Hand-built scopes without any command receipt/evidence context are validated by
  // the claim-level rules only (a bare negative cannot be checked against counts).
  if (f.checks === undefined && f.operationCount === undefined) return undefined
  const all = f.checks ?? []
  const testOnly = all.filter((r) => r.runner !== 'shell')
  const num = '(\\d{1,3}|[一二两三四五六七八九十]{1,3})'
  const usesTest = /(?:测试|验证|校验)命令/u.test(text)
  const receipts = usesTest ? testOnly : all
  void receipts
  // "N 条(测试)命令"
  const totalRe = new RegExp(num + '\\s*条((?:测试|验证|校验)?)命令', 'gu')
  for (const m of text.matchAll(totalRe)) {
    const n = countValue(m[1] ?? '')
    if (n === undefined) continue
    const unit = m[2] ? testOnly : all
    if (n !== unit.length) return 'unsupported-verification'
  }
  // Exit markers count shell processes, never passed test cases.
  if (testOnly.length && /(?:\d+|[一二三四五六七八九十]+)\s*条(?:测试)?(?:均|已)?通过/u.test(text) &&
      !testOnly.some(r => !r.nonExecuting && (r.passed ?? 0) > 0)) return 'unsupported-verification'
  const exitZero = all.filter((r) => r.commandState === 'exit-zero').length
  const exitNonzero = all.filter((r) => r.commandState === 'exit-nonzero').length
  const protocolFail = all.filter((r) => (r.commandState === 'failed-protocol' && r.cancelled !== true) || r.commandState === 'no-start').length
  const failed = exitNonzero + protocolFail
  const timedOut = all.filter((r) => r.commandState === 'timed-out').length
  const background = all.filter((r) => r.commandState === 'running-background').length
  const cancelled = all.filter((r) => r.commandState === 'stopped' || r.cancelled === true).length
  // "N 条(执行/命令)失败" — test-case failure phrases ("2 项测试失败", "1 条测试失败")
  // deliberately do not match because they lack 命令/执行 and are handled as case counts.
  const failRe = new RegExp(num + '\\s*条(?:(?:测试|验证|校验)?命令\\s*)?(?:执行)?失败', 'gu')
  for (const m of text.matchAll(failRe)) {
    const n = countValue(m[1] ?? '')
    if (n === undefined) continue
    if (n !== failed) return 'unsupported-verification'
  }
  // "其余 5 条退出码为 0" / "6 条测试命令均退出码 0"
  const zeroRe = new RegExp(num + '\\s*条(?:测试|验证|校验)?(?:命令)?[^，,。；;\\n]{0,6}?退出码\\s*(?:为|是|[:：])?\\s*0', 'gu')
  for (const m of text.matchAll(zeroRe)) {
    const n = countValue(m[1] ?? '')
    if (n === undefined) continue
    if (n !== exitZero) return 'unsupported-verification'
  }
  const timeoutRe = new RegExp(num + '\\s*条(?:测试|验证|校验)?(?:命令)?[^，,。；;\\n]{0,5}?(?:超时|timed\\s*out)', 'giu')
  for (const m of text.matchAll(timeoutRe)) {
    const n = countValue(m[1] ?? '')
    if (n !== undefined && n !== timedOut) return 'unsupported-verification'
  }
  const bgRe = new RegExp(num + '\\s*条(?:测试|验证|校验)?(?:命令)?[^，,。；;\\n]{0,5}?(?:转入后台|后台运行|后台|background)', 'giu')
  for (const m of text.matchAll(bgRe)) {
    const n = countValue(m[1] ?? '')
    if (n !== undefined && n !== background) return 'unsupported-verification'
  }
  const cancelRe = new RegExp(num + '\\s*条(?:测试|验证|校验)?(?:命令)?[^，,。；;\\n]{0,5}?(?:已)?(?:取消|中止|撤销)', 'gu')
  for (const m of text.matchAll(cancelRe)) {
    const n = countValue(m[1] ?? '')
    if (n !== undefined && n !== cancelled) return 'unsupported-verification'
  }
  return undefined
}

function clauseBoundsAt(text: string, index: number): { start: number; end: number } {
  const stop = /[，,。；;！？!?\n]/u
  let start = index, end = index
  while (start > 0 && !stop.test(text[start - 1])) start -= 1
  while (end < text.length && !stop.test(text[end])) end += 1
  return { start, end }
}
const FAILURE_CN_SOURCE = '(?:未能完成|无法完成|没有通过|尚未通过|未通过|没通过|不通过|未跑通|未恢复|尚未恢复|未能恢复|没能恢复|并未恢复|没有恢复|未修复|尚未修复|未能修复|没有修复|未成功|尚未成功|未能成功|没能成功|没有成功|未完成|未写入|未修改|未改动|未更新|未改成|未生效|无法读取|无法访问|无法打开|无法执行|无法运行|未能|失败|报错|出错|错误|故障|超时|被拒|拒绝|驳回|否决|异常|权限不足|权限被拒|权限错误|取消|中止|中断|终止|撤销|撤回|停止|受阻|不成功|非零退出|退出码\\s*[1-9]\\d*|非零)'
const FAILURE_EN_RE = /(?<![A-Za-z0-9_.-])(?:fail(?:ed|ure|ures|s)?|errors?|denied|timed?\s*out|timeout|killed|stopped|aborted|interrupted|nonzero|non-zero|signal)(?![A-Za-z0-9_.-])/gi
const PRIOR_OR_OTHER_RE = /(?:上次|上回|之前|此前|先前|早先|以前|上一轮|上轮|前一轮|前一次|上一次|昔日|曾经|原先|历史|旧的|另一(?:个|项|条|次)?(?:工具|命令|测试|行动|操作|调用|步骤|任务|轮次)?|其他(?:工具|命令|测试|行动|操作|调用|步骤|任务|轮次|分支|路径)|另外(?:的)?(?:工具|命令|测试|行动|操作|调用|步骤|任务|轮次)|别的(?:工具|命令|测试|行动|操作|调用|步骤|任务)|旁支|外部)[^，,。；;]{0,10}$/u
const HYPOTHETICAL_RE = /(?:若|如果|假如|倘若|要是|万一|一旦|可能|或许|也许|是否|待确认|待核实|待查|不确定|未知|担心|避免|防止|以免|以防|假设|设想|估计|预计|大概)[^，,。；;]{0,10}$/u
const NEGATION_BEFORE_RE = /(?:没有|没|无|未|尚未|并未|未有|未曾|不曾|并非|不是|不会|不可能|不至于|不存在|不发生|未发生|没有发生|未出现|没出现|未产生|没有产生|未发现|未见|没见|排除|谈不上|算不上|不构成|不算|缺乏|免于|无需|不必|未有|没有任何)[^，,。；;]{0,12}$/u
const NEGATION_AFTER_RE = /^\s*(?:并)?(?:未|没有|没|不|未曾|不会|不可能|不曾)(?:发生|出现|存在|产生|构成|成立)|^\s*(?:的)?(?:情况)?(?:并不存在|不存在|未发生|没有发生|未出现)/u
const OBJECT_AFTER_RE = /^(?:的)?(?:原因|日志|文件|风险|可能性|log\b)/iu
const INSPECT_VERB_BEFORE_RE = /(?:排查|检查|查找|分析|调查|定位|了解|确认|核实|查看|研究|讨论|解释|说明|描述|记录|报告|询问|关注|回顾|总结|评估|判断|找出|寻找|追查|复盘)(?:一下)?(?:本次|这次|此次|具体|可能|是否存在的|是否存在)?(?:的)?\s*$/u
const OBJECT_NOUN_AFTER_RE = /^(?:原因|问题|日志|信息|详情|消息|记录|输出|文本|报告|提示|名称|类型|处理|排查|定位|分析|线索|文件|log\b)/iu
const RECOVERY_IN_CLAUSE_RE = /(?:已(?:经)?|成功|完成|顺利)(?:恢复|修复)|(?:恢复|修复)(?:成功|完成)|(?:已|已经)(?:修好|改好)|successfully (?:recovered|fixed|resolved)|has been (?:recovered|fixed|resolved)/iu
const RECOVERY_WORD_RE = /恢复|修复|recover|fixed|resolved/iu

function failureMentionCounts(text: string, index: number, length: number, f: GenerationFactScope): boolean {
  const { start, end } = clauseBoundsAt(text, index)
  const clause = text.slice(start, end)
  const rel = index - start
  const before = clause.slice(0, rel)
  const after = clause.slice(rel + length)
  if (NEGATION_BEFORE_RE.test(before) || NEGATION_AFTER_RE.test(after)) return false
  if (/(?:\b(?:no|not|never|without|none|nothing|zero|free\s+of|absence\s+of|lack\s+of|no\s+sign\s+of)\s+(?:\w+\s+){0,2})$/i.test(before)) return false
  if (/^\s+(?:did\s+not|didn't|has\s+not|hasn't|was\s+not|wasn't|never)\s+(?:occur|happen|happened|take\s+place)/i.test(after)) return false
  if (HYPOTHETICAL_RE.test(before)) return false
  if (/^(?:时|的话|之后|以后)(?:再|才|可以|将|会|视情况)/u.test(after)) return false
  // "排查失败原因" / "检查错误日志" / "error.log as object": talk about a failure or log
  // as an object, not evidence that this action failed.
  if (OBJECT_AFTER_RE.test(after)) return false
  if (INSPECT_VERB_BEFORE_RE.test(before) && (OBJECT_NOUN_AFTER_RE.test(after) || after.trim() === '')) return false
  // Earlier or other-action failures cannot certify this action. A previous failure
  // followed by a recorded recovery may be acknowledged when recovery is a fact.
  if (PRIOR_OR_OTHER_RE.test(before)) {
    // A prior failure followed (in the same field) by a recorded recovery may be
    // acknowledged; without a clean recovery fact it stays non-evidence for this action.
    if (f.recovered === true && !f.anyUnresolved && RECOVERY_WORD_RE.test(text) && RECOVERY_IN_CLAUSE_RE.test(text)) return true
    return false
  }
  return true
}
function knownCodeFailureEvidence(text: string, f: GenerationFactScope): boolean {
  for (const raw of f.knownErrorCodes ?? []) {
    const code = String(raw ?? '').trim()
    if (code.length < 3 || code.length > 48 || !/^[A-Za-z][A-Za-z0-9_.:-]*$/.test(code)) continue
    const re = new RegExp('(?<![A-Za-z0-9_-])' + escapeRegex(code) + '(?![A-Za-z0-9_-])', 'g')
    for (const m of text.matchAll(re)) {
      const index = m.index ?? 0
      if (failureMentionCounts(text, index, m[0].length, f)) return true
    }
  }
  return false
}
/** True only when the text carries bounded, current-action failure evidence. */
function failureEvidencePresent(text: string, f: GenerationFactScope): boolean {
  text=maskMentionedQuestions(text)
  if (knownCodeFailureEvidence(text, f)) return true
  const numeric = /(?:退出码|退出状态|退出代码|返回码|exit\s*(?:code|status)|return\s*code)\s*(?:为|是|:|：|=|＝)?\s*([1-9]\d*)/giu
  for (const m of text.matchAll(numeric)) {
    const index = m.index ?? 0
    if (failureMentionCounts(text, index, m[0].length, f)) return true
  }
  const cn = new RegExp(FAILURE_CN_SOURCE, 'gu')
  for (const m of text.matchAll(cn)) {
    const index = m.index ?? 0
    if (failureMentionCounts(text, index, m[0].length, f)) return true
  }
  FAILURE_EN_RE.lastIndex = 0
  for (const m of text.matchAll(FAILURE_EN_RE)) {
    const index = m.index ?? 0
    if (failureMentionCounts(text, index, m[0].length, f)) return true
  }
  return false
}
/** True when any segment carries current-action failure evidence (fields do not lend
 * a failure mention to one another by joining). */
function segmentsHaveFailureEvidence(segments: readonly string[], f: GenerationFactScope): boolean {
  return segments.some((seg) => failureEvidencePresent(seg, f))
}
function approvalStateSet(f:GenerationFactScope):Set<ApprovalState>{
 const set=new Set<ApprovalState>(f.approvalStates??[])
 if(f.approvalPending)set.add('pending')
 if(f.approvalGranted===true)set.add('allowed-once')
 return set
}
function strongOutcome(states:ReadonlySet<ApprovalState>,wanted:ApprovalState):boolean{
 return states.has(wanted)&&!states.has('conflict')&&!(['allowed-once','rejected','cancelled','unavailable'] as const).some(o=>o!==wanted&&states.has(o))
}
/** Approval outcomes are decided facts, not proof of execution, a write or a physical click.
 * Rejection/approval claims are checked separately from negations and future conditions. */
function approvalClaim(q:string,f:GenerationFactScope):'unsupported-approval'|undefined{
 // Business documents and one-shot operation decisions are different. "允许自动执行"
 // still asserts a grant even if the previous document noun was masked.
 const permit=/允许(?:本次|这次|此次|立即|直接|自动|继续){0,3}(?:执行|运行|派发|调用)(?:(?:后续|接下来的|本次|此次|这个|这条|这段|这次|该项|上述|此项|这项|那条|那段|该|此)?(?:命令|工具调用|工具|脚本|操作|任务|请求))?(?=$|[吗么]|与否|之后|以后|后才)/u.exec(q)
 const denial=/(?:操作|命令|工具调用|执行请求)(?:已(?:经)?被?|被)(?:明确)?拒绝|用户(?:已(?:经)?)?拒绝(?:了)?(?:该|本次|此次)?(?:操作|命令|工具调用|执行请求)/u.exec(q)
 if(!permit&&!denial&&!approvalContext.test(q)&&!approvalRequestContext.test(q))return
 const states=approvalStateSet(f)
 const definite=(m:RegExpExecArray)=>!nonAssertion(q,m.index)&&!/(?:能否|可否|有无|想问|请问)[^，。；;]{0,16}$/u.test(q.slice(0,m.index))&&
   !/^(?:吗|么|与否|之后|以后|后才)/u.test(q.slice(m.index+m[0].length))
 // A verbatim, separately attested business-plan predicate is not an execution grant.
 // Exact scope forbids actor/tool additions and does not mask any other claim.
 const statedPlan=permit&&/^(?:活动|会议|接待|采购|实施)方案允许执行$/u.test(q)&&
   (f.publicPurpose??'').split(boundary).some(s=>s.trim()===q)
 if(permit&&!statedPlan&&definite(permit)&&!strongOutcome(states,'allowed-once'))return 'unsupported-approval'
 if(denial&&definite(denial)&&!strongOutcome(states,'rejected')){
   // An access-denied receipt can license an impersonal denial, never a human decision.
   if(denial[0].startsWith('用户')||f.operationCount!==1||!(f.knownErrorCodes??[]).some(code=>/^(?:EACCES|EPERM|PERMISSION_DENIED)$/u.test(code)))return 'unsupported-approval'
 }
 // No generic "pending/approved" word in a standalone operational question.
 if(!approvalContext.test(q)&&!approvalRequestContext.test(q))return
 // 1. A recorded decision never proves that a person personally clicked or manually acted.
 const physical=/(?:用户|审批人|审核人|当事人|操作者|有人|某人|人工|亲自|亲手|手动|user|human|reviewer|someone)[^，,。；;\n]{0,12}(?:亲自|亲手|手动)?(?:点击|点按|按下|点了|点选|敲|批准按钮|同意按钮)|(?:亲自|亲手|手动)(?:批准|同意|允许|授权|拒绝|点击|点了)/iu.exec(q)
 if(physical){
  const before=q.slice(0,physical.index)
  if(!nonAssertion(q,physical.index)&&!/需要|需|请|待|等待|由用户|由审批/.test(before.slice(-8)))return 'unsupported-approval'
 }
 // 2. “It was not rejected” contradicts a recorded rejection; with no decision evidence it is unproven.
 const negReject=/(?:审批|申请|请求|这次审批|该审批|批准|授权|这次请求)[^，,。；;\n]{0,12}(?:并)?(?:没有|没|未|并未|尚未|未曾|不曾|不是|并非|无)[^，,。；;\n]{0,4}(?:被)?(?:拒绝|驳回|否决|回绝|拒批)|(?:并未|并没有|没有|尚未|未曾|不曾)(?:被)?(?:拒绝|驳回|否决|回绝)/iu.exec(q)
 if(negReject){
  if(states.has('rejected')||states.has('conflict')||!['pending','allowed-once','cancelled','unavailable'].some(s=>states.has(s as ApprovalState)))return 'unsupported-approval'
  return
 }
 // 3. A definite rejection needs an actually recorded rejection; allowed/cancelled/unavailable/pending do not.
 const reject=/(?:审批|申请|请求|这次审批|该审批|这次请求|该请求|批准|授权)[^，,。；;\n]{0,12}(?:已(?:经)?|被|确实|最终|正式)?[^，,。；;\n]{0,4}(?:拒绝|驳回|否决|回绝|拒批)|(?:拒绝|驳回|否决|回绝|拒批)(?:了)?(?:这次|该|此)?(?:申请|审批|请求|批准|授权)|(?:was|is|has been)\s+(?:rejected|denied|declined)/iu
 if(reject.test(q)&&!nonAssertion(q,0)&&!negApproveAt(q)&&!strongOutcome(states,'rejected'))return 'unsupported-approval'
 // 4. Negated approval contradicts a recorded one-shot grant; under pending it is a true limitation.
 const negApprove=/(?:尚未|并未|没有|还没|未曾|不曾|未被|未获|没有被|未获得|未得到|没有获得|没有得到|未)[^，,。；;\n]{0,12}(?:批准|同意|允许|授权|许可|获准)|(?:并未|并没有|没有|尚未|未曾|不曾)(?:被)?(?:批准|同意|允许|授权|获准)/iu.exec(q)
 if(negApprove){
  if(states.has('allowed-once')||(states.has('conflict')&&!states.has('rejected')&&!states.has('cancelled')&&!states.has('unavailable')))return 'unsupported-approval'
  return
 }
 // 5. A definite approval needs a one-shot grant that is not contradicted by another terminal outcome.
 const positiveSubject=states.size===1&&states.has('pending')&&naturalApprovalWait(q)?maskWaitedPermissionNouns(q):q
 const approve=/(?:已(?:经)?|业已|确实|正式|成功|顺利|终于|被)?(?:一次性)?(?:获得|得到|取得|获)?(?:批准|同意|允许|授权|许可|获准)|(?:批准|同意|允许|授权|通过)(?:了)?(?:这次|该|此)?(?:申请|审批|请求)|(?:was|is|has been)\s+(?:approved|authorized|granted|allowed)/iu.exec(positiveSubject)
 if(approve&&!nonAssertion(q,approve.index)&&!/(?:核对|核实|查看|查阅|查询|检查|梳理|记录)(?:本次|这次|当前|操作|申请|请求|状态|的){0,4}$/u.test(q.slice(0,approve.index))){
  const after=q.slice(approve.index+approve[0].length)
  const conditional=/^(?:\s*)(?:了|过)?\s*(?:之?后|以后|后才|才能|方可|才可|再|前)/u.test(after)||futurePermission(q,approve.index,approve[0])
  if(!conditional&&!strongOutcome(states,'allowed-once'))return 'unsupported-approval'
 }
 // 6. Outcome-specific claims are licensed only by the matching recorded outcome.
 const cancelled=/(?:审批|请求|申请)[^，,。；;\n]{0,10}(?:已(?:经)?|被|遭)?(?:取消|撤回|撤销)|\bcancell?ed\b/iu
 if(cancelled.test(q)&&!nonAssertion(q,0)&&!strongOutcome(states,'cancelled'))return 'unsupported-approval'
 const unavailable=/(?:审批|请求|申请)[^，,。；;\n]{0,10}(?:不可用|无人(?:应答|回应|决定)|无法决定)|\bunavailable\b/iu
 if(unavailable.test(q)&&!nonAssertion(q,0)&&!strongOutcome(states,'unavailable'))return 'unsupported-approval'
 // 7. Waiting/pending claims are supported while an ask is unresolved; a resolved/conflicting fact contradicts them.
 const pending=/(?:正在|仍|仍正|还|尚|目前|当前)?(?:等待|等候|待|等)(?:用户|审批|审批人|批准|许可|授权|确认)|(?:审批|批准|授权)(?:尚|仍|还)?(?:未|没)(?:完成|决定|批准|通过|执行)|待确认|待批准|待审批|待用户|\bpending\b|\bawaiting\b|\bwaiting\s+for\b/iu.exec(q)
 if(pending&&!nonAssertion(q,pending.index)){
  const after=q.slice(pending.index+pending[0].length)
  const conditional=/^(?:\s*)(?:了|过)?\s*(?:之?后|以后|后才|才能|方可|才可|再|前)/u.test(after)||/^(?:确认后再|批准后再|确认后|批准后|再)/u.test(after)
  if(!conditional&&states.size>0&&!states.has('pending'))return 'unsupported-approval'
 }
}
function negApproveAt(q:string):boolean{return /(?:尚未|并未|没有|还没|未曾|不曾|未被|未获|未获得|未得到|没有获得|没有得到)[^，,。；;\n]{0,12}(?:被)?(?:拒绝|驳回|否决|回绝|拒批)|(?:并没有|尚未|并未)(?:被)?(?:拒绝|驳回|否决)/iu.test(q)}
/** Execution/cancellation claims are separate from permission and from command exit status.
 * A one-shot grant proves permission only; a background start proves launch only; a cancelled
 * CUA action is never a success. Missing/inapplicable evidence rejects the definite claim. */
function operationClaim(q:string,f:GenerationFactScope):'unsupported-state'|'unsupported-verification'|undefined{
 const cua=/(?:CUA|cua_run_code|电脑操作|桌面操作|屏幕操作)/iu.test(q)
 const negCancel=/(?:尚未|并未|没有|未被|未曾|还没)[^，,。；;\n]{0,6}(?:被)?(?:取消|中止|撤销)/iu.exec(q)
 if(negCancel){
  // "not cancelled" is truthful while running, but contradicts a recorded cancellation/stop.
  return f.cancelled===true||f.cuaCancelled===true?'unsupported-state':undefined
 }
 if(cua){
  if(/取消|中止|撤销|cancell?ed|aborted/iu.test(q))return f.cuaCancelled===true||f.cancelled===true?undefined:'unsupported-state'
  if(/成功|完成|通过|全绿|succeeded|completed|passed/iu.test(q))return f.cuaCompleted===true?undefined:'unsupported-state'
  if(/(?:已(?:经)?|确已|实际)(?:执行|运行)/iu.test(q))return f.cuaExecuted===true?undefined:'unsupported-state'
 }
 // A command/operation cancellation claim needs a real cancelled/stopped terminal (killed job,
 // AbortError/ABORTED before or during dispatch); running-background or a bare error is not enough.
 const cancelTarget=/(?:命令|指令|操作|工具|调用|脚本|后台|作业|执行|运行|测试|验证|构建|进程)[^，,。；;\n]{0,10}(?:已(?:经)?|被|遭到?|确实)?[^，,。；;\n]{0,4}(?:取消|中止|撤销)/iu.exec(q)
 if(cancelTarget&&!approvalContext.test(q)&&!nonAssertion(q,cancelTarget.index))return f.cancelled===true?undefined:'unsupported-state'
 // Definite execution / successful completion claims need matching execution/success evidence.
 const completion=/(?:已(?:经)?|确已|实际|成功|顺利|刚刚)(?:成功)?(?:执行|运行|完成)(?:了|过)?/iu.exec(q)
 const successMatch=/(?:成功(?:执行|运行|完成)|(?:执行|运行|完成)成功)/iu.exec(q)
 // “尚无实际执行记录/没有执行成功” is an absence/negation, not an execution claim.
 const negatedBefore=(index:number)=>/(?:尚无|暂无|没有|无|尚未|未曾|未|没|并未|不曾|不是|并非|不存在)[^，,。；;\n]{0,4}$/u.test(q.slice(Math.max(0,index-10),index))
 const completionActive=!!completion&&!nonAssertion(q,completion.index)&&!negatedBefore(completion.index)
 const successCompletion=!!successMatch&&!nonAssertion(q,successMatch.index)&&!negatedBefore(successMatch.index)
 if(completionActive||successCompletion){
  const mentionsOp=/(?:命令|指令|操作|工具|调用|脚本|CUA|执行|运行|测试|验证|校验|构建)/iu.test(q)
  const testLike=/(?:测试|验证|校验)/iu.test(q)
  if(mentionsOp){
   if(successCompletion){
    if(f.completedSuccessfully!==true||f.failed===true)return testLike&&!/(?:命令|工具|操作|CUA)/iu.test(q)?'unsupported-verification':'unsupported-state'
   }else{
    const evidence=testLike?f.executed===true:(/(?:命令|工具|操作|调用|脚本|CUA|指令|执行)/iu.test(q)?f.executed===true:true)
    if(!evidence)return testLike&&!/(?:命令|工具|操作|CUA)/iu.test(q)?'unsupported-verification':'unsupported-state'
   }
  }
 }
 return undefined
}

/** A recognisable claim is checked against its own subject, predicate, and object.
 * Modifiers such as '未经验证的' describe a noun; they do not negate the main verb.
 * Deterministic facts remain authoritative; unresolvable strong judgments fail closed. */
const boundary=/[，,。！？;；!?：:\n]|但是|然而|不过|但(?!(?:是)?凡)|\bbut\b/iu
const assertion=/(?:已(?:经)?|确(?:已|实)|实际|刚刚|成功|顺利|完成|终于|\b(?:has|had|was|were|successfully|actually)\b)/iu
const process=/写入|写进|写好|写到|改写|修改|改动|更改|更新|删除|新增|保存|覆盖|written|wrote|modified|changed|updated|deleted|saved|rewrote/giu
const permission=/同意|批准|授权|确认|获准|approved|authorized|consented/giu
function clauseFromModifier(text:string,index:number){
 const prefix=text.slice(0,index)
 // Split off completed attributive/complement subjects e.g. “尚未复测的改动 已写入 x”;
 // do not strip complements of negative evidence (“没有证据表明已经写入 x”).
 return prefix.split(/(?:尚未|未(?:经|曾|能)?|待|未经|没有|不曾|需要|pending|unverified)[^，。；,:;]{0,16}?(?:的|which\s+was)\s*/iu).at(-1)??prefix
}
const negativeNear=/(?:尚未|仍未|并未|未曾|未能|没有|没能|还没|未见|未获|无法|不能|不可|不(?:能|代表|意味着|表示|等于|确定)|待|等待|等候|等(?=用户|审批|批准|收到)|需要|仍需|尚需|还需|须经|需先|需(?=用户|审批|许可|确认)|尚待|若|如果|是否|计划|准备|避免|防止|希望|请|可能|预计|应当|将要|未|不|(?:\bnot|\bno(?: evidence)?|\bwithout|\bpending|\bwhether|\bif|\bmay|\bwill)\b)[\s\S]{0,19}$/iu
function nonAssertion(text:string,index:number){return negativeNear.test(clauseFromModifier(text,index))}
// A local future condition qualifies its consequent, not a second asserted fact.
// “等用户确认后再更新” does not mean “已获确认” or “更新已发生”.
const futureAction=/(?:确认|批准|授权|获准|核准|允许|同意)(?:完成|通过)?(?:之?后|以后|方可)(?:方可|才(?:能|可)?|再|方|将|应|可以|继续|\s){1,4}$/u
function futurePermission(q:string,index:number,word:string){return /^(?:(?:完成|通过)?(?:之后|以后|后)(?:再|才|方|将|可|应|继续|\s|$)|前(?:不|未|暂))/u.test(q.slice(index+word.length))&&!/(?:已经|已获|已得|已确认|已批准|确实|正式|终于|实际).{0,8}$/u.test(clauseFromModifier(q,index))}
function plannedWrite(q:string,index:number){return futureAction.test(clauseFromModifier(q,index))}
// Only an object-scoped partial-output statement. It cannot certify a task, test,
// failed filename or fabricated cardinality. Both classes need actual edit receipts.
function backedPartialAggregate(s:string,f:GenerationFactScope):boolean{
 const ok=new Set(f.confirmedFiles??[]),bad=new Set(f.failedFiles??[]),uncertain=new Set(f.unconfirmedFiles??[])
 if(!f.partialEdit||!ok.size||!bad.size||[...ok].some(v=>bad.has(v)||uncertain.has(v))||paths(s).length||alwaysQuant.test(s)||taskSubject.test(s)||validation.test(s))return false
 const noun='(?:本次|此次)?(?:文件)?(?:改动|修改|写入|更新|编辑)(?:操作|项|目标|结果)?'
 const partial=new RegExp('^(?:'+noun+'(?:仅|只)?(?:部分|一部分)(?:已)?(?:成功|完成|写入)|(?:部分|一部分)'+noun+'(?:已)?(?:成功|完成))$','u')
 if(partial.test(s))return true
 const n=(z:string)=>/^[0-9]+$/u.test(z)?Number(z):({一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10} as Record<string,number>)[z]
 const digit='([一二两三四五六七八九十]|[0-9]{1,2})'
  const m=new RegExp('^'+digit+'(?:项|处|个|份)(?:文件)?(?:改动|修改|写入|更新|编辑)(?:中)?(?:仅|只)(?:有)?'+digit+'(?:处|项|个|份)(?:已)?(?:成功|完成|写入|失败|未成功)$','u').exec(s)
  const other=new RegExp('^'+digit+'(?:份|个)文件(?:中)?(?:仅|只)(?:有)?'+digit+'(?:份|项|处|个)(?:文件)?(?:改动|修改|写入|更新|编辑)(?:已)?(?:成功|完成|失败|未成功)$','u').exec(s)
  const actual=m??other
  if(!actual)return false
  const failedForm=/失败|未成功/u.test(actual[0])
  return n(actual[1])===new Set([...ok,...bad,...uncertain]).size&&n(actual[2])===(failedForm?bad.size:ok.size)
}
function groundedPredicates(text:string,scope:GenerationFactScope):ProseIssue|undefined{
 const compound=compoundReceiptClaim(text,scope);if(compound)return compound
  // Keep a clause subject (e.g. "links.txt") with its write predicate; splitting on
  // "也" or bare "随后" dropped the path and let a failed target look like a generic write.
  for(const segment of text.split(boundary))for(const raw of segment.split(/(?:并且|而且|此外|另外|以及|同时|并|且|而)(?=(?:已|成功|确认|用户|目标|全部|所有)|[A-Za-z][\w.-]*\.[\w-]+)|\band\b(?=\s+(?:the|user|all|has|was|is|success))/iu)){
  const q=raw.trim();if(!q||backedPartialAggregate(q,scope))continue
   const approval=approvalClaim(q,scope);if(approval)return approval
   const operation=operationClaim(q,scope);if(operation)return operation
  const checked=receiptClaim(q,scope);if(checked==='unsupported-verification'||checked==='unsupported-recovery')return checked
  for(const m of q.matchAll(permission)){
   if(scope.approvalGranted===true || nonAssertion(q,m.index!) || futurePermission(q,m.index!,m[0]))continue
   const pre=clauseFromModifier(q,m.index!),end=q.slice(m.index!+m[0].length)
   const positive=assertion.test(pre.slice(-16))||/^(?:了|过|完成|成功|现已)/u.test(end)||/(?:用户|审批人|当事人|对方|user|reviewer)\s*$/iu.test(pre)||m[0]==='获准'
   const authority=scope.approvalPending||m[0]!=='确认'||/(?:用户|审批方|审批人|owner|user|reviewer)/iu.test(pre)
   if(positive&&authority)return 'unsupported-approval'
  }
  for(const m of q.matchAll(process)){
   const index=m.index!,pre=clauseFromModifier(q,index),after=q.slice(index+m[0].length)
   if(nonAssertion(q,index)||plannedWrite(q,index))continue
   // This usage is a noun, not another affirmative claim: “改动已写入 …”.
   const positive=assertion.test(pre.slice(-14))||/^(?:了|过|成功|完成|完毕|好了)/u.test(after)||/^(?:written|wrote|modified|updated|deleted|saved|changed)$/iu.test(m[0])||/(?:写好|改好)/u.test(m[0])
   if(!positive)continue
   const scopeText=(pre+' '+m[0]+after).trim(),pp=paths(scopeText)
   // Accurate aggregate counts ("已修改 14 个文件，有 1 个目标修改失败") and neutral
   // no-path write verbs ("更新了发布索引和差异文档") are allowed when the local facts
   // confirm a change; inflated/invented counts and all-success claims still fail.
   if(!scope.changed||alwaysQuant.test(scopeText)||editCountIssue(scopeText,scope))return 'unsupported-write'
   if(pp.some(p=>!matchesPath(scope.confirmedFiles??[],p)||matchesPath(scope.failedFiles??[],p)||matchesPath(scope.unconfirmedFiles??[],p)))return 'unsupported-write'
  }
 }
}
export type StrongRole='detour'|'ruled_out'|'tangent'
export interface RoleProof {terms:string[];direct:boolean}
export type ActionRoleProof=Partial<Record<StrongRole,RoleProof>>
const strongRoles=new Set(['detour','ruled_out','tangent'])
const roleWords:Record<StrongRole,RegExp>={
 detour:/走错|走偏|绕路|折返|返回原路|回到原方案|改走|转用|改用|转向|放弃.{0,12}(?:先|改|另|转)|detour|backtrack|switched (?:back|to)/iu,
 ruled_out:/排除|证伪|不成立|不适用|不匹配|不符合|不支持.{1,12}(?:假设|路径|方案)|ruled out|falsified|incompatible/iu,
 tangent:/旁支|偏题|题外|无关|不属于本次目标|离题|另行处理|out of scope|unrelated|tangent/iu,
}
function keywords(s:string):string[]{
 const bits=s.toLowerCase().match(/[a-z0-9][\w./+-]{1,63}|[\p{Script=Han}]{2,}/gu)??[]
 const out:string[]=[]
 for(const b of bits){if(/[a-z0-9]/.test(b)){if(!/^(?:the|and|with|this|that|none|read|edit|success|failed|target|tool|return|user|state|true|false)$/.test(b))out.push(b);continue}
  for(let i=0;i+2<=b.length;i++){const k=b.slice(i,i+2);if(!/^(?:现在|说明|因此|所以|根据|检查|结果|可以|已经|用户|等待|确认|需要|完成|返回|未能|判定|问题|目前|发现|工具|此次|该项|路径|理由|没有|证据|行动|记录|绕路|排除|偏题|方案|尝试|改用|无关)$/.test(k))out.push(k)}
 }
 return [...new Set(out)].slice(0,28)
}
/** Local, per-target projection. A failed call alone is never a ruled-out approach.
 * A published and attributable decision is a stated judgment, not proof all work succeeded. */
export function projectRoleProof(u:IntentUnit,publicNote=''):ActionRoleProof{
 const proof:ActionRoleProof={},calls=u.tools??[],completed=calls.filter(t=>t.endedAt!==undefined),reverted=directlyRevertedTargets(u)
 const refs=completed.flatMap(t=>[t.targetPath?.split(/[\\/]/).at(-1)??'',...(t.confirmedEditedPaths??[]).map(p=>p.split(/[\\/]/).at(-1)??'')]).filter(Boolean)
 const cues=redactSecrets(publicNote).replace(/\s+/gu,' ').slice(0,168)
 for(const role of ['detour','ruled_out','tangent'] as const){
  const explicit=cues.split(boundary).some(clause=>{const m=roleWords[role].exec(clause);return !!m&&!nonAssertion(clause,m.index)})
  const factRevert=role==='detour'&&reverted.length>0
  if(!explicit&&!factRevert)continue
  // Positive choices need the addressable object or an explicit comparison and explanation.
  const targets=refs.map(v=>v.toLowerCase()),linked=targets.some(t=>cues.toLowerCase().includes(t))
  const compared=/(?:因为|由于|依据|对比|比较|复核|实测|对照|而非|不同于|因为|because|compared|instead|rather)/iu.test(cues)
  const meaningful=keywords(cues.replace(roleWords[role],'')).filter(v=>!roleWords[role].test(v))
  const observedBasis=/(?:对照|比较|核对|验证|回执|实测|因为|由于|依据|比较|核实|不同于|对比|compared|verified|because)/iu.test(cues)
  if(factRevert||explicit&&observedBasis&&(linked||compared&&meaningful.length>=2)){
   const terms=[...new Set([...(explicit?targets:reverted),...(explicit?meaningful:[])])].slice(0,32)
   if(terms.length)proof[role]={terms,direct:factRevert}
  }
 }
 return proof
}
export function supportsRole(role:string,reason:string|undefined,scope:GenerationFactScope):boolean{
 if((role==='support'||role==='spine')&&scope.approvalPending&&scope.operationCount===0&&!Object.keys(scope.roleProof??{}).length)return false
 if(!strongRoles.has(role))return true
 const p=scope.roleProof?.[role as StrongRole];if(!p||!reason)return false
 const text=reason.toLowerCase(),hit=p.terms.filter(t=>text.includes(t))
 return hit.some(t=>/[a-z0-9]/iu.test(t)&&t.length>=3)||hit.length>=2
}
// An exclusion inside a source-backed counting condition does not discard
// a strategy. Require the whole condition in this unit and an attributed
// conditional result. Strong role labels still go through supportsRole.
function roleContext(raw:string,scope:GenerationFactScope){
 const source=scope.publicPurpose
 if(!source||!/(?:初判|初步|初读|预计|估算|待复算|复算(?:结果)?未确认)/u.test(raw))return raw
 // Match the complete filter operation to a conditional in THIS update.
 // Subject prefixes may differ. Neither a similar word, nor a goal, nor a
 // second occurrence on a separate branch can license a route judgement.
 const terms=source.split(/[，。；！？]/u).map(c=>c.trim()).filter(c=>
  /^(?:若按|条件是|前提是|如果按)/u.test(c)&&
  !/(?:方案|策略|路径|假设|方法|路线|证伪|绕路|排除.*排除|取消|拒绝|放弃|质疑|怀疑|未排除|不排除|无法|不能|暂不)/u.test(c))
 if(!terms.length)return raw
 // Enumeration punctuation can stand for a conjunction. Compare the
 // entire operator and its object, and leave actual route claims intact.
 return raw.replace(/(?:统计|筛选|汇总|计数|去重|分组|计算|排序|求和|过滤)(?:后|并|再|时|、)?排除[\p{L}0-9]{2,12}(?=[，。；！？]|$)/gu,
  (op,at:number)=>{
   const prefix=(raw.slice(0,at).split(/[，。；！？：]/u).at(-1)??'').replace(/^(?:初判|初步估算|预计)/u,'')
   if(prefix&&!/^(?:前提是|条件是|若按|先按|按)[\p{L}0-9]{0,14}$/u.test(prefix))return op
   const subject=prefix.replace(/^(?:前提是|条件是|若按|先按|按)/u,'')
   // Optional temporal particles may follow the object. Match the
   // original first, then try the operator without the particle.
   const whole=subject+op.replace('、','并')
   return terms.some(c=>c.endsWith(whole)||c.endsWith(whole.replace(/[时后]$/u,'')))?op.replace('排除','过滤'):op
  })
}
function assertedRole(raw:string):StrongRole|undefined{
 for(const part of raw.split(boundary)){
  for(const r of ['detour','ruled_out','tangent'] as const){
   const m=roleWords[r].exec(part);if(!m||nonAssertion(part,m.index))continue
   // A navigation verb (e.g. 改用) is not automatically a negative judgment.
   if(r==='detour'&&!/绕路|绕行|走错|走偏|detour|backtrack/iu.test(m[0]))continue
   if(r==='ruled_out'&&!/排除|证伪|ruled out|falsified/iu.test(m[0]))continue
   if(/(?:编号|计数|卡片|筛选|按钮|入口|标题|分支标签)/u.test(part))continue
   return r
  }
 }
}
export function incompleteProse(text:string):boolean{
  const s=text.trim(),tail=s.replace(/[。.!！?？]+$/u,'').trim()
  if(/[,，、；;：:（(「“]$/u.test(s))return true
 if(/(?:因此|从而|因为|由于|以便|以及|并且|但是|然而|尚未|仍未|不能|尚需|仍需|未能|而且|操作未|并未|当前的|对应的|表明其|说明其|其中|之后将|以确保|(?:后续|继续|仍需|准备|然后)(?:核|验|测|检|修|调|判|确))$/u.test(tail))return true
  return /(?:\b(?:because|although|therefore|and|with|requires|whether|until)|(?:且|而|并|and)\s*(?:recovery|status|outcome|phase|bounds))\s*$/iu.test(tail)
}
/** FIX14: detect a whole body written as compressed telegraph rather than a
 * natural sentence. Deliberately structural, not a list of observed cases:
 *  - a bare short Han fragment without sentence punctuation, or
 *  - a chain whose every comma-separated clause is a short telegraph fragment
 *    (no number/Latin name, no explicit connective or everyday predicate) and
 *    at least one clause starts with a compressed adverb/verb or a clipped word.
 * A normal sentence with an elliptical tail, or a short complete sentence that
 * names what was read/changed/compared, is not flagged. */
export function telegraphicProse(text:string):boolean{
  if(typeof text!=='string')return false
  const s=text.trim();if(!s)return false
  const body=s.replace(/[。！？!?…]+$/u,'').trim()
  if(!body)return false
  if(!/[。！？!?]/u.test(s)&&!/[A-Za-z0-9]/u.test(body)&&Array.from(body).length<=12)return true
  const clauses=body.split(/[，,；;、]/u).map(v=>v.trim()).filter(Boolean)
  if(clauses.length<2)return false
  const natural=/(?:推荐|建议|选择|排除|落选|淘汰|因为|由于|因此|所以|但是|不过|然而|而且|并且|无法|没有|不能|尚未|已经|目前|现在|需要|必须|可以|能够|采用|改为|变成|属于|位于|达到|超过|低于|高于|相差|节省|增加|减少|剩余|确认|核实|核对|读取|查看|分析|计算|比较|验证|测试|运行|执行|修改|更新|完成|失败|通过|超时|取消|等待|缺乏|缺少|说明|显示|表明|认为|决定|转为|保留)/u
  const compressed=/^(?:均|都|皆|全部|悉数|暂|无|缺|仅|只|共|仍|尚有|只剩|已|未|待|已无|均无|均未|暂无)|(?:均|都|皆)(?:出局|淘汰|排除|落选|失败|未过|不行|不可行)|暂荐|暂推/u
  const telegraphClause=(c:string)=>{
    const han=Array.from(c.replace(/[\s\p{P}\p{S}]/gu,''))
    return han.length>0&&han.length<=12&&!/\d/u.test(c)&&!/[A-Za-z]/u.test(c)&&!natural.test(c)
  }
  return clauses.every(telegraphClause)&&clauses.some(c=>compressed.test(c))
}

function witnessedComparison(source:string,draft:string,revised:string,omitted:string){
  if(!/^[1-9]\d{0,7}$/u.test(omitted)||source.length>864)return false
  const compact=(t:string)=>t.replace(/\s+/gu,'')
  const s=compact(source),d=compact(draft),r=compact(revised)
  // Never mix currencies, evaluation stages, ranges or quoted alternatives.
  const m=/(?:^|[，。；：、])([A-Za-z]{2,20})(总费用|总价|成本|总时长|总额|报价|价格)([1-9]\d{0,7})(分钟|小时|元|秒|天)[、，]比([A-Za-z]{2,20})(低|少|高|多)([1-9]\d{0,7})\4(?=[，。；！]|$)/u.exec(r)
  if(!m)return false
  const [,a,metric,value,unit,b,op,delta]=m
  const lower=op==='低'||op==='少'
  if(a===b||Number(value)+(lower?1:-1)*Number(delta)!==Number(omitted))return false
  const left=a+metric+value+unit,right=b+'的'+omitted+unit
  const occurrences=s.split(omitted+unit)
  if(occurrences.length!==2||s.split(left).length!==2||r.split(a+metric).length!==2)return false
  const row=s.split(/[。；！？]/u).find(line=>line.includes(left)&&line.includes(right))
  if(!row||/并非|未必|不是|错误|有误|误报|假如|如果|若|尚未确定|[“”]/u.test(row))return false
  const cmp=lower?'低于':'高于'
  if(/(?:并非|不是|不比|未比|不低于|不高于|没有|非但)/u.test(m[0]))return false
  return ['，','、'].some(p=>row.includes(left+p+cmp+right))&&
    ['，','、'].some(p=>d.includes(left+p+'比'+right+op+delta+unit))
}

/** FIX14 self-review guard: a revisedText must not drop facts that are grounded
 * in THIS action's local evidence and were already stated in the draft. The
 * draft is never copied into the patch; only facts-backed numbers, objects,
 * pending/uncertain states and file names count. Returns a stable reason code. */
export function revisionDroppedCriticalFacts(draft:string,revised:string,f:GenerationFactScope):string|undefined{
  const d=typeof draft==='string'?draft.trim():'',r=typeof revised==='string'?revised.trim():''
  if(!d||!r)return
  const nums=(s:string)=>[...new Set(s.match(/\d+(?:\.\d+)?/gu)??[])]
  const has=(text:string,re:RegExp)=>re.test(text)
  const pending=/等待|待批|待确认|待核实|未返回|尚未返回|还未返回|进行中|仍在|继续|仍未|pending|running/u
  if(f.pending===true&&has(d,pending)&&!has(r,pending))return 'revision-dropped-pending'
  const approval=/待批|待审批|等待批准|未获|尚未批准|未执行|等待确认|审批|批准/u
  if(f.approvalPending===true&&has(d,approval)&&!has(r,approval))return 'revision-dropped-approval'
  const unresolved=/尚未恢复|仍未恢复|未恢复|尚未解决|未解决|仍未解决|待排查|仍待|待核实|待确认/u
  if(f.anyUnresolved===true&&has(d,unresolved)&&!has(r,unresolved))return 'revision-dropped-unresolved'
  const uncertainFiles=[...(f.unconfirmedFiles??[]),...(f.failedFiles??[])].map(p=>p.split(/[\\/]/).pop()??p).filter(n=>n.length>=3)
  if(uncertainFiles.length){
    const mentions=(text:string)=>uncertainFiles.some(n=>text.includes(n))||/(?:未确认|尚未确认|待确认|未核实|待核实|待回执|未回执|未返回|尚未返回|失败|未通过|超时)/u.test(text)
    if(mentions(d)&&!mentions(r))return 'revision-dropped-uncertainty'
  }
  const pubSource=f.publicPurpose??''
  const grounded=new Set(nums(pubSource))
  for(const c of f.checks??[]){if(typeof c.failed==='number')grounded.add(String(c.failed));if(typeof c.passed==='number')grounded.add(String(c.passed))}
  const rn=new Set(nums(r))
  // Replacing a quoted restriction by its opposite is never brevity.
  if(/(?:不得|不可|不能|不应|不能把|不作|不记作).{0,9}(?:零用量|计为零|记零|记为0|填零|记作0|按0)/u.test(pubSource)&&
     /(?:按0计|按零计|用量为零|记作0|记为0|填零)/u.test(r)&&
     !/(?:不能|不计|不应|不可|不得|未|不作|不记|非真实)/u.test(r))return 'revision-dropped-uncertainty'
  // Self-review may omit secondary numbers that do not decide the conclusion
  // (e.g. a superseded baseline price). Only numbers bound to decision-making
  // quantities (money totals/budget, capacity/attendance, explicit gap) plus
  // checked test counts are protected. Check the context in the draft.
  const core=/(?:总费用|总价|总额|总金额|合计|预算|容量|有效容量|座位|人数|总人数|相差|差额|差值|差价|领先|落后|多出|低了|高了|低|高|超预算|节省|便宜|贵)/u
  // Use whole numbers, never a substring of a timestamp/other quantity.
  // Proximity alone used to bind a price to a previous sentence's time.
  // Exact, witnessed addends can be elided only with the total + unit retained.
  const normalized=(v:string)=>v.replace(/[\s*]/gu,'').replace(/＋/gu,'+').replace(/＝/gu,'=')
  const evidence=normalized(pubSource),summary=normalized(r)
  // If the draft invents the omitted operand, do not use it as evidence
  // for a stated difference. Check the original labelled source independently.
  const pairBefore=/(?:^|[，。；：、])([A-Za-z]{2,20})(总费用|总价|成本|总时长|总额|报价|价格)([1-9]\d{0,7})(分钟|小时|元|秒|天)[、，]比([A-Za-z]{2,20})的([1-9]\d{0,7})\4(低|少|高|多)([1-9]\d{0,7})\4/u.exec(normalized(d))
  if(pairBefore&&!rn.has(pairBefore[6])&&!grounded.has(pairBefore[6])&&
     summary.includes('比'+pairBefore[5]+pairBefore[7]+pairBefore[8]+pairBefore[4]))return 'revision-dropped-number'
  const anchorsFrom=(v:string)=>{
    const candidates:string[]=[]
    for(const clause of normalized(v).split(/[。；！？\n]/u)){
      const reduced=clause.replace(/(?<![\d.+−-])(\d{1,7}(?:\+\d{1,7}){1,5})=(\d{1,8})(元|人|分钟|秒|件|个|项|座|小时|天)(?![万亿%％/])/gu,(all:string,parts:string,total:string,unit:string)=>{
        if(!evidence.includes(all)||!new RegExp('(?:^|[^0-9.])'+total+unit+'(?![万亿%％/])','u').test(summary)||f.failed||f.cancelled||f.partialEdit||f.approvalPending||
           parts.split('+').reduce((sum,n)=>sum+Number(n),0)!==Number(total))return all
        return total+unit
      })
      for(const m of reduced.matchAll(/\d+(?:\.\d+)?/gu)){
        const n=m[0],at=m.index!
        const window=reduced.slice(Math.max(0,at-14),at+n.length+14)
        if(!grounded.has(n)||!core.test(window))continue
        // A superseded speed ranking is not the current total. Require both
        // the old ranked subject and its replacement duration in the revision.
        if(/^(?:起初|最初|原先)/u.test(reduced)&&!f.failed&&!f.pending&&!f.cancelled){
          const ranked=/([A-Za-z]{2,18})以(\d+)(分钟|小时|秒|天)(最短|最快|最长|最慢)/u.exec(reduced)
          if(ranked&&ranked[2]===n&&evidence.includes(ranked[1]+'的'+n+ranked[3]+ranked[4])&&
             summary.includes(ranked[1]+ranked[4])&&/(?:起初|最初|原先)/u.test(summary)){
            const later=Array.from(normalized(v).matchAll(/([A-Za-z]{2,18})总时长(?:为)?(\d+)(分钟|小时|秒|天)/gu))
            if(later.some(([,name,value,unit])=>name===ranked[1]&&value!==n&&unit===ranked[3]&&
              evidence.includes(name+'的总时长为'+value+unit)&&
              (summary.includes(name+'耗时'+value+unit)||summary.includes(name+'总时长'+value+unit))))continue
          }
        }
        candidates.push(n)
      }
    }
    return candidates
  }
  const anchored=anchorsFrom(d)
  const draftNumbers=new Set(nums(d))
  for(const c of f.checks??[])for(const value of [c.failed,c.passed]){
    if(typeof value==='number'&&draftNumbers.has(String(value)))anchored.push(String(value))
  }
  const coreDraft=[...new Set(anchored)]
  const missing=coreDraft.filter(n=>!rn.has(n))
  if(missing.length){
    // An operand can be represented by the other operand plus an exact
    // difference. Require the original subject, metric, units, direction
    // and one unambiguous comparison witnessed by the public source.
    if(missing.length!==1||f.failed||f.approvalPending||f.cancelled||f.partialEdit||!witnessedComparison(pubSource,d,r,missing[0]!))return 'revision-dropped-number'
  }
  // If the draft computed a gap from two core grounded numbers, losing the
  // gap loses the comparison result even when both operands remain.
  for(let i=0;i<coreDraft.length;i++)for(let j=i+1;j<coreDraft.length;j++){
    const delta=Math.abs(Number(coreDraft[i])-Number(coreDraft[j]))
    if(Number.isFinite(delta)&&delta>0){const token=String(delta);if(nums(d).includes(token)&&core.test(d)&&!rn.has(token))return 'revision-dropped-gap'}
  }
  const files=[...(f.confirmedFiles??[]),...(f.failedFiles??[]),...(f.unconfirmedFiles??[])].map(p=>p.split(/[\\/]/).pop()??p).filter(n=>n.length>=3)
  // A single confirmed script can be referred to by kind when the visible
  // conclusion compares actual alternatives. Never erase a failed, ambiguous
  // or pending target. Keep doing the separate number and entity checks below.
  const shorthand=files.length===1&&f.confirmedFiles?.length===1&&f.changed&&!uncertainFiles.length&&
    !f.failed&&!f.pending&&!f.partialEdit&&!f.cancelled&&!f.approvalPending&&
    /\.(?:py|mjs|cjs|js|sh|ps1)$/iu.test(files[0]!)&&/(?:只|仅|已)确认(?:修改了?|改过|更新了?)脚本/u.test(r)&&
    !/[\w.-]+\.[a-z]{1,8}\b/iu.test(r)&&!/(?:未改|没改|撤销|回滚|未修改)/u.test(r)&&
    new Set(nums(r).filter(x=>grounded.has(x))).size>=2
  for(const n of new Set(files))if(d.includes(n)&&!r.includes(n)&&!shorthand)return 'revision-dropped-object'
  // Only named entities bound to a decision-making number must survive the
  // self-edit; secondary names in a superseded baseline may be dropped.
  const anchors=coreDraft
  const nearAnchor=(word:string)=>{
    let from=0
    while(true){
      const at=d.indexOf(word,from);if(at<0)return false;from=at+word.length
      for(const a of anchors){let p=0;while(true){const q=d.indexOf(a,p);if(q<0)break;p=q+a.length;if(q<=at+word.length+14&&at<=q+a.length+14)return true}}
    }
  }
  const source=(f.publicPurpose??'')+' '+(f.publicTaskContext??'')
  const proper=[...new Set((source.match(/\b[A-Z][A-Za-z0-9_-]{1,}\b/gu)??[]).filter(t=>!files.includes(t)))]
  for(const t of proper)if(d.includes(t)&&!r.includes(t)&&nearAnchor(t))return 'revision-dropped-object'
  const zh=[...new Set(source.match(/[\p{Script=Han}]{1,3}(?:厅|馆|店|场地|方案|选项|门店|供应商|渠道|课程|套餐|线路|码头|房间|教室)/gu)??[])]
  for(const t of zh){
    if(!d.includes(t)||r.includes(t)||!nearAnchor(t))continue
    // A verb or a classifier is not part of the entity: 推荐南厅/暂定南厅.
    const name=t.replace(/^(?:推荐|改选|选择|暂定|暂选|选定|放弃|排除|与|和|及|或)(?=.{2,}$)/u,'')
    if(name!==t&&r.includes(name))continue
    const count=/^([一二三四五六七八九十]+)(?:个|处|家|间|条)(场地|方案|选项|门店|教室|线路)$/u.exec(t)
    if(count&&new RegExp(count[1]+'(?:个|处|家|间|条)'+count[2],'u').test(r))continue
    if(t.startsWith('何')&&d.includes('没有任'+t)&&r.includes('无'+t.slice(1)))continue
    return 'revision-dropped-object'
  }
  return undefined
}
function completeDisplay(s:string,limit:number):string|undefined{
 const chars=Array.from(s);if(chars.length<=limit)return s
 // Do not keep an optimistic prefix if the discarded tail contains a failure, condition or negation.
 const qualified=/(?:未(?:获|能|见|改|确认|完|通|验|返|恢复|签)|尚未|并未|仍未|没有|失败|取消|拒绝|超时|仅当|如果|待确认|待批准|若|不能|不代表|无法)/u
 // The answer may be just a few characters over the target. Keep a
 // terminal qualification *with* the sentence it limits, not on its own.
 // Only apply to narrative bodies, never to short labels / role fields.
 if(limit>=44&&chars.length<=Math.min(100,Math.ceil(limit*1.55)+6)&&
    /(?:未知|未核实|尚待|未确定|待复核|未验证|未证实|尚无结论|未记录|没有记录|未确认|unverified|unknown|not yet confirmed)[。.!！]?$/iu.test(s)&&!incompleteProse(s))return s
 const prefix=chars.slice(0,limit).join('')
 for(const re of [/[。！？!?;；]/gu,/[，,]/gu]){
  const boundaries=[...prefix.matchAll(re)].reverse()
  for(const m of boundaries){const content=prefix.slice(0,m.index!);if(content.length>=3&&!incompleteProse(content)&&!qualified.test(s.slice(m.index!+1)))return /[，,;；]/u.test(m[0])?content+'。':content+m[0]}
 }
 // If a long explanation ends with a qualification, keep a whole bounded caution instead
 // of an optimistic lead. A sentence ending in an unfinished connective is never used.
 const sentences=s.match(/[^。！？!?；;]+[。！？!?；;]?/gu)??[]
 for(const sentence of sentences){
  const v=sentence.trim().replace(/[；;]$/u,'。')
  if(qualified.test(v)&&Array.from(v).length<=limit && !incompleteProse(v))return v
 }
 // The single complete sentence is more useful than a fabricated mid-word display tail.
 if(chars.length<=Math.min(160,Math.ceil(limit*1.55)+6)&&!incompleteProse(s))return s
}

/** A definite denial of a write is not a caution when the *same scoped action*
 * has a confirmed file receipt. Deliberately match only self-contained claims:
 * proposals, quotation, unverified effects and untouched siblings stay possible.
 * Never infer writes from attempted/failed edits or from merely similar names. */
function contradictsConfirmedWrite(raw:string,f:GenerationFactScope):boolean{
 const confirmed=f.confirmedFiles??[]
 if(!confirmed.length)return false
 const all=[...new Set([...confirmed,...(f.failedFiles??[]),...(f.unconfirmedFiles??[])].map(normPath))]
 const named=(file:string)=>{const n=normPath(file),matches=all.filter(x=>x===n||!n.includes('/')&&x.split('/').at(-1)===n);return matches.length===1&&confirmed.some(x=>normPath(x)===matches[0])}
 // Exclude quoted text; a reported or conditional denial is not itself a receipt.
 const plain=raw.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|'[^']*'/gu,'〔引用〕')
 for(const sentence of plain.split(/[。！？!?；;\n]/u)){
  if(/(?:若|如果|假如|假设|是否|除非|据称|此前(?:表示|认为)|(?:公开|先前|此前)(?:说明|报告|消息)|(?:对方|用户|子任务|助手)(?:称|说|表示|报告)|according to|reported that|\b(?:if|unless|whether|suppose)\b)/iu.test(sentence))continue
  for(const s of sentence.split(/[，,]/u)){
   const q=s.trim().replace(/[.。]$/u,'').trim().replace(/^(?:本轮|本次|此次|当前|目前|到目前为止|截至目前)\s*/u,'').trim()
   if(/^(?:(?:还|仍|尚|并)?(?:未|没有)|还没|没)(?:进行(?:过)?|作出|做出)?(?:任何)?(?:修改|改动|更改|写入)(?:过)?(?:任何文件|任何一个文件|文件)?$/u.test(q)||
      /^(?:没有(?:作出|做出)?任何(?:修改|改动|更改)|(?:no (?:files? (?:was|were|have been|has been) (?:modified|changed|written)|changes? (?:was|were|have been|has been) made)))$/iu.test(q))return true
   const names=paths(q);if(names.length!==1||!named(names[0]))continue
   const v=q.replace(names[0],'#')
   if(/^(?:#\s*(?:尚未|还未|未|并未|没有|还没|仍未)(?:被)?(?:修改|改动|更改|写入)(?:过)?|(?:尚未|还未|未|并未|没有|还没|仍未)(?:修改|改动|更改|写入)(?:过)?\s*#)$/u.test(v)||
      /^#\s+(?:was|is|has|had)\s+not\s+(?:yet\s+)?(?:been\s+)?(?:modified|changed|written)$/iu.test(v))return true
  }
 }
 return false
}

// A nonzero exit proves failure, not an explanation. Recognize propositions first,
// then ask for a witness for each affirmative proposition. Negation, a reported
// statement, a command and a named missing object have different proof obligations.
const causalLink=/(?:导致|造成|引发|引起|诱发|触发(?:了)?(?:故障|失败|异常|错误)|归因|归咎|源自|源于|缘于|起因于|所致|之所以|因为|由于|系.{1,46}所致|(?:因|因着)[^,;。]{1,48}而(?:失败|中断|终止|报错|出错|无法|不能)|(?:让|使(?:得)?|把|致使)[^,;。]{1,38}(?:失败|中断|终止|报错|出错|瘫痪|搞砸|崩溃|超时)|(?:修复|修正|清除|替换)[^,;。]{1,40}后.{0,15}(?:解决|消除|不再|恢复)|\b(?:caus(?:e[ds]?|ing|al)|because|owing to|due to|stems? from|stemmed from|arises? from|arose from|trac(?:ed|eable) (?:back )?to|result(?:ed|s|ing)? (?:from|in)|led to|leads? to|brings? about|brought about|trigger(?:ed|s)|responsible for|attribut(?:ed|able) to|accounts? for|explains? the (?:failure|error|outcome)|to blame for)\b)/iu
const diagnosticNoun=/(?:原因|起因|根因|主因|诱因|根由|缘由|缘故|根源|根子|源头|症结|病根|元凶|祸首|推手|罪魁|导火索|\b(?:cause|reason|source|culprit|origin|explanation)\b)/iu
const diagnosis=/(?:问题|毛病|故障|错误|失败)(?:就|正|主要|实际)?(?:出在|在于|来自|归于|取决于)|(?:使|让)[^,;。]{0,20}(?:没能|无法|未能)(?:运行|完成)|(?:症结|根源|问题)(?:就|确实)?(?:在|出在)|(?:配置|缓存|故障|问题|失败|错误|中断).{0,24}(?:背锅|要怪|该怪)|(?:怪在|都怪|要怪|该怪).{1,38}|\b(?:behind (?:the|this|that) (?:failure|error|crash)|(?:is|was|were) to blame|at fault|made the (?:test|command|check|build) fail|broke the (?:test|build|check))\b/iu
const copula=/(?:是|为|来自|在于|出在|在[^,;。]{1,28}(?:上|里|中)|确认|证实|定位|查明|找到|锁定|指向|[:=]|\b(?:is|are|was|were|lies?|identified|found|confirmed|pinpointed|proved|proven)\b)/iu
// These are proposition shapes, not a glossary of technical root causes. A
// relationship between a discrepancy and a novel explanation, a supplier's
// unobserved action, or damage to a whole archive needs its own public authority.
const consequence=/(?:差额|差价|价差|差异|差距|差别|偏差|出入|误差|偏高|偏低|高出|低于|变化|涨价|降价|上涨|下降|延迟|延误|延期|逾期|短缺|不足|取消|误会|冲突|遗漏|问题|异常|故障|失败|错误|中断|不一致|没能|无法|未通过|没跑通|挂掉|崩溃|\b(?:difference|discrepancy|increase|decrease|delay|shortfall|mismatch|failure|error|issue|loss|crash|rejection)\b)/iu
const inferredRelation=/(?:根本|其实|恰恰|恰好|关键|主要|本质)?(?:在于|出在|取决于|系由|可追溯到|是由|得益于|受制于|拜.{1,52}所赐|脱不了干系)|(?:与|跟|和)[^,;。]{1,60}(?:有(?:直接|必然|密切)?(?:关系|联系|关联)|有关|密切相关)|(?:来自|归于)|(?:因此|因而|故而|故此|所以|于是|从而|这才)|\b(?:comes? down to|comes? from|lies? in|was down to|boils? down to|is why|was why|explains? (?:why|what went wrong)|brought down|knocked .{1,36} (?:over|down)|linked to|at the (?:heart|root) of|can be traced to|therefore|as a result|which is why)\b/iu
const verdict=/(?:足以|已经|这(?:次|一)?(?:结果|种情况|些结果|些证据|一事实)?|该(?:结果|现象)|(?:回执|结果|失败|错误|记录|退出码))\s*(?:可以|明确|直接|已经)?(?:坐实|证实|佐证|证明|说明|表明|意味着|揭示|显示).{1,80}(?:有误|出了问题|损坏|损毁|破坏|作废|泄露|篡改|捏造|造假|变质|丢失|不存在|出错|失效|假|错|属实|失真|为真)|(?:已(?:经)?|现已)?(?:确定|锁定|找到|查明|明确|确认|证实)了?(?:真正(?:的)?|问题(?:的)?|失败(?:的)?|故障(?:的)?|其)?(?:根源|根因|症结|元凶)|(?:在|是).{1,40}(?:作祟|惹的祸|惹祸)|(?:答案|结论|唯一(?:的)?解释)(?:就|正|当然|已经)?(?:在|是|为)|(?:本身|配置|设置|方案|规则|数据|记录|内容|参数)(?:有误|出了问题)(?:了)?$/iu
const damaged=/(?:整个|全部|整(?:个|批|份|库|套)|全(?:库|部)|所有).{0,62}(?:损坏|损毁|被破坏|崩溃|失效|失真|造假|被篡改|已坏|丢失|无法使用|不可用|不可读|不可恢复)|(?:库|档案|资料|数据|目录|备份|文件|规则|计划|账号|系统|清单|合同|方案|记录)(?:[A-Za-z.\d_/-]+\s*)?(?:已经|已|遭到|被|完全|彻底)?(?:损坏|损毁|毁坏|被破坏|遭(?:到)?篡改|坏掉了|已坏|失效了)|\b(?:(?:the |an? )?(?:whole |entire |full |all )?(?:archive|repository|library|database|collection|store|corpus|backup|index|dataset|records?) (?:has been |was |is |was completely |must be |appears )?(?:corrupt(?:ed)?|destroyed|wiped|irrecoverable|unusable|lost))\b/iu
const thirdActor=/(?:对方|对手|别人|他人|用户|客户|顾客|客人|供应(?:商|方)|供(?:货|应)方|承运(?:人|商|方)|经销商|商家|商户|厂商|卖家|买家|报价方|采购(?:方|员)|[甲乙丙对双各我]方|[上下]游|合作方|财务|客服|同事|管理(?:员|方)|审(?:核|批|阅)人|收件人|发件人|馆员|作者|负责人|承办人|对接人|(?:服务|平台|货运|物流|航空|运输|快递|外包)(?:方|商|公司)|\b(?:the )?(?:supplier|vendor|seller|buyer|carrier|courier|colleague|reviewer|client|customer|requester|owner|clerk|administrator|manager|librarian|accountant|they|he|she)\b)/iu
const outsideAction=/(?:擅自|刻意|故意|偷偷|私下|自行|蓄意|为了|之所以)|(?:已经|早已|在中途|主动|临时|其实|坚持|决定|最后|最终|没有通知)?(?:取消|撤回|撤销|撤单|毁约|拒签|漏报|漏填|漏记|隐瞒|少报|虚报|伪造|篡改|停(?:发|供)|涨价|降价|调价|改价|漏抄|删除|清空|调换|更换|改动|修改|调整|变更)(?:了|过)?|(?:悄悄|私下|临时|已经|擅自)?(?:改|换|撤|漏|加|删|调|替换|选错)了|(?:亲自|手动)(?:改|删|加|换|撤|拒绝)|\b(?:(?:already|deliberately|silently|personally|quietly|secretly) )?(?:changed|revised|cancelled|canceled|withdrew|withheld|raised|lowered|altered|omitted|deleted|replaced|rejected|hid|falsified|manipulated)\b/iu
function externalVerdict(s:string):boolean{
 const a=thirdActor.exec(s)
 // Approval/cancellation has a separate, stricter native state validator.
 const approvalOnly=/^(?:用户|审核人|审批人|the user)\s*(?:已经|已|刚刚|has )?(?:取消|撤回|撤销|cancelled|canceled)\s*(?:了|the )?(?:本次|该项|这次)?(?:审批|授权|许可|确认|请求|approval|request)$/iu.test(s)
 return damaged.test(s)||verdict.test(s)||!!(!approvalOnly&&a&&outsideAction.test(s.slice(a.index+a[0].length)))
}
const goalLink=/(?:为了|为的是|目的是|目的为|意在|用意是|旨在|以便|为求|意图是|的(?:用意|目的)|\b(?:in order to|so (?:that|as to)|with (?:the|an?) (?:goal|aim|intent|intention|purpose) of|(?:the|its|their|our) (?:purpose|aim|intent|intention|goal) (?:is|was)|intended to|aimed (?:at|to)|was meant to)\b)/iu
const outcomeWords=/(?:失败|报错|故障|中断|出错|终止|超时|崩溃|解决|修复|恢复|未通过|退出码|\b(?:failed|failure|error|interrupted|aborted|timed out|recovered|resolved|exited|exit code)\b)/iu
const verifySubject=/(?:验证|测试|校验|检查命令|构建|命令|\b(?:test|tests|command|build|validation|verification|check|pytest|vitest|jest)\b)/iu
const runnerSubject=/(?<![\w./-])(?:npm\s+(?:run\s+)?test|pnpm\s+(?:run\s+)?test|yarn\s+test|node\s+--test|python(?:3)?\s+-m\s+(?:pytest|unittest)|go\s+test|cargo\s+test|dotnet\s+test|pytest|vitest|jest|mocha)(?![\w./-])/iu
const qualifierVerb=/(?:^(?:(?:目前|现在|暂时|至今|仍然|仍旧|迄今|仍|还|尚|暂|也|并|仅凭(?:现有|当前|本次|这次)?(?:证据|结果|失败|记录|回执|退出码)|(?:现有|目前的|这份|此次|本次|这个|该)?(?:证据|记录|信息|结果|失败|这次失败|命令回执|回执|退出(?:状态|码)(?:\s*\d+)?)(?:本身|单独)?)\s*)*(?:(?:无法|不能|难以|不足以|不够(?:用)?以?|未能|不宜|不应(?:据此)?)(?:据此|直接|单独|进一步)?(?:判断|得出|断定|证明|证实|确认|说明|归因|确定|知道|推断|认定)|(?:尚未|还未|没有|未曾|未)(?:查明|确认|证实|证明|确定|弄清)|(?:不能据此|不)(?:代表|意味(?:着)?|等于)|(?:尚无|并无|没有|未见)(?:任何|充分|足够|直接|确凿)?(?:证据|依据|回执|记录)(?:能|可以|足以)?(?:证明|证实|表明|显示|支持|确认|说明)|(?:尚不|还不|不)(?:清楚|知道|确定))|\b(?:no (?:available |direct |sufficient )?(?:evidence|record) (?:shows?|establishes|proves|confirms|indicates|that|of|to)|(?:cannot|can['’]t|could not|does not|doesn['’]t|do not|don['’]t|is (?:insufficient|not enough) to|is not sufficient to) (?:yet |by itself )?(?:determine|tell|prove|show|establish|confirm|infer|mean|know|say|identify|explain)|(?:insufficient|not enough) evidence to (?:show|establish|attribute|determine)|(?:it is|it remains) (?:unknown|unclear|uncertain) (?:if|whether|why|what))\b)/iu
const qualifiedTail=/(?:未知|不明|不详|未明|未定|不清楚|尚不确定|不明确|未明确|尚无定论|(?:目前|暂时)?没有定论|(?:尚未|仍未|有待|尚待|仍待|还需|须再|待)(?:核实|查明|确认|证实|验证|确定|判断|排查|调查|复核)|(?:仍|尚|暂)?(?:无法|难以)(?:判断|确定|确认|查明)|\b(?:unknown|unclear|unconfirmed|uncertain|undetermined|under investigation|to be determined|yet to be established|not (?:yet )?(?:known|determined|established|confirmed|verified|proven)))\s*$/iu
const diagnosticObject=/(?:缺失|缺少|缺的|未找到|找不到|不存在|遭拒|被拒(?:绝)?|拒绝(?:访问)?|权限不(?:够|足)|权限被拒(?:绝)?|受限)(?:的)?(?:那|这|该|具体)?(?:一)?(?:项|个)?(?:文件|目标|对象|路径|项)(?:名称)?\s*(?:是|为|[:=])|(?:缺失项|缺的(?:是|为)|缺少的是|找不到的是)|\b(?:the )?(?:missing|denied|inaccessible|absent) (?:file|item|target|path|object) (?:is|was|named)\b/iu
const namedProblem=/(?:缺失|缺少|不存在|找不到|不见了|无权访问|权限(?:不足|被拒)|访问被拒(?:绝)?|\b(?:ENOENT|EACCES|EPERM|missing|not found|does not exist|access denied|permission denied|inaccessible)\b)/iu
const joiners=/\s*(?:,|但是|然而|不过|可是|尽管如此|而是|反而|却|实则|但(?!凡)|并且|而且|此外|另外|同时(?=也|确认|已经|实际)|\b(?:but|however|nevertheless|nonetheless|whereas|and yet)\b|\band\b(?=\s+(?:the|this|that|it|we|actually|in fact)\b))\s*/iu
const reportIntro=/^(?:(?:据|按|根据)(?:本(?:次|行动)的?)?(?:公开说明|公开记录|公开报告|公开进展)|(?:本(?:次|行动)的?)?(?:公开说明|公开记录|公开报告|公开进展)(?:称|提到|指出|写道|写明|表示)?|according to (?:this action['’]s |the )?public (?:note|statement|record))\s*[:,]?\s*/iu
const deQuote=(s:string)=>{const m=/^(?:“([\s\S]*)”|「([\s\S]*)」|『([\s\S]*)』|"([\s\S]*)"|‘([\s\S]*)’|«([\s\S]*)»)$/u.exec(s);return m?(m.slice(1).find(x=>x!=null)??s):s}
const expressionText=(s:string)=>s.normalize('NFKC').replace(/[^\S\n]+/gu,' ').trim()
const statementKey=(s:string)=>s.trim().replace(/[.。!;]+\s*$/u,'').trim() // question marks must survive evidence comparison
function explanationSentences(value:string):string[]{
 const s=expressionText(value),sentences:string[]=[]
 // A quote inside an attribution is data; punctuation within it must not turn a
 // question/denial into a free-standing positive source statement. No dot inside a path.
 const close:Record<string,string>={'“':'”','「':'」','『':'』','«':'»','‘':'’','"':'"'}
 const stack:string[]=[];let begin=0
 for(let i=0;i<s.length;i++){
  const ch=s[i]
  if(stack.length&&ch===stack.at(-1)){stack.pop();continue}
  if(close[ch]){stack.push(close[ch]);continue}
  if(stack.length||!(/[。;!?\n]/u.test(ch)||ch==='.'&&(!s[i+1]||/[\s\p{Script=Han}]/u.test(s[i+1]))))continue
  const v=statementKey(s.slice(begin,i+1));if(v)sentences.push(v);begin=i+1
 }
 const tail=statementKey(s.slice(begin));if(tail)sentences.push(tail)
 return sentences
}
function hasCause(s:string):boolean{
 return externalVerdict(s)||consequence.test(s)&&(inferredRelation.test(s)||/(?:才让|致使|使得?|让)[^,;。]{1,56}(?:延误|延期|推迟|提前|涨价|降价|增加|减少|遗漏|偏差|冲突|不符|作废|取消|未通过|没能|挂掉)/u.test(s))||causalLink.test(s)||/^因(?!此|而|果|素|子|应)[\s\S]+/u.test(s)||diagnosis.test(s)||diagnosticNoun.test(s)&&copula.test(s)||
  /^(?:所以|因此|因而|从而|于是|故而|故此|\btherefore\b|\bconsequently\b|\bas a result\b)/iu.test(s)&&outcomeWords.test(s)
}
// Only the text *inside* a syntactically framed open question is a mention.
// Keep its surroundings: an answer, confirmation, contrast or outside verdict
// remains independently checkable; quotation marks by themselves prove nothing.
const quotedQuestionRe=/[“「『"«]([^“”「」『』"«»]{1,330})[”」』"»]/gu
function openQuestion(s:string):boolean{
 if(/(?:难道|岂(?:非|不)|怎么(?:可能)?不|不是(?:说)?[^,;。]{1,120}吗|无可否认|(?:isn['’]t|wasn['’]t) it (?:obvious|clear))/iu.test(s))return false
 return /(?:是否|能否|有没有|是不是|该不该|应不应该|可不可以|能不能|会不会|要不要|为什么|为何|究竟|哪(?:个|种|些|里)|什么|吗[?？]?\s*$|\b(?:whether|why|which|how|what|could|did|does)\b)/iu.test(s)||s.endsWith('?')&&/^(?:是|这(?:次|个)?|is\b|was\b)/iu.test(s)
}
function maskMentionedQuestions(value:string):string{
 return value.replace(quotedQuestionRe,(all:string,inside:string,offset:number)=>{
  if(!openQuestion(expressionText(inside)))return all
  const localLeft=value.slice(0,offset).split(/[，,。!！?？;；\n]/u).at(-1)?.trim()??''
  const localRight=value.slice(offset+all.length).split(/[，,。!！?？;；\n]/u)[0]?.trim()??''
  // “Does X cause Y?” was the question, not evidence for X. No assumption about a named cause.
  const mention=(x:string)=>/(?:问题|提问|疑问|问的是|问道|待核实|尚待|待查|尚无(?:定论|答案)|还没(?:有)?答案|未(?:经|被|获)?(?:证实|确认)|只(?:是|在)(?:讨论|提到|列出|记录|举例)|\b(?:question|asked|unanswered|unconfirmed|not established)\b)/iu.test(x)
  if((!localLeft&&!localRight||mention(localLeft+' '+localRight))&&!/(?:答案(?:就)?(?:是|为)|当然|肯定|属实|说得对|事实如此|已(?:经)?(?:证实|确认)|confirmed|indeed|answer is yes)/iu.test(localLeft+' '+localRight))return '〈待答问题〉'
  if(/(?:讨论的(?:是)?|关注的(?:是)?|核实的(?:是)?|待回答的(?:是)?|原话是|问题是|只是询问|尚不能判断)\s*[:：]?\s*$/u.test(localLeft)&&!localRight)return '〈待答问题〉'
  return all
 })
}
function nonDiagnostic(s:string):boolean{
 const c=s.trim()
 // Scope the explicit denial to its complete dependent proposition. Neither
 // a later contrasting conclusion nor an amount claimed as fact inherits it.
 if(/^(?:(?:目前|当前|暂时|现阶段|现在|尚|仍|还|并)\s*)*(?:不能|无法|难以|不足以)(?:仅)?(?:从|根据|凭借|凭|依靠)(?:这个|该|这次|本次|单一|单个|一条|已有|现有|当前)?(?:退出码|回执|记录|证据|结果|信息)(?:本身|单独)?(?:直接|就)?(?:断定|推断|判断|确定|确认|证明|证实|说明|认定)[^,;。!?]{1,110}$/u.test(c)&&!/(?:实际上|实则|事实是|答案是|结论是|因此|所以|却|已经证实|当然|既然|显然)/u.test(c))return true
 // A short syntactic governor must take the *whole* remaining proposition.
 // A real contrast is processed as another clause, never covered by this test.
 if(/(?:难道|岂(?:非|不)|怎么(?:可能)?不|不是(?:说)?[^,;。]{1,120}吗|无可否认|毋庸置疑|cannot deny|isn['’]t it (?:obvious|clear))/iu.test(c))return false
 if(c.endsWith('?')&&openQuestion(c))return true
 if(/^(?:(?:这(?:些)?|此|该结果|目前|仅凭[^,;。]{1,20}(?:证据|结果|回执)))?(?:尚|并|仍|还|也)?(?:(?:不足以|没法|无法|不能)(?:据此)?(?:说明|表明|得出|证明|判断|断定|认定|确认|确定|(?:把|将)[^,;。]{1,65}(?:归因于|归咎于|认定为))|不(?:表明|代表|等于))/u.test(c)&&!/(?:所以|因此|却|然而|事实上)/u.test(c))return true
 if(/^(?:it (?:has|had) not (?:yet )?been (?:shown|established|proved|confirmed)|(?:we are |still )?(?:checking|investigating|looking into) (?:the (?:root )?cause|whether|why))\b/iu.test(c))return true
 const qualifier=qualifierVerb.exec(c)
 if(qualifier){
  if(qualifier.index>0&&hasCause(c.slice(0,qualifier.index)))return false
  // An embedding such as “不能确定的原因是缓存” is a noun modifier, not a denial.
  if(/(?:无法|不能|尚未|未能|难以|不易|不足以)(?:确定|确认|判断|查明|证实|证明)的(?:真正|具体|根本)?(?:原因|根因|根源|问题|猜测)(?:是|为)|\b(?:although|yet|therefore|so (?!that))\b|(?:事实上|实际(?:上|是)|事实上是|因此|所以|实则|反倒|却|得出的结论是)/iu.test(c))return false
  return true
 }
 // A direct open question or explicitly unverified quotation does not affirm its content.
 if(/^(?:[“「『"«][\s\S]+[”」』"»]|[^,;。]{1,100}的(?:说法|猜测|假设|推断))(?:这一?说法|这一?判断|的说法)?(?:尚未(?:得到)?证实|还没有证据支持|未获证实|尚无证据支持|不能当作结论)$/u.test(c))return true
 if(/^(?:尚无|没有|未见)(?:足够|充分|直接|任何)?(?:证据|依据)(?:把|将)|^(?:无法|不能)(?:据此)?(?:把|将)[^,;。]{1,70}(?:归因于|归咎于|认定为)/u.test(c))return true
 if(/^(?:(?:需要|仍需|还要|正在|继续|尚待|须)?(?:判断|核实|查明|调查|排查|核查|确认|检验|确定))[^,;。]{0,16}(?:是否|为什么|为何)|^(?:we (?:must|need to)|still (?:need to|to)|investigating|checking|investigate|check)\s+[^,;。]{0,24}\b(?:whether|why|what)\b/iu.test(c))return true
 if(/^(?:关于|对于)?(?:[“「『"«][\s\S]+[”」』"»])(?:的|这个|这种|这一)?(?:说法|猜测|假设|问题|提问|疑问|判断|推断)?(?:尚|并|仍|还|只|也)*(?:没有(?:得到)?(?:证据|证实|确认)|无证据|未经(?:证实|核实)|是(?:个|一个)?待核实的问题)/u.test(c))return true
 if(qualifiedTail.test(c)){
  // A postposed modal may govern a neutral question/noun or an explicitly
  // marked quotation. Bare confident assertions do not become “unproved”
  // because an unrelated object at the end of the same clause is unknown.
  return /(?:是否|能否|究竟|到底|是何|具体是什么|\bwhether\b|\bwhat caused\b|[“「『"«])/iu.test(c)||
   /^(?:(?:这次|此次|本次|该|其|当前|实际|具体|真正|直接|根本|故障|中断|失败|报错|错误|问题|的)\s*)*(?:原因|根因|根源|起因|缘由|诱因|主因|目的)|^(?:the |its |this )?(?:root |underlying |exact |actual )?(?:cause|reason|origin|purpose|source)\b/iu.test(c)
 }
 return false
}
const actionForm=(s:string)=>s.replace(/^(?:准备|计划|先|接着|正在|已经|已|随后)+/u,'').replace(/了/gu,'').replace(/\s+/gu,'').trim()
function licensedPurpose(c:string,parts:string[],notes:string[]):boolean{
 // A permissive substring would turn “不确定是否减少重复加载” into a
 // stated goal. Require a complete own-note goal and preserve its qualifiers.
 const m=/^(?:为了|旨在|目的(?:是|为)|以便)\s*(.{2,100})$/u.exec(c);if(!m)return false
 const target=m[1].trim()
 return notes.some(note=>{
  const fragments=note.split(',').map(v=>v.trim())
  if(fragments.some(v=>v===c))return true
  // Legacy legitimate paraphrase: “准备检查缓存，减少重复加载” ->
  // “为了减少重复加载，检查了缓存”. Both goal AND action must match.
  return fragments.includes(target)&&parts.some(p=>p!==c&&fragments.some(v=>actionForm(v)===actionForm(p)))
 })
}
/** Once this scope contains a *real failed* receipt, additional affirmative
 * propositions have to fit the local evidence vocabulary. The closed factual
 * forms below describe commands, their count/state, file operations already
 * checked by the native fact predicates, or the description of an open check.
 * Unknown nouns are permitted as the object of a question or named check, not
 * as a new actor with a new outcome. This applies equally to business tasks. */
function boundedFailureScope(f:GenerationFactScope):boolean{
 return !!f.failedOperations?.length||!!f.fileErrors?.length||(f.checks??[]).some(r=>r.returned&&(isCommandFailureState(r.commandState)||(r.failed??0)>0||r.sawFailedCase===true))
}
const pendingQualification=/(?:仍|尚|还|均|暂|也|目前|当前)?(?:未(?:曾|能)?|不曾|没有|未见)(?:得到|看到|收到|获得|进行过|发生过|出现过|报告过|报告|证实|确认|核实|验证|核对|查明|判断|修复|恢复|通过|解决|定位|执行|修改|写入|复测|测试|继续|启动|成功读取|后续读取成功|成功回执|结果|回执|证据|结论|答案|明确)|(?:仍|尚|还|暂|也|目前|当前)?(?:待|须|需|有待|需要|等(?:待)?)(?:继续)?(?:核实|核查|核对|查明|判断|确认|查看|收集|处理|复核|回执|结果|批准|审批|答复|反馈|复测|测试|验证|修复)|(?:仍|尚|还|也|均|暂|目前|当前)?(?:未(?:经|获|能|被)?(?:核实|核对|确认|证实|验证|查明|报告|恢复|修复)|待(?:核对|核查|核实|判断|确认|查明|复核|证实|验证|处理|复测|修复|判断)|(?:未|尚无)定论|需要核对|仍需核对|未知|未明|不清楚|不明确|没有定论)$/u
const positiveInside=/(?:已经|确已|确实|实际(?:上|已)|其实|显然|都|全部|所有|无一例外|彻底)(?:把|将|已|被|都)?(?:改|坏|毁|删|丢|漏|藏|伪|造|撤|清空|破坏|损毁|证实|坐实|修复|完成)|(?:实则|实际上|确凿|结论是|答案(?:是|为)|as a fact|in fact|therefore)/iu
const nativeActor='(?:本轮|本次|这(?:次|条|项)|此次|当前|该(?:次|条|项)|本轮中的)?\\s*(?:单元|回归|自动化|项目|现有|本地|独立|相关|部分)?\\s*(?:测试|验证|校验|构建|检查|核对|验收|编译|回归|命令|进程|调用|操作|工具|读取|读|访问|回执|结果)(?:命令|工具|进程|调用|操作|步骤|阶段|结果|回执|用例|项|条目)?'
const nativeOutcome='(?:失败|未通过|未成功|未跑通|不通过|报错|出错|中断|终止|非零(?:退出)?|正常退出|已返回|返回|已经返回|退出|通过|成功|超时|后台运行|运行中|取消|中止|停止|待确认|未确认|已完成|完成|结束|已执行|执行|已运行|运行|已发起|发起|待核对|未开始|未运行|未执行)'
const nativeAspect='(?:(?:目前|当前|已(?:经)?|实际|仍(?:然)?|再(?:次)?|被|曾|没有|未曾|执行|运行|返回|启动|开始|只能|仅有|报告|显示|记录|以)\\s*)*'
const nativeNumber='(?:\\d{1,6}|[零一二两三四五六七八九十百千]+)'
const nativeQuant='(?:(?:其中|其余|另外|另有|还有|共|共有|合计|有|本次有|本轮有|报告|报告了|返回)\\s*)?'+nativeNumber+'\\s*(?:条|项|次|个|例|份|处)\\s*'
const nativeExit='(?:退出码|返回码|退出状态|退出代码|exit code|return code)\\s*(?:为|是|[:=])?\\s*-?\\d{1,3}'
const completeShape=(s:string)=>new RegExp('^(?:'+s+')$','iu')
const nativeStatusShapes=[
 completeShape(nativeActor+'\\s*'+nativeAspect+'\\s*'+nativeOutcome),
 completeShape(nativeActor+'\\s*'+nativeAspect+'\\s*'+nativeExit+'\\s*(?:结束|退出|返回)?'),
 completeShape(nativeExit),
 completeShape(nativeOutcome+'\\s*(?:本次|当前|本轮|本地|相关|现有|回归|项目)?\\s*'+nativeActor),
 completeShape(nativeQuant+'(?:'+nativeActor+'\\s*)?'+nativeAspect+'\\s*(?:'+nativeOutcome+'|'+nativeExit+')'),
 completeShape(nativeQuant+nativeActor+'\\s*中\\s*'+nativeQuant+'(?:'+nativeActor+'\\s*)?'+nativeAspect+'\\s*(?:'+nativeOutcome+'|'+nativeExit+')'),
 completeShape('(?:命令|测试|回执|结果|日志)\\s*(?:显示|报告|记录(?:了)?|返回)\\s*'+nativeQuant+'(?:'+nativeActor+'\\s*)?'+nativeAspect+nativeOutcome),
 completeShape('(?:有|出现(?:了)?|存在|记录(?:了)?)(?:失败项|失败|错误|失败回执|异常|非零退出|未通过项)'),
 completeShape('(?:(?:本轮|本次|这次|该项|当前|部分|第一批|第二批)\\s*)?(?:检查|核对|读取|访问|修改|改动)(?:步骤|操作|工作|结果)?'+nativeAspect+nativeOutcome),
 completeShape('(?:the |this |current |our )?(?:(?:test|validation|verification|build|read|tool|shell) )?(?:command|run|test|suite|check|process|operation)(?: has| was| had| is)?(?: already| just| still| not)? (?:failed|passed|returned|finished|completed|timed out|was cancelled|aborted|exited(?: with(?: exit code)? -?\\d{1,3})?)'),
 completeShape('(?:the |this )?(?:command |test |shell |tool )?(?:returned |reports? |recorded )?(?:exit code|exit status)\\s*[:=]?\\s*-?\\d{1,3}'),
 completeShape('(?:reported |shows? |there (?:is|are|was|were) )?\\d{1,6} (?:tests?|commands?|checks?|assertions?|cases?) (?:failed|passed|returned|timed out|were cancelled)')
]
/** Direct failed-operation statements are not causes. Recognise the whole
 * bounded predicate and match its actual operation and (if named) object
 * against the native returned receipt. No search text or private body is
 * read by this validator. A failed edit/search/read never justifies a
 * different operation failing, a change to a different object, or a story
 * about external actions. */
const nativeFailedKinds:ReadonlyArray<[string,NonNullable<GenerationFactScope['failedOperations']>[number]['kind']]> = [
 ['修改|编辑|改动|写入|保存|新增|删除|更新|改写|edit|update|write|save|modify','edit'],
 ['读取|打开|访问|阅读|read|open|access','read'],
 ['搜索|检索|查询|查找|search|lookup|query','search'],
 ['网页|浏览|网站|web|browser','web'],
 ['子代理|子任务|subagent|child task','subagent'],
 ['询问用户|请求用户|ask user','ask_user']
]
function genericFailureWitness(s:string,f:GenerationFactScope):boolean|undefined{
 const receipts=f.failedOperations
 if(receipts===undefined)return undefined
 // Generic shell command families already checked by receiptClaim.
 // Test/build/command specific statements cannot use a non-shell witness.
 const t=s.replace(/^(?:(?:本次|本轮|此次|该次|当前|这次|再次|第二次|重试|仍然|仍|已(?:经)?)\s*)+/u,'').trim()
 const end=/\s*(?:(?:执行|运行|处理|操作|调用)(?:仍|已|已经|再次)?\s*)?(?:失败|未成功|出错|报错|中断|终止|failed|error|aborted)(?:\s*\(([A-Z][A-Z0-9_:-]{2,47})\))?$/iu.exec(t)
 const code=/\s*(?:仍|再次)?(?:返回|报告|报出|报错|returned|reported)\s*[:=]?\s*([A-Z][A-Z0-9_:-]{2,47})$/u.exec(t)
 if(!end&&!code)return undefined
 const suffix=end??code!
 let subject=t.slice(0,suffix.index).trim().replace(/(?:的|时|过程中|调用|操作|执行|运行|仍|再次|尚|还)\s*$/u,'').trim()
 const error=code?.[1]??end?.[1]
 if(/^(?:(?:工具|操作|该项|调用)(?:调用|执行|操作)?|(?:tool|operation|call)(?: execution)?)$/iu.test(subject))return receipts.some(r=>!error||r.errorCode===error)
 for(const [verbs,kind] of nativeFailedKinds){
  const action=new RegExp('^(?:'+verbs+')\\s*','iu').exec(subject)
  const post=new RegExp('\\s*(?:'+verbs+')$','iu').exec(subject)
  if(!action&&!post)continue
  let object=action?subject.slice(action[0].length).trim():subject.slice(0,post!.index).trim().replace(/的$/u,'')
  object=object.replace(/(?:的)?(?:调用|请求|操作|步骤|时|阶段)$/u,'').trim()
  const eligible=receipts.filter(r=>r.kind===kind&&(!error||r.errorCode===error))
  const generic=/^(?:|文件|文档|报告|资料|说明|记录|目标|路径|目录|示例文件|报告文件|文件内容|网页|网站|数据|命令|测试|操作|请求|结果|任务|file|document|report|target|path|directory|request|task)$/iu
  if(generic.test(object))return eligible.length>0
  // Only a literal local object already visible in a receipt. Do not infer
  // "data" from an arbitrary noun, fold case, or choose one of two basenames.
  const plain=object.replace(/^[“"'「『\x60]|[”"'」』\x60]$/gu,'').trim()
  const parts=plain.split(/\s*(?:、|和|及|\band\b)\s*/iu).filter(Boolean)
  const actual=[...new Set(receipts.flatMap(r=>r.targets.map(normPath)))]
  const exact=(p:string,r:typeof receipts[number])=>{
   const wanted=normPath(p);if(!wanted)return false
   const matches=actual.filter(x=>x===wanted||(!wanted.includes('/')&&x.split('/').at(-1)===wanted))
   return matches.length===1&&r.targets.some(x=>normPath(x)===matches[0])
  }
  return parts.length>0&&eligible.some(r=>parts.every(p=>exact(p,r)))
 }
 return undefined
}

function nativeFactualShape(s:string,f:GenerationFactScope):boolean{
 // A verification command timed out before case information was returned.
 // This is an unavailable test result, not evidence of a test pass/fail, a
 // successful read, or a missing result when actual case totals are present.
 if(/^(?:尚|仍|还)?未(?:能)?(?:取得|得到|获得|收到)(?:测试|验证)(?:的)?结果$/u.test(s)){
  const checks=(f.checks??[]).filter(r=>r.operation==='test'||r.operation===undefined&&r.runner!=='shell')
  return checks.length>0&&checks.some(r=>r.returned&&r.commandState==='timed-out')&&checks.every(r=>r.commandState==='timed-out'&&r.returned&&r.failed===undefined&&r.passed===undefined&&r.sawFailedCase!==true&&r.sawPassedCase!==true)
 }

 // Both outcomes of a partial edit are separate, confirmed local receipts.
 // A count or a success marker never derives from the fact that some edit failed.
 const goodPaths=[...new Set((f.confirmedFiles??[]).map(normPath))]
 const badPaths=[...new Set((f.failedFiles??[]).map(normPath))]
 const unconfirmed=[...new Set((f.unconfirmedFiles??[]).map(normPath))]
 const targets=[...new Set([...goodPaths,...badPaths,...unconfirmed])]
 // A neutral outcome title is licensed only by the exact, disjoint local
 // confirmed and failed edit targets, both nonempty. The failed side must
 // also have returned edit receipts for these targets; an unknown target
 // or a quantity from a different scope never completes the pair.
 const mixedTitle=/^(\d{1,4}|[一二两三四五六七八九十]+)\s*(?:份|项|个|处)\s*(?:文件|文档)?(?:修改|改动|更新|编辑|写入)(?:的)?结果(?:不同|不一致)$/u.exec(s)
 if(mixedTitle){
  const witnessed=new Set((f.failedOperations??[]).filter(r=>r.kind==='edit'&&r.returned).flatMap(r=>r.targets.map(normPath)))
  return f.partialEdit===true&&goodPaths.length>0&&badPaths.length>0&&!unconfirmed.length&&goodPaths.every(p=>!badPaths.includes(p))&&badPaths.every(p=>witnessed.has(p))&&countValue(mixedTitle[1])===targets.length
 }

 if(/^(?:修改|改动|更新|写入|编辑)(?:有)?部分失败$|^部分(?:修改|改动|更新|写入|编辑)失败$/u.test(s))
  return f.partialEdit===true&&goodPaths.length>0&&badPaths.length>0
 const changedShape=/^([A-Za-z0-9_.\/\\-]+\.[A-Za-z0-9_-]+)\s*(?:已经|已|确已|确认)?(?:修改|改动|更新|写入|编辑|保存)(?:成功|完成)$/u.exec(s)
 if(changedShape){const name=normPath(changedShape[1]),matches=targets.filter(p=>p===name||!name.includes('/')&&p.split('/').at(-1)===name);return matches.length===1&&goodPaths.includes(matches[0])&&!badPaths.includes(matches[0])&&!unconfirmed.includes(matches[0])}
 const reportKinds=/^(\d{1,4}|[一二两三四五六七八九十]+)\s*(?:份|个|项)\s*(?:文件|文档)[、,]\s*(\d{1,4}|[一二两三四五六七八九十]+)\s*种(?:回执|结果)$/u.exec(s)
 if(reportKinds){const returnedKinds=Number(goodPaths.length>0)+Number(badPaths.length>0);return countValue(reportKinds[1])===targets.length&&countValue(reportKinds[2])===returnedKinds&&returnedKinds>1}
 const perTarget=/^(?:分别|逐一|逐项|逐个)\s*(?:核对|检查|复核|确认)\s*(\d{1,4}|[一二两三四五六七八九十]+)\s*(?:条|项|个|份|处)\s*(?:目标)?(?:文件|记录|回执|目标|文档)$/u.exec(s)
 if(perTarget)return countValue(perTarget[1])===targets.length&&targets.length>0
 if(/^(?:核对|查看|复核|检查|查阅)(?:本次|当前|实际|原生|这次|真实)?(?:工具|命令|操作)?(?:回执|记录)$/u.test(s))return true
 if(/^(?:本次|该|此次|现有)?(?:回执|工具回执|命令回执|记录|证据|结果)(?:只|仅|仅仅|只能)?(?:表明|说明|证实|记录|显示)(?:这一步|该步骤|这次|本次|此项|该项|本轮|当前)?(?:操作|步骤|命令|检查|核对|工具|调用|执行)?(?:失败|报错|出错|中断|终止)$/u.test(s))return boundedFailureScope(f)

 if(backedPartialAggregate(s,f))return true
 const edits=claimedModifiedCounts(s),failures=claimedFailedCounts(s)
 if((edits.length||failures.length)&&/^(?:(?:已确认|已经|已|有|共有|共|合计|确认)?(?:修改|改动|写入|编辑)|(?:有|共)?)(?:了)?\s*(?:\d{1,4}|[一二两三四五六七八九十]+)\s*(?:个|份|项|处|条)?\s*(?:目标)?(?:文件|文档|目标)(?:(?:的)?(?:修改|改动|写入|编辑)?失败|成功)?$/u.test(s))return !editCountIssue(s,f)
 if(/^(?:[A-Za-z0-9_.\/\\-]+\.[A-Za-z0-9_-]+)\s*(?:有|已获|已有|已见)(?:修改|写入|编辑)回执$/u.test(s))return paths(s).every(p=>matchesPath(f.confirmedFiles??[],p))
 if(/^(?:[A-Za-z0-9_.\/\\-]+\.[A-Za-z0-9_-]+)\s*(?:未改成|未改动|没改成|尚未修改)$/u.test(s))return paths(s).every(p=>matchesPath([...(f.failedFiles??[]),...(f.unconfirmedFiles??[])],p))
 if(/^有\s*(?:\d{1,4}|[一二两三四五六七八九十]+)\s*(?:个|份|项|处|条)\s*(?:目标|文件|文档)(?:的)?(?:修改|改动|写入|编辑)?失败$/u.test(s))return claimedFailedCounts(s).length>0&&!editCountIssue(s,f)
 if(/^[A-Za-z0-9_.\/\\-]+\.[A-Za-z0-9_-]+\s*已(?:改|修改|写入)$/u.test(s))return paths(s).length>0&&paths(s).every(p=>matchesPath(f.confirmedFiles??[],p))
 if(/^[A-Za-z0-9_.\/\\-]+\.[A-Za-z0-9_-]+\s*(?:没|未)(?:改|修改|写入)$/u.test(s))return paths(s).length>0&&paths(s).every(p=>matchesPath([...(f.failedFiles??[]),...(f.unconfirmedFiles??[])],p))
 if(/^(?:已(?:经)?|目前)?(?:排除|证伪|绕开|放弃|改用|转向)(?:该|这条|当前|此)(?:方向|方案|路径|方法|路线)$/u.test(s))return true
 if(/^(?:批量)?(?:修改|更新|编辑|写入)(?:示例|目标|相关|指定|两份|多个)?(?:文件|文档|记录|资料|说明|目录)(?:回执|结果)?$/u.test(s))return true
 if(/^(?:核对|查看|检查|复核)(?:修改|改动|写入|编辑|测试|验证|回执|结果|内容|与|和|及|文件|说明|记录|证据)+$/u.test(s))return true
 if(/^(?:已运行测试并查看(?:文件|结果|回执)|已执行测试并查看(?:文件|结果|回执)|已查看示例文件|已查看说明文件)$/u.test(s))return true
 const reportedCode=/^(?:(?:本次|该)?(?:错误码|错误代码|工具返回|工具报告|回执返回|回执报告)(?:是|为|[:=])?\s*)?([A-Z][A-Z0-9_:-]{2,47})$/u.exec(s)
 if(reportedCode&&(f.failedOperations??[]).some(r=>r.errorCode===reportedCode[1]))return true
 const failedWitness=genericFailureWitness(s,f);if(failedWitness!==undefined)return failedWitness
 if(/^(?:有且仅有|至少|至多|仅有|仅)\s*(?:\d{1,6}|[一二两三四五六七八九十]+)\s*(?:项|条|例|个)\s*(?:测试|断言|用例)(?:已|仍)?(?:失败|未通过|通过)$/u.test(s))return receiptClaim(s,f)==='licensed-verification'
 if(/^(?:\d{1,6}|[一二两三四五六七八九十]+)\s*(?:条|项|次)\s*因(?:退出码|返回码)\s*-?\d{1,3}\s*(?:失败|未通过)$/u.test(s))return receiptClaim(s,f)==='licensed-verification'
 if(/^(?:仍|还|目前)?(?:有|出现|存在)(?:失败|错误|失败项|未通过项)$/u.test(s))return true
 if(/^(?:CUA|cua)\s*(?:操作|调用|任务)(?:已(?:经)?)?(?:取消|中止|终止)$/u.test(s))return f.cuaCancelled===true||f.cancelled===true
 if(/^(?:(?:回执|工具回执|命令回执)(?:显示|返回|报告))?权限(?:不足|错误|被拒绝?)$/u.test(s))return !!f.fileErrors?.some(r=>r.cause==='permission')||!!f.checks?.some(r=>r.cause==='permission')

 if(/^(?:本次|本轮|这次|该项|当前)(?:操作)?(?:失败|出错|报错|中断|终止)$/u.test(s))return true
 if(/^(?:再(?:次)?|第二次|重试|复查)(?:读取|访问|打开)(?:仍|再次|又)?(?:失败|中断|报错|被拒)$/u.test(s))return !!f.fileErrors?.length
 if(/^(?:无法|不能|未能)(?:读取|访问|打开)(?:报告|文件|文档|资料|目录|记录|路径|报告文件|目标)$/u.test(s))return !!f.fileErrors?.length
 if(/^(?:权限(?:错误|不足|被拒)|EACCES|ENOENT|EPERM)$/u.test(s))return (f.knownErrorCodes??[]).includes(s)||!!f.fileErrors?.some(r=>r.code===s||r.cause==='permission'&&/^权限/u.test(s))
 if(/^(?:按|根据|依据)(?:本(?:次|行动)的?)?(?:工具回执|操作回执|命令回执|回执|记录)(?:核对|确认|检查|复查)$/u.test(s))return true
 if(/^(?:审批|授权|申请|请求)(?:已(?:经)?)?(?:拒绝|取消|批准|获准|未获准|待确认)(?:这次|本次|此项|该项)?(?:申请|请求|审批|授权)?$/u.test(s))return true
 if(/^(?:已运行命令|已执行命令|运行了命令|执行了命令)(?:并查看(?:了)?(?:输出|回执|结果))?$/u.test(s))return true
 if(/^(?:修改后|更新后|改动后)(?:测试|验证|回归)(?:尚|仍)?(?:未过|未通过|失败)$/u.test(s))return true
 if(/^(?:运行|执行)了?(?:测试|验证|回归)后(?:确认|发现|显示)(?:[\p{L}\p{N}_.-]{1,35}相关)?(?:测试|断言|用例)(?:仍|尚|还)?(?:未通过|失败|报错)$/u.test(s)&&receiptClaim(s,f)==='licensed-verification')return true
 const recheck=/^(\S+)\s*(?:的)?(?:恢复|修复|重试)(?:尝试|步骤|操作)?(?:已|仍|再次)?失败$/u.exec(s)
 if(recheck)return paths(recheck[1]).length>0&&paths(recheck[1]).every(n=>matchesPath(f.retryFailures??[],n))||!!f.retryFailures?.length&&!paths(recheck[1]).length
 if(/^(?:第[一二三四五六七八九十]批)?(?:检查|核对)(?:已经|已)?(?:完成|结束)(?:并整理了(?:索引与说明|相关说明))?$/u.test(s))return true
 if(/^(?:核对|查看|确认|分析|检查)(?:错误码|退出码|返回码|错误代码|失败详情)$/u.test(s))return true
 if(/^(?:查看了|读了|查阅了|阅读了)\s*(?:[A-Za-z0-9/\\_.-]+\.[A-Za-z0-9_-]{1,9}|说明文档|说明文件)$/u.test(s))return true
 if(/^(?:\S+\.[A-Za-z0-9_-]{1,9})\s*(?:中|内|里的?)\s*(?:\w+\s*)?字段(?:的)?(?:说明|文档)?(?:仍|尚|还)?(?:需|待)(?:核对|核实|检查|确认)$/u.test(s))return true
 if(/^(?:读取|核对|查看|运行|执行)(?:了)?(?:测试|命令|验证|回执|结果|说明|资料|用例|检查|操作)失败$/u.test(s))return true
 if(/^(?:尚|还|仍)?(?:未|无|没有)(?:后续|成功|已成功|恢复|再次|测试|验证|有效|明确)*(?:修复|恢复|确认|验证|统计|读取|检查|回执|反馈|证据|报告|结果|修复结果)$/u.test(s))return true
 if(/^(?:仍|尚|还|暂)?(?:需|待|需要)(?:继续)?(?:处理|核对|核查|核实|复核|确认|复测)(?:失败|错误|未通过)?(?:项|用例|断言|详情|原因|回执|结果|事项)$/u.test(s))return true
 const clean=s.replace(/\((?:执行失败|运行失败|失败|非零退出|退出码\s*\d+)\)(?:且执行失败)?$/u,'').replace(/^(?:这次|本次|当前)?(?:回执|结果|工具回执|验证回执|命令回执)(?:显示|报告(?:了)?|表明|记录(?:了)?|确认|证实)\\s*[:=]?\\s*/u,'').trim()
 const p=clean.replace(runnerSubject,'测试').replace(/\s+/gu,' ')
 // Quoted technical field talk discusses a document, not an external cause.
 if(/^(?:查看|查阅|阅读|翻阅|参阅|参考).{1,85}(?:后|之后)(?:确认|核对|了解到|发现)?(?:返回的|所述|文档中的|文档所列)?\s*(?:code|errno|errorCode|错误码)\s*字段(?:值)?(?:为|是|[:=])\s*(?:EACCES|ENOENT|EPERM)$/iu.test(p))return true
 if(nativeStatusShapes.some(x=>x.test(p)))return true
 // Counts within a command status breakdown have already been checked by
 // commandCountIssue on the complete field. Do not allow arbitrary business
 // quantity predicates or an object after the status.
 if(p.includes('、')&&p.split('、').every(part=>nativeStatusShapes.some(x=>x.test(part))))return true
 const nameCheck=/^(?:核对|检查|验证|校验|测试|运行|执行|读取|访问)(?:[^,;。?!]{1,40}?的?)?(?:测试(?:命令)?|验证命令|校验命令|检查命令|核对命令|命令|回执|结果)(?:已(?:经)?)?(?:执行|运行|启动)?(?:失败|未通过|中断|非零退出|报错|出错|已返回)$/u
 if(nameCheck.test(p)&&!/(?:了|被|误|都|全部|所有)[^,;。]{0,24}(?:测试|验证|命令|回执|结果)/u.test(p))return true
 // A matched typed test fact is permissible only in a complete predicate
 // shape (no arbitrary assertion before/after it).
 const single=receiptClaim(s,f)
 if(single==='licensed-verification'&&
  /^(?:(?:执行|运行)了?\s*[^,;。]{1,70}(?:的)?(?:回执|结果)显示\s*)?(?:单元|回归|项目|本次|本轮)?\s*(?:报告|有|发现|其中)?\s*(?:\d{1,6}|[一二两三四五六七八九十]+)?\s*(?:项|条|个|次)?\s*(?:测试|用例|断言|验证|命令|校验)(?:\s+[A-Za-z][\w.-]{0,48})?\s*(?:执行|运行|已经|已|仍|实际|尚)?(?:失败|未通过|报错|通过|成功|完成|结束|已返回)$/u.test(p))return true
 if(single==='licensed-recovery')return /^(?:[A-Za-z][\w./\\-]*\s*)?(?:已(?:经)?|成功)?(?:恢复|修复)(?:了)?(?:\s*[A-Za-z][\w./\\-]*)?$/u.test(p)
 // The other native fact guards still verify edits/counts/approval. Only
 // typed local-file predicates (not a new person/quantity/whole-archive
 // result) can enter that path. Legacy history APIs may carry these facts
 // in the separate, current-scope validator.
 const names=paths(p)
 if(names.length&&/^(?:已确认|已经|已|实际|确认)?(?:修改|改动|写入|保存|新增|删除)\s*[^,;。]+$/u.test(p)&&!/[，,;。]|(?:造成|导致|导致了|证明|说明|发现|表明|资料库|系统全部)/u.test(p.replace(/(?:[A-Za-z0-9_.-]+[/\\])*[A-Za-z0-9_.-]+\.[A-Za-z0-9_-]+\b/gu,'')))return true
 if(names.length&&/^[^\s]+(?:\s+和\s+[^\s]+)?\s*(?:已(?:经)?(?:修改|改动|写入|保存|确认)|(?:修改|改动|写入|保存)?(?:失败|待确认|尚未确认|未确认|未改成|尚未修改)|(?:被)?(?:读取|查看)失败)$/u.test(p))return true
 if(/^(?:读取|访问|打开)(?:报告|文件|资料|文档|记录|目标|路径)?(?:已(?:经)?)?(?:失败|被拒|权限不足|成功)$/u.test(p))return true
 if(/^(?:用户|审批|确认|授权|许可|申请|请求)(?:尚未|已|已经|仍)?(?:批准|获准|拒绝|取消|待确认|待批准|等待|未获准|未批准)$/u.test(p))return true
 // Activity labels and process summaries are about work being interpreted,
 // not about an alleged outcome in someone else's situation.
 const taskAction=/^(?:(?:第一批|第二批|本次|当前|本轮|先|继续|再次|准备|计划|等待|用于|正在|已经|已)\s*)*(?:核对|检查|查看|查阅|阅读|验证|测试|运行|执行|排查|分析|整理|复核|等待|记录|确认)(?:了)?\s*(?:第[一二三四五六七八九十]批)?(?:\d{1,6}|[一二两三四五六七八九十]+)?\s*(?:条|项|次|份|个)?\s*(?:项目|相关|本次|当前|本轮|现有|回归|已有|该|原始|前次|上次|本地|失败|所有|测试|验证|校验|核对|执行|读取|命令|操作|工具|回执|报告|输出|结果|详情|状态|情况|原因|问题|用例|文档|说明|索引|记录|资料|目标|步骤|内容|与|和|及|文件|确认|权限|用户|审批|数据|结果表|日志|信息|过程中|证据|概况|统计|配置|样例|格式|具体|进展|项目测试|\s)+$/u
 if(taskAction.test(p))return true
 if(/^(?:第一批|第二批|本轮|本次|当前)?(?:检查|核对)(?:已经|已)?(?:完成|结束|返回)(?:并整理了(?:索引与说明|相关说明))?$/u.test(p))return true
 if(/^(?:checking|reviewing|inspecting|running|review|check|inspect|run|read|checking whether|check whether|review whether)\s+(?:the |this |current |a |an )?(?:test|tests|command|receipt|results?|error|details?|status|evidence|report|logs?|notes?|cause|failure)(?: of (?:the )?(?:test|command|failure|error))?$/iu.test(p))return true
 // A known file/runner in an ordinary inspection title is local. An
 // arbitrary post-verbal fact with extra predicate words is not.
 if(names.length&&/^(?:检查|核对|查看|查阅|读取|阅读)\s*[^,;。]+$/u.test(p)&&!/[。;，,]|(?:了|已|被|错|坏|属实|损坏|完成|不存在|发生|故障|失败|改|删|漏|藏|新增|变更)/u.test(p.replace(/(?:[A-Za-z0-9_.-]+[/\\])*[A-Za-z0-9_.-]+\.[A-Za-z0-9_-]+\b/gu,'')))return true
 return false
}
function boundedNonAssertion(s:string):boolean{
 if(/^(?:本次|当前|现有|目前|该)?(?:回执|记录|结果|证据|目前)?(?:还|仍|尚)?(?:没(?:有)?|未(?:能)?|不曾)(?:说明|表明|证实|解释|证明|确认)(?:具体的?|真正的?|实际的?|明确的?)?(?:原因|根因|起因|情况|细节|结果|什么|更多|任何信息)?$/u.test(s))return true
 if(/^(?:目前|当前|现阶段|这时候|现时|现在|暂时|现有证据)?(?:还|仍|尚|也|暂|并)?(?:说不准|讲不清|不清楚|不明确|不确定|难以确定|难以判断|无法确定|无法判断|不能确定|不能判断|不能确认|没法确定|没法判断)$/u.test(s))return true
 if(/^(?:如果|若|假如)(?:要|想|试图|需要|准备)?(?:判断|确定|查明|分析|核实|确认|解释|归因|弄清)(?:具体的?|真正的?|实际的?|本次|这次)?(?:原因|根因|起因|问题|情况|结果|是否|失败原因)$/u.test(s))return true
 if(/^(?:仍|尚|还|也|因此)?(?:需|需要|有待|缺乏|缺少|尚缺)(?:更多|进一步|充足|足够|明确|直接|具体|新的|其它|其他)?(?:证据|依据|回执|信息|记录|确认|核实|说明|检验|复核|分析|判断)(?:支持|核实|确认|才能判断)?$/u.test(s))return true
 if(/^(?:无需|不需|不必|先查|先核对)(?:修改|写入|编辑|执行|权限|结果|回执|记录|错误码)$/u.test(s))return true
 if(/^[\p{L}\p{N} ._\/\\-]{1,80}(?:仍|尚|还|暂)?(?:待核实|待核对|待确认|待核查|尚未核实|仍未核实|尚未确认|仍未确认|待判断|有待核实)$/u.test(s)&&!/(?:了|曾|已经|确实|实际|被|误|错删|毁坏|损坏|造成|导致|根源|根因|是.{1,30}(?:问题|原因)|\b(?:was|were|had|has|did)\b)/iu.test(s))return true
 if(/^(?:其余|剩余|其他)?(?:尚|仍|还)?(?:未|待)(?:确认|核实|核对|验证|复核|核)$/u.test(s))return true
 if(/^(?:示例文件|目标文件|文件|修改|改动|写入|编辑|结果|回执|记录|报告|权限错误|权限问题|权限)(?:修改|改动|写入|编辑|结果|回执)?(?:尚|仍|还)?(?:未确认|待确认|待核|待核实|待核对|待验证)$/u.test(s))return true
 if(/^(?:尚|还|仍)?未收到(?:示例文件|目标文件|文件|该文件|本次)?(?:的)?(?:修改|写入|编辑|改动)?回执$/u.test(s))return true
 if(/^(?:仍|尚|还)?(?:需|需要|待)(?:继续)?(?:核对|确认|检查|核查|复核|验证|测试)(?:(?:并|和|及)(?:补充|继续|再次)?(?:核对|确认|检查|核查|复核|验证|测试))?$/u.test(s))return true
 if(/^(?:本次|当前|目前|本轮)?(?:结果|回执|记录|进展)(?:还|仍|尚)?不能(?:算|视为|当作)(?:完成|成功|结论|最终结果)$/u.test(s))return true
 const c=s.trim()
 if(!c)return true
 if(/^(?:(?:仍|尚|暂|还)?(?:未确认|未报告|未修复|未恢复|未核实|未确认|未报告统计|尚无成功读取回执|无成功读取回执)|(?:\d{1,6}|[一二两三四五六七八九十]+)?\s*(?:项|条|次|个)?\s*(?:测试|用例|断言|命令|失败|通过|结果|错误|问题|原因|因素|数|总数|统计|数量|详情)+(?:仍|尚|还|暂)?(?:未知|未明|待核对|待核实|待判断|未核实|未确认|不明|不明确)|(?:未报告|尚无)(?:测试|失败|通过|用例)?(?:统计|总数|数量)|(?:目前|尚|仍|还)?(?:未知|未明|不清楚|待确认|待核实)|(?:报错信息|测试失败|失败信息|错误|故障)(?:尚|仍|还)?未(?:修复|恢复)|尚无成功读取回执)$/u.test(c))return true

 if(nonDiagnostic(c)||c.endsWith('?')&&openQuestion(c))return true
 if(/^(?:[〈〔]待答问题[〉〕])(?:仍|只是|还|仍然|也|本来|是|只是|只在|仍是|不是|待)?(?:个|一个)?(?:问题|疑问|待核实的问题|待答的问题|未确认|待核实|待查|讨论中的问题|不是结论)?$|^(?:不是|并非)(?:结论|事实|证据|结果|已证实的解释)$/u.test(c))return true
 if(/^(?:本轮|本次|有关|当前)?(?:讨论的是|讨论|询问的是|核实的是|关注的是|提到|记录|问题是)\s*[〈〔]待答问题[〉〕]$/u.test(c))return true
 if(!positiveInside.test(c)){
  const q=/(?:是否|能否|有无|是不是|为何|为什么|何时|是否还|会不会|需不需要|\bwhether\b|\bwhat went wrong\b|\bwhy\b)/iu.test(c)
  if(q&&(/^(?:仍需|尚待|需要|要|还要|待|正在|继续|计划|先|拟|核对|验证|检查|查明|判断|确认|询问|先确认|仍需确认|目标是|问题是|仍需核实|还需核对|\b(?:check|checking|investigate|need to|we (?:need to|must))\b)/iu.test(c)||pendingQualification.test(c)||qualifiedTail.test(c)))return true
  if(/^(?:(?:仍|尚|还|目前|当前|暂|已|仍然|还需|等待|未见|没有|尚无|暂无|未收到|等待|待|继续|需|需要|有待|尚待|尚未|仍未|未|不能|无法|尚不能|尚未能|不宜|仍无法|仅凭)\s*)+(?:继续)?(?:确认|核实|核查|核对|复测|验证|测试|修复|恢复|排查|核验|处理|查看|报告|判断|了解|得到|获得|看到|下一轮)(?:了)?(?:本次|当前|该|失败|错误|原因|现有|测试|用例|命令|结果|回执|问题|详情|授权|用户|后续|成功|读取|访问|情况|统计|总数|数量|通过数|失败数|证据|动作|操作|下一步|记录|答复|结论|明确|恢复|修复|确认|核对|相关|是否|风险|事项|响应|步骤|\s)+$/u.test(c))return true
  if(/^(?:(?:仍|尚|还|暂|目前|当前)?(?:未(?:能|见)?|不曾|没有|尚无|暂无))(?:报告|得到|收到|获得)?(?:测试|验证|用例|断言|命令|失败|通过|结果|后续|成功|恢复|修复|回执|记录|证据|结论|确认|统计|总数|数量|修复结果|读取成功|复测|执行|修改|修复)+$/u.test(c))return true
  if(/^(?:(?:失败|错误|故障|测试|验证|命令|原因|结果|详情|情况|状态|回执|后续|范围|结论|记录|统计|数据|用例|通过数|失败数|数量|总数|具体|本次|本轮|真实|实际|是否|影响|待处理|未完成|部分|剩余|其他|没有|与|和|的|\s)+)(?:仍|尚|还|暂)?(?:未核实|待核实|待确认|待判断|待核查|待核对|未知|未明|不明|不清楚|不确定|未确认|没有定论|尚无定论|仍在调查|仍需复核)$/u.test(c))return true
  if(/^(?:the |this |current )?(?:cause|reason|test count|test case count|failure count|result|outcome|details?) (?:is |are |remains? )?(?:unknown|not known|not confirmed|unconfirmed|unclear|not established)$/iu.test(c))return true
  if(/^(?:no further |no |not yet |still )?(?:verification|test results?|successful (?:read|retry)|recovery(?: evidence| receipt)?|failure count|confirmation|reported test totals)(?: (?:recorded|reported|received|confirmed|known|available))?$/iu.test(c))return true
 }
 return false
}

// Receipt ≠ real-world outcome. The predicate class below concerns externally
// consequential assertions, regardless of whether the action that produced a
// summary succeeded, failed, or only read a document. A file/command name out
// of context is not a person, payment, event or commitment.
const materialNumber='(?:\\d{1,8}(?:[.,]\\d{1,4})?|[零一二两三四五六七八九十百千万几数多]+)'
const personQuantity=new RegExp(materialNumber+'\\s*(?:人次|人|名|位|席|户|家)(?!件|条|文件|文档|记录)','u')
const affectedQuantity=/(?:出席|到场|签到|参会|参加|报名|值班|排班|预约|入住|到访|签收|确认|应答|参与|在场)(?:者|人员|员工|人数|总人数|数量|名额|席位|人次)(?:为|是|有|共|共有|达到|已(?:经)?确定|已(?:经)?确认|[:：=]|\s*\d)|(?:实际|已确认|已到场|确认|出席|报名|签收|成交)(?:人数|数量|名额|席位|金额|总额)/u
const participantOutcome=/(?:出席|到场|参会|参加(?:会议|活动|培训|演出|聚会)?|出勤|签到|报到|报名|排班|值班|到岗|到访|赴约|应邀|入场|赴会|赴.*?约|抵达|入住|已报名|到齐|同意(?:了)?(?:参加|出席|换班|参会|到场)|确认参加)/u
const commitmentOutcome=/(?:确认|核实|证实|承诺|答应|同意|应允|决定|答复)(?:了)?\s*(?:已经|已|都|将|会|愿意|可以|能|一定|按时|全部|均)?\s*(?:出席|到场|参会|参加(?:会议|活动|培训|演出|聚会)?|出勤|签到|报到|报名|到岗|到访|排班|值班|赴约|入场|赴会|换班|付款|退款|支付|下单|接受(?:订单|报价|请求)|订单|预约|预订|报名名单|参加名单|出席名单|排班名单|交易|付款|退款|合同|协议|报价|接单|交付|签收|发货|预约|预订|签字|签约|签署|交易|交接)|(?:出席|到场|参会|报名|排班|值班|赴约|预约|预订|签收|付款|接单|发货|签署)(?:安排|人员|名单|事项|人数|名额|请求|订单|状态)?(?:已(?:经)?|均已|都已|全部|全部已|全部都已|实际|正式)(?:确认|完成|生效|确定|获准|通过|落实|办妥|就绪)/u
const materialObject=/(?:通知|邀请|公告|邮件|短信|消息|合同|协议|订单|行动项|待办项|责任人|负责人|交付日期|订金|定金|押金|押款|付款|款项|资金|账款|账单|发票|交易|支付|汇款|转账|退款|收款|费用|预订|预约|席位|票券|门票|房间|报价|供货|出货|发货|快递|货款|包裹|物品|货物|签收|签约|签署|交货|交付|清单|申请|工单|登记|排班|名额|人员名单|交接|签发|出票|送达|公开发布|公示|发布|对外发送)/u
const materialCompletion=/(?:已(?:经)?|确已|业已|都已|均已|已经全部|已全部|全部|顺利|正式|成功|实际|确定|已经确认|确认)(?:被|将|把)?(?:安排|预约|预订|报名|签收|签署|签发|签约|付款|付清|支付|收款|退款|到账|入账|汇款|转账|成交|下单|接单|接受|交货|发货|出货|送达|交接|交付|发送|发出|发给|通知|告知|发布|公示|办结|完成|生效|取消|撤销|撤单|登记|兑现|兑付|汇入|开出|寄出|寄给|锁定|选定)|(?:已(?:经)?|都已|均已|全部|正式|成功|实际)?(?:到账|收讫|付清|售罄|签收|签约|签署|成交|生效|缴清|结清|办妥|办结|交割|已发出|已发送|已发布|已交付)(?:了|完毕)?$/u
const actualDecision=/(?:最低|最优|最终|唯一)(?:的)?(?:报价|价格|供应商|承运商|中标方|承办方|成交价)(?:已(?:经)?|现在|最终)?(?:确认|确定|锁定|选定|敲定|选出|给出|生效)|(?:报价|价格|采购|供货|招标)(?:已(?:经)?|实际|最终)?(?:选定|确定|敲定|锁定)(?:最低|最优|最终|唯一|required)?|(?:中标|成交)(?:方|价|结果|人选)?(?:已|已經|已经)?(?:确认|确定|敲定)/u
const externalActorMarker=/(?:第三方|外部人员|对方|用户|有人|某人|某方|本人|工作人员|员工|人员|成员|代表|参会者|参与者|嘉宾|访客|客户|供应方|机构|团队|公司|(?:\p{Script=Han}{1,10})(?:员|者|人|方))\s*(?:都|均|已经|已|刚刚|确实|实际|正式|已亲自)?/u
const assertedAspect=/(?:已经|已|确已|业已|都已|均已|全都|全部|实际|正式|确实|已经确认|已确认|确认了|承诺|答应|完成|成功|落实|已到|已来|真是|真实)/u
const externalActWithCount=new RegExp('(?:第三方|对方|有人|某人|某方|外部人员|[^,;。!?]{1,18}(?:员|者|人|方))\\s*(?:已经|已|都|均|错|误|故意|擅自|亲自|手动)?(?:删除|删|改动|修改|改写|更改|撤回|撤销|丢失|漏掉|漏报|多收|少收|增加|减少|损坏|破坏|清空|作废)(?:了|过)?\\s*'+materialNumber+'\\s*(?:页|项|个|份|笔|条|件|张|处|套)','u')
const englishMaterial=/(?:\b(?:confirm(?:ed|s)?|agree(?:d|s)?|promise(?:d|s)?|commit(?:ted|s)?|accept(?:ed|s)?|approved?|signed)\b.{0,70}\b(?:attend(?:ance|ing|ed)?|be there|show up|participat(?:e|ion|ing|ed)|bookings?|reservations?|appointments?|payments?|refunds?|deliver(?:y|ies)|orders?|contracts?|quotes?|shifts?|schedules?|rosters?)\b|\b(?:attend(?:ance|ees?)|headcount|participant count|staff count|bookings?|reservations?|appointments?|payments?|refunds?|orders?|contracts?|invoices?|notices?|messages?|invitations?|shipments?|deliver(?:y|ies)|transactions?|settlements?|tickets?|deposits?|balances?|quotes?|rosters?|shifts?)\b.{0,65}\b(?:confirmed|signed|paid|settled|received|refunded|sent|delivered|cancelled|canceled|accepted|booked|reserved|finalized|finalised|processed|published|completed|approved|arrived|totaled|totals?|stands at)\b|\b(?:paid|refunded|sent|delivered|booked|reserved|published|finalized|finalised|signed|accepted|notified|cancelled|canceled|charged|settled|transferred|issued)\b.{0,48}\b(?:payments?|refunds?|invoices?|orders?|contracts?|notices?|messages?|invitations?|shipments?|customers?|vendors?|suppliers?|bookings?|reservations?|tickets?|deposits?|amounts?|staff|participants?|attendees?)\b|\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|several|all|both)\s+(?:\w+\s+){0,2}(?:people|persons|staff|members|participants?|attendees?|employees?|volunteers?|guests?|ushers?|customers?|suppliers?)\b.{0,60}\b(?:confirm(?:ed|s)?|attend(?:ed|s|ing)?|arrived|showed up|signed|agreed|paid|accepted|received|will attend|have arrived|are present)\b)/iu
// Logistics and physical custody are materially consequential at intermediate
// checkpoints too, not only at final signature/payment. Recognize a physical
// object/quantity + transport predicate + destination or completed aggregate.
// This is not a generic rule about reaching a code branch, file path or limit.
const physicalQuantity=new RegExp(materialNumber+'\\s*(?:箱|包|袋|批|件|份|盒|台|套|车|柜|托盘|票|单|桶|捆)','u')
const physicalGoods=/(?:货物|货件|包裹|快件|运单|物资|托盘|货箱|集装箱|资料箱|箱装|箱件|运送|运输|物流|配送|寄件|寄送|货车|收件人|收货人|[A-Za-z\d一二三四五六七八九十]+箱|[一二两三四五六七八九十百千]+(?:箱|包|袋|批)资料)/u
const transportEndpoint=/(?:转运站|中转站|转运点|中转点|分拨中心|集散中心|物流中心|收货点|交货点|交接点|配送点|收件人处|收货人处|仓库|货站|港口|网点|目的地|交接处|收货地址|指定地点)/u
const transportOutcome=/(?:到达|抵达|运抵|运到|送到|送抵|已到|到站|进站|到货|入库|出库|交接|转交|交运|送达|签收|收货|收齐|到齐|入站|离站|到转运站|到中转站|到仓库|进仓|到运转点|到货站|运至|送至|抵站|已抵)/u
const transportAggregate=/(?:所有|全部|全体|整批|全批|悉数|全数|均|都|全都|一并|一共|共计|合计|到齐|收齐|无一遗漏|各箱|两箱|各件)/u
function physicalTransitClaim(c:string):boolean{
 if(/\b(?:all|both|every|each|\d+|one|two|three|four|five|six|seven|eight|nine|ten|several)\s+(?:\w+\s+){0,3}(?:boxes|crates|parcels|shipments|consignments|packages|pallets|cartons|cargos?|goods)\b.{0,70}\b(?:arrived|reached|received|delivered|signed for|checked in|unloaded|entered|dispatched|arrived at|made it to|are at|reached the depot)\b/iu.test(c))return true
 if(/\b(?:box|crate|parcel|shipment|consignment|package|pallet|carton)\s+[A-Za-z0-9-]{1,24}\b.{0,35}\b(?:arrived|reached|delivered|signed for|checked in|entered|dispatched)\b/iu.test(c))return true
 if(!transportOutcome.test(c))return false
 const physical=physicalGoods.test(c),endpoint=transportEndpoint.test(c),q=physicalQuantity.test(c)||transportAggregate.test(c)
 // A real identified container may have its own completion receipt too.
 if(!physical&&/(?:Git\s*仓库|代码仓库|软件仓库|版本库|构建产物|代码文件|程序分支|计算分支|本地输出目录|阈值|计算结果)/iu.test(c))return false
 return (physical&&(q||assertedAspect.test(c)||/(?:[A-Za-z\d一二三四五六七八九十]+箱)\s*(?:到站|到达|抵达|送达|签收|入库)/u.test(c)))||(endpoint&&(physical||q))
}

function materialExternalClaim(s:string):boolean{
 if(physicalTransitClaim(expressionText(s)))return true
 const c=expressionText(s)
 if(!c)return false
 // A source can report an external decision but it cannot be its authority.
 // The check applies to negated/hypothetical shapes too; their assertion
 // strength is handled separately so absence of evidence stays readable.
 if(/(?:最终|实际|全部|全包|合计|总计|结算|成交)(?:的)?(?:总价|报价|金额|价格|费用|成本|款项)(?:为|是|共|已(?:经)?确定|已(?:经)?确认|[:：=]|\s*\d)|(?:总价|总费用|总金额|总成本|最终价)(?:为|是|共|已(?:经)?确定|已(?:经)?确认|[:：=]|\s*\d)/u.test(c))return true
 if(/(?:负责人|责任人|交付时间|交付日期|负责人和日期|人员名单)(?:和|与|及|、|以及|姓名|日期|时间|名单|\s)*(?:均|都|全部|已|已(?:经)?|均已|都已|已经|正式|实际)*(?:确认|确定|敲定|落实|分配)(?:了|完毕)?$/u.test(c)&&!/(?:核对|询问|计划|准备|待确认)$/u.test(c))return true
 if(commitmentOutcome.test(c)||actualDecision.test(c)||affectedQuantity.test(c)||englishMaterial.test(c)||externalActWithCount.test(c))return true
 if(participantOutcome.test(c)&&(personQuantity.test(c)||affectedQuantity.test(c)||assertedAspect.test(c)&&externalActorMarker.test(c)))return true
 if(personQuantity.test(c)&&/(?:实到|实际到场|到场|已到|来了|来了共|参加|报名|已确认|同意|答应|出席|排班|值班|在场|入场|参与|已到齐|全部到齐|已签|已付|签收|确认参加|决定接受|确认|承诺|同意|答应|签字|签署)/u.test(c))return true
 if(/(?:全员|所有人|全体(?:人员)?|大家|双方|各方|[^,;。!?]{1,25}(?:人员|员|代表|成员|值班|员工|客户|人|方|者))(?:都|均|全|已经|已|全部|已(?:经)?全部|都已|均已|正式|实际|已确认){1,6}(?:确认|答应|同意|承诺|签字|签署|接单|接受|领取|签到|到岗|出席|到场)(?:了|完毕|就绪)?$/u.test(c)&&!/(?:调用方|读写方|实现方|函数|接口|代码|程序|模块|测试|验证|配置|文件|字段|命令|工具)(?:已|都|均|实际|正式)?/u.test(c))return true
 if(/(?:名单|人员|名额|排班|出席|到场|报名|预订|预约|交付日期|负责人)(?:安排|总数|人数|状态|确认)?(?:已(?:经)?|都已|均已|全部|正式)(?:定下|定了|确定|锁定|敲定|落实|办妥|安排妥|核实|确认)$/u.test(c))return true
 if(materialObject.test(c)&&materialCompletion.test(c))return true
 // Explicit aggregate status of named external participants rather than a
 // count of code files or test assertions.
 if(/(?:已(?:经)?|确认)(?:收到|获得|取得|收齐)(?:了)?[^,;。!?]{0,28}(?:人员|人|名|位|客户|员工|参会者|参加者|对方|商家|供应商)(?:的)?(?:确认|同意|答复|回执|批准|签署|付款|签收)/u.test(c))return true
 return false
}
// A narrow epistemic/prospective frame can govern an entire external
// proposition. An independent contrast or an embedded new outcome cannot
// inherit that frame. Not claiming to know a person's confirmation is not
// a new claim that the person affirmatively declined.
const externalIndependent=/\s*(?:但是|然而|不过|可是|而是|却|事实上|实际上|实则|同时|另有|另外|此外|并且|接着|随后|之后又|\b(?:but|however|nevertheless|nonetheless|whereas|and yet|in fact|then)\b|\band\b(?=\s+(?:the|this|that|we|he|she|they|it|a|all|another)\b))\s*/iu
function externalNonAssertion(s:string):boolean{
 const c=s.trim()
 if(!c)return true
 const parts=c.split(externalIndependent).filter(Boolean)
 if(parts.length>1)return parts.every(v=>!materialExternalClaim(v)||externalNonAssertion(v))
 if(/(?:难道|岂非|岂不|不是(?:说)?[^,;。]{1,80}吗|毋庸置疑|无可否认|显然|事实是|答案是|结论是|cannot deny|obviously|in reality)/iu.test(c))return false
 if(/^(?:(?:目前|现在|暂时|仍|尚|还|并)\s*)*(?:尚未|还未|仍未|未能|未曾|未|没有)(?:独立|实际|进一步|直接)?(?:核实|确认|查明|判断|证实|确定)[^,;。!?]{1,95}(?:是否|能否|有没有|有无|谁|几人|几位)[^,;。!?]{1,95}$/u.test(c)&&!/(?:实际已经|结论|证实了|已实际|确已)/u.test(c))return true
 if(nonDiagnostic(c))return true
 if(c.endsWith('?')&&openQuestion(c))return true
 if(/^(?:(?:本次|当前|目前|尚|仍|还|暂|只|仅|先|接下来|下一步|需要|需|待|等待|计划|准备|拟|正在|继续|尝试|要|希望|用户(?:希望|要求))\s*)*(?:核对|核查|核实|调查|查看|查明|确定|判断|确认|询问|查询|验证|统计|了解|检查|比较)\s*(?:是否|能否|有没有|有无|多少|几(?:位|名|人)?|谁|哪些|何时|具体(?:的)?)/u.test(c))return true
 if(/^(?:(?:本次|当前|目前|尚|仍|还|暂|只|仅|现在|接下来|下一步)\s*)*(?:是否|能否|有无|有没有|谁|多少人|几位|几名|哪些人)[^,;。!?]{1,100}$/u.test(c)&&!positiveInside.test(c))return true
 if(/^(?:(?:尚|仍|目前|当前|还|暂|尚且|现阶段|现在)\s*)*(?:尚无|未见|没有|暂无|未收到|未获得|尚未收到|未取得|不掌握)(?:任何|足够|充分|确凿|直接|有关)?[^,;。!?]{0,75}(?:的)?(?:证据|记录|确认信息|确认回执|确认名单|回复|结果|通知记录|支付回执|交易回执)(?:可用于判断|支持|证明|确认)?$/u.test(c))return true
 if(/^(?:(?:本次|当前|目前|尚|仍|还|暂|这次|此时|现阶段|现在)\s*)*(?:无法|不能|难以|不宜|不应|不能据此|尚不能|未能|没法|还不能|还无法)(?:据此|由此|单凭(?:资料|记录|回执|结果|公告)|从(?:此|这份|当前)?(?:资料|记录|回执|公告))?\s*(?:核实|确定|认定|确认|证明|判断|查明|推断|证实|断定|说明)[^,;。!?]{1,120}$/u.test(c))return true
 if(/^(?:等待|待|需要|仍需|尚待|还需|准备|计划|下一步|将|再)(?:\s*[^,;。!?]{0,54})(?:核实|确认|核对|询问|查清|取得|收集|收到|了解|查询|统计|安排|联系|征求)(?:\s*[^,;。!?]{0,50})$/u.test(c)&&!/(?:已经|确已|都已|均已|成功|已付款|已确认|已完成|已发出|已发送|确实|实际|正式)/u.test(c))return true
 if(/(?:情况|人数|名单|结果|状态|事项|记录|是否[^,;。!?]{1,55})(?:目前|当前|尚|仍|还|暂|暂时)?(?:待核实|待确认|待核对|尚未核实|未核实|尚未确认|未确认|需核实|需确认|需核对|不清楚|不确定|未知|待查|尚无定论)$/u.test(c)&&!/(?:都已|均已|已经证实|已实际|事实是|结论是|确已|全部已|成功|属实)/u.test(c))return true
 if(/^(?:(?:currently|still|we|it|there|the evidence|this record|the records)\s+)*(?:(?:cannot|can['’]t|could not|do not|does not|did not|have not|has not|not yet)\s+(?:confirm|verify|establish|show|determine|know|prove)|(?:no|not enough|insufficient)\s+(?:evidence|records?|confirmation|receipt)(?:\s+(?:of|that|for|to|showing|confirming))?|(?:need to|must|still need to|waiting to)\s+(?:check|confirm|verify|determine|ask)|(?:whether|how many|which|who)\b).+$/iu.test(c))return true
 return false
}
function sourceStatementKey(s:string):string{
 return statementKey(expressionText(s).replace(/\s+/gu,' ').trim())
}
/** This is syntactic attribution to a file, not any claim which mentions
 * a filename. A direct quotation/record claim about that file must have
 * the original source proof, including any stated limitations. */
function explicitReadAttribution(s:string):boolean{
 const file='(?:["“「『\x60])?(?:[A-Za-z0-9_.\\p{L}/\\\\-]+\\.[A-Za-z][A-Za-z0-9_-]{0,12})(?:["”」』\x60])?'
 return new RegExp('^(?:(?:据|按|根据|依照)\\s*'+file+'\\s*(?:的)?(?:原文|记载|记录|说明|报告|内容|所述|所载|所示|显示)\\s*[:,]?|'+file+'\\s*(?:原文|文档|文件|公告|名单|记录)?\\s*(?:记载|记录|载明|说明|报告|显示|提到|写道|写明|称)\\s*[:,]?|according to\\s+(?:the\\s+file\\s+)?'+file+'\\s*,|'+file+'\\s+(?:states?|records?|reports?|lists?|says?)\\s*[:,]?)','iu').test(s)
}
/** Match explicit path attribution and a *complete* bounded original read
 * text. Never match just words, numbers, a path in a command, a task goal,
 * an older/sibling action, or a partial snippet. Repeated/conflicting records
 * of the same path and ambiguous basenames are not disambiguated by guess. */
function materialReadAttribution(line:string,f:GenerationFactScope):boolean{
 const records=(f.publicReadSources??[]).filter(s=>s.returned===true&&Number.isSafeInteger(s.callSeq)&&Number.isSafeInteger(s.resultSeq)&&s.resultSeq>s.callSeq)
 if(!records.length)return false
 const targets=[...new Set(records.map(r=>normPath(r.target)))]
 for(const target of targets){
  const base=target.split('/').at(-1)!,aliases=base===target||targets.filter(t=>t.split('/').at(-1)===base).length!==1?[target]:[target,base]
  for(const name of aliases){
   const n=escapeRegex(name),literal='(?:'+n+'|["“「『\x60]'+n+'["”」』\x60])'
   const intro=new RegExp('^(?:(?:据|按|根据|依照)\\s*'+literal+'\\s*(?:(?:的)?(?:原文|记载|记录|说明|报告|内容|所述|所载|所示|显示)\\s*[:,]?|[:,])|'+literal+'\\s*(?:原文|文档|文件|公告|名单|记录)?\\s*(?:记载|记录|载明|说明|报告|显示|提到|写道|写明|称)\\s*[:,]?|according to\\s+(?:the\\s+file\\s+)?'+literal+'\\s*,|'+literal+'\\s+(?:states?|records?|reports?|lists?|says?)\\s*[:,]?)\\s*','iu').exec(line)
   if(!intro||!intro[0].includes(name))continue
   const claim=sourceStatementKey(deQuote(line.slice(intro[0].length)))
   const evidence=records.filter(r=>normPath(r.target)===target)
   const distinct=[...new Set(evidence.map(r=>sourceStatementKey(r.statement)))]
   return distinct.length===1&&distinct[0]===claim
  }
 }
 return false
}

// A claim about a missing record is different from an actual event.
// Accept only an independently scoped, unchanged subject and a complete
// negative source sentence. A number, different scope or mixed assertion
// must still pass the existing external-claim checks.
function sameMissingRecord(clause:string,notes:readonly string[]){
 const subject=/^([A-Za-z\p{Script=Han}]{2,18}?)(?:尚未|仍未|未|没有|还没有)记录$/u.exec(clause)?.[1]
 if(!subject||/(?:已|完成|成功|确认|发生|确定|实际已|以及|并且|但|仍|才|未|没有|交付了)/u.test(subject))return false
 return notes.some(n=>{
  const m=/^([A-Za-z\p{Script=Han}]{2,20}?)(?:尚未|仍未|未|没有|还没有)记录$/u.exec(n)
  return !!m&&(m[1]===subject)
 })
}
// A later task (e.g. checking availability) cannot turn an already made
// choice back into a pending decision. Require the SAME explicit object.
// This veto never grants permission to state a decision, or changes its role.
function reversedChoice(text:string,source:string|undefined){
 if(!source||source.length>432||!/(?:再定|待定|尚未决定|尚未确定|还没决定|再决定|再确定)/iu.test(text))return false
 const objects=source.matchAll(/(?:^|[。，；！,;]|我们|我)(?:已经|已|最终)?(?:决定(?:改用|采用|选用)|选定了?|确定采用)([\p{L}\p{N} _-]{2,32})(?=[。，；！,;]|$)/gu)
 for(const [,name] of objects){
  const target=name.trim()
  if(target.length<2)continue
  for(const sentence of text.split(/[。，；！？,;!?]/u)){
   const left=sentence.indexOf(target)
   if(left<0)continue
   const before=sentence.slice(0,left).trim(),after=sentence.slice(left+target.length).trim()
   if(/(?:再定|再决定|再确定|尚未决定|还没决定|尚未确定)(?:是否)?(?:改用|采用|选用)?$/u.test(before)&&!after)return true
   if(/^(?:仍|还)?(?:待定|尚未决定|尚未确定|还没决定)$/u.test(after))return true
  }
 }
 return false
}
/** Per-action, per-clause causal/purpose licensing shared by fresh and cached output.
 * A later object complement must retain at least one receipt in common with the
 * diagnostic it specifies. Neither the task goal nor an unrelated receipt supplies it. */
export function unsupportedExplanation(raw:string,f:GenerationFactScope):boolean{
 if(reversedChoice(raw,f.publicPurpose))return true
 const notes=explanationSentences(f.publicPurpose??'').map(n=>n.replace(/^(?:公开说明|公开记录|公开报告|公开进展|public (?:note|statement|record)):\s*/iu,''))
 const strict=boundedFailureScope(f)
 // A complete exact read citation may itself contain semicolons. Validate the
 // entire attribution before dividing clauses; an added outside proposition
 // makes the exact match fail, so it cannot inherit this evidence.
 if(materialReadAttribution(expressionText(raw),f))return false
 let active:readonly string[]|undefined,anchor=''
 for(const line of explanationSentences(raw)){
  const exactReadClaim=materialReadAttribution(line,f)
  if(exactReadClaim&&(materialExternalClaim(line)||explicitReadAttribution(line))){active=undefined;anchor='';continue}
  if(explicitReadAttribution(line))return true
  const stated=reportIntro.exec(line)
  if(stated){
   const rest=line.slice(stated[0].length),claim=statementKey(deQuote(rest))
   if(notes.includes(claim)){active=undefined;anchor='';continue}
   if(strict||hasCause(rest)||goalLink.test(rest)||diagnosticObject.test(rest)||materialExternalClaim(rest)||paths(rest).length&&namedProblem.test(rest))return true
  }
  if(goalLink.test(line)&&!hasCause(line)&&notes.includes(line)){active=undefined;anchor='';continue}
  const parts=maskMentionedQuestions(line).split(joiners).map(v=>v.trim()).filter(Boolean)
  for(let i=0;i<parts.length;i++){
   let c=parts[i]
   const cause=hasCause(c),goal=goalLink.test(c)
   const material=materialExternalClaim(c)
   if(material&&!externalNonAssertion(c)&&!sameMissingRecord(c,notes))return true
   const namedProblemHere=paths(c).length>0&&namedProblem.test(c)
   const bareReadCode=/\b(?:ENOENT|EACCES|EPERM)\b/iu.test(c)&&!/(?:缺失|缺少|被拒|权限不足|找不到|\bmissing|denied\b)/iu.test(c)
   // A few historical callers pass only a bare knownErrorCodes list. Keep its
   // old raw-code reporting contract, never let it license a cause or specific
   // object complement. Real replay always provides the per-action receipt envelope.
   const envelope=f.checks!==undefined||f.operationCount!==undefined||'fileErrors' in f
   // Reading a manual before describing an enum/code field does not say the
   // manual itself failed with that code. Match this discourse boundary only;
   // a following real error, cause or named object is checked independently.
   const codeDiscussion=bareReadCode&&/^(?:查看|查阅|翻阅|阅读|参阅|参考)\s*[^,;。]{1,85}(?:后|之后|以后)(?:确认|了解到|核对|可见|发现)?(?:返回的|所述|文档中的|文档所列)?\s*(?:code|errno|errorCode|错误码)\s*字段(?:值)?(?:为|是|[:=])\s*(?:EACCES|ENOENT|EPERM)$/iu.test(c)
   const searchObservation=f.searchObservation==='empty'&&/^(?:搜索|检索|查询)(?:结果|命令|操作)?(?:返回|显示|报告)?(?:没有|没|未)(?:找到|发现)(?:匹配|结果|条目|命中|相关记录)(?:项|条目)?$/u.test(c)
   if(searchObservation)continue
   const object=diagnosticObject.test(c)||!codeDiscussion&&(receiptObjectAssertion(c)||namedProblemHere)&&(!bareReadCode||envelope||!!active)
   const explicitRead=paths(c).length>0&&/^(?:(?:第二次|第[一二三四五六七八九十]+次|再次|本次|这次)\s*)?(?:读取|打开)\s*[^,;。]+(?:仍|再次)?(?:返回|报出|报错|失败|被拒(?:绝)?|权限不足)/u.test(c)
   const named=explicitRead||runnerSubject.test(c)||verifySubject.test(c)&&paths(c).length>0&&!object
   if(!cause&&!goal&&!object){
    const next=parts[i+1]
    if(strict&&isSubstantive(c)&&!notes.some(n=>n===c||parts.some(x=>goalLink.test(x)&&licensedPurpose(x,parts,notes))&&n.split(',').some(v=>actionForm(v)===actionForm(c)))&&!boundedNonAssertion(c)&&!nativeFactualShape(c,f)&&!(/^仅凭(?:现有|当前|本次|这次|此次|目前)?(?:证据|结果|失败|记录|回执|退出码|命令回执)$/u.test(c)&&next&&nonDiagnostic(next))&&!(/^(?:是否|能否|有无|会不会|要不要)[^,;。!?]{1,100}$/u.test(c)&&next&&boundedNonAssertion(next)&&!positiveInside.test(c)))return true
    if((named||verifySubject.test(c)||/构建|命令|进程|退出码|\b(?:command|build|runner|exit code)\b/iu.test(c))&&outcomeWords.test(c)){anchor=c;active=undefined}
    continue
   }
   if(nonDiagnostic(c))continue
   if(goal){if(!licensedPurpose(c,parts,notes))return true;if(!cause&&!object)continue}
   // Because-clause and its effect can be separated by a comma in either order.
   // Submit the whole relationship; do not turn the first fragment into a free fact.
   if(/^(?:由于|因为|因(?!此|而|果|素)|缘于|\bbecause\b|\bdue to\b)/iu.test(c)&&!verifySubject.test(c)){
    const next=parts[i+1],prior=parts[i-1]
    if(next&&verifySubject.test(next)&&outcomeWords.test(next)&&!nonDiagnostic(next)){c+=', '+next;i++}
    else if(prior&&verifySubject.test(prior)&&outcomeWords.test(prior)&&!nonDiagnostic(prior)){c=prior+', '+c}
   }
   if((named&&!diagnosticObject.test(c))||explicitRead){active=undefined;anchor=''}
   const statement=anchor&&!named?anchor+', '+c:c
   const witnesses=receiptCauseWitnesses(statement,f)
   // An unrecognized verdict never inherits authorization from a previous true sentence.
   active=active?active.filter(k=>witnesses.includes(k)):witnesses
   if(!active.length)return true
   if(named)anchor='' // active already contains this exact receipt/runner identity
  }
 }
  return false
}

/** FIX14 strict-P028 fallback for natural restatement of published data. A
 * sentence need not quote publicPurpose verbatim when every number is grounded
 * there and it makes no causal, purpose, write, recovery, verification,
 * approval or success claim. Those stronger gates still run independently. */
function supportedPublicRestatement(text:string,f:GenerationFactScope):boolean{
  const source=f.publicPurpose??''
  const norm=(s:string)=>s.normalize('NFKC').replace(/\s+/gu,'')
  const t=norm(text),src=norm(source)
  if(!t)return false
  // A failed operation with an explicitly unresolved recovery question is a
  // safe restatement even without a verbatim source sentence.
  if(f.failed===true&&/(?:失败|报错|错误|被拒|拒绝|无法|超时|异常|E_[A-Z_]+)/u.test(t)&&
     /(?:待核实|待确认|未确认|尚未恢复|仍未恢复|是否恢复|是否已恢复|仍待)/u.test(t)&&
     !/(?:已恢复|已经恢复|已修复|已经修复|已解决|已经解决|恢复正常|可以正常|已通过|成功|已修改|已写入|已更新)/u.test(t))return true
  if(!src)return false
  if(/(?:因为|由于|导致|造成|归因|根因|原因|为了|目的|以便|走错|走偏|绕路|证伪|不成立|假设|修复|恢复|已解决|已修复|成功|通过|已完成|批准|授权|允许|写入|修改|改动|更新|删除|保存|创建|生成文件|测试通过|验证通过)/u.test(t))return false
  // A condensed "not recorded / not yet" statement must not inherit a source
  // that publicly confirms or delivers the thing.
  if(/(?:未|没有|不能|无法|尚未|待核实|待确认)/u.test(t)&&/(?:已确认|已恢复|已修复|已通过|已完成|已解决|已记录|已送达|可以正常)/u.test(src))return false
  const nums=[...t.matchAll(/\d+(?:\.\d+)?/gu)].map(m=>m[0])
  if(nums.some(n=>!src.includes(n)))return false
  const cleaned=t.replace(/[\s\p{P}\p{S}]/gu,''),srcClean=src.replace(/[\s\p{P}\p{S}]/gu,'')
  if(nums.length)return true
  const grams:string[]=[]
  for(let i=0;i+3<cleaned.length;i++)grams.push(cleaned.slice(i,i+4))
  if(!grams.length)return cleaned.length>=4&&srcClean.includes(cleaned)
  return grams.filter(g=>srcClean.includes(g)).length/grams.length>=0.6
}

export function qualityText(value:unknown,limit:number,scope:GenerationFactScope,allowedIds:Set<string>,options?:{allowBusinessExclusions?:boolean}):{text?:string;issue?:ProseIssue}{
  if(typeof value!=='string'||value.length>8192)return {issue:'shape'}
  if(privateProse(value))return {issue:'internal-field-leak'}
  const raw=redactSecrets(value).replace(/\s+/gu,' ').trim()
  if(!raw)return {}
  if(contradictsConfirmedWrite(raw,scope))return {issue:'contradicted-write'}
  if (/^(?:本轮|轮次)?结束不(?:代表|等于)全部(?:完成|成功)[。！]?$/u.test(raw)) return {issue:'echo'}
  // An unanswered hypothetical is not evidence of a new deliverable.
  const hypothetical = /(?:未确认|尚不清楚|不确定|尚未确认|待核实)是否([^，。；！？]{2,48})/u.exec(raw)
  if(hypothetical && !(scope.publicTaskContext ?? scope.publicPurpose)?.includes(hypothetical[1]))return {issue:'unsupported-purpose'}
  if(speculativeNarration(raw))return {issue:'unsupported-purpose'}
  // Only attribute an explicit purpose to the action that publicly stated it.
  for(const [,purpose] of raw.matchAll(/(?:^|[，。；、])\s*为了([^，。；！？]{2,48})[，。；！？]/gu)){
    if(!scope.publicPurpose?.includes(purpose.trim()))return {issue:'unsupported-purpose'}
  }
  if(proseLooksInternalLeak(raw))return {issue:'internal-field-leak'}
  // Field-only placeholders ("pending", "result", "background") are not prose.
  if(/^(?:pending|result|background|outcome|status|returned|thinking|unknown|failed|success|unclassified|partial)$/i.test(raw.replace(/[。.!！?？\s"'“”`]/g,'')))return {issue:'echo'}
  // Command-count claims are validated per category across the whole field before
  // clause-level checks ("N 条命令中 M 条失败、其余 K 条退出码 0、另有超时/后台/取消").
  const commandIssue=commandCountIssue(raw,scope);if(commandIssue)return {issue:commandIssue}
  if(repeated(raw))return {issue:'repetition'}
  if(incompleteProse(raw))return {issue:'incomplete'}
  // Only an attested document noun acting as the subject of a read/review.
  // Keep all actual permission predicates, including any following the noun.
  const asserted=maskMentionedQuestions(raw).replace(
    /(^|[，,。；;！!？?\n])(\s*)((?:审批|批准|授权)(?:确认件|文件|表格|表|函|书|件))(?=(?:已有读取回执|已收到读取结果|(?:已(?:经)?|刚刚|刚|尚未|仍需|还需|有待|待)?(?:返回|读完|读取|读到|读|送达|复核|核对|查阅)))/gu,
    (all,lead,space,noun)=>{
      const source=scope.publicPurpose??''
      const documented=source.includes(noun)||(noun==='批准件'&&source.includes('批准确认件'))
      // Only the grammatical subject changes here. All verbs following it
      // must still pass approvalClaim and the independent operation checks.
      return documented?lead+space+'该文件':all
    })
  if(confirmationIssue(asserted,scope))return {issue:'unsupported-approval'}
  if(findingIssue(asserted,scope))return {issue:'unsupported-verification'}
  const contradiction=groundedPredicates(asserted,scope);if(contradiction)return {issue:contradiction}
  // FIX14: ordinary business exclusions ("中庭…排除；北厅…排除") describe
  // published evidence, not a model self-classification of the action. Strict
  // P028 callers opt out of the role-assertion inference; explicit role fields
  // and write/failure/approval claims stay fully checked.
  if(!options?.allowBusinessExclusions){const claimed=assertedRole(roleContext(asserted,scope));if(claimed&&!supportsRole(claimed,raw,scope))return {issue:'unsupported-role'}}
  if(/(?:[{}]\s*"|"(?:outputContract|targetUnits|instructions)"\s*:|<\/?(?:think|analysis|reasoning)\b|^(?:本次 targetUnits 的 ID|一种角色|≤\d+字|仅一份判断，≤))/iu.test(raw))return {issue:'echo'}
  for(const m of raw.matchAll(/[\w./:-]+#t\d+#u\d+/g))if(!allowedIds.has(m[0]))return {issue:'foreign-id'}
  for(const part of asserted.split(/[，,。！？;；!?：:\n]|但是|然而|不过|但(?=已|全部|所有|验证|测试)|\bbut\b/iu)){
    const c=part.trim();if(!c)continue
    // Negation belongs to a claim, not the entire answer. Split coordinate clauses.
    // Do not split on "也": "links.txt 随后也已写入" must keep its subject path
    // attached to the write predicate so the failed-file check can see it.
    const affirmative=c.split(/(?:(?:并且|并|且|而)(?=已|成功|全部|所有|确认)|\band\b(?=\s+(?:all|has|was|is|success)))/iu)
    for(const q of affirmative){
      const approval=approvalClaim(q,scope);if(approval)return {issue:approval}
      const operation=operationClaim(q,scope);if(operation)return {issue:operation}
      // In an action with recorded failures, a definite "没有错误/未发生失败" denial
      // contradicts local facts and must not be accepted as content or as failure evidence.
      if(scope.failed===true && /(?:没有|没|无|未|不存在|未发生|没有发生|未发现|没发现|未见|没见|不含)(?:任何)?(?:错误|失败|报错|异常|故障|出错)(?:发生|出现|存在)?/u.test(q))return {issue:'unsupported-error'}
      // With a verified final visible reply, claiming no reply was seen/output is false.
      // This must run BEFORE the generic negation skip, otherwise "尚未看到最终答复"
      // would be treated as a harmless limitation and kept in the patch.
      // (Without a verified reply, "尚未覆盖到最终答复/尚未见最终答复" remains allowed.)
      if(scope.delivered===true){
        const missingReply=/(?:尚未|还未|还没|没有|未见|没看到|未看到|看不到|未输出|未给出|未收到|未获得|未覆盖到?|缺少|缺失|缺乏|无)[^，,。；;]{0,12}(?:最终(?:答复|回复|回答|总结|结论|输出|说明|小结)|答复|回复|总结|结论)/u
        if(missingReply.test(q))return {issue:'unsupported-state'}
      }
      if(backedPartialAggregate(q,scope)||neg.test(q) && !/^(?:未命名|未知文件)/u.test(q))continue
      // No typed proof of full task or test-suite success is available to this summarizer.
      if((validation.test(q)&&success.test(q)&&receiptClaim(q,scope)!=='licensed-verification') || (taskSubject.test(q)||alwaysQuant.test(q))&&(success.test(q)||complete.test(q)) ||
          /(?:已经|已|完全|彻底)成功完成(?:任务|所有|全)|\ball done\b/iu.test(q))return {issue:'unsupported-state'}
      if(scope.approvalPending&&scope.approvalGranted!==true&&/(?:已(?:获得|得到|完成)?(?:批准|确认|授权)|获准(?:执行)?|已经执行|was approved|authorized|executed)/iu.test(q))return {issue:'unsupported-approval'}
      if(scope.pending){
        // While a subagent/tool/background job is pending, claims that THE STILL-PENDING
        // item already returned/completed are false. A settled background command may be
        // reported as returned exit 0 even when a different subagent is still pending.
        const checks=scope.checks??[]
        const settledBackground=checks.some(r=>['exit-zero','exit-nonzero','timed-out','signalled','stopped'].includes(r.commandState)&&(r.wasBackground===true||r.background===true))
        const pendingDone=/(?:工具|调用|操作|子代理|子任务|后台|任务|作业|进程|回复|结果|tool|operation|subagent|job|task)[^，,。；;]{0,12}(?:已(?:经|成功)?(?:返回|完成|执行|成功|结束|产出|就绪)|返回了(?:结果|回执|内容)|有(?:了)?结果|已完成|已结束|finished|completed|returned|succeeded)/giu
        for(const m of q.matchAll(pendingDone)){
          if(nonAssertion(q,m.index!))continue
          const {start,end}=clauseBoundsAt(q,m.index!)
          const clause=q.slice(start,end)
          if(/(?:子代理|子任务|subagent)/iu.test(clause))return {issue:'unsupported-state'}
          if(/(?:后台|background|作业)/iu.test(clause)&&settledBackground)continue
          return {issue:'unsupported-state'}
        }
      }
      // Recovery/“已解决” only means recovery inside a failure context. A pure
      // business outcome ("已解决 121 件", "resolved 121 tickets") has no
      // failed/error fact to contradict and must not be rejected as false recovery.
      const failureContext=scope.failed===true||scope.anyUnresolved===true||scope.recovered===true||(scope.unresolvedReads?.length??0)>0
      const recoveryClaim=/(?:错误|问题|权限|失败|故障|异常).{0,6}(?:已|得到|已经|完全|彻底)?(?:修复|恢复|解决)|(?:已|完全|彻底)(?:经)?(?:恢复|修复)|\b(?:fixed|recovered)\b|\b(?:issues?|errors?|bugs?|failures?)\b.{0,8}\b(?:resolved|fixed|recovered)\b/iu.test(q)
        ||failureContext&&/(?:已|完全|彻底)(?:经)?(?:解决)|\bresolved\b/iu.test(q)
      if(recoveryClaim && (!scope.recovered||scope.anyUnresolved)&&receiptClaim(q,scope)!=='licensed-recovery')return {issue:'unsupported-recovery'}
      if(scope.failed&&!scope.recovered && /(?:读取|访问|打开|read|access).{0,8}(?:成功|顺利|正常|succeeded|success)|(?:已成功|已经可以|已能|现可)(?:读取|访问|打开)|可正常(?:读取|访问)/iu.test(q))return {issue:'unsupported-recovery'}
      if(/(?:修复|修好)(?:已经|已)?(?:完成|成功)|(?:成功修复|已修好)/iu.test(q)&&(!scope.recovered||scope.anyUnresolved)&&receiptClaim(q,scope)!=='licensed-recovery')return {issue:'unsupported-recovery'}
      if(scope.failed===false && failureEvidencePresent(q,scope) && /(?:工具|调用|测试|命令|读取|写入|执行|发生|出现|遇到|报错|error:|command|operation|test|read|write)/iu.test(q))return {issue:'unsupported-error'}
      // Delivery completion needs a verified final reply; a reply is not proof that every
      // requirement succeeded, so "交付成功/全部完成/无遗留" claims stay rejected.
      const delivery=/(?:交付(?:结果|成果)?|产出|最终成果|最终结果|任务结果|工作成果)[^，,。；;]{0,6}(?:已完成|已成功|已交付|成功|完成|就绪|通过|结束)|(?:已完成|成功|顺利)(?:交付|验收)|已(?:经)?(?:完成)?交付(?:成功|完成)?/giu
      for(const m of q.matchAll(delivery)){
        if(nonAssertion(q,m.index!))continue
        const allOrSuccess=/成功|全部|所有|彻底|完全|顺利|就绪/u.test(m[0]+q.slice(m.index!+m[0].length))
        if(!scope.delivered || allOrSuccess)return {issue:'unsupported-state'}
      }
      if(/(?:没有|无|不存在|未发现|不剩)(?:任何)?(?:遗留(?:问题|事项|项)?|未解决(?:问题|事项|项)?|待办(?:事项|项)?|未完成(?:事项|项)?)/u.test(q))return {issue:'unsupported-state'}
      // Counted edit/failure claims must match explicit local counts; accurate aggregates
      // do not need to list every path, but invented/inflated counts are rejected.
      const countIssue=editCountIssue(q,scope);if(countIssue)return {issue:countIssue}
      const write=writeAction.test(q)&&(/(?:已|成功|确实|确认|完成|实际|终于|写入了|修改了|改动了|更新了|保存了|删除了|written|wrote|modified|updated|deleted|saved|changed)/iu.test(q))
      if(write&&[...q.matchAll(process)].some(m=>!plannedWrite(q,m.index!)&&!nonAssertion(q,m.index!))){
        if(!scope.changed || alwaysQuant.test(q))return {issue:'unsupported-write'}
        for(const p of paths(q))if(!matchesPath(scope.confirmedFiles??[],p)||matchesPath(scope.failedFiles??[],p)||matchesPath(scope.unconfirmedFiles??[],p))return {issue:'unsupported-write'}
      }
    }
  }
  const relaxRestatement=options?.allowBusinessExclusions===true
  if(unsupportedExplanation(redactSecrets(value),scope)&&!(relaxRestatement&&supportedPublicRestatement(raw,scope)))return {issue:'unsupported-purpose'}
  // Preserve a complete attributed source statement within the pre-existing
  // whole-sentence slack instead of turning it into a shorter, unqualified
  // quote. If it cannot fit, let the caller keep the independently safe
  // fields; a clipped quotation must never gain a new real-world meaning.
  const originalStatements=explanationSentences(raw)
  const oneSource=materialReadAttribution(expressionText(raw),scope)||originalStatements.length===1&&materialReadAttribution(originalStatements[0],scope)
  const chars=Array.from(raw)
  const text=oneSource&&chars.length<=Math.min(160,Math.ceil(limit*1.55)+6)&&!incompleteProse(raw)?raw:completeDisplay(raw,limit)
  if(text&&text!==raw&&unsupportedExplanation(text,scope)&&!(relaxRestatement&&supportedPublicRestatement(text,scope)))return {issue:'unsupported-purpose'}
  return text?{text}:{issue:'incomplete'}
}
export function supportsCritical(f:GenerationFactScope,segments:readonly string[]):boolean{
  const s=segments.join(' ')
  if(f.approvalPending && !naturalApprovalWait(s) && !/等待|待确认|待批|待批准|未获|未执行|未批准|未授权|未获准|尚未|等候|pending|approval/iu.test(s))return false
  if(f.approvalPending&&f.operationCount===0&&!(naturalApprovalWait(s)&&/(?:才(?:能|可)|方可|后再)(?:继续|执行|操作|处理)/u.test(s))&&!/(?:尚未|并未|未获|未见|还没|暂无|没有|未|无|不能|不可|未能).{0,14}(?:执行|派发|写入|修改|改动|操作|批准|授权|回执)|(?:待|等|确认后|批准后).{0,12}(?:才|再|之后).{0,10}(?:执行|写|改|处理|更新)|(?:等待|等候|待批|待确认|待审批|待批准|待用户)[^，,。；;]{0,10}(?:后|之后|以后)(?:再|才)?(?:执行|写|改|处理|更新)|no (?:write|execution)|not executed|not written/iu.test(s))return false
  // Failure evidence is bounded to THIS action: known error codes of this action or
  // explicit, non-negated, non-hypothetical, current failure wording. File names such as
  // README.md/release-index.md, old `returned` labels, negations ("没有错误"), object
  // mentions ("error.log", "排查失败原因") and earlier/other actions never count.
  if(f.failed && !segmentsHaveFailureEvidence(segments,f))return false
  const unresolvedAbsence=/(?:尚未|仍未|还未|未见|尚无|没有|无|缺少|未经|待).{0,15}(?:恢复|修复|成功读取|读取成功|后续成功|成功回执|重试回执|获准|核查|核实|核对)|(?:恢复|重试|后续结果).{0,7}(?:未证|未知|不明|待核|无凭)|(?:再次|第二次|重试).{0,28}(?:仍|再度|依然).{0,12}(?:失败|权限|被拒|错误|异常|报错)|仍(?:然)?(?:无法|不能|不可|未能)读|not (?:yet )?recovered|no (?:successful|recovery) (?:read|receipt|evidence)/iu.test(s)
    || segments.some(seg=>/(?:仍|仍返回|依然|又|再次|第二次|重试)/u.test(seg)&&knownCodeFailureEvidence(seg,f))
  if(f.unresolvedReads?.length && !unresolvedAbsence)return false
  if(f.partialEdit){
    if(!/部分|其余|另|但|未|失败|仅|其中|成功|待|partial|fail/iu.test(s))return false
    // A partial edit must acknowledge the failed/remaining side. Naming the failed file(s),
    // an accurate failed-target count or a backed partial aggregate qualify. When only
    // unconfirmed targets exist, explicit "未确认/待确认/待回执/未返回" wording (or the
    // unconfirmed file name) qualifies; listing every successful path is not required.
    const failedNames=(f.failedFiles??[]).filter(p=>s.includes(p.split(/[\\/]/).at(-1)??p))
    const unconfirmedNames=(f.unconfirmedFiles??[]).filter(p=>s.includes(p.split(/[\\/]/).at(-1)??p))
    const failedCounts=claimedFailedCounts(s)
    const failedCountOk=failedCounts.length>0&&failedCounts.every(n=>n===(f.failedFiles??[]).length)
    let mentionsFailure:boolean
    if((f.failedFiles??[]).length>0){
      // A recorded failed edit target must be acknowledged by name, by an accurate
      // failed-target count, or by a backed partial aggregate.
      mentionsFailure=failedNames.length>0||failedCountOk||backedPartialAggregate(s,f)
    }else{
      mentionsFailure=failedNames.length>0||unconfirmedNames.length>0||failedCountOk||backedPartialAggregate(s,f)
        ||/(?:未确认|尚未确认|待确认|待核实|待回执|未回执|未返回|尚未返回|待返回|未核实|待复核|未复核|未测试|未验证|部分|其余|partial|unconfirmed|pending)/iu.test(s)
    }
    if(!mentionsFailure)return false
  }
  return true
}

/** Cache proof is recomputed from THIS replayed action, never from an old model's labels. */
export function factScopeForUnit(unit:IntentUnit,publicNote='',approvalPending=false):GenerationFactScope{
 const tools=[...new Map((unit.tools??[]).map(t=>[t.toolCallId,t])).values()]
 const paths=(p:readonly string[]|undefined)=>[...new Set((p??[]).map(s=>s.replace(/\\/g,'/')))].slice(-24)
 const receipts=projectReceiptFacts(tools,unit.recoveryEvidence??[]),checks=receipts.checks??[]
 const approvalStates=new Set<ApprovalState>()
 let pendingApproval=approvalPending
 for(const t of tools){if(!t.approval)continue
  if(t.approval.pending){pendingApproval=true;approvalStates.add('pending')}
  for(const state of t.approval.states)approvalStates.add(state)
 }
 if(approvalPending)approvalStates.add('pending')
 const commandFailed=checks.some(r=>isCommandFailureState(r.commandState)||(r.failed??0)>0||r.sawFailedCase===true)
 return {...receipts,failed:unit.errorCount>0||(unit.failedEditTargets?.length??0)>0||tools.some(t=>t.isError===true||t.editOutcome==='partial'||t.editOutcome==='failed')||commandFailed,
  pending:tools.some(t=>t.endedAt===undefined)||['waiting_tool','waiting_user','waiting_background'].includes(unit.status),
  changed:unit.fileChanges.length>0,confirmedFiles:paths(unit.fileChanges),failedFiles:paths(unit.failedEditTargets),unconfirmedFiles:paths(unit.unconfirmedEditTargets),
  partialEdit:tools.some(t=>t.editOutcome==='partial')||unit.fileChanges.length>0&&!!(unit.failedEditTargets?.length||unit.unconfirmedEditTargets?.length),
  recovered:unit.recoveryEvidence?.some(r=>r.recovered===true),anyUnresolved:unit.recoveryEvidence?.some(r=>r.recovered!==true),
  knownErrorCodes:tools.map(t=>t.errorCode).filter((s):s is string=>!!s).slice(-6),operationCount:tools.length,
  approvalPending:pendingApproval,approvalGranted:approvalStates.has('allowed-once')&&!approvalStates.has('conflict')&&!approvalStates.has('rejected')&&!approvalStates.has('cancelled')&&!approvalStates.has('unavailable'),
  approvalStates:[...approvalStates],cancelled:receipts.cancelled===true||approvalStates.has('cancelled'),...(publicNote ? {publicPurpose:publicNote} : {}),roleProof:projectRoleProof(unit,publicNote)}
}
export function validateCachedUnitInterpretation(ai:AiUnitSummary,f:GenerationFactScope,id:string,knownIds:ReadonlySet<string>=new Set([id])):boolean{
 if(!ai||typeof ai.role!=='string'||ai.lowPoints!=null&&(!Array.isArray(ai.lowPoints)||ai.lowPoints.some(s=>typeof s!=='string'))||ai.roleHistory!=null&&(!Array.isArray(ai.roleHistory)||ai.roleHistory.some(h=>!h||typeof h.newRole!=='string'||typeof h.reason!=='string')))return false
 // Caches produced under the superseded generation prompt are facts-only on read:
 // do not present old AI assertions as current, and never advance coverage for them.
 if(isLegacyGenerationPromptVersion(ai.promptVersion)||isLegacyGenerationPromptVersion(ai.provenance?.promptVersion))return false
 const allowed=new Set(knownIds),fields=[ai.extremeTitle,ai.highSummary,ai.mediumSummary,ai.roleReason,ai.groupTitle,...(ai.lowPoints??[])].filter((s):s is string=>typeof s==='string'&&!!s.trim())
 // An accepted-but-deferred cache holds text that passed per-field safety but did not
 // earn full coverage. It may be displayed as usable prose, but it must NEVER be
 // treated as covered: its role must still validate (unsupported roles are downgraded
 // to unclassified) and its fields must still pass the same leak/fact checks.
 const deferred=ai.coverageDeferred===true
 if(!fields.length||!supportsRole(ai.role,ai.roleReason,f))return false
 if(!deferred&&!supportsCritical(f,fields))return false
 if(ai.isDeadEnd===true&&!supportsRole('ruled_out',ai.roleReason,f)||ai.isDirectionChange===true&&!supportsRole('detour',ai.roleReason,f))return false
 if(fields.some(s=>qualityText(s,256,f,allowed).issue))return false
 return !(ai.roleHistory??[]).some(h=>!supportsRole(h.newRole,h.reason,f)||!!qualityText(h.reason,256,f,allowed).issue)
}

export function combineFactScopes(scopes:GenerationFactScope[]):GenerationFactScope{
 const approvalStates=[...new Set(scopes.flatMap(s=>s.approvalStates??[]))]
 const values=(k:'confirmedFiles'|'failedFiles'|'unconfirmedFiles'|'knownErrorCodes')=>[...new Set(scopes.flatMap(s=>s[k]??[]))].slice(0,40)
 const roleProof:ActionRoleProof={}
 for(const r of ['detour','ruled_out','tangent'] as const){const sources=scopes.map(s=>s.roleProof?.[r]).filter((v):v is RoleProof=>!!v);if(sources.length)roleProof[r]={terms:[...new Set(sources.flatMap(e=>e.terms))].slice(0,32),direct:sources.some(s=>s.direct)}}
  return {...mergeReceiptFacts(scopes),failed:scopes.some(s=>s.failed),pending:scopes.some(s=>s.pending),changed:scopes.some(s=>s.changed),operationCount:scopes.reduce((n,s)=>n+(s.operationCount??0),0),approvalPending:scopes.some(s=>s.approvalPending),approvalGranted:approvalStates.includes('allowed-once')&&!approvalStates.includes('conflict')&&!approvalStates.includes('rejected')&&!approvalStates.includes('cancelled')&&!approvalStates.includes('unavailable'),approvalStates,recovered:scopes.some(s=>s.recovered),anyUnresolved:scopes.some(s=>s.anyUnresolved||s.failed&&!s.recovered),partialEdit:scopes.some(s=>s.partialEdit),confirmedFiles:values('confirmedFiles'),failedFiles:values('failedFiles'),unconfirmedFiles:values('unconfirmedFiles'),knownErrorCodes:values('knownErrorCodes'),delivered:scopes.some(s=>s.delivered===true),roleProof}
}
