import { NextResponse } from 'next/server';
import { RegisterInputSchema } from '@xernerx/pulse-shared';
import { hashPassword, signAuthToken } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { serializeUser } from '@/lib/serializers';
import { UserModel } from '@/models/User';

export async function POST(request: Request) {
	try {
		const body = await request.json();
		const parsed = RegisterInputSchema.safeParse(body);
		if (!parsed.success) {
			const firstMsg = parsed.error.issues[0]?.message || 'Invalid registration data';
			return NextResponse.json({ error: firstMsg, details: parsed.error.flatten() }, { status: 400 });
		}

		await connectToDatabase();
		const { username, password, email, displayName } = parsed.data;
		const usernameLower = username.toLowerCase();

		const existing = await UserModel.findOne({ usernameLower });
		if (existing) {
			return NextResponse.json({ error: `Username "${username}" is already registered` }, { status: 409 });
		}

		const user = await UserModel.create({
			username,
			usernameLower,
			email,
			displayName: displayName || username,
			passwordHash: hashPassword(password),
		});

		const token = await signAuthToken({
			userId: user._id.toString(),
			username: user.username,
		});

		return NextResponse.json(
			{
				token,
				user: serializeUser(user),
			},
			{ status: 201 }
		);
	} catch (err) {
		return NextResponse.json({ error: err instanceof Error ? err.message : 'Registration failed' }, { status: 500 });
	}
}
