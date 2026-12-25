import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { getPublicRelayWsUrl } from '@/lib/relay';
import { serializeUser } from '@/lib/serializers';
import { UserModel } from '@/models/User';

export async function GET(request: Request) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	await connectToDatabase();
	const user = await UserModel.findById(auth.userId);
	if (!user) {
		return NextResponse.json({ error: 'User not found' }, { status: 404 });
	}

	return NextResponse.json({
		user: serializeUser(user),
		relayUrl: getPublicRelayWsUrl(),
	});
}
