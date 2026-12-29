import type {IntentUnit,ToolActivity} from './types.ts'
import {sameExecutionScope} from './facts.ts'
import {confirmedOperationReceipt,operationFailureOf} from './summarizer/receiptFacts.ts'

/** Presentation only: neither joining records nor their order establishes a common cause. */
function incidentTools(u:IntentUnit):ToolActivity[]|undefined {
 if(!u.tools?.length||u.endedAt==null||u.hasUserWait||u.status==='waiting_user'||u.fileChanges.length||u.editTargets?.length||
    u.tools.length!==u.toolCallIds.length||u.editFailureCount||u.editConfirmedCount)return
 const ids=new Set(u.toolCallIds)
 if(ids.size!==u.tools.length||new Set(u.tools.map(t=>t.toolCallId)).size!==ids.size)return
 const first=u.tools[0]
 return u.tools.every(t=>ids.has(t.toolCallId)&&t.sessionId===u.sessionId&&t.turnId===u.turnId&&
   (t.unitId===undefined||t.unitId===u.unitId)&&t.parentSessionId===first.parentSessionId&&t.runId===first.runId&&
   sameExecutionScope(first,t)&&!t.approval&&!t.isBackground&&
   ['read','search','command','other'].includes(t.intentCategory)&&t.commandReceipt?.terminal!=='background'&&
   typeof t.endedAt==='number'&&Number.isFinite(t.endedAt))?u.tools:undefined
}
function knownIssue(t:ToolActivity):boolean {
 const r=t.commandReceipt
 return t.isError===true||!!(r?.stopped||r?.cancelled||r?.signal||r?.timedOut||operationFailureOf(t)==='exit-nonzero')
}
export function incidentKind(u:IntentUnit):'lookup'|'command'|undefined {
 const tools=incidentTools(u)
 // Do not label a whole action as a failure because one of several calls failed.
 // Pending, successful and returned-but-unverified calls have independent states.
 return tools?.every(knownIssue)?(tools.some(t=>t.intentCategory==='command')?'command':'lookup'):undefined
}
function exactRetryReceipt(prev:IntentUnit,u:IntentUnit,prior:ToolActivity[],current:ToolActivity[]):boolean {
 // Only a committed, exact recovery receipt already verified by the reducer.
 // Joining for display does not say that every failure in the stage recovered.
 if(current.length!==1||!confirmedOperationReceipt(current[0]))return false
 const retry=current[0]
 return (prev.recoveryEvidence??[]).some(e=>e.kind==='tool_error'&&e.recoveryReceiptVersion===1&&e.recovered&&
   e.evidenceToolCallIds.includes(retry.toolCallId)&&prior.some(f=>e.errorToolCallId===f.toolCallId&&
     f.toolCallId!==retry.toolCallId&&typeof f.resultSeq==='number'&&retry.seq>f.resultSeq&&
     retry.startedAt>=f.endedAt!)&&e.evidence?.some(r=>r.toolCallId===retry.toolCallId&&r.seq===retry.seq&&r.stepId===retry.stepId))
}
export function adjacentIncidents(prev:IntentUnit|undefined,u:IntentUnit,allowAi:boolean,goalSeq?:number){
 if(!prev||prev.sessionId!==u.sessionId||prev.turnId!==u.turnId||prev.unitId===u.unitId||
    allowAi&&(u.ai||prev.ai)||prev.seqRange[1]>=u.seqRange[0]||
    (goalSeq!==undefined&&prev.seqRange[1]<goalSeq&&goalSeq<=u.seqRange[1]))return false
 if(!incidentKind(prev))return false
 const prior=incidentTools(prev),current=incidentTools(u)
 if(!prior||!current||prior[0].parentSessionId!==current[0].parentSessionId||
    prior[0].runId!==current[0].runId||!sameExecutionScope(prior[0],current[0]))return false
 // Two different explicitly named lookup targets remain independent. Never try
 // to infer an objective from a basename, arbitrary shell text or nearby failure.
 if(prior.every(t=>t.intentCategory==='read'&&t.targetPath)&&current.every(t=>t.intentCategory==='read'&&t.targetPath)){
  const paths=new Set(prior.map(t=>t.targetPath))
  if(current.some(t=>!paths.has(t.targetPath)))return false
 }
 return !!incidentKind(u)||exactRetryReceipt(prev,u,prior,current)
}
export function incidentCaption(units:readonly IntentUnit[],en=false){
 const n=units.filter(u=>!!incidentKind(u)).length
 return en?(n===units.length?n+' consecutive actions with problems':'Troubleshooting: '+n+' actions encountered problems')
    :(n===units.length?'连续出现的 '+n+' 项操作问题':'排查过程 · '+n+' 项操作遇到问题')
}
