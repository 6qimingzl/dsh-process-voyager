import {displayLevels} from '../../core/displayLevels.ts'
import * as React from 'react'
import type {PluginPreferences, SnapshotResponse} from '../../core/types.ts'
import {settingsText,summaryModelLabel} from './settingsStrings.ts'
import type {PreparedPreferenceConfirmation} from '../api.ts'
import type {SessionPreferencePatch} from '../../core/types.ts'
type Lang='zh'|'en'
type Key='semanticAudit'|'aiParticipation'|'generationLength'|'liveSummaryLevel'|'fishboneSummaryLevel'
type Patch=Partial<PluginPreferences>
export const participationValues=['local-only','smart','full'] as const
const densityValues=displayLevels
const lengthValues=['concise','balanced','detailed'] as const
const labels={'local-only':['本地整理','Local only'],smart:['智能调用','Smart'],full:['AI 主导','AI-led'],high:['简洁','Concise'],medium:['标准','Standard'],low:['详细','Detailed'],concise:['短','Short'],balanced:['均衡','Balanced'],detailed:['长','Long']} as const
export function participationLabel(value:unknown,lang:Lang){return participationValues.includes(value as typeof participationValues[number])?labels[value as typeof participationValues[number]][lang==='en'?1:0]:(lang==='en'?'Unverified':'未确认')}
export function participationHelp(mode:PluginPreferences['aiParticipation'],lang:Lang){
 const en=lang==='en'
 switch(mode){
  case 'local-only':return en?'Browse actions and results on this device. The plugin makes no model requests.':'只看操作和结果，不调用模型。'
  case 'smart':return en?'AI explains key changes and checks while the panel is open. No automatic end review.':'按操作顺序显示，AI 解释关键变化。隐藏面板后暂停，结束时不补写。'
  case 'full':return en?'AI groups steps by task, continues in the background and fills gaps at completion. May cost more.':'按阶段归纳步骤，后台持续概括，结束时补写遗漏。可能增加费用。'
  default:return en?'Check the selected mode in settings.':'请在设置中核对概括方式。'
 }
}
export function supportsParticipation(snapshot:Pick<SnapshotResponse,'preferences'> & Partial<Pick<SnapshotResponse,'preferenceScope'|'hostCapabilityWarning'>>){return (snapshot as {participationCapability?:unknown}).participationCapability===1&&!snapshot.hostCapabilityWarning&&participationValues.includes(snapshot.preferences.aiParticipation as typeof participationValues[number])&&!!snapshot.preferenceScope?.expected&&Object.hasOwn(snapshot.preferenceScope.expected,'aiParticipation')}
import {READING_CSS as CSS} from '../readingPreferencesStyles.ts'
import {pushEscapeLayer} from '../escapeStack.ts'

export function ConfirmationReceipt({prepared,lang,remember=false}:{remember?:boolean;prepared:PreparedPreferenceConfirmation;lang:Lang}){
 const en=lang==='en',word=(z:string,e:string)=>en?e:z,b=prepared.budget,r=prepared.route
 const budget=remember||b.scope==='per-session'?word('各受影响会话沿用各自用量上限','Each affected chat keeps its own usage limit'):b.outputLimit===null?word('未设输出上限','No explicit output limit'):(typeof b.spent==='number'&&Number.isFinite(b.spent)?Math.max(0,b.spent)+' / ':'')+b.outputLimit+' token'
 return <div data-r4-confirmation-receipt=""><p>{word('应用范围：','Scope: ')}{remember?word('本会话和跟随默认、使用同一模型的会话','This chat and chats inheriting the same model'):prepared.scope==='profile'?word('默认设置；可能影响继承会话','Profile defaults; inherited chats may be affected'):word('本会话','This chat')}</p><p>{word('概括模型：','Target model: ')}{summaryModelLabel(r.selection,lang)}{r.actualProvider&&r.actualModel?' · '+r.actualProvider+' / '+r.actualModel:prepared.scope==='profile'&&r.selection.mode==='follow'?word(' · 各对话使用已授权的 DSH 模型',' · each chat follows its authorized DSH route'):''}</p><p>{word('输出用量：','Usage: ')}{budget}{b.stopped?word(' · 已受限',' · on hold'):''}</p></div>
}

export function ReadingAIPreferences({preferences:p,lang,supported,busy=false,scope='session',view='live',bothDensities=false,locked=[],overrides=[],inherit,onChange,budget,route,localPending=false,pendingTarget,readbackUnverified=false,draft=false,decision,prepare,canRememberRoute=false,requiresRouteConfirmation=false}:  {
 preferences:PluginPreferences;lang:Lang;supported:boolean;busy?:boolean;scope?:'session'|'profile';view?:'live'|'fishbone';bothDensities?:boolean;locked?:readonly string[];overrides?:readonly string[];inherit?:(k:Key,confirmed?:boolean,prepared?:PreparedPreferenceConfirmation)=>void;onChange:(p:Patch,confirmed?:boolean,prepared?:PreparedPreferenceConfirmation)=>void;budget?:string;route?:string;localPending?:boolean;pendingTarget?:PluginPreferences['aiParticipation'];readbackUnverified?:boolean;draft?:boolean;decision?:string;prepare?:(patch:SessionPreferencePatch,reset?:boolean,reportUnknownRoute?:()=>void)=>Promise<PreparedPreferenceConfirmation|undefined>;canRememberRoute?:boolean;requiresRouteConfirmation?:boolean
}){
 const en=lang==='en',word=(zh:string,e:string)=>en?e:zh,id=React.useId()
 const source=summaryModelLabel(p.summaryModel??{mode:'follow'},lang)
 const signature=JSON.stringify([scope,p.aiParticipation,p.summaryModel,budget,route])
 const [confirm,setConfirm]=React.useState<{remember?:boolean;signature:string;kind:'full'|'inherit';prepared:PreparedPreferenceConfirmation}>()
 const pending=confirm?.signature===signature?confirm:undefined
 const [prepareIssue,setPrepareIssue]=React.useState<'target'|'follow-route'>()
 React.useEffect(()=>setPrepareIssue(undefined),[signature])
 const target=pending?.prepared.participation
 const chargedTarget=target==='full'
 React.useEffect(()=>{if(confirm&&confirm.signature!==signature)setConfirm(undefined)},[signature,confirm])
 React.useEffect(()=>{if(!confirm)return;const timer=setTimeout(()=>setConfirm(undefined),Math.max(0,confirm.prepared.expiresAt-Date.now()));return ()=>clearTimeout(timer)},[confirm])
 const prepareChoice=async(kind:'full'|'inherit')=>{if(!prepare)return
  returnFocus.current=panelRoot.current?.ownerDocument?.activeElement as HTMLElement|null
  setPrepareIssue(undefined)
  const result=await prepare({aiParticipation:kind==='full'?'full':null},false,()=>setPrepareIssue('follow-route'));if(!result||result.expiresAt<=Date.now())return
  // Inheritance may select local-only or smart. Never substitute the requested label for an attested target.
  if(!participationValues.includes(result.participation as typeof participationValues[number])||(kind==='full'&&result.participation!=='full')){setPrepareIssue('target');return}
  setConfirm({signature,kind,prepared:result})}
 const cancelButton=React.useRef<HTMLButtonElement>(null)
 const panelRoot=React.useRef<HTMLDivElement>(null)
 const restore=React.useRef(false),positioned=React.useRef<PreparedPreferenceConfirmation|null>(null)
 const returnFocus=React.useRef<HTMLElement|null>(null)
 const cancel=()=>setConfirm(undefined)
 React.useLayoutEffect(()=>{
  if(!pending||busy){
   if(restore.current&&!busy){
    restore.current=false
    const original=returnFocus.current
    returnFocus.current=null
    if(original?.isConnected&&original.hasAttribute('data-r4-inherit')&&panelRoot.current?.contains(original)&&!original.matches(':disabled'))original.focus()
    else panelRoot.current?.querySelector<HTMLElement>('[data-r4-axis="aiParticipation"] input:checked')?.focus()
   }
   return
  }
  restore.current=true
  cancelButton.current?.focus({preventScroll:true})
  const owner=panelRoot.current?.closest<HTMLElement>('.dsv-ai-surface,.dsv-setting-scroll')
  if(owner&&positioned.current!==pending.prepared){
   positioned.current=pending.prepared;owner.scrollTop=0
   // Large text on a very short pane may leave only the shell title above the sticky actions.
   // Expose the actual confirmation question once; never pull the reader back while they scroll.
   const heading=panelRoot.current?.querySelector<HTMLElement>('[data-r4-full-confirm] > strong')
   const actions=cancelButton.current?.parentElement
   if(heading&&actions&&owner.scrollHeight>owner.clientHeight){
    const r=heading.getBoundingClientRect(),o=owner.getBoundingClientRect(),bottom=Math.min(o.bottom,actions.getBoundingClientRect().top)
    const line=Math.min(r.height,parseFloat(getComputedStyle(heading).lineHeight)||parseFloat(getComputedStyle(heading).fontSize)||16)
    if(r.width>0&&r.height>0&&bottom-Math.max(r.top,o.top)<line)owner.scrollTop+=Math.max(0,r.top-o.top-owner.clientTop-5)
   }
  }
  return pushEscapeLayer(cancel,'reading-participation')
 },[pending,busy])
 const title=scope==='profile'?word('默认设置','Profile defaults'):word('本对话设置','This chat’s preferences')
 const switchAxis=(k:Key,v:string)=>{
  if(busy||locked.includes(k)||p[k]===v||!supported)return
  if(k==='aiParticipation'&&v==='full'&&scope==='session'){void prepareChoice('full');return}
  setPrepareIssue(undefined);setConfirm(undefined);onChange({[k]:v} as Patch)
 }
 const row=(key:Key,name:string,values:readonly string[],desc:string)=><fieldset key={key} data-r4-axis={key} disabled={busy||!supported||locked.includes(key)}>
  <legend><span>{name}</span>{inherit&&overrides.includes(key)?<button type="button" className="dsv-r5-reset" aria-label={name+word('，使用默认值',', use default')} data-r4-inherit={key} disabled={!supported||busy||locked.includes(key)||(key==='aiParticipation'&&!prepare)} onClick={()=>{if(key==='aiParticipation')void prepareChoice('inherit');else inherit(key)}}>{word('用默认值','Use default')}</button>:null}</legend><div className="dsv-r4-choice" style={{'--r4-cols':values.length} as React.CSSProperties}>{values.map(value=>{
   const label=labels[value as keyof typeof labels][en?1:0],selected=supported&&p[key]===value
   return <label key={value} data-selected={selected?'true':'false'}><input type="radio" name={id+key} value={value} checked={selected} aria-label={label} data-r4-choice={value} disabled={key==='aiParticipation'&&value==='full'&&scope==='session'&&!prepare&&!selected} onChange={()=>switchAxis(key,value)}/><span aria-hidden="true">{label}</span></label>
  })}</div>{desc?<p>{desc}</p>:null}
 </fieldset>
 const hint=participationHelp(p.aiParticipation,lang)
 return <div ref={panelRoot} className="dsv-r4-prefs" data-r4-preferences="" data-r5-lang={lang} data-r5-draft={String(draft)} data-r4-supported={supported?'true':'false'}>
  <style>{CSS}</style><strong className="dsv-r5-scope">{title}{draft?word('（草稿，需保存）',' (draft; save to apply)'):''}</strong>
  {!supported?<p role="status" data-r4-legacy="">{word('当前 DSH 版本未确认支持切换概括方式。','The host has not confirmed support for participation. Local-only and other new policies cannot be guaranteed.')}</p>:null}
  {supported&&scope==='session'&&!prepare?<p role="status" data-r4-confirmation-unavailable="">{word('DSH 尚未确认模型和费用范围。请刷新或检查模型设置后再选择 AI 主导。','The host has not verified the current charged route and scope. Refresh or review model settings before choosing full participation.')}</p>:null}
  {localPending?<p role="alert" data-r4-local-pending="">{word('此窗口已停止主动解读并停用模型内容；宿主尚未确认策略：','This window has stopped active insights and hidden model content. The host has not confirmed: ')+participationLabel(pendingTarget,lang)+word('。请等刷新或重试保存；其他窗口状态不由本窗口推断。','; wait for refresh or retry saving. Other windows are not assumed to be stopped.')}</p>:null}
  {readbackUnverified?<p role="status" data-r5-readback-pending="">{settingsText('r5.readbackPending')}</p>:null}
  {prepareIssue?<p role="status" data-r5-preparation-issue={prepareIssue}>{prepareIssue==='follow-route'?settingsText('r5.followRouteUnknown'):word('无法确认所选概括方式，请刷新后重试。','The target participation level could not be verified. Refresh and try again.')}</p>:null}
  {row('aiParticipation',word('概括方式','AI participation'),participationValues,supported?hint:word('所选策略未确认。','Selected policy unverified.'))}
  {supported&&(bothDensities?['live','fishbone'] as const:[view]).map(v=>row(v==='live'?'liveSummaryLevel':'fishboneSummaryLevel',v==='live'?word('实况显示','Live detail'):word('流程图显示','Map detail'),densityValues,''))}
  {scope==='session'&&p.aiParticipation==='full'?<fieldset className="dsv-audit-setting" disabled={!supported||busy||locked.includes('semanticAudit')}>
   <label><input type="checkbox" checked={p.semanticAudit!==false} onChange={e=>onChange({semanticAudit:e.target.checked})}/> {word('本轮结束后核对概括','Review summaries after each turn')}</label>
   <p>{word('面板打开且空闲时，用概括模型批量对照公开原文。仅提示差异，可能额外计费。已设置用量上限时跳过。','When this panel is open and idle, compare summaries with public updates in batches. No rewrites. May cost extra. Skipped with a spending limit.')}</p>
  </fieldset>:null}
  {supported&&row('generationLength',word('概括篇幅','AI output'),lengthValues,p.aiParticipation==='local-only'?word('启用 AI 后生效，保留当前值。','Applies when AI is enabled; keeps the current value.'):word('下次生成生效，长输出可能增加费用。','Longer replies may cost more next time.'))}
  {!bothDensities&&<div className="dsv-r4-source"><span>{word('概括模型','Summary model')}</span><strong>{source}</strong></div>}
  {canRememberRoute&&!requiresRouteConfirmation&&!pending&&scope==='session'&&p.aiParticipation==='full'?<button type="button" className="dsv-btn" disabled={!supported||busy||!prepare} onClick={()=>void prepareChoice('full')}>{word('让新会话也使用此模型','Remember for new chats')}</button>:null}
  {!pending&&requiresRouteConfirmation&&scope==='session'&&p.aiParticipation==='full'?<div className="dsv-r4-confirm" data-r4-route-hold=""><p>{word('启用 AI 主导前，请先确认当前模型和用量。','Full participation is selected, but this route is unconfirmed. Requests are on hold.')}</p><button type="button" className="dsv-btn" disabled={!supported||busy||!prepare} data-r4-reconfirm-route="" onClick={()=>void prepareChoice('full')}>{word('确认模型与用量','Review and confirm current route')}</button></div>:null}
  {decision?<p data-r4-decision="">{word('上次策略判断：','Last policy decision: ')}{decision}</p>:null}
  {pending&&!busy?<div className="dsv-r4-confirm" data-r4-full-confirm="" role="group" aria-labelledby={id+"-ask"} aria-describedby={id+'-target '+id+'-effect'}><strong id={id+"-ask"}>{chargedTarget?<span className="dsv-r5-narrow-cost" aria-hidden="true">{word('可能增费：','May cost more: ')}</span>:null}{pending.prepared.rememberScope?word('哪些会话使用 AI 主导？','Which chats should use full participation?'):pending.kind==='inherit'?(chargedTarget?word('使用默认值并开启 AI 主导？','Use default and enable full participation?'):word('改用默认设置？','Use the profile default?')):word('开启 AI 主导？','Enable full participation?')}</strong>
   <p id={id+'-target'} className="dsv-r5-switch">{p.aiParticipation===target?participationLabel(target,lang):participationLabel(p.aiParticipation,lang)+' → '+participationLabel(target,lang)} · {word('待确认','Pending')}</p>
   <p id={id+'-effect'}>{chargedTarget?word('切换软件、最小化或切换对话后继续概括，任务结束时自动补充遗漏。后台调用可能计费，仍受预算限制。','Summaries continue in the background and finish with a review. Calls may cost more and still respect your budget.'):target==='smart'?word('需要补充解释时才可能调用模型。原有额度和权限不变。','AI may run when more explanation is needed. Access and spending limits stay unchanged.'):word('采用本机整理，插件不调用模型。','Records stay organized locally; the plugin does not call a model.')}</p>
   <ConfirmationReceipt prepared={pending.prepared} lang={lang} remember={pending.remember}/>
   {pending.prepared.rememberScope?<label style={{display:'block',paddingBlock:8}}><input type="checkbox" checked={!!pending.remember} onChange={e=>setConfirm({...pending,remember:e.currentTarget.checked})}/>{word('记住此模型，让本会话跟随默认设置。其他跟随默认的会话使用同一服务商和模型时自动概括，更换模型需另行确认。','Remember this model. This chat will follow the default. Other inheriting chats on the same provider and model will also summarize automatically. Separate task budgets apply and costs may increase.')}</label>:null}
   <div className="dsv-r4-actions"><button type="button" className="dsv-btn" data-r4-cancel-full="" ref={cancelButton} onClick={cancel}>{word('取消','Cancel')}</button><button type="button" className="dsv-btn" data-r4-confirm-full="" onClick={()=>{setConfirm(undefined);if(pending.prepared.expiresAt<=Date.now())return;if(pending.kind==='inherit')inherit?.('aiParticipation',true,pending.prepared);else onChange({aiParticipation:'full'},true,pending.remember&&pending.prepared.rememberScope?{...pending.prepared,confirmationScope:pending.prepared.rememberScope}:pending.prepared)}}>{pending.remember?word('确认并记住此模型','Confirm and remember'):pending.prepared.rememberScope?word('仅本会话','This chat only'):chargedTarget?word('确认 AI 主导','Confirm participation'):word('确认使用默认值','Confirm default')}</button></div></div>:null}
 </div>
}

