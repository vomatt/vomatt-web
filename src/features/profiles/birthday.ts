/** The earliest birthday the API accepts. */
export const BIRTHDAY_MIN = '1900-01-01';

/** Yesterday in Asia/Taipei as yyyy-MM-dd, the API's latest accepted birthday. */
export const latestBirthday = () =>
	new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });
