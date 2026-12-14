import { toLocaleTag } from '@/lib/locale';
import type { LanguageCode } from '@/types';

import type { Eligibility } from './schema';

type Translate = (key: string, values?: Record<string, string>) => string;

/** Whether the Poll limits who may vote. An empty object counts as none, as the API stores it. */
export function hasConditions(eligibility: Eligibility | null | undefined): eligibility is Eligibility {
	return !!eligibility && (!!eligibility.genders?.length || !!eligibility.ageBands?.length);
}

/**
 * Who may vote, in a phrase: "Women aged 18–29", "People aged 30–39 or 40–49", "Women or other genders".
 * Capitalized to start a sentence unless `midSentence` ("This poll is for women aged 18–29.").
 * Null without conditions.
 */
export function describeEligibility(
	eligibility: Eligibility | null | undefined,
	t: Translate,
	language: LanguageCode,
	{ midSentence = false } = {}
): string | null {
	if (!hasConditions(eligibility)) return null;
	const list = new Intl.ListFormat(toLocaleTag(language), { type: 'disjunction' });
	const genders = eligibility.genders?.length
		? list.format(eligibility.genders.map((gender) => t(`eligibility.genderInPhrase.${gender}`)))
		: null;
	const ages = eligibility.ageBands?.length
		? list.format(eligibility.ageBands.map((band) => t(`eligibility.age.${band}`)))
		: null;
	const phrase = genders && ages ? t('eligibility.both', { genders, ages }) : ages ? t('eligibility.agesOnly', { ages }) : genders!;
	if (midSentence) return phrase;
	return phrase.charAt(0).toLocaleUpperCase(toLocaleTag(language)) + phrase.slice(1);
}

/** The profile fields a Poll's conditions read, for "we use the gender and birthday in your profile". */
export function fieldsAsked(eligibility: Eligibility): 'fieldsGender' | 'fieldsBirthday' | 'fieldsBoth' {
	if (eligibility.genders?.length && eligibility.ageBands?.length) return 'fieldsBoth';
	return eligibility.genders?.length ? 'fieldsGender' : 'fieldsBirthday';
}
