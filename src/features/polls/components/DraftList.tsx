'use client';

import { Menu } from '@base-ui/react/menu';
import dynamic from 'next/dynamic';
import { useRef, useState, useSyncExternalStore } from 'react';

import { RowMenuRoot } from '@/components/RowMenuRoot';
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
import { menuItemClassName, menuPopupClassName } from '@/components/ui/menu';
import { Ellipsis, Trash2 } from '@/components/ui/SvgIcons';
import { useLanguage } from '@/contexts/LanguageContext';
import { countText } from '@/lib/count';
import { foldAway } from '@/lib/motion';
import { META_GAP } from '@/lib/rich';
import { cn } from '@/lib/utils';

import { deleteDraft, listDrafts, type PollDraft, subscribeDrafts } from '../drafts';
import { formatPollDay } from '../format';
import { useViewerClock } from '../hooks/useViewerClock';

const PollCreator = dynamic(() => import('./PollCreator').then((m) => m.PollCreator));

/**
 * Drafts saved from the creator. They live in local storage only, so only their
 * author ever sees them: a quieter, dashed row with one action.
 */
export function DraftList({
	header,
	empty,
}: {
	/** Above the rows, given how many there are; left out with none. */
	header?: (count: number) => React.ReactNode;
	/** Shown with no drafts. */
	empty?: React.ReactNode;
}) {
	const { t, currentLanguage } = useLanguage();
	const clock = useViewerClock();
	// Local storage is only readable after hydration, so the server and the first render see none yet
	const stored = useSyncExternalStore(subscribeDrafts, listDrafts, () => null);
	// While a deleted row folds, the list it folds out of; storage already holds the delete
	const [folding, setFolding] = useState<PollDraft[] | null>(null);
	// Only the latest delete's fold ends folding, so an earlier one can't cut a later row short
	const latestFold = useRef(0);
	const drafts = folding ?? stored;
	const [resuming, setResuming] = useState<PollDraft | null>(null);
	// Drafts live only in this browser, so a delete can't be taken back
	const [deleting, setDeleting] = useState<PollDraft | null>(null);
	// Where the deleted draft was, so focus lands on its neighbour instead of the page
	const deletedAt = useRef<number | null>(null);
	// The deleted draft's row while it folds away, so focus skips it; left set afterwards, since a
	// removed row contains no live trigger and clearing it could land before the re-render
	const foldingRow = useRef<Element | null>(null);
	const [justDeleted, setJustDeleted] = useState(false);
	const listRef = useRef<HTMLUListElement>(null);
	const deletedNote = useRef<HTMLSpanElement>(null);

	// The saved day reads the viewer's clock, also only there after hydration
	if (drafts === null || !clock) return null;

	return (
		<>
			{drafts.length === 0 ? (empty ?? null) : header?.(drafts.length)}
			<ul ref={listRef} className="space-y-2 empty:hidden">
				{drafts.map((draft) => {
					const title = draft.values.title.trim();
					// Blank option fields aren't options yet
					const options = draft.values.options.filter((option) => option.text.trim()).length;
					return (
						<li
							key={draft.id}
							className="flex items-center gap-3.5 rounded-xl border border-dashed border-border-strong bg-surface-soft px-4 py-3.5"
						>
							<div className="flex min-w-0 flex-1 flex-col gap-0.5">
								<p className={cn('text-title-4 truncate leading-snug', !title && 'text-muted-foreground')}>
									{title || t('myPolls.untitledDraft')}
								</p>
								<p className="text-caption-2 text-muted-foreground">
									{[
										t('myPolls.draftSavedAt', { date: formatPollDay(draft.savedAt, currentLanguage, clock.now) }),
										options > 0 && countText(t, 'myPolls.draftOptions', options, currentLanguage),
										!draft.values.endTime && t('myPolls.draftNoEnd'),
									]
										.filter(Boolean)
										.join(META_GAP)}
								</p>
							</div>
							<Button size="xs" variant="outline" onClick={() => setResuming(draft)}>
								{t('myPolls.draftContinue')}
							</Button>
							<RowMenuRoot>
								<Menu.Trigger
									data-draft-more
									render={<Button variant="ghost" size="icon-xs" />}
									aria-label={t('myPolls.draftMore', { title: title || t('myPolls.untitledDraft') })}
									className="data-popup-open:bg-muted"
								>
									<Ellipsis aria-hidden />
								</Menu.Trigger>
								<Menu.Portal>
									<Menu.Positioner side="bottom" align="end" sideOffset={4} className="z-50">
										<Menu.Popup className={menuPopupClassName}>
											<Menu.Item
												onClick={() => {
													deletedAt.current = null;
													setDeleting(draft);
												}}
												className={cn(menuItemClassName, 'text-destructive')}
											>
												<Trash2 aria-hidden />
												{t('myPolls.actionDelete')}
											</Menu.Item>
										</Menu.Popup>
									</Menu.Positioner>
								</Menu.Portal>
							</RowMenuRoot>
						</li>
					);
				})}
			</ul>
			{justDeleted && (
				// With no draft left to focus, focus stays here and the deletion is read out
				<span ref={deletedNote} tabIndex={-1} className="sr-only">
					{t('myPolls.draftDeleted')}
				</span>
			)}
			<AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
				<AlertDialogContent
					finalFocus={() => {
						if (deletedAt.current === null) return true;
						const more = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-draft-more]') ?? [])].filter(
							(trigger) => !foldingRow.current?.contains(trigger)
						);
						return more[Math.min(deletedAt.current, more.length - 1)] ?? deletedNote.current ?? true;
					}}
				>
					<AlertDialogHeader>
						<AlertDialogTitle>{t('myPolls.deleteDraftTitle')}</AlertDialogTitle>
						<AlertDialogDescription>{t('myPolls.deleteDraftBody')}</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
						<AlertDialogAction
							variant="destructive"
							onClick={() => {
								if (deleting) {
									const index = drafts.findIndex((draft) => draft.id === deleting.id);
									deletedAt.current = index;
									foldingRow.current = listRef.current?.children[index] ?? null;
									setJustDeleted(true);
									setFolding(drafts);
									deleteDraft(deleting.id);
									const fold = ++latestFold.current;
									void foldAway(foldingRow.current, 8).then(() => {
										if (fold === latestFold.current) setFolding(null);
									});
								}
								setDeleting(null);
							}}
						>
							{t('common.delete')}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
			{resuming && (
				<PollCreator
					key={resuming.id}
					draft={resuming}
					open
					onOpenChange={(open) => !open && setResuming(null)}
					onSaved={() => setResuming(null)}
				/>
			)}
		</>
	);
}
