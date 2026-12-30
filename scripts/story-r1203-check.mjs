import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {storyForks,storyTimeline,storySubsteps,storyStepTitle,storyNodeText,storyNodeUpdate} from './src/client/storyMap.ts'
 export {buildFishboneLayout,storySubstepHeight} from './src/core/fishboneLayout.ts'
 export {hasFullNodeReading} from './src/client/components/StoryMapReader.tsx'
 export {readingReplay,rememberReading} from './src/host/readingCache.ts'
 export {readStory} from './src/core/story/reading.ts'
 `,resolveDir:process.cwd()},plugins:[{name:'pure',setup(b){b.onResolve({filter:/^react(-dom)?$/},a=>({path:a.path,namespace:'pure'}));b.onLoad({filter:/.*/,namespace:'pure'},()=>({contents:'module.exports={createContext:()=>({}),memo:x=>x,forwardRef:x=>x}'}))}}],define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
import {createHash} from 'node:crypto'
const {storyStepTitle,storyNodeText,storyNodeUpdate,hasFullNodeReading,readStory,readingReplay,rememberReading}=mod.exports
const {storySubsteps,storySubstepHeight}=mod.exports
const n={kind:'unit',unitIds:['u']},shown=new Set(['u','v'])
const primary={origin:'model',kind:'change',seq:20,heading:'绘制图表',text:'修改布局',unitIds:['u'],sourceRefs:[{unitId:'u',seq:20}]}
const step={...primary,seq:13,heading:'调整宽度',text:'调整窄屏布局'}
const sibling={...step,seq:14,heading:'检查缩放',text:'核对放大后的标签',unitIds:['u','v']}
const view={reading:{turnHistory:[],chapters:[{id:'a',evidence:['u'],lines:[sibling,primary,step]}]}}
assert.deepEqual(storySubsteps(view,n,shown),[step.heading,sibling.heading])
assert.deepEqual(storySubsteps(view,n,new Set(['u'])),[step.heading])
assert.deepEqual(storySubsteps({...view,entries:[]},n,shown),[])
assert.deepEqual(storySubsteps(undefined,n,shown),[])
assert.deepEqual(storySubsteps(view,{kind:'goal',unitIds:[]},shown),[])
assert.equal(storySubstepHeight([]),0)
assert(storySubstepHeight(['标题'.repeat(40)])>storySubstepHeight(['短标题']))
console.log('PASS substep order, filtered references, smart mode and card height')

const {storyTimeline,buildFishboneLayout}=mod.exports
assert.deepEqual(storyTimeline(view,n,shown,false).map(x=>x.seq),[13,14,20])
assert.deepEqual(storyTimeline(view,n,new Set(['u']),false).map(x=>x.seq),[13,20])
const nodes=Array.from({length:4},(_,i)=>({id:'card'+i,kind:'unit',turnIndex:1,order:i,unitIds:['u'+i],role:'spine',status:'completed',title:'检查数据',tools:[],points:[],isBranch:false}))
const storyCards=new Map(nodes.map(n=>[n.id,{reading:true,status:true,substeps:['导入数据','核对许可','检查交互']}]))
const map=buildFishboneLayout(nodes,nodes,{storyCards,level:'low',readableFloor:.6})
for(let i=1;i<nodes.length;i++){
 const a=map.boxes.get(nodes[i-1].id),b=map.boxes.get(nodes[i].id)
 assert(b.x-b.w/2-(a.x+a.w/2)>=63.9)
}
console.log('PASS source timeline, filter boundaries and actual-width trunk gaps')

const anchor={...nodes[0],unitIds:['v']},owner={...nodes[1],unitIds:['u']}
const mixed={...view,index:{byUnit:new Map([['v',{from:1,through:10}],['u',{from:11,through:20}]])}}
sibling.path={role:'support',parentUnit:'v'}
step.path={role:'detour'}
primary.path={role:'spine'}
const routes=(visible)=>mod.exports.storyForks(new Map([[1,mixed]]),visible,new Set(visible.map(n=>n.id)))
const projection=routes([anchor,owner])
assert.equal(projection.forks.size,2)
assert.deepEqual([...projection.forks.values()].map(f=>f.node.attachTo),[owner.id,anchor.id])
assert.equal(routes([owner]).forks.size,1)
assert.deepEqual(storyTimeline(mixed,owner,shown,false).map(x=>x.branch),['detour','support',undefined])
assert.equal(projection.inline.get(owner.id).length,0)
console.log('PASS mixed main and side paths, no dangling reference when filtered')
