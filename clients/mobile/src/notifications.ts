/** @format */

import { PermissionsAndroid, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

export const DEVICE_STATUS_CHANNEL_ID = 'device-status';

let handlerConfigured = false;
let channelInitialized = false;

export function configureNotificationHandler(): void {
	if (handlerConfigured) return;
	handlerConfigured = true;
	Notifications.setNotificationHandler({
		handleNotification: async () => ({
			shouldShowBanner: true,
			shouldShowList: true,
			shouldPlaySound: true,
			shouldSetBadge: false,
		}),
	});
}

configureNotificationHandler();

export async function ensureNotificationChannelAsync(): Promise<void> {
	if (Platform.OS !== 'android' || channelInitialized) return;
	try {
		await Notifications.setNotificationChannelAsync(DEVICE_STATUS_CHANNEL_ID, {
			name: 'Device Status Alerts',
			description: 'Notifications when watched Pulse devices come online or go offline',
			importance: Notifications.AndroidImportance.HIGH,
			vibrationPattern: [0, 200, 120, 200],
			lightColor: '#8b7cf6',
			sound: 'default',
			enableVibrate: true,
			showBadge: true,
		});
		channelInitialized = true;
	} catch {
		// Non-fatal on unsupported runtimes
	}
}

export interface NotificationPermissionResult {
	granted: boolean;
	canAskAgain: boolean;
	status: string;
}

export async function getNotificationPermissionStatusAsync(): Promise<NotificationPermissionResult> {
	try {
		const res = await Notifications.getPermissionsAsync();
		const granted = res.granted || res.status === 'granted';
		return {
			granted,
			canAskAgain: res.canAskAgain ?? !granted,
			status: res.status,
		};
	} catch {
		return { granted: false, canAskAgain: false, status: 'undetermined' };
	}
}

export async function requestNotificationPermissionAsync(): Promise<NotificationPermissionResult> {
	configureNotificationHandler();
	// Android 13+ requires at least one notification channel to exist before requesting POST_NOTIFICATIONS
	await ensureNotificationChannelAsync();

	try {
		const existing = await Notifications.getPermissionsAsync();
		if (existing.granted || existing.status === 'granted') {
			return { granted: true, canAskAgain: true, status: existing.status };
		}

		// Explicit Android 13+ (API 33+) runtime permission request fallback
		if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
			try {
				const androidResult = await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS');
				if (androidResult === PermissionsAndroid.RESULTS.GRANTED) {
					return { granted: true, canAskAgain: true, status: 'granted' };
				}
			} catch {
				// Fall through to expo-notifications request
			}
		}

		const requested = await Notifications.requestPermissionsAsync({
			ios: {
				allowAlert: true,
				allowBadge: true,
				allowSound: true,
			},
		});
		const granted = requested.granted || requested.status === 'granted';
		return {
			granted,
			canAskAgain: requested.canAskAgain ?? false,
			status: requested.status,
		};
	} catch {
		return { granted: false, canAskAgain: false, status: 'denied' };
	}
}

export async function sendDeviceStatusNotification(params: {
	title: string;
	body: string;
	deviceId: string;
	online: boolean;
}): Promise<boolean> {
	configureNotificationHandler();
	await ensureNotificationChannelAsync();

	try {
		const perm = await getNotificationPermissionStatusAsync();
		if (!perm.granted) return false;

		await Notifications.scheduleNotificationAsync({
			content: {
				title: params.title,
				body: params.body,
				sound: 'default',
				priority: Notifications.AndroidNotificationPriority.HIGH,
				data: {
					deviceId: params.deviceId,
					online: params.online,
				},
			},
			trigger: Platform.OS === 'android' ? { channelId: DEVICE_STATUS_CHANNEL_ID } : null,
		});
		return true;
	} catch {
		return false;
	}
}
