/** @format */

import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { buildPalette, type ThemeMode, type XernerxPalette } from './tokens';

interface ThemeContextValue {
	mode: ThemeMode;
	palette: XernerxPalette;
}

const DEFAULT_ACCENT = '#8b7cf6';
const ThemeContext = createContext<ThemeContextValue | null>(null);

export function XernerxThemeProvider({ children }: { children: React.ReactNode }) {
	const colorScheme = useColorScheme();
	const mode: ThemeMode = colorScheme === 'light' ? 'light' : 'dark';
	const palette = useMemo(() => buildPalette(mode === 'dark', DEFAULT_ACCENT), [mode]);

	return <ThemeContext.Provider value={{ mode, palette }}>{children}</ThemeContext.Provider>;
}

export function useXernerxTheme(): ThemeContextValue {
	const ctx = useContext(ThemeContext);
	if (!ctx) throw new Error('useXernerxTheme must be used inside XernerxThemeProvider');
	return ctx;
}
