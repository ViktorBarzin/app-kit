/**
 * The membership re-check's call to the provider: a refresh token grant with
 * the person's own refresh token, at the token endpoint from discovery.
 *
 * Authentik's refresh grant does not run the application's policy bindings
 * again, so a refresh that succeeds says nothing by itself. What it does give
 * is a new id_token, built at that moment with the person's current `groups`;
 * the caller compares those with the app's groups. Authentik refuses the grant
 * (`invalid_grant`) for an expired, revoked or already rotated refresh token
 * and for an inactive account.
 *
 * The request sends no `scope`: Authentik then keeps the original one, which
 * holds `offline_access`, and answers `invalid_scope` to a scope without it.
 */
import {
	createTokenVerifier,
	fetchDiscovery,
	type TokenVerifier,
	type VerifiedToken,
} from "@viktorbarzin/oidc-token";

import { AuthentikNotConfigured, AuthentikUnavailable } from "./authentik.js";

/** The tokens a refresh returned; `refreshToken` is null when the old one stays valid. */
export interface RefreshedTokens {
	accessToken: string;
	refreshToken: string | null;
	idToken: string;
	accessTokenExpiresAt: Date | null;
}

export type RefreshAnswer =
	/** The refreshed id_token verified; `groups` is null when it carried no `groups` claim. */
	| {
			kind: "groups";
			sub: string;
			groups: string[] | null;
			tokens: RefreshedTokens;
	  }
	/** The provider refused the refresh token: the person is not a member. */
	| { kind: "refused"; reason: string }
	/**
	 * The provider answered 200 but its id_token is missing or did not verify
	 * (a JWKS or discovery blip, clock skew): no groups to believe, so the last
	 * answer stands. The provider has rotated the refresh token all the same,
	 * so `refreshToken`, when present, must be stored, or the next re-check
	 * sends the spent one and is refused.
	 */
	| { kind: "unverified"; reason: string; refreshToken: string | null };

export interface TokenRefresher {
	/**
	 * Throws AuthentikUnavailable when the provider gives no answer (an
	 * outage, a 5xx), and AuthentikNotConfigured when the client itself is
	 * refused. A 200 whose id_token cannot be believed is `unverified`.
	 */
	refresh(refreshToken: string): Promise<RefreshAnswer>;
}

export interface TokenRefresherOptions {
	discoveryUrl: string;
	clientId: string;
	/** Null or absent: a public client, which sends only its client_id. */
	clientSecret?: string | null;
	/**
	 * Verifies the refreshed id_token: issuer, `aud` = client_id, signature,
	 * expiry. Null or a throw: it did not verify.
	 */
	verifyIdToken: (token: string) => Promise<VerifiedToken | null>;
	timeoutMs: number;
	fetch?: typeof fetch;
}

type EndpointCache = Map<string, Promise<string>>;

/** Token endpoints by discovery URL, once per process (a server bundled twice shares them). */
function endpointCache(): EndpointCache {
	const store = globalThis as unknown as Record<
		symbol,
		EndpointCache | undefined
	>;
	const slot = Symbol.for("@viktorbarzin:auth.token-endpoint");
	store[slot] ??= new Map();
	return store[slot];
}

async function readTokenEndpoint(
	discoveryUrl: string,
	doFetch: typeof fetch,
	timeoutMs: number,
): Promise<string> {
	let response: Response;
	try {
		response = await doFetch(discoveryUrl, {
			headers: { accept: "application/json" },
			signal: AbortSignal.timeout(timeoutMs),
		});
	} catch (err) {
		throw new AuthentikUnavailable(`discovery unreachable: ${String(err)}`);
	}
	if (!response.ok)
		throw new AuthentikUnavailable(`discovery answered ${response.status}`);
	const body = (await response.json().catch(() => null)) as {
		token_endpoint?: unknown;
	} | null;
	if (typeof body?.token_endpoint !== "string")
		throw new AuthentikUnavailable("discovery has no token_endpoint");
	return new URL(body.token_endpoint, discoveryUrl).toString();
}

function tokenEndpoint(
	discoveryUrl: string,
	doFetch: typeof fetch,
	timeoutMs: number,
): Promise<string> {
	const cache = endpointCache();
	const cached = cache.get(discoveryUrl);
	if (cached) return cached;
	const created = readTokenEndpoint(discoveryUrl, doFetch, timeoutMs);
	created.catch(() => {
		if (cache.get(discoveryUrl) === created) cache.delete(discoveryUrl);
	});
	cache.set(discoveryUrl, created);
	return created;
}

/**
 * The refreshed id_token's verifier: issuer and keys from discovery, `aud`
 * the client_id. It is the refresher's own, outside oidc-token's shared
 * discovery cache, which keys on the discovery URL and audiences: an app's
 * bearer verifier with the default audiences has the same key, and the one
 * built first would serve both, with its metrics and its log lines. This
 * one counts nothing as a bearer outcome and logs nothing; a refusal reaches
 * the re-check as `unverified`. A discovery that fails throws and is read
 * again on the next call.
 */
export function createIdTokenVerifier(opts: {
	discoveryUrl: string;
	clientId: string;
	timeoutMs: number;
	fetch?: typeof fetch;
}): (token: string) => Promise<VerifiedToken | null> {
	let verifier: Promise<TokenVerifier> | null = null;
	return async (token) => {
		const current =
			verifier ??
			fetchDiscovery(opts.discoveryUrl, {
				timeoutMs: opts.timeoutMs,
				...(opts.fetch ? { fetch: opts.fetch } : {}),
			}).then((found) =>
				createTokenVerifier({
					issuer: found.issuer,
					jwksUrl: found.jwks_uri,
					audiences: [opts.clientId],
				}),
			);
		verifier = current;
		try {
			return await (await current)(token);
		} catch (err) {
			if (verifier === current) verifier = null;
			throw err;
		}
	};
}

function stringClaim(value: unknown): string | null {
	return typeof value === "string" && value !== "" ? value : null;
}

export function createTokenRefresher(
	opts: TokenRefresherOptions,
): TokenRefresher {
	const doFetch = opts.fetch ?? fetch;
	return {
		async refresh(refreshToken) {
			const endpoint = await tokenEndpoint(
				opts.discoveryUrl,
				doFetch,
				opts.timeoutMs,
			);
			const body = new URLSearchParams({
				grant_type: "refresh_token",
				refresh_token: refreshToken,
				client_id: opts.clientId,
			});
			if (opts.clientSecret) body.set("client_secret", opts.clientSecret);
			let response: Response;
			try {
				response = await doFetch(endpoint, {
					method: "POST",
					headers: {
						"content-type": "application/x-www-form-urlencoded",
						accept: "application/json",
					},
					body,
					redirect: "error",
					signal: AbortSignal.timeout(opts.timeoutMs),
				});
			} catch (err) {
				throw new AuthentikUnavailable(
					`token endpoint unreachable: ${String(err)}`,
				);
			}
			const answer = (await response.json().catch(() => null)) as Record<
				string,
				unknown
			> | null;
			if (response.status === 400 || response.status === 401) {
				const error = stringClaim(answer?.error) ?? `status ${response.status}`;
				// RFC 6749 5.2: invalid_grant is this refresh token's refusal;
				// anything else (invalid_client, invalid_scope) is the app's
				// configuration, which no answer from here can repair.
				if (error === "invalid_grant")
					return { kind: "refused", reason: error };
				throw new AuthentikNotConfigured(
					`the token endpoint answered ${error}`,
				);
			}
			if (response.status !== 200 || answer === null)
				throw new AuthentikUnavailable(
					`the token endpoint answered ${response.status}`,
				);
			// From here the provider has spent the refresh token it was sent and
			// may have rotated it: every way out carries the new one.
			const rotated = stringClaim(answer.refresh_token);
			const unverified = (reason: string): RefreshAnswer => ({
				kind: "unverified",
				reason,
				refreshToken: rotated,
			});
			const accessToken = stringClaim(answer.access_token);
			const idToken = stringClaim(answer.id_token);
			if (!accessToken || !idToken)
				return unverified("the refresh answered no id_token");
			let verified: VerifiedToken | null;
			try {
				verified = await opts.verifyIdToken(idToken);
			} catch (err) {
				return unverified(
					`the refreshed id_token could not be verified: ${String(err)}`,
				);
			}
			if (!verified) return unverified("the refreshed id_token did not verify");
			const groups = Array.isArray(verified.groups)
				? verified.groups.filter((g): g is string => typeof g === "string")
				: null;
			const expiresIn =
				typeof answer.expires_in === "number" ? answer.expires_in : null;
			return {
				kind: "groups",
				sub: verified.sub,
				groups,
				tokens: {
					accessToken,
					refreshToken: rotated,
					idToken,
					accessTokenExpiresAt:
						expiresIn === null ? null : new Date(Date.now() + expiresIn * 1000),
				},
			};
		},
	};
}
