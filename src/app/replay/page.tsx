import Link from "next/link";
import { AppHeader } from "@/components/AppHeader";
import { FlightRecorder } from "@/components/replay/FlightRecorder";
import { GOLDEN_KINDS, personaOf, playGolden, type GoldenKind } from "@/lib/engine/golden";

export const metadata = { title: "A graded session" };

const isKind = (s: string | undefined): s is GoldenKind => GOLDEN_KINDS.includes(s as GoldenKind);

export default async function Replay({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { s } = await searchParams;
  const kind: GoldenKind = isKind(s) ? s : "strong";
  const replay = playGolden(kind);
  return (
    <div className="sheet graph-paper min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <p className="eyebrow">A graded session · synthetic candidate</p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">{replay.label}</h1>
        <p className="mt-2 max-w-[44rem] text-muted">{replay.blurb}</p>
        <nav aria-label="Candidates" className="mt-5 flex flex-wrap gap-2">
          {GOLDEN_KINDS.map((k) => (
            <Link key={k} href={`/replay?s=${k}`} aria-current={k === kind ? "page" : undefined} className={`rounded-full px-3.5 py-1.5 text-sm ${k === kind ? "bg-pen text-paper" : "border border-pen/40 text-muted hover:text-ink"}`}>
              {personaOf(k).label}
            </Link>
          ))}
        </nav>
        <p className="mt-4 text-sm text-faint">
          The words are scripted and the voice is generated. Nothing else is: the follow-ups, the scores, the ranges and the call come from the same code that runs a live interview.
        </p>
        <div className="mt-8">
          <FlightRecorder replay={replay} />
        </div>
      </main>
    </div>
  );
}
