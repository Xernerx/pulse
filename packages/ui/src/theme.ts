/** @format */

export type ThemeMode = 'dark' | 'light';

export const XERNERX_DEFAULT_ACCENT = '#8b7cf6';

export function getSystemThemeMode(): ThemeMode {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark';
	return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function applySystemTheme(): ThemeMode {
	const mode = getSystemThemeMode();
	if (typeof document === 'undefined') return mode;
	const root = document.documentElement;
	if (mode === 'dark') {
		root.classList.add('dark');
	} else {
		root.classList.remove('dark');
	}
	root.style.setProperty('--accent', XERNERX_DEFAULT_ACCENT);
	root.style.setProperty('--accent-readable', XERNERX_DEFAULT_ACCENT);
	root.style.setProperty('--accent-contrast', '#fafafa');
	return mode;
}

/**
 * Inline script string to sync Light/Dark mode with OS/device preference before first paint (no manual override).
 */
export const THEME_INIT_SCRIPT = `(function(){try{var mq=window.matchMedia('(prefers-color-scheme: light)');var sync=function(){var r=document.documentElement;if(mq.matches)r.classList.remove('dark');else r.classList.add('dark');r.style.setProperty('--accent','${XERNERX_DEFAULT_ACCENT}');r.style.setProperty('--accent-readable','${XERNERX_DEFAULT_ACCENT}');r.style.setProperty('--accent-contrast','#fafafa');};sync();if(mq.addEventListener)mq.addEventListener('change',sync);else if(mq.addListener)mq.addListener(sync);}catch(e){document.documentElement.classList.add('dark');}})();`;
