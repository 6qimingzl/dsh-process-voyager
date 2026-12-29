import * as React from 'react'

/** An owner is one mounted visit, not just a session string: A→B→A must
 * never make a receipt or finally block from the first A current again. */
export function useSettingsLifetime(sessionId:string){
  const owner=React.useMemo(()=>({sessionId,live:false,controllers:new Set<AbortController>()}),[sessionId])
  const active=React.useRef<typeof owner|null>(null)
  const [state,setState]=React.useState<{owner:typeof owner;count:number}|null>(null)
  React.useLayoutEffect(()=>{
    active.current=owner;owner.live=true
    return ()=>{owner.live=false;for(const ctrl of owner.controllers)ctrl.abort();owner.controllers.clear();if(active.current===owner)active.current=null}
  },[owner])
  const current=React.useCallback(()=>owner.live&&active.current===owner,[owner])
  const begin=React.useCallback((blocks=true)=>{
    const c=new AbortController()
    if(!current())c.abort()
    else {owner.controllers.add(c);if(blocks)setState(s=>({owner,count:s?.owner===owner?s.count+1:1}))}
    let finished=false
    return {signal:c.signal,current:()=>!finished&&!c.signal.aborted&&current(),finish(){
      if(finished)return;finished=true;owner.controllers.delete(c)
      if(blocks&&current())setState(s=>s?.owner===owner?{owner,count:Math.max(0,s.count-1)}:s)
    }}
  },[owner,current])
  return {owner,current,begin,busy:state?.owner===owner&&state.count>0}
}
