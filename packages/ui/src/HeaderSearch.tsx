/** @format */

'use client';

import React, { useEffect, useRef } from 'react';
import { Network, Plus, Search, X, Zap } from 'lucide-react';
import type { Device, NetworkSite, PulseTranslator } from '@xernerx/pulse-shared';

export interface HeaderSearchProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	query: string;
	onQueryChange: (value: string) => void;
	sites: NetworkSite[];
	devices: Device[];
	activeSiteId: string;
	onSelectSite: (siteId: string) => void;
	onAddSite: () => void;
	onQuickWake?: (device: Device) => void;
	t: PulseTranslator;
}

export function HeaderSearch({ open, onOpenChange, query, onQueryChange, sites, devices, activeSiteId, onSelectSite, onAddSite, onQuickWake, t }: HeaderSearchProps) {
	const wrapRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		const onGlobalKey = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				onOpenChange(true);
				setTimeout(() => {
					inputRef.current?.focus();
					inputRef.current?.select();
				}, 20);
			}
		};
		window.addEventListener('keydown', onGlobalKey);
		return () => window.removeEventListener('keydown', onGlobalKey);
	}, [onOpenChange]);

	useEffect(() => {
		if (!open) return;
		const t = setTimeout(() => inputRef.current?.focus(), 20);
		const onOutside = (e: MouseEvent) => {
			if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
				onOpenChange(false);
			}
		};
		document.addEventListener('mousedown', onOutside);
		return () => {
			clearTimeout(t);
			document.removeEventListener('mousedown', onOutside);
		};
	}, [open, onOpenChange]);

	const hasActiveFilter = Boolean(query.trim()) || activeSiteId !== 'all';
	const activeSite = sites.find((s) => s.id === activeSiteId);

	const quickMatches = query.trim()
		? devices
				.filter((d) => {
					const q = query
						.trim()
						.toLowerCase()
						.replace(/^(site|type|os):/i, '');
					const hay = `${d.name} ${d.hostname || ''} ${d.macAddress} ${d.lanIp || ''} ${d.os} ${d.deviceType}`.toLowerCase();
					return !q || hay.includes(q);
				})
				.slice(0, 4)
		: [];

	const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.nativeEvent.isComposing || e.keyCode === 229) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			if (query) {
				onQueryChange('');
			} else {
				onOpenChange(false);
			}
		} else if (e.key === 'Backspace' && !query && activeSiteId !== 'all') {
			onSelectSite('all');
		}
	};

	const insertPrefix = (prefix: string) => {
		const next = query.trim() ? `${query.trim()} ${prefix}` : prefix;
		onQueryChange(next);
		inputRef.current?.focus();
	};

	return (
		<div ref={wrapRef} className="relative flex items-center">
			<div
				className={`flex h-8 items-center overflow-hidden rounded-full border transition-all duration-200 ease-out ${
					open
						? 'w-72 border-(--accent)/50 bg-(--foreground)/80 px-2.5 shadow-[0_0_16px_color-mix(in_srgb,var(--accent)_18%,transparent)] sm:w-84'
						: hasActiveFilter
							? 'w-8 cursor-pointer justify-center border-(--accent)/50 bg-(--accent)/20 text-(--accent)'
							: 'w-8 cursor-pointer justify-center border-(--border)/15 bg-(--foreground)/50 text-(--text-muted) hover:border-(--accent)/40 hover:bg-(--accent)/20 hover:text-(--accent)'
				}`}
				onClick={() => {
					if (!open) onOpenChange(true);
				}}
			>
				<button
					type="button"
					aria-label={`${t('common.search')} (Ctrl+K)`}
					title={`${t('common.search')} (Ctrl+K)`}
					onClick={(e) => {
						e.stopPropagation();
						onOpenChange(!open);
					}}
					className={`flex shrink-0 cursor-pointer items-center justify-center ${open ? 'mr-1.5 text-(--accent)' : 'h-full w-full'}`}
				>
					<Search className="h-3.5 w-3.5" />
				</button>

				{open && (
					<>
						{activeSite && (
							<span className="mr-1.5 inline-flex shrink-0 items-center gap-1 rounded-full bg-(--accent)/20 px-2 py-0.5 text-[10px] font-bold text-(--accent)">
								<span className="max-w-20 truncate">{activeSite.name}</span>
								<button
									type="button"
									aria-label={t('header.clearSiteFilter')}
									onClick={(e) => {
										e.stopPropagation();
										onSelectSite('all');
									}}
									className="cursor-pointer hover:text-(--text)"
								>
									<X className="h-2.5 w-2.5" />
								</button>
							</span>
						)}

						<input
							ref={inputRef}
							type="text"
							value={query}
							onChange={(e) => onQueryChange(e.target.value)}
							onKeyDown={handleKeyDown}
							placeholder={t('header.searchPlaceholder')}
							className="min-w-0 flex-1 bg-transparent text-xs text-(--text) placeholder:text-(--text-muted) outline-none"
						/>

						<button
							type="button"
							aria-label={t('header.closeSearch')}
							onClick={(e) => {
								e.stopPropagation();
								if (query || activeSiteId !== 'all') {
									onQueryChange('');
									onSelectSite('all');
								} else {
									onOpenChange(false);
								}
							}}
							className="ml-1 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-(--text-muted) transition hover:bg-(--background)/60 hover:text-(--text)"
						>
							<X className="h-3 w-3" />
						</button>
					</>
				)}
			</div>

			{/* Lightweight attached popover right beneath the in-place header input (no full-screen modal!) */}
			{open && (
				<div className="absolute right-0 top-[calc(100%+8px)] z-50 w-80 rounded-2xl border border-(--border)/15 bg-(--foreground)/95 p-2.5 shadow-2xl backdrop-blur-xl sm:w-92">
					{/* Site filter pills */}
					<div className="mb-2 flex flex-wrap items-center gap-1.5">
						<button
							type="button"
							onClick={() => onSelectSite('all')}
							className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
								activeSiteId === 'all' ? 'bg-(--accent) text-(--accent-contrast)' : 'border border-(--border)/12 bg-(--background)/55 text-(--text-muted) hover:text-(--text)'
							}`}
						>
							<span>{t('common.all')}</span>
							<span className="opacity-75">({devices.length})</span>
						</button>
						{sites.map((s) => {
							const active = activeSiteId === s.id;
							const count = devices.filter((d) => d.siteId === s.id).length;
							return (
								<button
									key={s.id}
									type="button"
									onClick={() => onSelectSite(s.id)}
									className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
										active ? 'bg-(--accent) text-(--accent-contrast)' : 'border border-(--border)/12 bg-(--background)/55 text-(--text-muted) hover:text-(--text)'
									}`}
								>
									<Network className="h-3 w-3" />
									<span>{s.name}</span>
									<span className="opacity-75">({count})</span>
								</button>
							);
						})}
						<button
							type="button"
							onClick={() => {
								onOpenChange(false);
								onAddSite();
							}}
							className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-dashed border-(--border)/25 px-2.5 py-1 text-[11px] font-semibold text-(--text-muted) transition hover:border-(--accent)/50 hover:text-(--accent)"
						>
							<Plus className="h-3 w-3" />
							<span>{t('common.site')}</span>
						</button>
					</div>

					{/* Quick type-filter tokens */}
					<div className="flex flex-wrap items-center gap-1 border-t border-(--border)/10 pt-2 text-[10px] text-(--text-muted)">
						<span className="mr-1 font-semibold uppercase tracking-wider">{t('header.typeFilters')}</span>
						{(['site:', 'type:', 'os:'] as const).map((prefix) => (
							<button
								key={prefix}
								type="button"
								onClick={() => insertPrefix(prefix)}
								className="cursor-pointer rounded-lg border border-(--border)/12 bg-(--background)/55 px-1.5 py-0.5 font-mono text-(--text) transition hover:border-(--accent)/40 hover:text-(--accent)"
							>
								{prefix}
							</button>
						))}
					</div>

					{/* Instant device quick-wake hits while typing */}
					{quickMatches.length > 0 && onQuickWake && (
						<div className="mt-2 space-y-1 border-t border-(--border)/10 pt-2">
							{quickMatches.map((d) => (
								<button
									key={d.id}
									type="button"
									onClick={() => {
										onQuickWake(d);
										onOpenChange(false);
									}}
									className="flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs transition hover:bg-(--accent)/15"
								>
									<div className="min-w-0">
										<div className="truncate font-semibold text-(--text)">{d.name}</div>
										<div className="truncate font-mono text-[10px] text-(--text-muted)">
											{d.lanIp || t('common.noIp')} • {d.macAddress}
										</div>
									</div>
									<span className="ml-2 inline-flex shrink-0 items-center gap-1 rounded-full bg-(--accent)/15 px-2 py-0.5 text-[10px] font-bold text-(--accent)">
										<Zap className="h-3 w-3" /> Wake
									</span>
								</button>
							))}
						</div>
					)}
				</div>
			)}
		</div>
	);
}
