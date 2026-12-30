import {operationStatus} from '../../core/story/operationRecords.ts'
import {stageOutline} from '../../core/story/taskOutline.ts'
import {ActionOutline} from './ActionOutline.tsx'
import {storyLineBudget} from '../../core/fishboneLayout.ts'
import {CommandDisclosure,type CommandGrant} from './CommandDisclosure.tsx'
import {operationStateLabel,operationGroupNotice,type OperationRecord} from '../../core/story/operationRecords.ts'
import * as React from 'react'
import {fullLead,relatedSteps,type StoryLine} from '../../core/story/reading.ts'
import type {SummaryLevel,SnapshotResponse} from '../../core/types.ts'
import type {FishboneNode} from '../../core/fishbone.ts'
import type {TurnRef} from '../../core/turnScope.ts'
import {storyBranchRole,nodeChapters,storyRound,storyOperations,recordHeading,storyStageLead,storyNodeUpdate,storyReadingText,storyModelLabel,storyPublicSources,sameStoryText,within,type StoryMap,type TurnStory,type StoryMapLang as Lang} from '../storyMap.ts'
import {useRemovedReadingFocus} from '../readingFocus.ts'
import {JumpButton,type T} from './parts.tsx'
import {MapDeferredStages} from './MapDeferredStages.tsx'
import type {EvidenceOpenOptions} from './EvidenceDrawer.tsx'

type Open=(id:string,opts?:EvidenceOpenOptions)=>void
const say=(l:Lang,z:string,e:string)=>l==='zh'?z:e
type Props={selectedId?:string|null;snapshot:SnapshotResponse;stories:StoryMap;turns:readonly TurnRef[];nodes:readonly FishboneNode[];
 hits:ReadonlySet<string>;lang:Lang;level:SummaryLevel;t:T;onEvidence?:Open;onNode:(id:string)=>void;panorama?:boolean;goalInHeader?:string}
const ident=(l:StoryLine)=>JSON.stringify([l.seq,l.kind,l.unitIds,l.text,l.interpretation])
function StepDisclosures({steps,v,turn,lang,t,onEvidence}:Omit<React.ComponentProps<typeof StorySources>,'line'> & {steps:StoryLine[]}){
 const labels={support:say(lang,'辅助步骤','Support'),detour:say(lang,'其他尝试','Alternative'),ruled_out:say(lang,'已排除','Ruled out')}
 return steps.length?<ol style={{paddingInlineStart:22,margin:'6px 0'}}>{steps.map(step=>
  <li key={ident(step)} dir="auto"><details className="dsv-p025-receipts">
   <summary>{step.path&&step.path.role!=='spine'?<small className="dsv-muted">{labels[step.path.role]} · </small>:null}{step.heading}</summary>
   <StoryStatement line={step} v={v} turn={turn} lang={lang} t={t} onEvidence={onEvidence}/>
  </details></li>)}</ol>:null
}
function ActualIssues({v,ids,lang}:{v:TurnStory;ids:readonly string[];lang:Lang}){
 const rows=ids.flatMap(id=>v.actions?.byUnit.get(id)??[])
 const status=operationStatus(rows,lang==='en')
 return status?<small data-story-actual-issues="">{status}</small>:null
}
/** Long public messages use an explicit disclosure, never sentence clipping.
 * The threshold is for presentation only and never applies to AI synthesis. */
function StoryStatement(props:React.ComponentProps<typeof StorySources>){
 const {line,lang}=props,source=line.turnSource
 const long=source&&line.origin==='reported'&&(Array.from(line.text).length>180||line.text.split(/\r?\n/).length>3)
 if(long)return <details className="dsv-p025-receipts" data-story-full-statement=""><summary>{source.kind==='goal'?say(lang,'展开任务原文','Read the full request'):source.kind==='reply'?say(lang,'展开完整答复','Read the full reply'):say(lang,'展开完整进展说明','Read the full update')}</summary><p dir="auto" style={{whiteSpace:'pre-wrap'}}>{line.text}</p><StorySources {...props}/></details>
 return <><p dir="auto" data-story-reading={storyModelLabel(line,lang)?line.interpretation??'model':undefined}>{storyReadingText(line,lang)}</p><StorySources {...props}/></>
}
/** Presentation only. All prose and temporal decisions come from readStory.
 * No guessed goal, model call, cache entry, permission, or inferred outcome. */
export function StoryMapFocus({scope,obscured=false}:{scope:React.RefObject<HTMLDivElement|null>;obscured?:boolean}){
 useRemovedReadingFocus(scope,'[data-story-map], [data-story-inspector]','.dsv-map-view-toggle, [data-map-filter-open], .dsv-overlay-head .dsv-iconbtn',obscured)
 return null
}
type Stop={target:string;turn:number;title:string;branch:boolean}
function StageNav({items,lang,onNode,selectedId}:{items:Stop[]}&Pick<Props,'lang'|'onNode'|'selectedId'>){
 const pos=items.findIndex(x=>x.target===selectedId)
 const label=say(lang,'跳转步骤','Go to step')
 const multi=items.some(item=>item.turn!==items[0].turn)
 const move=(direction:number)=>{
  const index=pos<0?(direction>0?0:items.length-1):pos+direction
  if(items[index])onNode(items[index].target)
 }
 return <nav className="dsv-stops" aria-label={label}>
  <select aria-label={label} value={pos<0?'':items[pos].target} onChange={e=>onNode(e.target.value)}>
   <option disabled value="">{label} · {say(lang,'共 '+items.length+' 步',items.length+' steps')}</option>
   {items.map(({target,title,turn,branch},i)=><option key={target} value={target}>
    {multi?say(lang,'第 '+turn+' 轮 · ','Turn '+turn+' · '):''}{i+1}. {branch?'↳ ':''}{title}
   </option>)}
  </select>
  <button type="button" disabled={pos===0} onClick={()=>move(-1)} aria-label={say(lang,'上一步','Previous step')}>‹</button>
  <button type="button" disabled={pos===items.length-1} onClick={()=>move(1)} aria-label={say(lang,'下一步','Next step')}>›</button>
 </nav>
}

export function StoryMapReader(p:Props){
 const visible=p.nodes.filter(n=>n.kind==='unit'&&p.hits.has(n.id))
 if(p.panorama){
  // Index visible navigation targets once. An AI chapter supplies a
  // short label when available. Operation-only turns remain navigable.
  const items=p.turns.flatMap(turn=>{
   const v=p.stories.get(turn.turnIndex);if(!v)return []
   const ns=visible.filter(n=>n.turnIndex===turn.turnIndex)
   const owners=new Map(ns.flatMap(n=>n.unitIds.map(id=>[id,n] as const)))
   const r=storyRound(v,turn,new Set(owners.keys()))
   const labels=new Map<string,string>()
   for(const c of r.chapters){
    const line=fullLead(c.lines)??storyStageLead(c.lines).head
    const n=owners.get(line?.sourceRefs?.find(r=>r.seq===(line.focusSeq??line.seq))?.unitId??c.evidence[0])
    if(n&&line&&!labels.has(n.id))labels.set(n.id,line.heading||line.text)
   }
   return ns.flatMap(n=>{
    const title=v.entries?recordHeading(v,n.unitIds,p.lang)||labels.get(n.id):labels.get(n.id)||recordHeading(v,n.unitIds,p.lang)
    return title?[{title,target:n.id,turn:turn.turnIndex,branch:!!n.isBranch}]:[]
   })
  })
  const last=p.turns.at(-1),v=last&&p.stories.get(last.turnIndex),units=new Set(visible.filter(n=>n.turnIndex===last?.turnIndex).flatMap(n=>n.unitIds))
  const round=v&&last?storyRound(v,last,units):undefined
  const proposed=round?.turnLines.filter(l=>l.turnSource?.kind!=='goal'||p.goalInHeader!==last?.turnId).at(-1)
  // When the exact source is already visible on the canvas, do not repeat it in the header.
  const owner=proposed&&v?.updateOwners?.get(proposed.seq)
  const lead=owner&&units.has(owner)?undefined:proposed
  if(!items.length&&!lead)return null
  return <section className="dsv-p027-route dsv-stage-strip" data-story-map="" data-overlay-ui aria-label={say(p.lang,'步骤导航','Step navigation')}>
   {items.length?<StageNav items={items} selectedId={p.selectedId} lang={p.lang} onNode={p.onNode}/>:null}
   {lead&&v&&last?<details className="dsv-map-p025-notes dsv-p027-lead"><summary>{lead.turnSource?.kind==='goal'?say(p.lang,'任务目标','Task goal'):lead.turnSource?.kind==='reply'?say(p.lang,'本轮答复','Reply'):say(p.lang,'最新进展','Latest update')}</summary><StoryStatement line={lead} v={v} turn={last} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/></details>:null}
  </section>
 }
 const readable=p.turns.flatMap(turn=>{
  const nodes=visible.filter(n=>n.turnIndex===turn.turnIndex),units=new Set(nodes.flatMap(n=>n.unitIds)),v=p.stories.get(turn.turnIndex)
  if(!v)return []
  const round=storyRound(v,turn,units),notes=round.turnLines.filter(l=>l.turnSource?.kind!=='goal'||p.goalInHeader!==turn.turnId)
  return notes.length||round.chapters.length||round.unassigned.length?[{turn,nodes,units,v,round,notes}]:[]
 })
 if(!readable.length)return null
 return <section className="dsv-phase-reader dsv-p025-path" data-story-map="" data-overlay-ui={p.panorama?'':undefined} aria-label={say(p.lang,'任务经过','Task history')}>
  <header className="dsv-phase-heading"><strong>{say(p.lang,'任务经过','Task history')}</strong></header>
  {readable.map(({turn,nodes,units,v,round,notes})=>{
   if(v.entries?.length){
    const byUnit=new Map(nodes.flatMap(n=>n.unitIds.map(id=>[id,n.id] as const)))
    const actions=v.entries.filter(e=>e.group.members.every(r=>units.has(r.call.unitId)))
    const attached=new Set(actions.flatMap(e=>e.notes))
    const remarks=[...notes,...round.chapters.flatMap(c=>c.lines)].filter(l=>!attached.has(l)&&!l.supporting)
    return <div key={turn.turnId} className="dsv-route-turn" data-route-turn={turn.turnId}>
     <div className="dsv-phase-heading"><strong>{say(p.lang,'第 '+turn.turnIndex+' 轮','Turn '+turn.turnIndex)}</strong></div>
     <ActionOutline en={p.lang==='en'} entries={actions} open={({group})=>{
      const target=byUnit.get(group.members[0].call.unitId)
      if(target)p.onNode(target)
     }} note={line=>within(line,units)?<div className="dsv-smart-note">
       <small>{line.historyOnly?say(p.lang,'此前进展 · AI解读','Earlier progress · AI interpretation'):storyModelLabel(line,p.lang)||say(p.lang,'公开说明','Public update')}</small>
       <StoryStatement line={line} v={v} turn={turn} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/>
      </div>:null}/>
     {remarks.length?<details className="dsv-p025-receipts"><summary>{say(p.lang,'本轮说明','Turn notes')}</summary>
       {remarks.map(line=><div key={ident(line)}><StoryStatement line={line} v={v} turn={turn} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/></div>)}
     </details>:null}
    </div>
   }
   const full=p.snapshot.preferences.aiParticipation==='full'
   const outline=full?stageOutline(round.chapters):[]
   const position=new Map(outline.map((step,i)=>[step.id,i+1]))
   const owners=new Map(nodes.flatMap(n=>n.unitIds.map(id=>[id,n] as const)))
   const authored=new Map(outline.map(item=>[item.id,{...item,anchor:owners.get(item.focus.unitId)}]))
   const counts=new Map<string,number>()
   for(const {anchor} of authored.values())if(anchor)counts.set(anchor.id,(counts.get(anchor.id)??0)+1)
   // If one interpretation sits on an existing neutral grouped node, expose
   // that node's whole factual record in its fold. This does not admit any
   // extra operation as a source of the AI claim or alter the map's grouping.
   const folds=new Map(round.chapters.flatMap(c=>{
    const owner=authored.get(c.id);if(!owner)return []
    const sole=owner.anchor&&counts.get(owner.anchor.id)===1
    return [[c.id,[...new Set([...c.evidence,...owner.line.unitIds,...(sole?owner.anchor!.unitIds:[])])].filter(id=>units.has(id))] as const]
   }))
   const inFold=new Set([...folds.values()].flat())
   const unassigned=round.unassigned.filter(id=>!inFold.has(id))
   const activity=recordHeading(v,unassigned,p.lang)
   const adopted=outline.flatMap(item=>[item.line,...item.steps])
   // A quotation already available via the interpretation's source disclosure
   // should not become another full paragraph on the same reading path. If a
   // citation is not an exact admitted public update, retain the turn note.
   const quoted=new Set(adopted.flatMap(l=>storyPublicSources(v,l).map(q=>q.seq)))
   const entries=[
    ...notes.filter(l=>!quoted.has(l.seq)).map(l=>({seq:l.seq,key:'t'+ident(l),line:l,chapter:undefined})),
    ...round.chapters.map(c=>({seq:authored.get(c.id)?.focus.seq??c.lines[0].seq,key:c.id,line:c.lines[0],chapter:c})),
   ].sort((a,b)=>a.seq-b.seq)
   return <div key={turn.turnId} className="dsv-route-turn" data-route-turn={turn.turnId}>
    <div className="dsv-phase-heading"><strong>{say(p.lang,'第 '+turn.turnIndex+' 轮','Turn '+turn.turnIndex)}</strong></div>
    {entries.map(({line,chapter,key})=>{
      const item=chapter&&authored.get(chapter.id)
      const target=item?.anchor??(chapter&&owners.get(chapter.evidence[0]))
      const lead=chapter&&!item?storyStageLead(chapter.lines):{head:line,change:undefined,proposal:undefined}
      const {head,change,proposal}=lead
      const primary=item?.line
      if(chapter&&item&&primary){
       const detail=chapter.lines.filter(l=>l!==primary&&!sameStoryText(l.text,primary.text))
       const steps=item.steps.filter(s=>!storyBranchRole(s))
       const branches=item.steps.filter(storyBranchRole)
       // A proposal can cite preceding actions. Retain exact source ownership;
       // do not broaden an evidence fold to every action of the turn.
       const ids=folds.get(chapter.id)??chapter.evidence
       const preview:React.CSSProperties={display:'-webkit-box',WebkitBoxOrient:'vertical',WebkitLineClamp:storyLineBudget(p.level),overflow:'hidden',lineHeight:'20px',overflowWrap:'anywhere'}
       const branch=target?.isBranch&&target.attachmentOrigin==='ai-reference'
       const role=primary.path?.role
       const roleName=role==='detour'?say(p.lang,'其他尝试','Alternative'):role==='ruled_out'?say(p.lang,'已排除','Ruled out'):role==='support'||branch?say(p.lang,'辅助步骤','Support'):undefined
       return <div className="dsv-p025-point" key={key} data-story-stage={chapter.id} data-selected={target?.id&&target.id===p.selectedId||undefined} style={branch?{marginInlineStart:16,borderInlineStart:'2px solid var(--dsv-accent)',paddingInlineStart:10}:undefined}>
        <div className="dsv-stage-caption"><span>{String(position.get(chapter.id)).padStart(2,'0')+' · '+(roleName||say(p.lang,'主线','Main'))}</span>
        {target&&target.id===p.selectedId?<strong>{say(p.lang,'已选中','Selected')}</strong>:null}</div>
        {target?<button type="button" className="dsv-phase-one dsv-phase-jump" data-stage-target={target.id} data-node-id={target.id} onClick={()=>p.onNode(target.id)}><strong dir="auto" style={preview} title={primary.text} data-story-reading={primary.interpretation??'model'}>{primary.heading||primary.text}</strong></button>:<p dir="auto" data-story-reading={primary.interpretation??'model'}>{storyReadingText(primary,p.lang)}</p>}
        {primary.heading&&primary.interpretation==='model-proposal'&&p.level!=='high'&&p.level!=='extreme'&&
          !storyPublicSources(v,primary).some(note=>sameStoryText(note.text,primary.text))?
          <p style={{...preview,WebkitLineClamp:p.level==='low'?4:2,margin:'3px 0'}} dir="auto">{primary.text}</p>:null}
        {branches.length?<div className="dsv-phase-forks"><StepDisclosures steps={branches} v={v} turn={turn} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/></div>:null}
        {steps.length?<details className="dsv-p025-receipts" data-phase-actions=""><summary>{say(p.lang,'阶段内步骤','Steps in this phase')} · {steps.length}</summary>
         <StepDisclosures steps={steps} v={v} turn={turn} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/>
        </details>:null}
        <ActualIssues v={v} ids={ids} lang={p.lang}/>
        <MapDeferredStages className="dsv-p025-receipts" count={ids.length} summary={say(p.lang,'查看依据与操作','Sources and actions')}>{()=><>
         {primary.heading?<p dir="auto" data-story-complete="">{primary.text}</p>:null}
         <StorySources inside line={primary} v={v} turn={turn} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/>
         {detail.filter(l=>!item.steps.includes(l)).map(l=><StoryStatement key={ident(l)} line={l} v={v} turn={turn} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/>)}
         <StoryOperations raw v={v} ids={ids} snapshot={p.snapshot} turn={turn} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/>
        </>}</MapDeferredStages>
       </div>
      }
      const extra=(chapter?.lines.filter(l=>l!==head&&l!==change&&l!==proposal)??[]).filter(l=>l.interpretation!=='model-proposal'||![head,change,proposal].some(x=>x&&sameStoryText(l.text,x.text)))
      return <div className="dsv-p025-point" key={key} data-story-stage={chapter?.id}>
       {target?<><button type="button" className="dsv-phase-one dsv-phase-jump" data-stage-target={target.id} data-node-id={target.id} onClick={()=>p.onNode(target.id)}><strong dir="auto">{storyReadingText(head,p.lang)||recordHeading(v,target.unitIds,p.lang)||say(p.lang,'相关操作','Related actions')}</strong></button>{head?<StorySources line={head} v={v} lang={p.lang} t={p.t} turn={turn} onEvidence={p.onEvidence}/>:null}</>:head?<StoryStatement line={head} v={v} lang={p.lang} t={p.t} turn={turn} onEvidence={p.onEvidence}/>:null}
       {proposal?<StoryStatement line={proposal} v={v} turn={turn} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/>:null}
       {change?<div data-story-stage-change=""><StoryStatement line={change} v={v} turn={turn} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/></div>:null}
       {extra.length?<details className="dsv-p025-receipts" open={p.level==='low'||undefined}><summary>{say(p.lang,'这一阶段的变化','What changed in this stage')}</summary>{extra.map(l=><div key={ident(l)}><StoryStatement line={l} v={v} turn={turn} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/></div>)}</details>:null}
       {chapter?.history?.some(h=>within(h,units))?<details className="dsv-p025-receipts"><summary>{say(p.lang,'当时的判断','Earlier assessment')}</summary>{chapter.history.filter(h=>within(h,units)).map(l=><div key={ident(l)}><StoryStatement line={l} v={v} turn={turn} lang={p.lang} t={p.t} onEvidence={p.onEvidence}/></div>)}</details>:null}
       {chapter&&head?<MapDeferredStages className="dsv-p025-receipts" count={chapter.evidence.length} summary={say(p.lang,'展开操作记录','Show actions')}>{()=> <StoryOperations v={v} ids={chapter.evidence} snapshot={p.snapshot} turn={turn} t={p.t} lang={p.lang} onEvidence={p.onEvidence}/>}</MapDeferredStages>:null}
      </div>
    })}
    {unassigned.length?<MapDeferredStages className="dsv-phase-more" count={unassigned.length} summary={<>{say(p.lang,entries.length?'本轮其他操作':'本轮操作记录',entries.length?'Other actions this turn':'Actions this turn')+(activity?' · '+activity:'')} <ActualIssues v={v} ids={unassigned} lang={p.lang}/></>}>{()=><StoryOperations raw v={v} ids={unassigned} snapshot={p.snapshot} turn={turn} t={p.t} lang={p.lang} onEvidence={p.onEvidence}/>}</MapDeferredStages>:null}
   </div>
  })}
 </section>
}
/** Selected action/goal uses the same chapter and evidence as the path; an old
 * explanation is never used to populate the new inspector on grant loss. */
function nodeLines(v:TurnStory,turn:TurnRef,node:FishboneNode,units:ReadonlySet<string>,includeTurnText=true){
 const ids=new Set(node.unitIds.filter(id=>units.has(id)))
 const all=node.kind==='goal'?storyRound(v,turn,units,includeTurnText).outcome:
  nodeChapters(v,ids).flatMap(c=>c.lines.filter(l=>within(l,units)&&l.unitIds.some(id=>ids.has(id))))
 return all.filter(l=>!(l.interpretation==='model-proposal'&&all.some(x=>x.interpretation!=='model-proposal'&&sameStoryText(l.text,x.text))))
}
export function hasFullNodeReading(stories:StoryMap|undefined,node:FishboneNode|undefined,snapshot:SnapshotResponse,units:ReadonlySet<string>){
 if(snapshot.preferences.aiParticipation!=='full'||!stories||!node||node.kind!=='unit')return false
 const v=stories.get(node.turnIndex),turn=snapshot.journey.turns.find(tr=>tr.turnIndex===node.turnIndex)
 return !!(v&&turn&&fullLead(nodeLines(v,turn,node,units)))
}
export function StoryNodeRecord({focusLine,stories,node,snapshot,units,lang,t,onEvidence,grant,includeTurnText=true}:{focusLine?:StoryLine;stories:StoryMap;node:FishboneNode;snapshot:SnapshotResponse;units:ReadonlySet<string>;lang:Lang;t:T;onEvidence?:Open;grant?:CommandGrant;includeTurnText?:boolean}){
 const v=stories.get(node.turnIndex),turn=snapshot.journey.turns.find(tr=>tr.turnIndex===node.turnIndex)
 if(!v||!turn||node.kind!=='unit'&&node.kind!=='goal')return null
 const ids=new Set(node.unitIds.filter(id=>units.has(id)))
 const update=storyNodeUpdate(v,node,units)
 const lines=nodeLines(v,turn,node,units,includeTurnText)
 const quoted=update&&lines.some(l=>storyPublicSources(v,l).some(q=>q.seq===update.seq))
 if(!lines.length&&!ids.size)return null
 const primary=snapshot.preferences.aiParticipation==='full'&&node.kind==='unit'?(focusLine&&lines.includes(focusLine)?focusLine:fullLead(lines)):undefined
 if(primary){
  const steps=relatedSteps(lines,primary)
  const owned=[...new Set([...ids,...primary.unitIds])].filter(id=>units.has(id))
  return <div data-story-inspector=""><p data-story-reading={primary.interpretation??'model'} dir="auto">{storyReadingText(primary,lang)}</p>
   <StepDisclosures steps={steps} v={v} turn={turn} lang={lang} t={t} onEvidence={onEvidence}/>
   <ActualIssues v={v} ids={owned} lang={lang}/>
   <MapDeferredStages className="dsv-p025-receipts" count={owned.length} summary={say(lang,'查看依据与操作','Sources and actions')}>{()=><>
    <StorySources inside line={primary} v={v} turn={turn} lang={lang} t={t} onEvidence={onEvidence}/>
    {update&&!storyPublicSources(v,primary).some(l=>l.seq===update.seq)?<StoryStatement line={update} v={v} turn={turn} lang={lang} t={t} onEvidence={onEvidence}/>:null}
    {lines.filter(l=>l!==primary&&!steps.includes(l)&&!sameStoryText(l.text,primary.text)).map(l=><StoryStatement key={ident(l)} line={l} v={v} turn={turn} lang={lang} t={t} onEvidence={onEvidence}/>)}
    <StoryOperations grant={grant} raw v={v} ids={owned} snapshot={snapshot} turn={turn} lang={lang} t={t} onEvidence={onEvidence}/>
   </>}</MapDeferredStages>
  </div>
 }
 return <div data-story-inspector="">{update&&!quoted?<StoryStatement line={update} v={v} turn={turn} lang={lang} t={t} onEvidence={onEvidence}/>:null}{lines.map(l=><div key={ident(l)}><StoryStatement line={l} v={v} turn={turn} lang={lang} t={t} onEvidence={onEvidence}/></div>)}
  {ids.size?<MapDeferredStages className="dsv-p025-receipts" count={ids.size} summary={say(lang,'逐次查看操作','View individual actions')}>{()=><StoryOperations grant={grant} raw={!lines.length} v={v} ids={[...ids]} snapshot={snapshot} turn={turn} t={t} lang={lang} onEvidence={onEvidence}/>}</MapDeferredStages>:null}
 </div>
}
export function StorySources({line:v,v:turnView,turn,lang,t,onEvidence,inside=false}:{line:StoryLine;v:TurnStory;turn:TurnRef;lang:Lang;t:T;onEvidence?:Open;inside?:boolean}){
 const source=v.turnSource
 if(source)return <details className="dsv-p025-receipts"><summary>{say(lang,'出处','Source')}</summary>
   <small>{say(lang,'第 '+turn.turnIndex+' 轮 · 消息 #'+source.eventSeq,'Turn '+turn.turnIndex+' · message #'+source.eventSeq)}</small>
   <JumpButton sessionId={turnView.index.sessionId} turn={turn.turnIndex} seq={source.eventSeq} quote={v.text} label={say(lang,'在对话中定位','Locate in chat')} t={t} quiet/></details>
 const quotes=storyPublicSources(turnView,v)
 const refs=(v.sourceRefs??v.unitIds.map(unitId=>({unitId,seq:undefined,callId:undefined}))).filter(r=>!(inside&&r.callId)&&!quotes.some(q=>q.seq===r.seq&&!r.callId))
 if(!onEvidence&&!quotes.length)return null
 const content=<>{quotes.map(q=><div key={ident(q)}><small>{say(lang,'公开原话 · 消息 #','Public update · message #')}{q.seq}</small><p dir="auto" style={{whiteSpace:'pre-wrap'}}>{q.text}</p><JumpButton sessionId={turnView.index.sessionId} turn={turn.turnIndex} seq={q.seq} quote={q.text} label={say(lang,'在对话中定位','Locate in chat')} t={t} quiet/></div>)}{onEvidence?refs.map((r,i)=><button className="dsv-btn is-quiet" type="button" key={JSON.stringify([r.unitId,r.seq,r.callId])}
   onClick={()=>onEvidence(r.unitId,r.callId?{toolCallId:r.callId,evidenceToolCallIds:[r.callId]}:undefined)}>{r.callId&&r.seq?(turnView.actions?.byCall.get(r.callId)?.heading??say(lang,'调用','Call'))+' #'+r.seq:r.seq?say(lang,'查看所属步骤 · 来源 #'+r.seq,'Open action · source #'+r.seq):say(lang,'查看步骤 '+(i+1),'Open action '+(i+1))}</button>):null}</>
 return inside?<div>{content}</div>:<details className="dsv-p025-receipts"><summary>{storyModelLabel(v,lang)?say(lang,'参考资料','Source material'):say(lang,'依据','Evidence')}</summary>{content}</details>
}
export function StoryOperations({v,ids,snapshot,turn,lang,t,onEvidence,grant,raw=false}:{grant?:CommandGrant;raw?:boolean;v:TurnStory;ids:readonly string[];snapshot:SnapshotResponse;turn:TurnRef;lang:Lang;t:T;onEvidence?:Open}){
 const groups=storyOperations(v,ids,raw,lang),seen=new Set(groups.flatMap(g=>g.members.map(c=>c.call.unitId)))
 const visible=new Set(ids)
 const earlier=raw?[...new Set(ids.map(id=>v.index.byUnit.get(id)?.id))].flatMap(s=>s?v.reading.historyByStage.get(s)??[]:[]).filter(l=>within(l,visible)):[]
 return <>{earlier.length?<details className="dsv-p025-receipts"><summary>{say(lang,'当时的说明','Earlier notes')}</summary>{earlier.map(l=><div key={ident(l)}><p dir="auto">{l.text}</p><StorySources line={l} v={v} turn={turn} lang={lang} t={t} onEvidence={onEvidence}/></div>)}</details>:null}<ol className="dsv-map-p025-receipts">{groups.map(group=>{
   const {heading,members,sharedState,partialCount}=group,first=members[0]
   // Exact repeated calls share only a common native receipt state. A mixed
   // group displays counts once; its original members retain their own states.
   // Returned status never asserts that a whole task succeeded.
   const uniform=sharedState&&(!partialCount||partialCount===members.length)?operationStateLabel(first,lang==='en'):''
   const notice=operationGroupNotice(group,lang==='en')
   const row=(c:OperationRecord,showState=true)=><><button type="button" className="dsv-phase-jump" disabled={!onEvidence}
      onClick={()=>onEvidence?.(c.call.unitId,{toolCallId:c.call.callId,evidenceToolCallIds:[c.call.callId]})}>{[showState?operationStateLabel(c,lang==='en'):'',say(lang,'记录 #'+c.call.seq,'Record #'+c.call.seq)].filter(Boolean).join(' · ')}</button>
      {grant&&['command','test','build'].includes(c.call.category)?<CommandDisclosure grant={grant} lang={lang} scope={{sessionId:snapshot.journey.sessionId,turnId:turn.turnId,unitId:c.call.unitId,callId:c.call.callId,seq:c.call.seq}}/>:null}</>
   return <li key={group.id}>{members.length>1?<details className="dsv-p025-receipts"><summary>{heading} × {members.length}{notice?' · '+notice:''}</summary>{uniform&&!notice?<small>{uniform}</small>:null}<ol>{members.map(c=><li key={c.call.callId}>{row(c,!uniform)}</li>)}</ol></details>:<>{heading} {row(first)}</>}</li>
 })}{[...new Set(ids)].filter(id=>!seen.has(id)).map((id,i)=><li key={id}><button type="button" className="dsv-phase-jump" disabled={!onEvidence}
    onClick={()=>onEvidence?.(id)}>{say(lang,'查看步骤记录 '+(i+1),'View action record '+(i+1))}</button></li>)}</ol></>
}
