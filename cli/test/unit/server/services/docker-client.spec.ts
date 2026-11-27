import { describe, expect, it, vi } from "vitest";

vi.mock("../../../../src/server/config.ts", () => ({
	config: { dockerSocket: "/var/run/docker.sock", envdPort: 49983 },
}));

vi.mock("dockerode", () => ({
	default: class {
		constructor(public opts: unknown) {}
	},
}));

const { createDockerClient } = await import(
	"../../../../src/server/services/docker.ts"
);

const optsFor = (socket: string) =>
	(createDockerClient(socket) as unknown as { opts: unknown }).opts;

describe("createDockerClient", () => {
	it("uses a unix socket path as-is", () => {
		expect(optsFor("/var/run/docker.sock")).toEqual({
			socketPath: "/var/run/docker.sock",
		});
	});

	it("uses a Windows named-pipe path as-is", () => {
		expect(optsFor("//./pipe/docker_engine")).toEqual({
			socketPath: "//./pipe/docker_engine",
		});
	});

	it("strips the npipe:// scheme", () => {
		expect(optsFor("npipe:////./pipe/docker_engine")).toEqual({
			socketPath: "//./pipe/docker_engine",
		});
	});

	it.each([
		["tcp://localhost:2375", "localhost", 2375],
		["http://127.0.0.1:2375", "127.0.0.1", 2375],
		["tcp://user@docker.internal:2376/", "docker.internal", 2376],
	])("connects over TCP for %s", (socket, host, port) => {
		expect(optsFor(socket)).toEqual({ host, port, protocol: "http" });
	});
});
