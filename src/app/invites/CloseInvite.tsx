"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function CloseInvite({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className="btn btn-ghost h-8 px-3 text-sm"
      onClick={async () => {
        setBusy(true);
        await fetch(`/api/invites/${id}`, { method: "DELETE" });
        router.refresh();
        setBusy(false);
      }}
    >
      Close invite
    </button>
  );
}
