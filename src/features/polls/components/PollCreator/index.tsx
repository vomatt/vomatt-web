'use client';

import { Menu } from '@base-ui/react/menu';
import { zodResolver } from '@hookform/resolvers/zod';
import {
	AnimatePresence,
	m,
	Reorder,
	useDragControls,
	useIsPresent,
	useReducedMotion,
} from 'motion/react';
import { useRouter } from 'next/navigation';
import {
	type FormEvent,
	type KeyboardEvent,
	type PointerEvent as ReactPointerEvent,
	ReactElement,
	type ReactNode,
	type RefObject,
	useEffect,
	useId,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import { PillGroup } from '@/components/PillGroup';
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
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
} from '@/components/ui/Dialog';
import { FieldMessage } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { menuItemClassName, menuPopupClassName } from '@/components/ui/menu';
import { CircleUser, Eye, GripVertical, Lock, Plus, User, Users, X } from '@/components/ui/SvgIcons';
import { Textarea } from '@/components/ui/Textarea';
import { TideRule, TideRules } from '@/components/ui/TidePanel';
import { ENTER, EXIT, Unfold } from '@/components/Unfold';
import { useLanguage } from '@/contexts/LanguageContext';
import { useActing } from '@/features/communities/ActingProvider';
import { accountName } from '@/features/communities/schema';
import { trackEvent } from '@/lib/analytics';
import { apiErrorText } from '@/lib/api/error-text';
import { settle } from '@/lib/api/settle';
import { toLocaleTag } from '@/lib/locale';
import { pollHref } from '@/lib/routes';
import { cn } from '@/lib/utils';

import { deleteDraft, type PollDraft, saveDraft } from '../../drafts';
import { describeEligibility, hasConditions } from '../../eligibility';
import { joinSentences } from '../../format';
import {
	AGE_BANDS,
	AudienceSchema,
	ELIGIBILITY_GENDERS,
	type Poll,
	POLL_DESCRIPTION_MAX,
	POLL_OPTION_MAX,
	POLL_OPTIONS_LIMIT,
	POLL_OPTIONS_MIN,
	POLL_TITLE_MAX,
	type VoterVisibility,
} from '../../schema';
import { createPoll, updatePoll } from '../../service';
import {
	derivePollStatus,
	MIN_TURNOUT,
	type PollStatus,
	visibilityLevel,
} from '../../status';
import { BallotMark } from '../BallotMotion';
import { InviteePicker } from '../InviteePicker';
import { StatusChip } from '../StatusChip';
import {
	emptyPollForm,
	formToInput,
	pollFormSchema,
	type PollFormValues,
	pollToForm,
	toDateTimeInput,
	toSingleLine,
} from './formSchema';

const HOUR = 3600_000;
// An option's counter shows once its text is this close to the limit
const OPTION_COUNTER_WITHIN = 20;
const DESCRIPTION_COUNTER_WITHIN = 100;
const END_PRESETS = [
	{ key: '1h', label: 'pollCreator.preset1h', ms: HOUR },
	{ key: '24h', label: 'pollCreator.preset24h', ms: 24 * HOUR },
	{ key: '3d', label: 'pollCreator.preset3d', ms: 3 * 24 * HOUR },
	{ key: '1w', label: 'pollCreator.preset1w', ms: 7 * 24 * HOUR },
] as const;
const VISIBILITY_ORDER: VoterVisibility[] = ['owner', 'signed-in', 'nobody'];
/** The write step's field labels and legends. */
const LABEL = 'text-body-4 leading-snug font-medium';

/** Writing and review slide toward where the step goes: forward to the left, back to the right. */
const STEP_VARIANTS = {
	enter: (direction: number) => ({
		opacity: 0,
		x: direction * 16,
		filter: 'blur(4px)',
	}),
	center: { opacity: 1, x: 0, filter: 'blur(0px)', transition: ENTER },
	exit: (direction: number) => ({
		opacity: 0,
		x: direction * -16,
		filter: 'blur(4px)',
		transition: EXIT,
	}),
};
/** Under reduced motion the steps only cross-fade. */
const STEP_FADE = {
	enter: { opacity: 0 },
	center: { opacity: 1, transition: ENTER },
	exit: { opacity: 0, transition: EXIT },
};

/** An option row that only its handle drags, so touching the field types and scrolls as usual. */
function OptionItem({
	value,
	onDragStart,
	children,
}: {
	value: string;
	onDragStart: () => void;
	children: (startDrag: (e: ReactPointerEvent) => void) => ReactNode;
}) {
	const controls = useDragControls();
	return (
		<Reorder.Item
			as="div"
			value={value}
			dragListener={false}
			dragControls={controls}
			// Position only: a full layout animation would stretch the row while it unfolds
			layout="position"
			whileDrag={{ scale: 1.02 }}
			onDragStart={onDragStart}
		>
			{children((e) => controls.start(e))}
		</Reorder.Item>
	);
}

/** Shows one text in the room of the taller, so switching to the other doesn't move what follows. */
function Reserved({ shown, other }: { shown: string; other?: string }) {
	return (
		<span className="grid *:col-start-1 *:row-start-1">
			<span>{shown}</span>
			{other && (
				<span aria-hidden className="invisible">
					{other}
				</span>
			)}
		</span>
	);
}

/** One step's content; inert while it leaves, since it is laid over the step that replaced it. */
function StepLayer({ children }: { children: ReactNode }) {
	const isPresent = useIsPresent();
	return (
		<div inert={!isPresent} className="space-y-4 p-4 sm:px-5">
			{children}
		</div>
	);
}

/**
 * Write everything on one screen, then review it the way voters will see it.
 * Status and times are fixed when entering review.
 */
type ReviewSnapshot = {
	status: PollStatus;
	startTime: string;
	endTime: string;
};

export interface PollCreatorProps {
	/** A single button element; it becomes the dialog trigger. */
	triggerChildren?: ReactElement;
	/** Edit this Scheduled Poll and save it with PUT. */
	poll?: Poll;
	/** Resume a saved draft. */
	draft?: PollDraft;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	onSaved?: () => void;
	/** Where focus returns on close when the creator has no trigger of its own. */
	finalFocus?: RefObject<HTMLElement | null>;
}

// Below Tailwind's sm, where the popup's classes make it fill the screen
const SHEET_QUERY = '(width < 40rem)';

function subscribeSheet(onChange: () => void) {
	const query = window.matchMedia?.(SHEET_QUERY);
	query?.addEventListener('change', onChange);
	return () => query?.removeEventListener('change', onChange);
}

/** Whether the creator is a full-screen sheet rather than a centered dialog. */
const useIsSheet = () =>
	useSyncExternalStore(subscribeSheet, () => !!window.matchMedia?.(SHEET_QUERY).matches, () => false);

function initialValues(poll?: Poll, draft?: PollDraft) {
	if (poll) return pollToForm(poll);
	return draft?.values ?? emptyPollForm();
}

/** Return alone: not Cmd/Ctrl+Return (submits), not Return that commits IME text. */
function isPlainReturn(e: KeyboardEvent) {
	return (
		e.key === 'Enter' &&
		!e.metaKey &&
		!e.ctrlKey &&
		!e.nativeEvent.isComposing &&
		e.keyCode !== 229
	);
}

/**
 * Focus another field right away. react-hook-form's setFocus waits a tick,
 * so keys typed in between would land in the field being left.
 */
function focusField(
	e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
	name: string
) {
	const field = e.currentTarget.form?.elements.namedItem(name);
	if (field instanceof HTMLElement) field.focus();
}

/** A `datetime-local` value as ISO, or null when empty or unparseable. */
function localToIso(value: string) {
	const time = Date.parse(value);
	return value && !Number.isNaN(time) ? new Date(time).toISOString() : null;
}

export function PollCreator({
	triggerChildren,
	poll,
	draft,
	open: openProp,
	onOpenChange,
	onSaved,
	finalFocus,
}: PollCreatorProps) {
	const { t, currentLanguage } = useLanguage();
	const { acting } = useActing();
	const router = useRouter();
	const isEdit = !!poll;
	const [internalOpen, setInternalOpen] = useState(false);
	const open = openProp ?? internalOpen;
	// Built once: they read the clock, and useForm only needs the first value
	const [defaults] = useState(() => initialValues(poll, draft));
	const initialPreset = isEdit || draft ? null : '3d';
	// null while writing
	const [review, setReview] = useState<ReviewSnapshot | null>(null);
	const [showContext, setShowContext] = useState(!!defaults.description);
	// null is Custom: the end (and opening) times are typed in
	const [endPreset, setEndPreset] = useState<string | null>(initialPreset);
	const [showSaveDraftAlert, setShowSaveDraftAlert] = useState(false);
	const [moveMessage, setMoveMessage] = useState('');
	// Move up and Move down for the option whose handle was tapped; kept while the menu closes, so it stays put
	const [moveMenu, setMoveMenu] = useState<{ open: boolean; index: number; anchor: HTMLElement } | null>(null);
	// A drag ends in a click on its handle, which mustn't open the menu
	const dragged = useRef(false);
	const moveHintId = useId();

	const {
		register,
		control,
		handleSubmit,
		reset,
		getValues,
		getFieldState,
		setValue,
		setError,
		setFocus,
		clearErrors,
		formState: { errors, isDirty, isSubmitted, isSubmitting },
	} = useForm({
		resolver: zodResolver(pollFormSchema),
		defaultValues: defaults,
	});
	const { fields, append, remove, move, swap } = useFieldArray({
		control,
		name: 'options',
	});
	const [title, description, options, startTime, chosenVisibility, audience, eligibility] =
		useWatch({
			control,
			name: [
				'title',
				'description',
				'options',
				'startTime',
				'voterVisibility',
				'audience',
				'eligibility',
			],
		});
	const isInviteOnly = audience === 'invite-only';
	// "Some people", picked or not: an Invite-only Poll has none, its Invitees are who votes
	const limitsVoters = !isInviteOnly && eligibility !== null;
	// What is sent: a Poll with conditions hides who voted, whatever was chosen before
	const voterVisibility: VoterVisibility = limitsVoters ? 'nobody' : chosenVisibility;
	// Switching to Invite-only took conditions away; the group says so until Audience changes again
	const [conditionsCleared, setConditionsCleared] = useState(false);
	const titleRef = useRef<HTMLHeadingElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const reduceMotion = useReducedMotion();
	const sheet = useIsSheet();

	// Each step starts at its top. The write form unmounts on review; land on the step title so it is announced
	useEffect(() => {
		if (scrollRef.current) scrollRef.current.scrollTop = 0;
		if (review) titleRef.current?.focus();
	}, [review]);
	const level = visibilityLevel({ voterVisibility, audience });
	// "Only me" while acting is the community: everyone acting as it sees the voter list, not the person
	const visibilityText = (group: 'visibility' | 'ruleVisibility', value: VoterVisibility, suffix = '') => {
		const key = visibilityLevel({ voterVisibility: value, audience });
		return key === 'owner' && acting
			? t(`pollCreator.${group}.community${suffix}`, { name: accountName(acting) })
			: t(`pollCreator.${group}.${key}${suffix}`);
	};

	const setOpen = (value: boolean) => {
		setInternalOpen(value);
		onOpenChange?.(value);
	};

	const close = () => {
		const values = initialValues(poll, draft);
		reset(values);
		setReview(null);
		setShowContext(!!values.description);
		setEndPreset(initialPreset);
		setOpen(false);
	};

	// Warn before the browser closes or refreshes with unsaved changes
	useEffect(() => {
		if (!open || !isDirty) return;
		const handleBeforeUnload = (e: BeforeUnloadEvent) => {
			e.preventDefault();
			e.returnValue = '';
		};
		window.addEventListener('beforeunload', handleBeforeUnload);
		return () => window.removeEventListener('beforeunload', handleBeforeUnload);
	}, [open, isDirty]);

	const handleOpenChange = (value: boolean) => {
		if (value) setOpen(true);
		else if (isDirty) setShowSaveDraftAlert(true);
		else close();
	};

	const handleSaveDraft = () => {
		saveDraft(getValues(), draft?.id);
		toast(t('pollCreator.draftSaved'));
		setShowSaveDraftAlert(false);
		close();
	};

	const handleDiscard = () => {
		setShowSaveDraftAlert(false);
		close();
	};

	/** A typed end can pass while the dialog is open; show the field so the error has a place. */
	const revealEndError = () => {
		if (getFieldState('endTime').invalid) setEndPreset(null);
	};

	// The review's buttons unmount with it, so focus would fall to the page: land on the question
	const backToWriting = () => {
		setReview(null);
		setTimeout(() => setFocus('title'));
	};

	const showReview = (values: PollFormValues) => {
		// eslint-disable-next-line react-hooks/purity -- only called from event handlers, never during render
		const now = Date.now();
		// localToIso, not formToInput: a corrupt draft time must not throw here
		const startTime =
			localToIso(values.startTime) ?? new Date(now).toISOString();
		const endTime = localToIso(values.endTime) ?? startTime;
		const status = derivePollStatus(
			{ active: true, votingActive: true, startTime, endTime },
			now
		);
		setReview({ status, startTime, endTime });
	};

	// handleSubmit, not trigger: it focuses the first error and re-validates fields as they change
	const goToReview = (e: FormEvent) =>
		handleSubmit(showReview, revealEndError)(e);

	const publish = handleSubmit(
		async (values: PollFormValues) => {
			const preset = END_PRESETS.find(({ key }) => key === endPreset);
			const input = formToInput(values, preset?.ms);
			const result = await settle(
				// An edit replaces the tags, and this form has none to offer: keep the Poll's own
				isEdit ? updatePoll(poll.id, { ...input, tagIds: poll.tags?.map((tag) => tag.id) }) : createPoll(input)
			);
			if (!result.ok) {
				setError('root', { message: apiErrorText(t, result) });
				return;
			}
			if (!isEdit) trackEvent('poll_created', { audience: values.audience });
			if (draft) deleteDraft(draft.id);
			toast(t(isEdit ? 'pollCreator.saved' : 'pollCreator.published'));
			close();
			onSaved?.();
			// A new poll's first job is collecting votes: land on it, next to the share button
			if (!isEdit && result.data?.id) router.push(pollHref(result.data.id));
		},
		// Something changed since review (e.g. the end passed): back to writing, errors visible
		() => {
			setReview(null);
			revealEndError();
		}
	);

	const applyPreset = (key: string, ms: number) => {
		const start = getValues('startTime');
		// eslint-disable-next-line react-hooks/purity -- only called from event handlers, never during render
		const base = start ? Date.parse(start) : Date.now();
		setValue('endTime', toDateTimeInput(new Date(base + ms)), {
			shouldDirty: true,
			shouldValidate: !!errors.endTime,
		});
		setEndPreset(key);
	};

	const setEligibility = (value: PollFormValues['eligibility']) =>
		setValue('eligibility', value, { shouldDirty: true, shouldValidate: isSubmitted });

	const toggleCondition = <K extends 'genders' | 'ageBands'>(kind: K, value: NonNullable<PollFormValues['eligibility']>[K][number]) => {
		if (!eligibility) return;
		const current: string[] = eligibility[kind];
		const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
		setEligibility({ ...eligibility, [kind]: next });
	};

	const changeAudience = (value: PollFormValues['audience'], onChange: (value: PollFormValues['audience']) => void) => {
		onChange(value);
		const clearing = value === 'invite-only' && hasConditions(eligibility);
		if (clearing) setEligibility(null);
		setConditionsCleared(clearing);
	};

	const reapplyPreset = () => {
		const preset = END_PRESETS.find(({ key }) => key === endPreset);
		if (preset) applyPreset(preset.key, preset.ms);
	};

	// Each distinct message once, translated, with an id for aria-describedby (the first takes `id` itself)
	const fieldErrors = (id: string, messages: (string | undefined)[]) =>
		[...new Set(messages.filter((key): key is string => !!key))].map(
			(key, index) => ({
				id: index ? `${id}-${index}` : id,
				text: t(key),
			})
		);

	// One line under the list says each distinct problem once; every option points at its own
	const optionMessages = [
		...new Set(
			fields.flatMap((_, index) => errors.options?.[index]?.text?.message ?? [])
		),
	];
	const optionDescription = (index: number) => {
		const message = errors.options?.[index]?.text?.message;
		if (!message) return 'options-hint';
		const at = optionMessages.indexOf(message);
		return at ? `options-error-${at}` : 'options-error';
	};

	const addOption = () => {
		// An empty option comes first: take the user there instead of adding another
		const empty = options.findIndex((option) => !option.text.trim());
		if (empty === -1) append({ text: '' });
		// Say why, or the click looks like nothing when that option already had focus
		else
			setError(
				`options.${empty}.text`,
				{ message: 'pollCreator.errors.optionRequired' },
				{ shouldFocus: true }
			);
	};

	// Reorder only ever swaps the dragged option with a neighbour
	const reorderOptions = (order: string[]) => {
		const at = order.findIndex((id, index) => id !== fields[index].id);
		if (at !== -1) swap(at, at + 1);
	};

	const moveOption = (index: number, to: number, handle: HTMLElement) => {
		if (!fields[to]) return;
		move(index, to);
		const message = t('pollCreator.optionMoved', { position: to + 1, count: fields.length });
		// The same words again aren't read out, so a repeat gets a trailing space
		setMoveMessage((prev) => (prev === message ? `${message}\u00a0` : message));
		// React moves the row's nodes, which drops focus from the handle
		setTimeout(() => handle.focus());
	};

	const moveOptionByKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
		const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
		if (!step) return;
		e.preventDefault();
		moveOption(index, index + step, e.currentTarget);
	};

	// A typed opening time stays in view even after a preset is picked, since presets count from it
	const showTimeFields = endPreset === null || !!startTime;

	return (
		<>
			{/* A sheet hides the page behind it (iOS 26 Safari's bars float over that backdrop), so a press there isn't outside */}
			<Dialog open={open} onOpenChange={handleOpenChange} disablePointerDismissal={sheet}>
				{!isEdit && triggerChildren && (
					<DialogTrigger render={triggerChildren} />
				)}
				<DialogContent
					showCloseButton={false}
					finalFocus={finalFocus}
					initialFocus={() => document.getElementById('title')}
					overlay={sheet ? 'sheet' : 'default'}
					// On phones it fills the screen. While the keyboard is up (DialogContent sets the variables) it runs from the visible
					// top on under the keyboard and Safari's bars, which iOS 26+ draws as glass over the page, and --keyboard-covered is
					// what they cover, the scroller's padding. From sm it stays a centered dialog, as a 90dvh popup can't fit the strip
					// above a landscape or iPad keyboard
					className="flex h-dvh max-h-dvh max-w-none flex-col overflow-hidden rounded-none border-0 bg-background ring-0 max-sm:data-keyboard:top-(--visible-top) max-sm:data-keyboard:h-lvh max-sm:data-keyboard:max-h-none max-sm:data-keyboard:translate-y-0 max-sm:data-keyboard:[--keyboard-covered:calc(100lvh-var(--visible-height))] sm:h-auto sm:max-h-[90dvh] sm:data-keyboard:top-1/2 sm:data-keyboard:max-h-[90dvh] sm:max-w-2xl sm:rounded-[20px] sm:ring-1 max-sm:duration-400 max-sm:data-closed:duration-250 max-sm:ease-drawer max-sm:data-open:fade-in-100 max-sm:data-closed:fade-out-100 max-sm:motion-safe:data-open:zoom-in-100 max-sm:motion-safe:data-closed:zoom-out-100 max-sm:motion-safe:data-open:slide-in-from-bottom max-sm:motion-safe:data-closed:slide-out-to-bottom max-sm:motion-reduce:data-open:fade-in-0 max-sm:motion-reduce:data-closed:fade-out-0"
				>
					<div className="flex flex-none items-start gap-3 p-4 sm:p-5">
						<div className="min-w-0 flex-1 space-y-1">
							<DialogTitle
								ref={titleRef}
								tabIndex={-1}
								className="outline-none"
							>
								{review
									? t('pollCreator.reviewTitle')
									: t(isEdit ? 'pollCreator.editTitle' : 'pollCreator.title')}
							</DialogTitle>
							<DialogDescription className="text-body-4">
								{review
									? t('pollCreator.reviewPreview')
									: t(
											isEdit
												? 'pollCreator.editSubtitle'
												: 'pollCreator.subtitle'
										)}
							</DialogDescription>
							{/* While acting, the poll goes out under the community's name */}
							{acting && !isEdit && (
								<p className="text-caption-1 font-medium text-foreground">
									{t('communities.acting.postingAs', { name: accountName(acting) })}
								</p>
							)}
						</div>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label={t('common.close')}
							className="-mt-2 -mr-2"
							onClick={() => handleOpenChange(false)}
						>
							<X className="size-[18px]" />
						</Button>
					</div>

					<form
						noValidate
						className="flex min-h-0 flex-1 flex-col"
						onKeyDown={(e) => {
							if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
							e.preventDefault();
							e.currentTarget.requestSubmit();
						}}
						onSubmit={(e) => {
							// A preset counts from now, not from when it was picked
							reapplyPreset();
							if (review) {
								// Cmd+Return can land while a publish is still out
								if (isSubmitting) e.preventDefault();
								else publish(e);
							} else {
								goToReview(e);
							}
						}}
					>
						{/* relative: the leaving step is laid over the arriving one while both animate */}
						<div
							ref={scrollRef}
							className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pb-(--keyboard-covered)"
						>
							<AnimatePresence
								initial={false}
								mode="popLayout"
								custom={review ? 1 : -1}
							>
								<m.div
									key={review ? 'review' : 'write'}
									custom={review ? 1 : -1}
									variants={reduceMotion ? STEP_FADE : STEP_VARIANTS}
									initial="enter"
									animate="center"
									exit="exit"
								>
									<StepLayer>
										{review ? (
											<>
												{/* Drawn as the PollCard: no border, the card's semibold title */}
												<div className="space-y-4 rounded-2xl bg-card p-4 forced-colors:border sm:p-5">
													<StatusChip
														status={review.status}
														poll={review}
														time="inline"
													/>
													<div className="space-y-2">
														<p className="text-title-2 font-semibold tracking-title text-balance wrap-anywhere">
															{toSingleLine(title)}
														</p>
														{description?.trim() && (
															<p className="text-body-4 leading-relaxed text-muted-foreground wrap-anywhere whitespace-pre-line">
																{description.trim()}
															</p>
														)}
													</div>
													<ul className="space-y-2">
														{options.map((option, index) => (
															<li
																key={fields[index]?.id ?? index}
																className="flex min-h-12 items-center gap-3 rounded-xl border border-border px-4 py-2.5 text-body-3"
															>
																<BallotMark state="rest" />
																<span className="min-w-0 flex-1 wrap-anywhere">
																	{toSingleLine(option.text)}
																</span>
															</li>
														))}
													</ul>
												</div>
												<TideRules>
													<TideRule icon={Users}>
														{t(`pollCreator.ruleAudience.${audience}`)}
													</TideRule>
													{limitsVoters && (
														<TideRule icon={CircleUser}>
															{t('pollCreator.whoCanVote.rule', {
																conditions: describeEligibility(eligibility, t, currentLanguage) ?? '',
																count: MIN_TURNOUT.toLocaleString(toLocaleTag(currentLanguage)),
															})}
														</TideRule>
													)}
													<TideRule icon={Lock}>
														{t('pollCreator.ruleSealed')}
													</TideRule>
													<TideRule icon={Eye}>
														{joinSentences(
															currentLanguage,
															visibilityText('ruleVisibility', voterVisibility),
															...(level === 'nobody' ? [] : [t('pollCreator.ruleAnonymous')]),
															t('pollCreator.ruleFixed')
														)}
													</TideRule>
													<TideRule icon={User}>
														{t('pollCreator.ruleOneVote')}
													</TideRule>
												</TideRules>
											</>
										) : (
											<>
												<section className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 sm:p-6">
													<div className="space-y-2">
														<div className="space-y-0.5">
															<Label htmlFor="title" className={LABEL}>
																{t('pollCreator.questionLabel')}
															</Label>
															<p className="text-caption-1 text-muted-foreground">
																<FieldMessage
																	hint={t('pollCreator.questionNote')}
																	hintId="title-hint"
																	errors={fieldErrors('title-error', [
																		errors.title?.message,
																	])}
																/>
															</p>
														</div>
														<Textarea
															id="title"
															placeholder={t('pollCreator.questionPlaceholder')}
															className="min-h-20 resize-none text-body-1 leading-snug tracking-title md:text-body-1"
															maxLength={POLL_TITLE_MAX}
															aria-invalid={!!errors.title}
															aria-describedby={
																errors.title ? 'title-error' : 'title-hint'
															}
															enterKeyHint="next"
															{...register('title')}
															// The question is one line: Return moves on to the options
															onKeyDown={(e) => {
																if (!isPlainReturn(e)) return;
																e.preventDefault();
																focusField(e, 'options.0.text');
															}}
														/>
														<p className="text-right text-caption-2 text-muted-foreground tabular-nums">
															{title.length}/{POLL_TITLE_MAX}
														</p>
													</div>

													<AnimatePresence initial={false}>
														{showContext && (
															<Unfold key="context">
																<div className="space-y-2">
																	<Label
																		htmlFor="description"
																		className={LABEL}
																	>
																		{t('pollCreator.descriptionLabel')} (
																		{t('common.optional')})
																	</Label>
																	<Textarea
																		id="description"
																		placeholder={t(
																			'pollCreator.descriptionPlaceholder'
																		)}
																		className="min-h-20 resize-none"
																		maxLength={POLL_DESCRIPTION_MAX}
																		aria-invalid={!!errors.description}
																		aria-describedby={errors.description ? 'description-error' : undefined}
																		{...register('description')}
																	/>
																	{/* A pasted or saved text past the limit says so; the counter shows near it */}
																	{(errors.description ||
																		description.length > POLL_DESCRIPTION_MAX - DESCRIPTION_COUNTER_WITHIN) && (
																		<div className="flex items-start justify-between gap-3 text-caption-2 text-muted-foreground">
																			<FieldMessage
																				errors={fieldErrors('description-error', [errors.description?.message])}
																			/>
																			<span className="shrink-0 tabular-nums">
																				{description.length}/{POLL_DESCRIPTION_MAX}
																			</span>
																		</div>
																	)}
																</div>
															</Unfold>
														)}
													</AnimatePresence>
													{!showContext && (
														<Button
															type="button"
															variant="link"
															size="md"
															// Keeps the 44px target without spacing the section apart
															className="-my-2.5 self-start"
															onClick={() => {
																setShowContext(true);
																// The button goes away: carry focus into the field it opened
																setTimeout(() => setFocus('description'));
															}}
														>
															{t('pollCreator.addContext')}
														</Button>
													)}

													{/* min-w-0: a fieldset is min-content wide by default, which a long option would widen past the sheet */}
													<fieldset className="min-w-0">
														<legend className={LABEL}>
															{t('pollCreator.pollOptionsLabel')}
														</legend>
														<p className="mt-0.5 text-caption-1 text-muted-foreground">
															<FieldMessage
																hint={t('pollCreator.optionsHint')}
																hintId="options-hint"
																errors={fieldErrors(
																	'options-error',
																	optionMessages
																)}
															/>
														</p>
														<p id={moveHintId} hidden>
															{t('pollCreator.moveOptionHint')}
														</p>
														<p role="status" className="sr-only">
															{moveMessage}
														</p>
														<Reorder.Group
															as="div"
															axis="y"
															values={fields.map((field) => field.id)}
															onReorder={reorderOptions}
															className="mt-3"
														>
															<AnimatePresence initial={false}>
																{fields.map((field, index) => (
																	<OptionItem
																		key={field.id}
																		value={field.id}
																		onDragStart={() => {
																			dragged.current = true;
																		}}
																	>
																		{(startDrag) => (
																			<Unfold>
																				{/* The gap is padding inside the fold, so it opens and closes with the row */}
																				<div className="pb-2">
																					<div className="relative">
																						<Button
																							type="button"
																							variant="ghost"
																							size="icon"
																							aria-label={`${t('pollCreator.moveOption')} ${index + 1}`}
																							aria-describedby={moveHintId}
																							aria-haspopup="menu"
																							aria-expanded={moveMenu?.open && moveMenu.index === index}
																							onPointerDown={(e) => {
																								// Keeps an option's keyboard up on a phone, so the sheet doesn't shift under the drag
																								e.preventDefault();
																								dragged.current = false;
																								startDrag(e);
																							}}
																							onClick={(e) => {
																								// A click from the keyboard (detail 0) never ends a drag
																								if (e.detail === 0 || !dragged.current)
																									setMoveMenu({ open: true, index, anchor: e.currentTarget });
																							}}
																							onKeyDown={(e) => moveOptionByKey(e, index)}
																							// The browser must not scroll or select while the handle drags
																							className="absolute top-0.5 left-0.5 cursor-grab touch-none text-muted-foreground select-none hover:bg-transparent hover:text-foreground active:cursor-grabbing"
																						>
																							<GripVertical className="size-4" />
																						</Button>
																						<Textarea
																							aria-label={`${t('pollCreator.optionsPlaceholder')} ${index + 1}`}
																							placeholder={t(
																								'pollCreator.optionsPlaceholder'
																							)}
																							maxLength={POLL_OPTION_MAX}
																							enterKeyHint="next"
																							aria-invalid={
																								!!errors.options?.[index]?.text
																							}
																							aria-describedby={optionDescription(
																								index
																							)}
																							{...register(`options.${index}.text`, {
																								// Before review nothing re-validates as you type, so clear Add option's error here
																								onChange: () => {
																									if (!isSubmitted)
																										clearErrors(`options.${index}.text`);
																								},
																							})}
																							// One line like an input, growing so a long option can be read back in full. Every row
																							// leaves room for the remove button, so adding a third option moves nothing
																							rows={1}
																							className="min-h-12 resize-none py-[11px] pr-12 pl-11"
																							onKeyDown={(e) => {
																								// Cmd/Ctrl+Return submits the form; Return that commits IME text (Zhuyin etc.) isn't one
																								if (!isPlainReturn(e)) return;
																								// Return moves to the next option, or adds one, instead of submitting
																								e.preventDefault();
																								if (index < fields.length - 1)
																									focusField(
																										e,
																										`options.${index + 1}.text`
																									);
																								// Like Add option: an empty option gets the focus and says why
																								else if (fields.length < POLL_OPTIONS_LIMIT)
																									addOption();
																							}}
																						/>
																						{fields.length > POLL_OPTIONS_MIN && (
																							<Button
																								type="button"
																								variant="ghost"
																								size="icon"
																								aria-label={`${t('pollCreator.removeOption')} ${index + 1}`}
																								onClick={() => {
																									remove(index);
																									// The button leaves with its row: keep focus in the list
																									setTimeout(() =>
																										setFocus(
																											`options.${Math.max(index - 1, 0)}.text`
																										)
																									);
																								}}
																								className="absolute top-0.5 right-0.5 text-muted-foreground duration-150 ease-out-strong animate-in fade-in motion-safe:zoom-in-95 hover:bg-transparent hover:text-destructive"
																							>
																								<X className="size-4" />
																							</Button>
																						)}
																					</div>
																					{(options?.[index]?.text.length ?? 0) > POLL_OPTION_MAX - OPTION_COUNTER_WITHIN && (
																						<p className="mt-1 text-right text-caption-2 text-muted-foreground tabular-nums">
																							{options[index].text.length}/{POLL_OPTION_MAX}
																						</p>
																					)}
																				</div>
																			</Unfold>
																		)}
																	</OptionItem>
																))}
															</AnimatePresence>
														</Reorder.Group>
														<Menu.Root
															open={!!moveMenu?.open}
															onOpenChange={(open) => setMoveMenu((menu) => menu && { ...menu, open })}
														>
															<Menu.Portal>
																<Menu.Positioner
																	anchor={moveMenu?.anchor}
																	side="bottom"
																	align="start"
																	sideOffset={4}
																	className="z-50"
																>
																	<Menu.Popup
																		className={menuPopupClassName}
																		finalFocus={() => moveMenu?.anchor ?? true}
																	>
																		{([-1, 1] as const).map((step) => (
																			<Menu.Item
																				key={step}
																				disabled={!moveMenu || !fields[moveMenu.index + step]}
																				onClick={() =>
																					moveMenu &&
																					moveOption(moveMenu.index, moveMenu.index + step, moveMenu.anchor)
																				}
																				className={cn(menuItemClassName, 'data-disabled:cursor-default data-disabled:opacity-50')}
																			>
																				{t(step < 0 ? 'pollCreator.moveUp' : 'pollCreator.moveDown')}
																			</Menu.Item>
																		))}
																	</Menu.Popup>
																</Menu.Positioner>
															</Menu.Portal>
														</Menu.Root>
														{fields.length < POLL_OPTIONS_LIMIT && (
															<Button
																type="button"
																variant="outline"
																onClick={addOption}
																className="mt-2"
															>
																<Plus />
																{t('pollCreator.addOptionLabel')}
															</Button>
														)}
													</fieldset>
												</section>

												<section
													aria-labelledby="poll-settings-title"
													className="space-y-6 rounded-2xl border border-border bg-card p-5 sm:p-6"
												>
													<h3 id="poll-settings-title" className="text-title-4">
														{t('pollCreator.settingsTitle')}
													</h3>

													<fieldset>
														<legend className={LABEL}>
															{t('pollCreator.endsLabel')}
														</legend>
														<div className="mt-3 flex flex-wrap gap-2">
															{END_PRESETS.map(({ key, label, ms }) => (
																<Button
																	key={key}
																	type="button"
																	size="sm"
																	variant={
																		endPreset === key ? 'default' : 'outline'
																	}
																	aria-pressed={endPreset === key}
																	className="rounded-full"
																	onClick={() => applyPreset(key, ms)}
																>
																	{t(label)}
																</Button>
															))}
															<Button
																type="button"
																size="sm"
																variant={
																	endPreset === null ? 'default' : 'outline'
																}
																aria-pressed={endPreset === null}
																className="rounded-full"
																onClick={() => setEndPreset(null)}
															>
																{t('pollCreator.presetCustom')}
															</Button>
														</div>
														<AnimatePresence initial={false}>
															{showTimeFields && (
																<Unfold key="times">
																	<div className="grid gap-4 pt-4 sm:grid-cols-2">
																		<div className="space-y-2">
																			<Label htmlFor="startTime">
																				{t('pollCreator.opensLabel')}
																			</Label>
																			<Input
																				id="startTime"
																				type="datetime-local"
																				aria-describedby="startTime-hint"
																				{...register('startTime', {
																					onChange: reapplyPreset,
																				})}
																			/>
																			<p
																				id="startTime-hint"
																				className="text-caption-2 text-muted-foreground"
																			>
																				{t('pollCreator.opensHint')}
																			</p>
																		</div>
																		<div className="space-y-2">
																			<Label htmlFor="endTime">
																				{t('pollCreator.endsAtLabel')}
																			</Label>
																			<Input
																				id="endTime"
																				type="datetime-local"
																				aria-invalid={!!errors.endTime}
																				aria-describedby={
																					errors.endTime
																						? 'endTime-error'
																						: undefined
																				}
																				{...register('endTime', {
																					onChange: () => setEndPreset(null),
																				})}
																			/>
																			<p className="text-caption-2">
																				<FieldMessage
																					errors={fieldErrors('endTime-error', [
																						errors.endTime?.message,
																					])}
																				/>
																			</p>
																		</div>
																	</div>
																</Unfold>
															)}
														</AnimatePresence>
													</fieldset>

													<Controller
														control={control}
														name="audience"
														render={({ field }) => (
															<PillGroup
																legend={t('pollCreator.audienceLabel')}
																note={t('pollCreator.audienceNote')}
																// "Anyone can vote" stops being true once conditions are set
																hint={
																	<Reserved
																		shown={t(`pollCreator.${limitsVoters ? 'audienceHintLimited' : 'audienceHint'}.${field.value}`)}
																		// Invite-only can't have conditions, so its hint never switches
																		other={field.value === 'invite-only' ? undefined : t(`pollCreator.${limitsVoters ? 'audienceHint' : 'audienceHintLimited'}.${field.value}`)}
																	/>
																}
																value={field.value}
																onChange={(value) => changeAudience(value, field.onChange)}
																options={AudienceSchema.options.map(
																	(value) => ({
																		value,
																		label: t(
																			`pollCreator.audienceOption.${value}`
																		),
																	})
																)}
															/>
														)}
													/>

													{isInviteOnly && (
														<div className="space-y-2">
															<Label htmlFor="invitees">
																{t('pollCreator.inviteesLabel')}
															</Label>
															<Controller
																control={control}
																name="invitees"
																render={({ field }) =>
																	field.value ? (
																		<InviteePicker
																			id="invitees"
																			withGroups
																			value={field.value}
																			onChange={field.onChange}
																			invalid={!!errors.invitees}
																			describedBy={
																				errors.invitees
																					? 'invitees-error'
																					: 'invitees-hint'
																			}
																		/>
																	) : (
																		<p className="text-caption-2 text-muted-foreground">
																			{t('pollCreator.inviteesManaged')}
																		</p>
																	)
																}
															/>
															<p className="text-caption-2 text-muted-foreground">
																<FieldMessage
																	hint={t('pollCreator.inviteesHint')}
																	hintId="invitees-hint"
																	errors={fieldErrors('invitees-error', [
																		errors.invitees?.message,
																	])}
																/>
															</p>
														</div>
													)}

													<Controller
														control={control}
														name="eligibility"
														render={({ field }) =>
															isInviteOnly ? (
																<div>
																	<p className={LABEL}>{t('pollCreator.whoCanVote.label')}</p>
																	<p className="mt-0.5 text-caption-1 text-muted-foreground">
																		{t(conditionsCleared ? 'pollCreator.whoCanVote.cleared' : 'pollCreator.whoCanVote.inviteOnly')}
																	</p>
																</div>
															) : (
																// Takes the focus when a pick is missing, so the error under it is in view
																<div ref={field.ref} tabIndex={-1} className="outline-none">
																	<PillGroup
																		legend={t('pollCreator.whoCanVote.label')}
																		hint={t(field.value ? 'pollCreator.whoCanVote.hintSome' : 'pollCreator.whoCanVote.hintEveryone')}
																		value={field.value ? 'some' : 'everyone'}
																		onChange={(value) =>
																			setEligibility(value === 'some' ? (field.value ?? { genders: [], ageBands: [] }) : null)
																		}
																		options={(['everyone', 'some'] as const).map((value) => ({
																			value,
																			label: t(`pollCreator.whoCanVote.${value}`),
																		}))}
																	/>
																	<AnimatePresence initial={false}>
																		{field.value && (
																			<Unfold key="conditions">
																				<div className="space-y-5 pt-5">
																					<PillGroup
																						legend={t('pollCreator.whoCanVote.genderLabel')}
																						value={field.value.genders}
																						onChange={(value) => toggleCondition('genders', value)}
																						options={ELIGIBILITY_GENDERS.map((value) => ({
																							value,
																							label: t(`eligibility.gender.${value}`),
																						}))}
																					/>
																					<PillGroup
																						legend={t('pollCreator.whoCanVote.ageLabel')}
																						value={field.value.ageBands}
																						onChange={(value) => toggleCondition('ageBands', value)}
																						options={AGE_BANDS.map((value) => ({
																							value,
																							label: t(`eligibility.age.${value}`),
																						}))}
																					/>
																				</div>
																				{/* Kept mounted (and empty, it takes no room) so a screen reader hears the error when it appears */}
																				<p className="text-caption-2 has-[[aria-live]:not(:empty)]:pt-2">
																					<FieldMessage
																						className="min-h-0"
																						errors={fieldErrors('eligibility-error', [errors.eligibility?.message])}
																					/>
																				</p>
																			</Unfold>
																		)}
																	</AnimatePresence>
																</div>
															)
														}
													/>

													<Controller
														control={control}
														name="voterVisibility"
														// Locked rather than swapped for a note, so picking conditions doesn't change its height
														render={({ field }) => (
															<PillGroup
																legend={t('pollCreator.visibilityLabel')}
																note={t('pollCreator.visibilityNote')}
																hint={
																	<Reserved
																		shown={limitsVoters ? t('pollCreator.whoCanVote.visibilityLocked') : visibilityText('visibility', field.value, 'Hint')}
																		other={limitsVoters ? visibilityText('visibility', field.value, 'Hint') : t('pollCreator.whoCanVote.visibilityLocked')}
																	/>
																}
																value={voterVisibility}
																onChange={field.onChange}
																disabled={limitsVoters}
																options={VISIBILITY_ORDER.map((value) => ({
																	value,
																	label: visibilityText('visibility', value),
																}))}
															/>
														)}
													/>
												</section>
											</>
										)}
									</StepLayer>
								</m.div>
							</AnimatePresence>
						</div>

						{/* On a phone the keyboard leaves little room: give it all to the field being typed in until it closes.
						    Hidden, it also leaves the scroller ending at the popup's bottom, which --keyboard-covered assumes */}
						<div className="flex-none border-t p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] max-sm:in-data-keyboard:hidden sm:p-5">
							{/* Rendered empty first, so a failed publish is announced every time, the same error included */}
							<p
								role="alert"
								className="text-caption-1 text-destructive not-empty:mb-3"
							>
								{review && errors.root?.message}
							</p>
							<div className="flex flex-wrap justify-end gap-2 sm:ml-auto sm:w-fit">
								{!review && !isEdit && (
									<Button
										type="button"
										variant="outline"
										className="flex-1 sm:flex-none"
										onClick={handleSaveDraft}
									>
										{t('pollCreator.saveDraftLabel')}
									</Button>
								)}
								{review && (
									<Button
										type="button"
										variant="outline"
										className="flex-1 sm:flex-none"
										onClick={backToWriting}
									>
										{t('common.edit')}
									</Button>
								)}
								{review ? (
									<Button
										type="submit"
										className="flex-1 sm:flex-none"
										loading={isSubmitting}
									>
										{t(
											isEdit ? 'pollCreator.saveChanges' : 'pollCreator.publish'
										)}
									</Button>
								) : (
									<Button type="submit" className="flex-1 sm:flex-none">
										{t('pollCreator.review')}
									</Button>
								)}
							</div>
						</div>
					</form>
				</DialogContent>
			</Dialog>

			<AlertDialog
				open={showSaveDraftAlert}
				onOpenChange={setShowSaveDraftAlert}
			>
				{isEdit ? (
					<AlertDialogContent>
						<AlertDialogHeader>
							<AlertDialogTitle>
								{t('pollCreator.discardEditTitle')}
							</AlertDialogTitle>
							<AlertDialogDescription>
								{t('pollCreator.discardEditBody')}
							</AlertDialogDescription>
						</AlertDialogHeader>
						<AlertDialogFooter>
							<AlertDialogCancel>
								{t('pollCreator.keepEditing')}
							</AlertDialogCancel>
							<AlertDialogAction onClick={handleDiscard}>
								{t('pollCreator.discardEdit')}
							</AlertDialogAction>
						</AlertDialogFooter>
					</AlertDialogContent>
				) : (
					<AlertDialogContent>
						<AlertDialogHeader>
							<AlertDialogTitle>
								{t('pollCreator.keepDraftTitle')}
							</AlertDialogTitle>
							<AlertDialogDescription>
								{t('pollCreator.keepDraftBody')}
							</AlertDialogDescription>
						</AlertDialogHeader>
						{/* Phones have no Esc, so the way back to the form is a button */}
						<AlertDialogFooter>
							<AlertDialogCancel variant="ghost">
								{t('pollCreator.keepEditing')}
							</AlertDialogCancel>
							<AlertDialogAction variant="outline" onClick={handleDiscard}>
								{t('pollCreator.discardEdit')}
							</AlertDialogAction>
							<AlertDialogAction onClick={handleSaveDraft}>
								{t('pollCreator.keepDraft')}
							</AlertDialogAction>
						</AlertDialogFooter>
					</AlertDialogContent>
				)}
			</AlertDialog>
		</>
	);
}
