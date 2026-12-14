import { cookies } from 'next/headers';

import en from '@/locales/en.json';
import zh from '@/locales/zh.json';
import type { LanguageCode } from '@/types';

import { interpolate, type TranslationValues } from './interpolate';
import { toLocaleTag } from './locale';

/**
 * Reads the user's preferred language from cookies/headers
 * and returns both the frontend code and its locale tag.
 */
export async function getServerLocale(): Promise<{
	language: LanguageCode;
	localeTag: string;
}> {
	let lang: LanguageCode = 'en';

	try {
		const cookieStore = await cookies();
		const cookieLanguage = cookieStore.get('preferred-language')?.value;
		// On a first visit the proxy sets this cookie on the response; Next shows it to cookies() too
		if (cookieLanguage) lang = cookieLanguage.startsWith('zh') ? 'zh' : 'en';
	} catch {
		// fallback to 'en'
	}

	return {
		language: lang,
		localeTag: toLocaleTag(lang),
	};
}

/** The user's language and its strings, for server-rendered text like page titles. */
export async function getServerMessages() {
	const { language } = await getServerLocale();
	return { language, messages: language === 'zh' ? zh : en };
}

/** `t` for server-rendered text, reading the same strings as useLanguage() in components. */
export async function getServerT() {
	const { language, messages } = await getServerMessages();
	const t = (key: string, values?: TranslationValues) => {
		const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages);
		if (typeof text !== 'string') return key;
		return values ? interpolate(text, values) : text;
	};
	return { language, t };
}
