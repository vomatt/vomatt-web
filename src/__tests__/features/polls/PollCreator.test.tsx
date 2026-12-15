import { act, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import type { ReactElement } from 'react';

import { MotionProvider } from '@/components/MotionProvider';
import { ActingProvider } from '@/features/communities/ActingProvider';
import { PollCreator } from '@/features/polls/components/PollCreator';
import { toDateTimeInput } from '@/features/polls/components/PollCreator/formSchema';
import { listDrafts, saveDraft } from '@/features/polls/drafts';
import { Poll } from '@/features/polls/schema';
import { createPoll, updatePoll } from '@/features/polls/service';

jest.mock('@/contexts/LanguageContext', () => require('../../helpers/mockLanguage'));
// jsdom has no layout for Reorder to measure, so a button stands in for a drag past the next option
jest.mock('motion/react', () => {
	const actual = jest.requireActual('motion/react');
	const { createElement } = jest.requireActual('react');
	return {
		...actual,
		Reorder: {
			Group: ({ values, onReorder, children, className }: any) =>
				createElement(
					'div',
					{ className },
					createElement('button', { type: 'button', onClick: () => onReorder([values[1], values[0], ...values.slice(2)]) }, 'Drag option 1 down'),
					children
				),
			Item: ({ children, onDragStart }: any) => createElement('div', { onDragStart }, children),
		},
	};
});
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => ({ push: mockPush }) }));
jest.mock('sonner', () => ({ toast: Object.assign(jest.fn(), { error: jest.fn() }) }));
jest.mock('@/features/polls/service', () => ({
	createPoll: jest.fn(),
	updatePoll: jest.fn(),
}));
const mockSearchUsers = jest.fn();
jest.mock('@/lib/api/services/users', () => ({
	searchUsers: (...args: unknown[]) => mockSearchUsers(...args),
}));
const mockGetGroups = jest.fn();
jest.mock('@/features/groups/service', () => ({ getGroups: () => mockGetGroups() }));

// Render as the app does, so steps and sections that leave are removed; skip the durations
MotionGlobalConfig.skipAnimations = true;
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MotionProvider });

const mockCreatePoll = createPoll as jest.Mock;
const mockTrack = jest.fn();
jest.mock('@vercel/analytics', () => ({ track: (...args: unknown[]) => mockTrack(...args) }));
const mockUpdatePoll = updatePoll as jest.Mock;

const TRIGGER = <button>Create Poll</button>;
const QUESTION = 'Your question';
const END = 'Ends';

async function openDialog() {
	fireEvent.click(screen.getByText('Create Poll'));
	await screen.findByLabelText(QUESTION);
}

const review = () => fireEvent.click(screen.getByRole('button', { name: 'Review' }));
const publish = () => fireEvent.click(screen.getByRole('button', { name: 'Publish poll' }));
const pill = (name: string) => screen.getByRole('button', { name });
const custom = () => fireEvent.click(pill('Custom'));

/** Fills the question and two options on the write screen. */
function fillPoll(title = 'Which is best?') {
	fireEvent.change(screen.getByLabelText(QUESTION), { target: { value: title } });
	fireEvent.change(screen.getByLabelText('Option 1'), { target: { value: 'Option A' } });
	fireEvent.change(screen.getByLabelText('Option 2'), { target: { value: 'Option B' } });
}

async function toReview() {
	review();
	await screen.findByText('How voters will see it');
}

beforeEach(() => {
	jest.clearAllMocks();
	localStorage.clear();
	// Drafts are cached per change; tell the store storage was cleared
	window.dispatchEvent(new StorageEvent('storage', { key: null }));
	mockCreatePoll.mockResolvedValue({ ok: true, data: {} });
	mockUpdatePoll.mockResolvedValue({ ok: true, data: {} });
	mockGetGroups.mockResolvedValue({
		ok: true,
		data: [{ id: 'g1', name: 'Book club', memberCount: 3, createdAt: '2026-10-09T15:20:31+08:00' }],
	});
	mockSearchUsers.mockResolvedValue({
		items: [{ id: 'u1', username: 'bob', displayName: 'Bob', avatarUrl: null }],
		nextCursor: null,
	});
});

describe('PollCreator', () => {
	// ── Write ─────────────────────────────────────────────────────────────────

	it('opens with the question and the options on one screen', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		expect(screen.getByText('New poll')).toBeInTheDocument();
		expect(screen.getByLabelText('Option 1')).toBeInTheDocument();
		expect(screen.getByLabelText('Option 2')).toBeInTheDocument();
	});

	it('opens with the cursor in the question', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		await waitFor(() => expect(screen.getByLabelText(QUESTION)).toHaveFocus());
	});

	it('counts the title against the 200 limit', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		const title = screen.getByLabelText(QUESTION);
		expect(title).toHaveAttribute('maxLength', '200');
		fireEvent.change(title, { target: { value: 'Which day should the Taipei meetup run?' } });
		expect(screen.getByText('39/200')).toBeInTheDocument();
	});

	it('counts an option against the 200 limit once it nears it', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		const option = screen.getByLabelText('Option 1');
		expect(option).toHaveAttribute('maxLength', '200');
		fireEvent.change(option, { target: { value: 'Saturday' } });
		expect(screen.queryByText('8/200')).not.toBeInTheDocument();
		fireEvent.change(option, { target: { value: 'x'.repeat(185) } });
		expect(screen.getByText('185/200')).toBeInTheDocument();
	});

	it('keeps context folded away until asked for', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		expect(screen.queryByLabelText(/Context/)).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Add context (optional)' }));
		expect(screen.getByLabelText(/Context/)).toBeInTheDocument();
		await waitFor(() => expect(screen.getByLabelText(/Context/)).toHaveFocus());
	});

	it('rejects context past 1,000 characters and says why', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(screen.getByRole('button', { name: 'Add context (optional)' }));
		const context = screen.getByLabelText(/Context/);
		expect(context).toHaveAttribute('maxLength', '1000');
		// A pasted or saved text can still be longer than the field allows
		fireEvent.change(context, { target: { value: 'a'.repeat(1001) } });
		expect(screen.getByText('1001/1000')).toBeInTheDocument();
		review();
		expect(await screen.findByText('Keep the context to 1,000 characters.')).toBeInTheDocument();
		expect(context).toHaveAttribute('aria-invalid', 'true');
		expect(screen.queryByText('How voters will see it')).not.toBeInTheDocument();
	});

	it('requires a question before review', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		review();
		expect(await screen.findByText('Ask a question.')).toBeInTheDocument();
		expect(screen.queryByText('How voters will see it')).not.toBeInTheDocument();
	});

	it('rejects a 201-character title', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.change(screen.getByLabelText(QUESTION), { target: { value: 'a'.repeat(201) } });
		review();
		expect(await screen.findByText('Keep the question to 200 characters.')).toBeInTheDocument();
	});

	it('points the question field at its error for screen readers', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		review();
		await screen.findByText('Ask a question.');
		expect(screen.getByLabelText(QUESTION)).toHaveAccessibleDescription('Ask a question.');
	});

	it('requires every option to be filled', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.change(screen.getByLabelText(QUESTION), { target: { value: 'Which?' } });
		fireEvent.change(screen.getByLabelText('Option 1'), { target: { value: 'A' } });
		review();
		expect(await screen.findByText('Fill in every option.')).toBeInTheDocument();
	});

	it('shows one error for the options and points every empty one at it', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.change(screen.getByLabelText(QUESTION), { target: { value: 'Which?' } });
		review();
		expect(await screen.findAllByText('Fill in every option.')).toHaveLength(1);
		expect(screen.getByLabelText('Option 1')).toHaveAccessibleDescription('Fill in every option.');
		expect(screen.getByLabelText('Option 2')).toHaveAccessibleDescription('Fill in every option.');
	});

	it('points each option at its own problem when they differ', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByLabelText('Option 2'), { key: 'Enter' });
		fireEvent.change(await screen.findByLabelText('Option 3'), { target: { value: 'option a' } });
		fireEvent.keyDown(screen.getByLabelText('Option 3'), { key: 'Enter' });
		await screen.findByLabelText('Option 4');
		review();
		await screen.findByText('Fill in every option.');
		expect(screen.getByLabelText('Option 3')).toHaveAccessibleDescription('Each option must be different.');
		expect(screen.getByLabelText('Option 4')).toHaveAccessibleDescription('Fill in every option.');
	});

	it('takes Add option to an empty option instead of adding another', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.change(screen.getByLabelText('Option 1'), { target: { value: 'Option A' } });
		fireEvent.click(screen.getByRole('button', { name: 'Add option' }));
		await waitFor(() => expect(screen.getByLabelText('Option 2')).toHaveFocus());
		expect(screen.queryByLabelText('Option 3')).not.toBeInTheDocument();
	});

	it('says why Add option went to an empty option, until it is filled', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.change(screen.getByLabelText('Option 1'), { target: { value: 'Option A' } });
		fireEvent.click(screen.getByRole('button', { name: 'Add option' }));
		await waitFor(() => expect(screen.getByLabelText('Option 2')).toHaveFocus());
		expect(screen.getByLabelText('Option 2')).toHaveAccessibleDescription('Fill in every option.');
		fireEvent.change(screen.getByLabelText('Option 2'), { target: { value: 'Option B' } });
		await waitFor(() => expect(screen.queryByText('Fill in every option.')).not.toBeInTheDocument());
	});

	it('reads the hints with their fields', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		expect(screen.getByLabelText(QUESTION)).toHaveAccessibleDescription(
			'Specific, neutral questions get the most honest answers.'
		);
		expect(screen.getByRole('group', { name: 'Who can see and vote?' })).toHaveAccessibleDescription(
			'You can’t change this once the poll opens. Listed in the feed, Explore and search. Anyone can vote.'
		);
	});

	it('keeps focus in the list when an option is removed', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByLabelText('Option 2'), { key: 'Enter' });
		await screen.findByLabelText('Option 3');
		fireEvent.click(screen.getByRole('button', { name: 'Remove option 3' }));
		await waitFor(() => expect(screen.getByLabelText('Option 2')).toHaveFocus());
	});

	it('makes a removed option inert while it folds away, so a second click removes nothing more', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByLabelText('Option 2'), { key: 'Enter' });
		fireEvent.change(await screen.findByLabelText('Option 3'), { target: { value: 'Option C' } });
		MotionGlobalConfig.skipAnimations = false;
		try {
			fireEvent.click(screen.getByRole('button', { name: 'Remove option 2' }));
			const leaving = screen.getByDisplayValue('Option B');
			expect(leaving.closest('[inert]')).not.toBeNull();
			expect(screen.getByDisplayValue('Option C').closest('[inert]')).toBeNull();
		} finally {
			MotionGlobalConfig.skipAnimations = true;
		}
	});

	it('publishes an option with a pasted line break as one line', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.change(screen.getByLabelText('Option 1'), { target: { value: 'Keep Lisbon\n (flights booked) ' } });
		await toReview();
		publish();
		await waitFor(() => expect(mockCreatePoll).toHaveBeenCalled());
		expect(mockCreatePoll.mock.calls[0][0].options[0]).toEqual({ text: 'Keep Lisbon (flights booked)' });
	});

	it('counts options that differ only by a line break as the same', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.change(screen.getByLabelText('Option 1'), { target: { value: 'Keep\nLisbon' } });
		fireEvent.change(screen.getByLabelText('Option 2'), { target: { value: 'Keep Lisbon' } });
		review();
		expect(await screen.findByText('Each option must be different.')).toBeInTheDocument();
	});

	it('moves an option down with the arrow keys on its handle and publishes in that order', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByRole('button', { name: 'Move option 1' }), { key: 'ArrowDown' });
		expect(screen.getByLabelText('Option 1')).toHaveValue('Option B');
		expect(screen.getByLabelText('Option 2')).toHaveValue('Option A');
		await toReview();
		publish();
		await waitFor(() => expect(mockCreatePoll).toHaveBeenCalled());
		expect(mockCreatePoll.mock.calls[0][0].options).toEqual([{ text: 'Option B' }, { text: 'Option A' }]);
	});

	it('keeps focus on the moved option’s handle and says where it went', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByRole('button', { name: 'Move option 2' }), { key: 'ArrowUp' });
		await waitFor(() => expect(screen.getByRole('button', { name: 'Move option 1' })).toHaveFocus());
		expect(screen.getByRole('status')).toHaveTextContent('Moved to position 1 of 2.');
	});

	it('publishes the order a drag leaves', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(screen.getByRole('button', { name: 'Drag option 1 down' }));
		await toReview();
		publish();
		await waitFor(() => expect(mockCreatePoll).toHaveBeenCalled());
		expect(mockCreatePoll.mock.calls[0][0].options).toEqual([{ text: 'Option B' }, { text: 'Option A' }]);
	});

	it('moves an option from the menu its handle opens, for screen readers without arrow keys', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(screen.getByRole('button', { name: 'Move option 2' }));
		expect(await screen.findByRole('menuitem', { name: 'Move down' })).toHaveAttribute('aria-disabled', 'true');
		fireEvent.click(screen.getByRole('menuitem', { name: 'Move up' }));
		expect(screen.getByLabelText('Option 1')).toHaveValue('Option B');
		expect(screen.getByRole('status')).toHaveTextContent('Moved to position 1 of 2.');
	});

	it('leaves focus on the moved option’s handle after a move from the menu', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		screen.getByLabelText('Option 2').focus();
		fireEvent.click(screen.getByRole('button', { name: 'Move option 2' }));
		fireEvent.click(await screen.findByRole('menuitem', { name: 'Move up' }));
		await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
		await waitFor(() => expect(screen.getByRole('button', { name: 'Move option 1' })).toHaveFocus());
	});

	it('still opens the move menu from the keyboard after a drag', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		const handle = screen.getByRole('button', { name: 'Move option 1' });
		fireEvent.pointerDown(handle);
		fireEvent.dragStart(handle);
		fireEvent.click(screen.getByRole('button', { name: 'Move option 2' }), { detail: 0 });
		expect(await screen.findByRole('menuitem', { name: 'Move up' })).toBeInTheDocument();
	});

	it('says where an option went again when a second move lands in the same place', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByRole('button', { name: 'Move option 1' }), { key: 'ArrowDown' });
		const first = screen.getByRole('status').textContent;
		fireEvent.keyDown(screen.getByRole('button', { name: 'Move option 1' }), { key: 'ArrowDown' });
		expect(screen.getByRole('status').textContent).not.toBe(first);
	});

	it('leaves the order alone when an end option is moved past the end', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByRole('button', { name: 'Move option 1' }), { key: 'ArrowUp' });
		fireEvent.keyDown(screen.getByRole('button', { name: 'Move option 2' }), { key: 'ArrowDown' });
		expect(screen.getByLabelText('Option 1')).toHaveValue('Option A');
		expect(screen.getByLabelText('Option 2')).toHaveValue('Option B');
	});

	it('adds the next option when Return is pressed in the last one', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByLabelText('Option 2'), { key: 'Enter' });
		expect(await screen.findByLabelText('Option 3')).toBeInTheDocument();
	});

	it('takes Return in the last option to an empty one and says why, like Add option', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.change(screen.getByLabelText('Option 2'), { target: { value: 'B' } });
		fireEvent.keyDown(screen.getByLabelText('Option 2'), { key: 'Enter' });
		expect(await screen.findByText('Fill in every option.')).toBeInTheDocument();
		expect(screen.getByLabelText('Option 1')).toHaveFocus();
		expect(screen.queryByLabelText('Option 3')).not.toBeInTheDocument();
	});

	it('moves focus to the first problem when review fails', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		review();
		await screen.findByText('Ask a question.');
		expect(screen.getByLabelText(QUESTION)).toHaveFocus();
	});

	it('clears an error as soon as it is fixed', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		review();
		await screen.findByText('Ask a question.');
		fireEvent.change(screen.getByLabelText(QUESTION), { target: { value: 'Which?' } });
		await waitFor(() => expect(screen.queryByText('Ask a question.')).not.toBeInTheDocument());
	});

	it('moves to the next option when Return is pressed in an earlier one', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByLabelText('Option 1'), { key: 'Enter' });
		await waitFor(() => expect(screen.getByLabelText('Option 2')).toHaveFocus());
		expect(screen.queryByLabelText('Option 3')).not.toBeInTheDocument();
	});

	it('moves focus to the next option at once, so fast typing lands there', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByLabelText('Option 1'), { key: 'Enter' });
		expect(screen.getByLabelText('Option 2')).toHaveFocus();
	});

	it('keeps the question on one line: Return moves to the first option', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		const notPrevented = fireEvent.keyDown(screen.getByLabelText(QUESTION), { key: 'Enter' });
		expect(notPrevented).toBe(false);
		expect(screen.getByLabelText('Option 1')).toHaveFocus();
	});

	it('publishes a pasted multi-line question as one line', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll('Market night\n  Friday or Saturday?');
		await toReview();
		publish();
		await waitFor(() => expect(mockCreatePoll).toHaveBeenCalled());
		expect(mockCreatePoll.mock.calls[0][0].title).toBe('Market night Friday or Saturday?');
	});

	it('focuses the option it adds, so screen readers announce it', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByLabelText('Option 2'), { key: 'Enter' });
		await waitFor(() => expect(screen.getByLabelText('Option 3')).toHaveFocus());
	});

	it('rejects two options with the same text', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.change(screen.getByLabelText('Option 2'), { target: { value: ' option a ' } });
		review();
		expect(await screen.findByText('Each option must be different.')).toBeInTheDocument();
		expect(screen.queryByText('How voters will see it')).not.toBeInTheDocument();
	});

	it('goes to review with Cmd or Ctrl+Return from any field', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByLabelText('Option 1'), { key: 'Enter', metaKey: true });
		expect(await screen.findByText('How voters will see it')).toBeInTheDocument();
	});

	it('publishes once however often Cmd+Return is pressed', async () => {
		mockCreatePoll.mockReturnValue(new Promise(() => {}));
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		await toReview();
		const form = screen.getByRole('button', { name: 'Publish poll' });
		fireEvent.keyDown(form, { key: 'Enter', ctrlKey: true });
		await waitFor(() => expect(mockCreatePoll).toHaveBeenCalledTimes(1));
		fireEvent.keyDown(form, { key: 'Enter', ctrlKey: true });
		fireEvent.keyDown(form, { key: 'Enter', ctrlKey: true });
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(mockCreatePoll).toHaveBeenCalledTimes(1);
	});

	it('leaves the options alone when Return only commits IME text', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.keyDown(screen.getByLabelText('Option 2'), { key: 'Enter', isComposing: true });
		fireEvent.keyDown(screen.getByLabelText('Option 2'), { key: 'Enter', keyCode: 229 });
		expect(screen.queryByLabelText('Option 3')).not.toBeInTheDocument();
	});

	// ── Timing & privacy ──────────────────────────────────────────────────────

	it('shows timing and privacy open, ending in 3 days with the times behind Custom', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		expect(screen.getByRole('heading', { name: 'Timing & privacy' })).toBeInTheDocument();
		expect(pill('3 days')).toHaveAttribute('aria-pressed', 'true');
		expect(pill('Everyone')).toHaveAttribute('aria-pressed', 'true');
		expect(screen.queryByLabelText(END)).not.toBeInTheDocument();
		custom();
		expect(pill('Custom')).toHaveAttribute('aria-pressed', 'true');
		expect(screen.getByLabelText('Opens')).toBeInTheDocument();
		expect(screen.getByLabelText(END)).toBeInTheDocument();
		fireEvent.click(pill('1 week'));
		await waitFor(() => expect(screen.queryByLabelText(END)).not.toBeInTheDocument());
	});

	it('defaults Voter Visibility to Only me and has no multi-choice switch', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		expect(pill('Only me')).toHaveAttribute('aria-pressed', 'true');
		expect(screen.getByText('Voters are shown this before they vote.')).toBeInTheDocument();
		expect(screen.queryByRole('switch')).not.toBeInTheDocument();
	});

	it('names the community, not you, as who sees the choices while acting as it', async () => {
		const club = { communityId: 'c1', username: 'club', displayName: 'Robotics Club', avatarUrl: null, role: 'OWNER' as const };
		render(
			<ActingProvider state={{ acting: club, me: null, communities: [club], stale: false }}>
				<PollCreator triggerChildren={TRIGGER} />
			</ActingProvider>
		);
		await openDialog();
		expect(pill('Only Robotics Club’s managers')).toHaveAttribute('aria-pressed', 'true');
		expect(screen.queryByRole('button', { name: 'Only me' })).not.toBeInTheDocument();
		expect(
			screen.getByText(
				'Robotics Club’s owners, admins and analysts see who chose each option. Everyone else sees the totals. If anyone votes anonymously, choices stay hidden.'
			)
		).toBeInTheDocument();
	});

	it('warns on review that an anonymous vote hides who chose what', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		await toReview();
		expect(screen.getByText(/If anyone votes anonymously, only who took part is listed\./)).toBeInTheDocument();
	});

	it('fills the end time from a preset', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		custom();
		fireEvent.change(screen.getByLabelText('Opens'), { target: { value: '2030-01-01T10:00' } });
		fireEvent.click(screen.getByRole('button', { name: '1 week' }));
		expect(screen.getByLabelText(END)).toHaveValue('2030-01-08T10:00');
		expect(screen.getByRole('button', { name: '1 week' })).toHaveAttribute('aria-pressed', 'true');
	});

	it('names the visible-to-all choice by who can see an invite-only poll', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		expect(screen.getByRole('button', { name: 'Everyone signed in' })).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Invite only' }));
		expect(screen.queryByRole('button', { name: 'Everyone signed in' })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Everyone invited' })).toBeInTheDocument();
	});

	it('keeps a chosen preset measured from the opening time when that changes', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		custom();
		fireEvent.change(screen.getByLabelText('Opens'), { target: { value: '2030-03-01T09:00' } });
		fireEvent.click(screen.getByRole('button', { name: '1 week' }));
		fireEvent.change(screen.getByLabelText('Opens'), { target: { value: '2030-04-01T09:00' } });
		expect(screen.getByLabelText(END)).toHaveValue('2030-04-08T09:00');
		expect(screen.getByRole('button', { name: '1 week' })).toHaveAttribute('aria-pressed', 'true');
	});

	it('measures a preset from publishing, not from when it was picked', async () => {
		jest.useFakeTimers({ advanceTimers: true });
		try {
			render(<PollCreator triggerChildren={TRIGGER} />);
			await openDialog();
			fillPoll();
			fireEvent.click(pill('1 week'));
			// Writing takes a while: past the minute, and seconds the time field can't hold
			jest.setSystemTime(Date.now() + 90_500);
			await toReview();
			publish();
			await waitFor(() => expect(mockCreatePoll).toHaveBeenCalled());
		} finally {
			jest.useRealTimers();
		}
		const { startTime, endTime } = mockCreatePoll.mock.calls[0][0];
		expect(Date.parse(endTime) - Date.parse(startTime)).toBe(7 * 24 * 3600_000);
	});

	it('keeps a preset’s end ahead however long the form stays open', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(pill('1 hour'));
		const realNow = Date.now();
		const now = jest.spyOn(Date, 'now').mockReturnValue(realNow + 2 * 3600_000);
		try {
			await toReview();
		} finally {
			now.mockRestore();
		}
		expect(screen.queryByText('The end must be after the poll opens.')).not.toBeInTheDocument();
	});

	it('focuses a draft’s missing end time', async () => {
		const draft = saveDraft({
			title: 'Which is best?',
			description: '',
			options: [{ text: 'Option A' }, { text: 'Option B' }],
			startTime: '',
			endTime: '',
			voterVisibility: 'owner',
			audience: 'public',
			invitees: { users: [], emails: [], groups: [] },
			eligibility: null,
		});
		render(<PollCreator triggerChildren={TRIGGER} draft={draft} />);
		await openDialog();
		review();
		await screen.findByText('Choose when the poll ends.');
		await waitFor(() => expect(screen.getByLabelText(END)).toHaveFocus());
	});

	it('rejects an end before the start', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		custom();
		fireEvent.change(screen.getByLabelText('Opens'), { target: { value: '2030-01-02T10:00' } });
		fireEvent.change(screen.getByLabelText(END), { target: { value: '2030-01-01T10:00' } });
		review();
		expect(await screen.findByText('The end must be after the poll opens.')).toBeInTheDocument();
	});

	// ── Review and publish ────────────────────────────────────────────────────

	it('reviews the poll the way voters will see it, with the rules', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll('Night market: Fridays or Saturdays?');
		await toReview();
		expect(screen.getByText('Night market: Fridays or Saturdays?')).toBeInTheDocument();
		expect(screen.getByText('Option A')).toBeInTheDocument();
		expect(screen.getByText('Option B')).toBeInTheDocument();
		expect(screen.getByText(/Only you will see who chose what once it ends\./)).toBeInTheDocument();
	});

	it('announces the review step by moving focus to its title', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		await toReview();
		await waitFor(() => expect(screen.getByText('Review your poll')).toHaveFocus());
	});

	it('previews a poll ending within a day with the Closing chip', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(screen.getByRole('button', { name: '24 hours' }));
		await toReview();
		expect(await screen.findByText(/^Ends in /)).toBeInTheDocument();
	});

	it('reviews a draft with an unreadable start time instead of throwing', async () => {
		const draft = saveDraft({
			title: 'Which is best?',
			description: '',
			options: [{ text: 'Option A' }, { text: 'Option B' }],
			startTime: 'not a date',
			endTime: '2030-01-01T22:00',
			voterVisibility: 'owner',
			audience: 'public',
			invitees: { users: [], emails: [], groups: [] },
			eligibility: null,
		});
		render(<PollCreator triggerChildren={TRIGGER} draft={draft} />);
		await openDialog();
		await toReview();
		expect(screen.getByText('Which is best?')).toBeInTheDocument();
	});

	it('goes back to editing with everything kept', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		await toReview();
		fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
		expect(await screen.findByLabelText(QUESTION)).toHaveValue('Which is best?');
		expect(screen.getByLabelText('Option 2')).toHaveValue('Option B');
		await waitFor(() => expect(screen.getByLabelText(QUESTION)).toHaveFocus());
	});

	it('offers Edit beside Publish, within thumb reach on phones', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		await toReview();
		const footerEdit = screen.getAllByRole('button', { name: 'Edit' }).at(-1)!;
		expect(footerEdit.parentElement).toContainElement(screen.getByRole('button', { name: 'Publish poll' }));
		fireEvent.click(footerEdit);
		expect(await screen.findByLabelText(QUESTION)).toHaveValue('Which is best?');
	});

	it('publishes with ISO times and the chosen visibility', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll('  Which is best?  ');
		custom();
		fireEvent.change(screen.getByLabelText(END), { target: { value: '2030-01-01T22:00' } });
		fireEvent.click(pill('Nobody'));
		expect(pill('Nobody')).toHaveAttribute('aria-pressed', 'true');
		await toReview();
		expect(screen.getByText(/Nobody will see who chose what\./)).toBeInTheDocument();
		publish();

		await waitFor(() => expect(mockCreatePoll).toHaveBeenCalled());
		expect(mockCreatePoll.mock.calls[0][0]).toEqual({
			title: 'Which is best?',
			description: undefined,
			options: [{ text: 'Option A' }, { text: 'Option B' }],
			startTime: expect.stringMatching(/Z$/),
			endTime: new Date('2030-01-01T22:00').toISOString(),
			voterVisibility: 'nobody',
			audience: 'public',
			eligibility: null,
		});
		await waitFor(() => expect(screen.queryByText('How voters will see it')).not.toBeInTheDocument());
	});

	// ── Voting conditions ─────────────────────────────────────────────────────

	it('publishes a poll only women aged 18–29 can vote in, hiding who voted', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(pill('Only me'));
		fireEvent.click(pill('By gender or age'));
		fireEvent.click(pill('Women'));
		fireEvent.click(pill('18–29'));
		expect(screen.getByRole('group', { name: 'After it ends, who can see what each person chose?' })).toHaveAccessibleDescription(
			'Voters are shown this before they vote. Nobody sees who voted in a poll with voting conditions.'
		);
		expect(screen.getByRole('group', { name: 'Who can see and vote?' })).toHaveAccessibleDescription(
			/the voting conditions decide who votes\.$/
		);
		expect(pill('Only me')).toHaveAttribute('aria-disabled', 'true');
		expect(pill('Nobody')).toHaveAttribute('aria-pressed', 'true');
		await toReview();
		expect(
			screen.getByText(
				'Women aged 18–29 can vote, going by what they put in their profile. The count and the result appear once 10 people have voted.'
			)
		).toBeInTheDocument();
		publish();

		await waitFor(() => expect(mockCreatePoll).toHaveBeenCalled());
		expect(mockCreatePoll.mock.calls[0][0]).toMatchObject({
			voterVisibility: 'nobody',
			eligibility: { genders: ['FEMALE'], ageBands: ['18-29'] },
		});
	});

	it('keeps a kind with nothing picked out of the conditions', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(pill('By gender or age'));
		fireEvent.click(pill('30–39'));
		fireEvent.click(pill('40–49'));
		await toReview();
		expect(screen.getByText(/^People aged 30–39 or 40–49 can vote/)).toBeInTheDocument();
		publish();
		await waitFor(() => expect(mockCreatePoll).toHaveBeenCalled());
		expect(mockCreatePoll.mock.calls[0][0].eligibility).toEqual({ ageBands: ['30-39', '40-49'] });
	});

	it('asks for a gender or age group before review', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(pill('By gender or age'));
		review();
		expect(await screen.findByText('Pick at least one gender or age group.')).toBeInTheDocument();
		expect(screen.queryByText('How voters will see it')).not.toBeInTheDocument();
	});

	it('refuses all three genders', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(pill('By gender or age'));
		['Men', 'Women', 'Other genders'].forEach((name) => fireEvent.click(pill(name)));
		review();
		expect(await screen.findByText('Pick one or two genders, not all three.')).toBeInTheDocument();
	});

	it('gives the voter list choice back once the conditions are removed', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.click(pill('By gender or age'));
		fireEvent.click(pill('No conditions'));
		expect(pill('Only me')).toHaveAttribute('aria-pressed', 'true');
	});

	it('removes the conditions when the poll becomes Invite only, and says so', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.click(pill('By gender or age'));
		fireEvent.click(pill('Women'));
		fireEvent.click(pill('Invite only'));
		expect(screen.getByText('Only the people you invite can vote, so the voting conditions were removed.')).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Women' })).not.toBeInTheDocument();
		fireEvent.click(pill('Everyone'));
		expect(pill('No conditions')).toHaveAttribute('aria-pressed', 'true');
	});

	// ── Audience and Invitees ─────────────────────────────────────────────────

	it('publishes an Unlisted poll', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(pill('Anyone with the link'));
		expect(screen.getByText('Not in the feed, Explore or search. Anyone with the link can see it and vote.')).toBeInTheDocument();
		await toReview();
		expect(screen.getByText('Anyone with the link can see it and vote.')).toBeInTheDocument();
		publish();
		await waitFor(() => expect(mockCreatePoll).toHaveBeenCalled());
		expect(mockCreatePoll.mock.calls[0][0]).toMatchObject({ audience: 'unlisted', invitees: undefined });
		await waitFor(() => expect(mockTrack.mock.calls).toEqual([['poll_created', { audience: 'unlisted' }]]));
	});

	it('invites people, emails and Groups to an Invite-only poll', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(pill('Invite only'));

		fireEvent.click(await screen.findByRole('button', { name: 'Book club, 3 members' }));
		const field = screen.getByLabelText('Invite people');
		fireEvent.change(field, { target: { value: 'bo' } });
		fireEvent.click(await screen.findByRole('button', { name: /bob/ }));
		expect(mockSearchUsers).toHaveBeenCalledWith('bo');
		fireEvent.change(field, { target: { value: ' Carol@Example.com ' } });
		fireEvent.keyDown(field, { key: 'Enter' });
		expect(screen.getByText('carol@example.com')).toBeInTheDocument();
		// Enter in the picker adds, it never moves on to review
		expect(screen.queryByText('How voters will see it')).not.toBeInTheDocument();

		await toReview();
		expect(screen.getByText(/Only the people you invited can see it and vote\./)).toBeInTheDocument();
		publish();
		await waitFor(() => expect(mockCreatePoll).toHaveBeenCalled());
		expect(mockCreatePoll.mock.calls[0][0]).toMatchObject({
			audience: 'invite-only',
			invitees: { userIds: ['u1'], emails: ['carol@example.com'], inviteListIds: ['g1'] },
		});
	});

	it('asks for someone to invite before review', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		fireEvent.click(pill('Invite only'));
		review();
		expect(await screen.findByText('Invite at least one person or invite list.')).toBeInTheDocument();
		expect(screen.getByLabelText('Invite people')).toHaveAccessibleDescription('Invite at least one person or invite list.');
		expect(screen.queryByText('How voters will see it')).not.toBeInTheDocument();
	});

	it('takes the creator to the new poll after publishing', async () => {
		mockCreatePoll.mockResolvedValue({ ok: true, data: { id: 'poll-new' } });
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		await toReview();
		publish();

		await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/poll/poll-new'));
	});

	it('stays on review and shows the error when publishing fails', async () => {
		mockCreatePoll.mockResolvedValue({ ok: false, message: 'Something went wrong' });
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		await toReview();
		publish();

		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong'));
		expect(screen.getByText('How voters will see it')).toBeInTheDocument();
	});

	it('stays on review and shows the error when the publish request rejects', async () => {
		mockCreatePoll.mockRejectedValue(new Error('network'));
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		await toReview();
		publish();

		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong'));
		expect(screen.getByText('How voters will see it')).toBeInTheDocument();
	});

	it('announces the same publish error again on a second failure', async () => {
		mockCreatePoll.mockResolvedValue({ ok: false, message: 'Something went wrong' });
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		await toReview();
		const alert = screen.getByRole('alert');
		expect(alert).toBeEmptyDOMElement();
		publish();
		await waitFor(() => expect(alert).toHaveTextContent('Something went wrong'));
		publish();
		await waitFor(() => expect(mockCreatePoll).toHaveBeenCalledTimes(2));
		expect(screen.getByRole('alert')).toBe(alert);
		await waitFor(() => expect(alert).toHaveTextContent('Something went wrong'));
	});

	// ── Drafts ────────────────────────────────────────────────────────────────

	it('saves a draft to local storage', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.change(screen.getByLabelText(QUESTION), { target: { value: 'Half-written' } });
		fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

		const [draft] = listDrafts();
		expect(draft.values.title).toBe('Half-written');
	});

	describe('with an on-screen keyboard', () => {
		const original = Object.getOwnPropertyDescriptor(window, 'visualViewport');
		const viewport = Object.assign(new EventTarget(), { width: 375, height: 0, offsetTop: 0, scale: 1 });
		// The footer steps aside (max-sm:in-data-keyboard:hidden) while the popup is marked
		const keyboardUp = () => document.querySelector('[data-slot="dialog-content"]')!.hasAttribute('data-keyboard');
		const show = (height: number, scale = 1) =>
			act(() => {
				screen.getByLabelText(QUESTION).focus();
				Object.assign(viewport, { height, scale, width: 375 / scale });
				viewport.dispatchEvent(new Event('resize'));
			});

		beforeEach(() => {
			Object.assign(viewport, { width: 375, height: window.innerHeight, scale: 1 });
			Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
		});
		afterEach(() => {
			if (original) Object.defineProperty(window, 'visualViewport', original);
			else delete (window as { visualViewport?: unknown }).visualViewport;
		});

		it('runs on under it on a phone with the footer aside, and comes back when it closes', async () => {
			render(<PollCreator triggerChildren={TRIGGER} />);
			await openDialog();
			expect(keyboardUp()).toBe(false);

			show(400);
			expect(keyboardUp()).toBe(true);
			const popup = document.querySelector('[data-slot="dialog-content"]')!;
			// Phones run from the visible top on under the keyboard (each class overrides one of keyboardInsetClasses), padding
			// the form by what it covers; from sm it stays a centered dialog
			expect(popup).toHaveClass(
				'max-sm:data-keyboard:top-(--visible-top)',
				'max-sm:data-keyboard:h-lvh',
				'max-sm:data-keyboard:max-h-none',
				'max-sm:data-keyboard:translate-y-0',
				'max-sm:data-keyboard:[--keyboard-covered:calc(100lvh-var(--visible-height))]',
				'sm:data-keyboard:top-1/2',
				'sm:data-keyboard:max-h-[90dvh]'
			);
			expect((popup as HTMLElement).style.getPropertyValue('--visible-top')).toBe('0px');
			expect(screen.getByLabelText(QUESTION).closest('.overflow-y-auto')).toHaveClass('pb-(--keyboard-covered)');
			expect(screen.getByRole('button', { name: 'Save draft' }).closest('.border-t')).toHaveClass('max-sm:in-data-keyboard:hidden');

			show(window.innerHeight);
			expect(keyboardUp()).toBe(false);
		});

		it('keeps the footer when the page is only pinch-zoomed', async () => {
			render(<PollCreator triggerChildren={TRIGGER} />);
			await openDialog();

			show(window.innerHeight / 2, 2);
			expect(keyboardUp()).toBe(false);
		});

		it('still notices it while pinch-zoomed, where iOS scales innerHeight', async () => {
			const innerHeight = window.innerHeight;
			render(<PollCreator triggerChildren={TRIGGER} />);
			await openDialog();
			try {
				Object.defineProperty(window, 'innerHeight', { value: innerHeight / 2, configurable: true });
				show((innerHeight - 300) / 2, 2);
				expect(keyboardUp()).toBe(true);
			} finally {
				Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true });
			}
		});
	});

	describe('backdrop', () => {
		const original = window.matchMedia;
		const atWidth = (phone: boolean) => {
			window.matchMedia = jest.fn((query: string) => ({
				matches: phone && query === '(width < 40rem)',
				addEventListener: jest.fn(),
				removeEventListener: jest.fn(),
			})) as unknown as typeof window.matchMedia;
		};
		const backdrop = () => document.querySelector('[data-slot="dialog-overlay"]')!;
		afterEach(() => {
			window.matchMedia = original;
		});

		it('hides the page and ignores presses on a phone, where the creator fills the screen', async () => {
			atWidth(true);
			render(<PollCreator triggerChildren={TRIGGER} />);
			await openDialog();
			expect(backdrop()).toHaveClass('bg-background');

			fireEvent.click(backdrop());
			await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
			expect(screen.getByRole('dialog')).toBeInTheDocument();
		});

		it('dims the page and closes on a press from sm, where the creator is a centered dialog', async () => {
			atWidth(false);
			render(<PollCreator triggerChildren={TRIGGER} />);
			await openDialog();
			expect(backdrop()).not.toHaveClass('bg-background');

			fireEvent.click(backdrop());
			await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		});
	});

	it('offers to keep unsaved work as a draft on close', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.change(screen.getByLabelText(QUESTION), { target: { value: 'Half-written' } });
		fireEvent.click(screen.getByRole('button', { name: 'Close' }));

		expect(await screen.findByText('Keep this poll as a draft?')).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Keep draft' }));
		expect(listDrafts()[0].values.title).toBe('Half-written');
	});

	it('goes back to the form from the draft question, with the work kept and nothing saved', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.change(screen.getByLabelText(QUESTION), { target: { value: 'Half-written' } });
		fireEvent.click(screen.getByRole('button', { name: 'Close' }));

		fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
		await waitFor(() => expect(screen.queryByText('Keep this poll as a draft?')).not.toBeInTheDocument());
		expect(screen.getByLabelText(QUESTION)).toHaveValue('Half-written');
		expect(listDrafts()).toHaveLength(0);
	});

	it('resumes a draft saved before Audience existed and deletes it once published', async () => {
		const values = {
			title: 'From a draft',
			description: '',
			options: [{ text: 'Yes' }, { text: 'No' }],
			startTime: '',
			endTime: '2030-01-01T10:00',
			voterVisibility: 'signed-in' as const,
		};
		localStorage.setItem('vomatt_poll_drafts', JSON.stringify([{ id: 'd1', savedAt: '', values }]));
		window.dispatchEvent(new StorageEvent('storage', { key: 'vomatt_poll_drafts' }));
		const [draft] = listDrafts();
		render(<PollCreator draft={draft} open onOpenChange={jest.fn()} />);

		expect(screen.getByLabelText(QUESTION)).toHaveValue('From a draft');
		await toReview();
		publish();

		await waitFor(() =>
			expect(mockCreatePoll).toHaveBeenCalledWith(
				expect.objectContaining({ title: 'From a draft', voterVisibility: 'signed-in' })
			)
		);
		expect(listDrafts()).toEqual([]);
	});

	// ── Edit ──────────────────────────────────────────────────────────────────

	it('edits a Scheduled Poll with PUT, pre-filled', async () => {
		const poll: Poll = {
			id: 'poll-9',
			title: 'Move the review to Thursdays?',
			active: true,
			votingActive: false,
			creatorId: 'u1',
			creatorUsername: 'klaus',
			createdAt: '2030-01-01T00:00:00Z',
			startTime: '2030-01-05T01:00:00Z',
			endTime: '2030-01-08T01:00:00Z',
			voterVisibility: 'nobody',
			options: [
				{ id: 'a', text: 'Yes, Thursday' },
				{ id: 'b', text: 'Keep Tuesday' },
			],
		};
		const onSaved = jest.fn();
		render(<PollCreator poll={poll} open onOpenChange={jest.fn()} onSaved={onSaved} />);

		expect(screen.getByText('Edit poll')).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
		expect(screen.getByLabelText(QUESTION)).toHaveValue(poll.title);
		expect(screen.getByLabelText('Option 2')).toHaveValue('Keep Tuesday');
		expect(pill('Nobody')).toHaveAttribute('aria-pressed', 'true');
		expect(screen.getByLabelText('Opens')).toHaveValue(toDateTimeInput(new Date(poll.startTime)));
		await toReview();
		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

		await waitFor(() =>
			expect(mockUpdatePoll).toHaveBeenCalledWith(
				'poll-9',
				expect.objectContaining({
					title: poll.title,
					startTime: '2030-01-05T01:00:00.000Z',
					endTime: '2030-01-08T01:00:00.000Z',
					voterVisibility: 'nobody',
				})
			)
		);
		expect(mockCreatePoll).not.toHaveBeenCalled();
		expect(onSaved).toHaveBeenCalled();
	});

	it('edits an Invite-only Poll without replacing its Invitees', async () => {
		const poll: Poll = {
			id: 'poll-9',
			title: 'Book for November?',
			active: true,
			votingActive: false,
			creatorId: 'u1',
			creatorUsername: 'klaus',
			createdAt: '2030-01-01T00:00:00Z',
			startTime: '2030-01-05T01:00:00Z',
			endTime: '2030-01-08T01:00:00Z',
			voterVisibility: 'owner',
			audience: 'invite-only',
			inviteeCount: 4,
			options: [
				{ id: 'a', text: 'Dune' },
				{ id: 'b', text: 'Emma' },
			],
		};
		render(<PollCreator poll={poll} open onOpenChange={jest.fn()} />);
		expect(pill('Invite only')).toHaveAttribute('aria-pressed', 'true');
		expect(screen.getByText('Add or remove people with Invitees on the poll.')).toBeInTheDocument();
		await toReview();
		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
		await waitFor(() => expect(mockUpdatePoll).toHaveBeenCalled());
		expect(mockUpdatePoll.mock.calls[0][1]).toMatchObject({ audience: 'invite-only', invitees: undefined });
	});

	it('asks before discarding unsaved edits', async () => {
		const poll: Poll = {
			id: 'poll-9',
			title: 'Original title',
			active: true,
			votingActive: false,
			creatorId: 'u1',
			creatorUsername: 'klaus',
			createdAt: '2030-01-01T00:00:00Z',
			startTime: '2030-01-05T01:00:00Z',
			endTime: '2030-01-08T01:00:00Z',
			options: [
				{ id: 'a', text: 'Yes' },
				{ id: 'b', text: 'No' },
			],
		};
		const onOpenChange = jest.fn();
		render(<PollCreator poll={poll} open onOpenChange={onOpenChange} />);
		fireEvent.change(screen.getByLabelText(QUESTION), { target: { value: 'Edited title' } });
		fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

		expect(await screen.findByText('Discard your changes?')).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
		expect(onOpenChange).not.toHaveBeenCalledWith(false);
		expect(screen.getByLabelText(QUESTION)).toHaveValue('Edited title');

		fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
		fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(listDrafts()).toEqual([]);
	});
});

describe('PollCreator with animations running', () => {
	beforeEach(() => {
		MotionGlobalConfig.skipAnimations = false;
	});
	afterEach(() => {
		MotionGlobalConfig.skipAnimations = true;
	});

	it('keeps the leaving step out of reach while it fades, then removes it', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		review();
		await screen.findByText('How voters will see it');
		expect(screen.getByLabelText(QUESTION).closest('[inert]')).not.toBeNull();
		await waitFor(() => expect(screen.queryByLabelText(QUESTION)).not.toBeInTheDocument());
	});

	it('keeps focus in the question after review fades away', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fillPoll();
		await toReview();
		await waitFor(() => expect(screen.queryByLabelText(QUESTION)).not.toBeInTheDocument());
		fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
		await waitFor(() => expect(screen.getByLabelText(QUESTION)).toHaveFocus());
		await waitFor(() => expect(screen.queryByText('How voters will see it')).not.toBeInTheDocument());
		expect(screen.getByLabelText(QUESTION)).toHaveFocus();
	});

	it('carries focus into the context field while it unfolds', async () => {
		render(<PollCreator triggerChildren={TRIGGER} />);
		await openDialog();
		fireEvent.click(screen.getByRole('button', { name: 'Add context (optional)' }));
		await waitFor(() => expect(screen.getByLabelText(/Context/)).toHaveFocus());
	});
});
