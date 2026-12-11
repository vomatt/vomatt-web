'use client';

import Link from 'next/link';
import { type ComponentType, useState } from 'react';
import { toast } from 'sonner';

import { Button, buttonVariants } from '@/components/ui/Button';
import { Ban, Clock } from '@/components/ui/SvgIcons';
import { useLanguage } from '@/contexts/LanguageContext';
import { useActing } from '@/features/communities/ActingProvider';
import { communityInvitationHref } from '@/features/communities/schema';
import { acceptCommunityInvitation, declineCommunityInvitation } from '@/features/communities/service';
import { FollowButton, useFollow } from '@/features/follows/FollowButton';
import { FollowListDialog } from '@/features/follows/FollowListDialog';
import { type DecidedOutcome, OutcomeChip } from '@/features/polls/components/OutcomeChip';
import { DecidedText, useVotedText } from '@/features/polls/components/PollMeta';
import { SealMark } from '@/features/polls/components/Seal';
import { formatAge, formatDuration } from '@/features/polls/format';
import { useViewerClock } from '@/features/polls/hooks/useViewerClock';
import { derivePollStatus } from '@/features/polls/status';
import { pollTiming } from '@/features/polls/timing';
import { handle } from '@/features/profiles/name';
import { rememberFollowing } from '@/features/profiles/ProfileHoverCard';
import { ProfileAvatar, ProfileName } from '@/features/profiles/UserChip';
import type { ActionResult } from '@/lib/api/action';
import { apiErrorText } from '@/lib/api/error-text';
import { settle } from '@/lib/api/settle';
import { countText } from '@/lib/count';
import { toLocaleTag } from '@/lib/locale';
import { foldAway } from '@/lib/motion';
import { rich } from '@/lib/rich';
import { META_GAP } from '@/lib/rich';
import { commentHash, pollHref, profileHref, replyHash } from '@/lib/routes';
import { cn } from '@/lib/utils';

import type { Notification, PollSummary } from './schema';
import { useUnreadCount } from './UnreadCountProvider';
import { UnreadDot } from './UnreadDot';

type Followed = Extract<Notification, { kind: 'FOLLOWED' }>;

/** Consecutive follows, shown as one row: "@bkim and 3 others followed you". */
export type FollowGroup = { kind: 'FOLLOWED_GROUP'; id: string; items: Followed[] };

/** What the list shows as one row. */
export type Entry = Notification | FollowGroup;

/** Folds each run of two or more consecutive follows into one group. */
export function groupFollows(items: Notification[]): Entry[] {
	const entries: Entry[] = [];
	let run: Followed[] = [];
	const flush = () => {
		if (run.length > 1) entries.push({ kind: 'FOLLOWED_GROUP', id: run[0].id, items: run });
		else entries.push(...run);
		run = [];
	};
	for (const item of items) {
		if (item.kind === 'FOLLOWED') {
			run.push(item);
			continue;
		}
		flush();
		entries.push(item);
	}
	flush();
	return entries;
}

/** The notifications an entry stands for. */
export const entryItems = (entry: Entry): Notification[] => (entry.kind === 'FOLLOWED_GROUP' ? entry.items : [entry]);

type RowProps<E extends Entry> = {
	entry: E;
	/** Clears the entry's dot: the person opened it or acted on it. */
	onOpen: () => void;
	/** The signed-in viewer, whose followers a group of follows opens. */
	viewerUsername: string;
};

const ROWS: { [K in Entry['kind']]: ComponentType<RowProps<Extract<Entry, { kind: K }>>> } = {
	RESULT: ResultRow,
	CANCELLED: CancelledRow,
	INVITATION: InvitationRow,
	FOLLOWED: FollowedRow,
	FOLLOWED_GROUP: FollowGroupRow,
	COMMENT: CommentRow,
	MENTION: CommentRow,
	CLOSING_SOON: ClosingSoonRow,
	LIKE: CommentRow,
	POLL_LIKE: PollLikeRow,
	COMMUNITY_LOCKED: CommunityLockedRow,
	COMMUNITY_INVITATION: CommunityInvitationRow,
};

export function NotificationRow(props: RowProps<Entry>) {
	const Row = ROWS[props.entry.kind] as ComponentType<RowProps<Entry>>;
	return <Row {...props} />;
}

// Above the row's own link, so each keeps its own target
const rowLink =
	'relative z-10 rounded-sm outline-none transition-opacity active:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring';

const strong = (text: string) => <strong className="font-semibold">{text}</strong>;

/** "2h", once the viewer's clock is known. */
function useAge(iso: string) {
	const clock = useViewerClock();
	return clock && formatAge(iso, clock.language, clock.now);
}

/**
 * One notification: unread rows are a card with a dot after the first line, read ones a soft fill
 * that turns into a card when hovered. `tide` is a result's promise kept. The whole row opens `href`, or calls
 * `onOpen` without one; that target is for pointers only, as the row's own links and actions
 * already reach it by keyboard.
 */
function RowShell({
	href,
	onOpen,
	unread,
	tide = false,
	muted = false,
	icon,
	line,
	meta,
	action,
}: {
	href?: string;
	onOpen: () => void;
	unread: boolean;
	tide?: boolean;
	muted?: boolean;
	icon: React.ReactNode;
	line: React.ReactNode;
	meta: React.ReactNode[];
	action?: React.ReactNode;
}) {
	const { t } = useLanguage();
	const cover = 'absolute inset-0 rounded-xl';
	// Above the cover, but only its links and buttons take the pointer: the rest still opens the row
	const raised = 'relative z-10 pointer-events-none [&_a]:pointer-events-auto [&_button]:pointer-events-auto';
	return (
		<li
			className={cn(
				// The action sits beside the text from sm, under it on phones so a long line keeps the width
				'relative isolate grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-2.5 rounded-xl border px-4 py-3.5 transition-colors sm:grid-cols-[auto_minmax(0,1fr)_auto]',
				unread
					? tide
						? 'border-tide-line bg-tide-tint has-[>a:active,>button:active]:border-tide'
						: 'border-border bg-card hover:border-border-strong has-[>a:active,>button:active]:border-border-strong'
					: 'border-transparent bg-surface-soft hover:border-border hover:bg-card has-[>a:active,>button:active]:border-border has-[>a:active,>button:active]:bg-card'
			)}
		>
			{href ? (
				<Link href={href} onClick={onOpen} aria-hidden tabIndex={-1} className={cover} />
			) : (
				<button
					type="button"
					onClick={onOpen}
					// Never focused, so a dialog it opens doesn't hand focus back to a hidden element
					onMouseDown={(event) => event.preventDefault()}
					aria-hidden
					tabIndex={-1}
					className={cn(cover, 'cursor-pointer')}
				/>
			)}
			<span className={cn(raised, 'shrink-0')}>{icon}</span>
			{/* break-words, not wrap-anywhere: a handle or word moves to the next line whole */}
			<span className="flex min-w-0 flex-col gap-0.5 break-words">
				{/* Three lines at most; the padding keeps its links' focus outlines clear of the clip */}
				<span className={cn('-mx-1 -mt-1 line-clamp-3 px-1 pt-1 text-body-3 leading-snug', muted && 'text-muted-foreground')}>
					{line}
					{/* The word joiner keeps the dot on the line of the last word instead of wrapping alone to the left edge */}
					{unread && (
						<>
							{'⁠'}
							<UnreadDot label={t('notifications.unread')} className="ml-2 align-middle" />
						</>
					)}
				</span>
				<span className={cn('text-caption-2 text-muted-foreground', tide && unread && 'text-tide-foreground')}>
					{meta.filter(Boolean).map((part, i) => (
						<span key={i}>
							{i > 0 && META_GAP}
							{part}
						</span>
					))}
				</span>
			</span>
			{action && <span className={cn(raised, 'col-start-2 flex items-center gap-2 sm:col-start-3 sm:row-start-1')}>{action}</span>}
		</li>
	);
}

function IconDisc({ children }: { children: React.ReactNode }) {
	return (
		<span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-muted-foreground">
			{children}
		</span>
	);
}

function RowLink({ href, onOpen, className, children }: { href: string; onOpen: () => void; className?: string; children: React.ReactNode }) {
	return (
		<Link href={href} onClick={onOpen} className={cn(rowLink, className)}>
			{children}
		</Link>
	);
}

/** The actor's @handle as a profile link with the hover card. */
function ActorName({ actor, onOpen }: { actor: { username: string; avatarUrl?: string | null }; onOpen: () => void }) {
	return (
		<ProfileName
			username={actor.username}
			avatarUrl={actor.avatarUrl}
			onClick={onOpen}
			className={cn(rowLink, 'font-semibold')}
		/>
	);
}


/** How the viewer's pick fared once the Poll Ended; null without a Ballot to compare. */
function pickOutcome({ myOptionId, winningOptionIds, tie }: PollSummary): DecidedOutcome | null {
	if (!myOptionId || !winningOptionIds) return null;
	if (!winningOptionIds.includes(myOptionId)) return 'lost';
	return tie ? 'tied' : 'won';
}

function ResultRow({ entry, onOpen }: RowProps<Extract<Entry, { kind: 'RESULT' }>>) {
	const { t } = useLanguage();
	const voted = useVotedText();
	const { poll } = entry;
	const unread = !entry.read;
	const outcome = pickOutcome(poll);
	return (
		<RowShell
			href={pollHref(poll.id)}
			onOpen={onOpen}
			unread={unread}
			tide
			icon={<SealMark />}
			line={
				<>
					{unread ? strong(t('notifications.ended')) : t('notifications.ended')}{META_GAP}
					<RowLink href={pollHref(poll.id)} onOpen={onOpen}>
						{poll.title}
					</RowLink>
				</>
			}
			meta={[
				!!poll.winningOptionLabels?.length && (
					<DecidedText key="outcome" winners={poll.winningOptionLabels} tie={!!poll.tie} />
				),
				<span key="turnout" className="tabular-nums">
					{voted({ participantCount: poll.turnout ?? undefined })}
				</span>,
				useAge(entry.createdAt),
			]}
			action={outcome && <OutcomeChip outcome={outcome} />}
		/>
	);
}

/** Words only, no action: there is nothing left to do. */
function CancelledRow({ entry, onOpen }: RowProps<Extract<Entry, { kind: 'CANCELLED' }>>) {
	const { t } = useLanguage();
	const { poll } = entry;
	return (
		<RowShell
			href={pollHref(poll.id)}
			onOpen={onOpen}
			unread={!entry.read}
			muted
			icon={
				<IconDisc>
					<Ban aria-hidden className="size-4" />
				</IconDisc>
			}
			line={rich(t('notifications.cancelledBy'), {
				title: (
					<RowLink href={pollHref(poll.id)} onOpen={onOpen} className="font-medium text-foreground">
						{poll.title}
					</RowLink>
				),
				name: handle(entry.actor.username),
			})}
			meta={[useAge(entry.createdAt)]}
		/>
	);
}

/** The action is the vote; once cast, or before the poll opens, it is View. */
function InvitationRow({ entry, onOpen }: RowProps<Extract<Entry, { kind: 'INVITATION' }>>) {
	const { t } = useLanguage();
	const clock = useViewerClock();
	const { poll, actor } = entry;
	const href = pollHref(poll.id);
	const times = { startTime: poll.startTime, endTime: poll.endTime ?? null };
	// The clock moves a Scheduled poll to Open and an Open one to closing; only Ended comes from the API
	const status = clock && derivePollStatus({ ...times, active: poll.status !== 'ENDED', votingActive: true }, clock.now);
	const when = clock && status && pollTiming(times, status, clock).when;
	// The API's status until the clock is known, then the same clock as the timing text
	const isOpen = status ? status === 'open' || status === 'closing' : poll.status === 'OPEN';
	const canVote = !poll.myOptionId && isOpen;
	return (
		<RowShell
			href={href}
			onOpen={onOpen}
			unread={!entry.read}
			icon={<ProfileAvatar username={actor.username} avatarUrl={actor.avatarUrl} className="size-9" />}
			line={
				<>
					{rich(t('notifications.invitedYou'), { name: strong(handle(actor.username)) })}{META_GAP}
					<RowLink href={href} onOpen={onOpen} className="font-medium">
						{poll.title}
					</RowLink>
				</>
			}
			meta={[t('notifications.inviteOnly'), when, useAge(entry.createdAt)]}
			action={
				<Link href={href} onClick={onOpen} className={buttonVariants({ size: 'xs', variant: canVote ? 'default' : 'outline' })}>
					{t(canVote ? 'poll.vote' : 'notifications.view')}
				</Link>
			}
		/>
	);
}

/** Follow back on the row; once following, the button says so. */
function FollowedRow({ entry, onOpen }: RowProps<Extract<Entry, { kind: 'FOLLOWED' }>>) {
	const { t } = useLanguage();
	const { actor } = entry;
	const follow = useFollow(actor.id, actor, {
		onChange: (following) => {
			rememberFollowing(actor.username, following);
			onOpen();
		},
	});
	return (
		<RowShell
			href={profileHref(actor.username)}
			onOpen={onOpen}
			unread={!entry.read}
			icon={<ProfileAvatar username={actor.username} avatarUrl={actor.avatarUrl} className="size-9" />}
			line={rich(t('notifications.followedYou'), {
				name: <ActorName actor={actor} onOpen={onOpen} />,
			})}
			meta={[useAge(entry.createdAt)]}
			action={<FollowButton follow={follow} username={actor.username} avatarUrl={actor.avatarUrl} size="xs" />}
		/>
	);
}

/** The newest follower names the group; See followers opens the whole list. */
function FollowGroupRow({ entry, onOpen, viewerUsername }: RowProps<FollowGroup>) {
	const { t, currentLanguage } = useLanguage();
	const [open, setOpen] = useState(false);
	const [{ actor, createdAt }] = entry.items;
	const others = entry.items.length - 1;
	const seeFollowers = () => {
		setOpen(true);
		onOpen();
	};
	return (
		<RowShell
			onOpen={seeFollowers}
			unread={entry.items.some((item) => !item.read)}
			icon={<ProfileAvatar username={actor.username} avatarUrl={actor.avatarUrl} className="size-9" />}
			// countText fills in the count and leaves `{name}` for rich to put the link in
			line={rich(countText(t, 'notifications.followedYouGroup', others, currentLanguage), {
				name: <ActorName actor={actor} onOpen={onOpen} />,
			})}
			meta={[useAge(createdAt)]}
			action={
				<>
					<Button variant="outline" size="xs" onClick={seeFollowers}>
						{t('notifications.seeFollowers')}
					</Button>
					<FollowListDialog username={viewerUsername} list={open ? 'followers' : null} onOpenChange={setOpen} />
				</>
			}
		/>
	);
}

/** Someone liked the viewer's Poll; opens it. */
function PollLikeRow({ entry, onOpen }: RowProps<Extract<Entry, { kind: 'POLL_LIKE' }>>) {
	const { t } = useLanguage();
	const { actor, poll } = entry;
	const href = pollHref(poll.id);
	return (
		<RowShell
			href={href}
			onOpen={onOpen}
			unread={!entry.read}
			icon={<ProfileAvatar username={actor.username} avatarUrl={actor.avatarUrl} className="size-9" />}
			line={rich(t('notifications.pollLiked'), {
				name: strong(handle(actor.username)),
				title: (
					<RowLink href={href} onOpen={onOpen} className="font-medium">
						{poll.title}
					</RowLink>
				),
			})}
			meta={[useAge(entry.createdAt)]}
		/>
	);
}

const COMMENT_ROW_LINE = {
	COMMENT: 'notifications.commented',
	MENTION: 'notifications.mentioned',
	LIKE: 'notifications.liked',
} as const;

/** A comment on the viewer's poll or reply, a mention of them, or a like of their comment; all open the comment. */
function CommentRow({ entry, onOpen }: RowProps<Extract<Entry, { kind: 'COMMENT' | 'MENTION' | 'LIKE' }>>) {
	const { t } = useLanguage();
	const { actor, poll, comment } = entry;
	const href = `${pollHref(poll.id)}${commentHash(comment)}`;
	return (
		<RowShell
			href={href}
			onOpen={onOpen}
			unread={!entry.read}
			icon={<ProfileAvatar username={actor.username} avatarUrl={actor.avatarUrl} className="size-9" />}
			// The API doesn't say whose comment a reply answers: on the viewer's poll it may be someone else's
			line={rich(t(entry.kind === 'COMMENT' && comment.parentId ? 'notifications.replied' : COMMENT_ROW_LINE[entry.kind]), {
				name: strong(handle(actor.username)),
				title: (
					<RowLink href={href} onOpen={onOpen} className="font-medium">
						{poll.title}
					</RowLink>
				),
			})}
			meta={[t('notifications.excerpt', { text: comment.excerpt }), useAge(entry.createdAt)]}
			action={
				<Link
					href={`${pollHref(poll.id)}${replyHash(comment)}`}
					onClick={onOpen}
					className={buttonVariants({ size: 'xs', variant: 'outline' })}
				>
					{t('comments.reply')}
				</Link>
			}
		/>
	);
}

/** Only while the viewer holds no Ballot, so the turnout is all there is to say: the counts stay sealed. */
function ClosingSoonRow({ entry, onOpen }: RowProps<Extract<Entry, { kind: 'CLOSING_SOON' }>>) {
	const { t, currentLanguage } = useLanguage();
	const voted = useVotedText();
	const clock = useViewerClock();
	const { poll } = entry;
	const href = pollHref(poll.id);
	const endsAt = poll.endTime ? Date.parse(poll.endTime) : null;
	// Once it has Ended there is nothing to count down to or vote in
	const hasEnded = !!clock && endsAt !== null && endsAt <= clock.now;
	const title = (
		<RowLink href={href} onOpen={onOpen} className="font-medium">
			{poll.title}
		</RowLink>
	);
	return (
		<RowShell
			href={href}
			onOpen={onOpen}
			unread={!entry.read}
			icon={
				<IconDisc>
					<Clock aria-hidden className="size-4 text-foreground" />
				</IconDisc>
			}
			line={
				clock && endsAt !== null && !hasEnded
					? rich(t('notifications.endsIn'), {
							title,
							duration: formatDuration(endsAt - clock.now, clock.language),
						})
					: title
			}
			meta={[
				t('notifications.notVoted'),
				<span key="turnout" className="tabular-nums">
					{/* Null only while a Poll with conditions hides its Turnout */}
					{poll.turnout == null
						? voted({})
						: t('notifications.votedSoFar', { count: poll.turnout.toLocaleString(toLocaleTag(currentLanguage)) })}
				</span>,
				useAge(entry.createdAt),
			]}
			action={
				!hasEnded && (
					<Link href={href} onClick={onOpen} className={buttonVariants({ size: 'xs', variant: 'outline' })}>
						{t('poll.vote')}
					</Link>
				)
			}
		/>
	);
}

function CommunityLockedRow({ entry, onOpen }: RowProps<Extract<Entry, { kind: 'COMMUNITY_LOCKED' }>>) {
	const { t } = useLanguage();
	const { actor } = entry;
	const href = '/settings#communities';
	return (
		<RowShell
			href={href}
			onOpen={onOpen}
			unread={!entry.read}
			icon={<ProfileAvatar username={actor.username} avatarUrl={actor.avatarUrl} className="size-9" />}
			line={rich(t('notifications.communityLocked'), {
				name: <ActorName actor={actor} onOpen={onOpen} />,
			})}
			meta={[useAge(entry.createdAt)]}
			action={
				<Link href={href} onClick={onOpen} className={buttonVariants({ size: 'xs', variant: 'outline' })}>
					{t('notifications.view')}
				</Link>
			}
		/>
	);
}

/** Accept or decline right in the feed; once answered the server drops the notification, so the row goes too. */
function CommunityInvitationRow({ entry, onOpen }: RowProps<Extract<Entry, { kind: 'COMMUNITY_INVITATION' }>>) {
	const { t } = useLanguage();
	const { refresh } = useUnreadCount();
	const { reloadCommunities } = useActing();
	const { actor, communityInvitation } = entry;
	const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
	const [answered, setAnswered] = useState(false);
	const age = useAge(entry.createdAt);
	if (answered) return null;

	const answer = async (choice: 'accept' | 'decline', row: Element | null) => {
		setBusy(choice);
		const result = await settle<ActionResult<unknown>>((choice === 'accept' ? acceptCommunityInvitation : declineCommunityInvitation)(communityInvitation.id));
		// The buttons stay busy while the row folds away, so it can't be answered twice
		if (!result.ok) {
			toast.error(apiErrorText(t, result));
			// Revoked, expired or answered elsewhere: nothing left to answer
			if (result.errorCode === 'community.invitation.not_found') {
				await foldAway(row, 8);
				setAnswered(true);
				refresh();
			} else {
				setBusy(null);
			}
			return;
		}
		toast.success(t(choice === 'accept' ? 'notifications.invitationAccepted' : 'notifications.invitationDeclined', { name: handle(actor.username) }));
		await foldAway(row, 8);
		setAnswered(true);
		refresh();
		if (choice === 'accept') reloadCommunities();
	};

	return (
		<RowShell
			href={communityInvitationHref(communityInvitation.id)}
			onOpen={onOpen}
			unread={!entry.read}
			icon={<ProfileAvatar username={actor.username} avatarUrl={actor.avatarUrl} className="size-9" />}
			line={rich(t('notifications.communityInvitation', { role: t(`communities.roles.${communityInvitation.role}`) }), {
				name: <ActorName actor={actor} onOpen={onOpen} />,
			})}
			meta={[age]}
			action={
				<>
					<Button size="xs" loading={busy === 'accept'} disabled={busy !== null} onClick={(event) => answer('accept', event.currentTarget.closest('li'))}>
						{t('notifications.accept')}
					</Button>
					<Button size="xs" variant="outline" loading={busy === 'decline'} disabled={busy !== null} onClick={(event) => answer('decline', event.currentTarget.closest('li'))}>
						{t('notifications.decline')}
					</Button>
				</>
			}
		/>
	);
}
