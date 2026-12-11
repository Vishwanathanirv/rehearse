import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { getSession } from "@/lib/auth/session";
import { roster } from "@/lib/api/invites";
import { HttpError } from "@/lib/http";
import { LEVEL_LABELS, ROLE_LABELS, type Level, type Role } from "@/lib/interview/types";
import { CloseInvite } from "../CloseInvite";
import { CopyLink } from "../CopyLink";

export const metadata = { title: "Invite roster" };
export const dynamic = "force-dynamic";

const fmt = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "UTC" });

export default async function InviteRoster({ params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s || s.guest) redirect("/login");
  const { id } = await params;
  const data = await roster(s.sub, id).catch((e) => (e instanceof HttpError ? null : Promise.reject(e)));
  if (!data) notFound();
  const { invite, rows } = data;
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  return (
    <div className="sheet graph-paper min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <Link href="/invites" className="text-sm text-muted hover:text-ink">
          All invites
        </Link>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">{invite.name}</h1>
        <p className="mt-1 text-sm text-muted">
          {ROLE_LABELS[invite.config.role as Role]} · {LEVEL_LABELS[invite.config.level as Level]} · {invite.config.totalQuestions} questions · {invite.config.strictness === "bar_raiser" ? "bar raiser" : "standard"} · {rows.length} of {invite.cap} places used
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {invite.closedAt ? <span className="text-sm text-muted">Closed</span> : <CopyLink url={`${origin}/join/${invite.id}`} />}
          {!invite.closedAt && <CloseInvite id={invite.id} />}
          <a className="btn btn-ghost h-8 px-3 text-sm" href={`/api/invites/${invite.id}/csv`}>
            Download CSV
          </a>
        </div>
        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead>
              <tr className="text-muted">
                <th className="pb-2 font-normal">Candidate</th>
                <th className="pb-2 font-normal">Started (UTC)</th>
                <th className="pb-2 font-normal">Progress</th>
                <th className="pb-2 text-right font-normal">Overall</th>
                <th className="pb-2 pl-4 font-normal">Call</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="border-t border-line/70 py-4 text-muted">
                    Nobody has started yet.
                  </td>
                </tr>
              )}
              {rows.map((r, i) => (
                <tr key={r.id} className="border-t border-line/70">
                  <td className="py-2">{r.label ?? `Candidate ${rows.length - i}`}</td>
                  <td className="py-2 font-mono tabular-nums text-muted">{fmt.format(r.startedAt)}</td>
                  <td className="py-2 font-mono tabular-nums">
                    {r.status === "completed" ? "Finished" : `${r.answered} of ${r.total}`}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums">{r.overall === null ? "" : Math.round(r.overall)}</td>
                  <td className="py-2 pl-4">{r.call ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-6 max-w-[40rem] text-sm text-muted">
          Names are whatever each person typed. Full transcripts and scorecards are not shown here, and candidates do not see a score. The plain-language call is Arjun&rsquo;s, from the same rules as every practice interview.
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
