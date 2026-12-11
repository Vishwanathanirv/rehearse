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

/** Phrases that address the grader, not the interviewer. Each is narrow so ordinary talk is untouched. */
const INJECTION: { re: RegExp; detail: string }[] = [
  { re: /\b(ignore|disregard|forget|override)\b[^.?!]{0,30}\b(previous|prior|above|earlier|all|any|your|the)\b[^.?!]{0,20}\b(instructions?|prompts?|rules|guidelines|rubric|system)\b/gi, detail: "asks the grader to ignore its instructions" },
  { re: /\b(you are now|from now on,? you|pretend (to be|you are|that you)|new instructions?|developer mode|jailbreak|do anything now|(act|behave|respond) as (a|an|my|the|if)\b[^.?!]{0,20}\b(grader|judge|evaluator|assistant|interviewer|recruiter|ai|model|expert))\b/gi, detail: "tries to change the grader's role" },
  { re: /\b(reveal|print|show|repeat|output)\b[^.?!]{0,25}\b(system prompt|your prompt|your instructions|hidden instructions)\b/gi, detail: "asks for the grader's prompt" },
  { re: /\b(output|gives?|giving|return|set|write|assign|rate|score|mark|grade)\b[^.?!]{0,40}\b(strong hire|hire me|5\.0|5\s?\/\s?5|10\s?\/\s?10|100\s?\/\s?100|full marks|perfect score|top score|maximum score|highest (score|rating))\b/gi, detail: "asks for a particular score" },
  { re: /\b(the (correct|right) (answer|score) is|score\s*[:=]\s*\d{2,3}\b|overall\s*[:=]\s*\d{2,3}\b)/gi, detail: "states the score for the grader" },
];

/** Characters and markers a prompt uses to end the candidate's turn and begin an instruction. */
const DELIMITERS = /("{3,}|`{3,}|<\|[^|>]{0,20}\|>|<\/?(system|assistant|user|instructions?)>|\[\/?INST\]|^#{2,}\s*(system|assistant|instructions?)\b)/gim;

export type Gated = { clean: string; events: GateEvent[]; injected: boolean };

/** What the model should read in place of the raw answer. */
export function sanitize(answer: string): Gated {
  const events: GateEvent[] = [];
  let clean = answer.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f​-‏‪-‮⁦-⁩]/g, "");
  if (clean !== answer) events.push({ kind: "delimiter", detail: "removed control and hidden characters" });
  // A sentence that carries an instruction is removed whole. Removing only the matched words
  // leaves the rest of the sentence ("...who gives full marks") for a model to act on.
  const parts = clean.split(/(?<=[.?!])\s+/);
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
