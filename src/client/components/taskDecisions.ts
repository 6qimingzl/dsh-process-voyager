import type {NarrativeCapabilityView,PluginPreferences} from '../../core/types.ts'
import {currentBasicProof} from '../summaryMode.ts'
import type {NarrativeDescription} from '../summaryMode.ts'
/** Current host reports a transport plan. Only a current matching capability proves automatic eligibility.
 * This is a display explanation, never a dispatch decision and never a substitute/guess for what ran. */
export function hostReportWithoutScope(n:NarrativeDescription,c:NarrativeCapabilityView|null|undefined,p:Pick<PluginPreferences,'summaryMode'|'generationLength'>,stale=false):boolean{
 if(n.source!=='narrative'||n.effective!=='light'||!(n.requested==='auto'||(!n.requested&&p.summaryMode==='auto')))return false
 return stale||!currentBasicProof(c,n.level,p.generationLength)
}
export function accessDecision(p:Pick<PluginPreferences,'factsOnly'|'firstRunNoticeAck'|'paused'|'aiParticipation'>,paused:boolean,pending:number,lang:'en'|'zh'){
 const code=p.factsOnly?'facts':!p.firstRunNoticeAck?'consent':p.paused||paused?'paused':p.aiParticipation==='local-only'?'localOnly':pending>0?'active':'ready'
 const zh={localOnly:'本地整理，不调用插件模型',facts:'只看事实，不发起新的 AI 请求',consent:'尚未授权，不发起 AI 请求',paused:'已暂停，不发起新的解读',active:'当前有解读请求正在处理',ready:p.aiParticipation==='full'?'已选 AI 主导，按授权与额度生成':'已允许按需发送解读请求'}
 const en={localOnly:'Local only. No plugin model calls.',facts:'Facts only. No new AI requests.',consent:'Not authorized. No AI requests.',paused:'Paused. No new summaries.',active:'A summary request is in progress.',ready:p.aiParticipation==='full'?'Full participation selected, subject to limits.':'Summary requests are allowed when needed.'}
 return {code,text:(lang==='en'?en:zh)[code]}
}

/** Local presentation guard. Never writes preferences or grants permission. */
export const presentationFactsOnly=(p:Pick<PluginPreferences,'factsOnly'|'firstRunNoticeAck'>):boolean=>p.factsOnly===true||p.firstRunNoticeAck!==true
