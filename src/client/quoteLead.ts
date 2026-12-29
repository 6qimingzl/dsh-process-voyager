/** Pick emphasis only inside an already-authorized quotation. Output is slices
 * of the source, never new claim text. Do not translate, infer a task from a
 * filename or turn conditional/nested speech into an independent assertion.
 * If separation is unsafe, print the entire quote, with its attribution. */
export interface QuoteLead { lead:string; context:string }
export function quoteLead(source:string):QuoteLead {
 const whole={lead:source,context:''}
 if(!source||source.length>220||/[“”「」『』‘’"'（）()[\]\n?？!:：]/u.test(source))return whole
 // A condition, attributed hypothesis, negated contrast or pronoun can bind
 // the entire sentence; leave its original reading order intact.
 if(/至多|至少|只有|即便|即使|不是说|除非|只有当|仅在|仅限|仅就|仅凭|截至|当.{1,36}时|在.{1,32}(?:条件|范围|前提)下|当时|如果|假如|倘若|若|除非|只有|仅当|只要|一旦|假设|取决于|不代表|不意味着|并非|并不|不是|未必|可能|否则|报告|声言|提到|据称|据说|声称|认为|表示|怀疑|猜测|推测|有人说|转述|(?:^|\W)(?:if|unless|only|since|until|assuming|suppose|depending|perhaps|might|would|claims?|said|says|suspects?|reportedly)(?:\W|$)/iu.test(source))return whole
 // Keep a stated decision and its still-pending checks in reading order.
 // Only split complete sentences. Both parts retain the same attribution.
 const decision=/^([^。]{8,55}(?:不采用|改用|决定采用|转为)[^。]{1,38}。)([^。]{2,42}(?:还在等|仍在等|尚未收到)[^。]{1,20}。)$/u.exec(source)
 if(decision && decision[1].length<=55)return {lead:decision[1],context:decision[2]}
 // Keep all preceding words visible if, and only if, the last clause
 // independently states an unresolved conclusion (not “it/that/this”).
 const m=/^(.+[，；。;])\s*((?:(?:目前|暂时|暂|仍然|仍|还|尚)?(?:无法|不能|不足以)(?:独立)?(?:核验|核实|确认|判断|确定|比较|验证)|(?:we |I )(?:still |currently )?(?:cannot|can’t|can not) (?:verify|establish|confirm|determine|compare))[^，；。.;!?！？]*[。.]?)$/iu.exec(source)
 if(!m||/[此前那这其]个问题|(?:该|此|那个|这个)(?:问题|结论)|^(?:we |I ).*\b(?:it|that|this)\s*[.!]?$/iu.test(m[2]!)||[...m[2]!].length<6||[...m[2]!].length>55)return whole
 return {lead:m[2]!,context:m[1]!}
}
// Display only. Keep original, including markup, in the source disclosure.
export function noteDisplay(raw:string):string {
 return raw.replace(/(?<![\p{L}\d*])\*\*([^*\r\n]{1,48})\*\*(?![\p{L}\d*])/gu,'$1')
  .replace(/(?<!\x60)\x60([\p{L}\p{N}_./-]{1,48})\x60(?!\x60)/gu,'$1')
}
export function noteReading(raw:string):QuoteLead {
 const text=noteDisplay(raw)
 // Respect an author's explicit emphasis and its scope. Never promote
 // a substring of a conditional or discard the explanation after it.
 const split=/^([^。！？\n]{5,52})——(.{12,})$/u.exec(text)
 if(split && /\*\*——/u.test(raw) && !/[“”「」？！?]|如果|除非|可能|假设|据说|不代表|并非|未必|否则/u.test(text))
  return {lead:split[1]!,context:split[2]!}
 // A long, author-emphasised first sentence stays first. Preserve
 // qualifications and every remaining sentence in the existing body slot.
 if(text.length>=76&&/^[^。]{0,50}\*\*[^*。]+\*\*[^。]*。/u.test(raw)){
  const first=/^([^。！？]{9,54}。)(.{12,})$/u.exec(text)
  if(first&&!/[“”「」？！?]|如果|除非|可能|假设|据说|不代表|并非|未必|否则|更正|误判|不准确/u.test(text))
   return {lead:first[1]!,context:first[2]!}
 }
 // For a separate forward plan, retain its full text in the body rather
 // than giving a planned action the same emphasis as today's observation.
 if(text.length>=62&&text.length<=220){
  const pair=/^([^。！？\n]{8,64}。)((?:接下来|下一步|随后|现在我|现在做|然后我|后续我|我将|我会).{10,})$/u.exec(text)
  if(pair&&!/[“”「」？！?]|更正|有误|假设|如果|可能|除非|未必|并非|不代表|不意味着|据说|误判|撤回|推翻此前/u.test(text))
    return {lead:pair[1]!,context:pair[2]!}
 }
 return quoteLead(text)
}

/** An older observation stays in its attributed disclosure. Do not infer a
 * final decision, strip a qualification or use a fragment as the task title. */
export function earlierEmphasis(raw:string){
 if(!/\*\*——/u.test(raw)||/但其实|其实不|有误|更正|纠正|撤回|推翻|相反|例外|不成立|错误|误判|不准确|然而|改口|有待确认/u.test(raw))return
 const reading=noteReading(raw)
 if(reading.context&&noteDisplay(raw)===reading.lead+'——'+reading.context)return reading.lead
}
