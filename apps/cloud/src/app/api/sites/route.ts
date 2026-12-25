import { NextResponse } from 'next/server';
import { CreateSiteInputSchema } from '@xernerx/pulse-shared';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { serializeSite } from '@/lib/serializers';
import { NetworkSiteModel } from '@/models/NetworkSite';

function slugify(name: string): string {
	const base = name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return base || `site-${Date.now()}`;
}

export async function GET(request: Request) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	await connectToDatabase();
	const sites = await NetworkSiteModel.find({ userId: auth.userId }).sort({ createdAt: 1 });
	return NextResponse.json({ sites: sites.map(serializeSite) });
}

export async function POST(request: Request) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	try {
		const body = await request.json();
		const parsed = CreateSiteInputSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json({ error: 'Invalid site payload', details: parsed.error.flatten() }, { status: 400 });
		}

		await connectToDatabase();
		let slug = slugify(parsed.data.name);
		const exists = await NetworkSiteModel.findOne({ userId: auth.userId, slug });
		if (exists) {
			slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;
		}

		const site = await NetworkSiteModel.create({
			userId: auth.userId,
			name: parsed.data.name,
			slug,
			subnetCidr: parsed.data.subnetCidr,
			broadcastIp: parsed.data.broadcastIp,
			description: parsed.data.description,
			fingerprints: parsed.data.fingerprints ?? [],
		});

		return NextResponse.json({ site: serializeSite(site) }, { status: 201 });
	} catch (err) {
		return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to create site' }, { status: 500 });
	}
}
