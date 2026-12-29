import {privateProse,redactSecrets} from '../redact.ts'
export const SEMANTIC_VERSION='r12-semantic-v2' as const
export const SEMANTIC_LIGHT_VERSION='r12-semantic-light-v2' as const
export const READSET_VERSION='r12-semantic-v2.1-readset' as const
export const READSET_LIGHT_VERSION='r12-semantic-light-v2.1-readset' as const
export const READING_VERSION='r122-reading-links-v1' as const
export const LOCAL_READING_VERSION='r122-local-scope-v1' as const
export const SYNTHESIS_VERSION='r122-question-comparison-v1' as const
export const isReadingVersion=(v:unknown)=>v===READING_VERSION||v===LOCAL_READING_VERSION||v===SYNTHESIS_VERSION
export type SemanticVersion=typeof LOCAL_READING_VERSION|typeof SYNTHESIS_VERSION|typeof READING_VERSION|typeof SEMANTIC_VERSION|typeof SEMANTIC_LIGHT_VERSION|typeof READSET_VERSION|typeof READSET_LIGHT_VERSION
export const readSetVersion=(v:unknown)=>v===READSET_VERSION||v===READSET_LIGHT_VERSION
export const lightSemanticVersion=(v:unknown)=>v===SEMANTIC_LIGHT_VERSION||v===READSET_LIGHT_VERSION
export type ClauseKind='activity'|'result'|'purpose'|'reported'
export interface SemanticPublicNote {sessionId:string;turnId:string;unitId:string;stepId:string;seq:number;text:string}
export interface SemanticVisibleClause {kind:ClauseKind;text:string;source:'model';confidence:'evidence-backed'|'reported';ref:{turnId:string;turnIndex:number;unitId:string;callIds?:string[];eventSeq?:number;stepId?:string}}
export type SemanticReadingRelation='context'|'sequence'|'parallel'|'possible-link'
export type SemanticReadingRole='earlier-note'|'public-note'|'fact'|'pending'|'failure'
export interface SemanticReadingSegment extends Omit<SemanticVisibleClause,'source'> {source:'model'|'local';at:number;time:number;role:SemanticReadingRole;basisText?:string;textEn?:string}
export interface SemanticReadingLine {relation:SemanticReadingRelation;source:'model-selected'|'model-worded'|'local-evidence';summary?:{zh:string;en:string};focus?:{question:SemanticVisibleClause['ref'];scope:SemanticVisibleClause['ref'];compare:{asked:{start:number;end:number;text:string};reported:{start:number;end:number;text:string}}};boundary?:'not-established'|'partial-return';segments:SemanticReadingSegment[]}
/** Transient response DTO only. Never part of CachedJourney or a billing/coverage watermark. */
export interface SemanticSnapshot {version:SemanticVersion;sessionId:string;turnId:string;coveredSeq:number;expiresAt:number;clauses:SemanticVisibleClause[];readings?:SemanticReadingLine[]}
export function safeSemanticText(raw:unknown,max=144):string{
 if(typeof raw!=='string'||!raw.trim()||Array.from(raw).length>max||privateProse(raw)||redactSecrets(raw)!==raw)return ''
 if(/[\p{Cc}\p{Cf}\p{Co}]/u.test(raw))return ''
 const s=raw.normalize('NFKC')
 if(/(?:https?:\/\/|www\.|[^\s@]+@[^\s@]+\.[^\s@]+|<(?:\/|\s)*(?:think|analysis|reasoning|tool)[^>]*>|[\x00-\x1f\x7f]|\x60{3}|\[redacted\]|［内部引用已隐藏］|\[(?:本机路径|已隐藏|长标识|邮箱|链接)\]|(?:\.\.\.|…)$|\b[uer][a-f0-9]{12}_[a-z0-9]+\b)/iu.test(s))return ''
 return raw.trim()
}


