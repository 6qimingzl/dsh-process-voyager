import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {planStoryLive} from './src/host/storyLive.ts'
 export {snapshotStoryEvidence} from './src/core/story/stageEvidence.ts'
 export {indexStory} from './src/core/story/stages.ts'
 export {readStory} from './src/core/story/reading.ts'
 export {exportReviewedStory,checkStoryDelivery} from './src/core/story/authorDelivery.ts'
 export {attachToolRecoveryIdentity} from './src/core/facts.ts'
 export {factScopeForUnit} from './src/core/summarizer/textQuality.ts'
 `,resolveDir:process.cwd()},define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
const {planStoryLive,indexStory,readStory,exportReviewedStory,checkStoryDelivery,snapshotStoryEvidence,factScopeForUnit}=mod.exports
const sessionId='session-demo',turnId='turn-demo',goal='按实景制作校园入口的交互模型。'
function unit(i) {
 const unitId='unit-demo-'+i,stepId='step-demo-'+i,seq=i*6+3
 const tool={toolName:'read',intentCategory:'read',unitId,turnId,sessionId,toolCallId:'call-demo-'+i,stepId,seq,startedAt:seq,...(!i&&{resultSeq:seq+1,endedAt:seq+1,isError:false})}
 mod.exports.attachToolRecoveryIdentity(tool,{path:'/demo/reference.csv'})
 return {unitId,turnId,sessionId,seqRange:[seq-1,seq+2],stepIds:[stepId],toolCallIds:[tool.toolCallId],tools:[tool],fileChanges:[],status:i?'active':'completed',errorCount:0,startedAt:seq-1}
}
const all=[unit(0),unit(1)],texts=['已核对现场照片：校名石背后是图书馆。','我会按这个构图搭建可旋转的校园入口模型。']
const notes=all.map((u,i)=>({sessionId,turnId,stepId:u.stepIds[0],unitId:u.unitId,goalSeq:1,stepSeq:u.seqRange[0],seq:u.seqRange[1],time:u.seqRange[1],text:texts[i]}))
const lookup=id=>notes.filter(n=>n.unitId===id)
const turn={turnId,turnIndex:1,startedAt:1,publicUserGoal:{sessionId,turnId,text:goal,seq:1,truncated:false},units:[all[0]]}
const j={sessionId,latestSeq:5,lastEventAt:5,turnActive:true,turns:[turn]}
const s={journey:j,hostBuildId:'R12-1234567890abcdef',serverNow:100,panelActive:true,preferences:{paused:false,factsOnly:false,firstRunNoticeAck:true,aiParticipation:'full'},preferenceScope:{expected:{}},readOnlyLaneTicket:'1'.repeat(48),publicGoalView:{v:1,ownerEpoch:'a'.repeat(32),build:'R12-1234567890abcdef',sessionId,latestSeq:5,challenge:'3'.repeat(32),remainingMs:10000},summaryProvenanceDestination:'fixture',modelStatus:{ok:true,provider:'fixture',model:'not-invoked'}}
const frame=()=>({snapshot:s,index:indexStory(j,turnId,{evidence:snapshotStoryEvidence(j)}),generationNotes:lookup,wholeGoal:goal})
const request=(u,current=frame)=>planStoryLive(current,{shouldSend:true,generationLength:'balanced',phase:'live',targetUnitIds:[u.unitId],evidence:{[u.unitId]:factScopeForUnit(u)},outputBudget:{fixedJsonTokens:80,visibleTargetTokens:120,targetCount:1}},100)
const peer=new AbortController()
const packet=()=>exportReviewedStory(s,frame().index,peer.signal,100,lookup)
const currentLines=()=>{const p=packet();return p?checkStoryDelivery(JSON.stringify(p),s,frame().index,100):[]}
function source(d,k='reported'){return JSON.parse(d.request.user).evidence.filter(r=>r.source===k).map(r=>r.id)}
function proposed(d,text,refs,kind='finding'){return d.review(JSON.stringify({lines:[{kind,text,refs}]}),100)}
function seq(n){j.latestSeq=j.lastEventAt=s.publicGoalView.latestSeq=n}
const old=request(all[0]),first=proposed(old,texts[0],source(old));assert.equal(first.trace().modelLines,1);first.registerOnHost(peer.signal)
assert.equal(currentLines()[0].text,texts[0])
turn.units.push(all[1]);seq(11)
const newer=request(all[1]);const refs=source(newer),pending=JSON.parse(newer.request.user).evidence.find(r=>r.source==='receipt'&&r.period==='current')
assert.equal(refs.length,2);assert.ok(pending)
const accepted=texts.join('')
assert.equal(newer.canSend(100),true)
for(const bad of ['校名石背后没有图书馆。模型已建成。','已完成可旋转的校园入口模型。']){
 assert.equal(proposed(newer,bad,refs).trace().modelLines,0)
}
Object.assign(all[1].tools[0],{endedAt:12,resultSeq:12,isError:false});all[1].seqRange[1]=12;seq(12)
assert.equal(newer.canSend(100),false)
assert.equal(proposed(newer,accepted,[...refs,pending.id]).trace().adopted,0)
const second=proposed(newer,accepted,refs,'change');assert.equal(second.trace().modelLines,1,JSON.stringify(second.trace()));second.registerOnHost(peer.signal)
let ls=currentLines();assert.equal(ls.length,2);assert.equal(ls.find(l=>l.text===texts[0]).historyOnly,true)
assert.equal(readStory(frame().index,ls,{active:true,after:5,through:12}).live[0].text,accepted)
const saved=JSON.stringify(packet())
s.publicGoalView.challenge='4'.repeat(32);s.readOnlyLaneTicket='5'.repeat(48)
assert.equal(checkStoryDelivery(saved,s,frame().index,100).length,0)
assert.equal(currentLines().length,2)
const lite=()=>({...frame(),generationNotes:()=>[]});const only=request(all[1],lite),g=proposed(only,goal+'已经建成。',source(only,'receipt'),'purpose')
assert.equal(g.trace().modelLines,0)
assert.equal(g.trace().selectedObjectives,1)
assert.deepEqual(g.project(s,lite().index,100).map(l=>[l.origin,l.text]),[['fact',goal]])
s.preferences.paused=true;assert.equal(currentLines().length,0);s.preferences.paused=false
notes[1]={...notes[1],text:'现已更正：图书馆不在校名石后方。',seq:13,time:13};all[1].seqRange[1]=13;seq(13)
assert.ok(!currentLines().some(l=>l.text===accepted))
peer.abort();assert.equal(packet(),undefined)
console.log(JSON.stringify({fixture:'fictional anonymous public evidence; offline/no provider',live:accepted,prior:'retained as history',pending:'closure removes only dependent claims',polarityAndFalseCompletion:'rejected',toolOnly:'original objective, no model assertion',revocation:'blocked'},null,2))
