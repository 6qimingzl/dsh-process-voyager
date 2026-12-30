import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {storySubsteps,storyStepTitle,storyNodeText,storyNodeUpdate} from './src/client/storyMap.ts'
 export {storySubstepHeight} from './src/core/fishboneLayout.ts'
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
