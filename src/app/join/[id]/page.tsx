import { notFound } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { inviteView } from "@/lib/api/invites";
import { HttpError } from "@/lib/http";
import { LEVEL_LABELS, ROLE_LABELS, type Level, type Role } from "@/lib/interview/types";
import { JoinButton } from "../JoinButton";

export const metadata = { title: "Interview" };
export const dynamic = "force-dynamic";

export default async function Join({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await inviteView(id).catch((e) => (e instanceof HttpError ? null : Promise.reject(e)));
  if (!v) notFound();
  const c = v.config;
  return (
    <div className="sheet graph-paper min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <p className="eyebrow">{v.name}</p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">
          {ROLE_LABELS[c.role as Role]}, {LEVEL_LABELS[c.level as Level].toLowerCase()}
        </h1>
        <p className="mt-3 max-w-[34rem] text-muted">
          {c.totalQuestions} questions, spoken out loud, about {c.totalQuestions * 2} minutes. Use Chrome or Edge on a computer with a microphone. You will not see a score. The person who sent this link sees how far you got and a short call.
        </p>
        {v.open ? <JoinButton id={v.id} /> : <p className="mt-8 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">This invite is closed or full. Ask the person who sent it.</p>}
      </main>
    </div>
  );
}
