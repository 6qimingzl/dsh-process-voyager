import type {StoryCall, StoryIndex, StoryStage} from './stages.ts'

export type Meaning = 'purpose' | 'finding' | 'change' | 'result' | 'blocker' | 'next'
export interface StorySourceRef { unitId:string; seq:number; callId?:string }
export interface StoryTurnSource {
  turnId:string; turnIndex:number; goalSeq:number; eventSeq:number; kind:'goal'|'progress'|'reply'
}
export type StoryPath={role:'spine'}|{role:'support'|'detour'|'ruled_out';parentUnit?:string}
export interface StoryLine {
  /** Assigned on local adoption only. Never supplied by the language model. */
  archiveRevision?:number
  /** Cited event locating the work, independent of the latest evidence. */
  focusSeq?:number
  heading?:string
  path?:StoryPath
  sameWorkspace?:boolean
  closeout?:boolean
  kind: Meaning | 'context'
  text: string
  /** Membership and exact disclosure time are separate. A newly appended
   * command in the same unit does not republish an older conclusion. */
  unitIds: readonly string[]
  seq: number
  origin: 'reported' | 'model' | 'fact'
  /** Local selection is not entailment; an AI proposal remains attributed,
   * may not alter status, and cannot replace the independently read record. */
  interpretation?:'source-selected'|'model-proposal'
  /** Independently matched public source text from the current owner GET.
   * Never parse model-supplied attachments; available for on-demand reading. */
  sourceNotes?: readonly {unitId:string;seq:number;text:string}[]
  sourceRefs?: readonly StorySourceRef[]
  /** Standalone, currently authorized public events need no fictional unit. */
  turnSource?: StoryTurnSource
  /** IDs assigned/validated by the caller from source relationships, never
   * arbitrary model strings. One ID identifies one independent assertion. */
  claimId?: string
  supersedes?: readonly string[]
  /** The one request/plan (not incidental supporting evidence) still open. */
  stateRef?: StorySourceRef
  /** Revalidated source, not a revalidated current judgment. */
  historyOnly?: boolean
  /** Non-semantic receipt (e.g. a successful write); use only as a fallback. */
  supporting?: boolean
  /** Upstream verified a deliverable, an actual verification, or a specific open item. */
  outcomeRole?: 'deliverable'|'verification'|'remaining'
}
// Source addresses establish provenance. Multiple independent decisions
// can share the same paragraph, so they cannot serve as a step identity.
export function fullLead(lines:readonly StoryLine[]){
  const choices=lines.filter(l=>l.origin==='model'&&l.kind!=='context'&&!l.supporting)
  // A new *purpose* describes the current action. It must not mask an
  // earlier decision, verified change or finding in the stage outline.
  return newestClaim(choices.filter(l=>l.kind!=='purpose'))??newestClaim(choices)
}

function newestClaim(lines:readonly StoryLine[]){
  return [...lines].sort((a,b)=>Number(!!a.historyOnly)-Number(!!b.historyOnly)||
    b.seq-a.seq||Number(b.path?.role==='spine')-Number(a.path?.role==='spine')||
    Number(!!b.heading)-Number(!!a.heading))[0]
}

// A title and a dependency answer different questions. Keep route changes
// independent of the stage's presentation choice.
export function stageRouteLead(lines:readonly StoryLine[]){
  return newestClaim(lines.filter(l=>l.origin==='model'&&!l.supporting&&l.kind!=='context'&&
    (l.path?.role==='spine'||l.path?.parentUnit)))
}

export function relatedSteps(lines:readonly StoryLine[],primary:StoryLine){
  const selected:StoryLine[]=[]
  const texts=new Set([normalize(primary.text)])
  const headings=new Set(primary.heading?[normalize(primary.heading)]:[])
  for(const line of [...lines].sort((a,b)=>b.seq-a.seq)){
    if(line.origin!=='model'||line.kind==='context'||line.supporting||
       !line.heading||!line.sourceRefs?.length)continue
    const title=normalize(line.heading),text=normalize(line.text)
    if(headings.has(title)||texts.has(text))continue
    texts.add(text)
    headings.add(title)
    selected.push(line)
  }
  return selected.sort((a,b)=>a.seq-b.seq)
}

// The archive, the owner cache and the UI must agree about what a revision replaces.
export function readingIdentity(l:StoryLine){
  return JSON.stringify([l.origin,l.kind,l.sourceRefs?.map(r=>[r.unitId,r.seq,r.callId]),l.focusSeq??l.seq])
}

// The replacement unit is a claim. Once an evidence address has sibling
// claims, update just the matching subject, preserving the other decisions.
export function revisionRemainder(previous:readonly StoryLine[],incoming:readonly StoryLine[]){
  const next=new Map<string,Set<string>>(),counts=new Map<string,number>()
  for(const l of incoming){
    const key=readingIdentity(l),group=next.get(key)??new Set<string>()
    group.add(l.heading||l.text)
    next.set(key,group)
  }
  for(const l of previous){
    const key=readingIdentity(l)
    counts.set(key,(counts.get(key)??0)+1)
  }
  return previous.filter(l=>{
    const key=readingIdentity(l),group=next.get(key)
    if(!group)return true
    return counts.get(key)!>1&&group.size===1&&!group.has(l.heading||l.text)
  })
}

export function reconcileReadings(saved:readonly StoryLine[],live:readonly StoryLine[]){
  if(!live.length)return saved
  if(!saved.length)return live
  return [...live,...revisionRemainder(saved,live)]
}

export interface Chapter {
  id: string
  evidence: readonly string[]
  /** Only currently admitted, non-retired meanings; one chapter per stage. */
  lines: StoryLine[]
  /** Attributed, dated material for an explicitly opened history, never for
   * a current instruction. The original evidence remains separately navigable. */
  history: StoryLine[]
}
export interface Reading {
  chapters: Chapter[]
  /** Chronological, turn-owned statements, not nodes attached to nearby calls. */
  turnHistory: StoryLine[]
  /** Used only in expanded history, including stages with no current paragraph. */
  historyByStage: ReadonlyMap<string,readonly StoryLine[]>
  live: StoryLine[]
  changes: StoryLine[]
  outcome: StoryLine[]
  onlyOperations: string[]
}
export interface StoryReadOptions {
  active: boolean
  /** True only for an observed turn end, not lack of activity, disconnect or idle. */
  completed?: boolean
  /** Lower (exclusive) and upper (inclusive) bounds of the authorized unread snapshot. */
  after?: number
  through?: number
  /** Compatibility input only. A unit can contain several requests; a unit ID
   * alone cannot keep an old wait alive after its own request is answered. */
  currentBlockers?: ReadonlySet<string>
  currentBlockerRefs?: readonly StorySourceRef[]
  currentNextRefs?: readonly StorySourceRef[]
  /** Validated same-scope invalidations even if a replacement is not readable. */
  retiredClaimIds?: ReadonlySet<string>
}
type Placement = {
  line:StoryLine; goal:number; owner:string; stage?:StoryStage; exact:boolean
}
const pos = (n:unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0
const normalize = (s:string) => s.normalize('NFC').trim().replace(/\s+/gu,' ')
const sameRef = (a:StorySourceRef,b:StorySourceRef) =>
  a.unitId === b.unitId && a.seq === b.seq && a.callId === b.callId
function mark(p:Placement) {
  // Do not conflate identical statements made about different agents/tasks.
  return JSON.stringify([p.goal,p.stage?.id??p.line.turnSource?.kind??p.owner,normalize(p.line.text)])
}

// Scope the lookup to one read. A reused call ID still needs the exact
// stage, unit and event address of one of its original occurrences.
function callLookup(){
  const stages=new Map<StoryStage,Map<string,StoryCall[]>>()
  return (stage:StoryStage,id:string)=>{
    const groups=stage.operations
    if(groups.length===1&&groups[0].length===1)return groups[0][0].callId===id?groups[0]:undefined
    let calls=stages.get(stage)
    if(!calls){
      calls=new Map<string,StoryCall[]>()
      for(const group of groups)for(const call of group){
        const entries=calls.get(call.callId)
        if(entries)entries.push(call)
        else calls.set(call.callId,[call])
      }
      stages.set(stage,calls)
    }
    return calls.get(id)
  }
}

/** Input is ephemeral and already authorized. We check placement, not truth.
 * Do not use sequence-in-range as a substitute for validating a source event
 * or its owner before calling this function. */
function locate(index:StoryIndex,line:StoryLine,calls:ReturnType<typeof callLookup>):Placement|undefined {
  if (!line.text?.trim() || !pos(line.seq) || line.seq > index.revision) return
  const t = line.turnSource
  if (t) {
    if (line.sourceRefs?.length || line.unitIds.length || (!Number.isSafeInteger(t.turnIndex) || t.turnIndex < 0) ||
        t.turnId !== index.turnId || t.turnIndex !== index.turnIndex ||
        t.eventSeq !== line.seq || line.origin === 'model') return
    const cuts = index.goalSeqs
    // Avoid fallthrough to a later goal even when a past quote remains readable.
    let ownerGoal = 0
    for (const cut of cuts) { if (cut > t.eventSeq) break; ownerGoal = cut }
    if (t.goalSeq !== ownerGoal ||
        (t.kind === 'goal' ? t.eventSeq !== ownerGoal || line.kind !== 'purpose' :
         (t.kind !== 'progress' && t.kind !== 'reply') || line.kind !== 'context')) return
    return {line,goal:ownerGoal,owner:'turn',exact:true}
  }
  const units = new Set(line.unitIds)
  if (!units.size || units.size !== line.unitIds.length) return
  const refs = line.sourceRefs
  let anchor:StoryStage|undefined
  if (refs !== undefined) {
    if (!refs.length) return
    const referenced = new Set<string>()
    const focus=line.origin==='model'?line.focusSeq??line.seq:line.seq
    if(!refs.some(r=>r.seq===line.seq))return
    for (const r of refs) {
      const span = index.span.get(r.unitId), stage = index.byUnit.get(r.unitId)
      if (!units.has(r.unitId) || !span || !stage || !pos(r.seq) ||
          r.seq < span[0] || r.seq > span[1] || r.seq > line.seq) return
      if (r.callId !== undefined && !calls(stage,r.callId)?.some(c=>
          c.unitId===r.unitId && (c.seq===r.seq || c.resultSeq===r.seq))) return
      if (r.seq === focus) {
        if (anchor && anchor !== stage) return // ambiguous placement
        anchor = stage
      }
      referenced.add(r.unitId)
    }
    if (referenced.size !== units.size) return
  } else {
    // Legacy prose has a coverage address but no exact discovery timestamp;
    // keep it as attributed history only. It cannot become an unread change.
    if (line.kind !== 'context') return
    for (const id of units) {
      const end = index.span.get(id)?.[1]
      if (end === undefined || end > line.seq) return
      if (end === line.seq) {
        const s = index.byUnit.get(id)
        if (anchor && s !== anchor) return
        anchor = s
      }
    }
  }
  if (!anchor) return
  for (const id of units) {
    const s=index.byUnit.get(id)
    if (!s || s.goalSeq !== anchor.goalSeq || (s.lane !== anchor.lane && !((line.closeout||line.sameWorkspace)&&line.origin==='model'))) return
  }
  return {line,stage:anchor,goal:anchor.goalSeq,owner:'lane:'+anchor.lane,exact:!!refs}
}
function verifiedState(p:Placement,options:StoryReadOptions):boolean {
  const l=p.line
  if (l.kind !== 'blocker' && l.kind !== 'next') return true
  if (l.kind === 'next' && !options.active) return false
  const ref=l.stateRef
  if (!ref || !l.sourceRefs?.some(r=>sameRef(ref,r))) return false
  const currently = l.kind === 'blocker' ? options.currentBlockerRefs : options.currentNextRefs
  return !!currently?.some(r=>sameRef(ref,r))
}
function oneEach(rows:readonly Placement[],limit=Infinity):StoryLine[] {
  const out:StoryLine[]=[],seen=new Set<string>(),sameEvent=new Set<string>()
  for (const r of rows) {
    const k=mark(r)
    const eventText=JSON.stringify([r.line.seq,normalize(r.line.text),r.line.interpretation==='model-proposal'?'proposal':'source'])
    if (seen.has(k) || (r.exact && sameEvent.has(eventText))) continue
    seen.add(k); if(r.exact) sameEvent.add(eventText); out.push(r.line)
    if (out.length>=limit) break
  }
  return out
}
const latestFirst=(a:Placement,b:Placement)=> b.line.seq-a.line.seq
const observed=(p:Placement)=>p.exact && (
  p.line.kind==='finding' || p.line.kind==='change' || p.line.kind==='result' ||
  p.line.turnSource?.kind==='progress' || p.line.turnSource?.kind==='reply'
)

/** One ephemeral read across all four surfaces. A return recap is a delta
 * over source events; a completion describes reported/verified deliverables,
 * never upgrades an observation, quote or process exit to a success. */
export function readStory(index: StoryIndex, admitted: readonly StoryLine[], opts:StoryReadOptions):Reading {
  const rows:Placement[]=[],calls=callLookup()
  for (const l of admitted) {const p=locate(index,l,calls); if (p) rows.push(p)}
  rows.sort(latestFirst)
  const retired=new Set<Placement>(), byClaim=new Map<string,Placement[]>()
  const retiredAt=new Map<Placement,number>()
  for(const p of rows) {
    const id=p.line.claimId
    if (id) {
      if (opts.retiredClaimIds?.has(id)) retired.add(p)
      const group=byClaim.get(id)??[]; group.push(p); byClaim.set(id,group)
    }
  }
  for(const p of rows) {
    if (!p.exact) continue
    // All or nothing for a revision edge: an ambiguous ID, cross-owner link,
    // same-sequence tie or time reversal cannot retire someone else's claim.
    for(const id of p.line.supersedes??[]) {
      const old=byClaim.get(id)
      if (old?.length===1 && old[0]!.exact && old[0]!.goal===p.goal &&
          old[0]!.owner===p.owner && old[0]!.line.seq<p.line.seq) {
        const prior=old[0]!
        retired.add(prior); retiredAt.set(prior,Math.min(retiredAt.get(prior)??Infinity,p.line.seq))
      }
    }
  }
  const eligible=(p:Placement)=> p.exact && !p.line.historyOnly && !retired.has(p) && verifiedState(p,opts)
  // A call-only purpose describes an attempt, not a distinct conclusion.
  // When a newer account covers all of its calls, keep the earlier wording
  // in the evidence history. Public findings may legitimately share sources.
  const attemptsByCall=new Map<string,Set<string>[]>()
  const supersededAttempts=new Set<Placement>()
  for(const p of rows){
    const l=p.line
    if(!p.exact||retired.has(p)||l.origin!=='model'||l.kind!=='purpose'||
       !l.sourceRefs?.length||l.sourceRefs.some(r=>!r.callId))continue
    const calls=new Set(l.sourceRefs.map(r=>JSON.stringify([p.goal,r.unitId,r.callId])))
    const keys=[...calls]
    const later=attemptsByCall.get(keys[0])
    if(l.historyOnly&&later?.some(group=>keys.every(k=>group.has(k)))){
      supersededAttempts.add(p)
      continue
    }
    for(const key of keys){
      const groups=attemptsByCall.get(key)??[]
      groups.push(calls)
      attemptsByCall.set(key,groups)
    }
  }
  const groups=new Map<string, {shown:Placement[]; history:Placement[]}>()
  for (const p of rows) if (p.stage && !p.line.supporting) {
    const g=groups.get(p.stage.id)??{shown:[],history:[]}
    const milestone=p.line.historyOnly&&p.line.origin==='model'&&p.exact&&
      (p.line.kind==='finding'||p.line.kind==='change'||p.line.kind==='result'||p.line.kind==='purpose')&&!retired.has(p)
    const historical=supersededAttempts.has(p)||(!eligible(p)&&!milestone) || p.line.kind==='context'
    ;(historical?g.history:g.shown).push(p)
    groups.set(p.stage.id,g)
  }
  const chapters:Chapter[]=[],onlyOperations:string[]=[]
  const historyByStage=new Map<string,readonly StoryLine[]>()
  for(const s of index.stages) {
    const g=groups.get(s.id)
    if (g?.history.length) historyByStage.set(s.id,oneEach(g.history))
    if (g?.shown.length) chapters.push({id:s.id,evidence:s.unitIds,lines:oneEach(g.shown),history:oneEach(g.history)})
    else onlyOperations.push(s.id)
  }
  const allCurrent=rows.filter(p=>p.goal===index.currentGoal)
  const current=allCurrent.filter(eligible)
  const blockers=current.filter(p=>p.line.kind==='blocker')
  // An unstructured statement is attributed prose, not a durable state.
  // Keep only the newest turn update on the default surface: an old "waiting"
  // paragraph may no longer apply. All public events stay in turn history.
  const reports=current.filter(p=>p.line.turnSource && p.line.turnSource.kind!=='goal')
  // An adopted synthesis already includes its cited update. Keep the original
  // in history, not a second copy of the same news on the live card.
  const newest=reports[0]
  const report=newest?.line.turnSource?.kind==='progress'&&!current.some(p=>p.line.interpretation==='model-proposal')&&current.some(p=>
    p.line.origin==='model'&&p.line.interpretation!=='model-proposal'&&observed(p)&&p.line.sourceRefs?.some(r=>!r.callId&&r.seq===newest.line.seq))
    ?undefined:newest
  const facts=current.filter(p=>observed(p) && !p.line.turnSource && !p.line.supporting && p.line.interpretation!=='model-proposal')
  const interpretations=current.filter(p=>p.line.interpretation==='model-proposal' &&
    (!newest||normalize(p.line.text)!==normalize(newest.line.text)))
  // A side investigation is valuable in the map. In the brief, keep
  // the latest real finding above an explanation of an individual operation.
  const development=interpretations.find(p=>p.line.kind!=='purpose')
  const lead=development??interpretations[0]
  const next=current.filter(p=>p.line.kind==='next')
  const purpose=current.filter(p=>p.line.kind==='purpose'&&!p.line.turnSource&&p.line.interpretation!=='model-proposal')
  const goal=current.find(p=>p.line.turnSource?.kind==='goal')
  const fallback=current.filter(p=>p.line.supporting)
  // During a genuinely active turn, a new public update changes "now", not
  // the validity of an earlier stage's still-authorized account. The caller
  // has already renewed the exact Story source proof; never use a cached old
  // context, unproved note or another execution lane as today's explanation.
  const latestLane=index.stages.at(-1)?.lane
  const previousReading=(opts.active||opts.completed)&&!current.some(p=>p.line.origin==='model'&&p.line.interpretation&&
      p.line.kind!=='context')?allCurrent.find(p=>p.exact&&p.line.historyOnly&&p.line.origin==='model'&&
      !!p.line.interpretation&&!!p.line.sourceRefs?.length&&p.stage?.lane===latestLane&&
      ['finding','change','purpose','result'].includes(p.line.kind)&&!retired.has(p)):undefined
  const reply=report?.line.turnSource?.kind==='reply'?[report]:[]
  const outcomes = current.filter(p=>!p.line.supporting && p.line.interpretation===undefined && (p.line.kind==='result' ||
    (p.line.origin==='fact' && !!p.line.outcomeRole && p.line.kind==='finding')))
  const completed=opts.completed===true && !opts.active
  const outcome=completed?oneEach([...blockers,...[...reply,...outcomes].sort(latestFirst)],3):[]
  const freshFacts=[...facts]
  if(report) freshFacts.push(report)
  freshFacts.sort(latestFirst)
  const headline=blockers[0]??freshFacts[0]??purpose[0]??fallback[0]??goal
  // Reserve a place for a genuinely current next action alongside the news.
  // No slot is padded with a tool statistic, generic status or a stale plan.
  // Legacy model output is already authorized for this projection. If the
  // only alternative is counts, show one attributed reading, never as a delta.
  const context=allCurrent.find(p=>p.line.kind==='context'&&p.line.origin==='model'&&
    !p.line.historyOnly&&!retired.has(p)&&p.stage===index.stages.at(-1))
  // A proposal is a reading suggestion, not an outcome. Give the newest
  // useful explanation and newest actual report separate slots on the live
  // surface, even if both have the same witness. Critical states still lead.
  const wrap=current.filter(p=>p.line.closeout&&p.line.origin==='model')
  const closedLead=wrap.find(p=>p.line.kind==='result'&&(!p.line.path||p.line.path.role==='spine'))??wrap.find(p=>p.line.path?.role==='spine')??wrap[0]
  const live=completed && closedLead ? oneEach([...blockers,closedLead,...reply,...wrap,...outcomes],3) :
    completed && (outcome.length||previousReading) ? oneEach([...blockers,...reply,...(previousReading?[previousReading]:[]),...outcomes],3) :
    oneEach(lead?[...blockers.slice(0,1),lead,...(report?[report]:goal?[goal]:[]),...next,...blockers,
      ...freshFacts,...purpose,...fallback,...(goal?[goal]:[])]:previousReading?
      [...blockers.slice(0,1),...(report?[report]:freshFacts.length?[freshFacts[0]]:goal?[goal]:[]),
        previousReading,...next,...blockers,...freshFacts,...purpose,...fallback]:
      [...(headline?[headline]:[]),...blockers,...next,...freshFacts,...purpose,
      ...(!freshFacts.length && !purpose.length?[...(context&&opts.active?[context]:[]),...fallback]:[])],3)
  const {after,through=index.revision}=opts
  let changes:StoryLine[]=[]
  if (after!==undefined && Number.isSafeInteger(after) && after>=0 && through===index.revision && after<through) {
    const known=new Set(allCurrent.filter(p=>p.exact && p.line.seq<=after &&
      (retiredAt.get(p)??Infinity)>after).map(mark))
    // Report prose is a dated record, not a timeless proposition. If the
    // speaker revisits A after publishing B, it is a fresh report of A. Fold
    // only adjacent equivalent reports; do not infer what caused the change.
    // The first event in the current run decides whether the reader saw it.
    let reportStart=report?.line.seq
    if (report) for(const p of reports.slice(1)) {
      if(mark(p)!==mark(report)) break
      reportStart=p.line.seq
    }
    const delta=current.filter(p=>p.line.seq>after && (p===report
      ? reportStart!==undefined && reportStart>after : !known.has(mark(p))))
    // A new user goal is useful when it changes a prior known goal. Mere
    // polling or an old explanation reappearing at a new unit end is not.
    const newGoal=delta.filter(p=>p.line.turnSource?.kind==='goal' && index.goalSeqs.some(c=>c<p.line.seq))
    const changedInterpretation=delta.filter(p=>p.line.interpretation==='model-proposal'&&
      (!report||normalize(p.line.text)!==normalize(report.line.text)))
    const important=delta.filter(p=>p.line.kind==='blocker')
    changes=oneEach([...(changedInterpretation.length?important.slice(0,1):important),
      ...changedInterpretation.slice(0,1),
      ...(changedInterpretation.length&&report&&delta.includes(report)?[report]:[]),
      ...newGoal,...important,
      ...delta.filter(p=>observed(p) && !p.line.supporting && (!p.line.turnSource || p===report))],3)
  }
  // Compress consecutive identical progress reports, not a genuine A→B→A
  // decision history. Do not attach these turn sources to unrelated stages.
  const turnHistory:StoryLine[]=[]
  let previousMark:string|undefined
  for(const p of [...rows].reverse()) if(p.line.turnSource) {
    const k=JSON.stringify([p.line.turnSource.kind,mark(p)])
    if(k!==previousMark) turnHistory.push(p.line)
    previousMark=k
  }
  return {chapters,turnHistory,historyByStage,live,changes,outcome,onlyOperations}
}