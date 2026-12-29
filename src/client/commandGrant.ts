import * as React from 'react'
import type {SnapshotResponse} from '../core/types.ts'
import type {CommandGrant,CommandReveal,CommandScope} from './components/CommandDisclosure.tsx'
import {scopedCommandRef} from './commandScope.ts'
import {commandClock,commandReceipt} from './commandReceipt.ts'
const nothing=():CommandReveal=>({kind:'unavailable'})
type R=NonNullable<ReturnType<typeof commandReceipt>>
function same(a:CommandScope,b:CommandScope){return a.seq===b.seq&&a.callId===b.callId&&a.unitId===b.unitId&&a.turnId===b.turnId&&a.sessionId===b.sessionId}
function validResult(raw:unknown):CommandReveal{
 if(!raw||typeof raw!=='object'||Object.keys(raw).length!==1||!Object.hasOwn(raw,'command'))return nothing()
 const d=(raw as {command:CommandReveal}).command
 if(!d||typeof d!=='object')return nothing()
 if((d.kind==='redacted'||d.kind==='unavailable')&&Object.keys(d).length===1)return {kind:d.kind}
 if((d.kind!=='complete'&&d.kind!=='excerpt')||Object.keys(d).length!==3||typeof d.text!=='string'||!d.text||d.text.length>2048||!Number.isSafeInteger(d.originalChars)||d.originalChars<1||d.originalChars>8192)return nothing()
 const n=Array.from(d.text).length
 if(d.kind==='complete'?n!==d.originalChars||n>1024:n>=d.originalChars||n>160)return nothing()
 return {kind:d.kind,text:d.text,originalChars:d.originalChars}
}
async function smallBody(r:Response):Promise<unknown>{
 if(Number(r.headers.get('content-length')??0)>8192||!r.body||!r.headers.get('content-type')?.startsWith('application/json')){await r.body?.cancel();return}
 const rd=r.body.getReader(),dec=new TextDecoder();let n=0,s=''
 try{for(;;){const part=await rd.read();if(part.done)break;n+=part.value.byteLength;if(n>8192){await rd.cancel();return}s+=dec.decode(part.value,{stream:true})}return JSON.parse(s+dec.decode())}finally{rd.releaseLock()}
}
/** Per physical foreground presentation. A change of tab/surface cannot carry
 * an old grant: wait for a new successful, exact-build owner poll begun after
 * this presentation was mounted. No extra model request or heartbeat. */
export function makeCommandGrant(sid:string):CommandGrant&{update:(s?:SnapshotResponse|null)=>void;clear:()=>void}{
 const since=commandClock(),listeners=new Map<()=>void,{scope?:Readonly<CommandScope>;binding?:string}>()
 let view:SnapshotResponse|undefined,r:R|undefined,timer:ReturnType<typeof setTimeout>|undefined
 const clear=()=>{if(timer)clearTimeout(timer);timer=undefined;view=undefined;r=undefined;for(const [fn,watch] of listeners){watch.binding=undefined;fn()}}
 const bind=(s:Readonly<CommandScope>):string|undefined=>{
  if(!r||!view||s.sessionId!==sid||s.turnId!==r.turn||commandClock()<r.start||commandClock()>=r.deadline||document.visibilityState==='hidden')return
  const match=scopedCommandRef(view.journey,s.turnId,s.unitId,s.callId);if(!match||!same(match,s))return
  const t=view.journey.turns.at(-1)!,u=t.units.find(x=>x.unitId===s.unitId),tool=u?.tools?.find(x=>x.toolCallId===s.callId)
  if(!tool||!u||!u.stepIds.includes(tool.stepId)||tool.seq!==s.seq)return
  return r.key+'/'+tool.stepId
 }
 const update=(s?:SnapshotResponse|null)=>{const next=commandReceipt(s);if(timer)clearTimeout(timer);timer=undefined
  if(!s||!next||s.journey.sessionId!==sid||next.start<since||commandClock()>=next.deadline||document.visibilityState==='hidden'){if(r)clear();return}
  if(r&&r.key!==next.key)clear()
  view=s;r=next
  for(const [fn,watch] of listeners){const b=watch.scope?bind(watch.scope):undefined;if(watch.binding&&watch.binding!==b)fn();watch.binding=b}
  timer=setTimeout(clear,Math.max(0,next.deadline-commandClock()))
 }
 return {leaseKey:sid+'/'+String(since),current:s=>!!bind(s),subscribe(fn,scope){listeners.set(fn,{scope,binding:scope?bind(scope):undefined});return ()=>{listeners.delete(fn)}},clear,update,
  async read(s,signal){
   const before=bind(s),v=r;if(!before||signal.aborted||!v)return nothing()
   const q=new URLSearchParams({sessionId:s.sessionId,turnId:s.turnId,unitId:s.unitId,callId:s.callId,seq:String(s.seq)}),url=new URL('/dsh-process-voyager/api/command-evidence?'+q,location.origin)
   if(url.origin!==location.origin)return nothing()
   try{const res=await fetch(url,{method:'GET',redirect:'error',mode:'same-origin',cache:'no-store',credentials:'same-origin',referrerPolicy:'no-referrer',signal,headers:{'x-dsv-lane-view':v.ticket,'x-dsv-command-grant':v.generation}})
    if(!res.ok||res.redirected||res.url!==url.href||!/^no-store$/i.test(res.headers.get('cache-control')??'')||signal.aborted||bind(s)!==before){await res.body?.cancel();if((res.status===403||res.status===409)&&r?.key===v.key)clear();return nothing()}
    const raw=await smallBody(res);return !signal.aborted&&bind(s)===before?validResult(raw):nothing()
   }catch{return nothing()}
  }}
}
export function useCommandGrant(sid:string,surface:string,s:SnapshotResponse|null,enabled:boolean):CommandGrant|undefined{
 const grant=React.useMemo(()=>enabled?makeCommandGrant(sid):undefined,[sid,surface,enabled])
 React.useLayoutEffect(()=>{if(!grant)return;grant.update(s)},[grant,s])
 React.useLayoutEffect(()=>{if(!grant)return;const onVis=()=>{if(document.visibilityState==='hidden')grant.clear()};document.addEventListener('visibilitychange',onVis);return ()=>{document.removeEventListener('visibilitychange',onVis);grant.clear()}},[grant])
 return grant
}
