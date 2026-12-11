"use client";
import { useState } from "react";

type Key = { id: string; name: string; prefix: string; createdAt: string; lastUsedAt: string | null; revoked: boolean; webhookSecret: string; older: boolean; unreadable: boolean };
type Fresh = { key: string; webhookSecret: string; name: string };

const fmt = (s: string | null) => (s ? new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(s)) : "never");

export function KeyManager({ initial }: { initial: Key[] }) {
  const [keys, setKeys] = useState(initial);
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [rotated, setRotated] = useState<string | null>(null);

  async function refresh() {
    const r = await fetch("/api/keys");
    if (r.ok) setKeys((await r.json()).keys);
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const r = await fetch("/api/keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setError(d.error ?? "Could not create the key.");
    setFresh({ key: d.key, webhookSecret: d.webhookSecret, name: d.name });
    setName("");
    await refresh();
  }

  async function rotate(id: string) {
    setError("");
    setAsking(null);
    const r = await fetch(`/api/keys/${id}/rotate`, { method: "POST" });
    if (!r.ok) setError((await r.json().catch(() => ({}))).error ?? "Could not rotate the secret.");
    else setRotated(id);
    await refresh();
  }

  async function revoke(id: string) {
    setError("");
    const r = await fetch(`/api/keys/${id}`, { method: "DELETE" });
    if (!r.ok) setError((await r.json().catch(() => ({}))).error ?? "Could not revoke the key.");
    await refresh();
  }

  return (
    <div>
      <form onSubmit={create} className="flex flex-wrap items-end gap-3">
        <label className="grow">
          <span className="text-sm text-muted">Key name</span>
          <input className="input mt-1 w-full" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Placement drive" />
        </label>
        <button className="btn btn-accent" disabled={busy}>
          Create key
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-3 text-sm text-bad">
          {error}
        </p>
      )}
      {fresh && (
        <div className="mt-4 rounded-xl border border-good/40 bg-good-soft/60 p-4" role="status">
          <p className="text-sm">
            Copy this now. It is shown once: <b>{fresh.name}</b>
          </p>
          <code className="mt-2 block break-all font-mono text-sm">{fresh.key}</code>
        </div>
      )}
      <ul className="mt-6 divide-y divide-line">
        {keys.length === 0 && <li className="py-3 text-muted">No keys yet.</li>}
        {keys.map((k) => (
          <li key={k.id} className="py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <span className={k.revoked ? "text-faint line-through" : "font-medium"}>{k.name}</span>
              <span className="font-mono text-xs text-muted">
                {k.prefix}… · made {fmt(k.createdAt)} · used {fmt(k.lastUsedAt)}
              </span>
            </div>
            {!k.revoked && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-muted">
                  {k.unreadable ? (
                    "Webhook secret can no longer be read. Rotate it."
                  ) : (
                    <>
                      Webhook secret <code className="ml-1 break-all font-mono">{k.webhookSecret}</code>
                    </>
                  )}
                  {k.older && !k.unreadable && <span className="ml-2 text-faint">older shared secret, rotate to get your own</span>}
                  {rotated === k.id && <span className="ml-2 text-good">New secret in place. Update your receiver.</span>}
                </span>
                <span className="flex items-center gap-4">
                  {asking === k.id ? (
                    <button type="button" className="text-sm text-bad underline-offset-4 hover:underline" onClick={() => rotate(k.id)}>
                      The old secret stops working now. Rotate
                    </button>
                  ) : (
                    <button type="button" className="text-sm text-muted underline-offset-4 hover:underline" onClick={() => setAsking(k.id)}>
                      Rotate webhook secret
                    </button>
                  )}
                  <button type="button" className="text-sm text-bad underline-offset-4 hover:underline" onClick={() => revoke(k.id)}>
                    Revoke
                  </button>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
