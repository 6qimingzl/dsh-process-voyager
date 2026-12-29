import type {BriefItem,TaskBrief} from '../core/taskBrief.ts'
import {confirmedBaseNames,safePublicTarget} from '../core/fileOutcome.ts'
import {material,readingTopic} from './briefSurface.ts'
import type {ToolActivity} from '../core/types.ts'
import type {LiveLine} from './liveOverview.ts'

// Presentation only. Use the labels that survived the brief's ownership,
// visibility and filename checks. No path lookup, transcript or cached prose.
const objectKind=(name:string)=>{
 if(/\.svg$/iu.test(name))return '矢量图'
 if(/\.(?:png|jpg|jpeg|webp|avif)$/iu.test(name))return '图片'
 if(/\.(?:xlsx|ods|csv)$/iu.test(name))return '表格'
 if(/\.(?:pptx|odp)$/iu.test(name))return '演示文稿'
 if(/\.(?:docx|pdf)$/iu.test(name))return '文档'
 const k=material(name)
 return k==='结果报告'?'报告':k==='文件'?'':k
}
function editName(row:BriefItem){
 if(row.code!=='files-confirmed'||row.kind!=='progress'||row.confidence!=='confirmed')return ''
 const name=/^([\p{L}\p{N}_. -]{1,48}) 已确认修改$/u.exec(row.text)?.[1]
 return name&&safePublicTarget(name)&&!name.includes('..')?name:''
}
export function workHeadline(brief:TaskBrief,active:boolean,subject:string|undefined,verified:string){
 const edits=brief.progress.filter(row=>row.code==='files-confirmed')
 if(!edits.length||edits.some(row=>!editName(row)))return ''
 const names=[...new Set(edits.map(editName))]
 if(brief.state==='interrupted'||!names.length||names.length>2||brief.intervention.length||brief.current.length||
    brief.review.some(r=>/^(?:files-|permission-|approval-|turn-interrupted)/u.test(r.code)))return ''
 if(!active&&(!verified||names.some(n=>!verified.includes(n))))return ''
 const types=names.map(objectKind)
 if(!types.every(Boolean)||new Set(types).size!==types.length)return ''
 const order=(kind:string)=>kind==='报告'||kind==='说明文档'?2:kind==='测试用例'?1:0
 const label=types.slice().sort((a,b)=>order(a)-order(b)).join('和')
 // The subject is a label from the visible goal, not a claim of completion.
 const prefix=subject&&[...subject].length<=14?subject+' · ':''
 return prefix+label+'已更新'
}

// At one specific target, the count describes writes, not distinct files.
// Retain precise filenames on the line itself for navigation and disambiguation.
export function changeLine(row:BriefItem,count:number){
 const name=editName(row)
 if(!name)return ''
 const kind=objectKind(name)
 if(!kind)return ''
 return (count>1?'调整':'更新')+kind+' '+name
}
export function foldedLabel(rows:LiveLine[],zh:boolean){
 const line=rows[0]!
 if(!zh||!line.item)return line.text
 if(line.code==='files-confirmed')return changeLine(line.item,rows.length)||line.text
 if(line.text==='命令执行失败')return '命令出错'
 return line.text
}
export function returnedLabel(line:LiveLine){
 if(line.code==='command-receipt-unknown'&&line.item?.text==='命令 已返回，未确认最终执行结果')return '命令'
 if(line.code!=='receipt-recorded')return ''
 const name=/^(命令|读图|环境检查|交付请求)已返回，结果未核实$/u.exec(line.text)?.[1]
 return name==='读图'?'调取图片':name??''
}

// Phase names describe the object of the action. Never turn a filename
// into a claim about the contents, or an image request into a passed check.
export function phaseObject(text:string){
 const m=/^已修改 ([\p{L}\p{N}._ -]{1,40})$/u.exec(text)
 if(!m||!safePublicTarget(m[1]!))return ''
 const kind=objectKind(m[1]!)
 return kind?'更新'+kind+' '+m[1]:''
}

// A short chronology based on distinct start/return pairs. No cause or
// outcome is inferred for previews. Only use records already in this view.
export function revisionStory(brief:TaskBrief,range:(i:BriefItem)=>[number,number,string?]|undefined){
 if(brief.intervention.length||brief.current.length||brief.state==='interrupted'||
    brief.review.some(i=>/^(files-|approval-|permission-)/u.test(i.code)))return ''
 const edits=brief.progress.filter(i=>i.code==='files-confirmed')
 if(edits.length<2||edits.length>128)return ''
 const records=edits.map(i=>({name:editName(i),span:range(i)}))
 if(records.some(r=>!r.name||!r.span)||new Set(records.map(r=>r.span![0])).size!==records.length)return ''
 records.sort((a,b)=>a.span![0]-b.span![0])
 if(records.some((r,i)=>i>0&&r.span![0]<=records[i-1].span![1]))return ''
 const first=records[0],name=first.name,kind=objectKind(name)
 if(!kind)return ''
 const other=records.findIndex(r=>r.name!==name)
 const n=other<0?records.length:other
 if(n<2||other>=0&&other!==records.length-1)return ''
 const last=records[n-1],tail=records.at(-1)!
 const finalKind=other>=0?objectKind(tail.name):''
 if(other>=0&&(!finalKind||finalKind===kind))return ''
 const between=brief.review.filter(i=>i.code==='receipt-recorded'&&i.text==='读图已返回，结果未核实')
  .map(range).filter((r):r is [number,number,string?]=>!!r&&r[0]>first.span![1]&&r[1]<last.span![0])
 const kinds=[...new Set(between.sort((a,b)=>a[0]-b[0]).map(r=>r[2]).filter(Boolean))]
 const hasPictures=between.length&&['矢量图','图片'].includes(kind)
 const object=kind==='矢量图'?'图稿':kind
 const images=kinds.length?kinds.slice(0,2).join('和'):'图片'
 const revision=hasPictures&&n===2
  ?'调取'+images+'后，又修改了一次'+object
  :object+'先后修改了 '+n+' 次'+(hasPictures?'，期间调取了'+images:'')
 return revision+(finalKind?'。随后更新了'+finalKind:'')+'。'
}

// A file type is a navigation clue only. Do not infer a passed review or
// a decision from an image name. No basename or path leaves this function.
export function pictureLabel(t:ToolActivity):string|undefined {
 if(t.toolName!=='read_image'||t.intentCategory!=='read'||!t.statusOnly||!t.resultSeq||!t.targetPath)return
 const n=confirmedBaseNames([t.targetPath],[t.targetPath])[0]
 if(!n||t.actionLabelZh!=='查看图片 '+n)return
 const bits=n.toLowerCase().split(/[._ -]+/u)
 if(bits.some(k=>['crop','detail','局部','细节'].includes(k)))return '局部图'
 if(bits.some(k=>['thumb','thumbnail','缩略图'].includes(k)))return '缩略图'
 if(bits.some(k=>['draft','初稿','草稿'].includes(k)))return '初稿'
 if(bits.some(k=>['preview','预览','预览图'].includes(k)))return '预览图'
 if(bits.some(k=>['probe','sample','样图'].includes(k)))return '样图'
}

/** Recover the earlier grouped reading caption only for an unambiguous
 * set of completed, individually addressable reads. Keep the count separate. */
export function materialSummary(rows:readonly LiveLine[]):string {
 if(rows.length<2)return ''
 const names:string[]=[],seen=new Set<string>()
 const turn=rows[0].item?.ref.turnId
 for(const {item} of rows){
  if(!item||item.kind!=='progress'||item.confidence!=='confirmed'||item.code!=='read-confirmed'||
     !turn||item.ref.turnId!==turn||!item.ref.unitId||item.ref.callIds?.length!==1)return ''
  const id=item.ref.callIds[0]
  const name=/^已查看 ([\p{L}\p{N}_. -]{1,42})$/u.exec(item.text)?.[1]
  if(!id||seen.has(id)||!name||!safePublicTarget(name)||name.includes('..')||material(name)==='文件')return ''
  seen.add(id);names.push(name)
 }
 return '查看了'+readingTopic(names)
}

// A short path through the visible records only. Arrows mean temporal
// order, never causality or success of intervening checks.
export function revisionPath(turn:number, rows:readonly import('./actionMeaning.ts').ActionMeaning[], journey:import('../core/types.ts').SessionJourney){
 if(rows.length<2||rows.length>160)return ''
 const tr=journey.turns.find(t=>t.turnIndex===turn)
 if(!tr||!tr.turnId)return ''
 const facts=rows.filter(a=>a.outcome?.code==='files-confirmed'||a.outcome?.text==='读图已返回，结果未核实')
 if(facts.length<2||!facts.some(a=>a.outcome?.code==='files-confirmed'))return ''
 const tools=new Map<string,{owner:string,t:ToolActivity}|null>()
 for(const u of tr.units)for(const t of u.tools??[])tools.set(t.toolCallId,tools.has(t.toolCallId)?null:{owner:u.unitId,t})
 const steps:{start:number,end:number,kind:string,preview:boolean}[]=[]
 for(const a of facts){
  const o=a.outcome!,r=o.ref,id=a.callIds[0],hit=tools.get(id)
  if(!hit||!id||o.source!=='fact'||a.memberCount!==1||a.callIds.length!==1||r.callIds?.length!==1||r.callIds[0]!==id||
    r.turnIndex!==turn||r.turnId!==tr.turnId||r.unitId!==a.unitId||hit.owner!==a.unitId)return ''
  const t=hit.t
  if(t.sessionId!==journey.sessionId||t.turnId!==tr.turnId||t.unitId&&t.unitId!==a.unitId||
     !Number.isSafeInteger(t.seq)||!t.resultSeq||t.resultSeq<=t.seq||t.resultSeq>journey.latestSeq)return ''
  const preview=o.code==='receipt-recorded'
  if(preview){
   const label=pictureLabel(t)
   if(label)steps.push({start:t.seq,end:t.resultSeq,kind:label,preview})
  }else{
   if(a.category!=='edit'||o.certainty!=='confirmed'||!phaseObject(o.text))return ''
   steps.push({start:t.seq,end:t.resultSeq,kind:objectKind(o.text.slice('已修改 '.length)),preview})
  }
 }
 steps.sort((a,b)=>a.start-b.start)
 const edits=steps.filter(s=>!s.preview)
 // Simultaneous previews can be named together, but writes must be serial.
 if(edits.length<2||edits.some((s,i)=>i>0&&s.start<=edits[i-1].end))return ''
 const first=edits[0],last=edits.at(-1)!,kind=first.kind
 const same=edits.filter(s=>s.kind===kind)
 if(edits.slice(0,-1).some(s=>s.kind!==kind))return ''
 const span=same.at(-1)!
 const pics=steps.filter(s=>s.preview&&s.start>first.end&&s.end<span.start&&!edits.some(e=>s.start<=e.end&&s.end>=e.start))
 const target=kind==='矢量图'?'图稿':kind
 const path:string[]=[]
 if(pics.length&&(kind==='矢量图'||kind==='图片')){
  const labels=[...new Set(pics.map(s=>s.kind))]
  path.push('修改'+target,'调取'+labels.slice(0,2).join('和'),'再改'+target)
 }else path.push((same.length>1?'多次修改':'修改')+target)
 if(last.kind!==kind)path.push('更新'+last.kind)
 return path.length>1?path.join(' → '):''
}
