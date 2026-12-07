'use client';

import { m, useReducedMotion } from 'motion/react';
import Link from 'next/link';
import { Fragment, useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';

import { EmptyCard } from '@/components/EmptyCard';
import { useRefreshGeneration } from '@/components/Refreshable';
import { Button, buttonVariants } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { useLanguage } from '@/contexts/LanguageContext';
import { useActing } from '@/features/communities/ActingProvider';
import { CreatePollTrigger } from '@/features/polls/components/CreatePollTrigger';
import { PollCard } from '@/features/polls/components/PollCard';
import { type FeedKind, FEEDS } from '@/features/polls/feeds';
import type { Poll } from '@/features/polls/schema';
import { loadFeed } from '@/features/polls/service';
import { derivePollStatus } from '@/features/polls/status';
import { useCursorList } from '@/hooks/useCursorList';
import { mergeById } from '@/lib/api/cursor';
import { EASE_OUT_STRONG } from '@/lib/motion';
import { cn } from '@/lib/utils';

type PollFeedListProps = {
	className?: string;
	viewerId?: string;
	anonymousByDefault?: boolean;
	/** Server-rendered first page; null when it couldn't be loaded. */
	initialPage: { items: Poll[]; nextCursor: string | null } | null;
	tag?: string;
	feed?: FeedKind;
};

export function PollFeedList({
	className,
	viewerId,
	anonymousByDefault,
	initialPage,
	tag,
	feed = 'forYou',
}: PollFeedListProps) {
	const { t } = useLanguage();
	const { acting } = useActing();
	const reduceMotion = useReducedMotion();
	// Starts from the server's first page, and again after a refresh that brought a new one
	const generation = useRefreshGeneration();
	const [seed, setSeed] = useState({ generation, page: initialPage });
	// The newest first page the server sent
	const [latest, setLatest] = useState(initialPage);
	const fetchPage = useCallback((cursor: string) => loadFeed(feed, cursor, tag), [feed, tag]);
	const { items: polls, setItems, hasMore, isLoading, loadFailed, loadMore } = useCursorList(seed.page, fetchPage);
	if (seed.generation !== generation) {
		// A refresh that failed brings no new page; the list keeps what it loaded
		setSeed({ generation, page: initialPage !== latest ? initialPage : seed.page });
		setLatest(initialPage);
	} else if (initialPage !== latest) {
		// Any other new render (a vote revalidates the page, a new poll) updates the polls on its first
		// page and puts new ones on top, keeping the pages loaded since
		setLatest(initialPage);
		if (initialPage) setItems((prev) => mergeById(initialPage.items, prev));
	}
	// The server-rendered page shows at once; only cards loaded later fade in
	const firstPageCount = seed.page?.items.length ?? 0;

	// Not while pages remain: a feed that filters a list can come back empty before its end
	const isEmpty = seed.page !== null && polls.length === 0 && !hasMore;
	const { empty } = FEEDS[feed];

	// For you runs on past the Open Polls into results; dividers mark where each part starts. Results start after the
	// last poll still open: one that ended while the list was up stays among the Open ones
	const forYou = feed === 'forYou';
	const openEnd = polls.findLastIndex((poll) => derivePollStatus(poll) !== 'ended') + 1;
	const resultsAt = forYou && openEnd < polls.length ? openEnd : -1;
	// The second tier (Polls the viewer voted in or created) comes only to the viewer as themself, without a topic.
	// Known gap: a Pro Poll that is there only because their phone is unverified reads as the first tier, so this
	// can land a few polls late; the API would have to mark the tier to fix it
	const caughtUpAt =
		forYou && viewerId && !acting && !tag
			? polls.findIndex((poll, index) => poll.myOptionId != null || poll.creatorId === viewerId || index >= openEnd)
			: -1;

	// Load the next page as the reader nears the end; the button stays as a fallback
	const sentinelRef = useRef<HTMLDivElement>(null);
	const onNearEnd = useEffectEvent(loadMore);
	// Observing again after each load reports a sentinel still in view
	useEffect(() => {
		const sentinel = sentinelRef.current;
		if (!sentinel || isLoading || loadFailed) return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) onNearEnd();
			},
			{ rootMargin: '600px' }
		);
		observer.observe(sentinel);
		return () => observer.disconnect();
	}, [polls, isLoading, loadFailed]);

	return (
		<div
			className={cn('w-full flex-1 max-w-feed', className)}
		>
			{seed.page === null && (
				<div className="py-16 text-center">
					<p className="mb-4 text-muted-foreground">
						{t('homePage.feedFailed')}
					</p>
					<Button variant="outline" onClick={() => window.location.reload()}>
						{t('comments.retry')}
					</Button>
				</div>
			)}

			{isEmpty && empty && (
				<EmptyCard
					className="mt-2"
					title={t(empty.title)}
					body={t(empty.hint)}
					action={
						empty.explore && (
							<Link href="/explore" className={buttonVariants({ variant: 'outline' })}>
								{t(empty.explore)}
							</Link>
						)
					}
				/>
			)}

			{isEmpty && !empty && (
				<div className="flex flex-col items-center gap-6 py-20 text-center">
					<h2 className="text-title-1">
						{t(tag ? 'homePage.topicEmpty' : 'homePage.feedListNoData')}
					</h2>
					{viewerId ? (
						<CreatePollTrigger>
							<Button>{t('homePage.createFirst')}</Button>
						</CreatePollTrigger>
					) : (
						<Link href="/login" className={buttonVariants()}>
							{t('homePage.joinToCreate')}
						</Link>
					)}
				</div>
			)}

			<div
				data-testid="cFeedList"
				className="relative flex w-full flex-col gap-4 pt-2"
			>
				{polls.map((poll, index) => (
					<Fragment key={poll.id}>
						{index === caughtUpAt && <FeedDivider label={t('homePage.feedCaughtUp')} />}
						{index === resultsAt && <FeedDivider label={t('homePage.feedLatestResults')} />}
						<m.div
							// A full transform string stays off the main thread while the next page renders (motion 12); the raw transform skips MotionConfig's reduced motion, so it is branched here
							initial={index < firstPageCount ? false : { opacity: 0, transform: reduceMotion ? 'none' : 'translateY(12px)' }}
							animate={{ opacity: 1, transform: reduceMotion ? 'none' : 'translateY(0px)' }}
							transition={{
								duration: 0.3,
								ease: EASE_OUT_STRONG,
								delay: Math.min(index % 10, 5) * 0.04,
							}}
						>
							<PollCard poll={poll} viewerId={viewerId} anonymousByDefault={anonymousByDefault} />
						</m.div>
					</Fragment>
				))}
			</div>

			{hasMore && (
				<div ref={sentinelRef} className="flex justify-center py-6">
					{isLoading ? (
						<Spinner />
					) : (
						<Button variant="outline" onClick={loadMore} className="min-w-32">
							{loadFailed ? t('comments.retry') : t('common.loadMore')}
						</Button>
					)}
				</div>
			)}
		</div>
	);
}

function FeedDivider({ label }: { label: string }) {
	return (
		<p className="flex items-center gap-3 py-2 text-caption-1 text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
			{label}
		</p>
	);
}
