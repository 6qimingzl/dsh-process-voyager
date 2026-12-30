import {stageOutline} from '../../core/story/taskOutline.ts'
import {reviewForTurn} from '../../core/summarizer/semanticRequest.ts'
import {AuditPanel} from './AuditPanel.tsx'
import {ActionOutline} from './ActionOutline.tsx'
import {activityHeading} from '../../core/story/activity.ts'
import * as React from 'react'
import type {SnapshotResponse,SummaryLevel} from '../../core/types.ts'
import type {StoryLine} from '../../core/story/reading.ts'
import type {BriefRef} from '../../core/taskBrief.ts'
import {operationSections,operationStateLabel,operationGroupNotice} from '../../core/story/operationRecords.ts'
import {taskBriefForJourney} from '../../core/taskBrief.ts'
import {useStoryPreview} from '../storyPreview.ts'
import {recapEvidenceResolver} from '../returnEvidence.ts'
import {useRemovedReadingFocus} from '../readingFocus.ts'
import {readingModes,readingModesInOrder} from '../liveReading.ts'
import {LIVE_READER_CSS} from '../liveReadingStyles.ts'
import {settingsLang} from './settingsStrings.ts'
import {JumpButton,type T} from './parts.tsx'
import {ReadGlyph} from './LivePublicNote.tsx'
import type {EvidenceOpenOptions} from './EvidenceDrawer.tsx'

type Lang='zh'|'en'
type EvidenceFn=(unitId:string, options?:EvidenceOpenOptions)=>void
// Full-participation proposals are a reading, not the timeline itself.
// Preserve one actual public update and the review at ordinary density.
// Extreme remains a one-line view.
const displayedStoryLines=(rows:readonly StoryLine[],level:SummaryLevel)=>{
 const readable=rows.filter(line=>!!line.turnSource||!!line.sourceRefs?.length)
 const publicUpdate=readable.filter(line=>line.origin==='reported'&&line.turnSource&&line.turnSource.kind!=='goal').sort((a,b)=>b.seq-a.seq)[0]
 const proposal=readable.find(line=>line.origin==='model'&&line.interpretation==='model-proposal'&&!line.historyOnly)
 const sameWords=(a:StoryLine,b:StoryLine)=>a.text.trim().normalize('NFC')===b.text.trim().normalize('NFC')
 const available=readable.filter(line=>!(publicUpdate&&line.origin==='model'&&sameWords(line,publicUpdate)))
 if(level==='extreme')return available.slice(0,1)
 const depth=level==='high'?2:3
 const necessary=[...new Set([available[0],proposal,publicUpdate].filter((line):line is StoryLine=>!!line&&available.includes(line)))]
 const chosen=proposal&&publicUpdate?new Set([...necessary,...available.filter(line=>!necessary.includes(line)).slice(0,Math.max(0,depth-necessary.length))]):new Set(available.slice(0,depth))
 // On the normal full reading path, the AI's own prose is the primary
 // reading; the authorized update is independent and still accessible.
 const ordered=available.filter(line=>chosen.has(line))
 if(!proposal||!ordered.includes(proposal))return ordered
 return [...ordered.filter(line=>line.origin==='fact'&&line.kind==='blocker'),proposal,
   ...ordered.filter(line=>line!==proposal&&!(line.origin==='fact'&&line.kind==='blocker'))]
}
type StoryView='ordinary'|'headline'|'evidence'
function sourceHits(s:SnapshotResponse,line:StoryLine,resolve=recapEvidenceResolver(s.journey)){
 return (line.sourceRefs??[]).map(ref=>{
  const tr=resolve.owner(ref.unitId);if(!tr)return null
  const hit=resolve({turnId:tr.turnId,turnIndex:tr.turnIndex,unitId:ref.unitId,callIds:ref.callId?[ref.callId]:undefined},ref.callId)
  return {hit,ref,turn:tr.turnIndex}
 })
}
const validLine=(s:SnapshotResponse,line:StoryLine,resolve=recapEvidenceResolver(s.journey))=>{
 if(line.turnSource)return true
 const hits=sourceHits(s,line,resolve);return !!hits.length&&hits.every(h=>!!h?.hit)
}
const isEarlierReading=(line:StoryLine)=>line.origin==='model'&&line.historyOnly===true
const isProposal=(line:StoryLine)=>line.origin==='model'&&line.interpretation==='model-proposal'&&!line.historyOnly
const isCurrentBlocker=(line:StoryLine)=>line.origin==='fact'&&line.kind==='blocker'
/** Reuse the two existing detail toggles; no new panel or duplicate reading.
 * Only a renderable full-mode interpretation may move other evidence behind
 * the toggle. Losing the interpretation immediately returns ordinary reading. */
export function foldedStoryReading(rows:readonly StoryLine[],s:SnapshotResponse,level:SummaryLevel){
 return s.preferences.aiParticipation==='full'&&displayedStoryLines(rows.filter(line=>validLine(s,line)),level).some(isProposal)
}
function rowsOwnedByCard(rows:readonly StoryLine[],s:SnapshotResponse,level:SummaryLevel){
 const readable=rows.filter(line=>validLine(s,line))
 return foldedStoryReading(readable,s,level)?readable:displayedStoryLines(readable,level)
}
export function StorySentences({rows,s,lang,level,t,onEvidence,view='ordinary'}:{rows:readonly StoryLine[];s:SnapshotResponse;lang:Lang;level:SummaryLevel;t:T;onEvidence?:EvidenceFn;view?:StoryView}){
 const resolve=React.useMemo(()=>recapEvidenceResolver(s.journey),[s.journey])
 const zh=lang==='zh'
 const fullQuote=(line:StoryLine)=>line.origin==='reported'&&line.turnSource?.kind!=='goal'&&
   (Array.from(line.text).length>180||line.text.split(/\r?\n/).length>3)
 const readable=rows.filter(line=>validLine(s,line,resolve))
 const chosen=displayedStoryLines(readable,level)
 // A proposal is the reading, not status. Its whole original source text
 // and linked action receipts are still accessible in the current card.
 const primary=chosen.find(isProposal)
 const report=chosen.find(l=>l.turnSource?.kind==='progress')
 const foreground=primary?.kind==='purpose'&&report&&report.seq>primary.seq?report:undefined
 // The main change and an independently cited check answer different
 // questions. Keep them together on a finished turn, without repeating
 // the full response or promoting an interpretation to native status.
 const check=primary?.closeout&&primary.kind!=='result'&&level!=='high'&&level!=='extreme'
   ?chosen.find(l=>l.closeout&&isProposal(l)&&l.kind==='result'&&l.text!==primary.text&&
      l.sourceRefs?.some(ref=>!primary.sourceRefs?.some(r=>r.seq===ref.seq))):undefined
 const shown=view==='headline'?chosen.filter(line=>line===primary||line===check||line===foreground||isCurrentBlocker(line)).sort((a,b)=>Number(b===foreground)-Number(a===foreground)):
  view==='evidence'?[...(primary?[primary]:[]),...(check?[check]:[]),...chosen.filter(isEarlierReading),...(primary?readable.filter(line=>line!==foreground&&!isProposal(line)&&!isEarlierReading(line)&&!isCurrentBlocker(line)):[])]:chosen
 const renderedSources=new Set<string>()
 return <>{shown.map((line,i)=>{
  const turn=line.turnSource,hits=sourceHits(s,line,resolve)
  const modelLabel=line.origin==='model'?(isEarlierReading(line)?(zh?'此前进展 · AI解读':'Earlier progress · AI interpretation'):line.interpretation==='source-selected'?(zh?'AI选编 · 公开说明':'AI-selected public updates'):(zh?'AI解读':'AI interpretation')):undefined
  const source=turn?.kind==='goal'?(zh?'任务原文':'Task request'):turn?.kind==='reply'?(zh?'查看原答复':'Original reply'):(zh?'查看原话':'Original update')
  const links=turn?<JumpButton sessionId={s.journey.sessionId} turn={turn.turnIndex} seq={turn.eventSeq} quote={line.text} label={source+' #'+turn.eventSeq} t={t} quiet/>:
    hits.map(h=>{
      if(!h)return null
      const id=JSON.stringify([h.ref.unitId,h.ref.callId??h.ref.seq])
      if(renderedSources.has(id))return null
      renderedSources.add(id)
      if(!h.ref.callId){
        const note=line.sourceNotes?.find(n=>n.seq===h.ref.seq&&n.unitId===h.ref.unitId)
        if(!note)return onEvidence&&h.hit?<button key={id} type="button" className="dsv-task-inline-link" onClick={()=>onEvidence(h.hit!.id,h.hit!.options)}>{(zh?'查看所属步骤 #':'View step for #')+h.ref.seq}</button>:null
        return <JumpButton key={id} sessionId={s.journey.sessionId} turn={h.turn} seq={h.ref.seq} quote={note.text} t={t} quiet label={(zh?'定位原话 #':'Locate update #')+h.ref.seq}/>
      }
      // Expanded task records already have one address per call.
      if(view==='evidence'||!onEvidence)return null
      return <button key={id} type="button" className="dsv-task-inline-link" onClick={()=>onEvidence(h.hit!.id,h.hit!.options)}>{zh?'操作 #':'Action #'}{h.ref.seq}</button>
    })
  const text=<p dir="auto" className="dsv-live-line">{line.text}</p>
  if(view==='evidence'&&(line===primary||line===check||isEarlierReading(line))){
   // These source texts come only from checkStoryDelivery's validated native
   // addresses. They are not a provider field or a second history request.
   const notes=(line.sourceNotes??[]).filter(n=>!shown.some(r=>r.origin==='reported'&&
      r.seq===n.seq&&r.text===n.text))
   const noteAt=(unitId:string,seq:number)=>notes.find(n=>n.unitId===unitId&&n.seq===seq)
   const otherLinks=hits.map((h,j)=>{
     if(!h||!Array.isArray(links))return null
     if(!h.ref.callId&&line.sourceNotes?.some(n=>n.unitId===h.ref.unitId&&n.seq===h.ref.seq))return null
     return links[j]
   })
   if(!otherLinks.some(Boolean)&&!hits.some((h,k)=>h&&Array.isArray(links)&&links[k]&&noteAt(h.ref.unitId,h.ref.seq)))return null
   return <div key={'source:'+line.seq+':'+i} className="dsv-task-context" data-rb-reading="" data-reading-origin={line.origin} data-story-cited-sources="">
     <span className="dsv-task-eyebrow">{zh?'依据':'Interpretation sources'}</span>
     {hits.map((h,j)=>{
       if(!h||h.ref.callId||!Array.isArray(links)||!links[j])return null
       const n=noteAt(h.ref.unitId,h.ref.seq)
       return n?<div key={n.unitId+':'+n.seq}><p dir="auto" className="dsv-live-line" data-story-cited-note="">{n.text}</p>{Array.isArray(links)?links[j]:null}</div>:null
     })}{otherLinks}</div>
  }
  return <div key={JSON.stringify([line.origin,line.seq,line.unitIds,line.kind,i])} className="dsv-semantic-line" data-summary-part={view==='headline'&&line===check?'check':undefined} data-story-line={line.kind} data-reading-origin={line.origin} data-story-interpretation={line.interpretation} data-rb-reading="">
   {modelLabel?<span className="dsv-task-eyebrow" data-story-source-label="">{view==='headline'&&line===check?(line.heading||(zh?'验证结果':'Verification')):modelLabel}</span>:null}
   {view==='ordinary'&&fullQuote(line)&&turn?<details className="dsv-live-goal-source" open={i===0||level==='low'||undefined}><summary>{turn.kind==='reply'?(zh?'完整答复':'Full reply'):(zh?'完整进展说明':'Full update')}</summary>{text}{links}</details>:<>{text}{view==='headline'&&(line===primary||line===check)||isEarlierReading(line)?null:links}</>}
  </div>
 })}</>
}

type CardProps={actionView?:{open:boolean;toggle:()=>void};returnOwner?:{from:number;to:number;actionId?:string};snapshot:SnapshotResponse;readingVisible?:boolean;t:T;onEvidence:EvidenceFn;selectedTurnId?:string;onChooseTurn?:(id?:string)=>void;onBriefLevel?:(l:SummaryLevel)=>void;onPath?:(ref:BriefRef)=>void}
export function StoryTaskBrief({snapshot:s,readingVisible=true,t,onEvidence,selectedTurnId,onChooseTurn,onBriefLevel,onPath,returnOwner,actionView}:CardProps){
 const j=s.journey,lang=settingsLang(),zh=lang==='zh',level=s.preferences.liveSummaryLevel
 const preview=useStoryPreview(s,readingVisible,lang,selectedTurnId)
 const turn=preview?.turn,latest=j.turns.at(-1),historical=!!selectedTurnId&&selectedTurnId!==latest?.turnId
 const facts=React.useMemo(()=>taskBriefForJourney(j,{turnId:selectedTurnId,factsOnly:true}),[j,selectedTurnId])
 const [localOpen,setExpanded]=React.useState(false),root=React.useRef<HTMLElement>(null),detail=React.useId()
 // Opening the map temporarily revokes the reading, so the disclosure
 // unmounts. Hold only the turn ID, never the text, while it is hidden.
 const [openStages,setOpenStages]=React.useState<string>()
 const expanded=actionView?.open??localOpen
 React.useEffect(()=>setExpanded(false),[selectedTurnId,j.sessionId,turn?.turnId])
 useRemovedReadingFocus(root,'[data-reading-origin]','[data-r12-live-more]')
 const resolve=React.useMemo(()=>recapEvidenceResolver(j),[j])
 if(!turn||!preview)return <section className="dsv-task-card dsv-reader" data-r12-task-brief="" aria-busy="true"><div className="dsv-task-eyebrow">{zh?'任务概览':'Task brief'}</div><p>{zh?'正在同步最新进展…':'Refreshing progress…'}</p></section>
 const toolIndex=new Map(turn.units.flatMap(u=>(u.tools??[]).map(t=>[t.toolCallId,t] as const)))
 const recent=turn.units.at(-1)?.tools??[]
 const recentTitle=activityHeading(recent,!zh)
 const active=!historical&&j.turnActive===true&&!turn.endRecorded
 const rows=preview.reading.live.filter(line=>!!line.turnSource||!!line.sourceRefs?.length)
 // The cursor can outlive its card (ack, historical selection, unavailable
 // interval). Subtract only lines owned by the recap actually on the screen.
 const ownsRecap=!historical&&!!returnOwner&&returnOwner.from===j.catchUp?.fromSeq&&returnOwner.to===j.catchUp?.toSeq
 const recap=ownsRecap?rowsOwnedByCard(preview.reading.changes,s,level):[]
 const records=preview.actions
 const sections=expanded?operationSections(preview.index,records,!zh):[]
 const cited=new Set(rows.flatMap(l=>l.origin==='model'?(l.sourceRefs??[]).map(r=>r.callId).filter(Boolean):[]))
 const calls=records.byCall.size
 const readsOnly=calls>0&&[...records.byCall.values()].every(row=>row.call.category==='read')
 const action=active&&s.panelActive===true&&readingVisible&&!s.hostCapabilityWarning&&s.serverNow<=Date.now()+2000&&Date.now()-s.serverNow<=5000?
  facts.intervention.find(v=>v.code==='approval-request'||v.code==='question-request'):undefined
 const showAction=action&&!(ownsRecap&&returnOwner?.actionId&&action.ref.callIds?.includes(returnOwner.actionId))
 // Prefer a newer action with a real open receipt to another rendering of
 // the same progress. Do not select an arbitrary lagging request or describe
 // a started write as a completed file.
 const running=turn.units.filter(u=>u.endedAt===undefined&&(j.activeUnitId?u.unitId===j.activeUnitId:['waiting_tool','waiting_background','thinking','retrying'].includes(u.status)))
 const frontier=running.length===1?running[0]:undefined
 const owned=frontier?.tools?.filter(c=>c.sessionId===j.sessionId&&c.turnId===turn.turnId&&
   c.unitId===frontier.unitId&&c.endedAt===undefined&&c.resultSeq===undefined&&
   c.intentCategory!=='ask_user'&&!c.approval&&Number.isSafeInteger(c.seq)&&c.seq<=j.latestSeq)
 const latestCall=owned?.length===1?owned[0]:undefined
 const fresh=active&&readingVisible&&!action&&!j.pendingConfirmation&&s.panelActive===true&&!s.hostCapabilityWarning&&
   s.serverNow<=Date.now()+2000&&Date.now()-s.serverNow<=5000
 // A proposal may cite a newly started or failed call; citation is not
 // an observed status and must not suppress the actual action/error row.
 const describedThrough=Math.max(0,...[...rows,...recap].filter(row=>row.interpretation!=='model-proposal').map(row=>row.seq))
 // The host's explicit active unit can still be running while a public
 // update arrives. Preserve that one actually open action, not old waits.
 const currentAddress=latestCall&&j.activeUnitId===frontier?.unitId&&frontier&&
   ['waiting_tool','waiting_background','thinking','retrying'].includes(frontier.status)&&!!j.activeUnitId&&!!resolve({turnId:turn.turnId,turnIndex:turn.turnIndex,unitId:latestCall.unitId,callIds:[latestCall.toolCallId]},latestCall.toolCallId)
 const liveHead=fresh&&latestCall&&(currentAddress||latestCall.seq>describedThrough)?latestCall.commandLabel||activityHeading([latestCall],!zh):''
 // Report a concrete step failure, not "the task failed". Don't carry that
 // failure forward when another tool has since started or returned.
 const latestToolEvent=fresh&&!liveHead?Array.from(toolIndex.values()).reduce((last,c)=>Math.max(last,c.seq,c.resultSeq??0),0):0
 const ended=latestToolEvent>describedThrough&&latestToolEvent<=j.latestSeq?Array.from(toolIndex.values()).filter(c=>
   c.seq===latestToolEvent||c.resultSeq===latestToolEvent):[]
 const failed=ended.length===1&&ended[0]?.resultSeq===latestToolEvent&&ended[0]?.endedAt!==undefined&&records.byCall.get(ended[0].toolCallId)?.state==='failed'?ended[0]:undefined
 const failedHit=failed?resolve({turnId:turn.turnId,turnIndex:turn.turnIndex,unitId:failed.unitId,callIds:[failed.toolCallId]},failed.toolCallId):null
 const failedHead=failedHit&&failed?activityHeading([failed],!zh):''
 const failedRow=failed&&records.byCall.get(failed.toolCallId)
 const subject=[...preview.reading.turnHistory].reverse().find(l=>l.turnSource?.kind==='goal')
 const recentEntries=expanded?[]:preview.entries?.filter(e=>!e.group.members.some(r=>
   liveHead&&r.call.callId===latestCall?.toolCallId||failedHead&&r.call.callId===failed?.toolCallId||
   action?.ref.callIds?.includes(r.call.callId))).slice(level==='low'?-5:level==='medium'?-3:-2)??[]
 const visibleRows=rows.filter(line=>line!==subject&&
   !recentEntries.some(e=>e.notes.some(n=>n.seq===line.seq&&n.text===line.text))&&
   !recap.some(r=>r.seq===line.seq&&r.text===line.text)&&!(action&&line.kind==='blocker'&&line.stateRef?.unitId===action.ref.unitId&&
   line.stateRef?.callId&&action.ref.callIds?.includes(line.stateRef.callId)))
 const foldFacts=foldedStoryReading(visibleRows,s,level)
 const showEarlierSources=displayedStoryLines(visibleRows.filter(line=>validLine(s,line,resolve)),level).some(isEarlierReading)
 const outline=readingVisible&&s.preferences.aiParticipation==='full'&&!s.preferences.paused&&!s.preferences.factsOnly&&onPath
   ?stageOutline(preview.reading.chapters):[]
 const sectionTitles=new Map(outline.map(step=>[step.id,step.line.heading||step.line.text]))
 const shown=displayedStoryLines(visibleRows.filter(line=>validLine(s,line,resolve)),level)
 const current=shown.find(isProposal)
 const focus=current?.sourceRefs?.find(r=>r.seq===(current.focusSeq??current.seq))
 const goTo=(ref:NonNullable<typeof focus>)=>onPath?.({turnId:turn.turnId,turnIndex:turn.turnIndex,
   unitId:ref.unitId,...(ref.callId?{callIds:[ref.callId]}:{})})
 const label=historical?(zh?'历史进展':'Earlier progress'):active?(zh?'任务概览':'Task brief'):(zh?'本轮进展':'This turn')
 const turnRef:BriefRef={turnId:turn.turnId,turnIndex:turn.turnIndex}
 return <section ref={root} className="dsv-task-card dsv-reader dsv-live-card" data-r12-task-brief="" data-r12-live-mode="story" data-turn-id={turn.turnId} data-anchor-key={historical?'brief-turn:'+turn.turnId:active?'judgment:active':'judgment:done'} aria-label={label}>
  <style>{LIVE_READER_CSS}</style><div className="dsv-live-overview" data-r12-live-overview="" data-r12-current="">
  <div className="dsv-live-head dsv-turn-bar">
   <strong>{label}</strong>
   {onChooseTurn&&j.turns.length>1?<div className="dsv-turn-nav">
    {historical?<button type="button" onClick={()=>onChooseTurn(undefined)}>{zh?'回到最新':'Latest'}</button>:null}
    <label className="dsv-turn-select">
     <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 3v4h4M2 7a6 6 0 1 1 1.3 5M8 4.7V8l2.3 1.4"/></svg>
     <span aria-hidden="true">{historical?t('nav.turn').replace('{n}',String(turn.turnIndex)):zh?'最新一轮':'Latest turn'}</span>
     <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><path d="m2.5 4.5 3.5 3.4 3.5-3.4"/></svg>
     <select value={historical?selectedTurnId:''} aria-label={zh?'选择轮次':'Choose a turn'} onChange={e=>onChooseTurn(e.target.value||undefined)}>
      <option value="">{zh?'最新一轮':'Latest turn'} · {t('nav.turn').replace('{n}',String(latest?.turnIndex))}</option>
      {j.turns.slice(0,-1).reverse().map(v=><option key={v.turnId} value={v.turnId}>{t('nav.turn').replace('{n}',String(v.turnIndex))}</option>)}
     </select>
    </label></div>:<span className="dsv-muted">{t('nav.turn').replace('{n}',String(turn.turnIndex))}</span>}
  </div>
  {action&&showAction?<div className="dsv-live-now is-action" data-r12-intervention="required">
   <span className="dsv-live-now-text">{zh?action.text:action.textEn}</span>{resolve(action.ref)?<button type="button" className="dsv-live-primary" onClick={()=>{const hit=resolve(action.ref);if(hit)onEvidence(hit.id,hit.options)}}>{zh?'查看请求':'Open request'}</button>:<JumpButton sessionId={j.sessionId} turn={turn.turnIndex} t={t} label={zh?'查看请求':'Open request'} quiet/>}
  </div>:null}
  {subject?<details className="dsv-live-goal-source" open={!preview.entries?.length&&!visibleRows.length&&!recap.some(r=>r.seq===subject.seq&&r.text===subject.text)||undefined} key={subject.seq}><summary><span className="dsv-goal-caption">{zh?'任务目标':'Task goal'}</span><span className="dsv-goal-preview" data-r12-goal="" dir="auto">{subject.text}</span></summary><StorySentences rows={[subject]} s={s} lang={lang} level={level} t={t}/></details>:null}
  {recentEntries.length?<><div className="dsv-live-label">{zh?'最近操作':'Recent actions'}</div>
   <ActionOutline entries={recentEntries} en={!zh} open={({group})=>{
    const c=group.members[0].call
    const hit=resolve({...turnRef,unitId:c.unitId,callIds:[c.callId]},c.callId)
    if(hit)onEvidence(hit.id,hit.options)
   }} note={line=>recap.some(r=>r.seq===line.seq&&r.text===line.text)?null:
    <div className="dsv-smart-note"><StorySentences rows={[line]} s={s} lang={lang} level={level} t={t}/></div>}/>
  </>:null}
  {!preview.entries&&!liveHead&&!failedHead&&!visibleRows.length&&recentTitle&&!subject&&!action&&!recap.length?<p className="dsv-live-line">{zh?'最近操作：':'Latest action: '}{recentTitle}</p>:null}
  {current?<div className="dsv-live-focus" data-story-progress-label="">
   <strong dir="auto">{current.heading||(active?(zh?'最新进展':'Current progress'):(zh?'本轮小结':'Summary'))}</strong>
   {focus&&onPath?<button type="button" className="dsv-task-inline-link" data-live-path="" onClick={()=>goTo(focus)}>{zh?'在图中定位':'Locate in map'} ↗</button>:null}
  </div>:null}
  <StorySentences rows={visibleRows} s={s} lang={lang} level={level} t={t} onEvidence={onEvidence} view={foldFacts?'headline':'ordinary'}/>
  {liveHead?<p data-story-current-action="" className="dsv-live-line">{zh?'当前操作 · ':'In progress · '}{liveHead}</p>:null}
  {failedHead&&failedHit?<div data-story-latest-failure=""><p className="dsv-live-line">{failedHead} · {failedRow&&operationStateLabel(failedRow,!zh)}</p><button type="button" className="dsv-task-inline-link" onClick={()=>onEvidence(failedHit.id,failedHit.options)}>{zh?'查看错误':'View error'}</button></div>:null}
  {!liveHead&&!failedHead&&!recentTitle&&!visibleRows.length&&!subject&&!action&&!recap.length?<p className="dsv-live-line">{readsOnly?(zh?'这轮有 '+calls+' 次查阅记录。':calls+' read attempts were recorded.') : !calls?(zh?'还没有新的进展记录。':'No progress has been recorded yet.'):(zh?'这轮有 '+calls+' 条操作记录。':calls+' actions were recorded in this turn.')}</p>:null}
  {outline.length>1?<details key={turn.turnId} className="dsv-live-stages" open={openStages===turn.turnId} onToggle={e=>setOpenStages(e.currentTarget.open?turn.turnId:undefined)}>
   <summary>{zh?'回看本轮阶段':'Review stages'} · {outline.length}</summary>
   <ol>{outline.map(({id,line,focus:ref})=><li key={id}>
    <button type="button" data-live-stage="" aria-current={ref.seq===focus?.seq?'step':undefined}
      title={line.text} onClick={()=>goTo(ref)}>
      <span dir="auto">{line.heading||line.text}</span><span aria-hidden="true">↗</span>
    </button>
   </li>)}</ol>
  </details>:null}
  <div className="dsv-live-more-row"><button type="button" className="dsv-live-more" data-r12-live-more="" aria-expanded={expanded} aria-controls={detail} onClick={actionView?.toggle??(()=>setExpanded(v=>!v))}><ReadGlyph kind="more"/>{expanded?(zh?'收起操作明细':'Hide actions'):foldFacts||showEarlierSources?(zh?'查看原话与操作明细':'View sources and actions'):(zh?'本轮操作明细':'Turn actions')}{calls?' · '+calls:''}</button></div>
  {expanded?<div id={detail} className="dsv-task-context"> {foldFacts||showEarlierSources||cited.size>0?<details className="dsv-inline-details" data-story-citations="" key={turn.turnId}>
   <summary>{zh?'概括引用':'Summary sources'}{cited.size?' · '+cited.size:''}</summary>
   {cited.size?<small className="dsv-citation-key"><span className="dsv-op-mark" data-cited="true"/>{zh?'下方标记的操作被概括引用':'Marked actions are cited in the summary'}</small>:null}
   <StorySentences rows={visibleRows} s={s} lang={lang} level={level} t={t} onEvidence={onEvidence} view="evidence"/>
  </details>:null}<div className="dsv-operation-list">{sections.map((section,i)=>{
   const heading=sectionTitles.get(section.id)??section.groups[0].heading
   return <OperationSection key={section.id} title={heading} num={i+1} section={section} zh={zh}
    content={()=>section.groups.map(group=>{
   const first=group.members[0];if(!first)return null
   const repeated=group.members.length>1
   // Within a file, keep alternating runs in time order. An address is
   // always an individual link so no source or error becomes unreachable.
   const address=(record:typeof first)=>{
     const call=record.call
     const hit=resolve({...turnRef,unitId:call.unitId,callIds:[call.callId]},call.callId)
     const state=operationStateLabel(record,!zh)
     const returned=call.resultSeq!==undefined&&!record.conflict&&call.outcome!=='edit-unknown'&&['confirmed','unknown'].includes(record.state??'')
     const tag=returned?'':state
     const citedByModel=cited.has(call.callId)
     const ref='#'+call.seq
     const label=[record.heading,state,ref,citedByModel?(zh?'概括引用':'Cited'):null].filter(Boolean).join(' · ')
     const badge=tag?<small data-state={record.state}>{tag}</small>:null
     if(!hit)return <span key={call.callId}>{repeated?'':record.heading} {ref} {badge}</span>
     return <button key={call.callId} type="button" className={repeated?'dsv-op-chip':'dsv-action-row'} data-story-operation={call.callId}
       title={label} aria-label={label} onClick={()=>onEvidence(hit.id,hit.options)}>
       {(!repeated||citedByModel)&&<span className="dsv-op-mark" data-cited={citedByModel} aria-hidden="true"/>}
       {repeated?<>{ref}{badge}</>:<><span className="dsv-op-title">{record.heading}{badge}</span>
       <span className="dsv-op-ref">{ref} <span aria-hidden="true">›</span></span></>}
     </button>
   }
   const runs:(typeof first)[][]=[]
   for(const member of group.members){
     const prior=runs.at(-1)
     if(prior&&prior[0].call.category===member.call.category)prior.push(member)
     else runs.push([member])
   }
   const changes=operationGroupNotice(group,!zh)
   return repeated?<details key={group.id} data-story-operation-group={group.id}>
    <summary><span>{group.heading}</span><span className="dsv-op-count">{group.fileSummary??('× '+group.members.length)}</span>{changes?<small>{changes}</small>:null}</summary>
    <div className="dsv-op-children">{runs.map(run=><div className="dsv-op-run" key={run[0].call.callId}>
     <span>{group.fileSummary?(run[0].call.category==='read'?(zh?'查阅':'Read'):(zh?'编辑':'Edit')):zh?'记录':'Record'}</span>
     <div>{run.map(address)}</div></div>)}</div>
   </details>:<div key={group.id}>{address(first)}</div>
  })}/>
  })}</div>{preview.index.unavailable.length?<details><summary>{zh?'查看其他原始记录':'View other records'}</summary>{preview.index.unavailable.map(uid=>{
   const hit=resolve({...turnRef,unitId:uid})
   return hit?<button key={uid} className="dsv-task-inline-link" type="button" onClick={()=>onEvidence(hit.id,hit.options)}>{zh?'查看操作记录':'View action record'}</button>:<JumpButton key={uid} sessionId={j.sessionId} turn={turn.turnIndex} t={t} label={zh?'查看本轮原始记录':'View original turn'} quiet/>
  })}</details>:null}
  {onPath&&!focus?<button type="button" className="dsv-task-inline-link" onClick={()=>onPath(turnRef)}>{zh?'在图中定位':'Locate in map'}</button>:null}</div>:null}
  {readingVisible&&s.preferences.aiParticipation==='full'&&!s.preferences.paused&&!s.preferences.factsOnly?
   <AuditPanel report={reviewForTurn(s,turn.turnId)} zh={zh} turn={turn.turnIndex} sessionId={j.sessionId} t={t}/>:null}
  {onBriefLevel?<div className="dsv-reader-levels" role="group" aria-label={t('level.label')}><span>{zh?'显示内容':'View detail'}</span>{readingModesInOrder.map(k=><button key={k} type="button" className="dsv-reader-level" aria-pressed={level===k} onClick={()=>onBriefLevel(k)}>{readingModes[k][lang]}</button>)}</div>:null}
  </div>
 </section>
}


function OperationSection({title,num,section,zh,content}:{
 title:string;num:number;section:ReturnType<typeof operationSections>[number];zh:boolean;content:()=>React.ReactNode
}){
 const [open,setOpen]=React.useState(false)
 const {count,status}=section
 const stats=[zh?count+' 次操作':count+(count===1?' action':' actions'),status].filter(Boolean).join(' · ')
 return <details className="dsv-action-section" data-operation-stage={num} open={open}
   onToggle={e=>setOpen(e.currentTarget.open)}>
   <summary><span dir="auto">{zh?'第 '+num+' 步':'Step '+num} · {title}</span><small>{stats}</small></summary>
   {open?<div className="dsv-operation-list">{content()}</div>:null}
 </details>
}
