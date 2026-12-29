import * as React from 'react'

// Passive refresh may repair keyboard focus only within the currently
// focused document, after the previous control has actually disappeared.
export function restoreReadingFocus(target:HTMLElement|null|undefined):boolean {
 if(!target?.isConnected)return false
 const doc=target.ownerDocument
 if(doc.visibilityState!=='visible'||!doc.hasFocus()||
    doc.activeElement!==doc.body&&doc.activeElement!==doc.documentElement||
    target.closest('[inert],[hidden],[aria-hidden="true"]')||(target as HTMLButtonElement).disabled)return false
 target.focus({preventScroll:true})
 return doc.activeElement===target
}

/** A removed, previously focused source/action must not strand a keyboard user on BODY.
 * No data nor text is retained; this tracker is weak and never delays removing restricted DOM.
 * If the user already moved elsewhere (including another tab, window or dialog), do nothing. */
export function useRemovedReadingFocus<T extends HTMLElement>(root:React.RefObject<T|null>,ownedSelector:string,fallback:string,obscured=false){
 const tracked=React.useRef<WeakRef<Element>|null>(null)
 React.useLayoutEffect(()=>{
  const doc=root.current?.ownerDocument??(typeof document==='undefined'?undefined:document)
  if(!doc||typeof WeakRef==='undefined')return
  const record=(event:Event)=>{const target=event.target
   tracked.current=target instanceof Element&&root.current?.contains(target)&&target.closest(ownedSelector)?new WeakRef(target):null
  }
  const leave=()=>{tracked.current=null}
  doc.addEventListener('focusin',record,true);doc.addEventListener('pointerdown',record,true)
  doc.defaultView?.addEventListener('blur',leave)
  return ()=>{tracked.current=null;doc.removeEventListener('focusin',record,true);doc.removeEventListener('pointerdown',record,true);doc.defaultView?.removeEventListener('blur',leave)}
 },[root,ownedSelector])
 React.useLayoutEffect(()=>{
  const old=tracked.current,el=root.current,doc=el?.ownerDocument
  if(!el||!doc){tracked.current=null;return}
  if(!old||old.deref()?.isConnected)return
  tracked.current=null
  if(obscured)return
  for(const selector of fallback.split(', ')){
   const safe=el.querySelector<HTMLElement>(selector)
   if(restoreReadingFocus(safe))return
  }
 })
}
