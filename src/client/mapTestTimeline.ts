import type {IntentUnit,ToolActivity} from '../core/types.ts'
import type {FishboneNode} from '../core/fishbone.ts'
import {confirmedOperationReceipt,operationFailureOf} from '../core/summarizer/receiptFacts.ts'
import type {ActionMeaning,ActionMeaningIndex} from './actionMeaning.ts'

/** Evidence-only reading of exactly two sequential test calls in the SAME
 * action. Never copy command text, paths, output, model prose or hidden notes.
 * This is not proof that two commands target the same suite or that a task
 * recovered. Only an existing exact ledger link licenses the word “retry”. */
export type TestAttempt={callId:string;seq:number;status:'failed'|'nonzero'|'pending'|'passed-reported'|'exited'|'not-run'|'stopped'|'unknown';count?:number;exitCode?:number;hasCommand:boolean}
export type MapTestPair={unitId:string;attempts:[TestAttempt,TestAttempt];linkedRetry:boolean}
type Lang='en'|'zh'
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0
function observation(t:ToolActivity):TestAttempt{
 const r=t.commandReceipt,failed=operationFailureOf(t),a:TestAttempt={callId:t.toolCallId,seq:t.seq,status:'unknown',hasCommand:/^(?:bash|ops_bash|pwsh|shell|exec)$/iu.test(t.toolName)}
 if(t.endedAt===undefined){a.status='pending';return a}
 if(!Number.isFinite(t.endedAt))return a
 if(r?.noStart||r?.nonExecuting){a.status='not-run';return a}
 if(r?.cancelled||r?.stopped||r?.timedOut||r?.signal){a.status='stopped';return a}
 if(r?.terminalMarker&&!r.outputTruncated&&(r.terminal==='exit-code'||r.terminal==='persistent-exit')&&typeof r.exitCode==='number'&&Number.isSafeInteger(r.exitCode))a.exitCode=r.exitCode
 if(failed==='test-failed'){a.status='failed';if(positive(r?.failed))a.count=r.failed}
 else if(failed==='exit-nonzero')a.status='nonzero'
 else if(confirmedOperationReceipt(t)){a.status=positive(r?.passed)?'passed-reported':'exited';if(positive(r?.passed))a.count=r.passed}
 return a
}
export function testPairFor(node:FishboneNode,u:IntentUnit|undefined,m:ActionMeaning,index:ActionMeaningIndex):MapTestPair|undefined{
 if(!u||node.kind!=='unit'||node.unitIds.length!==1||node.unitIds[0]!==u.unitId||m.unitId!==u.unitId||m.callIds.length!==2||u.toolCallIds.length!==2||u.tools?.length!==2||new Set(m.callIds).size!==2)return
 const ts=u.tools.slice().sort((a,b)=>a.seq-b.seq)
 if(!ts.every(t=>t.intentCategory==='test'&&positive(t.seq)&&t.sessionId===u.sessionId&&t.turnId===u.turnId&&(!t.unitId||t.unitId===u.unitId)&&u.stepIds.includes(t.stepId)&&m.callIds.includes(t.toolCallId)&&index.forCall(m.unitId,t.toolCallId)?.memberCount===1&&index.forStep(m.unitId,t.stepId)?.callIds.includes(t.toolCallId)===true))return
 const [f,l]=ts;if(!Number.isFinite(f.endedAt)||!Number.isFinite(l.startedAt)||f.endedAt!>l.startedAt||!positive(f.resultSeq)||f.seq>=f.resultSeq||f.resultSeq>=l.seq||l.resultSeq!==undefined&&(!positive(l.resultSeq)||l.resultSeq<=l.seq))return
 const a=observation(f),b=observation(l);if(a.status!=='failed'&&a.status!=='nonzero')return
 if(l.endedAt===undefined?l.resultSeq!==undefined:l.resultSeq===undefined)return
 const linkedRetry=!!node.errorReview?.some(x=>x.unitId===u.unitId&&x.toolCallId===a.callId&&x.neutralRetry?.unitId===u.unitId&&x.neutralRetry.toolCallId===b.callId)
 return {unitId:u.unitId,attempts:[a,b],linkedRetry}
}
export function attemptText(a:TestAttempt,l:Lang):string{
 const zh=l==='zh'
 switch(a.status){
 case 'failed':return a.count!==undefined?(zh?a.count+' 项测试失败':a.count+(a.count===1?' test failed':' tests failed')):(zh?'测试结果显示有失败项':'the receipt reports a failing test')
 case 'nonzero':return zh?'运行失败'+(a.exitCode!==undefined?'（退出码 '+a.exitCode+'）':''):'execution failed'+(a.exitCode!==undefined?' (exit '+a.exitCode+')':'')
 case 'pending':return zh?'已发起，尚未返回结果':'was requested and has not returned a result'
 case 'passed-reported':return zh?'报告 '+a.count+' 项通过':'reported '+a.count+(a.count===1?' passing test':' passing tests')
 case 'exited':return zh?'正常退出，用例通过数未知':'exited normally; the number of passing cases is unknown'
 case 'not-run':return zh?'未执行目标测试':'did not run the requested test'
 case 'stopped':return zh?'已停止或超时，未确认通过':'stopped or timed out; a pass is not confirmed'
 default:return zh?'已返回，最终结果未确认':'returned without a verified final outcome'
 }
}
export function testPairText(p:MapTestPair,l:Lang):string{
 const [a,b]=p.attempts
 return l==='zh'?'第一次'+(a.status==='failed'?'有 ':'')+attemptText(a,l)+'；'+(p.linkedRetry?'重试':'后一次测试')+attemptText(b,l)+'。':'First attempt: '+attemptText(a,l)+'. '+(p.linkedRetry?'Retry: ':'Later test: ')+attemptText(b,l)+'.'
}
