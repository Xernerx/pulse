import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { UpdateDeviceInputSchema } from '@xernerx/pulse-shared';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { fetchRelayPresence } from '@/lib/relay';
import { serializeDevice } from '@/lib/serializers';
import { DeviceModel } from '@/models/Device';
import { NetworkSiteModel } from '@/models/NetworkSite';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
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

	const presence = await fetchRelayPresence(auth.userId);
	return NextResponse.json({
		device: serializeDevice(device, presence.get(device._id.toString())),
	});
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	const { id } = await context.params;
	if (!mongoose.isValidObjectId(id)) {
		return NextResponse.json({ error: 'Invalid device ID' }, { status: 400 });
	}

	try {
		const body = await request.json();
		const parsed = UpdateDeviceInputSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json({ error: 'Invalid device update data', details: parsed.error.flatten() }, { status: 400 });
		}

		await connectToDatabase();
		const device = await DeviceModel.findOne({ _id: id, userId: auth.userId });
		if (!device) {
			return NextResponse.json({ error: 'Device not found' }, { status: 404 });
		}

		const data = parsed.data;
		if (data.siteId) {
			if (!mongoose.isValidObjectId(data.siteId)) {
				return NextResponse.json({ error: 'Invalid siteId' }, { status: 400 });
			}
			const site = await NetworkSiteModel.findOne({ _id: data.siteId, userId: auth.userId });
			if (!site) {
				return NextResponse.json({ error: 'Target site not found' }, { status: 404 });
			}
			device.siteId = site._id;
		}

		if (data.name !== undefined) device.name = data.name;
		if (data.hostname !== undefined) device.hostname = data.hostname;
		if (data.deviceType !== undefined) {
			device.deviceType = data.deviceType;
			if (data.deviceType !== 'console' && data.consolePlatform === undefined) {
				device.consolePlatform = undefined;
				device.psnCredential = undefined;
			}
		}
		if (data.os !== undefined) device.os = data.os;
		if (data.osVersion !== undefined) device.osVersion = data.osVersion;
		if (data.macAddress !== undefined) device.macAddress = data.macAddress;
		if (data.lanIp !== undefined) device.lanIp = data.lanIp;
		if (data.broadcastIp !== undefined) device.broadcastIp = data.broadcastIp;
		if (data.tailscaleIp !== undefined) device.tailscaleIp = data.tailscaleIp;
		if (data.sshUser !== undefined) device.sshUser = data.sshUser;
		if (data.sshPort !== undefined) device.sshPort = data.sshPort;
		if (data.rdpHost !== undefined) device.rdpHost = data.rdpHost.trim() || undefined;
		if (data.rdpPort !== undefined) device.rdpPort = data.rdpPort;
		if (data.rdpMode !== undefined) device.rdpMode = data.rdpMode;
		if (data.consolePlatform !== undefined) device.consolePlatform = data.consolePlatform;
		if (data.psnCredential !== undefined) device.psnCredential = data.psnCredential;
		if (data.capabilities) {
			device.capabilities = {
				...device.capabilities,
				...data.capabilities,
			};
		}
		if (data.powerPolicy) {
			device.powerPolicy = {
				...device.powerPolicy,
				...data.powerPolicy,
			};
		}
		if (data.wallpaperDataUrl !== undefined) {
			device.wallpaperDataUrl = data.wallpaperDataUrl;
		}
		if (data.autoSiteSwitch !== undefined) {
			device.autoSiteSwitch = data.autoSiteSwitch;
		}
		if (data.roaming !== undefined) {
			device.roaming = data.roaming;
		}
		if (data.notifyOnStatusChange !== undefined) {
			device.notifyOnStatusChange = data.notifyOnStatusChange;
		}

		await device.save();
		return NextResponse.json({ device: serializeDevice(device) });
	} catch (err) {
		return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to update device' }, { status: 500 });
	}
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	const { id } = await context.params;
	if (!mongoose.isValidObjectId(id)) {
		return NextResponse.json({ error: 'Invalid device ID' }, { status: 400 });
	}

	await connectToDatabase();
	const deleted = await DeviceModel.findOneAndDelete({ _id: id, userId: auth.userId });
	if (!deleted) {
		return NextResponse.json({ error: 'Device not found' }, { status: 404 });
	}

	return NextResponse.json({ ok: true });
}
