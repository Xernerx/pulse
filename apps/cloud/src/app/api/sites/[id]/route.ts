/** @format */

import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { mergeNetworkFingerprint, UpdateSiteInputSchema } from '@xernerx/pulse-shared';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { serializeSite } from '@/lib/serializers';
import { DeviceModel } from '@/models/Device';
import { NetworkSiteModel } from '@/models/NetworkSite';

function slugifySiteName(name: string): string {
	return (
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '') || 'site'
	);
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	const { id } = await context.params;
	if (!mongoose.isValidObjectId(id)) {
		return NextResponse.json({ error: 'Invalid site ID' }, { status: 400 });
	}

	try {
		const body = await request.json();
		const parsed = UpdateSiteInputSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json({ error: 'Invalid site update data', details: parsed.error.flatten() }, { status: 400 });
		}

		await connectToDatabase();
		const site = await NetworkSiteModel.findOne({ _id: id, userId: auth.userId });
		if (!site) {
			return NextResponse.json({ error: 'Site not found' }, { status: 404 });
		}

		const data = parsed.data;
		if (data.name !== undefined) {
			site.name = data.name;
			site.slug = slugifySiteName(data.name);
		}
		if (data.subnetCidr !== undefined) site.subnetCidr = data.subnetCidr;
		if (data.broadcastIp !== undefined) site.broadcastIp = data.broadcastIp;
		if (data.description !== undefined) site.description = data.description;
		if (data.fingerprints !== undefined) {
			site.fingerprints = data.fingerprints;
		}
		if (data.addFingerprint) {
			site.fingerprints = mergeNetworkFingerprint(site.fingerprints, data.addFingerprint);
			if (!site.subnetCidr && data.addFingerprint.subnetCidr) {
				site.subnetCidr = data.addFingerprint.subnetCidr;
			}
		}

		await site.save();
		return NextResponse.json({ site: serializeSite(site) });
	} catch (err) {
		return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to update site' }, { status: 500 });
	}
}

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
