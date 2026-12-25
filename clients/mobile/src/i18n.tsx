/** @format */

import { useMemo } from 'react';
import { createTranslator, detectSystemLocale, type PulseLocale, type PulseTranslator } from '@xernerx/pulse-shared';

export function usePulseI18n(): { locale: PulseLocale; t: PulseTranslator } {
	const locale = useMemo(() => detectSystemLocale(), []);
	const t = useMemo(() => createTranslator(locale), [locale]);
	return { locale, t };
}
