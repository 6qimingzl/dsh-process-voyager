import type {IntentUnit,ToolActivity,SessionJourney,TurnJourney} from './types.ts'
import {sameExecutionScope} from './facts.ts'
import {confirmedOperationReceipt,operationFailureOf} from './summarizer/receiptFacts.ts'

export type StageDisplayLink={prevId:string;title:string}
export type StageDisplayKind='admitted'|'routine'

/** Current protocol group proposals are not legacy topology instructions. */
export function isManagedStageGroup(unit:IntentUnit|undefined):boolean {
 return !!unit?.ai&&unit.ai.promptVersion==='r12-p028-r4-narrative-v1'
}
function settledStageTools(u:IntentUnit):ToolActivity[]|undefined {
 if(!u.endedAt||u.status!=='completed'||u.errorCount||u.hasUserWait||u.editFailureCount||u.unconfirmedEditTargets?.length||
    !u.tools?.length||u.toolCallIds.length!==u.tools.length)return
 const tools=u.tools,ids=new Set(u.toolCallIds),first=tools[0]
 if(ids.size!==tools.length||new Set(tools.map(t=>t.toolCallId)).size!==tools.length)return
 return tools.every(t=>ids.has(t.toolCallId)&&t.sessionId===u.sessionId&&t.turnId===u.turnId&&
   (t.unitId===undefined||t.unitId===u.unitId)&&t.parentSessionId===first.parentSessionId&&t.runId===first.runId&&
   sameExecutionScope(first,t)&&t.intentCategory!=='ask_user'&&t.intentCategory!=='subagent'&&
   !t.approval&&!t.isBackground&&Number.isFinite(t.endedAt)&&t.isError===false&&
   !operationFailureOf(t)&&!t.commandReceipt?.stopped&&!t.commandReceipt?.cancelled&&!t.commandReceipt?.signal&&
   !t.commandReceipt?.timedOut&&!t.commandReceipt?.noStart&&!t.commandReceipt?.nonExecuting&&t.commandReceipt?.terminal!=='background')?tools:undefined
}
export function stageGoalSeqs(j:SessionJourney,t:TurnJourney):number[]{
 const entries=[...(j.publicGoalTrail??[]),...(t.publicUserGoal?[t.publicUserGoal]:[])]
 return [...new Set(entries.filter(x=>x.sessionId===j.sessionId&&x.turnId===t.turnId&&Number.isSafeInteger(x.seq)&&x.seq>0&&x.seq<=j.latestSeq).map(x=>x.seq))].sort((a,b)=>a-b)
}
type GoalCuts=number|readonly number[]
function sameDisplaySpan(prev:IntentUnit|undefined,u:IntentUnit,goalSeq?:GoalCuts):{a:ToolActivity[];b:ToolActivity[]}|undefined {
 if(!prev||prev.sessionId!==u.sessionId||prev.turnId!==u.turnId||prev.unitId===u.unitId||prev.seqRange[1]>=u.seqRange[0]||
    (goalSeq!==undefined&&(typeof goalSeq==='number'?[goalSeq]:goalSeq).some(seq=>prev.seqRange[0]<seq&&seq<=u.seqRange[1])))return
 const a=settledStageTools(prev),b=settledStageTools(u)
 if(!a||!b||a[0].parentSessionId!==b[0].parentSessionId||a[0].runId!==b[0].runId||!sameExecutionScope(a[0],b[0]))return
 return {a,b}
}
export function admissibleStagePair(prev:IntentUnit|undefined,u:IntentUnit,link:StageDisplayLink|undefined,goalSeq?:GoalCuts):boolean {
 if(!prev||!link||!u.ai||link.prevId!==prev.unitId||link.title!==u.ai.groupTitle||u.ai.groupWithPrevId!==prev.unitId||
    !isManagedStageGroup(u)||!isManagedStageGroup(prev))return false
 const a=prev.ai!,b=u.ai!
 if(!a.provenance||!b.provenance||a.provenance.narrativeMode!=='full'||b.provenance.narrativeMode!=='full'||
        a.provenance.source==='local'||a.provenance.source!==b.provenance.source||a.provenance.provider!==b.provenance.provider||a.provenance.model!==b.provenance.model||
    a.provenance.destination!==b.provenance.destination||a.sourceModel!==b.sourceModel||a.generatedAt!==b.generatedAt||
    a.coverageDeferred||b.coverageDeferred||a.coveredSeq!==b.coveredSeq||!Number.isSafeInteger(b.coveredSeq)||
    b.coveredSeq<u.seqRange[1]||a.provenance.coveredSeq!==a.coveredSeq||b.provenance.coveredSeq!==b.coveredSeq||
    a.role!==b.role||!['spine','unclassified'].includes(a.role)||
    a.attachToUnitId||b.attachToUnitId||a.isDirectionChange||b.isDirectionChange||a.isDeadEnd||b.isDeadEnd||
    !link.title.trim()||Array.from(link.title).length>24)return false
 const span=sameDisplaySpan(prev,u,goalSeq)
 return !!span&&[...span.a,...span.b].every(t=>!t.statusOnly&&confirmedOperationReceipt(t))
}
/** No semantic inference. Only quiet, settled operation records of one
 * execution scope may occupy a neutral display bucket. Different read
 * targets remain independently inspectable within it. */
export function adjacentRoutineStage(prev:IntentUnit|undefined,u:IntentUnit,allowAi:boolean,goalSeq?:GoalCuts):boolean {
 if(!prev||prev.fileChanges.length||u.fileChanges.length||prev.editTargets?.length||u.editTargets?.length||
    prev.retryCount||u.retryCount||allowAi&&(prev.ai||u.ai))return false
 const span=sameDisplaySpan(prev,u,goalSeq)
 return !!span&&[...span.a,...span.b].every(t=>['read','search','command'].includes(t.intentCategory))
}
export function routineStageCaption(units:readonly IntentUnit[],lang:'zh'|'en'='zh'):string {
 const counts=new Map<string,{count:number;unknown:number}>()
 for(const u of units)for(const t of u.tools??[]){
  const c=t.intentCategory;const x=counts.get(c)??{count:0,unknown:0}
  x.count++;if(t.statusOnly||!confirmedOperationReceipt(t))x.unknown++;counts.set(c,x)
 }
 const names:Record<string,[string,string]>={read:['读取','Reads'],search:['检索','Searches'],command:['命令','Commands'],edit:['修改','Edits'],test:['验证','Checks'],build:['构建','Builds'],web:['资料检索','Lookups'],other:['操作','Actions']}
 const parts=[...counts].flatMap(([k,v])=>{
  const label=(names[k]??names.other)[lang==='en'?1:0],confirmed=v.count-v.unknown
  return [...(confirmed?[label+' ×'+confirmed]:[]),...(v.unknown?[label+' ×'+v.unknown+(lang==='en'?' (outcome unconfirmed)':'（结果未确认）')]:[])]
 })
 return parts.join(' · ')||(lang==='en'?'Recorded operations':'操作记录')
}
