import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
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
		return NextResponse.json({ error: 'Invalid device ID' }, { status: 400 });
	}

	await connectToDatabase();
	const device = await DeviceModel.findOne({ _id: id, userId: auth.userId });
	if (!device) {
		return NextResponse.json({ error: 'Device not found' }, { status: 404 });
	}

	const site = await NetworkSiteModel.findById(device.siteId);
	const broadcastIp = device.broadcastIp || site?.broadcastIp;

	const { status, body } = await dispatchToRelay({
		command: 'wake',
		userId: auth.userId,
		siteId: device.siteId.toString(),
		targetDeviceId: device._id.toString(),
		macAddress: device.macAddress,
		broadcastIp,
	});

	if (!body.ok) {
		return NextResponse.json({ error: body.error || 'Wake-on-LAN dispatch failed' }, { status: status >= 400 ? status : 502 });
	}

	return NextResponse.json({
		ok: true,
		bridgeDeviceId: body.bridgeDeviceId,
		attempts: body.attempts,
		message: `Magic Packet dispatched for ${device.name} (${device.macAddress})`,
	});
}
