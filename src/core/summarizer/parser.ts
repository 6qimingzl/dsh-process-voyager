import type { AiSummaryPatch, UnitBranchRole } from '../types.ts'
import { isIssuePlaceholder, telegraphicProse, revisionDroppedCriticalFacts, isHarmlessHeading, punctuateWitnessedSentence, normalizeWitnessedPurpose, stageGroupEligible, stageHeadingMatches, stageObjectTitle } from './textQuality.ts'
import { repeatsPublicGoal } from './observations.ts'
import { privateProse, redactSecrets } from '../redact.ts'

export class SummaryParseError extends Error {
  constructor(message: string) { super(message); this.name = 'SummaryParseError' }
}

export interface ParseAllowed {
  unitIds: Iterable<string>
  attachUnitIds?: Iterable<string>
  groupPrevByUnit?: Record<string, string | undefined>
}

const ROLES: ReadonlySet<string> = new Set(['spine', 'unclassified', 'support', 'ruled_out', 'detour', 'tangent'])
const SHIFTS: ReadonlySet<string> = new Set(['continue', 'adjust', 'new_topic'])

function clip(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  if(privateProse(value))return undefined
  const clean = redactSecrets(value).replace(/\s+/g, ' ').trim()
  if (!clean) return undefined
  const chars = Array.from(clean)
  return chars.length > max ? chars.slice(0, max).join('') : clean
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

/** Strip a fenced or chatty wrapper, then require one strict JSON object. */
export function extractJsonObject(raw: string): Record<string, unknown> {
  if (typeof raw !== 'string' || raw.trim() === '') throw new SummaryParseError('empty response')
  let text = raw.trim()
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text)
  if (fence) text = fence[1].trim()
  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  if (first < 0 || last <= first) throw new SummaryParseError('no JSON object in response')
  const candidate = text.slice(first, last + 1)
  let parsed: unknown
  try { parsed = JSON.parse(candidate) } catch (e) { throw new SummaryParseError(`invalid JSON: ${e instanceof Error ? e.message : String(e)}`) }
  if (!isRecord(parsed)) throw new SummaryParseError('top-level JSON is not an object')
  return parsed
}

/**
 * Validate + bound every field. Unknown ids are dropped instead of touching
 * foreign units. Caller treats a thrown error as "fall back to facts".
 */
export function parseSummaryResponse(raw: string, allowed: ParseAllowed): { patch: AiSummaryPatch; warnings: string[] } {
  const obj = extractJsonObject(raw)
  const ids = new Set(allowed.unitIds)
  const attachIds = allowed.attachUnitIds ? new Set(allowed.attachUnitIds) : undefined
  const warnings: string[] = []
  const patch: AiSummaryPatch = {}
  if (Array.isArray(obj.units)) {
    const units: NonNullable<AiSummaryPatch['units']> = []
    for (const entry of obj.units) {
      if (!isRecord(entry) || typeof entry.unitId !== 'string' || !ids.has(entry.unitId)) { warnings.push('dropped unit with unknown/missing unitId'); continue }
      const item: NonNullable<AiSummaryPatch['units']>[number] = { unitId: entry.unitId }
      if (typeof entry.role === 'string' && ROLES.has(entry.role)) item.role = entry.role as UnitBranchRole
      const reason = clip(entry.roleReason, 35); if (reason) item.roleReason = reason
      const extreme = clip(entry.extremeTitle, 16); if (extreme) item.extremeTitle = extreme
      const high = clip(entry.highSummary, 40); if (high) item.highSummary = high
      const medium = clip(entry.mediumSummary, 100); if (medium) item.mediumSummary = medium
      if (Array.isArray(entry.lowPoints)) {
        const points = entry.lowPoints.map((x) => clip(x, 45)).filter((x): x is string => !!x).slice(0, 6)
        if (points.length > 0) item.lowPoints = points
      }
      if (typeof entry.attachToUnitId === 'string' && (attachIds ? attachIds.has(entry.attachToUnitId) : ids.has(entry.attachToUnitId))) item.attachToUnitId = entry.attachToUnitId
      if (typeof entry.groupWithPrevId === 'string' && ids.has(entry.groupWithPrevId)) {
        const expectedPrev = allowed.groupPrevByUnit?.[entry.unitId]
        if (expectedPrev === entry.groupWithPrevId) item.groupWithPrevId = entry.groupWithPrevId
        else warnings.push('dropped non-adjacent groupWithPrevId')
      }
      const groupTitle = clip(entry.groupTitle, 24); if (groupTitle) item.groupTitle = groupTitle
      if (typeof entry.isDirectionChange === 'boolean') item.isDirectionChange = entry.isDirectionChange
      if (typeof entry.isDeadEnd === 'boolean') item.isDeadEnd = entry.isDeadEnd
      units.push(item)
    }
    if (units.length > 0) patch.units = units
  }
  if (Array.isArray(obj.roleUpdates)) {
    const updates: NonNullable<AiSummaryPatch['roleUpdates']> = []
    for (const entry of obj.roleUpdates) {
      if (!isRecord(entry) || typeof entry.unitId !== 'string' || !ids.has(entry.unitId)) continue
      if (typeof entry.newRole !== 'string' || !ROLES.has(entry.newRole)) continue
      const reason = clip(entry.reason, 35); if (!reason) continue
      updates.push({ unitId: entry.unitId, newRole: entry.newRole as UnitBranchRole, reason, evidenceSeq: typeof entry.evidenceSeq === 'number' ? entry.evidenceSeq : undefined })
    }
    if (updates.length > 0) patch.roleUpdates = updates
  }
  if (isRecord(obj.topicReset) && typeof obj.topicReset.isTopicReset === 'boolean') {
    patch.topicReset = { isTopicReset: obj.topicReset.isTopicReset }
    const r = clip(obj.topicReset.topicResetReason, 35); if (r) patch.topicReset.topicResetReason = r
  }
  if (isRecord(obj.turnSummary)) {
    const ts: NonNullable<AiSummaryPatch['turnSummary']> = {}
    const done = clip(obj.turnSummary.doneSummary, 80); if (done) ts.doneSummary = done
    if (Array.isArray(obj.turnSummary.openIssues)) ts.openIssues = obj.turnSummary.openIssues.map((x) => clip(x, 70)).filter((x): x is string => !!x && !isIssuePlaceholder(x)).slice(0, 4)
    if (Array.isArray(obj.turnSummary.keyDecisions)) ts.keyDecisions = obj.turnSummary.keyDecisions.map((x) => clip(x, 50)).filter((x): x is string => !!x).slice(0, 2)
    if (typeof obj.turnSummary.shiftFromPrev === 'string' && SHIFTS.has(obj.turnSummary.shiftFromPrev)) ts.shiftFromPrev = obj.turnSummary.shiftFromPrev as NonNullable<AiSummaryPatch['turnSummary']>['shiftFromPrev']
    if (typeof obj.turnSummary.isTopicReset === 'boolean') ts.isTopicReset = obj.turnSummary.isTopicReset
    const tr = clip(obj.turnSummary.topicResetReason, 35); if (tr) ts.topicResetReason = tr
    if (Object.keys(ts).length > 0) patch.turnSummary = ts
  }
  const head = clip(obj.activeHeadline, 24); if (head) patch.activeHeadline = head
  const detail = clip(obj.activeDetail, 120); if (detail) patch.activeDetail = detail
  const next = clip(obj.activeNext, 80); if (next) patch.activeNext = next
  if (!patch.units && !patch.roleUpdates && !patch.topicReset && !patch.turnSummary && !patch.activeHeadline && !patch.activeDetail && !patch.activeNext) {
    throw new SummaryParseError('no recognised fields in summary')
  }
  return { patch, warnings }
}

import { P028_GENERATION_PROMPT_VERSION, P028_LIGHT_PROMPT_VERSION, P028_LIGHT2_PROMPT_VERSION, FIX14_LENGTH_EXPERIMENT, FIX14_PRODUCTION_LENGTH_PROFILES, GENERATION_PROFILES, LIGHT_GENERATION_PROFILES, type GenerationRequest, type GenerationFactScope } from './prompts.ts'
import { qualityText,isSubstantive,isPlaceholderTitle,supportsCritical,supportsRole,unsupportedExplanation } from './textQuality.ts'
import {receiptClaim,receiptCauseWitnesses} from './receiptFacts.ts'
import { deriveHighSummary } from './narrative.ts'
export { deriveHighSummary }

export type GenerationQuality = {
  status:'adopted'|'partial'|'unchanged'|'rejected';structure:'valid'|'invalid';facts:'pass'|'partial'|'fail'|'not-assessed';
  acceptedUnitIds:string[];coveredUnitIds:string[];rejectedUnitIds:string[];deferredUnitIds:string[];
  globalAccepted:boolean;globalCovered:boolean;reasonCodes:string[];
  /** This particular waypoint retained legal prose but did not earn full coverage. */
  waypointDeferred?:true;
  /** FIX14 protocol diagnostics; only present when a P028 live envelope is structurally invalid. */
  missingUnitIds?:string[];duplicateUnitIds?:string[];outOfScopeIds?:string[];
}
export interface ActionProtocolDiagnostics {
  expectedCount:number;receivedCount?:number;orderChanged:boolean;
  missingUnitIds:string[];duplicateUnitIds:string[];outOfScopeIds:string[];
  backgroundUnitIds:string[];foreignSessionUnitIds:string[];unknownUnitIds:string[];
  missingEvidenceUnitIds:string[];malformedEntries:number;
  rawResponse?:string;rawResponseTruncated?:boolean;rejectionReasons:string[];
}
export type GenerationAssessment={patch:AiSummaryPatch;warnings:string[];quality:GenerationQuality;protocol?:ActionProtocolDiagnostics}
const P028_LIVE=/^r12-p028-r4-(?:narrative|light2?)-v1$/
const P028_ANY=/^r12-p028-r4-/
/** Strict FIX14 action envelope: only the P028 live contract is tightened, so
 * legacy adapters/fixtures keep their historical parser behaviour. */
export function isStrictP028Live(req:Pick<GenerationRequest,'phase'|'promptVersion'|'lateCoverageOnly'>):boolean{
  return req.phase==='live'&&typeof req.promptVersion==='string'&&P028_LIVE.test(req.promptVersion)&&req.lateCoverageOnly!==true
}
function generationObject(raw:string,allowUnitsArray=false):Record<string,unknown>|undefined{
  if(typeof raw!=='string'||!raw.trim()||raw.length>384000)return
  let s=raw.trim();const f=/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i.exec(s);if(f)s=f[1].trim()
  try {const v=JSON.parse(s);if(isRecord(v))return v;return allowUnitsArray&&Array.isArray(v)?{units:v}:undefined}catch{return}
}
function generationArray(raw:string):unknown[]|undefined{
  if(typeof raw!=='string'||!raw.trim()||raw.length>384000)return
  let s=raw.trim();const f=/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i.exec(s);if(f)s=f[1].trim()
  try{const v=JSON.parse(s);return Array.isArray(v)?v:undefined}catch{return}
}
const protocolRaw=(raw:string):Pick<ActionProtocolDiagnostics,'rawResponse'|'rawResponseTruncated'>=>{
  const limit=65536
  return raw.length<=limit?{rawResponse:raw,rawResponseTruncated:false}:{rawResponse:raw.slice(0,limit),rawResponseTruncated:true}
}
const unitSession=(id:string):string|undefined=>/^(.+)#t\d+#u\d+$/.exec(id)?.[1]
function inspectActionProtocol(obj:Record<string,unknown>,raw:string,req:GenerationRequest,allowed:ParseAllowed,scope:ReadonlySet<string>,targets:ReadonlySet<string>,light:boolean):{protocol:ActionProtocolDiagnostics;ok:boolean}{
  const expected=req.targetUnitIds.filter(id=>targets.has(id)&&scope.has(id))
  const refs=new Set(req.allowedReferenceIds.filter(id=>scope.has(id)))
  const attach=new Set([...refs,...(allowed.attachUnitIds??[])])
  const background=new Set<string>([...scope,...attach])
  const targetSessions=new Set(expected.map(unitSession).filter((x):x is string=>!!x))
  const missingUnitIds:string[]=[],duplicateUnitIds:string[]=[],backgroundUnitIds:string[]=[],foreignSessionUnitIds:string[]=[],unknownUnitIds:string[]=[],missingEvidenceUnitIds:string[]=[]
  const reasons:string[]=[]
  const rawUnits=obj.units
  let malformedEntries=0
  const units=Array.isArray(rawUnits)?rawUnits:[]
  const receivedCount=Array.isArray(rawUnits)?rawUnits.length:undefined
  if(obj.unchanged===true){
    if(light||expected.length>0)reasons.push('unchanged-not-allowed')
    else if(Object.keys(obj).some(k=>k!=='unchanged'))reasons.push('unexpected-top-level-field')
  }else{
    if(rawUnits===undefined){
      if(light||expected.length>0||Object.keys(obj).length>0)reasons.push('missing-units')
    }else if(!Array.isArray(rawUnits))reasons.push('units-not-array')
    else{
      if(units.length>128)reasons.push('too-many-actions')
      const counts=new Map<string,number>(),order:string[]=[]
      for(const entry of units){
        if(!isRecord(entry)||typeof entry.unitId!=='string'||!entry.unitId){malformedEntries++;continue}
        const id=entry.unitId
        if(!counts.has(id))order.push(id)
        counts.set(id,(counts.get(id)??0)+1)
        if(targets.has(id))continue
        if(background.has(id))backgroundUnitIds.push(id)
        else if(unitSession(id)!==undefined&&!targetSessions.has(unitSession(id)!))foreignSessionUnitIds.push(id)
        else unknownUnitIds.push(id)
      }
      for(const id of expected){if(!counts.has(id))missingUnitIds.push(id);if(!req.evidence[id])missingEvidenceUnitIds.push(id)}
      for(const [id,n] of counts)if(n>1)duplicateUnitIds.push(id)
      if(malformedEntries)reasons.push('malformed-action')
      if(missingUnitIds.length)reasons.push('missing-target-action')
      if(duplicateUnitIds.some(id=>targets.has(id)))reasons.push('duplicate-target-action')
      if(missingEvidenceUnitIds.length)reasons.push('missing-addressed-facts')
      if(receivedCount!==expected.length)reasons.push('target-count-mismatch')
      if(backgroundUnitIds.length||foreignSessionUnitIds.length||unknownUnitIds.length)reasons.push('extra-action')
      if(backgroundUnitIds.length)reasons.push('background-action-output')
      if(foreignSessionUnitIds.length)reasons.push('foreign-session-action')
      if(unknownUnitIds.length)reasons.push('unknown-action')
      if(malformedEntries&&receivedCount===expected.length)reasons.push('target-count-mismatch')
    }
    const extraTop=Object.keys(obj).filter(k=>k!=='units')
    if(extraTop.length)reasons.push('unexpected-top-level-field')
  }
  // Order is computed from the parsed sequence; an order change is legal and
  // never a rejection, but it is recorded so callers can prove ID alignment.
  let orderChanged=false
  if(Array.isArray(rawUnits)){
    const order:string[]=[]
    for(const entry of rawUnits)if(isRecord(entry)&&typeof entry.unitId==='string'&&targets.has(entry.unitId)&&!order.includes(entry.unitId))order.push(entry.unitId)
    const expectedPresent=expected.filter(id=>order.includes(id))
    orderChanged=order.some((id,i)=>id!==expectedPresent[i])
  }
  const rejectionReasons=[...new Set(reasons)]
  const outOfScopeIds=[...new Set([...backgroundUnitIds,...foreignSessionUnitIds,...unknownUnitIds])]
  const protocol:ActionProtocolDiagnostics={
    expectedCount:expected.length,...(receivedCount!==undefined?{receivedCount}:{}),orderChanged,
    missingUnitIds,duplicateUnitIds,outOfScopeIds,backgroundUnitIds:[...new Set(backgroundUnitIds)],foreignSessionUnitIds:[...new Set(foreignSessionUnitIds)],unknownUnitIds:[...new Set(unknownUnitIds)],
    missingEvidenceUnitIds,malformedEntries,rejectionReasons,
    ...(rejectionReasons.length?protocolRaw(raw):{}),
  }
  return {protocol,ok:rejectionReasons.length===0}
}
function rawProtocol(req:GenerationRequest,raw:string,targets:ReadonlySet<string>,scope:ReadonlySet<string>,reason:string):ActionProtocolDiagnostics{
  const expected=req.targetUnitIds.filter(id=>targets.has(id)&&scope.has(id))
  return {expectedCount:expected.length,orderChanged:false,missingUnitIds:expected,duplicateUnitIds:[],outOfScopeIds:[],backgroundUnitIds:[],foreignSessionUnitIds:[],unknownUnitIds:[],missingEvidenceUnitIds:expected.filter(id=>!req.evidence[id]),malformedEntries:0,rejectionReasons:[reason],...protocolRaw(raw)}
}
function attachProtocol(quality:GenerationQuality,protocol:ActionProtocolDiagnostics|undefined):void{
  if(!protocol)return
  if(protocol.missingUnitIds.length)quality.missingUnitIds=protocol.missingUnitIds
  if(protocol.duplicateUnitIds.length)quality.duplicateUnitIds=protocol.duplicateUnitIds
  if(protocol.outOfScopeIds.length)quality.outOfScopeIds=protocol.outOfScopeIds
}
// Only rescue a leading, standalone instrument result, not free-form model prose.
// Requiring the complete atomic sentence AND a receipt for THIS scoped action prevents
// changing a quotation, condition, negation, file attribution, or sentence fragment.
function verifiedReceiptPrefix(value:unknown,limit:number,f:GenerationFactScope,ids:Set<string>,request:GenerationRequest,relaxRole=false):string|undefined{
  if(typeof value!=='string'||/["'`“”‘’「」『』:：\n\r]/u.test(value))return
  const a=/^\s*((?:(?:本次|这次|本轮)?(?:测试|验证|校验|构建|编译)?(?:命令|进程)(?:已|已经)?(?:执行失败|运行失败|非零退出|退出码(?:为|是)?\s*[-+]?\d+)|(?:the )?(?:test|build|validation) command (?:failed|exited with (?:code|status) -?\d+))[。.!！])\s*(\S[\s\S]*)$/iu.exec(value)
  if(!a||(f.checks??[]).length!==1||!f.checks?.[0].returned||receiptClaim(a[1],f)!=='licensed-verification')return
  let retained=a[1],rest=a[2]
  // A separately worded limit can accompany the instrument result only when its
  // exact question is the subject of an explicit, still-open note on THIS action.
  // A turn-wide goal is never a witness, nor a file name somewhere in the prompt.
  const bound=/^(([^，,。；;！？!?\n]{2,42}是否[^，,。；;！？!?\n]{1,24}?)(?:仍|尚|暂)?(?:未(?:经)?核实|未经确认|待核实|仍需核实))[。！!]\s*(\S[\s\S]*)$/u.exec(rest)
  if(bound){
    const q=bound[2],notes=(f.publicPurpose??'').normalize('NFKC').split(/[。；;，,\n]/u)
    const quoted=notes.some(x=>x.trim().replace(/^(?:公开说明|公开进展)\s*[:：]\s*/u,'').match(/^(?:只(?:需|先)?|仅(?:需|先)?|先|正在|本步仅)?(?:核对|核实|检查|确认)\s*(.+)$/u)?.[1]===q)
    // Modern action notes can legitimately be absent. Only an already-dispatched,
    // affirmative request to CHECK this *one exact presence question* can supply the
    // topic of an explicit "not yet verified". It never proves presence/absence or
    // an actor, action, diagnosis or cause; no legacy, hidden or extra note is sent.
    const confirmed=/(?:已经|现已|已确认|已核实|确认存在|确认不存在|查获|已查明)/u
    let sameOpenGoal=false
    if(!quoted&&typeof request.user==='string'&&request.user.length<=256000){
      try{
        const goal=JSON.parse(request.user).goal,object=/^([^，,。；;！？!?、]{2,20})是否存在$/u.exec(q)?.[1]
        if(typeof goal==='string'&&object&&goal.length<=100&&!confirmed.test(request.turnEvidence?.publicTaskContext??goal)&&
          !/(?:[，,；;、:：“”「」]|引述)/u.test(goal)&&!/(?:或|和|同时|以及|不要|不应|切勿|并非|是否没有|未曾)/u.test(goal)){
          const ask=/^(?:请|请帮我|帮我)?(?:核实|核对|验证|检查|确认)(?:[^。！？!?是否]{0,36})是否(?:会|曾)?(?:产生|出现|存在)([^，,。；;！？!?、]{2,20})[。？！!?]?$/u.exec(goal.trim())
          const asObject=/^(?:请|请帮我|帮我)?(?:核实|核对|验证|检查|确认)([^，,。；;！？!?、]{2,20})是否存在[。？！!?]?$/u.exec(goal.trim())
          sameOpenGoal=(ask?.[1]??asObject?.[1])===object && (request.turnEvidence?.checks??[]).length===1&&!request.turnEvidence?.completedSuccessfully
        }
      }catch{/* no outgoing public goal is not proof */}
    }
    if((quoted||sameOpenGoal)&&!confirmed.test(f.publicPurpose??'')&&!f.completedSuccessfully)retained+=rest.slice(0,bound[0].length-bound[3].length).trimEnd()
    // Even if the topic of this separate uncertainty was not provable, the
    // independent, witnessed instrument sentence is not erased by that omission.
    rest=bound[3]
  }
  // A standalone attribution can positively claim that a named file/directory
  // was not found; its lexical “没有” is not a recantation of the previous
  // witnessed sentence. Remove only that one marker for the qualifier check.
  const qrest=/^(?:工具|命令|测试|验证)?回执(?:证明|证实|显示|表明)[^，,。；;！？!?：:\n]{2,54}没有找到(?:文件|目录|路径)[。!！]?$/u.test(rest)?rest.replace(/没有(?=找到(?:文件|目录|路径)[。!！]?$)/u,''):rest
  if(/(?:上(?:述|句|文)|前(?:述|句|者)|只是|举例|比如|假(?:设|如)|若|如果|并非|并未|并不|不是|不属实|不代表|否认|更正|纠正|撤回|推翻|无法|并无|没有|尚未|不能|不应|according to|previous|hypothetical|retract|quoted|not true|incorrect|\bif\b)/iu.test(qrest))return
  if(!unsupportedExplanation(rest,f))return
  const safe=qualityText(retained,limit,f,ids,relaxRole?{allowBusinessExclusions:true}:undefined)
  return !safe.issue&&safe.text===retained?safe.text:undefined
}
// If a well-formed three-clause body is slightly over a display limit, a
// specific, typed failure and an independent explicit unknown can replace the
// redundant generic failure line. Never change wording, sever a qualification,
// increase the profile limit, or use this to bless an already-invalid field.
function compactProvedBody(value:unknown,limit:number,f:GenerationFactScope,ids:Set<string>,relaxRole=false):string|undefined{
  if(typeof value!=='string'||Array.from(value).length<=limit||value.length>256||/["'“”‘’「」『』:\n\r]/u.test(value))return
  const m=/^((?:(?:测试|验证|校验|构建|编译)?(?:命令|进程)(?:执行|运行)?失败)[。!！])\s*([^，,。；;！？!?]{3,90})([。；;])\s*((?:其他|其余)[^，,。；;！？!?]{1,26}是否[^，,。；;！？!?]{1,22}(?:待判断|待核实|待确认|未核实|未确认)[。!！]?)$/u.exec(value)
  if(!m||!f.checks?.length||receiptClaim(m[1],f)!=='licensed-verification'||receiptCauseWitnesses(m[2],f).length!==1)return
  const suffix=m[2]+m[3]+m[4]
  const q=(v:string,n:number)=>qualityText(v,n,f,ids,relaxRole?{allowBusinessExclusions:true}:undefined)
  if(Array.from(suffix).length>limit||q(value,256).text!==value||q(suffix,limit).text!==suffix)return
  return suffix
}
// A condensed negative can lose the object being measured. Only restore
// an entire unique source sentence, with the same subject and polarity,
// on this action. Never accept the shortened claim or bypass validation.
function restoreRecordSubject(raw:unknown,limit:number,f:GenerationFactScope,ids:Set<string>,relaxRole=false){
 const source=f.publicPurpose
 if(!source||source.length>432||typeof raw!=='string'||raw.length>200||f.failed||f.approvalPending||f.partialEdit)return
 const tail=/[。；]([A-Za-z\p{Script=Han}]{2,14}?)(?:仍未|尚未|未|没有|还没有|尚无|暂无)记录。$/u.exec(raw)
 if(!tail||tail.index<4||/(?:已|未|不|但|却|没|仍|并|或|除|否|无|仅|若|且|如果|可能|预计|假设)/u.test(tail[1]))return
 const subject=tail[1]
 const sentences=source.split(/[。；！？]/u).map(s=>s.trim()).filter(s=>s.includes(subject))
 if(sentences.length!==1||!sentences[0].startsWith(subject)||
    !/^(?:时间|日期|时刻)(?:仍未|尚未|未|没有|还没有)记录$/u.test(sentences[0].slice(subject.length)))return
 const restored=raw.slice(0,tail.index+1)+sentences[0]+'。'
  const checked=qualityText(restored,limit,f,ids,relaxRole?{allowBusinessExclusions:true}:undefined)
 if(!checked.issue&&checked.text===restored)return restored
}
// Same two labelled integers, same order, same delimited source clause.
// No unit conversion, attribution, "winner" or comparison across different
// statements. A missing delta is not permission to infer missing operands.
function checkedPairText(text:string,source:string|undefined,goal:string|undefined,limit:number){
 if(!source||!goal||!/(?:排名|高低|差额|相差|比较|对比|rank|compare|difference)/iu.test(goal)||
    /(?:领先|差额|多出|反超|相差|高于|低于|快于|慢于|[=%％:/]|\d\.\d)/u.test(text))return text
 const pairs=[...text.matchAll(/(?:^|[，。；：])((?:初判|初步估算|预计|暂估|估算)?)([A-Za-z]{2,14})\s*([1-9]\d{0,8})、([A-Za-z]{2,14})\s*([1-9]\d{0,8})(?=[，。；]|$)/gu)]
 if(pairs.length!==1)return text
 const [span,,a,x,b,y]=pairs[0]
 if(a.toLowerCase()===b.toLowerCase()||x===y||[a,b].some(t=>/^(?:id|v|no|page|version|qty|sku|key|ref|code|batch|order|item|year|date)$/iu.test(t)))return text
 const cleaned=source.replace(/`([0-9]+)`/gu,'$1').replace(/\s+/gu,'')
 const refs=cleaned.split(/[，。；！？：]/u).filter(c=>c.includes(a+x+'、'+b+y))
 if(refs.length!==1||!refs[0].endsWith(a+x+'、'+b+y))return text
 const context=refs[0].slice(0,-(a+x+'、'+b+y).length)
 if(!/(?:额|数量|得分|用时|计数|总量|成本|销量|总分|人数|产量|时长)(?:分别)?(?:为|是)?$/u.test(context)||
    /(?:不|未|非|错|误|无|[0-9a-z])/iu.test(context))return text
 const delta=Math.abs(Number(x)-Number(y))
 // Keep all ending qualifiers. Never sacrifice text to fit an extra number.
 const result=text.replace(span,span+'，相差'+delta)
 return Array.from(result).length<=limit?result:text
}

// Detect a status-only self-edit when a later public observation actually
// contains measurements. Never promote a prose fallback or suppress failures.
// Keep the self-edit, never fall back to the draft. Remove only a
// redundant arithmetic restatement when the exact cost AND excess were
// reported together in this unit. No estimates from another unit or goal.
function compactExcess(value:string,f:GenerationFactScope){
 const src=f.publicPurpose?.replace(/\s+/gu,'')
 if(!src||f.failed||f.pending||f.approvalPending||f.partialEdit||value.length>190)return value
 return value.replace(/(总成本(?:为|达到|升至)?([1-9]\d{0,7})元[、，,]超(?:过)?)([1-9]\d{0,7})元(预算([1-9]\d{0,7})元)(?=[。；，,]|$)/gu,
   (all,a,total,budget,b,extra)=>{
    if(+total!==+budget + +extra)return all
    const matches=[...src.matchAll(/(?:^|[，。；、])(?:会使|使)?(?:理论|预计)?总成本(?:为|达到|升至)?([1-9]\d{0,7})元[、，,]超(?:过)?预算([1-9]\d{0,7})元(?=[。；，,]|$)/gu)]
    return matches.length===1&&matches[0][1]===total&&matches[0][2]===extra?a+b:all
   })
}
function dropsObservation(text:string,source:string|undefined,offset:number|undefined,f:GenerationFactScope){
 if(!source||!offset||offset<1||offset>=source.length||f.failed||f.approvalPending||f.cancelled||f.partialEdit)return false
 const last=source.slice(offset)
 if(new Set(last.match(/\d+(?:\.\d+)?/gu)).size<2)return false
 if(!/(?:命令|工具|调用|进程|脚本|command|tool)/iu.test(text)||
   !/(?:未确认|不清楚|未知|不能说|还说不准|无法确认|未核实|unknown|unconfirmed)/iu.test(text))return false
 const numbers=new Set(last.match(/\d+(?:\.\d+)?/gu))
 const prose=text.replace(/\d+\s*(?:条|个|次|项)/gu,'')
 if(prose.match(/\d+(?:\.\d+)?/gu)?.some(n=>numbers.has(n)))return false
 // Shared named objects or substantive source wording may carry a useful
 // update even without a number. This is a rejection filter, never proof.
 const strip=(v:string)=>v.replace(/命令|工具|进程|脚本|调用|结果|返回|执行|运行|确认|未知|尚未|未核实|目前|已经|是否|无法|不能|还不|不清楚|[\s\p{P}]+/gu,' ')
 const hay=strip(last)
 return !(Array.from(strip(prose).matchAll(/(?=([\p{L}]{2}))/gu)).some(m=>hay.includes(m[1])))
}
// A colon between two separately witnessed comparisons can be interpreted as
// a tool diagnosis. Re-punctuate only an evidenced transition in the reading
// lane, then run the entire standard checker again. Never split a tool error.
function comparisonBreak(raw:unknown,limit:number,f:GenerationFactScope,ids:Set<string>,relaxRole=false){
 const s=f.publicPurpose
 if(typeof raw!=='string'||!s||raw.length>limit||f.failed||f.partialEdit||f.cancelled||f.pending||f.approvalPending||
    f.changed||f.knownErrorCodes?.length||!f.operationCount||f.operationCount>12)return
 const split=/^([\p{Script=Han}]{6,22})：([^。：]{4,95})。$/u.exec(raw)
 if(!split||!s.includes(split[1].slice(-4))||!/(?:先|再)/u.test(split[1])||
    /(?:命令|报错|原因|未通过|故障|修复|成功|失败|验证|审批|导致|因为|可能|如果|假设|并非)/u.test(raw))return
 // Only a pending comparison with the same named exclusion, measurement
 // and qualification can use this boundary. Never approve arbitrary suffixes.
 const tail=/^([\p{L}]{1,15}?)缺([\p{Script=Han}]{2,16})(?:出局|落选|被排除)，([\p{L}]{1,18}?)(?:总)?(费用|成本|耗时|用时|时长|报价|价格|用量)([1-9]\d{0,7})([\p{Script=Han}]{1,3})[、，]比([\p{L}]{1,18}?)(低|少)([1-9]\d{0,7})\6，(?:暂列首选|暂时领先|暂时优先)，(待[\p{Script=Han}]{2,6})$/u.exec(split[2])
 if(!tail)return
 const [,out,why,a,metric,x,unit,b,,delta,open]=tail
 if(new Set([out,a,b]).size!==3||!s.includes(open))return
 const normalized=s.replace(/\s/gu,'')
 const excluded=normalized.split(/[。；]/u).some(line=>line.includes(out)&&
   (line.includes('没有'+why)||line.includes('缺少'+why))&&/(?:不能入选|被排除|落选)/u.test(line)&&
   !line.includes(a)&&!line.includes(b)&&!/(?:如果|假设|并非|不影响|未被|并未)/u.test(line))
 if(!excluded)return
 const measured=normalized.split(/[。；]/u).some(line=>
   ['','总'].some(prefix=>['低于','少于'].some(op=>line.includes(a+prefix+metric+x+unit+'、'+op+b+'的'+(+x + +delta)+unit)))&&
   line.includes(a)&&line.includes(open)&&!/(?:并非|误报|错误|如果|假设)/u.test(line))
 if(!measured)return
 const next=raw.replace('：','。')
  if(qualityText(next,limit,f,ids,relaxRole?{allowBusinessExclusions:true}:undefined).text===next)return next
}
// Prefer complete, independently verified sentences to a clipped fragment
// from the middle of a self-edit. Never use the draft as a second witness.
function reviewExcerpt(raw:string,limit:number,f:GenerationFactScope,ids:Set<string>,relaxRole=false):string|undefined{
 // Keep the historical <=100 slack for short targets while allowing FIX14
 // experiment targets (85/135/200) to carry a complete self-edit, not a cut.
 const cap=limit<=100?Math.min(100,Math.ceil(limit*1.55)+6):limit
 if(Array.from(raw).length<=limit||!f.publicPurpose||f.failed||f.pending||f.approvalPending||f.partialEdit||f.cancelled)return
 const whole=raw.trim().replace(/\s+/gu,' ')
  const q=(v:string,n:number)=>qualityText(v,n,f,ids,relaxRole?{allowBusinessExclusions:true}:undefined)
  if(q(whole,512).text!==whole)return
 if(Array.from(whole).length<=cap)return whole
 // A compact comparison may stand alone with its final qualification.
 // Do not remove a contrary statement, uncertainty or unreported exception.
 const parts=whole.match(/[^。！？]+[。！？]/gu)
 if(!parts||parts.length<2||parts.length>8||parts.join('')!==whole)return
 const numbers=new Set(f.publicPurpose.match(/\d+(?:\.\d+)?/gu)??[])
 const chosen=parts.filter(s=>{
  const hits=new Set((s.match(/\d+(?:\.\d+)?/gu)??[]).filter(n=>numbers.has(n)))
  return hits.size>=2&&/(?:领先|相差|反超|高于|低于|快于|慢于|多出)/u.test(s)&&
    !/^(?:若|如果|否则|假如|但是|然而|所以|因此|这种|该|不)/u.test(s)
 })
 if(chosen.length!==1)return
 const main=chosen[0],last=parts.at(-1)!
 if(main===last||!/(?:未|待|尚|不能|未知)/u.test(last))return
 if(!/(?:初判|预计|估算|暂时|可能|待确认)/u.test(main))return
 const omitted=parts.filter(x=>x!==main&&x!==last)
 if(omitted.some(s=>/(?:但|例外|仅限|更正|相反|失败|超时|仍未|不能|拒绝|取消|缺少|错误|尚未|不适用|推翻|撤销|未通过|有误|未确认|其实|实际为|并非|未核实)/u.test(s)))return
 const pair=main+last
  if(Array.from(pair).length<=cap&&q(pair,cap).text===pair)return pair
}

/** One assessor for every LIVE provider reply, including v1 fields. Persisted cache reads do not run through it.
 * Keep structural validity, factual safety and actual content adoption separate from the transport receipt.
 * Returned diagnostics are stable codes; no secret/provider prose spills into the meter. */
/** Only an actual host-resolved follow/configured route selects managed
 * expression latitude. Physical deployment is not inferred; unknown and
 * directly configured local routes retain conservative style rules. */
export function assessGenerationResponse(raw:string,req:GenerationRequest,allowed:ParseAllowed,hostSource?:unknown):GenerationAssessment{
  const managed=hostSource==='configured'||hostSource==='follow'
  if(req.narrativeMode==='light')return assessLightGenerationResponse(raw,req,allowed,hostSource)
  const scope=new Set(allowed.unitIds),targets=new Set(req.targetUnitIds.filter(id=>scope.has(id)))
  const refs=new Set(req.allowedReferenceIds.filter(id=>scope.has(id))),attach=new Set(allowed.attachUnitIds??refs)
  const known=new Set([...targets,...refs]),prior=new Set(req.previouslyAcceptedUnitIds??[])
  const accepted=new Set<string>(),covered=new Set<string>(),rejected=new Set<string>(),shapeIssues=new Set<string>(),factIssues=new Set<string>(),contentIssues=new Set<string>()
  const tainted=new Set<string>(),patch:AiSummaryPatch={}
  const annotations=new Set<string>()
  const stageGroupProposals=new Map<string,{prev:unknown;title:unknown}>()
  let globalAccepted=false,globalCovered=false,explicitUnchanged=false,classified=false,validPart=false,waypointDeferred=false,wholeIssues=0
  const strictP028=isStrictP028Live(req)
  const p028Req=typeof req.promptVersion==='string'&&P028_ANY.test(req.promptVersion)
  const experiment=p028Req&&req.lengthExperiment==='fix14'?FIX14_LENGTH_EXPERIMENT[req.generationLength]:undefined
  const profile=experiment?{...FIX14_PRODUCTION_LENGTH_PROFILES[req.generationLength],bodyChars:experiment.maxChars}:p028Req?FIX14_PRODUCTION_LENGTH_PROFILES[req.generationLength]:GENERATION_PROFILES[req.generationLength]
  // A strict P028 reply may only cite addressed target IDs in prose; background
  // IDs in recentTrunkSkeleton/allowedAttachToIds are context, not evidence.
  const textKnown=strictP028?targets:known
  let finalProtocol:ActionProtocolDiagnostics|undefined
  const turn:GenerationFactScope=req.turnEvidence??{failed:req.hasErrors,pending:req.turnStatus==='active',changed:false}
  const shape=(reason:string,id?:string)=>{wholeIssues++;shapeIssues.add(reason);if(id)tainted.add(id)}
  const content=(reason:string,id?:string)=>{wholeIssues++;contentIssues.add(reason);if(id)tainted.add(id)}
  const assess=(source:unknown,limit:number,f:GenerationFactScope,id?:string,keepReceipt=false,optional=false):string|undefined=>{
    if(source===undefined)return
    const qopt=strictP028?{allowBusinessExclusions:true}:undefined
    if(strictP028&&req.phase==='live'&&req.promptVersion===P028_GENERATION_PROMPT_VERSION){
      // A condensed negative that drops the measured subject is restored from
      // this action's unique complete public sentence, then revalidated inside
      // restoreRecordSubject (never from an unverified draft).
      const restored=restoreRecordSubject(source,limit,f,textKnown,true)
      if(restored){validPart=true;return restored}
    }
    const a=qualityText(source,limit,f,textKnown,qopt)
    if(managed&&strictP028&&keepReceipt&&a.issue==='unsupported-purpose'){
      const normalized=normalizeWitnessedPurpose(source,f)
      if(normalized&&Array.from(normalized).length<=limit){
        const checked=qualityText(normalized,limit,f,textKnown,qopt)
        if(!checked.issue&&checked.text===normalized){
          annotations.add('witnessed-purpose-rephrased');validPart=true;return checked.text
        }
      }
    }
    if(id&&keepReceipt&&a.issue==='unsupported-purpose'&&req.phase==='live'&&req.promptVersion===P028_GENERATION_PROMPT_VERSION){
      const restored=restoreRecordSubject(source,limit,f,textKnown,strictP028)??comparisonBreak(source,limit,f,textKnown,strictP028)
      if(restored){validPart=true;return restored}
    }
    if(a.issue){
      if(id&&a.issue==='contradicted-write')rejected.add(id)
      if(a.issue==='shape')shape(a.issue,id)
      else if(a.issue==='repetition'||a.issue==='echo'||a.issue==='incomplete')content(a.issue,id)
      else {wholeIssues++;factIssues.add(a.issue);if(id&&!(optional&&a.issue==='unsupported-purpose'))tainted.add(id)}
      if(keepReceipt&&(a.issue==='unsupported-purpose'||a.issue==='unsupported-verification')){
        const kept=verifiedReceiptPrefix(source,limit,f,textKnown,req,strictP028)
        if(kept){validPart=true;return kept}
      }
      return
    }
    if(a.text){validPart=true;if(keepReceipt&&a.text!==source){const compact=compactProvedBody(source,limit,f,textKnown,strictP028);if(compact)return compact}}
    return a.text
  }
  const list=(v:unknown,limit:number,count:number,f:GenerationFactScope,id?:string,optional=false):string[]|undefined=>{
    if(v===undefined)return
    if(!Array.isArray(v)||v.length>32){shape('invalid-list',id);return}
    return [...new Set(v.map(p=>assess(p,limit,f,id,false,optional)).filter((s):s is string=>!!s))].slice(0,count)
  }
  const finish=():GenerationAssessment=>{
    const deferred=req.phase!=='live'&&globalCovered?[]:[...targets].filter(id=>!covered.has(id)&&(!prior.has(id)||tainted.has(id)||rejected.has(id)))
    const reasons=[...new Set([...shapeIssues,...factIssues,...contentIssues])]
    const changed=globalAccepted||accepted.size>0
    if(req.phase==='live'&&changed&&targets.size>0&&!deferred.length&&reasons.length===0)globalCovered=true
    if(!changed&&!explicitUnchanged&&!reasons.length)reasons.push('empty-or-no-useful-content')
    // A good sibling is not proof that a tainted or deferred scope was reviewed.
    if(reasons.length||(req.phase==='live'&&deferred.length))globalCovered=false
    const status:GenerationQuality['status']=changed?(reasons.length||deferred.length?'partial':'adopted'):explicitUnchanged?'unchanged':'rejected'
    const quality:GenerationQuality={status,structure:classified&&!shapeIssues.size?'valid':'invalid',
      facts:!classified?'not-assessed':factIssues.size?(changed&&validPart?'partial':'fail'):validPart||explicitUnchanged?'pass':'not-assessed',acceptedUnitIds:[...accepted],coveredUnitIds:[...covered],
      rejectedUnitIds:[...rejected],deferredUnitIds:deferred,globalAccepted,globalCovered,...(waypointDeferred?{waypointDeferred:true as const}:{}),reasonCodes:reasons}
    attachProtocol(quality,finalProtocol)
    return {patch,warnings:[...new Set([...reasons,...annotations])],quality,...(finalProtocol?{protocol:finalProtocol}:{})}
  }
  const obj=generationObject(raw,strictP028)
  if(!obj){
    if(strictP028)finalProtocol=rawProtocol(req,raw,targets,scope,'invalid-or-truncated-json')
    else if(req.phase!=='live'&&typeof req.promptVersion==='string'&&P028_ANY.test(req.promptVersion)&&generationArray(raw)){
      finalProtocol=rawProtocol(req,raw,targets,scope,'summary-array-not-object')
      shape('summary-array-not-object');return finish()
    }
    shape('invalid-or-truncated-json');return finish()
  }
  if(strictP028){
    const inspected=inspectActionProtocol(obj,raw,req,allowed,scope,targets,false)
    finalProtocol=inspected.protocol
    if(!inspected.ok){
      classified=true
      for(const id of targets)rejected.add(id)
      for(const reason of inspected.protocol.rejectionReasons)shape(reason)
      return finish()
    }
  }
  if(obj.unchanged===true&&Object.keys(obj).length===1){
    classified=true
    if(req.phase!=='live'&&!req.lateCoverageOnly&&!req.staleWaypoint){shape('wrong-phase');return finish()}
    const newCritical=[...targets].filter(id=>!prior.has(id)&&(req.evidence[id]?.failed||req.evidence[id]?.approvalPending||req.evidence[id]?.partialEdit))
    for(const id of targets)if(prior.has(id))covered.add(id)
    if(newCritical.length){content('unreviewed-critical-target');for(const id of newCritical)rejected.add(id)}else explicitUnchanged=true
    globalCovered=explicitUnchanged && (!!req.globalPreviouslyReviewed||req.lateCoverageOnly)
    return finish()
  }
  const allowedTop=new Set(['units','activeHeadline','activeDetail','activeNext','turnSummary','topicReset','roleUpdates'])
  for(const k of Object.keys(obj))if(!allowedTop.has(k))shape('unknown-top-field')
  const units=Array.isArray(obj.units)?obj.units:[]
  if(obj.units!==undefined&&!Array.isArray(obj.units))shape('units-not-array')
  if(units.length>128){shape('too-many-actions');return finish()}
  const legacy=(u:unknown)=>isRecord(u)&&['extremeTitle','highSummary','mediumSummary','lowPoints','roleReason'].some(k=>Object.hasOwn(u,k))
  const anyLegacy=units.some(u=>legacy(u)&&isRecord(u)&&typeof u.unitId==='string'&&targets.has(u.unitId))
  if(req.lateCoverageOnly || (req.phase==='closeout'&&req.staleWaypoint&&!obj.turnSummary&&!units.length)){
    // Compatibility acknowledgements can consume only the previously checked historical indication.
    const v=assess(obj.activeHeadline??(isRecord(obj.turnSummary)?obj.turnSummary.doneSummary:undefined),48,turn)
    if(v&&!shapeIssues.size&&!factIssues.size){classified=true;explicitUnchanged=true;globalCovered=req.lateCoverageOnly||!!req.lateAnswerEvidence||!!req.globalPreviouslyReviewed}
    else if(!v&&!factIssues.size)shape('missing-scoped-output')
    return finish()
  }
  // Some deployed v1 adapters send both live/turn fields. Each item is checked individually regardless
  // of how any peer spells its fields. A v1 item cannot relax fact checks or expand target IDs.
  const allowUnits=req.phase==='live'||req.phase==='closeout'&&anyLegacy
  if(units.length&&allowUnits){
    classified=true;const counts=new Map<string,number>()
    for(const e of units)if(isRecord(e)&&typeof e.unitId==='string')counts.set(e.unitId,(counts.get(e.unitId)||0)+1)
    for(const e of units){
      if(!isRecord(e)||typeof e.unitId!=='string'||!targets.has(e.unitId)){shape('foreign-or-missing-action');continue}
      const id=e.unitId
      if(counts.get(id)!==1){shape('duplicate-action',id);rejected.add(id);continue}
      const u:NonNullable<AiSummaryPatch['units']>[number]={unitId:id},facts=req.evidence[id]??{failed:false,pending:false,changed:false}
      if(!req.evidence[id]){shape('missing-addressed-facts',id);rejected.add(id);continue}
      const permitted=new Set(['unitId','title','body','why','points','role','extremeTitle','highSummary','mediumSummary','lowPoints','roleReason','attachToUnitId','groupWithPrevId','groupTitle','isDirectionChange','isDeadEnd'])
      // A self-edit is a replacement, not a second fact source. Only the
      // active full contract can offer one. Never merge an old title/body
      // alias into a correction or revive a rejected draft on error.
      const hasRevision=Object.hasOwn(e,'revisedText')
      if(hasRevision){
        if(!req.reviewBody||req.phase!=='live'||req.promptVersion!==P028_GENERATION_PROMPT_VERSION||
           typeof e.body!=='string'||!e.body.trim()||e.body.length>512||
           typeof e.revisedText!=='string'||!e.revisedText.trim()||e.revisedText.length>512||
           e.highSummary!==undefined||e.mediumSummary!==undefined||e.extremeTitle!==undefined){
          shape('invalid-revision',id);rejected.add(id);continue
        }
        permitted.add('revisedText')
      }
      let proposed=hasRevision?e.revisedText:e.body
      if(strictP028&&req.phase==='live'&&hasRevision&&typeof proposed==='string'){
        const n=req.completedChildren
        if(n&&[proposed,e.title,e.extremeTitle,e.mediumSummary,e.highSummary].some(s=>typeof s==='string'&&
          /(?:^|[，。；：])(?:当前|目前|现在)?(?:仍在等|还在等|仍需等|还需等|正在等)(?:待)?[^，。；]{0,10}(?:子智能体|子代理|子任务)(?:完成|结束|返回|回复|收尾|的结果|[，。；]|$)|(?:^|[，。；：])(?:子智能体|子代理|子任务)(?:仍在运行|尚未返回|仍未结束)/u.test(s))){
          content('unsupported-state',id);rejected.add(id);continue
        }
        // Require both the current unit's explicit public report and one
        // independent terminal notice per launch. Only narrow the subject;
        // a finished child does not establish whole-task success.
        const match=/^([一两二三四五六七八九]|[1-9])(?:位|名|个)(子智能体|子代理)(?:现)?(?:均|都)已完成(?=[，。；])/u.exec(proposed)
        if(match){
          const count=Number(match[1])||'零一二三四五六七八九'.indexOf(match[1].replace('两','二'))
          const latest=facts.publicPurpose?.slice(req.stageOffsets?.get(id)??0)??''
          const lead=/^([一两二三四五六七八九]|[1-9])(?:位|名|个)(?:子智能体|子代理)(?:现)?(?:均|都)已完成(?=[，。；])/u.exec(latest)
          if(!n||count!==n||!lead||lead[1]!==match[1]||facts.failed||facts.pending||facts.approvalPending){
            content('unsupported-state',id);rejected.add(id);continue
          }
          proposed=match[1]+'位'+match[2]+'已结束'+proposed.slice(match[0].length)
        }
        if(typeof proposed==='string')proposed=compactExcess(proposed,facts)
      }
      // Keep scope and modality. Only translate a confirmed receipt reference
      // in the final self-edit, never the user's words or the stored source.
      const candidate=hasRevision&&strictP028&&req.phase==='live'&&typeof proposed==='string'&&
        req.readsAfterUpdate?.has(id)&&!facts.failed&&!facts.pending&&!facts.approvalPending
        ?proposed.replace(/^初步结论是[，,]/u,'初步看，').replace(
          /(^|[。；，])((?:批准确认件|批准文件|审批文件|批准函|审批表|授权书))已有读取回执但未核实(?=[，。；]|$)/gu,
          (all,prefix,name)=>facts.publicPurpose?.includes(name)?prefix+name+'仍需复核':all)
          .replace(/(仍需复核|尚待核实)[，,](?:最终)?(?:口径|表述|结论|安排)(?:待复核|待核实)(?:[、，]本轮未收尾)?。$/u,'$1。')
        :proposed
      // Check the actual displayed revision before clipping. There is a later
      // read receipt, but no proof the agent understood or verified the file.
      if(strictP028&&req.phase==='live'&&req.readsAfterUpdate?.has(id)&&
         [candidate,e.title,e.extremeTitle,e.mediumSummary,e.highSummary].some(s=>typeof s==='string'&&
          /(?:尚未|还没(?:有)?|仍未|暂未|未曾)(?:开始|进行|实际)?(?:读取|读到|查阅)|(?:not yet (?:been )?read|hasn['’]t been read|still unread)\b/iu.test(s))){
        content('unsupported-state',id);rejected.add(id);continue
      }
      for(const k of Object.keys(e))if(!permitted.has(k))shape('unknown-action-field',id)
      // FIX14 P028 contract has no attachment/group/direction output fields;
      // background IDs are context only. Never let the legacy attachment
      // aliases smuggle a background action into the output.
      if(strictP028&&['attachToUnitId','isDirectionChange','isDeadEnd'].some(k=>e[k]!==undefined))shape('unexpected-action-field',id)
      if(strictP028&&(e.groupWithPrevId!==undefined||e.groupTitle!==undefined))stageGroupProposals.set(id,{prev:e.groupWithPrevId,title:e.groupTitle})
      // Inspect every alias BEFORE choosing an admissible canonical rendering. Conflicting aliases
      // cannot hide a bad claim in an ignored field. Absent fields never erase prior evidence.
      // A task-topic heading can lack action-level evidence even though
      // the body correctly describes this call. Never license that heading
      // from the goal. Substitute only a complete, separately validated
      // failure clause, preserving the entire qualified body below.
      let heading=e.title
      if(req.phase==='live'&&facts.failed&&typeof heading==='string'&&typeof candidate==='string'&&
         e.extremeTitle===undefined&&e.role==='unclassified'&&qualityText(heading,16,facts,textKnown,strictP028?{allowBusinessExclusions:true}:undefined).issue==='unsupported-purpose'){
        const subject=/^(?:核对|检查|核实|排查)([\p{L}\p{N}._-]{2,12})$/u.exec(heading)?.[1]
        const clause=/^((?:测试|构建|检查)?命令执行失败)[，。]/u.exec(candidate)?.[1]
        if(subject&&clause&&turn.publicTaskContext?.includes(subject)&&
           !qualityText(candidate,profile.bodyChars,facts,textKnown,strictP028?{allowBusinessExclusions:true}:undefined).issue&&supportsCritical(facts,[clause])&&
           supportsCritical(facts,[candidate]))heading=clause
      }
       // Required action IDs and wire scope were checked above. Empty label
      // prose is not a factual claim; discard it without spoiling independent body review.
      const discardedHeading=strictP028&&isHarmlessHeading(heading)
      if(discardedHeading)annotations.add('empty-heading-dropped')
      const titleRaw=discardedHeading?undefined:assess(heading,16,facts,id),oldTitleRaw=assess(e.extremeTitle,16,facts,id)
      let title=titleRaw
      // Placeholder-title rejection applies only to the new canonical `title`
      // field. Legacy full aliases (extremeTitle) keep their R11.4.7 behaviour,
      // so old fixtures like "实时标题" remain accepted.
      if(title&&isPlaceholderTitle(title)){content('placeholder-title',id);title=undefined}
      const oldTitle=oldTitleRaw
      const excerpt=hasRevision&&typeof candidate==='string'?reviewExcerpt(candidate,profile.bodyChars,facts,textKnown,strictP028):undefined
      const prepared=hasRevision&&typeof candidate==='string'
        ?checkedPairText(excerpt??candidate,facts.publicPurpose,turn.publicTaskContext,profile.bodyChars):candidate
      // FIX14: never let a long natural paragraph be clipped to an isolated
      // trailing qualification and then adopted. Over the hard wire bound it is
      // rejected with an explicit reason before any display truncation.
      const hardCap=Math.min(256,2*profile.bodyChars+24)
      const rawBodyText=hasRevision?candidate:(e.body??e.mediumSummary??e.highSummary)
      if(strictP028&&typeof rawBodyText==='string'&&Array.from(rawBodyText.trim()).length>hardCap){
        content('body-too-long',id);rejected.add(id);continue
      }
      const assessedBody=assess(prepared,excerpt?Math.max(100,profile.bodyChars):profile.bodyChars,facts,id,true)
      const witnessed=assessedBody&&strictP028&&assessedBody===prepared?punctuateWitnessedSentence(assessedBody,facts,managed):assessedBody
      const body=witnessed&&witnessed!==assessedBody?assess(witnessed,profile.bodyChars,facts,id,true):assessedBody,medium=assess(e.mediumSummary,profile.bodyChars,facts,id,true),high=assess(e.highSummary,40,facts,id,true)
      if(hasRevision&&body&&dropsObservation(body,facts.publicPurpose,req.stageOffsets?.get(id),facts)){
        content('stage-observation-omitted',id);rejected.add(id);continue
      }
      if(hasRevision&&(!body||!isSubstantive(body)||!supportsCritical(facts,[body]))){
        if(typeof candidate==='string'&&Array.from(candidate.trim()).length>profile.bodyChars)content('body-too-long',id)
        else if(!tainted.has(id))content('critical-evidence-omitted',id)
        rejected.add(id);continue
      }
      const rawRevision=hasRevision&&typeof candidate==='string'?candidate.trim():undefined
      if(rawRevision&&Array.from(rawRevision).length>profile.bodyChars&&body)annotations.add('body-over-target')
      if(strictP028&&body&&!excerpt&&typeof rawBodyText==='string'&&Array.from(rawBodyText.trim()).length>profile.bodyChars){
        const stripTail=(s:string)=>s.replace(/\s+/gu,' ').trim().replace(/[。.!！?？]+$/u,'')
        if(!stripTail(rawBodyText).startsWith(stripTail(body))){content('body-too-long',id);rejected.add(id);continue}
      }
      // FIX14 self-check: the revisedText must not become telegraph or silently
      // drop grounded facts the draft already stated. When rejected, the
      // unverified draft is never used as a fallback.
      const naturalCandidate=body??medium??high
      if(discardedHeading&&(!naturalCandidate||!isSubstantive(naturalCandidate))){
        content('empty-heading-without-body',id);rejected.add(id);continue
      }
      if(strictP028&&naturalCandidate&&telegraphicProse(naturalCandidate)){
        content('telegraphic-prose',id);rejected.add(id);continue
      }
      if(hasRevision&&typeof e.body==='string'&&rawRevision&&body){
        const lost=revisionDroppedCriticalFacts(e.body,rawRevision,facts)
        if(lost){content(lost,id);rejected.add(id);continue}
      }
      // Current automatic requests: an ungrounded *optional* rationale
      // cannot suppress a separately verified body. Keep the partial outcome,
      // drop the rejected field, and never exempt the title, body, role,
      // critical coverage or contradictions from the normal validators.
      const separateExtras=req.promptVersion===P028_GENERATION_PROMPT_VERSION&&req.phase==='live'&&!!facts.publicPurpose&&!!title&&!!body&&body===candidate&&
        !tainted.has(id)&&!facts.failed&&!facts.approvalPending&&!facts.partialEdit&&
        (e.role==='spine'||e.role==='support'||e.role==='unclassified')&&
        e.isDirectionChange===undefined&&e.isDeadEnd===undefined&&e.attachToUnitId===undefined&&e.groupWithPrevId===undefined
      const why=assess(e.why,25,facts,id,false,separateExtras),reason=assess(e.roleReason,35,facts,id,false,strictP028),groupTitle=strictP028?undefined:assess(e.groupTitle,24,facts,id)
      const points=list(e.points,24,profile.points,facts,id,separateExtras)
      const oldPoints=list(e.lowPoints,24,profile.points,facts,id)
      if(title||oldTitle)u.extremeTitle=title||oldTitle
      // High tier = the first complete conclusion sentence (≤40). Derived from the
      // validated canonical body so a long first sentence keeps its key negation
      // ("但未通过/尚未恢复") instead of being cut to a misleading prefix.
      const canonicalBody=body||medium||high
      if(canonicalBody){
        // A real title does not make a placeholder body ("ok"/"done"/"已完成")
        // reviewable: drop the vague body, taint the unit and never cover it.
        if(isSubstantive(canonicalBody)){
          u.mediumSummary=canonicalBody
          const compact=high||deriveHighSummary(canonicalBody,40)
          if(compact)u.highSummary=compact
        } else content('vague-action-body',id)
      }
      if(why||reason)u.roleReason=why||reason
      if(e.role!==undefined){if(typeof e.role==='string'&&ROLES.has(e.role)){if(supportsRole(e.role,u.roleReason,facts))u.role=e.role as UnitBranchRole;else if(strictP028&&(e.role==='spine'||e.role==='support')){u.role='unclassified';annotations.add('unsupported-role-demoted')}else{u.role='unclassified';factIssues.add('unsupported-role');tainted.add(id)}}else shape('unknown-role',id)}
      const pts=[...new Set([...(points??[]),...(oldPoints??[])])].filter(s=>s!==u.mediumSummary&&s!==u.extremeTitle).slice(0,profile.points)
      if(pts.length)u.lowPoints=pts
      if(groupTitle)u.groupTitle=groupTitle
      if(!strictP028){
        if(e.attachToUnitId!==undefined){if(typeof e.attachToUnitId==='string'&&refs.has(e.attachToUnitId)&&attach.has(e.attachToUnitId))u.attachToUnitId=e.attachToUnitId;else shape('invalid-attachment',id)}
        if(e.groupWithPrevId!==undefined){if(typeof e.groupWithPrevId==='string'&&known.has(e.groupWithPrevId)&&allowed.groupPrevByUnit?.[id]===e.groupWithPrevId)u.groupWithPrevId=e.groupWithPrevId;else shape('nonadjacent-group',id)}
        if(u.roleReason){for(const [key,role] of [['isDirectionChange','detour'],['isDeadEnd','ruled_out']] as const){if(typeof e[key]!=='boolean')continue;if(e[key]===false||supportsRole(role,u.roleReason,facts))u[key]=e[key];else{factIssues.add('unsupported-role');tainted.add(id)}}}
      }
      // Do not promote a leftover title/why to a generated edit after its write denial failed. Safe siblings remain independent.
      if(rejected.has(id))continue
      const prose=[u.extremeTitle,u.mediumSummary,u.highSummary,u.roleReason,...pts].filter((v):v is string=>!!v)
        if(!prose.some(isSubstantive)){content('no-action-information',id);rejected.add(id);continue}
        ;(patch.units??=[]).push(u);accepted.add(id)
        // Critical fact coverage must appear in the visible title/body/high line.
        // roleReason ("why") and optional detail points cannot substitute for it.
        const visibleCore=[u.extremeTitle,u.mediumSummary,u.highSummary].filter((v):v is string=>!!v)
        if(!tainted.has(id)&&supportsCritical(facts,visibleCore))covered.add(id)
        else if(!tainted.has(id))content('critical-evidence-omitted',id)
    }
  }else if(units.length && req.phase!=='live')shape('out-of-phase-actions')
  const globalBefore=()=>shapeIssues.size+factIssues.size+contentIssues.size
  const isLive=req.phase==='live'
  if(isLive){
    const before=globalBefore()
    for(const [k,max] of [['activeHeadline',24],['activeDetail',120],['activeNext',req.generationLength==='detailed'?60:36]] as const){
      if(obj[k]===undefined)continue
      classified=true;const text=assess(obj[k],max,turn)
      if(text && isSubstantive(text)){patch[k]=text;globalAccepted=true}
    }
    if(obj.roleUpdates!==undefined){
      classified=true
      if(!Array.isArray(obj.roleUpdates)||obj.roleUpdates.length>64)shape('invalid-role-updates')
      else{
        const rc=new Map<string,number>()
        for(const r of obj.roleUpdates)if(isRecord(r)&&typeof r.unitId==='string')rc.set(r.unitId,(rc.get(r.unitId)||0)+1)
        for(const r of obj.roleUpdates){
          if(!isRecord(r)||typeof r.unitId!=='string'||!targets.has(r.unitId)||rc.get(r.unitId)!==1){shape('invalid-role-target');continue}
          const id=r.unitId
          if(!req.evidence[id]||typeof r.newRole!=='string'||!ROLES.has(r.newRole)){shape('invalid-role-update',id);continue}
          const reason=assess(r.reason,35,req.evidence[id],id)
          if(reason&&isSubstantive(reason)){
            if(!supportsRole(r.newRole,reason,req.evidence[id])){factIssues.add('unsupported-role');tainted.add(id);rejected.add(id);continue}
            ;(patch.roleUpdates??=[]).push({unitId:id,newRole:r.newRole as UnitBranchRole,reason})
            accepted.add(id)
            if(!tainted.has(id)&&supportsCritical(req.evidence[id],[reason]))covered.add(id)
          }
        }
      }
    }
    if(globalAccepted && globalBefore()===before && (!req.hasErrors||supportsCritical(turn,[patch.activeHeadline??'',patch.activeDetail??'',patch.activeNext??''])))globalCovered=true
  }
  if(isRecord(obj.topicReset) && anyLegacy && typeof obj.topicReset.isTopicReset==='boolean'){
    classified=true;const r=assess(obj.topicReset.topicResetReason,35,turn)
    if(r && isSubstantive(r)){patch.topicReset={isTopicReset:obj.topicReset.isTopicReset,topicResetReason:r};globalAccepted=true}
  }
  if(isRecord(obj.turnSummary)&&(!isLive||anyLegacy)){
    classified=true;const s=obj.turnSummary,before=wholeIssues,t:NonNullable<AiSummaryPatch['turnSummary']>={}
    const rawDone=s.doneSummary
    const badDone=rawDone!==undefined&&typeof rawDone!=='string'
    if(badDone)shape('done-summary-not-string')
    const done=badDone?undefined:assess(rawDone,profile.bodyChars,turn,undefined,true)
    const issues=list(s.openIssues,45,4,turn),decisions=list(s.keyDecisions,45,Math.min(profile.points,2),turn)
    if(done&&isSubstantive(done)&&!repeatsPublicGoal(done,turn.publicTaskContext))t.doneSummary=done
    else if(done)content('vague-done-summary')
    if(issues?.some(x=>!isIssuePlaceholder(x)))t.openIssues=issues.filter(x=>!isIssuePlaceholder(x))
    if(decisions)t.keyDecisions=decisions
    if(typeof s.shiftFromPrev==='string'&&SHIFTS.has(s.shiftFromPrev))t.shiftFromPrev=s.shiftFromPrev as NonNullable<AiSummaryPatch['turnSummary']>['shiftFromPrev']
    const why=assess(s.topicResetReason,35,turn);if(why)t.topicResetReason=why
    if(typeof s.isTopicReset==='boolean')t.isTopicReset=s.isTopicReset
    const prose=[t.doneSummary,...(t.openIssues??[]),...(t.keyDecisions??[])].filter((v):v is string=>!!v)
    if(prose.some(isSubstantive)){
      patch.turnSummary=t;globalAccepted=true
      const critical=supportsCritical(turn,prose)
      if(before===wholeIssues && critical)globalCovered=true
      else {waypointDeferred=true;if(!critical)content('critical-turn-evidence-omitted')}
    }else content('empty-turn-summary')
  }else if(obj.turnSummary!==undefined)shape(!isLive&&!isRecord(obj.turnSummary)&&Array.isArray(obj.turnSummary)?'turn-summary-not-object':'wrong-phase-or-turn-schema')
  if(!classified){shape('no-applicable-field')}
  for(const id of tainted)covered.delete(id)
  // The provider merely suggests adjacency. The host-built map owns actual
  // membership; two covered actions in this exact batch and one common
  // neutral goal/object are required. Limit each group to a pair; never
  // hide a different role, a failure, or an independently uncertain detail.
  if(strictP028&&req.phase==='live'&&patch.units){
    const byId=new Map(patch.units.map(u=>[u.unitId,u])),used=new Set<string>()
    for(const id of req.targetUnitIds){
      const proposal=stageGroupProposals.get(id)
      if(!proposal)continue
      const candidate=req.stageGroupingCandidates?.get(id),prev=candidate?.prevId
      const a=prev?byId.get(prev):undefined,b=byId.get(id)
      const fa=prev?req.evidence[prev]:undefined,fb=req.evidence[id]
      const title=proposal.title
      if(!candidate||candidate.managedOnly&&!managed||!prev||proposal.prev!==prev||allowed.groupPrevByUnit?.[id]!==prev||
        !targets.has(prev)||!covered.has(prev)||!covered.has(id)||used.has(prev)||used.has(id)||
        !a||!b||!fa||!fb||!stageGroupEligible(fa)||!stageGroupEligible(fb)||
        a.role!==b.role||!(a.role==='spine'||a.role==='support')||
        typeof title!=='string'||Array.from(title).length>24||
        !(candidate.goal&&stageHeadingMatches(title,candidate.goal,managed)||candidate.object&&stageObjectTitle(title,candidate.object,managed))){
        annotations.add('stage-group-proposal-dropped');continue
      }
      const left=qualityText(title,24,fa,textKnown,{allowBusinessExclusions:true})
      const right=qualityText(title,24,fb,textKnown,{allowBusinessExclusions:true})
      if(left.issue||right.issue||left.text!==title||right.text!==title){annotations.add('stage-group-proposal-dropped');continue}
      b.groupWithPrevId=prev;b.groupTitle=title;used.add(prev);used.add(id)
    }
  }
  // A turn summary is not per-action acceptance. The phase-level waypoint has its own scope.
  // A checked waypoint is not evidence that every action in that turn received an interpretation.
  return finish()
}

/**
 * R11.4.8 light assessor: same factual/quality gates as the full path, but the
 * requested payload is only `{units:[{unitId,title,body}]}` / `{turnSummary:{doneSummary}}`.
 * Role, attachment and grouping fields are never adopted in light mode, so a
 * missing role preserves the existing role and a new unit stays unclassified.
 * Extra safe fields a small model may volunteer are validated and kept;
 * unsafe optional extras are dropped without rejecting the required prose.
 */
export function assessLightGenerationResponse(raw:string,req:GenerationRequest,allowed:ParseAllowed,hostSource?:unknown):GenerationAssessment{
  const managed=hostSource==='configured'||hostSource==='follow'
  const level:1|2=req.narrativeLevel===2?2:1
  const profile=LIGHT_GENERATION_PROFILES[req.generationLength]??LIGHT_GENERATION_PROFILES.balanced
  const bodyLimit=profile.bodyChars
  const scope=new Set(allowed.unitIds),targets=new Set(req.targetUnitIds.filter(id=>scope.has(id)))
  const known=new Set(targets),prior=new Set(req.previouslyAcceptedUnitIds??[])
  const accepted=new Set<string>(),covered=new Set<string>(),rejected=new Set<string>(),shapeIssues=new Set<string>(),factIssues=new Set<string>(),contentIssues=new Set<string>(),tainted=new Set<string>()
  const patch:AiSummaryPatch={}
  const annotations=new Set<string>()

  let globalAccepted=false,globalCovered=false,classified=false,validPart=false,waypointDeferred=false,wholeIssues=0
  const strictP028=isStrictP028Live(req)
  let finalProtocol:ActionProtocolDiagnostics|undefined
  const turn:GenerationFactScope=req.turnEvidence??{failed:req.hasErrors,pending:req.turnStatus==='active',changed:false}
  const shape=(reason:string,id?:string)=>{wholeIssues++;shapeIssues.add(reason);if(id)tainted.add(id)}
  const content=(reason:string,id?:string)=>{wholeIssues++;contentIssues.add(reason);if(id)tainted.add(id)}
  const assess=(source:unknown,limit:number,f:GenerationFactScope,id?:string,keepReceipt=false):string|undefined=>{
    if(source===undefined)return
    const a=qualityText(source,limit,f,known,strictP028?{allowBusinessExclusions:true}:undefined)
    if(managed&&strictP028&&keepReceipt&&a.issue==='unsupported-purpose'){
      const normalized=normalizeWitnessedPurpose(source,f)
      if(normalized&&Array.from(normalized).length<=limit){
        const checked=qualityText(normalized,limit,f,known,{allowBusinessExclusions:true})
        if(!checked.issue&&checked.text===normalized){
          annotations.add('witnessed-purpose-rephrased');validPart=true;return checked.text
        }
      }
    }
    if(a.issue){
      if(a.issue==='shape')shape(a.issue,id)
      else if(a.issue==='repetition'||a.issue==='echo'||a.issue==='incomplete')content(a.issue,id)
      else {wholeIssues++;factIssues.add(a.issue);if(id)tainted.add(id)}
      if(keepReceipt&&(a.issue==='unsupported-purpose'||a.issue==='unsupported-verification')){
        const kept=verifiedReceiptPrefix(source,limit,f,known,req)
        if(kept){validPart=true;return kept}
      }
      return
    }
    if(a.text){validPart=true;if(keepReceipt&&a.text!==source){const compact=compactProvedBody(source,limit,f,known);if(compact)return compact}}
    return a.text
  }
  const optional=(source:unknown,limit:number,f:GenerationFactScope,id?:string,ignoreRoleOnly=false):string|undefined=>{
    if(source===undefined)return
    const a=qualityText(source,limit,f,known,strictP028?{allowBusinessExclusions:true}:undefined)
    // Missing, chatty or malformed volunteered extras are still ignored. A factual
    // contradiction in a displayable field is different: keep its safe siblings,
    // but never classify the interpretation or its evidence as fully reviewed.
    if(a.issue && !(ignoreRoleOnly&&a.issue==='unsupported-role'&&typeof source==='string'&&!unsupportedExplanation(source,f)) && /^(?:unsupported-|contradicted-write$)/u.test(a.issue)){wholeIssues++;factIssues.add(a.issue);if(id)tainted.add(id)}
    return a.issue?undefined:a.text
  }
  const optionalList=(v:unknown,limit:number,count:number,f:GenerationFactScope,id?:string):string[]=>{
    if(!Array.isArray(v))return []
    return [...new Set(v.map(p=>optional(p,limit,f,id)).filter((s):s is string=>!!s))].slice(0,count)
  }
  const finish=():GenerationAssessment=>{
    const deferred=req.phase!=='live'&&globalCovered?[]:[...targets].filter(id=>!covered.has(id)&&(!prior.has(id)||tainted.has(id)||rejected.has(id)))
    const reasons=[...new Set([...shapeIssues,...factIssues,...contentIssues])]
    const changed=globalAccepted||accepted.size>0
    if(req.phase==='live'&&changed&&targets.size>0&&!deferred.length&&reasons.length===0)globalCovered=true
    if(!changed&&!reasons.length)reasons.push('empty-or-no-useful-content')
    if(reasons.length||(req.phase==='live'&&deferred.length))globalCovered=false
    const status:GenerationQuality['status']=changed?(reasons.length||deferred.length?'partial':'adopted'):'rejected'
    const quality:GenerationQuality={status,structure:classified&&!shapeIssues.size?'valid':'invalid',
      facts:!classified?'not-assessed':factIssues.size?(changed&&validPart?'partial':'fail'):validPart?'pass':'not-assessed',acceptedUnitIds:[...accepted],coveredUnitIds:[...covered],
      rejectedUnitIds:[...rejected],deferredUnitIds:deferred,globalAccepted,globalCovered,...(waypointDeferred?{waypointDeferred:true as const}:{}),reasonCodes:reasons}
    attachProtocol(quality,finalProtocol)
    return {patch,warnings:[...new Set([...reasons,...annotations])],quality,...(finalProtocol?{protocol:finalProtocol}:{})}
  }
  const obj=generationObject(raw,strictP028)
  if(!obj){
    if(strictP028)finalProtocol=rawProtocol(req,raw,targets,scope,'invalid-or-truncated-json')
    else if(req.phase!=='live'&&typeof req.promptVersion==='string'&&P028_ANY.test(req.promptVersion)&&generationArray(raw)){
      finalProtocol=rawProtocol(req,raw,targets,scope,'summary-array-not-object')
      shape('summary-array-not-object');return finish()
    }
    shape('invalid-or-truncated-json');return finish()
  }
  const isLive=req.phase==='live'
  if(strictP028){
    const inspected=inspectActionProtocol(obj,raw,req,allowed,scope,targets,true)
    finalProtocol=inspected.protocol
    if(!inspected.ok){
      classified=true
      for(const id of targets)rejected.add(id)
      for(const reason of inspected.protocol.rejectionReasons)shape(reason)
      return finish()
    }
  }
  if(isLive){
    const units=obj.units
    if(!Array.isArray(units)){shape(units===undefined?'missing-units':'units-not-array');return finish()}
    classified=true
    if(units.length===0){shape('empty-units');return finish()}
    if(units.length>128){shape('too-many-actions');return finish()}
    const counts=new Map<string,number>()
    for(const e of units)if(isRecord(e)&&typeof e.unitId==='string')counts.set(e.unitId,(counts.get(e.unitId)||0)+1)
    for(const e of units){
      if(!isRecord(e)||typeof e.unitId!=='string'||!targets.has(e.unitId)){shape('foreign-or-missing-action');continue}
      const id=e.unitId
      if(counts.get(id)!==1){shape('duplicate-action',id);rejected.add(id);continue}
      const facts=req.evidence[id]
      if(!facts){shape('missing-addressed-facts',id);rejected.add(id);continue}
      // Required light text: title + body (legacy compatible aliases are inspected,
      // never trusted over the required pair). Extra fields (role/why/points/…)
      // are validated in isolation below and can never relax these checks.
      const discardedHeading=strictP028&&isHarmlessHeading(e.title)
      if(discardedHeading)annotations.add('empty-heading-dropped')
      const titleNew=discardedHeading?undefined:assess(e.title,16,facts,id)
      const oldTitle=titleNew?optional(e.extremeTitle,16,facts,id):assess(e.extremeTitle,16,facts,id)
      const title=titleNew??oldTitle
      const assessedBody=e.body!==undefined?assess(e.body,bodyLimit,facts,id,true):(e.mediumSummary!==undefined?assess(e.mediumSummary,bodyLimit,facts,id,true):assess(e.highSummary,bodyLimit,facts,id,true))
      const witnessed=assessedBody&&strictP028&&assessedBody===e.body?punctuateWitnessedSentence(assessedBody,facts,managed):assessedBody
      const rawBody=witnessed&&witnessed!==assessedBody?assess(witnessed,bodyLimit,facts,id,true):assessedBody
      // v1 aliases never override canonical light prose, but cannot hide a second
      // contradictory assertion behind an otherwise admissible canonical field.
      if(e.body!==undefined)optional(e.mediumSummary,bodyLimit,facts,id)
      if(e.body!==undefined||e.mediumSummary!==undefined)optional(e.highSummary,bodyLimit,facts,id)
      if(titleNew&&isPlaceholderTitle(titleNew)){content('placeholder-title',id);rejected.add(id);continue}
      if(!title&&!discardedHeading)shape('missing-action-title',id)
      if(!rawBody)shape('missing-action-body',id)
      if((!title&&!discardedHeading)||!rawBody){rejected.add(id);continue}
      if(!isSubstantive(rawBody)){content('vague-action-body',id);rejected.add(id);continue}
      if(strictP028&&telegraphicProse(rawBody)){content('telegraphic-prose',id);rejected.add(id);continue}
      const u:NonNullable<AiSummaryPatch['units']>[number]={unitId:id,...(title?{extremeTitle:title}:{}),mediumSummary:rawBody}
      const high=deriveHighSummary(rawBody,40)
      u.highSummary=high||rawBody
      // Optional safe extras: why/roleReason + points; role is deliberately never
      // read here (light never adopts a role or reclassifies a unit).
      const whyNew=optional(e.why,25,facts,id,true),whyOld=optional(e.roleReason,35,facts,id,true),whyRaw=whyNew??whyOld
      // A "why" that merely paraphrases prompt/field/statistics words is meta
      // chatter, not a reason: drop only the optional why, keep title/body.
      const why=whyRaw&&isSubstantive(whyRaw)&&!/(?:有公开依据|公开依据\s*[:：]|依据\s*[:：]|无公开依据|未报告测试统计|退出码记录|命令执行状态|字段名|字段值|枚举值|规则要求|证据字段|状态字段)/u.test(whyRaw)&&whyRaw!==title&&whyRaw!==rawBody?whyRaw:undefined
      if(why)u.roleReason=why
      const pts=[...new Set([...optionalList(e.points,24,3,facts,id),...optionalList(e.lowPoints,24,3,facts,id)])].filter(s=>s!==u.mediumSummary&&s!==u.extremeTitle).slice(0,3)
      if(pts.length)u.lowPoints=pts
      const visibleCore=[u.extremeTitle,u.mediumSummary,u.highSummary].filter((v):v is string=>!!v)
      if(!visibleCore.some(isSubstantive)){content('no-action-information',id);rejected.add(id);continue}
      ;(patch.units??=[]).push(u);accepted.add(id)
      if(!tainted.has(id)&&supportsCritical(facts,visibleCore))covered.add(id)
      else if(!tainted.has(id))content('critical-evidence-omitted',id)
    }
    return finish()
  }
  // Closeout / backfill: only the turn summary is requested. A units field is
  // ignored rather than adopted (never re-buy per-action prose in this shape).
  const ts=obj.turnSummary
  if(!isRecord(ts)){shape(ts===undefined?'missing-turn-summary':'turn-summary-not-object');return finish()}
  classified=true
  const before=wholeIssues
  const t:NonNullable<AiSummaryPatch['turnSummary']>={}
  const lightDoneRaw=ts.doneSummary,badLightDone=lightDoneRaw!==undefined&&typeof lightDoneRaw!=='string'
  if(badLightDone)shape('done-summary-not-string')
  const doneRaw=badLightDone?undefined:assess(lightDoneRaw,bodyLimit,turn,undefined,true)
  const done=doneRaw&&isSubstantive(doneRaw)&&!repeatsPublicGoal(doneRaw,turn.publicTaskContext)?doneRaw:undefined
  if(!doneRaw)shape('missing-done-summary')
  else if(!done)content('vague-done-summary')
  if(done){
    t.doneSummary=done
    if(level===2){
      // Only non-empty, validated arrays update the waypoint; absence or [] never
      // clears existing openIssues or pretends the turn has no remaining work.
      const issueValues=Array.isArray(ts.openIssues)?ts.openIssues.filter(x=>typeof x!=='string'||!isIssuePlaceholder(x)):ts.openIssues
      const issues=optionalList(issueValues,45,4,turn).filter(x=>!isIssuePlaceholder(x))
      if(issues.length)t.openIssues=issues
      const decisions=optionalList(ts.keyDecisions,45,2,turn)
      if(decisions.length)t.keyDecisions=decisions
    }
    const prose=[t.doneSummary,...(t.openIssues??[]),...(t.keyDecisions??[])].filter((v):v is string=>!!v)
    patch.turnSummary=t;globalAccepted=true
    const critical=supportsCritical(turn,prose)
    if(before===wholeIssues&&critical)globalCovered=true
    else {waypointDeferred=true;if(!critical)content('critical-turn-evidence-omitted')}
  }
  return finish()
}
/** Former public parser retained for integrators who expect invalid replies to throw.
 * Callers that book usage or move coverage must use the quality, not a non-throwing empty patch. */
export function parseGenerationResponse(raw:string,req:GenerationRequest,allowed:ParseAllowed):GenerationAssessment{
  const a=assessGenerationResponse(raw,req,allowed)
  if(a.quality.status==='rejected')throw new SummaryParseError(a.quality.reasonCodes.join(', ')||'no useful summary')
  return a
}
