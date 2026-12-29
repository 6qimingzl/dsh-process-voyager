import * as React from 'react'
/** Mount the owned rows on actual disclosure; a 500-step session should not
 * build hundreds of hidden buttons. The summary remains a native Tab/Enter
 * disclosure, with no change of scope, selected node, scroll or evidence owner. */
export function MapDeferredStages({summary,children,className='dsv-phase-more',count}:{summary:React.ReactNode;children:()=>React.ReactNode;className?:string;count:number}){
 const [open,setOpen]=React.useState(false)
 return <details className={className} data-map-deferred-stages={count} onToggle={e=>setOpen(e.currentTarget.open)}><summary>{summary}</summary>{open?children():null}</details>
}
