import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-line/70">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 text-sm text-muted sm:px-6">
        <Link href="/rigor" className="hover:text-ink">
          Rigor
        </Link>
        <Link href="/developers" className="hover:text-ink">
          Developers
        </Link>
        <Link href="/replay" className="hover:text-ink">
          Graded session
        </Link>
        <Link href="/invites" className="hover:text-ink">
          Invite link
        </Link>
      </div>
    </footer>
  );
}
