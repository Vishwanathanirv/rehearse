/**
 * The three-rung ladder. A short architectural claim ("I would add an index on user id") is a
 * claim, not an answer. Arjun asks for the cost, then the failure mode, then a number, and
 * stops at the first rung the candidate cannot climb.
 *
 * Everything here is deterministic text rules: the same answer always climbs the same rungs.
 * That is the point. It can be tested, and a score never depends on a model's mood.
 */

export type Rung = 1 | 2 | 3;
export type Category = "index" | "cache" | "queue" | "scale" | "concurrency" | "tool";

export type Claim = { category: Category; text: string };

export type Ladder = {
  category: Category;
  claim: string;
  /** Which rungs the candidate has cleared, rung 1 to 3. */
  cleared: [boolean, boolean, boolean];
  /** The rung that was asked and not cleared, if the ladder ended there. */
  failedAt: Rung | null;
  /** Hints given along the way. A hint stops a rung counting toward the confidence band. */
  hints: number;
};

type Detector = { claim: RegExp; rungs: [RegExp, RegExp, RegExp]; ask: [string, string, string]; senior: [string, string, string] };

/** A figure with a unit that says what was measured: 80 ms, 3x, 40%, 50 million rows, p95. */
const FIGURE = /(\b\d[\d,.]*\s?(k|m|ms|s|sec|seconds|x|%|percent|qps|rps|req\/s|rows|records|users|requests)\b|\bp(50|90|95|99)\b|\b\d+\s?(to|->|→)\s?\d+\b|\b(from|down from|up from)\s+\d)/i;

const DETECT: Record<Category, Detector> = {
  index: {
    claim: /\b(add|create|put|use|build)\b[^.?!]{0,40}\bindex(es)?\b|\bindex(ing)?\s+(on|the|that)\b/i,
    rungs: [
      /\b(write|writes|insert|inserts|update|updates|slower|slows|overhead|storage|disk|space|memory|maintain|maintenance|bloat|extra work|trade-?off)\b/i,
      /\b(cardinality|selectivity|low[- ]selectiv|function|wrap(ped)?|cast|implicit|leading wildcard|like\s+'?%|small table|stale statistics|statistics|planner|sequential scan|seq scan|full scan|or\s+condition|not used|ignore[sd]?|skip[sd]?)\b/i,
      FIGURE,
    ],
    ask: [
      "What does that index cost you on write-heavy traffic?",
      "When would Postgres ignore that index completely?",
      "What p95 latency drop would you expect on 50 million rows?",
    ],
    senior: [
      "Every index is extra work on each insert and update, and it takes space, so on a write-heavy table I index only the columns the hot queries filter on.",
      "The planner skips it when the column has low selectivity, when the query wraps the column in a function or an implicit cast, or when the table is small enough that a scan is cheaper.",
      "On 50 million rows a lookup by user id falls from a full scan of seconds to a few milliseconds, so I would expect p95 to drop by two orders of magnitude, and I would confirm it with EXPLAIN ANALYZE.",
    ],
  },
  cache: {
    claim: /\b(cach(e|es|ing)|redis|memcached|cdn)\b/i,
    rungs: [
      /\b(stale|staleness|consisten|invalidat|expire|expiry|ttl|freshness|out of date|memory|eviction|cost|trade-?off)\b/i,
      /\b(cold|stampede|thundering|hot key|expires? at once|miss(es)?|evict|down|crash|fail|fallback|avalanche|penetration)\b/i,
      FIGURE,
    ],
    ask: [
      "What are you giving up by serving from a cache instead of the source?",
      "What happens to the database when that cache goes cold, or a hot key expires for everyone at once?",
      "What hit rate would you need before it pays for itself, and what would p95 look like?",
    ],
    senior: [
      "I trade freshness for speed: readers can see stale data until the entry expires or is invalidated, and I pay for the memory.",
      "When the cache is cold or a hot key expires for everyone at once, every request falls through to the database together, so I add request coalescing, jittered expiry and a fallback.",
      "Past roughly an 80% hit rate the database load drops about fivefold, and I would expect p95 to fall from tens of milliseconds to a few, which I would verify on real traffic.",
    ],
  },
  queue: {
    claim: /\b(queue|queues|kafka|rabbit(mq)?|sqs|pub\/?sub|message broker|event[- ]driven|background job|worker)\b/i,
    rungs: [
      /\b(latency|delay|complexity|eventual|ordering|async(hronous)?|operate|operational|extra moving|trade-?off|cost)\b/i,
      /\b(crash(es|ed)?|redeliver|retry|retries|duplicate|idempoten|at[- ]least[- ]once|dead[- ]letter|dlq|poison|ack|lost|exactly[- ]once)\b/i,
      FIGURE,
    ],
    ask: [
      "What does the queue cost you compared with calling the service directly?",
      "What happens to a message when the consumer crashes halfway through?",
      "How much lag would you tolerate, and how would you measure it?",
    ],
    senior: [
      "It adds latency and another system to run, and the caller no longer gets an answer straight away, in return for absorbing bursts and isolating failures.",
      "The message is redelivered, so the handler has to be idempotent, with retries, a dead-letter queue and a poison-message limit.",
      "I would tolerate a few seconds of lag for this flow and alert when consumer lag passes about thirty seconds, measured as oldest-message age.",
    ],
  },
  scale: {
    claim: /\b(shard(s|ed|ing)?|partition(s|ed|ing)?|horizontal(ly)? scal\w*|load[- ]balanc\w*|replica(s|tion)?|microservices?|scale out|autoscal\w*)\b/i,
    rungs: [
      /\b(complexity|join|joins|cross[- ]shard|transaction|consisten|network|operate|operational|coordination|rebalanc|cost|trade-?off)\b/i,
      /\b(lag|falls? behind|fail(s|ure|over)?|split[- ]brain|hot (shard|partition|key)|skew|uneven|rebalanc|outage|partition tolerance|down)\b/i,
      FIGURE,
    ],
    ask: [
      "What does splitting it up cost you that a single node didn't?",
      "What breaks first when one shard or replica falls behind or fails?",
      "At what load would you need it, and how do you know?",
    ],
    senior: [
      "Cross-shard joins and transactions get hard, I take on rebalancing and more to operate, so I stay on one node until the numbers force the split.",
      "A replica that falls behind serves stale reads, a hot shard takes uneven load, and a failover can lose recent writes, so I plan for each of those.",
      "I would split when one node passes about 70% CPU at peak or the working set no longer fits in memory, and I would have the graphs to show it.",
    ],
  },
  concurrency: {
    claim: /\b(lock|locks|locking|mutex|semaphore|thread|threads|threaded|concurren\w*|parallel\w*|async|race condition)\b/i,
    rungs: [
      /\b(contention|overhead|block(s|ing)?|slower|complexity|context switch|deadlock|throughput|latency|cost|trade-?off)\b/i,
      /\b(deadlock|race|interleav|lost update|stale read|starv\w*|livelock|reorder|corrupt|visibility|ordering)\b/i,
      FIGURE,
    ],
    ask: [
      "What does the lock or the parallelism cost you in the normal case?",
      "Walk me through a sequence of events that would still corrupt the data.",
      "What throughput change would you expect, and how would you measure it?",
    ],
    senior: [
      "Locks add contention and context switching even when nothing conflicts, so I keep the critical section small and measure before widening it.",
      "Two threads read the same balance, both subtract, and one write is lost, unless the read and write are one atomic step.",
      "I would expect roughly linear gains up to the core count and then a flat line, and I would measure requests per second under a fixed load before and after.",
    ],
  },
  tool: {
    claim: /\b(kafka|kubernetes|k8s|docker|redis|postgres(ql)?|mongo(db)?|elasticsearch|graphql|grpc|terraform|spark|airflow|cassandra|dynamodb|react|next\.?js|rabbitmq)\b/i,
    rungs: [
      /\b(because|instead of|rather than|over|alternative|compared (to|with)|trade-?off|versus|vs\.?|cost|downside)\b/i,
      /\b(fail(s|ed|ure)?|crash(es)?|outage|timeout|retry|bottleneck|breaks?|limit|spike|backpressure|fallback|degrad\w*)\b/i,
      FIGURE,
    ],
    ask: [
      "Why that over the alternatives?",
      "What fails first when the load goes up tenfold?",
      "What number changed, before and after?",
    ],
    senior: [
      "I picked it over the simpler option because of a specific need, and I know what it costs: another system to run and a steeper learning curve.",
      "The first thing to give is the single stateful piece, so I would watch its saturation and have a fallback ready before the spike, not after.",
      "Median latency fell from about 300 ms to 40 ms and the error rate halved, measured over a week of production traffic.",
    ],
  },
};

const ORDER: Category[] = ["index", "cache", "queue", "scale", "concurrency", "tool"];

/** "I would add", "we used", "I'd put": the speaker is proposing or reporting a choice. */
const PROPOSAL = /\b(?:i|we)(?:'d|\s+(?:would|could|will|should|can|might))?\s+(?:also\s+|probably\s+|just\s+|first\s+)?(?:add|use|used|put|create|build|built|set up|introduce|go with|choose|pick|move to|switch to|shard|partition|cache|index|queue|scale|replicate|deploy|run)\b/i;

export const rungQuestion = (category: Category, rung: Rung) => DETECT[category].ask[rung - 1];
export const seniorAnswer = (category: Category, rung: Rung) => DETECT[category].senior[rung - 1];
export const rungCleared = (category: Category, rung: Rung, text: string) => DETECT[category].rungs[rung - 1].test(text);

/**
 * Whether an answer makes an architectural claim that deserves the ladder. A long, reasoned answer
 * that already shows depth does not need it; a short answer that only names the move does.
 */
export function findClaim(answer: string): Claim | null {
  const text = answer.trim();
  if (text.length < 8) return null;
  const sentences = text.split(/(?<=[.?!])\s+/);
  for (const category of ORDER) {
    const d = DETECT[category];
    // The sentence has to propose the thing ("I would add...", "we used..."), not just mention it in passing.
    const s = sentences.find((x) => d.claim.test(x) && PROPOSAL.test(x));
    if (s) return { category, text: s.trim() };
  }
  return null;
}

/**
 * Start a ladder from the answer that made the claim. Rungs the answer already clears are
 * credited at once, so nobody is asked what they just told us. Returns null when the answer is
 * not a bare claim: it climbs all three rungs, or it is long and reasoned.
 */
export function startLadder(answer: string): Ladder | null {
  const claim = findClaim(answer);
  if (!claim) return null;
  const words = answer.trim().split(/\s+/).length;
  const cleared: [boolean, boolean, boolean] = [false, false, false];
  for (let r = 0; r < 3; r++) {
    // Climb in order: a figure with no reason behind it does not clear rung 3.
    if (r > 0 && !cleared[r - 1]) break;
    cleared[r] = rungCleared(claim.category, (r + 1) as Rung, answer);
  }
  if (cleared.every(Boolean)) return null;
  // A developed answer that already states the cost does not need to be cross-examined.
  if (words > 40 && cleared[0]) return null;
  return { category: claim.category, claim: claim.text, cleared, failedAt: null, hints: 0 };
}

/** The next rung to ask, or null when the ladder is finished (all cleared, or one was failed). */
export function nextRung(l: Ladder): Rung | null {
  if (l.failedAt) return null;
  const i = l.cleared.findIndex((c) => !c);
  return i < 0 ? null : ((i + 1) as Rung);
}

export const nextQuestion = (l: Ladder): string | null => {
  const r = nextRung(l);
  return r ? rungQuestion(l.category, r) : null;
};

/** Record the answer to the rung just asked. Stops at the first rung that is not cleared. */
export function climb(l: Ladder, answer: string, opts: { hinted?: boolean } = {}): Ladder {
  const rung = nextRung(l);
  if (!rung) return l;
  const next: Ladder = { ...l, cleared: [...l.cleared] as Ladder["cleared"], hints: l.hints + (opts.hinted ? 1 : 0) };
  if (rungCleared(l.category, rung, answer)) next.cleared[rung - 1] = true;
  else next.failedAt = rung;
  return next;
}

export type LadderOutcome = {
  /** Rungs cleared in a row from the bottom. */
  depth: 0 | 1 | 2 | 3;
  /** Rung 2 or deeper, with no hints: the only thing that lets a topic's lower bound rise. */
  tightens: boolean;
  /** A claim was made and the candidate could not support it. */
  bluffed: boolean;
};

export function outcome(l: Ladder | null | undefined): LadderOutcome {
  if (!l) return { depth: 0, tightens: true, bluffed: false };
  let depth = 0;
  while (depth < 3 && l.cleared[depth]) depth++;
  const bluffed = l.failedAt !== null && depth < 2;
  return { depth: depth as LadderOutcome["depth"], tightens: depth >= 2 && l.hints === 0, bluffed };
}

/** What a senior candidate says at each rung the candidate missed, for the report. */
export function counterfactual(l: Ladder): { rung: Rung; asked: string; senior: string }[] {
  const out: { rung: Rung; asked: string; senior: string }[] = [];
  for (let r = 1; r <= 3; r++) {
    if (l.cleared[r - 1]) continue;
    out.push({ rung: r as Rung, asked: rungQuestion(l.category, r as Rung), senior: seniorAnswer(l.category, r as Rung) });
    break; // the first missed rung is the one to learn; the rest follow from it
  }
  return out;
}
