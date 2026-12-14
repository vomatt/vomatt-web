import { describeEligibility, hasConditions } from '@/features/polls/eligibility';
import { interpolate, type TranslationValues } from '@/lib/interpolate';
import en from '@/locales/en.json';
import zh from '@/locales/zh.json';

const translator = (messages: object) => (key: string, values?: TranslationValues) => {
	const text = key.split('.').reduce<any>((node, part) => node?.[part], messages);
	return values ? interpolate(text, values) : text;
};

describe('describeEligibility()', () => {
	const t = translator(en);

	it('names the genders and ages together', () => {
		expect(describeEligibility({ genders: ['FEMALE'], ageBands: ['18-29'] }, t, 'en')).toBe('Women aged 18–29');
	});

	it('joins several values of one kind with "or"', () => {
		expect(describeEligibility({ ageBands: ['30-39', '40-49', '60+'] }, t, 'en')).toBe('People aged 30–39, 40–49, or 60+');
		expect(describeEligibility({ genders: ['FEMALE', 'OTHER'] }, t, 'en')).toBe('Women or other genders');
	});

	it('stays lower-case mid-sentence', () => {
		const midSentence = { midSentence: true };
		expect(describeEligibility({ genders: ['FEMALE'], ageBands: ['18-29'] }, t, 'en', midSentence)).toBe('women aged 18–29');
		expect(describeEligibility({ ageBands: ['60+'] }, t, 'en', midSentence)).toBe('people aged 60+');
	});

	it('reads in Chinese with the age before the group', () => {
		expect(describeEligibility({ genders: ['FEMALE'], ageBands: ['18-29'] }, translator(zh), 'zh')).toBe('18–29 歲的女性');
	});

	it('is null without conditions, including an empty object', () => {
		expect(describeEligibility(null, t, 'en')).toBeNull();
		expect(describeEligibility({}, t, 'en')).toBeNull();
		expect(hasConditions({ genders: [] })).toBe(false);
	});
});
