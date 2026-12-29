import {BUILD_ID} from '../core/buildIdentity.ts'
import {coordinationNotices} from '../core/coordination.ts'
import type {CoordinationNotice,EvidenceResponse,EvidenceTool,SnapshotResponse} from '../core/types.ts'

/** Reuse the active root owner lease and the existing five-second freshness
 * window. This is a local display guard, not permission to read or execute.
 * Do not tie public notices to model participation, consent or factsOnly. */
export function evidenceOwnerLease(s:SnapshotResponse|null|undefined,sessionId:string,now:number,visible=true):string|undefined{
 if(!visible||!s||s.journey.sessionId!==sessionId||s.hostBuildId!==BUILD_ID||s.hostCapabilityWarning||s.panelActive!==true||
   typeof s.readOnlyLaneTicket!=='string'||!/^[a-f0-9]{48}$/.test(s.readOnlyLaneTicket)||
   !Number.isFinite(now)||!Number.isFinite(s.serverNow)||s.serverNow>now+2000||now-s.serverNow>5000)return
 return s.readOnlyLaneTicket
}
export interface EvidenceTargetScope {sessionId:string;unitId:string;ownerLease?:string;openEpoch:number}
export function evidenceTargetActive(target:EvidenceTargetScope|null|undefined,sessionId:string,snapshot:SnapshotResponse|null|undefined,lease:string|undefined):boolean{
 return !!target&&target.sessionId===sessionId&&snapshot?.journey.sessionId===sessionId&&
   (target.ownerLease===undefined||target.ownerLease===lease)
}

type NoticeProof={notices:readonly CoordinationNotice[];truncated:boolean}
export type EvidenceNoticeProof=ReadonlyMap<string,NoticeProof>
const EMPTY:EvidenceNoticeProof=new Map()
/** Only the current snapshot can attest which native notices remain readable.
 * For late notices, the launch belongs to its original turn; no neighbouring
 * unit, duplicate ID, or future sequence is a substitute. */
export function evidenceNoticeProof(s:SnapshotResponse|null|undefined,sessionId:string,unitId:string,lease:string|undefined,now:number):EvidenceNoticeProof{
 if(!lease||lease!==evidenceOwnerLease(s,sessionId,now)||!s)return EMPTY
 const j=s.journey
 if(!Number.isSafeInteger(j.latestSeq)||j.latestSeq<0)return EMPTY
 let owner:typeof j.turns[number]['units'][number]|undefined
 for(const turn of j.turns)for(const u of turn.units)if(u.unitId===unitId){
  if(owner||u.sessionId!==sessionId||u.turnId!==turn.turnId)return EMPTY
  owner=u
 }
 if(!owner)return EMPTY
 const proof=new Map<string,NoticeProof>(),seen=new Set<string>(),ambiguous=new Set<string>()
 for(const tool of owner.tools??[]){
  const id=tool.toolCallId
  if(seen.has(id)){ambiguous.add(id);continue}seen.add(id)
  if(tool.sessionId!==sessionId||tool.turnId!==owner.turnId||tool.unitId!==unitId||
      owner.toolCallIds?.filter(x=>x===id).length!==1)continue
  const notices=coordinationNotices(tool)
  if(!notices.length||notices[0].activationSeq!==tool.resultSeq||notices.some(n=>n.seq>j.latestSeq))continue
  proof.set(id,{notices,truncated:tool.coordinationNoticesTruncated===true})
 }
 for(const id of ambiguous)proof.delete(id)
 return proof
}
export function hasNoticeProof(proof:EvidenceNoticeProof,callId:string|undefined,seq:number|undefined):boolean {
 return seq===undefined||!!callId&&!!proof.get(callId)?.notices.some(n=>n.seq===seq)
}
function sameNotice(a:CoordinationNotice,b:CoordinationNotice|undefined):boolean{
 return !!b&&a.seq===b.seq&&a.round===b.round&&a.activationSeq===b.activationSeq&&a.state===b.state
}
/** An open drawer has a shrinking proof, never a newly acquired grant.
 * Retain exact contiguous rows observed both at opening and now. */
export function retainEvidenceNoticeProof(previous:EvidenceNoticeProof,current:EvidenceNoticeProof):EvidenceNoticeProof{
 if(previous===current)return previous
 if(!previous.size||!current.size)return EMPTY
 const next=new Map<string,NoticeProof>();let changed=false
 for(const [id,p] of previous){
  const c=current.get(id);let kept=0
  while(kept<p.notices.length&&sameNotice(p.notices[kept],c?.notices[kept]))kept++
  if(!kept){changed=true;continue}
  const truncated=kept===p.notices.length&&p.truncated&&c?.truncated===true
  if(kept!==p.notices.length||truncated!==p.truncated){changed=true;next.set(id,{notices:p.notices.slice(0,kept),truncated})}
  else next.set(id,p)
 }
 return changed?next:previous
}
function filterTool(t:EvidenceTool,proof:EvidenceNoticeProof):EvidenceTool{
 if(t.coordinationNotices===undefined&&t.coordinationNoticesTruncated===undefined)return t
 const source=coordinationNotices(t),p=proof.get(t.toolCallId)
 // Retain only a contiguous, exact prefix. Missing/changed ownership or
 // receipt must not be reconstructed from a cached response or later grant.
 let kept=0
 while(kept<source.length&&sameNotice(source[kept],p?.notices[kept]))kept++
 const truncated=kept>0&&kept===source.length&&p?.truncated===true&&t.coordinationNoticesTruncated===true
 if(kept===source.length&&kept>0&&truncated===(t.coordinationNoticesTruncated===true))return t
 const copy={...t};delete copy.coordinationNotices;delete copy.coordinationNoticesTruncated
 if(kept)copy.coordinationNotices=source.slice(0,kept)
 if(truncated)copy.coordinationNoticesTruncated=true
 return copy
}
/** Never keep a privileged body which no longer has a matching live proof.
 * Caller overwrites its cached state as well as rendering this projection.
 * Ordinary operation facts survive factsOnly and unknown/legacy notice proof. */
export function projectEvidenceResponse(raw:EvidenceResponse|undefined,sessionId:string,unitId:string,proof:EvidenceNoticeProof,factsOnly:boolean):EvidenceResponse|undefined{
 if(!raw||raw.sessionId!==sessionId||raw.unitId!==unitId)return
 const duplicates=new Set<string>(),seen=new Set<string>()
 for(const tool of raw.tools??[]){if(seen.has(tool.toolCallId))duplicates.add(tool.toolCallId);seen.add(tool.toolCallId)}
 const tools=(raw.tools??[]).map(t=>filterTool(t,duplicates.has(t.toolCallId)?EMPTY:proof))
 const changed=tools.some((t,i)=>t!==raw.tools[i])
 const maskAI=factsOnly&&(!!raw.ai||raw.role!=='unclassified'||raw.roleReason!==undefined||raw.roleHistory!==undefined)
 const maskPrivate=!!raw.reasoningText||raw.reasoningTruncated!==false
 if(!changed&&!maskAI&&!maskPrivate)return raw
 return {...raw,...(changed?{tools}:{}),...(maskAI?{ai:undefined,role:'unclassified' as const,roleReason:undefined,roleHistory:undefined}:{}),
   ...(maskPrivate?{reasoningText:'',reasoningTruncated:false}:{})}
}

