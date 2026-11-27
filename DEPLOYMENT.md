# Deployment

How to deploy the `sandbox` control plane with the **Docker backend** on
**Windows, macOS, and Linux**, keep it running, update it, and cut a release.
For the Shuru and Tart VM backends, see the [README](README.md) and
[CONTRIBUTING.md](CONTRIBUTING.md).

- [Prerequisites](#prerequisites)
- [Install from source](#install-from-source)
- [First run and configuration](#first-run-and-configuration)
- [Connecting a client (E2B SDK)](#connecting-a-client-e2b-sdk)
- [Running it as a service](#running-it-as-a-service)
- [Updating](#updating)
- [Cutting a release](#cutting-a-release)
- [Troubleshooting](#troubleshooting)

The commands below build `circlesac/sandbox` at `main`. To build a fork or
another branch, set `SANDBOX_REPO` (for example `you/sandbox`) and
`SANDBOX_BRANCH` before running an installer.

## Prerequisites

|            | macOS                           | Linux         | Windows                                              |
| ---------- | ------------------------------- | ------------- | ---------------------------------------------------- |
| **Docker** | Docker Desktop or OrbStack      | Docker Engine | Docker Desktop **with TCP enabled** (see below)      |
| **git**    | Xcode Command Line Tools        | distro package | [Git for Windows](https://git-scm.com/download/win) |
| **Bun**    | installed by the installer      | same          | same                                                 |

On Linux, the user that runs `sandbox` must be able to open the Docker socket
(be in the `docker` group, or run as root).

### Windows: expose the Docker TCP endpoint

The CLI runs on Bun, which **can't open Docker's Windows named pipe**, so on
Windows it talks to Docker over TCP. In Docker Desktop, turn on:

> **Settings → General → "Expose daemon on tcp://localhost:2375 without TLS"**, then Apply & restart.

On Windows, `DOCKER_SOCKET` defaults to `tcp://localhost:2375`, so no other
configuration is needed.

> [!WARNING]
> Port 2375 without TLS is an **unauthenticated** Docker endpoint. Docker
> Desktop binds it to localhost, which is fine on a dev machine, but anything
> that can reach `localhost:2375` controls Docker. Don't enable it on a shared
> or exposed machine.

## Install from source

The installers clone the repo, compile the binary with Bun, and install it.
They don't need a published release, and they always build the latest commit
of the branch.

**macOS / Linux:**

```bash
curl -fsSL https://raw.githubusercontent.com/circlesac/sandbox/main/scripts/install.sh | bash
```

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/circlesac/sandbox/main/scripts/install.ps1 | iex
```

| OS          | Install location                                                                     |
| ----------- | ------------------------------------------------------------------------------------ |
| macOS/Linux | first writable directory of `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`     |
| Windows     | `%LOCALAPPDATA%\Programs\sandbox\sandbox.exe`                                        |

Set `PREFIX` to install somewhere else. The installer prints the install path.
Make sure it's on your `PATH`. On Windows it also prints the `setx PATH ...`
command to add it permanently.

To install a prebuilt release instead of compiling, use `npx @circlesac/sandbox`,
`brew install circlesac/tap/sandbox`, the `.deb` from the releases page, or
`cli/bin/install.sh`. Those install upstream's latest *published* release, which
can lag behind `main`.

## First run and configuration

### Base image

Linux sandboxes start from `sandbox-base:latest`. If there's no local image,
the server pulls `ghcr.io/circlesac/sandbox-base:latest`. It starts that
download at startup, and until it finishes a create answers with a retryable
error that the SDK retries automatically. To skip the download, or to pick up
changes to `docker/sandbox`, build the image from a checkout of this repo:

```bash
git clone --depth 1 https://github.com/circlesac/sandbox.git
docker build -t sandbox-base:latest sandbox/docker/sandbox
```

The from-source installer clones into a temporary directory and deletes it
afterwards, so keep a separate clone for building the image.

### Start

```bash
sandbox serve
```

On start it prints the API key, where the key is stored, and the ports:

```
API key: e2b_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
Config:  /home/<you>/.sandbox/config.json

Control plane listening on :49982
Envd proxy listening on :49983
```

- The key is generated on the first run, stored in `~/.sandbox/config.json`
  (on Windows, `%USERPROFILE%\.sandbox\config.json`), and reused afterwards.
- **`:49982`** is the control plane, and also proxies the data plane.
  **`:49983`** is the envd proxy that the SDK's debug mode connects to.
- If Docker can't be reached, `sandbox serve` says so and exits instead of
  failing on the first request.

### Environment variables

| Variable            | Default                                                                | Notes                                          |
| ------------------- | ---------------------------------------------------------------------- | ---------------------------------------------- |
| `API_KEYS`          | the key in `~/.sandbox/config.json`                                    | comma-separated; when set, the config file is skipped |
| `DOCKER_SOCKET`     | `/var/run/docker.sock` (macOS/Linux), `tcp://localhost:2375` (Windows) | a socket path or `tcp://host:port`             |
| `PORT`              | `49982`                                                                | control-plane port                             |
| `ENVD_PROXY_PORT`   | `49983`                                                                | envd proxy port                                |
| `SANDBOX_STATE_DIR` | `~/.sandbox`                                                           | where state is kept across restarts            |
| `SANDBOX_BACKEND`   | `docker`                                                               | the Linux backend                              |

## Connecting a client (E2B SDK)

```ts
import { Sandbox } from "e2b";

const HOST = "http://localhost:49982"; // or http://<server>:49982
const opts = {
  apiUrl: HOST,      // control plane: create / list / kill
  sandboxUrl: HOST,  // data plane: commands / files / envd
  apiKey: "e2b_...", // the key from ~/.sandbox/config.json
};

const sb = await Sandbox.create("base", opts);
console.log((await sb.commands.run("echo hello")).stdout); // "hello\n"
```

> [!IMPORTANT]
> **`sandboxUrl` is required.** The SDK doesn't fall back from `sandboxUrl` to
> `apiUrl`. Without it, `commands.run` and `files.*` go to E2B's cloud and fail
> with `13: [internal] HTTP 400`, while create and list still appear to work.

Keys created before the `e2b_` format need `validateApiKey: false` on the
client, or a new key. See the README's Usage section.

## Running it as a service

`sandbox serve` runs in the foreground. To keep it running across reboots:

- **macOS:** `sandbox service install` creates a launchd LaunchAgent
  (`sandbox service uninstall` and `sandbox service status` manage it). To run
  the control plane in Docker under OrbStack instead, see the README.
- **Linux:** run it under systemd (example below).
- **Windows:** use Task Scheduler or a service wrapper such as
  [NSSM](https://nssm.cc/). `sandbox service` is macOS-only.

Example systemd unit, at `/etc/systemd/system/sandbox.service`:

```ini
[Unit]
Description=sandbox E2B-compatible control plane
After=docker.service network-online.target
Requires=docker.service

[Service]
User=<you>
ExecStart=/usr/local/bin/sandbox serve
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now sandbox
journalctl -u sandbox -f   # the API key is printed at the top of the log
```

Set `User=` to the account whose `~/.sandbox` holds the key, and `ExecStart=`
to the path `which sandbox` prints.

## Updating

**Installed from source:** stop the service, re-run the installer (it
re-clones the branch and rebuilds), and start it again. Your key and state in
`~/.sandbox` are kept. Running sandboxes are Docker containers and keep running.

```bash
sudo systemctl stop sandbox    # or stop `sandbox serve` however you run it
curl -fsSL https://raw.githubusercontent.com/circlesac/sandbox/main/scripts/install.sh | bash
sudo systemctl start sandbox
```

Pass the same `PREFIX` you installed with, so the new binary replaces the old
one. If `docker/sandbox` changed, rebuild the base image too (see
[Base image](#base-image)). New sandboxes use it, and existing ones don't change.

**Local working copy:**

```bash
cd cli
bun install
bun build --compile src/index.ts --outfile sandbox
# macOS only: re-sign so it runs
codesign --remove-signature sandbox && codesign --force --deep -s - sandbox
install -m 0755 sandbox ~/.local/bin/sandbox   # a PATH directory you own
```

**Dev mode** runs straight from TypeScript without compiling. It picks up
edits each time you restart it:

```bash
cd cli && bun run dev serve
```

Only the host CLI is TypeScript. Inside Linux sandboxes, envd comes from the
`sandbox-base` image, so a CLI change never requires rebuilding the image.

## Cutting a release

A release publishes prebuilt binaries for every platform to GitHub, so
machines can install without compiling.

**Upstream (`circlesac/sandbox`):** run the **Release** workflow
(`workflow_dispatch`) in GitHub Actions. It calculates the version, builds
every platform including Windows, publishes the GitHub release and the `.deb`
packages, and pushes the Docker image.

**A fork, from your machine:** `scripts/release.sh` builds every target with
`scripts/build.sh` (Bun cross-compiles macOS arm64/x64, Linux x64/arm64, and
Windows x64 from one machine) and publishes them with `gh release create`. It
needs `gh` installed and authenticated (`gh auth login`).

```bash
git push                      # the tag is created at the pushed HEAD
scripts/release.sh 27.1.0     # publishes v27.1.0 to the origin remote
```

- `cli/package.json` has no version in source checkouts, so pass one.
- To publish to a different repo, set `SANDBOX_RELEASE_REPO=owner/repo`.
- To build without publishing, run `scripts/build.sh`. The tarballs land in
  `cli/dist/`.
- A release won't overwrite an existing tag, so use a new version each time.

To have the npm package's postinstall download a fork's release, set
`SANDBOX_RELEASE_REPO=owner/repo` when installing.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `✖ Cannot reach the Docker daemon` at startup | Docker isn't running, the endpoint is wrong, or (Windows) TCP isn't enabled | Start Docker. On Windows, enable `tcp://localhost:2375` (see [Prerequisites](#windows-expose-the-docker-tcp-endpoint)), or set `DOCKER_SOCKET`. |
| Same message with "Permission denied" (Linux) | The user can't open `/var/run/docker.sock` | `sudo usermod -aG docker $USER`, then log in again. |
| `13: [internal] HTTP 400` on `commands.run` / `files.*` while create and list work | The client is missing `sandboxUrl` | Set `sandboxUrl` to the same URL as `apiUrl`. |
| `AuthenticationError: Invalid API key format` | The SDK rejects a key that isn't `e2b_` + 40 hex characters | Replace `apiKey` in `~/.sandbox/config.json` with `e2b_` + 40 hex characters (`openssl rand -hex 20`) and restart, or pass `validateApiKey: false`. |
| `Template "base" not found` | No local `sandbox-base:latest` and the pull from GHCR failed | `docker build -t sandbox-base:latest docker/sandbox` |
| `bun install` fails with `HTTP 404` in postinstall | The package version has no published release on that repo | A source checkout skips the download. For a prebuilt install, publish that version first, or set `SANDBOX_RELEASE_REPO`. |
