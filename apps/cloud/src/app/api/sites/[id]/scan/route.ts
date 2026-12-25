import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import type { DiscoveredLanDevice } from '@xernerx/pulse-shared';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { dispatchToRelay } from '@/lib/relay';
import { DeviceModel } from '@/models/Device';
import { NetworkSiteModel } from '@/models/NetworkSite';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	const { id } = await context.params;
	if (!mongoose.isValidObjectId(id)) {
		return NextResponse.json({ error: 'Invalid site ID' }, { status: 400 });
	}

	await connectToDatabase();
	const site = await NetworkSiteModel.findOne({ _id: id, userId: auth.userId });
	if (!site) {
		return NextResponse.json({ error: 'Site not found' }, { status: 404 });
	}

	const { status, body } = await dispatchToRelay({
		command: 'scan',
		userId: auth.userId,
		siteId: site._id.toString(),
		timeoutMs: 3500,
	});

	if (!body.ok) {
		return NextResponse.json({ error: body.error || 'Remote LAN scan failed' }, { status: status >= 400 ? status : 502 });
	}

	const savedDevices = await DeviceModel.find({ userId: auth.userId }).select('macAddress');
	const savedMacs = new Set(savedDevices.map((d) => d.macAddress.toUpperCase()));

	const rawDevices = (body.data as { devices?: DiscoveredLanDevice[] } | undefined)?.devices ?? [];

	const devices: DiscoveredLanDevice[] = rawDevices.map((d) => ({
		...d,
		alreadySaved: savedMacs.has(d.macAddress.toUpperCase()),
	}));

	return NextResponse.json({
		ok: true,
		siteId: site._id.toString(),
		bridgeDeviceId: body.bridgeDeviceId,
		devices,
	});
}
