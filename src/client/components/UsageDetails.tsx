import * as React from 'react'
import type { UsageReport, UsageBucket } from '../../core/usageLedger.ts'
import { settingsText, type SettingsStringKey } from './settingsStrings.ts'
type Metric = 'inputTokens'|'outputTokens'|'reasoningTokens'|'cacheReadTokens'|'cacheWriteTokens'
const s=(key:SettingsStringKey,vars?:Record<string,string|number>)=>settingsText(key,vars)
const metrics: [Metric,SettingsStringKey][] = [['inputTokens','usage.metric.inputTokens'],['outputTokens','usage.metric.outputTokens'],['reasoningTokens','usage.metric.reasoningTokens'],['cacheReadTokens','usage.metric.cacheReadTokens'],['cacheWriteTokens','usage.metric.cacheWriteTokens']]
const labels: Record<string,SettingsStringKey> = { 'semantic-audit':'usage.scope.semantic-audit',live:'usage.scope.live',closeout:'usage.scope.closeout',backfill:'usage.scope.backfill',manual:'usage.scope.manual','child-batch':'usage.scope.child-batch',trial:'usage.scope.trial','semantic-once':'usage.scope.semantic-once','quality-trial':'usage.scope.quality-trial',main:'usage.scope.main',children:'usage.scope.children','(older)':'usage.scope.(older)' }
const n=(v:number)=>v.toLocaleString()
function MetricRows({b}:{b:UsageBucket}){
  return <div className="dsv-pop-muted">
    {metrics.map(([key,label]) => {
      const actual = b.measured[key]
      const approx = key === 'inputTokens' || key === 'outputTokens' ? b.estimated[key] : undefined
      const unknown = b.unknown[key] ?? 0
      return <div key={key}>{s(label)}{s('punct.colon')}{actual !== undefined ? s('usage.measured',{n:n(actual)}) : s('usage.measuredUnknown')}{approx !== undefined ? s('usage.estimated',{n:n(approx)}) : ''}{unknown > 0 ? s('usage.unreported',{n:unknown}) : ''}</div>
    })}
    {b.reasoningIncludedReports ? <div>{s('usage.reasoningIncluded',{n:b.reasoningIncludedReports})}</div> : null}
  </div>
}
function calls(b:UsageBucket){
  return s('usage.calls',{sent:b.sent,adopted:b.adopted,invalid:b.invalid,failed:b.failed,cancelled:b.cancelled,pending:b.pending,coalesced:b.coalesced,truncated:b.truncated,retries:b.retries})
}
export function UsageDetails({report}:{report:UsageReport}){
  const b=report.totals
  return <div className="dsv-pop-muted dsv-usage-summary" data-dsv-usage-report="" style={{overflowWrap:'anywhere'}}>
    <div className="dsv-settings-subhead">{s('usage.heading')}</div><div className="dsv-usage-kpis"><span>{s('usage.kpi.sent')} <b>{b.sent}</b></span><span>{s('usage.kpi.adopted')} <b>{b.adopted}</b></span><span>{s('usage.kpi.invalid')} <b>{b.invalid}</b></span></div>
    <div>{s('usage.measuredIO',{input:b.measured.inputTokens !== undefined ? n(b.measured.inputTokens) : s('usage.unknown'),output:b.measured.outputTokens !== undefined ? n(b.measured.outputTokens) : s('usage.unknown'),unknown:b.unknown.outputTokens})}</div>
    <div>{s('usage.notBill')}</div>{report.budget.reason === 'storage-unavailable' ? <div role="alert">{s('usage.storageUnavailable')}</div> : null}
    {report.budget.outputLimit !== null ? <div role="status" className="dsv-strong">{s('usage.budgetLine',{spent:n(report.budget.spent),limit:n(report.budget.outputLimit),state:report.budget.stopped ? s('usage.budgetStoppedState') : report.budget.near ? s('usage.budgetNearState') : ''})}</div> : null}
    {report.budget.unknownRequests > 0 ? <div>{s('usage.unknownRequests',{n:report.budget.unknownRequests,limit:report.budget.unknownRequestLimit !== null ? s('usage.unknownLimit',{limit:report.budget.unknownRequestLimit}) : ''})}</div> : null}
    {report.legacy && (report.legacy.callCount || report.legacy.failedCount || report.legacy.inputTokens || report.legacy.outputTokens) ? <div>{s('usage.legacyLine',{calls:report.legacy.callCount,failed:report.legacy.failedCount,source:report.legacy.tokenSource === 'actual' ? s('usage.sourceActual') : s('usage.sourceEstimated'),input:n(report.legacy.inputTokens),output:n(report.legacy.outputTokens)})}</div> : null}
    <details className="dsv-usage-detail"><summary>{s('usage.detailsToggle')}</summary><div>{calls(b)}</div>
    {b.transportCompleted!==undefined ? <div>{s('usage.transportLine',{completed:b.transportCompleted,structureValid:b.structureValid??s('usage.unknown'),factsPassed:b.factsPassed??s('usage.unknown'),factsPartial:b.factsPartial??s('usage.unknown'),useful:b.useful??s('usage.unknown'),partial:b.partial??s('usage.unknown'),unchanged:b.unchanged??s('usage.unknown'),rejected:b.rejected??s('usage.unknown'),protocolPassed:b.protocolPassed??s('usage.unknown'),qualitySamplePassed:b.qualitySamplePassed??s('usage.unknown')})}</div> : <div>{s('usage.oldTransport')}</div>}
    <MetricRows b={b}/>
    {([['usage.groupByModel',report.byModel],['usage.groupByTurn',report.byTurn],['usage.groupByKind',report.byKind],['usage.groupByScope',report.byScope]] as const).map(([title,records]) => Object.keys(records).length ? <details key={title}>
      <summary>{s('usage.groupTitle',{title:s(title),n:Object.keys(records).length})}</summary>
      {Object.entries(records).map(([key,v])=><div key={key} style={{margin:'6px 0 8px',paddingLeft:6,borderLeft:'1px solid var(--dsv-border)'}}>
        <div className="dsv-strong">{labels[key] ? s(labels[key]) : key}</div><div>{calls(v)}</div><MetricRows b={v}/>
      </div>)}
    </details>:null)}</details>
  </div>
}
