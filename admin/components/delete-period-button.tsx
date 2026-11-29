'use client';

import { useState, useTransition } from 'react';
import { deleteCharacterPeriod } from '@/actions/characters';

/** Removes one schedule row, after a confirmation that says so when it is the last one. */
export default function DeletePeriodButton({ periodId, isLast }: { periodId: number; isLast: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function remove() {
    const question = isLast
      ? 'ეს ბოლო განრიგია. წაშლის შემდეგ პერსონაჟი ამ ადგილზე ყოველთვის იქნება. წავშალო?'
      : 'წავშალო ეს განრიგი?';
    if (!window.confirm(question)) return;

    startTransition(async () => {
      const result = await deleteCharacterPeriod(periodId);
      setError(result.ok ? null : result.error);
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={remove}
        disabled={pending}
        aria-label="განრიგის წაშლა"
        title="განრიგის წაშლა"
        className="px-1 text-zinc-500 hover:text-red-600 disabled:opacity-50"
      >
        ✕
      </button>
      {error && (
        <span role="alert" className="text-red-600 dark:text-red-400">
          {error}
        </span>
      )}
    </>
  );
}
