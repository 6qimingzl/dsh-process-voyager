import * as React from 'react'

// Navigation is the animation boundary. Background refreshes, new evidence
// and text replacements never restart an entrance on the reading surface.
export function usePanelMotion(stack:React.RefObject<HTMLElement|null>,tab:string){
 const previous=React.useRef(tab)
 React.useLayoutEffect(()=>{
  if(previous.current===tab)return
  previous.current=tab
  const el=stack.current
  if(!el||!el.animate||document.hidden||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const motion=el.animate([{translate:'0 2px'},{translate:'0 0'}],
   {duration:130,easing:'cubic-bezier(.2,.75,.24,1)',id:'dsv-navigation'})
  return ()=>motion.cancel()
 },[stack,tab])
}
