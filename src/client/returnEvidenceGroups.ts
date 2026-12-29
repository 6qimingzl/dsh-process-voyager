import type {ReturnBrief,ReturnItem} from '../core/returnBrief.ts'
import type {SessionJourney,ToolActivity} from '../core/types.ts'
import {recapEvidenceResolver} from './returnEvidence.ts'
import {operationFailureOf} from '../core/summarizer/receiptFacts.ts'
import {generationNoteText} from '../core/semanticNoteProof.ts'

export interface ReturnEvidenceGroup {items:ReturnItem[];kind?:'command-unknown'|'command-normal'|'read';labels?:(string|undefined)[]}
/** Reading-only multiplier. Never change the core facts, mark a receipt read,
 * or infer that the same command was retried or that the task succeeded. Only
 * adjacent equivalent visible statuses with exact distinct record identities. */
export function groupedReturnStages(b:ReturnBrief,j:SessionJourney):{stage:ReturnBrief['stages'][number];groups:ReturnEvidenceGroup[]}[] {
 const resolve=recapEvidenceResolver(j),tools=new Map<string,ToolActivity[]>()
 for(const t of j.turns)for(const u of t.units)for(const tool of u.tools??[]){
  const key=JSON.stringify([t.turnId,u.unitId,tool.toolCallId]);const hit=tools.get(key)??[];hit.push(tool);tools.set(key,hit)
 }
 const comparable=(i:ReturnItem)=>{
  if(i.goal==='old'||!i.toolCallId||!i.ref?.unitId||!resolve(i.ref,i.toolCallId))return
  const hits=tools.get(JSON.stringify([i.ref.turnId,i.ref.unitId,i.toolCallId]));if(hits?.length!==1)return
  const t=hits[0]!
  if(t.sessionId!==j.sessionId||t.turnId!==i.ref.turnId||t.unitId!==undefined&&t.unitId!==i.ref.unitId||
    !Number.isSafeInteger(t.resultSeq)||t.resultSeq!==i.ref.eventSeq||t.resultSeq!<=b.fromSeq||t.resultSeq!>b.toSeq||t.seq>=t.resultSeq!||i.seq!==t.seq||
    !Number.isFinite(t.endedAt)||t.isError===true||t.errorCode||t.errorMessage||operationFailureOf(t)||t.approval||t.isBackground||t.isRevertCommand||t.isStructuredFileEdit||t.coordinationNotices?.length)return
  let kind:ReturnEvidenceGroup['kind']
  if(i.phase==='verify'&&t.intentCategory==='command'&&i.state==='unknown'&&['命令已返回，整体是否成功未确认','the command returned, but overall success is unconfirmed'].includes(i.text))kind='command-unknown'
  if(i.phase==='verify'&&t.intentCategory==='command'&&i.state==='done'&&['命令已正常结束','the command finished normally'].includes(i.text))kind='command-normal'
  if(i.phase==='locate'&&t.intentCategory==='read'&&i.state==='done'&&t.targetPath&&!t.statusOnly)kind='read'
  if(!kind)return
  // An admitted opaque shell receipt (statusOnly) proves arrival, not success.
  // JourneyBuilder intentionally leaves its isError unset after stripping the
  // opaque result. Only the existing unknown-command sentence may fold that
  // state; confirmed reads/normal exits still require explicit isError=false.
  if(t.isError!==false&&!(kind==='command-unknown'&&t.statusOnly===true&&t.isError===undefined))return
  // The unknown generic command receipt is a count of arrivals in this phase,
  // not a claim of identical command/target, success, recovery or a causal link.
  // Preserve each admitted description in the expandable record only. Ordinary
  // confirmed read/normal-exit grouping still requires exact target identity.
  const sourceKey=[kind,i.ref.turnId,i.ref.turnIndex,i.phase,i.state,i.text,i.when,t.toolName,t.parentSessionId,t.runId]
  const key=JSON.stringify(kind==='command-unknown'?sourceKey:[...sourceKey,t.targetPath,t.targetSummary,t.actionLabelZh])
  const label=kind==='command-unknown'&&t.targetSummary!==t.actionLabelZh&&generationNoteText(t.targetSummary)?t.targetSummary:undefined
  return {kind,key,label}
 }
 return b.stages.map(stage=>{
  const groups:ReturnEvidenceGroup[]=[];let priorKey:string|undefined
  for(const item of stage.items){
   const row=comparable(item),last=groups.at(-1)
   if(row&&last&&row.key===priorKey&&!last.items.some(v=>v.toolCallId===item.toolCallId)){
    last.items.push(item);last.labels?.push(row.label)
   }else groups.push({items:[item],kind:row?.kind,labels:[row?.label]})
   priorKey=row?.key
  }
  return {stage,groups}
 })
}
