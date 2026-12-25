/** @format */

import { NextResponse, type NextRequest } from 'next/server';

const CORS_HEADERS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type, Authorization',
	'Access-Control-Max-Age': '86400',
};

export function proxy(req: NextRequest) {
	if (req.method === 'OPTIONS') {
		return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
	}

	const res = NextResponse.next();
	for (const [key, value] of Object.entries(CORS_HEADERS)) {
		res.headers.set(key, value);
	}
	return res;
}

export const config = {
	matcher: ['/api/:path*'],
};
