import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { DeviceModel } from '@/models/Device';
import { NetworkSiteModel } from '@/models/NetworkSite';

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	const { id } = await context.params;
	if (!mongoose.isValidObjectId(id)) {
		return NextResponse.json({ error: 'Invalid site ID' }, { status: 400 });
	}

	await connectToDatabase();
	const site = await NetworkSiteModel.findOneAndDelete({ _id: id, userId: auth.userId });
	if (!site) {
		return NextResponse.json({ error: 'Site not found' }, { status: 404 });
	}

	await DeviceModel.deleteMany({ siteId: site._id, userId: auth.userId });
	return NextResponse.json({ ok: true });
}
