import type {SessionJourney} from '../core/types.ts'
import {commandEvidenceForEvent,commandTestSubjects,type CommandScope,type CommandReveal} from './safeCommand.ts'

/** Terminal strings never enter this store. A host-only correspondence to the
 * original tool/call and current reducer membership is required at capture.
 * No disk I/O, model calls, implicit reads, history replay or visibility lease renewal. */
export interface CommandViewGrant {
 owner:true; profile:object; root:object; peer:AbortSignal; ticket:string
 sessionId:string;turnId:string;epoch:number;openedAfterSeq:number;expiresAt:number
}
type Event={type:string;seq:number;data?:{name?:unknown;callId?:unknown;arguments?:unknown}}
type Check={now:()=>number;isCurrent:(grant:CommandViewGrant)=>boolean;isOwnLive:(grant:CommandViewGrant,event:Event,scope:CommandScope)=>boolean;ownsNow:(grant:CommandViewGrant,scope:CommandScope,toolName:string,sourceStep?:string)=>boolean}
type Item={scope:CommandScope;toolName:string;dto:CommandReveal;observed:number;bytes:number;sourceStep?:string}
export const COMMAND_VIEW_TTL_MS=60_000
const MAX_ROWS=64,MAX_PAYLOAD_BYTES=16_384,zero=():CommandReveal=>({kind:'unavailable'})
const id=(n:unknown):n is string=>typeof n==='string'&&!!n&&n.length<=256&&!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(n)
const num=(v:number,min=0)=>Number.isSafeInteger(v)&&v>=min
function validScope(s:CommandScope):boolean{return !!s&&id(s.sessionId)&&id(s.turnId)&&id(s.unitId)&&id(s.callId)&&num(s.seq,1)}
function eq(a:CommandScope,b:CommandScope):boolean{return a.sessionId===b.sessionId&&a.turnId===b.turnId&&a.unitId===b.unitId&&a.callId===b.callId&&a.seq===b.seq}
function copy(d:CommandReveal):CommandReveal{return d.kind==='complete'||d.kind==='excerpt'?{kind:d.kind,text:d.text,originalChars:d.originalChars}:{kind:d.kind}}
const eqDto=(a:CommandReveal,b:CommandReveal)=>a.kind===b.kind&&a.text===b.text&&a.originalChars===b.originalChars
const validView=(g:CommandViewGrant,n:number)=>!!g&&g.owner===true&&!!g.profile&&typeof g.profile==='object'&&!!g.root&&typeof g.root==='object'&&!!g.peer&&typeof g.peer.addEventListener==='function'&&g.peer.aborted===false&&typeof g.ticket==='string'&&/^[a-f0-9]{48}$/u.test(g.ticket)&&id(g.sessionId)&&id(g.turnId)&&num(g.epoch)&&num(g.openedAfterSeq)&&num(g.expiresAt)&&Number.isFinite(n)&&n<g.expiresAt
const sameIdentity=(a:CommandViewGrant,b:CommandViewGrant)=>a.owner===b.owner&&a.profile===b.profile&&a.root===b.root&&a.peer===b.peer&&a.ticket===b.ticket&&a.sessionId===b.sessionId&&a.turnId===b.turnId&&a.epoch===b.epoch&&a.openedAfterSeq===b.openedAfterSeq&&a.expiresAt===b.expiresAt
/** Resolve only in the already resident reducer. No hydration or history scan.
 * The single matching invocation must belong to today's active turn and its
 * unique unit; the caller separately attests live observation vs replay. */
export function resolveObservedCommand(j:Pick<SessionJourney,'sessionId'|'turns'|'turnActive'|'latestSeq'>,e:Pick<Event,'type'|'seq'|'data'>):CommandScope|undefined{
 if(!j||j.turnActive!==true||j.turns.length>2048||e?.type!=='tool/call'||!num(e.seq,1)||e.seq>j.latestSeq||!id(e.data?.callId)||!id(e.data?.name))return
 const t=j.turns.at(-1);if(!t||t.endedAt!==undefined||t.units.length>2048)return
 const found=t.units.filter(u=>u.toolCallIds.includes(e.data!.callId as string))
 if(found.length!==1)return
 const u=found[0];if(u.turnId!==t.turnId||u.sessionId!==j.sessionId||!id(u.unitId)||u.seqRange[0]>e.seq||u.seqRange[1]<e.seq)return
 const matches=(u.tools??[]).filter(x=>x.toolCallId===e.data!.callId)
 if(matches.length!==1||u.toolCallIds.filter(x=>x===e.data!.callId).length!==1||t.units.filter(x=>x.unitId===u.unitId).length!==1||j.turns.filter(x=>x.turnId===t.turnId).length!==1)return
 const tool=matches[0]
 if(tool.unitId!==u.unitId||tool.seq!==e.seq||tool.sessionId!==j.sessionId||tool.turnId!==t.turnId||tool.toolName!==e.data!.name||!u.stepIds.includes(tool.stepId))return
 return {sessionId:j.sessionId,turnId:t.turnId,unitId:u.unitId,callId:tool.toolCallId,seq:tool.seq}
}
export function commandStillOwned(j:Pick<SessionJourney,'sessionId'|'turns'|'turnActive'|'latestSeq'>,s:CommandScope,toolName:string,sourceStep?:string):boolean{
 const bound=resolveObservedCommand(j,{type:'tool/call',seq:s.seq,data:{name:toolName,callId:s.callId}})
 if(!bound||!eq(bound,s))return false
 const turn=j.turns.at(-1)!,unit=turn.units.find(u=>u.unitId===s.unitId)!,record=unit.tools?.find(t=>t.toolCallId===s.callId)
 const duplicates=turn.units.flatMap(u=>(u.tools??[]).filter(t=>t.seq===s.seq||t.toolCallId===s.callId));return duplicates.length===1&&record!==undefined&&(!sourceStep||record.stepId===sourceStep&&unit.stepIds.filter(x=>x===sourceStep).length===1)
}

export class CommandViewMemory{
 #check:Check
 #view?:CommandViewGrant;#frozen?:CommandViewGrant;#opened=0;#clock=0;#floor=0;#bytes=0
 #rows=new Map<string,Item>()
 #spent=new WeakSet<CommandViewGrant>()
 #removeListener?:()=>void
 constructor(check:Check){this.#check=check}
 #approved(g:CommandViewGrant):boolean{try{return this.#check.isCurrent(g)===true}catch{return false}}
 #current(g:CommandViewGrant):boolean{
  if(g!==this.#view||!this.#frozen)return false
  const n=this.#check.now()
  if(!validView(g,n)||!sameIdentity(g,this.#frozen)||!this.#approved(g)||n<this.#clock||n-this.#opened>=COMMAND_VIEW_TTL_MS){this.clear();return false}
  this.#clock=n;return true
 }
 /** Called only on a genuine visible host-authorized view transition, never from GET command. */
 open(g:CommandViewGrant):boolean{
  if(g===this.#view)return this.#current(g)
  const now=this.#check.now()
  if(this.#spent.has(g)||!validView(g,now)||!this.#approved(g))return false
  this.clear();this.#view=g;this.#frozen={...g};this.#opened=now;this.#clock=now;this.#floor=g.openedAfterSeq
  const onAbort=()=>this.leave(g);g.peer.addEventListener('abort',onAbort,{once:true});this.#removeListener=()=>g.peer.removeEventListener('abort',onAbort)
  return this.#current(g)
 }
 leave(g:CommandViewGrant):void{if(this.#view===g)this.clear()}
 clear():void{if(this.#view)this.#spent.add(this.#view);this.#removeListener?.();this.#removeListener=undefined;this.#view=undefined;this.#frozen=undefined;this.#rows.clear();this.#bytes=0;this.#opened=0;this.#floor=0;this.#clock=0}
 /** No raw input is retained. The structured event and ownership must come from
  * the current live stream after open, corroborated by this exact reducer call.
  * Hooks from history, messages, results or otherwise unknown sources cannot seed it. */
 capture(g:CommandViewGrant,source:'observed-complete-live'|'historical-replay'|'other',e:Event,s:CommandScope,sourceStep?:string):void{
  if(source!=='observed-complete-live'||!this.#current(g)||!validScope(s)||s.sessionId!==g.sessionId||s.turnId!==g.turnId||!e||e.type!=='tool/call'||e.seq!==s.seq||e.seq<=g.openedAfterSeq||e.data?.callId!==s.callId||typeof e.data.name!=='string')return
  let owns=false;try{owns=this.#check.isOwnLive(g,e,s)===true}catch{}if(!owns)return
  try{if(this.#check.ownsNow(g,s,e.data.name,sourceStep)!==true)return}catch{return}
  const old=this.#rows.get(s.callId)
  if(!old&&e.seq<=this.#floor)return // history/out-of-order or previously evicted, never resurrect
  const dto=commandEvidenceForEvent({type:e.type,toolName:e.data.name,wholeOriginal:true,scope:s,arguments:e.data.arguments},{active:true,scope:s})
  if(!this.#current(g))return
  this.#floor=Math.max(this.#floor,e.seq)
  if(old){
   if(eq(old.scope,s)&&old.toolName===e.data.name&&old.sourceStep===sourceStep&&eqDto(old.dto,dto))return
   this.#bytes-=old.bytes;old.bytes=0;old.dto=zero() // conflicting evidence poisons that invocation; never replace its text
   return
  }
  const bytes=dto.kind==='complete'||dto.kind==='excerpt'?new TextEncoder().encode(dto.text).length:0
  this.#rows.set(s.callId,{scope:{...s},toolName:e.data.name,sourceStep,dto:copy(dto),observed:this.#clock,bytes});this.#bytes+=bytes
  while(this.#rows.size>MAX_ROWS||this.#bytes>MAX_PAYLOAD_BYTES){
   const first=this.#rows.entries().next().value;if(!first)break
   this.#bytes-=first[1].bytes;this.#rows.delete(first[0])
  }
 }
 /** Reads are synchronous, non-renewing, and contain no copy/execute action.
  * Caller must revalidate current grant before HTTP response and handle revoke on the client. */
 read(g:CommandViewGrant,s:CommandScope):CommandReveal{
  if(!this.#current(g)||!validScope(s)||s.sessionId!==g.sessionId||s.turnId!==g.turnId)return zero()
  const item=this.#rows.get(s.callId)
  if(!item||!eq(s,item.scope)||this.#clock<item.observed||this.#clock-item.observed>=COMMAND_VIEW_TTL_MS)return zero()
  try{if(this.#check.ownsNow(g,s,item.toolName,item.sourceStep)!==true){this.#bytes-=item.bytes;item.bytes=0;item.dto=zero();return zero()}}catch{return zero()}
  const data=copy(item.dto);return this.#current(g)?data:zero()
 }
 /** On a verified active heartbeat only, project previously exposed task labels
  * but not original commands. Every row remains bound to the exact call/step.
  * Caller checks current ownership/uniqueness in a single resident-turn pass. */
 subjects(g:CommandViewGrant){const rows=new Map<string,{s:CommandScope;step?:string;name:string;targets:string[]}>()
  if(!this.#current(g))return rows
  for(const x of this.#rows.values()){const a=commandTestSubjects(x.dto);if(a&&this.#clock-x.observed<COMMAND_VIEW_TTL_MS)rows.set(x.scope.callId,{s:{...x.scope},step:x.sourceStep,name:x.toolName,targets:a})}
  return rows
 }
 /** No serialization path into cache, diagnostics, export or a passive snapshot. */
 toJSON():undefined{return undefined}
}
