import { isPollEnded, isSealed } from '@/features/polls/errors';
import {
	addInvitees,
	bookmarkPoll,
	castBallot,
	closePoll,
	createPoll,
	deleteComment,
	deletePoll,
	followTag,
	getAllMyPolls,
	getBookmarkedPolls,
	getClosingSoonFeed,
	getComments,
	getFeed,
	getFollowedTags,
	getInvitees,
	getInviteOnlyCreator,
	getMyBallot,
	getMyPolls,
	getPoll,
	getPolls,
	getReplies,
	getResults,
	getResultsInFeed,
	getTagBySlug,
	getTags,
	getUserPolls,
	getVoters,
	likeComment,
	likePoll,
	loadFeed,
	postComment,
	removeInvitee,
	reportComment,
	reportPoll,
	retractBallot,
	sharePoll,
	unbookmarkPoll,
	unfollowTag,
	unlikeComment,
	unlikePoll,
	updateComment,
	updatePoll,
} from '@/features/polls/service';
import { apiClient, ApiError, AuthError, publicFetch } from '@/lib/api/client';

jest.mock('next/cache', () => ({ refresh: jest.fn(), updateTag: jest.fn(), revalidateTag: jest.fn() }));
jest.mock('next/navigation', () => ({ unstable_rethrow: jest.fn() }));

jest.mock('@/lib/api/client', () => {
	class ApiError extends Error {
		constructor(
			message: string,
			public statusCode: number,
			public data?: any
		) {
			super(message);
		}
	}
	class AuthError extends Error {
		statusCode = 401;
	}
	return {
		apiClient: jest.fn(),
		publicFetch: jest.fn(),
		ApiError,
		AuthError,
	};
});

const { refresh, updateTag, revalidateTag } = jest.requireMock('next/cache');
const mockApiClient = apiClient as jest.MockedFunction<typeof apiClient>;
const mockPublicFetch = publicFetch as jest.MockedFunction<typeof publicFetch>;

/** An Ended Poll: counts are visible. */
const oldPoll = {
	success: true,
	errorCode: null,
	id: 'poll-1',
	title: 'Tabs or spaces?',
	description: '',
	creatorId: 'user-1',
	creatorUsername: 'klaus',
	startTime: '2026-10-01T09:00:00Z',
	endTime: '2026-10-07T14:00:00Z',
	allowMultipleChoices: false,
	createdAt: '2026-10-01T09:00:00Z',
	updatedAt: '2026-10-01T09:00:00Z',
	totalVotes: 3,
	options: [
		{ id: 'opt-1', text: 'Tabs', votes: 2 },
		{ id: 'opt-2', text: 'Spaces', votes: 1 },
	],
	active: true,
	anonymous: false,
	votingActive: true,
};

/** An Open Poll: counts are Sealed (null). */
const newPoll = {
	id: 'poll-2',
	title: 'Which day?',
	creatorId: 'user-1',
	creatorUsername: 'mei.lin',
	startTime: '2026-10-04T10:00:00+08:00',
	endTime: '2026-10-07T22:00:00+08:00',
	createdAt: '2026-10-04T10:00:00+08:00',
	options: [
		{ id: 'opt-fri', text: 'Friday', votes: null },
		{ id: 'opt-sun', text: 'Sunday', votes: null },
	],
	active: true,
	votingActive: true,
	participantCount: 128,
	myOptionId: 'opt-sun',
	voterVisibility: 'OWNER',
	unread: null,
};

const page = (items: unknown[], nextCursor: string | null = null) => ({ items, nextCursor });

const input = {
	title: 'Which day?',
	description: 'Pick one',
	options: [{ text: 'Friday' }, { text: 'Sunday' }],
	startTime: '2026-10-04T02:00:00.000Z',
	endTime: '2026-10-07T14:00:00.000Z',
	voterVisibility: 'nobody' as const,
};

beforeEach(() => {
	jest.clearAllMocks();
	mockApiClient.mockResolvedValue(undefined);
});

describe('getPoll()', () => {
	it('parses the current Poll shape', async () => {
		mockApiClient.mockResolvedValue(oldPoll);
		const poll = await getPoll('poll-1');
		expect(poll?.options[0].votes).toBe(2);
		expect(poll?.totalVotes).toBe(3);
		expect(poll).not.toHaveProperty('allowMultipleChoices');
	});

	it('parses the sealed Poll shape without counts', async () => {
		mockApiClient.mockResolvedValue(newPoll);
		const poll = await getPoll('poll-2');
		expect(poll?.options[0].votes).toBeUndefined();
		expect(poll?.participantCount).toBe(128);
		expect(poll?.myOptionId).toBe('opt-sun');
		expect(poll?.voterVisibility).toBe('owner');
	});

	it('parses Audience, Deadline, invitee count and deletable', async () => {
		mockApiClient.mockResolvedValue({
			...newPoll,
			audience: 'INVITE_ONLY',
			deadline: '2026-10-08T22:00:00+08:00',
			inviteeCount: 12,
			deletable: true,
		});
		const poll = await getPoll('poll-2');
		expect(poll).toMatchObject({
			audience: 'invite-only',
			deadline: '2026-10-08T22:00:00+08:00',
			inviteeCount: 12,
			deletable: true,
		});
	});

	it('asks with optional auth and the poll tag (apiClient skips the cache when signed in)', async () => {
		mockApiClient.mockResolvedValue(oldPoll);
		await getPoll('poll-1');
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1', {
			auth: 'optional',
			next: { revalidate: 30, tags: ['poll:poll-1', 'polls'] },
		});
	});

	it('returns null on 404', async () => {
		mockApiClient.mockRejectedValue(new ApiError('Not found', 404));
		expect(await getPoll('missing')).toBeNull();
	});

	it('accepts the nulls the API sends for empty fields', async () => {
		mockApiClient.mockResolvedValue({
			...oldPoll,
			description: null,
			updatedAt: null,
			endTime: null,
			tags: null,
			options: oldPoll.options.map((option) => ({ ...option, description: null })),
		});
		expect((await getPoll('poll-1'))?.description).toBeNull();
	});

	it('rethrows a 401, which the page turns into a sign-in prompt', async () => {
		mockApiClient.mockRejectedValue(new ApiError('Unauthorized', 401));
		await expect(getPoll('poll-1')).rejects.toMatchObject({ statusCode: 401 });
	});
});

describe('getFeed()', () => {
	it('asks as the viewer (optional auth) for the first page by limit', async () => {
		mockApiClient.mockResolvedValue(page([oldPoll], 'c2'));
		const result = await getFeed();
		expect(result).toEqual({ items: [expect.objectContaining({ id: 'poll-1' })], nextCursor: 'c2' });
		expect(mockApiClient).toHaveBeenCalledWith('/votes?limit=10', {
			auth: 'optional',
			next: { revalidate: 30, tags: ['polls-feed'] },
		});
	});

	it('keeps the viewer\'s Ballot the API sends, without extra lookups', async () => {
		mockApiClient.mockResolvedValue(page([newPoll]));
		const result = await getFeed();
		expect(result.items[0].myOptionId).toBe('opt-sun');
		expect(mockApiClient).toHaveBeenCalledTimes(1);
	});

	it('caps the page size a client can ask for', async () => {
		mockApiClient.mockResolvedValue(page([]));
		await getFeed(null, 1000);
		expect(mockApiClient).toHaveBeenCalledWith('/votes?limit=50', expect.anything());
	});

	it('passes the cursor back and the topic', async () => {
		mockApiClient.mockResolvedValue(page([newPoll]));
		await getFeed('c2', 10, 'work');
		expect(mockApiClient).toHaveBeenCalledWith('/votes?limit=10&cursor=c2&tag=work', expect.anything());
	});
});

describe('getPolls()', () => {
	it('sends status, sort and search', async () => {
		mockPublicFetch.mockResolvedValue(page([]));
		await getPolls({ status: 'open', sort: 'closing', q: ' side project ' }, null, 20);
		expect(mockPublicFetch.mock.calls[0][0]).toBe('/votes?limit=20&sort=closing&q=side+project');
	});

	it('sends the top sort', async () => {
		mockPublicFetch.mockResolvedValue(page([]));
		await getPolls({ status: 'open', sort: 'top' });
		expect(mockPublicFetch.mock.calls[0][0]).toBe('/votes?limit=10&sort=top');
	});

	it('never sends sort with ended (the API rejects it)', async () => {
		mockPublicFetch.mockResolvedValue(page([]));
		await getPolls({ status: 'ended', sort: 'closing' });
		expect(mockPublicFetch.mock.calls[0][0]).toBe('/votes?limit=10&status=ended');
	});

	it('leaves out a search shorter than 2 characters', async () => {
		mockPublicFetch.mockResolvedValue(page([]));
		await getPolls({ q: 'a' });
		expect(mockPublicFetch.mock.calls[0][0]).toBe('/votes?limit=10');
	});
});

describe('getUserPolls()', () => {
	it('reads the user\'s opened polls as the viewer, so the owner\'s blocks apply', async () => {
		mockApiClient.mockResolvedValue(page([oldPoll], 'n'));
		const result = await getUserPolls('mei lin');
		expect(result.items).toHaveLength(1);
		expect(mockApiClient).toHaveBeenCalledWith('/users/mei%20lin/votes?limit=20', expect.objectContaining({ auth: 'optional' }));
		expect(mockPublicFetch).not.toHaveBeenCalled();
	});
});

describe('getMyPolls()', () => {
	it('reads open polls by default', async () => {
		mockApiClient.mockResolvedValue(page([newPoll]));
		const result = await getMyPolls();
		expect(result.items[0].myOptionId).toBe('opt-sun');
		expect(mockApiClient).toHaveBeenCalledWith('/votes/my?limit=50');
	});

	it('reads ended polls with their unread flag', async () => {
		mockApiClient.mockResolvedValue(page([{ ...oldPoll, unread: true }]));
		const result = await getMyPolls('ended', 'c1', 20);
		expect(result.items[0].unread).toBe(true);
		expect(mockApiClient).toHaveBeenCalledWith('/votes/my?limit=20&cursor=c1&status=ended');
	});
});

describe('getResultsInFeed()', () => {
	it('reads the viewer\'s results-in list as it comes, with the next cursor', async () => {
		mockApiClient.mockResolvedValue(page([oldPoll], 'c2'));
		const result = await getResultsInFeed();
		expect(result).toEqual({ items: [expect.objectContaining({ id: 'poll-1' })], nextCursor: 'c2' });
		expect(mockApiClient).toHaveBeenCalledWith('/votes/my/results?limit=10');
	});

	it('keeps a poll the viewer holds no Ballot in', async () => {
		mockApiClient.mockResolvedValue(page([{ ...oldPoll, id: 'poll-8', myOptionId: null }]));
		expect((await getResultsInFeed('c1')).items.map((p) => p.id)).toEqual(['poll-8']);
		expect(mockApiClient).toHaveBeenCalledWith('/votes/my/results?limit=10&cursor=c1');
	});
});

describe('getClosingSoonFeed()', () => {
	const HOUR = 3600_000;
	const endingIn = (id: string, hours: number) => ({
		...newPoll,
		id,
		startTime: new Date(Date.now() - 48 * HOUR).toISOString(),
		endTime: new Date(Date.now() + hours * HOUR).toISOString(),
	});

	it('asks as the viewer for open polls closing soonest first', async () => {
		mockApiClient.mockResolvedValue(page([endingIn('a', 2)], 'c2'));
		const result = await getClosingSoonFeed();
		expect(result).toEqual({ items: [expect.objectContaining({ id: 'a' })], nextCursor: 'c2' });
		expect(mockApiClient).toHaveBeenCalledWith('/votes?limit=10&sort=closing', expect.objectContaining({ auth: 'optional' }));
	});

	it('ends the list at the first poll with more than a day left', async () => {
		mockApiClient.mockResolvedValue(page([endingIn('a', 2), endingIn('b', 30)], 'c2'));
		const result = await getClosingSoonFeed();
		expect(result).toEqual({ items: [expect.objectContaining({ id: 'a' })], nextCursor: null });
	});
});

describe('loadFeed()', () => {
	it.each([
		['forYou', '/votes?limit=10&tag=work'],
		['following', '/votes/following?limit=10'],
		['resultsIn', '/votes/my/results?limit=10'],
		['closingSoon', '/votes?limit=10&sort=closing'],
	] as const)('reads %s from its list', async (feed, url) => {
		mockApiClient.mockResolvedValue(page([]));
		await loadFeed(feed, null, 'work');
		expect(mockApiClient.mock.calls[0][0]).toBe(url);
	});

	describe('For you', () => {
		it('goes on to results in the same request once the Open feed ends, marking the phase in the cursor', async () => {
			mockApiClient.mockResolvedValueOnce(page([newPoll])).mockResolvedValueOnce(page([oldPoll], 'c2'));
			expect(await loadFeed('forYou', 'c1')).toMatchObject({
				items: [{ id: newPoll.id }, { id: 'poll-1' }],
				nextCursor: 'r:c2',
				resultsFrom: 'poll-1',
			});
			expect(mockApiClient.mock.calls[1]).toEqual(['/votes/results?limit=10', expect.objectContaining({ auth: 'optional' })]);

			mockApiClient.mockResolvedValueOnce(page([]));
			expect(await loadFeed('forYou', 'r:c2')).toEqual({ items: [], nextCursor: null });
			expect(mockApiClient.mock.calls[2][0]).toBe('/votes/results?limit=10&cursor=c2');
		});

		it('keeps the Open feed\'s own cursor while it has more', async () => {
			mockApiClient.mockResolvedValueOnce(page([newPoll], 'c2'));
			expect(await loadFeed('forYou', null)).toEqual({ items: [expect.objectContaining({ id: newPoll.id })], nextCursor: 'c2' });
		});

		it('still shows the Open Polls when the results fail, and asks for them again on Load more', async () => {
			mockApiClient.mockResolvedValueOnce(page([newPoll])).mockRejectedValueOnce(new ApiError('Down', 500));
			expect(await loadFeed('forYou', null)).toEqual({ items: [expect.objectContaining({ id: newPoll.id })], nextCursor: 'r:' });

			mockApiClient.mockResolvedValueOnce(page([oldPoll]));
			expect(await loadFeed('forYou', 'r:')).toMatchObject({ items: [{ id: 'poll-1' }], resultsFrom: 'poll-1' });
			expect(mockApiClient.mock.calls[2][0]).toBe('/votes/results?limit=10');
		});

		it('reads a topic\'s Ended Polls for its results, leaving out what the results list would', async () => {
			const sealed = { ...oldPoll, id: 'sealed', revealAt: '2999-01-01T00:00:00Z' };
			const cancelled = { ...oldPoll, id: 'cancelled', endTime: oldPoll.startTime };
			const noTurnout = { ...oldPoll, id: 'none', totalVotes: 0 };
			mockApiClient.mockResolvedValueOnce(page([sealed, cancelled, noTurnout, oldPoll], 'c3'));
			expect(await loadFeed('forYou', 'r:', 'work')).toEqual({
				items: [expect.objectContaining({ id: 'poll-1' })],
				nextCursor: 'r:c3',
				resultsFrom: 'poll-1',
			});
			expect(mockApiClient.mock.calls[0][0]).toBe('/votes?limit=10&status=ended&tag=work');
		});
	});
});

describe('getAllMyPolls()', () => {
	it('follows the cursor until the last page', async () => {
		mockApiClient
			.mockResolvedValueOnce(page([oldPoll], 'c2'))
			.mockResolvedValueOnce(page([{ ...oldPoll, id: 'poll-9' }]));
		const { polls, truncated } = await getAllMyPolls('ended');
		expect(polls.map((p) => p.id)).toEqual(['poll-1', 'poll-9']);
		expect(truncated).toBe(false);
		expect(mockApiClient).toHaveBeenLastCalledWith('/votes/my?limit=50&cursor=c2&status=ended');
	});

	it('stops after 10 pages even if the cursor never ends, and says the set is incomplete', async () => {
		mockApiClient.mockResolvedValue(page([oldPoll], 'again'));
		const { polls, truncated } = await getAllMyPolls('open');
		expect(polls).toHaveLength(10);
		expect(truncated).toBe(true);
		expect(mockApiClient).toHaveBeenCalledTimes(10);
	});
});

describe('getVoters()', () => {
	it('parses the voter page', async () => {
		mockApiClient.mockResolvedValue(
			page([{ userId: 'u1', username: 'mei', optionId: 'opt-1', votedAt: '2026-10-01T09:00:00Z' }])
		);
		const result = await getVoters('poll-1');
		expect(result.ok && result.data.items[0].username).toBe('mei');
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/voters?limit=50');
	});

	it('returns the hidden errorCode without throwing', async () => {
		mockApiClient.mockRejectedValue(new ApiError('Hidden', 403, { errorCode: 'vote.voters.hidden' }));
		expect(await getVoters('poll-1')).toMatchObject({ ok: false, errorCode: 'vote.voters.hidden' });
	});
});

describe('getMyBallot()', () => {
	it('returns the first selected option for a returning voter', async () => {
		mockApiClient.mockResolvedValue({ hasVoted: true, selectedOptions: ['opt-2'] });
		expect(await getMyBallot('poll-1')).toBe('opt-2');
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/my-vote-status');
	});

	it('returns null when the user has not voted', async () => {
		mockApiClient.mockResolvedValue({ hasVoted: false, selectedOptions: [] });
		expect(await getMyBallot('poll-1')).toBeNull();
	});

	it('returns null when signed out', async () => {
		mockApiClient.mockRejectedValue(new AuthError('Not authenticated'));
		expect(await getMyBallot('poll-1')).toBeNull();
	});
});

describe('castBallot()', () => {
	it('sends a single option and invalidates the poll', async () => {
		mockApiClient.mockResolvedValue(newPoll);
		const result = await castBallot('poll-1', 'opt-1');
		expect(result).toEqual({ ok: true, data: expect.objectContaining({ id: 'poll-2' }) });
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/vote', {
			method: 'POST',
			body: JSON.stringify({ optionIds: ['opt-1'] }),
		});
		expect(revalidateTag).toHaveBeenCalledWith('poll:poll-1', { expire: 0 });
	});

	it('sends whether the Ballot is Anonymous when given', async () => {
		mockApiClient.mockResolvedValue(newPoll);
		await castBallot('poll-1', 'opt-1', true);
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/vote', {
			method: 'POST',
			body: JSON.stringify({ optionIds: ['opt-1'], anonymous: true }),
		});
	});

	it('does not read vote.not_allowed (not open yet) as ended', async () => {
		mockApiClient.mockRejectedValue(
			new ApiError('Not open', 400, { errorCode: 'vote.not_allowed' })
		);
		expect(isPollEnded(await castBallot('poll-1', 'opt-1'))).toBe(false);
	});

	it('reports vote.ended without throwing', async () => {
		mockApiClient.mockRejectedValue(
			new ApiError('Poll ended', 409, { errorCode: 'vote.ended' })
		);
		const result = await castBallot('poll-1', 'opt-1');
		expect(result.ok).toBe(false);
		expect(isPollEnded(result)).toBe(true);
		expect(revalidateTag).not.toHaveBeenCalled();
	});
});

describe('retractBallot()', () => {
	it('sends DELETE to /votes/{id}/vote', async () => {
		await retractBallot('poll-1');
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/vote', { method: 'DELETE' });
		expect(revalidateTag).toHaveBeenCalledWith('poll:poll-1', { expire: 0 });
		// The shared feed keeps its own revalidate instead of expiring on every ballot
		expect(revalidateTag).not.toHaveBeenCalledWith('polls-feed', expect.anything());
	});
});

describe('getResults()', () => {
	it('encodes the id, so it can only ever name one poll', async () => {
		mockApiClient.mockResolvedValue({ id: 'x', options: [] });
		await getResults('a/../b?c');
		expect(mockApiClient).toHaveBeenCalledWith('/votes/a%2F..%2Fb%3Fc/results', { auth: 'optional' });
	});

	it('parses results for an Ended Poll', async () => {
		mockApiClient.mockResolvedValue({
			id: 'poll-1',
			totalParticipants: 3,
			options: [{ id: 'opt-1', text: 'Tabs', voteCount: 2, percentage: 66.7 }],
		});
		const result = await getResults('poll-1');
		expect(result.ok && result.data.options[0].voteCount).toBe(2);
	});

	it('treats 403 as sealed', async () => {
		mockApiClient.mockRejectedValue(new ApiError('Forbidden', 403));
		expect(isSealed(await getResults('poll-1'))).toBe(true);
	});

	it('works for signed-out viewers too', async () => {
		mockApiClient.mockResolvedValue({ id: 'poll-1', options: [] });
		await getResults('poll-1');
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/results', { auth: 'optional' });
	});
});

describe('createPoll() and updatePoll()', () => {
	it('never sends multi-choice and sends visibility in the API\'s spelling', async () => {
		await createPoll(input);
		const [url, init] = mockApiClient.mock.calls[0];
		expect(url).toBe('/votes');
		expect(JSON.parse(init!.body as string)).toEqual({
			title: 'Which day?',
			description: 'Pick one',
			options: [
				{ text: 'Friday', displayOrder: 0 },
				{ text: 'Sunday', displayOrder: 1 },
			],
			startTime: '2026-10-04T02:00:00.000Z',
			endTime: '2026-10-07T14:00:00.000Z',
			voterVisibility: 'NOBODY',
			eligibility: {},
		});
		expect(updateTag).toHaveBeenCalledWith('polls-feed');
	});

	it('sends voting conditions as given, and {} to clear them on edit', async () => {
		await createPoll({ ...input, eligibility: { genders: ['FEMALE'], ageBands: ['18-29'] } });
		expect(JSON.parse(mockApiClient.mock.calls[0][1]!.body as string).eligibility).toEqual({
			genders: ['FEMALE'],
			ageBands: ['18-29'],
		});
		await updatePoll('poll-1', { ...input, eligibility: null });
		expect(JSON.parse(mockApiClient.mock.calls[1][1]!.body as string).eligibility).toEqual({});
	});

	it('sends the Audience in the API\'s spelling, without Invitee lists', async () => {
		await createPoll({
			...input,
			audience: 'unlisted',
			invitees: { userIds: ['u1'], emails: [], inviteListIds: [] },
		});
		const body = JSON.parse(mockApiClient.mock.calls[0][1]!.body as string);
		expect(body.audience).toBe('UNLISTED');
		expect(body).not.toHaveProperty('inviteeIds');
		expect(body).not.toHaveProperty('inviteListIds');
	});

	it('sends users, emails and Groups for an Invite-only Poll', async () => {
		await createPoll({
			...input,
			audience: 'invite-only',
			invitees: { userIds: ['u1'], emails: ['carol@example.com'], inviteListIds: ['g1'] },
		});
		expect(JSON.parse(mockApiClient.mock.calls[0][1]!.body as string)).toMatchObject({
			audience: 'INVITE_ONLY',
			inviteeIds: ['u1'],
			inviteeEmails: ['carol@example.com'],
			inviteListIds: ['g1'],
		});
	});

	it('leaves the Audience out when none is given', async () => {
		await updatePoll('poll-1', input);
		expect(JSON.parse(mockApiClient.mock.calls[0][1]!.body as string)).not.toHaveProperty('audience');
	});

	it('updates a Scheduled Poll with PUT', async () => {
		await updatePoll('poll-1', { ...input, voterVisibility: 'owner' });
		const [url, init] = mockApiClient.mock.calls[0];
		expect(url).toBe('/votes/poll-1');
		expect(init!.method).toBe('PUT');
		expect(JSON.parse(init!.body as string)).toMatchObject({ voterVisibility: 'OWNER' });
		expect(JSON.parse(init!.body as string)).not.toHaveProperty('anonymous');
		expect(revalidateTag).toHaveBeenCalledWith('poll:poll-1', { expire: 0 });
		expect(revalidateTag).toHaveBeenCalledWith('polls-feed', { expire: 0 });
	});

	it('sends the tags to keep, since an edit replaces them', async () => {
		await updatePoll('poll-1', { ...input, tagIds: ['tag-1'] });
		expect(JSON.parse(mockApiClient.mock.calls[0][1]!.body as string)).toMatchObject({ tagIds: ['tag-1'] });
	});

	it('returns the failure message', async () => {
		mockApiClient.mockRejectedValue(new ApiError('Title too long', 400));
		expect(await createPoll(input)).toEqual({
			ok: false,
			status: 400,
			errorCode: undefined,
			message: 'Title too long',
		});
	});
});

describe('closePoll()', () => {
	it('sends PUT to /votes/{id}/deactivate', async () => {
		await closePoll('poll-1');
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/deactivate', { method: 'PUT' });
		expect(revalidateTag).toHaveBeenCalledWith('poll:poll-1', { expire: 0 });
		expect(revalidateTag).toHaveBeenCalledWith('polls-feed', { expire: 0 });
	});
});

describe('deletePoll()', () => {
	it('sends DELETE to /votes/{id} and expires the lists', async () => {
		expect(await deletePoll('poll-1')).toEqual({ ok: true, data: undefined });
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1', { method: 'DELETE' });
		expect(revalidateTag).toHaveBeenCalledWith('poll:poll-1', { expire: 0 });
		expect(revalidateTag).toHaveBeenCalledWith('polls-feed', { expire: 0 });
	});

	it('reports a passed delete window', async () => {
		mockApiClient.mockRejectedValue(
			new ApiError('Too late', 400, { errorCode: 'vote.delete.window_passed' })
		);
		expect(await deletePoll('poll-1')).toMatchObject({
			ok: false,
			errorCode: 'vote.delete.window_passed',
		});
	});
});

describe('Invitees', () => {
	const invitees = [
		{ userId: 'u1', username: 'bob', email: null, hasBallot: true, invitedAt: '2026-10-09T15:20:31+08:00' },
		{ userId: null, username: null, email: 'dave@example.com', hasBallot: false, invitedAt: '2026-10-09T15:20:31+08:00' },
	];

	it('lists them', async () => {
		mockApiClient.mockResolvedValue(invitees);
		const result = await getInvitees('poll-1');
		expect(result.ok && result.data).toHaveLength(2);
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/invitees');
	});

	it('adds users, emails and Groups and returns the full list', async () => {
		mockApiClient.mockResolvedValue(invitees);
		const result = await addInvitees('poll-1', { userIds: ['u1'], emails: ['dave@example.com'], inviteListIds: [] });
		expect(result.ok && result.data[1].email).toBe('dave@example.com');
		const [url, init] = mockApiClient.mock.calls[0];
		expect(url).toBe('/votes/poll-1/invitees');
		expect(init!.method).toBe('POST');
		expect(JSON.parse(init!.body as string)).toEqual({
			userIds: ['u1'],
			emails: ['dave@example.com'],
			inviteListIds: [],
		});
	});

	it('removes one added by ID by path', async () => {
		mockApiClient.mockResolvedValue([]);
		await removeInvitee('poll-1', { userId: 'u1', email: null });
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/invitees/u1', { method: 'DELETE' });
	});

	it('removes one added by email by query', async () => {
		mockApiClient.mockResolvedValue([]);
		await removeInvitee('poll-1', { userId: null, email: 'dave+x@example.com' });
		expect(mockApiClient).toHaveBeenCalledWith(
			'/votes/poll-1/invitees?email=dave%2Bx%40example.com',
			{ method: 'DELETE' }
		);
	});
});

describe('updateComment()', () => {
	it('sends PUT to /votes/{voteId}/comments/{commentId}', async () => {
		await updateComment('vote-1', 'comment-1', 'edited text');
		expect(mockApiClient).toHaveBeenCalledWith(
			'/votes/vote-1/comments/comment-1',
			{
				method: 'PUT',
				body: JSON.stringify({ text: 'edited text' }),
			}
		);
	});
});

describe('deleteComment()', () => {
	it('sends DELETE to /votes/{voteId}/comments/{commentId}', async () => {
		await deleteComment('vote-1', 'comment-1');
		expect(mockApiClient).toHaveBeenCalledWith(
			'/votes/vote-1/comments/comment-1',
			{ method: 'DELETE' }
		);
	});

	it("expires the Poll's cached copy, so its comment count is fresh on the next view", async () => {
		await deleteComment('vote-1', 'comment-1');
		expect(revalidateTag).toHaveBeenCalledWith('poll:vote-1', { expire: 0 });
		// The shared feed keeps its own revalidate, as for ballots
		expect(revalidateTag).not.toHaveBeenCalledWith('polls-feed', expect.anything());
	});
});

describe('sharePoll()', () => {
	it('POSTs the channel and resolves to the share count', async () => {
		mockApiClient.mockResolvedValue({ shareCount: 18 });
		await expect(sharePoll('vote-1', 'LINE')).resolves.toEqual({ ok: true, data: 18 });
		expect(mockApiClient).toHaveBeenCalledWith('/votes/vote-1/share', {
			method: 'POST',
			body: JSON.stringify({ channel: 'LINE' }),
		});
	});

	it('fails with the status when signed out', async () => {
		mockApiClient.mockRejectedValue(new AuthError('Unauthorized'));
		await expect(sharePoll('vote-1', 'COPY_LINK')).resolves.toMatchObject({ ok: false, status: 401 });
	});
});

describe('likeComment()', () => {
	it('sends POST to /votes/{voteId}/comments/{commentId}/like', async () => {
		await likeComment('vote-1', 'comment-1');
		expect(mockApiClient).toHaveBeenCalledWith(
			'/votes/vote-1/comments/comment-1/like',
			{ method: 'POST' }
		);
	});
});

describe('unlikeComment()', () => {
	it('sends DELETE to /votes/{voteId}/comments/{commentId}/like', async () => {
		await unlikeComment('vote-1', 'comment-1');
		expect(mockApiClient).toHaveBeenCalledWith(
			'/votes/vote-1/comments/comment-1/like',
			{ method: 'DELETE' }
		);
	});
});

describe('getComments() and getReplies()', () => {
	const comment = {
		id: 'c1',
		voteId: 'poll-1',
		userId: 'u1',
		author: 'mei',
		text: 'Friday!',
		createdAt: '2026-10-04T10:00:00+08:00',
		updatedAt: '2026-10-04T10:00:00+08:00',
		likeCount: 0,
		likedByCurrentUser: false,
		edited: false,
		deleted: false,
		parentId: null,
		replyCount: 2,
	};

	it('reads top-level comments by cursor', async () => {
		mockApiClient.mockResolvedValue(page([comment], 'n1'));
		const result = await getComments('poll-1', 'c0');
		expect(result).toEqual({ ok: true, data: { items: [comment], nextCursor: 'n1' } });
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/comments?limit=20&cursor=c0', {
			auth: 'optional',
		});
	});

	it('keeps each comment\'s reply previews and the cursor to the rest', async () => {
		const preview = { ...comment, id: 'r1', parentId: 'c1', replyCount: 0, replies: [], repliesNextCursor: null };
		mockApiClient.mockResolvedValue(page([{ ...comment, replies: [preview], repliesNextCursor: 'after-r1' }]));
		const result = await getComments('poll-1');
		expect(result.ok && result.data.items[0]).toMatchObject({
			replies: [{ id: 'r1', parentId: 'c1' }],
			repliesNextCursor: 'after-r1',
		});
	});

	it('parses a deleted placeholder', async () => {
		mockApiClient.mockResolvedValue(
			page([{ ...comment, deleted: true, author: null, text: null, userId: null }])
		);
		const result = await getComments('poll-1');
		expect(result.ok && result.data.items[0]).toMatchObject({ deleted: true, author: null });
	});

	it('reads replies of one comment', async () => {
		mockApiClient.mockResolvedValue(page([{ ...comment, id: 'r1', parentId: 'c1', replyCount: 0 }]));
		await getReplies('poll-1', 'c1');
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/comments/c1/replies?limit=20', {
			auth: 'optional',
		});
	});
});

describe('reportComment()', () => {
	it('posts the reason and note to the comment\'s report endpoint', async () => {
		mockApiClient.mockResolvedValue({ success: true });
		const result = await reportComment('poll-1', 'c2', { reason: 'SPAM', note: 'Ads' });
		expect(result).toEqual({ ok: true, data: undefined });
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/comments/c2/report', {
			method: 'POST',
			body: JSON.stringify({ reason: 'SPAM', note: 'Ads' }),
		});
	});

	it('returns the error code of a refused report', async () => {
		mockApiClient.mockRejectedValue(new ApiError('own', 400, { errorCode: 'comment.report.self' }));
		expect(await reportComment('poll-1', 'c1', { reason: 'OTHER' })).toMatchObject({
			ok: false,
			errorCode: 'comment.report.self',
		});
	});
});

describe('reportPoll()', () => {
	it('posts the reason and note to the Poll\'s report endpoint', async () => {
		mockApiClient.mockResolvedValue({ success: true });
		const result = await reportPoll('poll-1', { reason: 'HATE', note: 'Slurs' });
		expect(result).toEqual({ ok: true, data: undefined });
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/report', {
			method: 'POST',
			body: JSON.stringify({ reason: 'HATE', note: 'Slurs' }),
		});
	});

	it('returns the error code of a report on the viewer\'s own Poll', async () => {
		mockApiClient.mockRejectedValue(new ApiError('own', 400, { errorCode: 'vote.report.self' }));
		expect(await reportPoll('poll-1', { reason: 'OTHER' })).toMatchObject({ ok: false, errorCode: 'vote.report.self' });
	});
});

describe('bookmarks', () => {
	it('likes with PUT and takes the like back with DELETE', async () => {
		mockApiClient.mockResolvedValue({ success: true });
		expect(await likePoll('poll-1')).toEqual({ ok: true, data: undefined });
		expect(mockApiClient).toHaveBeenLastCalledWith('/votes/poll-1/like', { method: 'PUT' });
		expect(await unlikePoll('poll-1')).toEqual({ ok: true, data: undefined });
		expect(mockApiClient).toHaveBeenLastCalledWith('/votes/poll-1/like', { method: 'DELETE' });
	});

	it('bookmarks with PUT and removes with DELETE', async () => {
		mockApiClient.mockResolvedValue({ success: true });
		expect(await bookmarkPoll('poll-1')).toEqual({ ok: true, data: undefined });
		expect(mockApiClient).toHaveBeenLastCalledWith('/votes/poll-1/bookmark', { method: 'PUT' });
		expect(await unbookmarkPoll('poll-1')).toEqual({ ok: true, data: undefined });
		expect(mockApiClient).toHaveBeenLastCalledWith('/votes/poll-1/bookmark', { method: 'DELETE' });
	});

	it.each([
		['likePoll', likePoll],
		['unlikePoll', unlikePoll],
		['bookmarkPoll', bookmarkPoll],
		['unbookmarkPoll', unbookmarkPoll],
	])("%s expires the Poll's cached copy, so going back to a list shows the change", async (_name, action) => {
		mockApiClient.mockResolvedValue({ success: true });
		await action('poll-1');
		expect(revalidateTag).toHaveBeenCalledWith('poll:poll-1', { expire: 0 });
		expect(revalidateTag).not.toHaveBeenCalledWith('polls-feed', expect.anything());
	});

	it('returns the error code of a Poll that can no longer be reached', async () => {
		mockApiClient.mockRejectedValue(new ApiError('gone', 404, { errorCode: 'vote.not_found' }));
		expect(await bookmarkPoll('poll-1')).toMatchObject({ ok: false, errorCode: 'vote.not_found' });
	});

	it('pages the bookmarked Polls per viewer', async () => {
		mockApiClient.mockResolvedValue({ items: [], nextCursor: null });
		await getBookmarkedPolls('abc', 5);
		expect(mockApiClient).toHaveBeenCalledWith(expect.stringMatching(/^\/votes\/bookmarked\?.*cursor=abc/));
	});
});

describe('followed tags', () => {
	it('follows with PUT and unfollows with DELETE', async () => {
		mockApiClient.mockResolvedValue({ success: true });
		expect(await followTag('t1')).toEqual({ ok: true, data: undefined });
		expect(mockApiClient).toHaveBeenLastCalledWith('/tags/t1/follow', { method: 'PUT' });
		expect(await unfollowTag('t1')).toEqual({ ok: true, data: undefined });
		expect(mockApiClient).toHaveBeenLastCalledWith('/tags/t1/follow', { method: 'DELETE' });
	});

	it('refreshes after either, so pages kept from before show the new Follow state', async () => {
		mockApiClient.mockResolvedValue({ success: true });
		await followTag('t1');
		await unfollowTag('t1');
		expect(refresh).toHaveBeenCalledTimes(2);
	});

	it('lists the followed tags', async () => {
		mockApiClient.mockResolvedValue([{ id: 't1', name: 'Food', slug: 'food' }]);
		expect(await getFollowedTags()).toEqual({ ok: true, data: [{ id: 't1', name: 'Food', slug: 'food' }] });
		expect(mockApiClient).toHaveBeenCalledWith('/tags/following');
	});
});

describe('postComment()', () => {
	it('sends a reply with its parent', async () => {
		mockApiClient.mockResolvedValue({
			id: 'r1',
			author: 'mei',
			text: 'Agreed',
			createdAt: '2026-10-04T10:00:00+08:00',
			parentId: 'c1',
		});
		await postComment('poll-1', 'Agreed', 'c1');
		expect(JSON.parse(mockApiClient.mock.calls[0][1]!.body as string)).toEqual({
			text: 'Agreed',
			parentId: 'c1',
		});
	});

	it("expires the Poll's cached copy, so its comment count is fresh on the next view", async () => {
		mockApiClient.mockResolvedValue({ id: 'c2', author: 'mei', text: 'Hi', createdAt: '2026-10-04T10:00:00+08:00' });
		await postComment('poll-1', 'Hi');
		expect(revalidateTag).toHaveBeenCalledWith('poll:poll-1', { expire: 0 });
		// The shared feed keeps its own revalidate, as for ballots
		expect(revalidateTag).not.toHaveBeenCalledWith('polls-feed', expect.anything());
	});
});

describe('getInviteOnlyCreator()', () => {
	it("returns the owner of an Invite-only Poll as the viewer, signed in or not", async () => {
		mockApiClient.mockResolvedValue({ username: 'alice', avatarUrl: 'bot:boba' });
		expect(await getInviteOnlyCreator('poll-1')).toEqual({ username: 'alice', avatarUrl: 'bot:boba' });
		expect(mockApiClient).toHaveBeenCalledWith('/votes/poll-1/creator', { auth: 'optional' });
	});

	it('returns null when it is no Invite-only Poll, or the signed-in viewer is not its owner or an Invitee', async () => {
		mockApiClient.mockRejectedValue(new ApiError('Not found', 404, { errorCode: 'vote.not_found' }));
		expect(await getInviteOnlyCreator('poll-1')).toBeNull();
	});

	it('returns null for an ID the API rejects, like getPoll does', async () => {
		mockApiClient.mockRejectedValue(new ApiError('Bad request', 400, { errorCode: 'common.validation_failed' }));
		expect(await getInviteOnlyCreator('abc')).toBeNull();
	});
});

describe('getTags()', () => {
	it('returns every topic, most used first', async () => {
		mockPublicFetch.mockResolvedValue([
			{ id: 'a', slug: 'food', name: 'Food', usageCount: 3 },
			{ id: 'b', slug: 'transport', name: 'Transport', usageCount: 9 },
		]);
		expect((await getTags()).map((tag) => tag.slug)).toEqual(['transport', 'food']);
	});

	it('returns no topics when the API is down', async () => {
		mockPublicFetch.mockRejectedValue(new Error('down'));
		expect(await getTags()).toEqual([]);
	});
});

// One describe in order: the index outlives a test, as it outlives a request
describe('getTagBySlug()', () => {
	const food = { id: 'a', slug: 'food', name: 'Food' };

	it('finds no topic while the API is down, and asks again on the next call', async () => {
		mockPublicFetch.mockRejectedValue(new Error('down'));
		expect(await getTagBySlug('food')).toBeUndefined();
		mockPublicFetch.mockResolvedValue([food]);
		expect(await getTagBySlug('food')).toMatchObject(food);
	});

	it('answers later lookups from the list it already has', async () => {
		mockPublicFetch.mockClear();
		expect(await getTagBySlug('food')).toMatchObject(food);
		expect(await getTagBySlug('nope')).toBeUndefined();
		expect(mockPublicFetch).not.toHaveBeenCalled();
	});
});
