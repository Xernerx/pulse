import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { SyncPanelServerSharesInputSchema } from '@xernerx/pulse-shared';
import { authenticateRequest, hashDeviceToken } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { serializePanelServer } from '@/lib/serializers';
import { PanelServerModel } from '@/models/PanelServer';

export async function POST(request: Request) {
	await connectToDatabase();

	const body = await request.json().catch(() => ({}));
	const parsed = SyncPanelServerSharesInputSchema.safeParse(body);
	if (!parsed.success) {
		return NextResponse.json({ error: 'Invalid server share sync payload', details: parsed.error.flatten() }, { status: 400 });
	}

	const data = parsed.data;
	const normalizedShares = Array.from(new Set(data.sharedWithUsernames.map((u) => u.trim().toLowerCase().replace(/^@/, '')).filter(Boolean)));

	// Mode 1: Direct push from Panel Daemon using its enrolled `X-Server-Token`
	const serverTokenHeader = request.headers.get('x-server-token')?.trim();
	if (serverTokenHeader) {
		const tokenHash = hashDeviceToken(serverTokenHeader);
		const server = await PanelServerModel.findOne({ serverTokenHash: tokenHash });
		if (!server) {
			return NextResponse.json({ error: 'Invalid server token' }, { status: 401 });
		}
		if (data.name) server.name = data.name;
		if (data.hostname) server.hostname = data.hostname;
		if (data.hostIp) server.hostIp = data.hostIp;
		if (data.lanIp) server.lanIp = data.lanIp;
		if (data.panelPort) server.panelPort = data.panelPort;
		if (data.osVersion) server.osVersion = data.osVersion;
		server.sharedWithUsernames = normalizedShares;
		server.lastSeenAt = new Date();
		if (data.panelPublicUrl !== undefined) {
			server.panelPublicUrl = data.panelPublicUrl || undefined;
		}
		await server.save();
		return NextResponse.json({ server: serializePanelServer(server) });
	}

	// Mode 2: Owner-authenticated sync from Pulse Desktop / Cloud UI
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	let server = null;
	if (data.serverId && mongoose.isValidObjectId(data.serverId)) {
		server = await PanelServerModel.findOne({ _id: data.serverId, userId: auth.userId });
	}
	if (!server && data.hostIp) {
		server = await PanelServerModel.findOne({ userId: auth.userId, $or: [{ hostIp: data.hostIp }, { lanIp: data.hostIp }] });
	}
	if (!server && data.hostname) {
		server = await PanelServerModel.findOne({ userId: auth.userId, hostname: data.hostname });
	}
	if (!server) {
		server = await PanelServerModel.findOne({ userId: auth.userId, name: data.name });
	}

	if (server) {
		server.name = data.name || server.name;
		if (data.hostname) server.hostname = data.hostname;
		if (data.hostIp) server.hostIp = data.hostIp;
		if (data.lanIp) server.lanIp = data.lanIp;
		if (data.publicIp) server.publicIp = data.publicIp;
		if (data.panelPort) server.panelPort = data.panelPort;
		if (data.panelPublicUrl !== undefined) server.panelPublicUrl = data.panelPublicUrl || undefined;
		if (data.osVersion) server.osVersion = data.osVersion;
		server.sharedWithUsernames = normalizedShares;
		server.lastSeenAt = new Date();
		await server.save();
	} else {
		server = await PanelServerModel.create({
			userId: auth.userId,
			name: data.name,
			hostname: data.hostname || data.name,
			hostIp: data.hostIp,
			lanIp: data.lanIp || data.hostIp,
			publicIp: data.publicIp,
			panelPort: data.panelPort || 4060,
			panelPublicUrl: data.panelPublicUrl || undefined,
			os: data.os || 'linux',
			osVersion: data.osVersion,
			sharedWithUsernames: normalizedShares,
			lastSeenAt: new Date(),
		});
	}

	return NextResponse.json({ server: serializePanelServer(server) });
}
