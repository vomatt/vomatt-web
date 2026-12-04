import { render, screen, within } from '@testing-library/react';

import { PollSideCard } from '@/features/polls/components/PollSideCard';
import { META_GAP } from '@/lib/rich';

import { keepGaps } from '../../helpers/keepGaps';
import { sidePoll } from '../../helpers/sidePoll';
import { visibleText } from '../../helpers/visibleText';

jest.mock('next/link', () => {
	return function MockLink({ children, href }: { children: React.ReactNode; href: string }) {
		return <a href={href}>{children}</a>;
	};
});
jest.mock('@/contexts/LanguageContext', () => require('../../helpers/mockLanguage'));
jest.mock('@/features/polls/service', () => ({}));

const poll = sidePoll;
/** What Results are in lists: Ended Polls. */
const ended = { ...sidePoll, active: false, endTime: new Date(Date.now() - 3600_000).toISOString() };

describe('PollSideCard', () => {
	it('links each Poll under a named heading, with its turnout', () => {
		render(<PollSideCard kind="resultsIn" polls={[poll]} />);
		const card = screen.getByRole('region', { name: 'Results are in' });
		const link = within(card).getByRole('link', { name: /Bike lane on Mill Road\?/ });
		expect(link).toHaveAttribute('href', '/poll/poll-1');
		expect(within(link).getByText('1,502 voted')).toBeInTheDocument();
	});

	it.each([
		['resultsIn', 'Results are in', '/results-in'],
		['closingSoon', 'Closing soon', '/closing-soon'],
	] as const)('links the %s title to its whole feed', (kind, title, href) => {
		render(<PollSideCard kind={kind} polls={[poll]} />);
		const heading = screen.getByRole('heading', { name: title });
		expect(within(heading).getByRole('link', { name: title })).toHaveAttribute('href', href);
	});

	it('says the turnout alone for Results are in, without a time', () => {
		render(<PollSideCard kind="resultsIn" polls={[poll]} />);
		expect(screen.getByText('1,502 voted')).toBeInTheDocument();
		expect(screen.queryByText(/ends in/)).not.toBeInTheDocument();
	});

	it('says what each Poll in Results are in decided, before its turnout', () => {
		const won = { ...ended, options: [{ id: 'a', text: 'Yes', votes: 600 }, { id: 'b', text: 'No', votes: 214 }] };
		const tie = { ...ended, id: 'poll-2', options: [{ id: 'a', text: 'Yes', votes: 6 }, { id: 'b', text: 'No', votes: 6 }] };
		render(<PollSideCard kind="resultsIn" polls={[won, tie]} />);
		const [wonLink, tieLink] = within(screen.getByRole('list')).getAllByRole('link');
		expect(visibleText(within(wonLink).getByText(/won/))).toBe(`Yes won${META_GAP}1,502 voted`);
		expect(within(tieLink).getByText(/voted/).textContent).toBe(`Tie${META_GAP}1,502 voted`);
	});

	it('stamps the winner of a Poll in Results are in; a tie names no option to stamp', () => {
		const won = { ...ended, options: [{ id: 'a', text: 'Yes', votes: 600 }, { id: 'b', text: 'No', votes: 214 }] };
		const tie = { ...ended, id: 'poll-2', options: [{ id: 'a', text: 'Yes', votes: 6 }, { id: 'b', text: 'No', votes: 6 }] };
		render(<PollSideCard kind="resultsIn" polls={[won, tie]} />);
		const [wonLink, tieLink] = within(screen.getByRole('list')).getAllByRole('link');
		// The stamp is decorative: "won" already says it, so screen readers don't hear "Elected" too
		expect(within(wonLink).getByText(/won/).querySelectorAll('strong svg[aria-hidden]')).toHaveLength(1);
		expect(tieLink.querySelector('svg')).not.toBeInTheDocument();
	});

	it('says when each Poll in Closing soon ends', () => {
		render(<PollSideCard kind="closingSoon" polls={[poll]} />);
		expect(screen.getByRole('region', { name: 'Closing soon' })).toBeInTheDocument();
		expect(screen.getByText(`ends in 2h${META_GAP}1,502 voted`, keepGaps)).toBeInTheDocument();
		expect(screen.getByText(poll.title)).toHaveClass('font-medium');
	});
});
