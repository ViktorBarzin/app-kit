/**
 * Supply-chain rules for the CI files, here and in the template every app
 * starts from:
 * - every action is pinned to a full commit SHA, every container image to a
 *   digest, every downloaded binary to a sha256;
 * - only the release job that runs `npm publish` can mint an OIDC token, it
 *   runs in the `npm-publish` environment and it installs and runs no
 *   dependency code;
 * - only the template's image build can write packages, and the step holding
 *   FORGEJO_GIT_TOKEN downloads nothing;
 * - CI runs the template's checks (ui-guard included) and the component
 *   library's screenshot suite in a digest-pinned Playwright image.
 */
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");

interface Step {
	name?: string;
	if?: string;
	uses?: string;
	run?: string;
	env?: Record<string, string>;
	with?: Record<string, unknown>;
}
interface Job {
	permissions?: Record<string, string>;
	environment?: string | { name: string };
	needs?: string | string[];
	if?: string;
	steps: Step[];
}
interface Workflow {
	permissions?: Record<string, string>;
	jobs: Record<string, Job>;
}

async function workflow(path: string): Promise<Workflow> {
	return Bun.YAML.parse(await readFile(join(ROOT, path), "utf8")) as Workflow;
}

const GITHUB_WORKFLOWS = [
	".github/workflows/ci.yml",
	".github/workflows/release.yml",
	"template/.github/workflows/build.yml",
];

const runText = (job: Job) => job.steps.map((s) => s.run ?? "").join("\n");

describe.each(GITHUB_WORKFLOWS)("%s", (path) => {
	test("every action is pinned to a full commit SHA", async () => {
		const unpinned: string[] = [];
		for (const job of Object.values((await workflow(path)).jobs))
			for (const step of job.steps)
				if (step.uses && !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(step.uses))
					unpinned.push(step.uses);
		expect(unpinned).toEqual([]);
	});

	test("the workflow-level token cannot write or mint OIDC tokens", async () => {
		expect((await workflow(path)).permissions).toEqual({ contents: "read" });
	});

	test("every downloaded binary is checked against a sha256", async () => {
		for (const job of Object.values((await workflow(path)).jobs))
			for (const step of job.steps) {
				const run = step.run ?? "";
				if (/curl[^\n]*releases\/download/.test(run))
					expect(run).toContain("sha256sum -c");
			}
	});
});

interface WorkingStep extends Step {
	"working-directory"?: string;
}

describe("ci.yml", () => {
	const runsIn = (job: Job, cmd: string, dir: string) =>
		(job.steps as WorkingStep[]).findIndex(
			(s) => (s.run ?? "").trim() === cmd && s["working-directory"] === dir,
		);

	test("the template's check runs ui-guard (guard.no-local-copies, guard.no-raw-colours)", async () => {
		const ci = (await workflow(".github/workflows/ci.yml")).jobs.ci as Job;
		expect(runsIn(ci, "bun run check", "template")).toBeGreaterThan(
			runsIn(ci, "bun run build", "template"),
		);
		const template = JSON.parse(
			await readFile(join(ROOT, "template/package.json"), "utf8"),
		) as { scripts: Record<string, string> };
		expect(template.scripts.check).toContain("ui-guard");
	});

	test("library.visual-checks: the visual job runs the screenshot suite after the build", async () => {
		const visual = (await workflow(".github/workflows/ci.yml")).jobs
			.visual as Job;
		const build = visual.steps.findIndex(
			(s) => (s.run ?? "").trim() === "bun run build",
		);
		const shots = runsIn(visual, "bun run test:visual", "packages/ui");
		expect(build).toBeGreaterThanOrEqual(0);
		expect(shots).toBeGreaterThan(build);
		const upload = visual.steps.find((s) =>
			s.uses?.startsWith("actions/upload-artifact@"),
		);
		expect(upload?.if).toBe("failure()");
		expect(String(upload?.with?.path)).toBe("packages/ui/test-results/visual/");
	});

	// harness/visual.ts runs the suite in this image, on the runner and on a
	// laptop; its tag must be the installed @playwright/test.
	test("the screenshot image is pinned to a digest and matches @playwright/test", async () => {
		const wrapper = await readFile(
			join(ROOT, "packages/ui/harness/visual.ts"),
			"utf8",
		);
		const image = /"(mcr\.microsoft\.com\/playwright:[^"]+)"/.exec(
			wrapper,
		)?.[1];
		expect(image).toMatch(/:v\d+\.\d+\.\d+-noble@sha256:[0-9a-f]{64}$/);
		const ui = JSON.parse(
			await readFile(join(ROOT, "packages/ui/package.json"), "utf8"),
		) as { devDependencies: Record<string, string> };
		const version = ui.devDependencies["@playwright/test"];
		expect(version).toMatch(/^\d+\.\d+\.\d+$/);
		expect(image).toContain(`:v${version}-noble@`);
	});
});

describe("release.yml", () => {
	test("only publish-npm can mint an OIDC token, in the npm-publish environment", async () => {
		const wf = await workflow(".github/workflows/release.yml");
		const withIdToken = Object.entries(wf.jobs).filter(
			([, job]) => job.permissions?.["id-token"] === "write",
		);
		expect(withIdToken.map(([name]) => name)).toEqual(["publish-npm"]);
		const npm = wf.jobs["publish-npm"] as Job;
		expect(npm.environment).toEqual("npm-publish");
		expect(npm.if).toContain("vars.NPM_PUBLISH_ENABLED == 'true'");
		expect(runText(npm)).toContain("npm publish");
		expect(runText(npm)).toContain("--provenance");
	});

	test("publish-npm falls back to the NPM_TOKEN secret when trusted publishing fails", async () => {
		const wf = await workflow(".github/workflows/release.yml");
		const npm = wf.jobs["publish-npm"] as Job;
		const publish = npm.steps.find((s) =>
			(s.run ?? "").includes("npm publish"),
		);
		expect(publish?.env?.NODE_AUTH_TOKEN).toContain("secrets.NPM_TOKEN");
	});

	test("publish-npm tries every package before it fails", async () => {
		const wf = await workflow(".github/workflows/release.yml");
		const text = runText(wf.jobs["publish-npm"] as Job);
		expect(text).toMatch(/npm publish [^\n]*\|\| failed=1/);
		expect(text).toContain('exit "$failed"');
	});

	test("publish-forgejo publishes to Forgejo with its own token and tags the release", async () => {
		const wf = await workflow(".github/workflows/release.yml");
		const forgejo = wf.jobs["publish-forgejo"] as Job;
		expect(forgejo.permissions).toEqual({ contents: "read" });
		expect(forgejo.environment).toEqual("forgejo-publish");
		expect(forgejo.if).toContain("refs/heads/master");
		const text = runText(forgejo);
		expect(text).toContain("npm publish");
		expect(text).toContain("git push");
		// A version already on Forgejo is already tagged; re-pushing its tag
		// is rejected and fails the run.
		expect(
			text.indexOf("continue", text.indexOf("already on Forgejo")),
		).toBeLessThan(text.indexOf("npm publish"));
		const node = forgejo.steps.find((s) =>
			s.uses?.startsWith("actions/setup-node@"),
		);
		expect(String(node?.with?.["registry-url"])).toContain(
			"forgejo.viktorbarzin.me/api/packages/viktor/npm/",
		);
		const publish = forgejo.steps.find((s) =>
			(s.run ?? "").includes("npm publish"),
		);
		expect(publish?.env?.NODE_AUTH_TOKEN).toContain(
			"secrets.FORGEJO_PACKAGE_TOKEN",
		);
	});

	test("only the publish jobs run npm publish", async () => {
		const wf = await workflow(".github/workflows/release.yml");
		for (const [name, job] of Object.entries(wf.jobs))
			if (!name.startsWith("publish-"))
				expect(runText(job)).not.toContain("npm publish");
	});

	test("the publish jobs install and run no dependency code", async () => {
		const wf = await workflow(".github/workflows/release.yml");
		for (const name of ["publish-forgejo", "publish-npm"]) {
			const job = wf.jobs[name] as Job;
			const text = runText(job);
			expect(text).not.toMatch(/\bbun\b/);
			expect(text).not.toMatch(/npm (ci|install)(?! -g npm@\d+\.\d+\.\d+\b)/);
			expect(job.steps.some((s) => s.uses?.startsWith("oven-sh/"))).toBe(false);
		}
	});

	test("npm is pinned to an exact version", async () => {
		const wf = await workflow(".github/workflows/release.yml");
		for (const job of Object.values(wf.jobs)) {
			const installs = runText(job).match(/npm install -g npm@\S+/g) ?? [];
			for (const install of installs)
				expect(install).toMatch(/npm@\d+\.\d+\.\d+$/);
		}
	});

	test("the build job packs, and hands the tarballs over as an artifact", async () => {
		const wf = await workflow(".github/workflows/release.yml");
		const build = wf.jobs.build as Job;
		expect(runText(build)).toContain("bun scripts/release.ts --plan");
		expect(
			build.steps.some((s) => s.uses?.startsWith("actions/upload-artifact@")),
		).toBe(true);
		expect(wf.jobs["publish-forgejo"]?.needs).toEqual("build");
		expect(wf.jobs["publish-npm"]?.needs).toEqual("build");
	});

	test("artifacts are not in a hidden directory (upload-artifact skips those)", async () => {
		const wf = await workflow(".github/workflows/release.yml");
		for (const job of Object.values(wf.jobs))
			for (const step of job.steps)
				if (step.uses?.startsWith("actions/upload-artifact@"))
					expect(String(step.with?.path)).not.toMatch(/(^|\/)\./);
	});
});

describe("template build.yml", () => {
	test("only the image build job can write packages", async () => {
		const wf = await workflow("template/.github/workflows/build.yml");
		const writers = Object.entries(wf.jobs)
			.filter(([, job]) => job.permissions?.packages === "write")
			.map(([name]) => name);
		expect(writers).toEqual(["build"]);
	});

	// A private app spends the account's 2,000 monthly Actions minutes, and
	// every job bills at least a whole minute. Its tests run before it lands
	// (AGENTS.md, "Test locally first"); only the public template, whose
	// minutes are free, runs them in CI. The Slack alert on failure is a step,
	// not a job of its own that bills another minute.
	test("an app runs one job; only the public template runs the tests", async () => {
		const wf = (await workflow(
			"template/.github/workflows/build.yml",
		)) as Workflow & {
			concurrency?: { "cancel-in-progress"?: boolean };
		};
		expect(Object.keys(wf.jobs)).toEqual(["lint-and-test", "build"]);
		expect(wf.jobs["lint-and-test"]?.if).toBe(
			"github.repository == 'ViktorBarzin/app-template'",
		);
		expect(wf.jobs.build?.if).toBe(
			"github.repository != 'ViktorBarzin/app-template'",
		);
		expect(wf.jobs.build?.needs).toBeUndefined();
		expect(runText(wf.jobs.build as Job)).toContain("bun run typecheck");
		expect(runText(wf.jobs.build as Job)).not.toContain("bun run test");
		expect(wf.concurrency?.["cancel-in-progress"]).toBe(true);
		for (const job of Object.values(wf.jobs)) {
			const last = job.steps.at(-1);
			expect(last?.if).toBe("failure()");
			expect(last?.run).toContain("secrets.SLACK_WEBHOOK");
		}
	});

	// ci-route starts every build from the Forgejo push and picks GitHub's
	// runners or the homelab's (infra docs/architecture/ci-cd.md, "ci-route"),
	// so the workflow has no push trigger of its own and the app no Woodpecker
	// relay: an app joins with one line in infra stacks/ci-route/repos.txt.
	test("ci-route starts the build; jobs read the runner from the dispatch", async () => {
		const raw = Bun.YAML.parse(
			await readFile(
				join(ROOT, "template/.github/workflows/build.yml"),
				"utf8",
			),
		) as {
			on: Record<string, unknown>;
			jobs: Record<string, { "runs-on": string }>;
		};
		expect(raw.on.push).toBeUndefined();
		expect(raw.jobs.build?.["runs-on"]).toBe(
			"${{ inputs.runner || 'ubuntu-latest' }}",
		);
		expect(existsSync(join(ROOT, "template/.woodpecker/build.yml"))).toBe(
			false,
		);
	});

	// On the homelab fallback runner the image builds on the cluster's
	// buildkitd, whose cache stays on its disk; moving the Actions cache over
	// the home internet link made those builds about 3.4x slower than on
	// GitHub (infra stacks/woodpecker/buildkitd.tf, 2026-12-26). On GitHub's
	// runners a fresh buildx container cost 11-20 s a job and exporting the
	// Actions cache 30-100 s, more than the cache saved (job logs,
	// 2026-12-27), so they build on the runner's own Docker with no cache.
	test("homelab builds use buildkitd; GitHub's runners use their own Docker and no cache", async () => {
		const build = (await workflow("template/.github/workflows/build.yml")).jobs
			.build as Job;
		const buildx = build.steps.filter((s) =>
			s.uses?.startsWith("docker/setup-buildx-action@"),
		);
		expect(buildx).toHaveLength(1);
		expect(buildx[0]?.if).toBe("inputs.runner == 'homelab'");
		expect(buildx[0]?.with?.driver).toBe("remote");
		expect(buildx[0]?.with?.endpoint).toBe(
			"tcp://buildkitd.woodpecker.svc.cluster.local:1234",
		);
		for (const step of build.steps) {
			expect(step.with?.["cache-from"]).toBeUndefined();
			expect(step.with?.["cache-to"]).toBeUndefined();
			expect(step.run ?? "").not.toContain("--cache-");
		}
		const setupBun = build.steps.find((s) =>
			s.uses?.startsWith("oven-sh/setup-bun@"),
		);
		expect(setupBun?.with?.["no-cache"]).toBe(true);
	});

	// The image builds in the background while the runner lints, builds and
	// type-checks the same commit, so a push bills one minute, not two. The
	// push itself waits for both: a failing check never reaches ghcr.
	test("the image builds alongside the checks, and only a checked image is pushed", async () => {
		const build = (await workflow("template/.github/workflows/build.yml")).jobs
			.build as Job;
		const at = (match: (s: Step) => boolean) => {
			const i = build.steps.findIndex(match);
			expect(i).toBeGreaterThanOrEqual(0);
			return i;
		};
		const runs = (cmd: string) => (s: Step) => (s.run ?? "").trim() === cmd;
		const start = at((s) => s.name === "Start the image build");
		const wait = at((s) => s.name === "Wait for the image build");
		const push = at((s) => !!s.uses?.startsWith("docker/build-push-action@"));
		const install = at(runs("bun install --frozen-lockfile"));
		expect(start).toBeLessThan(install);
		for (const cmd of ["bun run check", "bun run build", "bun run typecheck"]) {
			const check = at(runs(cmd));
			expect(check).toBeLessThan(wait);
			expect(build.steps[check]?.if).toBeUndefined();
		}
		expect(wait).toBeLessThan(push);
		// The push sends the workspace again; it must hold only the commit, as
		// it did when the background build started.
		const restore = at(runs("git reset --hard --quiet && git clean -ffdxq"));
		expect(restore).toBeGreaterThan(at(runs("bun run typecheck")));
		expect(restore).toBeLessThan(push);
		for (const i of [start, wait, push])
			expect(build.steps[i]?.if).toBeUndefined();

		// Same Dockerfile, platform and build args as the push, so the push
		// takes every layer from the builder's cache.
		const startRun = build.steps[start]?.run ?? "";
		const pushWith = build.steps[push]?.with ?? {};
		expect(pushWith.push).toBe(true);
		expect(pushWith.provenance).toBe(false);
		expect(startRun).toContain("--provenance=false");
		expect(startRun).toContain(`--platform ${pushWith.platforms}`);
		expect(startRun).toContain(`--file ${pushWith.file}`);
		for (const arg of String(pushWith["build-args"]).trim().split("\n")) {
			const [name] = arg.split("=");
			expect(startRun).toContain(`--build-arg ${name}=`);
		}
		expect(build.steps[wait]?.run).toContain("exit");
	});

	// GitHub runs each step as `bash -eo pipefail`, in a shell of its own.
	// Run the two steps that way with a stand-in `docker`: the wait step must
	// carry the image build's result, failure included, into the job.
	test.each([
		[0, 0],
		[1, 1],
		[17, 17],
	])("a background build that exits %i makes the wait step exit %i", async (dockerExit, want) => {
		const build = (await workflow("template/.github/workflows/build.yml")).jobs
			.build as Job;
		const step = (name: string) =>
			build.steps.find((s) => s.name === name)?.run ?? "";
		const dir = await mkdtemp(join(tmpdir(), "image-build-"));
		try {
			await writeFile(
				join(dir, "docker"),
				`#!/bin/sh\nsleep 0.3\nexit ${dockerExit}\n`,
				{ mode: 0o755 },
			);
			const env = {
				...process.env,
				PATH: `${dir}:${process.env.PATH}`,
				RUNNER_TEMP: dir,
				SHA: "0123abcd",
			};
			const run = (script: string) =>
				Bun.spawnSync(
					["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", script],
					{
						cwd: dir,
						env,
					},
				).exitCode;
			expect(run(step("Start the image build"))).toBe(0);
			expect(run(step("Wait for the image build"))).toBe(want);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	// The Forgejo registry check only explains a failed install; on a good
	// commit it would spend ~7 s of every run.
	test("the @viktorbarzin package check runs only when the install fails", async () => {
		const build = (await workflow("template/.github/workflows/build.yml")).jobs
			.build as Job;
		const install = build.steps.findIndex(
			(s) => (s.run ?? "").trim() === "bun install --frozen-lockfile",
		);
		const check = build.steps[install + 1];
		expect(check?.name).toBe(
			"Check the @viktorbarzin packages resolve on Forgejo",
		);
		expect(check?.if).toBe("failure()");
	});

	test("the step holding FORGEJO_GIT_TOKEN downloads nothing", async () => {
		const wf = await workflow("template/.github/workflows/build.yml");
		for (const job of Object.values(wf.jobs))
			for (const step of job.steps)
				if (step.env && "FORGEJO_GIT_TOKEN" in step.env)
					expect(step.run ?? "").not.toMatch(/curl|wget/);
	});
});

describe("template .woodpecker/deploy.yml", () => {
	test("every image is pinned to a digest", async () => {
		const deploy = Bun.YAML.parse(
			await readFile(join(ROOT, "template/.woodpecker/deploy.yml"), "utf8"),
		) as { steps: Array<{ image: string }> };
		for (const step of deploy.steps)
			expect(step.image).toMatch(/@sha256:[0-9a-f]{64}$/);
	});
});
