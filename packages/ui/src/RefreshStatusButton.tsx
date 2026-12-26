/** @format */

'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';

export interface RefreshStatusButtonProps {
	busy: boolean;
	statusLabel?: string | null;
	doneLabel?: string | null;
	onDoneFlashEnd?: () => void;
	idleTitle: string;
	ariaLabel: string;
	onClick: () => void;
	className?: string;
}

export function RefreshStatusButton({
	busy,
	statusLabel,
	doneLabel,
	onDoneFlashEnd,
	idleTitle,
	ariaLabel,
	onClick,
	className = '',
}: RefreshStatusButtonProps) {
	const [justDone, setJustDone] = useState(false);
	const wasBusyRef = useRef(false);
	const doneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const onDoneFlashEndRef = useRef(onDoneFlashEnd);
	onDoneFlashEndRef.current = onDoneFlashEnd;

	useEffect(() => {
		if (busy) {
			wasBusyRef.current = true;
			setJustDone(false);
			if (doneTimerRef.current) {
				clearTimeout(doneTimerRef.current);
				doneTimerRef.current = null;
			}
			return;
		}
		if (wasBusyRef.current) {
			wasBusyRef.current = false;
			if (doneLabel) {
				setJustDone(true);
				doneTimerRef.current = setTimeout(() => {
					setJustDone(false);
					doneTimerRef.current = null;
					onDoneFlashEndRef.current?.();
				}, 1500);
			}
		}
	}, [busy, doneLabel]);

	useEffect(
		() => () => {
			if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
		},
		[]
	);

	const expandedLabel = busy ? statusLabel : justDone ? doneLabel : null;
	const isExpanded = Boolean(expandedLabel);

	const stateClasses = busy
		? 'border-(--accent)/40 bg-(--accent)/12 text-(--accent)'
		: justDone
			? 'border-[var(--accent-green)]/40 bg-[var(--accent-green)]/12 text-[var(--accent-green)]'
			: 'border-(--border)/15 bg-(--foreground)/50 text-(--text-muted) hover:border-(--accent)/35 hover:bg-(--foreground)/85 hover:text-(--text)';

	return (
		<button
			type="button"
			title={busy && statusLabel ? statusLabel : idleTitle}
			aria-label={ariaLabel}
			onClick={onClick}
			className={`inline-flex h-8 cursor-pointer items-center justify-center rounded-full border transition-all duration-200 active:scale-95 ${
				isExpanded ? 'gap-1.5 px-3' : 'w-8 px-0'
			} ${stateClasses} ${className}`}
		>
			{justDone && !busy ? (
				<Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
			) : (
				<RefreshCw className={`h-3.5 w-3.5 shrink-0 ${busy ? 'animate-spin' : ''}`} />
			)}
			{isExpanded && <span className="max-w-[180px] truncate text-[11px] font-semibold whitespace-nowrap">{expandedLabel}</span>}
		</button>
	);
}
