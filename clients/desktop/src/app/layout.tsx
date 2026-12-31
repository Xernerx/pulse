/** @format */

import type { Metadata } from 'next';
import { Cascadia_Code, Fredoka } from 'next/font/google';
import { THEME_INIT_SCRIPT, ThemeScript, XernerxProvider } from '@xernerx/pulse-ui';
import './globals.css';

const fredoka = Fredoka({
	subsets: ['latin'],
	weight: ['300', '400', '500', '600', '700'],
	variable: '--font-fredoka',
	display: 'swap',
});

const cascadia = Cascadia_Code({
	subsets: ['latin'],
	weight: ['400', '600', '700'],
	variable: '--font-cascadia',
	display: 'swap',
});

export const metadata: Metadata = {
	title: 'Xernerx Pulse — Desktop',
	description: 'Local-first Wake-on-LAN & Device Mesh by Xernerx Studios',
	icons: {
		icon: '/brand/icon.png',
	},
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
	return (
		<html lang="nl" suppressHydrationWarning className={`dark ${fredoka.variable} ${cascadia.variable}`}>
			<head>
				<script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
			</head>
			<body className="min-h-screen antialiased">
				<ThemeScript />
				<XernerxProvider theme={{ defaultTheme: 'system', defaultAccent: '#8b7cf6' }} sidebar={{ defaultState: 'open', persistState: true }} shortcuts refresh>
					{children}
				</XernerxProvider>
			</body>
		</html>
	);
}
