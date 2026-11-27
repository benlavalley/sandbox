import { describe, expect, it } from "vitest";
import {
	dockerUnreachableMessage,
	isDockerConnError,
	preflightDocker,
} from "../../../src/server/docker-preflight.ts";

const err = (fields: Record<string, unknown>) =>
	Object.assign(new Error(String(fields.message ?? "")), fields);

describe("isDockerConnError", () => {
	it.each([
		// Shapes Bun + dockerode produce for a missing socket and a closed port
		err({
			code: "FailedToOpenSocket",
			message: "Was there a typo in the url or port?",
		}),
		err({ code: "ECONNREFUSED", message: "ECONNREFUSED" }),
		err({ code: "ECONNRESET" }),
		err({ code: "EACCES" }),
		err({ code: "ENOENT", syscall: "connect" }),
		err({ message: "connect ENOENT /var/run/docker.sock" }),
	])("treats %o as unreachable", (e) => {
		expect(isDockerConnError(e)).toBe(true);
	});

	it.each([
		err({ code: "ENOENT", syscall: "open", message: "no such file" }),
		err({ message: "Template not found" }),
		"ECONNREFUSED",
		null,
		undefined,
	])("does not treat %o as unreachable", (e) => {
		expect(isDockerConnError(e)).toBe(false);
	});
});

describe("dockerUnreachableMessage", () => {
	it("names the endpoint", () => {
		const msg = dockerUnreachableMessage(
			"/var/run/docker.sock",
			err({ code: "FailedToOpenSocket" }),
			"linux",
		);
		expect(msg).toContain("/var/run/docker.sock");
		expect(msg).toContain("DOCKER_SOCKET");
	});

	it("explains the Docker Desktop TCP setting on Windows", () => {
		const msg = dockerUnreachableMessage(
			"tcp://localhost:2375",
			err({ code: "ECONNREFUSED" }),
			"win32",
		);
		expect(msg).toContain("Expose daemon on tcp://localhost:2375");
	});

	it("points at the docker group on a permission error", () => {
		const msg = dockerUnreachableMessage(
			"/var/run/docker.sock",
			err({ code: "EACCES" }),
			"linux",
		);
		expect(msg).toContain("docker group");
	});
});

describe("preflightDocker", () => {
	it("skips non-Docker backends", async () => {
		const listSandboxes = async () => {
			throw err({ code: "ECONNREFUSED" });
		};
		expect(await preflightDocker({ type: "shuru", listSandboxes })).toBe(
			undefined,
		);
	});

	it("resolves undefined when Docker answers", async () => {
		expect(
			await preflightDocker({ type: "docker", listSandboxes: async () => [] }),
		).toBeUndefined();
	});

	it("returns the connection error when Docker is unreachable", async () => {
		const e = err({ code: "FailedToOpenSocket" });
		expect(
			await preflightDocker({
				type: "docker",
				listSandboxes: async () => {
					throw e;
				},
			}),
		).toBe(e);
	});

	it("rethrows other errors", async () => {
		await expect(
			preflightDocker({
				type: "docker",
				listSandboxes: async () => {
					throw new Error("boom");
				},
			}),
		).rejects.toThrow("boom");
	});
});
