/** @format */

import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { dispatchToRelay } from '@/lib/relay';
import { DeviceModel } from '@/models/Device';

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

	if (!device.consolePlatform || !device.lanIp) {
		return NextResponse.json({ error: 'Device is not configured as a network console with a LAN IP' }, { status: 400 });
	}

	const { status, body } = await dispatchToRelay({
		command: 'console-poll',
		userId: auth.userId,
		siteId: device.siteId.toString(),
		targets: [
			{
				deviceId: device._id.toString(),
				ip: device.lanIp,
				consolePlatform: device.consolePlatform,
			},
		],
	});

	if (!body.ok) {
		return NextResponse.json({ error: body.error || 'Console poll failed' }, { status: status >= 400 ? status : 502 });
	}

	const results = (body.data as { results?: Array<{ deviceId: string; online: boolean; consoleState: 'awake' | 'standby' | 'off'; telemetry?: unknown }> } | undefined)?.results || [];
	const item = results[0];

	return NextResponse.json({
		ok: true,
		online: Boolean(item?.online),
		consoleState: item?.consoleState ?? 'off',
		telemetry: item?.telemetry,
	});
}
