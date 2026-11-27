import { describe, it, expect, vi, beforeEach } from "vitest";

const readConfigMock = vi.fn();
const writeConfigMock = vi.fn();
vi.spyOn(process, "exit").mockImplementation(() => undefined as never);

vi.mock("../../../src/lib/config.ts", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("../../../src/lib/config.ts")>();
	return {
		...actual,
		readConfig: readConfigMock,
		writeConfig: writeConfigMock,
	};
});

// Mock the server import to avoid actually starting a server
vi.mock("../../../src/server/index.ts", () => ({}));

const { run } = await import("../../../src/commands/serve.ts");

describe("serve command", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		// Clear env vars between tests
		delete process.env.API_KEYS;
		delete process.env.SANDBOX_BACKEND;
	});

	it("auto-generates config on first run", async () => {
		readConfigMock.mockReturnValue(null);

		await run([]);

		expect(writeConfigMock).toHaveBeenCalledOnce();
		const written = writeConfigMock.mock.calls[0]?.[0];
		expect(written.apiKey).toMatch(/^e2b_[0-9a-f]{40}$/);
		expect(process.env.API_KEYS).toBe(written.apiKey);
	});

	it("reuses existing config", async () => {
		readConfigMock.mockReturnValue({ apiKey: "e2b_00000000000000" });

		await run([]);

		expect(writeConfigMock).not.toHaveBeenCalled();
		expect(process.env.API_KEYS).toBe("e2b_00000000000000");
	});

	it("sets SANDBOX_BACKEND env var when backend is configured", async () => {
		readConfigMock.mockReturnValue({
			apiKey: "e2b_00000000000000",
			backend: "shuru",
		});

		await run([]);

		expect(process.env.SANDBOX_BACKEND).toBe("shuru");
	});

	it("does not set SANDBOX_BACKEND when backend is not configured", async () => {
		readConfigMock.mockReturnValue({
			apiKey: "e2b_00000000000000",
		});

		await run([]);

		expect(process.env.SANDBOX_BACKEND).toBeUndefined();
	});

	it("prints the API key and config path on every start", async () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		readConfigMock.mockReturnValue({ apiKey: "e2b_00000000000000" });

		await run([]);

		const output = log.mock.calls.map((c) => c.join(" ")).join("\n");
		expect(output).toContain("API key: e2b_00000000000000");
		expect(output).toMatch(/Config: +\S*config\.json/);
		log.mockRestore();
	});

	it("prints nothing when API_KEYS comes from the environment", async () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		process.env.API_KEYS = "e2b_fromenv";

		await run([]);

		expect(readConfigMock).not.toHaveBeenCalled();
		expect(log).not.toHaveBeenCalled();
		log.mockRestore();
	});
});
