"use client";
import { useState } from "react";

export function JoinButton({ id }: { id: string }) {
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setBusy(true);
    setError("");
    const r = await fetch(`/api/join/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      setError(d.error ?? "Could not start.");
      setBusy(false);
      return;
    }
    window.location.assign(d.candidateUrl);
  }

  return (
    <div className="mt-8 max-w-sm">
      <label className="block text-sm">
        <span className="text-muted">Your name, shown to whoever sent you this link</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} className="mt-1 w-full rounded-lg border border-line bg-transparent p-2.5 text-sm" />
      </label>
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
          {error}
        </p>
      )}
      <button className="btn btn-accent mt-5" onClick={() => void start()} disabled={busy}>
        {busy ? "Preparing…" : "Start the interview"}
      </button>
    </div>
  );
}
