import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
export {publicReplyText} from './src/core/publicReceiptScope.ts'
export {activityHeading} from './src/core/story/activity.ts'
export {participationValue} from './src/core/summarizer/p027ValueGate.ts'
export {callSummaryModel} from './src/host/llm.ts'
export {planStoryLive} from './src/host/storyLive.ts'
export {indexStory} from './src/core/story/stages.ts'
export {readStory} from './src/core/story/reading.ts'
export {checkStoryDelivery,exportReviewedStory} from './src/core/story/authorDelivery.ts'
export {snapshotStoryEvidence} from './src/core/story/stageEvidence.ts'
export {attachToolRecoveryIdentity} from './src/core/facts.ts'
export {factScopeForUnit} from './src/core/summarizer/textQuality.ts'
export {planWireBudget} from './src/host/routeControl.ts'
`,resolveDir:process.cwd()},define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
const {indexStory,readStory,checkStoryDelivery,exportReviewedStory,planStoryLive,attachToolRecoveryIdentity,snapshotStoryEvidence,factScopeForUnit,planWireBudget}=mod.exports
const sessionId='session-anon',turnId='turn-anon',buildId='R12-1234567890abcdef'
const goal='请对比两套会场安排，重点核对可用座位和候补人数。'.repeat(6)
const units=[0,1].map(i=>{
 const unitId='unit-anon-'+i,stepId='step-anon-'+i,seq=i*6+3
 const tool={toolName:'read',intentCategory:'read',unitId,turnId,sessionId,toolCallId:'call-anon-'+i,stepId,seq,resultSeq:seq+1,startedAt:seq,endedAt:seq+1,isError:false}
 attachToolRecoveryIdentity(tool,{path:'/data/seats.csv'})
 return {unitId,turnId,sessionId,seqRange:[seq-1,seq+2],stepIds:[stepId],toolCallIds:[tool.toolCallId],tools:[tool],fileChanges:[],status:'completed',errorCount:0,startedAt:seq-1,endedAt:seq+2}
})
const notes=units.map((u,i)=>({sessionId,turnId,stepId:u.stepIds[0],unitId:u.unitId,goalSeq:1,stepSeq:u.seqRange[0],seq:u.seqRange[1],time:u.seqRange[1],
 text:i?'改到乙厅后，候补人员也有座位。':'甲厅座位不足。'+'已核对各排的座位数量。'.repeat(32)}))
const turn={turnId,turnIndex:1,startedAt:1,publicUserGoal:{sessionId,turnId,text:goal.slice(0,80),seq:1,truncated:true},units}
const j={sessionId,latestSeq:11,lastEventAt:11,turnActive:true,turns:[turn]}
const s={journey:j,hostBuildId:buildId,serverNow:100,panelActive:true,preferences:{paused:false,factsOnly:false,firstRunNoticeAck:true,aiParticipation:'full'},preferenceScope:{expected:{}},readOnlyLaneTicket:'1'.repeat(48),publicGoalView:{v:1,ownerEpoch:'a'.repeat(32),build:buildId,sessionId,latestSeq:11,challenge:'3'.repeat(32),remainingMs:10000},summaryProvenanceDestination:'test-route',modelStatus:{ok:true,provider:'qa',model:'anonymous'}}
const lookup=id=>notes.filter(n=>n.unitId===id)
const index=indexStory(j,turnId,{evidence:snapshotStoryEvidence(j)})
const base={shouldSend:true,generationLength:'balanced',phase:'live',targetUnitIds:units.map(u=>u.unitId),evidence:Object.fromEntries(units.map(u=>[u.unitId,factScopeForUnit(u)])),outputBudget:{fixedJsonTokens:80,visibleTargetTokens:120,targetCount:2}}
const current=()=>({snapshot:s,index,generationNotes:lookup,wholeGoal:goal})
const {participationValue,callSummaryModel}=mod.exports
// R1.11: multiple public updates accompanying simple reads stay local.
assert.equal(participationValue(j,base,'smart',{sinceSeq:5,storyUpdate:notes[1]}).reason,'smart-routine-read')
assert.equal(participationValue(j,base,'full',{sinceSeq:5,storyUpdate:notes[1]}).eligible,true)
assert.equal(participationValue(j,base,'local-only',{sinceSeq:5,storyUpdate:notes[1]}).eligible,false)
assert.equal(participationValue(j,base,'smart',{sinceSeq:11,storyUpdate:notes[1]}).eligible,false)
const draft=planStoryLive(current,base,100)
assert.ok(draft,'draft')
const input=JSON.parse(draft.request.user)
assert.equal(input.objective,goal)
assert.ok(input.evidence.some(e=>e.content===notes[0].text))
const refs=input.evidence.filter(e=>e.source==='reported').map(e=>e.id)
const text='甲厅座位不足，改到乙厅后，候补人员也有座位。'
const generated=JSON.stringify({lines:[{kind:'change',text,refs},{kind:'finding',text:'甲厅增加了 999 人。',refs},{kind:'result',text,refs:[300]}]})
let streams=0
const mock={async *stream(options){
 streams++
 assert.equal(options.maxTokens,undefined)
 yield {type:'text-delta',text:generated}
 yield {type:'finish',reason:{kind:'stop'}}
}}
const answer=await callSummaryModel(mock,{...draft.request,signal:new AbortController().signal,provider:'fixture',model:'sample'})
assert.equal(streams,1)
const receipt=draft.review(answer.text,100)
assert.equal(receipt.trace().adopted,1,JSON.stringify(receipt.trace()))
const peer=new AbortController()
receipt.registerOnHost(peer.signal)
const packet=exportReviewedStory(s,index,peer.signal,100,lookup)
assert.ok(packet,'packet')
const bytes=JSON.stringify(packet),lines=checkStoryDelivery(bytes,s,index,101)
assert.equal(lines.length,1)
const result=readStory(index,lines,{active:true,after:6,through:11})
assert.equal(result.live[0]?.text,text)
assert.equal(result.changes.length,1)
assert.equal(result.chapters.length,1)
assert.equal(checkStoryDelivery(bytes,s,index,5200).length,0)
s.preferences.aiParticipation='local-only'
assert.equal(checkStoryDelivery(bytes,s,index,101).length,0)
assert.equal(planStoryLive(current,base,101),undefined)
s.preferences.aiParticipation='smart'
assert.equal(checkStoryDelivery(bytes,s,index,101).length,0)
const smartDraft=planStoryLive(current,base,101)
assert.ok(smartDraft)
assert.match(smartDraft.request.system,/为操作时间线/)
assert.ok(!smartDraft.request.system.includes('parentStage'))
const currentSource=JSON.parse(smartDraft.request.user).evidence.filter(n=>n.source==='reported').at(-1)
const smartAnswer=smartDraft.review(JSON.stringify({lines:[{kind:'change',text:notes[1].text,refs:[currentSource.id]}]}),101)
assert.equal(smartAnswer.trace().modelLines,1)
peer.abort()
assert.equal(exportReviewedStory(s,index,peer.signal,100,lookup),undefined)
const caps={reasoning:false,supportsOutputCap:true}
const budget=(outputLimit,maxOutputTokens)=>planWireBudget(base.outputBudget,{...caps,maxOutputTokens},{outputLimit,spent:100,stopped:false},undefined,true)
assert.equal(budget(null).maxTokens,undefined)
assert.equal(budget(2100).maxTokens,2000)
assert.equal(budget(2100,1500).maxTokens,1500)
assert.equal(budget(110).state,'no-room')
const {activityHeading,publicReplyText}=mod.exports
assert.equal(publicReplyText('已画好。\n![预览](</Users/demo/work/sample.png>)\n[源文件](</Users/demo/work/sample.svg>)'),'已画好。\n预览\n源文件')
assert.equal(activityHeading([{category:'read',targetKey:'a.png'},{category:'read',targetKey:'b.png'}]),'检查图像 · a.png 等 2 份文件')
assert.equal(activityHeading([{category:'edit',targetKey:'scene.svg'}]),'编辑 scene.svg')
s.preferences.aiParticipation='full'
const onlyTools=()=>({...current(),generationNotes:()=>[]})
const toolDraft=planStoryLive(onlyTools,base,100)
assert.ok(toolDraft)
const trial=toolDraft.review(JSON.stringify({lines:[{kind:'purpose',text:'核对会场座位和候补名单。',refs:[1,2]},{kind:'result',text:'全部完成。',refs:[1]}]}),100)
assert.equal(trial.trace().adopted,1,JSON.stringify(trial.trace()))
const long='正在核对会场安排。'.repeat(550)
const more=()=>({...current(),wholeGoal:goal+long,generationNotes:id=>lookup(id).map(n=>({...n,text:long}))})
const wide=planStoryLive(more,base,100)
assert.equal(JSON.parse(wide.request.user).objective,goal+long)
assert.ok(wide.request.user.includes(long))
console.log('R1.1 scoped story, tool-only, extended input, link privacy, adoption, projection, authorization and budget OK')