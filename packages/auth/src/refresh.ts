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
import type { VerifiedToken } from "@viktorbarzin/oidc-token";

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
	| { kind: "refused"; reason: string };

export interface TokenRefresher {
	/**
	 * Throws AuthentikUnavailable when the provider gives no answer it can
	 * believe (an outage, a 5xx, an id_token that does not verify), and
	 * AuthentikNotConfigured when the client itself is refused.
	 */
	refresh(refreshToken: string): Promise<RefreshAnswer>;
}

export interface TokenRefresherOptions {
	discoveryUrl: string;
	clientId: string;
	/** Null or absent: a public client, which sends only its client_id. */
	clientSecret?: string | null;
	/** Verifies the refreshed id_token: issuer, `aud` = client_id, signature, expiry. */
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
			const accessToken = stringClaim(answer.access_token);
			const idToken = stringClaim(answer.id_token);
			if (!accessToken || !idToken)
				throw new AuthentikUnavailable("the refresh answered no id_token");
			const verified = await opts.verifyIdToken(idToken);
			if (!verified)
				throw new AuthentikUnavailable("the refreshed id_token did not verify");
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
					refreshToken: stringClaim(answer.refresh_token),
					idToken,
					accessTokenExpiresAt:
						expiresIn === null ? null : new Date(Date.now() + expiresIn * 1000),
				},
			};
		},
	};
}
