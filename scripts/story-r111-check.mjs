import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const b=await build({stdin:{contents:`
export {participationValue} from './src/core/summarizer/p027ValueGate.ts'
export {VoyagerHost} from './src/host/manager.ts'
export {taskOutline} from './src/core/story/taskOutline.ts'
export {indexStory} from './src/core/story/stages.ts'
export {readStory} from './src/core/story/reading.ts'
`,resolveDir:process.cwd()},bundle:true,platform:'node',write:false,format:'cjs'})
const m={exports:{}}
new Function('module','exports','require',b.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url))
const {participationValue,taskOutline,VoyagerHost,indexStory,readStory}=m.exports
const sessionId='qa',turnId='t'
const units=['edit','test','read'].map((intentCategory,i)=>{
 const unitId='u'+i,stepId='s'+i,seq=3+i*6,toolCallId='c'+i
 const tool={unitId,stepId,turnId,sessionId,seq,resultSeq:seq+1,startedAt:seq,endedAt:seq+1,toolCallId,toolName:intentCategory,intentCategory}
 return {sessionId,turnId,unitId,tools:[tool],stepIds:[stepId],seqRange:[seq-1,seq+2],toolCallIds:[toolCallId],status:'completed',startedAt:seq-1,endedAt:seq+2,fileChanges:[]}
})
const turn={turnIndex:1,turnId,units,startedAt:1,stats:{toolCount:3,errorCount:0},publicUserGoal:{sessionId,turnId,seq:1,text:'修复分页'}}
const j={sessionId,turns:[turn],latestSeq:17,turnActive:true}
const p={targetUnitIds:['u0','u1','u2'],evidence:{},phase:'live',shouldSend:true}
const opts={storyUpdate:{unitId:'u1',seq:11}}
const decide=(mode,over={})=>participationValue(j,p,mode,{...opts,...over})
assert.equal(decide('smart').reason,'smart-public-explanation-gap')
assert.equal(decide('smart',{sinceSeq:11}).eligible,false)
assert.equal(decide('full').eligible,true)
assert.equal(decide('local-only').eligible,false)
j.pendingConfirmation={since:15}
assert.equal(decide('smart').eligible,false)
delete j.pendingConfirmation
units[1].tools[0].intentCategory='edit'
assert.equal(decide('smart').eligible,false)
units[1].tools[0].isError=true
assert.equal(decide('smart').reason,'smart-complex-failure')
units[1].tools[0].isError=false
units[1].tools[0].intentCategory='test'
j.turnActive=false;turn.endRecorded=true;turn.endReason='completed';turn.endedAt=17;p.phase='closeout'
assert.equal(decide('smart').eligible,false)
assert.equal(decide('full').reason,'full-closeout')
const index=indexStory(j,turnId)
const line={origin:'model',seq:11,kind:'finding',text:'分页测试发现重复文章。',unitIds:['u0','u1'],sourceRefs:[{unitId:'u0',seq:4,callId:'c0'},{unitId:'u1',seq:11}],interpretation:'source-selected',historyOnly:true}
const reading=readStory(index,[line],{active:false,completed:true})
assert.equal(reading.chapters.length,0,'do not join unverified lanes')
const selected=readStory(index,[{...line,unitIds:['u1'],sourceRefs:line.sourceRefs.slice(1)}],{active:false,completed:true})
const smart=taskOutline(index,selected,turn,false,true)
assert.deepEqual(smart.entries.map(e=>e.notes.length),[0,1,0])
assert.equal(taskOutline(index,reading,turn,false,false).entries,undefined)
assert.equal(smart.reading,selected)
const host=Object.create(VoyagerHost.prototype)
let discovery=0
Object.assign(host,{currentTask:()=>undefined,gateOpen:()=>true,choiceRoute:()=>null,forSession:()=>({aiParticipation:'smart'}),ctx:{get:()=>({stream(){}})},resolve:()=>{discovery++;throw Error('automatic purchase')}})
const rt={sessionId,scheduler:{clearPending(){}},builder:{snapshot:()=>j,modelInfo:{}},peer:{signal:new AbortController().signal}}
rt.p026Reader=rt.peer.signal
await host.runSummary(rt,100)
assert.equal(rt.summaryBaseSeq,17)
assert.equal(rt.participationReason,'smart-local-facts-sufficient')
assert.equal(discovery,0)
console.log('PASS smart eligibility, full closeout, scoped historical annotation, smart turn end without discovery')
