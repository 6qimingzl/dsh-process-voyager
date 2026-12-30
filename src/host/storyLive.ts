import {prepareStory, type StoryReviewer} from '../core/story/author.ts'
import {generationScope,sameWorkspaceUnits, type AuthorBase, type StoryFrame} from '../core/story/authorSources.ts'
import type {SessionJourney,PluginPreferences} from '../core/types.ts'
import type {SourceNote} from '../core/semanticNoteProof.ts'
import {factScopeForUnit,combineFactScopes} from '../core/summarizer/textQuality.ts'
import {confirmationIssue, findingIssue} from '../core/summarizer/narrativeBoundaries.ts'
import {receiptClaim} from '../core/summarizer/receiptFacts.ts'

// Cheap, local checks against cited evidence. This is an attributed reading,
// never a source for operation status, authorization, accounting or completion.
// Editorial composition across public reports is verifiable without another
// model. Match whole source sentences (not arbitrary substrings) so a subject,
// negation, conditional clause or planned action cannot be silently swapped.
// Punctuation at a seam may change. The model chooses what to foreground and
// combine. Arbitrary new paraphrases require an independent semantic reviewer.
const sentences=new Intl.Segmenter(undefined,{granularity:'sentence'})
function units(text:string):string[][] {
  return [...sentences.segment(text.normalize('NFC'))].map(s=>s.segment.trim()
    .replace(/[.。]$/u,'').split(/[,，;；\n]+/u).map(x=>x.trim().replace(/\s+/gu,' ')).filter(Boolean))
    .filter(r=>r.length>0)
}
function composedFrom(text:string,notes:readonly {text:string}[]):boolean {
  const parts=units(text).flat(), candidates=new Map<string,{note:number;order:number;bits:string[]}[]>()
  if(!parts.length)return false
  const required:string[]=[],picked:string[]=[]
  const keep=(list:string[],bits:string[])=>{const key=JSON.stringify(bits);if(list.at(-1)!==key)list.push(key)}
  let order=0
  for(let note=0;note<notes.length;note++)for(const bits of units(notes[note].text)){
    if(note===notes.length-1)keep(required,bits)
    const list=candidates.get(bits[0])??[]
    list.push({note,order:order++,bits});candidates.set(bits[0],list)
  }
  const used=new Set<number>();let previous=-1
  for(let at=0;at<parts.length;){
    const matching=(candidates.get(parts[at])??[]).filter(c=>c.order>previous && c.bits.every((b,j)=>parts[at+j]===b))
    if(!matching.length)return false
    const best=matching.reduce((a,b)=>b.bits.length>a.bits.length?b:a)
    if(best.note===notes.length-1)keep(picked,best.bits)
    previous=best.order;used.add(best.note);at+=best.bits.length
  }
  // Without independent inference, an unrelated final sentence cannot stand
  // in for a correction or changed condition in that same newest report.
  return used.size===notes.length && picked.length===required.length && picked.every((s,i)=>s===required[i])
}
// High-confidence *local* contradictions only. Match the rest of a stated
// proposition exactly; a novel idiom, synonym or reorganized story is not a
// reason to fail. This catches a changed number/explicit negator/role order.
// It cannot determine arbitrary entailment; some false proposals can survive.
// Compare the same relation in context, including a subject before the
// predicate. Keep subject and object separate: unrelated negated clauses
// and changes to both arguments cannot establish a contradiction.
function relation(clause:string){
  const match=/(没有|不是|并未|并不|不曾|未|是|有|\bnot\b|\bnever\b)/iu.exec(clause)
  if(!match)return {negative:false,key:clause}
  const [verb]=match
  const before=clause.slice(0,match.index).trimEnd()
  const after=clause.slice(match.index+verb.length).trimStart()
  const copula=before.length>0&&(verb==='没有'||verb==='不是'||verb==='是'||verb==='有')
  return {negative:verb!=='是'&&verb!=='有',key:copula?JSON.stringify([before,after]):(before+' '+after).trim()}
}
const wordSegmenter=new Intl.Segmenter(undefined,{granularity:'word'})
const norm=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase()
const numeral=/[+−-]?\d+(?:,\d{3})*(?:\.\d+)?/gu
function directContradiction(text:string,notes:readonly {text:string}[]):boolean{
  const clauses=(text:string)=>units(text).flat().flatMap(c=>c.split(/[：:]/u)).map(norm)
  const original=notes.flatMap(n=>clauses(n.text))
  const polarity=new Map(original.map(c=>{const r=relation(c);return [r.key,r.negative] as const}))
  const candidates=clauses(text)
  for(const c of candidates){
    const claim=relation(c)
    if(polarity.has(claim.key)&&polarity.get(claim.key)!==claim.negative)return true
    if(original.includes(c))continue
    // Detect the literal promotion of a restricted consequent to an
    // unconditional sentence. No requirement that a paraphrase reuse any
    // particular conjunction (conditions may be expressed differently).
    if(notes.some(n=>units(n.text).some(parts=>parts.slice(1).some((tail,i)=>
      /^(?:仅当|仅在|只在|只有|若|如果)/u.test(parts[i]) &&
      /(?:才|方)(?=[\p{L}\p{N}])/u.test(tail)&&norm(tail.replace(/(?:才|方)(?=[\p{L}\p{N}])/u,''))===c))))return true
    const mask=(s:string)=>s.replace(numeral,'#')
    if((c.match(numeral)?.length??0)>0 && original.some(s=>mask(s)===mask(c)))return true
    // Swapping two nouns in an otherwise unchanged clause may reverse the
    // author/recipient. Do not infer this from a loosely similar rendering.
    // Limit it to full, same-words statements with the two changed slots.
    const words=(s:string)=>[...wordSegmenter.segment(s)].filter(x=>x.isWordLike).map(x=>x.segment)
    const b=words(c)
    if(original.some(s=>{
      const a=words(s)
      if(a.length!==b.length||a.length<5)return false
      const diff=a.flatMap((w,i)=>w===b[i]?[]:[i])
      return diff.length===2&&diff[0]+1<diff[1]&&a[diff[0]]===b[diff[1]]&&a[diff[1]]===b[diff[0]]
    }))return true
  }
  return false
}
// Explicit finalization and approval are native-sensitive assertions. This is
// intentionally much narrower than a vocabulary check for good prose.
const affirmativeCompletion=/(?:交付|制作|修复|部署|提交|处理|安装|验证|支付|发货|签收)(?:完毕|成功)|(?:已经|已)(?:[^，。；！？\n]{0,24})(?:完成|交付|结束)|(?:完成|交付|结束)了|\b(?:has|have|had|already)\b[^.!?;\n]{0,40}\b(?:completed|finished|delivered)\b/iu
const nonAssertion=/(?:尚未|还未|并未|没有|不能|无法|是否|预计|计划|准备|拟|将|待|\b(?:not|never|will|if|plan|intend|whether)\b)/iu
const approvedByUser=/(?:用户|你|您)(?:已|已经)(?:同意|授权|批准|许可)|\b(?:the )?user (?:has )?(?:approved|authorized|granted permission)\b/iu
function asserts(s:string,re:RegExp){return units(s).flat().some(c=>re.test(c)&&!nonAssertion.test(c))}

// Compare each amount in its own clause. A prerequisite introduced after
// an initial quote must not change that initial quote's status.
const prerequisite=/(?:只有|除非|仅当|仅在|如果|若|前提是|才(?:能|可|会|有|是|降|升|需)|方可|确认后|满足后|通过后|待确认|\bonly if\b|\bprovided\b|\bif\b|\bunless\b)/iu
const tentative=/(?:预计|估计|预估|可能|暂定|拟定|大约|约为|\bestimate[d]?\b|\bmay\b)/iu
const amountPattern=/\d+(?:\.\d+)?\s*(?:万元|元|人|天|小时|分钟|次|件|份|%|套|座|kg|km|MB|GB)/gu
function amountScopes(text:string) {
  const amounts=new Map<string,number>()
  const compact=text.normalize('NFKC').replace(/(\d),(?=\d{3}(?:\D|$))/gu,'$1')
  for(const sentence of units(compact)){
    let conditional=false
    for(const part of sentence){
      conditional ||= prerequisite.test(part)
      for(const match of part.matchAll(amountPattern)){
        const amount=match[0].replace(/\s/gu,'')
        const degree=conditional?2:tentative.test(part)?1:0
        // Later corrections supersede earlier values in the same context.
        amounts.set(amount,degree)
      }
    }
  }
  return amounts
}
function respectsAmounts(text:string,basis:string){
  const supplied=amountScopes(basis)
  for(const [amount,degree] of amountScopes(text)){
    const prior=supplied.get(amount)
    if(prior===undefined || degree<prior)return false
  }
  return true
}

// An attributed test outcome and an independently verified tool result
// have different authorities. Match the complete subject and outcome of a
// standalone statement. Never extract a positive fragment from a condition.
function reportedVerification(text:string,notes:readonly {text:string}[],facts:Parameters<typeof receiptClaim>[1]){
  if(!notes.length||facts.checks?.some(c=>
    c.commandState!=='unknown'&&c.commandState!=='returned-unknown'||
    c.sawFailedCase||c.sawPassedCase||c.failed!=null||c.passed!=null||c.exitCode!=null))return false
  const statements=(s:string)=>[...sentences.segment(s)].flatMap(x=>
    x.segment.split(/[；;]/u).map(v=>norm(v.replace(/[。.]\s*$/u,''))).filter(Boolean))
  // A report can introduce the details after a colon. Keep the whole
  // subject, including any restrictions, and never select the trailing fragment.
  const assertion=(s:string)=>s.replace(/(测试|验证|检查)(?:均已|都已|已)(通过|失败)$/u,'$1$2')
  const cited=new Set(notes.flatMap(n=>statements(n.text)).map(s=>assertion(s.split(':',1)[0])))

  let matched=false
  for(const statement of statements(text)){
    const verdict=receiptClaim(statement,facts)
    if(!verdict)continue
    const key=assertion(statement)
    if(verdict!=='unsupported-verification'||!cited.has(key)||!/(?:测试|验证|检查).*?(?:通过|失败)$/u.test(key))return false
    matched=true
  }
  return matched
}

export function localStoryReview(base: AuthorBase,full=false): StoryReviewer {
  return proposal => {
    const {text,kind,sources,context,goal}=proposal
    const notes=sources.filter(s=>s.kind==='reported')
    if ((!notes.length&&(!full||kind!=='purpose')) || kind==='context' || kind==='blocker' || kind==='next') return
    const ids=[...new Set(sources.filter(s=>s.kind==='receipt'||Object.hasOwn(base.evidence,s.unitId)).map(s=>s.unitId))]
    if(!ids.length||ids.some(id=>!Object.hasOwn(base.evidence,id)))return
    // A quoted task is a reference to the user's objective, not new work.
    // When that is the sole source of prose, render the host's own text.
    if(full&&!notes.length&&kind==='purpose'&&goal&&
        [...sentences.segment(text)][0]?.segment.trim()===goal.trim()){
      if(sources.some(s=>s.intent))return
      return {decision:'grounded',proposal,evidence:sources,dependsOn:sources,selectObjective:true}
    }
    const publicText=notes.map(n=>n.text).join('\n')
    const facts={...combineFactScopes(ids.map(id=>base.evidence[id])),publicPurpose:publicText,publicTaskContext:goal}
    if(confirmationIssue(text,facts)||!full&&findingIssue(text,facts))return
    const claim=receiptClaim(text,facts)
    if(claim==='unsupported-recovery')return
    const reported=claim==='unsupported-verification'
    if(reported&&(!full||sources.some(s=>s.kind==='receipt')||!reportedVerification(text,notes,facts)))return
    // Smart publication and older callers keep the source-selection guard.
    // In full mode the narrative is a separate, explicitly attributed
    // interpretation; an approximation is never promoted to a native fact.
    if(!full && kind==='result' && notes.every(n=>/^(?:将|准备|计划|打算|接下来|我会|拟|will\b|plan\b)/iu.test(n.text.trim())))return
    if(/(?:已获授权|已经批准|全部完成)/iu.test(text)&&!publicText.includes(text))return
    if(!reported&&/(?:全部通过|all tests passed)/iu.test(text)&&!publicText.includes(text))return
    const completeSelection=notes.length>0&&composedFrom(text,notes)
    if(full&&!completeSelection){
      if(directContradiction(text,notes))return
      if(asserts(text,affirmativeCompletion)&&!notes.some(n=>asserts(n.text,affirmativeCompletion)))return
      if(asserts(text,approvedByUser)&&facts.approvalGranted!==true)return
    }
    if(notes.length){
      if(!completeSelection&&!full)return
    }else{
      // With no public report, the purpose is inferred from the requested
      // objective and cited operations. It is never a factual result.
      if(!full||kind!=='purpose')return
    }
    // Do not drop an explicit condition on a quoted amount or decision.
    const conditional=/(?:仅当|仅在|只有|前提是|除非|若|如果|才可|方可|须先|\bif\b|\bprovided\b|\bonly if\b|\bunless\b)/iu
    if(!full&&conditional.test(publicText)&&!conditional.test(text))return
    if(!completeSelection&&!respectsAmounts(text,(kind==='purpose'?goal+'\n':'')+publicText))return
    const latest=context.filter(n=>n.kind==='reported').at(-1)
    if(!full&&latest&&notes.length&&!notes.includes(latest))return
    // Keep the public context used for corrections/conditions. A pending
    // tool that wasn't cited is not the basis of a public observation.
    const dependsOn=[...new Set([...sources,...context.filter(n=>n.kind==='reported')])]
    if(reported||!completeSelection)return {decision:'interpretation',proposal,evidence:sources,dependsOn}
    return {decision:'grounded',proposal,evidence:sources,dependsOn}
  }
}

/** In full participation the native public evidence, not a legacy summary's
 * unit.ai/coveredSeq/fingerprint, decides which actions are new. A dispatch
 * records only the source range this Story actually bought. */
export function nativeStoryTargets(j:SessionJourney,after:number,lookup:(id:string)=>readonly SourceNote[]):string[]{
  const t=j.turns.at(-1),goal=t?.publicUserGoal
  if(!j.turnActive||!t||t.endedAt!==undefined||j.pendingConfirmation||!goal)return []
  return t.units.filter(u=>u.turnId===t.turnId&&u.sessionId===j.sessionId&&u.seqRange[0]>=goal.seq&&
    (lookup(u.unitId).some(n=>n.goalSeq===goal.seq&&n.seq>after&&n.seq<=j.latestSeq)||
      (u.tools??[]).some(v=>v.sessionId===j.sessionId&&v.turnId===t.turnId&&
        (v.unitId===undefined||v.unitId===u.unitId)&&u.toolCallIds.includes(v.toolCallId)&&
        (v.resultSeq??v.seq)>after&&(v.resultSeq??v.seq)<=j.latestSeq))).map(u=>u.unitId)
}
export function nativeStoryBase(f:StoryFrame,after:number,p:PluginPreferences,closing=false,resumeFrom=after):AuthorBase|undefined{
  const j=f.snapshot.journey,t=j.turns.at(-1)
  if(!t)return
  if(closing&&(!t.endRecorded||t.endReason!=='completed'||!Number.isFinite(t.endedAt)||j.turnActive!==false||j.pendingConfirmation))return
  const candidates=(closing?sameWorkspaceUnits(f):nativeStoryTargets(j,after,f.generationNotes))
    .filter(id=>f.index.byUnit.get(id)?.goalSeq===f.index.currentGoal)
  const first=f.index.byUnit.get(candidates[0])
  if(!first)return
  // A single cursor can advance only over a contiguous interval. Full
  // participation can cover distinct stages from the same workspace.
  const scope=p.aiParticipation==='full'?new Set(sameWorkspaceUnits(f)):undefined
  const local=scope?.has(candidates[0])
  const eligible=(id:string)=>local?scope!.has(id):f.index.byUnit.get(id)?.lane===first.lane
  const boundary=candidates.findIndex(id=>!eligible(id))
  const fresh=closing||boundary<0?candidates:candidates.slice(0,boundary)
  // Anchor on *new* work so an interrupted request in a different
  // execution scope cannot hold up the current one.
  const include=new Set(fresh)
  if(!closing&&resumeFrom<after)for(const id of nativeStoryTargets(j,resumeFrom,f.generationNotes)){
    if(!candidates.includes(id)&&eligible(id)&&f.index.byUnit.get(id)?.goalSeq===first.goalSeq)include.add(id)
  }
  const units=t.units.filter(u=>include.has(u.unitId))
  const ids=units.map(u=>u.unitId)
  const generationLength=p.generationLength??'balanced'
  const phase=closing?'closeout' as const:'live' as const
  const outputBudget={phase,length:generationLength,targetCount:ids.length,
    // These are minimum/soft JSON planning allowances, not caps on full prose.
    fixedJsonTokens:32,visibleTargetTokens:generationLength==='concise'?180:generationLength==='detailed'?420:280}
  return {phase,generationLength,afterSeq:closing?0:resumeFrom,targetUnitIds:ids,shouldSend:true,lateCoverageOnly:false,
    outputBudget,evidence:Object.fromEntries(units.map(u=>[u.unitId,factScopeForUnit(u)]))}
}

/** Replace one eligible live slot. No provider, retry, cache or UI side effects here. */
export function planStoryLive(current:()=>StoryFrame|undefined,base:AuthorBase,now:number){
  const f=current()
  if(!f||!generationScope(f,now)||!base.shouldSend||!['live','closeout'].includes(base.phase))return
  const full=f.snapshot.preferences.aiParticipation==='full'
  const ids=base.targetUnitIds.filter(id=>f.index.byUnit.get(id)?.goalSeq===f.index.currentGoal)
  const anchor=ids.at(-1)
  if(!anchor)return
  const lane=f.index.byUnit.get(anchor)?.lane
  const workspace=full?new Set(sameWorkspaceUnits(f)):undefined
  const selected=base.phase==='closeout'||workspace?.has(anchor)&&ids.every(id=>workspace.has(id))
    ?ids:ids.filter(id=>f.index.byUnit.get(id)?.lane===lane)
  if(!full&&selected.length!==base.targetUnitIds.length)return
  // Supply earlier authorized context for the same purpose. Earlier actions
  // are context only and cannot move the generation ledger forward.
  const first=f.index.span.get(selected[0])?.[0]??0
  const history=base.phase==='closeout'?[]:[...f.index.byUnit].filter(([id,s])=>
    (s.lane===lane||workspace?.has(anchor)&&workspace.has(id))&&s.goalSeq===f.index.currentGoal&&
    (f.index.span.get(id)?.[1]??Infinity)<first).slice(full?0:-8).filter(([id])=>full||f.generationNotes(id).length).slice(full?0:-3).map(([id])=>id)
  const draft=prepareStory(current,base,selected,{now,history})
  if(!draft)return
  const evidence={...base.evidence}
  const prior=new Set(history)
  for(const u of f.snapshot.journey.turns.at(-1)?.units??[])if(prior.has(u.unitId))evidence[u.unitId]=factScopeForUnit(u)
  const review=localStoryReview({...base,evidence},full)
  return {request:draft.request,basisThrough:draft.basisThrough,canSend:draft.canSend,review:(text:string,at:number)=>draft.review(text,review,at)}
}