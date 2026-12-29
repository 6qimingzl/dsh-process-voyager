import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {interpretationControlState} from './src/client/interpretationControls.ts'
 export {maskLegacyCommandField} from './src/host/commandRead.ts'
 export {buildFishbone,fishbonePathKind} from './src/core/fishbone.ts'
 export {storyPaths,storyMapGroups} from './src/client/storyMap.ts'
 export {JourneyBuilder} from './src/core/journey.ts'
 export {SummaryScheduler} from './src/core/summarizer/scheduler.ts'
 export {VoyagerHost} from './src/host/manager.ts'
 export {ConversationPreferences} from './src/host/sessionPreferences.ts'
 export {DEFAULT_PREFERENCES} from './src/core/types.ts'
 export {classifyTool} from './src/core/facts.ts'
 export {publicIntent} from './src/core/story/authorSources.ts'
 export {planStoryLive,nativeStoryTargets,nativeStoryBase} from './src/host/storyLive.ts'
 export {snapshotStoryEvidence} from './src/core/story/stageEvidence.ts'
 export {indexStory} from './src/core/story/stages.ts'
 export {readStory} from './src/core/story/reading.ts'
 export {exportReviewedStory,checkStoryDelivery} from './src/core/story/authorDelivery.ts'
 export {attachToolRecoveryIdentity} from './src/core/facts.ts'
 export {factScopeForUnit} from './src/core/summarizer/textQuality.ts'
 `,resolveDir:process.cwd()},plugins:[{name:'pure',setup(b){b.onResolve({filter:/^react(-dom)?$/},a=>({path:a.path,namespace:'pure'}));b.onLoad({filter:/.*/,namespace:'pure'},()=>({contents:'module.exports={createContext:()=>({}),memo:x=>x,forwardRef:x=>x}'}))}}],define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
const {planStoryLive,nativeStoryTargets,nativeStoryBase,indexStory,readStory,exportReviewedStory,checkStoryDelivery,snapshotStoryEvidence,factScopeForUnit}=mod.exports

const b=new mod.exports.JourneyBuilder('demo-session',1000)
const ev=(seq,type,data)=>b.apply({type,seq,time:1000+seq,data,...(['user/message','assistant/message','tool/result'].includes(type)?{surfaceOp:'append'}:{})},1000+seq)
const goal=text=>({role:'user',id:'demo-user',source:{kind:'user'},content:[{type:'text',text}]})
ev(1,'turn/start',{turn:1})
ev(2,'step/start',{turn:1,step:1})
ev(3,'system/message',{})
ev(4,'user/message',goal('新建一个计算器网页。'))
const tool=(seq,id)=>ev(seq,'tool/call',{turn:1,step:1,callId:id,name:'pwsh',arguments:JSON.stringify({command:'Get-Location',description:'Check workspace'})})
tool(5,'demo-c1')
ev(6,'tool/result',{turn:1,step:1,message:{role:'tool',id:'r-6',toolCallId:'demo-c1',source:{kind:'tool',callId:'demo-c1'},isError:false,content:[{type:'text',text:'ok'}]}})
const prefs={aiParticipation:'full',firstRunNoticeAck:true,paused:false,factsOnly:false,generationLength:'detailed'}
function frame(){
 const j=b.snapshot(1100),t=j.turns.at(-1)
 return {snapshot:{journey:j,preferences:prefs},index:indexStory(j,t.turnId,{evidence:snapshotStoryEvidence(j)}),taskScope:()=> 'task',generationNotes:id=>b.storyNotesForUnit(id)}
}
const draft=after=>{const base=nativeStoryBase(frame(),after,prefs);return base&&planStoryLive(frame,base,1100)}
assert(draft(0)?.canSend(1100))
tool(7,'demo-c2')
const evidence=JSON.parse(draft(6).request.user).evidence
assert.equal(evidence.at(-1).period,'current')
assert(evidence.slice(0,-1).every(r=>r.period==='earlier'))
ev(8,'user/message',goal('改为制作日历。'))
assert.equal(draft(0),undefined)
console.log('PASS opening step before goal, same-unit increments, no cross-goal leaks')
