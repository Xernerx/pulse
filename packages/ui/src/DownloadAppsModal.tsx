/** @format */

'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Loader2, Monitor, RefreshCw, Smartphone } from 'lucide-react';
import type { PulseTranslator } from '@xernerx/pulse-shared';
import { Badge, Button, Card } from '@xernerx/react-ui';
import { Modal } from './Modal';

interface ReleaseAssetInfo {
	name: string;
	url: string;
	size: number;
}

interface LatestReleasesPayload {
	desktop: {
		tag: string;
		version: string;
		publishedAt: string;
		htmlUrl: string;
		assets: {
			windows: ReleaseAssetInfo | null;
			macos: ReleaseAssetInfo | null;
			linux: ReleaseAssetInfo | null;
		};
	} | null;
	mobile: {
		tag: string;
		version: string;
		publishedAt: string;
		htmlUrl: string;
		assets: {
			android: ReleaseAssetInfo | null;
		};
	} | null;
	releasesUrl: string;
}

const DEFAULT_RELEASES_URL = 'https://github.com/Xernerx/pulse/releases';

function detectHostOs(): 'windows' | 'macos' | 'linux' {
	if (typeof navigator === 'undefined') return 'windows';
	const ua = navigator.userAgent.toLowerCase();
	if (ua.includes('mac')) return 'macos';
	if (ua.includes('linux') && !ua.includes('android')) return 'linux';
	return 'windows';
}

function formatMb(bytes?: number): string {
	if (!bytes || bytes <= 0) return '';
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isNewerSemver(latest?: string | null, current?: string | null): boolean {
	if (!latest || !current) return false;
	const a = latest
		.replace(/^v/i, '')
		.split('.')
		.map((n) => Number.parseInt(n, 10) || 0);
	const b = current
		.replace(/^v/i, '')
		.split('.')
		.map((n) => Number.parseInt(n, 10) || 0);
	const len = Math.max(a.length, b.length, 3);
	for (let i = 0; i < len; i += 1) {
		const av = a[i] ?? 0;
		const bv = b[i] ?? 0;
		if (av > bv) return true;
		if (av < bv) return false;
	}
	return false;
}

export interface DesktopAutoUpdateState {
	status: 'checking' | 'waiting-for-assets' | 'downloading' | 'ready' | 'installing' | 'up-to-date' | 'error';
	progress: number;
	downloaded: boolean;
	downloading: boolean;
	installing?: boolean;
	latestVersion?: string | null;
	error?: string | null;
}

export interface DownloadAppsModalProps {
	open: boolean;
	onClose: () => void;
	apiBaseUrl?: string;
	currentDesktopVersion?: string;
	currentMobileVersion?: string;
	desktopAutoUpdate?: DesktopAutoUpdateState;
	onInstallDesktopUpdate?: () => void | Promise<void>;
	onCheckDesktopUpdate?: () => void | Promise<void>;
	onReleasesLoaded?: (info: { latestDesktopVersion?: string; desktopUpdateAvailable: boolean; desktopDownloadUrl?: string }) => void;
	t: PulseTranslator;
}

export function DownloadAppsModal({
	open,
	onClose,
	apiBaseUrl = '',
	currentDesktopVersion,
	currentMobileVersion,
	desktopAutoUpdate,
	onInstallDesktopUpdate,
	onCheckDesktopUpdate,
	onReleasesLoaded,
	t,
}: DownloadAppsModalProps) {
	const [loading, setLoading] = useState(false);
	const [data, setData] = useState<LatestReleasesPayload | null>(null);
	const detectedOs = detectHostOs();
	const onReleasesLoadedRef = useRef(onReleasesLoaded);
	onReleasesLoadedRef.current = onReleasesLoaded;
	const inFlightRef = useRef(false);

	const fetchLatest = useCallback(
		async (bypassCache = false) => {
			if (inFlightRef.current) return;
			inFlightRef.current = true;
			setLoading(true);
			const base = apiBaseUrl ? `${apiBaseUrl.replace(/\/+$/, '')}/api/releases/latest` : '/api/releases/latest';
			const endpoint = bypassCache ? `${base}?t=${Date.now()}` : base;
			try {
				const r = await fetch(endpoint, { cache: 'no-store' });
				if (!r.ok) throw new Error('failed');
				const payload = (await r.json()) as LatestReleasesPayload;
				setData(payload);
				const latestVer = payload.desktop?.version;
				const primary =
					payload.desktop?.assets[detectedOs]?.url ||
					payload.desktop?.assets.windows?.url ||
					payload.desktop?.assets.macos?.url ||
					payload.desktop?.assets.linux?.url ||
					payload.desktop?.htmlUrl;
				onReleasesLoadedRef.current?.({
					latestDesktopVersion: latestVer,
					desktopUpdateAvailable: isNewerSemver(latestVer, currentDesktopVersion),
					desktopDownloadUrl: primary,
				});
			} catch {
				setData(
					(prev) =>
						prev ?? {
							desktop: null,
							mobile: null,
							releasesUrl: DEFAULT_RELEASES_URL,
						}
				);
			} finally {
				inFlightRef.current = false;
				setLoading(false);
			}
		},
		[apiBaseUrl, currentDesktopVersion, detectedOs]
	);

	useEffect(() => {
		if (!open) return;
		void fetchLatest(false);
	}, [open, fetchLatest]);

	const desktop = data?.desktop;
	const mobile = data?.mobile;
	const releasesUrl = data?.releasesUrl || DEFAULT_RELEASES_URL;
	const effectiveDesktopVersion = desktop?.version || desktopAutoUpdate?.latestVersion || undefined;
	const desktopUpdateAvailable = isNewerSemver(effectiveDesktopVersion, currentDesktopVersion);
	const mobileUpdateAvailable = isNewerSemver(mobile?.version, currentMobileVersion);
	const autoDownloading = Boolean(desktopAutoUpdate?.downloading || desktopAutoUpdate?.status === 'downloading');
	const autoInstalling = Boolean(desktopAutoUpdate?.installing || desktopAutoUpdate?.status === 'installing');
	const autoReady = Boolean(desktopUpdateAvailable && (desktopAutoUpdate?.downloaded || desktopAutoUpdate?.status === 'ready'));
	const autoBusy = autoDownloading || autoInstalling;
	const autoProgress = Math.max(0, Math.min(100, desktopAutoUpdate?.progress || 0));

	const osLabels: Record<'windows' | 'macos' | 'linux', string> = {
		windows: 'Windows (.exe)',
		macos: 'macOS (.dmg)',
		linux: 'Linux (.AppImage)',
	};

	const primaryAsset = desktop?.assets[detectedOs] || desktop?.assets.windows || desktop?.assets.macos || desktop?.assets.linux || null;
	const primaryOs: 'windows' | 'macos' | 'linux' = desktop?.assets[detectedOs] ? detectedOs : desktop?.assets.windows ? 'windows' : desktop?.assets.macos ? 'macos' : 'linux';

	const secondaryOsList = (['windows', 'macos', 'linux'] as const).filter((k) => k !== primaryOs && Boolean(desktop?.assets[k]));

	return (
		<Modal open={open} onClose={onClose} title={t('download.title')} subtitle={t('download.subtitle')} maxWidth="max-w-lg">
			{loading && !data ? (
				<div className="flex items-center justify-center gap-2 py-10 text-xs text-(--text-muted)">
					<Loader2 className="h-4 w-4 animate-spin text-(--accent)" />
					<span>{t('download.loading')}</span>
				</div>
			) : (
				<div className="space-y-3">
					{/* Desktop Release & App Update Card */}
					<Card variant="recessed" size="md">
						<div className="flex items-start justify-between gap-3">
							<div className="flex items-center gap-3">
								<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[0.75rem] [corner-shape:squircle] border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
									<Monitor className="h-5 w-5" />
								</div>
								<div>
									<div className="flex flex-wrap items-center gap-1.5">
										<h3 className="text-sm font-bold text-(--text)">{t('download.desktopTitle')}</h3>
										{effectiveDesktopVersion && <Badge variant={desktopUpdateAvailable ? 'green' : 'accent'}>v{effectiveDesktopVersion}</Badge>}
										{autoReady && effectiveDesktopVersion ? (
											<Badge variant="green">{t('update.ready', { version: effectiveDesktopVersion })}</Badge>
										) : desktopUpdateAvailable && effectiveDesktopVersion ? (
											<Badge variant="green">{t('update.available', { version: effectiveDesktopVersion })}</Badge>
										) : currentDesktopVersion && effectiveDesktopVersion ? (
											<Badge variant="muted">{t('update.upToDate')}</Badge>
										) : null}
									</div>
									<p className="mt-0.5 text-xs text-(--text-muted)">
										{currentDesktopVersion ? `${t('update.current')}: v${currentDesktopVersion} • ${t('download.desktopSub')}` : t('download.desktopSub')}
									</p>
								</div>
							</div>

							{currentDesktopVersion && (
								<Button
									size="sm"
									variant="secondary"
									disabled={loading || autoBusy}
									onClick={() => {
										void fetchLatest(true);
										void onCheckDesktopUpdate?.();
									}}
									title={t('update.checkBtn')}
									aria-label={t('update.checkBtn')}
									className="shrink-0"
								>
									<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
								</Button>
							)}
						</div>

						{autoBusy && (
							<div className="mt-3 space-y-1.5 rounded-xl border border-(--accent)/25 bg-(--foreground)/40 p-2.5">
								<div className="flex items-center justify-between text-[11px] font-semibold text-(--text)">
									<span className="flex items-center gap-1.5">
										<Loader2 className="h-3.5 w-3.5 animate-spin text-(--accent)" />
										{autoInstalling
											? t('update.installing')
											: t('update.downloadingProgress', { version: effectiveDesktopVersion || 'latest', progress: Math.max(1, autoProgress) })}
									</span>
									<span className="font-mono text-(--accent)">{autoInstalling ? '100%' : `${Math.max(1, autoProgress)}%`}</span>
								</div>
								<div className="h-1.5 w-full overflow-hidden rounded-full bg-(--border)/20">
									<div
										className="h-full rounded-full bg-(--accent) transition-all duration-200"
										style={{ width: `${autoInstalling ? 100 : Math.max(4, autoProgress)}%` }}
									/>
								</div>
							</div>
						)}

						<div className="mt-3.5 flex flex-wrap items-center gap-2">
							{desktopUpdateAvailable && onInstallDesktopUpdate ? (
								<Button
									variant="primary"
									size="sm"
									disabled={autoBusy}
									onClick={() => void onInstallDesktopUpdate()}
									className="h-9 flex-1 gap-2 text-xs font-semibold"
								>
									{autoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
									<span>
										{autoInstalling
											? t('update.installing')
											: autoDownloading
												? t('update.downloadingProgress', { version: effectiveDesktopVersion || 'latest', progress: Math.max(1, autoProgress) })
												: autoReady && effectiveDesktopVersion
													? t('update.readyInstallNow', { version: effectiveDesktopVersion })
													: effectiveDesktopVersion
														? t('update.updateNow', { version: effectiveDesktopVersion })
														: t('download.unavailable')}
									</span>
								</Button>
							) : (
								<Button
									variant="primary"
									size="sm"
									href={primaryAsset?.url || desktop?.htmlUrl || releasesUrl}
									target="_blank"
									rel="noopener noreferrer"
									linkIcon={false}
									className="h-9 flex-1 gap-2 text-xs font-semibold"
								>
									<Download className="h-3.5 w-3.5" />
									<span>
										{desktopUpdateAvailable && effectiveDesktopVersion
											? t('update.updateNow', { version: effectiveDesktopVersion })
											: primaryAsset
												? t('download.downloadBtn', { target: osLabels[primaryOs] })
												: t('download.unavailable')}
									</span>
									{primaryAsset?.size ? <span className="opacity-75">({formatMb(primaryAsset.size)})</span> : null}
								</Button>
							)}
						</div>

						{currentDesktopVersion && onInstallDesktopUpdate && (
							<p className="mt-2 text-[11px] text-(--text-muted)">{t('update.autoHint')}</p>
						)}

						{secondaryOsList.length > 0 && (
							<div className="mt-2 flex flex-wrap gap-1.5">
								{secondaryOsList.map((osKey) => {
									const asset = desktop!.assets[osKey]!;
									return (
										<Button
											key={osKey}
											size="xs"
											variant="secondary"
											href={asset.url}
											target="_blank"
											rel="noopener noreferrer"
											linkIcon={false}
										>
											<Download className="h-3 w-3" />
											<span>{osLabels[osKey]}</span>
										</Button>
									);
								})}
							</div>
						)}
					</Card>

					{/* Mobile Release Card */}
					<Card variant="recessed" size="md">
						<div className="flex items-start justify-between gap-3">
							<div className="flex items-center gap-3">
								<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[0.75rem] [corner-shape:squircle] border border-[var(--accent-green)]/30 bg-[var(--accent-green)]/12 text-[var(--accent-green)]">
									<Smartphone className="h-5 w-5" />
								</div>
								<div>
									<div className="flex flex-wrap items-center gap-2">
										<h3 className="text-sm font-bold text-(--text)">{t('download.mobileTitle')}</h3>
										{mobile?.version && <Badge variant="green">v{mobile.version}</Badge>}
										{mobileUpdateAvailable && <Badge variant="accent">{t('update.available', { version: mobile!.version })}</Badge>}
									</div>
									<p className="mt-0.5 text-xs text-(--text-muted)">{t('download.mobileSub')}</p>
								</div>
							</div>
						</div>

						<div className="mt-3.5">
							<Button
								variant="secondary"
								size="sm"
								href={mobile?.assets.android?.url || mobile?.htmlUrl || releasesUrl}
								target="_blank"
								rel="noopener noreferrer"
								linkIcon={false}
								className="h-9 w-full gap-2 text-xs font-semibold"
							>
								<Download className="h-3.5 w-3.5 text-(--accent)" />
								<span>{mobile?.assets.android ? t('download.downloadApk') : t('download.unavailable')}</span>
								{mobile?.assets.android?.size ? <span className="text-(--text-muted)">({formatMb(mobile.assets.android.size)})</span> : null}
							</Button>
						</div>
					</Card>

					<div className="pt-1 text-center">
						<a
							href={releasesUrl}
							target="_blank"
							rel="noopener noreferrer"
							className="inline-flex items-center gap-1.5 text-xs font-semibold text-(--text-muted) transition hover:text-(--accent)"
						>
							<span>{t('download.allReleases')}</span>
							<ExternalLink className="h-3 w-3" />
						</a>
					</div>
				</div>
			)}
		</Modal>
	);
}
