/** Local read-only presentation experiment. Does not execute, copy, fetch or
 * persist a command. The grant must come from the host, not the client/URL.
 * Only an own, complete public tool/call field can supply the string. */
import {privateProse,redactSecrets} from '../core/redact.ts'
export type CommandScope={sessionId:string;turnId:string;unitId:string;callId:string;seq:number}
export type CommandReveal={kind:'complete';text:string;originalChars:number}|{kind:'excerpt';text:string;originalChars:number}|{kind:'unavailable';text?:never;originalChars?:never}|{kind:'redacted';text?:never;originalChars?:never}
type CmdRecord={type:string;toolName:string;scope:CommandScope;arguments?:unknown;wholeOriginal?:boolean;partial?:boolean}
type Grant={active:boolean;scope:CommandScope}
const none=():CommandReveal=>({kind:'unavailable'}),hide=():CommandReveal=>({kind:'redacted'})
const ids=['sessionId','turnId','unitId','callId'] as const
function same(a:CommandScope,b:CommandScope):boolean{
 return !!a&&!!b&&Number.isSafeInteger(a.seq)&&a.seq>0&&a.seq===b.seq&&ids.every(k=>typeof a[k]==='string'&&a[k].length>0&&a[k].length<=256&&!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(a[k])&&a[k]===b[k])
}
const shell=new Set(['bash','ops_bash','pwsh','shell','exec'])
const MAX_INSPECT_BYTES=8192,MAX_RETAIN_CHARS=1024,MAX_EXCERPT_CHARS=160
// Check the entire original before clipping: never release a harmless-looking
// prefix of a string with a private suffix. Preserve original bytes on success.
function unsafe(s:string):boolean{
 if(/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\u2028\u2029]/u.test(s)||s.length>MAX_INSPECT_BYTES||new TextEncoder().encode(s).length>MAX_INSPECT_BYTES)return true
 const n=s.normalize('NFKC')
 if(privateProse(s)||redactSecrets(s)!==s||/\[REDACTED\]|(?:[a-z][a-z\d+.-]*:\/\/|www\.|mailto:)|(?:[\w.-]+@[\w.-]+)|[;&|<>#\x60$%!?{}]/iu.test(n))return true
 // Exactly the same privacy rules for dangerous flag names, quoted values,
 // embedded credentials, variable expansion, and private-looking file names.
 return /(?:^|\s|["'])(?:--?|\/)?(?:api[_-]?key|private[_-]?key|pass(?:word|wd|phrase)?|token|secret|authorization|credential|cookie|bearer)(?=$|[\s:=/"'])/iu.test(n)||
  /密钥|密码|凭据|身份证|银行卡|口令|手机号|\b(?:credentials?|private[-_ ]?key|passwd)\b|\.pem\b|\.pfx\b|\.kdbx\b|\.p12\b|\b(?:\d{8,}|[A-Fa-f0-9]{16,})\b/iu.test(n)||
  /(?:^|[\s"'])(?:[A-Za-z]:|~(?:[/\\]|\s|$)|[/\\]{1,2}[^/\s\\])|(?:^|[\s/"'\\])\.\.(?:[/\\]|["'\s]|$)/u.test(n)
}
// This is not a shell interpreter. Quoted operands must be complete words;
// free text, macros, nested commands and incomplete quoting are not displayed.
function words(s:string):string[]|undefined{
 const out:string[]=[];let i=0
 while(i<s.length){while(s[i]===' ')i++;if(i===s.length)break
  const q=s[i]==='"'||s[i]==="'"?s[i++]:'';const start=i
  if(q){while(i<s.length&&s[i]!==q)i++;if(i===s.length)return}
  else {while(i<s.length&&s[i]!==' '){if(s[i]==='"'||s[i]==="'")return;i++}}
  const val=s.slice(start,i);if(!val||val.length>256)return
  if(q){i++;if(i<s.length&&s[i]!==' ')return}
  out.push(val);if(out.length>256)return
 }
 return out
}
const rooted=new Set(['src','lib','libs','test','tests','docs','packages','apps','qa','scripts','assets','public','components','examples','fixtures','tools','build','dist','config','types'])
function safePath(s:string):boolean{
 let v=s.replace(/\\/gu,'/');if(v.startsWith('./'))v=v.slice(2)
 if(!v||v.length>256||v.startsWith('/')||v.endsWith('/')||v.includes('//'))return false
 const parts=v.split('/')
 if(parts.some(p=>!p||p==='.'||p==='..'||p.startsWith('.')||!/^[\p{L}\p{M}\p{N}\p{Extended_Pictographic} _.-]+$/u.test(p)))return false
 if(parts.length>1)return rooted.has(parts[0])&&parts.every(x=>x.length<=96)
 return rooted.has(v)||/^(?:README|LICENSE|CHANGELOG|CONTRIBUTING)(?:\.md|\.txt)?$/iu.test(v)||
  /^(?:package\.json|tsconfig(?:\.[a-z0-9_-]+)?\.json|pyproject\.toml|Cargo\.toml|go\.mod|pnpm-lock\.yaml|package-lock\.json)$/iu.test(v)
}
const allowed=(args:string[],flags:string[],extra:string[]=[])=>args.every(x=>flags.includes(x)||extra.includes(x)||safePath(x))
const paths=(a:string[])=>a.every(safePath)
const linuxFlags=['--','--color','--no-color'],testFlags=['--','--runInBand','--verbose','--watch=false','--passWithNoTests','--reporter=spec','-q','-v']
function grammar(argv:string[],tool:string):boolean{
 const [program,...a]=argv;if(!program||!a)return false
 if(program==='git'){
  const [sub,...rest]=a
  if(sub==='status')return allowed(rest,['-s','--short','-b','--branch','--porcelain','-u','--'])
  if(sub==='diff')return allowed(rest,[...linuxFlags,'--stat','--shortstat','--name-only','--name-status','--cached','--staged','--numstat','--check'])
  if(sub==='log')return rest.length>0&&rest.every(k=>['--oneline','--stat','--decorate','-1','-5','-10'].includes(k))
  return a.length===1&&sub==='--version'
 }
 if(program==='npm'||program==='pnpm'||program==='yarn'){
  if(a.length===1&&['--version','-v'].includes(a[0]))return true
  const start=a[0]==='run'?1:0
  return ['test','build','lint','check','typecheck','test:unit'].includes(a[start])&&allowed(a.slice(start+1),testFlags)
 }
 if(program==='node')return a.length===1&&a[0]==='--version'||a[0]==='--test'&&allowed(a.slice(1),['--','--test-reporter=spec','--test-reporter=tap','--test-isolation=none'])
 if(program==='python'||program==='python3')return a.length===1&&a[0]==='--version'||a[0]==='-m'&&['pytest','unittest'].includes(a[1])&&allowed(a.slice(2),['-q','-v','--quiet','--verbose','--'])
 if(program==='pytest')return allowed(a,['-q','-v','--quiet','--verbose','--'])
 if(program==='go')return a[0]==='test'&&allowed(a.slice(1),['-v','-short','./...'])
 if(program==='cargo')return ['test','check','build'].includes(a[0])&&allowed(a.slice(1),['--','--quiet','--workspace','--all-features'])
 if(program==='rg')return a[0]==='--files'&&paths(a.slice(1))
 if(program==='pwd')return !a.length
 if(program==='ls')return allowed(a,['-l','-a','-la','-al','--'])
 if(tool==='pwsh'){
  const p=program.toLowerCase()
  if(p==='get-location')return !a.length
  if(['test-path','get-content','get-childitem','resolve-path'].includes(p)){
   let count=0
   for(let i=0;i<a.length;i++){
    const f=a[i].toLowerCase()
    if(f==='-path'||f==='-literalpath'){if(!safePath(a[++i]??''))return false;count++}
    else if(p==='get-childitem'&&['-file','-directory','-name','-recurse'].includes(f))continue
    else{if(!safePath(a[i]))return false;count++}
   }
   return p==='get-childitem'||count>0
  }
 }
 return false
}

// The JSON source is already syntactically checked below. Count only top-level
// own "command" keys so duplicated properties cannot masquerade as one original.
function singleCommandField(input:string):boolean{
 let level=0,count=0
 for(let i=0;i<input.length;i++){
  const c=input[i]
  if(c==='"'){
   const start=i++
   for(;i<input.length;i++){if(input[i]==='\\')i++;else if(input[i]==='"')break}
   if(level===1){let j=i+1;while(j<input.length&&/\s/u.test(input[j]))j++
    if(input[j]===':'&&JSON.parse(input.slice(start,i+1))==='command')count++}
  }else if(c==='{'||c==='[')level++
  else if(c==='}'||c===']')level--
 }
 return count===1
}

function excerpt(s:string,size:number):string{return Array.from(s).slice(0,size).join('')}
export function commandEvidenceForEvent(record:CmdRecord|undefined,grant:Grant|undefined):CommandReveal{
 if(!record||!grant||grant.active!==true||!same(record.scope,grant.scope)||record.type!=='tool/call'||record.wholeOriginal!==true||record.partial===true||typeof record.toolName!=='string'||!shell.has(record.toolName))return none()
 let a=record.arguments
 if(typeof a==='string'){if(!a||a.length>24576)return none();try{const raw=a;a=JSON.parse(raw);if(!singleCommandField(raw))return none()}catch{return none()}}
 if(!a||typeof a!=='object'||Array.isArray(a)||![null,Object.prototype].includes(Object.getPrototypeOf(a)))return none()
 const d=Object.getOwnPropertyDescriptor(a,'command'),s=d&&'value' in d?d.value:undefined
 if(typeof s!=='string'||!s.trim())return none()
 if(unsafe(s))return hide()
 const split=words(s);if(!split||!grammar(split,record.toolName))return hide()
 const originalChars=Array.from(s).length
 return originalChars<=MAX_RETAIN_CHARS?{kind:'complete',text:s,originalChars}:{kind:'excerpt',text:excerpt(s,MAX_EXCERPT_CHARS),originalChars}
}
// A display label, never a command substitute. Only an entire original which
// passed the live owner command policy can yield a conventional test basename.
export function commandTestSubjects(v:CommandReveal):string[]|undefined{
 if(v.kind!=='complete')return
 const a=words(v.text);if(!a)return
 const begin=a[0]==='node'&&a[1]==='--test'?2:(a[0]==='python'||a[0]==='python3')&&a[1]==='-m'&&a[2]==='pytest'?3:a[0]==='pytest'?1:0
 if(!begin)return
 const paths=a.slice(begin).filter(x=>!x.startsWith('-'));if(!paths.length||paths.length>3)return
 const labels=paths.map(x=>x.replace(/\\/gu,'/').split('/').at(-1)??'')
 if(labels.some((n,i)=>!safePath(paths[i])||!(/^(?:[a-z0-9][a-z0-9_.-]{0,54}\.(?:test|spec)\.[cm]?[jt]sx?|test_[a-z0-9_]{1,55}\.py|[a-z0-9_]{1,55}_test\.(?:go|py))$/u.test(n))))return
 if(new Set(labels).size!==labels.length)return
 return labels
}
export function compactCommandEvidence(value:CommandReveal,maxChars=80):CommandReveal{
 if(value.kind==='unavailable'||value.kind==='redacted')return {kind:value.kind}
 if(!Number.isSafeInteger(maxChars)||maxChars<1||maxChars>MAX_EXCERPT_CHARS)return {kind:'unavailable'}
 return Array.from(value.text).length<=maxChars?value:{kind:'excerpt',text:excerpt(value.text,maxChars),originalChars:value.originalChars}
}
