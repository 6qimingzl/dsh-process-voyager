import * as React from 'react'
import type {SessionJourney} from '../core/types.ts'
import {semanticProjectionDeadline,semanticProjectionIsCurrent,subscribeSemanticProjection} from '../core/summarizer/semanticRequest.ts'

type Commit=(apply:()=>void)=>void
const readCommit=(renderer:unknown):Commit|undefined=>{
 if(!renderer||typeof renderer!=='object')return
 const fn=Reflect.get(renderer,'flushSync')
 return typeof fn==='function'?fn as Commit:undefined
}
let hostCommit:Commit|undefined,rendererBound=false
/** Without a synchronous host renderer, mount facts and independent quotes
 * only. Never keep a protected model line visible until another render. */
export function bindLiveReadingRenderer(renderer:unknown):void{rendererBound=true;hostCommit=readCommit(renderer)}
export function currentReadingCommit():Commit|undefined{return rendererBound?hostCommit:readCommit((globalThis as typeof globalThis & {ReactDOM?:unknown}).ReactDOM)}
/** Only an explicit official renderer binding may disable the active read.
 * Browserless historical harnesses never imply a renderer capability. */
export function readingRendererLimited():boolean{return rendererBound&&!hostCommit}

type Proof=NonNullable<SessionJourney['semanticNarrative']>
const lost=new WeakSet<Proof>()
const readers=new WeakMap<Proof,Set<()=>void>>()
/** Same issued object (not a matching string or a JSON copy) means the same
 * model read. Expiration/revocation must take its compact and panorama mounts
 * away in one commit. Public quotations and other issued reads are unrelated. */
function denyEveryView(proof:Proof,commit?:Commit){
 if(lost.has(proof))return
 lost.add(proof)
 const group=readers.get(proof);readers.delete(proof)
 if(!group?.size)return
 const callbacks=Array.from(group)
 const notify=()=>{for(const invalidate of callbacks)invalidate()}
 if(commit)commit(notify);else notify() // layout-effect state settles before paint
}
export function useLiveReadingGrant(j:SessionJourney):boolean{
 const [,setVersion]=React.useState(0)
 const commit=currentReadingCommit(),proof=j.semanticNarrative
 const renderDeadline=proof?semanticProjectionDeadline(j):undefined
 const current=!!commit&&!!proof&&renderDeadline!==undefined&&Number.isFinite(renderDeadline)&&performance.now()<renderDeadline&&!lost.has(proof)&&(typeof document==='undefined'||document.visibilityState!=='hidden')&&semanticProjectionIsCurrent(j,proof)
 React.useLayoutEffect(()=>{
  if(!proof||!commit||typeof document==='undefined')return
  const until=semanticProjectionDeadline(j)
  if(!current){
   // A different render can reach the exact shared deadline just before its
   // timer. Do not revoke other views for a mismatched journey alone.
   if(readers.has(proof)&&(document.visibilityState==='hidden'||(until!==undefined&&performance.now()>=until)))denyEveryView(proof)
   return
  }
  let live=true,subscribing=true,handle:ReturnType<typeof setTimeout>|undefined
  const invalidate=()=>{if(!live)return;live=false;if(handle!==undefined)clearTimeout(handle);setVersion(n=>n+1)}
  let group=readers.get(proof);if(!group){group=new Set();readers.set(proof,group)}group.add(invalidate)
  const deny=()=>{if(live)denyEveryView(proof,subscribing?undefined:commit)}
  const atDeadline=()=>{if(!live||until===undefined)return;const left=until-performance.now();if(left<=0)deny();else handle=setTimeout(atDeadline,Math.ceil(left))}
  const visibility=()=>{if(document.visibilityState==='hidden')deny()}
  const stop=subscribeSemanticProjection(j,deny)
  document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',deny)
  atDeadline();subscribing=false
  return ()=>{live=false;group.delete(invalidate);if(!group.size&&readers.get(proof)===group)readers.delete(proof);stop();if(handle!==undefined)clearTimeout(handle);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',deny)}
 },[j,proof,current,commit])
 return current
}
