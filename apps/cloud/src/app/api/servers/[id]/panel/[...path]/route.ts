import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { dispatchToRelay } from '@/lib/relay';
import { PanelServerModel } from '@/models/PanelServer';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function proxyPanelRequest(request: Request, context: { params: Promise<{ id: string; path: string[] }> }, method: Method) {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
	}

	const { id, path: pathParts } = await context.params;
	if (!mongoose.isValidObjectId(id)) {
		return NextResponse.json({ error: 'Invalid server ID' }, { status: 400 });
	}

	await connectToDatabase();
	const server = await PanelServerModel.findOne({ _id: id, userId: auth.userId });
	if (!server) {
		return NextResponse.json({ error: 'Panel server not found' }, { status: 404 });
	}

	const url = new URL(request.url);
	const query: Record<string, string> = {};
	for (const [k, v] of url.searchParams.entries()) {
		query[k] = v;
	}

	let body: unknown = undefined;
	if (method !== 'GET' && method !== 'DELETE') {
		const text = await request.text();
		if (text) {
			try {
				body = JSON.parse(text);
			} catch {
				body = text;
			}
		}
	}

	const panelPath = `/api/v1/${pathParts.map((seg) => encodeURIComponent(seg)).join('/')}`;

	const dispatched = await dispatchToRelay({
		command: 'panel-rpc',
		userId: auth.userId,
		targetServerId: server._id.toString(),
		method,
		path: panelPath,
		query: Object.keys(query).length > 0 ? query : undefined,
		body,
		timeoutMs: 25_000,
	});

	if (!dispatched.body.ok) {
		return NextResponse.json(dispatched.body.data ?? { error: dispatched.body.error || 'Panel RPC failed' }, { status: dispatched.body.statusCode ?? dispatched.status ?? 502 });
	}

	return NextResponse.json(dispatched.body.data ?? { ok: true }, { status: dispatched.body.statusCode ?? 200 });
}

export async function GET(request: Request, context: { params: Promise<{ id: string; path: string[] }> }) {
	return proxyPanelRequest(request, context, 'GET');
}
export async function POST(request: Request, context: { params: Promise<{ id: string; path: string[] }> }) {
	return proxyPanelRequest(request, context, 'POST');
}
export async function PUT(request: Request, context: { params: Promise<{ id: string; path: string[] }> }) {
	return proxyPanelRequest(request, context, 'PUT');
}
export async function PATCH(request: Request, context: { params: Promise<{ id: string; path: string[] }> }) {
	return proxyPanelRequest(request, context, 'PATCH');
}
export async function DELETE(request: Request, context: { params: Promise<{ id: string; path: string[] }> }) {
	return proxyPanelRequest(request, context, 'DELETE');
}
