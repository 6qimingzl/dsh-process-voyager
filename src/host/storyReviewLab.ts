/** Non-dispatching development seam. No imports of execute(), provider clients,
 * scheduler, filesystem or session readers. No automatic registration or jobs.
 * The host's checked, current generation boundary supplies this object; JSON
 * from a model/browser/user cannot supply live functions or an owner signal. */
import type {SnapshotResponse} from '../core/types.ts'
import type {JourneyBuilder} from '../core/journey.ts'
import {indexStory} from '../core/story/stages.ts'
import {readStory, type StoryReadOptions} from '../core/story/reading.ts'
import {prepareStory,type StoryReviewer} from '../core/story/author.ts'
import type {StoryFrame,AuthorBase} from '../core/story/authorSources.ts'
import {BUILD_ID} from '../core/buildIdentity.ts'
import {STORY_READING_DEV} from '../core/story/flag.ts'
interface IsolatedOwner {
  snapshot:SnapshotResponse
  peer:AbortSignal
  builder:Pick<JourneyBuilder,'generationNotesForUnit'>
  /** From the host's existing live gate, peer/route/date specific, not the
   * existence of data. Loss of this grant invalidates all in-flight drafts. */
  gateOpen:boolean
  /** The same live base the existing generation admission selected. */
  base:AuthorBase
}
/** Statically reachable, isolated stage preparation/adoption/readback. Emit a
 * packet for an already opted-in owner GET only if the explicit reviewer passed.
 * This does NOT register a provider hook; normal summary calls stay untouched. */
export function controlledStoryReading(
  current:()=>IsolatedOwner|undefined, anchorId:string, suppliedAnswer:unknown,
  independentlyReview:StoryReviewer|undefined, readOptions:StoryReadOptions,
  now:()=>number=Date.now, language:'zh'|'en'='zh'
) {
  if(!STORY_READING_DEV)return
  const first=current(),peer=first?.peer
  if(!first?.gateOpen||!peer||peer.aborted)return
  const normalized=new WeakMap<SnapshotResponse,SnapshotResponse>()
  const frame=():StoryFrame|undefined=>{
    const x=current()
    if(!x?.gateOpen||x.peer!==peer||peer.aborted||x.snapshot.publicGoalView?.build!==BUILD_ID)return
    const original=x.snapshot
    let s=normalized.get(original)
    if(!s){s=original.hostBuildId===BUILD_ID?original:{...original,hostBuildId:BUILD_ID}; normalized.set(original,s)}
    const j=s.journey,t=j.turns.at(-1)
    const ix=t&&indexStory(j,t.turnId,{evidence:s.storyEvidence})
    if(!ix)return
    return {snapshot:s,index:ix,generationNotes:uid=>x.builder.generationNotesForUnit(uid,true)}
  }
  const f=frame(),anchor=f?.index.byUnit.get(anchorId)
  if(!f||!anchor||!first.base.targetUnitIds.includes(anchorId))return
  const ids=first.base.targetUnitIds.filter(uid=>{
    const stage=f.index.byUnit.get(uid);return stage&&stage.goalSeq===anchor.goalSeq&&stage.lane===anchor.lane
  })
  const draft=prepareStory(frame,first.base,ids,{now:now(),language})
  if(!draft)return
  const receipt=draft.review(suppliedAnswer,independentlyReview,now()),last=frame()
  if(!last)return
  const reading=readStory(last.index,receipt.project(last.snapshot,last.index,now()),readOptions)
  receipt.registerOnHost(peer)
  return {reading,diagnostics:receipt.trace(),revoke:receipt.revoke}
}
