import {displayActionToken,displaySubject,displayPublicDomain} from './activity.ts'
/** Source projection for the opt-in story author. Not a transport, permission,
 * cache, or a replacement for the existing host dispatch/billing gate. */
import type {SnapshotResponse, ToolActivity} from '../types.ts'
import {BUILD_ID} from '../buildIdentity.ts'
import {scopedStoryNote, type SourceNote} from '../semanticNoteProof.ts'
import {safeSemanticText} from '../summarizer/semanticTypes.ts'
import {proseLooksInternalLeak, toolOutcomeFacts} from '../summarizer/narrative.ts'
import {containsPrivatePlaceholder, containsPrivateTargetText} from '../privateTarget.ts'
import type {StoryIndex} from './stages.ts'
import {sameExecutionScope} from '../facts.ts'
import type {GenerationRequest} from '../summarizer/prompts.ts'

// An operation's announced purpose is immutable. Its result is a second
// event, and cannot turn that purpose into a claim of success.
export function publicIntent(v:ToolActivity):string|undefined {
  const label=v.publicIntent&&v.targetSummary
  if(label&&safeAuthorText(label)&&/^[\p{L}\p{M}\p{N} ,.'’、，。()（）-]+$/u.test(label))return label
}
export function intentReceipt(v:ToolActivity):string|undefined {
  const intent=publicIntent(v)
  return intent?JSON.stringify({operation:v.intentCategory,intent}):undefined
}

export function narrowReceipt(v:ToolActivity,full=false):string {
  const object=full?(displaySubject(v)||displayPublicDomain(v)):''
  const subject=object&&safeAuthorText(object)&&!/[<>\[\]{}@]/u.test(object)?object:undefined
  const action=full&&v.toolName!=='present'&&v.toolName!=='read_image'?displayActionToken(v):''
  const o=toolOutcomeFacts(v), r=o.result
  return JSON.stringify({operation:v.intentCategory,outcome:o.outcome,
    ...(full&&v.toolName==='present'?{action:'present'}:{}),
    ...(full&&v.toolName==='read_image'?{action:'inspect_image'}:{}),
    ...(subject?{subject}:{}),
    ...(action?{action}:{}),
    ...(full&&v.searchReceipt?.noMatch?{matches:0}:{}),
    ...(r?.testsPassed!==undefined?{testsPassed:r.testsPassed}:{}),...(r?.testsFailed!==undefined?{testsFailed:r.testsFailed}:{}),
    ...(r?.nonExecuting?{nonExecuting:true}:{}),...(r?.cancelled?{cancelled:true}:{}),...(r?.timedOut?{timedOut:true}:{})})
}

export type StoryFrame = {
  // Host-only lifetime for re-reading an adoption. Never accepted from a GET.
  archiveId?:string
  // Host task authorization is a function, never a transport field or read ticket.
  taskScope?:()=>string|undefined
  coveredSources?:ReadonlySet<number>
  snapshot: SnapshotResponse
  index: StoryIndex
  wholeGoal?: string
  // Host-side generation witnesses (JourneyBuilder.generationNotesForUnit).
  // NEVER use a display-only note/proof, a transcript, or a provider response.
  generationNotes: (unitId: string) => readonly SourceNote[]
}
export type AuthorBase = Pick<GenerationRequest,'shouldSend'|'lateCoverageOnly'|'phase'|
  'targetUnitIds'|'outputBudget'|'generationLength'|'evidence'> & {afterSeq?:number}
export interface PublicSource {
  unitId: string
  stepId: string
  seq: number
  kind: 'reported' | 'receipt'
  intent?: true
  /** Whole attributed paragraph, or a structural outcome. Never raw stdout. */
  text: string
  callId?: string
  /** Private local binding, never appears in the model input. */
  version: string
}
export function safeAuthorText(value: unknown): value is string {
  // This bound protects a malformed payload, not the desired length of prose.
  return typeof value === 'string' && value.length > 0 && value.length <= 65536 &&
    safeSemanticText(value, value.length) === value && !proseLooksInternalLeak(value) &&
    !containsPrivatePlaceholder(value) && !containsPrivateTargetText(value)
}
export function authorReadScope(s: SnapshotResponse, now: number,archiveId?:string): string | undefined {
  const p=s.preferences, g=s.publicGoalView, m=s.modelStatus, destination=s.summaryProvenanceDestination
  const route=p.summaryModel ?? {mode:'follow'}, ticket=s.readOnlyLaneTicket
  if (!s.panelActive || s.hostCapabilityWarning || s.hostBuildId!==BUILD_ID ||
      !p.firstRunNoticeAck || p.factsOnly || p.paused || !['smart','full'].includes(p.aiParticipation ?? '') ||
      !s.preferenceScope?.expected || s.preferenceScope.readOnly || !m?.ok || !m.provider || !m.model ||
      !destination || !g || g.v!==1 || g.build!==BUILD_ID || g.sessionId!==s.journey.sessionId || g.latestSeq!==s.journey.latestSeq ||
      !/^[a-f0-9]{32}$/u.test(g.ownerEpoch) || !/^[a-f0-9]{32}$/u.test(g.challenge) ||
      typeof ticket!=='string' || !/^[a-f0-9]{48}$/u.test(ticket) ||
      !Number.isFinite(now) || !Number.isFinite(s.serverNow) || s.serverNow>now+2000 ||
      now>=s.serverNow+5000 || !Number.isFinite(g.remainingMs) || g.remainingMs<=0 || g.remainingMs>120000 ||
      now>=s.serverNow+g.remainingMs || (s.routePauses??(s.routePause?[s.routePause]:[])).some(r=>r.protocol==='summary'&&r.paused) ||
      (route.mode==='configured' && (route.provider!==m.provider || route.model!==m.model)) ||
      (route.mode==='local' && route.model!==m.model)) return
  // A new short ticket may renew the same owner epoch. The caller must present
  // that genuinely current ticket separately on every read; old text is never
  // shown during a gap. Changing route/owner/participation invalidates a draft.
  return JSON.stringify([BUILD_ID,archiveId??g.ownerEpoch,g.sessionId,p.aiParticipation,route.mode,m.provider,m.model,destination])
}

// A turn may contain several operation groups separated by a human decision
// or a standalone final reply. They are separate steps, not different authors.
// Only the same native executor and workspace may contribute tool evidence.
export function sameWorkspaceUnits(f:StoryFrame):string[]{
  const j=f.snapshot.journey,t=j.turns.at(-1)
  if(!t)return []
  const units=t.units.filter(u=>u.sessionId===j.sessionId&&u.turnId===t.turnId&&
    f.index.byUnit.get(u.unitId)?.goalSeq===f.index.currentGoal)
  const root=units.flatMap(u=>u.tools??[]).reverse().find(v=>!v.parentSessionId&&!v.runId)
  return units.filter(u=>(u.tools??[]).every(v=>root&&!v.parentSessionId&&!v.runId&&sameExecutionScope(root,v))).map(u=>u.unitId)
}
export function generationScope(f:StoryFrame,now:number){
  return f.taskScope ? f.taskScope() : authorReadScope(f.snapshot,now,f.archiveId)
}
export function storyMaterial(frame: StoryFrame, units: readonly string[], now: number, closing=false) {
  const {snapshot:s,index}=frame, j=s.journey, t=j.turns.at(-1), scope=generationScope(frame,now)
  const g=t?.publicUserGoal, first=index.byUnit.get(units[0])
  const objective = g?.truncated ? frame.wholeGoal : g?.text
  if(s.preferences.aiParticipation!=='full'&&objective&&Array.from(objective).length>2048)return
  if (!scope || !t || !first || !g || !safeAuthorText(objective) || !objective.startsWith(g.text) ||
      g.sessionId!==j.sessionId || g.turnId!==t.turnId || g.seq!==first.goalSeq ||
      j.sessionId!==index.sessionId || t.turnId!==index.turnId || j.latestSeq!==index.revision ||
      j.turns.filter(other=>other.turnId===t.turnId).length!==1 ||
      !units.length || units.length!==new Set(units).size) return
  // Never echo a local handle just because it happens to occur in an already
  // public note or in new prose. These strings never enter the wire envelope.
  const handles = new Set([j.sessionId,...j.turns.flatMap(turn=>[turn.turnId,...turn.units.flatMap(u=>[
    u.unitId,...u.stepIds,...u.toolCallIds,...(u.tools??[]).flatMap(v=>[v.parentSessionId,v.runId,v.backgroundJobId,v.batchId])
  ])])].filter((v):v is string=>!!v).map(v=>v.toLocaleLowerCase()))
  const long=[...handles].filter(v=>v.length>=8), short=new Set([...handles].filter(v=>v.length<8))
  const leaksHandle=(text:string)=>{const v=text.toLocaleLowerCase();return long.some(id=>v.includes(id))||
    (v.match(/[a-z0-9_:-]+/gu)??[]).some(id=>short.has(id))}
  if (leaksHandle(objective)) return
  const rows: PublicSource[]=[]
  const workspace=closing||s.preferences.aiParticipation==='full'?new Set(sameWorkspaceUnits(frame)):undefined
  const whole=workspace&&workspace.has(units[0])?workspace:undefined
  const owned=new Map<string,typeof t.units[number]|null>()
  for(const unit of t.units)owned.set(unit.unitId,owned.has(unit.unitId)?null:unit)
  for (const uid of units) {
    const stage=index.byUnit.get(uid), u=owned.get(uid)
    if (!stage || stage.goalSeq!==g.seq || (closing?!whole?.has(uid):stage.lane!==first.lane&&!whole?.has(uid)) || !u) return
    if (u.sessionId!==j.sessionId || u.turnId!==t.turnId) return
    for (const n of frame.generationNotes(uid)) {
      const ref={turnId:t.turnId,unitId:uid,stepId:n.stepId,eventSeq:n.seq}
      if(s.preferences.aiParticipation!=='full'&&Array.from(n.text).length>4096)continue
      if (!scopedStoryNote(j,ref,n) || !safeAuthorText(n.text) || leaksHandle(n.text)) return
      rows.push({kind:'reported',unitId:uid,stepId:n.stepId,seq:n.seq,text:n.text,
        version:JSON.stringify([stage.id,n.goalSeq,n.stepSeq,n.seq,n.time,n.text])})
    }
    for (const v of u.tools??[]) {
      const seq=v.resultSeq
      const intent=s.preferences.aiParticipation==='full'?intentReceipt(v):undefined
      const request=intent&&v.sessionId===j.sessionId&&v.turnId===t.turnId&&v.unitId===uid&&
        u.stepIds.includes(v.stepId)&&u.toolCallIds.includes(v.toolCallId)&&v.seq>=u.seqRange[0]&&v.seq<=u.seqRange[1]&&
        !leaksHandle(v.targetSummary??'')?intent:undefined
      if(request)rows.push({kind:'receipt',intent:true,unitId:uid,stepId:v.stepId,callId:v.toolCallId,seq:v.seq,text:request,
        version:JSON.stringify([stage.id,v.stepId,v.toolCallId,v.seq,request])})
      // Requests are evidence of intent only. Never turn an absent receipt into
      // a confirmed write, completed check, or a currently running operation.
      if (seq===undefined || v.endedAt==null) {
        if(!request&&s.preferences.aiParticipation==='full'&&seq===undefined&&v.endedAt==null&&
           v.sessionId===j.sessionId&&v.turnId===t.turnId&&v.unitId===uid&&u.stepIds.includes(v.stepId)&&
           u.toolCallIds.includes(v.toolCallId)&&v.seq>=u.seqRange[0]&&v.seq<=u.seqRange[1]){
          const text=narrowReceipt(v,true)
          if(!leaksHandle(displaySubject(v)||displayPublicDomain(v))&&!leaksHandle(displayActionToken(v)))rows.push({kind:'receipt',unitId:uid,stepId:v.stepId,callId:v.toolCallId,
            seq:v.seq,text,version:JSON.stringify([stage.id,v.stepId,v.toolCallId,v.seq,text])})
        }
        continue
      }
      if (!Number.isSafeInteger(seq) || seq<=v.seq || seq>u.seqRange[1] || v.seq<u.seqRange[0] ||
          (v.unitId!==undefined&&v.unitId!==uid) || v.turnId!==t.turnId || v.sessionId!==j.sessionId ||
          !u.stepIds.includes(v.stepId) || !u.toolCallIds.includes(v.toolCallId)) return
      const text=narrowReceipt(v,s.preferences.aiParticipation==='full')
      if (leaksHandle(displaySubject(v)||displayPublicDomain(v))||leaksHandle(displayActionToken(v))) return
      rows.push({kind:'receipt',unitId:uid,stepId:v.stepId,callId:v.toolCallId,seq,text,
        version:JSON.stringify([stage.id,v.stepId,v.toolCallId,v.seq,seq,v.endedAt,text])})
    }
  }
  rows.sort((a,b)=>a.seq-b.seq)
  // An exact sequence belongs to a unique public event. Never collapse two
  // different owners or guess which piece of evidence the model meant.
  if (!rows.length || new Set(rows.map(r=>r.seq)).size!==rows.length) return
  return {scope,goal:objective,goalSeq:g.seq,rows,leaksHandle}
}

/** Do not reveal a generation-only goal tail or label a model paraphrase a fact.
 * When authorization covers only a preview, take its first complete sentence. */
export function visibleStoryObjective(s:SnapshotResponse):string|undefined {
  const goal=s.journey.turns.at(-1)?.publicUserGoal
  if(!goal?.text||!safeAuthorText(goal.text))return
  if(!goal.truncated)return goal.text
  const first=[...new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(goal.text)][0]?.segment.trim()
  if(first&&/[。！？.!?]$/u.test(first)&&first.length<goal.text.length)return first
}
