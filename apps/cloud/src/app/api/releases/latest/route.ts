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

function parseSemver(version: string): [number, number, number] {
	const clean = version.replace(/^[^0-9]*/, '').split('-')[0] || '';
	const [maj = 0, min = 0, pat = 0] = clean.split('.').map((n) => Number.parseInt(n, 10) || 0);
	return [maj, min, pat];
}

function compareReleasesDesc(a: GitHubRelease, b: GitHubRelease, prefix: string): number {
	const [aMaj, aMin, aPat] = parseSemver(a.tag_name.slice(prefix.length));
	const [bMaj, bMin, bPat] = parseSemver(b.tag_name.slice(prefix.length));
	if (aMaj !== bMaj) return bMaj - aMaj;
	if (aMin !== bMin) return bMin - aMin;
	if (aPat !== bPat) return bPat - aPat;
	return new Date(b.published_at || 0).getTime() - new Date(a.published_at || 0).getTime();
}

function findLatestAsset(releases: GitHubRelease[], prefix: string, pattern: RegExp) {
	for (const rel of releases) {
		const asset = rel.assets.find((a) => pattern.test(a.name));
		if (asset) {
			return {
				name: asset.name,
				url: asset.browser_download_url,
				size: asset.size,
				version: rel.tag_name.slice(prefix.length),
			};
		}
	}
	return null;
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

		const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`, {
			headers,
			next: { revalidate: 30 },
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

		const desktopReleases = published.filter((r) => r.tag_name.startsWith('desktop@')).sort((a, b) => compareReleasesDesc(a, b, 'desktop@'));

		const mobileReleases = published.filter((r) => r.tag_name.startsWith('mobile@')).sort((a, b) => compareReleasesDesc(a, b, 'mobile@'));

		const desktopRel = desktopReleases.find((r) => r.assets.some((a) => /\.(exe|dmg|AppImage)$/i.test(a.name))) ?? desktopReleases[0] ?? null;

		const mobileRel = mobileReleases.find((r) => r.assets.some((a) => /\.apk$/i.test(a.name))) ?? mobileReleases[0] ?? null;

		return NextResponse.json(
			{
				desktop: desktopRel
					? {
							tag: desktopRel.tag_name,
							version: desktopRel.tag_name.replace(/^desktop@/, ''),
							publishedAt: desktopRel.published_at,
							htmlUrl: desktopRel.html_url,
							assets: {
								windows: findLatestAsset(desktopReleases, 'desktop@', /\.exe$/i),
								macos: findLatestAsset(desktopReleases, 'desktop@', /\.dmg$/i),
								linux: findLatestAsset(desktopReleases, 'desktop@', /\.AppImage$/i),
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
								android: findLatestAsset(mobileReleases, 'mobile@', /\.apk$/i),
							},
						}
					: null,
				releasesUrl: RELEASES_PAGE_URL,
			},
			{
				headers: {
					'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
				},
			}
		);
	} catch {
		return NextResponse.json({
			desktop: null,
			mobile: null,
			releasesUrl: RELEASES_PAGE_URL,
		});
	}
}
