import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { EnrollDeviceInputSchema, getDefaultPowerPolicy, mergeNetworkFingerprint } from '@xernerx/pulse-shared';
import { authenticateRequest, generateDeviceToken, hashDeviceToken } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { getPublicRelayWsUrl } from '@/lib/relay';
import { serializeDevice } from '@/lib/serializers';
import { DeviceModel } from '@/models/Device';
import { NetworkSiteModel } from '@/models/NetworkSite';

export async function POST(request: Request) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	try {
		const body = await request.json();
		const parsed = EnrollDeviceInputSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json({ error: 'Invalid enrollment data', details: parsed.error.flatten() }, { status: 400 });
		}

		const data = parsed.data;
		if (!mongoose.isValidObjectId(data.siteId)) {
			return NextResponse.json({ error: 'Invalid siteId' }, { status: 400 });
		}

		await connectToDatabase();
		const site = await NetworkSiteModel.findOne({ _id: data.siteId, userId: auth.userId });
		if (!site) {
			return NextResponse.json({ error: 'Target site not found' }, { status: 404 });
		}

		const deviceToken = generateDeviceToken();
		const deviceTokenHash = hashDeviceToken(deviceToken);
		const defaultPolicy = getDefaultPowerPolicy(data.deviceType);
		const mergedPolicy = {
			...defaultPolicy,
			...(data.powerPolicy ?? {}),
		};

		const capabilities = {
			wolBridge: Boolean(data.capabilities?.wolBridge),
			lanScanner: Boolean(data.capabilities?.lanScanner ?? data.capabilities?.wolBridge),
			remotePower: Boolean(data.capabilities?.remotePower),
			remoteUpdate: Boolean(data.capabilities?.remoteUpdate),
			autostart: Boolean(data.capabilities?.autostart),
			wolConfigured: Boolean(data.capabilities?.wolConfigured),
		};

		let device = null;
		if (data.deviceId && mongoose.isValidObjectId(data.deviceId)) {
			device = await DeviceModel.findOne({ _id: data.deviceId, userId: auth.userId });
		}
		if (!device) {
			device = await DeviceModel.findOne({
				userId: auth.userId,
				macAddress: data.macAddress,
			});
		}

		if (device) {
			device.siteId = site._id;
			device.name = data.name;
			device.hostname = data.hostname ?? device.hostname;
			device.kind = 'managed';
			device.deviceType = data.deviceType;
			device.os = data.os;
			device.osVersion = data.osVersion;
			device.macAddress = data.macAddress;
			device.lanIp = data.lanIp ?? device.lanIp;
			device.broadcastIp = data.broadcastIp ?? site.broadcastIp ?? device.broadcastIp;
			device.tailscaleIp = data.tailscaleIp ?? device.tailscaleIp;
			device.sshUser = data.sshUser ?? device.sshUser;
			device.sshPort = data.sshPort;
			device.rdpPort = data.rdpPort;
			device.capabilities = capabilities;
			device.powerPolicy = mergedPolicy;
			device.deviceTokenHash = deviceTokenHash;
			if (data.autoSiteSwitch !== undefined) device.autoSiteSwitch = data.autoSiteSwitch;
			if (data.roaming !== undefined) device.roaming = data.roaming;
			if (data.wallpaperDataUrl !== undefined) device.wallpaperDataUrl = data.wallpaperDataUrl;
			device.lastSeenAt = new Date();
			await device.save();
		} else {
			device = await DeviceModel.create({
				userId: auth.userId,
				siteId: site._id,
				name: data.name,
				hostname: data.hostname,
				kind: 'managed',
				deviceType: data.deviceType,
				os: data.os,
				osVersion: data.osVersion,
				macAddress: data.macAddress,
				lanIp: data.lanIp,
				broadcastIp: data.broadcastIp || site.broadcastIp,
				tailscaleIp: data.tailscaleIp,
				sshUser: data.sshUser,
				sshPort: data.sshPort,
				rdpPort: data.rdpPort,
				capabilities,
				powerPolicy: mergedPolicy,
				autoSiteSwitch: data.autoSiteSwitch ?? data.deviceType === 'laptop',
				roaming: data.roaming ?? false,
				deviceTokenHash,
				wallpaperDataUrl: data.wallpaperDataUrl,
				lastSeenAt: new Date(),
			});
		}

		// Automatically learn this site's network fingerprint (Gateway MAC / SSID / Subnet)
		if (data.networkFingerprint && !data.roaming) {
			site.fingerprints = mergeNetworkFingerprint(site.fingerprints, data.networkFingerprint);
			if (!site.subnetCidr && data.networkFingerprint.subnetCidr) {
				site.subnetCidr = data.networkFingerprint.subnetCidr;
			}
			await site.save();
		}

		return NextResponse.json({
			device: serializeDevice(device),
			deviceToken,
			relayUrl: getPublicRelayWsUrl(),
		});
	} catch (err) {
		return NextResponse.json({ error: err instanceof Error ? err.message : 'Device enrollment failed' }, { status: 500 });
	}
}
