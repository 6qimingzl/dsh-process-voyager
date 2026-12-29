import {isReadingVersion,type SemanticReadingLine} from './semanticTypes.ts'
import type {SessionJourney} from '../types.ts'
import {readSetVersion,SEMANTIC_VERSION,SEMANTIC_LIGHT_VERSION,safeSemanticText,type SemanticVisibleClause} from './semanticTypes.ts'
import {semanticProjectionIsCurrent} from './semanticRequest.ts'
export * from './semanticTypes.ts'

export function visibleSemanticClauses(j:SessionJourney,turnId:string,opts:{factsOnly?:boolean;now?:number}={}):SemanticVisibleClause[]{
 const p=j.semanticNarrative,now=opts.now??Date.now()
 if(opts.factsOnly||!p||!(p.version===SEMANTIC_VERSION||p.version===SEMANTIC_LIGHT_VERSION||readSetVersion(p.version))||!Number.isFinite(now)||!Number.isFinite(p.expiresAt)||p.expiresAt<=now||p.expiresAt>now+300_000||p.sessionId!==j.sessionId||p.turnId!==turnId||p.coveredSeq!==j.latestSeq||!Array.isArray(p.clauses)||p.clauses.length>12)return []
 if(!semanticProjectionIsCurrent(j,p))return []
 const turns=j.turns.filter(t=>t.turnId===turnId);if(turns.length!==1||!j.turnActive||j.turns.at(-1)!==turns[0])return []
 const turn=turns[0],out:SemanticVisibleClause[]=[]
 for(const c of p.clauses){
   if(!c||!['activity','result','purpose','reported'].includes(c.kind)||c.source!=='model'||c.confidence!==(c.kind==='reported'||c.kind==='purpose'?'reported':'evidence-backed')||!safeSemanticText(c.text,120)||!c.ref||c.ref.turnId!==turnId||c.ref.turnIndex!==turn.turnIndex)return []
   const rr=c.ref,us=turn.units.filter(x=>x.unitId===rr.unitId&&x.turnId===turnId&&x.sessionId===j.sessionId);if(us.length!==1)return []
   if(readSetVersion(p.version)&&c.kind==='result'&&rr.callIds&&rr.callIds.length>=2&&rr.callIds.length<=3&&new Set(rr.callIds).size===rr.callIds.length){
    // The original host proof and fresh browser proof both cover every exact member;
    // never downcast this to a single receipt or present one file as proof for all.
    if(rr.eventSeq!==undefined||rr.stepId!==undefined||!rr.callIds.every(id=>us[0].toolCallIds.includes(id)))return []
   }else if(rr.callIds?.length===1){
     const id=rr.callIds[0],owners=turn.units.flatMap(u=>(u.tools??[]).filter(t=>t.toolCallId===id).map(t=>({u,t})))
     if(owners.length!==1||owners[0].u!==us[0]||owners[0].t.turnId!==turnId||owners[0].t.sessionId!==j.sessionId||!us[0].toolCallIds.includes(id)||
       rr.eventSeq!==undefined||rr.stepId!==undefined)return []
   }else if(!rr.callIds&&rr.eventSeq!==undefined&&Number.isSafeInteger(rr.eventSeq)&&rr.eventSeq>0&&rr.eventSeq<=j.latestSeq&&rr.stepId&&us[0].stepIds.includes(rr.stepId)){/* host verified current exact committed append */}
   else return []
   out.push(c)
 }
 return out
}
/** A presentation-only read. Forged snapshots, lost grants, old goals, stale
 * receipts, or changed text are never exposed; each segment owns its source. */
export function visibleSemanticReading(j:SessionJourney,turnId:string,opts:{factsOnly?:boolean;now?:number}={}):SemanticReadingLine[]{
 const p=j.semanticNarrative,now=opts.now??Date.now()
 if(opts.factsOnly||!p||!isReadingVersion(p.version)||p.sessionId!==j.sessionId||p.turnId!==turnId||!j.turnActive||j.turns.at(-1)?.turnId!==turnId||p.coveredSeq!==j.latestSeq||!Number.isFinite(now)||!Number.isFinite(p.expiresAt)||p.expiresAt<=now||p.expiresAt>now+300000||!semanticProjectionIsCurrent(j,p)||p.readings?.length!==1)return []
 return p.readings
}

