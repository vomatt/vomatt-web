import { z } from 'zod';

import { hasConditions } from '../../eligibility';
import {
	EMPTY_INVITEES,
	type InviteeSelection,
	isSelectionEmpty,
	selectionToInput,
} from '../../invitees';
import {
	AGE_BANDS,
	AudienceSchema,
	DEFAULT_AUDIENCE,
	DEFAULT_VOTER_VISIBILITY,
	type Eligibility,
	ELIGIBILITY_GENDERS,
	type Poll,
	POLL_DESCRIPTION_MAX,
	POLL_OPTION_MAX,
	POLL_OPTIONS_LIMIT,
	POLL_OPTIONS_MIN,
	POLL_TITLE_MAX,
	type PollInput,
	VoterVisibilitySchema,
} from '../../schema';

const InviteeSelectionSchema = z.object({
	users: z.array(z.object({ id: z.string(), username: z.string(), avatarUrl: z.string().nullish() })),
	emails: z.array(z.string()),
	groups: z.array(z.object({ id: z.string(), name: z.string(), memberCount: z.number() })),
}) satisfies z.ZodType<InviteeSelection>;

/** Error messages are translation keys. Times are `datetime-local` values. */
export const pollFormSchema = z
	.object({
		title: z
			.string()
			.trim()
			.min(1, 'pollCreator.errors.titleRequired')
			.max(POLL_TITLE_MAX, 'pollCreator.errors.titleTooLong'),
		description: z.string().max(POLL_DESCRIPTION_MAX, 'pollCreator.errors.descriptionTooLong'),
		options: z
			.array(
				z.object({
					text: z
						.string()
						.trim()
						.min(1, 'pollCreator.errors.optionRequired')
						.max(POLL_OPTION_MAX),
				})
			)
			.min(POLL_OPTIONS_MIN)
			.max(POLL_OPTIONS_LIMIT),
		startTime: z.string(),
		endTime: z.string().min(1, 'pollCreator.errors.endRequired'),
		voterVisibility: VoterVisibilitySchema,
		audience: AudienceSchema,
		/**
		 * Who to invite, for an Invite-only Poll. Null when editing a Poll that
		 * is already Invite-only: its Invitees are managed on the Poll, and
		 * sending a list here would replace them.
		 */
		invitees: InviteeSelectionSchema.nullable(),
		/** Null is "Everyone". An object is "Some people", empty until a gender or age group is picked. */
		eligibility: z
			.object({
				genders: z.array(z.enum(ELIGIBILITY_GENDERS)),
				ageBands: z.array(z.enum(AGE_BANDS)),
			})
			.nullable(),
	})
	.superRefine((values, ctx) => {
		if (values.audience === 'invite-only' && values.invitees && isSelectionEmpty(values.invitees)) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ['invitees'],
				message: 'pollCreator.errors.inviteesRequired',
			});
		}
		// An Invite-only Poll drops its conditions on send, so there is nothing to check
		if (values.eligibility && values.audience !== 'invite-only') {
			const { genders, ageBands } = values.eligibility;
			if (!genders.length && !ageBands.length) {
				ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['eligibility'], message: 'pollCreator.errors.conditionsRequired' });
			} else if (genders.length === ELIGIBILITY_GENDERS.length) {
				// All three would only make members disclose; the API refuses it
				ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['eligibility'], message: 'pollCreator.errors.allGenders' });
			}
		}
		// Two options with the same text split one opinion into two counts
		const seen = new Set<string>();
		values.options.forEach(({ text }, index) => {
			// Compared as saved: a pasted line break is a space
			const key = toSingleLine(text).toLocaleLowerCase();
			if (!key) return;
			if (seen.has(key)) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					path: ['options', index, 'text'],
					message: 'pollCreator.errors.optionDuplicate',
				});
			}
			seen.add(key);
		});
		const start = values.startTime ? Date.parse(values.startTime) : Date.now();
		if (Date.parse(values.endTime) <= start) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ['endTime'],
				message: 'pollCreator.errors.endBeforeStart',
			});
		}
	});

export type PollFormValues = z.input<typeof pollFormSchema>;

/** A Date as a `datetime-local` value in the browser's time zone. */
export function toDateTimeInput(date: Date) {
	const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
	return local.toISOString().slice(0, 16);
}

export function emptyPollForm(): PollFormValues {
	return {
		title: '',
		description: '',
		options: [{ text: '' }, { text: '' }],
		startTime: '',
		endTime: toDateTimeInput(new Date(Date.now() + 3 * 24 * 3600_000)),
		voterVisibility: DEFAULT_VOTER_VISIBILITY,
		audience: DEFAULT_AUDIENCE,
		invitees: EMPTY_INVITEES,
		eligibility: null,
	};
}

export function pollToForm(poll: Poll): PollFormValues {
	return {
		title: poll.title,
		description: poll.description ?? '',
		options: poll.options.map(({ text }) => ({ text })),
		startTime: toDateTimeInput(new Date(poll.startTime)),
		endTime: poll.endTime ? toDateTimeInput(new Date(poll.endTime)) : '',
		voterVisibility: poll.voterVisibility ?? (poll.anonymous ? 'nobody' : 'owner'),
		audience: poll.audience ?? DEFAULT_AUDIENCE,
		invitees: poll.audience === 'invite-only' ? null : EMPTY_INVITEES,
		eligibility: hasConditions(poll.eligibility)
			? { genders: poll.eligibility.genders ?? [], ageBands: poll.eligibility.ageBands ?? [] }
			: null,
	};
}

/** The question or an option as one line: pasted line breaks become spaces. */
export function toSingleLine(text: string) {
	return text.replace(/\s*\n\s*/g, ' ').trim();
}

/**
 * `duration` is the chosen end preset: the end is that long after the start, which is now when
 * the poll opens on publish. The end field holds when the preset was picked, to the minute.
 * `datetime-local` values carry no offset, so they become full ISO strings.
 */
export function formToInput(values: PollFormValues, duration?: number): PollInput {
	const description = values.description.trim();
	const eligibility = values.audience === 'invite-only' ? null : toEligibility(values.eligibility);
	const start = values.startTime ? new Date(values.startTime) : new Date();
	return {
		title: toSingleLine(values.title),
		description: description || undefined,
		options: values.options.map(({ text }) => ({ text: toSingleLine(text) })),
		startTime: start.toISOString(),
		endTime: (duration
			? new Date(start.getTime() + duration)
			: new Date(values.endTime)
		).toISOString(),
		// The API stores Nobody for a Poll with conditions, and refuses any other level
		voterVisibility: eligibility ? 'nobody' : values.voterVisibility,
		audience: values.audience,
		eligibility,
		invitees:
			values.audience === 'invite-only' && values.invitees
				? selectionToInput(values.invitees)
				: undefined,
	};
}

/** The form's conditions as the API takes them: a kind with nothing picked is left out. Null for none. */
function toEligibility(conditions: PollFormValues['eligibility']): Eligibility | null {
	const eligibility: Eligibility = {
		...(conditions?.genders.length && { genders: conditions.genders }),
		...(conditions?.ageBands.length && { ageBands: conditions.ageBands }),
	};
	return hasConditions(eligibility) ? eligibility : null;
}
