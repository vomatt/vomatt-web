'use client';

import { CircleUser } from '@/components/ui/SvgIcons';
import { useLanguage } from '@/contexts/LanguageContext';

import { describeEligibility } from '../eligibility';
import type { Poll } from '../schema';

/** Who may vote, after the Audience in the author line: "Women aged 18–29". A Poll without conditions gets none. */
export function EligibilityMark({ eligibility }: Pick<Poll, 'eligibility'>) {
	const { t, currentLanguage } = useLanguage();
	const conditions = describeEligibility(eligibility, t, currentLanguage);
	if (!conditions) return null;
	return (
		<span className="flex min-w-0 items-center gap-1">
			<CircleUser aria-hidden size={14} className="shrink-0" />
			<span className="sr-only">{t('eligibility.markLabel', { conditions })}</span>
			<span aria-hidden>{conditions}</span>
		</span>
	);
}
