import { z } from "zod";
import { FOCUSES, LEVELS, ROLES } from "@/lib/interview/types";

export const SignupInput = z.object({
  name: z.string().trim().min(1, "Enter your name").max(60),
  email: z.string().trim().email("Enter a valid email").max(120),
  password: z.string().min(8, "Use at least 8 characters").max(128),
});

export const LoginInput = z.object({
  email: z.string().trim().email("Enter a valid email").max(120),
  password: z.string().min(1, "Enter your password").max(128),
});

export const NewInterviewInput = z.object({
  role: z.enum(ROLES),
  level: z.enum(LEVELS),
  focus: z.enum(FOCUSES),
  totalQuestions: z.number().int().min(3).max(10),
  targets: z.array(z.string().trim().min(1).max(60)).max(6).optional(),
  /** Read once to pick topics, never stored. */
  resumeText: z.string().max(20_000).optional(),
  jdText: z.string().max(20_000).optional(),
});

const n = (max: number) => z.number().finite().min(0).max(max);
const nn = (max: number) => n(max).nullable();

/** Summary numbers from the in-browser voice analysis; never raw audio. */
export const VoiceInput = z.object({
  durationSec: n(1800),
  speakingSec: n(1800),
  pauses: z.number().int().min(0).max(2000),
  longestPauseSec: n(1800),
  pauseRatio: n(1),
  pitchMedianHz: nn(1000),
  pitchSdSemitones: nn(48),
  pitchRangeSemitones: nn(96),
  monotone: z.boolean().nullable(),
  loudnessSdDb: nn(120),
  voicedFrames: z.number().int().min(0).max(1_000_000),
});

/** Summary numbers from in-browser face tracking; never images. */
export const VideoInput = z.object({
  durationSec: n(1800),
  frames: z.number().int().min(0).max(100_000),
  faceVisiblePct: n(100),
  eyeContactPct: n(100),
  lookAways: z.number().int().min(0).max(5000),
  smilePct: n(100),
  movement: n(100),
  framing: z.enum(["good", "too far", "too close", "off-centre"]),
  lighting: z.enum(["good", "dark", "too bright"]),
  expression: z.string().max(20).nullable(),
});

const num = (max: number) => z.number().finite().min(0).max(max);
const text = (max: number) => z.string().trim().max(max);

/** What the scratchpad may save: measured numbers. Never the code. */
export const ScratchInput = z.object({
  code: z
    .object({
      task: z.enum(["first-duplicate", "two-sum", "merge-intervals"]),
      language: z.enum(["javascript", "python"]).default("javascript"),
      passed: z.number().int().min(0).max(30),
      total: z.number().int().min(1).max(30),
      growth: z
        .object({
          label: text(20),
          tooFast: z.boolean(),
          slope: z.number().finite().min(-5).max(10).nullable(),
          good: text(20),
          slower: z.boolean(),
          stoppedAt: z.number().int().min(0).max(1_000_000).nullable(),
          samples: z.array(z.object({ n: z.number().int().min(1).max(1_000_000), ms: num(600_000) })).max(8),
        })
        .nullable(),
      provenance: z.object({
        typed: num(1_000_000),
        pasted: num(1_000_000),
        pastes: num(100_000),
        blocks: num(100_000),
        largestPaste: num(1_000_000),
        pastedShare: z.number().min(0).max(1),
        blurs: num(100_000),
        blurredSec: num(1_000_000),
        longestBurst: num(1_000_000),
        sessionSec: num(10_000_000),
      }),
    })
    .nullable(),
});
export type ScratchPayload = z.infer<typeof ScratchInput>;

export const AnswerInput = z.object({
  answer: z.string().trim().min(1, "Say an answer first").max(6000),
  durationSec: z.number().min(0).max(1800),
  voice: VoiceInput.optional(),
  video: VideoInput.optional(),
});

/** The candidate's reply to "Do you have any questions for me?" (empty means none). */
export const ClosingInput = z.object({ question: z.string().trim().max(2000).default("") });
