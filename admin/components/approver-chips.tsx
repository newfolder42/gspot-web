'use client';

import { useState, useTransition } from 'react';
import { removeApprover } from '@/actions/approvers';
import type { ApproverUser } from '@/lib/offers';

/** A character's listed approvers, one chip each, with a way to remove every one. */
export default function ApproverChips({
  characterId,
  characterName,
  approvers,
}: {
  characterId: number;
  characterName: string;
  approvers: ApproverUser[];
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function remove(user: ApproverUser) {
    if (!window.confirm(`'${user.alias} აღარ იყოს „${characterName}“-ს დამდასტურებელი?`)) return;

    startTransition(async () => {
      const result = await removeApprover(characterId, user.user_id);
      setError(result.ok ? null : result.error);
    });
  }

  if (approvers.length === 0) {
    return <span className="text-xs text-zinc-500 dark:text-zinc-400">სია ცარიელია</span>;
  }

  return (
    <div className="space-y-1">
      <ul className="flex flex-wrap gap-1">
        {approvers.map((a) => (
          <li
            key={a.user_id}
            className="inline-flex items-center gap-1 rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-xs"
          >
            <span>&apos;{a.alias}</span>
            {!a.active && <span className="text-red-600 dark:text-red-400">· აღარ არის წევრი</span>}
            <button
              type="button"
              onClick={() => remove(a)}
              disabled={pending}
              aria-label={`დამდასტურებლის წაშლა: ${a.alias}`}
              title="წაშლა"
              className="px-1 text-zinc-500 hover:text-red-600 disabled:opacity-50"
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
