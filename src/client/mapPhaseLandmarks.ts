import {meaningText,type ActionMeaning,type MeaningText} from './actionMeaning.ts'
import {routinePhaseLabel} from './mapPhaseObjects.ts'
import type {FishboneNode} from '../core/fishbone.ts'
import type {SessionJourney} from '../core/types.ts'

type Lang='zh'|'en'
export interface StageReceipt {owner:string;call:string;outcome:MeaningText;state:'recorded'|'waiting'|'failed'}
/** Use the source-scoped per-call fact index shared with Live, never raw arguments, child output,
 * a unit title, old model text or another member’s latest receipt. Opaque call ids remain local. */
export function stageReceipts(rows:readonly ActionMeaning[],turnId:string,turnIndex:number):StageReceipt[]{
 const found:StageReceipt[]=[],seen=new Set<string>()
 for(const row of rows){
  const o=row.outcome, r=o?.ref, id=row.callIds[0]
  if(!o||o.source!=='fact'||!id||row.memberCount!==1||row.callIds.length!==1||!r||r.turnId!==turnId||r.turnIndex!==turnIndex||r.unitId!==row.unitId||r.callIds?.length!==1||r.callIds[0]!==id||seen.has(id))return []
  seen.add(id);found.push({owner:row.unitId,call:id,outcome:o,state:row.priority==='error'?'failed':o.certainty==='pending'&&o.code!=='receipt-recorded'&&o.code!=='command-receipt-unknown'?'waiting':'recorded'})
 }
 return found
}
/** Complete-turn claims require the exact current native read identities.
 * A filter, omitted call, duplicate ID, or foreign owner keeps the visible-scope label. */
/** Compact a repeated display within the same recorded step. A multiplier is
 * an exact number of calls, not a distinct object total or a recovery claim.
 * Individual names and evidence links belong to their original records. */
export function routineReceiptGroups(rows:readonly ActionMeaning[],receipts:readonly StageReceipt[],lang:Lang):{receipts:StageReceipt[];label?:string}[]{
 const byCall=new Map<string,ActionMeaning>(),duplicate=new Set<string>()
 for(const a of rows)if(a.memberCount===1&&a.callIds.length===1){
  const id=a.callIds[0];if(byCall.has(id))duplicate.add(id);else byCall.set(id,a)
 }
 const groups:{key?:string;label?:string;receipts:StageReceipt[]}[]=[]
 const seen=new Set<string>()
 if(new Set(receipts.map(r=>r.call)).size!==receipts.length)return receipts.map(r=>({receipts:[r]}))
 for(const r of receipts){
  const a=byCall.get(r.call),v=r.outcome
  let key:string|undefined,label:string|undefined
  if(!duplicate.has(r.call)&&!seen.has(r.call)&&a?.unitId===r.owner&&a.stepIds.length===1&&a.stepIds[0]&&r.state==='recorded'&&
     a.outcome===v&&v.source==='fact'){
   if(a.category==='read'&&v.code==='read-confirmed'&&v.certainty==='confirmed'){
    label=lang==='zh'?'已查看文件':'Reviewed files'
   }else if(a.category==='command'&&v.code==='command-exit-zero'&&v.certainty==='confirmed'){
    label=lang==='zh'?'命令正常退出':'Commands exited normally'
   }else if(a.category==='command'&&v.code==='command-receipt-unknown'){
    // Unknown receipts with different reports/qualifiers are independent.
    label=meaningText(v,lang)
   }
   if(label)key=JSON.stringify([v.ref.turnId,v.ref.turnIndex,a.stepIds[0],a.category,v.code,v.certainty,
     ...(v.code==='command-receipt-unknown'?[v.text,v.textEn]:[])])
  }
  seen.add(r.call)
  const prior=groups.at(-1)
  if(key&&prior?.key===key)prior.receipts.push(r)
  else groups.push({key,label,receipts:[r]})
 }
 return groups.map(g=>g.label&&g.receipts.length>1?{receipts:g.receipts,label:g.label+' ×'+g.receipts.length}:{receipts:g.receipts})
}
export function readScopeComplete(rs:readonly StageReceipt[],j:SessionJourney|undefined,turn:number):boolean{
 if(!j||!rs.length)return false
 const ts=j.turns.filter(t=>t.turnIndex===turn)
 if(ts.length!==1)return false
 const tr=ts[0],native=tr.units.flatMap(u=>(u.tools??[]).map(tool=>({u,tool}))),byCall=new Map(native.map(x=>[x.tool.toolCallId,x]))
 if(native.length!==rs.length||byCall.size!==native.length||new Set(rs.map(r=>r.call)).size!==rs.length)return false
 return rs.every(r=>{const actual=byCall.get(r.call);if(!actual)return false
  const {u,tool}=actual;return r.outcome.source==='fact'&&r.outcome.ref.turnId===tr.turnId&&r.outcome.ref.turnIndex===turn&&r.outcome.ref.unitId===r.owner&&r.outcome.ref.callIds?.length===1&&r.outcome.ref.callIds[0]===r.call&&
   u.unitId===r.owner&&u.sessionId===j.sessionId&&u.turnId===tr.turnId&&u.toolCallIds?.filter(c=>c===r.call).length===1&&tool.sessionId===j.sessionId&&tool.turnId===tr.turnId&&(!tool.unitId||tool.unitId===u.unitId)&&tool.intentCategory==='read'
 })
}
const pendingChild=(r:StageReceipt)=>r.state==='waiting'&&r.outcome.certainty==='pending'&&(r.outcome.code==='awaiting-receipt'||r.outcome.code==='branch-awaiting-reply')
const returnedChild=(r:StageReceipt)=>r.state==='recorded'&&r.outcome.certainty==='confirmed'&&r.outcome.code==='branch-return'
export function mixedChildReceipts(rs:readonly StageReceipt[],partial:boolean):boolean{
 return !partial&&rs.length>=2&&rs.length<=7&&rs.every(r=>pendingChild(r)||returnedChild(r))&&rs.some(pendingChild)&&rs.some(returnedChild)
}
// Count receipts, not completed tasks. Do not imply that the work overlapped.
export function childStatusSummary(rows:readonly StageReceipt[],lang:Lang):string|undefined{
 if(!mixedChildReceipts(rows,false)||rows.some(r=>!r.call)||new Set(rows.map(r=>r.call)).size!==rows.length)return
 const replied=rows.filter(returnedChild).length,waiting=rows.length-replied
 return lang==='zh'?`${replied} 项已回复，${waiting} 项还在等回复`:
   `${replied} ${replied===1?'reply':'replies'} received, ${waiting} pending`
}
/** A later dispatch before an earlier reply proves overlapping waits, not concurrent execution.
 * If either receipt, identity or monotonic sequence is ambiguous, do not name a relationship. */
export function overlappingChildWait(j:SessionJourney,turnId:string,rs:readonly StageReceipt[]):boolean{
 if(rs.length<2||rs.length>7||!mixedChildReceipts(rs,false)||!Number.isSafeInteger(j.latestSeq))return false
 const turns=j.turns.filter(t=>t.turnId===turnId);if(turns.length!==1)return false
 const turn=turns[0],records=rs.map(r=>{
  const seen=turn.units.flatMap(u=>(u.tools??[]).filter(t=>t.toolCallId===r.call).map(tool=>({u,tool})))
  if(seen.length!==1)return
  const {u,tool:t}=seen[0];if(u.unitId!==r.owner||u.sessionId!==j.sessionId||u.turnId!==turnId||t.sessionId!==j.sessionId||t.turnId!==turnId||(t.unitId!==undefined&&t.unitId!==u.unitId)||t.intentCategory!=='subagent'||!Number.isSafeInteger(t.seq)||t.seq<1||t.seq>j.latestSeq)return
  if(r.state==='waiting'){if(t.endedAt!==undefined||t.resultSeq!==undefined)return;return {start:t.seq,stop:j.latestSeq+1}}
  if(!Number.isSafeInteger(t.resultSeq)||t.resultSeq!<=t.seq||t.resultSeq!>j.latestSeq||t.endedAt===undefined)return
  return {start:t.seq,stop:t.resultSeq!}
 })
 if(records.some(x=>!x))return false
 const all=records.filter(x=>!!x)
 if(new Set(all.map(x=>x.start)).size!==all.length)return false
 return all.some(a=>all.some(b=>a.start<b.start&&b.start<a.stop))
}
export function materialProgress(rows:readonly ActionMeaning[],turnId:string,turnIndex:number,partial:boolean):Partial<Record<Lang,string>>|undefined{
 const seen=stageReceipts(rows,turnId,turnIndex)
 if(!seen.length||!seen.some(x=>x.state!=='recorded'))return
 const verified=rows.filter((r,i)=>seen[i].state==='recorded'&&r.category==='read'&&seen[i].outcome.code==='read-confirmed')
 if(!verified.length)return
 return {zh:routinePhaseLabel('read',turnIndex,verified,'zh',partial,''),en:routinePhaseLabel('read',turnIndex,verified,'en',partial,'')}
}
export function childReceiptText(rs:readonly StageReceipt[],l:Lang):string{
 return rs.map(r=>meaningText(r.outcome,l).replace(/[.。]+$/u,'')).join(l==='zh'?'；':'; ')+(l==='zh'?'。':'.')
}
export function pairedTestLabels(j:SessionJourney,ns:readonly FishboneNode[]):Map<string,'first'|'later'>{
 const out=new Map<string,'first'|'later'>()
 // Call/result bounds, not names, titles or UI node order, determine what can be stated.
 const byTurn=new Map<number,FishboneNode[]>()
 for(const n of ns){if(n.kind!=='unit')continue;const list=byTurn.get(n.turnIndex)??[];list.push(n);byTurn.set(n.turnIndex,list)}
 const uniqueTurns=new Map<number,SessionJourney['turns'][number]|null>()
 for(const t of j.turns)uniqueTurns.set(t.turnIndex,uniqueTurns.has(t.turnIndex)?null:t)
 for(const [turnNum,visible] of byTurn){
  const tr=uniqueTurns.get(turnNum);if(!tr)continue
  const tests=tr.units.flatMap(u=>(u.tools??[]).filter(t=>t.intentCategory==='test').map(t=>({u,t}))).sort((a,b)=>a.t.seq-b.t.seq)
  if(tests.length!==2)continue
  const [a,b]=tests
  const unique=new Set(tr.units.flatMap(u=>u.tools??[]).map(t=>t.toolCallId))
  const allN=tr.units.reduce((n,u)=>n+(u.tools?.length??0),0)
  if(unique.size!==allN||a.u===b.u||!Number.isSafeInteger(a.t.seq)||a.t.seq<1||!Number.isSafeInteger(b.t.seq)||a.t.isError!==true&&!((a.t.commandReceipt?.exitCode??0)!==0)||!Number.isSafeInteger(a.t.resultSeq)||!(a.t.seq<a.t.resultSeq!&&a.t.resultSeq!<b.t.seq&&b.t.seq<=j.latestSeq))continue
  const ns2=tests.map(({u,t})=>{if(u.turnId!==tr.turnId||u.sessionId!==j.sessionId||t.turnId!==tr.turnId||t.sessionId!==j.sessionId||(t.unitId!==undefined&&t.unitId!==u.unitId)||u.toolCallIds.length!==1||u.toolCallIds[0]!==t.toolCallId)return;const hits=visible.filter(n=>n.unitIds.length===1&&n.unitIds[0]===u.unitId);return hits.length===1?hits[0]:undefined})
  if(ns2[0]&&ns2[1]&&ns2[0]!==ns2[1]){out.set(ns2[0].id,'first');out.set(ns2[1].id,'later')}
 }
 return out
}
