import * as React from 'react'

/** Provenance is supplied by a host-side, read-only per-view grant. No fallback
 * to evidence/argumentsBrief/logs/AI and no network calls in this component. */
export type CommandScope={sessionId:string;turnId:string;unitId:string;callId:string;seq:number}
export type CommandReveal={kind:'complete'|'excerpt';text:string;originalChars:number}|{kind:'unavailable'|'redacted';text?:never;originalChars?:never}
export type CommandGrant={leaseKey:string;current:(scope:Readonly<CommandScope>)=>boolean;read:(scope:Readonly<CommandScope>,signal:AbortSignal)=>Promise<CommandReveal>;subscribe:(onLoss:()=>void,scope?:Readonly<CommandScope>)=>()=>void}
type Props={scope?:CommandScope;grant?:CommandGrant;lang:'zh'|'en'}
const copy={zh:{show:'查看命令',hide:'收起命令',busy:'正在读取本步命令…',none:'命令原文不可用。',redacted:'命令含有受保护的内容，已隐藏。',complete:'完整命令',excerpt:'命令片段（已截断）'},en:{show:'View command',hide:'Hide command',busy:'Reading this command…',none:'No original command is available to verify safely.',redacted:'This command contains protected information and is hidden.',complete:'Complete command',excerpt:'Command excerpt (truncated)'}}
const valid=(s:CommandScope)=>Number.isSafeInteger(s.seq)&&s.seq>0&&[s.sessionId,s.turnId,s.unitId,s.callId].every(x=>typeof x==='string'&&x.length>0&&x.length<=256&&!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(x))
function guard(v:CommandReveal):CommandReveal{
 if(!v||typeof v!=='object')return {kind:'unavailable'}
 if(v.kind==='redacted'||v.kind==='unavailable')return {kind:v.kind}
 if((v.kind!=='complete'&&v.kind!=='excerpt')||typeof v.text!=='string'||!v.text.trim()||v.text.length>8192||![v.originalChars].every(n=>Number.isSafeInteger(n)&&n>0))return {kind:'unavailable'}
 const count=Array.from(v.text).length
 return (v.kind==='complete'?count===v.originalChars:count<v.originalChars)?v:{kind:'unavailable'}
}
export function CommandDisclosure(props:Props){
 if(!props.scope||!valid(props.scope)||!props.grant)return null
 const {scope:s,grant}=props
 return <OneCommand key={JSON.stringify([s.sessionId,s.turnId,s.unitId,s.callId,s.seq,grant?.leaseKey??null])} scope={s} lang={props.lang} grant={grant}/>
}
function OneCommand({lang,scope,grant}:Props&{scope:CommandScope}){
 const id=React.useId(),[state,set]=React.useState<'closed'|'loading'|CommandReveal>('closed'),controller=React.useRef<AbortController|null>(null),serial=React.useRef(0),owner=React.useRef<CommandGrant|undefined>(undefined),subscribed=React.useRef(false),c=copy[lang]
 const close=React.useCallback(()=>{++serial.current;controller.current?.abort();controller.current=null;owner.current=undefined;set('closed')},[])
 React.useLayoutEffect(()=>{
   let unsub:(()=>void)|undefined;close();subscribed.current=false
   if(grant){try{unsub=grant.subscribe(close,scope);subscribed.current=typeof unsub==='function'}catch{close()}}
   return ()=>{++serial.current;controller.current?.abort();controller.current=null;owner.current=undefined;subscribed.current=false;unsub?.()}
 },[grant,close])
 const current=()=>{try{return subscribed.current&&!!grant?.leaseKey&&typeof grant.subscribe==='function'&&grant.current(scope)===true}catch{return false}}
 async function toggle(){
   if(state!=='closed'){close();return}
   if(!grant||!current()){set({kind:'unavailable'});return}
   const token=++serial.current,ctl=new AbortController();controller.current=ctl;set('loading')
   try{const v=await grant.read({...scope},ctl.signal);if(!ctl.signal.aborted&&token===serial.current){owner.current=grant;set(current()?guard(v):{kind:'unavailable'})}}
   catch{if(!ctl.signal.aborted&&token===serial.current)set({kind:'unavailable'})}
   finally{if(controller.current===ctl)controller.current=null}
 }
 const hidden=typeof state==='object'&&state.kind==='redacted',open=state!=='closed',show=state!=='closed'&&state!=='loading'&&(state.kind==='complete'||state.kind==='excerpt')&&owner.current===grant&&current()?state:undefined
 if(!open&&(!grant||!grant.leaseKey))return null
 return <div className="dsv-command-disclosure"  data-command-disclosure="">
  <button type="button" className="dsv-task-inline-link" aria-expanded={open} aria-controls={open?id:undefined} onClick={toggle}>{open?c.hide:c.show}</button>
  {open?<div id={id} data-command-state={show?.kind??(state==='loading'?'loading':hidden?'redacted':'unavailable')} aria-live="polite">
    {show?<><small>{c[show.kind]}</small><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxWidth:'100%',margin:'3px 0'}}><code>{show.text}</code></pre></>:state==='loading'?c.busy:hidden?c.redacted:c.none}
  </div>:null}
 </div>
}