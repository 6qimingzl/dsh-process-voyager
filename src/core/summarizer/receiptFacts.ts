/** Local-only receipt projection. Never placed in a prompt, UI, persisted cache or ledger.
 * Read only existing bounded/redacted call arguments, the complete result text at the
 * ingestion point, and result briefs. Never run a command.
 * The semantic facts below are stronger than the UI's broad "test" intent label. */
import {containsPrivatePlaceholder,containsPrivateTargetText,isPrivateTargetPath} from '../privateTarget.ts'
import {safeSemanticText} from './semanticTypes.ts'
import {hasNodeSpecHeader} from './nodeSpecReceipt.ts'
import type { CommandReceiptState, TerminalReceiptKind, ToolActivity, ToolCommandReceipt, OperationFailure } from '../types.ts'
export interface VerificationReceipt {
 runner:string; targets:string[]
 /** Exact local subject and order, not a command transcript. */
 operation?: 'test'|'build'|'command'; callSeq?:number; resultSeq?:number
 /** Legacy coarse state retained for compatibility. New checks use commandState. */
 state:'pending'|'unknown'|'no-start'|'command-failed'|'returned'
 /** True once the tool protocol delivered a result for this call. Not command success. */
 returned:boolean
 started?:boolean
 exitCode?:number|null
 timedOut?:boolean
 signal?:string
  stopped?:boolean
  background?:boolean
  /** True when this call started as a background job, even after it settled. */
  wasBackground?:boolean
  terminalMarker?:boolean
  commandState:CommandReceiptState
  /** Exact call id this receipt belongs to (local-only traceability). */
  toolCallId?:string
  /** Complete caller cancellation evidence (AbortError/ABORTED/APPROVAL_CANCELLED/killed job). */
  cancelled?:boolean
  /** Background job settled `failed` (infrastructure/producer failure, not a nonzero exit). */
  jobFailure?:boolean
 /** Numeric fields are only explicit totals. An isolated TAP case is evidence of existence, never a total. */
 passed?:number; failed?:number; sawPassedCase?:boolean; sawFailedCase?:boolean; nonExecuting?:boolean
 cause?:'permission'|'missing-file'|'missing-command'; causeTargets?:string[]; causeDirectoryTargets?:string[]; causeCode?:FileDiagnosticCode
}
export type FileDiagnosticCode='ENOENT'|'FILE_NOT_FOUND'|'EACCES'|'EPERM'
/** A local, single-file read outcome. Never a test/command/exit receipt. */
export interface FileErrorReceipt {
 toolCallId:string; callSeq:number; resultSeq:number; returned:true
 target?:string; targetOrdinal?:number; priorCode?:FileDiagnosticCode; cause:'permission'|'missing-file'; code?:FileDiagnosticCode; causeTargets:string[]; causeDirectoryTargets?:string[]
}

/** Result-only operation failure facts. This does not prove execution, diagnosis,
 * recovery, or failure of a requested-but-unconfirmed sibling. */
export interface FailedOperationReceipt {
 kind:ToolActivity['intentCategory'];toolCallId:string;callSeq:number;resultSeq:number;returned:true
 targets:string[];target?:string;errorCode?:string;partial?:boolean
 proof:'tool-error'|'edit-failure'|'command-failure'
}

/** A short public native read result, local-only. The statement records what
 * the named source actually returned, not proof that its assertions are true
 * or that an outside person acted. No new source content enters the wire,
 * cache, ledger, or UI via this certificate. */
export interface PublicReadSourceReceipt {
 toolCallId:string;callSeq:number;resultSeq:number;returned:true;target:string;statement:string
}

export interface ReceiptFacts {
  /** Scope-local only; capped locations are evidence of existence, never an exact count. */
  searchObservation?:'empty'|'positions'|'unknown'
  checks?:VerificationReceipt[]; fileErrors?:FileErrorReceipt[]; failedOperations?:FailedOperationReceipt[]; publicReadSources?:PublicReadSourceReceipt[]
  retryFailures?:string[]
  recoveredTargets?:string[]
  unresolvedReads?:string[]
  /** At least one shell/command call started or produced explicit test evidence. */
  executed?:boolean
  /** At least one command exited zero or produced conflict-free explicit passing test evidence. */
  completedSuccessfully?:boolean
  /** Complete caller cancellation/stop evidence (not a running background start). */
  cancelled?:boolean
  cuaExecuted?:boolean
  cuaCompleted?:boolean
  cuaCancelled?:boolean
}
const normalized=(s:string)=>s.replace(/\\/gu,'/').replace(/^\.\//u,'')
const fileNames=(s:string)=>[...s.matchAll(/(?:[A-Za-z\d_.-]+[/\\])*[A-Za-z\d_][A-Za-z\d_.-]*\.[A-Za-z][A-Za-z\d_-]{0,9}\b/gu)].map(m=>normalized(m[0]))
const quoteFree=(s:unknown)=>typeof s==='string'?s.slice(0,240):''
const runner=/^(npm\s+(?:run\s+)?test|pnpm\s+(?:run\s+)?test|yarn\s+test|python(?:3)?\s+-m\s+(?:pytest|unittest)|node\s+--test|go\s+test|cargo\s+test|dotnet\s+test|mvn\s+test|gradle\s+test|pytest|vitest|jest|mocha|phpunit)(?=\s|$)/iu
const runnerIn=/(?:^|[^\w./-])(npm\s+(?:run\s+)?test|pnpm\s+(?:run\s+)?test|yarn\s+test|python(?:3)?\s+-m\s+(?:pytest|unittest)|node\s+--test|go\s+test|cargo\s+test|dotnet\s+test|mvn\s+test|gradle\s+test|pytest|vitest|jest|mocha|phpunit)(?![\w./-])/giu
const runnerName=(s:string)=>s.trim().replace(/\s+/gu,' ').toLowerCase()
const SHELL_RECEIPT_CATEGORIES=new Set(['test','build','command'])
function safeArgs(t:{argumentsBrief?:string}):Record<string,unknown>{
 if(!t.argumentsBrief||t.argumentsBrief.length>245)return {}
 try{const v=JSON.parse(t.argumentsBrief);return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}
}
function count(s:string,key:'failed'|'passed'):number|undefined{
 const noun=key==='failed'?'fail':'pass'
 // Positive clausal counters (or an explicit TAP # pass/fail summary) only. A bare exception,
 // TAP case ordinal, "failed to load", collection or initialization complaint is not a total.
 const patterns=[new RegExp('(?:^|[;\\n])\\s*#\\s*'+noun+'\\s+(\\d{1,6})(?=\\s|;|$)','iu'),
  new RegExp('\\b(\\d{1,6})\\s+(?:tests?|assertions?)\\s+'+key+'\\b','iu'),
  new RegExp('(?:tests?|assertions?)\\s+'+key+'\\s*[:=]\\s*(\\d{1,6})','iu'),
  new RegExp('(?:^|[:,;=])\\s*(\\d{1,6})\\s+'+key+'(?=\\s*(?:$|[,;=]|\\bin\\s+\\d))','iu')]
 const hits=new Set<number>()
 for(const re of patterns)for(const m of s.matchAll(new RegExp(re.source,re.flags+'g')))hits.add(Number(m[1]))
 return hits.size===1?[...hits][0]:undefined
}
const checkInfoOption=/(?:^|\s)["']?(?:--?(?:help|version|list(?:tests|-tests)?|collect(?:-only|only)|show(?:config|-config)|dry-run|fixtures|markers)|--co|-h)["']?(?==|\s|$)/iu
const fileSource=String.raw`(?:[A-Za-z\d_.-]+[/\\])*[A-Za-z\d_][A-Za-z\d_.-]*\.[A-Za-z][A-Za-z\d_-]{0,9}\b`
const NO_START=/(?:command not found|not recognized as (?:a|an)(?:n internal)?|is not recognized|spawn\s+[^\n]{1,45}\bENOENT|executable (?:was )?not found|找不到(?:命令|可执行文件)|不是内部或外部命令)/iu
const BEFORE_CASES=/(?:before (?:reporting (?:any )?totals|(?:running|executing) (?:any )?tests?)|no tests? (?:ran|were executed)|(?:collection|initialization|config parsing|argument parsing) (?:error|failed)|collected\s+0\s+(?:test|item)|尚未运行(?:任何)?测试|没有执行(?:任何)?用例)/iu

// These identities are local evidence only. Retain a drive/root, directories and case:
// stripping a prefix from the error argument could turn it into a different object.
const causalPathSource='(?:(?:[A-Za-z]:)?[/\\\\]{1,2})?(?:(?:[A-Za-z\\d_@.+~-]+[/\\\\])*[A-Za-z\\d_@][A-Za-z\\d_@.+~-]*\\.[A-Za-z][A-Za-z\\d_-]{0,15}|(?:[A-Za-z\\d_@.+~-]+[/\\\\])+[A-Za-z\\d_@][A-Za-z\\d_@.+~-]*)'
const causalQuotedPath=String.raw`["'“‘\x60]([^"'“”‘’\x60\r\n,，;；。]{1,160})["'”’\x60]`
function literalCausePath(s:string):boolean{
 return !!s&&s===s.trim()&&!/[\x00-\x1f\x7f<>|?*…]/u.test(s)&&!s.split(/[\\/]/u).some(p=>p==='..')&&
   /^(?:(?:[A-Za-z]:)?[\\/]{1,2})?[\p{L}\p{N}_.@+~ -]+(?:[\\/][\p{L}\p{N}_.@+~ -]+)*$/u.test(s)
}
// Only a diagnostic, not an example/transcript discussing an error, can
// certify an error cause. For untyped stdout, insist on a direct diagnostic
// form; the terminal exit is separate evidence, not proof that any text in
// stdout explained that exit. Bounded brief truncation loses causal context.
const illustrativeDiagnostic=/(?:^|[;\r\n]\s*|(?:\b(?:the|an|one|this|usage)\s+))(?:(?:for\s+)?example|sample|fixture|illustration|demo|hypothetical|expected\s+(?:failure|error|diagnostic|output|exception)|quoted(?:\s+example)?|(?:示例|样例|举例|假设|例子|预期(?:错误|报错|失败)|模拟(?:错误|报错)))(?:\s*(?:error|diagnostic|message|failure|output|exception|says?|shows?|text|错误|报错|回执|信息|内容|为|是|称)){0,3}\s*[:：]|\b(?:example|sample|expected error|expected failure|hypothetical error)\s+(?:says?|shows?|reads?|contains?|was|is)\b/iu
const directDiagnostic=/^\s*(?:(?:error|file\s*not\s*found\s*error|permission\s*error|(?:system|os)error|文件错误|异常)(?:\s*:\s*|\s+))?(?:ENOENT|EACCES|EPERM|FILE_NOT_FOUND|no such (?:file|directory)|(?:file|directory) not found|permission denied|access denied|文件不存在|目录不存在|权限不足|权限被拒)(?=$|[\s:：,，;；\[])/iu

function tiedCauseFiles(s:string,cause:'permission'|'missing-file',directoryOnly=false):string[]{
 const marker=cause==='permission'?'(?:permission denied|access denied|权限不足|权限被拒|EACCES|EPERM)':'(?:no such file(?: or directory)?|no such directory|(?:file|directory) not found|找不到(?:文件|目录)|(?:文件|目录)不存在|ENOENT)'
 const all=new Set<string>()
 const path='(?:'+causalQuotedPath+'|('+causalPathSource+'))'
 const following=new RegExp('^\\s*[:;,，：]?\\s*(?:(?:open|stat|lstat|read|access|unlink|opendir|readdir|scandir)(?:ing)?\\s+)?'+path+'(?=$|[\\s;,，。；:\\)\\]]|\\.(?=\\s|$))','iu')
 const prior=new RegExp('(?:^|[\\s;,，:])'+path+'\\s*[:：]\\s*$','iu')
 for(const m of s.matchAll(new RegExp(marker,'giu'))){
  const i=m.index??0,after=s.slice(i+m[0].length),before=s.slice(0,i)
  const arg=following.exec(after)
  const directory=/(?:no such directory|directory not found|找不到目录|目录不存在)/iu.test(m[0])||
    /^\s*[:;,，：]?\s*(?:opendir|readdir|scandir)(?:ing)?\s+/iu.test(after)
  if(directoryOnly&&!directory)continue
  if(arg){const name=arg[1]??arg[2];if(publicErrorPath(name))all.add(normalized(name));continue}
  // A supplied but malformed/redacted/truncated direct argument is not the
  // earlier test file or stack frame. Never fall back to that nominal subject.
  if(/^\s*[:;,，：]\s*\S/u.test(after)||/^\s*(?:open|stat|lstat|read|access|unlink|["'“‘\x60]|\S+[\\/])/iu.test(after))continue
  const back=prior.exec(before)
  if(back){const name=back[1]??back[2];if(publicErrorPath(name))all.add(normalized(name))}
 }
 return [...all].slice(0,8)
}

/**
 * Read an explicit terminal marker from the LAST non-empty line of the complete
 * runner result. Interior/quoted examples, trailing prose, null and unknown
 * marker shapes never imply a clean exit. Only verified runner marker shapes
 * from DSH 0.3.0-rc.2 are recognized; a bare tool answer has no marker.
 */
export function parseTerminalReceipt(text:string):{terminal:TerminalReceiptKind;terminalMarker:boolean;exitCode?:number|null;timedOut?:boolean;signal?:string;stopped?:boolean;background?:boolean}{
 const none={terminal:'none' as const,terminalMarker:false}
 if(typeof text!=='string'||!text)return none
 const norm=text.replace(/\r\n?/g,'\n').replace(/[\s\u00a0]+$/u,'')
 if(!norm)return none
 const idx=norm.lastIndexOf('\n')
 const last=(idx>=0?norm.slice(idx+1):norm).trim()
 if(!last)return none
 let m=/^\[exit code:\s*(null|-?\d+)\s*\]$/iu.exec(last)
 if(m)return {terminal:'exit-code',terminalMarker:true,exitCode:m[1].toLowerCase()==='null'?null:Number(m[1])}
 m=/^\[Command finished with exit code\s+(null|-?\d+)\s*\]$/iu.exec(last)
 if(m)return {terminal:'persistent-exit',terminalMarker:true,exitCode:m[1].toLowerCase()==='null'?null:Number(m[1])}
 m=/^\[timed out after\s+\d+(?:\.\d+)?\s*ms\]$/iu.exec(last)??/^\[Command timed out or OOM\]$/iu.exec(last)
 if(m)return {terminal:'timeout',terminalMarker:true,timedOut:true}
 m=/^\[(?:shell )?killed by signal:\s*([A-Za-z0-9_+.-]+)\s*\]$/iu.exec(last)
 if(m)return {terminal:'signal',terminalMarker:true,signal:m[1]}
 m=/^\[stopped:\s*([^\]]*)\]$/iu.exec(last)
 if(m)return {terminal:'stopped',terminalMarker:true,stopped:true}
 if(/^\[still running after\s+\d+(?:\.\d+)?\s*ms;\s*moved to background job\s+\S+\]$/iu.test(last)||/^started background job\s+\S+$/iu.test(last))
  return {terminal:'background',terminalMarker:true,background:true}
 return none
}
function testStats(text:string):Pick<ToolCommandReceipt,'failed'|'passed'|'sawFailedCase'|'sawPassedCase'|'beforeCases'>{
 const out:Pick<ToolCommandReceipt,'failed'|'passed'|'sawFailedCase'|'sawPassedCase'|'beforeCases'>={}
 if(BEFORE_CASES.test(text)){out.beforeCases=true;return out}
 const failed=count(text,'failed'),passed=count(text,'passed')
 const caseRow=(ok:boolean)=>new RegExp('(?:^|[;\\n])\\s*'+(ok?'ok':'not ok')+'\\s+\\d+\\s*-\\s*(?![^;\\n]*#\\s*(?:TODO|SKIP)\\b)[^;\\n\\s][^;\\n]*','iu').test(text)
 const failedRow=caseRow(false),passedRow=caseRow(true)
 if(failed!==undefined&&failed>0){out.failed=failed;out.sawFailedCase=true}
 if(passed!==undefined&&passed>0&&!(failed!==undefined&&failed>0)){out.passed=passed;out.sawPassedCase=true}
 if(failedRow)out.sawFailedCase=true
 if(passedRow&&!(failed!==undefined&&failed>0))out.sawPassedCase=true
 return out
}

export interface CaptureReceiptInput {intentCategory:string;toolName?:string;isError?:boolean;text:string;argumentsBrief?:string;errorCode?:string;errorMessage?:string}
/**
 * Called once at the full tool/result ingestion point. Captures only finite local
 * facts (terminal class, exit code, flags and explicit totals) for verified shell
 * tools; never raw output, full commands, credentials or environment data.
 */
export function captureCommandReceipt(input:CaptureReceiptInput):ToolCommandReceipt|undefined{
 if(!SHELL_RECEIPT_CATEGORIES.has(input.intentCategory))return
 const text=typeof input.text==='string'?input.text:''
 const parsed=parseTerminalReceipt(text)
 const rec:ToolCommandReceipt={terminal:parsed.terminal,terminalMarker:parsed.terminalMarker,isError:input.isError}
 if(/^\s*\[(?:(?:command|tool)\s+)?(?:output|stdout|stderr)(?:\s+was)?\s+(?:truncated|clipped)(?:\s+(?:at|after|before|to)\s+[^\]\n]{1,110})?\]\s*$/imu.test(text))rec.outputTruncated=true
 if(parsed.exitCode!==undefined)rec.exitCode=parsed.exitCode
 if(parsed.timedOut)rec.timedOut=true
 if(parsed.signal)rec.signal=parsed.signal
 if(parsed.stopped)rec.stopped=true
 if(parsed.background)rec.background=true
 if(input.isError===true&&NO_START.test(text.slice(0,2048)))rec.noStart=true
  // Structured cancellation evidence is authoritative even when the child
  // process ended with an exit code (e.g. an AbortError surfaced as exit 1).
  const cancelCode=/^(?:ABORTED|ABORTED_BEFORE_DISPATCH|APPROVAL_CANCELLED|CANCELLED|CANCELED|AbortError)$/iu.test(input.errorCode??'')
  // Free-text cancellation cues are read only when no verified exit-code
  // terminal is present. A failed test whose own name contains "cancelled" or
  // "aborted" in an exit-code result is a test failure, never a caller cancel.
  const terminalExit=parsed.terminal==='exit-code'||parsed.terminal==='persistent-exit'
  const cancelText=!terminalExit&&/(?:AbortError|\baborted?\b|APPROVAL_CANCELLED|cancell?ed)/iu.test(`${input.errorCode??''} ${input.errorMessage??''}`)
 if(cancelCode||cancelText)rec.cancelled=true
 const args=safeArgs({argumentsBrief:input.argumentsBrief}),cmd=quoteFree(args.command).trim()
 const m=cmd?runner.exec(cmd):null
 const rest=m?cmd.slice(m[0].length):''
 // Explicit test statistics are only read for a verified test runner command (or a
 // test-classified call whose bounded brief was truncated). Echoing "npm test" in a
 // plain shell command never turns its output into test totals.
 const statsContext=!!m||(!cmd&&input.intentCategory==='test')
 if(statsContext){
  if(checkInfoOption.test(rest))rec.nonExecuting=true
  // Node spec counts require the bound original call + full matching result;
  // a loose display brief, help, or convincing text is not an attestation.
  if(!hasNodeSpecHeader(text))Object.assign(rec,testStats(text))
 }
 return rec
}
function stateFor(rec:ToolCommandReceipt|undefined,isError:boolean|undefined,ended:boolean):CommandReceiptState{
 if(!ended)return 'pending'
 if(rec){
  if(rec.jobFailure===true)return 'failed-protocol'
  if(rec.noStart===true)return 'no-start'
  if(rec.cancelled===true&&rec.terminal==='none')return isError===true?'failed-protocol':'stopped'
  if(rec.terminal==='background')return 'running-background'
  if(rec.terminal==='timeout')return 'timed-out'
  if(rec.terminal==='signal')return 'signalled'
  if(rec.terminal==='stopped')return 'stopped'
  if(rec.terminal==='exit-code'||rec.terminal==='persistent-exit'){
   if(typeof rec.exitCode==='number'){
    if(rec.exitCode===0)return isError===true?'unknown':'exit-zero'
    return 'exit-nonzero'
   }
   return 'unknown'
  }
  if(isError===true)return 'failed-protocol'
  if(isError===false)return 'returned-unknown'
  return 'unknown'
 }
 if(isError===true)return 'failed-protocol'
 if(isError===false)return 'returned-unknown'
 return 'unknown'
}
const FAILURE_STATES:ReadonlySet<CommandReceiptState>=new Set(['exit-nonzero','failed-protocol','no-start','timed-out','signalled','stopped'])
/** Single recovery threshold consumed by the UI ledger and the host evidence route. A non-error tool
 * response is not a terminal command receipt; passing a few assertions is not an exit code. */
export function confirmedOperationReceipt(t:ToolActivity):boolean {
 if(typeof t.endedAt!=='number'||!Number.isFinite(t.endedAt)||t.isError!==false||t.errorCode)return false
 if(t.isStructuredFileEdit)return t.editOutcome==='success'&&!t.isBackground
 if(t.editOutcome==='failed'||t.editOutcome==='partial'||t.editOutcome==='pending'||t.editOutcome==='unknown')return false
 const r=t.commandReceipt
 if(r||SHELL_RECEIPT_CATEGORIES.has(t.intentCategory)){
  if(!r||r.terminalMarker!==true||r.outputTruncated||r.noStart||r.nonExecuting||r.isError||r.signal||r.timedOut||r.cancelled||r.stopped||r.jobFailure||(r.failed??0)>0||r.sawFailedCase)return false
  return stateFor(r,t.isError,true)==='exit-zero'
 }
 return !t.isBackground
}
/** Definite *operation* failure can occur even when the tool protocol reports no transport error. Never infer it from an unfinished, transferred or clipped receipt. */
export function operationFailureOf(t:ToolActivity):OperationFailure|undefined {
 const r=t.commandReceipt
 if(t.endedAt===undefined||!Number.isFinite(t.endedAt)||!r||r.cancelled||r.stopped||r.timedOut||r.signal)return
 // A producer's explicit failed settlement is evidence of job failure only;
 // never report an invented process exit or promote interim test counts.
 if(r.jobFailure===true)return 'job-failed'
 if(r.outputTruncated||r.terminal==='background'||r.noStart||r.nonExecuting)return
 // isBackground is historical and survives settlement. Without a final
 // explicit terminal receipt, interim failed-case logs are not proof that
 // the background operation itself reached its final outcome.
 if(t.isBackground&&!(r.terminalMarker===true&&(r.terminal==='exit-code'||r.terminal==='persistent-exit')&&typeof r.exitCode==='number'&&Number.isFinite(r.exitCode)))return
 if((r.failed??0)>0||r.sawFailedCase)return 'test-failed'
 if(r.terminalMarker&&(r.terminal==='exit-code'||r.terminal==='persistent-exit')&&typeof r.exitCode==='number'&&Number.isFinite(r.exitCode)&&r.exitCode!==0)return 'exit-nonzero'
}
export function isCommandFailureState(s:CommandReceiptState|undefined):boolean{return !!s&&FAILURE_STATES.has(s)}
const EXECUTED_STATES:ReadonlySet<CommandReceiptState>=new Set(['exit-zero','exit-nonzero','timed-out','signalled','stopped'])
/** States that conflict with, or fail to support, a definite "tests passed" claim. */
const TEST_PASS_BLOCKED:ReadonlySet<CommandReceiptState>=new Set(['exit-nonzero','failed-protocol','no-start','timed-out','signalled','stopped','running-background','unknown','returned-unknown'])
function legacyState(s:CommandReceiptState):VerificationReceipt['state']{
 if(s==='pending')return 'pending'
 if(s==='no-start')return 'no-start'
 if(s==='exit-zero')return 'returned'
 return FAILURE_STATES.has(s)?'command-failed':'unknown'
}
/** Bounded per-call receipt projection. Shared with narrative result facts; never raw output. */
export function projectToolReceipt(t:ToolActivity):VerificationReceipt|undefined{
 const shell=SHELL_RECEIPT_CATEGORIES.has(t.intentCategory)
 if(!shell&&!t.commandReceipt)return
 const args=safeArgs(t),cmd=quoteFree(args.command).trim()
 let m=cmd?runner.exec(cmd):null
 let runnerLabel:string,targets:string[]=[],rest=''
 if(m){
  rest=cmd.slice(m[0].length)
  // A description, echoed string, wrapper shell, truncated/combined command, or trailing shell
  // expression is not proof the test runner was invoked. Unknown remains unknown.
  if(/[;&|<>\x60$(){}\r\n…]/u.test(cmd)||/\.{3}$/u.test(cmd))return
  runnerLabel=runnerName(m[1]);targets=[...new Set(fileNames(rest))].slice(0,8)
 }else if(t.intentCategory==='test'){
  runnerLabel='test'
 }else if(shell){
  // Non-test shell commands keep the same command-level receipt; no test totals are inferred.
  runnerLabel='shell'
 }else return
 const rec=t.commandReceipt
 const receipt:VerificationReceipt={runner:runnerLabel,targets,state:'pending',returned:false,commandState:'pending',toolCallId:t.toolCallId,operation:t.intentCategory==='test'?'test':t.intentCategory==='build'?'build':'command',callSeq:t.seq,resultSeq:t.resultSeq,...(m&&checkInfoOption.test(rest)?{nonExecuting:true}:{})}
 const ended=t.endedAt!==undefined&&t.resultSeq!==undefined
 const state=stateFor(rec,t.isError,ended)
 receipt.commandState=state
 receipt.returned=ended
 receipt.state=legacyState(state)
 // `started` requires positive evidence that execution began; a protocol error with
 // no terminal marker may have been rejected before launch and stays unknown.
  if(state==='no-start')receipt.started=false
  else if(state==='exit-zero'||state==='exit-nonzero'||state==='timed-out'||state==='signalled'||state==='stopped'||state==='running-background')receipt.started=true
 if(rec){
  if(rec.exitCode!==undefined)receipt.exitCode=rec.exitCode
  if(rec.timedOut)receipt.timedOut=true
  if(t.isBackground===true||rec.background===true)receipt.wasBackground=true
  if(rec.signal)receipt.signal=rec.signal
  if(rec.stopped)receipt.stopped=true
  if(rec.background)receipt.background=true
  if(rec.cancelled)receipt.cancelled=true
  if(rec.jobFailure)receipt.jobFailure=true
  if(rec.terminalMarker)receipt.terminalMarker=true
  if(rec.nonExecuting)receipt.nonExecuting=true
  if(rec.failed!==undefined)receipt.failed=rec.failed
  if(rec.passed!==undefined)receipt.passed=rec.passed
  if(rec.sawFailedCase)receipt.sawFailedCase=true
  if(rec.sawPassedCase)receipt.sawPassedCase=true
 }else if(ended){
  // Legacy/hand-built ToolActivity without captured facts: re-read only the bounded brief
  // with the same tail rules; never assume a markerless success is exit 0.
  const parsed=parseTerminalReceipt(quoteFree(t.resultBrief))
  if(parsed.exitCode!==undefined)receipt.exitCode=parsed.exitCode
  if(parsed.terminalMarker)receipt.terminalMarker=true
  if(parsed.timedOut)receipt.timedOut=true
  if(parsed.signal)receipt.signal=parsed.signal
  if(parsed.stopped)receipt.stopped=true
  if(parsed.background)receipt.background=true
  if(/^(?:ABORTED|ABORTED_BEFORE_DISPATCH|APPROVAL_CANCELLED|CANCELLED|CANCELED)$/iu.test(quoteFree(t.errorCode))||/AbortError|\baborted?\b/iu.test(`${quoteFree(t.errorMessage)} ${quoteFree(t.resultBrief)}`))receipt.cancelled=true
  if(t.intentCategory==='test'&&!receipt.nonExecuting){
   const st=testStats(quoteFree(t.resultBrief))
   if(st.failed!==undefined)receipt.failed=st.failed
   if(st.passed!==undefined)receipt.passed=st.passed
   if(st.sawFailedCase)receipt.sawFailedCase=true
   if(st.sawPassedCase)receipt.sawPassedCase=true
  }
 }
 const body=quoteFree(t.resultBrief)
 const illustrative=illustrativeDiagnostic.test(body)
 if(state==='no-start'){if(!illustrative)receipt.cause='missing-command';return receipt}
 if(!illustrative&&t.isError===true&&rec?.noStart!==true&&NO_START.test(body)){receipt.state='no-start';receipt.commandState='no-start';receipt.started=false;receipt.cause='missing-command';return receipt}
 const missing=tiedCauseFiles(body,'missing-file'),permission=tiedCauseFiles(body,'permission')
 const code=quoteFree(t.errorCode),missingCode=/^(?:ENOENT|FILE_NOT_FOUND)$/iu.test(code),deniedCode=/^(?:EACCES|EPERM)$/iu.test(code)
 // A nonzero exit is not itself a diagnosis. Only a failure with an explicit,
 // non-conflicting error from this call can name its reason or its affected path.
 // Quoted examples, clipped diagnostics and unsettled jobs are not a source.
 const conflicting=(missingCode||/\bENOENT\b|no such (?:file|directory)|(?:file|directory) not found|找不到(?:文件|目录)/iu.test(body))&&
   (deniedCode||/\b(?:EACCES|EPERM)\b|permission denied|access denied|权限不足|权限被拒/iu.test(body))
 const typedProtocol=t.isError===true&&(missingCode||deniedCode)
 const contentPrinter=!m&&/(?:^|[;&|\s])(?:echo|printf|write-output|write-host|cat|type|get-content|head|tail)(?=\s|$)/iu.test(cmd)
 const canBind=!conflicting&&ended&&!rec?.outputTruncated&&!receipt.cancelled&&!receipt.background&&!illustrative&&
   !/(?:…|\.\.\.)\s*$/u.test(body)&&(typedProtocol||!contentPrinter&&directDiagnostic.test(body))&&
   (state==='failed-protocol'||state==='exit-nonzero')
 if(canBind&&missing.length&&!permission.length&&!deniedCode&&
    (missingCode||t.isError===true&&/no such (?:file|directory)|(?:file|directory) not found|找不到(?:文件|目录)|文件不存在/iu.test(body)||/\bENOENT\b[^;\n]{0,32}\bno such (?:file|directory)/iu.test(body))){receipt.cause='missing-file';receipt.causeTargets=missing}
 if(canBind&&!missing.length&&!missingCode&&
    (deniedCode||t.isError===true&&/permission denied|access denied|权限不足|权限被拒/iu.test(body)||/\b(?:EACCES|EPERM)\b[^;\n]{0,32}\b(?:permission|access) denied/iu.test(body))){receipt.cause='permission';receipt.causeTargets=permission}
 if(receipt.cause){
  if(receipt.cause==='permission'||receipt.cause==='missing-file'){
   const dirs=tiedCauseFiles(body,receipt.cause,true).filter(n=>(receipt.causeTargets??[]).includes(n))
   if(dirs.length)receipt.causeDirectoryTargets=dirs
  }
  const directCode=fileCode(code),inText=[...new Set([...body.matchAll(/\b(ENOENT|FILE_NOT_FOUND|EACCES|EPERM)\b/giu)].map(m=>fileCode(m[1])))]
  const evidenced=directCode??(inText.length===1?inText[0]:undefined)
  if(evidenced)receipt.causeCode=evidenced
 }
 return receipt
}
const checkedReadTools=new Set(['read','read_file','ops_inspect_local_file','read_image'])
function fileCode(s:string):FileDiagnosticCode|undefined{
 const v=s.toUpperCase()
 return v==='ENOENT'||v==='FILE_NOT_FOUND'||v==='EACCES'||v==='EPERM'?v:undefined
}
function publicErrorPath(s:string|undefined):s is string{
 return !!s&&s.length<=160&&literalCausePath(s)&&!isPrivateTargetPath(s)&&!containsPrivateTargetText(s)&&!containsPrivatePlaceholder(s)
}
function projectFileError(t:ToolActivity):FileErrorReceipt|undefined{
 if(t.intentCategory!=='read'||!checkedReadTools.has(t.toolName.toLowerCase())||t.isError!==true||
    !Number.isFinite(t.endedAt)||!Number.isFinite(t.seq)||!Number.isFinite(t.resultSeq)||t.resultSeq!<t.seq||t.isBackground||!t.toolCallId)return
 const body=quoteFree(t.resultBrief),code=fileCode(quoteFree(t.errorCode)),typed=code==='ENOENT'||code==='FILE_NOT_FOUND'?'missing-file':code?'permission':undefined
 // A generic ToolError or a word inside stdout is not a structured file read error.
 if(!typed)return
 const fact:FileErrorReceipt={toolCallId:t.toolCallId,callSeq:t.seq,resultSeq:t.resultSeq!,returned:true,cause:typed,code,causeTargets:[]}
 const target=publicErrorPath(t.targetPath)?normalized(t.targetPath):undefined
 if(target)fact.target=target
 if(!body||containsPrivateTargetText(body)||containsPrivatePlaceholder(body)||/\[(?:已隐去|REDACTED|本机路径)\]|…/iu.test(body))return fact
 const conflict=typed==='permission'?/no such file|file not found|\bENOENT\b|文件不存在/iu:/access denied|permission denied|\bEACCES\b|\bEPERM\b|权限不足|权限被拒/iu
 if(conflict.test(body)||illustrativeDiagnostic.test(body))return
 const direct=tiedCauseFiles(body,typed).filter(publicErrorPath)
 // The issued read is the nominal subject, not necessarily the object that
 // caused it. Where a lower-level error names a different file, keep both roles.
 // Attach the nominal object as the affected one ONLY for an unqualified direct
 // single-file denial/not-found, never for a stack, redacted or unrelated text.
 const bare=typed==='permission'?
   /^(?:(?:EACCES|EPERM)\s*[:：]?\s*)?(?:permission denied|access denied|权限不足|权限被拒(?:绝)?)?[.。]?$/iu:
   /^(?:(?:ENOENT|FILE_NOT_FOUND)\s*[:：]?\s*)?(?:no such file(?: or directory)?|file not found|文件不存在|找不到文件)?[.。]?$/iu
 fact.causeTargets=direct.length?direct:target&&bare.test(body.trim())?[target]:[]
 const dirs=tiedCauseFiles(body,typed,true).filter(n=>fact.causeTargets.includes(n))
 if(dirs.length)fact.causeDirectoryTargets=dirs
 return fact
}

function failedOperation(t:ToolActivity,r:VerificationReceipt|undefined):FailedOperationReceipt|undefined{
 if(!t.toolCallId||!Number.isFinite(t.seq)||!Number.isFinite(t.resultSeq)||!Number.isFinite(t.endedAt)||t.resultSeq!<t.seq)return
 const rec=t.commandReceipt,code=quoteFree(t.errorCode),approval=t.approval
 if(approval?.pending||approval?.states?.some(s=>s==='rejected'||s==='cancelled'||s==='unavailable'||s==='conflict')||
    /^(?:ABORTED(?:_BEFORE_DISPATCH)?|ABORTERROR|APPROVAL_(?:CANCELLED|REQUIRED|REJECTED|DENIED|UNAVAILABLE)|CANCELLED|CANCELED)$/iu.test(code)||
    rec?.cancelled||rec?.stopped||/\b(?:AbortError|ABORTED_BEFORE_DISPATCH|APPROVAL_CANCELLED)\b/iu.test(quoteFree(t.errorMessage)))return
 const settled=t.isBackground||rec?.background
 if(settled&&!(rec&&Number.isSafeInteger(rec.settledSeq)&&rec.settledSeq!>=t.resultSeq!&&(operationFailureOf(t)||rec.noStart)))return
 if(t.intentCategory==='ask_user')return
 let proof:FailedOperationReceipt['proof']|undefined,partial=false
 let targets:string[]=[]
 if(t.isStructuredFileEdit||t.intentCategory==='edit'){
  // A legacy contradictory (pending + ended) record does not establish an edit outcome.
  if(t.editOutcome==='pending')return
  const failures=(t.failedEditedPaths??[]).filter(publicErrorPath)
  // Partial includes unconfirmed paths; only an explicitly failed path or a
  // named failure in the reducer licenses reporting an actual failure.
  if(t.editOutcome==='partial'){
   if(!(t.failedEditedPaths?.length))return
   proof='edit-failure';partial=true;targets=failures
  }else if(t.editOutcome==='failed'){
   proof='edit-failure';targets=failures
  }else if(t.isError===true&&t.editOutcome!=='success'){
   proof='tool-error';targets=failures
  }
 }else if(SHELL_RECEIPT_CATEGORIES.has(t.intentCategory)){
  if(r&&((isCommandFailureState(r.commandState)&&!r.cancelled&&!r.stopped)||!r.nonExecuting&&(r.sawFailedCase||(r.failed??0)>0))){proof='command-failure';targets=r.targets.filter(publicErrorPath)}
 }else if(t.isError===true){
  proof='tool-error';if(publicErrorPath(t.targetPath))targets=[t.targetPath]
 }
 if(!proof)return
 targets=[...new Set(targets.map(normalized))].slice(0,16)
 const f:FailedOperationReceipt={kind:t.intentCategory,toolCallId:t.toolCallId,callSeq:t.seq,resultSeq:t.resultSeq!,returned:true,targets,proof}
 if(targets.length===1)f.target=targets[0]
 if(partial)f.partial=true
 // This is the opaque structured code already present on this public operation,
 // not free-text output, nor an inferred reason.
 if(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(code)&&!containsPrivateTargetText(code))f.errorCode=code
 return f
}

const textualReadTools=new Set(['read','read_file','ops_inspect_local_file'])
function projectPublicReadSource(t:ToolActivity):PublicReadSourceReceipt|undefined{
 if(t.intentCategory!=='read'||!textualReadTools.has(t.toolName.toLowerCase())||!t.toolCallId||!t.sessionId||!t.turnId||!t.stepId||!t.unitId||
   !Number.isSafeInteger(t.seq)||!Number.isSafeInteger(t.resultSeq)||t.resultSeq!<=t.seq||t.isBackground||
   !confirmedOperationReceipt(t)||t.approval?.pending||
   t.approval?.states?.some(s=>s==='rejected'||s==='cancelled'||s==='unavailable'||s==='conflict'))return
 if(!publicErrorPath(t.targetPath))return
 const target=normalized(t.targetPath)
 if(/^(?:[A-Za-z]:|\/|\.\.(?:\/|$))/u.test(target)||target.split('/').some(p=>p==='..'||!p))return
 // Use the existing redacted public result brief only. Never reopen a file,
 // re-read raw output, or infer content from a read command/name/user goal.
 // sanitizeBrief marks a clipped result with …; reject it wholesale, rather
 // than extracting a tempting affirmative fragment from incomplete evidence.
 const statement=safeSemanticText(t.resultBrief,144)
 if(!statement||statement!==t.resultBrief?.trim()||containsPrivateTargetText(statement)||containsPrivatePlaceholder(statement)||
    /(?:…|\.\.\.|\[(?:已隐去|已隐藏|REDACTED|本机路径|邮箱|链接|长标识|(?:output|stdout|stderr) (?:truncated|clipped))\])/iu.test(statement))return
 return {toolCallId:t.toolCallId,callSeq:t.seq,resultSeq:t.resultSeq!,returned:true,target,statement}
}

export function projectReceiptFacts(tools:readonly ToolActivity[],unresolved:readonly {kind:string;errorToolCallId?:string;recovered:boolean;evidenceToolCallIds?:string[];target?:string}[]):ReceiptFacts{
 const reads=tools.filter(t=>t.intentCategory==='read'&&checkedReadTools.has(t.toolName.toLowerCase()))
 const publicReadSources=reads.map(projectPublicReadSource).filter((r):r is PublicReadSourceReceipt=>!!r).slice(-16)
 const fileErrors=reads.map(projectFileError).filter((x):x is FileErrorReceipt=>!!x).slice(-32)
 for(const r of fileErrors){
  if(!r.target)continue
  const same=reads.filter(t=>publicErrorPath(t.targetPath)&&normalized(t.targetPath)===r.target)
  const before=same.filter(t=>t.seq<r.callSeq)
  if(same.filter(t=>t.seq===r.callSeq).length===1&&before.every(t=>Number.isFinite(t.resultSeq)&&t.resultSeq!<r.callSeq)){
   r.targetOrdinal=before.length+1
   const last=before.sort((a,b)=>b.seq-a.seq)[0],prev=last&&projectFileError(last)
   if(prev?.code)r.priorCode=prev.code
  }
 }
 const projected=tools.map(t=>({t,check:projectToolReceipt(t)}))
 const checks=projected.map(v=>v.check).filter((v):v is VerificationReceipt=>!!v).slice(-32)
 const failedOperations=projected.map(({t,check})=>failedOperation(t,check)).filter((r):r is FailedOperationReceipt=>!!r).slice(-32)
 const failed=new Map<string,ToolActivity>(),retryFailures=new Set<string>()
 for(const t of tools){const args=safeArgs(t);const prior=[args.retryOf,args.retryOfToolCallId,args.retriedFrom,args.originalToolCallId].find(v=>typeof v==='string')
  const old=typeof prior==='string'?failed.get(prior):undefined
  if(old&&t.isError===true&&t.resultSeq!==undefined&&old.resultSeq!==undefined&&old.resultSeq<t.seq&&old.toolName===t.toolName&&old.targetPath&&t.targetPath&&normalized(old.targetPath)===normalized(t.targetPath))retryFailures.add(normalized(t.targetPath))
  if(t.isError===true&&t.resultSeq!==undefined)failed.set(t.toolCallId,t)
 }
 const unresolvedReads=new Set<string>(),recoveredTargets=new Set<string>()
 for(const x of unresolved){
  const t=x.errorToolCallId?failed.get(x.errorToolCallId):undefined
  if(!x.recovered&&t?.intentCategory==='read'&&t.targetPath)unresolvedReads.add(normalized(t.targetPath))
  if(x.recovered&&x.evidenceToolCallIds?.length){const target=x.kind==='failed_edit'?x.target:t?.targetPath??x.target
   if(target&&x.evidenceToolCallIds.some(id=>tools.some(c=>c.toolCallId===id&&c.resultSeq!==undefined&&c.isError===false)))recoveredTargets.add(normalized(target))
  }
 }
 const byCallId=new Map(checks.map(c=>[c.toolCallId,c]))
 let executed=false,completedSuccessfully=false,cancelled=false,cuaExecuted=false,cuaCompleted=false,cuaCancelled=false
 const BLOCKED=new Set(['exit-nonzero','failed-protocol','no-start','timed-out','signalled','stopped','running-background','unknown'])
 for(const t of tools){
  const c=t.toolCallId?byCallId.get(t.toolCallId):undefined
  const cua=/^cua_run_code$/iu.test(t.toolName)
  if(c){
   const ran=c.started===true||c.sawPassedCase===true||c.sawFailedCase===true
   const ok=c.commandState==='exit-zero'||(c.sawPassedCase===true&&!(c.failed&&c.failed>0)&&c.sawFailedCase!==true&&!BLOCKED.has(c.commandState))
   if(ran)executed=true
   if(ok)completedSuccessfully=true
   if(cua){if(ran)cuaExecuted=true;if(ok)cuaCompleted=true;if(c.cancelled||c.commandState==='stopped')cuaCancelled=true}
   if(c.cancelled||c.commandState==='stopped')cancelled=true
  }else if(cua){
   const cancel=/^(?:ABORTED|ABORTED_BEFORE_DISPATCH|APPROVAL_CANCELLED)$/iu.test(t.errorCode??'')||/AbortError|\baborted?\b/iu.test(`${t.errorMessage??''} ${t.resultBrief??''}`)
   if(cancel){cuaCancelled=true;cancelled=true}
  }
 }
 const searchObservation=tools.length>0&&tools.every(t=>t.intentCategory==='search')
  ?tools.every(t=>t.isError===false&&t.resultSeq!==undefined&&t.searchReceipt?.noMatch===true)?'empty' as const
  :tools.some(t=>t.isError===false&&t.resultSeq!==undefined&&!!t.searchReceipt?.locations.length)?'positions' as const:'unknown' as const:undefined
 return {...(searchObservation?{searchObservation}:{}),checks,fileErrors,failedOperations,publicReadSources,recoveredTargets:[...recoveredTargets].slice(-24),retryFailures:[...retryFailures].slice(-24),unresolvedReads:[...unresolvedReads].slice(-24),executed,completedSuccessfully,cancelled,cuaExecuted,cuaCompleted,cuaCancelled}
}
export function mergeReceiptFacts(v:readonly ReceiptFacts[]):ReceiptFacts{
 const searchObservation=v.length>0&&v.every(f=>f.searchObservation!==undefined)
   ?v.every(f=>f.searchObservation==='empty')?'empty' as const:v.some(f=>f.searchObservation==='positions')?'positions' as const:'unknown' as const:undefined
 return {...(searchObservation?{searchObservation}:{}),checks:v.flatMap(x=>x.checks??[]).slice(-64),fileErrors:v.flatMap(x=>x.fileErrors??[]).slice(-64),failedOperations:v.flatMap(x=>x.failedOperations??[]).slice(-64),publicReadSources:v.flatMap(x=>x.publicReadSources??[]).slice(-32),recoveredTargets:[...new Set(v.flatMap(x=>x.recoveredTargets??[]))].slice(-48),retryFailures:[...new Set(v.flatMap(x=>x.retryFailures??[]))].slice(-48),unresolvedReads:[...new Set(v.flatMap(x=>x.unresolvedReads??[]))].slice(-48),executed:v.some(x=>x.executed===true),completedSuccessfully:v.some(x=>x.completedSuccessfully===true),cancelled:v.some(x=>x.cancelled===true),cuaExecuted:v.some(x=>x.cuaExecuted===true),cuaCompleted:v.some(x=>x.cuaCompleted===true),cuaCancelled:v.some(x=>x.cuaCancelled===true)}
}
const subject=/(?:单元测试|回归测试|自动化测试|断言|用例|测试(?:用例|命令|进程|工具|断言)?|验证(?:步骤|阶段|命令)?|校验(?:阶段)?|验收(?:测试)?|核验|命令(?:行)?|\btests?\b|\btest (?:suite|runner|command)\b|\bvalidation\b|\bassertions?\b)/iu
const failedState=/(?:未能完成|无法完成|没有通过|未通过|没通过|不通过|中断|终止|失败|未跑通|报错|出错|\b(?:failed|failing|interrupted|aborted|errors?)\b)/iu
const passedState=/(?:通过|成功|全绿|全过|\b(?:passed|succeeded|green)\b)/iu
const notKnown=/(?:尚未证实|尚未确认|未得到证实|未证实|未见|尚未看到|尚无|没有(?:看到|发现|任何)?(?:回执|证据|结果|记录|信息)?(?:能|可以)?(?:表明|显示|证明)?|不能(?:说明|确认|证明)|无法(?:证实|判断|确认|证明)|不(?:代表|意味着|等于|能断定)|待(?:确认|核实|验证)|是否|假如|如果|若|避免|防止|\b(?:no evidence|not known|no record|whether|if|would|might|without)\b)[\s\S]{0,28}$/iu
const mentionsAll=/(?:所有|全部|全套|每一|全数|都已|均已|全绿|\ball\b|\bevery\b)/iu
const nameMatch=(a:string,b:string)=>normalized(a)===normalized(b)||!normalized(a).includes('/')&&normalized(b).split('/').at(-1)===normalized(a)
const checkedFiles=(q:string,receipts:VerificationReceipt[])=>fileNames(q).every(needed=>receipts.some(r=>[...r.targets,...(r.causeTargets??[])].some(p=>nameMatch(needed,p))))
// "原因/因素/因此/因而/因果/因素" are nouns or conjunctions, not a causal link;
// "因为/由于/缘于/导致/造成/因缓存" remain causal claims and stay fail-closed.
const predCause=/(?<!原)因(?!素|此|而|果)|因为|由于|缘于|导致|造成|\bbecause\b|\bdue to\b/iu
const missingWords=/文件缺失|缺少文件|文件不存在|缺失|不存在|找不到文件|missing file|no such file|file not found/iu
const permissionWords=/权限(?:不足|错误|被拒)|permission denied|EACCES/iu
function causeObjects(q:string):string[]{
 // Restrict to the cause phrase. Other tokens may be legitimate targets of the test command.
 let fragment=q
 const leading=/(?:由于|因为|缘于|因(?!此)|\bbecause(?: of)?\b|\bdue to\b)/iu.exec(q)
 const resulting=/(?:所?导致|所?造成|而(?:中断|失败|终止)|\bcaused\b)/iu.exec(q)
 if(leading)fragment=q.slice(leading.index+leading[0].length).split(/[,，;；]|导致|造成|而(?:中断|失败|终止)/iu)[0]
 else if(resulting)fragment=q.slice(0,resulting.index)
 return fileNames(fragment)
}
// A witness is a single returned failing tool call, not "something failed in this
// turn". Keys are local to this checks array, including distinct no-ID legacy calls.
// Never serialize them or expose text/arguments. Treat an unrecognized wording as
// unproven, not as a match because it happens to contain a known error or exit code.
type ReceiptCause=NonNullable<VerificationReceipt['cause']>
type CauseRequirement={type:ReceiptCause;names:string[];directory:boolean}
const pathSlot='⟦\\d+⟧'
const fileNoun='(?:文件|路径|对象|项|目标)'
const copula='(?:是|为|为：|为:|[:：=])?'
// The grammatical relation is either a diagnostic on a named object or an
// explicit naming of the failed object. Recognize both active and passive
// orders, independent of a known exit code or explanatory connective.
const missingObjectVerb='(?:缺失|缺少|没有找到|未能找到|没找到|未找到|找不到|不存在)'
const deniedObjectVerb='(?:权限(?:不足|受限|被拒(?:绝)?)|访问\\s*(?:被|遭)拒(?:绝)?|受限|(?:被|遭)拒(?:绝)?(?:访问)?|未(?:被|获|得到)?准许访问|未获准访问|未被允许访问|没有(?:获得|得到|取得)(?:访问)?权限|无权访问)'
const targetWords='(?:文件|路径|对象|项|目录|目标|档案)'
const objectList=pathSlot+'(?:\\s*(?:和|与|及|以及|、|and)\\s*'+pathSlot+')*'
const cnObjectForms=(verb:string)=>new RegExp(
 '(?:'+verb+')(?:的)?(?:'+targetWords+')?\\s*(?:是|为|[:：=])\\s*'+objectList+
 '|(?:'+targetWords+'\\s*)?'+objectList+'\\s*(?:所指的|的)?\\s*(?:'+targetWords+'\\s*)?(?:'+verb+')'+
 '|(?:'+verb+')\\s*(?:'+targetWords+'\\s*)?'+objectList,'iu')
const englishDeniedObject=new RegExp(
 '(?:access|permission)\\s+to\\s+'+objectList+'\\s+(?:was|is|were|has been)\\s+denied'+
 '|(?:the\\s+)?(?:denied|inaccessible)\\s+(?:file|path|item|object|directory|target)\\s+(?:is|was|were|named)\\s+'+objectList+
 '|(?:the\\s+)?(?:file|path|directory|target)\\s+'+objectList+'\\s+(?:was denied(?: access)?|could not be accessed|was inaccessible)'+
 '|'+objectList+'\\s+(?:was|is|were)\\s+(?:inaccessible|denied(?: access)?)','iu')
const englishMissingObject=new RegExp(
 '(?:the\\s+)?(?:missing|not found)\\s+(?:file|path|item|object|directory|target)\\s+(?:is|was|were|named)\\s+'+objectList+
 '|(?:the\\s+)?(?:file|path|directory|target)\\s+'+objectList+'\\s+(?:was not found|could not be found|was missing)'+
 '|'+objectList+'\\s+(?:was|is|were)\\s+(?:missing|not found)','iu')
// A recognition predicate used by the quality gate. This is deliberately
// broader than the accepted proof grammar: an unparseable/collective claimed
// diagnostic still needs evidence and must not become unchecked free prose.
export function receiptObjectAssertion(text:string):boolean{
 if(typeof text!=='string'||!text||text.length>8192)return false
 const diagnostic=new RegExp(missingObjectVerb+'|'+deniedObjectVerb+'|\\b(?:ENOENT|EACCES|EPERM|missing|not found|could not be (?:found|accessed)|inaccessible|denied(?: access)?|access denied|permission denied)\\b','iu').test(text)
 if(!diagnostic)return false
 // Explicit object / predicate families, not any arbitrary use of a negative.
 const path=new RegExp(causalPathSource,'u').test(text)||new RegExp(causalQuotedPath,'u').test(text)
 const objectNoun=/(?:文件|目录|路径|目标|对象|档案|\b(?:file|directory|folder|path|target|item|object)\b)/iu.test(text)
 const topicalized=/(?:被|遭)拒(?:绝)?(?:访问)?的(?:是|为)|未获准访问的(?:是|为)|未被允许访问的(?:是|为)|(?:缺失|缺少|没找到|未找到|找不到)的(?:是|为)/u.test(text)
 return path||objectNoun||topicalized
}

const causeAtoms:readonly [ReceiptCause,RegExp][]=[
 ['permission',cnObjectForms(deniedObjectVerb)],
 ['permission',englishDeniedObject],
 ['missing-file',cnObjectForms(missingObjectVerb)],
 ['missing-file',englishMissingObject],
 ['missing-file',new RegExp('(?:缺失|缺少|未找到|找不到|不存在)(?:的)?'+fileNoun+'\\s*'+copula+'\\s*'+pathSlot+'|'+fileNoun+'\\s*'+pathSlot+'\\s*(?:缺失|缺少|未找到|找不到|不存在)|'+pathSlot+'\\s*(?:所指的)?(?:文件)?(?:缺失|缺少|未找到|找不到|不存在)|(?:缺少|缺失|找不到|未找到)\\s*'+pathSlot,'iu')],
 ['permission',new RegExp('(?:权限不足|权限受限|权限被拒(?:绝)?|访问受限|访问被拒(?:绝)?|被拒(?:绝)?(?:访问)?)(?:的)?'+fileNoun+'\\s*'+copula+'\\s*'+pathSlot+'|(?:文件\\s*)?'+pathSlot+'\\s*(?:的)?(?:访问)?权限(?:不足|受限|错误|被拒(?:绝)?)|(?:访问\\s*)?'+pathSlot+'\\s*(?:时)?(?:访问)?被拒(?:绝)?','iu')],
 ['missing-file',new RegExp('(?:the\\s+)?missing\\s+(?:file|path|item)\\s*(?:(?:is|was)\\s+|[:=]\\s*)?'+pathSlot+'|'+pathSlot+'\\s+(?:is|was)\\s+(?:missing|not found)|(?:no such file(?: or directory)?|file not found|ENOENT)\\s*[:;,]?\\s*(?:open\\s+)?'+pathSlot,'iu')],
 ['permission',new RegExp('(?:permission denied|access denied|EACCES|EPERM)\\s*(?:(?:for|to|on|open)\\s+|[:;,]\\s*)?'+pathSlot+'|'+pathSlot+'\\s*[:,:]?\\s*(?:access|permission)\\s+(?:was\\s+)?denied','iu')],
 ['permission',new RegExp('(?:受限|被拒)(?:的)?'+fileNoun+'\\s*'+copula+'\\s*'+pathSlot+'|(?:被拒绝(?:访问)?|权限不足)(?:的)?(?:是|为)\\s*'+pathSlot,'iu')],
 ['missing-file',/(?:(?:文件|目录)(?:的)?(?:缺失|不存在|未找到)|缺(?:少|失)(?:文件|目录)|(?:没有找到|未能找到|没找到|找不到|未找到)(?:文件|目录)|\b(?:ENOENT|file not found|no such file(?: or directory)?|(?:a |the )?missing (?:file|directory))\b)/iu],
 ['permission',/(?:权限(?:不足|受限|错误|被拒(?:绝)?)|(?:访问|操作)被拒(?:绝)?|\b(?:permission denied|access denied|EACCES|EPERM)\b)/iu],
 ['missing-command',/(?:命令不存在|找不到命令|未找到(?:该)?命令|可执行文件不存在|\b(?:command not found|missing executable|executable not found)\b)/iu],
]
const whyActor='(?:(?:本(?:次|轮)|这(?:次|条|一)?|此次|当前|该(?:次|条|项)?|the)?\\s*(?:ℛ\\s*)?(?:(?:单元测试|回归测试|测试|验证|校验|检查|构建|编译)(?:阶段|过程|流程|步骤|命令|工具|进程|调用)?|命令(?:行|调用|进程)?|(?:核对|核验|验收)(?:(?:目录|文件|路径)的)?(?:阶段|过程|流程|步骤|命令|工具|进程|调用)|验证器|(?:读取|查看)(?:文件|图片)?|访问文件|(?:file\\s+)?read(?:ing)?|test(?:ing)?(?:\\s+(?:command|runner|process|stage))?|validation(?:\\s+(?:stage|step|command))?|build(?:\\s+command)?|command|runner|process|ℛ)(?:\\s*(?:检查|校验|核对|运行|测试|执行|验证|处理|for|on|checking|running)?\\s*'+pathSlot+'\\s*(?:时|期间)?)?)'
const whyFailed='(?:(?:(?:已(?:经)?|实际|运行|执行|启动|被|意外|\\s+was)\\s*)*(?:失败|中断|终止|未能完成|无法完成|无法启动|未启动|报错|出错|failed|interrupted|aborted|stopped))'
const whyFailure='(?:(?:本次|这次|此次|该|这条|该次|the)?\\s*(?:失败|中断|报错|错误|故障|failure|error))'
const whyLink='(?:(?:是|系)?(?:因(?:为)?|由于)|缘于|源[于自]|归因于|because(?:\\s+of)?|due\\s+to|(?:was\\s+)?caused\\s+by)'
const whyResult='(?:而|因此|故|从而|导致|造成|引起|使得?|所以|caused|interrupted|led\\s+to)'
const shape=(s:string)=>new RegExp('^(?:'+s+')$','iu')
const causeShapes=[
 shape('(?:报错|错误码|错误代码|错误类型|返回|返回了)(?:(?:是|为|[:：])\\s*)?\\s*¤'),
 shape('(?:'+whyLink+'\\s*)?¤'),shape(whyActor+'\\s*'+whyLink+'\\s*¤\\s*(?:而\\s*)?'+whyFailed),
 shape(whyActor+'\\s*'+whyFailed+'\\s*'+whyLink+'\\s*¤'),shape(whyFailure+'\\s*'+whyLink+'\\s*¤'),
 shape('(?:'+whyLink+'\\s*)?¤\\s*(?:'+whyResult+'\\s*)?'+whyActor+'\\s*'+whyFailed),
 shape('(?:'+whyLink+'\\s*)?¤\\s*'+whyResult+'\\s*(?:'+whyFailure+'|'+whyActor+'\\s*'+whyFailed+')'),
 shape('(?:'+whyActor+'\\s*)?'+whyFailed+'\\s*(?:的)?(?:直接)?(?:原因|根因|根源)(?:是|为|在于|[:：])\\s*¤'),
 shape('(?:'+whyFailure+'\\s*)?(?:的)?(?:直接)?(?:原因|根因|根源)(?:是|为|在于|[:：])\\s*¤'),
 shape('¤\\s*(?:是|为)(?:'+whyFailure+'\\s*)?(?:的)?(?:原因|根因|根源)'),
 shape(whyActor+'\\s*(?:(?:仍(?:然)?|再次|已)?(?:报告|返回|报出|报错)|reported|returned)\\s*[:：]?\\s*¤'),
]
const failedActor=shape('(?:'+whyResult+'\\s*)?'+whyActor+'\\s*'+whyFailed)
const exitActor=shape('(?:'+whyActor+'\\s*)?(?:的)?(?:退出码|退出状态|退出代码|返回码|exit\\s*(?:code|status)|return\\s*code)\\s*(?:为|是|[:：=])?\\s*(?:-?\\d{1,3}|[零一二两三四五六七八九十])')
const causeIndex=(r:VerificationReceipt,i:number)=>JSON.stringify([i,r.toolCallId??null,r.callSeq??null,r.resultSeq??null])
const scopedPath=(needed:string,actual:readonly string[],universe:readonly string[]):boolean=>{
 const n=normalized(needed)
 if(n.includes('/')||n.includes(':'))return actual.some(v=>normalized(v)===n)
 const same=new Set(universe.map(normalized).filter(v=>v.split('/').at(-1)===n))
 return same.size===1&&actual.some(v=>same.has(normalized(v)))
}
/** Affirmative typed explanations only. Every predicate (runner/operation, nominal
 * target, cause, cause object, exit code) must match one and the same receipt. Splitting
 * a field at commas or periods must intersect returned keys, not union witnesses. */
export function receiptCauseWitnesses(claim:string,facts:ReceiptFacts):readonly string[]{
 const checks=facts.checks??[],files=facts.fileErrors??[]
 if((!checks.length&&!files.length)||typeof claim!=='string'||!claim||claim.length>8192||/[⟦⟧¤ℛ]/u.test(claim))return []
 const paths:string[]=[],runners:string[]=[],needed:CauseRequirement[]=[],nominal:string[]=[],codes:number[]=[]
 const osCodes:FileDiagnosticCode[]=[],ordinals:number[]=[]
 let testAction=false,verifyAction=false,buildAction=false,commandAction=false,readAction=false,repeatRead=false
 const quotedPath=new RegExp(causalQuotedPath+'|('+causalPathSource+')','gu')
 const slot=(s:string)=>{paths.push(normalized(s));return '⟦'+(paths.length-1)+'⟧'}
 const readSlots=(s:string)=>[...s.matchAll(/⟦(\d+)⟧/gu)].map(m=>paths[Number(m[1])])
 // Quotes are punctuation, not authority. Outer quotes around an entire clause
 // are removed before literal path quoting (which preserves spaces and roots).
 const dequote=(q:string)=>q.trim().replace(/^(["'“‘「『\x60])([\s\S]+)(["'”’」』\x60])$/u,'$2').trim()
 for(const sentence of claim.trim().split(/[。；;!！?？\r\n]+|\.(?=\s|$)/u)){
  for(const raw of dequote(sentence).split(/[,，]/u)){
   let s=dequote(raw).trim()
   if(!s)continue
   const ordinal=/^(?:第\s*([1-9]\d?|[一二两三四五六七八九十])\s*次|首次)(?=读取|查看文件|查看图片)/u.exec(s)
   if(ordinal){ordinals.push(ordinal[1]?(Number(ordinal[1])||CN_DIGITS[ordinal[1]]):1);s=s.slice(ordinal[0].length)}
   s=s.replace(quotedPath,(whole,quoted:string|undefined,plain:string|undefined)=>{const value=quoted??plain;return value&&literalCausePath(value)?slot(value):whole})

   // A named object's read-access permission is an access-denial predicate,
   // not an assertion that a separate read tool ran. Normalize ONLY that
   // object-bound noun phrase; all other “读取 X” subjects remain read-only.
   s=s.replace(/(⟦\d+⟧\s*(?:的)?\s*)读取权限(?=\s*(?:不足|受限|被拒(?:绝)?))/gu,'$1访问权限')
   s=s.replace(runnerIn,(whole:string,r:string)=>{runners.push(runnerName(r));return whole.slice(0,whole.length-r.length)+'ℛ'})
   // Ignore a factual attribution prefix only when its content can be proven below.
   s=s.replace(/^(?:具体|实际)(?=(?:缺失|缺少|未找到|被拒|权限受限|权限不足|受限)(?:的)?(?:文件|项|对象|路径))/u,'')
   s=s.replace(/^(?:(?:工具|命令|验证|测试|该|本次)?回执(?:显示|表明|证实|明确|确认|记录(?:了)?|报告|返回)|(?:the )?receipt (?:shows|reported))\s*[:：]?\s*/iu,'').trim()
   for(const m of s.matchAll(/\b(ENOENT|FILE_NOT_FOUND|EACCES|EPERM)\b/giu))osCodes.push(m[1].toUpperCase() as FileDiagnosticCode)
   if(/读取|查看(?:文件|图片)|访问文件|\bread(?:ing)?\b/iu.test(s)){
    readAction=true;if(/仍(?:然)?(?:返回|报出|报告|报错)/u.test(s))repeatRead=true
   }
   if(/断言|用例|测试项|\b(?:assertions?|test cases?)\b/iu.test(s))return []
   // “验证/核对命令” states an evidentiary role, not necessarily a test-runner invocation.
   // Do not mix ordinary reads into it, but do not invent a test category for a shell build/check.
   if(/测试|回归|\b(?:tests?|testing)\b/iu.test(s))testAction=true
   if(/验证|校验|核对|核验|验收|\bvalidation\b/iu.test(s))verifyAction=true
   if(/构建|编译|\bbuild\b/iu.test(s))buildAction=true
   if(/命令|进程|工具|调用|ℛ|\b(?:command|runner|process)\b/iu.test(s))commandAction=true
   if(exitActor.test(s)){const code=claimedExitCode(s);if(code===undefined)return [];codes.push(code);nominal.push(...readSlots(s));continue}
   if(failedActor.test(s)){nominal.push(...readSlots(s));continue}
   let matched=false
   for(const [type,re] of causeAtoms){
    const m=re.exec(s);if(!m)continue
    const rest=s.slice(0,m.index)+'¤'+s.slice(m.index+m[0].length)
    const directRead=/^(?:读取|查看|访问)(?:文件|图片)?\s*¤$/u.test(rest)&&readSlots(m[0]).length>0
    if(!directRead&&!causeShapes.some(x=>x.test(rest)))continue
    if(directRead){readAction=true;nominal.push(...readSlots(m[0]))}
    needed.push({type,names:readSlots(m[0]),directory:/(?:目录|\b(?:directory|folder)\b)/iu.test(m[0])&&!/(?:文件或目录|\bno such file or directory\b)/iu.test(m[0])});nominal.push(...readSlots(rest));matched=true;break
   }
   if(!matched)return []
  }
 }
 if(!needed.length||testAction&&buildAction||new Set(needed.map(n=>n.type)).size!==1||new Set(codes).size>1)return []
 const eligible=(readAction?[]:checks).map((r,i)=>({r,k:causeIndex(r,i)})).filter(({r})=>
   r.returned===true&&r.cause===needed[0].type&&
   ((r.callSeq===undefined&&r.resultSeq===undefined)||(Number.isFinite(r.callSeq)&&Number.isFinite(r.resultSeq)&&r.resultSeq!>=r.callSeq!))&&
   !r.cancelled&&!r.signal&&!r.timedOut&&!r.stopped&&!r.background&&(!r.nonExecuting||commandAction)&&
   (r.cause==='missing-command'?r.commandState==='no-start':r.commandState==='exit-nonzero'||r.commandState==='failed-protocol')&&
   (!testAction||r.operation==='test'||(r.operation===undefined&&r.runner!=='shell'))&&(!buildAction||r.operation==='build')&&
   runners.every(v=>v===r.runner)&&osCodes.every(v=>v===r.causeCode)&&codes.every(v=>r.exitCode===v&&r.commandState===(v===0?'exit-zero':'exit-nonzero')))
 const reads=testAction||verifyAction||buildAction||commandAction||runners.length||codes.length?[]:files.filter(r=>
   r.returned===true&&r.cause===needed[0].type&&Number.isFinite(r.callSeq)&&Number.isFinite(r.resultSeq)&&r.resultSeq>=r.callSeq&&ordinals.every(v=>v===r.targetOrdinal)&&(!repeatRead||!!r.code&&r.priorCode===r.code)&&osCodes.every(v=>v===r.code))
 const rows=[...eligible.map(({r,k})=>({k,subjects:r.targets,objects:r.causeTargets??[],directories:r.causeDirectoryTargets??[]})),
   ...reads.map(r=>({k:JSON.stringify(['read',files.indexOf(r),r.toolCallId,r.callSeq,r.resultSeq]),subjects:r.target?[r.target]:[],objects:r.causeTargets,directories:r.causeDirectoryTargets??[]}))]
 const causes=rows.flatMap(r=>r.objects),targets=rows.flatMap(r=>r.subjects),directories=rows.flatMap(r=>r.directories)
 return rows.filter(r=>needed.every(n=>(!n.directory||r.directories.length>0)&&n.names.every(p=>scopedPath(p,n.directory?r.directories:r.objects,n.directory?directories:causes)))&&nominal.every(p=>scopedPath(p,r.subjects,targets))).map(r=>r.k)
}

/** A comma may separate the explicit cause from what it caused; never examine “X missing”
 * and “the command failed” independently when the author explicitly binds them. */
export function compoundReceiptClaim(s:string,f:ReceiptFacts):'unsupported-verification'|undefined{
 for(const sentence of s.split(/[。！？!?;；\n]/u)){
  const parts=sentence.split(/[，,]/u)
  for(let i=0;i+1<parts.length;i++){
   const a=parts[i].trim(),b=parts[i+1].trim();if(!a||!b)continue
   const forward=predCause.test(a)&&(missingWords.test(a)||permissionWords.test(a))&&subject.test(b)&&failedState.test(b)
   const backward=subject.test(a)&&failedState.test(a)&&predCause.test(b)&&(missingWords.test(b)||permissionWords.test(b))
   if((forward||backward)&&receiptClaim(a+'，'+b,f)==='unsupported-verification')return 'unsupported-verification'
  }
 }
}
const CN_DIGITS:Record<string,number>={零:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10}
/** Numeric exit-code assertion such as “退出码 0” / “exit code: 1”. */
function claimedExitCode(q:string):number|undefined{
 const m=/(?:退出码|退出状态|退出代码|返回码|exit\s*(?:code|status)|return\s*code)\s*(?:为|是|:|：|=|＝)?\s*(-?\d{1,3}|[零一二两三四五六七八九十])/iu.exec(q)
 if(!m)return
 const raw=m[1]
 if(/^-?\d+$/.test(raw))return Number(raw)
 return CN_DIGITS[raw]
}
/** Only a directly bounded, affirmative predicate. “未见测试失败回执” is not “测试失败”.
 * The caller evaluates clauses separately so a conditional cannot bless a second past claim. */
export function receiptClaim(q:string,f:ReceiptFacts):'unsupported-verification'|'unsupported-recovery'|'licensed-verification'|'licensed-recovery'|undefined{
 // An explicit refusal to certify this result is not an assertion
 // that the test passed. Never mask other clauses or a positive tail.
 if(/^(?:不能|无法)(?:说|判定|认定)(?:测试|验证|校验)(?:已)?通过[。.]?$/u.test(q.trim()))return
 const names=fileNames(q),retry=/(?:恢复|修复|补救|重试)(?:操作|步骤|过程|尝试|措施)?(?:已经|已|再次|仍然|仍|又|最终)?(?:失败|未成功|未能成功|中断)|\b(?:recovery|repair)\s+(?:attempt\s+)?(?:has\s+)?failed\b/iu.exec(q)
 if(retry&&!notKnown.test(q.slice(0,retry.index))){
  const candidates=f.retryFailures??[]
  if(!candidates.length||names.some(n=>!candidates.some(p=>nameMatch(n,p))))return 'unsupported-recovery'
 }
 // An explicit statement that the failure/test-case COUNT is unknown is not a
 // definite count/success claim (e.g. "失败用例数未知", "用例数量尚未确认").
 if(/(?:失败|未通过|未成功|用例数?|数量|数目|总数|个数)[^，,。；;\n]{0,6}(?:未知|未明|未确认|不明|不确定|无法确认|无法判断|待确认|待查|未能确认)/u.test(q))return undefined
  const recoverMatch=/(?:已(?:经)?|成功|确认|确已|得到|完全|彻底)(?:重新)?(?:恢复|修复|解决)|(?:修复|恢复)(?:已经|已)?(?:成功|完成)|\b(?:was |has been |successfully )?(?:recovered|fixed|resolved)\b/iu.exec(q)
  // “已解决 121 件 / resolved 121 tickets” is a business outcome, not recovery.
  // Only treat 解决/resolved as a recovery claim inside a failure/repair context;
  // 已恢复 / 已修复 / 故障已解决 remain validated as before.
  const failureContext=/(?:失败|错误|故障|异常|报错|修复|恢复|\bfail(?:ed|ure)?\b|\berror\b|\bbug\b)/iu.test(q)
  const recover=recoverMatch&&/(?:解决|resolved)$/i.test(recoverMatch[0])&&!failureContext?null:recoverMatch
  let licensedRecovery=false
  const recoverPrefix=recover?q.slice(0,recover.index):''
  const recoverAfter=recover?q.slice(recover.index+recover[0].length):''
  // "不能确认修复效果 / 无法确认是否修复 / 确认修复方案" is not a success claim: a
  // negated or object-only mention of 修复/恢复 cannot establish recovery.
  const recoverNegated=/(?:不能|无法|未能|尚未|未|没有|难以|不确定|不敢|无法判断|不能判断|无法证实|不能证实|无法确认|不能确认|未确认|是否|能否)(?:确认|证明|证实|判断|确定|看到|知道)?\s*$/u.test(recoverPrefix)
  const recoverObject=/^(?:效果|方案|内容|结果|情况|原因|步骤|方法|记录|回执|是否|与否|进展|工作|问题|到什么程度|了多少)/u.test(recoverAfter)
  if(recover&&!recoverNegated&&!recoverObject&&!notKnown.test(recoverPrefix)&&!/(?:尚未|仍未|未见|没能|没有|未能|并未|待|可能|是否|不代表|不等于).{0,10}$/u.test(recoverPrefix)){
  const good=f.recoveredTargets??[]
  if(!good.length||names.some(n=>!good.some(p=>nameMatch(n,p)))||!names.length&&!!f.unresolvedReads?.length)return 'unsupported-recovery'
  licensedRecovery=!!names.length
 }
 const commandNames=[...q.matchAll(runnerIn)].map(m=>runnerName(m[1]))
 let receipts=f.checks??[]
 if(commandNames.length)receipts=receipts.filter(r=>commandNames.includes(r.runner))
 // An explicit numeric exit-code claim must match an explicit exit marker; a protocol
 // error or a bare tool return never proves "exit code 0/1".
 const exitClaim=claimedExitCode(q)
 if(exitClaim!==undefined){
  // An exit-code match certifies the number, not a diagnosis in the same assertion.
  // A directly negated/unknown diagnosis is not an affirmative causal predicate.
  const link=/(?:因为|由于|因.{1,20}而(?:中断|失败)|导致|造成|源(?:自|于)|(?:原因|根因|根源|诱因)(?:是|为|在)|(?:是|为)[^，,。；;]{0,20}(?:的)?(?:根因|根源|诱因)|\b(?:because|due to|caused by|root cause)\b)/iu.exec(q)
  if(link&&!/(?:不足以|不能|无法|尚未|并未|没有|尚无|不代表|不意味着|不等于|并非|not|no evidence)[^，,。；;]{0,28}$/iu.test(q.slice(0,link.index))&&
      !receiptCauseWitnesses(q,f).length)return 'unsupported-verification'

  // A process exit is not a case verdict. Reject an unbounded implied suite claim even in the same clause.
  if(/(?:由此|因此|所以|意味着|说明|证明|从而|表示|即|也就是说)?(?:所有|全部|全套|每一项|每项)(?:的)?(?:测试|用例|断言).{0,4}(?:通过|成功)|(?:测试|断言|用例)(?:都|全部|均|全数)(?:已)?(?:通过|成功)/u.test(q))return 'unsupported-verification'
  const buildSubject=/(?:构建|编译|\bbuild\b)/iu.test(q)
  const testSubject=/(?:回归|测试|\btests?\b)/iu.test(q)
  if(buildSubject!==testSubject && receipts.some(r=>r.operation!==undefined))receipts=receipts.filter(r=>r.operation===(buildSubject?'build':'test'))
  const codes=[...q.matchAll(/(?:退出码|返回码|exit\s*(?:code|status))\s*(?:为|是|[:：=])?\s*(-?\d{1,3})/giu)].map(m=>Number(m[1]))
  // A counted breakdown ("6 次测试中 5 次退出码 0，1 次退出码 1/1 条非零退出") is
  // a legitimate mixed receipt statement, not two contradictory claims about
  // one command. Validate each counted exit class against the local receipts;
  // uncounted conflicting exit codes stay rejected below.
  const countedExit=[...q.matchAll(/(\d{1,3})\s*(?:条|次|个)[^，,。；;、\n\d]{0,10}?(?:退出码|返回码|exit\s*(?:code|status))\s*(?:为|是|[:：=])?\s*(-?\d{1,3})/giu)].map(m=>({need:Number(m[1]),code:Number(m[2])}))
  if(countedExit.length){
   const totalNeed=countedExit.reduce((n,x)=>n+x.need,0)
   const valid=totalNeed<=receipts.length&&countedExit.every(x=>receipts.filter(r=>r.exitCode===x.code&&r.commandState===(x.code===0?'exit-zero':'exit-nonzero')).length===x.need)
   if(valid)return 'licensed-verification'
  }
  if(new Set(codes).size>1)return 'unsupported-verification'
  const index=/(?:第\s*([1-9]\d?|[一二两三四五六七八九十])\s*次|首次|第一次|最后一次|末次|最终一次)/u.exec(q)
  if(index){
   const ordered=[...receipts].filter(r=>r.callSeq!==undefined&&r.resultSeq!==undefined).sort((a,b)=>a.callSeq!-b.callSeq!)
   if(ordered.length!==receipts.length||ordered.some((r,i)=>i>0&&ordered[i-1].resultSeq!>=r.callSeq!)||ordered.some(r=>r.wasBackground))return 'unsupported-verification'
   const n=index[1]?Number(index[1])||CN_DIGITS[index[1]]:/(?:最后|末次|最终)/u.test(index[0])?ordered.length:1
   receipts=n>=1&&n<=ordered.length?[ordered[n-1]]:[]
  }
  // Exit 0 must hold for ALL in-scope receipts: a sibling failure cannot be hidden by another
  // successful command. A non-zero exit claim is a failure claim and is supported if any
  // in-scope receipt explicitly ended with that code (it never transfers a success).
  const explicit=receipts.filter(r=>typeof r.exitCode==='number'&&r.exitCode!==null&&r.commandState!=='unknown'&&r.commandState!=='returned-unknown'&&r.commandState!=='failed-protocol')
  // "其余 5 条退出码为 0" / "其中 5 条退出码为 0" scopes the exit-0 assertion to an
  // explicit subset of the receipts; "6 条测试命令均退出码 0" still requires all.
  const zeroCount=/(\d{1,3})\s*(?:条|次|个)[^，,。；;、\n]{0,8}?退出码\s*(?:为|是|[:：])?\s*0/u.exec(q)
  const exitZero=receipts.filter(r=>r.exitCode===0&&r.commandState==='exit-zero').length
  const subsetZero=!!zeroCount&&Number(zeroCount[1])>0&&Number(zeroCount[1])<receipts.length&&!/均|都|全部|所有/u.test(q.slice(0,zeroCount.index))
  const ok=exitClaim===0
   ?(subsetZero?exitZero===Number(zeroCount![1]):receipts.length>0&&receipts.every(r=>r.exitCode===0&&r.commandState==='exit-zero'))
   :explicit.some(r=>r.exitCode===exitClaim)
  return ok?'licensed-verification':'unsupported-verification'
 }
 const subj=subject.exec(q)??(commandNames.length?{index:0,0:''}:null);if(!subj)return licensedRecovery?'licensed-recovery':undefined
 // A stated absence is distinct from an actual failed/missing test. Reject a definite “never ran”
 // against an observed assertion; merely requesting execution is not proof any assertion ran.
 const negRun=/(?:尚未|从未|没有|未)(?:实际|真正|开始|曾)?(?:运行|执行|开展|进行)(?:任何|过)?(?:测试|验证|校验)|(?:测试|验证|校验)(?:尚未|从未|没有|未)(?:实际|真正|开始|曾)?(?:运行|执行|开展|进行)/iu.exec(q)
 if(negRun&&!notKnown.test(q.slice(0,negRun.index))&&receipts.some(r=>r.sawFailedCase||r.sawPassedCase))return 'unsupported-verification'
 const fail=failedState.exec(q),succeed=passedState.exec(q)
 // Definite completion wording ("测试完成/正常退出") is also a positive result
 // claim: it needs a clean terminal for every in-scope receipt. Negated/future
 // forms ("未完成/尚待完成/完成后") are excluded.
 const completion=/(?:测试|验证|校验|回归|检查|构建|命令|执行|运行)[^，,。；;！？!?\n未没尚待能会需]{0,6}(?:完成|结束|正常退出|正常结束)(?!后|之后|以后|再|才|将|会|前)/u.exec(q)
 const outcome=fail??succeed??completion
 if(!outcome){
  const run=/(?:已(?:经)?|实际|确已|刚刚)(?:发起|请求|开展|执行|运行|开始|完成)(?:了|过)?(?:本次|该组|该项|所有)?(?:测试|验证|校验)|(?:测试|验证|校验)(?:阶段|命令|用例)?(?:已(?:经)?|确已)(?:发起|开始|运行|执行|完成)/iu.exec(q)
  if(!run||notKnown.test(q.slice(0,run.index))||/(?:尚未|并未|不代表|并不意味着).{0,12}$/u.test(q.slice(0,run.index)))return
  const requested=/请求|发起/u.test(run[0]),command=/命令/u.test(q)
  const ran=receipts.some(r=>EXECUTED_STATES.has(r.commandState)||r.sawFailedCase||r.sawPassedCase||(command&&r.commandState==='failed-protocol'))
  if(!receipts.some(r=>checkedFiles(q,[r])&&(requested||ran)))return 'unsupported-verification'
  return 'licensed-verification'
 }
 // Errors happening before a separate subject are not evidence that that subject failed.
 if(outcome.index<subj.index&&!/^(?:未能完成|无法完成|没有通过|未通过|没通过|通过|成功完成|failed|passed)(?:本次|当前|所有|全部|the|all|\s)*$/iu.test(q.slice(outcome.index,subj.index)))return
 if(notKnown.test(q.slice(0,Math.min(subj.index,outcome.index)))||notKnown.test(q.slice(subj.index,outcome.index))||/(?:尚未|并未|还没|没有|未曾|尚无|仍未|未见)(?:成功)?(?:通过|成功|失败)/u.test(q)&&!/(?:未通过|没有通过)/u.test(outcome[0]))return
 // “本次未获得测试结果/未见测试失败” is absence of evidence, never proof of an outcome.
 const qualifier=mentionsAll.test(q)
 // One command/one reported group can never license "all tests/all work" in a free-form card.
 if(qualifier)return 'unsupported-verification'
 const commandClaim=/(?:测试|验证|校验)(?:命令|工具|进程|调用)|命令.{0,16}(?:运行|执行|启动)?(?:失败|成功)|(?:runner|command|invocation|process).{0,20}(?:failed|succeeded)/iu.test(q)
 const cause=predCause.test(q),missing=missingWords.test(q),perm=permissionWords.test(q)
 const launch=/命令不存在|找不到命令|无法启动|启动失败|command not found|could not start/iu.test(q)
 if(cause&&!missing&&!perm&&!launch)return 'unsupported-verification' // unknown causal explanations fail closed
 const assertionSubject=/断言|用例|测试项|\bassertions?\b|\btest cases?\b/iu.test(q)
 const phaseInterruption=/(?:验证|校验|测试)(?:阶段|过程|步骤|流程)/u.test(q)&&/中断|终止|无法完成/u.test(q)
 // A claim that only reports a bounded count ("1 项测试通过", "报告 3 项通过")
 // is licensed by an explicit reported pass count even without a command
 // terminal. An unbounded overall claim ("测试已通过", "所有测试通过") is not.
 const countedPass=/(?:^|[^\d一二两三四五六七八九十])(?:\d{1,6}|[一二两三四五六七八九十]+)\s*(?:(?:项|条|个|例)\s*(?:测试(?!命令|工具|进程|调用|步骤|任务|项)|断言|用例)?|(?:tests?|assertions?))\s*(?:通过|成功|passed|succeeded)/iu.test(q)
 const hardBlocked=receipts.some(r=>(r.failed??0)>0||r.sawFailedCase===true||r.background===true||r.timedOut===true||r.stopped===true||r.cancelled===true||!!r.signal||r.nonExecuting===true||['exit-nonzero','failed-protocol','no-start','timed-out','signalled','stopped','running-background','unknown'].includes(r.commandState))
 const allClean=receipts.length>0&&receipts.every(r=>r.commandState==='exit-zero'&&r.terminalMarker===true&&!(r.failed&&r.failed>0)&&r.sawFailedCase!==true&&!r.nonExecuting)
 const countedAllowed=countedPass&&receipts.length>0&&!hardBlocked&&receipts.every(r=>r.commandState==='exit-zero'||r.commandState==='returned-unknown')&&receipts.some(r=>r.sawPassedCase)
 const expected=receipts.filter(r=>{
  if(r.nonExecuting&&!commandClaim)return false
  // Even when one command reports both an exception and a missing file, they need not
  // be causally attached to an individual assertion. Do not certify that stronger claim.
  if(assertionSubject&&cause)return false
  const commandLevel=commandClaim&&!assertionSubject
  let stateOk=false
   if(fail){
    if(commandLevel)stateOk=FAILURE_STATES.has(r.commandState)
    else{
     // An explicit failing-test total (e.g. "2 项测试失败") is valid alongside exit 0:
     // the runner can report failed cases while exiting zero. Without explicit
     // failing-case evidence, exit 0 / background still conflicts with "失败".
     const explicitTestFailure=(r.failed??0)>0||r.sawFailedCase===true
     stateOk=!!(explicitTestFailure||phaseInterruption&&cause&&r.state==='command-failed'&&(missing||perm))
     if(r.nonExecuting||r.commandState==='running-background'||(r.commandState==='exit-zero'&&!explicitTestFailure))stateOk=false
    }
   }else{
   // A definite pass/completion claim is licensed only by the WHOLE in-scope
   // receipt set: every command ended with a verified exit-zero terminal and
   // reported passing cases without a failed case; a partial pass count
   // ("3 passed" with no terminal), a running background job or one passing
   // command beside a failed one never licenses an overall pass claim.
   if(commandLevel)stateOk=allClean
   else{
    const passWord=/(?:通过|成功|全绿|全过|passed|succeeded|green|verified)/iu.test(outcome[0])
    stateOk=countedAllowed||(allClean&&(!passWord||receipts.some(x=>x.sawPassedCase)))
   }
  }
  if(!stateOk||!checkedFiles(q,[r]))return false
  const label=/(?:用例|测试)\s+([A-Za-z][\w.-]{0,47})(?=\s*(?:已|未|没|仍|失|通|成|报|中))/u.exec(q)?.[1]
  if(label&&!r.targets.some(p=>nameMatch(label,p)||p.split('/').at(-1)?.replace(/(?:[.-](?:test|spec))?\.[^.]+$/iu,'')===label))return false
  if(missing&&r.cause!=='missing-file'||perm&&r.cause!=='permission'||launch&&r.state!=='no-start')return false
  if(cause&&(missing||perm)&&causeObjects(q).some(n=>!(r.causeTargets??[]).some(p=>nameMatch(n,p))))return false
  // A test-case count must name tests/assertions/cases (not a count of commands or
  // items such as "其中 1 条执行失败"). Exact totals ("1 个测试用例失败", "2 项测试失败",
  // "有且仅有一项测试失败") require an explicit reported total; one observed TAP case
  // can license only "至少一项" existence, never a fabricated exact count.
  const n=/(?:^|[^\d])(\d{1,6}|一|二|两|三|四|五|六|七|八|九|十)\s*(?:(?:项|条|个|例)\s*(?:测试(?!命令|工具|进程|调用|步骤|任务|项)|断言|用例)|(?:tests?|assertions?)\b)/iu.exec(q)
  if(n){const v=Number(n[1])||(['','一','二','三','四','五','六','七','八','九','十'].indexOf(n[1]==='两'?'二':n[1]));const exact=fail?r.failed:r.passed;const atLeast=/(?:至少|不低于|at least)/iu.test(q);if(atLeast){if(exact!==undefined){if(v<1||v>exact)return false}else if(!(fail?r.sawFailedCase:r.sawPassedCase)||v>1)return false}else if(exact===undefined||v!==exact)return false}
  return true
 })
 return expected.length?'licensed-verification':'unsupported-verification'
}
