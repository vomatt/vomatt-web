'use client';

import Link from 'next/link';
import { useId, useState } from 'react';

import { Progress } from '@/components/ui/Progress';
import { CircleUser, Eye, Lock, User } from '@/components/ui/SvgIcons';
import { TideRule, TideRules } from '@/components/ui/TidePanel';
import { useLanguage } from '@/contexts/LanguageContext';
import { accountName } from '@/features/communities/schema';
import { useHydrated } from '@/hooks/useHydrated';
import { serverNow } from '@/lib/clock';
import { topicHref } from '@/lib/routes';
import { cn } from '@/lib/utils';

import { describeEligibility } from '../eligibility';
import { formatPollDate, formatPollMoment } from '../format';
import { usePollStatus } from '../hooks/usePollStatus';
import { useViewerClock } from '../hooks/useViewerClock';
import type { Poll } from '../schema';
import { endedEarly, timelineProgress, visibilityLevel } from '../status';

/** The rail card on the poll page: the voting window, the rules and topics; once Ended, one line. */
export function PollAbout({ poll }: { poll: Poll }) {
	const { t, currentLanguage } = useLanguage();
	const isHydrated = useHydrated();
	const headingId = useId();
	const { status, sealedUntil } = usePollStatus(poll);
	const clock = useViewerClock();
	const [renderedAt] = useState(serverNow);
	// Empty until hydration, when the viewer's clock is known; the bar keeps its row meanwhile
	const progress = poll.endTime ? (isHydrated ? timelineProgress(poll) : 0) : null;
	const level = visibilityLevel(poll);
	const conditions = describeEligibility(poll.eligibility, t, currentLanguage);
	const creatorName = accountName({ username: poll.creatorUsername, displayName: poll.creatorDisplayName });

	return (
		<section aria-labelledby={headingId} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
			<h2 id={headingId} className="text-caption-1 font-medium text-muted-foreground">
				{t('pollDetail.about')}
			</h2>

			{status === 'ended' ? (
				sealedUntil ? (
					// The date needs the viewer's clock; until then the server's wording, hidden, holds the line.
					// The key swaps the element then: React keeps a suppressed mismatch's server text
					<p
						key={clock ? 'shown' : 'held'}
						aria-hidden={!clock}
						suppressHydrationWarning
						className={cn('text-body-4', !clock && 'invisible')}
					>
						{t('poll.sealedUntilReveal', {
							date: formatPollMoment(sealedUntil, currentLanguage, clock?.now ?? renderedAt),
						})}
					</p>
				) : endedEarly(poll) && poll.deadline ? (
					// The date is in the viewer's time zone, so it shows after hydration; the line is held as above
					<p
						key={isHydrated ? 'shown' : 'held'}
						aria-hidden={!isHydrated}
						suppressHydrationWarning
						className={cn('text-body-4', !isHydrated && 'invisible')}
					>
						{t('pollDetail.endedEarly', { date: formatPollDate(poll.deadline, currentLanguage) })}
					</p>
				) : (
					<p className="text-body-4">{t('pollDetail.resultsIn')}</p>
				)
			) : (
				<>
					{/* The dates are in the viewer's time zone, so they wait for hydration; their rows don't */}
					<div className="flex flex-col gap-2 text-caption-1">
						<p className="flex justify-between gap-3">
							<span className="text-muted-foreground">
								{t(status === 'scheduled' ? 'pollDetail.opens' : 'pollDetail.opened')}
							</span>
							<span>{isHydrated ? formatPollDate(poll.startTime, currentLanguage) : '\u00a0'}</span>
						</p>
						{progress !== null && (
							<Progress
								variant="tide"
								value={Math.round(progress)}
								aria-label={t('pollDetail.timeline')}
								className="h-1.5"
							/>
						)}
						<p className="flex justify-between gap-3">
							<span className="text-muted-foreground">{t('pollDetail.results')}</span>
							<span>
								{!poll.endTime
									? t('pollDetail.noEnd')
									: isHydrated
										? formatPollDate(poll.endTime, currentLanguage)
										: '\u00a0'}
							</span>
						</p>
					</div>

					<TideRules>
						<TideRule icon={Lock}>{t('pollDetail.ruleSealed')}</TideRule>
						<TideRule icon={User}>{t('pollDetail.ruleOneVote')}</TideRule>
						{conditions && <TideRule icon={CircleUser}>{t('eligibility.selfDeclared', { conditions })}</TideRule>}
						{level && <TideRule icon={Eye}>{t(`poll.visibility.${level}`, { name: creatorName })}</TideRule>}
					</TideRules>

					{!!poll.tags?.length && (
						// Phones space the rows so each chip's 44px hit area stays its own
						<ul className="flex flex-wrap gap-x-1.5 gap-y-4 md:gap-y-1.5" aria-label={t('pollDetail.topics')}>
							{poll.tags.map((tag) => (
								<li key={tag.id}>
									<Link
										href={topicHref(tag.slug)}
										className="relative inline-flex items-center rounded-full bg-field px-2.5 py-[5px] text-caption-2 leading-normal font-medium text-foreground transition-colors outline-none before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] hover:bg-border-strong active:bg-border-strong focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring md:before:hidden"
									>
										{tag.name}
									</Link>
								</li>
							))}
						</ul>
					)}
				</>
			)}
		</section>
	);
}
