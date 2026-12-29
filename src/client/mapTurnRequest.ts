import type {SessionJourney,TurnJourney} from '../core/types.ts'
import {safePublicTarget} from '../core/fileOutcome.ts'
import {redactSecrets,privateProse} from '../core/redact.ts'
import {publicProgressExcerpt} from '../core/summarizer/prompts.ts'
type Stored={text:string;seq:number;turnId:string;sessionId:string;truncated?:boolean}
type ProvenTurn=TurnJourney&{publicUserGoal?:Stored}
export type MapRequest={text:string;turn:number;multi:boolean}
/** Consume only the separately scope-bound public user-message proof. Legacy
 * userPromptBrief/rootGoal, model updates, tool arguments and another round's
 * request cannot stand in for this evidence. This is a quoted request, not a
 * proof of execution, completion, an inferred motive or a plan revision. */
export function currentMapRequest(j:SessionJourney,shown:readonly {turnId:string;turnIndex:number}[]):MapRequest|undefined{
 const last=shown.at(-1);if(!last||!last.turnId||!Number.isSafeInteger(last.turnIndex)||last.turnIndex<1)return
 const same=j.turns.filter(t=>t.turnId===last.turnId||t.turnIndex===last.turnIndex)
 if(same.length!==1||same[0].turnId!==last.turnId||same[0].turnIndex!==last.turnIndex||shown.filter(x=>x.turnId===last.turnId||x.turnIndex===last.turnIndex).length!==1)return
 const g=(same[0] as ProvenTurn).publicUserGoal
 if(!g||!j.sessionId||g.sessionId!==j.sessionId||g.turnId!==last.turnId||!Number.isSafeInteger(g.seq)||g.seq<0||!Number.isSafeInteger(j.latestSeq)||g.seq>j.latestSeq||g.truncated===true)return
 const t=g.text;if(typeof t!=='string'||!t||t!==t.trim()||t.length>128||/[\p{Cc}\p{Cf}`<>@\/\\|$]|\[.*?\]|(?:\.\.\.|…)$/u.test(t)||!safePublicTarget(t)||privateProse(t)||redactSecrets(t)!==t)return
 // Do not display an exact command here, even if the user typed it. The
 // separate, scoped disclosure remains the way to see tool command text.
 if(/(?:^|[\s:：])(?:npm|npx|pnpm|yarn|node|python3?|powershell|pwsh|bash|curl|wget|cmd|git|docker|kubectl|rg|grep|ls|rm|cat)\s|(?:^|\s)--[a-z]|(?:https?|file):/iu.test(t))return
 const canonical=(s:string)=>s.replace(/[。；！？.!?;\s]/gu,'')
 if(!canonical(t)||canonical(publicProgressExcerpt(t,144))!==canonical(t))return
 return {text:t,turn:last.turnIndex,multi:j.turns.length>1}
}
export const mapRequestLabel=(g:MapRequest,lang:'zh'|'en')=>lang==='zh'?'第 '+g.turn+' 轮用户要求：'+g.text:'Turn '+g.turn+' user request: '+g.text

