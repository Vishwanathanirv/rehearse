"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LEVEL_LABELS, ROLE_LABELS } from "@/lib/interview/types";
import { CopyLink } from "./CopyLink";

const field = "mt-1 w-full rounded-lg border border-line bg-transparent p-2.5 text-sm";

export function NewInvite() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [role, setRole] = useState("backend");
  const [level, setLevel] = useState("junior");
  const [focus, setFocus] = useState("technical");
  const [count, setCount] = useState(6);
  const [strict, setStrict] = useState("standard");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setUrl("");
    const r = await fetch("/api/invites", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, role, level, focus, totalQuestions: count, strictness: strict }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setError(d.error ?? "Could not create the invite.");
    setUrl(d.url);
    setName("");
    router.refresh();
  }

  return (
    <form onSubmit={create} className="card grid gap-4 p-6 sm:grid-cols-2">
      <label className="block text-sm sm:col-span-2">
        <span className="text-muted">Name, for your own list</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required className={field} />
      </label>
      <label className="block text-sm">
        <span className="text-muted">Role</span>
        <select value={role} onChange={(e) => setRole(e.target.value)} className={field}>
          {Object.entries(ROLE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        <span className="text-muted">Level</span>
        <select value={level} onChange={(e) => setLevel(e.target.value)} className={field}>
          {Object.entries(LEVEL_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        <span className="text-muted">Type</span>
        <select value={focus} onChange={(e) => setFocus(e.target.value)} className={field}>
          <option value="technical">Technical</option>
          <option value="behavioral">Behavioural</option>
          <option value="mixed">Mixed</option>
        </select>
      </label>
      <label className="block text-sm">
        <span className="text-muted">Bar</span>
        <select value={strict} onChange={(e) => setStrict(e.target.value)} className={field}>
          <option value="standard">Standard</option>
          <option value="bar_raiser">Bar raiser</option>
        </select>
      </label>
      <label className="block text-sm sm:col-span-2">
        <span className="text-muted">Questions: {count}</span>
        <input type="range" min={3} max={10} value={count} onChange={(e) => setCount(Number(e.target.value))} className="mt-2 w-full max-w-sm accent-[var(--accent)]" aria-label="Number of questions" />
      </label>
      {error && (
        <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad sm:col-span-2">
          {error}
        </p>
      )}
      <div className="sm:col-span-2">
        <button className="btn btn-accent" disabled={busy}>
          {busy ? "Creating…" : "Create invite link"}
        </button>
      </div>
      {url && (
        <div className="sm:col-span-2">
          <CopyLink url={url} />
        </div>
      )}
    </form>
  );
}
