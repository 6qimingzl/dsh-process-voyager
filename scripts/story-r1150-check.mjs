import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {VoyagerHost} from './src/host/manager.ts'
 export {reconcileReadings} from './src/core/story/reading.ts'
 export {rememberReading,readingReplay} from './src/host/readingCache.ts'
 export {recapEvidenceResolver} from './src/client/returnEvidence.ts'
 `,resolveDir:process.cwd()},plugins:[{name:'pure',setup(b){b.onResolve({filter:/^react(-dom)?$/},a=>({path:a.path,namespace:'pure'}));b.onLoad({filter:/.*/,namespace:'pure'},()=>({contents:'module.exports={createContext:()=>({}),memo:x=>x,forwardRef:x=>x}'}))}}],define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))

const {VoyagerHost,reconcileReadings,rememberReading,readingReplay,recapEvidenceResolver}=mod.exports
const cache=new Map(['offline','deleted','active','open','read-error','changed','reopened'].map(id=>[id,{id}]))
const resident=new Map([['active',{}]])
const disk={async stat(id){
 if(id==='read-error')throw Error('temporary')
 if(id==='changed')cache.set(id,{id})
 if(id==='reopened')resident.set(id,{})
 return id==='offline'?{header:{id}}:undefined
}}
const services={sessions:resident,sessionQuery:{listSessions:async()=>[]}}
const host=Object.assign(Object.create(VoyagerHost.prototype),{
 ctx:{get:key=>services[key]},writable:()=>true,store:{get:id=>cache.get(id),remove:id=>cache.delete(id),sessionIds:()=>[...cache.keys()]},
 runtimes:new Map([['open',{}]]),errors:[]
})
Object.defineProperty(host,'prefs',{value:{cacheRetention:'follow_session'}})
await host.cleanupOrphans()
assert.equal(cache.size,7)
services.sessionPersistence=disk
await host.cleanupOrphans()
assert.deepEqual([...cache.keys()],['offline','active','open','read-error','changed','reopened'])
assert.deepEqual(host.errors,[])
console.log('PASS only confirmed missing conversations removed; partial lists, errors, active tasks and newer writes preserved')
const sessionId='bench',turnId='test',route='demo',anchor='same-source'
const units=Array.from({length:500},(_,i)=>{
 const seq=i*3+3,unitId='unit'+i,toolCallId='call'+i
 return {unitId,sessionId,turnId,seqRange:[seq,seq+1],toolCallIds:[toolCallId],
 tools:[{sessionId,turnId,unitId,seq,resultSeq:seq+1,toolCallId}]}
})
const j={sessionId,latestSeq:1504,turns:[{turnId,turnIndex:1,units,publicUserGoal:{seq:1}}]}
const lines=units.map((u,i)=>({origin:'model',kind:'purpose',text:'检查页面布局 '+i,unitIds:[u.unitId],
 seq:u.seqRange[1],sourceRefs:[{unitId:u.unitId,seq:u.seqRange[1],callId:u.toolCallIds[0]}]}))
const prior=rememberReading([],j,route,anchor,lines)
const saved=JSON.parse(JSON.stringify({sessionId,readings:prior}))
const started=performance.now()
for(let i=0;i<10;i++){
 const replay=readingReplay(saved,sessionId)
 replay.capture(j.latestSeq,()=>anchor)
 const restored=replay.restore(j)[0].lines
 assert.equal(restored.length,500)
 const resolve=recapEvidenceResolver(j)
 for(const u of units)assert.equal(resolve({turnId,turnIndex:1,unitId:u.unitId,callIds:u.toolCallIds},u.toolCallIds[0]).id,u.unitId)
}
console.log('PASS 10 x 500 archived summaries + 500 operation links',Math.round(performance.now()-started),'ms')
const fresh={...lines[0],text:'本次更新'}
assert.equal(reconcileReadings(lines,[]).length,500)
const merged=reconcileReadings(lines,[fresh])
assert.equal(merged.length,500)
assert.equal(merged[0].text,'本次更新')
assert.equal(lines[0].text,'检查页面布局 0')
assert.equal(reconcileReadings(lines,[fresh,{...fresh,text:'独立发现'}]).length,501)
console.log('PASS rejected delivery keeps archive; accepted batch replaces matching citations only')

const refs=[...lines[0].sourceRefs,...lines[1].sourceRefs]
const pair={...lines[1],sourceRefs:refs,focusSeq:refs[0].seq}
const second={...pair,focusSeq:refs[1].seq}
const firstArchive=rememberReading([],j,route,anchor,[pair])
const later=rememberReading(firstArchive,j,route,anchor,[second])
assert.equal(later[0].lines.length,2)
assert.equal(reconcileReadings(later[0].lines,[second]).length,2)
const duplicate={...j,turns:[{...j.turns[0],units:[units[0],units[0]]}]}
assert.equal(rememberReading(undefined,duplicate,route,anchor,[lines[0]]),undefined)
console.log('PASS distinct focus survives live/cache handoff, ambiguous identifiers rejected')
