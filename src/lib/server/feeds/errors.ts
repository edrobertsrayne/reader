/** A feed problem the owner can act on; API routes map this to a readable 4xx response. */
export class FeedError extends Error {
	status = 400;
}
