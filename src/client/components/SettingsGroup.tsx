import * as React from 'react'
import {createPortal} from 'react-dom'
import {settingsText} from './settingsStrings.ts'

type PageChoice={id:string;label:string}
type Navigation={active:string|null; outlet:HTMLDivElement|null; banner:HTMLDivElement|null; open:(id:string,trigger?:HTMLElement)=>void; back:()=>void}
const Nav=React.createContext<Navigation|null>(null)
export const useSettingsNavigation=()=>React.useContext(Nav)

/** The index never changes height or scroll position when a group opens. A single
 * sibling page, not a DOM subtree of the inert index, hosts the selected controls.
 * Switching never leaves focus on an invisible control and never remounts the
 * model/draft owner (SummarySettings). No snapshots, polls or writes on navigation. */
export function SettingsNotice({children}:{children:React.ReactNode}){
 const nav=useSettingsNavigation()
 return nav?.active&&nav.banner?createPortal(children,nav.banner):<>{children}</>
}
export function SettingsSafetyLink({text}:{text:string}){
 const nav=useSettingsNavigation()
 return nav?.active&&nav.banner?createPortal(<div role="status" className="dsv-brief-warning">{text} <button type="button" className="dsv-source-action" onClick={nav.back}>{settingsText('nav.review')}</button></div>,nav.banner):null
}

export function SettingsNavigator({children,scope='session',initialPage,backOnEscape}:{children:React.ReactNode;scope?:'session'|'profile';initialPage?:string;backOnEscape?:React.MutableRefObject<(()=>boolean)|null>}){
 const [active,setActive]=React.useState<string|null>(initialPage??null)
 const initialEntry=React.useRef(false)
 const [choices,setChoices]=React.useState<PageChoice[]>([])
 const [banner,setBanner]=React.useState<HTMLDivElement|null>(null)
 const [outlet,setOutlet]=React.useState<HTMLDivElement|null>(null)
 const index=React.useRef<HTMLDivElement|null>(null),switcher=React.useRef<HTMLSelectElement|null>(null),backButton=React.useRef<HTMLButtonElement|null>(null)
 const lastEntry=React.useRef<HTMLElement|null>(null),savedTop=React.useRef(0),previous=React.useRef<string|null>(null)
 const open=React.useCallback((id:string,trigger?:HTMLElement)=>{
   const entries=Array.from(index.current?.querySelectorAll<HTMLElement>('button[data-dsv-group-entry]')??[])
   const hit=entries.find(n=>n.dataset.dsvGroupEntry===id)
   if(!hit)return
   if(!active){savedTop.current=index.current?.scrollTop??0;lastEntry.current=trigger??hit}
   // Return to where the reader entered, not an offscreen group reached from the switcher.
   setChoices(entries.map(n=>({id:n.dataset.dsvGroupEntry!,label:n.dataset.title??n.textContent??''})))
   setActive(id)
 },[active])
 const back=React.useCallback(()=>setActive(null),[])
 // The session popover already owns the Escape layer; custom confirmations sit above it.
 // Reuse its one handler instead of racing parent/child effect registration on direct entry.
 React.useLayoutEffect(()=>{if(!backOnEscape)return;backOnEscape.current=active?()=>{back();return true}:null;return ()=>{backOnEscape.current=null}},[active,back,backOnEscape])
 React.useLayoutEffect(()=>{if(!initialPage||initialEntry.current||!outlet)return;initialEntry.current=true;const entries=Array.from(index.current?.querySelectorAll<HTMLElement>('button[data-dsv-group-entry]')??[]);const hit=entries.find(n=>n.dataset.dsvGroupEntry===initialPage);if(!hit){setActive(null);return};lastEntry.current=hit;setChoices(entries.map(n=>({id:n.dataset.dsvGroupEntry!,label:n.dataset.title??n.textContent??''})));backButton.current?.focus({preventScroll:true})},[initialPage,outlet])
 React.useLayoutEffect(()=>{
   if(active){
     if(outlet)outlet.scrollTop=0
     // Enter once on Back. Switching via the native selector must retain focus:
     // moving it to Back interrupts keyboard selection (and screen-reader context).
     const keep=previous.current!==null&&switcher.current&&typeof document!=='undefined'&&document.activeElement===switcher.current
     if(!keep)backButton.current?.focus({preventScroll:true})
   }
   else if(previous.current){
     if(index.current)index.current.scrollTop=savedTop.current
     if(lastEntry.current?.isConnected)lastEntry.current.focus({preventScroll:true})
     // Animate only after a real return, not first render or network refresh.
     const el=index.current
     if(el&&settingsMotionAllowed(el)){
       const a=el.animate([{opacity:.97,transform:'translateX(-2px)'},{opacity:1,transform:'none'}],{duration:110,easing:'ease-out'})
       a.onfinish=()=>a.cancel()
     }
   }
   previous.current=active
 },[active])
 return <Nav.Provider value={{active,outlet,banner,open,back}}>
   <div className="dsv-setting-nav" data-settings-nav={scope} onKeyDown={scope==='profile'&&active?e=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();e.stopPropagation();back()}}:undefined}>
    <div className="dsv-setting-index" data-dsv-settings-index="" ref={index} aria-hidden={active?true:undefined} inert={active?true:undefined}>{children}</div>
    <section className="dsv-setting-page" data-dsv-group-page={active??undefined} hidden={!active} aria-label={choices.find(c=>c.id===active)?.label}>
     <header className="dsv-setting-page-head">
      <button className="dsv-page-back" type="button" data-dsv-group-back="" ref={backButton} onClick={back}><span aria-hidden="true">‹</span> {settingsText('nav.back')}</button>
      <select ref={switcher} aria-label={settingsText('nav.switch')} data-dsv-group-switch="" value={active??''} onChange={e=>open(e.target.value)}>{choices.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select>
     </header>
     <div className="dsv-page-banner" ref={setBanner}/>
     <div className="dsv-setting-scroll" data-dsv-group-scroll="" ref={setOutlet}/>
    </section>
   </div>
 </Nav.Provider>
}

export function SettingsGroup({name,title,value,children}:{name:'reading'|'storage'|'model'|'generation'|'child'|'verification'|'usage'|'advanced'|'manual'|'permission';title:string;value?:string;children:React.ReactNode}){
 const nav=useSettingsNavigation()
 // Small, secondary manual-entry controls within the model page are a native
 // disclosure, not another top-level navigation route.
 if(!nav||name==='manual')return <details className="dsv-settings-group" data-settings-group={name}><summary><span className="dsv-settings-group-title">{title}</span></summary><div className="dsv-settings-body">{children}</div></details>
 return <>
  <button className="dsv-setting-entry" type="button" data-settings-group={name} data-dsv-group-entry={name} data-title={title} onClick={e=>nav.open(name,e.currentTarget)}>
   <span className="dsv-entry-symbol"><SettingsIcon name={name}/></span>
   <span className="dsv-entry-title">{title}</span>{value?<span className="dsv-entry-value">{value}</span>:null}<span aria-hidden="true" className="dsv-entry-arrow"><SettingsIcon name="caret"/></span>
  </button>
  {nav.active===name&&nav.outlet?createPortal(<div key={name} className="dsv-settings-body dsv-setting-page-content" data-dsv-section-content={name}>{children}</div>,nav.outlet):null}
 </>
}

/** Interruptible surface animation. On exit the filled last frame stays in force
 * until React commits the unmount. Cancelling it in onfinish repainted the
 * untransformed surface for one frame (+0.04 opacity and -2px in baseline). */
export const settingsMotionAllowed=(el:HTMLElement|null)=>!!el&&typeof el.animate==='function'&&typeof window!=='undefined'&&typeof window.matchMedia==='function'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches
export function animateSettingsSurface(el:HTMLElement,show:boolean,previous:Animation|null,done:()=>void,fresh=false):Animation|null{
 if(!settingsMotionAllowed(el)){if(previous){previous.onfinish=null;previous.cancel()}done();return null}
 const visual=getComputedStyle(el)
 const fromO=fresh?.99:Number(visual.opacity),fromY=fresh?1:(visual.transform==='none'?0:new DOMMatrix(visual.transform).m42)
 if(previous){previous.onfinish=null;previous.cancel()}
 const a=el.animate([{opacity:fromO,transform:'translateY('+fromY+'px)'},{opacity:show?1:.99,transform:'translateY('+(show?0:1)+'px)'}],
   {duration:show?115:100,easing:'cubic-bezier(.2,.72,.3,1)',fill:'both'})
 a.onfinish=()=>{a.onfinish=null;if(show)a.cancel();done()}
 return a
}
export function SettingsIcon({name}:{name:'reading'|'storage'|'child'|'permission'|'model'|'generation'|'verification'|'usage'|'advanced'|'settings'|'import'|'close'|'manual'|'caret'}) {
  const paths:Record<typeof name,React.ReactNode>={
    reading:<><path d="M3 3.5h4.5c1.4 0 2.5.5 2.5 1.6 0-1.1 1.1-1.6 2.5-1.6H17V15h-4.5c-1.4 0-2.5.5-2.5 1.5C10 15.5 8.9 15 7.5 15H3zM10 5v11"/></>,
    storage:<><ellipse cx="10" cy="4.5" rx="6.5" ry="2.4"/><path d="M3.5 4.5v9.8c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5V4.5M3.5 9.3c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5"/></>,
    child:<><circle cx="4" cy="10" r="2"/><circle cx="15" cy="5" r="2"/><circle cx="15" cy="15" r="2"/><path d="M6 10h3V5h4m-4 5v5h4"/></>,
    permission:<><path d="M9 3.5 3.5 6v4.5c0 3 2.4 5.1 5.5 6.6 3.1-1.5 5.5-3.6 5.5-6.6V6z"/><path d="m6.6 9.8 1.6 1.7 3.1-3.3"/></>,
    model:<><rect x="3" y="5" width="14" height="10" rx="2"/><path d="M7 18h6m-3-3v3"/></>,
    generation:<><path d="M4 5h12M4 10h8M4 15h10"/><circle cx="14.5" cy="10" r="1.5"/></>,
    verification:<><path d="M10 2.5 16.5 5v4c0 4.1-2.6 6.7-6.5 8.5C6.1 15.7 3.5 13.1 3.5 9V5zM7.2 9.8l1.8 1.8 3.9-4"/></>,
    usage:<><path d="M3 16h14M5 13V9m5 4V4m5 9V7"/></>,
    advanced:<><path d="M3 6h4m4 0h6M3 14h8m4 0h2"/><circle cx="9" cy="6" r="2"/><circle cx="13" cy="14" r="2"/></>,
    settings:<><path d="M3 6h4m4 0h6M3 14h8m4 0h2"/><circle cx="9" cy="6" r="2"/><circle cx="13" cy="14" r="2"/></>,
    import:<><path d="M3 4.5h11M3 8h7M3 11.5h4"/><circle cx="12.3" cy="12" r="3.1"/><path d="m14.7 14.5 3 3"/></>,
    close:<path d="m5 5 10 10M15 5 5 15"/>, manual:<><path d="m4 13 8-8 3 3-8 8-4 1z"/></>,caret:<path d="m7 4.5 5.5 5.5L7 15.5"/>
  }
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}
