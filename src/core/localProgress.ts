import type {SessionJourney, TurnJourney} from './types.ts'
import {safeUnitNarrative} from './displayNarrative.ts'
import {generationNoteText} from './semanticNoteProof.ts'
import {publicProgressExcerpt} from './summarizer/prompts.ts'
import {truncateChars} from './redact.ts'

const LIMIT = 288 // same whole-note ceiling as admitted committed generation notes
const SHORT = 160 // existing FinalAnswerFact excerpt ceiling
const posInt = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0
const canonical = (s: string) => s.replace(/[。；！？.!?;\s]/gu, '')

/**
 * A current public assistant report is a record of what the assistant said,
 * NOT independent evidence that a business claim, read, command or test succeeded.
 * It must ONLY enter a reported/attributed display, behind its existing view
 * authorization and facts-only gates. Do not use it to compose facts, infer a
 * completion/decision state, schedule generation, export data or persist prose.
 *
 * The existing short-report path rejects clipped text. For the bounded whole
 * report already present in the non-persisted final-answer digest, verify the
 * same source and ALL of the text, never choose a sentence from an incomplete
 * report. A later condition/negation cannot be silently removed for brevity.
 * Longer, redacted, multiline/structured, stale and uncertain-scope sources
 * retain the existing facts-only fallback.
 */
export function completeCurrentPublicReport(j: SessionJourney, t: TurnJourney): string {
  const f=t.finalAnswer, digest=f?.outcome
  // Cheap length rejection before walking any units or validating prose. The
  // ordinary <=160-char route is unchanged, including historical final replies.
  if(!f || !digest || !posInt(f.chars) || f.chars<=SHORT || f.chars>LIMIT ||
     digest.truncated!==false || digest.omittedChars!==0 || digest.totalChars!==f.chars ||
     typeof digest.text!=='string' || digest.text.length>LIMIT*2 || f.present!==false) return ''
  const goal=t.publicUserGoal, seq=f.seq, time=f.time
  if(j.turnActive!==true || j.turns.at(-1)!==t || t.endRecorded || t.endedAt!==undefined ||
     !j.sessionId || !t.turnId || !posInt(t.turnIndex) ||
     !goal || goal.sessionId!==j.sessionId || goal.turnId!==t.turnId ||
     !posInt(goal.seq) || !posInt(seq) || seq<=goal.seq || !posInt(j.latestSeq) || seq>j.latestSeq ||
     !posInt(time) || !Number.isFinite(t.startedAt) || time<t.startedAt ||
     !Number.isFinite(j.lastEventAt) || time>j.lastEventAt!) return ''
  // Only agree with the existing admitted visible append's exact excerpt.
  // Single flat prose block, no stripping OR re-assembling unsafe fragments.
  const text=digest.text
  if(Array.from(text).length!==f.chars || text.trim().replace(/\s+/gu,' ')!==text ||
     truncateChars(text,SHORT).text!==f.excerpt || !generationNoteText(text) ||
     !/[。！？.!?]$/u.test(text) || /(?:[<>…]|\.{3,}|\x60|\[[^\]]*\]\(|\\|\/|&(?:#\w+|\w+);|^[-*+#>]\s)/u.test(text)) return ''
  // The original complete-quote sanitizer has a 160-char output cap. Use it
  // as a rejecting check of every complete punctuation-delimited clause,
  // not as a transformer. All punctuation, qualifiers and subsequent limits
  // in the original report remain byte-for-byte intact.
  const clauses=text.split(/(?:[。；！？]+|[.!?;]+(?=\s|$))/u).filter(v=>v.trim())
  if(!clauses.length || clauses.some(c=>!canonical(c) || canonical(publicProgressExcerpt(c,SHORT,true))!==canonical(c))) return ''
  // Exact current turn + unique sequence owner, not approximate timestamp,
  // cached goal or unscoped source. Never use a sibling/child unit's receipts.
  if(j.turns.filter(v=>v.turnId===t.turnId||v.turnIndex===t.turnIndex).length!==1) return ''
  const owners=t.units.filter(u=>u.seqRange[0]<=seq&&seq<=u.seqRange[1])
  if(owners.length!==1||owners[0]!.sessionId!==j.sessionId||owners[0]!.turnId!==t.turnId) return ''
  return safeUnitNarrative(text,owners[0]!) ? text : ''
}
