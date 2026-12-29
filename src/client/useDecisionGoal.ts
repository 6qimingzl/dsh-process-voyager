import * as React from 'react'
import type {SnapshotResponse} from '../core/types.ts'
import {decisionGoalDeadline,subscribeDecisionGoal} from '../core/summarizer/semanticRequest.ts'
import {currentDecisionGoal} from './decisionGoal.ts'
import {currentReadingCommit} from './useLiveReadingGrant.ts'
const expired=new WeakSet<SnapshotResponse>()
type Group={members:Set<()=>void>;stop:()=>void}
const observers=new WeakMap<SnapshotResponse,Group>()
/** Both mounts lose the same read in one synchronous paint. A snapshot without
 * a real host renderer/request may continue displaying its permitted facts. */
export function useDecisionGoal(s:SnapshotResponse,lang:'zh'|'en'='zh'){
 const [,update]=React.useState(0),commit=currentReadingCommit(),deadline=decisionGoalDeadline(s)
 const mounted=!!commit&&deadline!==undefined&&!expired.has(s)&&typeof document!=='undefined'&&document.visibilityState!=='hidden'
 React.useLayoutEffect(()=>{
  if(!mounted||!commit||deadline===undefined)return
  let group=observers.get(s)
  if(!group){
   const members=new Set<()=>void>();let timer:ReturnType<typeof setTimeout>|undefined,off=()=>{},installing=true
   const lose=()=>{if(expired.has(s))return;expired.add(s);observers.delete(s);if(timer!==undefined)clearTimeout(timer);off()
    const refresh=()=>{for(const f of [...members])f()};if(installing)refresh();else commit(refresh)}
   const time=()=>{const ms=deadline-performance.now();if(ms<=0)lose();else timer=setTimeout(time,Math.ceil(ms))}
   group={members,stop:()=>{if(timer!==undefined)clearTimeout(timer);off()}}
   observers.set(s,group);off=subscribeDecisionGoal(s,lose);time();installing=false
  }
  const self=()=>update(n=>n+1);group.members.add(self)
  if(expired.has(s))self()
  return ()=>{group!.members.delete(self);if(!group!.members.size&&observers.get(s)===group){group!.stop();observers.delete(s)}}
 },[s,mounted,deadline,commit])
 return mounted?currentDecisionGoal(s,lang):undefined
}
