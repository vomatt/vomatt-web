'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from '@/components/ui/AlertDialog';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { useLanguage } from '@/contexts/LanguageContext';
import { formatPollDate } from '@/features/polls/format';
import { useHydrated } from '@/hooks/useHydrated';
import { apiErrorText } from '@/lib/api/error-text';
import { settle } from '@/lib/api/settle';
import { foldAway } from '@/lib/motion';
import { META_GAP } from '@/lib/rich';
import { cn, wrapRowText } from '@/lib/utils';
import type { Passkey } from '@/types/user';

import { AddPasskeyButton } from './AddPasskeyButton';
import { deletePasskey, getPasskeys } from './service';
import { useSupportsPasskeys } from './support';

/**
 * Settings: the user's passkeys, each removable after a confirmation, and Add
 * passkey when this browser can make one. A row inside the Account card.
 */
export function PasskeysPanel() {
	const { t, currentLanguage } = useLanguage();
	const isHydrated = useHydrated();
	const supportsPasskeys = useSupportsPasskeys();
	const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);
	const [confirming, setConfirming] = useState<Passkey | null>(null);
	const [isDeleting, setIsDeleting] = useState(false);

	// Bumped by Try again and after an add to load the list once more
	const [loadCount, setLoadCount] = useState(0);
	const reload = () => setLoadCount((n) => n + 1);

	useEffect(() => {
		let ignore = false;
		settle(getPasskeys()).then((result) => {
			if (ignore) return;
			setLoadFailed(!result.ok);
			if (result.ok) setPasskeys(result.data);
		});
		return () => {
			ignore = true;
		};
	}, [loadCount]);

	const remove = async () => {
		if (!confirming) return;
		setIsDeleting(true);
		const result = await settle(deletePasskey(confirming.id));
		setIsDeleting(false);
		setConfirming(null);
		if (!result.ok) {
			toast.error(apiErrorText(t, result, 'passkey.deleteFailed'), { duration: Infinity });
			return;
		}
		await foldAway(document.querySelector(`[data-passkey-id="${CSS.escape(confirming.id)}"]`), 10);
		setPasskeys((list) => list?.filter((passkey) => passkey.id !== confirming.id) ?? null);
		toast.success(t('passkey.deleted'));
	};

	const nameOf = (passkey: Passkey) => passkey.name ?? t('passkey.unnamed');

	return (
		<section aria-labelledby="passkeys-title" className="space-y-2.5">
			<div className="flex flex-wrap items-center gap-4">
				<span className={wrapRowText}>
					<h3 id="passkeys-title" className="font-medium">
						{t('passkey.title')}
					</h3>
					<span className="block text-caption-1 leading-normal text-muted-foreground">{t('passkey.body')}</span>
				</span>
				{/* Support is known only in the browser; until then the button holds its place unseen, so the row
				    doesn't grow (on a phone, by a line) when it shows */}
				{(!isHydrated || supportsPasskeys) && (
					<span className={cn(!isHydrated && 'invisible')}>
						<AddPasskeyButton onAdded={reload} />
					</span>
				)}
			</div>
			{/* As tall as the line an empty list leaves, the usual result */}
			{passkeys === null && !loadFailed && (
				<div className="flex h-5 items-center justify-center">
					<Spinner />
				</div>
			)}
			{loadFailed && (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
					<p className={cn(wrapRowText, 'text-caption-1 text-muted-foreground')}>{t('passkey.loadFailed')}</p>
					<Button
						variant="outline"
						size="xs"
						onClick={() => {
							setLoadFailed(false);
							reload();
						}}
					>
						{t('common.tryAgain')}
					</Button>
				</div>
			)}
			{passkeys?.length === 0 && <p className="text-caption-1 text-muted-foreground">{t('passkey.empty')}</p>}
			{!!passkeys?.length && (
				<ul className="flex flex-col gap-2.5">
					{passkeys.map((passkey) => (
						<li
							key={passkey.id}
							data-passkey-id={passkey.id}
							className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-soft px-2.5 py-2"
						>
							<span className="min-w-0 flex-1">
								<span className="block truncate text-body-4 font-medium">{nameOf(passkey)}</span>
								<span className="block text-caption-2 text-muted-foreground">
									{t('passkey.created', { date: formatPollDate(passkey.createdAt, currentLanguage) })}
									{META_GAP}
									{passkey.lastUsedAt
										? t('passkey.lastUsed', { date: formatPollDate(passkey.lastUsedAt, currentLanguage) })
										: t('passkey.neverUsed')}
								</span>
							</span>
							<Button
								variant="outline"
								size="xs"
								aria-label={t('passkey.deleteLabel', { name: nameOf(passkey) })}
								onClick={() => setConfirming(passkey)}
							>
								{t('passkey.delete')}
							</Button>
						</li>
					))}
				</ul>
			)}
			<AlertDialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>{t('passkey.deleteConfirmTitle')}</AlertDialogTitle>
						<AlertDialogDescription className="wrap-anywhere">
							{confirming && t('passkey.deleteConfirmBody', { name: nameOf(confirming) })}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
						<AlertDialogAction loading={isDeleting} onClick={remove} variant="destructive">
							{t('passkey.delete')}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</section>
	);
}
