/** R12 task-oriented verified view. A is composed from the same scoped tool/receipt
 * facts as B and C. This projection is pure, has no hidden reasoning, never
 * changes a receipt, coverage, cache or model request, and never infers whether
 * all requirements have been met from a turn ending. */
import type { IntentUnit, SessionJourney, ToolActivity, TurnJourney } from './types.ts'
import { resolveTurnOutcome } from './types.ts'
import { confirmedOperationReceipt, operationFailureOf, projectToolReceipt } from './summarizer/receiptFacts.ts'
import { safePublicTarget,windowsReadErrorName,confirmedBaseNames } from './fileOutcome.ts'
import { privateProse, redactSecrets } from './redact.ts'
import { redactFocusSecrets } from './liveView.ts'
import { errorReviewForTurn } from './errorReview.ts'
import { safeUnitNarrative, safeUnitsNarrative } from './displayNarrative.ts'
import {control,controlText,coordinationNotices,noticeText} from './coordination.ts'
import { completeCurrentPublicReport } from './localProgress.ts'
import { publicProgressExcerpt } from './summarizer/prompts.ts'

export type BriefState='working'|'waiting-user'|'waiting-receipt'|'needs-review'|'reply-sent'|'ended'|'interrupted'|'no-turn'
export type BriefKind='current'|'why'|'progress'|'review'|'excluded'|'intervention'|'next'|'reported'
export type BriefConfidence='confirmed'|'pending'|'ai-interpretation'|'reported'
/** Internal routing only; never put these IDs into text or model input. All
 * call IDs belong to this particular selected turn and member unit. */
export interface BriefRef {turnId:string;turnIndex:number;unitId?:string;callIds?:string[];eventSeq?:number;coordinationNoticeSeq?:number}
export interface BriefItem {key:string;kind:BriefKind;confidence:BriefConfidence;code:string;text:string;textEn:string;ref:BriefRef;related?:BriefRef[]}
export interface TaskBrief {
 turnId?:string;turnIndex?:number;state:BriefState;goal:string
 current:BriefItem[];why:BriefItem[];progress:BriefItem[];review:BriefItem[];excluded:BriefItem[];intervention:BriefItem[];next:BriefItem[];reported:BriefItem[]
}
export interface TaskBriefOptions {turnId?:string;factsOnly?:boolean;now?:number}

type Pair=[zh:string,en:string]
type Scoped={u:IntentUnit;t:ToolActivity}
const uniq=(a:readonly string[])=>[...new Set(a)]
const pathKey=(p:string)=>p.replace(/\\/gu,'/')
const clamp=(s:string,n:number)=>Array.from(s).length<=n?s:Array.from(s).slice(0,n-1).join('')+'…'
function empty():TaskBrief{return {state:'no-turn',goal:'',current:[],why:[],progress:[],review:[],excluded:[],intervention:[],next:[],reported:[]}}
const opaque=/\b(?=[\w-]{24,}\b)(?=[\w-]*[A-Za-z])(?=[\w-]*\d)[\w-]{24,}\b/gu
/** Only public/user-visible, already-bounded source labels. Refuse suspicious
 * labels instead of cutting a secret at a convenient length. Not a general
 * redactor for arbitrary argument bodies, code, stdout or subprocess messages. */
function publicLine(input:unknown,n=80):string{
 if(typeof input!=='string')return ''
 if(privateProse(input))return ""
 let v=redactFocusSecrets(redactSecrets(input)).replace(/[\p{Cc}]/gu,' ').replace(/\s+/gu,' ').trim()
 v=v.replace(/(--(?:token|password|passwd|secret|api[_-]?key|authorization)\s+)(?:"[^"]*"|'[^']*'|\S+)/giu,'$1[已隐藏]').replace(/\b[A-Za-z]:[\\/][^\s,，;；"'<>]+/gu,'[路径]').replace(/(?:^|\s)\/(?:home|Users|root|tmp|var|mnt)\/[^\s,，;；"'<>]+/gu,' [路径]').replace(opaque,'[已隐藏]')
 if(/(?:\.env(?:\b|\.)|\b(?:id_rsa|id_ed25519|credentials?|private[_ .-]?key)\b|\.(?:pem|pfx|key)\b)/iu.test(v))return ''
 return clamp(v,n)
}
function goalFor(t:TurnJourney){return publicLine(t.userPromptBrief,100)}
/** An already committed visible assistant message is evidence of what was
 * reported, never independent evidence that the reported business finding is
 * true. No raw transcript, hidden reasoning, draft/live stream, arbitrary tool
 * output, or newly exported/cached progress text. Fail closed on clipped or
 * redacted source text; a truncated affirmative clause can lose a negation. */
export function safeReportedText(t:TurnJourney,latestSeq:number):string {
 const f=t.finalAnswer
 if(!f||!Number.isSafeInteger(f.seq)||f.seq!<=0||f.seq!>latestSeq||typeof f.excerpt!=='string'||!Number.isSafeInteger(f.chars))return ''
 const x=f.excerpt.trim().replace(/\s+/gu,' '),count=Array.from(x).length
 if(count<4||count>160||f.chars!==count)return ''
 if(/\[(?:REDACTED|已隐藏|已隐去)|Bearer\s|<\/?(?:think|analysis|reasoning|tool_result|tool_output)\b|```|~~~|\S+@\S+\.\S+|https?:\/\//iu.test(x))return ''
 if(publicLine(x,160)!==x||!safeUnitsNarrative(x,t.units))return ''
 const scrub=publicProgressExcerpt(x,160,true),canonical=(s:string)=>s.replace(/[。；！？.!?;\s]/gu,'')
 // The existing public-only sanitizer removes sensitive/code/trace lines,
 // hidden tags, opaque values and incomplete unsafe material. Do not display
 // a shortened or partly reconstructed quote when it changed substantive text.
 if(!scrub||canonical(scrub)!==canonical(x))return ''
 return x
}
/** Filenames are clues to a task, not the task outcome. Keep relative suffixes
 * when basenames would conflate two actual files, never expose full paths. */
// Count distinct normalized target paths once per turn. For an ambiguous
// suffix retain a null marker instead of disclosing either full path.
function pathSuffixes(all:readonly string[]){
 const suffixes=new Map<string,string|null>()
 for(const p of new Set(all.map(pathKey))){
  const bits=p.split('/').filter(Boolean)
  for(let i=1;i<=Math.min(bits.length,2);i++){
   const k=bits.slice(-i).join('/')
   suffixes.set(k,suffixes.has(k)?null:p)
  }
 }
 return suffixes
}
function filePair(a:readonly string[],suffixes=pathSuffixes(a)):Pair{
 const paths=uniq(a.map(pathKey))
 const names=paths.map(p=>{
  if(!safePublicTarget(p))return ''
  const bits=p.split('/').filter(Boolean);let n=1
  while(n<Math.min(bits.length,3)){
   const k=bits.slice(-n).join('/')
   if(!suffixes.has(k)||suffixes.get(k)===p)break
   n++
  }
  if(/^(?:[A-Za-z]:|\/|~)/u.test(p)&&n>1)return ''
  const label=bits.slice(-n).join('/');return label&&Array.from(label).length<=45&&/^[\p{L}\p{N}_. /-]+$/u.test(label)&&publicLine(label,50)===label?label:''
 })
 const counts=new Map<string,number>();for(const n of names)if(n)counts.set(n,(counts.get(n)??0)+1)
 const visible=uniq(names.filter(n=>n&&counts.get(n)===1))
 if(!paths.length)return ['文件','files']
 if(!visible.length)return [paths.length+' 个文件',paths.length+' '+(paths.length===1?'file':'files')]
 const shown=visible.slice(0,3),remaining=paths.length-shown.length
 return [shown.join('、')+(remaining?' 等 '+paths.length+' 个文件':''),shown.join(', ')+(remaining?' and '+remaining+' more':'')]
}
const operations:Record<ToolActivity['intentCategory'],Pair>={read:['读取文件','Reading files'],search:['检索','Search'],edit:['修改文件','Editing files'],test:['测试','Tests'],build:['构建','Build'],command:['命令','Command'],web:['联网检索','Web search'],subagent:['子任务','Branch'],ask_user:['向你提问','Question'],other:['操作','Operation']}
function branchName(t:ToolActivity,i:number,branchLabels:ReadonlyMap<string,number>):Pair{
 const label=(t.targetSummary??'').trim(),clean=publicLine(label,36)
 if(clean&&label===clean&&/^[\p{L}\p{N} _.-]+$/u.test(clean)&&safePublicTarget(clean)&&clean.split(/\s+/u).every(safePublicTarget)&&branchLabels.get(label)===1)return [clean,clean]
 return ['第 '+i+' 项子任务','Branch '+i]
}
function targetFor(t:ToolActivity,other:readonly string[],suffixes:Map<string,string|null>):Pair{
 const readError=windowsReadErrorName(t,other)
 if(readError)return [readError,readError]
 const candidates=t.editedPaths?.length?t.editedPaths:t.targetPath?[t.targetPath]:[]
 if(candidates.length&&(t.isStructuredFileEdit||t.intentCategory==='read'))return filePair(candidates,suffixes)
 const labels=t.publicTestSubjects
 if(t.intentCategory==='test'&&Array.isArray(labels)&&labels.length>0&&labels.length<=3&&labels.every(s=>typeof s==='string'&&/^[a-z0-9_.-]{1,72}$/u.test(s)&&safePublicTarget(s)))return filePair(labels)
 const r=projectToolReceipt(t);if(r?.targets.length)return filePair(r.targets)
 return ['','']
}
function qualify(noun:Pair,target:Pair):Pair{return [noun[0]+(target[0]?' '+target[0]:''),noun[1]+(target[1]?' — '+target[1]:'')]}
function shellText(t:ToolActivity,subject:Pair):{pair:Pair;code:string;kind:'progress'|'review';confidence:BriefConfidence} {
 const r=t.commandReceipt
 const failure=(code:string,p:Pair)=>({code,pair:p,kind:'review' as const,confidence:'confirmed' as const})
 const unknown=(code:string,p:Pair)=>({code,pair:p,kind:'review' as const,confidence:'pending' as const})
 if(r?.noStart||r?.nonExecuting)return failure('command-not-started',[subject[0]+' 未执行目标操作',subject[1]+' did not run the requested operation'])
 if(r?.cancelled||r?.stopped||r?.signal)return failure('command-stopped',[subject[0]+' 已中止',subject[1]+' was stopped'])
 if(r?.timedOut)return failure('command-timeout',[subject[0]+' 超时',subject[1]+' timed out'])
 if(operationFailureOf(t)==='job-failed')return failure('background-job-failed',[subject[0]+' 的后台任务报告失败，命令退出码未确认',subject[1]+' background job reported failure; command exit unconfirmed'])
 // Distinct observations can both be true in one receipt. An explicit failed
 // case blocks all-pass and recovery even if the process itself exited zero.
 if(operationFailureOf(t)==='test-failed'){
  const n=r?.failed,u=r?.exitCode,detail=n&&n>0?n+' 项测试失败':'回执报告测试失败',english=n&&n>0?n+' tests failed':'the receipt reports a failing test'
  return failure('test-failed',[subject[0]+'：'+detail+(u!=null?'，退出码 '+u:''),subject[1]+': '+english+(u!=null?' (exit '+u+')':'')])
 }
 if(operationFailureOf(t)==='exit-nonzero'&&r?.exitCode!=null)return failure('command-nonzero',[subject[0]+' 执行失败（退出码 '+r.exitCode+'）',subject[1]+' exited unsuccessfully ('+r.exitCode+')'])
 if(t.isError===true||r?.jobFailure)return failure('operation-error',[subject[0]+' 返回错误',subject[1]+' returned an error'])
 if(confirmedOperationReceipt(t)){
  const n=r?.passed
  if(t.intentCategory==='test'){
   if(n!=null&&n>0)return {code:'test-reported-pass',pair:[subject[0]+' 正常退出；报告 '+n+' 项通过',subject[1]+' exited normally; '+n+' tests reported passing'],kind:'progress',confidence:'confirmed'}
   return {code:'test-exit-zero',pair:[subject[0]+' 正常退出，尚无用例通过数',subject[1]+' exited normally; case totals are unknown'],kind:'progress',confidence:'confirmed'}
  }
  return {code:'command-exit-zero',pair:[subject[0]+' 正常退出',subject[1]+' exited normally'],kind:'progress',confidence:'confirmed'}
 }
 const p=r?.passed
 return unknown('command-receipt-unknown',[subject[0]+(p&&p>0?'：报告 '+p+' 项通过，未确认最终执行结果':' 已返回，未确认最终执行结果'),subject[1]+(p&&p>0?': reports '+p+' passing; final outcome unconfirmed':' returned; final outcome unconfirmed')])
}

/** Build one selected-turn brief. All arrays retain scoped facts; presentation
 * may collapse them behind a details control, not silently delete the rest. */
export function taskBriefForJourney(journey:SessionJourney,options:TaskBriefOptions={}):TaskBrief{
 const turn=options.turnId!==undefined?journey.turns.find(t=>t.turnId===options.turnId):journey.turns.at(-1)
 if(!turn)return empty()
 const out={...empty(),turnId:turn.turnId,turnIndex:turn.turnIndex,goal:goalFor(turn)}
 const active=resolveTurnOutcome(turn,journey).state==='active'
 const unitById=new Map(turn.units.map(u=>[u.unitId,u]))
 const scopes:Scoped[]=turn.units.flatMap(u=>(u.tools??[]).filter(t=>t.turnId===turn.turnId&&t.sessionId===journey.sessionId).map(t=>({u,t})))
 // An exact per-unit membership check, never a match against a redacted
 // label, basename, roleReason, command description or neighboring call.
 const perUnit=new Map<IntentUnit,Set<string>>(),perCall=new Map<string,Scoped[]>()
 for(const s of scopes){const a=perUnit.get(s.u)??new Set<string>();a.add(s.t.toolCallId);perUnit.set(s.u,a);const b=perCall.get(s.t.toolCallId)??[];b.push(s);perCall.set(s.t.toolCallId,b)}
 const ref=(u?:IntentUnit,ids?:string[]):BriefRef=>({turnId:turn.turnId,turnIndex:turn.turnIndex,...(u?{unitId:u.unitId}:{}),...(u&&ids?.length?{callIds:uniq(ids.filter(id=>perUnit.get(u)?.has(id)))}:{})})
 const byCall=(id:string):BriefRef|undefined=>{const ss=perCall.get(id);return ss?.length===1?ref(ss[0].u,[id]):undefined}
 const keys=new Set<string>(),grouped=new Map<string,BriefItem>()
 const item=(kind:BriefKind,code:string,confidence:BriefConfidence,pair:Pair,r:BriefRef=ref(),related?:BriefRef[],exactPaths?:readonly string[])=>{
  // Only redundant positive display observations of the same exact raw
  // path labels within one owning action are combined. This does not assert
  // filesystem identity across hosts or group different actions. Identical
  // basenames or unknown outcomes are not identities.
  // Keep all prior refs; the primary opens the latest owning action.
  const groupKey=r.unitId&&exactPaths?.length&&exactPaths.every(safePublicTarget)?JSON.stringify([kind,code,r.unitId,uniq(exactPaths.map(pathKey)).sort()]):''
  const old=groupKey?grouped.get(groupKey):undefined
  if(old){old.related=[...(old.related??[]),old.ref,...(related??[])];old.ref=r;return}
  const key=JSON.stringify([kind,code,r.unitId??'',r.callIds??[],r.eventSeq??null,pair[0]])
  if(keys.has(key))return;keys.add(key);const row={key,kind,code,confidence,text:pair[0],textEn:pair[1],ref:r,...(related?.length?{related}:{} )};out[kind].push(row);if(groupKey)grouped.set(groupKey,row)
 }
 const allFiles=scopes.flatMap(({t})=>[...(t.editedPaths??[]),...(t.confirmedEditedPaths??[]),...(t.failedEditedPaths??[]),...(t.targetPath?[t.targetPath]:[])])
 const br=scopes.filter(({t})=>t.intentCategory==='subagent'&&!['query','send','wait','timeout'].includes(control(t)??'')),brLabels=new Map<string,number>()
 const suffixes=pathSuffixes(allFiles),branchOrder=new Map<ToolActivity,number>()
 br.forEach(({t},i)=>{
   const name=t.targetSummary?.trim()??''
   brLabels.set(name,(brLabels.get(name)??0)+1)
   if(!branchOrder.has(t))branchOrder.set(t,i+1)
 })
 const review=errorReviewForTurn(turn,active?journey.activeStatus:undefined,{factsOnly:true})
 const unresolvedCallIds=new Set<string>()
 const recoveredCallIds=new Set<string>()
 for(const e of review.items){
  const u=unitById.get(e.unitId);if(!u)continue
  if(e.toolCallId)(e.recovery==='recovered'?recoveredCallIds:unresolvedCallIds).add(e.toolCallId)
  const r=ref(u,e.toolCallId?[e.toolCallId]:undefined)
  const later=e.evidenceToolCallIds.flatMap(id=>byCall(id)??[])
  if(e.recovery==='recovered'){
   const cat=e.toolCallId?perCall.get(e.toolCallId)?.find(s=>s.u===u)?.t.intentCategory:undefined
   const subject=cat?operations[cat]:['此前操作','Earlier operation'] as Pair
   const label=e.target&&safePublicTarget(e.target)&&publicLine(e.target,42)===e.target?e.target:''
   const desc=qualify(subject,[label,label])
   item('progress','linked-recovery','confirmed',[desc[0]+'的报错已有对应恢复证据',desc[1]+': earlier error has linked recovery evidence'],r,later)
   continue
  }
  if(e.neutralRetry){const z=byCall(e.neutralRetry.toolCallId);if(z&&z.unitId===e.neutralRetry.unitId)item('why','retry-linked','confirmed',['此前同一操作报错；后续调用尚不能证明恢复','Earlier linked operation failed; its later attempt does not establish recovery'],r,[z])}
 }
 let pendingExact=0,questionExact=0
 for(const {u,t}of scopes){
  const r=ref(u,[t.toolCallId]),target=targetFor(t,allFiles,suffixes),subject=t.intentCategory==='subagent'?branchName(t,branchOrder.get(t)??0,brLabels):qualify(operations[t.intentCategory],target)
  const coordination=control(t)
  if(coordination&&t.isError!==true&&!t.approval?.pending){
   const pending=t.endedAt===undefined||t.isError===undefined||coordination==='launch'
   item(pending?(active?'current':'review'):'progress','coord-'+coordination,pending?'pending':'confirmed',
    [controlText(t,subject[0]),controlText(t,subject[1],true)],r)
   const notices=coordinationNotices(t)
   for(const n of notices)if(n.seq<=journey.latestSeq&&notices[0]?.activationSeq===t.resultSeq)item('progress','coord-notice','reported',
    [noticeText(n,subject[0]),noticeText(n,subject[1],true)],{...r,eventSeq:n.seq,coordinationNoticeSeq:n.seq})
   if(t.coordinationNoticesTruncated)item('review','coord-notice-limit','pending',['更晚成员通知超出当前索引容量，请查原对话','Later notices exceed the local index; check the original conversation'],r)
   continue
  }
  if(t.endedAt===undefined){
   const a=t.approval
   if(active&&a?.pending){pendingExact++;item('intervention','approval-request','confirmed',[subject[0]+' 等待你的批准',subject[1]+' awaits your approval'],r);continue}
   if(active&&t.intentCategory==='ask_user'){questionExact++;item('intervention','question-request','confirmed',['有问题需要你回答','A question needs your answer'],r);continue}
   const states=a?.states.filter(s=>s!=='pending')??[],stable=states.length>0&&states.every(s=>s===states[0])?states[0]:undefined
   if(stable==='allowed-once'){item(active?'current':'review','permission-granted','pending',[subject[0]+' 已获准，尚无执行回执',subject[1]+' was authorized; execution unconfirmed'],r);continue}
   if(stable==='rejected'||stable==='cancelled'){item('review','permission-ended','confirmed',[subject[0]+(stable==='rejected'?' 的审批已拒绝':' 的审批已取消')+'，尚无执行回执',subject[1]+(stable==='rejected'?': authorization rejected':': authorization canceled')+'; execution unconfirmed'],r);continue}
   if(a&&states.length){item('review','approval-unclear','pending',[subject[0]+' 的审批结果及执行均待核查',subject[1]+': authorization and execution need checking'],r);continue}
   item(active?'current':'review','awaiting-receipt','pending',[subject[0]+' 尚无回执',subject[1]+' has no receipt yet'],r);continue
  }
  const spec=t.commandReceipt
  const explicitTestFailure=t.intentCategory==='test'&&spec?.terminalMarker===true&&spec.exitCode===1&&
    (spec.terminal==='exit-code'||spec.terminal==='persistent-exit')&&Number.isSafeInteger(spec.failed)&&(spec.failed??0)>0&&spec.sawFailedCase===true&&operationFailureOf(t)==='test-failed'
  if(t.statusOnly&&t.isError===undefined&&t.resultSeq!==undefined&&!explicitTestFailure){
   const tag=t.toolName==='read_image'?['读图','Image read']:t.toolName==='present'?['交付请求','Delivery request']:t.toolName==='load_workspace_dependencies'?['环境检查','Environment check']:['命令','Command']
   item('review','receipt-recorded','pending',[tag[0]+'已返回，结果未核实',tag[1]+' returned; outcome unverified'],r)
   continue
  }
  const receipt=t.commandReceipt
  if(receipt?.terminal==='background'||(t.isBackground&&t.isError!==true&&!confirmedOperationReceipt(t)&&!operationFailureOf(t)&&!receipt?.jobFailure&&!receipt?.cancelled&&!receipt?.signal&&!receipt?.stopped&&!receipt?.timedOut)){
   const n=receipt?.failed,reported=!!(n&&n>0)||receipt?.sawFailedCase===true
   const zh=reported?(n&&n>0?'，回执报告 '+n+' 项测试失败':'，回执报告失败用例'):''
   const en=reported?(n&&n>0?'; reports '+n+' failing tests':'; reports a failing test'):''
   item(active?'current':'review','background-receipt','pending',[subject[0]+' 的后台回执'+zh+'，最终结果待确认',subject[1]+' background receipt'+en+'; final outcome unconfirmed'],r);continue
  }
  if(t.isStructuredFileEdit){
   const confirmed=uniq(t.confirmedEditedPaths??[]),failed=uniq(t.failedEditedPaths??[]),known=new Set([...confirmed,...failed].map(pathKey)),missing=uniq((t.editedPaths??(t.targetPath?[t.targetPath]:[])).filter(p=>!known.has(pathKey(p))))
   const safeName=confirmed.length===1&&/^[a-z]:\//iu.test(confirmed[0]!)&&t.editOutcome==='success'&&t.isError===false?confirmedBaseNames(confirmed,allFiles)[0]:undefined
   const good=safeName?[safeName,safeName]:filePair(confirmed,suffixes),bad=filePair(failed,suffixes),unknown=filePair(missing,suffixes)
   if(confirmed.length)item('progress','files-confirmed','confirmed',[good[0]+' 已确认修改',good[1]+' confirmed modified'],r,undefined,confirmed)
   if(failed.length&&(!recoveredCallIds.has(t.toolCallId)||unresolvedCallIds.has(t.toolCallId)))item('review','files-failed','confirmed',[bad[0]+' 修改失败',bad[1]+' failed to update'],r)
   if(missing.length||(!confirmed.length&&!failed.length)){
    item('review','files-unconfirmed','pending',[(missing.length?unknown[0]:target[0]||'文件')+' 的修改结果尚未确认',(missing.length?unknown[1]:target[1]||'File')+' update remains unconfirmed'],r)
   }
   continue
  }
  if(t.intentCategory==='test'||t.intentCategory==='build'||t.intentCategory==='command'||t.commandReceipt){
   const s=shellText(t,subject);if(s.kind==='review'&&recoveredCallIds.has(t.toolCallId)&&!unresolvedCallIds.has(t.toolCallId))continue
   item(s.kind,s.code,s.confidence,s.pair,r);continue
  }
  if(t.intentCategory==='subagent'){
   if(t.isError===true)item(recoveredCallIds.has(t.toolCallId)?'progress':'review','branch-error','confirmed',[subject[0]+' 返回错误回执',subject[1]+' returned an error receipt'],r)
   else if(t.isError===false)item('progress','branch-return','confirmed',[subject[0]+' 已返回回执',subject[1]+' returned a receipt'],r)
   else item('review','branch-unconfirmed','pending',[subject[0]+' 的回执状态待确认',subject[1]+' receipt status is unconfirmed'],r)
   continue
  }
  if(t.isError===true){
   if(!recoveredCallIds.has(t.toolCallId))item('review','operation-error','confirmed',[subject[0]+' 返回错误',subject[1]+' returned an error'],r)
   continue
  }
  if(confirmedOperationReceipt(t)){
   if(t.intentCategory==='read'&&t.targetPath)item('progress','read-confirmed','confirmed',['已查看 '+target[0], 'Viewed '+target[1]],r,undefined,[t.targetPath])
   if(t.intentCategory==='search'&&t.searchReceipt){
    // A bounded no-match conclusion is not proof that a solution is wrong or
    // that the requested object does not exist outside the searched scope.
    if(t.searchReceipt.noMatch)item('excluded','search-no-match','confirmed',['本次检索未找到匹配项（仅限此次检索）','This search found no match (within its scope)'],r)
    else{const locs=uniq(t.searchReceipt.locations.filter(p=>safePublicTarget(p)&&publicLine(p,90)===p&&/^(?:[\p{L}\p{N}_.-]+\/)*[\p{L}\p{N}_.-]+:\d+$/u.test(p)));if(locs.length)item('progress','search-locations','confirmed',['找到 '+locs.slice(0,3).join('、')+(locs.length>3?' 等位置':''),'Found '+locs.slice(0,3).join(', ')+(locs.length>3?' and more':'')],r)}
   }
  }else if(t.intentCategory!=='ask_user')item('review','receipt-unverified','pending',[subject[0]+' 的结果待确认',subject[1]+' outcome is unconfirmed'],r)
 }
 // The reducer owns session-level confirmation; only the live latest turn
 // can need an answer now. No guessed tool/turn association when not linked.
 if(active&&journey.pendingConfirmation){
  const kind=journey.pendingConfirmation.kind
  if(kind==='approval'&&!pendingExact)item('intervention','approval-request','confirmed',['有操作正在等待你的批准','An operation is awaiting your approval'])
  if(kind==='question'&&!questionExact)item('intervention','question-request','confirmed',['有问题需要你回答','A question needs your answer'])
 }
 // Legacy caches without current tool receipts: unit facts remain scoped to
 // the owning action, not falsely linked to an invented call. The view doesn't
 // treat a mere file name/tool count as a successful edit.
 for(const u of turn.units)if(!perUnit.has(u)&&u.fileChanges?.length){const f=filePair(u.fileChanges);item('progress','unit-files-confirmed','confirmed',[f[0]+' 已确认修改（行动记录）',f[1]+' confirmed modified (action record)'],ref(u))}
 const outcome=resolveTurnOutcome(turn,journey),reply=outcome.completed&&turn.finalAnswer?.present===true
 if(reply)item('progress','reply-recorded','confirmed',['已发出本轮答复','A reply was sent for this turn'])
 // The independent remaining-work state is not inferred from missing final
 // reply alone. Surface it once only when no concrete wait/blocker already
 // expresses the user's pending work. An AI-only openIssues basis is not a
 // local certificate of unfinished work; the statement remains uncertainty.
 const remaining=turn.finalAnswer?.remainingWork
 const independentlyUnresolved=remaining?.state==='unknown'||(remaining?.state==='known'&&(remaining.basis??[]).some(b=>b!=='open_issues'))
 if(!out.review.length&&!out.current.length&&!out.intervention.length&&(independentlyUnresolved||(outcome.completed&&!reply)))item('next','final-result-unverified','pending',['本轮最终结果尚待核实','The final outcome of this turn remains unverified'])
 if(!options.factsOnly){
  const quote=safeReportedText(turn,journey.latestSeq) || completeCurrentPublicReport(journey,turn)
  if(quote&&quote!==out.goal&&!out.progress.some(p=>p.text===quote))item('reported',reply?'public-reply':'prior-public-note','reported',[quote,quote],{...ref(),eventSeq:turn.finalAnswer!.seq!})
 }
 if(outcome.state==='active'&&!out.current.length&&!out.intervention.length&&!out.review.length&&!out.progress.length)item('current','live-no-action','pending',['本轮正在进行，尚无具体动作的回执','The turn is active; no specific action receipt yet'])
 if(outcome.state==='failed'||outcome.state==='aborted'||outcome.state==='interrupted')item('review','turn-interrupted','confirmed',['本轮'+outcome.shortLabel+'；未核实的结果勿视为完成','The turn ended unsuccessfully; unverified outcomes are not completion'])
 // Model interpretation never decides a state or appears in facts-only.
 // At most one fresh, explicitly labeled reason for the current unit. Do not
 // duplicate receipt facts or surface a role as a confirmed exclusion.
 if(active&&!options.factsOnly&&!out.why.length){
  const u=turn.units.find(x=>x.unitId===journey.activeUnitId)??turn.units.at(-1)
  if(u?.ai&&u.ai.coveredSeq!=null&&!u.ai.coverageDeferred&&u.ai.coveredSeq>=Math.max(0,...scopes.filter(s=>s.u===u).map(s=>Math.max(s.t.seq,s.t.resultSeq??0)))){
   const s=safeUnitNarrative(u.ai.roleReason,u),line=publicLine(s,46)
   if(line&&line!==out.goal&&!out.current.concat(out.progress,out.review).some(x=>x.text===line))item('why','ai-reason','ai-interpretation',[line,line],ref(u))
  }
 }
 // Status describes task outcome, never a model's hidden thinking, token
 // count or amount of work. Reply-sent is not task-success.
 // First view prioritises verified work and outcomes over repeated read/search
 // bookkeeping. Expandable lists retain every other scoped observation.
 const ranks:Record<string,number>={'linked-recovery':0,'files-confirmed':1,'unit-files-confirmed':1,'test-reported-pass':2,'test-exit-zero':2,'command-exit-zero':3,'branch-return':4,'search-locations':5,'read-confirmed':6,'reply-recorded':99}
 const orderByItem=new Map<BriefItem,number>()
 const lastSeq=(x:BriefItem)=>{
  const known=orderByItem.get(x)
  if(known!==undefined)return known
  let n=0
  for(const id of x.ref.callIds??[])for(const s of perCall.get(id)??[])n=Math.max(n,s.t.seq)
  orderByItem.set(x,n)
  return n
 }
 out.progress.sort((a,b)=>(ranks[a.code]??8)-(ranks[b.code]??8)||lastSeq(b)-lastSeq(a))
 out.review.sort((a,b)=>Number(a.confidence==='pending')-Number(b.confidence==='pending')||lastSeq(b)-lastSeq(a))
 // FIX14: once a verified final reply exists, leftover unverified command
 // receipts are evidence limitations, not a reason to keep the turn in
 // "needs-review" (which used to make the completion state read as "partially
 // unverified"). Confirmed failures, failed edits and unconfirmed targets still
 // keep the review state; the receipts themselves remain visible in `review`.
 const receiptOnlyPending=out.review.length>0&&out.review.every(i=>i.confidence==='pending'&&(i.code==='receipt-recorded'||i.code==='command-receipt-unknown'||i.code==='receipt-unverified'))
 out.state=active?(out.intervention.length?'waiting-user':out.current.some(x=>x.code!=='live-no-action')?'waiting-receipt':'working'):
  outcome.state==='interrupted'||outcome.state==='aborted'||outcome.state==='failed'?'interrupted':out.review.length&&!(reply&&receiptOnlyPending)?'needs-review':reply?'reply-sent':outcome.completed?'ended':'needs-review'
 return out
}
