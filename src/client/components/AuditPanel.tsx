import * as React from 'react'
import {JumpButton,type T} from './parts.tsx'
import type {AuditReport} from '../../core/story/audit.ts'

export function AuditPanel({report,zh,turn,sessionId,t}:{report?:AuditReport;zh:boolean;turn:number;sessionId:string;t:T}){
 if(!report)return null
 const {checked,findings,failed,pending}=report
 const summary=[zh?'已核对 '+checked+' 条':checked+' reviewed',
  pending?(zh?'待核对 '+pending:pending+' pending'):'',
  failed?(zh?'未核对 '+failed:failed+' unavailable'):''].filter(Boolean).join(' · ')
 if(!findings.length)return <small className="dsv-muted" data-audit-count="">{zh?'语义校验 · ':'Review · '}{summary}</small>
 return <details className="dsv-audit dsv-inline-details" data-audit-count={findings.length}>
  <summary>{zh?'对照原文 · '+findings.length+' 处需留意':'Compare with sources · '+findings.length+' flagged'}</summary>
  <small>{summary}</small>
  {findings.map(({verdict,text,sources},i)=><section key={i}>
    <strong>{verdict==='contradicted'?(zh?'可能与原文矛盾':'Possible contradiction'):(zh?'引用的原文依据不足':'Insufficient evidence')}</strong>
    <p dir="auto">{text}</p>
    {sources.map(({seq,text})=><blockquote key={seq}>
      <JumpButton sessionId={sessionId} turn={turn} seq={seq} label={(zh?'公开原文 #':'Public update #')+seq} t={t} quiet/>
      <p dir="auto">{text}</p>
    </blockquote>)}
  </section>)}
 </details>
}
