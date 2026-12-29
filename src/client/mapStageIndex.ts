/** Local, identity-scoped reading index. Never stores lines, paths, quotes,
 * commands, prompts or generated text. It does not decide whether to call a model.
 * Signatures use only scoped structural handles + the status actually displayed.
 * An equal prefix may reuse the counts and latest landmarks; mutations, reorders,
 * shorter input, a changed basis or an ambiguous handle must rebuild. */
export type StageKind='waiting'|'issue'|'decision'|'test'|'parallel'|'change'|'other'
export interface StageItem{key:string;kind:StageKind}
const order:StageKind[]=['waiting','issue','decision','test','parallel','change','other']
export const STAGE_PREFIX_LIMIT=640,STAGE_TURN_CACHE_LIMIT=32
type Acc={latest:Partial<Record<StageKind,number>>;counts:Partial<Record<StageKind,number>>}
export type StageIndex={scope:string;length:number;signature:readonly string[]|null;acc:Acc;front:readonly number[];computed:number;reused:number}
export function indexStages(scope:string,rows:readonly StageItem[],prior?:StageIndex):StageIndex{
 const bounded=rows.length<=STAGE_PREFIX_LIMIT&&scope.length>0&&scope.length<=400
 const valid=bounded&&rows.every(x=>typeof x.key==='string'&&x.key.length>0&&x.key.length<=320)&&new Set(rows.map(x=>x.key)).size===rows.length
 const sig=valid?rows.map(x=>JSON.stringify([x.key,x.kind])):null
 const inherited=!!(prior&&scope===prior.scope&&sig&&prior.signature&&prior.signature.length===prior.length&&prior.length<=rows.length&&prior.signature.every((x,i)=>sig[i]===x))
 const start=inherited?prior!.length:0
 const acc:Acc=inherited?{counts:{...prior!.acc.counts},latest:{...prior!.acc.latest}}:{counts:{},latest:{}}
 for(let i=start;i<rows.length;i++){const k=rows[i].kind;acc.latest[k]=i;acc.counts[k]=(acc.counts[k]??0)+1}
 const front=new Set<number>(),cap=6
 if(rows.length<=cap){for(let i=0;i<rows.length;i++)front.add(i)}else{
  // Prefer distinct turning points, never infer that a later test fixed an
  // earlier problem. Buttons still point to original, independently owned nodes.
  front.add(rows.length-1)
  for(const k of order.filter(k=>k!=='other')){const i=acc.latest[k];if(i!==undefined&&front.size<cap-1)front.add(i)}
  front.add(0)
  for(let i=rows.length-2;i>=0&&front.size<cap;i--)front.add(i)
 }
 return {scope,length:rows.length,signature:sig,acc,front:[...front].sort((a,b)=>a-b),computed:rows.length-start,reused:start}
}


/* P027: an index of positions and evidence predicates, NOT rendered prose. Old
 * indexStages/prefix semantics above remain callable for the P026 contract.
 * On insertion, late receipt or withdrawal, only keys whose basis changed and
 * explicit dependents count as structurally new. All rendered words are always
 * materialized from the current snapshot/owner. There is no model API here. */
import type {MapPhase} from './components/FishboneMeaning.tsx'
import type {DecisionStage} from './decisionStage.ts'
export interface DecisionWitness{unit:string;call?:string;step?:string;event?:number;state:number}
export interface DecisionIndexRow extends StageItem{witness:readonly DecisionWitness[];dependsOn?:readonly string[]}
export type DecisionIndex=StageIndex&{entries:ReadonlyMap<string,{sig:string;dependencies:string[]}>;changed:readonly string[];retired:readonly string[]}
const stageKinds=new Set<StageKind>(order)
const states=['operation-error','command-nonzero','test-failed','files-failed','files-confirmed','read-confirmed','search-locations','branch-return','branch-unconfirmed','branch-error','branch-awaiting-reply','test-exit-zero','test-reported-pass','command-exit-zero','command-receipt-unknown','awaiting-receipt','approval-request','question-request','files-unconfirmed','command-not-started','command-stopped','command-timeout','background-job-failed','linked-recovery','receipt-unverified','unit-files-confirmed']
const safeHandle=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=320&&/^[\w#:.,~+-]+$/u.test(x)
export function decisionIndexItem(p:MapPhase,kind:StageKind,presentation?:DecisionStage,dependsOn:readonly string[]=[]):DecisionIndexRow{
 const identified=new Map<string,DecisionWitness>()
 const set=(z:DecisionWitness)=>identified.set(JSON.stringify([z.unit,z.call??null]),z)
 const status=(a:MapPhase['members'][number]['primary'])=>{
  const v=a.outcome,c=v?.source==='fact'?states.indexOf(v.code)+1:0
  const tier=a.priority==='waiting'?1:a.priority==='review'?2:a.priority==='error'?3:0
  return c*8+tier*2+(v?.certainty==='pending'?1:0)
 }
 for(const m of p.members){
  for(const a of m.members){
   set({unit:a.unitId,state:300+status(a)})
   // The primary outcome may belong to only one member. Its result must never
   // be attributed to every call merely because the reducer grouped them.
   for(const call of a.callIds)set({unit:a.unitId,call,state:a.outcome?.source==='fact'&&a.outcome.ref.callIds?.includes(call)?status(a):0})
  }
  // One identity per actual call. More precise checked atomic outcomes replace
  // membership-only entries; duplicate references don't bloat large stages.
  for(const a of m.atomic?.rows??[]){if(a.memberCount===1&&a.callIds.length===1&&a.outcome?.source==='fact'&&
     a.outcome.ref.unitId===a.unitId&&a.outcome.ref.callIds?.length===1&&a.outcome.ref.callIds[0]===a.callIds[0])
    set({unit:a.unitId,call:a.callIds[0],state:status(a)})}
 }
 const witness=[...identified.values()]
 // Only source *handles* and the sort of conclusion, never the generated
 // sentence, material names, command, user goal, or quote are retained.
 for(const b of presentation?.basis??[]){const state=800+(['fact','public-note','local-evidence','model-reading'].indexOf(b.source)+1)
  for(const r of b.refs)if(r.unitId){if(r.callIds?.length)for(const call of r.callIds)witness.push({unit:r.unitId,call,state})
   else witness.push({unit:r.unitId,step:r.stepId,event:r.eventSeq,state})}}
 return {key:p.key,kind,witness,...(dependsOn.length?{dependsOn}:{})}
}
export function indexDecisionStages(scope:string,rows:readonly DecisionIndexRow[],prior?:StageIndex):DecisionIndex{
 const priorExact=prior&&'entries' in prior?prior as DecisionIndex:undefined
 const entries=new Map<string,{sig:string;dependencies:string[]}>(),seen=new Set<string>()
 const acc:Acc={counts:{},latest:{}},front=new Set<number>()
 const bounded=!!scope&&scope.length<=400&&rows.length<=STAGE_PREFIX_LIMIT
 let good=bounded
 for(let i=0;i<rows.length;i++){
  const r=rows[i],k=r.kind;acc.counts[k]=(acc.counts[k]??0)+1;acc.latest[k]=i
  if(!good)continue
  if(!safeHandle(r.key)||seen.has(r.key)||!stageKinds.has(r.kind)||!Array.isArray(r.witness)||r.witness.length>2*STAGE_PREFIX_LIMIT||
    !r.witness.every((z:DecisionWitness)=>safeHandle(z?.unit)&&(z.call===undefined||safeHandle(z.call))&&(z.step===undefined||safeHandle(z.step))&&(z.event===undefined||Number.isSafeInteger(z.event)&&z.event>0)&&Number.isSafeInteger(z.state)&&z.state>=0&&z.state<1024)){good=false;continue}
  const dep=r.dependsOn??[]
  if(!Array.isArray(dep)||dep.length>32||new Set(dep).size!==dep.length||dep.some(k=>!safeHandle(k)||k===r.key)){good=false;continue}
  seen.add(r.key)
  // Rebuild order statistics for the current displayed order even when individual
  // evidence signatures are identical. No previous row position is a new fact.
  entries.set(r.key,{sig:JSON.stringify([k,r.witness.map(z=>[z.unit,z.call??null,z.step??null,z.event??null,z.state])]),dependencies:[...dep].sort()})
 }
 const reverse=new Map<string,Set<string>>()
 if(good)for(const [k,v] of entries)for(const d of v.dependencies){if(!entries.has(d)){good=false;break}const dependents=reverse.get(d)??new Set();dependents.add(k);reverse.set(d,dependents)}
 if(!good)entries.clear()
 const comparable=good&&priorExact?.scope===scope&&!!priorExact.signature
 const changed=new Set<string>(),retired=comparable?Array.from(priorExact!.entries.keys()).filter(k=>!entries.has(k)):[]
 if(good){
  for(const [id,v] of entries){const q=comparable?priorExact!.entries.get(id):undefined
   if(!q||q.sig!==v.sig||q.dependencies.length!==v.dependencies.length||q.dependencies.some((d,i)=>d!==v.dependencies[i]))changed.add(id)}
  // A changed basis invalidates every actual dependent, not the entire round.
  const queue=[...changed]
  for(let i=0;i<queue.length;i++)for(const id of reverse.get(queue[i])??[])if(!changed.has(id)){changed.add(id);queue.push(id)}
 }
 if(rows.length<=6){for(let i=0;i<rows.length;i++)front.add(i)}
 else{
  front.add(rows.length-1)
  for(const k of order.filter(k=>k!=='other')){const i=acc.latest[k];if(i!==undefined&&front.size<5)front.add(i)}
  front.add(0);for(let i=rows.length-2;i>=0&&front.size<6;i--)front.add(i)
 }
 return {scope:bounded?scope:'',length:rows.length,signature:good?Array.from(entries.keys()):null,entries,acc,front:[...front].sort((a,b)=>a-b),changed:good?[...changed]:[],retired,
   computed:good?changed.size:rows.length,reused:good?rows.length-changed.size:0}
}
