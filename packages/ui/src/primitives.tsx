/** @format */

'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, CheckCircle2, ChevronDown, Loader2, Search, X } from 'lucide-react';
import { applySystemTheme } from './theme';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
	variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
	size?: 'sm' | 'md' | 'lg';
	loading?: boolean;
}

export function Button({ variant = 'primary', size = 'md', loading = false, disabled, className = '', children, ...rest }: ButtonProps) {
	const base =
		'inline-flex items-center justify-center gap-2 font-semibold transition-all duration-150 rounded-2xl cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98]';
	const sizes = {
		sm: 'h-8 px-3 text-xs',
		md: 'h-10 px-4 text-sm',
		lg: 'h-11 px-5 text-sm',
	}[size];
	const variants = {
		primary: 'bg-(--accent) text-(--accent-contrast) hover:bg-(--hover-accent) shadow-[0_4px_16px_color-mix(in_srgb,var(--accent)_28%,transparent)]',
		secondary: 'bg-(--foreground)/55 hover:bg-(--foreground)/85 text-(--text) border border-(--border)/12 backdrop-blur-md',
		ghost: 'bg-transparent hover:bg-(--foreground)/45 text-(--text-muted) hover:text-(--text)',
		danger: 'bg-[var(--accent-red)]/15 hover:bg-[var(--accent-red)]/25 text-[var(--accent-red)] border border-[var(--accent-red)]/30',
	}[variant];

	return (
		<button type="button" disabled={disabled || loading} className={`${base} ${sizes} ${variants} ${className}`} {...rest}>
			{children}
		</button>
	);
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
	variant?: 'default' | 'search';
	shortcut?: boolean;
}

export function Input({ variant = 'default', shortcut = false, className = '', onKeyDown, ...rest }: InputProps) {
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		if (!shortcut) return;
		const onGlobalKey = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				inputRef.current?.focus();
				inputRef.current?.select();
			}
		};
		window.addEventListener('keydown', onGlobalKey);
		return () => window.removeEventListener('keydown', onGlobalKey);
	}, [shortcut]);

	const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.nativeEvent.isComposing || e.keyCode === 229) return;
		onKeyDown?.(e);
	};

	const base =
		'h-10 w-full rounded-2xl border border-(--border)/15 bg-(--background)/65 px-4 text-sm text-(--text) placeholder:text-(--text-muted) outline-none transition focus:border-(--accent)/60 focus:ring-2 focus:ring-(--accent)/20';

	if (variant === 'search') {
		return (
			<div className={`relative flex items-center ${className}`}>
				<Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-(--text-muted)" />
				<input ref={inputRef} onKeyDown={handleKeyDown} className={`${base} pl-10 ${shortcut ? 'pr-16' : ''}`} {...rest} />
				{shortcut && (
					<kbd className="pointer-events-none absolute right-2.5 rounded-full border border-(--border)/15 bg-(--foreground)/60 px-2 py-0.5 text-[10px] font-semibold text-(--text-muted)">
						Ctrl K
					</kbd>
				)}
			</div>
		);
	}

	return <input ref={inputRef} onKeyDown={handleKeyDown} className={`${base} ${className}`} {...rest} />;
}

export interface SelectorOption<T extends string = string> {
	value: T;
	label: string;
	hint?: string;
}

export interface SelectorProps<T extends string = string> {
	value: T;
	options: SelectorOption<T>[];
	onChange: (value: T) => void;
	placeholder?: string;
	className?: string;
	disabled?: boolean;
	size?: 'sm' | 'md';
}

export function Selector<T extends string = string>({ value, options, onChange, placeholder = 'Kies...', className = '', disabled = false, size = 'md' }: SelectorProps<T>) {
	const [open, setOpen] = useState(false);
	const [menuStyle, setMenuStyle] = useState<React.CSSProperties | null>(null);
	const wrapRef = useRef<HTMLDivElement>(null);
	const menuRef = useRef<HTMLDivElement>(null);

	const updatePosition = useCallback(() => {
		const el = wrapRef.current;
		if (!el) return;
		const rect = el.getBoundingClientRect();
		const maxMenuHeight = 240;
		const spaceBelow = window.innerHeight - rect.bottom - 12;
		const openUpward = spaceBelow < 160 && rect.top > spaceBelow;
		const width = Math.max(rect.width, 160);
		const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));

		setMenuStyle(
			openUpward
				? {
						position: 'fixed',
						left,
						bottom: window.innerHeight - rect.top + 6,
						width,
						maxHeight: Math.min(maxMenuHeight, rect.top - 12),
						zIndex: 9999,
					}
				: {
						position: 'fixed',
						left,
						top: rect.bottom + 6,
						width,
						maxHeight: Math.min(maxMenuHeight, Math.max(120, spaceBelow)),
						zIndex: 9999,
					}
		);
	}, []);

	useLayoutEffect(() => {
		if (!open) {
			setMenuStyle(null);
			return;
		}
		updatePosition();
	}, [open, updatePosition]);

	useEffect(() => {
		if (!open) return;
		const onClickOutside = (e: MouseEvent) => {
			const target = e.target as Node;
			if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) {
				return;
			}
			setOpen(false);
		};
		const onEsc = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setOpen(false);
		};
		const onScrollOrResize = (e: Event) => {
			if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
				return;
			}
			updatePosition();
		};
		document.addEventListener('mousedown', onClickOutside);
		window.addEventListener('keydown', onEsc);
		window.addEventListener('resize', onScrollOrResize);
		window.addEventListener('scroll', onScrollOrResize, true);
		return () => {
			document.removeEventListener('mousedown', onClickOutside);
			window.removeEventListener('keydown', onEsc);
			window.removeEventListener('resize', onScrollOrResize);
			window.removeEventListener('scroll', onScrollOrResize, true);
		};
	}, [open, updatePosition]);

	const selected = options.find((o) => o.value === value);

	const dropdownMenu =
		open && menuStyle && typeof document !== 'undefined'
			? createPortal(
					<div ref={menuRef} style={menuStyle} className="overflow-y-auto rounded-2xl border border-(--border)/18 bg-(--foreground)/96 p-1.5 shadow-2xl backdrop-blur-xl">
						{options.map((opt) => {
							const active = opt.value === value;
							return (
								<button
									key={opt.value}
									type="button"
									onClick={() => {
										onChange(opt.value);
										setOpen(false);
									}}
									className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition ${
										active ? 'bg-(--accent)/15 font-semibold text-(--accent)' : 'text-(--text) hover:bg-(--background)/60'
									}`}
								>
									<span className="truncate">{opt.label}</span>
									{active && <Check className="h-4 w-4 shrink-0" />}
								</button>
							);
						})}
					</div>,
					document.body
				)
			: null;

	return (
		<div ref={wrapRef} className={`relative ${className}`}>
			<button
				type="button"
				disabled={disabled}
				onClick={() => setOpen((v) => !v)}
				className={`flex w-full cursor-pointer items-center justify-between gap-2 border border-(--border)/15 bg-(--background)/65 text-left text-(--text) transition hover:border-(--accent)/40 disabled:opacity-45 ${
					size === 'sm' ? 'h-8 rounded-xl px-3 text-xs font-semibold' : 'h-10 rounded-2xl px-4 text-sm'
				}`}
			>
				<span className="truncate">{selected?.label || placeholder}</span>
				<ChevronDown className={`${size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} shrink-0 text-(--text-muted) transition ${open ? 'rotate-180' : ''}`} />
			</button>

			{dropdownMenu}
		</div>
	);
}

/**
 * Strictly for On / Off boolean settings per Xernerx Suite DESIGN.md.
 */
export function Toggle({ checked, onChange, disabled = false, label, description }: { checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; label?: string; description?: string }) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			disabled={disabled}
			onClick={() => onChange(!checked)}
			className="flex w-full items-center justify-between gap-4 rounded-2xl border border-(--border)/10 bg-(--background)/50 px-4 py-3 text-left transition hover:border-(--accent)/30 disabled:opacity-45"
		>
			{(label || description) && (
				<div>
					{label && <div className="text-sm font-semibold text-(--text)">{label}</div>}
					{description && <div className="text-xs text-(--text-muted)">{description}</div>}
				</div>
			)}
			<span
				className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
					checked ? 'border-(--accent) bg-(--accent)' : 'border-(--border)/20 bg-(--foreground)/80'
				}`}
			>
				<span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5.5' : 'translate-x-1'}`} />
			</span>
		</button>
	);
}

export function Badge({ variant = 'muted', className = '', children }: { variant?: 'accent' | 'muted' | 'green' | 'orange' | 'red'; className?: string; children: React.ReactNode }) {
	const styles = {
		accent: 'bg-(--accent)/12 border-(--accent)/30 text-(--accent)',
		muted: 'bg-(--background)/65 border-(--border)/15 text-(--text-muted)',
		green: 'bg-[var(--accent-green)]/12 border-[var(--accent-green)]/35 text-[var(--accent-green)]',
		orange: 'bg-[var(--accent-orange)]/12 border-[var(--accent-orange)]/35 text-[var(--accent-orange)]',
		red: 'bg-[var(--accent-red)]/12 border-[var(--accent-red)]/35 text-[var(--accent-red)]',
	}[variant];

	return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${styles} ${className}`}>{children}</span>;
}

export function Modal({
	open,
	onClose,
	title,
	subtitle,
	maxWidth = 'max-w-lg',
	children,
}: {
	open: boolean;
	onClose: () => void;
	title?: string;
	subtitle?: string;
	maxWidth?: string;
	children: React.ReactNode;
}) {
	useEffect(() => {
		if (!open) return;
		const onEsc = (e: KeyboardEvent) => {
			if (e.key === 'Escape') onClose();
		};
		window.addEventListener('keydown', onEsc);
		return () => window.removeEventListener('keydown', onEsc);
	}, [open, onClose]);

	if (!open) return null;

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm" onMouseDown={onClose}>
			<div onMouseDown={(e) => e.stopPropagation()} className={`w-full ${maxWidth} rounded-3xl border border-(--border)/15 bg-(--foreground)/92 p-6 shadow-2xl backdrop-blur-xl`}>
				{(title || subtitle) && (
					<div className="mb-5 flex items-start justify-between gap-4">
						<div>
							{title && <h2 className="text-lg font-bold text-(--text)">{title}</h2>}
							{subtitle && <p className="mt-0.5 text-xs text-(--text-muted)">{subtitle}</p>}
						</div>
						<button
							type="button"
							onClick={onClose}
							className="rounded-full border border-(--border)/10 bg-(--background)/50 p-1.5 text-(--text-muted) transition hover:text-(--text)"
							aria-label="Sluiten"
						>
							<X className="h-4 w-4" />
						</button>
					</div>
				)}
				{children}
			</div>
		</div>
	);
}

export function ConfirmModal({
	open,
	title,
	message,
	confirmLabel = 'Bevestigen',
	cancelLabel = 'Annuleren',
	danger = false,
	onConfirm,
	onCancel,
}: {
	open: boolean;
	title: string;
	message: string;
	confirmLabel?: string;
	cancelLabel?: string;
	danger?: boolean;
	onConfirm: () => void;
	onCancel: () => void;
}) {
	return (
		<Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
			<p className="text-sm text-(--text-muted)">{message}</p>
			<div className="mt-6 flex justify-end gap-2.5">
				<Button variant="secondary" onClick={onCancel}>
					{cancelLabel}
				</Button>
				<Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
					{confirmLabel}
				</Button>
			</div>
		</Modal>
	);
}

export type ToastVariant = 'ok' | 'err' | 'pending';

export function ToastBanner({ toast }: { toast: { type: ToastVariant; text: string } | null }) {
	if (!toast) return null;
	const variantClasses =
		toast.type === 'pending'
			? 'border-(--accent)/45 bg-(--foreground)/95 text-(--text)'
			: toast.type === 'ok'
				? 'border-[var(--accent-green)]/40 bg-(--foreground)/95 text-[var(--accent-green)]'
				: 'border-[var(--accent-red)]/40 bg-(--foreground)/95 text-[var(--accent-red)]';

	return (
		<div className="fixed bottom-5 right-5 z-[60]">
			<div className={`flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-2xl backdrop-blur-xl ${variantClasses}`}>
				{toast.type === 'pending' ? (
					<Loader2 className="h-4 w-4 shrink-0 animate-spin text-(--accent)" />
				) : toast.type === 'ok' ? (
					<CheckCircle2 className="h-4 w-4 shrink-0" />
				) : (
					<AlertCircle className="h-4 w-4 shrink-0" />
				)}
				<span>{toast.text}</span>
			</div>
		</div>
	);
}

export function SystemThemeSync() {
	useEffect(() => {
		applySystemTheme();
		if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
		const mq = window.matchMedia('(prefers-color-scheme: light)');
		const onChange = () => applySystemTheme();
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	}, []);

	return null;
}
