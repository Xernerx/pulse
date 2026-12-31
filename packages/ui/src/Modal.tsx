/** @format */

'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useSafeTheme } from '@xernerx/react-providers';
import { Button, Heading } from '@xernerx/react-ui';

const MAX_WIDTH_CLASS_MAP: Record<string, string> = {
	'max-w-xs': '20rem',
	'max-w-sm': '24rem',
	'max-w-md': '28rem',
	'max-w-lg': '32rem',
	'max-w-xl': '36rem',
	'max-w-2xl': '42rem',
	'max-w-3xl': '48rem',
	'max-w-4xl': '56rem',
};

const MODAL_SIZE_WIDTHS: Record<string, string> = {
	sm: '24rem',
	md: '32rem',
	lg: '42rem',
	xl: '56rem',
};

const MODAL_INNER_RADII_REM: Record<string, number> = {
	square: 0,
	sharp: 0.25,
	soft: 0.5,
	rounded: 0.75,
	deep: 1.125,
	squircle: 1.25,
	pill: 1.5,
	bevel: 0.75,
	chamfer: 0.75,
};

export interface ModalProps {
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	onClose?: () => void;
	onCancel?: () => void;
	title?: React.ReactNode;
	description?: React.ReactNode;
	subtitle?: React.ReactNode;
	message?: React.ReactNode;
	icon?: React.ReactNode;
	badge?: React.ReactNode;
	footer?: React.ReactNode;
	children?: React.ReactNode;
	ariaLabel?: string;
	maxWidth?: string;
	size?: 'sm' | 'md' | 'lg' | 'xl';
	shape?: string;
	closeOnBackdrop?: boolean;
	closeOnEscape?: boolean;
	showCloseButton?: boolean;
	preventClose?: boolean;
	className?: string;
}

/**
 * Pulse Modal rendered in a standard `document.body` portal at `z-[10000]` (below `@xernerx/react-ui`
 * `Selector` at `z-[100050]` and `Tooltip` at `z-[100060]`) so portal dropdowns inside modals are
 * never trapped behind or made `inert` by native `<dialog>.showModal()`.
 */
export function Modal({
	open = false,
	onOpenChange,
	onClose,
	onCancel,
	title,
	description,
	subtitle,
	message,
	icon,
	badge,
	footer,
	children,
	ariaLabel,
	maxWidth,
	size = 'md',
	shape: explicitShape,
	closeOnBackdrop = true,
	closeOnEscape = true,
	showCloseButton = true,
	preventClose = false,
	className = '',
}: ModalProps) {
	const { shape: themeShape } = useSafeTheme();
	const [mounted, setMounted] = useState(false);
	const pressedBackdropRef = useRef(false);
	const uid = useId();
	const titleId = `xrx-modal-title-${uid}`;
	const descId = `xrx-modal-desc-${uid}`;

	useEffect(() => {
		setMounted(true);
	}, []);

	const triggerClose = () => {
		if (preventClose) return;
		onCancel?.();
		onClose?.();
		onOpenChange?.(false);
	};

	const triggerCloseRef = useRef(triggerClose);
	triggerCloseRef.current = triggerClose;

	useEffect(() => {
		if (!open || !closeOnEscape || preventClose) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			// Let open portal dropdowns (Selector / Menu / Popover) consume Escape first
			if (document.querySelector('[data-xrx-portal-dropdown="true"]')) return;
			e.preventDefault();
			triggerCloseRef.current();
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [open, closeOnEscape, preventClose]);

	useEffect(() => {
		if (!open || typeof document === 'undefined') return;
		const prevOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			document.body.style.overflow = prevOverflow;
		};
	}, [open]);

	if (!mounted || !open || typeof document === 'undefined') return null;

	const resolvedShape = (explicitShape ?? themeShape ?? 'squircle') as string;
	const innerRadiusRem = MODAL_INNER_RADII_REM[resolvedShape] ?? MODAL_INNER_RADII_REM.squircle!;
	const outerRadiusCss = resolvedShape === 'square' ? '0rem' : `calc(${innerRadiusRem}rem + var(--ui-gap))`;
	const cornerShapeClass = resolvedShape === 'squircle' ? '[corner-shape:squircle]' : resolvedShape === 'bevel' || resolvedShape === 'chamfer' ? '[corner-shape:bevel]' : '';

	const widthCss = (maxWidth && MAX_WIDTH_CLASS_MAP[maxWidth]) || maxWidth || MODAL_SIZE_WIDTHS[size] || MODAL_SIZE_WIDTHS.md!;
	const resolvedDescription = description ?? subtitle ?? message;
	const hasHeader = Boolean(title || resolvedDescription || icon || badge || (showCloseButton && !preventClose));

	return createPortal(
		<div
			role="presentation"
			className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
			onPointerDown={(e) => {
				pressedBackdropRef.current = e.target === e.currentTarget;
			}}
			onPointerUp={(e) => {
				if (pressedBackdropRef.current && e.target === e.currentTarget && closeOnBackdrop && !preventClose) {
					triggerClose();
				}
				pressedBackdropRef.current = false;
			}}
		>
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby={title ? titleId : undefined}
				aria-describedby={resolvedDescription ? descId : undefined}
				aria-label={!title ? ariaLabel ?? 'Dialog' : undefined}
				style={{
					width: `min(100%, ${widthCss})`,
					borderRadius: outerRadiusCss,
					padding: 'var(--ui-gap)',
					gap: 'var(--ui-gap)',
					['--xrx-inner-radius' as string]: `${innerRadiusRem}rem`,
				}}
				className={`xrx-overlay-surface relative flex max-h-[calc(100dvh-3rem-env(safe-area-inset-top,0rem)-env(safe-area-inset-bottom,0rem))] flex-col overflow-hidden border border-(--border)/12 bg-(--background)/96 font-sans text-left text-(--text) antialiased shadow-[0_0_2rem_color-mix(in_srgb,var(--accent)_14%,transparent)] backdrop-blur-xl ${cornerShapeClass} ${className}`.trim()}
			>
				{hasHeader && (
					<div className="flex shrink-0 items-start justify-between" style={{ gap: 'var(--ui-gap)' }}>
						<div className="flex min-w-0 items-start gap-3">
							{icon && <div className="shrink-0">{icon}</div>}
							<div className="flex min-w-0 flex-col" style={{ gap: 'calc(var(--ui-gap) * 0.25)' }}>
								{(title || badge) && (
									<div className="flex flex-wrap items-center gap-2">
										{title && (
											<Heading as="h2" size="lg" id={titleId} className="text-xl!">
												{title}
											</Heading>
										)}
										{badge}
									</div>
								)}
								{resolvedDescription && (
									<p id={descId} className="text-xs leading-relaxed text-(--text-muted)">
										{resolvedDescription}
									</p>
								)}
							</div>
						</div>
						{showCloseButton && !preventClose && (
							<Button type="button" variant="secondary" ghost size="icon" onClick={triggerClose} aria-label="Close" className="shrink-0">
								<X size={16} />
							</Button>
						)}
					</div>
				)}

				{children !== undefined && children !== null && <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>}

				{footer && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 pt-1">{footer}</div>}
			</div>
		</div>,
		document.body
	);
}
