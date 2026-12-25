import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { fetchRelayServerPresence } from '@/lib/relay';
import { serializePanelServer } from '@/lib/serializers';
import { PanelServerModel } from '@/models/PanelServer';

export async function GET(request: Request) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	await connectToDatabase();
	const usernameLower = auth.username?.trim().toLowerCase();
	const query = usernameLower ? { $or: [{ userId: auth.userId }, { sharedWithUsernames: usernameLower }] } : { userId: auth.userId };

	const [servers, ownPresence] = await Promise.all([PanelServerModel.find(query).sort({ createdAt: -1 }), fetchRelayServerPresence(auth.userId)]);

	// Fetch relay presence for shared servers owned by other users too
	const otherOwnerIds = Array.from(new Set(servers.map((s) => s.userId.toString()).filter((uid) => uid !== auth.userId)));
	const extraPresenceMaps = await Promise.all(otherOwnerIds.map((uid) => fetchRelayServerPresence(uid)));
	const mergedPresence = new Map(ownPresence);
	for (const m of extraPresenceMaps) {
		for (const [k, v] of m.entries()) mergedPresence.set(k, v);
	}

	return NextResponse.json({
		servers: servers.map((srv) => serializePanelServer(srv, mergedPresence.get(srv._id.toString()))),
	});
}
