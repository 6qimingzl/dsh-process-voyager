/** Captions describe observed actions; they do not infer purpose, failure or success. */
import type {ToolActivity} from '../types.ts'
import {commandDisplayName} from '../facts.ts'
import {safePublicTarget} from '../fileOutcome.ts'
import {containsPrivatePlaceholder,containsPrivateTargetText,isPrivateTargetPath} from '../privateTarget.ts'
type Item={actionLabelZh?:string;label?:string;targetSummary?:string;intentCategory?:ToolActivity['intentCategory'];category?:ToolActivity['intentCategory'];targetKey?:string;targetPath?:string;toolName?:string}
const category=(t:Item)=>t.intentCategory??t.category
export function displaySubject(t:Item):string{
 const path=t.targetPath??t.targetKey
 if(!path||path.length>1024||isPrivateTargetPath(path)||containsPrivateTargetText(path)||containsPrivatePlaceholder(path))return ''
 const portable=path.normalize('NFKC').replace(/\\/gu,'/')
 if(portable.startsWith('//')||portable.split('/').includes('..')||!safePublicTarget(portable.replace(/^[a-z]:(?=\/)/iu,'')))return ''
 const leaf=path.split(/[\\/]/u).at(-1)??''
 return /^(?=.{1,80}$)[\p{L}\p{N}._ -]+$/u.test(leaf)&&leaf.trim()===leaf&&!/^\.{1,2}$|^私有文件$/u.test(leaf)&&safePublicTarget(leaf)?leaf:''
}
const nativeSearch=new Set(['grep','ops_grep','glob','ops_glob','search','find','list_dir','ls'])
/** Revalidate the projected token. Neither arbitrary label text nor raw arguments are titles. */
export function displayActionToken(t:Item):string{
 const c=category(t),tool=t.toolName??''
 if(c==='web')return tool==='web_search'||tool==='web_fetch'?tool:''
 if(c==='search')return nativeSearch.has(tool)?tool:''
 if(c!=='command'&&c!=='test'&&c!=='build')return ''
 const token=/^(?:运行|运行测试|构建项目|回退改动) · ([A-Za-z][A-Za-z0-9_ -]{0,54})$/u.exec(t.actionLabelZh??t.label??'')?.[1]
 return token&&commandDisplayName(token,'')===token?token:commandDisplayName('',tool)
}
export function displayPublicDomain(t:Item):string{
 const h=t.targetSummary??''
 return t.toolName==='web_fetch'&&h.length<=70&&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/iu.test(h)&&
 !/\.(?:localhost|local|internal|lan|home|localdomain|corp|onion)$/iu.test(h)&&safePublicTarget(h)?h:''
}
function singleKind(list:readonly Item[],kind:string,en:boolean):string{
 const targets=new Map<string,string>()
 for(const t of list){const leaf=displaySubject(t);if(leaf)targets.set(t.targetPath??t.targetKey??leaf,leaf)}
 const names=[...targets.values()]
 const group=(names[0]??'')+(names.length>1?(en?' and '+(names.length-1)+' more':' 等 '+names.length+' 份文件'):'')
 const tokens=[...new Set(list.map(displayActionToken).filter(Boolean))].slice(0,2).join(' / ')
 if(kind==='present')return en?'Present the work':'展示成果'
 if(kind==='edit'){
   const write=list.every(t=>t.toolName==='write')
   return (en?(write?'Write':'Edit'):(write?'写入':'编辑'))+(group?' '+group:en?' files':'文件')
 }
 if(kind==='read'){
   const images=list.every(t=>t.toolName==='read_image'||/\.(png|jpe?g|webp|gif|bmp|avif|svg)$/iu.test(displaySubject(t)))
   return images?(en?'Inspect images':'检查图像')+(group?' · '+group:''):(en?'Review':'查阅')+(group?' '+group:en?' materials':'资料')
 }
 if(kind==='test'||kind==='build')return (kind==='test'?(en?'Run checks':'运行测试'):(en?'Build the project':'构建项目'))+(tokens?' · '+tokens:'')
 if(kind==='command')return tokens?(en?'Run ':'运行 ')+tokens:(en?'Run a command':'运行命令')
 if(kind==='web'){
   const fetch=list.every(t=>t.toolName==='web_fetch'),search=list.every(t=>t.toolName==='web_search')
   const hosts=[...new Set(list.map(displayPublicDomain).filter(Boolean))].slice(0,2).join(' / ')
   return (fetch?(en?'Open webpages':'访问网页'):search?(en?'Search the web':'搜索网页'):(en?'Web research':'查找网页资料'))+(hosts?' · '+hosts:'')
 }
 if(kind==='search')return (en?'Search files':'查找文件')+(group?' · '+group:tokens?' · '+tokens:'')
 if(kind==='subagent')return en?'Coordinate subtasks':'协调子任务'
 return ''
}
export function activityHeading(raw:readonly Item[],en=false):string{
 const groups=new Map<string,Item[]>()
 for(const item of raw){const k=item.toolName==='present'?'present':category(item)??'';const group=groups.get(k);if(group)group.push(item);else groups.set(k,[item])}
 // Mixed actions should not all get the name of the first file. Every original remains in evidence.
 return [...groups].map(([k,ls])=>singleKind(ls,k,en)).filter(Boolean).slice(0,2).join(en?'; ':'；')
}

