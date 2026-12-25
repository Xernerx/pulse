import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { NextRequest } from 'next/server';

const DEFAULT_DEV_SECRET = 'xernerx-pulse-dev-jwt-secret-change-in-production';

function getJwtKey(): Uint8Array {
	return new TextEncoder().encode(process.env.JWT_SECRET || DEFAULT_DEV_SECRET);
}

export function hashPassword(password: string): string {
	const salt = crypto.randomBytes(16).toString('hex');
	const derived = crypto.scryptSync(password, salt, 64).toString('hex');
	return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
	const [salt, keyHex] = storedHash.split(':');
	if (!salt || !keyHex) return false;
	const derived = crypto.scryptSync(password, salt, 64);
	const keyBuf = Buffer.from(keyHex, 'hex');
	if (derived.length !== keyBuf.length) return false;
	return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashDeviceToken(token: string): string {
	return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateDeviceToken(): string {
	return `xp_dev_${crypto.randomBytes(24).toString('base64url')}`;
}

export interface AuthTokenPayload {
	userId: string;
	username: string;
}

export async function signAuthToken(payload: AuthTokenPayload): Promise<string> {
	return new SignJWT({ username: payload.username }).setProtectedHeader({ alg: 'HS256' }).setSubject(payload.userId).setIssuedAt().setExpirationTime('30d').sign(getJwtKey());
}

export async function verifyAuthToken(token: string): Promise<AuthTokenPayload | null> {
	try {
		const { payload } = await jwtVerify(token, getJwtKey());
		if (!payload.sub || typeof payload.sub !== 'string') return null;
		return {
			userId: payload.sub,
			username: typeof payload.username === 'string' ? payload.username : '',
		};
	} catch {
		return null;
	}
}

export async function authenticateRequest(req: NextRequest | Request): Promise<AuthTokenPayload | null> {
	const authHeader = req.headers.get('authorization');
	if (!authHeader || !authHeader.startsWith('Bearer ')) {
		return null;
	}
	const token = authHeader.slice(7).trim();
	if (!token) return null;
	return verifyAuthToken(token);
}
