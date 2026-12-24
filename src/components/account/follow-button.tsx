"use client"

import React, { useState } from 'react';
import { followUnfollow } from '@/lib/followActions';

type Props = {
  alias: string;
  initialConnected?: boolean;
};

const UserPlusSvg = () => (
  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="8.5" cy="7" r="4" />
    <path d="M20 8v6M23 11h-6" />
  </svg>
);

const UserCheckSvg = () => (
  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="8.5" cy="7" r="4" />
    <path d="m17 11 2 2 4-4" />
  </svg>
);

const LoadingSvg = () => (
  <svg className="w-4 h-4 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="10" strokeWidth="2" strokeDasharray="15.7 47.1" />
  </svg>
);

export default function FollowButton({ alias, initialConnected = false }: Props) {
  const [connected, setConnected] = useState(Boolean(initialConnected));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFollow(e: React.MouseEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);

    const result = await followUnfollow(alias, connected);
    if (result.success) {
      setConnected(!connected);
    } else {
      setError('ფიქსირდება ხარვეზი, გთხოვ ცადე მოგვაინებით:' + result.error);
    }

    setLoading(false);
  }

  return (
    <div className="shrink-0">
      <button
        onClick={handleFollow}
        disabled={loading}
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition ${connected
          ? 'border border-zinc-300 bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
          : 'bg-teal-600 text-white hover:bg-teal-700'
          } ${loading ? 'opacity-60' : ''}`}
      >
        {loading ? <LoadingSvg /> : connected ? <UserCheckSvg /> : <UserPlusSvg />}
        {connected ? 'გამოწერილია' : 'გამოწერა'}
      </button>
      {error && <p className="text-xs text-red-500 mt-2">{error}</p>}
    </div>
  );
}
