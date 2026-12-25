import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { PowerCommandInputSchema } from '@xernerx/pulse-shared';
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

	let bodyJson: unknown;
	try {
		bodyJson = await request.json();
	} catch {
		return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = PowerCommandInputSchema.safeParse(bodyJson);
	if (!parsed.success) {
		return NextResponse.json({ error: 'Invalid power action', details: parsed.error.flatten() }, { status: 400 });
	}

	await connectToDatabase();
	const device = await DeviceModel.findOne({ _id: id, userId: auth.userId });
	if (!device) {
		return NextResponse.json({ error: 'Device not found' }, { status: 404 });
	}

	const action = parsed.data.action;

	// PS3 running HEN + webMAN MOD supports remote Restart & Shutdown via LAN bridge HTTP API
	if (device.consolePlatform === 'ps3') {
		if (!device.lanIp) {
			return NextResponse.json({ error: `${device.name} needs a LAN IP address for webMAN MOD control` }, { status: 400 });
		}
		const { status, body } = await dispatchToRelay({
			command: 'console-power',
			userId: auth.userId,
			siteId: device.siteId.toString(),
			ip: device.lanIp,
			consolePlatform: 'ps3',
			action,
		});
		if (!body.ok) {
			return NextResponse.json({ error: body.error || `PS3 webMAN ${action} failed` }, { status: status >= 400 ? status : 502 });
		}
		return NextResponse.json({
			ok: true,
			action,
			message: `Sent webMAN "${action}" to ${device.name}`,
		});
	}

	if (device.kind === 'generic') {
		return NextResponse.json({ error: 'Generic devices do not support Sleep/Restart/Shutdown without the Pulse app' }, { status: 400 });
	}

	const policyAllowed =
		(action === 'sleep' && device.powerPolicy?.allowSleep) || (action === 'restart' && device.powerPolicy?.allowRestart) || (action === 'shutdown' && device.powerPolicy?.allowShutdown);

	if (!policyAllowed) {
		return NextResponse.json({ error: `Power action "${action}" is blocked by ${device.name}'s powerPolicy` }, { status: 403 });
	}

	const { status, body } = await dispatchToRelay({
		command: 'power',
		userId: auth.userId,
		targetDeviceId: device._id.toString(),
		action,
	});

	if (!body.ok) {
		return NextResponse.json({ error: body.error || `Failed to execute "${action}"` }, { status: status >= 400 ? status : 502 });
	}

	return NextResponse.json({
		ok: true,
		action,
		message: `Sent "${action}" command to ${device.name}`,
	});
}
