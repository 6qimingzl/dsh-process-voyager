/** R12 request-local reference isolation. Internal IDs never become provider
 * correlation handles; aliases are scoped to one dispatch and are not persisted. */
import {isFixedGenerationSystem,type GenerationRequest} from './prompts.ts'
export const REQUEST_REFERENCE_PROTOCOL='r12-reference-v1'
type Dict=Record<string,unknown>
type Scope=Pick<GenerationRequest,'reviewBody'|'system'|'user'|'phase'|'targetUnitIds'|'allowedReferenceIds'>
const record=(x:unknown):x is Dict=>!!x&&typeof x==='object'&&!Array.isArray(x)
const invalid=()=>new Error('本次摘要的行动引用未能安全匹配；未发出请求。')
type JsonPath=readonly (string|number)[]
const pathKey=(p:JsonPath)=>JSON.stringify(p.map(x=>typeof x==='number'?-1:x))
// Syntax exemption is positional and finite. A session ID can legally be
// "live", "completed" or "pending"; these words at known protocol enum
// positions describe the wire, not a disclosed identity. A nested object
// called "phase" or a key containing slash cannot imitate these paths.
const grammar=new Map<string,ReadonlySet<string>>()
function syntax(p:JsonPath,values:readonly string[]){grammar.set(pathKey(p),new Set(values))}
const lengths=['concise','balanced','detailed'],runs=['active','thinking','waiting_tool','waiting_background','retrying','waiting_user','idle','completed','failed','aborted']
const turns=['active','incomplete','completed','failed','aborted','interrupted','forked','blocked','max-tokens','cancelled','stopped']
const work=['known','unknown','none'],questions=['approval','question']
const operations=['read','search','edit','test','build','command','web','subagent','ask_user','other']
const outcomes=['pending','unknown','no-start','running-background','timed-out','signalled','stopped','exit-zero','exit-nonzero','returned-unknown','failed-protocol','failed','returned','edit-success','edit-partial','edit-failed','edit-pending','edit-unknown','cancelled']
const resultStates=[...outcomes,'nonzero','mixed','edit-mixed','none']
syntax(['phase'],['live','closeout','backfill']);syntax(['requestMode'],['live','backfill'])
syntax(['generationLength'],lengths);syntax(['narrativeMode'],['light','full'])
syntax(['lengthExperiment'],['fix14'])
syntax(['promptVersion'],['r12-narrative-v1','r12-short-v1','r12-light-v1','r12-light2-v1','r1147-narrative-v1','r12-p028-r4-narrative-v1','r12-p028-r4-light-v1','r12-p028-r4-light2-v1'])
syntax(['waiting'],questions);syntax(['turnStatus'],turns)
for(const p of [['state'],['currentTurn'],['focusTurn']] as const){
 syntax([...p,'turnStatus'],turns);syntax([...p,'activeStatus'],runs)
 syntax([...p,'endReason'],turns);syntax([...p,'waiting','kind'],questions)
}
syntax(['state','remainingWork','state'],work);syntax(['currentTurn','remainingWork'],work);syntax(['focusTurn','remainingWork'],work)
for(const p of [['targetUnits',-1],['focusTurn','units',-1],['recentTrunkSkeleton',-1]] as const){
 syntax([...p,'status'],runs);syntax([...p,'result','state'],resultStates)
 syntax([...p,'tools',-1,'kind'],operations);syntax([...p,'tools',-1,'outcome'],outcomes)
 syntax([...p,'tools',-1,'approval'],['pending','approved','rejected','cancelled','unavailable','conflict','unknown'])
 syntax([...p,'tools',-1,'result','state'],resultStates)
 syntax([...p,'tools',-1,'result','cause'],['permission','missing-file','missing-command'])
}
syntax(['lateChanges',-1,'kind'],['result','final']);syntax(['lateChanges',-1,'outcome'],outcomes)
function sourceGrammar(p:JsonPath,v:string):boolean {
 const k=pathKey(p)
 if(grammar.get(k)?.has(v))return true
 // A bounded signed exit code is a protocol outcome, not free-form prose.
 const validOutcomePath=[['targetUnits',-1,'tools',-1,'outcome'],['focusTurn','units',-1,'tools',-1,'outcome'],['lateChanges',-1,'outcome']].some(a=>pathKey(a)===k)
 return validOutcomePath&&/^exit-code:-?\d{1,10}$/.test(v)
}
// Known static contract text is protected only at its exact schema position;
// no arbitrary instructions/field with the same name receives an exemption.
const contractPath=['instructions','outputContract']
const unitContract=[...contractPath,'units',-1]
syntax([...unitContract,'unitId'],['本次 targetUnits 的 ID'])
syntax([...unitContract,'title'],['回答“在处理什么”，具体对象，目标16字'])
syntax([...unitContract,'role'],['一种角色'])
syntax([...unitContract,'why'],['与本行动证据相关的任务原因或角色依据，目标25字'])
syntax([...unitContract,'body'],[48,60,72].map(x=>'一份完整判断，目标'+x+'字，可更短'))
syntax([...unitContract,'bodyGuide'],['第一句≤40字给出完整结论，关键否定/待确认不能丢；后续补原因、影响或用户动作；有证据才写原因/目的；不抄字段名'])
syntax([...unitContract,'points'],[1,2,3].map(x=>'可选，不重复正文，0–'+x+'条，每条目标24字'))
syntax([...contractPath,'turnSummary','doneSummary'],[48,60,72].map(x=>'基于事实的本轮结论，至多'+x+'字；先实际成果，再未解决项与用户动作；只写已发生的事'))
syntax([...contractPath,'turnSummary','openIssues'],['仅真实遗留，0–4条，每条≤45字；不得写“无遗留/全部完成”'])
syntax([...contractPath,'turnSummary','keyDecisions'],[1,2].map(x=>'关键决定，不重复结论，0–'+x+'条'))
syntax([...contractPath,'unchanged'],['若该历史回执不影响当前判断，返回 true；不得重写本轮。'])
syntax([...contractPath,'activeHeadline'],['可选，仅当前判断发生变化，≤24字','可选，仅简述已有证据的影响（≤24字）。'])
syntax([...contractPath,'activeNext'],['可选，仅有依据的下一步，≤36字'])
syntax(['instructions','target'],['仅判断这份迟到的历史回执是否改变当前判断。不要重写当前轮小结、不要混入两轮证据。','只生成 turnSummary；行动仅为依据，不生成实时字段或行动摘要。','各行动只使用本 ID 的事实。按顺序为每个目标写一句主体明确的结果。合并同类命令，只写总数及异常各几条，不要罗列退出码或重复统计。'])
syntax(['instructions','leakRule'],['不要照抄 confirmedFiles、thinking、returned 等内部状态。讨论真实字段时标明代码语境。'])
syntax(['instructions','turnSummaryWhenEnded'],['目标历史轮次已结束。','本轮已结束。'].map(x=>x+'直接写出对象和变化。openIssues 仅收录明确存在的障碍，keyDecisions 仅收录实际取舍。没有就返回空数组。禁止把提示语或推测写入数组。'))
syntax(['targetUnits',-1,'facts','approvalStates',-1],['pending','approved','allowed-once','rejected','cancelled','unavailable','conflict','unknown'])
const sourceFieldSets=new Map<string,ReadonlySet<string>>()
function fields(p:JsonPath,s:string){sourceFieldSets.set(pathKey(p),new Set(s.split(' ')))}
fields([],'phase requestMode generationLength narrativeMode narrativeLevel promptVersion lengthExperiment goal targetUnits evidenceUnits state prior lateChanges currentTurn previousWaypoint recentTrunkSkeleton olderTrunkCount allowedAttachToIds focusTurn instructions waiting bounds turnStatus remaining empty')
for(const p of [['currentTurn'],['focusTurn']] as const){
 fields(p,'activeStatus answerCovered changed coveredSeq endReason errors finalReply hasReply remainingWork remainingWorkItems steps tools turnEnded turnId turnIndex turnStatus waiting evidenceLimit units committedModelUpdates')
 fields([...p,'finalReply'],'answerCovered candidateSeq candidateTextSeen chars coveredSeq hasReply present seq')
 fields([...p,'waiting'],'kind label')
}
fields(['focusTurn','evidenceLimit'],'exceptional exceptionalShown shown total')
fields(['evidenceUnits',-1],'action confirmed confirmedFiles errorCount errors factTitle facts failedEditTargets failedFiles publicProgress recovery result retryCount searchLocations status steps tools unconfirmed unconfirmedEditTargets unitId waitingUser')
fields(['evidenceUnits',-1,'facts'],'anyUnresolved approvalGranted approvalPending approvalStates cancelled changed errorCodes failed partialEdit pending recovered delivered')
fields(['evidenceUnits',-1,'recovery',-1],'recovered target');fields(['evidenceUnits',-1,'result'],'background brief cancelled commands editFailed editPartial editPending editSuccess editTargetsFailed editTargetsUnconfirmed editUnknown edits exitNonzero exitZero filesConfirmed noStart pending protocolErrors retries sawFailedCase sawPassedCase signalled state stopped testCommands testsFailed testsPassed timedOut unknown wasBackground');fields(['evidenceUnits',-1,'tools',-1],'action approval code kind name outcome result target');fields(['evidenceUnits',-1,'tools',-1,'result'],'background cancelled exitCode failedProtocol sawFailedCase sawPassedCase state testsFailed testsPassed timedOut wasBackground jobFailure signal stopped cause causeTargets noStart nonExecuting')
for(const p of [['targetUnits',-1],['focusTurn','units',-1]] as const){
 fields(p,'action confirmed confirmedFiles errorCount errors factTitle facts failedEditTargets failedFiles publicProgress recovery result retryCount searchLocations status steps tools unconfirmed unconfirmedEditTargets unitId waitingUser'+(p[0]==='targetUnits'?' groupCandidatePrevId':''))
 fields([...p,'facts'],'anyUnresolved approvalGranted approvalPending approvalStates cancelled changed errorCodes failed partialEdit pending recovered delivered')
 fields([...p,'recovery',-1],'recovered target')
 fields([...p,'result'],'background brief cancelled commands editFailed editPartial editPending editSuccess editTargetsFailed editTargetsUnconfirmed editUnknown edits exitNonzero exitZero filesConfirmed noStart pending protocolErrors retries sawFailedCase sawPassedCase signalled state stopped testCommands testsFailed testsPassed timedOut unknown wasBackground')
 fields([...p,'tools',-1],'action approval code kind name outcome result target')
 fields([...p,'tools',-1,'result'],'background cancelled exitCode failedProtocol sawFailedCase sawPassedCase state testsFailed testsPassed timedOut wasBackground jobFailure signal stopped cause causeTargets noStart nonExecuting')
}
fields(['recentTrunkSkeleton',-1],'status title turnIndex unitId')
fields(['state'],'activeStatus answerCovered approvalPending endReason errors hasReply remainingWork turnEnded turnStatus waiting')
fields(['state','remainingWork'],'items state');fields(['state','waiting'],'kind label')
fields(['lateChanges',-1],'turnId kind tool outcome code')
fields(['bounds'],'body points')
fields(['instructions'],'leakRule narrativeRule outputContract resultRule target turnSummaryWhenEnded')
fields(contractPath,'activeHeadline activeNext turnSummary units unchanged')
fields([...contractPath,'turnSummary'],'doneSummary keyDecisions openIssues')
fields(unitContract,'body bodyGuide points role title unitId why')
const aliasPaths=new Set([['targetUnits',-1,'unitId'],['targetUnits',-1,'groupCandidatePrevId'],['evidenceUnits',-1,'unitId'],['recentTrunkSkeleton',-1,'unitId'],['focusTurn','units',-1,'unitId'],['allowedAttachToIds',-1]].map(pathKey))
const roles=['spine','unclassified','support','ruled_out','detour','tangent']
const outputGrammar=new Map<string,ReadonlySet<string>>([[pathKey(['units',-1,'role']),new Set(roles)],[pathKey(['roleUpdates',-1,'newRole']),new Set(roles)],[pathKey(['turnSummary','shiftFromPrev']),new Set(['continue','adjust','new_topic'])]])
const replyFieldSets=new Map<string,ReadonlySet<string>>([
 [pathKey([]),new Set(['units','activeHeadline','activeDetail','activeNext','turnSummary','topicReset','roleUpdates','unchanged'])],
 [pathKey(['units',-1]),new Set(['unitId','title','body','revisedText','why','points','role','extremeTitle','highSummary','mediumSummary','lowPoints','roleReason','attachToUnitId','groupWithPrevId','groupTitle','isDirectionChange','isDeadEnd'])],
 [pathKey(['roleUpdates',-1]),new Set(['unitId','newRole','reason'])],
 [pathKey(['topicReset']),new Set(['isTopicReset','topicResetReason'])],
 [pathKey(['turnSummary']),new Set(['doneSummary','openIssues','keyDecisions','shiftFromPrev','topicResetReason','isTopicReset'])]
])
const isId=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=512&&!/[\x00-\x1f\x7f]/.test(x)
function list(raw:unknown):Dict[]{
  if(!Array.isArray(raw)||raw.length>64||!raw.every(record))throw invalid()
  return raw
}
function uniqueIds(xs:unknown):string[]{
  if(!Array.isArray(xs)||xs.length>64||!xs.every(isId)||new Set(xs).size!==xs.length)throw invalid()
  return xs
}
function parse(raw:string):Dict|unknown[]|undefined{
  if(typeof raw!=='string'||!raw.trim()||raw.length>384000)return
  let t=raw.trim();const fence=/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i.exec(t);if(fence)t=fence[1].trim()
  try{const v:unknown=JSON.parse(t);if(record(v)||Array.isArray(v))return v as Dict|unknown[]}catch{/* production parser records malformed output separately */}
}
/** Only actual addressing fields are rewritten. Context-only IDs are not valid
 * targets. The caller supplies a cryptographically fresh per-dispatch nonce.
 * The inverse object lives in this closure only. */
export function isolateGenerationReferences(req:Scope,nonce:string,additionalIds:Iterable<string>=[]){
  if(!/^[a-f0-9]{12}$/.test(nonce)||!['live','closeout','backfill'].includes(req.phase))throw invalid()
  if(req.user.length>48000||req.system.length>12000)throw invalid()
  const parsedUser=parse(req.user);if(!parsedUser||!record(parsedUser)||parsedUser.phase!==req.phase)throw invalid()
  const data:Dict=parsedUser
  const targets=uniqueIds(req.targetUnitIds),refs=uniqueIds(req.allowedReferenceIds)
  // FIX14 P028 closeout/backfill wires carry evidence in focusTurn/evidenceUnits
  // and no output targets; live wires must still list every target exactly.
  const wireTargets=data.targetUnits===undefined?[]:list(data.targetUnits)
  if(wireTargets.length!==targets.length||wireTargets.some((a,i)=>a.unitId!==targets[i]))throw invalid()
  const targetSet=new Set(targets),refSet=new Set(refs)
  if(refs.some(id=>targetSet.has(id)))throw invalid()
  const context=[...(data.recentTrunkSkeleton===undefined?[]:list(data.recentTrunkSkeleton)),
    ...(data.evidenceUnits===undefined?[]:list(data.evidenceUnits)),
    ...(data.focusTurn===undefined?[]:record(data.focusTurn)?list(data.focusTurn.units):(()=>{throw invalid()})())]
  const all=new Map<string,string>(),inverse=new Map<string,string>()
  const allocate=(raw:unknown)=>{
    if(!isId(raw))throw invalid()
    let v=all.get(raw);if(v)return v
    v='u'+nonce+'_'+(all.size+1).toString(36)
    all.set(raw,v);inverse.set(v,raw);return v
  }
  for(const id of targets)allocate(id)
  for(const x of context)allocate(x.unitId)
  // References must have been explicitly included in visible context.
  if(refs.some(id=>!all.has(id)))throw invalid()
  if(data.allowedAttachToIds!==undefined){
    const wire=uniqueIds(data.allowedAttachToIds)
    if(wire.length!==refs.length||wire.some((v,i)=>v!==refs[i]))throw invalid()
    data.allowedAttachToIds=wire.map(allocate)
  }else if(refs.length)throw invalid()
  for(const x of wireTargets)if(x.groupCandidatePrevId!==undefined){
    if(typeof x.groupCandidatePrevId!=='string'||!targetSet.has(x.groupCandidatePrevId)||x.groupCandidatePrevId===x.unitId)throw invalid()
    x.groupCandidatePrevId=allocate(x.groupCandidatePrevId)
  }
  for(const x of [...wireTargets,...context])x.unitId=allocate(x.unitId)
  const sensitive=new Set<string>()
  for(const raw of [...all.keys(),...additionalIds]){
    if(typeof raw!=='string'||!raw||raw.length>512)continue
    sensitive.add(raw)
    const parts=/^(.+)#t\d+(?:#u\d+)?$/.exec(raw)
    if(parts){sensitive.add(parts[1]);const turn=/(^.+#t\d+)#u\d+$/.exec(raw);if(turn)sensitive.add(turn[1])}
  }
  // Only known internal identities are removed from prose, not arbitrary file
  // names or tool categories. Do not redact a common short token in the middle
  // of ordinary words; exact short-string echoes are still withheld.
  const known=[...sensitive].filter(v=>v.length>=8).sort((a,b)=>b.length-a.length)
  const strings=(v:unknown,a:string[]=[],depth=0):string[]=>{if(depth>32)throw invalid();if(typeof v==='string')a.push(v);else if(Array.isArray(v))for(const x of v)strings(x,a,depth+1);else if(record(v))for(const [k,x] of Object.entries(v)){a.push(k);strings(x,a,depth+1)};return a}
  // Scan decoded prose once; JSON-escaped IDs still match while thousands of
  // old invisible IDs don't impose an extra scan for each small fact field.
  const sourceText=[req.system,...strings(data)].join('\0'),sourceIds=known.filter(v=>sourceText.includes(v))
  const hidden='［内部引用已隐藏］'
  const aliasForm=/\bu[a-f0-9]{12}_[a-z0-9]+\b/i
  // Short opaque identities must not replace syllables inside unrelated words.
  // But a standalone echo of the identity in prose is still not public.
  const short=[...sensitive].filter(v=>v.length<8).sort((a,b)=>b.length-a.length)
  const esc=(s:string)=>s.replace(/[\\^$.*+?()[\]{}|]/g,'\\$&')
  const shortPattern=(universe:string)=>{
    const v=short.filter(x=>universe.includes(x)).map(esc)
    return v.length?'(?<![\\p{L}\\p{N}_-])(?:'+v.join('|')+')(?![\\p{L}\\p{N}_-])':null
  }
  const sourceShort=shortPattern(sourceText)
  const sourcePrivate=(v:string)=>aliasForm.test(v)||sensitive.has(v)||sourceIds.some(x=>v.includes(x))||(sourceShort!==null&&new RegExp(sourceShort,'u').test(v))
  const sourceMask=(text:string)=>{
    if(sensitive.has(text))return hidden
    let s=text;for(const v of sourceIds)s=s.split(v).join(hidden)
    if(sourceShort!==null)s=s.replace(new RegExp(sourceShort,'gu'),hidden)
    return s.replace(/\bu[a-f0-9]{12}_[a-z0-9]+\b/gi,hidden)
  }
  const scrub=(v:unknown,p:JsonPath=[]):unknown=>{
    if(typeof v==='string'){
      if(sourceGrammar(p,v)||(aliasPaths.has(pathKey(p))&&inverse.has(v)))return v
      return sourceMask(v)
    }
    if(Array.isArray(v))return v.map((x,i)=>scrub(x,[...p,i]))
    if(record(v))return Object.fromEntries(Object.entries(v).map(([k,x])=>{
      if(sourcePrivate(k)&&!sourceFieldSets.get(pathKey(p))?.has(k))throw invalid()
      return [k,scrub(x,[...p,k])]
    }))
    return v
  }
  const hasGroupCandidates=req.phase==='live'&&data.narrativeMode==='full'&&wireTargets.some(x=>x.groupCandidatePrevId!==undefined)
  const system=(isFixedGenerationSystem(req.system,req.phase,data.generationLength,data.narrativeMode,data.narrativeLevel,data.lengthExperiment,hasGroupCandidates)?req.system:sourceMask(req.system))+'\n行动引用是本次请求的临时 ID；只在 JSON 引用字段原样返回，不要写入标题、正文、原因或下一步。'
  const user=JSON.stringify(scrub(data))
  if(user.length>48000||system.length>12000)throw invalid()
  const violation=(why:'foreign-reference'|'reference-in-prose'|'invalid-reference-shape')=>({ok:false as const,reason:why,text:''})
  const decode=(raw:string):{ok:true;text:string}|ReturnType<typeof violation>=>{
    const parsed=parse(raw)
    // Some providers unwrap a one-element result. Accept only the exact
    // self-review record for this single temporary alias. The normal ID
    // and prose checks still run over both bodies below.
    let obj:Dict|undefined
    if(Array.isArray(parsed)){
      // FIX14: tolerate a bare units array only on a live wire; it is wrapped
      // and still passes every alias, ID-set and parser check below.
      if(req.phase!=='live')return {ok:true,text:raw}
      obj={units:parsed}
    }else obj=parsed&&req.reviewBody&&req.phase==='live'&&targets.length===1&&
      parsed.unitId===all.get(targets[0])&&typeof parsed.title==='string'&&
      typeof parsed.body==='string'&&typeof parsed.revisedText==='string'&&
      typeof parsed.role==='string'&&Object.keys(parsed).length===5?{units:[parsed]}:parsed
    // Leave malformed/truncated output to the unchanged strict production
    // parser. It cannot apply such output; retain its real control result.
    if(!obj)return {ok:true,text:raw}
    let replyText:string;try{replyText=strings(obj).join('\0')}catch{return violation('invalid-reference-shape')}
    const replyIds=known.filter(id=>replyText.includes(id))
    let bad:'foreign-reference'|'reference-in-prose'|undefined
    const restore=(v:unknown,field:string):unknown=>{
      if(typeof v!=='string'||!inverse.has(v)){bad='foreign-reference';return undefined}
      const id=inverse.get(v)!
      const allowed=field==='attachToUnitId'?refSet.has(id):field==='groupWithPrevId'?(targetSet.has(id)||refSet.has(id)):targetSet.has(id)
      // The unchanged full parser accepts exact target legacy units alongside a
      // closeout summary and independently gates anyLegacy / facts. Aliasing
      // must not reject a valid closeout merely because it includes that target.
      // Historical backfill cannot write any unit, and context-only references
      // remain forbidden in closeout as in the production target scope.
      if(!allowed||req.phase==='backfill'||(req.phase==='closeout'&&((data.narrativeMode!==undefined&&data.narrativeMode!=='full')||!targetSet.has(id)))){bad='foreign-reference';return undefined}
      return id
    }
    const replyShort=shortPattern(replyText)
    const privateEcho=(v:string)=>aliasForm.test(v)||sensitive.has(v)||replyIds.some(x=>v.includes(x))||(replyShort!==null&&new RegExp(replyShort,'u').test(v))
    const visit=(v:unknown,p:JsonPath=[]):unknown=>{
      if(typeof v==='string'){
        if(outputGrammar.get(pathKey(p))?.has(v))return v
        if(privateEcho(v))bad??='reference-in-prose'
        return v
      }
      if(Array.isArray(v))return v.map((x,i)=>visit(x,[...p,i]))
      if(record(v))return Object.fromEntries(Object.entries(v).map(([k,x])=>{
        const units=p.length===2&&p[0]==='units'&&typeof p[1]==='number'
        const updates=p.length===2&&p[0]==='roleUpdates'&&typeof p[1]==='number'
        if((units&&['unitId','attachToUnitId','groupWithPrevId'].includes(k))||(updates&&k==='unitId'))return [k,restore(x,k)]
        if(privateEcho(k)&&!replyFieldSets.get(pathKey(p))?.has(k))bad??='reference-in-prose'
        return [k,visit(x,[...p,k])]
      }))
      return v
    }
    const restored=visit(obj) as Dict
    return bad?violation(bad):{ok:true,text:JSON.stringify(restored)}
  }
  return {system,user,decode,protocol:REQUEST_REFERENCE_PROTOCOL} as const
}
