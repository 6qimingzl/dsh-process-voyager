import * as React from 'react'
import type {ViewState} from './escapeStack.ts'

// React owns settled geometry. A gesture transforms the entire drawing layer
// (including the fold controls) relative to that geometry, once per frame.
export function useMapCamera(){
 const [view,setView]=React.useState<ViewState>({k:.92,x:0,y:0})
 const viewRef=React.useRef(view)
 const layer=React.useRef<HTMLDivElement>(null)
 const committed=React.useRef(view)
 const frame=React.useRef<number|undefined>(undefined)
 const animation=React.useRef<Animation|null>(null)
 const idle=React.useRef<number|undefined>(undefined)
 const cancel=React.useCallback(()=>{
  animation.current?.cancel()
  animation.current=null
  if(frame.current!==undefined)cancelAnimationFrame(frame.current)
  if(idle.current!==undefined)window.clearTimeout(idle.current)
  frame.current=idle.current=undefined
 },[])
 React.useLayoutEffect(()=>cancel,[cancel])
 const paint=React.useCallback(()=>{
  frame.current=undefined
  const a=committed.current,b=viewRef.current,k=b.k/a.k
  if(layer.current)layer.current.style.transform=
   a===b?'':`translate3d(${b.x-a.x*k}px,${b.y-a.y*k}px,0) scale(${k})`
 },[])
 React.useLayoutEffect(()=>{
  committed.current=view
  paint()
 },[view,paint])
 const applyView=React.useCallback((next:ViewState)=>{
  cancel()
  const base=committed.current
  viewRef.current=base.k===next.k&&base.x===next.x&&base.y===next.y?base:next
  if(viewRef.current===base)paint()
  setView(viewRef.current)
 },[cancel,paint])
 const move=React.useCallback((next:ViewState,wheel=false)=>{
  animation.current?.cancel()
  animation.current=null
  viewRef.current=next
  if(frame.current===undefined)frame.current=requestAnimationFrame(paint)
  if(idle.current!==undefined)window.clearTimeout(idle.current)
  if(wheel)idle.current=window.setTimeout(()=>applyView(viewRef.current),90)
 },[applyView,paint])
 // Sample the in-flight camera only when an input interrupts a zoom.
 // The layer uses a top-left transform origin over the committed geometry.
 const visibleView=React.useCallback(()=>{
  const el=layer.current
  if(!el||animation.current?.playState!=='running')return viewRef.current
  const matrix=new DOMMatrix(getComputedStyle(el).transform)
  const base=committed.current
  return {k:base.k*matrix.a,x:base.x*matrix.a+matrix.e,y:base.y*matrix.a+matrix.f}
 },[])
 // Animate the inverse transform of the new geometry. No layout or text
 // measurement is performed on animation frames.
 const stepView=(next:ViewState)=>{
  const a=visibleView(),k=a.k/next.k
  applyView(next)
  if(layer.current&&viewRef.current!==a&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
   animation.current=layer.current.animate([
    {transform:`translate3d(${a.x-next.x*k}px,${a.y-next.y*k}px,0) scale(${k})`},
    {transform:'none'}
   ],{id:'dsv-map-zoom',duration:170,easing:'cubic-bezier(.2,.75,.24,1)'})
  }
 }
 return {view,viewRef,layer,move,applyView,stepView,visibleView}
}
