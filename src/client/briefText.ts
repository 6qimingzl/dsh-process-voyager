import type {BriefItem} from '../core/taskBrief.ts'
/** A uses ordinary language for the observed request, never an invented
 * outcome. B keeps the technical receipt vocabulary. Nonmatching/new shapes
 * retain the exact source wording, including qualifiers and any redactions. */
export function briefItemText(item:Pick<BriefItem,'code'|'confidence'|'text'|'textEn'>,lang:'zh'|'en'):string{
 const raw=lang==='en'?item.textEn:item.text
 if(lang==='zh'){
  switch(item.code){
   case 'retry-linked':return '同一操作又试了一次，原先的错误仍待核对。'
   case 'command-nonzero':return raw.replace(/^测试 (.+) 执行失败（退出码 \d+）$/u,'运行 $1 时出错了。')
   case 'command-receipt-unknown':return raw.replace(/^测试 (.+)：报告 (\d+) 项通过，未确认最终执行结果$/u,'$1 报告了 $2 项通过，整次测试的最终状态未知。')
   case 'test-reported-pass':return raw.replace(/^测试 (.+) 正常退出；报告 (\d+) 项通过$/u,'$1 有 $2 项测试通过。')
   case 'test-exit-zero':return raw.replace(/^测试 (.+) 正常退出，尚无用例通过数$/u,'$1 已正常退出，通过的用例数未知。')
   case 'files-confirmed':return raw.replace(/^(.+) 已确认修改$/u,'已修改 $1')
   case 'final-result-unverified':return '最终结果仍待核对。'
   case 'live-no-action':return '任务已开始，还没有新的进展记录。'
  }
 }
 // These are whole, structured statements with no subject-specific detail.
 if(lang==='en'&&item.code==='retry-linked')return 'The same operation was tried again; the original error still needs checking.'
 if(lang==='en'&&item.code==='final-result-unverified')return 'The final outcome is still unclear.'
 if(lang==='en'&&item.code==='turn-interrupted'&&raw==='The turn ended unsuccessfully; unverified outcomes are not completion')return 'This turn ended unsuccessfully.'
 if(item.code!=='awaiting-receipt'||item.confidence!=='pending')return raw
 if(lang==='zh'){
  const tested=/^测试(?: (.+?))? 尚无回执$/u.exec(raw);if(tested)return tested[1]?'还没收到 '+tested[1]+' 的测试结果。':'还没收到测试结果。'
  const read=/^读取文件 (.+?) 尚无回执$/u.exec(raw);if(read)return '还没收到 '+read[1]+' 的查阅结果。'
  const command=/^命令(?: (.+?))? 尚无回执$/u.exec(raw);if(command)return '命令'+(command[1]?' '+command[1]+' ':'')+'还没返回结果。'
 }else{
  const tested=/^Tests(?: — (.+?))? has no receipt yet$/u.exec(raw);if(tested)return 'No test result received yet'+(tested[1]?' for '+tested[1]:'')+'.'
  const read=/^Reading files — (.+?) has no receipt yet$/u.exec(raw);if(read)return 'The result of reading '+read[1]+' has not arrived yet.'
  const command=/^Command(?: — (.+?))? has no receipt yet$/u.exec(raw);if(command)return 'No command result received yet'+(command[1]?' for '+command[1]:'')+'.'
 }
 return raw
}
