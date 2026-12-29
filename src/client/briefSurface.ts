import type {BriefItem,BriefRef,TaskBrief} from '../core/taskBrief.ts'
import {briefItemText} from './briefText.ts'

/** A named public quote records what was said. It is neither evidence that the
 * result happened nor a model explanation about a user's private reasoning. */
export type PublicBriefQuote={key:string;kind:'reported';confidence:'reported';code:'public-reply'|'prior-public-note';text:string;textEn:string;ref:BriefRef&{eventSeq:number}}
type L='en'|'zh'
function publicQuote(i:unknown,turn:TaskBrief):i is PublicBriefQuote{
 if(typeof i!=='object'||i===null)return false
 const x=i as Partial<PublicBriefQuote>,r=x.ref
 return x.kind==='reported'&&x.confidence==='reported'&&(x.code==='public-reply'||x.code==='prior-public-note')&&typeof x.key==='string'&&typeof x.text==='string'&&!!x.text.trim()&&x.textEn===x.text&&r?.turnId===turn.turnId&&r?.turnIndex===turn.turnIndex&&
  typeof r?.eventSeq==='number'&&Number.isSafeInteger(r.eventSeq)&&r.eventSeq>=0&&!r.unitId&&!r.callIds?.length
}
/** Source hierarchy, not a score: this presenter cannot promote a report into a
 * fact, infer a result, merge calls, grant consent or manufacture a jump target.
 * Keep all other eligible rows behind one real disclosure, never behind a truncation. */
export function briefSurface(brief:TaskBrief,lang:L,factsOnly:boolean,stream?:{limit:number;sequence:(item:BriefItem)=>number;explain:boolean;order?:ReadonlyMap<number,number>}){
 const useful=(i:BriefItem)=>i.code!=='reply-recorded'&&i.code!=='live-no-action'
 const eligible=(i:BriefItem)=>i.ref.turnId===brief.turnId&&i.ref.turnIndex===brief.turnIndex&&(!factsOnly||i.confidence==='pending'||i.confidence==='confirmed')&&String(i.kind)!=='reported'&&String(i.confidence)!=='reported'
 const seen=new Set<string>()
 const collect=(items:BriefItem[])=>items.filter(i=>{if(!eligible(i))return false;const label=briefItemText(i,lang).trim(),identity=JSON.stringify([i.code,i.confidence,label,i.ref.unitId??null,i.ref.callIds??[]]);if(!label||seen.has(identity))return false;seen.add(identity);return true})
 const urgent=collect(brief.intervention),current=collect(brief.current),review=collect(brief.review),progress=collect(brief.progress),why=collect(brief.why),excluded=collect(brief.excluded),next=collect(brief.next)
 const publicSeen=new Set<string>()
 const quotes:unknown[]=(brief as TaskBrief&{reported?:unknown[]}).reported??[]
 const reported=factsOnly?[]:quotes.filter((x):x is PublicBriefQuote=>publicQuote(x,brief)).filter(i=>{const k=JSON.stringify([i.ref.eventSeq,i.code,i.text]);if(publicSeen.has(k))return false;publicSeen.add(k);return true})
 const primary=current.filter(useful).at(-1)??review.find(i=>i.confidence==='confirmed')??review[0]??progress.find(i=>useful(i)&&i.confidence==='confirmed')??next.find(i=>i.code==='final-result-unverified'||i.code==='completion-unverified')??(!reported.length?(current.at(-1)??progress[0]):undefined)
 const omit=(xs:BriefItem[])=>xs.filter(i=>i!==primary)
 const afterProgress=omit(progress),notices=omit(next).filter(i=>i.code==='final-result-unverified'||i.code==='completion-unverified')
 // One clear attribution on the first surface. If a structured result exists,
 // put the quote after it, not in "confirmed progress". The rest remains available.
 const firstReport=reported[0],extraReports=reported.slice(1),heroReport=!primary?firstReport:undefined
 const visibleReview=omit(review).slice(0,2),otherReview=omit(review).slice(2)
 const stronger=(i:BriefItem)=>i.confidence==='confirmed'&&/^(?:files-confirmed|unit-files-confirmed|test-|linked-recovery|search-locations|read-confirmed|branch-return)/u.test(i.code)
 const meaningful=afterProgress.filter(stronger),ordered=stream
  ? afterProgress.filter(i=>i.confidence==='confirmed'&&useful(i)&&stream.sequence(i)>0)
    .map(i=>({i,seq:stream.sequence(i)})).sort((a,b)=>a.seq-b.seq).map(x=>x.i)
  : (meaningful.length?meaningful:afterProgress.filter(i=>i.confidence==='confirmed'&&useful(i))).slice(0,2)
 const groups=combineActions(ordered,stream?.sequence,stream?.order)
 // The headline is normally omitted from the list. Rejoin a trailing read
 // only if the last episode owns it, keeping a separate exact evidence link.
 if(primary?.code==='read-confirmed'&&stream?.order&&groups.length){
  const previous=groups.at(-1)!
  const merged=combineActions([...previous,primary],stream.sequence,stream.order)
  if(merged.length===1)groups[groups.length-1]=merged[0]
 }
 const progressGroups=groups.slice(-(stream?.limit??2))
 const visibleProgress=progressGroups.flat(),shown=new Set(visibleProgress)
 const restProgress=afterProgress.filter(i=>!shown.has(i))
 const firstWhy=why.find(i=>i.confidence==='confirmed')??(stream?.explain&&!factsOnly&&!urgent.length&&!review.length?why.find(i=>i.code==='ai-reason'&&i.confidence==='ai-interpretation'):undefined),firstExcluded=!firstWhy?excluded.find(i=>i.confidence==='confirmed'):undefined
 const firstNext=!notices.length&&!firstWhy&&!firstExcluded?omit(next)[0]:undefined
 const otherWhy=why.filter(i=>i!==firstWhy),otherExcluded=excluded.filter(i=>i!==firstExcluded),otherNext=omit(next).filter(i=>i!==firstNext&&!notices.includes(i)),otherCurrent=omit(current)
 const hasMore=!!(otherCurrent.length||restProgress.length||otherReview.length||otherWhy.length||otherExcluded.length||otherNext.length||extraReports.length)
 return {progressGroups,urgent,primary,firstReport,heroReport,extraReports,visibleReview,otherReview,notices,visibleProgress,restProgress,firstWhy,firstExcluded,firstNext,otherWhy,otherExcluded,otherNext,otherCurrent,hasMore}
}

/** Consecutive, confirmed calls only. A gap (including a hidden failure or
 * pending operation) breaks the group. Never synthesize a combined evidence ID. */
export function combineActions(rows:BriefItem[],seq?:(i:BriefItem)=>number,order?:ReadonlyMap<number,number>){
 const groups:BriefItem[][]=[]
 for(const row of rows){
  const group=groups.at(-1),last=group?.at(-1)
  const pos=(i:BriefItem)=>seq&&order?.get(seq(i))
  const a=last&&pos(last),b=pos(row)
  if(group&&last&&a!=null&&b===a+1&&last.ref.turnId===row.ref.turnId&&last.ref.unitId===row.ref.unitId&&
    row.code===last.code&&row.confidence==='confirmed'&&last.confidence==='confirmed'&&
    ['read-confirmed','files-confirmed','search-locations'].includes(row.code))group.push(row)
  else groups.push([row])
 }
 return groups
}

/** Only use already-public labels, not tool parameters or file contents. */
export function material(label:string):string {
 const name=label.toLowerCase().split('/').at(-1)??''
 if(/(?:^|[._-])(?:tests?|spec)(?:[._-]|$)|^test_|测试/u.test(name))return '测试用例'
 if(/^(?:package\.json|requirements\.txt|go\.mod|cargo\.toml|pom\.xml|.*lock\.(?:yaml|json))$/u.test(name))return '项目依赖清单'
 if(/(?:^|[._-])(?:config|settings|preferences)(?:[._-]|$)|配置/u.test(name))return '配置'
 if(/\.(?:[cm]?[jt]sx?|py|rs|go|java|cpp|cs|vue|swift|rb|c|h)$/u.test(name))return '源码'
 if(/(?:^|[._-])(?:reports?|results?)(?:[._-]|$)|报告/u.test(name))return '结果报告'
 if(/(?:^|[._-])logs?(?:[._-]|$)|日志/u.test(name))return '日志'
 if(/\.(?:md|rst|txt|mdx)$/u.test(name))return '说明文档'

 return '文件'
}
export function actionSummary(rows:BriefItem[],lang:L){
 const row=rows[0]
 if(!row)return ''
 const read=row.code==='read-confirmed',edit=row.code==='files-confirmed'
 if(lang==='en')return (read?'Reviewed files':edit?'Updated files':'Found search matches')+' · '+rows.length+' actions'
 if(!read&&!edit)return '在多次搜索中找到了匹配位置'
 const names=rows.map(i=>i.text.replace(/^已查看\s+|\s+已确认修改$/gu,''))
 return (read?'查看了':'修改了')+readingTopic(names)
}
export function readingTopic(names:string[]){
 const kinds=[...new Set(names.map(n=>/[、，]|等 \d+ 个文件/u.test(n)?'文件':material(n)))]
 const parts=kinds.filter(k=>k!=='文件')
 const objects=parts.length?parts.slice(0,3).join('、').replace(/、([^、]+)$/u,'和$1')+(kinds.length>3||kinds.includes('文件')?'等资料':''):
  (names[0].length<=24&&!/^\d+ 个文件$/u.test(names[0])?names[0]+' 等文件':'相关文件')
 return objects
}

export function processHint(goal:string,rows:BriefItem[],failed:BriefItem|undefined){
 if(!rows.length||rows.some(i=>i.code!=='read-confirmed'||i.confidence!=='confirmed'))return ''
 const kinds=new Set(rows.map(i=>material(i.text.replace(/^已查看\s+/u,''))))
 if(/测试|回归|用例|test\b/iu.test(goal)&&failed&&/^(?:command-nonzero|test-failed|command-timeout)$/u.test(failed.code)&&
    /^测试/u.test(failed.text)&&kinds.has('配置')&&(kinds.has('结果报告')||kinds.has('日志')))
  return '可能在对照配置和运行记录，排查测试出错的原因。'
 if(/排查|定位|调试|修复/u.test(goal)&&kinds.has('源码')&&kinds.has('测试用例'))
  return '可能在对照测试用例和实现，缩小问题范围。'
 if(/安装|升级|兼容|依赖/u.test(goal)&&kinds.has('配置')&&kinds.has('项目依赖清单'))
  return '可能在核对项目配置和依赖要求是否匹配。'
 return ''
}

/** A retry needs an explicit link in the local review ledger. Matching file
 * names, order or similar commands alone do not establish recovery. */
export function retryOutcome(primary:BriefItem|undefined,reason:BriefItem|undefined,review:BriefItem[]){
 const same=(a:BriefRef,b:BriefRef)=>!!a.unitId&&a.unitId===b.unitId&&a.turnId===b.turnId&&a.turnIndex===b.turnIndex&&
   a.callIds?.length===1&&b.callIds?.length===1&&!!a.callIds[0]&&a.callIds[0]===b.callIds[0]
 if(primary?.code!=='command-nonzero'||primary.confidence!=='confirmed'||reason?.code!=='retry-linked'||
   reason.related?.length!==1||!same(primary.ref,reason.ref)||same(primary.ref,reason.related[0]))return
 const retry=review.find(i=>i.code==='command-receipt-unknown'&&i.confidence==='pending'&&same(i.ref,reason.related![0]))
 if(!retry)return
 const n=/：报告 (\d+) 项通过，未确认最终执行结果$/u.exec(retry.text)?.[1]
 return {retry,line:n?'重试时有 '+n+' 项通过，但缺少最终结果，还不能确认全部通过。':'已经重试，结果还不明确。'}
}
