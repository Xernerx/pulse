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

	if (device.kind !== 'managed') {
		return NextResponse.json({ error: 'Remote update is only supported on managed headless servers' }, { status: 400 });
	}

	const dispatched = await dispatchToRelay({
		command: 'update',
		userId: auth.userId,
		targetDeviceId: device._id.toString(),
	});

	if (!dispatched.body.ok) {
		return NextResponse.json(
			{
				ok: false,
				error: dispatched.body.error || 'Failed to trigger remote update on headless server',
			},
			{ status: dispatched.status || dispatched.body.statusCode || 502 }
		);
	}

	const data = (dispatched.body.data ?? {}) as { updated?: boolean; message?: string; fromCommit?: string; toCommit?: string };
	return NextResponse.json({
		ok: true,
		updated: Boolean(data.updated),
		fromCommit: data.fromCommit,
		toCommit: data.toCommit,
		message: data.message || `Update triggered on ${device.name}`,
	});
}
