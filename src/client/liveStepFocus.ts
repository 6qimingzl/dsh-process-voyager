import type {SessionJourney} from '../core/types.ts'
import type {ActionMeaning,ActionMeaningIndex} from './actionMeaning.ts'
import type {CommandScope} from './components/CommandDisclosure.tsx'

export type LiveFocusRow={meaning:ActionMeaning;scope:CommandScope;shell:boolean;open:boolean;receiptSeq?:number;durationMs?:number}
export type CurrentStep={sessionId:string;unitId:string;stepId:string;step:number;turnId:string;turnIndex:number;rows:LiveFocusRow[];meaning:ActionMeaning;openCount:number;total:number;previous?:{step:number;meaning:ActionMeaning}}
/** Resolve the latest *observed* step of the active unit, not the last global
 * receipt or a coincident file/name. Simultaneous open requests stay separate.
 * If all calls ended we identify the latest receipt, not an action still running. */
export function selectCurrentStep(j:SessionJourney,id:string|undefined,idx:ActionMeaningIndex):CurrentStep|undefined{
 const t=j.turns.at(-1)
 if(!id||!j.turnActive||!t||t.turnId!==id||t.endedAt!==undefined||!j.activeUnitId||j.turns.filter(x=>x.turnId===id).length!==1)return
 const us=t.units.filter(u=>u.unitId===j.activeUnitId&&u.turnId===id&&u.sessionId===j.sessionId)
 if(us.length!==1)return
 const u=us[0],stepId=u.stepIds.at(-1)
 if(!stepId||u.stepIds.filter(x=>x===stepId).length!==1)return
 const num=/^t([1-9]\d*):s([1-9]\d*)$/u.exec(stepId),step=Number(num?.[2])
 if(!num||Number(num[1])!==t.turnIndex||!Number.isSafeInteger(step))return
 const m=idx.forStep(u.unitId,stepId);if(!m)return
 const tools=(u.tools??[]).filter(x=>x.stepId===stepId)
 const rows:LiveFocusRow[]=[],names=new Set<string>(),seqs=new Set<number>()
 for(const x of tools){
   if(!x.toolCallId||names.has(x.toolCallId)||seqs.has(x.seq)||!Number.isSafeInteger(x.seq)||x.seq<=0||x.seq>j.latestSeq||x.sessionId!==j.sessionId||x.turnId!==id||x.unitId&&x.unitId!==u.unitId)return
   const c=idx.forCall(u.unitId,x.toolCallId);if(!c||c.stepIds.length!==1||c.stepIds[0]!==stepId)return
   names.add(x.toolCallId);seqs.add(x.seq)
   rows.push({meaning:c,scope:{sessionId:j.sessionId,turnId:id,unitId:u.unitId,callId:x.toolCallId,seq:x.seq},shell:['bash','ops_bash','pwsh','shell','exec'].includes(x.toolName.toLowerCase()),open:x.endedAt===undefined,...(Number.isSafeInteger(x.resultSeq)&&x.resultSeq!>x.seq&&x.resultSeq!<=j.latestSeq?{receiptSeq:x.resultSeq}:{}),...(Number.isFinite(x.endedAt)&&Number.isFinite(x.startedAt)&&x.endedAt!>=x.startedAt?{durationMs:x.endedAt!-x.startedAt}:{})})
 }
 if(!rows.length&&!m.purpose)return
 rows.sort((a,b)=>a.scope.seq-b.scope.seq)
 // A prior scoped receipt is useful context, not a claim that it caused this
 // step. Do not pick an overlapping, not-yet-returned or coincident operation.
 const floor=rows[0]?.scope.seq,prev=floor?t.units.flatMap(v=>(v.tools??[]).filter(a=>a.stepId!==stepId&&a.sessionId===j.sessionId&&a.turnId===id&&Number.isSafeInteger(a.resultSeq)&&a.resultSeq!<floor&&a.resultSeq!>a.seq).map(a=>({v,a}))).sort((a,b)=>b.a.resultSeq!-a.a.resultSeq!):[]
 const candidate=prev[0],pStep=candidate&&/^t([1-9]\d*):s([1-9]\d*)$/u.exec(candidate.a.stepId)
 const pNum=Number(pStep?.[2]),pm=candidate&&pStep&&Number(pStep[1])===t.turnIndex&&pNum<step&&Number.isSafeInteger(pNum)&&candidate.a.resultSeq!==prev[1]?.a.resultSeq?idx.forCall(candidate.v.unitId,candidate.a.toolCallId):undefined
 const previous=pm?.outcome?{step:pNum,meaning:pm}:undefined
 return {previous,sessionId:j.sessionId,unitId:u.unitId,stepId,step,turnId:id,turnIndex:t.turnIndex,meaning:m,rows,openCount:rows.filter(x=>x.open).length,total:rows.length}
}