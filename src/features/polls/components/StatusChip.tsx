'use client';

import { useState } from 'react';

import { Clock } from '@/components/ui/SvgIcons';
import { useLanguage } from '@/contexts/LanguageContext';
import { serverNow } from '@/lib/clock';
import { cn } from '@/lib/utils';

import { chipClassName } from '../chip';
import { useViewerClock } from '../hooks/useViewerClock';
import type { Poll } from '../schema';
import type { PollStatus } from '../status';
import { pollTiming, statusWord } from '../timing';

const STATUS_TINT: Record<PollStatus, string> = {
	scheduled: 'bg-status-scheduled',
	open: 'bg-status-open',
	closing: 'bg-status-closing',
	ended: 'bg-status-ended',
};

type StatusChipProps = {
	status: PollStatus;
	poll: Pick<Poll, 'startTime' | 'endTime'>;
	/**
	 * `inline`: the chip carries the time ("Ends Fri 20:00"), for a chip that stands alone (cards,
	 * the creator's review, Explore). `elsewhere`: the chip is the status word ("Open") and the
	 * caller shows `pollTiming(...).when` in its meta line.
	 */
	time: 'inline' | 'elsewhere';
	/** On a poll card a poll still taking votes gets the pink tint without a mark. */
	onCard?: boolean;
};

/** Tint, an ink dot (a clock while closing) and words, so status never rests on color alone. */
export function StatusChip({ status, poll, time, onCard = false }: StatusChipProps) {
	const { t, currentLanguage } = useLanguage();
	const clock = useViewerClock();
	const [renderedAt] = useState(serverNow);
	// The word needs no clock, so an `elsewhere` chip renders on the server too
	const label = time === 'elsewhere' ? statusWord(status, t) : clock && pollTiming(poll, status, clock).chip;

	// Times depend on the browser's clock and time zone; until then the same words in the server's
	// zone, hidden, hold the chip's height and (near enough) its width, so nothing beside it moves
	// after hydration. The key swaps the element then: React keeps a suppressed mismatch's server text
	if (!label) {
		return (
			<span key="held" aria-hidden suppressHydrationWarning className={cn(chipClassName, 'invisible')}>
				{pollTiming(poll, status, { now: renderedAt, language: currentLanguage, t }).chip}
			</span>
		);
	}

	if (onCard && (status === 'open' || status === 'closing')) {
		return <span className={cn(chipClassName, 'bg-status-open-ends')}>{label}</span>;
	}

	return (
		<span className={cn(chipClassName, STATUS_TINT[status])}>
			{status === 'closing' ? (
				<Clock aria-hidden size={10} strokeWidth={3} />
			) : (
				<span aria-hidden className="size-1.5 rounded-full bg-current" />
			)}
			{label}
		</span>
	);
}
