import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {planStoryLive,nativeStoryTargets,nativeStoryBase} from './src/host/storyLive.ts'
 export {snapshotStoryEvidence} from './src/core/story/stageEvidence.ts'
 export {indexStory} from './src/core/story/stages.ts'
 export {readStory} from './src/core/story/reading.ts'
 export {exportReviewedStory,checkStoryDelivery} from './src/core/story/authorDelivery.ts'
 export {attachToolRecoveryIdentity} from './src/core/facts.ts'
 export {factScopeForUnit} from './src/core/summarizer/textQuality.ts'
 `,resolveDir:process.cwd()},define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
const {planStoryLive,nativeStoryTargets,nativeStoryBase,indexStory,readStory,exportReviewedStory,checkStoryDelivery,snapshotStoryEvidence,factScopeForUnit}=mod.exports
const sessionId='session-demo',turnId='turn-demo',goal='按实景制作校园入口的3D交互模型。'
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


// Old per-unit AI coverage and global coveredSeq are presentation caches, not
// proof the new normal Story protocol bought/accepted this public material.
j.coveredSeq=5;all[0].ai={coveredSeq:5,body:'old presentation'}
let base=nativeStoryBase(frame(),0,s.preferences)
assert.deepEqual(base.targetUnitIds,[all[0].unitId])
assert.deepEqual(nativeStoryTargets(j,0,lookup),[all[0].unitId])
let story=planStoryLive(frame,base,100);assert.ok(story)
assert.equal(story.basisThrough,5)
seq(6) // unrelated event advances global watermark only
assert.equal(story.canSend(100),true)
const received=proposed(story,texts[0],source(story))
assert.equal(received.trace().modelLines,1)
received.registerOnHost(peer.signal)
assert.equal(currentLines()[0].text,texts[0])
assert.deepEqual(nativeStoryTargets(j,story.basisThrough,lookup),[])
turn.units.push(all[1]);seq(11)
base=nativeStoryBase(frame(),5,s.preferences)
assert.ok(base);assert.deepEqual(base.targetUnitIds,[all[1].unitId])
story=planStoryLive(frame,base,100)
assert.ok(story);assert.equal(story.basisThrough,11)
const old=currentLines()
assert.equal(old.length,1);assert.equal(old[0].historyOnly,true)
const report={kind:'context',text:notes[1].text,origin:'reported',seq:notes[1].seq,unitIds:[],turnSource:{turnId,turnIndex:1,goalSeq:1,eventSeq:notes[1].seq,kind:'progress'}}
const r=readStory(frame().index,[...old,report],{active:true,after:5,through:11})
assert.equal(r.live[0].text,notes[1].text)
assert.ok(r.live.some(l=>l.historyOnly&&l.origin==='model'&&l.text===texts[0]))
assert.ok(!r.changes.some(l=>l.historyOnly))
assert.ok(!r.outcome.some(l=>l.historyOnly))
s.preferences.paused=true;assert.equal(currentLines().length,0);s.preferences.paused=false
peer.abort();assert.equal(packet(),undefined)
console.log(JSON.stringify({nativeStory:'old unit.ai/coveredSeq do not suppress fresh Story basis',unrelatedSeq:'still sendable with exact evidence',sameEvidence:'no fresh automatic target',basisThrough:[5,11],history:'older source-valid model stage remains a visibly previous explanation, no new change or outcome',scope:'pause and abort revoke'},null,2))
