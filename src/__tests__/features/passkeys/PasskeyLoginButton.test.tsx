import { render, screen } from '@testing-library/react';

import { PasskeyLoginButton } from '@/features/passkeys/PasskeyLoginButton';

jest.mock('@/contexts/LanguageContext', () => require('../../helpers/mockLanguage'));
jest.mock('@/lib/api/services/auth', () => ({
	getPasskeyLoginOptions: jest.fn(),
	verifyPasskeyLogin: jest.fn(),
}));

// False stands in for the server render and hydration
let mockHydrated = true;
jest.mock('@/hooks/useHydrated', () => ({ useHydrated: () => mockHydrated }));
afterEach(() => {
	mockHydrated = true;
});

const props = { onSignedIn: jest.fn(), onError: jest.fn() };

describe('PasskeyLoginButton', () => {
	it('holds its place unseen before hydration, so the form below does not drop when it shows', () => {
		mockHydrated = false;
		const { container } = render(<PasskeyLoginButton {...props} />);
		expect(container.querySelector('button')).toHaveClass('invisible');
		expect(container.querySelector('button')).toHaveTextContent('Continue with a passkey');
	});

	it('leaves no gap in a browser without passkeys', () => {
		const { container } = render(<PasskeyLoginButton {...props} />);
		expect(container).toBeEmptyDOMElement();
		expect(screen.queryByRole('button')).toBeNull();
	});
});
