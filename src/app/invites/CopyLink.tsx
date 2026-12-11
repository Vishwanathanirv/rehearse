"use client";
import { useState } from "react";

export function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <code className="break-all rounded bg-black/20 px-2 py-1 font-mono text-xs">{url}</code>
      <button
        type="button"
        className="btn btn-ghost h-8 px-3 text-sm"
        onClick={async () => {
          await navigator.clipboard.writeText(url).catch(() => {});
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
      >
        {done ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
