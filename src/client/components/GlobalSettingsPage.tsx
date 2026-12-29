import {displayLevel} from '../../core/displayLevels.ts'
import * as React from 'react'
import type {PluginPreferences} from '../../core/types.ts'
import {ApiError,getDefaultPreferences,patchDefaultPreferences,getPreferenceHostCapabilities,preparePreferenceConfirmation,type PreparedPreferenceConfirmation,type DefaultPreferenceExpected} from '../api.ts'
import {GLOBAL_ZH,GLOBAL_EN} from '../globalSettingsLocale.ts'
import {SettingsGroup,SettingsNavigator} from './SettingsGroup.tsx'
import {pushEscapeLayer} from '../escapeStack.ts'
import {SummarySettings} from './SummarySettings.tsx'
import {participationLabel,ConfirmationReceipt} from './ReadingAIPreferences.tsx'
import {settingsLang,settingsText} from './settingsStrings.ts'

type State='loading'|'ready'|'denied'|'error'
type PrefPatch=Partial<PluginPreferences>
const allowed=(['aiParticipation','summaryModel','summaryMode','generationLength','childSummaryMode','refreshIntervalSec','factsOnly','paused','liveSummaryLevel','fishboneSummaryLevel'] as const)
const eq=(a:unknown,b:unknown):boolean=>{
  if(Object.is(a,b))return true
  if(a===null||b===null||typeof a!=='object'||typeof b!=='object')return false
  const ak=Object.keys(a).filter(k=>(a as any)[k]!==undefined).sort(),bk=Object.keys(b).filter(k=>(b as any)[k]!==undefined).sort()
  return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&eq((a as any)[k],(b as any)[k]))
}
function delta(before:PluginPreferences,after:PluginPreferences):PrefPatch{
 const b=before as unknown as Record<string,unknown>,a=after as unknown as Record<string,unknown>
 return Object.fromEntries(allowed.filter(k=>!eq(b[k],a[k])).map(k=>[k,a[k]])) as PrefPatch
}
function hasConsent(b:unknown):b is {scope:'profile';preferences:PluginPreferences}{
 if(!b||typeof b!=='object'||(b as any).scope!=='profile')return false
 const p=(b as any).preferences
 return !!p&&typeof p==='object'&&['factsOnly','paused','firstRunNoticeAck'].every(k=>typeof p[k]==='boolean')
   &&['liveSummaryLevel','fishboneSummaryLevel'].every(k=>!!displayLevel(p[k]))&&[10,20,30,60].includes(p.refreshIntervalSec)
   &&['memory_only','follow_session','ttl_count'].includes(p.cacheRetention)
}
const style:React.CSSProperties={padding:'clamp(12px, 3vw, 24px)',maxWidth:800,width:'100%',height:'auto',minHeight:0,marginInline:'auto',display:'block',overflowWrap:'anywhere'}
const actions:React.CSSProperties={display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBlock:8}
const panel:React.CSSProperties={paddingBlock:13,borderTop:'1px solid var(--dsv-border)',minWidth:0}
const fieldStyle:React.CSSProperties={display:'grid',gap:4,marginBlock:8,minWidth:0}
/** settings.section owner receives close() only. The profile scope/principal is exclusively selected
 * by Host from the authenticated incoming request; never trust a DOM prop, sid, URL or browser storage. */
export function GlobalSettingsPage({close,t}:{close?:()=>void;t:(key:string)=>string}){
 const tr=(key:string)=>{if(key==='r4.confirmationStale')return settingsText('r4.confirmationStale');const val=t(key);return val&&val!==key?val:(settingsLang()==='en'?GLOBAL_EN:GLOBAL_ZH)[key]??key}
 const [state,setState]=React.useState<State>('loading'),[saved,setSaved]=React.useState<PluginPreferences|null>(null),[draft,setDraft]=React.useState<PluginPreferences|null>(null)
 const [busy,setBusy]=React.useState(false),[checked,setChecked]=React.useState(false),[notice,setNotice]=React.useState(''),[confirmed,setConfirmed]=React.useState(false)
 const [participationSupported,setParticipationSupported]=React.useState(false)
 const [confirmSave,setConfirmSave]=React.useState<PreparedPreferenceConfirmation|'legacy'|undefined>()
 const [reload,setReload]=React.useState(0),[readOnly,setReadOnly]=React.useState(false),[legacyPreserved,setLegacyPreserved]=React.useState(false)
 const [conflict,setConflict]=React.useState<{latest:PluginPreferences|null;patch:PrefPatch;keys:(keyof PluginPreferences)[];ack:boolean}|null>(null)
 const active=React.useRef<AbortController|null>(null),mounted=React.useRef(false)
 const valid=(c:AbortController)=>mounted.current&&active.current===c&&!c.signal.aborted
 const best=(b:unknown)=>{if(!hasConsent(b))throw Error('unverified-profile-preferences');return b.preferences}
 const accept=(p:PluginPreferences)=>{setSaved(p);setDraft(p);setState('ready');setConflict(null);setConfirmed(true);setChecked(false)}
 const fail=(e:unknown,key:string)=>{
  const status=e instanceof ApiError?e.status:undefined
  const denied=status===401||status===403, old=e instanceof ApiError&&e.code==='host-interface-unavailable'
  setSaved(null);setDraft(null);setConflict(null);setChecked(false);setConfirmed(false);setState(denied?'denied':'error')
  setNotice(denied?'global.denied':old?'settingsB.host':key)
 }
 React.useEffect(()=>{
  mounted.current=true;const c=new AbortController();active.current=c;setState('loading');setBusy(false);setNotice('');setConfirmed(false);setReadOnly(false)
  ;(async()=>{
    const view=await getDefaultPreferences(c.signal),p=best(view);if(!valid(c))return
    let why=''
    try{const cap=await getPreferenceHostCapabilities(c.signal);if(valid(c))setParticipationSupported(cap.aiParticipation===1&&['local-only','smart','full'].includes(p.aiParticipation??''))}catch{why='settingsB.host'}
    if(!valid(c))return
    if(!why&&view.readOnly)why='settingsB.writer'
    accept(p);setReadOnly(!!why);setLegacyPreserved(view.legacyCachePreserved===true);setNotice(why)
  })().catch(e=>{if(valid(c))fail(e,'global.unavailable')}).finally(()=>{if(active.current===c)active.current=null})
  return()=>{mounted.current=false;active.current?.abort();active.current=null}
 },[reload])
 const changes=saved&&draft?delta(saved,draft):{},dirty=Object.keys(changes).length>0
 const locked=busy||readOnly||!!conflict
 const costConfirm=changes.aiParticipation==='full'||Object.hasOwn(changes,'summaryModel')
 const applyButton=React.useRef<HTMLButtonElement>(null),cancelCostButton=React.useRef<HTMLButtonElement>(null)
 const dismissCost=React.useCallback(()=>{setConfirmSave(undefined);applyButton.current?.focus({preventScroll:true})},[])
 // Never leave an expired charged action on screen; cancelling returns to Apply, not to the host, and keeps the draft.
 React.useLayoutEffect(()=>{
  if(!confirmSave||!costConfirm||!dirty||locked)return
  cancelCostButton.current?.focus({preventScroll:true})
  const pop=pushEscapeLayer(dismissCost,'profile-preference-confirmation')
  const timer=confirmSave==='legacy'?undefined:setTimeout(()=>{setNotice('r4.confirmationStale');dismissCost()},Math.max(0,confirmSave.expiresAt-Date.now()))
  return ()=>{pop();if(timer!==undefined)clearTimeout(timer)}
 },[confirmSave,costConfirm,dirty,locked,dismissCost])
function setFields(p:PrefPatch){
  if(state!=='ready'||locked||active.current||!draft)return
  const rec=p as unknown as Record<string,unknown>
  const clean=Object.fromEntries(allowed.filter(k=>Object.hasOwn(rec,k)).map(k=>[k,rec[k]])) as PrefPatch
  if(!Object.keys(clean).length)return
  setDraft(current=>current?{...current,...clean}:current);setNotice('');setConfirmed(false);setConfirmSave(undefined)
 }
 const conflictSummary=(k:keyof PluginPreferences,v:unknown):string=>{
   if(k==='aiParticipation')return participationLabel(v,settingsLang())
   if(k==='summaryModel'){
     const model=v as PluginPreferences['summaryModel']
     if(!model||model.mode==='follow')return tr('settingsB.follow')
     const safe=(x:unknown)=>typeof x==='string'&&x.length<=96&&!/(?:https?:|(?:sk|pk)-[A-Za-z0-9]{8}|bearer|auth[_-]?token|api[_-]?key|[\\@?#])/i.test(x)?x:'…'
     return model.mode==='configured'?safe(model.provider)+' / '+safe(model.model):safe(model.protocol)+' / '+safe(model.model)
   }
   if(typeof v==='boolean')return tr(v?'settingsB.on':'settingsB.off')
   if(typeof v==='number'&&Number.isFinite(v))return String(v)
    if(typeof v==='string'&&['concise','balanced','detailed','auto','full','light','on-open','extreme','high','medium','low'].includes(v))return tr('settingsB.value.'+v)
   return tr('settingsB.default')
 }
 async function persist(kind:'defaults'|'ack',prepared?:PreparedPreferenceConfirmation|'legacy'){
  const costConfirmed=!!prepared
  if(!saved||!draft||state!=='ready'||active.current||locked)return
  const ack=kind==='ack',body:PrefPatch=ack?{firstRunNoticeAck:true}:changes
  if(ack&&(!checked||saved.firstRunNoticeAck||dirty)||!Object.keys(body).length||!ack&&costConfirm&&!costConfirmed)return
  const changed=Object.keys(body) as (keyof PluginPreferences)[]
  // An expectation belongs to the displayed snapshot, not a fresh preflight
  // that might silently authorize replacing somebody else's newer edit.
  const expected=prepared&&prepared!=='legacy'?prepared.expected as DefaultPreferenceExpected:Object.fromEntries(changed.map(k=>[k,saved[k]??null]))
  if(prepared&&prepared!=='legacy'&&(prepared.expiresAt<=Date.now()||!eq(prepared.patch,body))){setConfirmSave(undefined);setNotice('r4.confirmationStale');return}
  const c=new AbortController();active.current=c;setBusy(true);setNotice('');setConfirmed(false)
  let posted=false
  try{
   posted=true;const written=await patchDefaultPreferences(body,expected,c.signal,costConfirmed,prepared&&prepared!=='legacy'?prepared.confirmationScope:undefined);if(!valid(c))return
   best(written)
   const readBack=best(await getDefaultPreferences(c.signal));if(!valid(c))return
   if(changed.some(k=>!eq(readBack[k],body[k]))){setConflict({latest:readBack,patch:body,keys:changed,ack});setNotice('global.unknown');return}
   accept(readBack);setNotice(ack?'global.ackSaved':'global.saved')
  }catch(error){
    if(!valid(c))return
    const code=error instanceof ApiError?error.code:undefined,status=error instanceof ApiError?error.status:undefined
    if(status===401||status===403){fail(error,'global.denied');return}
    if(code==='host-interface-unavailable'||code==='profile-writer-busy'){setReadOnly(true);setNotice(code==='host-interface-unavailable'?'settingsB.host':'settingsB.writer');return}
    let latest:PluginPreferences|null=null
    try{const view=await getDefaultPreferences(c.signal);if(!valid(c))return;latest=best(view);if(view.readOnly)setReadOnly(true)}catch{/* Never replace the draft with guessed values. */}
    if(!valid(c))return
    const conflicted=latest?changed.filter(k=>!eq(latest![k],saved[k])):changed
    setConflict({latest,patch:body,keys:conflicted.length?conflicted:changed,ack})
    setNotice(code==='participation-confirmation-stale'?'r4.confirmationStale':code==='preferences-conflict'||code==='preferences-read-required'?'global.conflict':posted?'global.unknown':'global.saveFail')
  }finally{if(valid(c)){active.current=null;setBusy(false)}}
 }
 async function prepareCost(){
  if(!saved||!draft||!dirty||locked||active.current)return
  if(!participationSupported){if(changes.aiParticipation==='full'){setNotice('r4.confirmationStale');return};setConfirmSave('legacy');return}
  const c=new AbortController();active.current=c;setBusy(true);setNotice('')
  try{const expected=Object.fromEntries(Object.keys(changes).map(k=>[k,saved[k as keyof PluginPreferences]??null]));const v=await preparePreferenceConfirmation({scope:'profile',patch:changes,expected},c.signal);if(valid(c)){if(changes.aiParticipation==='full'&&v.participation!=='full'){setConfirmSave(undefined);setNotice('r4.confirmationStale');return};setConfirmSave(v)}}catch(error){if(!valid(c))return;let latest:PluginPreferences|null=null;try{latest=best(await getDefaultPreferences(c.signal))}catch{}if(valid(c)){setConflict({latest,patch:changes,keys:Object.keys(changes) as (keyof PluginPreferences)[],ack:false});setNotice(error instanceof ApiError&&error.code==='participation-confirmation-stale'?'r4.confirmationStale':'global.conflict')}}finally{if(valid(c)){active.current=null;setBusy(false)}}
 }
 function resolveConflict(keep:boolean){
   if(!conflict?.latest||active.current||busy)return
   const {latest,patch,ack}=conflict
   // Rebase ONLY the dirty keys. All disjoint changes from the other editor
   // survive. Retrying a write still needs a separate, explicit Save/consent.
   setSaved(latest);setDraft(keep&&!ack?{...latest,...patch}:latest)
   setConflict(null);setChecked(false);setConfirmSave(undefined);setNotice(keep?'settingsB.review':'global.readback');setConfirmed(!keep)
 }
 async function rereadConflict(){
   if(!conflict||busy||active.current)return
   const c=new AbortController();active.current=c;setBusy(true)
   try{const view=await getDefaultPreferences(c.signal);if(valid(c)){const p=best(view);setConflict(cl=>cl?{...cl,latest:p}:cl);if(view.readOnly)setReadOnly(true)}}
   catch(error){if(valid(c)&&error instanceof ApiError&&(error.status===401||error.status===403))fail(error,'global.denied')}
   finally{if(valid(c)){active.current=null;setBusy(false)}}
 }
 const recover=()=>{if(!active.current&&!busy)setReload(n=>n+1)}
 return <section className="dsv-scope dsv-settings-global" data-dsv-global-defaults="" data-state={state} aria-labelledby="dsv-global-heading" style={style}>
  <header className="dsv-profile-header"><div style={{...actions,justifyContent:'space-between'}}><h2 id="dsv-global-heading" style={{display:'flex',alignItems:'center',gap:10,margin:0,fontSize:'1.35em'}}><svg aria-hidden="true" style={{flexShrink:0}} width="36" height="36" viewBox="0 0 36 36">
  <path d="M6 26h10a4 4 0 0 0 0-8h-5a4 4 0 0 1 0-8h9" fill="none" stroke="#4185ff" strokeWidth="3.6" strokeLinecap="round"/>
  <circle cx="6" cy="26" r="4.4" fill="#11b7a3"/>
  <circle cx="6" cy="26" r="1.6" fill="#fff"/>
  <path d="M15.5 9.3 32 3.7a1 1 0 0 1 1.27 1.27L27.7 21.5c-.32.95-1.64.98-2 .05L22.6 14.4 15.45 11.3a1.07 1.07 0 0 1 .05-2Z" fill="#2864ed"/>
  <path d="m22.6 14.4 9.9-9.9-5.1 16.9c-.3.8-1.38.75-1.7.15Z" fill="#1646b8"/>
  <path d="m22.6 14.4 6.6-6.6" stroke="white" strokeWidth="1.8" strokeLinecap="round"/>
</svg><span>{tr('global.title')}</span></h2>
   {typeof close==='function'?<button className="dsv-btn" type="button" onClick={close}>{tr('global.close')}</button>:null}</div><p>{settingsText('r121.scopeLead')}</p></header>
  <details className="dsv-inline-details dsv-profile-boundary"><summary>{settingsText('r121.scopeDetail')}</summary><p>{tr('global.subtitle')}</p><p>{tr('global.readOnly')}</p></details>
  {state==='loading'?<p role="status">{tr('global.loading')}</p>:null}
  {state==='denied'||state==='error'?<div role="alert" data-dsv-global-error=""><p>{tr(notice||'global.unavailable')}</p><button type="button" className="dsv-btn" onClick={recover}>{tr('global.retry')}</button></div>:null}
  {state==='ready'&&saved&&draft?<>
   {readOnly?<div role="status" className="dsv-settings-alert" data-dsv-global-readonly="">{tr(notice||'settingsB.writer')}</div>:null}
   <SettingsNavigator scope="profile"><SummarySettings scope="profile" sessionId="" profilePersisted={saved} participationSupported={participationSupported} snapshot={{preferences:draft}} busy={locked} patch={async p=>setFields(p)} refresh={()=>{}} t={t}/>
    <SettingsGroup name="storage" title={settingsText('r121.storage')}>
      <p>{tr('global.cache')}{settingsText('punct.colon')}<strong>{tr('global.cache.'+saved.cacheRetention)}</strong></p><small>{tr('global.cacheNote')}</small>{legacyPreserved?<p className="dsv-settings-note" data-dsv-legacy-cache-preserved="">{tr('settingsB.legacyPreserved')}</p>:null}
    </SettingsGroup>
   </SettingsNavigator>
   <section className="dsv-profile-safety" aria-labelledby="dsv-global-authority" style={panel}><h3 id="dsv-global-authority" style={{margin:0}}>{tr('global.safety')}</h3>
    {!saved.firstRunNoticeAck?<div data-dsv-global-consent=""><h4>{tr('global.noticeTitle')}</h4><p>{tr('global.notice')}</p>
     <label style={{display:'block'}}><input type="checkbox" disabled={locked||dirty} checked={checked} onChange={e=>setChecked(e.target.checked)}/>{' '}{tr('global.ackLabel')}</label>
     <button type="button" className="dsv-btn" data-dsv-global-ack="" disabled={locked||dirty||!checked} onClick={()=>void persist('ack')}>{tr('global.ack')}</button></div>
     :<p>{tr('global.ackDone')}</p>}
    <fieldset style={{...fieldStyle,border:'none',padding:0}} disabled={locked}><legend>{tr('global.mode')}</legend>
     <label><input type="checkbox" checked={draft.factsOnly} onChange={e=>setFields({factsOnly:e.target.checked})}/>{' '}{tr('global.facts')}</label>
     <label><input type="checkbox" checked={draft.paused} onChange={e=>setFields({paused:e.target.checked})}/>{' '}{tr('global.paused')}</label></fieldset>
    <small>{tr('global.guard')}</small></section>
   <footer style={panel}><div data-dsv-global-readback="" role="status" aria-live="polite">{tr(busy?'global.busy':notice|| (dirty?'global.localChanges':confirmed?'global.readback':'global.notWrite'))}</div>
    {conflict?<div className="dsv-settings-alert" role="alert" data-dsv-global-conflict=""><strong>{tr(notice||'global.conflict')}</strong>
     {conflict.latest?<>{conflict.keys.map(k=><div key={k} data-dsv-global-conflict-field={k}>{tr('settingsB.field.'+k)} · {tr('settingsB.stored')}{settingsText('punct.colon')}{conflictSummary(k,conflict.latest![k])}{settingsText('punct.semicolon')}{tr('settingsB.mine')}{settingsText('punct.colon')}{conflictSummary(k,conflict.patch[k])}</div>)}
      <div style={actions}><button type="button" className="dsv-btn" disabled={busy} data-dsv-global-conflict-keep="" onClick={()=>resolveConflict(true)}>{tr('settingsB.keep')}</button>
      <button type="button" className="dsv-btn" disabled={busy} data-dsv-global-conflict-use="" onClick={()=>resolveConflict(false)}>{tr('settingsB.use')}</button></div></>:<button type="button" className="dsv-btn" disabled={busy} onClick={()=>void rereadConflict()}>{tr('global.retry')}</button>}</div>:null}
    <div style={actions}><button type="button" className="dsv-btn is-on" data-dsv-global-save="" ref={applyButton} disabled={locked||!dirty} onClick={()=>{if(costConfirm)void prepareCost();else void persist('defaults')}}>{tr('global.apply')}</button>
     {confirmSave&&costConfirm&&dirty?<div className="dsv-settings-confirm" role="status"><p>{settingsText('r4.globalCost')}</p>{confirmSave!=='legacy'?<ConfirmationReceipt prepared={confirmSave} lang={settingsLang()}/>:null}<button type="button" className="dsv-btn" disabled={locked} data-r4-confirm-profile-save="" onClick={()=>{const prepared=confirmSave;setConfirmSave(undefined);void persist('defaults',prepared)}}>{settingsText('r4.confirmSave')}</button><button type="button" className="dsv-btn" ref={cancelCostButton} onClick={dismissCost}>{settingsText('r4.cancel')}</button></div>:null}
     {dirty?<button type="button" className="dsv-btn" disabled={locked} onClick={()=>{setDraft(saved);setChecked(false);setNotice('');setConfirmSave(undefined)}}>{tr('global.undo')}</button>:null}</div>
   </footer>
  </>:null}
 </section>
}
