'use client';

import { useState } from 'react';

import { PillGroup } from '@/components/PillGroup';
import { Button } from '@/components/ui/Button';
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/Dialog';
import { FieldError } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Switch } from '@/components/ui/Switch';
import { useLanguage } from '@/contexts/LanguageContext';
import { BIRTHDAY_MIN, latestBirthday } from '@/features/profiles/birthday';
import { genderLabel } from '@/features/profiles/name';
import { aboutHref } from '@/lib/aboutSite';
import { apiErrorText } from '@/lib/api/error-text';
import { editProfile } from '@/lib/api/services/users';
import { settle } from '@/lib/api/settle';
import { type Gender, GENDERS } from '@/types/user';

import { describeEligibility, fieldsAsked } from '../eligibility';
import type { Eligibility, EligibilityGap } from '../schema';
import { forgetViewerGender } from '../viewerGender';

type Props = {
	open: boolean;
	eligibility: Eligibility;
	/** What the profile lacks for this Poll; the sheet asks only for these. */
	missing: EligibilityGap[];
	onCancel: () => void;
	/** Runs once the profile is saved; the caller then casts. */
	onSaved: () => void;
};

type Problem = 'consent' | 'gender' | 'birthday' | 'birthdayRange';

/**
 * Asks a voter for what a Poll's conditions need before their first vote: the consent, gender or
 * birthday their profile lacks. Cancel saves nothing; Save and vote saves, then the caller casts.
 */
export function EligibilitySheet({ open, eligibility, missing, onCancel, onSaved }: Props) {
	const { t, currentLanguage } = useLanguage();
	const [consent, setConsent] = useState(false);
	const [gender, setGender] = useState<Gender | undefined>();
	const [birthday, setBirthday] = useState('');
	const [problems, setProblems] = useState<Problem[]>([]);
	const [saving, setSaving] = useState(false);
	const [failure, setFailure] = useState('');
	const asks = (gap: EligibilityGap) => missing.includes(gap);

	const save = async (event: React.FormEvent) => {
		event.preventDefault();
		const found: Problem[] = [];
		if (asks('CONSENT') && !consent) found.push('consent');
		if (asks('GENDER') && !gender) found.push('gender');
		if (asks('BIRTHDAY')) {
			if (!birthday) found.push('birthday');
			else if (birthday < BIRTHDAY_MIN || birthday > latestBirthday()) found.push('birthdayRange');
		}
		setProblems(found);
		setFailure('');
		if (found.length) return;
		setSaving(true);
		const result = await settle(
			editProfile({
				eligibilityConsent: asks('CONSENT') ? true : undefined,
				gender: asks('GENDER') ? gender : undefined,
				birthday: asks('BIRTHDAY') ? birthday : undefined,
			})
		).finally(() => setSaving(false));
		if (result.ok) {
			if (asks('GENDER')) forgetViewerGender();
			onSaved();
		}
		else setFailure(apiErrorText(t, result, 'account.saveFailed'));
	};
	const clear = (problem: Problem) => setProblems((current) => current.filter((item) => item !== problem));

	return (
		<Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
			<DialogContent className="sm:max-w-md" closeLabel={t('common.close')}>
				<form onSubmit={save} noValidate>
					<DialogHeader>
						<DialogTitle>{t('poll.eligibility.sheetTitle')}</DialogTitle>
						<DialogDescription>
							{t('poll.eligibility.forGroup', {
								conditions: describeEligibility(eligibility, t, currentLanguage, { midSentence: true }) ?? '',
							})}{' '}
							{t('poll.eligibility.sheetUses', { fields: t(`poll.eligibility.${fieldsAsked(eligibility)}`) })}
						</DialogDescription>
					</DialogHeader>
					<DialogBody className="space-y-5">
						{asks('GENDER') && (
							<div>
								<PillGroup
									legend={t('profile.gender')}
									value={gender}
									onChange={(value) => {
										setGender(value);
										clear('gender');
									}}
									options={GENDERS.map((value) => ({ value, label: genderLabel(t, value) }))}
								/>
								{problems.includes('gender') && <FieldError className="mt-1.5">{t('poll.eligibility.genderRequired')}</FieldError>}
							</div>
						)}
						{asks('BIRTHDAY') && (
							<div className="flex flex-col gap-1.5">
								<label htmlFor="eligibility-birthday" className="text-caption-1 font-medium text-foreground">
									{t('profile.birthday')}
								</label>
								<Input
									id="eligibility-birthday"
									type="date"
									value={birthday}
									onChange={(event) => {
										setBirthday(event.target.value);
										clear('birthday');
										clear('birthdayRange');
									}}
									min={BIRTHDAY_MIN}
									max={latestBirthday()}
									autoComplete="bday"
									aria-invalid={problems.includes('birthday') || problems.includes('birthdayRange')}
								/>
								{problems.includes('birthday') && <FieldError className="mt-1.5">{t('poll.eligibility.birthdayRequired')}</FieldError>}
								{problems.includes('birthdayRange') && <FieldError className="mt-1.5">{t('profile.birthdayInvalid')}</FieldError>}
							</div>
						)}
						{asks('CONSENT') && (
							<div>
								<label htmlFor="eligibility-consent-sheet" className="flex cursor-pointer items-start justify-between gap-4">
									<span className="flex flex-col gap-0.5">
										<span id="eligibility-consent-sheet-label" className="text-body-4 font-medium text-foreground">
											{t('poll.eligibility.consent')}
										</span>
										<span id="eligibility-consent-sheet-hint" className="text-caption-1 text-muted-foreground">
											{t('poll.eligibility.consentHint')}{' '}
											{/* A new tab: leaving would lose the pick waiting on this sheet */}
											<a
												href={aboutHref('privacy-policy', currentLanguage)}
												target="_blank"
												rel="noopener"
												className="underline underline-offset-2"
											>
												{t('common.privacyPolicy')}
											</a>
										</span>
									</span>
									<Switch
										id="eligibility-consent-sheet"
										aria-labelledby="eligibility-consent-sheet-label"
										aria-describedby="eligibility-consent-sheet-hint"
										checked={consent}
										onCheckedChange={(value) => {
											setConsent(value);
											clear('consent');
										}}
									/>
								</label>
								{problems.includes('consent') && <FieldError className="mt-1.5">{t('poll.eligibility.consentRequired')}</FieldError>}
							</div>
						)}
						{failure && <FieldError className="mt-1.5">{failure}</FieldError>}
					</DialogBody>
					<DialogFooter>
						<Button type="button" size="md" variant="outline" onClick={onCancel}>
							{t('common.cancel')}
						</Button>
						<Button type="submit" size="md" loading={saving}>
							{t('poll.eligibility.confirm')}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
