import type { BriefItem,BriefRef } from '../core/taskBrief.ts'
import {targetBriefRef,type BriefEvidenceIndex} from './briefEvidence.ts'
import {confirmedOperationReceipt,operationFailureOf} from '../core/summarizer/receiptFacts.ts'
import type { SummaryLevel, SessionJourney } from '../core/types.ts'
import { briefItemText } from './briefText.ts'
import { actionSummary } from './briefSurface.ts'

export const readingModes = {
 extreme:{zh:'极简',en:'Min',hintZh:'当前工作和关键异常',hintEn:'Current work and key problems',groups:1},
 high:{zh:'简洁',en:'Concise',hintZh:'加上近期进展与结果',hintEn:'Adds progress and results',groups:2},
 medium:{zh:'标准',en:'Standard',hintZh:'加上目的、发现和关键步骤',hintEn:'Adds purpose, findings and key steps',groups:4},
 low:{zh:'详细',en:'Detailed',hintZh:'保留更多操作、来源和依据',hintEn:'Adds actions, sources and evidence',groups:6},
} as const
export {displayLevels as readingModesInOrder} from '../core/displayLevels.ts'
export type ReaderLang='zh'|'en'
export function readingPolicy(level:SummaryLevel){
 return {report:level!=='extreme',purpose:level==='medium'||level==='low',next:level==='medium'||level==='low',evidence:level==='low',extraReview:level!=='extreme'}
}
/** These alternatives change register, never the evidence or its scope. Unknown
 * shapes (including new privacy filtering) retain the original full sentence. */
export function readingSentence(item:BriefItem,lang:ReaderLang){
 // The core can deliberately replace a private/ambiguous target with a file
 // count. A count is not an executable test name: describe the test itself,
 // without guessing a path or discarding its receipt/status.
 const src=lang==='zh'?item.text:item.textEn
 // The parser did not verify a count. That is not evidence that the command
 // printed no numbers (a runner can use an unrecognised output layout).
 if(lang==='zh'&&item.code==='test-exit-zero'&&item.confidence==='confirmed'){
  const m=/^测试(?: (.+?))? 正常退出，尚无用例通过数$/u.exec(src)
  if(m){const target=m[1]&&!/^(?:\d+ 个文件|文件)$/u.test(m[1])?m[1]:''
   return (target?'针对 '+target+' 的测试命令':'测试命令')+'正常退出，通过的用例数未知。'}
 }
 const counted=lang==='zh'?/^(测试|命令|构建) (?:\d+ 个文件|文件)(?=\s|：|$)/u.exec(src):/^(Tests|Command|Build) — (?:\d+ files?|files)(?=\s|:|$)/u.exec(src)
 if(counted){
  const safe=lang==='zh'?{...item,text:src.replace(counted[0],counted[1])}:{...item,textEn:src.replace(counted[0],counted[1])}
  if(item.code==='command-nonzero'&&lang==='zh'){
   const match=/^(测试|命令|构建) 执行失败（退出码 (-?\d+)）$/u.exec(safe.text)
   if(match)return '这次'+match[1]+'运行失败（退出码 '+match[2]+'）。'
  }
  return readingSentence(safe,lang)
 }
 const raw=briefItemText(item,lang)
 if(lang!=='zh')return raw
 switch(item.code){
 case 'command-nonzero':if(/^测试 执行失败（退出码 -?\d+）$/u.test(raw))return raw.replace(/^测试 执行失败（退出码 (-?\d+)）$/u,'这次测试运行失败（退出码 $1）。')
  return raw.replace(/^(命令|构建) 执行失败（退出码 (-?\d+)）$/u,(_m,k,n)=>k+'运行出错（退出码 '+n+'）。')
 case 'command-exit-zero':return raw.replace(/^(命令|构建) 正常退出$/u,(_m,k)=>'这次'+k+'已正常结束。')
 case 'test-reported-pass':return raw.replace(/^测试 正常退出；报告 (\d+) 项通过$/u,'这次测试正常退出，报告 $1 项通过。')
 case 'files-failed':return raw.replace(/^(.+) 修改失败$/u,'没能改动 $1。')
 case 'files-unconfirmed':return raw.replace(/^(.+) 的修改结果尚未确认$/u,'$1 的修改结果仍待核对。')
 case 'turn-interrupted':return raw.replace('；未核实的结果勿视为完成','。')
 case 'approval-request':return raw.replace(/^(命令|构建|操作|测试)(?: (.+?))? 等待你的批准$/u,(_m,k,target)=>'这项'+k+(target?'（'+target+'）':'')+'需要你确认后才能继续。')
 case 'awaiting-receipt':return raw.replace(/^操作 尚无回执$/u,'还没收到这次操作的结果。')
 case 'branch-return':return raw.replace(/^(.+) 已返回回执$/u,'「$1」已回复。')
 case 'branch-unconfirmed':return raw.replace(/^(.+) 的回执状态待确认$/u,'$1 的回复状态未知。')
 default:return raw
 }
}
/** For human-titled materials the actual public names are more informative
 * than "documents and other materials". A file title never proves its contents. */
export function episodeLabel(rows:BriefItem[],lang:ReaderLang){
 const basic=actionSummary(rows,lang)
 if(lang!=='zh'||rows.length<2||!rows.every(i=>i.code==='read-confirmed'&&i.confidence==='confirmed'))return basic
 const names=rows.map(i=>/^已查看 ([\p{L}\p{N}_ -]{1,32}\.(?:md|rst|txt|pdf|docx?|csv|xlsx?|tsv))$/iu.exec(i.text)?.[1])
 if(names.some(n=>!n||!/[\u3400-\u9fff]/u.test(n)))return basic
 const stems=names.map(n=>n!.replace(/\.[^.]+$/u,''))
 if(new Set(stems).size!==stems.length)return basic
 const head=stems.slice(0,3).map(n=>'「'+n+'」')
 const joined=head.length>1?head.slice(0,-1).join('、')+'和'+head.at(-1):head[0]
 return '已查看'+joined+(stems.length>3?'等 '+stems.length+' 份资料':'')
}
/** Empty, neutral "final unknown" on an active turn is not a **problem**.
 * Keep the actual record in the details, preserve a stopped or unfinished
 * outcome on the front, and never suppress a concrete wait/failure. */
/** A later receipt, not a retry association. Never use a name, group, time
 * estimate or call order to infer a relationship between tests. */
export function laterVisibleTest(ix:BriefEvidenceIndex|null,primary:BriefItem|undefined,shown:BriefItem[],latestSeq:number){
 if(!ix||primary?.kind!=='review'||primary.code!=='command-nonzero'||primary.confidence!=='confirmed'||!Number.isSafeInteger(latestSeq))return
 const ended=(i:BriefItem)=>{
  const h=targetBriefRef(ix,i.ref),k=h?.options?.toolCallId
  if(!k||i.ref.callIds?.length!==1)return
  const entry=ix.calls.get(k)?.[0],t=entry?.tool,r=t?.resultSeq
  return t&&t.intentCategory==='test'&&(!t.unitId||t.unitId===entry?.unitId)&&Number.isSafeInteger(t.seq)&&t.seq>0&&Number.isSafeInteger(r)&&r!>t.seq&&r!<=latestSeq?{t,r:r!}:undefined
 }
 const before=ended(primary);if(!before||operationFailureOf(before.t)!=='exit-nonzero')return
 const occupied=new Map<number,number>();for(const v of ix.calls.values())for(const {tool} of v)if(Number.isSafeInteger(tool.resultSeq))occupied.set(tool.resultSeq!,1+(occupied.get(tool.resultSeq!)??0))
 if(occupied.get(before.r)!==1)return
 return shown.map(i=>({i,x:ended(i)})).filter(v=>v.i.kind==='progress'&&v.i.confidence==='confirmed'&&['test-exit-zero','test-reported-pass'].includes(v.i.code)&&v.x&&v.x.r>before.r&&occupied.get(v.x.r)===1&&confirmedOperationReceipt(v.x.t)&&v.x.t.commandReceipt?.exitCode===0).sort((a,b)=>a.x!.r-b.x!.r)[0]?.i
}
/** Source identity before deduplication: two different public events may use
 * the same words. Hashing/comparing the wording by itself would hide one. */
export function readingClauseKey(session:string,ref:BriefRef&{stepId?:string},kind:string,text:string){return JSON.stringify([session,ref.turnId,ref.turnIndex,ref.unitId??null,ref.stepId??null,ref.callIds??null,ref.eventSeq??null,kind,text])}
export function samePriorPublicQuote(session:string,focus:{sessionId:string;unitId:string;stepId:string;turnId:string;turnIndex:number},line:{source:string;certainty:string;text:string;ref:BriefRef&{stepId?:string}},quote:{code:string;text:string;ref:BriefRef}){
 const a=line.ref,b=quote.ref
 return quote.code==='prior-public-note'&&session===focus.sessionId&&!!session&&b.turnId===focus.turnId&&b.turnIndex===focus.turnIndex&&
  line.source==='public-note'&&line.certainty==='reported'&&a.unitId===focus.unitId&&a.stepId===focus.stepId&&a.turnId===b.turnId&&a.turnIndex===b.turnIndex&&
  !a.callIds?.length&&!b.callIds?.length&&!b.unitId&&Number.isSafeInteger(a.eventSeq)&&a.eventSeq!>0&&a.eventSeq===b.eventSeq&&line.text===quote.text
}
// Prior-turn metadata only. Adjacency identifies a previous record, not a
// shared task or successful recovery. When turn/start implicitly closes the
// previous turn the two timestamps coincide; such an inferred close is not evidence.
export function priorInterruptedContext(j:SessionJourney,tid:string|undefined,publicGoal:string){
 if(!tid||!j.sessionId||!j.turnActive||j.turns.length<2||typeof publicGoal!=='string'||!/^(?:请\s*)?(?:继续|接着|恢复)(?:核对|检查|排查|处理|复核|验证|整理|编写|分析|上次|刚才|之前|中断)|^(?:please\s+)?(?:resume|continue)\s+(?:the|checking|reviewing|testing)\b/iu.test(publicGoal))return
 const c=j.turns.at(-1)!,p=j.turns.at(-2)!
 if(c.turnId!==tid||c.endedAt!==undefined||c.endRecorded||p.endRecorded!==true||p.endReasonMissing||!['aborted','interrupted'].includes(p.endReason??'')||
    !Number.isSafeInteger(c.turnIndex)||!Number.isSafeInteger(p.turnIndex)||p.turnIndex<1||c.turnIndex!==p.turnIndex+1||!p.turnId||p.turnId===c.turnId||
    !Number.isFinite(p.startedAt)||!Number.isFinite(p.endedAt)||!Number.isFinite(c.startedAt)||p.startedAt>p.endedAt!||p.endedAt!>=c.startedAt||
    j.turns.filter(t=>t.turnIndex===p.turnIndex||t.turnId===p.turnId).length!==1||j.turns.filter(t=>t.turnIndex===c.turnIndex||t.turnId===c.turnId).length!==1||
    !p.units.length||!c.units.length||[p,c].some(t=>t.units.some(u=>u.sessionId!==j.sessionId||u.turnId!==t.turnId)))return
 return {turnIndex:p.turnIndex,turnId:p.turnId}
}
export const isGenericOutcome=(item:BriefItem|undefined)=>!!item&&item.confidence==='pending'&&['final-result-unverified','completion-unverified'].includes(item.code)
