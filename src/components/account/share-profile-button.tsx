"use client";

import { useState } from 'react';

type Props = {
  alias: string;
};

/** Mirrors the Android share button: system share sheet, or copies the link where there is none. */
export default function ShareProfileButton({ alias }: Props) {
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = `${window.location.origin}/account/${encodeURIComponent(alias)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `'${alias}`, url });
      } else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    } catch {
      // Dismissed or not allowed; nothing to report.
    }
  }

  return (
    <button
      type="button"
      onClick={share}
      aria-label="გაზიარება"
      title="გაზიარება"
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-700"
    >
      {copied ? (
        <svg className="w-3.5 h-3.5 text-teal-600" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ) : (
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <path d="m8.59 13.51 6.83 3.98M15.41 6.51l-6.82 3.98" />
        </svg>
      )}
    </button>
  );
}
