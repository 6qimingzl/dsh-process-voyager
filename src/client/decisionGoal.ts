/** A first-person user's request is not a result or a blanket grant to re-read
 * an earlier task. Only the currently selected native turn's already verified
 * public append is eligible. No historical text, file names or model inference. */
import type {SnapshotResponse} from '../core/types.ts'
import {decisionGoalDeadline} from '../core/summarizer/semanticRequest.ts'
import {currentMapRequest} from './mapTurnRequest.ts'
export type GoalDirection='goal'|'continued-request'|'new-direction'|'return-request'|'partial-return'|'question'
export function publicRequestDirection(text:string):GoalDirection{
 const s=text.trim()
 if(!s||s.length>128)return 'goal'
 // Questions about a former plan do not change a task. A mixed, conditional
 // utterance licenses less, never more: display the actual words as a request.
 if(/[?？]/u.test(s)||/(?:吗|么)[。.!！]?$|^(?:should|would|could|do|can) (?:we|you|i)\b/iu.test(s))return 'question'
 if(/^(?:如果|假如|倘若|若是|if\b|maybe\b|perhaps\b)/iu.test(s))return 'goal'
 if(/^(?:继续(?:吧|做|推进|处理|执行)?|接着做|往下做|continue|proceed|go on|keep going)[。.!！\s]*$/iu.test(s))return 'continued-request'
 // Explicit *whole* restorative commands only. A mention, hypothetical,
 // denial, quotation or contemplation of a return has no such meaning.
 const cleaned=s.replace(/[。.!！]+$/u,'').trim()
 if(/(?:后会(?:怎样|怎么样|如何)|会带来什么变化)[。.!！]?$/u.test(s))return 'question'
 const restore=/^(?:请|麻烦|现在请)?(?:先)?(?:改回|换回|恢复|回到|还是按)(?:原(?:来|先|有)?(?:的)?|之前的|先前的)(?:方案|计划|要求|目标)(?:做|执行)?$/u
 const restoreEn=/^(?:please\s+)?(?:return|go back|switch back) to (?:the )?(?:previous|original) (?:plan|request|goal)$/iu
 if(restore.test(cleaned)||restoreEn.test(cleaned))return 'return-request'
 // A restricted rollback needs an explicit scope. Do not treat a bare
 // mention of the old plan, or a question about it, as an instruction.
 const scoped=cleaned.replace(/^((?:请|麻烦|现在请)?)(?:先(?:只|仅)|(?:只|仅)先?)(?=恢复|改回|换回|回到)/u,'$1')
 const parts=scoped.split(/[，,；;]/u)
 if(parts.length===2&&(restore.test(parts[0].trim())||restoreEn.test(parts[0].trim()))&&
  /^(?:(?:但|不过)?(?:其余|其他|其餘|其它|剩下的).{0,18}(?:暂缓|暂停|不动|保留|不变|不改|别动|不恢复|先不做|不要改|稍后再做)|(?:但|不过)先不做[^，。；！？]{1,15}|(?:但|不过).{1,15}(?:保持不变|除外|不恢复|不动)|except\s+[^.!?]+)$/iu.test(parts[1].trim()))return 'partial-return'
 if(scoped!==cleaned&&/^(?:请|麻烦|现在请)?恢复(?:原(?:来|先|有)?(?:的)?|之前的)(?:方案|计划|目标|要求)(?:中的|的)[^，。；！？?!.;'“”"'：:]{1,16}部分$/u.test(scoped))return 'partial-return'
 return /^(?:需求变更[：:，,]|(?:现在|这次|本轮)?(?:改为|改成|换成|转为|请改为)|(?:instead|new requirement|change (?:this |it )?to|switch to)\b)/iu.test(s)?'new-direction':'goal'
}
export function currentDecisionGoal(s:SnapshotResponse,l:'zh'|'en'='zh'){
 if(decisionGoalDeadline(s)===undefined)return
 const t=s.journey.turns.at(-1);if(!t||!t.publicUserGoal)return
 const request=currentMapRequest(s.journey,[t]);if(!request)return
 const kind=publicRequestDirection(request.text)
 const labels:Record<GoalDirection,[string,string]>={goal:['本轮要求','Requested this turn'],'continued-request':['用户要求继续','Asked to continue'],'new-direction':['你调整了要求','Revised request'],'return-request':['用户要求回到原方案','Asked to return to an earlier plan'],'partial-return':['你要求部分恢复','Asked to restore part of an earlier plan'],question:['本轮询问','Question this turn']}
 return {...request,turnId:t.turnId,seq:t.publicUserGoal.seq,kind,label:labels[kind][l==='zh'?0:1]}
}
