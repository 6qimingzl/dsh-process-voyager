/** R11.4 session-owned, bounded, factual read model. No raw ID, text or label crosses this boundary. */
export const LANE_EVENT_LIMIT=128, LANE_ROW_LIMIT=32
export type LaneState='registered'|'started'|'completed'|'failed'|'cancelled'|'ended-unknown'
export interface LaneChild { key:string;at:number;mode:'local'|'external'|'unknown';state:LaneState }
export interface LaneMember { n:number;at:number;end?:number;state:LaneState }
export interface LaneWorkflow { key:string;at:number;end?:number;state:LaneState;members:LaneMember[] }
export interface LanesView { catalogFrom?:number; version:1; readAt:number; range:[number,number]; truncated:boolean; partial:boolean; children:LaneChild[];workflows:LaneWorkflow[] }
const nat=(n:unknown):n is number=>Number.isSafeInteger(n)&&(n as number)>=0
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\x00-\x1f\x7f]/.test(v)
const states=new Set<LaneState>(['registered','started','completed','failed','cancelled','ended-unknown'])
const endState=(v:unknown,member:boolean):LaneState=>v==='completed'?'completed':v==='cancelled'?'cancelled':v===(member?'failed':'error')?'failed':'ended-unknown'
const knownTypes=new Set(['subagent/catalog','tool-workflow/run-start','tool-workflow/agent-start','tool-workflow/agent-end','tool-workflow/run-end'])
interface Event {seq:number;type:string;data?:any}
export type PeekChild=(childId:string,createdAt:number)=>LaneState|undefined
export function foldLaneEvents(events:readonly Event[],range:[number,number],firstOwn:number,ownerId:string,readAt:number,peek:PeekChild=()=>undefined):LanesView {
  const [from,to]=range
  if(!nat(from)||!nat(to)||to<from||to-from>LANE_EVENT_LIMIT||events.length!==to-from||!nat(firstOwn)||firstOwn>from||!nat(readAt))throw Error('unverified-range')
  let partial=false
  const children=new Map<string,{row:LaneChild;created:number}>(),badChildren=new Set<string>()
  const runs=new Map<string,{row:LaneWorkflow;members:Map<number,LaneMember>;bad:Set<number>}>(),badRuns=new Set<string>()
  for(let i=0;i<events.length;i++){
    const ev=events[i]
    if(!ev||ev.seq!==from+i||typeof ev.type!=='string')throw Error('unverified-range')
    // Non-whitelisted bodies (including reasoning, tool arguments, job logs and model replies) are never opened.
    if(!knownTypes.has(ev.type))continue
    const d=ev.data
    if(!d||typeof d!=='object'){partial=true;continue}
    if(ev.type==='subagent/catalog'){
      const cid=d.childId,created=d.childCreatedAt,m=d.mode
      if(!id(cid)||cid===ownerId||!nat(created)||!['one-shot','continuable','external','unknown'].includes(m)||!nat(d.version)||!([['one-shot','continuable'],['one-shot','continuable','unknown'],['external'],['continuable','external']][d.version]?.includes(m))){partial=true;continue}
      if(badChildren.has(cid))continue
      const mode=m==='one-shot'||m==='continuable'?'local':m
      const prev=children.get(cid)
      if(prev){if(prev.created!==created||prev.row.mode!==mode){children.delete(cid);badChildren.add(cid);partial=true}continue}
      if(children.size>=LANE_ROW_LIMIT){partial=true;continue}
      const state=mode==='local'?peek(cid,created):undefined
      children.set(cid,{created,row:{key:'c-'+ev.seq,at:ev.seq,mode,state:state&&states.has(state)?state:'registered'}})
      continue
    }
    const rid=d.runId
    if(!id(rid)){partial=true;continue}
    if(badRuns.has(rid))continue
    if(ev.type==='tool-workflow/run-start'){
      if(runs.has(rid)){runs.delete(rid);badRuns.add(rid);partial=true;continue}
      if(runs.size>=LANE_ROW_LIMIT){partial=true;continue}
      runs.set(rid,{row:{key:'w-'+ev.seq,at:ev.seq,state:'started',members:[]},members:new Map(),bad:new Set()});continue
    }
    const r=runs.get(rid)
    if(!r){badRuns.add(rid);partial=true;continue}
    if(r.row.end!==undefined){partial=true;continue}
    if(ev.type==='tool-workflow/run-end'){r.row.end=ev.seq;r.row.state=endState(d.stopReason,false);if(r.row.state==='ended-unknown')partial=true;continue}
    if(!nat(d.seq)||d.seq<1){partial=true;continue}
    const n=d.seq
    if(r.bad.has(n))continue
    if(ev.type==='tool-workflow/agent-start'){
      if(r.members.has(n)||!id(d.childId)||d.childId===ownerId){r.members.delete(n);r.bad.add(n);partial=true;continue}
      if(r.members.size>=LANE_ROW_LIMIT){partial=true;continue}
      r.members.set(n,{n,at:ev.seq,state:'started'});continue
    }
    const m=r.members.get(n)
    if(!m||m.end!==undefined){r.bad.add(n);r.members.delete(n);partial=true;continue}
    m.end=ev.seq;m.state=endState(d.outcome,true);if(m.state==='ended-unknown')partial=true
  }
  // A member-start contains a childId but no child creation stamp. Do not join separate identity epochs by ID alone.
  for(const r of runs.values())r.row.members=[...r.members.values()]
  return {version:1,readAt,range:[from,to],truncated:from>firstOwn,partial,children:[...children.values()].map(c=>c.row),workflows:[...runs.values()].map(r=>r.row)}
}
const plain=(v:any)=>!!v&&typeof v==='object'&&!Array.isArray(v)
const fields=(v:any,allowed:string[])=>plain(v)&&Object.keys(v).every(k=>allowed.includes(k))
/** Reject rather than render even one unknown/malformed Host row; accepts a closed DTO of integers/enums only. */
export function validLanes(v:any):v is LanesView{
 if(!fields(v,['version','readAt','range','catalogFrom','truncated','partial','children','workflows'])||v.version!==1||!nat(v.readAt)||!Array.isArray(v.range)||v.range.length!==2||!v.range.every(nat)||v.range[1]<v.range[0]||v.range[1]-v.range[0]>LANE_EVENT_LIMIT||typeof v.truncated!=='boolean'||typeof v.partial!=='boolean'||![v.children,v.workflows].every(a=>Array.isArray(a)&&a.length<=LANE_ROW_LIMIT))return false
 if(v.catalogFrom!==undefined&&(!nat(v.catalogFrom)||v.catalogFrom>=v.range[0]||!v.truncated))return false
 const pos=(n:unknown)=>nat(n)&&n>=v.range[0]&&n<v.range[1],keys=new Set<string>()
 const key=(k:string,pre:string,n:number)=>k===pre+n&&!keys.has(k)&&!!keys.add(k)
 for(const c of v.children){if(!fields(c,['key','at','mode','state'])||!(pos(c.at)||v.catalogFrom!==undefined&&nat(c.at)&&c.at>=v.catalogFrom&&c.at<v.range[0])||!key(c.key,'c-',c.at)||!['local','external','unknown'].includes(c.mode)||!states.has(c.state)||c.mode!=='local'&&c.state!=='registered')return false}
 for(const w of v.workflows){if(!fields(w,['key','at','end','state','members'])||!pos(w.at)||!key(w.key,'w-',w.at)||!states.has(w.state)||w.state==='registered'||((w.end===undefined)!==(w.state==='started'))||(w.end!==undefined&&(!pos(w.end)||w.end<=w.at))||!Array.isArray(w.members)||w.members.length>LANE_ROW_LIMIT)return false
  const nums=new Set<number>();for(const m of w.members){if(!fields(m,['n','at','end','state'])||!nat(m.n)||m.n<1||nums.has(m.n)||!pos(m.at)||m.at<=w.at||w.end!==undefined&&m.at>=w.end||m.end!==undefined&&(!pos(m.end)||m.end<=m.at||w.end!==undefined&&m.end>=w.end)||!states.has(m.state)||m.state==='registered'||((m.end===undefined)!==(m.state==='started')))return false;nums.add(m.n)}
 }
 return true
}
