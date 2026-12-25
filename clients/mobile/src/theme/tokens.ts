/** @format */

import { Platform } from 'react-native';

export type ThemeMode = 'dark' | 'light';

export interface XernerxPalette {
	isDark: boolean;
	background: string;
	foreground: string;
	cardSurface: string;
	wellSurface: string;
	border: string;
	borderSubtle: string;
	borderStrong: string;
	text: string;
	textMuted: string;
	accent: string;
	accentReadable: string;
	accentContrast: string;
	accentSoft: string;
	accentBorder: string;
	accentGreen: string;
	accentGreenSoft: string;
	accentOrange: string;
	accentOrangeSoft: string;
	accentRed: string;
	accentRedSoft: string;
}

export const RADII = {
	card: 24, // rounded-3xl
	control: 16, // rounded-2xl
	row: 12, // rounded-xl
	pill: 9999, // rounded-full
} as const;

export const SPACING = {
	xs: 6,
	sm: 10,
	md: 16, // --ui-gap default
	lg: 22,
	xl: 28,
} as const;

export const FONTS = {
	mono: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) as string,
} as const;

export const ACCENT_PRESETS = [
	{ name: 'Xerple', hex: '#8b7cf6' },
	{ name: 'Indigo', hex: '#6366f1' },
	{ name: 'Cyan', hex: '#06b6d4' },
	{ name: 'Emerald', hex: '#10b981' },
	{ name: 'Coral', hex: '#fb7185' },
	{ name: 'Gold', hex: '#f59e0b' },
	{ name: 'Magenta', hex: '#d946ef' },
	{ name: 'Monochrome', hex: '#fafafa' },
] as const;

export function normalizeHex(hex?: string | null): string {
	if (!hex || typeof hex !== 'string') return '#8b7cf6';
	const clean = hex.trim();
	if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toLowerCase();
	return '#8b7cf6';
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
	const clean = normalizeHex(hex).slice(1);
	const num = parseInt(clean, 16);
	return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function withAlpha(hex: string, alpha: number): string {
	const { r, g, b } = hexToRgb(hex);
	return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function relativeLuminance(hex: string): number {
	const { r, g, b } = hexToRgb(hex);
	const toLinear = (c: number) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
	};
	return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function buildPalette(isDark: boolean, rawAccent?: string | null): XernerxPalette {
	const accent = normalizeHex(rawAccent);
	const lum = relativeLuminance(accent);

	let accentReadable = accent;
	if (!isDark && lum > 0.74) {
		accentReadable = '#18181b';
	} else if (isDark && lum < 0.08) {
		accentReadable = '#fafafa';
	}

	const accentContrast = lum > 0.6 ? '#09090b' : '#fafafa';
	const background = isDark ? '#09090b' : '#fafafa';
	const foreground = isDark ? '#18181b' : '#f4f4f5';
	const border = isDark ? '#f4f4f5' : '#53535b';
	const accentGreen = isDark ? '#39ff14' : '#16a34a';
	const accentOrange = '#ff6600';
	const accentRed = '#ff3333';

	return {
		isDark,
		background,
		foreground,
		cardSurface: isDark ? 'rgba(24, 24, 27, 0.78)' : 'rgba(244, 244, 245, 0.88)',
		wellSurface: isDark ? 'rgba(9, 9, 11, 0.65)' : 'rgba(250, 250, 250, 0.85)',
		border,
		borderSubtle: withAlpha(border, isDark ? 0.12 : 0.14),
		borderStrong: withAlpha(border, isDark ? 0.22 : 0.25),
		text: isDark ? '#fafafa' : '#09090b',
		textMuted: isDark ? '#a1a1aa' : '#52525b',
		accent,
		accentReadable,
		accentContrast,
		accentSoft: withAlpha(accent, 0.14),
		accentBorder: withAlpha(accent, 0.35),
		accentGreen,
		accentGreenSoft: withAlpha(accentGreen, 0.14),
		accentOrange,
		accentOrangeSoft: withAlpha(accentOrange, 0.14),
		accentRed,
		accentRedSoft: withAlpha(accentRed, 0.14),
	};
}
