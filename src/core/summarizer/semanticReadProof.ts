import type {SessionJourney} from '../types.ts'
import {confirmedOperationReceipt} from './receiptFacts.ts'
import {safePublicTarget} from '../fileOutcome.ts'
import {safeSemanticText} from './semanticTypes.ts'
import {taskBriefForJourney} from '../taskBrief.ts'
const ident=(s:string)=>s.replace(/\\/gu,'/').normalize('NFKC').toLowerCase()
const relative=(s:unknown):s is string=>typeof s==='string'&&!!safeSemanticText(s,100)&&safePublicTarget(s)&&!/[\p{Cc}\p{Cf},，、:：;；\x60]/u.test(s)&&!/^(?:[A-Za-z]:|[/\\~])|(?:^|[/\\])\.{1,2}(?:[/\\]|$)/u.test(s)&&/^(?:[\p{L}\p{N}_.-]+[/\\])*[\p{L}\p{N}_.-]+\.[\p{L}\p{N}]{1,12}$/u.test(s)
const esc=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&')
const orders=(xs:string[]):string[][]=>xs.length===1?[xs]:xs.flatMap((s,i)=>orders(xs.filter((_,j)=>i!==j)).map(rest=>[s,...rest]))
/** Exact enumeration of compatible object lists, NOT bag-of-words similarity. */
export function readSentenceMatches(text:unknown,files:readonly string[]):boolean{
 if(typeof text!=='string'||!safeSemanticText(text,144)||files.length<2||files.length>3||files.some(f=>!relative(f))||new Set(files.map(ident)).size!==files.length)return false
 const msg=text.trim().replace(/[。.]$/u,'').trim()
 const m=/^(?:(?:已经|已)?(?:查看|查阅|阅读)(?:了|过)?|已读过?|读过)(?:下列|以下)?\s*(.*)$/u.exec(msg)
 if(!m)return false
 let objects=m[1]
 const count=/^([0-9一二两三]+)\s*(?:个|份)文件\s*[:：]\s*/u.exec(objects)
 if(count){const n=({一:1,二:2,两:2,三:3} as Record<string,number>)[count[1]]??Number(count[1]);if(n!==files.length)return false;objects=objects.slice(count[0].length)}
 return orders([...files]).some(sequence=>new RegExp('^'+sequence.map(esc).join('\\s*(?:、|，|和|与|及)\\s*')+'$','u').test(objects))
}

/** Valid only for a complete active action of 2–3 distinct foreground reads.
 * No raw tool arguments, bodies or notes. Never coerce incomplete flags to success. */
export function readGroupBasis(j:SessionJourney,id:string){
 const turn=j.turns.at(-1)
 if(!turn||j.activeUnitId!==id||!j.turnActive||turn.endRecorded===true||turn.endedAt!==undefined||j.turns.filter(t=>t.turnId===turn.turnId).length!==1)return
 const us=turn.units.filter(u=>u.unitId===id);if(us.length!==1)return
 const u=us[0],ts=u.tools??[],all=turn.units.flatMap(x=>x.tools??[])
 if(u.sessionId!==j.sessionId||u.turnId!==turn.turnId||u.errorCount||u.retryCount||u.recoveryEvidence?.length||u.hasUserWait||ts.length<2||ts.length>3||ts.length!==u.toolCallIds.length||new Set(u.toolCallIds).size!==ts.length||new Set(u.stepIds).size!==u.stepIds.length)return
 const brief=taskBriefForJourney(j,{turnId:turn.turnId,factsOnly:true})
 if(brief.review.length||brief.intervention.length||brief.current.some(c=>c.code!=='live-no-action'))return
 const usedSequences=new Set<number>()
 const data:{call:string;step:string;begin:number;end:number;file:string;label:string}[]=[]
 for(const t of ts){
   const end=t.resultSeq
   if(t.sessionId!==j.sessionId||t.turnId!==turn.turnId||t.unitId!==id||!u.toolCallIds.includes(t.toolCallId)||all.filter(x=>x.toolCallId===t.toolCallId).length!==1||!u.stepIds.includes(t.stepId)||turn.units.filter(x=>x.stepIds.includes(t.stepId)).length!==1||!Number.isSafeInteger(t.seq)||!Number.isSafeInteger(end)||end===undefined||end<=t.seq||end>j.latestSeq||t.seq<u.seqRange[0]||end>u.seqRange[1]||usedSequences.has(t.seq)||usedSequences.has(end)||t.intentCategory!=='read'||t.isBackground||t.endedAt===undefined||t.isError!==false||!confirmedOperationReceipt(t)||!relative(t.targetPath))return
   usedSequences.add(t.seq);usedSequences.add(end)
   const file=t.targetPath.replace(/\\/gu,'/'),suffix=file.split('/').at(-1)!
   const label=all.some(x=>relative(x.targetPath)&&ident(x.targetPath)!==ident(file)&&ident(x.targetPath).split('/').at(-1)===ident(suffix))?file:suffix
   const rows=brief.progress.filter(c=>c.code==='read-confirmed'&&c.ref.unitId===id&&c.ref.callIds?.length===1&&c.ref.callIds[0]===t.toolCallId)
   if(rows.length!==1||rows[0].text!=='已查看 '+label)return
   data.push({call:t.toolCallId,step:t.stepId,begin:t.seq,end,file,label})
 }
 if(new Set(data.map(x=>ident(x.file))).size!==data.length||new Set(data.map(x=>ident(x.label))).size!==data.length)return
 // Same-sequence corrections and changes of ownership are pinned BY VALUE on both sides.
 // Files here are already-public, validated relative paths in the authorized journey.
 const scope=[turn.turnIndex,u.seqRange,u.stepIds,u.toolCallIds] as const
 const identity=JSON.stringify([j.sessionId,turn.turnId,turn.turnIndex,j.latestSeq,u.unitId,u.seqRange,u.stepIds,u.toolCallIds,data])
 return {data,identity,scope}
}
