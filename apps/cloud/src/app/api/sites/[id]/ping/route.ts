/** @format */

import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { dispatchToRelay } from '@/lib/relay';
import { DeviceModel } from '@/models/Device';
import { NetworkSiteModel } from '@/models/NetworkSite';

interface PingResultEntry {
	deviceId: string;
	ip?: string;
	resolvedIp?: string;
	online: boolean;
	latencyMs?: number;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	const { id } = await context.params;
	if (!mongoose.isValidObjectId(id)) {
		return NextResponse.json({ error: 'Invalid site id' }, { status: 400 });
	}

	let deviceIds: string[] | undefined;
	try {
		const raw = (await request.json().catch(() => null)) as { deviceIds?: unknown } | null;
		if (raw && Array.isArray(raw.deviceIds)) {
			deviceIds = raw.deviceIds.filter((x): x is string => typeof x === 'string' && mongoose.isValidObjectId(x));
		}
	} catch {
		// Empty body is fine -> ping all generic non-console devices in the site
	}

	await connectToDatabase();
	const site = await NetworkSiteModel.findOne({ _id: id, userId: auth.userId });
	if (!site) {
		return NextResponse.json({ error: 'Site not found' }, { status: 404 });
	}

	const deviceQuery: Record<string, unknown> = {
		userId: auth.userId,
		siteId: site._id,
	};
	if (deviceIds && deviceIds.length > 0) {
		deviceQuery._id = { $in: deviceIds };
	} else {
		deviceQuery.kind = 'generic';
		deviceQuery.consolePlatform = { $exists: false };
	}

	const devices = await DeviceModel.find(deviceQuery);
	const targets = devices
		.filter((d) => Boolean(d.lanIp || d.tailscaleIp || d.macAddress))
		.map((d) => ({
			deviceId: d._id.toString(),
			ip: d.lanIp || d.tailscaleIp || undefined,
			macAddress: d.macAddress || undefined,
		}));

	if (targets.length === 0) {
		return NextResponse.json({ ok: true, siteId: id, results: [] });
	}

	const dispatch = await dispatchToRelay({
		command: 'ping',
		userId: auth.userId,
		siteId: id,
		targets,
	});

	if (!dispatch.body.ok) {
		return NextResponse.json({ error: dispatch.body.error || 'No online bridge available to ping devices on this site' }, { status: dispatch.status >= 400 ? dispatch.status : 502 });
	}

	const data = dispatch.body.data as { results?: PingResultEntry[] } | undefined;
	const results = Array.isArray(data?.results) ? data.results : [];

	// Persist fresh DHCP IPs and lastSeenAt for reachable generic devices (best-effort)
	const now = new Date();
	const updates: Array<Promise<unknown>> = [];
	const byId = new Map(devices.map((d) => [d._id.toString(), d]));
	for (const r of results) {
		const doc = byId.get(r.deviceId);
		if (!doc) continue;
		const patch: Record<string, unknown> = {};
		if (r.online) patch.lastSeenAt = now;
		if (r.resolvedIp && r.resolvedIp !== doc.lanIp) patch.lanIp = r.resolvedIp;
		if (Object.keys(patch).length > 0) {
			updates.push(DeviceModel.updateOne({ _id: doc._id, userId: auth.userId }, { $set: patch }).catch(() => {}));
		}
	}
	if (updates.length > 0) {
		await Promise.all(updates);
	}

	return NextResponse.json({
		ok: true,
		siteId: id,
		bridgeDeviceId: dispatch.body.bridgeDeviceId,
		results,
	});
}
