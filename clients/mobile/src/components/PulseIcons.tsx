/** @format */

import React from 'react';
import { StyleSheet, View } from 'react-native';

export interface IconProps {
	size?: number;
	color: string;
}

export function SearchIcon({ size = 16, color }: IconProps) {
	const ring = Math.round(size * 0.66);
	const stroke = Math.max(1.6, size * 0.115);
	const handleLen = Math.round(size * 0.36);

	return (
		<View style={[styles.box, { width: size, height: size }]}>
			<View
				style={{
					position: 'absolute',
					top: Math.round(size * 0.08),
					left: Math.round(size * 0.08),
					width: ring,
					height: ring,
					borderRadius: ring,
					borderWidth: stroke,
					borderColor: color,
				}}
			/>
			<View
				style={{
					position: 'absolute',
					right: Math.round(size * 0.06),
					bottom: Math.round(size * 0.18),
					width: handleLen,
					height: stroke,
					borderRadius: stroke,
					backgroundColor: color,
					transform: [{ rotate: '45deg' }],
				}}
			/>
		</View>
	);
}

export function PlusIcon({ size = 16, color }: IconProps) {
	const bar = Math.round(size * 0.72);
	const stroke = Math.max(1.7, size * 0.12);

	return (
		<View style={[styles.box, { width: size, height: size }]}>
			<View style={{ width: bar, height: stroke, borderRadius: stroke, backgroundColor: color }} />
			<View
				style={{
					position: 'absolute',
					width: stroke,
					height: bar,
					borderRadius: stroke,
					backgroundColor: color,
				}}
			/>
		</View>
	);
}

export function CloseIcon({ size = 15, color }: IconProps) {
	const bar = Math.round(size * 0.76);
	const stroke = Math.max(1.7, size * 0.12);

	return (
		<View style={[styles.box, { width: size, height: size }]}>
			<View
				style={{
					position: 'absolute',
					width: bar,
					height: stroke,
					borderRadius: stroke,
					backgroundColor: color,
					transform: [{ rotate: '45deg' }],
				}}
			/>
			<View
				style={{
					position: 'absolute',
					width: bar,
					height: stroke,
					borderRadius: stroke,
					backgroundColor: color,
					transform: [{ rotate: '-45deg' }],
				}}
			/>
		</View>
	);
}

export function RadarIcon({ size = 16, color }: IconProps) {
	const outer = Math.round(size * 0.88);
	const inner = Math.round(size * 0.5);
	const dot = Math.max(2.6, Math.round(size * 0.18));
	const stroke = Math.max(1.4, size * 0.095);
	const sweep = Math.round(outer * 0.44);

	return (
		<View style={[styles.box, { width: size, height: size }]}>
			<View
				style={{
					position: 'absolute',
					width: outer,
					height: outer,
					borderRadius: outer,
					borderWidth: stroke,
					borderColor: color,
					opacity: 0.9,
				}}
			/>
			<View
				style={{
					position: 'absolute',
					width: inner,
					height: inner,
					borderRadius: inner,
					borderWidth: stroke,
					borderColor: color,
					opacity: 0.55,
				}}
			/>
			<View
				style={{
					position: 'absolute',
					width: dot,
					height: dot,
					borderRadius: dot,
					backgroundColor: color,
				}}
			/>
			<View
				style={{
					position: 'absolute',
					width: sweep,
					height: stroke,
					borderRadius: stroke,
					backgroundColor: color,
					transform: [{ translateX: sweep * 0.34 }, { translateY: -sweep * 0.34 }, { rotate: '-45deg' }],
				}}
			/>
		</View>
	);
}

export function MonitorIcon({ size = 16, color }: IconProps) {
	const screenW = Math.round(size * 0.84);
	const screenH = Math.round(size * 0.58);
	const stroke = Math.max(1.5, size * 0.1);

	return (
		<View style={[styles.box, { width: size, height: size, justifyContent: 'center' }]}>
			<View
				style={{
					width: screenW,
					height: screenH,
					borderRadius: 3,
					borderWidth: stroke,
					borderColor: color,
				}}
			/>
			<View
				style={{
					width: stroke,
					height: Math.max(2, Math.round(size * 0.14)),
					backgroundColor: color,
				}}
			/>
			<View
				style={{
					width: Math.round(size * 0.46),
					height: stroke,
					borderRadius: stroke,
					backgroundColor: color,
				}}
			/>
		</View>
	);
}

export function NetworkIcon({ size = 15, color }: IconProps) {
	const node = Math.max(3.5, Math.round(size * 0.28));
	const line = Math.max(1.3, size * 0.09);

	return (
		<View style={[styles.box, { width: size, height: size }]}>
			<View
				style={{
					position: 'absolute',
					top: 1,
					width: node,
					height: node,
					borderRadius: node,
					borderWidth: line,
					borderColor: color,
				}}
			/>
			<View
				style={{
					position: 'absolute',
					top: node + 1,
					width: line,
					height: Math.round(size * 0.24),
					backgroundColor: color,
				}}
			/>
			<View
				style={{
					position: 'absolute',
					top: Math.round(size * 0.56),
					width: Math.round(size * 0.58),
					height: line,
					backgroundColor: color,
				}}
			/>
			<View
				style={{
					position: 'absolute',
					bottom: 1,
					left: Math.round(size * 0.1),
					width: node,
					height: node,
					borderRadius: node,
					borderWidth: line,
					borderColor: color,
				}}
			/>
			<View
				style={{
					position: 'absolute',
					bottom: 1,
					right: Math.round(size * 0.1),
					width: node,
					height: node,
					borderRadius: node,
					borderWidth: line,
					borderColor: color,
				}}
			/>
		</View>
	);
}

export function GlobeIcon({ size = 14, color }: IconProps) {
	const stroke = Math.max(1.2, size * 0.09);
	const meridianW = Math.max(4, Math.round(size * 0.44));

	return (
		<View style={[styles.box, { width: size, height: size }]}>
			<View
				style={{
					width: size,
					height: size,
					borderRadius: size / 2,
					borderWidth: stroke,
					borderColor: color,
					alignItems: 'center',
					justifyContent: 'center',
				}}
			>
				<View
					style={{
						position: 'absolute',
						width: meridianW,
						height: size - stroke * 1.4,
						borderRadius: meridianW / 2,
						borderWidth: stroke,
						borderColor: color,
					}}
				/>
				<View
					style={{
						position: 'absolute',
						width: size - stroke * 1.4,
						height: stroke,
						backgroundColor: color,
					}}
				/>
			</View>
		</View>
	);
}

export function WindowsIcon({ size = 12, color }: IconProps) {
	const gap = Math.max(1.5, Math.round(size * 0.14));
	const pane = (size - gap) / 2;

	return (
		<View style={{ width: size, height: size, flexDirection: 'row', flexWrap: 'wrap', gap }}>
			<View style={{ width: pane, height: pane, backgroundColor: color, borderRadius: 1 }} />
			<View style={{ width: pane, height: pane, backgroundColor: color, borderRadius: 1 }} />
			<View style={{ width: pane, height: pane, backgroundColor: color, borderRadius: 1 }} />
			<View style={{ width: pane, height: pane, backgroundColor: color, borderRadius: 1 }} />
		</View>
	);
}

export function OsIcon({ os, size = 12, color }: IconProps & { os: string }) {
	if (os === 'windows') return <WindowsIcon size={size} color={color} />;
	if (os === 'macos') {
		return (
			<View style={[styles.box, { width: size, height: size }]}>
				<View
					style={{
						width: size * 0.72,
						height: size * 0.74,
						borderRadius: size * 0.36,
						backgroundColor: color,
						marginTop: size * 0.16,
					}}
				/>
				<View
					style={{
						position: 'absolute',
						top: 0,
						right: size * 0.24,
						width: size * 0.24,
						height: size * 0.28,
						borderRadius: size * 0.14,
						backgroundColor: color,
						transform: [{ rotate: '25deg' }],
					}}
				/>
			</View>
		);
	}
	return <MonitorIcon size={size} color={color} />;
}

const styles = StyleSheet.create({
	box: {
		alignItems: 'center',
		justifyContent: 'center',
	},
});
