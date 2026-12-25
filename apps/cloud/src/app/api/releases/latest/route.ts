/** @format */

import { NextResponse } from 'next/server';

const REPO = 'Xernerx/pulse';
const RELEASES_PAGE_URL = `https://github.com/${REPO}/releases`;

interface GitHubAsset {
	name: string;
	browser_download_url: string;
	size: number;
}

interface GitHubRelease {
	tag_name: string;
	name: string;
	html_url: string;
	draft: boolean;
	prerelease: boolean;
	published_at: string;
	assets: GitHubAsset[];
}

export async function GET() {
	try {
		const headers: Record<string, string> = {
			Accept: 'application/vnd.github+json',
			'User-Agent': 'Xernerx-Pulse-Cloud',
		};
		if (process.env.GITHUB_TOKEN) {
			headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
		}

		const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=25`, {
			headers,
			next: { revalidate: 300 },
		});

		if (!res.ok) {
			return NextResponse.json(
				{
					desktop: null,
					mobile: null,
					releasesUrl: RELEASES_PAGE_URL,
				},
				{ status: 200 }
			);
		}

		const releases = (await res.json()) as GitHubRelease[];
		const published = releases.filter((r) => !r.draft && !r.prerelease);

		const desktopRel =
			published.find((r) => r.tag_name.startsWith('desktop@') && r.assets.some((a) => /\.(exe|dmg|AppImage)$/i.test(a.name))) ?? published.find((r) => r.tag_name.startsWith('desktop@')) ?? null;

		const mobileRel = published.find((r) => r.tag_name.startsWith('mobile@') && r.assets.some((a) => /\.apk$/i.test(a.name))) ?? published.find((r) => r.tag_name.startsWith('mobile@')) ?? null;

		const findAsset = (rel: GitHubRelease | null, pattern: RegExp) => {
			if (!rel) return null;
			const asset = rel.assets.find((a) => pattern.test(a.name));
			return asset ? { name: asset.name, url: asset.browser_download_url, size: asset.size } : null;
		};

		return NextResponse.json({
			desktop: desktopRel
				? {
						tag: desktopRel.tag_name,
						version: desktopRel.tag_name.replace(/^desktop@/, ''),
						publishedAt: desktopRel.published_at,
						htmlUrl: desktopRel.html_url,
						assets: {
							windows: findAsset(desktopRel, /\.exe$/i),
							macos: findAsset(desktopRel, /\.dmg$/i),
							linux: findAsset(desktopRel, /\.AppImage$/i),
						},
					}
				: null,
			mobile: mobileRel
				? {
						tag: mobileRel.tag_name,
						version: mobileRel.tag_name.replace(/^mobile@/, ''),
						publishedAt: mobileRel.published_at,
						htmlUrl: mobileRel.html_url,
						assets: {
							android: findAsset(mobileRel, /\.apk$/i),
						},
					}
				: null,
			releasesUrl: RELEASES_PAGE_URL,
		});
	} catch {
		return NextResponse.json({
			desktop: null,
			mobile: null,
			releasesUrl: RELEASES_PAGE_URL,
		});
	}
}
