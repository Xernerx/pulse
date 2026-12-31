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
	title: 'Xernerx Pulse — Cloud WOL & Device Mesh',
	description: '1 Account, 1 Place, 1 Setup — Wake-on-LAN & Device Control by Xernerx Studios',
	icons: {
		icon: '/brand/icon.png',
		apple: '/brand/icon.png',
	},
	openGraph: {
		title: 'Xernerx Pulse',
		description: 'Wake • Monitor • Control — Standalone Cloud-Account WOL & Device Mesh by Xernerx Studios',
		images: [{ url: '/brand/banner.png', width: 1408, height: 768, alt: 'Xernerx Pulse Banner' }],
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
