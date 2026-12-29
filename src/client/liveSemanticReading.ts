import type {BriefItem,BriefRef} from '../core/taskBrief.ts'
import type {SemanticVisibleClause} from '../core/summarizer/semanticSurface.ts'
import {visibleSemanticClauses} from '../core/summarizer/semanticSurface.ts'
import type {SessionJourney,SummaryLevel} from '../core/types.ts'
import {targetBriefRef,type BriefEvidenceIndex,type BriefEvidenceHit} from './briefEvidence.ts'

/** A read-only presentation path. Never accepts raw clauses or recreates trust
 * after JSON transport. Removing the live grant, stale data, an incomplete
 * scope or losing the evidence target returns no semantic text. */
type Gates={level:SummaryLevel;factsOnly:boolean;paused:boolean;historical:boolean;stale:boolean;now:number;overview?:boolean}
type Linked={clause:SemanticVisibleClause;step?:number;hit?:BriefEvidenceHit;key:string;critical:boolean}
const key=(r:BriefRef)=>JSON.stringify([r.turnId,r.turnIndex,r.unitId,r.callIds??null,r.eventSeq??null])
export function linkedSemanticReading(journey:SessionJourney,turnId:string|undefined,index:BriefEvidenceIndex|null,g:Gates,review:BriefItem[],frontFacts:BriefItem[]):Linked[]{
 if(!turnId||!journey.semanticNarrative||g.factsOnly||g.paused||g.historical||g.stale||!Number.isFinite(g.now)||!index||index.turnId!==turnId)return []
 const accepted=visibleSemanticClauses(journey,turnId,{now:g.now,factsOnly:g.factsOnly})
 if(!accepted.length)return []
 const risks=new Set(review.map(i=>key(i.ref)))
 const printed=new Set(frontFacts.flatMap(i=>[i.text.trim(),i.textEn.trim()].map(s=>key(i.ref)+'|'+s)))
 const candidates:Linked[]=[]
 for(const clause of accepted){
  const r=clause.ref,k=key(r)
  if(printed.has(k+'|'+clause.text.trim()))continue
  if(r.callIds&&r.callIds.length>=2&&r.callIds.length<=3&&clause.kind==='result'){
   const hit=targetBriefRef(index,r)
   if(!hit||hit.options?.toolCallId||JSON.stringify(hit.options?.evidenceToolCallIds)!==JSON.stringify(r.callIds))return []
   candidates.push({clause,hit,key:k,critical:false})
  }else if(r.callIds?.length===1&&(clause.kind==='activity'||clause.kind==='result')){
   const hit=targetBriefRef(index,r)
   if(!hit||hit.options?.toolCallId!==r.callIds[0])return []
   candidates.push({clause,hit,key:k,critical:risks.has(k)})
  }else if(!r.callIds&&r.stepId&&r.eventSeq!==undefined&&index.units.has(r.unitId)&&(clause.kind==='purpose'||clause.kind==='reported')){
   const parts=/^t([1-9]\d*):s([1-9]\d*)$/u.exec(r.stepId),step=Number(parts?.[2])
   if(!parts||Number(parts[1])!==r.turnIndex||!Number.isSafeInteger(step))return []
   candidates.push({clause,step,key:k,critical:false})
  }else return []
 }
 // Keep source attribution for every tier. A low detail tier must not surface
 // only the pleasant part of a multi-clause response.
 const ranks={result:0,activity:1,purpose:2,reported:3},caps={extreme:1,high:2,medium:3,low:12}
 const can=(x:Linked)=>x.critical||(g.overview&&g.level==='high'&&x.clause.confidence==='reported')||g.level==='medium'||g.level==='low'||x.clause.confidence==='evidence-backed'
 // Compact cards already have the factual results. Rank only the signed
 // public explanation here, never promote a tool line merely to fill space.
 const pool=g.overview?candidates.filter(x=>x.clause.confidence==='reported'):candidates
 const sorted=pool.filter(can).sort((a,b)=>Number(b.critical)-Number(a.critical)||ranks[a.clause.kind]-ranks[b.clause.kind])
 return sorted.filter(x=>x.critical).length>caps[g.level]?[]:sorted.slice(0,caps[g.level])
}
