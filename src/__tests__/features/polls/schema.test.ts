import { PollSchema } from '@/features/polls/schema';

const base = {
	id: 'p1',
	title: 'Tea or coffee?',
	active: true,
	votingActive: true,
	creatorId: 'u1',
	creatorUsername: 'ann',
	createdAt: '2026-12-01T00:00:00Z',
	startTime: '2026-12-01T00:00:00Z',
	endTime: '2026-12-20T00:00:00Z',
	options: [{ id: 'o1', text: 'Tea', votes: null }],
};

describe('PollSchema', () => {
	it('shouldReadNullCountsAsUndefinedWhenBelowMinimumTurnout', () => {
		const poll = PollSchema.parse({ ...base, participantCount: null, totalVotes: null });
		expect(poll.participantCount).toBeUndefined();
		expect(poll.totalVotes).toBeUndefined();
		expect(poll.options[0].votes).toBeUndefined();
	});

	it('shouldKeepCountsWhenPresent', () => {
		const poll = PollSchema.parse({ ...base, participantCount: 12, totalVotes: 12 });
		expect(poll.participantCount).toBe(12);
		expect(poll.totalVotes).toBe(12);
	});
});
