'use client';

import { animate, m, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { useEffect, useState } from 'react';

import { Skeleton } from '@/components/ui/Skeleton';
import { useLanguage } from '@/contexts/LanguageContext';
import { settle } from '@/lib/api/settle';
import { countText } from '@/lib/count';
import { EASE_OUT_STRONG } from '@/lib/motion';
import { META_GAP, rich } from '@/lib/rich';
import { cn } from '@/lib/utils';

import { type ActionResult, isSealed } from '../errors';
import type { Poll, PollResults } from '../schema';
import { getResults } from '../service';
import { endedTooFew, getWinners } from '../status';
import { YourVotePill } from './BallotMotion';
import { ElectedMark } from './ElectedMark';

export type ResultRow = { id: string; text: string; votes: number };

const BAR_EASE = EASE_OUT_STRONG;
const BAR_DURATION = 0.3;
const STAGGER = 0.05;

/** Counts up to `value` alongside its bar when `reveal`; otherwise shows it at once. Screen readers get the final value elsewhere. */
function CountUp({ value, delay, reveal }: { value: number; delay: number; reveal: boolean }) {
	const still = useReducedMotion() || !reveal;
	const count = useMotionValue(still ? value : 0);
	const label = useTransform(count, (latest) => `${Math.round(latest)}%`);

	useEffect(() => {
		if (still) {
			count.set(value);
			return;
		}
		const controls = animate(count, value, { duration: BAR_DURATION, delay, ease: BAR_EASE });
		return () => controls.stop();
	}, [count, delay, still, value]);

	return <m.span aria-hidden>{label}</m.span>;
}

const MotionElectedMark = m.create(ElectedMark);

/** The Elected stamp on the winning option, pressed down once its bar fills. */
function ElectedStamp({ label, reveal }: { label: string; reveal: boolean }) {
	return (
		<MotionElectedMark
			label={label}
			className="relative size-[18px]"
			initial={reveal ? { scale: 1.6, opacity: 0 } : false}
			animate={{ scale: 1, opacity: 1 }}
			transition={{ duration: 0.3, ease: EASE_OUT_STRONG, delay: BAR_DURATION }}
		/>
	);
}

const ROW_CLASS = 'relative flex min-h-13 w-full items-center gap-3 px-5 py-2.5 text-left';

/** A plain row, or a button that opens who chose it. */
function RowContent({ onClick, children }: { onClick?: () => void; children: React.ReactNode }) {
	if (!onClick) return <div className={ROW_CLASS}>{children}</div>;
	return (
		<button
			type="button"
			onClick={onClick}
			aria-haspopup="dialog"
			className={cn(ROW_CLASS, 'cursor-pointer rounded-xl outline-none transition-colors hover:bg-foreground/[0.03] active:bg-foreground/[0.03] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring')}
		>
			{children}
		</button>
	);
}

type ResultsProps = {
	poll: Poll;
	myOptionId: string | null;
	turnout: number | undefined;
	/** `/results` answered 403: the Poll is still sealed, so refetch it. */
	onSealed: () => void;
	/** Set when the viewer may see who voted: options with votes become buttons. Gets the Poll's participant count too. */
	onSelectOption?: (row: ResultRow, participants: number) => void;
	/** The Poll ended while on screen: fill the bars and count up. A card that loads ended shows them still. */
	reveal?: boolean;
};

function rowsFromPoll(poll: Poll): ResultRow[] | null {
	if (poll.options.some((option) => option.votes === undefined)) return null;
	return poll.options.map(({ id, text, votes }) => ({ id, text, votes: votes ?? 0 }));
}

/** Card state D. Only rendered for revealed Polls (Ended, past any `revealAt`), so it never asks for sealed data. */
export function Results({ poll, myOptionId, turnout, onSealed, onSelectOption, reveal = false }: ResultsProps) {
	const { t, currentLanguage } = useLanguage();
	const [fetched, setFetched] = useState<ActionResult<PollResults> | null>(null);
	const inlineRows = rowsFromPoll(poll);
	// Its counts stay hidden for good, and `/results` would answer 403 `vote.results.too_few`
	const tooFew = endedTooFew(poll);
	const needsFetch = inlineRows === null && !tooFew;

	useEffect(() => {
		if (!needsFetch) return;
		let ignore = false;
		settle(getResults(poll.id)).then((result) => {
			if (ignore) return;
			// Still sealed after the refetch means the card's status is wrong; stop loading
			if (isSealed(result)) onSealed();
			setFetched(result);
		});
		return () => {
			ignore = true;
		};
	}, [poll.id, needsFetch, onSealed]);

	const results = fetched?.ok ? fetched.data : null;
	const rows =
		inlineRows ??
		results?.options.map(({ id, text, voteCount }) => ({ id, text, votes: voteCount }));
	const failed = fetched?.ok === false;

	if (tooFew) return <p className="text-caption-1 text-muted-foreground">{t('poll.tooFewToShow')}</p>;

	if (!rows) {
		return failed ? (
			<p className="text-caption-1 text-muted-foreground">{t('poll.resultsFailed')}</p>
		) : (
			<div className="space-y-2.5" aria-busy>
				{poll.options.map((option) => (
					<Skeleton key={option.id} className="h-13 rounded-xl" />
				))}
			</div>
		);
	}

	const participants =
		results?.totalParticipants ?? turnout ?? rows.reduce((sum, row) => sum + row.votes, 0);
	const winners = getWinners(rows);
	const support = (votes: number) =>
		participants === 0 ? 0 : Math.round((votes / participants) * 100);

	const myRow = rows.find((row) => row.id === myOptionId);
	let caption: React.ReactNode;
	if (winners.length === 0) {
		caption = t('poll.noVotes');
	} else if (winners.length > 1) {
		caption = t('poll.tie', {
			options: winners.map((row) => row.text).join(t('poll.and')),
		});
	} else {
		caption = rich(t('poll.won'), {
			option: <strong className="font-medium wrap-anywhere">{winners[0].text}</strong>,
		});
	}

	return (
		<div className="space-y-2.5">
			<ul className="space-y-2.5">
				{rows.map((row, index) => {
					const percent = support(row.votes);
					const votes = countText(t, 'poll.voteCount', row.votes, currentLanguage);
					const isWinner = winners.includes(row);
					const delay = index * STAGGER;
					return (
						<li
							key={row.id}
							className={cn(
								'relative overflow-hidden rounded-xl text-body-3',
								row === myRow ? 'border-[1.5px] border-chosen-line' : 'border border-border'
							)}
						>
							{/* One neutral for every bar: the winner is marked by its stamp, not its fill */}
							<m.div
								aria-hidden
								className="absolute inset-0 origin-left bg-muted"
								initial={reveal ? { scaleX: 0 } : false}
								animate={{ scaleX: percent / 100 }}
								transition={{ duration: BAR_DURATION, delay, ease: BAR_EASE }}
							/>
							<RowContent
								onClick={onSelectOption && row.votes > 0 ? () => onSelectOption(row, participants) : undefined}
							>
								{isWinner && <ElectedStamp label={t('poll.elected')} reveal={reveal} />}
								{/* Words split only when one is wider than the row, so the count keeps its column; where the option and the pill don't fit side by side, the pill wraps under */}
								<span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
									<span dir="auto" className={cn('wrap-anywhere', isWinner && 'font-medium')}>{row.text}</span>
									{row === myRow && <YourVotePill label={t('poll.yourVoteShort')} reveal={reveal} />}
								</span>
								<span
									className={cn(
										'shrink-0 text-right text-caption-1 tabular-nums',
										!isWinner && 'text-muted-foreground'
									)}
								>
									<span className="sr-only">{t('poll.voteSupport', { votes, percent })}</span>
									{/* On phones the count takes its own line, so a long one doesn't squeeze the option */}
									<span aria-hidden className="text-muted-foreground max-sm:block">
										{votes}
										<span className="max-sm:hidden">{META_GAP}</span>
									</span>
									<CountUp value={percent} delay={delay} reveal={reveal} />
								</span>
							</RowContent>
						</li>
					);
				})}
			</ul>
			<p className="text-caption-1 leading-5 text-muted-foreground">
				{caption}
				{onSelectOption && winners.length > 0 && <span className="block">{t('poll.votersHint')}</span>}
			</p>
		</div>
	);
}
