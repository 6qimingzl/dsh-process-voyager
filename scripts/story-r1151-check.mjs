import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {storyStepTitle,storyNodeText,storyNodeUpdate} from './src/client/storyMap.ts'
 export {hasFullNodeReading} from './src/client/components/StoryMapReader.tsx'
 export {readingReplay,rememberReading} from './src/host/readingCache.ts'
 export {readStory} from './src/core/story/reading.ts'
 `,resolveDir:process.cwd()},plugins:[{name:'pure',setup(b){b.onResolve({filter:/^react(-dom)?$/},a=>({path:a.path,namespace:'pure'}));b.onLoad({filter:/.*/,namespace:'pure'},()=>({contents:'module.exports={createContext:()=>({}),memo:x=>x,forwardRef:x=>x}'}))}}],define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
import {createHash} from 'node:crypto'
const {storyStepTitle,storyNodeText,storyNodeUpdate,hasFullNodeReading,readStory,readingReplay,rememberReading}=mod.exports
const N=Number(process.env.STORY_BENCH||120)
const sessionId='bench',turnId='turn',turnIndex=1,revision=N*3+3
const stages=[],lines=[],units=[],nodes=[],span=new Map(),byUnit=new Map(),updateOwners=new Map()
for(let i=0;i<N;i++){
 const unitId='u'+i,callId='c'+i,seq=i*3+2,resultSeq=seq+1
 const stage={id:'s'+i,goalSeq:1,lane:1,kind:'activity',from:seq,through:resultSeq,unitIds:[unitId],operations:[[{unitId,callId,seq,resultSeq,category:'read'}]]}
 stages.push(stage);span.set(unitId,[seq,resultSeq]);byUnit.set(unitId,stage)
 units.push({unitId,seqRange:[seq,resultSeq],tools:[{toolCallId:callId,seq,resultSeq}]})
 nodes.push({kind:'unit',unitIds:[unitId],turnIndex,id:stage.id})
 lines.push({kind:'change',origin:'model',heading:'修改文件 '+i,text:'调整菜单布局 '+i,unitIds:[unitId],seq:resultSeq,sourceRefs:[{unitId,seq:resultSeq,callId}],interpretation:'model-proposal',path:{role:'spine'}})
 if(i%5===0){
  updateOwners.set(seq+2,unitId)
  lines.push({kind:'context',origin:'reported',unitIds:[],text:'菜单状态 '+i,seq:seq+2,turnSource:{turnId,turnIndex,eventSeq:seq+2,kind:'progress',goalSeq:1}})
 }
}
const index={stages,span,byUnit,currentGoal:1,goalSeqs:[1],turnId,turnIndex,sessionId,revision,unavailable:[]}
const turn={turnId,turnIndex,publicUserGoal:{seq:1},units}
const journey={sessionId,latestSeq:revision,turns:[turn]},snapshot={preferences:{aiParticipation:'full'},journey}
function measure(name,fn){
 const result=fn(),times=[]
 if(process.env.STORY_BENCH)for(let i=0;i<5;i++)fn()
 for(let i=0;i<(process.env.STORY_BENCH?15:5);i++){const start=performance.now();fn();times.push(performance.now()-start)}
 console.log(N,name,times.sort((a,b)=>a-b)[times.length>>1].toFixed(2),'ms',createHash('sha256').update(JSON.stringify(result)).digest('hex').slice(0,16))
 return result
}
const reading=measure('reading',()=>readStory(index,lines,{active:true}))
assert.equal(reading.chapters.length,N)
const v={index,reading,updateOwners},stories=new Map([[1,v]]),shown=new Set(byUnit.keys())
const labels=measure('labels',()=>nodes.map(n=>[storyStepTitle(v,n,shown,'low'),storyNodeText(v,n,shown),storyNodeUpdate(v,n,shown)?.seq]))
assert.ok(labels.every(([title],i)=>title?.includes('修改文件 '+i)))
assert.ok(measure('inspection',()=>nodes.map(n=>hasFullNodeReading(stories,n,snapshot,shown))).every(Boolean))
const grouped={...stages[0],unitIds:[...shown],operations:stages.flatMap(s=>s.operations),through:revision}
const dense={...index,stages:[grouped],byUnit:new Map([...shown].map(id=>[id,grouped]))}
measure('singleStage',()=>readStory(dense,lines,{active:true}))
const readings=rememberReading([],journey,'test','anchor',lines)
const replay=readingReplay({sessionId,readings},sessionId)
replay.capture(revision,()=>'anchor')
assert.equal(measure('restore',()=>replay.restore(journey))[0].lines.length,N)
shown.delete('u0')
assert.equal(hasFullNodeReading(stories,nodes[0],snapshot,shown),false)
assert.equal(storyStepTitle(v,nodes[0],shown,'low'),undefined)
assert.equal(storyNodeUpdate(v,nodes[0],shown),undefined)
shown.add('u0')
assert.equal(storyNodeText({...v,reading:readStory(index,[],{active:true})},nodes[0],shown),undefined)

const wrong={...lines[0],sourceRefs:[{...lines[0].sourceRefs[0],callId:'c1'}]}
for(const data of [index,dense])assert.equal(readStory(data,[wrong],{active:true}).chapters.length,0)
const pair={...nodes[0],unitIds:['u1','u0']}
assert.equal(storyStepTitle(v,pair,shown,'low'),storyStepTitle(v,{...pair,unitIds:['u0','u1']},shown,'low'))
const quoted={...v,reading:{...reading,turnHistory:[{...lines[0],text:'  调整菜单布局  0 '}]}}
assert.equal(storyStepTitle(quoted,nodes[0],shown,'low'),lines[0].heading)
assert.equal(storyStepTitle(v,nodes[0],shown,'low'),lines[0].heading+'\n'+lines[0].text)
