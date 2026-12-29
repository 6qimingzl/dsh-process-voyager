import * as React from 'react'
import {readingDisclosureKey} from './readingDisclosureScope.ts'
import type {SnapshotResponse,SessionJourney} from '../core/types.ts'
import type {SemanticReadingLine} from '../core/summarizer/semanticTypes.ts'
import {semanticProjectionDeadline,semanticProjectionIsCurrent} from '../core/summarizer/semanticRequest.ts'

/** Preserve only a user's disclosure preference across a normal read refresh.
 * This is not authority: there is no saved quote, interpretation, text, or
 * capability to display past material. The view still requires a fresh issued
 * reading from the existing authenticated reader on every render. */
type Available={scope:string;key:string;until:number;journey:SessionJourney}
type Intent={scope:string;key:string;until:number;journey:WeakRef<SessionJourney>}
/** Actual authorization/projection must be supplied by the already-validated
 * caller; scope metadata alone cannot issue a read or revive a delivery. */
export function useReadingDisclosure(snapshot:SnapshotResponse,scope:string|undefined,line:SemanticReadingLine|undefined){
 const [intent,setIntent]=React.useState<Intent|null>(null)
 const j=snapshot.journey
 const start=typeof performance==='undefined'?Infinity:performance.now()
 const until=semanticProjectionDeadline(j)
 // A partial/non-browser host (including lifecycle-free renderers) cannot
 // safely maintain a disclosure intent. Keep it closed rather than adding
 // global listeners that are not supported; no issued reading is revived.
 const doc=typeof document==='undefined'?undefined:document
 const win=typeof window==='undefined'?undefined:window
 const lifecycle=!!doc&&!!win&&typeof doc.addEventListener==='function'&&typeof doc.removeEventListener==='function'&&typeof win.addEventListener==='function'&&typeof win.removeEventListener==='function'
 const visible=lifecycle&&doc?.visibilityState!=='hidden'
 const current:Available|undefined=scope&&line&&visible&&until!==undefined&&Number.isFinite(until)&&start<until&&j.semanticNarrative&&semanticProjectionIsCurrent(j,j.semanticNarrative)?
    {scope,key:readingDisclosureKey(scope,line),until,journey:j}:undefined
 const permitted=!!scope&&visible&&intent!==null&&start<intent.until
 const open=!!current&&permitted&&intent?.key===current.key
 // Do not keep a pending intent after a new snapshot fails to provide the
 // matching read, or after an admission gate/owner/scope changes.
 React.useLayoutEffect(()=>{
   if(!intent)return
   if(!permitted||scope!==intent.scope){setIntent(null);return}
   if(current){
     if(intent.key!==current.key){setIntent(null);return}
     if(intent.journey.deref()!==current.journey||intent.until!==current.until)setIntent({scope:current.scope,key:current.key,until:current.until,journey:new WeakRef(current.journey)})
   }else if(intent.journey.deref()!==j)setIntent(null)
 })
 React.useEffect(()=>{
   if(!intent)return
   const id=setTimeout(()=>setIntent(v=>v===intent?null:v),Math.max(0,Math.ceil(intent.until-performance.now())))
   return ()=>clearTimeout(id)
 },[intent])
 React.useLayoutEffect(()=>{
   if(!lifecycle||!doc||!win)return
   const hide=()=>{if(doc.visibilityState==='hidden')setIntent(null)}
   const leave=()=>setIntent(null)
   doc.addEventListener('visibilitychange',hide);win.addEventListener('pagehide',leave)
   return ()=>{doc.removeEventListener('visibilitychange',hide);win.removeEventListener('pagehide',leave)}
 },[doc,win,lifecycle])
 const change=(next:boolean)=>{
   if(next&&current&&typeof WeakRef!=='undefined')setIntent({scope:current.scope,key:current.key,until:current.until,journey:new WeakRef(j)})
   else setIntent(null)
 }
 return {open,change}
}
