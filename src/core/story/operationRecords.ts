/** Shared, read-only operation presentation for the story readers.
 * An operation is not a milestone. Repeat counts use only the already
 * authorized, exact host identity; a title or receipt sentence never establishes
 * equivalence. No raw command, query, result body or path is returned. */
import type {ToolActivity,TurnJourney} from '../types.ts'
import {commandReceiptDisplayState,nonShellReceiptDisplayState,type CommandReceiptDisplayState} from '../fishboneView.ts'
import {toolOutcomeFacts} from '../summarizer/narrative.ts'
import {activityHeading,displaySubject} from './activity.ts'
import {foldedStoryRecords,type StoryIndex,type StoryCall} from './stages.ts'

export interface OperationRecord {
 readonly call:StoryCall
 readonly heading:string
 readonly fileGroup?:string
 readonly fileLabel?:string
 readonly closed?:boolean
 readonly state:CommandReceiptDisplayState|undefined
 readonly conflict?:boolean
 readonly partial:boolean
 readonly interruption?:'timed-out'|'cancelled'|'stopped'|'signalled'
}
export interface OperationRecordIndex {
 readonly byCall:ReadonlyMap<string,OperationRecord>
 readonly byUnit:ReadonlyMap<string,readonly OperationRecord[]>
}
export interface OperationGroup {
 readonly id:string
 readonly heading:string
 readonly fileSummary?:string
 readonly members:readonly OperationRecord[]
 readonly counts:Readonly<Partial<Record<CommandReceiptDisplayState,number>>>
 /** A mixed set (or missing proof) has no single status. */
 readonly sharedState:CommandReceiptDisplayState|undefined
 readonly partialCount:number
}

/** Labels derive only from validated native receipts. A known failure of a
 * structured edit may not have a transport-error flag, so retain its outcome. */
function fromTool(call:StoryCall,t:ToolActivity,en:boolean,targets:Map<string,string>,stage:StoryIndex['stages'][number],closed:boolean):OperationRecord {
 const partial=t.editOutcome==='partial'
 const receipt=t.commandReceipt
 const settled=typeof t.endedAt==='number'&&Number.isFinite(t.endedAt)
 const interruption=settled?(receipt?.timedOut?'timed-out':receipt?.cancelled?'cancelled':receipt?.stopped?'stopped':receipt?.signal?'signalled':undefined):undefined
 const receiptState=t.editOutcome==='failed'?'failed':partial?'mixed':commandReceiptDisplayState(t)??nonShellReceiptDisplayState(t)
 const state=closed&&(receiptState==='pending'||receiptState==='background')?'unknown':receiptState
 // A display group describes successive operations on one file. It does
 // not assert that the edit contents are identical, or merge their facts.
 const localFile=(call.category==='read'||call.category==='edit')&&displaySubject(t)&&
   t.targetPath&&!t.parentSessionId&&!t.runId&&(t.editedPaths?.length??0)<=1
 const key=localFile&&JSON.stringify([stage.goalSeq,stage.lane,t.targetPath])
 if(key&&!targets.has(key))targets.set(key,call.callId)
 const fileGroup=key?targets.get(key):undefined
 return {call,closed,...(receipt?.conflictingExit?{conflict:true}:{}),...(fileGroup?{fileGroup,fileLabel:displaySubject(t)}:{}),heading:t.commandLabel||activityHeading([t],en)||neutral(call,en).heading,state,partial,...(interruption?{interruption}:{})}
}
function neutral(call:StoryCall,en:boolean):OperationRecord {
 return {call,heading:activityHeading([{intentCategory:call.category}],en)||(en?'Action record':'操作记录'),state:undefined,partial:false}
}
function sameAddress(c:StoryCall,t:ToolActivity,index:StoryIndex,uid:string):boolean{
 if(c.unitId!==uid||t.toolCallId!==c.callId||t.stepId!==c.stepId||t.seq!==c.seq||t.resultSeq!==c.resultSeq||
    t.intentCategory!==c.category||t.sessionId!==index.sessionId||t.turnId!==index.turnId||
    (t.unitId!==undefined&&t.unitId!==uid))return false
 const outcome=toolOutcomeFacts(t)
 return outcome.outcome===c.outcome&&outcome.approval===c.approval
}

/** Resolve each admitted operation from its actual owner and projected tool
 * record, not from a lossy map label. Multiple identical lifecycle observations
 * count once. Conflicting observations retain the navigation address, but no
 * asserted receipt state or object label. */
export function operationRecordIndex(turn:TurnJourney,index:StoryIndex,en=false):OperationRecordIndex{
 const byCall=new Map<string,OperationRecord>(),byUnit=new Map<string,OperationRecord[]>()
 if(turn.turnId!==index.turnId||turn.turnIndex!==index.turnIndex)return {byCall,byUnit}
 const admitted=new Map<string,StoryCall>(),duplicates=new Set<string>()
 for(const s of index.stages)for(const group of s.operations)for(const call of group){
  if(admitted.has(call.callId))duplicates.add(call.callId)
  admitted.set(call.callId,call)
 }
 const ambiguous=new Set<string>(),targets=new Map<string,string>()
 for(const u of turn.units){
  if(u.turnId!==index.turnId||u.sessionId!==index.sessionId||!index.byUnit.has(u.unitId))continue
  for(const tool of u.tools??[]){
   const call=admitted.get(tool.toolCallId)
   if(!call||duplicates.has(call.callId)||!sameAddress(call,tool,index,u.unitId))continue
   const row=fromTool(call,tool,en,targets,index.byUnit.get(u.unitId)!,turn.endRecorded===true||turn.endedAt!==undefined||!!tool.closedWithoutResult),prior=byCall.get(call.callId)
   if(prior&&(prior.heading!==row.heading||prior.state!==row.state||prior.partial!==row.partial||prior.interruption!==row.interruption))ambiguous.add(call.callId)
   else byCall.set(call.callId,row)
  }
 }
 for(const call of admitted.values()){
  const row=ambiguous.has(call.callId)||duplicates.has(call.callId)?neutral(call,en):byCall.get(call.callId)??neutral(call,en)
  byCall.set(call.callId,row)
  const r=byUnit.get(call.unitId)??[];r.push(row);byUnit.set(call.unitId,r)
 }
 for(const rows of byUnit.values())rows.sort((a,b)=>a.call.seq-b.call.seq)
 return {byCall,byUnit}
}

/** Keep the same operation slots under filters: restrict members, don't start a
 * different reader. Raw-only disclosure may use host folds across adjacent
 * selected units; chapter disclosure keeps existing stage boundaries. */
export function projectStoryOperations(index:StoryIndex,ids:Iterable<string>,records:OperationRecordIndex,
 options:{raw?:boolean;en?:boolean;byFile?:boolean;byStage?:boolean}={}):OperationGroup[]{
 const allowed=new Set(ids),en=options.en??false
 const groups=options.raw?foldedStoryRecords(index,allowed):
   index.stages.flatMap(s=>s.operations.map(g=>g.filter(c=>allowed.has(c.unitId))).filter(g=>g.length))
 // Exact retries remain intact. The full-turn reader additionally offers
 // a chronological file index, independently of the semantic chapter tree.
 const batches:StoryCall[][]=[]
 const record=(c:StoryCall)=>records.byCall.get(c.callId)
 const order=Array.from(index.span.keys())
 const positions=new Map(order.map((uid,i)=>[uid,i]))
 const blocks=options.byFile?groups.flatMap(g=>g.some(c=>record(c)?.fileGroup)?g.map(c=>[c]):[g])
    .sort((a,b)=>a[0].seq-b[0].seq):groups
 for(const group of blocks){
   const prev=batches.at(-1),last=prev?.at(-1),first=group[0]
   if(!first)continue
   const key=record(first)?.fileGroup
   const adjacent=last&&(last.unitId===first.unitId||options.byFile&&
     positions.get(first.unitId)===positions.get(last.unitId)!+1)
   if(prev&&last&&key&&record(last)?.fileGroup===key&&adjacent&&
      (!options.byStage||index.byUnit.get(first.unitId)===index.byUnit.get(last.unitId))&&
      (options.byFile||last.stepId===first.stepId&&first.category===last.category)){
     prev.push(...group)
   }else batches.push([...group])
 }
 const seen=new Set<string>(),out:OperationGroup[]=[]
 for(const group of batches){
  const members:OperationRecord[]=[]
  for(const c of group){
   if(!allowed.has(c.unitId)||seen.has(c.callId))continue
   seen.add(c.callId)
   const row=records.byCall.get(c.callId)
   members.push(row?.call===c?row:neutral(c,en))
  }
  if(!members.length)continue
  const first=members[0],counts:Partial<Record<CommandReceiptDisplayState,number>>={}
  for(const row of members)if(row.state)counts[row.state]=(counts[row.state]??0)+1
  const reads=members.filter(r=>r.call.category==='read').length
  const mixedFile=options.byFile&&first.fileLabel&&reads>0&&reads<members.length&&members.every(r=>r.fileGroup===first.fileGroup)
  const fileSummary=mixedFile?(en?reads+' reads · '+(members.length-reads)+' edits':'查阅 '+reads+' · 编辑 '+(members.length-reads)):undefined
  const h=mixedFile?first.fileLabel!:members.every(row=>row.heading===first.heading)?first.heading:neutral(first.call,en).heading
  const sharedState=first.state&&members.every(row=>row.state===first.state&&row.interruption===first.interruption&&row.call.approval===first.call.approval)?first.state:undefined
  out.push({id:first.call.callId,heading:h,fileSummary,members,counts,sharedState,partialCount:members.filter(r=>r.partial).length})
 }
 return out.sort((a,b)=>a.members[0].call.seq-b.members[0].call.seq)
}

/** Routine returns do not need repeated prose at the first level. Evidence
 * disclosures can identify them as returned without implying task success. */
export function operationStateLabel(row:OperationRecord,en=false):string{
 if(row.conflict)return en?'Conflicting exit codes':'退出码不一致'
 if(row.call.outcome==='edit-unknown'&&row.call.resultSeq!==undefined)return en?'Edit unconfirmed':'修改待核对'
 if(row.state==='failed'&&row.call.outcome.startsWith('exit-code:'))return (en?'Exit code ':'退出码 ')+row.call.outcome.slice(10)
 if(!row.closed&&row.call.approval==='pending'&&row.call.resultSeq===undefined)return en?'Needs confirmation':'待确认'
 if(row.interruption==='timed-out')return en?'Timed out':'超时'
 if(row.interruption==='cancelled')return en?'Cancelled':'已取消'
 if(row.interruption==='stopped'||row.interruption==='signalled')return en?'Stopped':'已中止'
 if(row.partial)return en?'Partially edited':'部分修改'
 switch(row.state){
  case 'failed':return en?'Failed':'失败'
  case 'pending':return en?'Awaiting result':'待返回'
  case 'background':return en?'Running in background':'后台运行'
  case 'not-executed':return en?'Not executed':'未执行'
  case 'confirmed':return en?'Returned':'已返回'
  case 'unknown':return row.call.resultSeq!==undefined?(en?'Returned':'已返回'):(en?'No result recorded':'未记录结果')
  default:return ''
 }
}


/** First-level badges report exceptional/open operations only. Unknown returns
 * are still individually inspectable but are not competing progress headlines. */
export function operationGroupNotice(group:OperationGroup,en=false):string{
 const count=(predicate:(r:OperationRecord)=>boolean)=>group.members.filter(predicate).length
 const approval=(r:OperationRecord)=>!r.closed&&r.call.approval==='pending'&&r.call.resultSeq===undefined
 const ordinary=(r:OperationRecord)=>!r.interruption&&!approval(r)&&!r.partial
 const notices:[number|undefined,string,string][]=[
  [count(approval),'待确认','Needs confirmation'],
  [count(r=>!approval(r)&&r.interruption==='timed-out'),'超时','Timed out'],
  [count(r=>!approval(r)&&r.interruption==='cancelled'),'已取消','Cancelled'],
  [count(r=>!approval(r)&&(r.interruption==='stopped'||r.interruption==='signalled')),'已中止','Stopped'],
  [count(r=>!approval(r)&&!r.interruption&&r.partial),'部分修改','Partially edited'],
  [count(r=>ordinary(r)&&r.state==='failed'),'失败','Failed'],
  [count(r=>ordinary(r)&&r.state==='pending'),'待返回','Awaiting result'],
  [count(r=>ordinary(r)&&r.state==='background'),'后台运行','Running in background'],
  [count(r=>ordinary(r)&&r.state==='not-executed'),'未执行','Not executed'],
 ]
 return notices.filter(([n])=>!!n).map(([n,zh,english])=>(en?english:zh)+(n!>1?' '+n:'')).join(' · ')
}


export function operationStatus(rows:readonly OperationRecord[],en:boolean){
 let failed=0,unknown=0,pending=0
 for(const row of rows){
   if(row.state==='failed'||row.partial)failed++
   else if(row.call.outcome==='edit-unknown'||row.conflict)unknown++
   else if(row.state==='pending')pending++
 }
 return [failed&&(en?'Failed ':'失败 ')+failed,unknown&&(en?'Unconfirmed ':'待核对 ')+unknown,
   pending&&(en?'Awaiting ':'待返回 ')+pending].filter(Boolean).join(' · ')
}

/** Each admitted call has one stage owner, even when a retry refers back
 * across other work. File runs stay inside that boundary. */
export function operationSections(index:StoryIndex,records:OperationRecordIndex,en:boolean){
 const groups=projectStoryOperations(index,index.byUnit.keys(),records,{byStage:true,byFile:true,en})
 const sections=new Map<string,{id:string;groups:OperationGroup[]}>()
 for(const group of groups){
   const id=index.byUnit.get(group.members[0].call.unitId)!.id
   let section=sections.get(id)
   if(!section){
     section={id,groups:[]}
     sections.set(id,section)
   }
   section.groups.push(group)
 }
 return [...sections.values()].map(section=>{
   const rows=section.groups.flatMap(g=>g.members)
   return {...section,count:rows.length,status:operationStatus(rows,en)}
 })
}
