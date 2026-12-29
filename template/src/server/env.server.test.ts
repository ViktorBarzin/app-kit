/**
 * The env contract: DEV_USER stands in only in development and test,
 * SIGNUP_MODE follows the Terraform module's signup_mode and Cloud's
 * signUp, the sign-in variables are the same on Cloud and the Terraform
 * module (a client secret only on the latter), telemetry is on whenever a
 * write key is configured, unless TELEMETRY=off, and the pool is sized from
 * Cloud's connection variables. An App behind Cloud's edge (the edge secret
 * and no OIDC client) trusts the edge's headers instead.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type AuthDb,
	createAppAuth,
	createCloudAuth,
} from "@viktorbarzin/auth";

import { app } from "#/app.config";
import {
	authConfig,
	behindCloudEdge,
	bucketSettings,
	cloudAuthConfig,
	cloudSettings,
	connectionBudget,
	realtimeEnabled,
	serverErrorDsn,
	serviceInfo,
	telemetrySettings,
} from "./env.server";

const saved = { ...process.env };
afterEach(() => {
	for (const key of Object.keys(process.env))
		if (!(key in saved)) delete process.env[key];
	Object.assign(process.env, saved);
});

/** authConfig never touches the database without a session cookie. */
const noDb = (): AuthDb => {
	throw new Error("no database in this test");
};

function setEnv(values: Record<string, string | undefined>): void {
	for (const [key, value] of Object.entries(values))
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
}

describe("DEV_USER", () => {
	test.each([
		["development", "alice"],
		["test", "alice"],
		[undefined, null],
		["", null],
		["staging", null],
		["Production", null],
		["production", null],
	])("NODE_ENV=%p gives devUser %p", (nodeEnv, expected) => {
		setEnv({ NODE_ENV: nodeEnv, DEV_USER: "alice" });
		expect(authConfig(noDb).devUser).toBe(expected);
	});

	test("an anonymous caller stays anonymous when NODE_ENV is unset", async () => {
		setEnv({ NODE_ENV: undefined, DEV_USER: "alice" });
		const appAuth = createAppAuth(() => authConfig(noDb));
		expect(
			await appAuth.resolveUser(new Request("https://app.example/x")),
		).toBeNull();
	});
});

describe("SIGNUP_MODE", () => {
	test.each<[string | undefined, "request" | "open" | "invite"]>([
		[undefined, "request"],
		["request", "request"],
		["open", "open"],
		["invite", "invite"],
	])("SIGNUP_MODE=%p gives signup %p", (mode, expected) => {
		setEnv({ SIGNUP_MODE: mode });
		expect(authConfig(noDb).signup).toBe(expected);
	});

	test("an unknown mode is a configuration error", () => {
		setEnv({ SIGNUP_MODE: "closed" });
		expect(() => authConfig(noDb)).toThrow("SIGNUP_MODE");
	});
});

describe("telemetry", () => {
	const keyed = { TELEMETRY: undefined, TELEMETRY_WRITE_KEY: "wk" };

	test("off without a write key", () => {
		setEnv({
			TELEMETRY_WRITE_KEY: undefined,
			TELEMETRY_WRITE_KEY_FILE: undefined,
		});
		expect(telemetrySettings()).toBeNull();
	});

	test("on with a write key, with the platform defaults", () => {
		setEnv({
			...keyed,
			TELEMETRY_EVENTS_URL: undefined,
			TELEMETRY_SITE_ID: undefined,
			SENTRY_BROWSER_DSN: undefined,
		});
		expect(telemetrySettings()).toMatchObject({
			writeKey: "wk",
			eventsUrl: "http://event-pipeline.rybbit.svc.cluster.local",
			siteId: "1",
			browserDsn: null,
			productionHosts: ["viktorbarzin.me"],
		});
	});

	test.each(["off", "OFF", "false", "0"])("TELEMETRY=%p opts out", (value) => {
		setEnv({ ...keyed, TELEMETRY: value });
		expect(telemetrySettings()).toBeNull();
	});

	test("the events URL, site id and browser DSN come from the environment", () => {
		setEnv({
			...keyed,
			TELEMETRY_EVENTS_URL: "http://pipeline.example.invalid",
			TELEMETRY_SITE_ID: "7",
			SENTRY_DSN: "http://secret@glitchtip.example.invalid/4",
			SENTRY_BROWSER_DSN: "https://k@app.example/_t/x/3",
		});
		expect(telemetrySettings()).toMatchObject({
			eventsUrl: "http://pipeline.example.invalid",
			siteId: "7",
			browserDsn: "https://k@app.example/_t/x/3",
		});
		// The server DSN carries the server project's secret key: never to the browser.
		expect(JSON.stringify(telemetrySettings())).not.toContain("secret@");
	});
});

describe("serverErrorDsn", () => {
	test("is read without a write key, so errors reach GlitchTip without product events", () => {
		setEnv({
			TELEMETRY: undefined,
			TELEMETRY_WRITE_KEY: undefined,
			TELEMETRY_WRITE_KEY_FILE: undefined,
			SENTRY_DSN: "http://secret@glitchtip.example.invalid/4",
		});
		expect(telemetrySettings()).toBeNull();
		expect(serverErrorDsn()).toBe("http://secret@glitchtip.example.invalid/4");
	});

	test("is null when unset or when TELEMETRY is off", () => {
		setEnv({ SENTRY_DSN: undefined, SENTRY_DSN_FILE: undefined });
		expect(serverErrorDsn()).toBeNull();
		setEnv({
			SENTRY_DSN: "http://secret@glitchtip.example.invalid/4",
			TELEMETRY: "off",
		});
		expect(serverErrorDsn()).toBeNull();
	});
});

describe("serviceInfo", () => {
	test.each<[Record<string, string | undefined>, string, string]>([
		[
			{
				SERVICE_VERSION: "1a2b3c4d",
				NODE_ENV: "production",
				DEPLOYMENT_ENVIRONMENT: undefined,
			},
			"1a2b3c4d",
			"production",
		],
		[
			{
				SERVICE_VERSION: undefined,
				NODE_ENV: "development",
				DEPLOYMENT_ENVIRONMENT: undefined,
			},
			"dev",
			"dev",
		],
		[
			{
				SERVICE_VERSION: undefined,
				NODE_ENV: "production",
				DEPLOYMENT_ENVIRONMENT: "staging",
			},
			"dev",
			"staging",
		],
	])("%p gives version %p in %p", (values, version, environment) => {
		setEnv(values);
		// The slug, whatever its length after the rename.
		expect(serviceInfo()).toEqual({ name: app.slug, version, environment });
	});
});

describe("sign-in contract", () => {
	const SECRET = "edge-secret-0123456789abcdefghijklmnopqrstuv";
	/** What Cloud renders for an App with `signIn: app` (Cloud's contracts/api.md). */
	const onCloud = {
		NODE_ENV: "production",
		PUBLIC_ORIGINS: "https://app.example",
		OIDC_DISCOVERY_URL:
			"https://id.example/application/o/cloud-app-notes-a1b2c3/.well-known/openid-configuration",
		OIDC_CLIENT_ID: "cloud-app-notes-a1b2c3",
		OIDC_CLIENT_SECRET: undefined,
		OIDC_CLIENT_SECRET_FILE: undefined,
		BETTER_AUTH_SECRET: "better-auth-secret-0123456789abcdef",
		AUTHENTIK_API_URL: "https://id.example",
		AUTHENTIK_APPROVER_TOKEN: undefined,
		AUTHENTIK_USERS_GROUP_ID: "0b6c8f0e-4c1e-4a43-9d39-6f0c1d2a7e11",
		AUTH_USERS_GROUP: "notes Users",
		AUTH_ADMINS_GROUP: "notes Admins",
		AUTH_AGENTS_GROUP: "notes Agents",
		AUTH_MEMBER_GROUPS: '["Family","Friends"]',
		SIGNUP_MODE: "invite",
		API_TOKEN_AUDIENCES: "cloud-app-notes-a1b2c3",
		// Cloud still sets these; the template reads none of them for identity.
		CLOUD_EDGE_SECRET: SECRET,
		CLOUD_OWNER_EMAIL: "owner@example.com",
		CLOUD_PUBLIC_URL: "https://app.example",
	};

	test("on Cloud: a public client (no secret), the App's groups and invite mode", () => {
		setEnv(onCloud);
		const config = authConfig(noDb);
		expect(config.oidc).toEqual({
			discoveryUrl: onCloud.OIDC_DISCOVERY_URL,
			clientId: "cloud-app-notes-a1b2c3",
		});
		expect(config.groups).toEqual({
			users: "notes Users",
			admins: "notes Admins",
			agents: "notes Agents",
			members: ["Family", "Friends"],
		});
		expect(config.signup).toBe("invite");
		expect(config.apiTokenAudiences).toEqual(["cloud-app-notes-a1b2c3"]);
		expect(config.authentik).toEqual({
			apiUrl: "https://id.example",
			approverToken: null,
			usersGroupPk: "0b6c8f0e-4c1e-4a43-9d39-6f0c1d2a7e11",
		});
	});

	test("on the Terraform module: a confidential client, and the reader token it still sets is not read", async () => {
		const dir = await mkdtemp(join(tmpdir(), "auth-env-"));
		const file = join(dir, "client-secret");
		await writeFile(file, "client-secret-value\n");
		try {
			setEnv({
				...onCloud,
				OIDC_CLIENT_SECRET_FILE: file,
				AUTH_MEMBER_GROUPS: undefined,
				SIGNUP_MODE: undefined,
				AUTHENTIK_APPROVER_TOKEN: "approver",
				AUTHENTIK_READER_TOKEN: "reader",
				CLOUD_EDGE_SECRET: undefined,
				CLOUD_OWNER_EMAIL: undefined,
				CLOUD_PUBLIC_URL: undefined,
			});
			const config = authConfig(noDb);
			expect(config.oidc?.clientSecret).toBe("client-secret-value");
			expect(config.groups.members).toBeUndefined();
			expect(config.signup).toBe("request");
			expect(config.authentik.approverToken).toBe("approver");
			expect(JSON.stringify(config.authentik)).not.toContain("reader");
		} finally {
			await rm(dir, { recursive: true });
		}
	});

	test.each([
		["not JSON", "Family"],
		["not an array", '{"name":"Family"}'],
		["a name that is not a string", '["Family", 3]'],
		["an empty name", '["Family", " "]'],
	])("AUTH_MEMBER_GROUPS %s is a configuration error", (_label, value) => {
		setEnv({ ...onCloud, AUTH_MEMBER_GROUPS: value });
		expect(() => authConfig(noDb)).toThrow("AUTH_MEMBER_GROUPS");
	});

	test("the edge's identity headers are ignored, even with the edge secret", async () => {
		setEnv(onCloud);
		expect(behindCloudEdge()).toBe(false);
		expect(cloudSettings()).toBeNull();
		const appAuth = createAppAuth(() => authConfig(noDb));
		const request = new Request("https://app.example/", {
			headers: {
				"x-cloud-user-id": "o1",
				"x-cloud-user-email": "owner@example.com",
				"x-cloud-edge-secret": SECRET,
			},
		});
		expect(await appAuth.resolveUser(request)).toBeNull();
	});
});

describe("behind Cloud's edge (signIn: edge)", () => {
	const SECRET = "edge-secret-0123456789abcdefghijklmnopqrstuv";
	/** What Cloud renders for an App with `signIn: edge`, or with no signIn. */
	const edge = {
		CLOUD_EDGE_SECRET: SECRET,
		CLOUD_EDGE_SECRET_FILE: undefined,
		CLOUD_OWNER_EMAIL: "owner@example.com",
		CLOUD_PUBLIC_URL: "https://app.example",
		CLOUD_DATABASE_CONNECTION_LIMIT: undefined,
		OIDC_DISCOVERY_URL: undefined,
		OIDC_CLIENT_ID: undefined,
	};

	test("off without CLOUD_EDGE_SECRET", () => {
		setEnv({ ...edge, CLOUD_EDGE_SECRET: undefined });
		expect(cloudSettings()).toBeNull();
		expect(behindCloudEdge()).toBe(false);
	});

	test("on with CLOUD_EDGE_SECRET and no OIDC client, from the edge's variables", () => {
		setEnv(edge);
		expect(behindCloudEdge()).toBe(true);
		expect(cloudSettings()).toEqual({
			edgeSecret: SECRET,
			ownerEmail: "owner@example.com",
			publicUrl: "https://app.example",
		});
		expect(cloudAuthConfig()).toMatchObject({
			appSlug: app.slug,
			edgeSecret: SECRET,
			ownerEmail: "owner@example.com",
			publicUrl: "https://app.example",
		});
	});

	test("off with an OIDC client: Cloud sets the edge secret for a signIn: app App too, and OIDC wins", () => {
		setEnv({
			...edge,
			OIDC_DISCOVERY_URL:
				"https://id.example/application/o/x/.well-known/openid-configuration",
			OIDC_CLIENT_ID: "cloud-app-notes-a1b2c3",
		});
		expect(behindCloudEdge()).toBe(false);
		expect(cloudSettings()).toBeNull();
		expect(() => cloudAuthConfig()).toThrow("not behind Cloud's edge");
	});

	test("the secret may come from a file", async () => {
		const dir = await mkdtemp(join(tmpdir(), "cloud-env-"));
		const file = join(dir, "edge-secret");
		await writeFile(file, `${SECRET}\n`);
		try {
			setEnv({
				...edge,
				CLOUD_EDGE_SECRET: undefined,
				CLOUD_EDGE_SECRET_FILE: file,
			});
			expect(cloudSettings()?.edgeSecret).toBe(SECRET);
		} finally {
			await rm(dir, { recursive: true });
		}
	});

	test.each<[string, Record<string, string | undefined>, string]>([
		["no owner email", { CLOUD_OWNER_EMAIL: undefined }, "CLOUD_OWNER_EMAIL"],
		["no public URL", { CLOUD_PUBLIC_URL: undefined }, "CLOUD_PUBLIC_URL"],
	])("%s is a configuration error", (_label, values, name) => {
		setEnv({ ...edge, ...values });
		expect(() => cloudSettings()).toThrow(name);
	});

	test("the auth object trusts the edge's headers only with the secret", async () => {
		setEnv(edge);
		const appAuth = createCloudAuth(() => cloudAuthConfig());
		const headers = {
			"x-cloud-user-id": "o1",
			"x-cloud-user-email": "Owner@example.com",
		};
		const forged = new Request("https://app.example/", { headers });
		expect(await appAuth.resolveUser(forged)).toBeNull();
		const real = new Request("https://app.example/", {
			headers: { ...headers, "x-cloud-edge-secret": SECRET },
		});
		expect(await appAuth.resolveUser(real)).toMatchObject({
			via: "cloud",
			admin: true,
		});
	});
});

describe("connection budget", () => {
	test("without a limit: pool 4 and realtime", () => {
		setEnv({
			CLOUD_DATABASE_CONNECTION_LIMIT: undefined,
			CLOUD_DATABASE_POOL_SIZE: undefined,
		});
		expect(connectionBudget()).toEqual({
			perPod: 5,
			poolMax: 4,
			realtime: true,
		});
		expect(realtimeEnabled()).toBe(true);
	});

	test.each([
		["nano", "2", 1, false],
		["small", "4", 1, true],
		["medium", "8", 3, true],
	] as const)("%s (limit %s): pool %d, realtime %p", (_size, limit, poolMax, realtime) => {
		setEnv({ CLOUD_DATABASE_CONNECTION_LIMIT: limit });
		expect(connectionBudget().poolMax).toBe(poolMax);
		expect(realtimeEnabled()).toBe(realtime);
	});

	test("CLOUD_DATABASE_POOL_SIZE sets the pool, with realtime on top", () => {
		setEnv({
			CLOUD_DATABASE_POOL_SIZE: "1",
			CLOUD_DATABASE_CONNECTION_LIMIT: "8",
		});
		expect(connectionBudget()).toEqual({
			perPod: 2,
			poolMax: 1,
			realtime: true,
		});
		setEnv({ CLOUD_DATABASE_POOL_SIZE: undefined });
	});
});

describe("bucket", () => {
	const bucket = {
		S3_ENDPOINT: "http://s3.example:3900",
		S3_REGION: "garage",
		S3_BUCKET: "p-demo-files-0123456789",
		S3_ACCESS_KEY_ID: "GK0123",
		S3_SECRET_ACCESS_KEY: "secret-key",
		S3_SECRET_ACCESS_KEY_FILE: undefined,
	};

	test("off without S3_BUCKET: the App has no Bucket", () => {
		setEnv({ ...bucket, S3_BUCKET: undefined });
		expect(bucketSettings()).toBeNull();
	});

	test("on with S3_BUCKET, from the contract's variables", () => {
		setEnv(bucket);
		expect(bucketSettings()).toEqual({
			endpoint: "http://s3.example:3900",
			region: "garage",
			bucket: "p-demo-files-0123456789",
			accessKeyId: "GK0123",
			secretAccessKey: "secret-key",
		});
	});

	test("a named Bucket reads CLOUD_S3_*_<NAME>, upper-cased with dashes as underscores", () => {
		setEnv({
			...bucket,
			CLOUD_S3_BUCKET_USER_PHOTOS: "p-demo-user-photos-abcdef0123",
			CLOUD_S3_ACCESS_KEY_ID_USER_PHOTOS: "GK9999",
			CLOUD_S3_SECRET_ACCESS_KEY_USER_PHOTOS: "photos-secret",
		});
		expect(bucketSettings("user-photos")).toEqual({
			endpoint: "http://s3.example:3900",
			region: "garage",
			bucket: "p-demo-user-photos-abcdef0123",
			accessKeyId: "GK9999",
			secretAccessKey: "photos-secret",
		});
		expect(bucketSettings("other")).toBeNull();
	});

	test("the secret key may come from a file", async () => {
		const dir = await mkdtemp(join(tmpdir(), "bucket-env-"));
		const file = join(dir, "s3-secret");
		await writeFile(file, "from-file\n");
		try {
			setEnv({
				...bucket,
				S3_SECRET_ACCESS_KEY: undefined,
				S3_SECRET_ACCESS_KEY_FILE: file,
			});
			expect(bucketSettings()?.secretAccessKey).toBe("from-file");
		} finally {
			await rm(dir, { recursive: true });
		}
	});

	test.each([
		"S3_ENDPOINT",
		"S3_REGION",
		"S3_ACCESS_KEY_ID",
		"S3_SECRET_ACCESS_KEY",
	])("S3_BUCKET without %s is a configuration error", (name) => {
		setEnv({ ...bucket, [name]: undefined });
		expect(() => bucketSettings()).toThrow(name);
	});
});
