import type {OutlineEntry} from '../core/story/taskOutline.ts'
import * as React from 'react'
import {getAuthenticatedStoryNotes} from '../core/summarizer/semanticRequest.ts'
import {activityHeading} from '../core/story/activity.ts'
import {operationRecordIndex,projectStoryOperations,type OperationRecordIndex} from '../core/story/operationRecords.ts'
import type {SnapshotResponse,TurnJourney} from '../core/types.ts'
import {type StoryIndex, type StoryCall} from '../core/story/stages.ts'
import type {Reading, StoryLine} from '../core/story/reading.ts'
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
   const lead=lines.filter(l=>l.origin==='model'&&l.path).sort((a,b)=>Number(!!b.closeout)-Number(!!a.closeout)||b.seq-a.seq)[0]
   const path=lead?.path
   if(!path)continue
   const anchor=stage.unitIds[0]
   if(path.role==='spine'){routes.set(anchor,{role:'spine'});continue}
   const parent=index.byUnit.get(path.parentUnit)
   if(!parent||parent.goalSeq!==stage.goalSeq||(!lead.closeout&&!lead.sameWorkspace&&parent.lane!==stage.lane)||parent.through>=stage.from)continue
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
export function sameStoryText(a:string,b:string){
 return a.normalize('NFC').trim().replace(/\s+/gu,' ')===b.normalize('NFC').trim().replace(/\s+/gu,' ')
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
  const chapter=v.reading.chapters.find(c=>c.id===stage.id)
  const line=storyStageLead(chapter?.lines.filter(l=>l.unitIds.some(x=>ids.has(x))&&l.unitIds.every(x=>shown.has(x)))??[]).head
  if(line)return line.heading??(line.origin==='model'&&line.interpretation==='source-selected'?undefined:storyReadingText(line,lang))
 }
}
// Map titles come from the admitted outline. Literal chat notes remain
// available in the inspector. A later note must not displace a useful title.
export function storyNodeProposal(v:TurnStory|undefined,n:FishboneNode|undefined,shown:ReadonlySet<string>){
 if(!v||v.entries||!n||n.kind!=='unit')return
 const ids=new Set(n.unitIds)
 const candidates=v.reading.chapters.filter(c=>ids.has(c.evidence[0]))
   .flatMap(c=>c.lines.filter(l=>l.origin==='model'&&within(l,shown)))
   .sort((a,b)=>Number(!!a.historyOnly)-Number(!!b.historyOnly)||b.seq-a.seq)
 return candidates.find(l=>l.heading)??candidates.find(l=>l.interpretation==='model-proposal')
}

export function storyStepTitle(v:TurnStory|undefined,n:FishboneNode,shown:ReadonlySet<string>,level:string){
 const line=storyNodeProposal(v,n,shown)
 if(!line)return
 if(!line.heading)return line.text
 if(level==='high'||level==='extreme'||!v)return line.heading
 // The title names the decision. The next line explains what changed.
 // Never reuse a literal public quote as the explanation.
 const ids=new Set(n.unitIds)
 const headings=level==='low'?v.reading.chapters.filter(c=>ids.has(c.evidence[0])).flatMap(c=>c.lines)
  .filter(l=>l.origin==='model'&&l.heading&&within(l,shown)&&!l.historyOnly)
  .sort((a,b)=>a.seq-b.seq).map(l=>l.heading!):[]
 const title=[...new Set([...headings,line.heading])].join(' · ')
 const quote=line.interpretation==='source-selected'||line.sourceNotes?.some(note=>sameStoryText(note.text,line.text))||
   v.reading.turnHistory.some(note=>sameStoryText(note.text,line.text))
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
 const own=new Set(n.unitIds)
 return v.reading.turnHistory.filter(l=>{const id=v.updateOwners?.get(l.seq);return !!id&&own.has(id)&&shown.has(id)}).sort((a,b)=>b.seq-a.seq)[0]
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
