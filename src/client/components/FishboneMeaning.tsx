import {activityHeading} from '../../core/story/activity.ts'
import {overlapsNumbers} from '../noteOverlap.ts'
import {mapTurnQuote} from '../mapPhaseQuote.ts'
import {repeatedRead} from '../storyBeats.ts'
import {revisionPath} from '../operationStory.ts'
import {projectStage,readBatch,MaterialTurn,actionStage,stageCaption} from './MapDecisionLens.tsx'
import type {SemanticReadingLine} from '../../core/summarizer/semanticSurface.ts'
import type {SummaryLevel} from '../../core/types.ts'
import {indexDecisionStages,decisionIndexItem,STAGE_TURN_CACHE_LIMIT,type StageKind,type StageIndex} from '../mapStageIndex.ts'
import {MapDeferredStages} from './MapDeferredStages.tsx'
import * as React from 'react'
import type {SnapshotResponse} from '../../core/types.ts'
import {currentReadingCommit,useLiveReadingGrant} from '../useLiveReadingGrant.ts'
import {acceptedUnitReadings,unreadUnitReadings,type AcceptedUnitReading} from '../acceptedUnitReading.ts'
import {r4CopyFactsGuard} from '../pendingLocalVisibility.ts'
import {acceptedStageLinks} from '../acceptedStageLinks.ts'
import {stageGoalSeqs} from '../../core/presentationStages.ts'
import {childStatusSummary,mixedChildReceipts,overlappingChildWait,childReceiptText,materialProgress,stageReceipts,routineReceiptGroups,type StageReceipt} from '../mapPhaseLandmarks.ts'
import type {EvidenceOpenOptions} from './EvidenceDrawer.tsx'
import type {FishboneNode} from '../../core/fishbone.ts'
import {routinePhaseLabel} from '../mapPhaseObjects.ts'
import type {PhaseTurnMarker} from '../mapPhaseStructure.ts'
import {buildActionMeaningIndex,meaningText,type ActionMeaning,type ActionMeaningIndex,type MeaningPriority,type MeaningText} from '../actionMeaning.ts'
import {CommandDisclosure,type CommandGrant} from './CommandDisclosure.tsx'
import {attemptText,testPairFor,testPairText,type MapTestPair} from '../mapTestTimeline.ts'
export type MapLang='zh'|'en'
export type MapReading={node:FishboneNode;members:ActionMeaning[];primary:ActionMeaning;critical:boolean;accepted?:AcceptedUnitReading[];stageTitle?:string;stageEpoch?:string;testPair?:MapTestPair;receipts?:StageReceipt[];delegated?:{receipts:StageReceipt[];overlap:boolean};overlap?:boolean;crossSteps?:boolean;material?:Partial<Record<MapLang,string>>;atomic?:{rows:ActionMeaning[];partial:boolean};objects?:Partial<Record<MapLang,string>>;branches?:Partial<Record<MapLang,string>>}
const priorities:Record<MeaningPriority,number>={normal:0,review:1,waiting:2,error:3}
export function makeMapReader(s:SnapshotResponse,now=Date.now(),allowSemantic=true,allowAccepted=allowSemantic){
 const stale=!Number.isFinite(s.serverNow)||!Number.isFinite(now)||now-s.serverNow>Math.max(45000,3*(s.preferences.refreshIntervalSec??15)*1000)
 const testOwners=new Map(s.journey.turns.flatMap(t=>t.units.map(u=>[u.unitId,u] as const)))
 const byNumber=new Map<number,string|null>(),indices=new Map<string,ActionMeaningIndex>(),nodes=new WeakMap<FishboneNode,MapReading|undefined>()
 const goalCuts=new Map(s.journey.turns.map(t=>[t.turnId,stageGoalSeqs(s.journey,t)] as const))
 const stageLinks=acceptedStageLinks(s,allowAccepted,now)
 const turnId=s.journey.turns.at(-1)?.turnId,cu=s.journey.catchUp
 const ordinary=new Map((!allowAccepted?[]:cu?unreadUnitReadings(s,{sessionId:s.journey.sessionId,turnId,fromSeq:cu.fromSeq,toSeq:cu.toSeq},now):acceptedUnitReadings(s,turnId,now)).map(x=>[x.unitId,x]))
 for(const t of s.journey.turns)byNumber.set(t.turnIndex,byNumber.has(t.turnIndex)?null:t.turnId)
 return (n:FishboneNode):MapReading|undefined=>{
  if(n.kind!=='unit')return
  if(nodes.has(n))return nodes.get(n)
  const tid=byNumber.get(n.turnIndex);if(!tid)return
  let ix=indices.get(tid)
  if(!ix){ix=buildActionMeaningIndex(s.journey,{turnId:tid,factsOnly:!allowSemantic||s.preferences.aiParticipation==='local-only'||!!s.preferences.factsOnly||!s.preferences.firstRunNoticeAck,paused:!!s.preferences.paused,historical:tid!==s.journey.turns.at(-1)?.turnId||!s.journey.turnActive,stale,now});indices.set(tid,ix)}
  const members=n.unitIds.flatMap(id=>{const x=ix!.forUnit(id);return x?[x]:[]})
  if(!members.length||members.length!==n.unitIds.length){nodes.set(n,undefined);return}
  const primary=members.slice().sort((a,b)=>priorities[b.priority]-priorities[a.priority])[0]
  const owner=members.length===1&&primary.category==='test'?testOwners.get(primary.unitId)?.turnId===tid?testOwners.get(primary.unitId):undefined:undefined
  const testPair=owner?testPairFor(n,owner,primary,ix):undefined
  const result:MapReading={node:n,members,primary,testPair,critical:!!(n.hasHistoricalError||n.waitingUser||n.isActive&&n.status==='waiting_user'||members.some(x=>x.priority!=='normal'))}
  const ownedUnits=n.unitIds.map(id=>testOwners.get(id))
  if(ownedUnits.every(u=>u?.turnId===tid)){
   const cuts=goalCuts.get(tid)??[],firstSeq=ownedUnits[0]!.seqRange[0],lastSeq=ownedUnits.at(-1)!.seqRange[1]
   const earlier=cuts.filter(seq=>seq<=firstSeq).length,later=cuts.filter(seq=>seq<=lastSeq).length
   result.stageEpoch=earlier===later?tid+':'+earlier:'boundary:'+n.id
  }
  // Ordinary host-adopted output owns exactly one unit and its call set.
  // It is not a signed semantic relationship or a tool-receipt substitute.
  const accepted=members.flatMap(a=>{const x=ordinary.get(a.unitId)
   return x&&x.turnId===tid&&x.turnIndex===n.turnIndex&&x.callIds.length===a.callIds.length&&x.callIds.every(c=>a.callIds.includes(c))?[x]:[]})
  if(accepted.length)result.accepted=accepted
  if(n.displayStage==='admitted'&&accepted.length===n.unitIds.length&&n.unitIds.length>1&&
     n.unitIds.slice(1).every((id,i)=>{const link=stageLinks.get(id);return link?.prevId===n.unitIds[i]&&link.title===n.title}))result.stageTitle=n.title
  // Resolve compound labels solely through the same unit/call-scoped fact index
  // used by the live view. A capped sample may name examples, never the whole set.
  const cat=primary.category
  if((n.incidentBatch||n.displayStage||((cat==='read'||cat==='search'||cat==='subagent'||cat==='mixed'||cat==='test'||cat==='edit'||cat==='command')&&members.every(a=>a.category===cat)))&&(members.length>1||members.some(a=>a.memberCount>1))){
   const rows:ActionMeaning[]=[];let partial=false
   for(const a of members){
    if(a.memberCount===1){rows.push(a);continue}
    if(a.callIds.length!==a.memberCount||!a.callIds.length){partial=true;continue}
    // Enumerate bounded read groups; never lose a known middle exception.
    const critical=a.outcome?.source==='fact'&&a.priority!=='normal'?a.outcome.ref.callIds??[]:[]
    const choose=a.callIds.length<=(a.category==='read'?512:7)?a.callIds:[...new Set([...a.callIds.slice(0,5),...critical.filter(c=>a.callIds.includes(c)),a.callIds[a.callIds.length-1]])]
    if(choose.length<a.callIds.length)partial=true
    for(const call of choose){const single=ix.forCall(a.unitId,call);if(single?.memberCount===1)rows.push(single);else partial=true}
   }
   result.atomic={rows,partial}
   const receipts=stageReceipts(rows,tid,n.turnIndex)
   if(receipts.length){
    result.receipts=receipts
    // Mixed units may also contain ordinary file reads. Determine overlapping
    // delegated waits from their own receipt identities, never from labels.
    if(!partial){const branch=receipts.filter((r,i)=>rows[i].category==='subagent'&&(r.outcome.code==='branch-return'||r.outcome.code==='branch-awaiting-reply'))
     if(branch.length>=2&&mixedChildReceipts(branch,false))result.delegated={receipts:branch,overlap:overlappingChildWait(s.journey,tid,branch)}}
    if(cat==='mixed'&&!partial&&receipts.length>=2&&receipts.some(r=>r.state!=='recorded'||r.outcome.code==='command-receipt-unknown'||r.outcome.code==='test-exit-zero'))result.crossSteps=true
    if(cat==='read')result.material=materialProgress(rows,tid,n.turnIndex,partial)
    if(cat==='subagent'&&mixedChildReceipts(receipts,partial)){
     result.overlap=overlappingChildWait(s.journey,tid,receipts)
     // Whole, separate state statements; dispatch overlap is not proof of simultaneous computation.
     const sample=receipts.length===2?receipts:[receipts.find(x=>x.outcome.code==='branch-return')!,receipts.find(x=>x.state==='waiting')!]
     result.branches={zh:childReceiptText(sample,'zh')+(sample.length<receipts.length?'其他分工可展开核对。':''),en:childReceiptText(sample,'en')+(sample.length<receipts.length?' Other tasks are listed in the details.':'')}
    }
   }
   if((cat==='read'||cat==='search')&&!result.critical){
    result.objects={zh:routinePhaseLabel(cat,n.turnIndex,rows,'zh',partial,''),en:routinePhaseLabel(cat,n.turnIndex,rows,'en',partial,'')}
   }
  }
  nodes.set(n,result);return result
 }
}
export type MapReader=ReturnType<typeof makeMapReader>
/** The same signed read is rendered in both the sidebar and panorama. A private
 * watchdog per picture would allow one view to linger when the other expires.
 * Use the shared grant's loss notification for every model path. */
const deniedOrdinarySnapshots=new WeakSet<SnapshotResponse>()
/** Use the same ordinary R4 model read guard as Copy. This is a presentation
 * restriction, not a change to the user's saved facts-only preference.
 * The whole graph and an already-mounted evidence sheet expire even when
 * there is no fresh reply; public facts/quotes have independent authority. */
export function mapHasModelShape(s:SnapshotResponse):boolean{
 const j=s.journey
 return j.rootGoal.isAiRefined||j.turns.some(t=>t.isTopicReset||!!t.waypoint?.isAiGenerated||t.units.some(u=>!!u.ai))
}
export function useMapModelHold(s:SnapshotResponse|null|undefined):boolean{
 const [,invalidate]=React.useState(0),commit=currentReadingCommit(),modern=s?.preferences.aiParticipation!==undefined
 const held=!s||modern&&(r4CopyFactsGuard(s,Date.now())||deniedOrdinarySnapshots.has(s)||typeof document!=='undefined'&&document.visibilityState==='hidden')
 React.useLayoutEffect(()=>{
  if(!s||!modern||typeof document==='undefined')return
  if(document.visibilityState==='hidden'){deniedOrdinarySnapshots.add(s);return}
  if(held)return
  let active=true,installing=true,timer:ReturnType<typeof setTimeout>|undefined
  const deny=()=>{if(!active)return;deniedOrdinarySnapshots.add(s)
   const refresh=()=>invalidate(k=>k+1);if(installing||!commit)refresh();else commit(refresh)}
  const hidden=()=>{if(document.visibilityState==='hidden')deny()}
  const expire=()=>{const ms=s.serverNow+5001-Date.now();if(ms<=0||!Number.isFinite(ms))deny();else timer=setTimeout(expire,Math.ceil(ms))}
  document.addEventListener('visibilitychange',hidden);window.addEventListener('pagehide',deny);hidden();expire();installing=false
  return ()=>{active=false;if(timer!==undefined)clearTimeout(timer);document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',deny)}
 },[s,commit,modern,held])
 return held
}
export function useMapReader(s:SnapshotResponse,modelHeld=false):MapReader{
 const granted=useLiveReadingGrant(s.journey)
 const permit=granted&&s.preferences.aiParticipation!=='local-only'&&s.panelActive&&!s.preferences.paused&&!s.preferences.factsOnly&&s.preferences.firstRunNoticeAck&&
  typeof document!=='undefined'&&document.visibilityState!=='hidden'
 return React.useMemo(()=>makeMapReader(s,Date.now(),!!permit,!modelHeld&&typeof document!=='undefined'&&document.visibilityState!=='hidden'),[s,permit,modelHeld])
}

export interface MapPhase{key:string;turn:number;members:MapReading[];category:string;critical:boolean}
export function mapPhases(ns:readonly FishboneNode[],read:MapReader):MapPhase[]{
 const phases:MapPhase[]=[];let previous:FishboneNode|undefined
 for(const n of [...ns].sort((a,b)=>a.order-b.order)){
  if(n.kind!=='unit'){previous=undefined;continue}
  const m=read(n)
  if(!m){previous=undefined;continue}
  const cat=m.primary.category,prior=phases.at(-1),quiet=!m.critical&&!n.displayStage&&!n.isBranch&&!n.childrenIds.length&&(cat==='read'||cat==='search')&&m.members.every(x=>x.category===cat&&x.priority==='normal'&&x.outcome?.certainty==='confirmed')
  // Group for reading only: never changes topology, evidence ownership or hit counts.
  // Do not bridge an omitted action, a turn, a branch, a failed/waiting receipt,
  // a different path judgement or an intervening selected/context filter.
  if(quiet&&prior&&prior.category===cat&&!prior.critical&&prior.members.at(-1)?.stageEpoch===m.stageEpoch&&previous?.turnIndex===n.turnIndex&&previous.order+1===n.order&&previous.role===n.role&&!previous.displayStage&&!previous.isBranch&&!previous.childrenIds.length){prior.members.push(m)}
  else phases.push({key:n.id,turn:n.turnIndex,members:[m],category:quiet?cat:'single',critical:m.critical})
  previous=n
 }
 return phases
}
const say=(l:MapLang,z:string,e:string)=>l==='en'?e:z
/** Distinct attribution, never a tool receipt or a causal relationship. */
export function AcceptedMapText({readings,lang,level='high',onEvidence}:{readings:readonly MapReading[];lang:MapLang;level?:SummaryLevel;onEvidence?:(id:string,opts:EvidenceOpenOptions)=>void}){
 if(level==='extreme')return null
 const seen=new Set<string>(),lines=readings.flatMap(m=>(m.accepted??[]).flatMap(x=>{
  const member=m.members.find(a=>a.unitId===x.unitId)
  // A waiting subtask already has its own linked record in this branch.
  // Drop only a standalone status paraphrase, never a reason or result.
  const bareWait=/^正在等待第[一二三四五六七八九十0-9]+项子任务(?:回执|回复|返回结果)[。！]?$/u.test(x.text)
  if(bareWait&&m.delegated?.receipts.some(r=>r.state==='waiting'&&x.callIds.includes(r.call)))return []
  if(!member||seen.has(x.unitId)||[member.action,member.outcome,member.purpose,member.reported,member.interpretation].some(v=>meaningText(v,lang)===x.text))return []
  seen.add(x.unitId);return [x]
 }))
 const visible=lines.slice(-(level==='low'?12:level==='medium'?3:1))
 if(!visible.length)return null
 return <>{visible.map(x=><span className="dsv-r4-accepted-map" key={x.unitId} data-r4-accepted-map-unit={x.unitId} data-r4-accepted-covered-seq={x.coveredSeq}><small>{say(lang,'AI 解读 · 可核对','AI interpretation · verify against evidence')}</small><span dir="auto">{x.text}</span>{onEvidence?<button className="dsv-btn is-quiet" type="button" onClick={()=>onEvidence(x.unitId,{...(x.callIds.length===1?{toolCallId:x.callIds[0]}:{}),evidenceToolCallIds:x.callIds})}>{say(lang,'查看依据','View underlying action record')}</button>:null}</span>)}</>
}
function title(r:MapReading,l:MapLang){
 if(!r.primary.memberCount||r.primary.category==='unspecified')return ''
 if(r.stageTitle)return r.stageTitle
 if(r.node.displayStage&&r.node.stageCaption)return r.node.stageCaption[l]
 const a=r.primary
 if(r.crossSteps&&r.receipts){
  const approval=r.receipts.some(x=>x.outcome.code==='approval-request'),child=r.receipts.some(x=>x.outcome.code==='branch-awaiting-reply')
  if(approval||child)return l==='zh'?(approval?'有一步需要你确认':'还有分工尚未回复'):(approval?'One action needs your decision':'A delegated task has not replied')
  return activityHeading(r.node.tools??[],l==='en')||meaningText(a.action,l)||say(l,'相关操作','Related actions')
 }
 if(r.branches?.[l])return l==='zh'?'子任务分工':'Delegated tasks'
 if(r.material?.[l])return r.material[l]!
 if(r.objects?.[l])return r.objects[l]!
 // A normal one-file read/edit with its own receipt is one event, not two
 // pieces of progress. Failed, waiting, mixed and merely attempted actions
 // must keep their explicit action and outcome.
 if(!r.critical&&r.members.length===1&&a.memberCount===1&&a.priority==='normal'&&a.outcome?.certainty==='confirmed'&&((a.category==='read'&&a.outcome.code==='read-confirmed')||(a.category==='edit'&&a.outcome.code==='files-confirmed')))return phaseOutcome(r,l)
 return meaningText(a.action,l)
}
/** Display-only. Accept titles only from the current reader, never from node
 * labels. A title for one member may not speak for a compound action. */
export function coveredReadingTitle(rows:readonly MapReading[],lang:MapLang,level:SummaryLevel):string|undefined{
 if(lang!=='zh'||level==='extreme'||!rows.length)return
 const first=rows[0],origin=first.primary.action.ref,category=first.primary.category
 const compound=rows.length>1||first.members.length>1
 if(compound&&category!=='read'&&category!=='search')return
 const seq=first.accepted?.[0]?.coveredSeq
 if(!seq||!origin.turnId)return
 const titles=new Set<string>(),units=new Set<string>(),calls=new Set<string>()
 for(const m of rows){
  const n=m.node
  if(m.critical||m.delegated||m.atomic?.partial||m.crossSteps||n.hasHistoricalError||n.waitingUser||n.unresolvedAtEnd||
     n.role==='detour'||n.role==='ruled_out'||n.turnIndex!==origin.turnIndex||
     !m.members.length||m.members.length!==n.unitIds.length||m.accepted?.length!==m.members.length)return
  const byId=new Map(m.accepted.map(x=>[x.unitId,x]))
  const nodeIds=new Set(n.unitIds)
  for(const a of m.members){
   const id=a.unitId,x=byId.get(id)
   if(!x?.title||units.has(id)||!nodeIds.has(id)||a.priority!=='normal'||a.action.ref.unitId!==id||a.action.ref.turnId!==origin.turnId||
      x.turnId!==origin.turnId||x.turnIndex!==n.turnIndex||x.coveredSeq!==seq||a.action.ref.turnIndex!==n.turnIndex||
      (compound&&(a.category!==category||a.outcome?.certainty!=='confirmed'))||
      !a.callIds.length||x.callIds.length!==a.callIds.length)return
   const scoped=new Set(x.callIds)
   for(const c of a.callIds){if(!scoped.has(c)||calls.has(c))return;calls.add(c)}
   units.add(id);titles.add(x.title)
   if(titles.size>2)return
  }
 }
 const title=[...titles].join('、')
 return compound&&Array.from(title).length>38?undefined:title
}
export function phaseName(p:MapPhase,l:MapLang):string{
 if(p.members.length>1&&(p.category==='read'||p.category==='search'))return routinePhaseLabel(p.category,p.turn,p.members.flatMap(m=>m.atomic?.rows??m.members),l,p.members.some(m=>m.atomic?.partial===true))
 return title(p.members[0],l)||say(l,'查看步骤记录','Review action record')
}
export function turnPhaseText(rows:MapPhase[],l:MapLang):string{
 if(!rows.length)return ''
 const consequential=rows.filter(x=>x.critical||x.members.some(m=>m.node.isBranch||m.testPair||m.material?.[l]||m.branches?.[l]||m.primary.category==='edit'||m.primary.category==='test'))
 const chosen=consequential.length?consequential:rows.filter(r=>r.members.some(m=>m.primary.memberCount>0))
 const seen=new Set<string>(),names:string[]=[]
 // These are highlights, not an inference of causality. A receipt from one child
 // or one command must not silently replace the open sibling or preceding failure.
 for(const x of chosen){
  const m=x.members.find(m=>m.critical)??x.members[0],result=phaseOutcome(m,l),body=m.critical?(projectStage(x,l)?.headline||result||phaseName(x,l)):m.material?.[l]&&result?m.material[l]+(l==='zh'?'；':'; ')+result:m.branches?.[l]||result||phaseName(x,l)
  if(body&&!seen.has(body)){seen.add(body);names.push(body)}
 }
 if(!names.length)return phaseName(rows[0],l)
 const included=names.length<=2?names:[names[0],names.at(-1)!]
 return included.join(l==='zh'?' ／ ':' / ')+(names.length>2?say(l,' · 另有转折可展开',' · more turning points inside'):'')
}
/** The old tool-detail digest may contain a command preview when no target
 * exists. A safe command disclosure must be the only way to see command text. */
export function hasShellRecord(s:SnapshotResponse,node:FishboneNode|undefined):boolean{
 if(!node)return false
 return s.journey.turns.filter(t=>t.turnIndex===node.turnIndex).some(t=>t.units.filter(u=>node.unitIds.includes(u.unitId)).some(u=>(u.tools??[]).some(v=>['test','command','build'].includes(v.intentCategory)||/^(?:bash|ops_bash|pwsh|shell|exec)$/iu.test(v.toolName))))
}
export function phaseHeadline(r:MapReading|undefined,l:MapLang):string{return r?(r.primary.category==='read'&&r.primary.priority==='error'?actionStage(r,l)?.headline:undefined)||title(r,l):''}
export function phaseOutcome(r:MapReading|undefined,l:MapLang):string{
 if(!r)return ''
 if(r.testPair)return testPairText(r.testPair,l)
 if(r.crossSteps&&r.receipts){
  const rest=r.receipts.filter(x=>x.outcome.code!=='approval-request'),rows=rest.length?rest:r.receipts
  if(rows.length<=1)return rows[0]?meaningText(rows[0].outcome,l):''
  const failed=rows.filter(r=>r.state==='failed').length,waiting=rows.filter(r=>r.state==='waiting').length
  const confirmed=rows.filter(r=>r.state==='recorded'&&r.outcome.certainty==='confirmed').length
  const recorded=rows.length-failed-waiting-confirmed
  return [failed?say(l,'报错 '+failed,'Errors: '+failed):'',waiting?say(l,'等待返回 '+waiting,'Awaiting: '+waiting):'',
    confirmed?say(l,'已确认结果 '+confirmed,'Confirmed receipts: '+confirmed):'',recorded?say(l,'返回记录 '+recorded,'Returned records: '+recorded):''].filter(Boolean).join(' · ')
 }
 if(r.branches?.[l])return r.branches[l]!
 const m=r.primary
 // An unverified count is not a claim that the original log contained none.
 // A legacy model paraphrase cannot strengthen this established process-only fact.
 if(m.outcome?.source==='fact'&&m.outcome.code==='test-exit-zero')return meaningText(m.outcome,l)
 const interpretation=!r.critical&&m.priority==='normal'&&m.outcome?.certainty==='confirmed'?m.interpretation:undefined
 // A verified, current interpretation for this exact single action remains
 // visible. The receipt-based object caption is not a substitute for it;
 // an individual AI explanation also cannot stand in for a whole group.
 if(r.objects?.[l]&&!(r.members.length===1&&(interpretation||m.outcome?.source==='model-reading')))return r.objects[l]!
 const shown=interpretation??m.outcome
 return shown?(shown.source==='model-reading'?say(l,'AI 解读：','AI reading: '):'')+meaningText(shown,l):''
}

function stageKind(p:MapPhase):StageKind{
 const ms=p.members
 // Only structural facts / explicit existing AI roles choose emphasis. Reordering
 // a test and an edit is not evidence of a causal link or successful recovery.
 if(ms.some(m=>m.primary.priority==='waiting'||m.receipts?.some(r=>r.state==='waiting')))return 'waiting'
 if(ms.some(m=>m.primary.priority==='error'||m.node.hasHistoricalError||m.receipts?.some(r=>r.state==='failed')))return 'issue'
 if(ms.some(m=>m.node.isAi&&(m.node.role==='ruled_out'||m.node.role==='detour')))return 'decision'
 if(ms.some(m=>m.testPair||m.primary.category==='test'))return 'test'
 if(ms.some(m=>m.primary.category==='subagent'||m.branches))return 'parallel'
 if(ms.some(m=>m.primary.category==='edit'))return 'change'
 return 'other'
}
export function PhaseReader({selectedNode,identity='',phases,lang,onNode,turnMarkers,attempts,renderTrail,onReceipt,turnContext,lines=[],level='high',snapshot}:{selectedNode?:string|null;snapshot?:SnapshotResponse;lines?:readonly SemanticReadingLine[];level?:SummaryLevel;identity?:string;phases:MapPhase[];lang:MapLang;onNode:(id:string)=>void;turnMarkers?:ReadonlyMap<number,PhaseTurnMarker>;attempts?:ReadonlyMap<string,'first'|'later'>;renderTrail?:(turn:number)=>React.ReactNode;onReceipt?:(id:string,opts:EvidenceOpenOptions)=>void;turnContext?:ReadonlyMap<number,'topic-reset'|'updated-request'|'repeated-request'>}){
 // Store only IDs, counts and structural roles, scoped by session and turn; no narrative can survive a lost grant.
 const previous=React.useRef<Map<number,StageIndex>>(new Map())
 const indexed=React.useMemo(()=>{
  const grouped=new Map<number,MapPhase[]>()
  for(const p of phases){const rows=grouped.get(p.turn)??[];rows.push(p);grouped.set(p.turn,rows)}
  for(const n of turnMarkers?.keys()??[])if(!grouped.has(n))grouped.set(n,[])
  const entries=[...grouped].sort((a,b)=>a[0]-b[0]).map(([turn,rows])=>{
   const id=rows[0]?.members[0]?.primary.action.ref.turnId??turnMarkers?.get(turn)?.turnId??''
   const idx=indexDecisionStages(identity&&id?JSON.stringify([identity,id,turn]):'',rows.map(p=>decisionIndexItem(p,stageKind(p))),previous.current.get(turn))
   return {turn,rows,idx}
  })
  return entries
 },[identity,phases,turnMarkers])
 React.useLayoutEffect(()=>{previous.current=new Map(indexed.slice(-STAGE_TURN_CACHE_LIMIT).map(x=>[x.turn,x.idx]))},[indexed])
 if(!phases.length)return null
  const unitRow=(p:MapPhase,foldReading=false)=>{
   const first=p.members[0],stage=projectStage(p,lang,lines,snapshot),line=stage?.headline??phaseName(p,lang),result=first.node.displayStage?(first.stageTitle?first.node.stageCaption?.[lang]:undefined):(stage?.detail??phaseOutcome(first,lang))
   const callSet=first.receipts??[],label=attempts?.get(first.node.id),node=first.node
   const confirmedDecision=node.role==='ruled_out'&&node.isAi
   const caption=node.incidentBatch?say(lang,'排查记录','Troubleshooting'):label==='first'?say(lang,'先前的测试','Earlier test'):label==='later'?say(lang,'随后一次测试','Later test'):first.primary.category==='subagent'?say(lang,'分工','Delegation'):confirmedDecision?say(lang,'已排除的方案','AI classification: ruled-out path'):node.role==='detour'&&node.isAi?say(lang,'绕行','AI classification: detour'):node.isBranch&&node.isAi?say(lang,'分支','AI classification: branch'):first.primary.priority==='error'?say(lang,'遇到问题','Problem recorded'):first.primary.priority==='waiting'?say(lang,'等待回复','Waiting for a response'):first.primary.category==='edit'?say(lang,'修改','Change'):first.primary.category==='test'?say(lang,'验证','Verification'):undefined
   const mixedAgent=first.primary.category==='subagent'&&mixedChildReceipts(callSet,first.atomic?.partial??true)
   const branch=first.delegated;const showMembers=!!branch||mixedAgent||!!first.crossSteps
   const rank=(r:StageReceipt)=>r.outcome.code==='approval-request'?0:r.state==='waiting'?1:r.state==='failed'?2:3
   const memberLabel=(r:StageReceipt)=>{
    const line=meaningText(r.outcome,lang)
    // Same-name child jobs already receive a neutral ordinal from the shared
    // facts layer. Do not repeat it or put a made-up name in quotation marks.
    if((!branch&&first.primary.category!=='subagent')||r.outcome.source!=='fact'||!['branch-return','branch-awaiting-reply'].includes(r.outcome.code))return line
    return lang==='zh'?line.replace(/「(第 [1-9]\d* 项子任务)」/gu,'$1'):line.replace(/“(Branch [1-9]\d*)”/gu,'$1')
   }
   const displayedMembers=branch?branch.receipts:first.crossSteps?[...callSet].sort((a,b)=>rank(a)-rank(b)):callSet
   const memberProof=(r:StageReceipt,key:string)=><li key={key} data-stage-child={r.state}>{onReceipt?<button className="dsv-phase-jump" type="button" aria-label={memberLabel(r)+' '+say(lang,'查看这项记录','View this record')} onClick={()=>onReceipt(r.owner,{toolCallId:r.call,...(r.state==='waiting'?{}:{evidenceRole:r.state==='failed'?'error' as const:'receipt' as const}),evidenceToolCallIds:[r.call]})}>{memberLabel(r)}</button>:memberLabel(r)}</li>
   const hasStory=lang==='zh'&&stage?.source==='fact'&&!branch&&!mixedAgent&&!node.isBranch&&
    (stage.kind==='change'||stage.kind==='materials'||stage.kind==='issue')&&
    (stage.headline.startsWith('更新')||stage.headline.startsWith('调取')||stage.detail?.startsWith('调取')||stage.detail?.startsWith('检查工作环境'))
   const readingTitle=!p.critical&&!branch&&!mixedAgent&&!confirmedDecision&&stage?.source!=='model-reading'&&stage?.source!=='public-note'&&stage?.source!=='local-evidence'
    ?coveredReadingTitle(p.members,lang,level):undefined
   const displayTitle=first.stageTitle??(node.displayStage&&node.stageCaption?node.stageCaption[lang]:undefined)
   const firstTitle=displayTitle??readingTitle??(branch||mixedAgent
     ?childStatusSummary(displayedMembers,lang)??say(lang,'查看子任务进展','Review subtask progress')
     :line)
   const visibleMembers=displayedMembers.filter(r=>!!branch||memberLabel(r)!==firstTitle)
   const routineGroups=!branch&&!mixedAgent&&!node.isBranch&&level!=='low'&&!first.atomic?.partial
     ?routineReceiptGroups(first.atomic?.rows??[],displayedMembers,lang):[]
   const repeated=showMembers&&routineGroups.length===1&&!!routineGroups[0].label
   const routineFold=showMembers&&!repeated&&routineGroups.some(g=>!!g.label)
   const simpleRoutine=!showMembers?routineGroups.flatMap(g=>g.label?[g.label]:[]).slice(0,2).join(' · '):undefined
   const foldMembers=(hasStory||repeated)&&showMembers&&displayedMembers.length>1&&!displayedMembers.some(r=>r.state==='waiting'||r.state==='failed'||r.outcome.code==='approval-request')
   const stageRecordCount=callSet.length>0
   const noSpecific=first.primary.category==='unspecified'&&!first.primary.memberCount
   if(noSpecific&&!p.critical&&!confirmedDecision)return <details className="dsv-phase-more" key={p.key}><summary>{say(lang,'其他步骤记录','Other action record')}</summary><button className="dsv-phase-jump dsv-btn" type="button" onClick={()=>onNode(node.id)}>{say(lang,'查看当时的步骤','View recorded step')}</button></details>
   return <div className="dsv-p025-point" key={p.key} data-p028-path={confirmedDecision?'excluded':node.role==='detour'&&node.isAi?'detour':branch||mixedAgent?'delegated':stage?.relations.some(r=>r.type==='recovery')?'recovery':undefined} data-p027-decision-stage={stage?.kind??'action'} data-p027-stage-source={first.stageTitle||readingTitle?'model-reading':displayTitle?'fact':stage?.source} data-map-landmark={label??first.primary.category} data-phase-priority={first.primary.priority}>
    <button className={'dsv-phase-one dsv-phase-jump'+(p.critical?' is-priority':'')} type="button" onClick={()=>onNode(node.id)} aria-pressed={selectedNode===node.id} data-stage-target={node.id} data-phase-priority={first.primary.priority}>
     {(first.stageTitle||caption||branch||stage?.source==='local-evidence'||stage?.source==='public-note'||stage?.source==='model-reading')?<small className="dsv-p025-kicker">{first.stageTitle?say(lang,'AI 解读','AI reading'):stage?.source==='local-evidence'?say(lang,'根据记录整理','From the records'):stage?.source==='public-note'?say(lang,'已知信息','Public statement'):stage?.source==='model-reading'?say(lang,'AI 解读','AI reading'):branch?say(lang,'分工进展','Delegated work'):caption}</small>:null}
     <strong>{readingTitle?'AI 解读 · ':''}{firstTitle}</strong>
     {!showMembers&&result&&!(lang==='zh'&&!p.critical&&first.primary.outcome?.code==='read-confirmed'&&repeatedRead(firstTitle,result))&&result!==firstTitle&&result!==line&&((level!=='extreme')||p.critical)?<small data-p027-detail-source={stage?.basis.find(b=>b.text===result)?.source}>{stage?.basis.find(b=>b.text===result)?.source==='public-note'?say(lang,'已知信息：','As reported: '):stage?.basis.find(b=>b.text===result)?.source==='model-reading'?say(lang,'AI 解读：','AI reading: '):''}{result}</small>:null}
    </button>
    {stage?.relations.filter(r=>r.type!=='sequence'&&r.label!==line&&r.label!==result).map((r,i)=><small className="dsv-p027-bound-relation" key={i} data-p027-relation={r.type}>{r.label}</small>)}
    {foldMembers?<details className="dsv-p025-receipts" data-f8-steps=""><summary>{repeated?routineGroups[0].label:say(lang,'查看这一步的 '+displayedMembers.length+' 条记录','View '+displayedMembers.length+' records')}</summary><ul className="dsv-map-p025-receipts">{displayedMembers.map(r=>memberProof(r,r.call))}</ul></details>:showMembers?<ul data-p028-branches={branch||mixedAgent?"":undefined} className="dsv-map-p025-receipts">{routineFold?routineGroups.map(g=>g.label?<li key={g.receipts[0].call}><details className="dsv-p025-receipts"><summary>{g.label}</summary><ul className="dsv-map-p025-receipts">{g.receipts.map(r=>memberProof(r,r.call))}</ul></details></li>:g.receipts.map(r=>memberProof(r,r.call))):visibleMembers.map(r=>memberProof(r,r.call))}</ul>:null}
    {foldReading?<details className="dsv-p025-receipts" data-earlier-reading=""><summary>{say(lang,'查看当时的解读','Earlier interpretation')}</summary><AcceptedMapText readings={p.members} lang={lang} level={level} onEvidence={onReceipt}/></details>:<AcceptedMapText readings={p.members} lang={lang} level={level} onEvidence={onReceipt}/>}
    {stageRecordCount&&onReceipt&&(!showMembers||branch&&branch.receipts.length<callSet.length)?<details className="dsv-p025-receipts" data-p027-stage-expand=""><summary>{simpleRoutine?simpleRoutine+' · ':''}{say(lang,'展开相关步骤','View stage details')}</summary><ol className="dsv-map-p025-receipts">{callSet.filter(r=>!showMembers||!displayedMembers.some(v=>v.call===r.call)).map(r=>memberProof(r,'all:'+r.call))}</ol>{first.atomic?.partial?<small>{say(lang,'这里只列出部分操作。其余记录保留在对应步骤内。','Only some actions are listed here. Open the step for other records.')}</small>:null}</details>:null}
   </div>
  }
  const row=(p:MapPhase)=>{
   if(p.members.length===1)return unitRow(p)
   const heading=!p.critical?coveredReadingTitle(p.members,lang,level):undefined
   return <React.Fragment key={p.key}><details className="dsv-phase-one is-routine" data-phase-count={p.members.length}><summary><strong>{heading?'AI 解读 · '+heading:phaseName(p,lang)}</strong><small>{say(lang,'查看详细经过','View details')}</small></summary><ol>{p.members.map(m=><li key={m.node.id}><button type="button" className="dsv-phase-jump" aria-pressed={selectedNode===m.node.id} onClick={()=>onNode(m.node.id)}>{title(m,lang)||say(lang,'查看步骤','View action')}</button></li>)}</ol></details><AcceptedMapText readings={p.members} lang={lang} level={level} onEvidence={onReceipt}/></React.Fragment>
  }
 const episode=(rows:MapPhase[],index:StageIndex,trail?:React.ReactNode)=>{
  // The bounded index cannot hide known errors or waits.
  const front=new Set([...index.front,...rows.flatMap((p,i)=>stageKind(p)==='waiting'||stageKind(p)==='issue'||(level!=='extreme'&&p.members.some(m=>m.accepted?.length))?[i]:[])]),out:React.ReactNode[]=[]
  // A compact run of revisions interleaved with picture requests makes
  // sense in sequence. Do not hide every other edit behind generic gaps.
  if(lang==='zh'&&rows.length<=24&&level!=='extreme'&&rows.some(p=>p.members.some(m=>m.members.some(a=>a.outcome?.text==='读图已返回，结果未核实')))){
   rows.forEach((p,i)=>{
    if(p.members.some(m=>m.members.some(a=>a.outcome?.code==='files-confirmed'||a.outcome?.text==='读图已返回，结果未核实')||
      m.receipts?.some(r=>r.outcome.code==='files-confirmed'||r.outcome.text==='读图已返回，结果未核实')))front.add(i)
   })
  }
  // On compact maps older paragraphs can hide the new decision. Reuse
  // the existing disclosure for earlier routine work in this turn only.
  // Never defer exceptions, explicit decisions, branches or a selected row.
  const acceptedRows=rows.flatMap((p,i)=>p.members.some(m=>m.accepted?.length)?[i]:[])
  const newest=acceptedRows.at(-1)??-1
  // The independent source quote belongs only to the current turn. With
  // no accepted reading there is nothing to compare/fold against, and old
  // turns never own the current quote. Derive it at most once in this render;
  // MapStageTrail independently admits the actual visible source.
  const quote=trail&&snapshot&&level==='high'&&rows[0]?.turn===snapshot.journey.turns.at(-1)?.turnIndex&&
    acceptedRows.length>0&&(acceptedRows.length===2||!lines.length)?mapTurnQuote(snapshot,Date.now()):undefined
  const compactPair=acceptedRows.length===2&&!!quote&&rows.length>=2
  const compress=level==='high'&&(acceptedRows.length>=3||compactPair)&&newest===rows.length-1&&
    (compactPair||rows.slice(0,newest).some(p=>p.members.some(m=>m.accepted?.some(a=>a.text.length>=50))))
  if(compress&&!compactPair)for(let i=0;i<newest;i++){
   const p=rows[i],kind=stageKind(p)
   if((kind==='other'||kind==='change')&&!p.critical&&p.members.every(m=>
      !m.critical&&!m.delegated&&!m.node.isBranch&&!m.node.childrenIds.length&&m.node.id!==selectedNode&&
      m.receipts?.every(r=>r.state!=='waiting'&&r.state!=='failed'&&r.outcome.code!=='approval-request')!==false))front.delete(i)
  }
  // Preserve reading order of the actual staged records. The separately
  // attributed turn note follows the first consequential record, before
  // the long tail of routine detail. It is not owned by that action.
  // A turn-level note must not look like a consequence of the earliest failure.
  const foldedQuote=!lines.length&&quote?.earlier&&rows.some(p=>p.members.some(m=>m.accepted?.some(a=>
    a.turnIndex===rows[0].turn&&a.coveredSeq>=Number(quote.ref.eventSeq)&&overlapsNumbers(quote.text,a.text))))
  if(trail)out.push(<React.Fragment key={'turn-note:'+rows[0].turn}>{foldedQuote?<details className="dsv-p025-receipts"><summary>{say(lang,'查看当时的说明及出处','View the earlier update and source')}</summary>{trail}</details>:trail}</React.Fragment>)
  for(let i=0;i<rows.length;){
   if(front.has(i)){
     const n=i++,p=rows[n],m=p.members[0]
     const foldReading=compress&&(!compactPair||!foldedQuote)&&n<newest&&p.members.length===1&&!!m.accepted?.length&&!m.node.isBranch&&
       !m.delegated&&!m.node.hasHistoricalError&&!m.node.waitingUser&&m.node.id!==selectedNode&&
       !['issue','decision','waiting','parallel'].includes(stageKind(p))
     out.push(foldReading?unitRow(p,true):row(p))
     continue}
   let j=i+1;while(j<rows.length&&!front.has(j))j++
   const group=rows.slice(i,j),kinds=new Set(group.map(stageKind)),n=group.length
   const why=kinds.has('waiting')?say(lang,'，含等待事项',' · includes waits'):kinds.has('issue')?say(lang,'，含问题记录',' · includes problems'):kinds.has('decision')?say(lang,'，含方案取舍',' · includes decisions'):''
   out.push(<MapDeferredStages key={rows[i].key} count={n} summary={say(lang,compress?(n===1?'展开第 '+(i+1)+' 阶段':'此前 '+n+' 个阶段 · 展开查看'):'展开另外 '+n+' 个阶段','Show '+n+' more '+(n===1?'stage':'stages'))+why}>{()=>group.map(row)}</MapDeferredStages>);i=j
  }
  return out
 }
 return <section className="dsv-phase-reader dsv-p025-path" data-phase-reader="" aria-label={say(lang,'执行时间线','Process outline')}><div className="dsv-phase-heading"><strong>{say(lang,'执行时间线','Process outline')}</strong><small>{say(lang,'按发生顺序','In time order')}</small></div>
   {indexed.map(({turn,rows,idx})=>{const m=turnMarkers?.get(turn)
     const route=lang==='zh'&&level!=='extreme'&&snapshot&&!m&&!turnContext?.has(turn)&&rows.length<=32&&
      rows.every(p=>p.members.every(r=>!r.node.isBranch&&!r.delegated&&!r.accepted?.length))?
       revisionPath(turn,rows.flatMap(p=>p.members.flatMap(r=>r.atomic?.rows??r.members)),snapshot.journey):''
     return <div key={turn} data-phase-turn={turn} data-map-stage-reused={idx.reused} data-map-stage-rebuilt={idx.computed}>
     <div className="dsv-phase-heading" style={{marginBlockStart:8}}><strong>{say(lang,'第 '+turn+' 轮','Turn '+turn)}</strong>{m?<strong data-phase-turn-status={m.kind} style={{fontSize:12,color:'var(--dsv-err)',overflowWrap:'anywhere'}}>{say(lang,m.text,m.textEn)}</strong>:null}</div>
     {route?<div data-revision-path="" style={{fontSize:'0.95em',lineHeight:1.6,marginBlock:'4px 8px',overflowWrap:'anywhere'}}>{route}</div>:null}
     {turnContext?.has(turn)?<small className="dsv-p025-kicker" data-map-goal-marker={turnContext.get(turn)}>{turnContext.get(turn)==='repeated-request'?say(lang,'本轮再次出现先前的同一句要求，要单独核对本轮的结果。','An earlier request was repeated. Check this turn’s own result.'):turnContext.get(turn)==='updated-request'?say(lang,'本轮中途追加了要求。','A new request was added during this turn.'):say(lang,'AI 将此轮归为新话题','AI classified this as a new topic')}</small>:null}
     {(()=>{const batch=readBatch(rows),trail=renderTrail?.(turn);return batch&&level!=='low'?<><MaterialTurn batch={batch} lang={lang} turn={turn} snapshot={snapshot} level={level} onReceipt={onReceipt} onNode={onNode}/><AcceptedMapText readings={rows.flatMap(p=>p.members)} lang={lang} level={level} onEvidence={onReceipt}/>{trail}</>:rows.length?episode(rows,idx,trail):trail})()}
   </div>})}
  </section>
}
export function ReadingDetail({reading,snapshot,lang,grant,onEvidence,recordsOnly=false}:{recordsOnly?:boolean;reading?:MapReading;snapshot:SnapshotResponse;lang:MapLang;grant?:CommandGrant;onEvidence?:(id:string,o?:EvidenceOpenOptions)=>void}){
 if(!reading)return null
 const jr=snapshot.journey,ts=jr.turns.filter(x=>x.turnIndex===reading.node.turnIndex);if(ts.length!==1)return null
 const tr=ts[0]
 const one=(line:MeaningText|undefined,label:string)=>{
  if(!line)return null;const r=line.ref
  return <div className="dsv-meaning-line"><dt>{label}</dt><dd>{meaningText(line,lang)}{line.source==='model-reading'?<small>{say(lang,'AI 对公开依据的解读','AI reading of public evidence')}</small>:null}
   {r.unitId&&r.callIds?.length===1?(()=>{const owners=tr.units.flatMap(u=>(u.tools??[]).filter(v=>v.toolCallId===r.callIds![0]).map(t=>({u,t})));if(owners.length!==1||owners[0].u.unitId!==r.unitId||owners[0].t.turnId!==r.turnId||owners[0].t.sessionId!==jr.sessionId)return null;const t=owners[0].t,rc=t.commandReceipt;return <details className="dsv-meaning-proof" data-owning-receipt={t.toolCallId}><summary>{say(lang,'核对公开回执','Check public receipt')}</summary><span>{say(lang,'第 '+tr.turnIndex+' 轮 · ','Turn '+tr.turnIndex+' · ')}{t.endedAt===undefined?say(lang,'未记录返回时间','No return recorded'):say(lang,'已记录工具返回','Tool return recorded')}{Number.isSafeInteger(rc?.exitCode)?say(lang,' · 退出码 ',' · Exit code ')+rc!.exitCode:''}{Number.isSafeInteger(rc?.failed)?say(lang,' · 报告失败 ',' · Reported failing ')+rc!.failed:''}{Number.isSafeInteger(rc?.passed)?say(lang,' · 报告通过 ',' · Reported passing ')+rc!.passed:''}</span></details>})():null}</dd></div>
 }
 return <details className="dsv-meaning-detail" data-action-meaning-detail=""><summary>{say(lang,'查看步骤经过与依据','Action details and evidence')}</summary>
 {!recordsOnly?<AcceptedMapText readings={[reading]} lang={lang} level="low" onEvidence={onEvidence}/>:null}
 {!recordsOnly&&reading.receipts&&reading.receipts.length>1&&onEvidence?<ul className="dsv-map-p025-receipts" aria-label={say(lang,'各项步骤的公开记录','Individual action records')}>{reading.receipts.map(r=><li key={r.call}><button type="button" onClick={()=>onEvidence(r.owner,{toolCallId:r.call,...(r.state==='waiting'?{}:{evidenceRole:r.state==='failed'?'error' as const:'receipt' as const}),evidenceToolCallIds:[r.call]})}>{meaningText(r.outcome,lang)}</button></li>)}</ul>:null}
 {reading.members.map(m=>{const us=tr.units.filter(u=>u.unitId===m.unitId&&u.sessionId===jr.sessionId&&u.turnId===tr.turnId);if(us.length!==1)return null;const commands=(us[0].tools??[]).filter(x=>m.callIds.includes(x.toolCallId)&&tr.units.flatMap(u=>(u.tools??[]).filter(v=>v.toolCallId===x.toolCallId)).length===1&&/^(?:bash|ops_bash|pwsh|shell|exec)$/iu.test(x.toolName)&&Number.isSafeInteger(x.seq)&&x.seq>0)
 return <div key={m.unitId} className="dsv-meaning-member">{!recordsOnly?<dl>{one(m.action,say(lang,'做了什么','Action'))}{one(m.purpose,say(lang,'当时的用意','Publicly stated purpose'))}{!reading.testPair&&one(m.outcome,m.outcome?.certainty==='pending'?say(lang,'尚待确认','Not yet confirmed'):say(lang,'记录到的结果','Recorded outcome'))}{one(m.reported,say(lang,'当时的说明','As reported'))}</dl>:null}
  {reading.testPair?.unitId===m.unitId?<ol data-map-test-attempts="" aria-label={say(lang,'两次测试的公开记录','Public records of both test attempts')}>{reading.testPair.attempts.map((a,i)=><li key={a.callId} data-attempt-call={a.callId}>
   <strong>{i===0?say(lang,'第一次测试','First test'):reading.testPair?.linkedRetry?say(lang,'重试','Retry'):say(lang,'后一次测试','Later test')}</strong>{lang==='en'?': ':'：'}{attemptText(a,lang)}
   <details className="dsv-meaning-proof" data-attempt-receipt=""><summary>{say(lang,'核对本次操作结果','Check this attempt’s receipt')}</summary><span>{a.status==='pending'?say(lang,'尚无返回记录','No return recorded'):say(lang,'已收到本次工具返回','This call returned')}{a.exitCode!==undefined?say(lang,' · 退出码 ',' · Exit code ')+a.exitCode:''}</span></details>
   {a.hasCommand?<CommandDisclosure scope={{sessionId:jr.sessionId,turnId:tr.turnId,unitId:m.unitId,callId:a.callId,seq:a.seq}} lang={lang} grant={grant}/>:null}</li>)}</ol>:commands.map(x=><div key={x.toolCallId} className="dsv-story-command"><span dir="auto">{x.commandLabel||x.actionLabelZh} · #{x.seq}</span><CommandDisclosure scope={{sessionId:jr.sessionId,turnId:tr.turnId,unitId:m.unitId,callId:x.toolCallId,seq:x.seq}} lang={lang} grant={grant}/></div>)}</div>})}</details>
}
