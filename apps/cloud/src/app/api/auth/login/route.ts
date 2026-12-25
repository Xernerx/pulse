import { NextResponse } from 'next/server';
import { LoginInputSchema } from '@xernerx/pulse-shared';
import { signAuthToken, verifyPassword } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db';
import { serializeUser } from '@/lib/serializers';
import { UserModel } from '@/models/User';

export async function POST(request: Request) {
	try {
		const body = await request.json();
		const parsed = LoginInputSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json({ error: 'Invalid login credentials', details: parsed.error.flatten() }, { status: 400 });
		}

		await connectToDatabase();
		const { username, password } = parsed.data;
		const user = await UserModel.findOne({ usernameLower: username.toLowerCase() });

		if (!user || !verifyPassword(password, user.passwordHash)) {
			return NextResponse.json({ error: 'Invalid username or password' }, { status: 401 });
		}

		const token = await signAuthToken({
			userId: user._id.toString(),
			username: user.username,
		});

		return NextResponse.json({
			token,
			user: serializeUser(user),
		});
	} catch (err) {
		return NextResponse.json({ error: err instanceof Error ? err.message : 'Login failed' }, { status: 500 });
	}
}
