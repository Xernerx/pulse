import mongoose from 'mongoose';

interface MongooseCache {
	conn: typeof mongoose | null;
	promise: Promise<typeof mongoose> | null;
}

declare global {
	// eslint-disable-next-line no-var
	var __xernerxPulseMongoose: MongooseCache | undefined;
}

const cached: MongooseCache = globalThis.__xernerxPulseMongoose ?? {
	conn: null,
	promise: null,
};

globalThis.__xernerxPulseMongoose = cached;

export async function connectToDatabase(): Promise<typeof mongoose> {
	if (cached.conn && mongoose.connection.readyState === 1) {
		return cached.conn;
	}

	const uri = process.env.MONGODB_URI;
	if (!uri) {
		throw new Error('MONGODB_URI environment variable is not defined');
	}

	if (!cached.promise) {
		cached.promise = mongoose
			.connect(uri, {
				bufferCommands: false,
			})
			.then((m) => m);
	}

	try {
		cached.conn = await cached.promise;
	} catch (err) {
		cached.promise = null;
		throw err;
	}

	return cached.conn;
}

export async function resetDatabaseCache(): Promise<void> {
	cached.conn = null;
	cached.promise = null;
}
