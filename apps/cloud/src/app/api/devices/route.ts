import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { CreateDeviceInputSchema, getDefaultPowerPolicy } from '@xernerx/pulse-shared';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { fetchRelayPresence } from '@/lib/relay';
import { serializeDevice } from '@/lib/serializers';
import { DeviceModel } from '@/models/Device';
import { NetworkSiteModel } from '@/models/NetworkSite';

export async function GET(request: Request) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	await connectToDatabase();
	const url = new URL(request.url);
	const siteId = url.searchParams.get('siteId');

	const query: Record<string, unknown> = { userId: auth.userId };
	if (siteId) {
		if (!mongoose.isValidObjectId(siteId)) {
			return NextResponse.json({ error: 'Invalid siteId filter' }, { status: 400 });
		}
		query.siteId = siteId;
	}

	const [docs, presenceMap] = await Promise.all([DeviceModel.find(query).sort({ kind: 1, name: 1 }), fetchRelayPresence(auth.userId)]);

	const devices = docs.map((doc) => serializeDevice(doc, presenceMap.get(doc._id.toString())));
	return NextResponse.json({ devices });
}

export async function POST(request: Request) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	try {
		const body = await request.json();
		const parsed = CreateDeviceInputSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json({ error: 'Invalid device data', details: parsed.error.flatten() }, { status: 400 });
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

		const defaultPolicy = getDefaultPowerPolicy(data.deviceType);
		const mergedPolicy = {
			...defaultPolicy,
			...(data.powerPolicy ?? {}),
		};

		const device = await DeviceModel.create({
			userId: auth.userId,
			siteId: site._id,
			name: data.name,
			hostname: data.hostname,
			kind: data.kind,
			deviceType: data.deviceType,
			os: data.os,
			osVersion: data.osVersion,
			macAddress: data.macAddress,
			lanIp: data.lanIp,
			broadcastIp: data.broadcastIp || site.broadcastIp,
			tailscaleIp: data.tailscaleIp,
			sshUser: data.sshUser,
			sshPort: data.sshPort,
			rdpHost: data.rdpHost?.trim() || undefined,
			rdpPort: data.rdpPort,
			rdpMode: data.rdpMode ?? 'direct',
			consolePlatform: data.consolePlatform,
			psnCredential: data.psnCredential,
			capabilities: {
				wolBridge: data.kind === 'managed' ? Boolean(data.capabilities?.wolBridge) : false,
				lanScanner: data.kind === 'managed' ? Boolean(data.capabilities?.lanScanner) : false,
				remotePower: data.kind === 'managed' ? Boolean(data.capabilities?.remotePower) : false,
				autostart: data.kind === 'managed' ? Boolean(data.capabilities?.autostart) : false,
				wolConfigured: Boolean(data.capabilities?.wolConfigured),
			},
			powerPolicy: mergedPolicy,
			notifyOnStatusChange: Boolean(data.notifyOnStatusChange),
			wallpaperDataUrl: data.wallpaperDataUrl,
		});

		return NextResponse.json({ device: serializeDevice(device) }, { status: 201 });
	} catch (err) {
		return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to create device' }, { status: 500 });
	}
}
