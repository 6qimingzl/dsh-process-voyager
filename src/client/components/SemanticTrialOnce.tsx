import * as React from 'react'
import type {SnapshotResponse} from '../../core/types.ts'
import {BUILD_ID} from '../../core/buildIdentity.ts'
import {semanticTrialReadState,subscribeSemanticTrialRead} from '../../core/summarizer/semanticRequest.ts'
export function SemanticTrialOnce({snapshot,now,lang}:{snapshot:SnapshotResponse;now:number;lang:'zh'|'en'}){
 const o=snapshot.semanticTrialOnce,zh=lang==='zh',ticket=snapshot.readOnlyLaneTicket
 const [ack,setAck]=React.useState<{id:string;state:'armed'|'covered-locally'|'cancelled'}>(),[busy,setBusy]=React.useState(false),[failure,setFailure]=React.useState('')
 const [,refresh]=React.useState(0)
 React.useEffect(()=>subscribeSemanticTrialRead(snapshot,()=>refresh(x=>x+1)),[snapshot])
 const grant=semanticTrialReadState(snapshot)
 if(!o||grant==='none'||snapshot.hostBuildId!==BUILD_ID||!ticket||!snapshot.panelActive||snapshot.preferences.paused||snapshot.preferences.factsOnly||snapshot.preferences.aiParticipation==='local-only'||o.expiresAt<=now||!snapshot.journey.turnActive||snapshot.journey.turns.at(-1)?.turnId!==o.turnId)return null
 if(grant!=='current')return <details data-semantic-trial-once="" data-semantic-read-expired="" className="dsv-reader-layers"><summary>{zh?'单次语义试用':'One-time semantic reading'}</summary><p role="status">{zh?'当前读取权限已到期，已收起接收方和试用状态。已派发的请求仍记入用量；请等待当前会话刷新。':'This view expired. The recipient and trial status are hidden. Already-dispatched requests remain in usage. Wait for a fresh conversation view.'}</p></details>
 const state=ack?.id===o.id&&(o.state==='offered'||ack.state==='cancelled'&&(o.state==='armed'||o.state==='sent'||o.state==='working'))?ack.state:o.state
 const labels={'no-new-reading':zh?'模型没有补充新信息。没有新增解读，已发出的请求仍计入用量。':'The model added no new information. No reading was added; the request still counts in usage.', 'covered-locally':zh?'现有记录已足够说明这一步，没有请求模型。':'The existing record explains this step. No model request was sent.',closed:zh?'本轮试用已登记过，当前凭据或登记已失效，不能再次登记。是否已派发，请查看用量记录。':'This turn’s trial was already registered. The original grant has expired or changed. Check usage for dispatch; it cannot be registered again.',offered:zh?'尚未登记':'Not armed',armed:zh?'已登记，等待本轮下一次正常概括。尚未派发。':'Armed; waiting for the next normal live summary. Not sent.',working:zh?'正在核对本次依据和额度，尚未派发。':'Checking evidence and budget. Not sent.',sent:zh?'本次请求已派发，尚未收到可用解读。':'This request was sent. No usable reading yet.',adopted:zh?'本次解读通过了依据核对。':'This reading passed the evidence check.',rejected:zh?'请求已派发，未采纳；不会自动重试。':'Sent, but no reading was adopted. No automatic retry.', 'not-sent':zh?'依据或额度不满足，未派发。':'Insufficient evidence or budget. Not sent.',outdated:zh?'原依据已经改变，先前的解读不再展示。':'The evidence changed; the previous reading is no longer displayed.',cancelled:o.dispatched?(zh?'已撤回展示；已经派发的请求可能产生用量。':'Display revoked. The dispatched request may incur usage.'):(zh?'已撤回，未派发。':'Withdrawn before dispatch.')}
 const blocked=o.blockedReason?{
  'output-limit':zh?'这项任务已用完输出额度，不能开始新的模型解读。':'This task reached its output limit. No new model reading can start.',
  'unknown-usage':zh?'还有请求的用量无法确认，暂不生成新的解读。':'Some usage is not confirmed. New readings are on hold.',
  'budget-protection':zh?'暂时无法安全核对用量，不能开始新的解读。':'Usage cannot be checked safely. No new reading can start.',
  'provider-unavailable':zh?'当前模型服务不可用，不能开始新的解读。':'The selected model service is unavailable. No new reading can start.',
  'route-paused':zh?'当前模型的这条解读路线已暂停，没有发出新请求。':'This model reading route is paused. No new request was sent.'
 }[o.blockedReason]:undefined
 const mode=o.mode==='local'?(zh?'本机':'Local'):o.mode==='configured'?(zh?'DSH 已配置':'Configured DSH model'):(zh?'使用对话模型':'Conversation model')
 const decide=async(action:'arm'|'cancel')=>{
  if(busy||action==='arm'&&blocked||semanticTrialReadState(snapshot)!=='current'||document.visibilityState==='hidden'||Date.now()>=o.expiresAt)return
  setBusy(true);setFailure('')
  try{const u=new URL('/dsh-process-voyager/api/semantic-trial/once',location.origin),r=await fetch(u,{method:'POST',credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,sessionId:snapshot.journey.sessionId,build:BUILD_ID,offer:o.id,ticket,...(action==='arm'&&o.readingProtocol?{readingProtocol:o.readingProtocol}:{})})})
   if(!r.ok||r.redirected||r.url!==u.href)throw Error();const v=await r.json();if(v?.accepted!==true||!(v.state===(action==='arm'?'armed':'cancelled')||action==='arm'&&!!o.readingProtocol&&v.state==='covered-locally'))throw Error();setAck({id:o.id,state:v.state})
  }catch{setFailure(zh?'操作结果未确认；请等会话刷新，不要重复提交。':'Could not confirm the result. Wait for a fresh view; do not resubmit.')}finally{setBusy(false)}
 }
 return <details data-semantic-trial-once="" className="dsv-reader-layers"><summary>{zh?'单次语义试用':'One-time semantic reading'}</summary>
 <p>{mode} · {o.model}{o.endpoint?<> · {o.endpoint}</>:null}</p><p>{zh?'仅本轮，替换一次原本应发的实时概括，不额外发一次。只发送可公开的任务、步骤和依据，不读取操作记录的命令正文或隐藏思考。公开文字本身可能含命令片段。输入最多 8192 个字符；输出最多 512 个 token，仍受剩余额度限制。按所选模型计费，本机模型可能需要等待。':'This turn only. Replaces one scheduled live summary rather than adding a call. Only public task text, actions and evidence; tool command bodies and hidden reasoning are not read. Public text itself can contain command snippets. At most 8,192 input characters and 512 output tokens, within the remaining budget. Selected model pricing applies; local models can take time.'}</p>
 <p role="status" data-semantic-once-state={state}>{blocked&&state==='offered'?blocked:labels[state]}</p>
 {blocked&&state==='armed'?<p role="status">{blocked}</p>:null}
 {o.dispatched?<small>{zh?'本次服务回报：输入 ':'Provider-reported input '}{o.measured?.inputTokens??(zh?'未知':'unknown')}{zh?'，输出 ':'; output '}{o.measured?.outputTokens??(zh?'未知':'unknown')} token</small>:null}
 {state==='offered'?<button type="button" disabled={busy||!!failure||!!blocked} onClick={()=>void decide('arm')}>{zh?'本轮试用一次':'Try once this turn'}</button>:['armed','working','sent','adopted'].includes(state)?<button type="button" disabled={busy||!!failure} onClick={()=>void decide('cancel')}>{zh?'撤回本次试用':'Withdraw this trial'}</button>:null}
 {failure?<p role="alert">{failure}</p>:null}</details>
}
