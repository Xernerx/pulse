import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { UpdatePanelServerInputSchema } from '@xernerx/pulse-shared';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { fetchRelayServerPresence } from '@/lib/relay';
import { serializePanelServer } from '@/lib/serializers';
import { PanelServerModel } from '@/models/PanelServer';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
	const auth = await authenticateRequest(request);
	if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

	const { id } = await context.params;
	if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: 'Invalid server ID' }, { status: 400 });

	await connectToDatabase();
	const usernameLower = auth.username?.trim().toLowerCase();
	const server = await PanelServerModel.findOne({
		_id: id,
		...(usernameLower ? { $or: [{ userId: auth.userId }, { sharedWithUsernames: usernameLower }] } : { userId: auth.userId }),
	});
	if (!server) return NextResponse.json({ error: 'Server not found' }, { status: 404 });

	const presence = await fetchRelayServerPresence(server.userId.toString());
	return NextResponse.json({ server: serializePanelServer(server, presence.get(server._id.toString())) });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
	const auth = await authenticateRequest(request);
	if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

	const { id } = await context.params;
	if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: 'Invalid server ID' }, { status: 400 });

	const body = await request.json().catch(() => ({}));
	const parsed = UpdatePanelServerInputSchema.safeParse(body);
	if (!parsed.success) {
		return NextResponse.json({ error: 'Invalid update payload', details: parsed.error.flatten() }, { status: 400 });
	}

	await connectToDatabase();
	const server = await PanelServerModel.findOne({ _id: id, userId: auth.userId });
	if (!server) return NextResponse.json({ error: 'Server not found' }, { status: 404 });

	if (parsed.data.name !== undefined) server.name = parsed.data.name;
	if (parsed.data.hostIp !== undefined) server.hostIp = parsed.data.hostIp;
	if (parsed.data.panelPort !== undefined) server.panelPort = parsed.data.panelPort;
	if (parsed.data.panelPublicUrl !== undefined) server.panelPublicUrl = parsed.data.panelPublicUrl ?? undefined;
	if (parsed.data.sharedWithUsernames !== undefined) {
		server.sharedWithUsernames = Array.from(new Set(parsed.data.sharedWithUsernames.map((u) => u.trim().toLowerCase().replace(/^@/, '')).filter(Boolean)));
	}
	if (parsed.data.siteId !== undefined) {
		server.siteId = parsed.data.siteId && mongoose.isValidObjectId(parsed.data.siteId) ? new mongoose.Types.ObjectId(parsed.data.siteId) : null;
	}
	await server.save();

	const presence = await fetchRelayServerPresence(auth.userId);
	return NextResponse.json({ server: serializePanelServer(server, presence.get(server._id.toString())) });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
	const auth = await authenticateRequest(request);
	if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

	const { id } = await context.params;
	if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: 'Invalid server ID' }, { status: 400 });

	await connectToDatabase();
	const deleted = await PanelServerModel.findOneAndDelete({ _id: id, userId: auth.userId });
	if (!deleted) return NextResponse.json({ error: 'Server not found' }, { status: 404 });

	return NextResponse.json({ ok: true });
}
