import * as React from 'react'

export function StepList({steps}:{steps?:readonly string[]}){
 if(!steps?.length)return null
 return <span data-dsv-substeps="" role="list">
  {steps.map((text,i)=><span key={text} role="listitem" dir="auto">
   <span aria-hidden="true">{i+1}.</span><span>{text}</span>
  </span>)}
 </span>
}
