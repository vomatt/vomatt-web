'use client';

import { Link2, Lock } from '@/components/ui/SvgIcons';
import { useLanguage } from '@/contexts/LanguageContext';

import type { Audience } from '../schema';
import { isPublic } from '../status';

/** "Anyone with the link" or "Invite only" after the post time, in the creator's words; a Public Poll gets none. */
export function AudienceMark({ audience }: { audience: Audience | undefined }) {
	const { t } = useLanguage();
	if (isPublic({ audience })) return null;
	const Icon = audience === 'unlisted' ? Link2 : Lock;
	return (
		<span className="flex shrink-0 items-center gap-1 whitespace-nowrap">
			<Icon aria-hidden size={14} />
			{t(`poll.audience.${audience}`)}
		</span>
	);
}
