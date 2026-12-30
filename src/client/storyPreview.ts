import {taskOutline} from '../core/story/taskOutline.ts'
import * as React from 'react'
import {BUILD_ID} from '../core/buildIdentity.ts'
import {STORY_READING_DEV} from '../core/story/flag.ts'
import type {SnapshotResponse} from '../core/types.ts'
import {indexStory} from '../core/story/stages.ts'
import {readStory,reconcileReadings, type StoryLine, type StorySourceRef} from '../core/story/reading.ts'
import {readReviewedStory} from '../core/story/author.ts'
import {acceptedStageLinks} from './acceptedStageLinks.ts'
import {acceptedUnitReadings} from './acceptedUnitReading.ts'
import {recapEvidenceResolver} from './returnEvidence.ts'
import {currentMapRequest} from './mapTurnRequest.ts'
import {currentReadingCommit,useLiveReadingGrant} from './useLiveReadingGrant.ts'
import {savedStoryLines,decisionGoalDeadline,storyViewDeadline,subscribeStoryView,getAuthenticatedStoryNotes,storyStructureDeadline,getAuthenticatedStoryStructure,subscribeStoryStructure} from '../core/summarizer/semanticRequest.ts'
import {completeCurrentPublicReport} from '../core/localProgress.ts'
import {safeReportedText,taskBriefForJourney} from '../core/taskBrief.ts'
import {publicReplyText} from '../core/publicReceiptScope.ts'
import {completionOutcomeSummary} from '../core/liveView.ts'
import {containsPrivateTargetText,containsPrivatePlaceholder} from '../core/privateTarget.ts'
import {proseLooksInternalLeak} from '../core/summarizer/narrative.ts'
import {useMapModelHold} from './components/FishboneMeaning.tsx'

type Lang='zh'|'en'
export const storyReadingEnabled=()=>STORY_READING_DEV

function project(s:SnapshotResponse,visible:boolean,lang:Lang,turnId:string|undefined,now:number,prose:boolean,model:boolean,proofNotes=false,structure=false){
 const j=s.journey,t=turnId?j.turns.find(t=>t.turnId===turnId):j.turns.at(-1)
 if(!visible||!t||j.turns.filter(v=>v.turnId===t.turnId||v.turnIndex===t.turnIndex).length!==1)return
 const latest=t===j.turns.at(-1),cu=latest?j.catchUp:undefined
 const p=s.preferences,allowed=prose&&latest&&Number.isFinite(now)&&s.hostBuildId===BUILD_ID&&s.panelActive===true&&
   !s.hostCapabilityWarning&&p.firstRunNoticeAck&&!p.paused&&!p.factsOnly&&
   storyViewDeadline(s)!==undefined
 const modelAllowed=allowed&&model&&!p.factsOnly&&
   (p.aiParticipation==='smart'||p.aiParticipation==='full')&&
   !(s.routePauses??(s.routePause?[s.routePause]:[])).some(row=>row.protocol==='summary'&&row.paused)
 const evidence=structure?getAuthenticatedStoryStructure(s):allowed?s.storyEvidence:undefined,joins=modelAllowed&&!cu?acceptedStageLinks(s,true,now):undefined
 const index=indexStory(j,t.turnId,{evidence,joins})
 if(!index)return
 const files=new Map<string,{paths:Set<string>;refs:Array<{unitId:string;seq:number;callId:string}>}>()
 const lines:StoryLine[]=[],resolve=recapEvidenceResolver(j)
 const active=latest&&j.turnActive===true&&!t.endRecorded&&t.endedAt===undefined
 const closed=!!t.endRecorded&&Number.isFinite(t.endedAt)&&!active
 const facts=taskBriefForJourney(j,{turnId:t.turnId,factsOnly:true})
 // Business-relevant receipt *types*, not text classification. A write or an
 // exit alone never means a design was delivered or a test case passed.
 const calls=new Map(t.units.flatMap(u=>(u.tools??[]).map(call=>[call.toolCallId,call] as const)))
 for(const b of [...facts.progress,...facts.review]){
  const ref=b.ref,id=ref.callIds?.length===1?ref.callIds[0]:undefined,c=id?calls.get(id):undefined
  if(!id||!c||!ref.unitId||!resolve(ref,id)||!Number.isSafeInteger(c.resultSeq))continue
  const seq=c.resultSeq!,n=c.commandReceipt?.passed,k=c.commandReceipt?.failed
  let text:string|undefined,kind:StoryLine['kind']='result'
  if(b.code==='test-reported-pass'&&Number.isSafeInteger(n)&&n!>0)text=lang==='zh'?'这次测试有 '+n+' 项通过。':n+' tests passed in this run.'
  if(b.code==='test-failed'){kind='finding';text=lang==='zh'?(Number.isSafeInteger(k)&&k!>0?'这次测试有 '+k+' 项失败。':'这次测试报告了失败用例。'):(Number.isSafeInteger(k)&&k!>0?k+' tests failed in this run.':'The run reported a failing test.')}
  if(b.code==='branch-return')text=lang==='zh'?b.text.replace(/ 已返回回执$/u,'已回复。'):b.textEn.replace(/ returned a receipt$/u,' replied.')
  if(b.code==='files-confirmed'&&c.confirmedEditedPaths?.length){
   const stage=index.byUnit.get(ref.unitId)
   if(stage&&(stage.relation==='purpose'||stage.unitIds.length===1)){
    const f=files.get(stage.id)??{paths:new Set<string>(),refs:[]}
    for(const target of c.confirmedEditedPaths)f.paths.add(target)
    f.refs.push({unitId:ref.unitId,seq,callId:id});files.set(stage.id,f)
   }
  }
  if(!text)continue
  const test=b.code==='test-failed'||b.code==='test-reported-pass'
  const old=test&&b.code==='test-reported-pass'?facts.progress.filter(r=>r.code==='linked-recovery'&&r.ref.unitId&&r.ref.callIds?.length===1&&r.related?.some(v=>v.unitId===ref.unitId&&v.callIds?.includes(id))):[]
  const claim=(unit:string,call:string)=>JSON.stringify([j.sessionId,t.turnId,unit,call,'test'])
  lines.push({kind,origin:'fact',text,unitIds:[ref.unitId],seq,sourceRefs:[{unitId:ref.unitId,seq,callId:id}],
    ...(test?{outcomeRole:'verification',claimId:claim(ref.unitId,id),supersedes:old.map(r=>claim(r.ref.unitId!,r.ref.callIds![0]!))}:{supporting:true})})
 }
 for(const f of files.values()){
  const n=f.paths.size,seq=Math.max(...f.refs.map(r=>r.seq)),unitIds=[...new Set(f.refs.map(r=>r.unitId))]
  lines.push({kind:'result',origin:'fact',supporting:true,text:lang==='zh'?'已写入 '+n+' 份文件。':n===1?'Updated one file.':'Updated '+n+' files.',unitIds,seq,sourceRefs:f.refs})
 }
 const currentBlockerRefs:StorySourceRef[]=[]
 if(active&&s.panelActive===true&&!s.hostCapabilityWarning&&s.serverNow<=now+2000&&now-s.serverNow<=5000)for(const b of facts.intervention){
  if(b.code!=='approval-request'&&b.code!=='question-request')continue
  const r=b.ref,id=r.callIds?.length===1?r.callIds[0]:undefined,c=id?calls.get(id):undefined
  if(!r.unitId||!id||!c||c.endedAt!==undefined||!resolve(r,id))continue
  const ref={unitId:r.unitId,seq:c.seq,callId:id};currentBlockerRefs.push(ref)
  lines.push({kind:'blocker',origin:'fact',unitIds:[r.unitId],sourceRefs:[ref],stateRef:ref,
    seq:c.seq,text:lang==='zh'?b.text:b.textEn})
 }
 // Live progress follows this authenticated snapshot, not the unread cursor.
 // readStory enforces the separate, exact window for changes below.
 const g=t.publicUserGoal,cutoff=j.latestSeq
 const scopedGoal=allowed&&g&&g.sessionId===j.sessionId&&g.turnId===t.turnId&&g.seq===index.currentGoal&&g.seq>0&&g.seq<=cutoff
 const goal=scopedGoal?currentMapRequest(j,[t]):undefined
 const addPublic=(text:string,eventSeq:number,kind:'goal'|'progress'|'reply')=>{
  lines.push({kind:kind==='goal'?'purpose':'context',origin:'reported',text,unitIds:[],seq:eventSeq,
   turnSource:{turnId:t.turnId,turnIndex:t.turnIndex,goalSeq:index.currentGoal,eventSeq,kind}})
 }
 // For an ordinary active goal retain its separate native proof. An unread
 // window is bounded by the same current ticket and its exact from/to.
 if(goal&&g&&(!active||(cu?g.seq<=cu.toSeq:decisionGoalDeadline(s)!==undefined)))addPublic(goal.text,g.seq,'goal')
 if(scopedGoal&&active)for(const n of getAuthenticatedStoryNotes(s)){
  if(n.sessionId===j.sessionId&&n.turnId===t.turnId&&n.goalSeq===index.currentGoal&&n.seq<=cutoff)
    addPublic(n.text,n.seq,'progress')
 }
 const f=t.finalAnswer,d=f?.outcome,seq=f?.seq
 if(scopedGoal&&g&&f&&seq!==undefined&&Number.isSafeInteger(seq)&&seq>g.seq&&seq<=cutoff&&
    d?.truncated===false&&d.omittedChars===0&&typeof d.text==='string'&&Array.from(d.text).length===d.totalChars&&Array.from(d.text.replace(/\s+/gu,' ').trim()).length===f.chars){
  const reply=closed&&f.present===true&&f.turnStatus==='completed'
  // The native final-answer digest has already passed the public append
  // admission. Never take its opening sentence, trust a cropped digest, or
  // borrow the final answer from a different owner/timeline.
  const closedText=reply?completionOutcomeSummary(t,{factsOnly:p.factsOnly,paused:p.paused,fallbackStatus:j.activeStatus})?.reply.text:undefined
  const statement=closedText&&closedText===d.text&&publicReplyText(closedText)===closedText&&!containsPrivateTargetText(closedText)&&
    !containsPrivatePlaceholder(closedText)&&!proseLooksInternalLeak(closedText)&&Array.from(closedText).length===d.totalChars?closedText:
    active&&!f.present?(safeReportedText(t,cutoff)||completeCurrentPublicReport(j,t)):''
  if(statement&&statement===d.text&&!lines.some(l=>l.seq===seq&&l.text===statement))addPublic(statement,seq,reply?'reply':'progress')
 }
 // The host already checked the route, session and original event prefix.
 // Keep the short display lease even when restoring without a model request.
 let saved:readonly StoryLine[]=[]
 if(prose&&s.hostBuildId===BUILD_ID&&p.firstRunNoticeAck&&!p.factsOnly&&!p.paused&&
   s.panelActive&&['smart','full'].includes(p.aiParticipation??'')){
   saved=savedStoryLines(s,t.turnId)
 }
 if(modelAllowed){
  // Retain strong provenance requirements on legacy prose. There is no
  // material-version witness for historical unit.ai: do not relax its cutoff
  // or credit it as a new finding in an unread interval.
  if(!cu)for(const r of acceptedUnitReadings(s,t.turnId,now)){
   const seq=index.span.get(r.unitId)?.[1]
   if(seq===undefined||!resolve({turnId:r.turnId,turnIndex:r.turnIndex,unitId:r.unitId,callIds:r.callIds}))continue
   lines.push({kind:'context',origin:'model',seq,unitIds:[r.unitId],text:r.text})
  }
  // Author wire receipts bind to the host's source-only stage index. Accepted
  // navigation joins may differ; display still locates each returned exact ref.
  const wireIndex=joins?.size?indexStory(j,t.turnId,{evidence}):index
  if(wireIndex)saved=reconcileReadings(saved,readReviewedStory(s,wireIndex,now))
 }
 lines.push(...saved)
 const reading=readStory(index,lines,{active,completed:closed,after:cu?.fromSeq,through:cu?.toSeq??cutoff,currentBlockerRefs})
 return taskOutline(index,reading,t,lang==='en',p.aiParticipation==='smart')
}

export function projectSavedStory(s:SnapshotResponse,lang:Lang,turnId:string,structure:boolean){
 return project(s,true,lang,turnId,Date.now(),true,false,false,structure)
}

/** Pure facts-only view; history may use this in a loop, with no subscriptions. */
export function projectStory(s:SnapshotResponse,visible:boolean,lang:Lang,turnId?:string,now=Date.now(),readStructure=false){
 return project(s,visible,lang,turnId,now,false,false,false,readStructure)
}
export function previewExistingStory(s:SnapshotResponse,visible:boolean,now=Date.now()){
 return projectStory(s,visible,'zh',undefined,now)
}

/** Non-text grouping proof, deliberately independent from prose participation. */
export function useStoryStructure(s:SnapshotResponse,visible:boolean):boolean{
 const [,refresh]=React.useState(0),commit=currentReadingCommit()
 const deadline=STORY_READING_DEV&&visible&&!!commit&&typeof document!=='undefined'&&document.visibilityState!=='hidden'?storyStructureDeadline(s):undefined
 React.useLayoutEffect(()=>{
  if(deadline===undefined||!commit)return
  let active=true,installing=true,timer:ReturnType<typeof setTimeout>|undefined
  const lose=()=>{if(!active)return;active=false;if(timer!==undefined)clearTimeout(timer)
   const update=()=>refresh(v=>v+1);if(installing)update();else commit(update)}
  const stop=subscribeStoryStructure(s,lose)
  if(active)timer=setTimeout(lose,Math.max(0,Math.ceil(deadline-performance.now())))
  installing=false;return ()=>{active=false;if(timer!==undefined)clearTimeout(timer);stop()}
 },[s,deadline,commit])
 return deadline!==undefined
}
/** No network calls. A verified source disappears synchronously on abort,
 * hidden/pagehide or deadline. A copied/clipped/held snapshot only has facts. */
export function useStoryPreview(s:SnapshotResponse,visible:boolean,lang:Lang,turnId?:string){
 const [,rerender]=React.useState(0),commit=currentReadingCommit()
 const hasNoteGrant=useLiveReadingGrant(s.journey),structure=useStoryStructure(s,visible)
 const modelHold=useMapModelHold(STORY_READING_DEV&&visible?s:null)
 const requireView=STORY_READING_DEV&&visible&&typeof document!=='undefined'&&document.visibilityState!=='hidden'&&!!commit
 const deadline=requireView?storyViewDeadline(s):undefined
 React.useLayoutEffect(()=>{
  if(deadline===undefined||!commit)return
  let active=true,installing=true,timer:ReturnType<typeof setTimeout>|undefined
  const lose=()=>{if(!active)return;active=false;if(timer!==undefined)clearTimeout(timer)
   const refresh=()=>rerender(v=>v+1);if(installing)refresh();else commit(refresh)}
  const stop=subscribeStoryView(s,lose)
  if(active)timer=setTimeout(lose,Math.max(0,Math.ceil(deadline-performance.now())))
  installing=false;return ()=>{active=false;if(timer!==undefined)clearTimeout(timer);stop()}
 },[s,deadline,commit])
 return React.useMemo(()=>STORY_READING_DEV&&visible?project(s,true,lang,turnId,Date.now(),deadline!==undefined,!modelHold,hasNoteGrant,structure):undefined,
   [s,visible,lang,turnId,deadline,modelHold,hasNoteGrant,structure])
}
