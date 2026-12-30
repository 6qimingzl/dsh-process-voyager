import type {SnapshotResponse} from '../core/types.ts'

export type AIControlField = 'factsOnly' | 'paused'
export type AIControlLang = 'zh' | 'en'
export type AIControlState = ReturnType<typeof interpretationControlState>
type Context = Pick<SnapshotResponse,'preferences' | 'journey' | 'hasAiConfig' | 'modelStatus' | 'preferenceScope' | 'usageReport' | 'budgetAdmission' | 'routePause' | 'routePauses' | 'hostCapabilityWarning' | 'participationDecision'>
const copy = {
  menuName:['打开 AI 解读菜单，不会调用模型','Open AI insights menu without calling a model'],overview:['打开全景图，保留当前筛选和选择','Open the overview without changing the filters or selection'],progress:['最新进展','Current progress'],earlier:['此前的解读已过期','Earlier insight is out of date'],context:['仅供参考，以当前记录为准','Background only; check the current record'],
  routeConfirm:['请确认概括模型','Route confirmation needed'],routeConfirmDetail:['请在显示与概括菜单中确认模型和预算。','Full participation is selected, but the current model route is unconfirmed. No full-participation requests will be sent. Review the route and budget, then confirm.'],
  localOnly:['本地整理','Local only'],localOnlyDetail:['仅在设备上整理记录，不调用任何插件 AI 模型。已发请求仍可能计费。','Organize records on this device only. No plugin model calls; already sent requests may still incur charges.'],
  name:['AI 解读','AI insights'], ready:['按需生成','On demand'], paused:['已暂停','Paused'], closed:['已关闭','Off'], consent:['未授权','Not authorized'],
  running:['正在生成','Generating'], budget:['达到用量上限','Usage limit reached'], safety:['新请求受限','Requests on hold'], route:['概括已暂停','Summaries on hold'],
  noModel:['未选择模型','No model selected'], unavailable:['模型不可用','Model unavailable'], required:['模型需验证','Model needs a check'], unknown:['待检查','Not checked'],auto:['等待新进展','Awaiting progress'],
  profileHidden:['全局已关闭','Off for all chats'], profilePaused:['全局已暂停','Paused for all chats'],
  combined:['以后重新显示，仍不会生成新解读。','Showing insights again will not resume generation.'],
  consentDetail:['尚未允许插件调用模型。了解 AI 概括不会开启解读。','The plugin has no permission to call a model. Reviewing access does not grant it.'],
  profileHiddenDetail:['全局设置已关闭解读，此处不能重新显示。','Insights are off for all chats. This chat cannot turn them on.'],
  profilePausedDetail:['全局设置已暂停生成，此处不能恢复。','Generation is paused for all chats. This chat cannot resume it.'],
  budgetDetail:['已达到用量上限，不再发出新请求。','The usage limit was reached. New requests are on hold.'],
  unsynced:['上次请求的用量尚未结算，暂不生成新解读。','A previous request has unsettled usage. New insights are on hold.'],
  storage:['暂时不能保存用量记录，不会发出新请求。','Usage cannot be saved right now. No new requests will be sent.'],
  writer:['当前无法写入配置，暂不发出新请求。','The profile cannot be written right now. New requests are on hold.'],
  untrusted:['尚未确认本会话的归属，不会调用模型。','This chat’s ownership has not been verified. No model calls will be made.'],
  noRoom:['当前用量或模型限制不允许发出这次请求。','The current usage or model limit does not allow this request.'],
  unknownCap:['当前模型无法保证在所设额度内完成，不发出新请求。','The model cannot guarantee it will stay within the configured limit. No request is sent.'],
  unknownUsage:['多次请求没有报告用量，为避免继续产生费用，暂不再生成。','Several requests did not report usage. New requests are on hold to avoid further charges.'],
  manualOff:['解读已关闭，不能重新生成。','Insights are off. No new summary can be generated.'],manualPaused:['已暂停生成，当前不会发出请求。','Generation is paused. No new request will be sent.'],
  safetyDetail:['暂不能安全发出新请求。请到设置查看用量或限制。','New requests are on hold. See Settings for usage and limits.'],
  routeDetail:['生成概括的通道已暂停。恢复本会话的偏好不会解除此限制。','Summary generation is on hold. Changing this chat’s preference will not lift the hold.'],
  otherDetail:['部分辅助解读已暂停，不代表所有概括都停止。','Some auxiliary insights are paused; the main summary is not necessarily paused.'],
  noModelDetail:['等待 DSH 提供模型信息。','No model has been selected for insights.'],
  unavailableDetail:['上次连接或生成检查未通过。请在模型设置中查看。','The last connection or generation check failed. See model settings.'],
  requiredDetail:['当前模型需要在设置中验证后才能用于解读。','The selected model must be checked in Settings before use.'],
  unknownDetail:['尚未验证此连接。可在设置中检查。','Check this connection in settings.'],
  onlineDetail:['普通在线模型可直接使用，遇到连接问题时再测试。','Standard online models work without a manual test. Test if a connection fails.'],
  flightDetail:['已有请求在途，停止新生成不会撤销可能已产生的费用。','A request is already in progress. Stopping now cannot undo charges already incurred.'],
  readonly:['当前无法修改设置。请稍后重试。','Settings are read-only right now. Try again later.'],
  localScope:['仅影响这个会话的解读，不会暂停 DSH 主任务。','Only this chat’s insights change. The DSH task keeps running.'],
  menuFree:['打开菜单不产生用量','No charge to view'],
  about:['了解 AI 概括','About AI summaries'], aboutDetail:['先了解会传输什么、可能产生哪些费用；不会自动授权。','Review what may be sent and when charges may apply. This does not grant access.'],
  hide:['关闭 AI 解读','Turn off AI insights'], hideDetail:['隐藏已有解读，不再生成新的；不会删除已保存的记录。','Hide existing insights and stop new ones without deleting saved records.'],
  show:['重新显示 AI 解读','Show AI insights again'], showPaused:['重新显示已有解读','Show saved insights'], showPausedDetail:['只显示仍有权查看的内容；生成保持暂停。','Show available insights you may still view. Generation stays paused.'],
  showBlocked:['只恢复显示；其他限制解除后，按需生成仍可能计费。','Show available insights again. Other limits still apply; future generation may incur charges.'],
  showDetail:['显示仍可查看的解读；如果现在需要生成，可能立即调用模型并计费。','Show available insights. A model may run and incur charges now if needed.'],
  pause:['暂停生成','Pause generation'], pauseDetail:['停止生成新解读。仍可查看有权访问的已存内容；依赖当前授权的临时解读不再显示。','Stop generating new insights. You can still read saved insights you have access to; insights tied to the current grant are no longer shown.'],
  pauseOff:['让生成保持暂停','Keep generation paused'], pauseOffDetail:['现在仍关闭；以后重新显示时也不会生成。','Insights stay off. They will not generate when shown again.'],
  resume:['恢复按需生成','Resume on demand'], resumeDetail:['只在需要时调用模型；如果当前任务已满足条件，可能立即计费。','Requests run only when needed. If the current task qualifies, charges may begin now.'],
  unpause:['取消本会话的暂停','Remove this chat’s pause'], unpauseOff:['仍不显示或生成；以后重新显示时，才可能调用模型并产生费用。','Insights stay hidden and cannot generate. Showing them later may allow chargeable requests.'],
  unpauseBlocked:['只取消本会话的暂停；其他限制解除后，按需生成可能计费。','Only this chat’s pause is removed. Other limits still apply; future requests may incur charges.'],
  save:['正在保存设置…','Saving…'], close:['收起菜单','Close menu'], settings:['查看相关设置','Review settings'], retry:['未能确认更改，请核对当前设置再重试。','The change was not confirmed. Check the current settings before retrying.'],
  refresh:['暂未确认更改，请核对当前显示的状态。','Change not yet confirmed. Check the state shown here.'],
  permissionRibbon:['可直接查看操作，AI 概括需授权。','Browse actions now. AI summaries need consent.'],
} as const
export type CopyKey = keyof typeof copy
export function stoppedBudgetText(reason:unknown):CopyKey {
  const known:Record<string,CopyKey>={'output-limit':'budgetDetail','unknown-request-limit':'unknownUsage','interrupted-unsettled':'unsynced','storage-unavailable':'storage','profile-writer-unavailable':'writer','unverified-session':'untrusted'}
  return typeof reason==='string'&&Object.hasOwn(known,reason)?known[reason]:'safetyDetail'
}
export const aiControlText=(key:CopyKey,lang:AIControlLang)=>copy[key][lang==='en'?1:0]

/** Presentation from the currently displayed snapshot only. Not an admission check, preference merger, request or grant. */
export function interpretationControlState(s:Context,readOnly=false){
  const p=s.preferences,locks=s.preferenceScope?.lockedKeys??[]
  const first=!!p.firstRunNoticeAck, off=!!p.factsOnly, paused=!!p.paused, lockFacts=locks.includes('factsOnly'),lockPause=locks.includes('paused')
  const routes=s.routePauses??(s.routePause?[s.routePause]:[])
  const summaryHold=routes.some(r=>r.paused&&r.protocol==='summary'), auxiliaryHold=routes.some(r=>r.paused&&r.protocol!=='summary')
  const b=s.usageReport?.budget, reason=b?.reason
  const budget=b?.stopped&&(reason==='output-limit'||reason==='unknown-request-limit')
  const safety=(!budget&&!!b?.stopped)||s.budgetAdmission?.state==='no-room'||s.budgetAdmission?.state==='unknown-hard-cap'
  const model=s.modelStatus, required=model?.state==='quality-required', unavailable=['unavailable','quality-failed','protocol-failed','thinking-control-rejected'].includes(model?.state??'')
  const noModel=s.hasAiConfig===false, unknown=!noModel&&!required&&!unavailable&&(!model||model.state==='selected'||!model.ok)
  const optionalCheck=unknown&&model?.state==='selected'&&p.summaryModel?.mode!=='local'
  const local=p.aiParticipation==='local-only'
  const routeConfirmation=p.aiParticipation==='full'&&s.participationDecision?.reason==='full-route-confirmation-required'
  const active=!!s.journey.summaryInFlight,pending=active||(s.usageReport?.totals.pending??0)>0
  const readonly=readOnly||!!s.hostCapabilityWarning||!!s.preferenceScope?.readOnly
  const hold:CopyKey|undefined=local?'localOnly':budget?'budget':safety?'safety':summaryHold?'route':routeConfirmation?'routeConfirm':noModel?'noModel':required?'required':unavailable?'unavailable':undefined
  const status:CopyKey=!first?'consent':off?(lockFacts?'profileHidden':'closed'):paused?(lockPause?'profilePaused':'paused'):local?'localOnly':hold??(active?'running':optionalCheck?'auto':unknown?'unknown':'ready')
  const notes:CopyKey[]=[]
  if(!first)notes.push('consentDetail')
  if(off&&paused)notes.push('combined')
  if(local)notes.push('localOnlyDetail')
  if(routeConfirmation)notes.push('routeConfirmDetail')
  if(lockFacts&&!first)notes.push('profileHiddenDetail')
  if(lockPause&&!first)notes.push('profilePausedDetail')
  if(budget)notes.push(stoppedBudgetText(reason))
  else if(safety)notes.push(b?.stopped?stoppedBudgetText(reason):s.budgetAdmission?.state==='unknown-hard-cap'?'unknownCap':'noRoom')
  if(summaryHold)notes.push('routeDetail')
  if(auxiliaryHold&&!summaryHold)notes.push('otherDetail')
  if(first){if(noModel)notes.push('noModelDetail');else if(required)notes.push('requiredDetail');else if(unavailable)notes.push('unavailableDetail');else if(unknown&&!active&&!routeConfirmation)notes.push(optionalCheck?'onlineDetail':'unknownDetail')}
  if(pending)notes.push('flightDetail')
  if(readonly)notes.push('readonly')
  const actions:{field:AIControlField;value:boolean;label:CopyKey;detail:CopyKey;disabled:boolean}[]=!first?[]:[
    {field:'factsOnly',value:!off,label:lockFacts?'profileHidden':off?(paused?'showPaused':'show'):'hide',detail:lockFacts?'profileHiddenDetail':off?(local?'localOnlyDetail':paused?'showPausedDetail':hold?'showBlocked':'showDetail'):'hideDetail',disabled:readonly||lockFacts},
    {field:'paused',value:!paused,label:lockPause?'profilePaused':paused?(off||hold?'unpause':'resume'):(off?'pauseOff':'pause'),detail:lockPause?'profilePausedDetail':paused?(local?'localOnlyDetail':off?'unpauseOff':hold?'unpauseBlocked':'resumeDetail'):(off?'pauseOffDetail':'pauseDetail'),disabled:readonly||lockPause},
  ]
  const settingsPage:'index'|'usage'|'verification'|'model'=budget||safety?'usage':noModel?'model':required||unavailable||unknown&&!optionalCheck?'verification':'index'
  const manualHold:CopyKey|undefined=!first?'consentDetail':off?'manualOff':paused?'manualPaused':local?'localOnlyDetail':b?.stopped?stoppedBudgetText(reason):safety?(s.budgetAdmission?.state==='unknown-hard-cap'?'unknownCap':'noRoom'):summaryHold?'routeDetail':routeConfirmation?'routeConfirmDetail':noModel?'noModelDetail':required?'requiredDetail':unavailable?'unavailableDetail':s.hostCapabilityWarning||s.preferenceScope?.readOnly?'readonly':undefined
  return {status,notes,actions,first,off,paused,readonly,manualHold,settingsPage,needsSettings:!!hold||!!unknown&&!optionalCheck||lockFacts||lockPause||auxiliaryHold}
}
