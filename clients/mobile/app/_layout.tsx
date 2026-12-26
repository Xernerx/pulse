/** @format */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PulseSidebarProvider, PulseTopBar } from '../src/components/PulseSidebar';
import { PulseSessionProvider } from '../src/session';
import { useXernerxTheme, XernerxThemeProvider } from '../src/theme/ThemeProvider';

function ThemedStack() {
	const { mode, palette } = useXernerxTheme();
	const segments = useSegments();
	const hideTopBar = segments[0] === '(auth)';

	return (
		<View style={[styles.root, { backgroundColor: palette.background }]}>
			<StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
			{!hideTopBar && <PulseTopBar />}
			<View style={styles.content}>
				<Stack
					screenOptions={{
						headerShown: false,
						contentStyle: { backgroundColor: palette.background },
						animation: 'fade',
					}}
				>
					<Stack.Screen name="index" />
					<Stack.Screen name="servers" />
					<Stack.Screen name="networks" />
					<Stack.Screen name="scan" />
					<Stack.Screen name="(auth)/login" options={{ animation: 'slide_from_bottom' }} />
				</Stack>
			</View>
		</View>
	);
}

export default function RootLayout() {
	return (
		<SafeAreaProvider>
			<XernerxThemeProvider>
				<PulseSessionProvider>
					<PulseSidebarProvider>
						<ThemedStack />
					</PulseSidebarProvider>
				</PulseSessionProvider>
			</XernerxThemeProvider>
		</SafeAreaProvider>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	content: { flex: 1 },
});
