import { getMyProfile } from '@/lib/api/services/users';
import type { Gender } from '@/types/user';

// One request for every card on the page that wants it; dropped on failure so the next card tries again
let pending: Promise<Gender | null> | null = null;

/** The signed-in viewer's own gender, for why they can't vote in a Poll; null when unset. */
export function viewerGender(): Promise<Gender | null> {
	pending ??= getMyProfile().then(
		(profile) => profile.gender ?? null,
		(error) => {
			pending = null;
			throw error;
		}
	);
	return pending;
}

/** After the viewer saves their gender, the next caller asks again. */
export function forgetViewerGender() {
	pending = null;
}
