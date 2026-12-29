/** P4.3: a bounded projection of fields ALREADY visible in one trusted snapshot.
 * Live grouping, latest AI prose, final answers, raw tool arguments/results and settings are deliberately not copied.
 * Independent order domains: evidence seq for facts; recording time for discrete AI revisions. */
import type {SnapshotResponse,ToolActivity,UnitBranchRole} from '../core/types.ts'
import {narrativeIsSafe} from '../core/displayNarrative.ts'
export type Axis='facts'|'revisions'
export type Filter='all'|'requests'|'results'|'errors'|'recoveries'|'revisions'
export type EventKind='unit'|'request'|'receipt'|'recovery'|'revision'
export type Outcome='ordinary'|'failed'|'unknown'|'pending'|'partial'|'success'
export interface Point {id:string;turn:number;unit:number;kind:EventKind;at?:number;seq?:number;category?:string;outcome?:Outcome;confirmed?:string[];failed?:string[];previous?:UnitBranchRole;next?:UnitBranchRole;reason?:string}
export interface Frame {anchor:number;points:Point[]}
export interface Capture {session:string;originSeq:number;signature?:string;factsOnly:boolean;turns:number[];facts:Frame[];revisions:Frame[];dropped:number;bounded:boolean;clockConflict:boolean}
const num=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0
const stamp=(v:unknown)=>num(v)&&v<=8640000000000000?v:undefined
const roleSet=new Set(['spine','unclassified','support','ruled_out','detour','tangent'])
const categorySet=new Set(['read','search','edit','test','build','command','web','subagent','ask_user','other'])
const key=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=512&&!/[\x00-\x1f\x7f]/.test(v)
function leaf(v:unknown){if(!key(v))return;const p=v.split(/[\\/]/).pop()||'';if(!/^[\p{L}\p{N}_][\p{L}\p{N}_. -]{0,69}$/u.test(p)||/secret|credential|password|api[-_]?key|token|bearer|^sk[-_]|^[a-z0-9_-]{35,}(?:\.|$)|^id_rsa$|\.pem$|\.env$/i.test(p))return;return p}
function labels(v:unknown){return Array.isArray(v)?[...new Set(v.slice(0,32).map(leaf).filter((s):s is string=>!!s))].slice(0,8):[]}
function note(v:unknown){if(!key(v)||[...v].length>35||/[\x00-\x1f<>:/\\=@]|sk[-_]|secret|password|token|api[-_]?key|密钥|口令|密码/i.test(v))return;if(!narrativeIsSafe(v))return;return v}
/** The Host only emits preferenceScope.kind=session for a verified original owner/session. No fallback to a similar title. */
export function permitted(s:SnapshotResponse|undefined):s is SnapshotResponse{return !!s&&!s.hostCapabilityWarning&&s.preferenceScope?.kind==='session'&&key(s.journey?.sessionId)&&typeof s.preferences?.factsOnly==='boolean'}
export function captureCurrent(c:Capture,s:SnapshotResponse|undefined){if(!permitted(s)||s.journey.sessionId!==c.session||s.preferences.factsOnly!==c.factsOnly)return false
 const n=s.journey.latestSeq;return Number.isSafeInteger(n)&&n>=c.originSeq&&!(n===c.originSeq&&c.signature&&s.journey.lastSeqHash&&c.signature!==s.journey.lastSeqHash)}
export function makePlayback(s:SnapshotResponse):Capture|undefined{
 if(!permitted(s)||!Number.isSafeInteger(s.journey.latestSeq)||s.journey.latestSeq<0)return
 const j=s.journey,top=j.latestSeq,c:Capture={session:j.sessionId,originSeq:top,signature:key(j.lastSeqHash)?j.lastSeqHash:undefined,factsOnly:s.preferences.factsOnly,turns:[],facts:[],revisions:[],dropped:0,bounded:false,clockConflict:false}
 const fact=new Map<number,Point[]>(),ai=new Map<number,Point[]>(),seenTurn=new Set<string>(),seenIndex=new Set<number>(),seenU=new Set<string>(),calls=new Map<string,number>()
 const goodSeq=(v:unknown):v is number=>num(v)&&v<=top
 if(!Array.isArray(j.turns)||j.turns.length>1024){c.bounded=true;return c}
 let units=0,tools=0,entries=0
 for(const t of j.turns){if(!t||!Array.isArray(t.units)||!key(t.turnId)||!num(t.turnIndex)||seenTurn.has(t.turnId)||seenIndex.has(t.turnIndex)){c.bounded=true;return c}
  seenTurn.add(t.turnId);seenIndex.add(t.turnIndex);units+=t.units.length;if(units>4096){c.bounded=true;return c}
  for(const u of t.units){if(!u||!key(u.unitId)||u.turnId!==t.turnId||u.sessionId!==j.sessionId||seenU.has(u.unitId)){c.bounded=true;return c}seenU.add(u.unitId)
   if(u.tools!==undefined&&!Array.isArray(u.tools)||u.recoveryEvidence!==undefined&&!Array.isArray(u.recoveryEvidence)){c.bounded=true;return c}
   tools+=u.tools?.length??0;if(tools>8192||(u.recoveryEvidence?.length??0)>512){c.bounded=true;return c}
   for(const a of u.tools??[])if(a&&key(a.toolCallId))calls.set(a.toolCallId,(calls.get(a.toolCallId)??0)+1)
  }
 }
 type Ref={tool:ToolActivity;result:Point;turnId:string;unitId:string}
 const refs=new Map<string,Ref>(),byTurn=new Set<number>()
 const push=(map:Map<number,Point[]>,at:number,p:Point)=>{if(++entries>24576){c.bounded=true;return}const g=map.get(at);if(g)g.push(p);else map.set(at,[p]);byTurn.add(p.turn)}
 for(const t of j.turns)for(const [ui,u] of t.units.entries()){
  const turn=t.turnIndex,unit=ui+1,prefix='t'+turn+'u'+unit,first=Array.isArray(u.seqRange)?u.seqRange[0]:null
  if(goodSeq(first))push(fact,first,{id:prefix+'u',kind:'unit',turn,unit,seq:first,at:stamp(u.startedAt)});else c.dropped++
  for(const [ti,a] of (u.tools??[]).entries()){
   if(!a||!key(a.toolCallId)||calls.get(a.toolCallId)!==1||a.turnId!==t.turnId||a.sessionId!==j.sessionId||a.unitId!==undefined&&a.unitId!==u.unitId||!goodSeq(a.seq)){c.dropped++;continue}
   const cat=categorySet.has(a.intentCategory)?a.intentCategory:'other',id=prefix+'c'+(ti+1)
   push(fact,a.seq,{id:id+'q',kind:'request',turn,unit,category:cat,seq:a.seq,at:stamp(a.startedAt)})
   if(a.resultSeq===undefined&&a.endedAt===undefined)continue
   if(!goodSeq(a.resultSeq)||a.resultSeq<=a.seq){c.dropped++;continue}
   const at=stamp(a.endedAt);if(at&&stamp(a.startedAt)&&at<a.startedAt)c.clockConflict=true
   const confirmed=a.isStructuredFileEdit?labels(a.confirmedEditedPaths):[],failed=a.isStructuredFileEdit?labels(a.failedEditedPaths):[]
   let outcome:Outcome=a.isError===true?'failed':a.isError===false?'ordinary':'unknown'
   if(a.isStructuredFileEdit){
    outcome=a.editOutcome==='partial'&&a.isError===false&&(a.confirmedEditedPaths?.length??0)>0?'partial':a.editOutcome==='success'&&a.isError===false&&(a.confirmedEditedPaths?.length??0)>0?'success':a.editOutcome==='failed'||a.isError===true?'failed':'unknown'
   }
   const p:Point={id:id+'r',kind:'receipt',turn,unit,category:cat,seq:a.resultSeq,at,outcome,
    ...(outcome==='success'||outcome==='partial'?{confirmed}:{}),...(outcome==='failed'||outcome==='partial'?{failed}:{})}
   push(fact,a.resultSeq,p);refs.set(a.toolCallId,{tool:a,result:p,turnId:t.turnId,unitId:u.unitId})
  }
  if(c.factsOnly)continue
  const hist=u.ai?.roleHistory;if(hist!==undefined&&!Array.isArray(hist)){c.dropped++;continue}
  if(!hist?.length)continue
  // Older sources may have incomplete/historical entries. We never guess the state between revisions.
  const h=hist.slice(-8),seen=new Set<string>()
  for(const [i,x]of h.entries()){
   if(!x||!stamp(x.revisedAt)||!goodSeq(x.evidenceSeq)||!roleSet.has(x.previousRole)||!roleSet.has(x.newRole)||x.previousRole===x.newRole){c.dropped++;continue}
   const identity=[x.revisedAt,x.evidenceSeq,x.previousRole,x.newRole].join('/');if(seen.has(identity))continue;seen.add(identity)
   push(ai,x.revisedAt,{id:prefix+'v'+i,turn,unit,kind:'revision',at:x.revisedAt,seq:x.evidenceSeq,previous:x.previousRole,next:x.newRole,reason:note(x.reason)})
  }
 }
 for(const t of j.turns)for(const [ui,u]of t.units.entries())for(const [ri,r] of (u.recoveryEvidence??[]).entries()){
  if(!r||r.recovered!==true)continue
  const old=key(r.errorToolCallId)?refs.get(r.errorToolCallId):undefined
  const ids=r.evidenceToolCallIds
  if(!old||old.unitId!==u.unitId||!['failed','partial'].includes(old.result.outcome||'')||!['explicit_retry','same_action'].includes(r.link||'')||!Array.isArray(ids)||!ids.length||ids.length>32){c.dropped++;continue}
  const matches:Ref[]=[]
  for(const id of ids){const e=key(id)?refs.get(id):undefined
   if(!e||e.turnId!==t.turnId||!(e.tool.seq>old.result.seq!)||e.tool.isError!==false||!['ordinary','success','partial'].includes(e.result.outcome||'')){matches.length=0;break}
   if(r.kind==='failed_edit'&&(!key(r.target)||!old.tool.failedEditedPaths?.includes(r.target)||!e.tool.confirmedEditedPaths?.includes(r.target))){matches.length=0;break}
   matches.push(e)
  }
  if(!matches.length){c.dropped++;continue}
  matches.sort((a,b)=>b.result.seq!-a.result.seq!);const e=matches[0].result
  push(fact,e.seq!,{id:'t'+t.turnIndex+'u'+(ui+1)+'x'+ri,turn:t.turnIndex,unit:ui+1,kind:'recovery',seq:e.seq,at:e.at,confirmed:labels([r.target])})
 }
 if(c.bounded){c.turns=[];return c}
 const frames=(map:Map<number,Point[]>)=>[...map.entries()].sort((a,b)=>a[0]-b[0]).map(([anchor,points])=>({anchor,points}))
 c.facts=frames(fact);c.revisions=frames(ai);c.turns=[...byTurn].sort((a,b)=>a-b)
 let maxSeen=0;for(const fr of c.facts){const times=fr.points.flatMap(p=>p.at?[p.at]:[]);if(times.some(t=>t<maxSeen))c.clockConflict=true;for(const t of times)maxSeen=Math.max(t,maxSeen)}
 return c
}
export function matchesFilter(p:Point,f:Filter){return f==='all'||(f==='requests'&&p.kind==='request')||(f==='results'&&p.kind==='receipt')||(f==='recoveries'&&p.kind==='recovery')||(f==='errors'&&p.kind==='receipt'&&(p.outcome==='failed'||p.outcome==='partial'))||(f==='revisions'&&p.kind==='revision')}
export function visibleAt(c:Capture,a:Axis,cursor:number,turns:ReadonlySet<number>|null,f:Filter):Point[]{
 const frames=c[a],out:Point[]=[];if(!Number.isSafeInteger(cursor)||cursor<0||cursor>=frames.length)return out
 for(let i=0;i<=cursor;i++)for(const p of frames[i].points)if((turns===null||turns.has(p.turn))&&matchesFilter(p,f))out.push(p)
 return out
}
