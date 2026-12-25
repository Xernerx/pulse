import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { EnrollPanelServerInputSchema } from '@xernerx/pulse-shared';
import { authenticateRequest, generateDeviceToken, hashDeviceToken } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { getPublicRelayWsUrl } from '@/lib/relay';
import { serializePanelServer } from '@/lib/serializers';
import { NetworkSiteModel } from '@/models/NetworkSite';
import { PanelServerModel } from '@/models/PanelServer';

export async function POST(request: Request) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	try {
		const body = await request.json();
		const parsed = EnrollPanelServerInputSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json({ error: 'Invalid server enrollment data', details: parsed.error.flatten() }, { status: 400 });
		}

		const data = parsed.data;
		await connectToDatabase();

		let siteObjectId: mongoose.Types.ObjectId | null = null;
		if (data.siteId) {
			if (!mongoose.isValidObjectId(data.siteId)) {
				return NextResponse.json({ error: 'Invalid siteId' }, { status: 400 });
			}
			const site = await NetworkSiteModel.findOne({ _id: data.siteId, userId: auth.userId });
			if (!site) {
				return NextResponse.json({ error: 'Target site not found' }, { status: 404 });
			}
			siteObjectId = site._id;
		}

		const serverToken = generateDeviceToken();
		const serverTokenHash = hashDeviceToken(serverToken);

		let server = null;
		if (data.serverId && mongoose.isValidObjectId(data.serverId)) {
			server = await PanelServerModel.findOne({ _id: data.serverId, userId: auth.userId });
		}
		if (!server && data.hostname) {
			server = await PanelServerModel.findOne({ userId: auth.userId, hostname: data.hostname });
		}

		if (server) {
			server.siteId = siteObjectId;
			server.name = data.name;
			server.hostname = data.hostname ?? server.hostname;
			server.hostIp = data.hostIp ?? server.hostIp;
			server.lanIp = data.lanIp ?? server.lanIp;
			server.publicIp = data.publicIp ?? server.publicIp;
			server.panelPort = data.panelPort;
			server.panelPublicUrl = data.panelPublicUrl ?? server.panelPublicUrl;
			server.headlessPort = data.headlessPort;
			server.os = data.os;
			server.osVersion = data.osVersion;
			server.serverTokenHash = serverTokenHash;
			server.lastSeenAt = new Date();
			await server.save();
		} else {
			server = await PanelServerModel.create({
				userId: auth.userId,
				siteId: siteObjectId,
				name: data.name,
				hostname: data.hostname,
				hostIp: data.hostIp,
				lanIp: data.lanIp,
				publicIp: data.publicIp,
				panelPort: data.panelPort,
				panelPublicUrl: data.panelPublicUrl,
				headlessPort: data.headlessPort,
				os: data.os,
				osVersion: data.osVersion,
				serverTokenHash,
				lastSeenAt: new Date(),
			});
		}

		return NextResponse.json({
			server: serializePanelServer(server),
			serverToken,
			relayUrl: getPublicRelayWsUrl(),
		});
	} catch (err) {
		return NextResponse.json({ error: err instanceof Error ? err.message : 'Server enrollment failed' }, { status: 500 });
	}
}
