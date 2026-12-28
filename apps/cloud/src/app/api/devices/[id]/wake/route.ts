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

	// PlayStation 4 / 5 use Sony DDP Wakeup over LAN instead of raw Ethernet WOL
	if (device.consolePlatform === 'ps4' || device.consolePlatform === 'ps5') {
		if (!device.lanIp) {
			return NextResponse.json({ error: `${device.name} needs a LAN IP address for PlayStation Wake` }, { status: 400 });
		}
		const { status, body } = await dispatchToRelay({
			command: 'console-wake',
			userId: auth.userId,
			siteId: device.siteId.toString(),
			ip: device.lanIp,
			consolePlatform: device.consolePlatform,
			psnCredential: device.psnCredential,
		});
		if (!body.ok) {
			return NextResponse.json({ error: body.error || 'PlayStation Wake failed' }, { status: status >= 400 ? status : 502 });
		}
		return NextResponse.json({
			ok: true,
			bridgeDeviceId: body.bridgeDeviceId,
			message: `Sent ${device.consolePlatform.toUpperCase()} Wake signal to ${device.name} (${device.lanIp})`,
		});
	}

	if (device.consolePlatform === 'ps3') {
		return NextResponse.json({ error: 'PS3 does not support network Wake-on-LAN (turn on manually or via smart plug)' }, { status: 400 });
	}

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

	const viaLabel = body.bridgeNames && body.bridgeNames.length > 0 ? ` via ${body.bridgeNames.join(', ')}` : '';
	return NextResponse.json({
		ok: true,
		bridgeDeviceId: body.bridgeDeviceId,
		bridgeDeviceIds: body.bridgeDeviceIds,
		bridgeNames: body.bridgeNames,
		attempts: body.attempts,
		message: `Magic Packet dispatched for ${device.name} (${device.macAddress})${viaLabel}`,
	});
}
