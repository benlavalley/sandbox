/**
 * Startup check for the Docker backend: turns "can't reach the daemon" into
 * an actionable message instead of a stack trace on the first request.
 */

const CONNECT_CODES = new Set([
	"FailedToOpenSocket", // Bun: unix socket or named pipe missing
	"ECONNREFUSED", // TCP endpoint not listening
	"ECONNRESET",
	"EACCES", // socket exists but the user can't open it
]);

/** True for the low-level errors that mean the Docker daemon is unreachable. */
export function isDockerConnError(err: unknown): boolean {
	if (!err || typeof err !== "object") return false;
	const { code, syscall, message } = err as {
		code?: unknown;
		syscall?: unknown;
		message?: unknown;
	};
	if (typeof code === "string") {
		if (CONNECT_CODES.has(code)) return true;
		// A missing socket file is ENOENT only on connect; other ENOENTs are
		// ordinary missing files and must not be reported as Docker problems.
		if (code === "ENOENT" && syscall === "connect") return true;
	}
	return (
		typeof message === "string" &&
		/connect (ENOENT|ECONNREFUSED|EACCES)/.test(message)
	);
}

export function dockerUnreachableMessage(
	endpoint: string,
	err: unknown,
	platform: NodeJS.Platform = process.platform,
): string {
	const lines = [
		`✖ Cannot reach the Docker daemon at ${endpoint}`,
		"",
		"  Make sure Docker is installed and running, then start again.",
	];
	const code = (err as { code?: unknown } | null)?.code;
	if (code === "EACCES") {
		lines.push(
			"  Permission denied opening the socket. Add your user to the",
			"  docker group (sudo usermod -aG docker $USER), then log in again.",
		);
	} else if (platform === "win32") {
		lines.push(
			"  On Windows the CLI talks to Docker over TCP. In Docker Desktop turn on",
			'    Settings → General → "Expose daemon on tcp://localhost:2375 without TLS"',
			"  or point DOCKER_SOCKET at your daemon (DOCKER_SOCKET=tcp://HOST:PORT).",
		);
	} else {
		lines.push(
			`  Check the daemon is listening at ${endpoint}, or set DOCKER_SOCKET.`,
		);
	}
	return lines.join("\n");
}

/**
 * Checks that the Docker backend answers. Resolves to the connection error
 * when the daemon is unreachable, or undefined when it answers or the
 * backend isn't Docker. Any other error is rethrown.
 */
export async function preflightDocker(backend: {
	type: string;
	listSandboxes(): Promise<unknown>;
}): Promise<unknown> {
	if (backend.type !== "docker") return undefined;
	try {
		await backend.listSandboxes();
		return undefined;
	} catch (err) {
		if (isDockerConnError(err)) return err;
		throw err;
	}
}
