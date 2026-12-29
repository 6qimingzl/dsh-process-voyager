import * as React from 'react'
import {validLanes,type LanesView,type LaneState} from '../../core/collaborationLanes.ts'
import type {T} from './parts.tsx'
import {importantLaneMembers} from '../lanePriority.ts'
const url='/dsh-process-voyager/api/collaboration/lanes'
export default function CollaborationLanes({sessionId,ticket,active,t}:{sessionId:string;ticket?:string;active:boolean;t:T}){
 const [nonce,bump]=React.useReducer((n:number)=>n+1,0)
 const [read,setRead]=React.useState<{sid:string;key:string;nonce:number;view?:LanesView;error?:string}|null>(null)
 React.useEffect(()=>{
  if(!active||!ticket||!sessionId){setRead(null);return}
  const ctl=new AbortController();let current=true
  const fail=(key:string)=>{if(current&&!ctl.signal.aborted)setRead({sid:sessionId,key:ticket,nonce,error:key})}
  void (async()=>{try{
   const r=await fetch(url+'?sessionId='+encodeURIComponent(sessionId),{method:'GET',credentials:'same-origin',cache:'no-store',headers:{'X-DSV-Lane-View':ticket},signal:ctl.signal})
   if(!r.ok){fail(r.status===401||r.status===403?'lanes.denied':r.status===409?'lanes.noneScope':r.status===404||r.status===405||r.status===503?'lanes.unavailable':'lanes.failed');return}
   const v=await r.json();if(!validLanes(v)){fail('lanes.unavailable');return}
   if(current&&!ctl.signal.aborted)setRead({sid:sessionId,key:ticket,nonce,view:v})
  }catch{fail('lanes.failed')} })()
  return()=>{current=false;ctl.abort()}
 },[sessionId,ticket,active,nonce])
 const current=active&&ticket&&read?.sid===sessionId&&read.key===ticket&&read.nonce===nonce?read:undefined
 const v=current?.view
 const msg=(key:string,n:number)=>t('lanes.'+key).replace('{n}',String(n))
 const status=(s:LaneState)=>t('lanes.'+(s==='failed'?'failedState':s))
 const evidence=(at:number,end?:number)=><span>{msg('event',at)}{end!==undefined?' · '+msg('event',end):''}</span>
 return <section className="dsv-lanes" data-dsv-lanes="" role="tabpanel" id="dsv-tabpanel-lanes" aria-labelledby="dsv-tab-lanes" tabIndex={0}>
   <header><h2>{t('lanes.title')}</h2><p>{t('lanes.intro')}</p></header>
   <div className="dsv-lane-bar"><button type="button" className="dsv-btn" data-lanes-refresh="" disabled={!ticket||!active} onClick={bump}>{t('lanes.refresh')}</button><span>{v?t('lanes.readAt').replace('{t}',new Date(v.readAt).toLocaleTimeString()):t('lanes.onDemand')}</span></div>
   {!v?<p role="status" data-lanes-read-state={!ticket?'unverified':current?.error?'unavailable':'loading'}>{t(!ticket?'lanes.noneScope':current?.error??'lanes.loading')}</p>:<>
   <div className="dsv-lane-root" data-lanes-root=""><strong>{t('lanes.root')}</strong><span>{msg('window',v.range[1]-v.range[0])}</span></div>
   {v.truncated?<p role="note" className="dsv-lane-note">{msg('limit',v.range[1]-v.range[0])}</p>:null}
   {v.partial?<p role="note" className="dsv-lane-note">{t('lanes.partial')}</p>:null}
   <h3>{t('lanes.children')} <span>{v.children.length}</span></h3>
   {v.children.length===0?<p>{t('lanes.empty')}</p>:v.children.map((c,i)=><details key={c.key} data-lane-child={c.key}><summary><b>{msg('child',i+1)}</b><span>{status(c.state)}</span></summary><p>{t('lanes.'+c.mode)} · {evidence(c.at)}</p></details>)}
   <h3>{t('lanes.workflows')} <span>{v.workflows.length}</span></h3>
   {v.workflows.length===0?<p>{t('lanes.noWorkflow')}</p>:v.workflows.map((r,i)=><details key={r.key} data-lane-run={r.key}><summary><b>{msg('workflow',i+1)}</b><span>{r.state==='started'&&r.members.some(m=>m.end!==undefined)?t('lanes.wholePending'):status(r.state)}</span>{r.members.length>0?<small data-p027-lane-contributions="">{importantLaneMembers(r.members).map(m=>msg('member',m.n)+t('lanes.separator')+status(m.state)).join(' / ')}{r.members.length>2?' · '+msg('moreMembers',r.members.length-2):''}</small>:null}</summary><div className="dsv-lane-detail"><small>{t('lanes.evidence')} · {evidence(r.at,r.end)}</small>
    {!r.members.length?<p>{t('lanes.noMembers')}</p>:<ol>{r.members.map(m=><li key={m.n} data-lane-member={m.n}><b>{msg('member',m.n)}</b> · {status(m.state)}<small>{evidence(m.at,m.end)} · {t('lanes.noJoin')}</small></li>)}</ol>}</div></details>)}
   </>}
 </section>
}
