import * as React from 'react'
import type {PluginPreferences} from '../../core/types.ts'
import {useSettingsNavigation} from './SettingsGroup.tsx'
import {participationHelp,participationLabel,participationValues} from './ReadingAIPreferences.tsx'
import {summaryModelLabel} from './settingsStrings.ts'

export function ReadingAccess({p,lang,busy,locked,grant,setFacts}:{
 p:PluginPreferences;lang:'zh'|'en';busy:boolean;locked:boolean;grant:()=>void;setFacts:(facts:boolean)=>void
}){
 const nav=useSettingsNavigation()
 const word=(zh:string,en:string)=>lang==='en'?en:zh
 const granted=p.firstRunNoticeAck
 const model=summaryModelLabel(p.summaryModel??{mode:'follow'},lang)
 return <section className="dsv-settings-permission dsv-access" data-dsv-gate-help="">
  <strong>{granted?word('当前配置已允许 AI 概括','AI summaries are allowed for this profile'):word('无需授权即可看实况、查流程图','Live and Flowchart work without AI access.')}</strong>
  <div className="dsv-access-options">
   {participationValues.filter(mode=>!granted||mode===p.aiParticipation).map(mode=>
    <div key={mode} data-selected={p.aiParticipation===mode}>
     <strong>{participationLabel(mode,lang)}</strong>
     {p.aiParticipation===mode&&<small>{word('当前选择','Selected')}</small>}
     <p>{participationHelp(mode,lang)}</p>
    </div>)}
  </div>
  {nav&&<div className="dsv-access-links">
   <button type="button" className="dsv-source-action" onClick={()=>nav.open('reading')}>{word('调整概括方式','Change mode')}</button>
   <button type="button" className="dsv-source-action" onClick={()=>nav.open('model')}>{word('概括模型 · ','Model · ')}{model}</button>
  </div>}
  <p>{word('所选模型会收到脱敏后的目标、公开进展、前次概括和相关操作，不含隐藏推理。服务商可能单独计费。','The selected model receives redacted goals, public updates, previous summaries and relevant actions. Hidden reasoning is excluded. Separate charges may apply.')}</p>
  <p>{word('授权适用于当前配置下允许使用 AI 的所有对话。','Consent applies to all eligible chats in this profile. Actions only applies to this chat.')}</p>
  {locked&&<p>{word('此选项由默认设置控制。','The profile controls this option.')}</p>}
  <div className="dsv-settings-actions">
   {!granted&&<button type="button" className="dsv-btn is-primary" disabled={busy} onClick={grant}>{word('允许当前配置使用 AI','Allow AI summaries for this profile')}</button>}
   {(!p.factsOnly||granted)&&<button type="button" className="dsv-btn" disabled={busy||locked} onClick={()=>setFacts(!p.factsOnly)}>{p.factsOnly?word('本对话恢复所选方式','Use selected mode in this chat'):word('本对话只看操作','Actions only in this chat')}</button>}
  </div>
  {p.factsOnly&&<p role="status">{word('本对话只显示操作和结果，AI 概括已隐藏。','This chat shows actions and results only. AI summaries are hidden.')}</p>}
 </section>
}
