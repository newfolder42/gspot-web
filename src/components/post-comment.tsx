"use client";

import { useState, useRef, useEffect } from 'react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import type { PostCommentType } from '@/types/post-comment';
import TimePassed from '@/components/common/time-passed';
import { addCommentAction } from '@/actions/comments';
import { ReplyIcon, MapPinIcon, CameraIcon, ChevronDownIcon, ChevronUpIcon } from '@/components/icons';
import { getInitials } from '@/lib/getInitials';
import UserLink from '@/components/common/user-link';
import VoteButtons from '@/components/votes/vote-buttons';
import RewardButton from '@/components/rewards/reward-button';
import ImageLightbox from '@/components/common/image-lightbox';
import PostItemsOverlay from '@/components/inventory/post-items-overlay';
import { formatDistance } from '@/types/hide-and-seek';
import { EyeIcon, CheckmarkCircleIcon, LockIcon } from '@/components/icons';

type PostCommentProps = {
  comment: PostCommentType;
  depth?: number;
  currentUser: string;
  postId: number;
  postAuthorAlias: string;
  /** The viewer hosts this game — only they can give ცხელა/თბილა/ცივა on a check. */
  isHideAndSeekHost?: boolean;
  /** False for a signed-in viewer who is not a member of the zone: read-only, no reply/vote/reward. */
  canInteract?: boolean;
  onCommentAdded: (comment: PostCommentType) => void;
};

const MAX_EXPANDED_DEPTH = 5;

/** The thread line is neutral; only the comment a link points at (?commentId=) gets the brand colour. */
const LINE_COLOR = 'border-zinc-300 dark:border-zinc-700';
const LINE_COLOR_TARGET = 'border-teal-500';

function containsComment(comment: PostCommentType, id: number): boolean {
  return comment.id === id || comment.children.some((child) => containsComment(child, id));
}

export default function PostComment({
  comment,
  depth = 0,
  currentUser,
  postId,
  postAuthorAlias,
  isHideAndSeekHost = false,
  canInteract = true,
  onCommentAdded,
}: PostCommentProps) {
  const [showReplyForm, setShowReplyForm] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const rawTargetId = useSearchParams().get('commentId');
  const targetId = rawTargetId && /^\d+$/.test(rawTargetId) ? Number(rawTargetId) : null;
  const isTarget = targetId === comment.id;
  const [collapsed, setCollapsed] = useState(false);
  // deep replies start folded; fold open the ones on the way down to the linked comment
  const [showReplies, setShowReplies] = useState(
    depth < MAX_EXPANDED_DEPTH || (targetId !== null && comment.children.some((child) => containsComment(child, targetId)))
  );
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (showReplyForm) {
      textareaRef.current?.focus();
    }
  }, [showReplyForm]);

  useEffect(() => {
    if (isTarget) {
      headerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [isTarget]);

  const handleReply = async () => {
    const trimmed = replyBody.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      const newComment = await addCommentAction(postId, trimmed, comment.id);
      if (newComment) {
        onCommentAdded(newComment);
        setShowReplies(true);
        setReplyBody('');
        setShowReplyForm(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isDeleted = !!comment.deletedAt;
  const isGuess = comment.type === 'gps-guess-comment' || comment.type === 'gps-photo-guess-comment';
  const isPhotoGuess = comment.type === 'gps-photo-guess-comment';
  const isCheck = comment.type === 'hide-and-seek-check-comment';
  const isJoin = comment.type === 'hide-and-seek-join-comment';
  // absent means the game is still running and the viewer is neither the seeker nor the host
  const checkPhotoHidden = isCheck && !comment.metadata?.imageUrl;
  const isPostAuthor = comment.author === postAuthorAlias;
  const hasChildren = comment.children.length > 0;
  const lineColor = isTarget ? LINE_COLOR_TARGET : LINE_COLOR;
  // A top-level comment has no thread line; when it is the linked one it gets one in the
  // page gutter (negative margin cancels the padding) so the text does not shift.
  const wrapperClass = depth > 0
    ? `pl-3 border-l-2 ${lineColor} ${collapsed ? `rounded-b-lg` : ''}`
    : isTarget
      ? `-ml-3.5 pl-3 border-l-2 ${lineColor}`
      : '';
  const initials = getInitials(comment.author);
  const collapsedPreview = isDeleted
    ? 'კომენტარი წაიშალა'
    : isJoin
      ? 'ჩაერთო ძებნაში'
    : isCheck
      ? (comment.metadata?.found ? 'იპოვა!' : comment.metadata?.distance != null ? formatDistance(comment.metadata.distance) : 'შემოწმება')
    : isGuess
      ? [
        comment.metadata?.score != null ? `${comment.metadata.score}` : null,
        comment.metadata?.distance != null ? `${comment.metadata.distance.toLocaleString('ka-GE')} მ` : null,
      ].filter(Boolean).join(' • ') || 'გამოცნობა'
      : comment.body.replace(/\s+/g, ' ').trim() || 'კომენტარი';

  return (
    <div className={wrapperClass}>
      <div className="py-2">
        {/* Header */}
        <div ref={headerRef} className="flex items-center gap-2 mb-1">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="relative flex-shrink-0 w-6 h-6 rounded-full bg-zinc-200 dark:bg-zinc-700 flex items-center justify-center text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:opacity-80 select-none"
            aria-label={collapsed ? 'expand comment' : 'collapse comment'}
            title={collapsed ? 'გაშლა' : 'დაკეცვა'}
          >
            {initials}
            <span className="absolute -bottom-1 -right-1 inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-300">
              {collapsed ? <ChevronDownIcon className="w-2.5 h-2.5" /> : <ChevronUpIcon className="w-2.5 h-2.5" />}
            </span>
          </button>
          <UserLink alias={comment.author} level={comment.authorLevel} className="text-xs" />
          {isPostAuthor && (
            <span className="inline-flex items-center text-xs font-semibold text-teal-600 dark:text-teal-400">
              ავტორი
            </span>
          )}
          {isGuess && (
            <span
              className="inline-flex items-center text-teal-600 dark:text-teal-400"
              title={isPhotoGuess ? 'გამოცნობა ადგილზე' : 'გამოცნობა'}
              aria-label={isPhotoGuess ? 'გამოცნობა ადგილზე' : 'გამოცნობა'}
            >
              {isPhotoGuess ? <CameraIcon className="w-3 h-3" /> : <MapPinIcon className="w-3 h-3" />}
            </span>
          )}
          {(isCheck || isJoin) && (
            <span className="inline-flex items-center text-teal-600 dark:text-teal-400" title="დამალობანა" aria-label="დამალობანა">
              <EyeIcon className="w-3 h-3" />
            </span>
          )}
          <span className="text-xs text-zinc-400">•</span>
          <TimePassed date={comment.createdAt} className="text-xs text-zinc-400" />
          {collapsed && (
            <span className="text-xs text-zinc-500 dark:text-zinc-400 truncate max-w-[45vw] sm:max-w-[28rem]">
              • {collapsedPreview}
            </span>
          )}
        </div>

        {/* Body */}
        {!collapsed && (
          <div>
            {isDeleted ? (
              <p className="text-xs italic text-zinc-400 mb-1">კომენტარი წაიშალა</p>
            ) : isJoin ? (
              <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-1">ჩაერთო ძებნაში</p>
            ) : isCheck ? (
              <div className="mb-1 space-y-1.5">
                {comment.metadata?.imageUrl ? (
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    className="block w-52 h-40 rounded-md overflow-hidden border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 cursor-zoom-in"
                    aria-label="ფოტოს გახსნა"
                    title="გახსნა"
                  >
                    <Image
                      src={comment.metadata.imageVariants?.thumb ?? comment.metadata.imageUrl}
                      alt="hide and seek check"
                      width={208}
                      height={160}
                      className="w-full h-full object-contain"
                    />
                  </button>
                ) : checkPhotoHidden ? (
                  <div className="flex w-52 h-40 items-center justify-center gap-1.5 rounded-md border border-dashed border-zinc-300 dark:border-zinc-700 text-xs text-zinc-400">
                    <LockIcon className="w-3.5 h-3.5" />
                    ფოტო თამაშის ბოლოს
                  </div>
                ) : null}
                <div className="text-sm text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-800/50 rounded px-2 py-1.5 inline-flex items-center gap-2">
                  {comment.metadata?.found ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-teal-600 dark:text-teal-400">
                      <CheckmarkCircleIcon className="w-4 h-4" />
                      იპოვა
                    </span>
                  ) : comment.metadata?.distance != null ? (
                    <span>
                      <span className="text-zinc-500 dark:text-zinc-400 text-xs">მანძილი </span>
                      <span className="font-semibold tabular-nums">{formatDistance(comment.metadata.distance)}</span>
                    </span>
                  ) : null}
                </div>
              </div>
            ) : isGuess ? (
              <div className="mb-1 space-y-1.5">
                {isPhotoGuess && comment.metadata?.imageUrl && (
                  // The items sit beside the photo's button, not inside it: tapping them
                  // opens the loot window, never the lightbox.
                  <div className="relative w-52 h-40">
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      className="block w-full h-full rounded-md overflow-hidden border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 cursor-zoom-in"
                      aria-label="გამოცნობის ფოტოს გახსნა"
                      title="გახსნა"
                    >
                      <Image
                        src={comment.metadata.imageVariants?.thumb ?? comment.metadata.imageUrl}
                        alt="guess photo"
                        width={208}
                        height={160}
                        className="w-full h-full object-contain"
                      />
                    </button>
                    {comment.items && comment.items.length > 0 && (
                      <PostItemsOverlay items={comment.items} position="bottom-2 left-2" />
                    )}
                  </div>
                )}
                <div className="text-sm text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-800/50 rounded px-2 py-1.5 inline-flex items-center gap-2">
                  {comment.metadata?.score != null && (
                    <span className="mr-3">
                      <span className="text-zinc-500 dark:text-zinc-400 text-xs">ქულა </span>
                      <span className="font-semibold text-teal-600 dark:text-teal-400">{comment.metadata.score}</span>
                    </span>
                  )}
                  {comment.metadata?.distance != null && (
                    <span>
                      <span className="text-zinc-500 dark:text-zinc-400 text-xs">მანძილი </span>
                      <span className="font-semibold">{comment.metadata.distance.toLocaleString("ka-GE")} მ</span>
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-zinc-800 dark:text-zinc-200 mb-1 whitespace-pre-wrap break-words">
                {comment.body}
              </p>
            )}

            {/* Actions */}
            <div className="flex items-center gap-2 mt-1">
              {!isDeleted && (
                <>
                  <VoteButtons
                    postId={postId}
                    commentId={comment.id}
                    score={comment.voteScore ?? 0}
                    userVote={comment.userVote ?? null}
                    isLoggedIn={!!currentUser}
                    canInteract={canInteract}
                    size="sm"
                  />
                  {isGuess && (
                    <RewardButton
                      postId={postId}
                      commentId={comment.id}
                      target="comment"
                      rewards={comment.rewards ?? []}
                      userReward={comment.userReward ?? null}
                      isLoggedIn={!!currentUser}
                      canGive={canInteract}
                      size="sm"
                    />
                  )}
                  {isCheck && (
                    <RewardButton
                      postId={postId}
                      commentId={comment.id}
                      target="hide-and-seek-check"
                      rewards={comment.rewards ?? []}
                      userReward={comment.userReward ?? null}
                      isLoggedIn={!!currentUser}
                      canGive={isHideAndSeekHost && canInteract}
                      size="sm"
                    />
                  )}
                </>
              )}
              {currentUser && canInteract && !isDeleted && (
                <button
                  type="button"
                  onClick={() => setShowReplyForm((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors"
                >
                  <ReplyIcon className="w-3 h-3" />
                  პასუხი
                </button>
              )}
              {hasChildren && !showReplies && (
                <button
                  type="button"
                  onClick={() => setShowReplies(true)}
                  className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors"
                >
                  {comment.children.length} პასუხის ნახვა
                </button>
              )}

            </div>

            {/* Reply form */}
            {showReplyForm && (
              <div className="mt-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 transition-shadow focus-within:ring-1 focus-within:ring-teal-500">
                <textarea
                  ref={textareaRef}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="პასუხი..."
                  maxLength={2000}
                  className="w-full rounded-2xl bg-transparent px-3 py-3 text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none resize-none"
                />
                <div className="flex items-center justify-end gap-2 border-t border-zinc-200 dark:border-zinc-800 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => { setShowReplyForm(false); setReplyBody(''); }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    გაუქმება
                  </button>
                  <button
                    type="button"
                    onClick={handleReply}
                    disabled={submitting || !replyBody.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-sm font-medium bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50 transition-colors"
                  >
                    {submitting ? 'იგზავნება...' : 'გაგზავნა'}
                  </button>
                </div>
              </div>
            )}

            {/* Children */}
            {hasChildren && (
              <div className="mt-2 space-y-0">
                {showReplies && (
                  <>
                    {comment.children.map((child) => (
                      <PostComment
                        key={child.id}
                        comment={child}
                        depth={depth + 1}
                        currentUser={currentUser}
                        postId={postId}
                        postAuthorAlias={postAuthorAlias}
                        isHideAndSeekHost={isHideAndSeekHost}
                        canInteract={canInteract}
                        onCommentAdded={onCommentAdded}
                      />
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {lightboxOpen && comment.metadata?.imageUrl && (
        <ImageLightbox
          src={comment.metadata.imageUrl}
          alt="guess photo"
          title={`'${comment.author} - გამოცნობა ადგილზე`}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  );
}
