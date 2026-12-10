import { PollSchema } from '@/features/polls/schema';

const apiPoll = {
	id: 'poll-1',
	title: 'Best night for the meetup?',
	active: true,
	votingActive: true,
	creatorId: 'user-1',
	creatorUsername: 'mei.lin',
	createdAt: '2026-12-10T08:00:00Z',
	startTime: '2026-12-10T08:00:00Z',
	endTime: '2026-12-13T08:00:00Z',
	options: [
		{ id: 'opt-a', text: 'Friday', votes: null },
		{ id: 'opt-b', text: 'Saturday', votes: null },
	],
};

describe('PollSchema', () => {
	it('reads a Poll with voting conditions whose Turnout is hidden', () => {
		const poll = PollSchema.parse({
			...apiPoll,
			participantCount: null,
			totalVotes: null,
			eligibility: { genders: ['FEMALE'], ageBands: ['18-29', '30-39'] },
			myEligibility: 'PROFILE_INCOMPLETE',
			myEligibilityMissing: ['CONSENT', 'BIRTHDAY'],
		});
		expect(poll.participantCount).toBeUndefined();
		expect(poll.eligibility).toEqual({ genders: ['FEMALE'], ageBands: ['18-29', '30-39'] });
		expect(poll.myEligibilityMissing).toEqual(['CONSENT', 'BIRTHDAY']);
	});

	it('reads a Poll without conditions as before', () => {
		const poll = PollSchema.parse({ ...apiPoll, participantCount: 12, eligibility: null, myEligibility: null, myEligibilityMissing: [] });
		expect(poll.participantCount).toBe(12);
		expect(poll.eligibility).toBeNull();
	});
});
