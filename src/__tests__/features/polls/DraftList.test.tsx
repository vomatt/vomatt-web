import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DraftList } from '@/features/polls/components/DraftList';
import { listDrafts, saveDraft } from '@/features/polls/drafts';
import { META_GAP } from '@/lib/rich';

import { keepGaps } from '../../helpers/keepGaps';
import { stubFold } from '../../helpers/stubFold';

jest.mock('@/contexts/LanguageContext', () => require('../../helpers/mockLanguage'));
jest.mock('@/features/polls/service', () => ({}));

const values = {
	title: '',
	description: '',
	options: [{ text: '' }, { text: '' }],
	startTime: '',
	endTime: '',
	voterVisibility: 'owner' as const,
	audience: 'public' as const,
	invitees: { users: [], emails: [], groups: [] },
	eligibility: null,
};

// Stored outside saveDraft, as another tab would, so the list hears of it
const storeRaw = (drafts: unknown) => {
	localStorage.setItem('vomatt_poll_drafts', JSON.stringify(drafts));
	window.dispatchEvent(new StorageEvent('storage', { key: 'vomatt_poll_drafts' }));
};

beforeEach(() => {
	localStorage.clear();
	window.dispatchEvent(new StorageEvent('storage', { key: null }));
});

describe('DraftList', () => {
	it('shows the given empty state without drafts', () => {
		render(<DraftList empty={<p>Nothing saved</p>} />);
		expect(screen.getByText('Nothing saved')).toBeInTheDocument();
	});

	it('heads the rows with their count', () => {
		saveDraft(values);
		render(<DraftList header={(count) => <h3>Drafts{META_GAP}{count}</h3>} />);
		expect(screen.getByRole('heading', { name: `Drafts${META_GAP}1` })).toBeInTheDocument();
	});

	it('lists drafts newest first, with a fallback title', () => {
		saveDraft({ ...values, title: 'Older', options: [{ text: 'Yes' }, { text: 'No' }] });
		saveDraft(values);
		render(<DraftList />);
		const items = screen.getAllByRole('listitem');
		expect(items[1]).toHaveTextContent('2 options');
		expect(items[0]).toHaveTextContent('Untitled poll');
		expect(items[1]).toHaveTextContent('Older');
	});

	it('adds a draft saved elsewhere on the page, without a reload', async () => {
		render(<DraftList empty={<p>Nothing saved</p>} />);
		act(() => {
			saveDraft({ ...values, title: 'From the sidebar' });
		});
		expect(await screen.findByText('From the sidebar')).toBeInTheDocument();
		expect(screen.queryByText('Nothing saved')).not.toBeInTheDocument();
	});

	it('follows drafts saved in another tab', async () => {
		render(<DraftList />);
		const drafts = [{ id: 'd1', savedAt: new Date().toISOString(), values: { ...values, title: 'Other tab' } }];
		act(() => storeRaw(drafts));
		expect(await screen.findByText('Other tab')).toBeInTheDocument();
	});

	describe('meta', () => {
		// Wed 28 Oct 2026 10:00 in Taipei, where Jest runs
		beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-28T02:00:00Z')));
		afterEach(() => jest.restoreAllMocks());

		const store = (draft: { savedAt: string; values: typeof values }) =>
			storeRaw([{ id: 'd1', ...draft }]);

		it('says when it was saved, its filled options and a missing end', () => {
			store({
				savedAt: '2026-10-27T09:00:00Z',
				values: { ...values, title: 'Rename the club?', options: [{ text: 'A' }, { text: 'B' }, { text: 'C' }, { text: ' ' }] },
			});
			render(<DraftList />);
			expect(screen.getByText(`Saved yesterday${META_GAP}3 options${META_GAP}no end date yet`, keepGaps)).toBeInTheDocument();
		});

		it('says only when a blank draft with an end was saved', () => {
			store({ savedAt: '2026-10-20T09:00:00Z', values: { ...values, endTime: '2026-11-01T20:00' } });
			render(<DraftList />);
			expect(screen.getByText('Saved Oct 20')).toBeInTheDocument();
		});
	});

	it('deletes a draft from its menu once confirmed', async () => {
		saveDraft({ ...values, title: 'Throwaway' });
		render(<DraftList />);
		await userEvent.click(screen.getByRole('button', { name: /More for Throwaway/ }));
		await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
		const dialog = await screen.findByRole('alertdialog', { name: 'Delete this draft?' });
		expect(listDrafts()).toHaveLength(1);
		await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
		expect(screen.queryByText('Throwaway')).not.toBeInTheDocument();
		expect(listDrafts()).toEqual([]);
	});

	it('moves focus to the deleted draft\'s neighbour, not the top of the list', async () => {
		saveDraft({ ...values, title: 'Oldest' });
		saveDraft({ ...values, title: 'Middle' });
		saveDraft({ ...values, title: 'Newest' });
		render(<DraftList />);
		await userEvent.click(screen.getByRole('button', { name: /More for Middle/ }));
		await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
		await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
		await waitFor(() => expect(screen.getByRole('button', { name: /More for Oldest/ })).toHaveFocus());
	});

	it('skips the folding row when it moves focus, and drops it once folded', async () => {
		const fold = stubFold();
		try {
			saveDraft({ ...values, title: 'Oldest' });
			saveDraft({ ...values, title: 'Middle' });
			saveDraft({ ...values, title: 'Newest' });
			render(<DraftList />);
			await userEvent.click(screen.getByRole('button', { name: /More for Middle/ }));
			await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
			await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
			// Still folding: the row is there, but focus has gone to its neighbour
			await waitFor(() => expect(screen.getByRole('button', { name: /More for Oldest/ })).toHaveFocus());
			expect(fold.folded).toHaveLength(1);
			expect(screen.getByText('Middle')).toBeInTheDocument();
			fold.finish();
			await waitFor(() => expect(screen.queryByText('Middle')).not.toBeInTheDocument());
		} finally {
			fold.restore();
		}
	});

	it('keeps focus in place and says so when the last draft is deleted', async () => {
		saveDraft({ ...values, title: 'Only' });
		render(<DraftList />);
		await userEvent.click(screen.getByRole('button', { name: /More for Only/ }));
		await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
		await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
		await waitFor(() => expect(screen.getByText('Draft deleted')).toHaveFocus());
	});

	it('keeps the draft when the delete is cancelled', async () => {
		saveDraft({ ...values, title: 'Keeper' });
		render(<DraftList />);
		await userEvent.click(screen.getByRole('button', { name: /More for Keeper/ }));
		await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
		await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
		expect(screen.getByText('Keeper')).toBeInTheDocument();
		expect(listDrafts()).toHaveLength(1);
	});

	it('fills in the Audience and voting conditions of a draft saved before they existed', () => {
		const { audience: _audience, invitees: _invitees, eligibility: _eligibility, ...old } = values;
		storeRaw([{ id: 'd1', savedAt: '', values: old }]);
		expect(listDrafts()[0].values).toMatchObject({ audience: 'public', invitees: { users: [] }, eligibility: null });
	});

	it('skips a malformed draft instead of hiding them all', () => {
		storeRaw([{ id: 'd1', savedAt: '', values }, { id: 'd2', savedAt: '' }]);
		expect(listDrafts().map((draft) => draft.id)).toEqual(['d1']);
	});
});
