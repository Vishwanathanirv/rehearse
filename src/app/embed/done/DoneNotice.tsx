"use client";
import { useEffect } from "react";

/** Tells the page that opened this window the interview is over. The message carries no result. */
export function DoneNotice() {
  useEffect(() => {
    window.opener?.postMessage({ source: "rehearse", type: "completed" }, "*");
  }, []);
  return (
    <div className="max-w-sm text-center">
      <h1 className="font-display text-2xl font-semibold tracking-tight">Thank you</h1>
      <p className="mt-3 text-muted">That&apos;s everything. The team will be in touch.</p>
      <button type="button" className="btn btn-accent mt-6" onClick={() => window.close()}>
        Close this window
      </button>
    </div>
  );
}
