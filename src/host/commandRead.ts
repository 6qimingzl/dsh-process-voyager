import {randomBytes} from 'node:crypto'
import {CommandViewMemory,COMMAND_VIEW_TTL_MS,resolveObservedCommand,commandStillOwned,type CommandViewGrant} from './commandViewMemory.ts'
import type {CommandScope} from './safeCommand.ts'
import type {SessionJourney} from '../core/types.ts'
type Eligible={profile:object;root:any;runtime:object;epoch:number;j:SessionJourney}
type Env={now:()=>number;eligible:(sid:string,peer:any,ticket:string)=>Eligible|undefined}
type Held={g:CommandViewGrant;peer:any;runtime:object;generation:string;onAbort:()=>void}
const stale=()=>({status:409,body:{code:'read-stale'}})
const publicEvent=(e:any)=>!!e&&e.type==='tool/call'&&(e.surfaceOp===undefined||e.surfaceOp==='append')&&
 [e,e.data].every(v=>v&&v.visibility===undefined&&v.hidden!==true&&v.partial!==true&&v.truncated!==true&&v.interrupted!==true&&v.inherited!==true)&&
 Number.isSafeInteger(e.data.turn)&&e.data.turn>=0&&Number.isSafeInteger(e.data.step)&&e.data.step>=0&&
 ['bash','ops_bash','pwsh','shell','exec'].includes(e.data.name)
/** One bounded, non-persisted live view. An active poll may open a capture
 * window. The read endpoint cannot create or extend one. Nothing is hydrated
 * or fetched to recreate a command. No sessions or events are enumerated. */
export class CommandRead {
 readonly #env:Env;readonly #memory:CommandViewMemory;#held?:Held;#observing?:{event:object;root:object}
 constructor(env:Env){this.#env=env;this.#memory=new CommandViewMemory({now:env.now,isCurrent:g=>this.#valid(g),
  isOwnLive:(g,e)=>this.#observing?.event===e&&this.#observing?.root===g.root&&(g.root as any).isOwnSeq?.(e.seq)===true,
  ownsNow:(g,s,name,step)=>{const h=this.#held,v=h&&this.#env.eligible(g.sessionId,h.peer,g.ticket);return !!v&&commandStillOwned(v.j,s,name,step)}})}
 #valid(g:CommandViewGrant){const h=this.#held;if(!h||h.g!==g||g.peer.aborted||this.#env.now()>=g.expiresAt)return false
  const v=this.#env.eligible(g.sessionId,h.peer,g.ticket),t=v?.j.turns.at(-1)
  return !!v&&v.runtime===h.runtime&&v.root===g.root&&v.profile===g.profile&&v.epoch===g.epoch&&v.j.turnActive===true&&t?.turnId===g.turnId&&t.endedAt===undefined}
 clear(sid?:string,peer?:any){const h=this.#held;if(!h||sid!==undefined&&h.g.sessionId!==sid||peer&&h.g.peer!==peer.signal)return
  h.g.peer.removeEventListener('abort',h.onAbort);this.#memory.clear();this.#observing=undefined;this.#held=undefined}
 prune(){const h=this.#held;if(h&&!this.#valid(h.g))this.clear()}
 heartbeat(sid:string,peer:any,ticket:string){const v=this.#env.eligible(sid,peer,ticket),t=v?.j.turns.at(-1)
  this.prune();if(!v||!t||t.endedAt!==undefined||!v.j.turnActive)return
  const prior=this.#held
  if(!prior||prior.g.sessionId!==sid||prior.g.peer!==peer.signal||prior.g.ticket!==ticket||!this.#valid(prior.g)){
   this.clear();const g:CommandViewGrant={owner:true,profile:v.profile,root:v.root,peer:peer.signal,ticket,sessionId:sid,turnId:t.turnId,epoch:v.epoch,openedAfterSeq:v.j.latestSeq,expiresAt:this.#env.now()+COMMAND_VIEW_TTL_MS}
   const onAbort=()=>this.clear(sid,peer);this.#held={g,peer,runtime:v.runtime,generation:randomBytes(16).toString('hex'),onAbort};g.peer.addEventListener('abort',onAbort,{once:true})
   if(!this.#memory.open(g)){this.clear();return}
  }
  const h=this.#held!;return {v:1 as const,turnId:h.g.turnId,generation:h.generation,remainingMs:Math.floor(Math.max(0,h.g.expiresAt-this.#env.now()))}}
 observed(root:object,e:any){const h=this.#held;if(!h||root!==h.g.root||!publicEvent(e))return
  if(!this.#valid(h.g)){this.clear();return}
  const v=this.#env.eligible(h.g.sessionId,h.peer,h.g.ticket),t=v?.j.turns.at(-1)
  if(!v||!t||t.turnIndex!==e.data.turn||v.j.latestSeq!==e.seq||!Number.isSafeInteger(v.root.seq)||v.root.seq<=e.seq||v.root.isOwnSeq?.(e.seq)!==true)return
  const s=resolveObservedCommand(v.j,e),step='t'+e.data.turn+':s'+e.data.step
  if(!s||!commandStillOwned(v.j,s,e.data.name,step))return
  this.#observing={event:e,root};try{this.#memory.capture(h.g,'observed-complete-live',e,s,step)}finally{this.#observing=undefined}}
 withSubjects(j:SessionJourney,peer:any,generation:string):SessionJourney{
  const h=this.#held,t=j.turns.at(-1);if(!h||h.peer.signal!==peer.signal||generation!==h.generation||j.sessionId!==h.g.sessionId||t?.turnId!==h.g.turnId||!this.#valid(h.g))return j
  const rows=this.#memory.subjects(h.g);if(!rows.size||!t||t.units.length>2048)return j
  const count=new Map<string,number>(),seq=new Map<number,number>(),unit=new Map<string,number>()
  for(const u of t.units){unit.set(u.unitId,(unit.get(u.unitId)??0)+1);for(const o of u.tools??[]){count.set(o.toolCallId,(count.get(o.toolCallId)??0)+1);seq.set(o.seq,(seq.get(o.seq)??0)+1)}}
  let changed=false;const units=t.units.map(u=>{let replace=false
   if(!u.tools||u.sessionId!==j.sessionId||u.turnId!==t.turnId||unit.get(u.unitId)!==1)return u
   const tools=u.tools.map(o=>{const x=rows.get(o.toolCallId)
    if(!x||count.get(o.toolCallId)!==1||seq.get(o.seq)!==1||o.seq!==x.s.seq||o.stepId!==x.step||o.unitId!==x.s.unitId||u.unitId!==x.s.unitId||o.turnId!==x.s.turnId||o.sessionId!==x.s.sessionId||o.toolName!==x.name||!u.stepIds.includes(o.stepId)||u.toolCallIds.filter(id=>id===o.toolCallId).length!==1)return o
    changed=true;replace=true;return {...o,publicTestSubjects:x.targets}
   });return replace?{...u,tools}:u})
  return changed&&this.#valid(h.g)?{...j,turns:[...j.turns.slice(0,-1),{...t,units}]}:j
 }
 read(s:CommandScope,peer:any,ticket:unknown,generation:unknown){const h=this.#held
  if(!h||!peer||h.g.peer!==peer.signal||ticket!==h.g.ticket||generation!==h.generation||s.sessionId!==h.g.sessionId||s.turnId!==h.g.turnId)return stale()
  if(!this.#valid(h.g)){this.clear();return stale()}
  const d=this.#memory.read(h.g,s);return this.#valid(h.g)?{status:200,body:{command:d}}:stale()}
}
// Tool metadata is still parsed in the existing private reducer. Never ship that
// parser's raw argument brief or shell free-text description to a passive snapshot
// or the general evidence drawer. The command route alone returns checked text.
export function maskLegacyCommandField(this:Record<string,unknown>,key:string,value:unknown):unknown{
 if(key!=='argumentsBrief'&&key!=='targetSummary')return value
 const name=typeof this?.toolName==='string'?this.toolName.toLowerCase():''
 if(!/^(?:bash|ops_bash|pwsh|shell|exec|run_code|cua_run_code)$/u.test(name)&&!(name===''&&['test','build','command'].includes(String(this?.intentCategory))))return value
 return key==='targetSummary'&&typeof value==='string'&&['运行测试','构建项目','回退改动','运行命令'].includes(value)?value:undefined
}
export function parseCommandScope(q:URLSearchParams):CommandScope|undefined {
 const names=['sessionId','turnId','unitId','callId','seq'];if([...q.keys()].length!==5||names.some(n=>q.getAll(n).length!==1))return
 const s=Object.fromEntries(q);if(names.slice(0,4).some(k=>!s[k]||s[k].length>256||/[\p{Cc}\p{Cf}\p{Cs}]/u.test(s[k]))||!/^[1-9]\d{0,14}$/u.test(s.seq)||!Number.isSafeInteger(Number(s.seq)))return
 return {sessionId:s.sessionId,turnId:s.turnId,unitId:s.unitId,callId:s.callId,seq:Number(s.seq)}
}
