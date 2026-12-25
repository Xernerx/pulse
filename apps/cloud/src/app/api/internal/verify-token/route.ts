/** @format */

import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hashDeviceToken } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { DeviceModel } from '@/models/Device';
import { PanelServerModel } from '@/models/PanelServer';

const VerifyTokenInputSchema = z.object({
	kind: z.enum(['device', 'panel']),
	id: z.string().min(1),
	userId: z.string().min(1),
	token: z.string().min(1).max(512),
});

function timingSafeHexEqual(a: string, b: string): boolean {
	const bufA = Buffer.from(a, 'utf8');
	const bufB = Buffer.from(b, 'utf8');
	if (bufA.length !== bufB.length) return false;
	return crypto.timingSafeEqual(bufA, bufB);
}

function isAuthorizedInternalRequest(request: Request): boolean {
	const expected = process.env.RELAY_INTERNAL_SECRET || 'xernerx-pulse-dev-internal-secret';
	const provided = request.headers.get('x-relay-secret');
	if (!provided) return false;
	return timingSafeHexEqual(provided, expected);
}

export async function POST(request: Request) {
	if (!isAuthorizedInternalRequest(request)) {
		return NextResponse.json({ valid: false, error: 'Unauthorized internal request' }, { status: 401 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ valid: false, error: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = VerifyTokenInputSchema.safeParse(body);
	if (!parsed.success) {
		return NextResponse.json({ valid: false, error: 'Invalid verification payload' }, { status: 400 });
	}

	const { kind, id, userId, token } = parsed.data;
	if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(userId)) {
		return NextResponse.json({ valid: false }, { status: 403 });
	}

	try {
		await connectToDatabase();
		const tokenHash = hashDeviceToken(token);

		if (kind === 'device') {
			const device = await DeviceModel.findOne({ _id: id, userId }).select('deviceTokenHash userId siteId').lean();
			if (!device?.deviceTokenHash || !timingSafeHexEqual(device.deviceTokenHash, tokenHash)) {
				return NextResponse.json({ valid: false }, { status: 403 });
			}
			return NextResponse.json({
				valid: true,
				userId: device.userId.toString(),
				siteId: device.siteId?.toString() ?? null,
			});
		}

		const server = await PanelServerModel.findOne({ _id: id, userId }).select('serverTokenHash userId siteId').lean();
		if (!server?.serverTokenHash || !timingSafeHexEqual(server.serverTokenHash, tokenHash)) {
			return NextResponse.json({ valid: false }, { status: 403 });
		}
		return NextResponse.json({
			valid: true,
			userId: server.userId.toString(),
			siteId: server.siteId?.toString() ?? null,
		});
	} catch (err) {
		return NextResponse.json({ valid: false, error: err instanceof Error ? err.message : 'Verification failed' }, { status: 500 });
	}
}
