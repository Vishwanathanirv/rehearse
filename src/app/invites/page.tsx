import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { getSession } from "@/lib/auth/session";
import { listInvites } from "@/lib/api/invites";
import { LEVEL_LABELS, ROLE_LABELS, type Level, type Role } from "@/lib/interview/types";
import { CopyLink } from "./CopyLink";
import { NewInvite } from "./NewInvite";

export const metadata = { title: "Invite link" };
export const dynamic = "force-dynamic";

export default async function Invites() {
  const s = await getSession();
  if (!s || s.guest) redirect("/login");
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const rows = await listInvites(s.sub);
  return (
    <div className="sheet graph-paper min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight">Invite link</h1>
        <p className="mt-2 max-w-[40rem] text-muted">One link for a cohort. Everyone who opens it gets their own interview. You see who started, how far they got and how it went.</p>
        <div className="mt-8">
          <NewInvite />
        </div>
        {rows.length > 0 && (
          <section aria-label="Your invites" className="mt-12">
            <h2 className="border-b-[1.5px] border-pen/70 pb-2 font-display text-xl font-semibold">Your invites</h2>
            <ul className="mt-4 grid gap-4">
              {rows.map((r) => (
                <li key={r.id} className="card p-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <Link href={`/invites/${r.id}`} className="font-medium hover:underline">
                      {r.name}
                    </Link>
                    <span className="text-sm text-muted">
                      {ROLE_LABELS[r.config.role as Role]} · {LEVEL_LABELS[r.config.level as Level]} · {r.started} started, {r.done} finished{r.closedAt ? " · closed" : ""}
                    </span>
                  </div>
                  {!r.closedAt && (
                    <div className="mt-3">
                      <CopyLink url={`${origin}/join/${r.id}`} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
