import { z } from 'zod';

export const POLL_TITLE_MAX = 200;
export const POLL_DESCRIPTION_MAX = 1000;
export const POLL_OPTION_MAX = 200;
export const POLL_OPTIONS_MIN = 2;
export const POLL_OPTIONS_LIMIT = 10;

const DateTime = z.string().datetime({ offset: true });

/**
 * `author` is the commenter's username. A deleted Comment that still has
 * Replies stays as a placeholder: `deleted`, with no author, avatar or text.
 * Replies (`parentId` set) always hang off a top-level Comment.
 */
export const CommentSchema = z.object({
	id: z.string(),
	voteId: z.string().optional(),
	userId: z.string().nullish(),
	author: z.string().nullable(),
	authorAvatarUrl: z.string().nullish(),
	text: z.string().nullable(),
	createdAt: DateTime,
	updatedAt: DateTime.nullish(),
	likeCount: z.number().int().optional(),
	edited: z.boolean().optional(),
	likedByCurrentUser: z.boolean().optional(),
	parentId: z.string().nullish(),
	replyCount: z.number().int().optional(),
	deleted: z.boolean().optional(),
	/** The users the server resolved as @mentions, in order of first appearance; absent on older Comments. */
	mentions: z.array(z.object({ userId: z.string(), username: z.string() })).optional(),
});

/**
 * A top-level Comment as the Poll's Comment list sends it: its first Replies (up to 2, oldest
 * first) and the cursor that continues the Replies after them (null when none remain).
 */
export const ThreadCommentSchema = CommentSchema.extend({
	replies: z.array(CommentSchema).optional(),
	repliesNextCursor: z.string().nullish(),
});

/** Counts are withheld (null) until a Poll has Ended; read as undefined. */
export const PollOptionSchema = z.object({
	id: z.string(),
	text: z.string(),
	description: z.string().nullish(),
	displayOrder: z.number().int().optional(),
	createdAt: DateTime.optional(),
	votes: z
		.number()
		.int()
		.nullish()
		.transform((votes) => votes ?? undefined),
});

export const TagDtoSchema = z.object({
	id: z.string(),
	name: z.string(),
	slug: z.string(),
	description: z.string().nullish(),
	displayOrder: z.number().int().optional(),
	usageCount: z.number().int().optional(),
});

/** Who can see what each person chose, once the Poll has Ended. */
export const VoterVisibilitySchema = z.enum(['nobody', 'owner', 'signed-in']);
export const DEFAULT_VOTER_VISIBILITY: VoterVisibility = 'owner';

/** The API spells the levels in upper case; the UI keeps its own keys. */
const API_VOTER_VISIBILITY = {
	nobody: 'NOBODY',
	owner: 'OWNER',
	'signed-in': 'SIGNED_IN',
} as const satisfies Record<VoterVisibility, string>;

export function toApiVoterVisibility(level: VoterVisibility) {
	return API_VOTER_VISIBILITY[level];
}

const FROM_API_VOTER_VISIBILITY = {
	NOBODY: 'nobody',
	OWNER: 'owner',
	SIGNED_IN: 'signed-in',
} as const satisfies Record<string, VoterVisibility>;

const ApiVoterVisibilitySchema = z
	.enum(['NOBODY', 'OWNER', 'SIGNED_IN'])
	.transform((level) => FROM_API_VOTER_VISIBILITY[level]);

/**
 * Who can reach the Poll: anyone (listed in Feed, Explore and Search), only
 * people with its link, or only the owner and its Invitees. Fixed once Open.
 */
export const AudienceSchema = z.enum(['public', 'unlisted', 'invite-only']);
export const DEFAULT_AUDIENCE: Audience = 'public';

const API_AUDIENCE = {
	public: 'PUBLIC',
	unlisted: 'UNLISTED',
	'invite-only': 'INVITE_ONLY',
} as const satisfies Record<Audience, string>;

export function toApiAudience(audience: Audience) {
	return API_AUDIENCE[audience];
}

const FROM_API_AUDIENCE = {
	PUBLIC: 'public',
	UNLISTED: 'unlisted',
	INVITE_ONLY: 'invite-only',
} as const satisfies Record<string, Audience>;

const ApiAudienceSchema = z
	.enum(['PUBLIC', 'UNLISTED', 'INVITE_ONLY'])
	.transform((audience) => FROM_API_AUDIENCE[audience]);

/** Gender values a voting condition can ask for; `UNDISCLOSED` is a profile answer, never a condition. */
export const ELIGIBILITY_GENDERS = ['MALE', 'FEMALE', 'OTHER'] as const;
/** The Pro report's age bands; age is taken on the day the Poll opens (Asia/Taipei). No under-18 band. */
export const AGE_BANDS = ['18-29', '30-39', '40-49', '50-59', '60+'] as const;

/**
 * Who may cast a Ballot, read from each voter's self-declared profile: AND across kinds, OR within one.
 * A kind not asked is absent. A Poll without conditions has null instead.
 */
export const EligibilitySchema = z.object({
	genders: z.array(z.enum(ELIGIBILITY_GENDERS)).min(1).optional(),
	ageBands: z.array(z.enum(AGE_BANDS)).min(1).optional(),
});

/** Whether the viewer may cast a first Ballot; null signed out, without conditions or while acting. */
export const ViewerEligibilitySchema = z.enum(['ELIGIBLE', 'PROFILE_INCOMPLETE', 'NOT_ELIGIBLE']);
/** What a `PROFILE_INCOMPLETE` viewer can fix. */
/** Why a `NOT_ELIGIBLE` viewer can't vote; the first that fails, in this order. */
export const EligibilityReasonSchema = z.enum(['GENDER_UNDISCLOSED', 'GENDER', 'AGE']);
export const EligibilityGapSchema = z.enum(['CONSENT', 'GENDER', 'BIRTHDAY']);

/**
 * An Invitee of an Invite-only Poll, as its owner sees it: a user added by ID
 * (`userId`, `username`), or an email address (`email`; never says whether it
 * belongs to an account). One who holds a Ballot can't be removed.
 */
export const InviteeSchema = z.object({
	userId: z.string().nullable(),
	username: z.string().nullable(),
	/** Names as the person's visibility settings allow; null when hidden or never set. */
	displayName: z.string().nullish(),
	firstName: z.string().nullish(),
	lastName: z.string().nullish(),
	avatarUrl: z.string().nullish(),
	email: z.string().nullable(),
	hasBallot: z.boolean(),
	invitedAt: DateTime,
});

/** One Participant's Ballot, from GET /votes/{id}/voters (Ended Polls only). */
export const VoterSchema = z.object({
	userId: z.string(),
	username: z.string(),
	/** Names as the person's visibility settings allow; null when hidden or never set. */
	displayName: z.string().nullish(),
	firstName: z.string().nullish(),
	lastName: z.string().nullish(),
	avatarUrl: z.string().nullish(),
	/** Null for every Participant while the Poll holds an Anonymous Ballot other than the caller's. */
	optionId: z.string().nullable(),
	votedAt: DateTime,
});

export const PollResultOptionSchema = z.object({
	id: z.string(),
	text: z.string(),
	voteCount: z.number().int(),
	/** Support: share of Participants, 0–100, not rounded. */
	percentage: z.number().optional(),
});

/** GET /votes/{id}/results — only available once the Poll has Ended. */
export const PollResultsSchema = z.object({
	id: z.string(),
	totalVotes: z.number().int().optional(),
	totalParticipants: z.number().int().optional(),
	options: z.array(PollResultOptionSchema),
});

export const UserVoteStatusSchema = z.object({
	hasVoted: z.boolean(),
	selectedOptions: z.array(z.string()).optional(),
});

/** The API's `VoteResponse`. Option counts are null (Sealed) until the Poll Ends. */
export const PollSchema = z.object({
	id: z.string(),
	title: z.string(),
	description: z.string().nullish(),
	active: z.boolean(),
	votingActive: z.boolean(),
	/** @deprecated Replaced by `voterVisibility`. */
	anonymous: z.boolean().optional(),
	voterVisibility: ApiVoterVisibilitySchema.optional(),
	creatorId: z.string(),
	creatorUsername: z.string(),
	creatorAvatarUrl: z.string().nullish(),
	/** Names as the owner's visibility settings allow; null when hidden or never set. */
	creatorDisplayName: z.string().nullish(),
	/** Whether the owner is a community account. */
	creatorCommunity: z.boolean().optional(),
	createdAt: DateTime,
	updatedAt: DateTime.nullish(),
	startTime: DateTime,
	endTime: DateTime.nullable(),
	/** The end time the owner set; `endTime` earlier than this means the Poll ended early. */
	deadline: DateTime.optional(),
	audience: ApiAudienceSchema.optional(),
	/** Invite-only Polls only; null for other Audiences. */
	inviteeCount: z.number().int().nullish(),
	/** Owner only: whether the Poll can still be Deleted. Null for everyone else. */
	deletable: z.boolean().nullish(),
	/**
	 * Turnout. Null (read as undefined) on a Poll with conditions below MIN_TURNOUT Ballots, for everyone,
	 * the owner included; such a Poll that Ends below it never shows a result.
	 */
	totalVotes: z.number().int().nullish().transform((count) => count ?? undefined),
	participantCount: z.number().int().nullish().transform((count) => count ?? undefined),
	commentCount: z.number().int().optional(),
	/** Distinct signed-in users who shared the Poll; 0 when none. */
	shareCount: z.number().int().optional(),
	myOptionId: z.string().nullable().optional(),
	/** Whether the viewer's Ballot is left out of the voter list; null without a Ballot. */
	myBallotAnonymous: z.boolean().nullish(),
	/**
	 * Only set on My Polls: an unread Invitation (`status=open`) or an unread
	 * Ended Notification (`status=ended`).
	 */
	unread: z.boolean().nullish(),
	/** Users who liked the Poll; present while results are Sealed too. */
	likeCount: z.number().int().optional(),
	/** Whether the viewer liked the Poll; false when signed out. */
	likedByMe: z.boolean().optional(),
	/** Pro polls: casting needs a verified phone number and nobody is named. */
	pro: z.boolean().optional(),
	/** Results stay Sealed after the Poll Ended until this time; null when they open at `endTime`. */
	revealAt: DateTime.nullish(),
	/** Whether the signed-in viewer bookmarked the Poll; null when signed out. */
	bookmarked: z.boolean().nullish(),
	eligibility: EligibilitySchema.nullish(),
	myEligibility: ViewerEligibilitySchema.nullish(),
	myEligibilityMissing: z.array(EligibilityGapSchema).nullish(),
	myEligibilityReason: EligibilityReasonSchema.nullish(),
	/** The Turnout a Poll with conditions needs before it shows one (`eligibility_min_turnout`); null without conditions. */
	minTurnout: z.number().int().nullish().transform((count) => count ?? undefined),
	options: z.array(PollOptionSchema),
	tags: z.array(TagDtoSchema).nullish(),
});

export const CreateCommentRequestSchema = z.object({
	text: z.string().min(1).max(2000),
});

export const COMMENT_REPORT_REASONS = ['SPAM', 'HARASSMENT', 'HATE', 'MISINFORMATION', 'OTHER'] as const;
export const COMMENT_REPORT_NOTE_MAX = 500;

/** Why someone reports another person's Comment, with an optional note for the moderators. */
export const ReportCommentRequestSchema = z.object({
	reason: z.enum(COMMENT_REPORT_REASONS),
	note: z.string().max(COMMENT_REPORT_NOTE_MAX).optional(),
});

/** Who to invite to an Invite-only Poll; Groups are copied in as their current members. */
export interface InviteesInput {
	userIds: string[];
	emails: string[];
	inviteListIds: string[];
}

/** What the creator hands to the service. Times are full ISO strings with an offset. */
export interface PollInput {
	title: string;
	description?: string;
	options: { text: string }[];
	startTime: string;
	endTime: string;
	voterVisibility: VoterVisibility;
	/** Omitted: Public on create, unchanged on edit. */
	audience?: Audience;
	/**
	 * Invite-only only. On edit the user and email lists replace the current
	 * Invitees, so pass every Invitee to keep.
	 */
	invitees?: InviteesInput;
	/** On edit the list replaces the Poll's tags, so pass the ones to keep. Omitted: none on create. */
	tagIds?: string[];
	/** Null or omitted: anyone may vote (on edit, the conditions are cleared). */
	eligibility?: Eligibility | null;
}

export type Comment = z.infer<typeof CommentSchema>;
export type ThreadComment = z.infer<typeof ThreadCommentSchema>;
export type TagDto = z.infer<typeof TagDtoSchema>;
export type VoterVisibility = z.infer<typeof VoterVisibilitySchema>;
export type Audience = z.infer<typeof AudienceSchema>;
export type Invitee = z.infer<typeof InviteeSchema>;
export type Eligibility = z.infer<typeof EligibilitySchema>;
export type ViewerEligibility = z.infer<typeof ViewerEligibilitySchema>;
export type EligibilityGap = z.infer<typeof EligibilityGapSchema>;
export type Voter = z.infer<typeof VoterSchema>;
export type PollResults = z.infer<typeof PollResultsSchema>;
export type Poll = z.infer<typeof PollSchema>;
export type ReportCommentRequest = z.infer<typeof ReportCommentRequestSchema>;
/** A Poll report has the same shape as a Comment report. */
export type ReportPollRequest = ReportCommentRequest;
