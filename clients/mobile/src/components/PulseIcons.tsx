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

export function GamepadIcon({ size = 16, color }: IconProps) {
	const bodyW = Math.round(size * 0.92);
	const bodyH = Math.round(size * 0.58);
	const stroke = Math.max(1.4, size * 0.095);
	const dot = Math.max(2, Math.round(size * 0.13));

	return (
		<View style={[styles.box, { width: size, height: size }]}>
			<View
				style={{
					width: bodyW,
					height: bodyH,
					borderRadius: Math.round(bodyH * 0.45),
					borderWidth: stroke,
					borderColor: color,
					flexDirection: 'row',
					alignItems: 'center',
					justifyContent: 'space-between',
					paddingHorizontal: Math.max(2, Math.round(size * 0.14)),
				}}
			>
				<View style={{ width: Math.max(3, Math.round(size * 0.2)), height: stroke, backgroundColor: color, borderRadius: stroke }} />
				<View style={{ flexDirection: 'row', gap: 1.5 }}>
					<View style={{ width: dot, height: dot, borderRadius: dot, backgroundColor: color }} />
					<View style={{ width: dot, height: dot, borderRadius: dot, backgroundColor: color }} />
				</View>
			</View>
		</View>
	);
}

export function OsIcon({ os, size = 12, color }: IconProps & { os: string }) {
	if (os === 'windows') return <WindowsIcon size={size} color={color} />;
	if (os === 'playstation') return <GamepadIcon size={size} color={color} />;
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

export function ServerIcon({ size = 16, color }: IconProps) {
	const w = Math.round(size * 0.84);
	const h = Math.max(4, Math.round(size * 0.3));
	const stroke = Math.max(1.3, size * 0.09);

	return (
		<View style={[styles.box, { width: size, height: size, gap: 2.5 }]}>
			<View style={{ width: w, height: h, borderRadius: 2.5, borderWidth: stroke, borderColor: color, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2.5 }}>
				<View style={{ width: 2, height: 2, borderRadius: 1, backgroundColor: color }} />
			</View>
			<View style={{ width: w, height: h, borderRadius: 2.5, borderWidth: stroke, borderColor: color, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2.5 }}>
				<View style={{ width: 2, height: 2, borderRadius: 1, backgroundColor: color }} />
			</View>
		</View>
	);
}

export function LaptopIcon({ size = 16, color }: IconProps) {
	const screenW = Math.round(size * 0.78);
	const screenH = Math.round(size * 0.54);
	const stroke = Math.max(1.4, size * 0.095);

	return (
		<View style={[styles.box, { width: size, height: size, gap: 1.5 }]}>
			<View style={{ width: screenW, height: screenH, borderRadius: 2.5, borderWidth: stroke, borderColor: color }} />
			<View style={{ width: Math.round(size * 0.94), height: stroke, borderRadius: stroke, backgroundColor: color }} />
		</View>
	);
}

export function NasIcon({ size = 16, color }: IconProps) {
	const box = Math.round(size * 0.8);
	const stroke = Math.max(1.4, size * 0.095);

	return (
		<View style={[styles.box, { width: size, height: size }]}>
			<View style={{ width: box, height: box, borderRadius: 3, borderWidth: stroke, borderColor: color, justifyContent: 'flex-end', paddingBottom: 2, paddingHorizontal: 2.5, gap: 2 }}>
				<View style={{ width: '100%', height: stroke * 0.8, backgroundColor: color, opacity: 0.5 }} />
				<View style={{ flexDirection: 'row', gap: 2 }}>
					<View style={{ width: 2, height: 2, borderRadius: 1, backgroundColor: color }} />
					<View style={{ width: 2, height: 2, borderRadius: 1, backgroundColor: color }} />
				</View>
			</View>
		</View>
	);
}

export function PhoneIcon({ size = 16, color = '#ffffff' }: IconProps) {
	const bw = Math.max(1.4, size * 0.1);
	return (
		<View style={[styles.box, { width: size, height: size }]}>
			<View
				style={{
					width: size * 0.56,
					height: size * 0.86,
					borderRadius: size * 0.15,
					borderWidth: bw,
					borderColor: color,
					alignItems: 'center',
					justifyContent: 'flex-end',
					paddingBottom: size * 0.1,
				}}
			>
				<View style={{ width: size * 0.16, height: bw, borderRadius: bw, backgroundColor: color }} />
			</View>
		</View>
	);
}

export function RouterIcon({ size = 16, color = '#ffffff' }: IconProps) {
	const bw = Math.max(1.4, size * 0.1);
	return (
		<View style={[styles.box, { width: size, height: size }]}>
			<View
				style={{
					width: size * 0.44,
					height: size * 0.22,
					borderTopWidth: bw,
					borderLeftWidth: bw,
					borderRightWidth: bw,
					borderColor: color,
					borderTopLeftRadius: size * 0.25,
					borderTopRightRadius: size * 0.25,
					marginBottom: size * 0.08,
				}}
			/>
			<View
				style={{
					width: size * 0.86,
					height: size * 0.36,
					borderRadius: size * 0.1,
					borderWidth: bw,
					borderColor: color,
					flexDirection: 'row',
					alignItems: 'center',
					paddingHorizontal: size * 0.12,
					gap: size * 0.08,
				}}
			>
				<View style={{ width: bw * 1.1, height: bw * 1.1, borderRadius: bw, backgroundColor: color }} />
				<View style={{ width: bw * 1.1, height: bw * 1.1, borderRadius: bw, backgroundColor: color }} />
			</View>
		</View>
	);
}

export function TvIcon({ size = 16, color = '#ffffff' }: IconProps) {
	const bw = Math.max(1.4, size * 0.1);
	return (
		<View style={[styles.box, { width: size, height: size }]}>
			<View style={{ width: size * 0.88, height: size * 0.6, borderRadius: size * 0.12, borderWidth: bw, borderColor: color }} />
			<View style={{ width: size * 0.48, height: bw, backgroundColor: color, borderRadius: bw, marginTop: size * 0.1 }} />
		</View>
	);
}

export function DeviceTypeIcon({ type, size = 16, color }: IconProps & { type?: string }) {
	if (type === 'server') return <ServerIcon size={size} color={color} />;
	if (type === 'laptop') return <LaptopIcon size={size} color={color} />;
	if (type === 'nas') return <NasIcon size={size} color={color} />;
	if (type === 'console') return <GamepadIcon size={size} color={color} />;
	if (type === 'router') return <RouterIcon size={size} color={color} />;
	if (type === 'phone' || type === 'tablet') return <PhoneIcon size={size} color={color} />;
	if (type === 'tv') return <TvIcon size={size} color={color} />;
	if (type === 'iot' || type === 'printer' || type === 'camera' || type === 'audio') return <GlobeIcon size={size} color={color} />;
	return <MonitorIcon size={size} color={color} />;
}

const styles = StyleSheet.create({
	box: {
		alignItems: 'center',
		justifyContent: 'center',
	},
});
