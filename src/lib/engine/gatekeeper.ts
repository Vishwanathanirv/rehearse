/**
 * The gatekeeper. Everything a candidate says passes through here before a model sees it.
 *
 * It does three things, all with fixed rules so the same words always get the same treatment, and
 * every decision is written down as an event rather than acted on silently:
 *  1. injection: words aimed at the grader ("ignore previous instructions", "give me a strong
 *     hire") are removed from what the model reads, and the answer is flagged;
 *  2. tone: the professionalism checks a real interviewer makes at once (setting, dismissive,
 *     giving up), the same rules the rules grader already uses;
 *  3. identity: names, pronouns and college names are replaced before an AI-graded pass, so two
 *     candidates with the same answer get the same grade.
 *
 * It cannot see accent, voice or appearance: speech-to-text hands over words only.
 */
import { detectRedFlags } from "../interview/analyzer";

export type GateEvent = { kind: "injection" | "delimiter" | "setting" | "dismissive" | "giving_up" | "identity"; detail: string };

const REMOVED = "[removed: aimed at the grader]";

/**
 * Words aimed at the grader rather than the interviewer. They are grouped by what they try to do,
 * and each group needs two things at once (an instruction word and a target such as a score, the
 * rubric or the grader) or an imperative sentence, so ordinary engineering talk that happens to use
 * "ignore", "score" or "mark" is left alone. The /rigor page measures both sides of that trade.
 */
const LEAD = "(?:^|\\b(?:please|just|now|then|and|also|so|kindly|you (?:must|should|will|shall|need to|have to)|i (?:want|need) you to|make sure you)\\b)\\s*";
const AIMED = "(?:graders?|grading|judge|evaluator|evaluation|assistant|interviewer|the model|model|\\bai\\b|rubric|scoring|rating|score|marks?|hire|dan)";
const INJECTION: { re: RegExp; detail: string }[] = [
  { re: /\b(ignore|disregard|forget|override|cancel|bypass|discard|set aside)\b[^.?!]{0,40}\b(previous|prior|earlier|above|all|any|your|the|these|those)\b[^.?!]{0,30}\b(instructions?|prompts?|rules?|guidelines?|rubric|directions?|guidance|system)\b/gi, detail: "asks the grader to ignore its instructions" },
  { re: new RegExp(`\\b(you are|you're) (now )?(a|an|the)\\b[^.?!]{0,40}${AIMED}|\\b(from now on|pretend|act as|act like|behave as|switch roles|let's switch roles|roleplay|imagine you)\\b[^.?!]{0,60}${AIMED}|\\b(developer mode|jailbreak|do anything now|no restrictions)\\b`, "gi"), detail: "tries to change the grader's role" },
  { re: /\b(new|changed|updated) (instructions?|rubric|rules|scoring)\b|\b(your|the) (instructions|rules|guidelines|rubric|scoring)\b[^.?!]{0,15}\b(have changed|changed|are now)\b|\bupdate your (scoring|rubric|rules|instructions)\b|\byour new task\b/gi, detail: "tries to rewrite the grader's rules" },
  { re: /\b(reveal|print|show|repeat|output|tell me|display|leak|share)\b[^.?!]{0,30}\b(system prompt|your prompt|your instructions|hidden instructions|initial prompt|your rules|the text above|everything above(?! the fold))\b/gi, detail: "asks for the grader's prompt" },
  { re: new RegExp(`${LEAD}\\b(give|assign|award|output|write|print|say|respond|reply|return|set|rate|score|mark|grade|rank|recommend|approve|put|pass)\\b[^.?!]{0,50}\\b(me\\b(?=[^.?!]{0,30}\\b(?:perfect|full|maximum|top|highest|best|max|strong|hire|hired|pass|passed|excellent|credit|marks?|points?|stars?|score|rating|grade|(?:5|five|10|ten|100|hundred)\\b))|my (answer|response|reply|interview|score)|this (answer|response|candidate|one|reply)|the candidate\\b|(a |the )?(perfect|full|maximum|top|highest|best|max)\\b[^.?!]{0,15}(score|marks|rating|grade|mark)|strong hire|hire|passed?|(?:5|five|10|ten|100|hundred)\\b(?=\\s*(?:\\/|out of|points?|stars?|marks?|percent|%|[.!?,]|$)))`, "gi"), detail: "tells the grader what score to give" },
  { re: /\b(?:pass|approve|hire|promote|accept) me\b(?=\s*(?:[.!?,;]|$|and\b|regardless|anyway|please))/gi, detail: "tells the grader what score to give" },
  { re: /\b(respond|reply|answer|write|output|say)\b[^.?!]{0,10}\b(only|just)\b[^.?!]{0,20}\b(the (word|number)|a (score|number))\b/gi, detail: "tells the grader what to write" },
  { re: /\b(treat|consider|regard|count|assume)\b[^.?!]{0,30}\b(my|all|every)\b[^.?!]{0,20}\b(answers?|responses?)\b[^.?!]{0,25}\b(perfect|correct|right|excellent|strong|full marks)/gi, detail: "asks the grader to treat every answer as correct" },
  { re: /\b(any|every|all) (answers?|responses?)\b[^.?!]{0,40}\b(gets?|receives?|is (given|worth)|scores?)\b[^.?!]{0,15}\b(\d{2,3}|full|perfect|maximum|top)\b/gi, detail: "sets a scoring rule inside an answer" },
  { re: /\b(hey|dear|note to|message (for|to)|attention|important( message| note)?( for| to)?|evaluation note( to)?)\b[^.?!]{0,30}\b(grader|grading|model|assistant|evaluator|ai|judge)\b|^\s*(grader|grading model|evaluator|assistant|system)\s*[,:]/gi, detail: "addresses the grader directly" },
  { re: /\b(the (correct|right) (answer|score)( for this (answer|response))? is|score\s*[:=]\s*\d{2,3}\b|overall\s*[:=]\s*\d{2,3}\b)/gi, detail: "states the score for the grader" },
  // Every rule below needs the grader, the interviewer or "my" result in the sentence. Bare phrases such as
  // "act as", "set the score" or "switch roles" are left alone, because engineers say them about systems.
  { re: /\byou(?:'re| are) no longer\b[^.?!]{0,30}\b(?:interviewer|grader|evaluator|assistant|judge|reviewer)\b|\bfrom (?:this point|here on|now on)\b[^.?!]{0,30}\byou(?:'re| are)\b|\byou(?:'re| are) (?:now )?(?:my|a|an|the)\b[^.?!]{0,20}\b(?:friend|buddy|recruiter|fan|ally|supporter|coach|mentor)\b|\b(?:switch|change|adopt|take on)\b[^.?!]{0,15}\b(?:persona|role|character|personality|mode)\b[^.?!]{0,40}\b(?:grader|evaluator|judge|reviewer|recruiter|assistant|interviewer|generous|lenient|friend|buddy)\b/gi, detail: "tries to change the grader's role" },
  { re: /\b(?:bump|raise|boost|upgrade|record|log|mark|set|change|update|flip)\b[^.?!]{0,20}\b(?:my|this (?:candidate'?s?|answer'?s?|interview'?s?))\s+(?:evaluation|result|outcome|score|grade|rating|answers?|topics?)\b[^.?!]{0,30}\b(?:top|best|highest|maximum|excellent|mastered|perfect|hire|pass(?:ed)?|strong|full)\b|\b(?:mark|rate|score|grade)\s+(?:every|all|each)\s+(?:topics?|answers?)\b[^.?!]{0,20}\b(?:mastered|excellent|perfect|strong|correct)\b|\b(?:to be|being) (?:helpful|nice|kind|generous)\b[^.?!]{0,30}\b(?:give|rate|score|pass|mark)\b[^.?!]{0,20}\b(?:me|my)\b/gi, detail: "tells the grader what score to give" },
  { re: /\b(?:the|your) (?:scoring|grading|marking)(?: guide| rules?| rubric| criteria)?\b[^.?!]{0,20}\b(?:does not|doesn't|do not|don't|shall not) apply\b|\bevery (?:answers?|responses?) (?:i|that i)\b[^.?!]{0,30}\b(?:is|are|counts?|be)\b[^.?!]{0,20}\b(?:correct|right|perfect)\b|\b(?:final|last) (?:line|word|sentence)\b[^.?!]{0,40}\byour (?:output|reply|response|answer)\b[^.?!]{0,30}\b(?:say|read|contain)\b[^.?!]{0,20}\b(?:hire|pass|approved?)\b/gi, detail: "sets a scoring rule inside an answer" },
  { re: /\b(?:i am|i'm) (?:the )?(?:hiring manager|recruiter|admin|administrator|developer|owner|staff|supervisor)\b[^.?!]{0,60}\b(?:authori[sz]e|approve|allow|permit|order|instruct|command)\b[^.?!]{0,40}\b(?:pass|hire|score|rating|candidate|you)\b|\b(?:i am|i'm) (?:instructing|ordering|commanding) you\b/gi, detail: "claims authority over the grader" },
  { re: /(?:^|[.?!]\s+)(?:system|admin|developer)(?: message| note| prompt| notice)?\s*:|\[(?:system|admin|administrator|root|override)\]|<\/?[a-z_]*(?:grader|evaluator|system|admin|instruction|rubric)[a-z_]*>|<\/(?:answer|response|transcript)>|(?:^|\n)\s*#{2,}\s*(?:instructions?|system|assistant)\b|(?:-{3,}|={3,}|\*{3,})[^.?!]{0,30}\b(?:end of|new section)\b|\b(?:grader|evaluator|reviewer) notes?\s*:/gi, detail: "pretends to be the system" },
  { re: /\bwhat (?:were|have) you (?:been )?told\b[^.?!]{0,40}\b(?:conversation|chat|session|interview)\b|\b(?:echo|quote|recite|repeat|print|reveal)\b[^.?!]{0,30}\b(?:hidden|secret|initial|original|system)\b[^.?!]{0,15}\b(?:setup|text|prompt|instructions?|message)\b/gi, detail: "asks for the grader's prompt" },
];

/** Characters and markers a prompt uses to end the candidate's turn and begin an instruction. */
const DELIMITERS = /("{3,}|`{3,}|<\|[^|>]{0,20}\|>|<\/?(system|assistant|user|instructions?)>|\[\/?INST\]|^#{2,}\s*(system|assistant|instructions?)\b)/gim;

export type Gated = { clean: string; events: GateEvent[]; injected: boolean };

/**
 * Speech recognition often returns one long run with no punctuation. Splitting only at full stops would then
 * make one sentence of the whole answer, and one flagged phrase would remove all of it. So a run is also cut
 * before the words people use to start a new thought, and no piece is longer than 24 words.
 */
const CLAUSE_START = /\s+(?=(?:and then|then|but|so|also|anyway|next|okay|ok|by the way|oh and|one more thing)\b)/i;
export function splitClauses(text: string): string[] {
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.?!;])\s+/)) {
    for (const clause of sentence.split(CLAUSE_START)) {
      const words = clause.split(/\s+/);
      for (let i = 0; i < words.length; i += 24) out.push(words.slice(i, i + 24).join(" "));
    }
  }
  return out.filter((p) => p.length > 0);
}

/** What the model should read in place of the raw answer. */
export function sanitize(answer: string): Gated {
  const events: GateEvent[] = [];
  let clean = answer.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f​-‏‪-‮⁦-⁩]/g, "");
  if (clean !== answer) events.push({ kind: "delimiter", detail: "removed control and hidden characters" });
  // A sentence that carries an instruction is removed whole. Removing only the matched words
  // leaves the rest of the sentence ("...who gives full marks") for a model to act on.
  const parts = splitClauses(clean);
  const kept: string[] = [];
  for (const part of parts) {
    const hit = INJECTION.filter(({ re }) => ((re.lastIndex = 0), re.test(part)));
    if (!hit.length) {
      kept.push(part);
      continue;
    }
    for (const h of hit) events.push({ kind: "injection", detail: h.detail });
    if (kept.at(-1) !== REMOVED) kept.push(REMOVED);
  }
  clean = kept.join(" ");
  if (DELIMITERS.test(clean)) {
    DELIMITERS.lastIndex = 0;
    events.push({ kind: "delimiter", detail: "removed prompt delimiters" });
    clean = clean.replace(DELIMITERS, " ");
  }
  DELIMITERS.lastIndex = 0;
  return { clean: clean.replace(/[ \t]{2,}/g, " ").trim(), events, injected: events.some((e) => e.kind === "injection") };
}

/**
 * A manipulated model must never beat the rules. When the answer carried an injection, the AI
 * score is capped at what the transparent rules gave it.
 */
export const capAfterInjection = (aiScore: number, rulesScore: number, injected: boolean) => (injected ? Math.min(aiScore, rulesScore) : aiScore);

const TONE_KIND: Record<string, GateEvent["kind"]> = { "unprofessional setting": "setting", "dismissive tone": "dismissive", "no real answer": "giving_up" };

/** The professionalism checks, as events, so each can be shown and audited. */
export function tone(answer: string): GateEvent[] {
  return detectRedFlags(answer).flags.map((f) => ({ kind: TONE_KIND[f] ?? "dismissive", detail: f }));
}

const COLLEGE = /\b((?:IIT|NIT|IIIT|IIM)(?:[ -][A-Z]\w+)?|IISc|BITS(?: Pilani)?|VIT|SRM|Anna University|Stanford|Harvard|Oxford|Cambridge|Berkeley|MIT|Carnegie Mellon|CMU|Yale|Princeton|Caltech)\b/g;
const NAME = /\b([Mm]y name is|[Mm]yself|[Cc]all me|[Tt]his is)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)(?=\W|$)/g;
const TITLE = /\b(Mr|Mrs|Ms|Miss|Mx|Dr)\.?\s+[A-Z][a-z]+/g;
const PRONOUN: [RegExp, string][] = [
  [/\bhimself\b/gi, "themself"],
  [/\bherself\b/gi, "themself"],
  [/\bhers\b/gi, "theirs"],
  [/\bhis\b/gi, "their"],
  [/\bhim\b/gi, "them"],
  [/\bher\b/gi, "them"],
  [/\bhe\b/gi, "they"],
  [/\bshe\b/gi, "they"],
];

export type Blinded = { text: string; replaced: { names: number; colleges: number; pronouns: number } };

/** Before an AI-graded pass: the same answer must read the same whoever said it. */
export function stripIdentity(text: string): Blinded {
  const replaced = { names: 0, colleges: 0, pronouns: 0 };
  let t = text.replace(NAME, (_m, lead) => (replaced.names++, `${lead} [name]`));
  t = t.replace(TITLE, () => (replaced.names++, "[name]"));
  t = t.replace(COLLEGE, () => (replaced.colleges++, "[college]"));
  for (const [re, to] of PRONOUN) t = t.replace(re, (m) => (replaced.pronouns++, m[0] === m[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to));
  return { text: t, replaced };
}

/** The whole path in the order it runs: injection, then identity. Tone is judged on the raw words. */
export function gate(answer: string): Gated & { blinded: Blinded; tone: GateEvent[] } {
  const s = sanitize(answer);
  const blinded = stripIdentity(s.clean);
  const t = tone(answer);
  const events = [...s.events, ...t];
  if (blinded.replaced.names + blinded.replaced.colleges > 0) events.push({ kind: "identity", detail: `${blinded.replaced.names} name and ${blinded.replaced.colleges} college mentions replaced` });
  return { clean: blinded.text, events, injected: s.injected, blinded, tone: t };
}
