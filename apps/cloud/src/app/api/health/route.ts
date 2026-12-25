import { NextResponse } from 'next/server';

export async function GET() {
	return NextResponse.json({
		ok: true,
		service: 'xernerx-pulse-cloud-panel',
		timestamp: new Date().toISOString(),
	});
}
