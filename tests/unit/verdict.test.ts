import { describe, expect, it } from "vitest";
import { acousticVerdict, pitchSpreadHz, type Heard } from "@/lib/voice/verdict";
import type { VoiceMetrics } from "@/lib/voice/prosody";

const M = (o: Partial<VoiceMetrics> = {}): VoiceMetrics => ({ durationSec: 12, speakingSec: 9, pauses: 2, longestPauseSec: 0.9, pauseRatio: 0.2, pitchMedianHz: 140, pitchSdSemitones: 2.6, pitchRangeSemitones: 7, monotone: false, loudnessSdDb: 4, voicedFrames: 200, ...o });
const H = (o: Partial<Heard> = {}): Heard => ({ metrics: M(), spreadHz: 24, wpm: 138, counted: false, fillers: null, ...o });

describe("pitch spread", () => {
  it("is the standard deviation in Hz of voiced frames only", () => {
    const tr = Array.from({ length: 20 }, (_, i) => ({ f0: i % 2 ? 150 : 130, speech: true }));
    expect(pitchSpreadHz(tr)).toBe(10);
    expect(pitchSpreadHz([...tr, { f0: 400, speech: false }, { f0: null, speech: true }])).toBe(10);
  });
  it("needs enough voice to say anything", () => {
    expect(pitchSpreadHz([{ f0: 130, speech: true }])).toBeNull();
    expect(pitchSpreadHz([])).toBeNull();
  });
});

describe("the one-sentence verdict", () => {
  it("states pace, pitch and pauses, marking the pace as estimated", () => {
    expect(acousticVerdict(H())).toBe("Steady pace, about 138 words a minute (estimated), varied pitch (±24 Hz) and 2 pauses over 0.6 s, the longest 0.9 s.");
  });
  it("drops the estimate mark once words were counted, and adds fillers", () => {
    expect(acousticVerdict(H({ counted: true, fillers: { count: 3, words: 31 } }))).toBe("Steady pace, about 138 words a minute, varied pitch (±24 Hz), 2 pauses over 0.6 s, the longest 0.9 s and 3 filler words in 31.");
  });
  it("names a flat voice and a fast pace plainly", () => {
    expect(acousticVerdict(H({ wpm: 190, metrics: M({ monotone: true, pitchSdSemitones: 1.1, pauses: 0 }), spreadHz: 9 }))).toBe("Fast pace, about 190 words a minute (estimated), flat pitch (±9 Hz) and no pauses over 0.6 s.");
  });
  it("names a slow pace and a very lively voice", () => {
    expect(acousticVerdict(H({ wpm: 95, metrics: M({ pitchSdSemitones: 5.2, pauses: 1 }) }))).toMatch(/^Slow pace, about 95 words a minute \(estimated\), very lively pitch \(±24 Hz\) and 1 pause over/);
  });
  it("says no filler words when there were none", () => {
    expect(acousticVerdict(H({ counted: true, fillers: { count: 0, words: 28 } }))).toMatch(/and no filler words\.$/);
  });
  it("works from pitch alone, and says nothing when it heard too little", () => {
    expect(acousticVerdict(H({ wpm: null }))).toBe("Varied pitch (±24 Hz) and 2 pauses over 0.6 s, the longest 0.9 s.");
    expect(acousticVerdict(H({ wpm: null, metrics: M({ pitchSdSemitones: null }) }))).toBeNull();
  });
});
