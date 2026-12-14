import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';

import { ActingProvider } from '@/features/communities/ActingProvider';
import { PollCard } from '@/features/polls/components/PollCard';
import { Poll } from '@/features/polls/schema';
import { forgetViewerGender } from '@/features/polls/viewerGender';

import { leavePage, reload } from '../../helpers/reload';

jest.mock('next/link', () => {
	return function MockLink({ children, href }: { children: React.ReactNode; href: string }) {
		return <a href={href}>{children}</a>;
	};
});

jest.mock('@/contexts/LanguageContext', () => require('../../helpers/mockLanguage'));

const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => ({ replace: mockReplace, refresh: jest.fn() }) }));

jest.mock('sonner', () => {
	const toast = Object.assign(jest.fn(), { error: jest.fn(), success: jest.fn() });
	return { toast };
});

const mockTrack = jest.fn();
jest.mock('@vercel/analytics', () => ({ track: (...args: unknown[]) => mockTrack(...args) }));

const mockCastBallot = jest.fn();
const mockRetractBallot = jest.fn();
const mockGetMyBallot = jest.fn();
const mockGetPoll = jest.fn();
const mockGetResults = jest.fn();
const mockPostComment = jest.fn();
const mockGetComments = jest.fn();
const mockClosePoll = jest.fn();
const mockDeletePoll = jest.fn();
const mockGetVoters = jest.fn();
const mockBookmarkPoll = jest.fn();
const mockUnbookmarkPoll = jest.fn();
const mockReportPoll = jest.fn();
const mockLikePoll = jest.fn();
const mockUnlikePoll = jest.fn();
const mockSharePoll = jest.fn();

const mockEditProfile = jest.fn();
const mockGetMyProfile = jest.fn();

jest.mock('@/features/blocks/service', () => ({ blockUser: jest.fn() }));
jest.mock('@/lib/api/services/users', () => ({
	editProfile: (...args: any[]) => mockEditProfile(...args),
	getMyProfile: (...args: any[]) => mockGetMyProfile(...args),
}));
jest.mock('@/features/polls/service', () => ({
	closePoll: (...args: any[]) => mockClosePoll(...args),
	deletePoll: (...args: any[]) => mockDeletePoll(...args),
	castBallot: (...args: any[]) => mockCastBallot(...args),
	retractBallot: (...args: any[]) => mockRetractBallot(...args),
	getMyBallot: (...args: any[]) => mockGetMyBallot(...args),
	getPoll: (...args: any[]) => mockGetPoll(...args),
	getResults: (...args: any[]) => mockGetResults(...args),
	postComment: (...args: any[]) => mockPostComment(...args),
	getComments: (...args: any[]) => mockGetComments(...args),
	getVoters: (...args: any[]) => mockGetVoters(...args),
	bookmarkPoll: (...args: any[]) => mockBookmarkPoll(...args),
	unbookmarkPoll: (...args: any[]) => mockUnbookmarkPoll(...args),
	reportPoll: (...args: any[]) => mockReportPoll(...args),
	likePoll: (...args: any[]) => mockLikePoll(...args),
	unlikePoll: (...args: any[]) => mockUnlikePoll(...args),
	sharePoll: (...args: any[]) => mockSharePoll(...args),
}));

// Exposes the layoutId that motion would use to fly the highlight between elements
jest.mock('@/features/polls/components/BallotMotion', () => ({
	...jest.requireActual('@/features/polls/components/BallotMotion'),
	SelectionHighlight: ({ layoutId }: { layoutId: string }) => (
		<span data-testid="selection-highlight" data-layout-id={layoutId} />
	),
}));

// Marks where the card mounts the voter list, which shows nothing until an option is picked
jest.mock('@/features/polls/components/VoterList', () => {
	const actual = jest.requireActual('@/features/polls/components/VoterList');
	return {
		...actual,
		VotersDialog: (props: any) => (
			<>
				<span data-testid="voters-dialog" />
				<actual.VotersDialog {...props} />
			</>
		),
	};
});

jest.mock('@/components/auth/AuthDialog', () => ({
	AuthDialog: ({ open, onOpenChange, onAuthSuccess }: any) => {
		if (!open) return null;
		return (
			<div data-testid="auth-dialog">
				<button onClick={onAuthSuccess}>Mock Auth Success</button>
				<button onClick={() => onOpenChange(false)}>Mock Auth Cancel</button>
			</div>
		);
	},
}));

const HOUR = 3600_000;
const iso = (offset: number) => new Date(Date.now() + offset).toISOString();

/** State A: Open, sealed shape (no counts), no Ballot. */
const openPoll: Poll = {
	id: 'poll-1',
	title: 'Which day should the meetup run?',
	description: 'The day with the most votes wins.',
	active: true,
	votingActive: true,
	creatorId: 'user-1',
	creatorUsername: 'mei.lin',
	createdAt: iso(-2 * HOUR),
	startTime: iso(-2 * HOUR),
	endTime: iso(72 * HOUR),
	participantCount: 128,
	myOptionId: null,
	voterVisibility: 'owner',
	options: [
		{ id: 'opt-fri', text: 'Friday' },
		{ id: 'opt-sat', text: 'Saturday' },
		{ id: 'opt-sun', text: 'Sunday' },
	],
};

const endedPoll: Poll = {
	...openPoll,
	active: false,
	votingActive: false,
	endTime: iso(-HOUR),
	participantCount: 129,
	options: [
		{ id: 'opt-fri', text: 'Friday', votes: 38 },
		{ id: 'opt-sat', text: 'Saturday', votes: 29 },
		{ id: 'opt-sun', text: 'Sunday', votes: 62 },
	],
};

const vote = (option: string) => {
	fireEvent.click(screen.getByLabelText(option));
	fireEvent.click(screen.getByRole('button', { name: 'Vote' }));
};

/** The card's live region for cast and withdraw; the name line has a status role of its own. */
const announcement = () => {
	const region = screen.getAllByRole('status').find((el) => el.getAttribute('aria-live') === 'polite');
	if (!region) throw new Error('No polite live region for the Ballot announcement');
	return region;
};

beforeEach(() => {
	jest.clearAllMocks();
	sessionStorage.clear();
	mockCastBallot.mockResolvedValue({ ok: true });
	mockRetractBallot.mockResolvedValue({ ok: true });
	mockGetMyBallot.mockResolvedValue(null);
	mockGetPoll.mockResolvedValue(null);
	mockPostComment.mockResolvedValue({});
});

describe('PollCard state A: Open, no Ballot', () => {
	it('renders the question, description, creator and options', () => {
		render(<PollCard poll={openPoll} />);
		expect(
			screen.getByRole('heading', { name: 'Which day should the meetup run?' })
		).toBeInTheDocument();
		expect(screen.getByText('The day with the most votes wins.')).toBeInTheDocument();
		expect(screen.getAllByRole('radio')).toHaveLength(3);
	});

	it('gives the question once, as the heading, and the options a short name of their own', () => {
		render(<PollCard poll={openPoll} isPage headingLevel="h1" />);
		expect(screen.getByRole('heading', { name: 'Which day should the meetup run?' })).toBeInTheDocument();
		expect(screen.getByRole('group', { name: 'Options' })).toBeInTheDocument();
		expect(screen.getAllByText('Which day should the meetup run?')).toHaveLength(1);
	});

	it('keeps the line breaks of the description', () => {
		render(<PollCard poll={{ ...openPoll, description: 'First line\nSecond line' }} />);
		const description = screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === 'First line\nSecond line');
		expect(description).toHaveClass('whitespace-pre-line');
	});

	it('names the creator by handle, with the poll\'s short age', () => {
		render(<PollCard poll={openPoll} />);
		expect(screen.getByRole('link', { name: /@mei\.lin/ })).toHaveAttribute('href', '/mei.lin');
		expect(screen.getByText('2h')).toBeInTheDocument();
	});

	it('shows a member acting as a community account the options, which it cannot pick, and why', () => {
		const acting = { communityId: 'c1', username: 'tower', displayName: 'Tower', avatarUrl: null, role: 'EDITOR' as const };
		render(
			<ActingProvider state={{ acting, me: null, communities: [acting], stale: false }}>
				<PollCard poll={openPoll} viewerId="c1" />
			</ActingProvider>
		);
		expect(screen.getByText('Community accounts don’t vote.')).toBeInTheDocument();
		const options = screen.getAllByRole('radio');
		expect(options).toHaveLength(openPoll.options.length);
		options.forEach((option) => expect(option).toBeDisabled());
		expect(screen.queryByRole('button', { name: 'Vote' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Hide my name' })).not.toBeInTheDocument();
	});

	it('does not show the member\'s own vote once they act as a community account', () => {
		const acting = { communityId: 'c1', username: 'tower', displayName: 'Tower', avatarUrl: null, role: 'EDITOR' as const };
		const voted = { ...openPoll, myOptionId: openPoll.options[0].id };
		render(
			<ActingProvider state={{ acting, me: null, communities: [acting], stale: false }}>
				<PollCard poll={voted} viewerId="c1" />
			</ActingProvider>
		);
		screen.getAllByRole('radio').forEach((option) => expect(option).not.toBeChecked());
		expect(screen.queryByText('Voted')).not.toBeInTheDocument();
	});

	it('still says when a Scheduled poll opens while acting as a community account', () => {
		const acting = { communityId: 'c1', username: 'tower', displayName: 'Tower', avatarUrl: null, role: 'EDITOR' as const };
		const scheduled: Poll = { ...openPoll, votingActive: false, startTime: iso(HOUR) };
		render(
			<ActingProvider state={{ acting, me: null, communities: [acting], stale: false }}>
				<PollCard poll={scheduled} viewerId="c1" />
			</ActingProvider>
		);
		expect(screen.getByText(/Voting opens in/)).toBeInTheDocument();
		expect(screen.getByText('Community accounts don’t vote.')).toBeInTheDocument();
	});

	it('shows Turnout and, beside Vote, that results are revealed at the end, but no Support', () => {
		render(<PollCard poll={openPoll} />);
		expect(screen.getByText('128 voted')).toBeInTheDocument();
		expect(screen.getByText('Results are revealed when the poll ends')).toBeVisible();
		expect(screen.getByRole('button', { name: 'Pick an option' })).toBeInTheDocument();
		expect(screen.getByText(/^Sealed until /)).not.toBeVisible();
		expect(screen.queryByText(/%/)).not.toBeInTheDocument();
	});

	it('says before voting who will see the name, with Hide my name beside it', () => {
		render(<PollCard poll={{ ...openPoll, voterVisibility: 'signed-in' }} viewerId="user-voter" />);
		expect(screen.getByText('After it ends, anyone signed in sees your choice.')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Hide my name' })).toBeInTheDocument();
		expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
	});

	it('tells a voter on a community account’s “only me” poll which of its members see their choice', () => {
		render(
			<PollCard
				poll={{ ...openPoll, voterVisibility: 'owner', creatorCommunity: true, creatorDisplayName: 'Tower B' }}
				viewerId="user-voter"
			/>
		);
		expect(
			screen.getByText('After it ends, Tower B’s owners, admins and analysts see your choice.')
		).toBeInTheDocument();
	});

	it('offers no name choice to the owner of a poll only its owner sees voters of', () => {
		render(<PollCard poll={{ ...openPoll, voterVisibility: 'owner' }} viewerId={openPoll.creatorId} />);
		expect(screen.queryByRole('button', { name: 'Hide my name' })).not.toBeInTheDocument();
	});

	it('says a hidden voter is still counted once Hide my name is pressed, without casting', () => {
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		fireEvent.click(screen.getByRole('button', { name: 'Hide my name' }));
		expect(screen.getByText('You’ll be counted, but left out of the voter list.')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Show my name' })).toBeInTheDocument();
		expect(mockCastBallot).not.toHaveBeenCalled();
	});

	it('starts hidden before voting when the account votes anonymously by default', () => {
		render(<PollCard poll={openPoll} viewerId="user-voter" anonymousByDefault />);
		fireEvent.click(screen.getByRole('button', { name: 'Show my name' }));
		expect(screen.getByRole('button', { name: 'Hide my name' })).toBeInTheDocument();
		expect(mockCastBallot).not.toHaveBeenCalled();
	});

	it('greys out Hide my name while the first vote is going in', () => {
		mockCastBallot.mockReturnValue(new Promise(() => {}));
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Saturday');
		expect(screen.getByRole('button', { name: 'Hide my name' })).toHaveAttribute('aria-disabled', 'true');
	});

	it('sends the hidden name with the first vote', () => {
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		fireEvent.click(screen.getByRole('button', { name: 'Hide my name' }));
		vote('Saturday');
		expect(mockCastBallot).toHaveBeenCalledWith('poll-1', 'opt-sat', true);
	});

	it('keeps Support sealed even when the API still sends counts', () => {
		const withCounts: Poll = {
			...openPoll,
			options: openPoll.options.map((o) => ({ ...o, votes: 10 })),
		};
		render(<PollCard poll={withCounts} viewerId="user-voter" />);
		vote('Friday');
		expect(screen.queryByText(/%/)).not.toBeInTheDocument();
	});

	it('disables Vote until an option is selected', () => {
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		expect(screen.getByRole('button', { name: 'Pick an option' })).toBeDisabled();
		fireEvent.click(screen.getByLabelText('Friday'));
		expect(screen.getByRole('button', { name: 'Vote' })).toBeEnabled();
	});

	it('holds Vote above the TabBar on phones once an option is picked, and not before', () => {
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		expect(screen.getByRole('button', { name: 'Pick an option' }).closest('.follow-tabbar')).toBeNull();
		fireEvent.click(screen.getByLabelText('Friday'));
		expect(screen.getByRole('button', { name: 'Vote' }).closest('.follow-tabbar')).not.toBeNull();
	});
});

describe('PollCard state B: Open, has Ballot', () => {
	it('casts the selected option and raises Turnout', async () => {
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Saturday');

		expect(mockCastBallot).toHaveBeenCalledWith('poll-1', 'opt-sat', undefined);
		expect(screen.getByText('129 voted')).toBeInTheDocument();
		await waitFor(() => expect(screen.getByText(/^Sealed until /)).toBeInTheDocument());
		expect(screen.getByLabelText('Saturday')).toBeChecked();
		// The Seal keeps the promise now, so the line beside Vote goes
		expect(screen.getByText('Results are revealed when the poll ends')).not.toBeVisible();
	});

	it('marks the card Voted once the viewer has a Ballot, and not before', async () => {
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		expect(screen.queryByText('Voted')).not.toBeInTheDocument();
		vote('Saturday');
		expect(await screen.findByText('Voted')).toBeInTheDocument();
	});

	it('holds the Voted pill\'s room before the status chip, in reading order, and fills it on voting', async () => {
		const { container } = render(<PollCard poll={openPoll} viewerId="user-voter" />);
		const space = container.querySelector('[data-label="Voted"]');
		expect(space).toBeInTheDocument();
		vote('Saturday');
		const pill = await screen.findByText('Voted');
		expect(pill.parentElement).toBe(space?.parentElement);
		const chip = screen.getByText(/^Ends/);
		expect(chip.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
	});

	it('shows the Voted pill only where the card is wide enough for it beside the status chip', () => {
		const { container } = render(<PollCard poll={openPoll} viewerId="user-voter" />);
		const slot = container.querySelector('[data-label="Voted"]')?.parentElement;
		expect(slot).toHaveClass('hidden', '@md:grid');
	});

	it('keeps the vote and Turnout when the poll is saved after voting', async () => {
		mockBookmarkPoll.mockResolvedValue({ ok: true });
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Saturday');
		await screen.findByText('Voted');

		fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await screen.findByRole('button', { name: 'Saved' });

		expect(screen.getByLabelText('Saturday')).toBeChecked();
		expect(screen.getByText('Voted')).toBeInTheDocument();
		expect(screen.getByText('129 voted')).toBeInTheDocument();
	});

	it('shows a returning voter their choice from the status call', async () => {
		mockGetMyBallot.mockResolvedValue('opt-sun');
		const { myOptionId, ...withoutField } = openPoll;
		render(<PollCard poll={withoutField} viewerId="user-voter" />);

		await waitFor(() => expect(screen.getByLabelText(/Sunday/)).toBeChecked());
		expect(mockGetMyBallot).toHaveBeenCalledWith('poll-1');
	});

	it('uses myOptionId from the Poll without the status call', () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		expect(screen.getByLabelText(/Sunday/)).toBeChecked();
		expect(screen.getByText('Voted')).toBeInTheDocument();
		expect(mockGetMyBallot).not.toHaveBeenCalled();
	});

	it('drops the Ballot when the viewer signs out', () => {
		const { myOptionId, ...guestPoll } = openPoll;
		const { rerender } = render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		expect(screen.getByLabelText(/Sunday/)).toBeChecked();

		rerender(<PollCard poll={guestPoll} />);
		expect(screen.getByLabelText(/Sunday/)).not.toBeChecked();
		expect(screen.queryByText('Voted')).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Withdraw vote' })).not.toBeInTheDocument();
	});

	it('slides the highlight within one card but never to another card of the same poll', () => {
		const poll = { ...openPoll, myOptionId: 'opt-sun' };
		render(
			<>
				<PollCard poll={poll} viewerId="user-voter" />
				<PollCard poll={poll} viewerId="user-voter" />
			</>
		);
		const [first, second] = screen.getAllByTestId('selection-highlight');
		const firstId = first.getAttribute('data-layout-id');
		expect(firstId).not.toBe(second.getAttribute('data-layout-id'));

		fireEvent.click(screen.getAllByLabelText('Friday')[0]);
		expect(screen.getAllByTestId('selection-highlight')[0]).toHaveAttribute('data-layout-id', firstId);
	});

	it('raises the chosen option above the later ones, so the highlight slides over them', () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-fri' }} viewerId="user-voter" />);
		expect(screen.getByLabelText('Friday').closest('label')).toHaveClass('z-10');
		expect(screen.getByLabelText('Saturday').closest('label')).not.toHaveClass('z-10');
	});

	it('checks the cast option, and marks an option picked but not yet cast as selected', () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		const mark = (option: string) =>
			screen.getByLabelText(option).closest('label')!.querySelector('[data-state]')!.getAttribute('data-state');
		expect(mark('Sunday')).toBe('voted');
		fireEvent.click(screen.getByLabelText('Friday'));
		expect(mark('Friday')).toBe('selected');
		expect(mark('Sunday')).toBe('rest');
	});

	it('presses the stamp in on a pick, and draws a vote already cast still', () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		const stamp = (option: string) =>
			screen.getByLabelText(option).closest('label')!.querySelector<HTMLElement>('[data-state] > span')!;
		expect(stamp('Sunday').style.opacity).toBe('1');
		fireEvent.click(screen.getByLabelText('Friday'));
		expect(stamp('Friday').style.opacity).toBe('0');
	});

	it('keeps every option choosable after a vote is cast, with no pill on the rows', () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		expect(screen.getByLabelText('Friday')).toBeEnabled();
		expect(screen.queryByText('your vote')).not.toBeInTheDocument();
	});

	it('keeps saying who will see the choice after the vote, above the Seal', () => {
		render(
			<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun', myBallotAnonymous: false }} viewerId="user-voter" />
		);
		expect(screen.getByText(/^Sealed until /)).toBeVisible();
		expect(screen.getByText('After it ends, only the owner sees your choice.')).toBeVisible();
		expect(screen.getByRole('button', { name: 'Hide my name' })).toBeInTheDocument();
		expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Withdraw vote' })).toBeInTheDocument();
		expect(screen.queryByRole('link', { name: /Change vote/ })).not.toBeInTheDocument();
	});

	it('records a saved first vote, and a replaced one as a change', async () => {
		const { unmount } = render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Saturday');
		expect(mockTrack).not.toHaveBeenCalled();
		await waitFor(() => expect(mockTrack).toHaveBeenCalledWith('vote_cast', { change: false }));
		unmount();

		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		fireEvent.click(screen.getByLabelText(/Friday/));
		fireEvent.click(screen.getByRole('button', { name: 'Update vote' }));
		await waitFor(() => expect(mockTrack).toHaveBeenLastCalledWith('vote_cast', { change: true }));
		expect(mockTrack).toHaveBeenCalledTimes(2);
	});

	it('records no vote when the cast fails or the vote is withdrawn', async () => {
		mockCastBallot.mockResolvedValue({ ok: false, message: 'down' });
		const { unmount } = render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Saturday');
		await waitFor(() => expect(toast.error).toHaveBeenCalled());
		unmount();

		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		fireEvent.click(screen.getByRole('button', { name: 'Withdraw vote' }));
		fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Withdraw' }));
		await waitFor(() => expect(mockRetractBallot).toHaveBeenCalled());
		await act(async () => {});
		expect(mockTrack).not.toHaveBeenCalled();
	});

	it('replaces the Ballot without changing Turnout', async () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		fireEvent.click(screen.getByLabelText(/Friday/));
		fireEvent.click(screen.getByRole('button', { name: 'Update vote' }));

		expect(mockCastBallot).toHaveBeenCalledWith('poll-1', 'opt-fri');
		expect(screen.getByText('128 voted')).toBeInTheDocument();
		await waitFor(() => expect(announcement()).toHaveTextContent('Vote updated.'));
	});

	it("gives each card's radios a form of their own, so two copies on the page (as while it streams in) never uncheck each other", () => {
		const voted = { ...openPoll, myOptionId: 'opt-sun' };
		render(
			<>
				<PollCard poll={voted} viewerId="user-voter" />
				<PollCard poll={voted} viewerId="user-voter" />
			</>
		);
		// Radios group by name within one form, so each card's must have a form of its own
		const forms = screen.getAllByRole<HTMLInputElement>('radio').map((radio) => radio.form);
		expect(forms.every(Boolean)).toBe(true);
		expect(new Set(forms).size).toBe(2);
	});

	it('announces an update when the vote replaced one cast elsewhere, before the card knew of it', async () => {
		mockGetMyBallot.mockResolvedValue('opt-sun');
		render(<PollCard poll={{ ...openPoll, myOptionId: undefined }} viewerId="user-voter" />);
		fireEvent.click(screen.getByLabelText(/Friday/));
		fireEvent.click(screen.getByRole('button', { name: 'Vote' }));

		await waitFor(() => expect(announcement()).toHaveTextContent('Vote updated.'));
	});

	it('keeps the new pick when the name is hidden while replacing the vote', async () => {
		mockCastBallot.mockResolvedValue({
			ok: true,
			data: { ...openPoll, myOptionId: 'opt-sun', myBallotAnonymous: true },
		});
		render(
			<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun', myBallotAnonymous: false }} viewerId="user-voter" />
		);
		fireEvent.click(screen.getByLabelText(/Friday/));
		fireEvent.click(screen.getByRole('button', { name: 'Hide my name' }));

		expect(mockCastBallot).toHaveBeenCalledWith('poll-1', 'opt-sun', true);
		await waitFor(() => expect(screen.getByRole('button', { name: 'Update vote' })).toBeEnabled());
		expect(screen.getByLabelText(/Friday/)).toBeChecked();
		expect(screen.getByRole('button', { name: 'Show my name' })).toBeInTheDocument();
	});

	it('holds the name line in the sticky confirm row with Vote', () => {
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		fireEvent.click(screen.getByLabelText('Friday'));
		expect(screen.getByRole('button', { name: 'Hide my name' }).closest('.follow-tabbar')).not.toBeNull();
	});

	it('starts replacing the vote when another option is picked, and Cancel goes back', () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		fireEvent.click(screen.getByLabelText(/Friday/));
		expect(screen.getByText('Replaces your vote for Sunday.')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Update vote' })).toBeEnabled();
		expect(screen.getByRole('button', { name: 'Update vote' }).closest('.follow-tabbar')).not.toBeNull();

		fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(screen.getByLabelText(/Sunday/)).toBeChecked();
		expect(screen.getByRole('button', { name: 'Withdraw vote' })).toBeInTheDocument();
		expect(mockCastBallot).not.toHaveBeenCalled();
	});

	it('keeps the vote button busy, not greyed, while the Ballot is going in', async () => {
		let finish!: (value: unknown) => void;
		mockCastBallot.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Saturday');

		// The button the voter tapped is the one that shows the Ballot going in
		const voteButton = screen.getByRole('button', { name: /Vote/ });
		expect(voteButton).toHaveAttribute('aria-busy', 'true');
		expect(voteButton).not.toHaveAttribute('disabled');

		await act(async () => finish({ ok: true }));
		expect(screen.getByRole('button', { name: 'Withdraw vote' })).not.toHaveAttribute('aria-busy');
	});

	it('marks Update vote busy while a changed vote is out', () => {
		mockCastBallot.mockReturnValue(new Promise(() => {}));
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		fireEvent.click(screen.getByLabelText(/Friday/));
		fireEvent.click(screen.getByRole('button', { name: 'Update vote' }));
		expect(screen.getByRole('button', { name: /Update vote/ })).toHaveAttribute('aria-busy', 'true');
		// The option being replaced stays named while the new vote is out
		expect(screen.getByText('Replaces your vote for Sunday.')).toBeInTheDocument();
	});

	it('clears the busy state and rolls back when the vote request rejects', async () => {
		mockCastBallot.mockRejectedValue(new Error('network down'));
		const { container } = render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Saturday');
		expect(container.querySelector('[aria-busy]')).not.toBeNull();
		await waitFor(() => expect(container.querySelector('[aria-busy]')).toBeNull());
		// The vote is rolled back like any failed request
		expect(screen.getByRole('button', { name: 'Pick an option' })).toBeInTheDocument();
		expect(screen.getByText('128 voted')).toBeInTheDocument();
	});

	it('does not mark Vote busy while a withdrawal is out', async () => {
		mockRetractBallot.mockReturnValue(new Promise(() => {}));
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		fireEvent.click(screen.getByRole('button', { name: 'Withdraw vote' }));
		fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));

		const voteButton = await screen.findByRole('button', { name: 'Vote' });
		expect(voteButton).not.toHaveAttribute('aria-busy');
		expect(voteButton).toBeDisabled();
	});

	it('asks before withdrawing, then returns to state A and lowers Turnout', async () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);

		fireEvent.click(screen.getByRole('button', { name: 'Withdraw vote' }));
		const confirm = await screen.findByRole('alertdialog', { name: 'Withdraw your vote?' });
		expect(within(confirm).getByText('You won’t be counted or notified.')).toBeInTheDocument();
		await waitFor(() => expect(within(confirm).getByRole('button', { name: 'Keep' })).toHaveFocus());
		// The card keeps its Seal under the dialog, so its height doesn't change until the vote is gone
		expect(screen.getByText(/^Sealed until /)).toBeVisible();
		expect(mockRetractBallot).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));

		expect(mockRetractBallot).toHaveBeenCalledWith('poll-1');
		expect(screen.getByText('127 voted')).toBeInTheDocument();
		await waitFor(() =>
			expect(screen.getByRole('button', { name: 'Vote' })).toBeInTheDocument()
		);
		// The pill lifts off with an exit animation
		await waitFor(() => expect(screen.queryByText('Voted')).not.toBeInTheDocument());
	});

	it('hands focus to the options once the vote is withdrawn, and back to Withdraw vote when kept', async () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		const withdrawVote = screen.getByRole('button', { name: 'Withdraw vote' });
		// A pressed button takes the focus in a browser; jsdom's click doesn't move it
		const press = (button: HTMLElement) => {
			button.focus();
			fireEvent.click(button);
		};

		press(withdrawVote);
		fireEvent.click(await screen.findByRole('button', { name: 'Keep' }));
		await waitFor(() => expect(withdrawVote).toHaveFocus());

		press(withdrawVote);
		fireEvent.click(await screen.findByRole('button', { name: 'Withdraw' }));
		await waitFor(() => expect(screen.getByRole('group', { name: 'Options' })).toHaveFocus());
	});

	it('keeps one name line through the vote, with the same words', async () => {
		mockCastBallot.mockResolvedValue({
			ok: true,
			data: { ...openPoll, myOptionId: 'opt-fri', myBallotAnonymous: false },
		});
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		const line = 'After it ends, only the owner sees your choice.';
		expect(screen.getByText(line)).toBeVisible();

		vote('Friday');

		await waitFor(() => expect(announcement()).toHaveTextContent('Vote cast.'));
		expect(screen.getAllByText(line)).toHaveLength(1);
		expect(screen.getByText(line)).toBeVisible();
		expect(screen.getAllByRole('button', { name: 'Hide my name' })).toHaveLength(1);
	});

	it('lets a voter hide an existing Ballot from the voter list', async () => {
		mockCastBallot.mockResolvedValue({
			ok: true,
			data: { ...openPoll, myOptionId: 'opt-sun', myBallotAnonymous: true },
		});
		render(
			<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun', myBallotAnonymous: false }} viewerId="user-voter" />
		);
		fireEvent.click(screen.getByRole('button', { name: 'Hide my name' }));
		expect(mockCastBallot).toHaveBeenCalledWith('poll-1', 'opt-sun', true);
		expect(await screen.findByText('You’ll be counted, but left out of the voter list.')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Show my name' })).toBeInTheDocument();
	});

	it('lets a hidden voter show their name again', () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun', myBallotAnonymous: true }} viewerId="user-voter" />);
		fireEvent.click(screen.getByRole('button', { name: 'Show my name' }));
		expect(mockCastBallot).toHaveBeenCalledWith('poll-1', 'opt-sun', false);
	});

	it('says nothing about names when nobody can see voters', () => {
		render(
			<PollCard
				poll={{ ...openPoll, myOptionId: 'opt-sun', myBallotAnonymous: false, voterVisibility: 'nobody' }}
				viewerId="user-voter"
			/>
		);
		expect(screen.queryByText(/sees? your choice/)).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Hide my name' })).not.toBeInTheDocument();
	});

	it('Keep cancels the withdraw confirm', () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		fireEvent.click(screen.getByRole('button', { name: 'Withdraw vote' }));
		fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
		expect(screen.getByRole('button', { name: 'Withdraw vote' })).toBeInTheDocument();
		expect(mockRetractBallot).not.toHaveBeenCalled();
	});

	it('shows the Seal in full once the cast is saved, instead of a toast', async () => {
		mockCastBallot.mockResolvedValue({ ok: true });
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Friday');

		await waitFor(() => expect(announcement()).toHaveTextContent('Vote cast.'));
		// Said once: the live region doesn't repeat the panel
		expect(screen.getAllByText(/^Sealed until /)).toHaveLength(1);
		// Right after voting, the vote can still be withdrawn, or changed by picking another option
		expect(screen.getByRole('button', { name: 'Withdraw vote' })).toBeInTheDocument();
		expect(screen.getByText('Pick another option to change your vote.')).toBeVisible();
		expect(screen.queryByRole('button', { name: 'Update vote' })).not.toBeInTheDocument();
		expect(toast.success).not.toHaveBeenCalled();
	});

	it('keeps a vote cast here when the page refreshes, as the vote itself makes it do', async () => {
		const { rerender } = render(<PollCard poll={openPoll} viewerId="user-voter" isPage />);
		vote('Friday');
		await screen.findByRole('button', { name: 'Withdraw vote' });

		rerender(<PollCard poll={{ ...openPoll, commentCount: 1 }} viewerId="user-voter" isPage />);

		expect(screen.getByLabelText('Friday')).toBeChecked();
		expect(screen.getByRole('button', { name: 'Withdraw vote' })).toBeInTheDocument();
		expect(screen.getByText('129 voted')).toBeInTheDocument();
	});

	it('keeps a withdrawal made here when the page refreshes', async () => {
		const voted = { ...openPoll, myOptionId: 'opt-sun' };
		const { rerender } = render(<PollCard poll={voted} viewerId="user-voter" isPage />);
		fireEvent.click(screen.getByRole('button', { name: 'Withdraw vote' }));
		fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
		await screen.findByRole('button', { name: 'Vote' });

		rerender(<PollCard poll={{ ...voted, commentCount: 1 }} viewerId="user-voter" isPage />);

		expect(screen.getByLabelText('Sunday')).not.toBeChecked();
		expect(screen.getByRole('button', { name: 'Pick an option' })).toBeInTheDocument();
	});

	it('folds the Seal to a row on a later visit', () => {
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);

		expect(screen.getByText(/^Sealed until /)).toBeVisible();
		expect(announcement()).toBeEmptyDOMElement();
	});

	it('takes the Seal away and says so once a vote is withdrawn', async () => {
		mockCastBallot.mockResolvedValue({ ok: true });
		mockRetractBallot.mockResolvedValue({ ok: true });
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Friday');
		await waitFor(() => expect(announcement()).toHaveTextContent('Vote cast.'));

		fireEvent.click(screen.getByRole('button', { name: 'Withdraw vote' }));
		fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));

		await waitFor(() => expect(screen.getByText('Results are revealed when the poll ends')).toBeVisible());
		expect(screen.getByText(/^Sealed until /)).not.toBeVisible();
		await waitFor(() => expect(announcement()).toHaveTextContent('Vote withdrawn.'));
	});

	it('closes the Seal again when the cast fails', async () => {
		mockCastBallot.mockResolvedValue({ ok: false, status: 500, message: 'boom' });
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Friday');

		await waitFor(() => expect(toast.error).toHaveBeenCalled());
		await waitFor(() => expect(screen.getByText(/^Sealed until /)).not.toBeVisible());
		expect(announcement()).toBeEmptyDOMElement();
	});

	it('rolls back a failed cast', async () => {
		mockCastBallot.mockResolvedValue({ ok: false, status: 500, message: 'boom' });
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Friday');

		await waitFor(() => expect(toast.error).toHaveBeenCalled());
		expect(toast.success).not.toHaveBeenCalled();
		expect(screen.getByText('128 voted')).toBeInTheDocument();
		await waitFor(() => expect(screen.queryByText('Voted')).not.toBeInTheDocument());
	});

	it('rolls back a failed withdraw', async () => {
		mockRetractBallot.mockResolvedValue({ ok: false, status: 500, message: 'boom' });
		render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sun' }} viewerId="user-voter" />);
		fireEvent.click(screen.getByRole('button', { name: 'Withdraw vote' }));
		fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));

		await waitFor(() => expect(toast.error).toHaveBeenCalled());
		expect(screen.getByText('128 voted')).toBeInTheDocument();
		expect(screen.getByText('Voted')).toBeInTheDocument();
		expect(screen.getByLabelText(/Sunday/)).toBeChecked();
	});

	it('lets a result\'s option break anywhere, so one long word never runs under its count', async () => {
		render(<PollCard poll={endedPoll} viewerId="user-voter" />);
		await waitFor(() => expect(screen.getByText('62 votes, 48%')).toBeInTheDocument());
		for (const name of screen.getAllByText('Sunday')) expect(name).toHaveClass('wrap-anywhere');
	});

	it('shows the final percentages at once when the card loads already ended, without counting up', async () => {
		render(<PollCard poll={endedPoll} viewerId="user-voter" />);
		await waitFor(() => expect(screen.getByText('62 votes, 48%')).toBeInTheDocument());
		expect(screen.getByText('48%')).toBeInTheDocument();
		expect(screen.queryByText('0%')).not.toBeInTheDocument();
	});

	it('on vote.ended, toasts and refetches so the card flips to state D', async () => {
		mockCastBallot.mockResolvedValue({ ok: false, errorCode: 'vote.ended', message: 'ended' });
		mockGetPoll.mockResolvedValue(endedPoll);
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Friday');

		await waitFor(() => expect(screen.getByText('62 votes, 48%')).toBeInTheDocument());
		expect(toast).toHaveBeenCalledWith('This poll just ended.');
		expect(mockGetPoll).toHaveBeenCalledWith('poll-1');
		expect(screen.queryByRole('radio')).not.toBeInTheDocument();
	});
});

describe('PollCard: the end passes while it is on screen', () => {
	const MINUTE = 60_000;
	afterEach(() => jest.useRealTimers());

	it('moves to the Results on its own, with the counts and final Turnout from the API', async () => {
		jest.useFakeTimers();
		const closing: Poll = { ...openPoll, endTime: iso(2 * MINUTE), participantCount: 1 };
		// Others voted after the page loaded: the refetched copy has the final Turnout, /results the counts
		mockGetPoll.mockResolvedValue({ ...closing, participantCount: 3 });
		mockGetResults.mockResolvedValue({
			ok: true,
			data: {
				id: 'poll-1',
				totalParticipants: 3,
				options: [
					{ id: 'opt-fri', text: 'Friday', voteCount: 2 },
					{ id: 'opt-sat', text: 'Saturday', voteCount: 1 },
					{ id: 'opt-sun', text: 'Sunday', voteCount: 0 },
				],
			},
		});
		render(<PollCard poll={closing} viewerId="user-voter" />);
		expect(screen.getByRole('button', { name: 'Pick an option' })).toBeInTheDocument();
		expect(screen.getByText('Ends in 2m')).toBeInTheDocument();

		await act(async () => {
			jest.advanceTimersByTime(MINUTE);
		});
		// Still open: no counts before the end
		expect(screen.getByRole('button', { name: 'Pick an option' })).toBeInTheDocument();
		expect(mockGetResults).not.toHaveBeenCalled();

		await act(async () => {
			jest.advanceTimersByTime(MINUTE);
		});
		await waitFor(() => expect(screen.getByText('2 votes, 67%')).toBeInTheDocument());
		expect(screen.queryByRole('button', { name: 'Vote' })).not.toBeInTheDocument();
		expect(screen.queryByText('Ends in 2m')).not.toBeInTheDocument();
		expect(screen.getByText('3 voted')).toBeInTheDocument();
	});

	it('leaves a Scheduled copy as it is when its start passes: only the API says it is Open', async () => {
		jest.useFakeTimers();
		const scheduled: Poll = { ...openPoll, votingActive: false, startTime: iso(MINUTE) };
		render(<PollCard poll={scheduled} viewerId="user-voter" />);

		await act(async () => {
			jest.advanceTimersByTime(2 * MINUTE);
		});
		expect(screen.getByText(/Voting opens in/)).toBeInTheDocument();
		expect(mockGetResults).not.toHaveBeenCalled();
	});
});

describe('PollCard state C: Scheduled', () => {
	const scheduled: Poll = {
		...openPoll,
		votingActive: false,
		startTime: iso(48 * HOUR),
	};

	it('disables the options and shows when voting opens', () => {
		render(<PollCard poll={scheduled} viewerId="user-voter" />);
		screen.getAllByRole('radio').forEach((radio) => expect(radio).toBeDisabled());
		expect(screen.getByText(/Voting opens in/)).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Vote' })).not.toBeInTheDocument();
	});

	it('offers Edit and Delete poll only to the owner', () => {
		const { unmount } = render(<PollCard poll={scheduled} viewerId="user-voter" />);
		expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Delete poll' })).not.toBeInTheDocument();
		unmount();

		render(<PollCard poll={scheduled} viewerId="user-1" />);
		expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Delete poll' })).toBeInTheDocument();
		// A Scheduled Poll is Deleted, never Ended
		expect(screen.queryByRole('button', { name: 'End now' })).not.toBeInTheDocument();
	});

	it('does not offer Edit on an Open Poll, even to the owner', () => {
		render(<PollCard poll={openPoll} viewerId="user-1" />);
		expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
	});

	it('deletes after confirming, and the card leaves the list', async () => {
		mockDeletePoll.mockResolvedValue({ ok: true });
		render(<PollCard poll={scheduled} viewerId="user-1" />);

		fireEvent.click(screen.getByRole('button', { name: 'Delete poll' }));
		expect(screen.getByText(/No one is notified/)).toBeInTheDocument();
		fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete poll' }));

		await waitFor(() => expect(mockDeletePoll).toHaveBeenCalledWith('poll-1'));
		await waitFor(() => expect(screen.queryByText(scheduled.title)).not.toBeInTheDocument());
		expect(mockReplace).not.toHaveBeenCalled();
	});

	it('leaves the Poll\'s own page once it is deleted', async () => {
		mockDeletePoll.mockResolvedValue({ ok: true });
		render(<PollCard poll={scheduled} viewerId="user-1" deletedHref="/my-polls" />);
		fireEvent.click(screen.getByRole('button', { name: 'Delete poll' }));
		fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete poll' }));
		await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/my-polls'));
	});

	it('shows the API\'s reason when the delete window has passed', async () => {
		mockDeletePoll.mockResolvedValue({
			ok: false,
			errorCode: 'vote.delete.window_passed',
			message: 'Too late to delete',
		});
		render(<PollCard poll={{ ...openPoll, deletable: true }} viewerId="user-1" />);
		fireEvent.click(screen.getByRole('button', { name: 'Delete poll' }));
		fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete poll' }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Too late to delete'));
		expect(screen.getByRole('heading', { name: openPoll.title })).toBeInTheDocument();
	});
});

describe('PollCard owner of an Open Poll', () => {
	it('offers no End now on a Public Poll, which runs to its Deadline', () => {
		render(<PollCard poll={{ ...openPoll, audience: 'public', deletable: false }} viewerId="user-1" />);
		expect(screen.queryByRole('button', { name: 'End now' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Delete poll' })).not.toBeInTheDocument();
	});

	it('offers Delete within the delete window', () => {
		render(<PollCard poll={{ ...openPoll, audience: 'public', deletable: true }} viewerId="user-1" />);
		expect(screen.getByRole('button', { name: 'Delete poll' })).toBeInTheDocument();
	});

	it('ends an Unlisted Poll now and shows the results', async () => {
		mockClosePoll.mockResolvedValue({ ok: true });
		mockGetPoll.mockResolvedValue({ ...endedPoll, audience: 'unlisted' });
		render(<PollCard poll={{ ...openPoll, audience: 'unlisted' }} viewerId="user-1" />);

		fireEvent.click(screen.getByRole('button', { name: 'End now' }));
		fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'End now' }));

		await waitFor(() => expect(mockClosePoll).toHaveBeenCalledWith('poll-1'));
		await waitFor(() => expect(screen.getByText('62 votes, 48%')).toBeInTheDocument());
	});

	it('offers Invitees and End now on an Invite-only Poll', () => {
		render(<PollCard poll={{ ...openPoll, audience: 'invite-only' }} viewerId="user-1" />);
		expect(screen.getByRole('button', { name: 'Invitees' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'End now' })).toBeInTheDocument();
	});

	it('offers nothing to anyone else', () => {
		render(<PollCard poll={{ ...openPoll, audience: 'unlisted', deletable: null }} viewerId="user-voter" />);
		expect(screen.queryByRole('button', { name: 'End now' })).not.toBeInTheDocument();
	});
});

describe('PollCard Audience', () => {
	it('marks an Invite-only Poll beside its post time, and says Voter Visibility covers the Invitees', () => {
		render(
			<PollCard
				poll={{ ...openPoll, audience: 'invite-only', voterVisibility: 'signed-in' }}
				viewerId="user-voter"
			/>
		);
		expect(screen.getByText('Invite only')).toBeInTheDocument();
		expect(screen.getByText('128 voted')).toBeInTheDocument();
		expect(screen.getByText('After it ends, everyone invited sees your choice.')).toBeInTheDocument();
	});

	it('marks an Unlisted Poll beside its post time', () => {
		render(<PollCard poll={{ ...openPoll, audience: 'unlisted' }} viewerId="user-voter" />);
		expect(screen.getByText('Anyone with the link')).toBeInTheDocument();
		expect(screen.getByText('128 voted')).toBeInTheDocument();
	});

	it('says nothing for a Public Poll', () => {
		render(<PollCard poll={{ ...openPoll, audience: 'public' }} viewerId="user-voter" />);
		expect(screen.getByText('128 voted')).toBeInTheDocument();
		expect(document.body).not.toHaveTextContent(/Anyone with the link|Invite only|poll\.audience/);
	});

	it('switches to the results when the last Invitee\'s Ballot ends the Poll', async () => {
		const poll: Poll = { ...openPoll, audience: 'invite-only' };
		const ended = { ...endedPoll, audience: 'invite-only' as const, endTime: iso(-1000) };
		mockCastBallot.mockResolvedValue({ ok: true, data: ended });
		render(<PollCard poll={poll} viewerId="user-voter" />);

		fireEvent.click(screen.getByRole('radio', { name: 'Sunday' }));
		fireEvent.click(screen.getByRole('button', { name: 'Vote' }));

		await waitFor(() => expect(screen.getByText('62 votes, 48%')).toBeInTheDocument());
		// The Ballot's response already is the Ended Poll
		expect(mockGetPoll).not.toHaveBeenCalled();
	});
});

describe('PollCard state D: Ended', () => {
	it('shows each option’s vote count and Support, the winner and the viewer’s choice', () => {
		render(<PollCard poll={{ ...endedPoll, myOptionId: 'opt-sat' }} viewerId="user-voter" />);
		expect(screen.getByText('38 votes, 29%')).toBeInTheDocument();
		expect(screen.getByText('29 votes, 22%')).toBeInTheDocument();
		expect(screen.getByText('62 votes, 48%')).toBeInTheDocument();
		expect(screen.getByText('your vote')).toBeInTheDocument();
		expect(within(screen.getAllByText('Sunday').find((el) => el.closest('li'))!.closest('li')!).getByRole('img', { name: 'Elected' })).toBeInTheDocument();
		expect(screen.getAllByRole('img', { name: 'Elected' })).toHaveLength(1);
		expect(screen.queryByRole('radio')).not.toBeInTheDocument();
	});

	it('tells a viewer who voted who won, as it tells everyone else', () => {
		render(<PollCard poll={{ ...endedPoll, myOptionId: 'opt-sat' }} viewerId="user-voter" />);
		expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent?.startsWith('“Sunday” won.') === true)).toBeInTheDocument();
	});

	it('draws the viewer’s “your vote” pill still on a poll that loads ended', () => {
		render(<PollCard poll={{ ...endedPoll, myOptionId: 'opt-sat' }} viewerId="user-voter" />);
		expect(screen.getByText('your vote').style.opacity).toBe('1');
	});

	it('tells a viewer who didn’t vote who won', () => {
		render(<PollCard poll={endedPoll} viewerId="user-voter" />);
		expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent?.startsWith('“Sunday” won.') === true)).toBeInTheDocument();
		expect(screen.queryByText('your vote')).not.toBeInTheDocument();
	});

	it('sets the winning option in bold in the caption', () => {
		render(<PollCard poll={endedPoll} viewerId="user-voter" />);
		const name = within(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent?.startsWith('“Sunday” won.') === true)).getByText('Sunday');
		expect(name.tagName).toBe('STRONG');
		expect(name).toHaveClass('font-medium');
	});

	it('says one vote in the singular', () => {
		const single: Poll = {
			...endedPoll,
			participantCount: 1,
			options: endedPoll.options.map((o) => ({ ...o, votes: o.id === 'opt-fri' ? 1 : 0 })),
		};
		render(<PollCard poll={single} />);
		expect(screen.getByText('1 vote, 100%')).toBeInTheDocument();
	});

	it('names every tied option', () => {
		const tied: Poll = {
			...endedPoll,
			participantCount: 4,
			options: [
				{ id: 'a', text: 'Tabs', votes: 2 },
				{ id: 'b', text: 'Spaces', votes: 2 },
			],
		};
		render(<PollCard poll={tied} />);
		expect(screen.getByText('Tie between Tabs and Spaces')).toBeInTheDocument();
	});

	it('lets the owner open who chose an option', async () => {
		mockGetVoters.mockResolvedValue({
			ok: true,
			data: {
				items: [{ userId: 'u2', username: 'klaus', optionId: 'opt-sun', votedAt: iso(-2 * HOUR) }],
				nextCursor: null,
			},
		});
		render(<PollCard poll={endedPoll} viewerId="user-1" />);
		fireEvent.click(screen.getByRole('button', { name: /Sunday/ }));
		const dialog = await screen.findByRole('dialog');
		expect(within(dialog).getByText('62 voted')).toBeInTheDocument();
		expect(await within(dialog).findByRole('link', { name: /klaus/ })).toBeInTheDocument();
	});

	it('tells a viewer their own anonymous vote is the one left out of the voter list', async () => {
		const mine: Poll = {
			...endedPoll,
			voterVisibility: 'signed-in',
			myOptionId: 'opt-fri',
			myBallotAnonymous: true,
			options: endedPoll.options.map((o) => (o.id === 'opt-fri' ? { ...o, votes: 1 } : o)),
		};
		mockGetMyBallot.mockResolvedValue({ ok: true, data: mine });
		mockGetVoters.mockResolvedValue({ ok: true, data: { items: [], nextCursor: null } });
		render(<PollCard poll={mine} viewerId="user-voter" />);
		fireEvent.click(screen.getByRole('button', { name: /Friday/ }));
		const dialog = await screen.findByRole('dialog');
		expect(await within(dialog).findByText('You')).toBeInTheDocument();
	});

	it('counts the voters a list of everyone leaves out against the fetched participant count', async () => {
		const stale: Poll = { ...endedPoll, participantCount: 2, options: openPoll.options };
		mockGetResults.mockResolvedValue({
			ok: true,
			data: {
				totalParticipants: 5,
				options: openPoll.options.map((o, i) => ({ id: o.id, text: o.text, voteCount: i + 1 })),
			},
		});
		mockGetVoters.mockResolvedValue({
			ok: true,
			data: {
				items: [
					{ userId: 'u2', username: 'klaus', optionId: null, votedAt: iso(-2 * HOUR) },
					{ userId: 'u3', username: 'mei', optionId: null, votedAt: iso(-2 * HOUR) },
				],
				nextCursor: null,
			},
		});
		render(<PollCard poll={stale} viewerId="user-1" />);
		fireEvent.click(await screen.findByRole('button', { name: /Sunday/ }));
		const dialog = await screen.findByRole('dialog');
		expect(await within(dialog).findByText('3 other voters')).toBeInTheDocument();
	});

	it('keeps options plain when Voter Visibility hides voters from the viewer', () => {
		render(<PollCard poll={endedPoll} viewerId="user-voter" />);
		expect(screen.queryByRole('button', { name: /Sunday/ })).not.toBeInTheDocument();
	});

	it('keeps options plain for an editor acting as the community account that owns the poll', () => {
		const acting = { communityId: 'user-1', username: 'tower', displayName: 'Tower', avatarUrl: null, role: 'EDITOR' as const };
		render(
			<ActingProvider state={{ acting, me: null, communities: [acting], stale: false }}>
				<PollCard poll={{ ...endedPoll, creatorCommunity: true }} viewerId="user-1" />
			</ActingProvider>
		);
		expect(screen.queryByRole('button', { name: /Sunday/ })).not.toBeInTheDocument();
	});

	it('says when no votes were cast', () => {
		const empty: Poll = {
			...endedPoll,
			participantCount: 0,
			options: endedPoll.options.map((o) => ({ ...o, votes: 0 })),
		};
		render(<PollCard poll={empty} />);
		expect(screen.getByText('No votes were cast')).toBeInTheDocument();
	});

	it('loads results when the Poll comes without counts', async () => {
		mockGetResults.mockResolvedValue({
			ok: true,
			data: {
				id: 'poll-1',
				totalParticipants: 2,
				options: [
					{ id: 'opt-fri', text: 'Friday', voteCount: 2 },
					{ id: 'opt-sat', text: 'Saturday', voteCount: 0 },
					{ id: 'opt-sun', text: 'Sunday', voteCount: 0 },
				],
			},
		});
		const { participantCount, ...sealedEnded } = { ...endedPoll, options: openPoll.options };
		render(<PollCard poll={sealedEnded} />);

		await waitFor(() => expect(screen.getByText('2 votes, 100%')).toBeInTheDocument());
		expect(mockGetResults).toHaveBeenCalledWith('poll-1');
	});

	it('refetches the Poll when results are still sealed, then stops loading', async () => {
		mockGetResults.mockResolvedValue({ ok: false, status: 403, message: 'sealed' });
		render(<PollCard poll={{ ...endedPoll, options: openPoll.options }} />);
		await waitFor(() => expect(mockGetPoll).toHaveBeenCalledWith('poll-1'));
		expect(await screen.findByText("Couldn’t load the results.")).toBeInTheDocument();
	});
	it('says the results couldn’t load when the request itself fails', async () => {
		mockGetResults.mockRejectedValue(new Error('network'));
		const { participantCount, ...sealedEnded } = { ...endedPoll, options: openPoll.options };
		render(<PollCard poll={sealedEnded} />);
		expect(await screen.findByText('Couldn’t load the results.')).toBeInTheDocument();
	});
});

describe('PollCard: Ended but sealed until revealAt', () => {
	const sealedPoll: Poll = {
		...endedPoll,
		revealAt: iso(24 * HOUR),
		options: openPoll.options,
	};

	it('shows the Seal with the reveal date and the Turnout, and never asks for the results', async () => {
		render(<PollCard poll={sealedPoll} viewerId="user-1" />);
		expect(await screen.findByText(/^Results are revealed on .+/)).toBeInTheDocument();
		expect(screen.getByText('129 voted')).toBeInTheDocument();
		expect(screen.queryByRole('img', { name: 'Elected' })).not.toBeInTheDocument();
		expect(screen.queryByRole('radio')).not.toBeInTheDocument();
		expect(mockGetResults).not.toHaveBeenCalled();
	});

	it('keeps the voter list from the owner of an owner-only Poll until the reveal', () => {
		render(<PollCard poll={{ ...sealedPoll, voterVisibility: 'owner' }} viewerId="user-1" />);
		expect(screen.queryByTestId('voters-dialog')).not.toBeInTheDocument();
	});

	it('at revealAt, fetches the results once without refetching the Poll', async () => {
		jest.useFakeTimers();
		try {
			mockGetResults.mockResolvedValue({
				ok: true,
				data: {
					id: 'poll-1',
					totalParticipants: 129,
					options: [
						{ id: 'opt-fri', text: 'Friday', voteCount: 38 },
						{ id: 'opt-sat', text: 'Saturday', voteCount: 29 },
						{ id: 'opt-sun', text: 'Sunday', voteCount: 62 },
					],
				},
			});
			render(<PollCard poll={{ ...sealedPoll, revealAt: iso(60_000), voterVisibility: 'owner' }} viewerId="user-1" />);
			expect(screen.getByText(/^Results are revealed on/)).toBeInTheDocument();

			await act(async () => {
				jest.advanceTimersByTime(60_000);
			});
			await waitFor(() => expect(screen.getByText('62 votes, 48%')).toBeInTheDocument());
			expect(mockGetResults).toHaveBeenCalledTimes(1);
			expect(mockGetPoll).not.toHaveBeenCalled();
			// Revealed: the owner may now open who chose an option
			expect(screen.getByTestId('voters-dialog')).toBeInTheDocument();
			expect(screen.getByRole('button', { name: /Sunday/ })).toBeInTheDocument();
		} finally {
			jest.useRealTimers();
		}
	});
});

describe('PollCard signed-out visitor', () => {
	it('opens sign-in on Vote, then casts the chosen option', async () => {
		render(<PollCard poll={openPoll} />);
		vote('Sunday');

		expect(screen.getByTestId('auth-dialog')).toBeInTheDocument();
		expect(mockCastBallot).not.toHaveBeenCalled();

		await act(async () => {
			fireEvent.click(screen.getByText('Mock Auth Success'));
		});

		expect(mockCastBallot).toHaveBeenCalledWith('poll-1', 'opt-sun', undefined);
		expect(screen.queryByTestId('auth-dialog')).not.toBeInTheDocument();
	});

	it('after a reload mid sign-in, picks the held option again and reopens sign-in, then casts it', async () => {
		const { unmount } = render(<PollCard poll={openPoll} />);
		vote('Sunday');
		await reload(unmount);

		render(<PollCard poll={openPoll} />);
		expect(screen.getByLabelText(/Sunday/)).toBeChecked();
		expect(screen.getByTestId('auth-dialog')).toBeInTheDocument();
		await act(async () => {
			fireEvent.click(screen.getByText('Mock Auth Success'));
		});
		expect(mockCastBallot).toHaveBeenCalledWith('poll-1', 'opt-sun', undefined);
	});

	it('casts a held vote once, not again on the next reload', async () => {
		const first = render(<PollCard poll={openPoll} />);
		vote('Sunday');
		await act(async () => {
			fireEvent.click(screen.getByText('Mock Auth Success'));
		});
		await reload(first.unmount);

		render(<PollCard poll={openPoll} />);
		expect(screen.queryByTestId('auth-dialog')).not.toBeInTheDocument();
		expect(mockCastBallot).toHaveBeenCalledTimes(1);
	});

	it('lets a held vote go when sign-in is cancelled', async () => {
		const { unmount } = render(<PollCard poll={openPoll} />);
		vote('Sunday');
		fireEvent.click(screen.getByText('Mock Auth Cancel'));
		await reload(unmount);

		render(<PollCard poll={openPoll} />);
		expect(screen.queryByTestId('auth-dialog')).not.toBeInTheDocument();
		expect(screen.getByLabelText(/Sunday/)).not.toBeChecked();
	});

	it('holds a vote for its own poll only', async () => {
		const { unmount } = render(<PollCard poll={openPoll} />);
		vote('Sunday');
		await reload(unmount);

		render(<PollCard poll={{ ...openPoll, id: 'poll-2' }} />);
		expect(screen.queryByTestId('auth-dialog')).not.toBeInTheDocument();
	});

	it('lets a held vote go when the guest leaves the page mid sign-in', async () => {
		const { unmount } = render(<PollCard poll={openPoll} />);
		vote('Sunday');
		await leavePage(unmount);

		render(<PollCard poll={openPoll} />);
		expect(screen.queryByTestId('auth-dialog')).not.toBeInTheDocument();
		expect(screen.getByLabelText(/Sunday/)).not.toBeChecked();
	});

	it('gives someone who signed in another way the held pick to confirm, and casts nothing', async () => {
		const { unmount } = render(<PollCard poll={openPoll} />);
		vote('Sunday');
		await reload(unmount);

		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		expect(screen.getByLabelText(/Sunday/)).toBeChecked();
		expect(screen.queryByTestId('auth-dialog')).not.toBeInTheDocument();
		expect(mockCastBallot).not.toHaveBeenCalled();
	});

	it('lets a held vote go when the viewer already voted another way, so it never comes back', async () => {
		const first = render(<PollCard poll={openPoll} />);
		vote('Sunday');
		await reload(first.unmount);

		const second = render(<PollCard poll={{ ...openPoll, myOptionId: 'opt-sat' }} viewerId="user-voter" />);
		await reload(second.unmount);

		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		expect(screen.getByLabelText(/Sunday/)).not.toBeChecked();
		expect(mockCastBallot).not.toHaveBeenCalled();
	});

	it('lets a held vote go 15 minutes after the tap, however often the page reloads', async () => {
		const start = Date.now();
		const now = jest.spyOn(Date, 'now').mockReturnValue(start);
		const first = render(<PollCard poll={openPoll} />);
		vote('Sunday');
		await reload(first.unmount);

		now.mockReturnValue(start + 10 * 60_000);
		const second = render(<PollCard poll={openPoll} />);
		expect(screen.getByTestId('auth-dialog')).toBeInTheDocument();
		await reload(second.unmount);

		now.mockReturnValue(start + 16 * 60_000);
		render(<PollCard poll={openPoll} />);
		expect(screen.queryByTestId('auth-dialog')).not.toBeInTheDocument();
		now.mockRestore();
	});

	it('after sign-in, counts Turnout against a Ballot cast elsewhere and keeps the new vote', async () => {
		let answerLookup: (optionId: string) => void = () => {};
		mockGetMyBallot.mockReturnValue(new Promise((resolve) => (answerLookup = resolve)));
		const { myOptionId, ...withoutField } = openPoll;
		render(<PollCard poll={withoutField} />);
		vote('Sunday');
		await act(async () => {
			fireEvent.click(screen.getByText('Mock Auth Success'));
		});

		// The viewer had already voted Friday on another device
		await act(async () => answerLookup('opt-fri'));

		await waitFor(() => expect(mockCastBallot).toHaveBeenCalledWith('poll-1', 'opt-sun', undefined));
		expect(screen.getByText('128 voted')).toBeInTheDocument();
		expect(screen.getByLabelText(/Sunday/)).toBeChecked();
	});

	it('does not open sign-in for a signed-in voter', () => {
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		vote('Sunday');
		expect(screen.queryByTestId('auth-dialog')).not.toBeInTheDocument();
	});

	it('links the title to the poll page from a list, but not on the page itself', () => {
		const { unmount } = render(<PollCard poll={openPoll} />);
		expect(screen.getByRole('link', { name: openPoll.title })).toHaveAttribute('href', '/poll/poll-1');
		unmount();

		render(<PollCard poll={openPoll} headingLevel="h1" isPage />);
		expect(screen.queryByRole('link', { name: openPoll.title })).not.toBeInTheDocument();
		expect(screen.getByRole('heading', { level: 1, name: openPoll.title })).toBeInTheDocument();
	});

	it('saves a poll at once and puts it back when the request fails', async () => {
		mockBookmarkPoll.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, message: 'x' });
		mockUnbookmarkPoll.mockResolvedValue({ ok: false, message: 'x' });
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(await screen.findByRole('button', { name: 'Saved' })).toHaveAttribute('aria-pressed', 'true');
		expect(mockBookmarkPoll).toHaveBeenCalledWith('poll-1');

		fireEvent.click(screen.getByRole('button', { name: 'Saved' }));
		await waitFor(() => expect(toast.error).toHaveBeenCalled());
		expect(screen.getByRole('button', { name: 'Saved' })).toBeInTheDocument();
		expect(mockUnbookmarkPoll).toHaveBeenCalledWith('poll-1');
	});

	it('likes a poll at once, counts it, and takes it back when the request fails', async () => {
		mockLikePoll.mockResolvedValueOnce({ ok: true });
		mockUnlikePoll.mockResolvedValue({ ok: false, message: 'x' });
		render(<PollCard poll={{ ...openPoll, likeCount: 2, likedByMe: false }} viewerId="user-voter" />);
		fireEvent.click(screen.getByRole('button', { name: 'Like' }));
		const liked = await screen.findByRole('button', { name: 'Liked' });
		expect(liked).toHaveAttribute('aria-pressed', 'true');
		expect(liked).toHaveTextContent('3');
		expect(mockLikePoll).toHaveBeenCalledWith('poll-1');
		await act(async () => {});

		fireEvent.click(liked);
		await waitFor(() => expect(toast.error).toHaveBeenCalled());
		expect(screen.getByRole('button', { name: 'Liked' })).toHaveTextContent('3');
		expect(mockUnlikePoll).toHaveBeenCalledWith('poll-1');
	});

	it('asks a guest to sign in before liking', () => {
		render(<PollCard poll={openPoll} />);
		fireEvent.click(screen.getByRole('button', { name: 'Like' }));
		expect(screen.getByTestId('auth-dialog')).toBeInTheDocument();
		expect(mockLikePoll).not.toHaveBeenCalled();
	});

	it('asks a guest to sign in before saving', () => {
		render(<PollCard poll={openPoll} />);
		fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(screen.getByTestId('auth-dialog')).toBeInTheDocument();
		expect(mockBookmarkPoll).not.toHaveBeenCalled();
	});

	const openMenu = async () => {
		fireEvent.click(screen.getByRole('button', { name: 'More options' }));
		return (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
	};

	it('offers the QR code to everyone, and Report to everyone but the owner', async () => {
		const { unmount } = render(<PollCard poll={openPoll} viewerId="user-1" />);
		expect(await openMenu()).toEqual(['Show QR code']);
		unmount();
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		expect(await openMenu()).toEqual(['Show QR code', 'Report poll']);
	});

	it("shows the poll's QR code with its title and a way to copy the link", async () => {
		mockSharePoll.mockResolvedValue({ ok: true, data: 1 });
		const writeText = jest.fn().mockResolvedValue(undefined);
		Object.assign(navigator, { clipboard: { writeText } });
		render(<PollCard poll={openPoll} />);
		await openMenu();
		fireEvent.click(screen.getByRole('menuitem', { name: 'Show QR code' }));

		const dialog = await screen.findByRole('dialog', { name: openPoll.title });
		expect(mockTrack.mock.calls).toEqual([['poll_shared', { channel: 'QR' }]]);
		expect(within(dialog).getByRole('img', { name: 'QR code for this poll’s link' })).toBeInTheDocument();
		fireEvent.click(within(dialog).getByRole('button', { name: 'Copy link' }));
		await waitFor(() => expect(toast).toHaveBeenCalledWith('Link copied'));
		expect(writeText).toHaveBeenCalledWith(`http://localhost/poll/${openPoll.id}`);
		expect(mockSharePoll).toHaveBeenCalledWith(openPoll.id, 'COPY_LINK');
		expect(mockTrack).toHaveBeenLastCalledWith('poll_shared', { channel: 'COPY_LINK' });
	});

	it('records a share from the native sheet once it is sent, not when it is dismissed', async () => {
		mockSharePoll.mockResolvedValue({ ok: true, data: 1 });
		const share = jest.fn().mockRejectedValueOnce(new DOMException('dismissed', 'AbortError')).mockResolvedValue(undefined);
		Object.assign(navigator, { share });
		render(<PollCard poll={openPoll} />);

		fireEvent.click(screen.getByRole('button', { name: 'Share' }));
		await act(async () => {});
		expect(mockTrack).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole('button', { name: 'Share' }));
		await waitFor(() => expect(mockTrack.mock.calls).toEqual([['poll_shared', { channel: 'NATIVE' }]]));
		Reflect.deleteProperty(navigator, 'share');
	});

	it('leads Comments down to the discussion on the poll page', () => {
		render(<PollCard poll={{ ...openPoll, commentCount: 3 }} isPage />);
		expect(screen.getByRole('link', { name: '3 comments' })).toHaveAttribute('href', '#discussion');
		expect(mockGetComments).not.toHaveBeenCalled();
	});

	it('shows the comment count alone on phones, still naming the link in full', () => {
		render(<PollCard poll={{ ...openPoll, commentCount: 3 }} />);
		const link = screen.getByRole('link', { name: '3 comments' });
		expect(within(link).getByText('3')).toHaveClass('md:hidden');
		expect(within(link).getByText('3')).toHaveAttribute('aria-hidden');
		expect(within(link).getByText('3 comments')).toHaveClass('max-md:hidden');
	});

	it('leads from a feed card to the poll page discussion instead of unfolding it', () => {
		render(<PollCard poll={{ ...openPoll, commentCount: 3 }} />);
		const link = screen.getByRole('link', { name: '3 comments' });
		expect(link).toHaveAttribute('href', '/poll/poll-1#discussion');
		expect(mockGetComments).not.toHaveBeenCalled();
		expect(screen.queryByPlaceholderText('Why did you vote the way you did?')).not.toBeInTheDocument();
	});

	it('shows the comment count from a refreshed poll, as after posting on the poll page', () => {
		const { rerender } = render(<PollCard poll={{ ...openPoll, commentCount: 0 }} isPage />);
		rerender(<PollCard poll={{ ...openPoll, commentCount: 1 }} isPage />);
		expect(screen.getByRole('link', { name: '1 comment' })).toBeInTheDocument();
	});

});

describe('PollCard: a poll with voting conditions below the minimum Turnout', () => {
	const conditions = { genders: ['FEMALE' as const] };
	const hidden = (poll: Poll): Poll => ({ ...poll, eligibility: conditions, participantCount: undefined, totalVotes: undefined });

	it('says fewer than 10 votes instead of a count while it is Open', () => {
		render(<PollCard poll={hidden(openPoll)} viewerId="user-voter" />);
		expect(screen.getByText('Fewer than 10 votes')).toBeInTheDocument();
	});

	it('says no result will be shown once it Ended, without asking for one', () => {
		const ended = hidden({ ...endedPoll, options: endedPoll.options.map(({ id, text }) => ({ id, text })) });
		render(<PollCard poll={ended} viewerId="user-voter" />);
		expect(screen.getByText('Not enough people voted to show a result.')).toBeInTheDocument();
		expect(mockGetResults).not.toHaveBeenCalled();
	});
});

describe('PollCard: voting conditions label', () => {
	it('names who can vote after the post time, for screen readers too', () => {
		render(<PollCard poll={{ ...openPoll, eligibility: { genders: ['MALE'] } }} viewerId="user-voter" />);
		expect(screen.getByText('Who can vote: Men')).toHaveClass('sr-only');
		expect(screen.getByText('Men')).toBeInTheDocument();
	});

	it('shows none on a poll anyone can vote in', () => {
		render(<PollCard poll={openPoll} viewerId="user-voter" />);
		expect(screen.queryByText(/^Who can vote:/)).not.toBeInTheDocument();
	});
});

describe('PollCard: voting by voting conditions', () => {
	const womenYoung = { genders: ['FEMALE' as const], ageBands: ['18-29' as const] };
	const conditioned: Poll = { ...openPoll, voterVisibility: 'nobody', eligibility: womenYoung, myEligibility: 'ELIGIBLE' };

	const refusedIncomplete = { ok: false, errorCode: 'vote.ballot.profile_incomplete', message: '' };

	beforeEach(() => {
		forgetViewerGender();
		mockEditProfile.mockResolvedValue({ ok: true });
		mockGetMyProfile.mockResolvedValue({ gender: 'MALE' });
	});

	it('tells an eligible voter that voting shows they are in the group', () => {
		render(<PollCard poll={conditioned} viewerId="user-voter" />);
		expect(screen.getByText('Voting shows you’re in this group.')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Pick an option' })).toBeInTheDocument();
	});

	it('says who the poll is for, with options shown but not selectable, when not eligible', () => {
		render(<PollCard poll={{ ...conditioned, myEligibility: 'NOT_ELIGIBLE' }} viewerId="user-voter" />);
		expect(
			screen.getByText('This poll is for women aged 18–29. You can still bookmark it and see the result.')
		).toBeInTheDocument();
		expect(screen.getByRole('group', { name: 'Options' })).toBeDisabled();
		expect(screen.queryByRole('button', { name: /Vote|Pick an option/ })).not.toBeInTheDocument();
	});

	it('names an undisclosed gender as the reason, without a prompt to change it', async () => {
		mockGetMyProfile.mockResolvedValue({ gender: 'UNDISCLOSED' });
		render(<PollCard poll={{ ...conditioned, myEligibility: 'NOT_ELIGIBLE' }} viewerId="user-voter" />);
		expect(
			await screen.findByText(
				'This poll is for women aged 18–29. You chose not to share your gender. You can still bookmark it and see the result.'
			)
		).toBeInTheDocument();
	});

	it('asks for only what the API says is missing, and saves then casts on Save and vote', async () => {
		const incomplete: Poll = { ...conditioned, myEligibility: 'PROFILE_INCOMPLETE', myEligibilityMissing: ['CONSENT', 'GENDER'] };
		mockCastBallot.mockResolvedValueOnce(refusedIncomplete);
		mockGetPoll.mockResolvedValue(incomplete);
		render(<PollCard poll={incomplete} viewerId="user-voter" />);
		await act(async () => vote('Sunday'));
		expect(screen.getByRole('dialog', { name: 'Check that you can vote' })).toBeInTheDocument();
		expect(
			screen.getByText('This poll is for women aged 18–29. To check, we use the gender and birthday in your profile.')
		).toBeInTheDocument();
		expect(screen.queryByLabelText('Birthday')).not.toBeInTheDocument();
		// The Privacy Policy opens apart, so the pick waiting here survives
		expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('target', '_blank');

		// Nothing filled in: each missing piece says so, and nothing is saved
		await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save and vote' })));
		expect(screen.getByText('Turn this on to vote in this poll.')).toBeInTheDocument();
		expect(screen.getByText('Pick your gender.')).toBeInTheDocument();
		expect(mockEditProfile).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole('button', { name: 'Female' }));
		fireEvent.click(screen.getByRole('switch', { name: 'Use my profile to check voting conditions' }));
		await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save and vote' })));

		expect(mockEditProfile).toHaveBeenCalledWith({ eligibilityConsent: true, gender: 'FEMALE', birthday: undefined });
		expect(mockCastBallot).toHaveBeenCalledTimes(2);
		expect(mockCastBallot.mock.calls[1].slice(0, 2)).toEqual(['poll-1', 'opt-sun']);
		expect(screen.queryByRole('dialog', { name: 'Check that you can vote' })).not.toBeInTheDocument();
	});

	it('casts without the sheet when this copy is stale and the profile was completed meanwhile', async () => {
		render(
			<PollCard poll={{ ...conditioned, myEligibility: 'PROFILE_INCOMPLETE', myEligibilityMissing: ['CONSENT'] }} viewerId="user-voter" />
		);
		await act(async () => vote('Sunday'));
		expect(mockCastBallot).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole('dialog', { name: 'Check that you can vote' })).not.toBeInTheDocument();
	});

	it('closes the sheet on Cancel without saving or casting again, and keeps the pick', async () => {
		const incomplete: Poll = { ...conditioned, myEligibility: 'PROFILE_INCOMPLETE', myEligibilityMissing: ['BIRTHDAY'] };
		mockCastBallot.mockResolvedValueOnce(refusedIncomplete);
		mockGetPoll.mockResolvedValue(incomplete);
		render(<PollCard poll={incomplete} viewerId="user-voter" />);
		await act(async () => vote('Sunday'));
		await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })));
		expect(mockEditProfile).not.toHaveBeenCalled();
		expect(mockCastBallot).toHaveBeenCalledTimes(1);
		expect(screen.getByLabelText(/Sunday/)).toBeChecked();
	});

	it('after sign-in, a cast refused for a missing profile reloads the poll and opens the sheet with the pick', async () => {
		mockCastBallot.mockResolvedValueOnce({ ok: false, errorCode: 'vote.ballot.profile_incomplete', message: '' });
		mockGetPoll.mockResolvedValue({ ...conditioned, myEligibility: 'PROFILE_INCOMPLETE', myEligibilityMissing: ['BIRTHDAY'] });
		render(<PollCard poll={{ ...conditioned, myEligibility: null }} />);
		vote('Sunday');
		await act(async () => fireEvent.click(screen.getByText('Mock Auth Success')));

		expect(mockGetPoll).toHaveBeenCalledWith('poll-1');
		expect(screen.getByRole('dialog', { name: 'Check that you can vote' })).toBeInTheDocument();
		expect(screen.getByLabelText('Birthday')).toBeInTheDocument();
		expect(screen.getByLabelText(/Sunday/)).toBeChecked();
	});

	it('after sign-in, a cast refused as not eligible shows the sentence instead of a failure', async () => {
		mockCastBallot.mockResolvedValueOnce({ ok: false, errorCode: 'vote.ballot.not_eligible', message: '' });
		mockGetPoll.mockResolvedValue({ ...conditioned, myEligibility: 'NOT_ELIGIBLE' });
		render(<PollCard poll={{ ...conditioned, myEligibility: null }} />);
		vote('Sunday');
		await act(async () => fireEvent.click(screen.getByText('Mock Auth Success')));

		expect(screen.getByText(/^This poll is for women aged 18–29\./)).toBeInTheDocument();
		expect(toast.error).not.toHaveBeenCalled();
	});
});
