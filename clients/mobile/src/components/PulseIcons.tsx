/** @format */

import React from 'react';
import { Camera, Cast, Cpu, Gamepad2, Globe, HardDrive, Home, Laptop, Monitor, Network, Plus, Printer, Radar, Router, Search, Server, Smartphone, Speaker, Tablet, Terminal, Tv, X } from 'lucide-react-native';
import Svg, { Rect } from 'react-native-svg';

export interface IconProps {
	size?: number;
	color: string;
	strokeWidth?: number;
}

export function SearchIcon({ size = 16, color, strokeWidth = 2 }: IconProps) {
	return <Search size={size} color={color} strokeWidth={strokeWidth} />;
}

export function PlusIcon({ size = 16, color, strokeWidth = 2.2 }: IconProps) {
	return <Plus size={size} color={color} strokeWidth={strokeWidth} />;
}

export function CloseIcon({ size = 15, color, strokeWidth = 2.2 }: IconProps) {
	return <X size={size} color={color} strokeWidth={strokeWidth} />;
}

export function RadarIcon({ size = 16, color, strokeWidth = 2 }: IconProps) {
	return <Radar size={size} color={color} strokeWidth={strokeWidth} />;
}

export function MonitorIcon({ size = 16, color, strokeWidth = 2 }: IconProps) {
	return <Monitor size={size} color={color} strokeWidth={strokeWidth} />;
}

export function NetworkIcon({ size = 15, color, strokeWidth = 2 }: IconProps) {
	return <Network size={size} color={color} strokeWidth={strokeWidth} />;
}

export function GlobeIcon({ size = 14, color, strokeWidth = 2 }: IconProps) {
	return <Globe size={size} color={color} strokeWidth={strokeWidth} />;
}

export function WindowsIcon({ size = 12, color }: IconProps) {
	return (
		<Svg width={size} height={size} viewBox="0 0 16 16" fill="none">
			<Rect x={1} y={1} width={6.2} height={6.2} rx={1.1} fill={color} />
			<Rect x={8.8} y={1} width={6.2} height={6.2} rx={1.1} fill={color} />
			<Rect x={1} y={8.8} width={6.2} height={6.2} rx={1.1} fill={color} />
			<Rect x={8.8} y={8.8} width={6.2} height={6.2} rx={1.1} fill={color} />
		</Svg>
	);
}

export function GamepadIcon({ size = 16, color, strokeWidth = 2 }: IconProps) {
	return <Gamepad2 size={size} color={color} strokeWidth={strokeWidth} />;
}

export function OsIcon({ os, size = 12, color }: IconProps & { os: string }) {
	if (os === 'windows') return <WindowsIcon size={size} color={color} />;
	if (os === 'playstation') return <Gamepad2 size={size} color={color} strokeWidth={2} />;
	if (os === 'linux') return <Terminal size={size} color={color} strokeWidth={2} />;
	if (os === 'macos') return <Laptop size={size} color={color} strokeWidth={2} />;
	return <Monitor size={size} color={color} strokeWidth={2} />;
}

export function ServerIcon({ size = 16, color, strokeWidth = 2 }: IconProps) {
	return <Server size={size} color={color} strokeWidth={strokeWidth} />;
}

export function LaptopIcon({ size = 16, color, strokeWidth = 2 }: IconProps) {
	return <Laptop size={size} color={color} strokeWidth={strokeWidth} />;
}

export function NasIcon({ size = 16, color, strokeWidth = 2 }: IconProps) {
	return <HardDrive size={size} color={color} strokeWidth={strokeWidth} />;
}

export function PhoneIcon({ size = 16, color = '#ffffff', strokeWidth = 2 }: IconProps) {
	return <Smartphone size={size} color={color} strokeWidth={strokeWidth} />;
}

export function RouterIcon({ size = 16, color = '#ffffff', strokeWidth = 2 }: IconProps) {
	return <Router size={size} color={color} strokeWidth={strokeWidth} />;
}

export function TvIcon({ size = 16, color = '#ffffff', strokeWidth = 2 }: IconProps) {
	return <Tv size={size} color={color} strokeWidth={strokeWidth} />;
}

export function DeviceTypeIcon({ type, size = 16, color, strokeWidth = 2 }: IconProps & { type?: string }) {
	if (type === 'server') return <Server size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'laptop') return <Laptop size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'nas') return <HardDrive size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'console') return <Gamepad2 size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'router') return <Router size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'phone') return <Smartphone size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'tablet') return <Tablet size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'tv') return <Tv size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'media') return <Cast size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'printer') return <Printer size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'camera') return <Camera size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'audio') return <Speaker size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'smarthome') return <Home size={size} color={color} strokeWidth={strokeWidth} />;
	if (type === 'iot') return <Cpu size={size} color={color} strokeWidth={strokeWidth} />;
	return <Monitor size={size} color={color} strokeWidth={strokeWidth} />;
}
