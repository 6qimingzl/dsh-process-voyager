import type {OutlineEntry} from '../core/story/taskOutline.ts'
import * as React from 'react'
import {getAuthenticatedStoryNotes} from '../core/summarizer/semanticRequest.ts'
import {activityHeading} from '../core/story/activity.ts'
import {operationStateLabel,operationRecordIndex,projectStoryOperations,type OperationRecordIndex} from '../core/story/operationRecords.ts'
import type {SnapshotResponse,TurnJourney} from '../core/types.ts'
import {type StoryIndex, type StoryCall} from '../core/story/stages.ts'
import {fullLead,relatedSteps,stageRouteLead,type Chapter,type Reading,type StoryLine} from '../core/story/reading.ts'
import type {FishboneNode} from '../core/fishbone.ts'
import type {TurnScope,TurnRef} from '../core/turnScope.ts'
import {projectStory,projectSavedStory,useStoryPreview,useStoryStructure} from './storyPreview.ts'
import {STORY_READING_DEV} from '../core/story/flag.ts'

export type StoryMapLang='zh'|'en'
export interface TurnStory {entries?:OutlineEntry[];index:StoryIndex;reading:Reading;actions?:OperationRecordIndex;updateOwners?:ReadonlyMap<number,string>}
/** Use the same source-addressed operation view as every Story reader. */
export function mapActionIndex(turn:TurnJourney,index:StoryIndex,lang:StoryMapLang){
 return operationRecordIndex(turn,index,lang==='en')
}
/** A record bucket is not a task phase. Sample actual distinct action headings from
 * the start/end of that bucket. Do not turn an action name into a success claim. */
export function recordHeading(v:TurnStory|undefined,ids:readonly string[],lang:StoryMapLang):string {
 if(!v?.actions)return ''
 const rows=ids.flatMap(id=>v.actions!.byUnit.get(id)??[]).sort((a,b)=>a.call.seq-b.call.seq)
 const names=[...new Set(rows.map(r=>r.heading).filter(Boolean))]
 return names.length<2?names[0]??'':[names[0],names.at(-1)].join(lang==='en'?' · ':'、')+(names.length>2?(lang==='en'?' and more':'等'):'')
}
/** For step-by-step display, combine only adjacent units entirely made of the
 * same witnessed operation and same result. The graph builder still enforces
 * lane, selection, role and branch boundaries. Every call keeps its own address. */
export function stepRecordGroups(m:StoryMap|undefined){
 if(!m)return
 const out=new Map<string,Map<string,string>>()
 for(const {index} of m.values()){
  const keys=new Map<string,string>()
  const byUnit=new Map<string,StoryCall[]>()
  for(const stage of index.stages)for(const run of stage.operations)for(const c of run){const calls=byUnit.get(c.unitId)??[];calls.push(c);byUnit.set(c.unitId,calls)}
  for(const [id,calls] of byUnit){
   const stage=index.byUnit.get(id)!
   const first=calls[0],same=first&&index.repeatOf.get(first.callId)
   if(same&&calls.every(c=>index.repeatOf.get(c.callId)===same&&c.outcome===first.outcome))
    keys.set(id,JSON.stringify([stage.goalSeq,stage.lane,same,first.outcome]))
  }
  out.set(index.turnId,keys)
 }
 return out
}
export type StoryMap = ReadonlyMap<number,TurnStory>
/** IDs are meaningful only inside the displayed turn. A name/ID collision in
 * another selected turn must not satisfy a model source in this turn. */
export function storyVisibleUnits(nodes:readonly FishboneNode[]){
 const groups=new Map<number,Set<string>>()
 for(const n of nodes)if(n.kind==='unit'){const ids=groups.get(n.turnIndex)??new Set<string>();n.unitIds.forEach(id=>ids.add(id));groups.set(n.turnIndex,ids)}
 return groups
}
const noStoryUnits:ReadonlySet<string>=new Set()
export function storyUnitsAt(groups:ReadonlyMap<number,ReadonlySet<string>>,turn:number){
 return groups.get(turn)??noStoryUnits
}

/** Current and historical readings share one expiring view subscription.
 * A filter that excludes the latest turn still needs revocation notifications. */
export function useStoryMap(s:SnapshotResponse, scope:TurnScope, enabled:boolean, lang:StoryMapLang, readProse=true):StoryMap|undefined{
 const selected=STORY_READING_DEV && enabled
 const active=selected && readProse && s.panelActive===true
 const structure=useStoryStructure(s,selected&&s.panelActive===true)
 const current=s.journey.turns.at(-1)
 const latest=useStoryPreview(s,active,lang,current?.turnId)
 return React.useMemo(()=>{
  if(!selected)return
  const result=new Map<number,TurnStory>(),seenIds=new Set<string>(),seenTurns=new Set<number>(),badIds=new Set<string>(),badNumbers=new Set<number>()
  for(const t of s.journey.turns){
   if(seenIds.has(t.turnId))badIds.add(t.turnId);seenIds.add(t.turnId)
   if(seenTurns.has(t.turnIndex))badNumbers.add(t.turnIndex);seenTurns.add(t.turnIndex)
  }
  for(const t of s.journey.turns){
   if(badNumbers.has(t.turnIndex)||badIds.has(t.turnId)||scope.mode==='selected'&&!scope.ids.includes(t.turnId))continue
   const v=t===current&&latest?latest:active&&t!==current?projectSavedStory(s,lang,t.turnId,structure):projectStory(s,true,lang,t.turnId,Date.now(),structure)
   if(v?.index.turnId===t.turnId&&v.index.sessionId===s.journey.sessionId){
    // A turn-wide update is not evidence that a nearby command achieved it.
    // Add a source anchor only when both the live proof and the *visible*
    // reading identify this very utterance. Plain snapshots cannot mint one.
    const updateOwners=new Map<number,string>()
    if(t===current&&active&&latest===v){
     const reports=new Map(v.reading.turnHistory.filter(l=>l.turnSource?.kind==='progress').map(l=>[l.seq,l]))
     for(const note of getAuthenticatedStoryNotes(s)){
      const report=reports.get(note.seq),span=v.index.span.get(note.unitId)
      if(span&&note.sessionId===v.index.sessionId&&note.turnId===t.turnId&&note.goalSeq===report?.turnSource?.goalSeq&&
         report.text===note.text&&span[0]<=note.seq&&note.seq<=span[1])updateOwners.set(note.seq,note.unitId)
     }
    }
    result.set(t.turnIndex,{...v,updateOwners})
   }
  }
  return result
 },[s,scope,selected,active,current,latest,lang,structure])
}

function storyParent(index:StoryIndex,stage:StoryIndex['stages'][number]|undefined,line:StoryLine){
 const ref=line.path?.role!=='spine'?line.path?.parentUnit:undefined
 const parent=ref?index.byUnit.get(ref):undefined
 if(!parent||!stage||parent.goalSeq!==stage.goalSeq||parent.through>=stage.from)return
 if(line.closeout||line.sameWorkspace||parent.lane===stage.lane)return parent
}

/** Chapter membership is the sole source of semantic grouping. Unassigned
 * actions may share a disclosure, not a purpose or a recovery claim. */
export function storyPaths(m:StoryMap|undefined){
 if(!m)return
 const turns=new Map<string,Map<string,{role:'spine'|'support'|'detour'|'ruled_out';parent?:string}>>()
 for(const {index,reading,entries} of m.values()){
  if(entries)continue
  const routes=new Map<string,{role:'spine'|'support'|'detour'|'ruled_out';parent?:string}>()
  const chapters=new Map(reading.chapters.map(c=>[c.id,c]))
  for(const stage of index.stages){
   const lines=chapters.get(stage.id)?.lines??[]
   const lead=stageRouteLead(lines),path=lead?.path
   if(!path||!lead)continue
   const anchor=stage.unitIds[0]
   if(path.role==='spine'){routes.set(anchor,{role:'spine'});continue}
   const parent=storyParent(index,stage,lead)
   if(!parent)continue
   const root=parent.unitIds[0]
   // Draw a nested investigation from the same main step as its parent.
   const trunk=routes.get(root)?.parent??root
   routes.set(trunk,{role:'spine'})
   routes.set(anchor,{role:path.role,parent:trunk})
  }
  turns.set(index.turnId,routes)
 }
 return turns
}
export function storyMapGroups(m:StoryMap|undefined){
 if(!m)return
 if([...m.values()].some(v=>v.entries))return stepRecordGroups(m)
 const groups=new Map<string,Map<string,string>>()
 for(const {index,reading} of m.values()){
  const byId=new Map<string,string>(),known=new Set(reading.chapters.map(x=>x.id))
  // Only attach adjacent cited support to a single accepted explanation.
  // Never move unrelated commands, other chapters, or an agent's own work.
  const linked=new Map<string,string>(),positions=new Map(index.stages.map((s,i)=>[s.id,i]))
  for(const chapter of reading.chapters){
   for(const line of chapter.lines){
    if(line.origin!=='model'||line.path&&line.path.role!=='spine'||line.unitIds.length<2)continue
    const cited=new Set(line.unitIds)
    let cursor=positions.get(chapter.id)??-1
    const anchor=index.stages[cursor]
    if(!anchor)continue
    while(--cursor>=0){
     const prior=index.stages[cursor]
     if(prior.goalSeq!==anchor.goalSeq||prior.lane!==anchor.lane||known.has(prior.id)||
        !prior.unitIds.every(id=>cited.has(id)))break
     linked.set(prior.id,chapter.id)
    }
   }
  }
  for(const stage of index.stages){
   // Untold work is organized as records, never given a guessed purpose. An
   // edit following ten lookups deserves its own visible place on the route.
   const families=[...new Set(stage.operations.flat().map(c=>c.category))].sort()
   const key=linked.get(stage.id)??(known.has(stage.id)?stage.id:JSON.stringify(['records',index.turnId,stage.goalSeq,stage.lane,families]))
   for(const id of stage.unitIds)byId.set(id,key)
  }
  groups.set(index.turnId,byId)
 }
 return groups
}

/** Only already-admitted, visible chapter lines enter this presentation choice.
 * A stage purpose explains the action; pair it with an actual change rather
 * than repeating whichever receipt happened to be listed first. */
export function storyStageLead(lines:readonly StoryLine[]) {
 const newest=(xs:readonly StoryLine[])=>xs.reduce<StoryLine|undefined>((best,x)=>!best||x.seq>best.seq?x:best,undefined)
 // A free paraphrase may explain, but never turn into the milestone or
 // status itself. Only an admitted strict reading/record can own those slots.
 const verified=lines.filter(l=>l.interpretation!=='model-proposal')
 const purpose=newest(verified.filter(l=>l.kind==='purpose'))
 const change=newest(verified.filter(l=>l.kind==='blocker'))??newest(verified.filter(l=>l.kind==='result'||l.kind==='change'||l.kind==='finding'))
 const head=purpose??change??newest(verified)
 const proposal=newest(lines.filter(l=>l.interpretation==='model-proposal'&&!verified.some(v=>sameStoryText(v.text,l.text))))
 return {head,change:head&&change&&head.text!==change.text?change:undefined,proposal}
}
function storyTextKey(text:string){return text.normalize('NFC').trim().replace(/\s+/gu,' ')}
export function sameStoryText(a:string,b:string){return storyTextKey(a)===storyTextKey(b)}

// Each projection creates a new TurnStory after checking the grants. Index
// only that snapshot. Visibility is evaluated afresh for every selection.
function indexTurn(v:TurnStory){
 const byStage=new Map<string,Chapter>(),byUnit=new Map<string,Chapter>(),order=new Map<Chapter,number>()
 v.reading.chapters.forEach((chapter,i)=>{
  order.set(chapter,i)
  byStage.set(chapter.id,chapter)
  for(const id of chapter.evidence)byUnit.set(id,chapter)
 })
 const texts=new Set<string>(),updates=new Map<string,StoryLine>()
 for(const note of v.reading.turnHistory){
  texts.add(storyTextKey(note.text))
  const id=v.updateOwners?.get(note.seq)
  if(id&&(!updates.has(id)||updates.get(id)!.seq<note.seq))updates.set(id,note)
 }
 return {byStage,byUnit,order,texts,updates}
}
const turnIndexes=new WeakMap<TurnStory,ReturnType<typeof indexTurn>>()
function turnIndex(v:TurnStory){
 let lookup=turnIndexes.get(v)
 if(!lookup){lookup=indexTurn(v);turnIndexes.set(v,lookup)}
 return lookup
}
export function nodeChapters(v:TurnStory,ids:ReadonlySet<string>,anchorsOnly=false){
 const {byUnit,order}=turnIndex(v),matches=new Set<Chapter>()
 for(const id of ids){
  const c=byUnit.get(id)
  if(c&&(!anchorsOnly||c.evidence[0]===id))matches.add(c)
 }
 return [...matches].sort((a,b)=>order.get(a)!-order.get(b)!)
}
export function storyModelLabel(l:StoryLine,lang:StoryMapLang){
 return l.origin!=='model'?'':l.interpretation==='source-selected'?(lang==='en'?'AI selection · Public update':'AI选编·公开说明'):(lang==='en'?'AI interpretation':'AI解读')
}
export function storyReadingText(l:StoryLine|undefined,lang:StoryMapLang,density?:string){
 if(!l)return undefined
 const text=l.heading&&(density==='extreme'||density==='high')?l.heading:l.text
 return text
}
export function storyNodeText(v:TurnStory|undefined,n:FishboneNode|undefined,shown:ReadonlySet<string>,lang:StoryMapLang='zh'):string|undefined{
 if(v?.entries)return
 if(!v||!n||n.kind!=='unit')return
 const ids=new Set(n.unitIds)
 for(const id of n.unitIds){
  const stage=v.index.byUnit.get(id)
  if(!stage||stage.unitIds[0]!==id)continue
  const chapter=turnIndex(v).byStage.get(stage.id)
  const line=storyStageLead(chapter?.lines.filter(l=>l.unitIds.some(x=>ids.has(x))&&l.unitIds.every(x=>shown.has(x)))??[]).head
  if(line)return line.heading??(line.origin==='model'&&line.interpretation==='source-selected'?undefined:storyReadingText(line,lang))
 }
}
// Map titles come from the admitted outline. Literal chat notes remain
// available in the inspector. A later note must not displace a useful title.
function nodeReadings(v:TurnStory|undefined,n:FishboneNode|undefined,shown:ReadonlySet<string>){
 if(!v||v.entries||!n||n.kind!=='unit')return []
 const ids=new Set(n.unitIds)
 return nodeChapters(v,ids,true)
   .flatMap(c=>c.lines.filter(l=>within(l,shown)))
}
export function storyNodeProposal(v:TurnStory|undefined,n:FishboneNode|undefined,shown:ReadonlySet<string>){
 return fullLead(nodeReadings(v,n,shown))
}

// Same authorized siblings as the phase reader. Retain order and evidence
// boundaries even when a single card represents several adjacent units.
function storyChildren(v:TurnStory|undefined,n:FishboneNode,shown:ReadonlySet<string>){
 const lines=nodeReadings(v,n,shown)
 const primary=fullLead(lines)
 return primary?relatedSteps(lines,primary):[]
}

export function storySubsteps(v:TurnStory|undefined,n:FishboneNode,shown:ReadonlySet<string>){
 return storyChildren(v,n,shown).map(line=>line.heading!)
}

export function storyBranchRole(line:StoryLine){
 const role=line.path?.role
 return role&&role!=='spine'?role:undefined
}

// A chapter owns its records. A contribution can refer to a different
// chapter without transferring those records or changing the whole chapter.
export function storyForks(stories:StoryMap|undefined,visible:readonly FishboneNode[],hits:ReadonlySet<string>){
 const forks=new Map<string,{node:FishboneNode;owner:string;line:StoryLine}>()
 const inline=new Map<string,string[]>()
 if(!stories)return {forks,inline}
 const units=visible.filter(n=>n.kind==='unit'&&hits.has(n.id))
 const shown=storyVisibleUnits(units)
 const anchors=new Map<number,Map<string,FishboneNode>>()
 for(const n of units)if(!n.isBranch){
  const turn=anchors.get(n.turnIndex)??new Map<string,FishboneNode>()
  for(const id of n.unitIds)turn.set(id,n)
  anchors.set(n.turnIndex,turn)
 }
 for(const n of units){
  const v=stories.get(n.turnIndex)
  if(!v||v.entries)continue
  const titles:string[]=[]
  inline.set(n.id,titles)
  for(const [i,line] of storyChildren(v,n,storyUnitsAt(shown,n.turnIndex)).entries()){
   const role=storyBranchRole(line)
   const ref=line.path?.role!=='spine'?line.path?.parentUnit:undefined
   if(!role||n.isBranch){titles.push(line.heading!);continue}
   const parent=ref?anchors.get(n.turnIndex)?.get(ref):n
   const stage=ref?v.index.byUnit.get(n.unitIds.find(id=>line.unitIds.includes(id)&&id!==ref)??n.unitIds[0]):undefined
   if(!parent||ref&&!storyParent(v.index,stage,line)){
    titles.push(line.heading!)
    continue
   }
   const id='fork:'+n.id+':'+line.seq+':'+i
   // Layout only. Selection and evidence always resolve to the original owner.
   const node:FishboneNode={...n,id,role,isBranch:true,attachTo:parent.id,
     attachmentOrigin:ref?'ai-reference':'layout',unitIds:[],tools:[],title:line.heading!}
   forks.set(id,{node,owner:n.id,line})
  }
 }
 return {forks,inline}
}

// A stage is a conclusion. A timeline orders its contributions by the event
// they describe, including earlier work cited by a later summary.
export function storyTimeline(v:TurnStory|undefined,n:FishboneNode,shown:ReadonlySet<string>,en:boolean){
 const lines=nodeReadings(v,n,shown)
 const lead=fullLead(lines)
 if(!lead)return []
 return [lead,...relatedSteps(lines,lead)].map(line=>{
   const seq=line.focusSeq??line.seq
   const ref=line.sourceRefs?.find(r=>r.seq===seq)
   const op=ref?.callId?v?.actions?.byCall.get(ref.callId):undefined
   return {seq,branch:storyBranchRole(line),title:line.heading||line.text,action:op?.heading,
     state:op?operationStateLabel(op,en):undefined,failed:op?.state==='failed'}
 }).sort((a,b)=>a.seq-b.seq)
}

export function storyStepTitle(v:TurnStory|undefined,n:FishboneNode,shown:ReadonlySet<string>,level:string){
 const lines=nodeReadings(v,n,shown)
 const line=fullLead(lines)
 if(!line||!v)return
 if(!line.heading)return line.interpretation==='model-proposal'?line.text:undefined
 if(level==='high'||level==='extreme')return line.heading

 const title=line.heading
 const quote=line.interpretation==='source-selected'||line.sourceNotes?.some(note=>sameStoryText(note.text,line.text))||
   turnIndex(v).texts.has(storyTextKey(line.text))
 return quote?title:title+'\n'+line.text
}
/** A plain source address alone cannot mint public text. These quotes already
 * passed the live read's owner/text/seq proof in useStoryMap. */
export function storyPublicSources(v:TurnStory,l:StoryLine):StoryLine[]{
 if(l.origin!=='model')return []
 const quotes=v.reading.turnHistory.filter(note=>l.sourceRefs?.some(ref=>!ref.callId&&ref.seq===note.seq&&ref.unitId===v.updateOwners?.get(note.seq)))
 // Delivery-derived sourceNotes are authenticated display material, not free
 // generated fields. Check their exact address again for this local index.
 for(const note of l.sourceNotes??[]){
  const stage=v.index.byUnit.get(note.unitId),span=v.index.span.get(note.unitId)
  if(!stage||!span||note.seq<span[0]||note.seq>span[1]||quotes.some(q=>q.seq===note.seq)||
     !l.sourceRefs?.some(r=>!r.callId&&r.seq===note.seq&&r.unitId===note.unitId))continue
  quotes.push({kind:'context',origin:'reported',text:note.text,unitIds:[],seq:note.seq,
   turnSource:{kind:'progress',turnId:v.index.turnId,turnIndex:v.index.turnIndex,goalSeq:stage.goalSeq,eventSeq:note.seq}})
 }
 return quotes.sort((a,b)=>a.seq-b.seq)
}
/** A dated, attributed update at its source node. It never changes an action
 * receipt or infers that tools before/after the update caused its outcome. */
export function storyNodeUpdate(v:TurnStory|undefined,n:FishboneNode|undefined,shown:ReadonlySet<string>){
 if(v?.entries)return
 if(!v?.updateOwners?.size||!n||n.kind!=='unit')return
 const {updates}=turnIndex(v)
 let latest:StoryLine|undefined
 for(const id of n.unitIds){
  const note=updates.get(id)
  if(note&&shown.has(id)&&(!latest||note.seq>latest.seq))latest=note
 }
 return latest
}
export function within(line:StoryLine, visible:ReadonlySet<string>){
 return !!line.unitIds.length && line.unitIds.every(id=>visible.has(id))
}
export function storyRound(v:TurnStory,turn:TurnRef,visible:ReadonlySet<string>,includeTurnText=true){
 const {index,reading}=v
 const chapters=reading.chapters.flatMap(c=>{
  const lines=c.lines.filter(l=>within(l,visible))
  if(!lines.length)return []
  return [{...c,lines,evidence:c.evidence.filter(x=>visible.has(x))}]
 })
 // Only unfiltered, selected turns enter useStoryMap. A turn-owned message
 // is not attached to a node: folding a branch for density cannot revoke its
 // independent grant or move its words to a neighboring action.
 const all=includeTurnText&&index.turnId===turn.turnId && index.turnIndex===turn.turnIndex
 const turnLines=all?reading.turnHistory.filter(l=>l.turnSource?.turnId===turn.turnId&&l.turnSource.turnIndex===turn.turnIndex):[]
 const outcome=reading.outcome.filter(l=>l.interpretation!=='model-proposal'&&(l.turnSource?all&&l.turnSource.turnId===turn.turnId:within(l,visible)))
 const surfaced=new Set(chapters.flatMap(c=>c.evidence))
 const unassigned=[...index.byUnit.keys(),...index.unavailable].filter(id=>visible.has(id)&&!surfaced.has(id))
 return {turn,chapters,turnLines,outcome,unassigned}
}
export function storyOperations(v:TurnStory,ids:readonly string[],raw=false,lang:StoryMapLang='zh'){
 return projectStoryOperations(v.index,ids,v.actions??{byCall:new Map(),byUnit:new Map()},{raw,en:lang==='en'})
}
