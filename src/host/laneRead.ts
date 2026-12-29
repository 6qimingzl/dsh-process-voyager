import { randomBytes } from 'node:crypto'
import {foldLaneEvents,LANE_EVENT_LIMIT,type PeekChild,type LanesView} from '../core/collaborationLanes.ts'
interface Host {get(name:string):any}
type Peer={principal?:{kind?:string};signal?:AbortSignal}
export const LANE_VIEW_MAX_IDLE_MS=30*60_000
type Gate={sid:string;root:any;ticket:string;expiresAt:number}
type LaneCode='lanes-denied'|'lanes-unavailable'|'lanes-stale'
export class LaneReadError extends Error {readonly status:number;readonly code:LaneCode;constructor(status:number,code:LaneCode){super(code);this.status=status;this.code=code}}
const owner=(p?:Peer):p is Peer&{signal:AbortSignal}=>!!p&&p.principal?.kind==='owner'&&!!p.signal&&p.signal.aborted===false
const integer=(v:unknown):v is number=>Number.isSafeInteger(v)&&(v as number)>=0
const goodId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\x00-\x1f\x7f]/.test(v)
function liveRoot(ctx:Host,id:string):any|undefined{
 try{
  // Official sessions.get ONLY returns an already-resident Session. No listing, observeSession, agent creation or child lookup.
  const root=ctx.get('sessions')?.get?.(id),h=root?.header
  // rc.2's immutable, validated v4 header classifies ordinary roots; a legacy/side/delegated header does not attest one.
  // Do not request a projection: a missing cell may lazily fold an unbounded history.
  if(!root||root.id!==id||h?.version!==4||h.id!==id||!integer(h.createdAt)||typeof h.isSeeded!=='boolean'||h.origin!==undefined||h.parentSession!==undefined||h.delegationDepth!==undefined&&h.delegationDepth!==0)return
  return root
 }catch{return}
}
/** An opaque ticket binds the particular mounted owner view to one resident root object.
 * Issued only by the existing visible owner heartbeat. Reading neither opens nor renews that heartbeat. */
export class LaneViewGate {
 private views=new WeakMap<AbortSignal,Gate>()
 private ctx:Host;private currentScope:()=>boolean;private now:()=>number
 constructor(ctx:Host,currentScope:()=>boolean,now:()=>number=Date.now){this.ctx=ctx;this.currentScope=currentScope;this.now=now}
 bind(sid:string,peer:Peer|undefined):Gate|undefined{
  if(!owner(peer))return
  const prior=this.views.get(peer.signal)
  if(prior?.sid!==sid)this.views.delete(peer.signal)
  if(!this.currentScope()||!goodId(sid)){this.views.delete(peer.signal);return}
  const root=liveRoot(this.ctx,sid)
  if(!root){this.views.delete(peer.signal);return}
  const now=this.now();const expiresAt=now+LANE_VIEW_MAX_IDLE_MS
  if(prior?.sid===sid&&prior.root===root&&prior.expiresAt>now){prior.expiresAt=expiresAt;return prior}
  const gate={sid,root,ticket:randomBytes(24).toString('hex'),expiresAt};this.views.set(peer.signal,gate);return gate
 }
 release(sid:string,peer:Peer|undefined):void{if(owner(peer)&&this.views.get(peer.signal)?.sid===sid)this.views.delete(peer.signal)}
 authorized(g:Gate|undefined,peer:Peer|undefined):boolean{return !!g&&owner(peer)&&g.expiresAt>this.now()&&this.currentScope()&&this.views.get(peer.signal)===g&&liveRoot(this.ctx,g.sid)===g.root}
 validTicket(sid:string,ticket:unknown,peer:Peer|undefined):boolean{if(!owner(peer))return false;const g=this.views.get(peer.signal);return !!g&&g.sid===sid&&g.ticket===ticket&&this.authorized(g,peer)}
 async read(sid:string,ticket:unknown,peer:Peer|undefined,peek?:(root:object,id:string,createdAt:number)=>ReturnType<PeekChild>,roster?:import('../core/coordination.ts').MemberIndex):Promise<LanesView>{
  if(!owner(peer))throw new LaneReadError(403,'lanes-denied')
  const g=this.views.get(peer.signal)
  if(!goodId(sid)||typeof ticket!=='string'||!g||g.sid!==sid||g.ticket!==ticket||!this.authorized(g,peer))throw new LaneReadError(409,'lanes-stale')
  const s=g.root,end=s.seq,first=s.inheritedEventCount
  if(!integer(first)||!integer(end)||end<first||typeof s.readEvents!=='function'||typeof s.isOwnSeq!=='function')throw new LaneReadError(503,'lanes-unavailable')
  const from=Math.max(first,end-LANE_EVENT_LIMIT)
  try{
   const events=await s.readEvents(from,end)
   if(!this.authorized(g,peer)||s.seq<end||s.inheritedEventCount!==first)throw new LaneReadError(409,'lanes-stale')
   if(!Array.isArray(events)||events.length!==end-from||events.some((ev:any,i:number)=>ev?.seq!==from+i||s.isOwnSeq(ev.seq)!==true))throw new LaneReadError(503,'lanes-unavailable')
   const lookup:PeekChild=(id,at)=>peek?.(s,id,at)
   const view=foldLaneEvents(events,[from,end],first,sid,this.now(),lookup)
   if(roster){
    const index=new Map(roster.lanes(first,end,lookup).map(row=>[row.at,row]))
    const prior=[...index.values()].filter(row=>row.at<from&&s.isOwnSeq(row.at)===true)
    const fresh=view.children.map(row=>index.get(row.at)??row)
    if(prior.length)view.catalogFrom=first
    if(prior.length+fresh.length>32)view.partial=true
    view.children=[...prior,...fresh].slice(-32)
   }
   return view
  }catch(e){if(e instanceof LaneReadError)throw e;throw new LaneReadError(503,'lanes-unavailable')}
 }
}
