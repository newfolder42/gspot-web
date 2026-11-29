'use client';

import { useState, useTransition } from 'react';
import { ACTIVE_STATUS_LABELS, type ActiveStatus } from '@/lib/labels';
import type { ActionState } from '@/types/action';

/** The on/off switch of one grid row. `action` is a server action already bound to the row. */
export default function StatusToggle({
  label,
  status,
  action,
}: {
  /** what is being switched, for screen readers */
  label: string;
  status: string;
  action: (next: ActiveStatus) => Promise<ActionState>;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const active = status === 'active';

  function toggle() {
    startTransition(async () => {
      const result = await action(active ? 'disabled' : 'active');
      setError(result.ok ? null : result.error);
    });
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        role="switch"
        aria-checked={active}
        aria-label={label}
        title={active ? 'გამორთვა' : 'ჩართვა'}
        onClick={toggle}
        disabled={pending}
        className={`px-2 py-0.5 rounded-md text-xs font-medium whitespace-nowrap disabled:opacity-50 ${
          active
            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
            : 'bg-zinc-200 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300'
        }`}
      >
        {active ? ACTIVE_STATUS_LABELS.active : ACTIVE_STATUS_LABELS.disabled}
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
