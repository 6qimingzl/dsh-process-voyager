import {targetBriefRef,type BriefEvidenceIndex} from './briefEvidence.ts'
import type {LiveOverview,LiveLang} from './liveOverview.ts'
import type {DecisionStage} from './decisionStage.ts'
import {confirmedOperationReceipt,operationFailureOf} from '../core/summarizer/receiptFacts.ts'

/** Counts are operations, not unique files or completed tasks. Require a
 * one-to-one match with the visible turn's evidence. No command inference. */
export function readProgressTitle(view:LiveOverview,ix:BriefEvidenceIndex|null,lang:LiveLang){
 if(!ix||view.action||view.result.length<3)return
 const seen=new Set<string>()
 for(const row of [...view.result,...view.failure]){
  const item=row.item,ref=item?.ref
  if(!item||!ref||item.confidence!=='confirmed'||ref.callIds?.length!==1)return
  const id=ref.callIds[0],hit=targetBriefRef(ix,ref)
  if(!id||seen.has(id)||hit?.options?.toolCallId!==id||ix.calls.get(id)?.[0]?.tool.intentCategory!=='read')return
  const tool=ix.calls.get(id)?.[0]?.tool
  if(!tool)return
  if(row.kind==='result'){
   if(item.code!=='read-confirmed'||hit.options.evidenceRole!=='receipt'||!confirmedOperationReceipt(tool))return
  }else if(row.kind!=='failure'||item.code!=='operation-error'||hit.options.evidenceRole!=='error'||!(tool.isError||operationFailureOf(tool)))return
  seen.add(id)
 }
 const n=view.result.length,f=view.failure.length
 // Scope may be cropped: a complete-looking list is not proof of an entire turn.
 // Only compare against exact currently visible receipt identities; pending calls
 // are independent and never counted as successful or failed.
 const observed=[...ix.calls].filter(([,entries])=>entries.length===1&&entries[0].tool.intentCategory==='read'&&(confirmedOperationReceipt(entries[0].tool)||entries[0].tool.isError||operationFailureOf(entries[0].tool))).map(([id])=>id)
 const incomplete=ix.complete!==true||observed.length!==seen.size||observed.some(id=>!seen.has(id))
 return lang==='zh'?(incomplete?'当前范围已确认：':'')+'文件读取成功 '+n+' 次'+(f?'，失败 '+f+' 次':''):
   (incomplete?'Confirmed in current scope: ':'')+n+' successful file reads'+(f?', '+f+' failed':'')
}

type Landmark=Pick<DecisionStage,'kind'|'relations'>
/** Choose before rendering. Return original objects in chronological order,
 * never create a new edge or claim that two selected stages are related. */
export function routeHighlights<T extends {s:Landmark}>(entries:readonly T[]){
 if(entries.length<=6)return entries
 const picked=new Set<number>([0,entries.length-1])
 const latest=(match:(s:Landmark)=>boolean)=>{
  if(picked.size>=6)return
  for(let i=entries.length-1;i>=0;i--)if(match(entries[i].s)){picked.add(i);return}
 }
 latest(s=>s.kind==='waiting')
 latest(s=>s.kind==='issue')
 latest(s=>s.relations.some(r=>r.type==='recovery'))
 latest(s=>s.kind==='decision'||s.relations.some(r=>r.type==='reported-choice'))
 latest(s=>s.kind==='parallel')
 for(let i=entries.length-2;i>0&&picked.size<6;i--){
  if(['waiting','issue','decision','parallel'].includes(entries[i].s.kind))picked.add(i)
 }
 for(let i=entries.length-2;i>0&&picked.size<6;i--)picked.add(i)
 return entries.filter((_,i)=>picked.has(i))
}

/** Only a current attributed choice may be read as two connected clauses.
 * The combined text is identical to the authorized sentence. */
export function explicitChoiceParts(text:string){
 if(text.length>150||/[“”"'？?「」『』]|如果|或许|可能|假设|据说|尚未|未必|并非|还没|不代表|不一定|建议|计划中|打算|\b(?:if|maybe|would|could|might|unless|allegedly)\b/iu.test(text))return
 const match=/^([^。！？；;!?]{4,65})([，,；;]\s*)((?:所以|因此|因而|于是|(?:therefore|so|hence|as a result)\b).+)$/iu.exec(text)
 if(!match||/(?:所以|因此|因而|于是|\b(?:therefore|so|hence)\b)/iu.test(match[1]))return
 return {reason:match[1],separator:match[2],choice:match[3]}
}
