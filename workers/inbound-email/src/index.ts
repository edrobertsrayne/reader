/**
 * Cloudflare Email Worker: forwards each message Email Routing receives to the reader app as raw
 * RFC 822 bytes. It parses nothing (the free plan allows 10 ms of CPU); the app does the work.
 *
 * The types below are the subset of the Workers runtime this file uses, so the worker needs no
 * dependencies.
 */

type EmailMessage = {
	readonly from: string;
	readonly to: string;
	readonly raw: ReadableStream<Uint8Array>;
	readonly rawSize: number;
	setReject(reason: string): void;
};

type Env = {
	/** `https://<app host>/api/inbound/email` */
	READER_INBOUND_URL: string;
	/** Must equal the app's `INBOUND_EMAIL_SECRET`. */
	READER_INBOUND_SECRET: string;
};

/** Keep in step with the app's `BODY_SIZE_LIMIT`. */
const MAX_BYTES = 12 * 1024 * 1024;

export default {
	async email(message: EmailMessage, env: Env): Promise<void> {
		if (message.rawSize > MAX_BYTES) {
			message.setReject('Message too large');
			return;
		}

		// The stream can be read once, and the request needs a known length.
		const raw = await new Response(message.raw).arrayBuffer();

		const response = await fetch(env.READER_INBOUND_URL, {
			method: 'POST',
			headers: {
				authorization: `Bearer ${env.READER_INBOUND_SECRET}`,
				'content-type': 'message/rfc822',
				'x-envelope-to': message.to,
				'x-envelope-from': message.from
			},
			body: raw
		});

		// 404 means no such address and 413 a message the app will never take: permanent rejects.
		if (response.status === 404) return message.setReject('Unknown address');
		if (response.status === 413) return message.setReject('Message too large');
		// Anything else (including a wrong secret or the app being down) is temporary. Throwing
		// makes the sending server retry, so no mail is lost while that is fixed.
		if (!response.ok) throw new Error(`reader responded ${response.status}`);
	}
};
