'use client';

import Link from 'next/link';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { CookieChoiceRow } from '@/components/layout/CookieConsent';
import type { Integrations } from '@/components/layout/HeadTrackingCode';
import { rowClassName, rowLinkClassName, RowText, SettingsCard } from '@/components/SettingsCard';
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
import { Input } from '@/components/ui/Input';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { ArrowUpRight, ChevronRight } from '@/components/ui/SvgIcons';
import { Switch } from '@/components/ui/Switch';
import { useLanguage } from '@/contexts/LanguageContext';
import { isSettingPublic, VISIBILITY_SETTINGS } from '@/features/account/visibility';
import { UpgradeButton } from '@/features/billing/UpgradeButton';
import { CommunityAccountsCard } from '@/features/communities/CommunityAccountsCard';
import { CreateCommunityDialog } from '@/features/communities/CreateCommunityDialog';
import { KeepCommunitiesDialog } from '@/features/communities/KeepCommunitiesDialog';
import type { MyCommunity } from '@/features/communities/schema';
import { ReportProblemDialog } from '@/features/feedback/ReportProblemDialog';
import { NOTIFICATION_SWITCHES } from '@/features/notifications/preferences';
import type { NotificationPreferences } from '@/features/notifications/schema';
import { updateNotificationPreferences } from '@/features/notifications/service';
import { useUnreadCount } from '@/features/notifications/UnreadCountProvider';
import { PasskeysPanel } from '@/features/passkeys/PasskeysPanel';
import { formatDate } from '@/features/polls/format';
import { getSessions } from '@/features/sessions/service';
import { useFocusAfterRender } from '@/hooks/useFocusAfterRender';
import { useHydrated } from '@/hooks/useHydrated';
import { useSavingKeys } from '@/hooks/useSavingKeys';
import { htmlLang, SUPPORTED_LANGUAGES } from '@/i18n-config';
import { aboutHref } from '@/lib/aboutSite';
import { apiErrorText } from '@/lib/api/error-text';
import { signout } from '@/lib/api/services/auth';
import { deleteMyAccount, editProfile } from '@/lib/api/services/users';
import { settle } from '@/lib/api/settle';
import { countText } from '@/lib/count';
import { cn, wrapRowText } from '@/lib/utils';
import type { CommunityQuota, MyProfile } from '@/types/user';

/** The page's sections, in order; the On this page list links to each. */
export const SETTINGS_SECTIONS = ['voting', 'notifications', 'appearance', 'privacy', 'help', 'communities', 'account', 'about'] as const;

/** The about site's pages the About section links to. */
const ABOUT_PAGES = [
	{ slug: 'about', labelKey: 'settings.aboutVomatt' },
	{ slug: 'terms-of-service', labelKey: 'settings.terms' },
	{ slug: 'privacy-policy', labelKey: 'settings.privacyPolicy' },
];

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
	return (
		<section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20 space-y-2.5">
			<h2 id={`${id}-title`} className="text-title-4">
				{title}
			</h2>
			{children}
		</section>
	);
}

export default function AccountSettings({
	profile,
	inviteListCount,
	notificationPreferences,
	communities,
	integrations,
}: {
	profile: MyProfile;
	/** How many invite lists the user has; null when they couldn't be loaded. */
	inviteListCount: number | null;
	/** Null when they couldn't be loaded. */
	notificationPreferences: NotificationPreferences | null;
	/** The community accounts the user belongs to; the section shows only with some. */
	communities: MyCommunity[];
	/** Sanity's analytics IDs; the cookie choice row shows only with one. */
	integrations?: Integrations | null;
}) {
	const { t, currentLanguage } = useLanguage();
	const [reportOpen, setReportOpen] = useState(false);
	const deviceCount = useDeviceCount();
	// Read out by screen readers after each save; the switch itself shows the change
	const [announcement, setAnnouncement] = useState('');
	const visibility = profile.visibilitySettings ?? {};
	const shownCount = VISIBILITY_SETTINGS.filter((setting) => isSettingPublic(visibility, setting)).length;

	const [anonymousDefault, toggleAnonymousDefault] = useProfileSwitch(
		'anonymousBallotByDefault',
		profile.anonymousBallotByDefault,
		(value) => setAnnouncement(t(value ? 'account.anonymousDefaultOn' : 'account.anonymousDefaultOff'))
	);
	const [eligibilityConsent, toggleEligibilityConsent] = useProfileSwitch(
		'eligibilityConsent',
		profile.eligibilityConsent ?? false,
		(value) => setAnnouncement(t(value ? 'account.eligibilityConsentOn' : 'account.eligibilityConsentOff'))
	);

	return (
		<div className="space-y-8">
			<p role="status" className="sr-only">
				{announcement}
			</p>

			<Section id="voting" title={t('settings.voting')}>
				<SettingsCard>
					<label htmlFor="anonymous-default" className={cn(rowClassName, 'cursor-pointer')}>
						<RowText id="anonymous-default" title={t('account.anonymousDefault')} body={t('account.anonymousDefaultBody')} />
						<Switch
							id="anonymous-default"
							aria-labelledby="anonymous-default-label"
							aria-describedby="anonymous-default-body"
							checked={anonymousDefault}
							onCheckedChange={toggleAnonymousDefault}
						/>
					</label>
					<label htmlFor="eligibility-consent" className={cn(rowClassName, 'cursor-pointer')}>
						<RowText
							id="eligibility-consent"
							title={t('account.eligibilityConsent')}
							body={
								<>
									{t('account.eligibilityConsentBody')}{' '}
									<a href={aboutHref('privacy-policy', currentLanguage)} className="underline underline-offset-2">
										{t('common.privacyPolicy')}
									</a>
								</>
							}
						/>
						<Switch
							id="eligibility-consent"
							aria-labelledby="eligibility-consent-label"
							aria-describedby="eligibility-consent-body"
							checked={eligibilityConsent}
							onCheckedChange={toggleEligibilityConsent}
						/>
					</label>
					<Link href="/settings/invite-lists" className={rowLinkClassName}>
						<RowText title={t('account.tabGroups')} body={t('settings.inviteListsBody')} />
						{inviteListCount !== null && (
							<span className="text-body-4 whitespace-nowrap text-muted-foreground">
								{countText(t, 'settings.inviteListCount', inviteListCount, currentLanguage)}
							</span>
						)}
						<ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
					</Link>
				</SettingsCard>
			</Section>

			<Section id="notifications" title={t('notifications.title')}>
				{notificationPreferences ? (
					<NotificationSwitches initial={notificationPreferences} announce={setAnnouncement} />
				) : (
					<SettingsCard>
						<p className={cn(rowClassName, 'text-body-4 text-muted-foreground')}>{t('settings.notificationsFailed')}</p>
					</SettingsCard>
				)}
			</Section>

			<Section id="appearance" title={t('settings.appearanceAndLanguage')}>
				<SettingsCard>
					<div className={cn(rowClassName, 'flex-wrap')}>
						<RowText title={t('settings.theme')} body={t('settings.themeBody')} />
						<ThemeChoice />
					</div>
					<Link href="/settings/language" className={rowLinkClassName}>
						<RowText title={t('settings.language')} body={t('settings.languageBody')} />
						<span lang={htmlLang(currentLanguage)} className="text-body-4 text-muted-foreground">
							{SUPPORTED_LANGUAGES[currentLanguage]}
						</span>
						<ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
					</Link>
				</SettingsCard>
			</Section>

			<Section id="privacy" title={t('settings.privacy')}>
				<SettingsCard>
					<Link href="/settings/visibility" className={rowLinkClassName}>
						<RowText title={t('account.privacyTitle')} body={t('settings.whatOthersSeeBody')} />
						<span className="text-body-4 text-muted-foreground">
							{t('settings.shownCount', { shown: shownCount, total: VISIBILITY_SETTINGS.length })}
						</span>
						<ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
					</Link>
					<Link href="/settings/blocked" className={rowLinkClassName}>
						<RowText title={t('blocks.title')} body={t('settings.blockedBody')} />
						<ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
					</Link>
					<CookieChoiceRow integrations={integrations} />
				</SettingsCard>
			</Section>

			<Section id="help" title={t('settings.help')}>
				<SettingsCard>
					<button type="button" onClick={() => setReportOpen(true)} className={cn(rowLinkClassName, 'w-full text-left')}>
						<RowText title={t('navigation.reportProblem')} body={t('settings.reportProblemBody')} />
						<ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
					</button>
				</SettingsCard>
				<ReportProblemDialog open={reportOpen} onOpenChange={setReportOpen} />
			</Section>

			<Section id="communities" title={t('communities.title')}>
				{profile.communityQuota?.selectionRequired && (
					<SettingsCard>
						<KeepRow quota={profile.communityQuota} communities={communities} />
					</SettingsCard>
				)}
				{communities.length > 0 && (
					<CommunityAccountsCard
						communities={communities}
						canUnlock={!!profile.communityQuota && profile.communityQuota.owned < profile.communityQuota.limit}
					/>
				)}
				<CreateCommunityRow profile={profile} />
			</Section>

			<Section id="account" title={t('settings.account')}>
				<SettingsCard>
					<div className={cn(rowClassName, 'flex-wrap')}>
						<RowText title={t('account.signOutTitle')} body={<span className="wrap-anywhere">{profile.email ?? profile.phoneNumber}</span>} />
						<Button variant="outline" size="md" onClick={() => signout()}>
							{t('account.signOut')}
						</Button>
					</div>
					<div className={cn(rowClassName, 'flex-col items-stretch')}>
						<PasskeysPanel />
					</div>
					<Link href="/settings/devices" className={rowLinkClassName}>
						<RowText title={t('sessions.title')} body={t('sessions.body')} />
						{/* Keeps its room while the count loads, so the row's text doesn't rewrap when it arrives */}
						<span
							aria-hidden={deviceCount === null}
							className={cn(
								'text-body-4 whitespace-nowrap text-muted-foreground tabular-nums',
								deviceCount === null && 'invisible'
							)}
						>
							{countText(t, 'settings.deviceCount', deviceCount ?? 1, currentLanguage)}
						</span>
						<ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
					</Link>
				</SettingsCard>
			</Section>

			<Section id="about" title={t('settings.about')}>
				<SettingsCard>
					{ABOUT_PAGES.map(({ slug, labelKey }) => (
						<a key={slug} href={aboutHref(slug, currentLanguage)} className={rowLinkClassName}>
							<RowText title={t(labelKey)} />
							{/* Another site, not a Settings page */}
							<ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
						</a>
					))}
				</SettingsCard>
			</Section>

			{/* Kept apart, at the end, and quiet until opened */}
			<DeleteAccount username={profile.username} />
		</div>
	);
}

/** Until the user chooses which community accounts to keep, by when, and the way to choose. */
function KeepRow({ quota, communities }: { quota: CommunityQuota; communities: MyCommunity[] }) {
	const { t, currentLanguage } = useLanguage();
	const [open, setOpen] = useState(false);
	return (
		<div className={cn(rowClassName, 'flex-wrap')}>
			<RowText
				title={t('communities.keep.rowTitle')}
				body={
					quota.selectionDeadline && (
						<span suppressHydrationWarning>
							{t('communities.keep.deadline', { date: formatDate(quota.selectionDeadline, currentLanguage) })}
						</span>
					)
				}
			/>
			<Button size="md" onClick={() => setOpen(true)}>
				{t('communities.keep.choose')}
			</Button>
			<KeepCommunitiesDialog open={open} onOpenChange={setOpen} quota={quota} communities={communities} />
		</div>
	);
}

/** Starts a new community account; the user becomes its owner and lands on its members page. At the plan's limit, says so instead. */
function CreateCommunityRow({ profile: { plan, communityQuota: quota } }: { profile: MyProfile }) {
	const { t } = useLanguage();
	const [open, setOpen] = useState(false);
	// Over the limit, the Keep row above already says so
	if (quota?.selectionRequired) return null;
	const owned = quota && (
		<span className="block tabular-nums">{t('communities.quota', { owned: quota.owned, limit: quota.limit })}</span>
	);
	if (quota && quota.owned >= quota.limit) {
		const free = plan === 'FREE';
		return (
			<SettingsCard>
				<div className={cn(rowClassName, 'flex-wrap')}>
					<RowText
						title={t('communities.limitTitle')}
						body={
							<>
								{t(free ? 'communities.limitBodyFree' : 'communities.limitBodyPro')}
								{owned}
							</>
						}
					/>
					{free && <UpgradeButton />}
				</div>
			</SettingsCard>
		);
	}
	return (
		<SettingsCard>
			<button
				type="button"
				onClick={() => setOpen(true)}
				aria-labelledby="create-community-label"
				aria-describedby="create-community-body"
				className={cn(rowLinkClassName, 'w-full text-left')}
			>
				<RowText
					id="create-community"
					title={t('communities.createTitle')}
					body={
						<>
							{t('communities.createBody')}
							{owned}
						</>
					}
				/>
				<ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
			</button>
			<CreateCommunityDialog open={open} onOpenChange={setOpen} />
		</SettingsCard>
	);
}

/**
 * How many devices the user is signed in on; null until loaded or when they couldn't be. Fetched on
 * each visit rather than with the page, so it neither holds the page up nor comes back stale with
 * the browser's Back from Signed-in devices.
 */
function useDeviceCount() {
	const [count, setCount] = useState<number | null>(null);
	useEffect(() => {
		let ignore = false;
		settle(getSessions()).then((result) => {
			if (!ignore && result.ok) setCount(result.data.length);
		});
		return () => {
			ignore = true;
		};
	}, []);
	return count;
}

/** Which kinds the feed and the unread count include; each switch changes at once and goes back if the save fails. */
function NotificationSwitches({
	initial,
	announce,
}: {
	initial: NotificationPreferences;
	announce: (text: string) => void;
}) {
	const { t } = useLanguage();
	const { refresh } = useUnreadCount();
	const [preferences, setPreferences] = useState(initial);
	const [saving, setSavingKey] = useSavingKeys<keyof NotificationPreferences>();

	const toggle = async (key: keyof NotificationPreferences, value: boolean, name: string) => {
		setPreferences((current) => ({ ...current, [key]: value }));
		setSavingKey(key, true);
		const result = await settle(updateNotificationPreferences({ [key]: value }));
		setSavingKey(key, false);
		if (result.ok) {
			// Only this switch: another one may still be saving
			setPreferences((current) => ({ ...current, [key]: result.data[key] }));
			announce(t(value ? 'settings.notifyOn' : 'settings.notifyOff', { name }));
			// A kind switched off leaves the unread count
			refresh();
		} else {
			setPreferences((current) => ({ ...current, [key]: !value }));
			toast.error(apiErrorText(t, result, 'account.saveFailed'), { duration: Infinity });
		}
	};

	return (
		<SettingsCard>
			{NOTIFICATION_SWITCHES.map(({ key, title, body }) => {
				const id = `notify-${key}`;
				return (
					<label key={key} htmlFor={id} className={cn(rowClassName, 'cursor-pointer')}>
						<RowText id={id} title={t(title)} body={t(body)} />
						<Switch
							id={id}
							aria-labelledby={`${id}-label`}
							aria-describedby={`${id}-body`}
							checked={preferences[key]}
							disabled={saving.has(key)}
							onCheckedChange={(value) => toggle(key, value, t(title))}
						/>
					</label>
				);
			})}
		</SettingsCard>
	);
}

function ThemeChoice() {
	const { t } = useLanguage();
	const { theme, setTheme } = useTheme();
	// The saved theme is only known in the browser
	const isHydrated = useHydrated();
	return (
		<SegmentedControl
			label={t('settings.theme')}
			value={isHydrated ? (theme as 'system' | 'light' | 'dark') : undefined}
			onValueChange={setTheme}
			options={[
				{ value: 'system', label: t('navigation.themeAuto') },
				{ value: 'light', label: t('navigation.themeLight') },
				{ value: 'dark', label: t('navigation.themeDark') },
			]}
		/>
	);
}

/**
 * Highlights the section in view in the On this page list: the last one whose top has passed
 * the top fifth of the viewport, or the last section once a scrolling page reaches its end (its
 * top may never get that high). A clicked section stays marked until the page scrolls away
 * from where the click took it, as the page can't always bring it to the top.
 */
export function useSectionInView(ids: readonly string[]) {
	const [current, setCurrent] = useState<string>(ids[0]);
	// Where the page stood once the clicked link's jump was done; undefined until then
	const pin = useRef<{ y?: number } | null>(null);
	useEffect(() => {
		const update = () => {
			if (pin.current) {
				if (pin.current.y === undefined || Math.abs(window.scrollY - pin.current.y) < 1) return;
				pin.current = null;
			}
			const { scrollHeight } = document.documentElement;
			const scrolls = scrollHeight > window.innerHeight;
			if (scrolls && window.innerHeight + window.scrollY >= scrollHeight - 1) {
				setCurrent(ids[ids.length - 1]);
				return;
			}
			let passed = ids[0];
			for (const id of ids) {
				const element = document.getElementById(id);
				if (element && element.getBoundingClientRect().top <= window.innerHeight * 0.2) passed = id;
			}
			setCurrent(passed);
		};
		// Measured once per frame, however many scroll events it brings
		let frame = 0;
		const schedule = () => {
			if (!frame)
				frame = requestAnimationFrame(() => {
					frame = 0;
					update();
				});
		};
		update();
		window.addEventListener('scroll', schedule, { passive: true });
		window.addEventListener('resize', schedule);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener('scroll', schedule);
			window.removeEventListener('resize', schedule);
		};
	}, [ids]);
	const select = (id: string) => {
		const clicked = { y: undefined as number | undefined };
		pin.current = clicked;
		setCurrent(id);
		// The link's jump happens after this handler, before the next frame
		requestAnimationFrame(() => {
			clicked.y = window.scrollY;
		});
	};
	return [current, select] as const;
}

/** Deletion refusals with their own copy; anything else goes through apiErrorText. */
const DELETE_ERROR_KEYS: Record<string, string> = {
	'admin.last_admin': 'account.deleteLastAdmin',
	'community.last_owner': 'communities.deleteLastOwner',
};

function DeleteAccount({ username }: { username: string }) {
	const { t } = useLanguage();
	const [open, setOpen] = useState(false);
	const [confirmation, setConfirmation] = useState('');
	const [mismatch, setMismatch] = useState(false);
	const [isDeleting, setIsDeleting] = useState(false);
	const [confirmationInput, focusConfirmation] = useFocusAfterRender<HTMLInputElement>();

	const remove = async () => {
		// Enabled even before a match, so the button stays reachable and says what's missing
		if (confirmation.trim().toLowerCase() !== username.toLowerCase()) {
			setMismatch(true);
			focusConfirmation();
			return;
		}
		setIsDeleting(true);
		// Only returns on failure; success redirects
		const result = await settle(deleteMyAccount());
		setIsDeleting(false);
		const key = result.errorCode && DELETE_ERROR_KEYS[result.errorCode];
		const lastOwner = result.errorCode === 'community.last_owner';
		// Ownership has to move first, so the dialog goes and the toast's action can be reached
		if (lastOwner) setOpen(false);
		toast.error(key ? t(key) : apiErrorText(t, result, 'account.deleteFailed'), {
			duration: Infinity,
			// Ownership is handed over from the community account's members page
			...(lastOwner && {
				action: {
					label: t('communities.goToCommunities'),
					onClick: () => document.getElementById('communities')?.scrollIntoView(),
				},
			}),
		});
	};

	return (
		<section
			aria-labelledby="delete-title"
			className={cn(rowClassName, 'flex-wrap rounded-2xl border border-destructive/30 bg-card')}
		>
			<span className={wrapRowText}>
				<h2 id="delete-title" className="font-medium text-destructive">
					{t('account.deleteTitle')}
				</h2>
				<span className="block text-caption-1 leading-normal text-muted-foreground">{t('account.deleteBody')}</span>
			</span>
			<Button variant="outline" size="md" className="border-destructive/45 text-destructive hover:text-destructive" onClick={() => setOpen(true)}>
				{t('account.deleteCtaEllipsis')}
			</Button>
			<AlertDialog open={open} onOpenChange={setOpen}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>{t('account.deleteConfirmTitle')}</AlertDialogTitle>
						<AlertDialogDescription className="wrap-anywhere">
							{t('account.deleteConfirmBody', { username })}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<div className="space-y-1.5">
						<Input
							ref={confirmationInput}
							value={confirmation}
							onChange={(event) => {
								setConfirmation(event.target.value);
								setMismatch(false);
							}}
							aria-label={t('account.deleteConfirmLabel')}
							aria-invalid={mismatch}
							aria-describedby={mismatch ? 'delete-confirm-error' : undefined}
							placeholder={username}
							autoComplete="off"
						/>
						{mismatch && (
							<p id="delete-confirm-error" className="wrap-anywhere text-caption-3 text-destructive">
								{t('account.deleteConfirmMismatch', { username })}
							</p>
						)}
					</div>
					<AlertDialogFooter>
						<AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
						<AlertDialogAction
							loading={isDeleting}
							onClick={remove}
							variant="destructive"
						>
							{t('account.deleteCta')}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</section>
	);
}

const SECTION_TITLES: Record<(typeof SETTINGS_SECTIONS)[number], string> = {
	voting: 'settings.voting',
	notifications: 'notifications.title',
	appearance: 'settings.appearanceAndLanguage',
	privacy: 'settings.privacy',
	help: 'settings.help',
	communities: 'communities.title',
	account: 'settings.account',
	about: 'settings.about',
};

/** On this page: the sections as links, the one in view marked. */
export function SettingsNav() {
	const { t } = useLanguage();
	const [current, select] = useSectionInView(SETTINGS_SECTIONS);
	return (
		<nav aria-labelledby="settings-nav">
			<p id="settings-nav" className="mb-2 text-caption-2 font-medium text-muted-foreground">
				{t('settings.onThisPage')}
			</p>
			<ul>
				{SETTINGS_SECTIONS.map((id) => (
					<li key={id}>
						<a
							href={`#${id}`}
							onClick={(event) => {
								// A modifier opens the link elsewhere and leaves this page where it is
								if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
								select(id);
							}}
							aria-current={current === id ? 'location' : undefined}
							className={cn(
								'block border-l-2 border-border px-3 py-1.5 text-body-4 text-muted-foreground transition-colors hover:text-foreground',
								'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring',
								current === id && 'border-foreground font-medium text-foreground'
							)}
						>
							{t(SECTION_TITLES[id])}
						</a>
					</li>
				))}
			</ul>
		</nav>
	);
}

/**
 * A private profile switch saved at once: it flips right away and goes back if the save fails.
 * `onSaved` runs once the server confirms the new value.
 */
function useProfileSwitch(
	field: 'anonymousBallotByDefault' | 'eligibilityConsent',
	initial: boolean,
	onSaved: (value: boolean) => void
) {
	const { t } = useLanguage();
	const [value, setValue] = useState(initial);
	// The last value the server confirmed; quick toggles can answer out of order
	const saved = useRef(initial);
	const toggle = async (next: boolean) => {
		setValue(next);
		const result = await settle(editProfile({ [field]: next }));
		if (result.ok) {
			saved.current = next;
			onSaved(next);
		} else {
			setValue(saved.current);
			toast.error(apiErrorText(t, result, 'account.saveFailed'), { duration: Infinity });
		}
	};
	return [value, toggle] as const;
}
