# Decipher-neural harness

A fork of [pi](https://github.com/badlogic/pi-mono) for one model only: **Decipher-neural**, a local deep-learning
model served by its own engine. Same environment on every run; robust to an engine that restarts.

```bash
npm ci && npm run build
node decipher/decipher.mjs                    # interactive
node decipher/decipher.mjs -p "Why does my loss go NaN at step 400?"
```

**Effort:** one mode, Low: a short thought (at most 1,024 tokens, then the engine closes it and the answer follows).

**Its tools, in half the words:** pi's tool descriptions took 733 of the 1,066 tokens in front of every question, and the
more stood there, the worse the model's simple answers were. `tools` in the config gives each its own short description;
the tools themselves and how their arguments are checked are pi's (`own-tools.ts`).

**Same environment every run:** `decipher/decipher.config.json` is the single pinned config: URL, system prompt, sampling
(temperature 0.6, top_p 0.95, seed 0), context, retries, compaction and the allowed environment variables. Every run
rewrites `~/.decipher-neural/agent/{models,settings}.json` from it, so your own pi settings never leak in; a run set up
otherwise (another config, URL or context) has a folder of its own, so two at once never mix. Only the
allowed environment variables reach the harness and the tools it runs. Built-in providers are not loaded; Decipher-neural
is the only model. It runs offline (no update checks, no model catalogue).

**Retries, up to 100:** 1 s, 2 s ... 10 s (linear), then doubling from 10 s, capped at 5 minutes. They cover dropped
connections, timeouts, 429/5xx/503, empty or malformed replies, and streams cut short. A context-length error is not
retried; compaction handles it.

**Long sessions in a small context:** an answer's limit and the compaction are sized from the context in use. pi keeps a
flat 4,096 tokens from every answer; in an 8,192 context that left answers one token long once a session passed half of
it, and the model then copied its own broken answers (5 of 71 right over 3.6 hours). Here the margin is a sixteenth of a
small window, and compaction starts while a whole answer still fits, keeping a quarter of the window word for word.

**Commands end:** a shell command given no limit stops after 120 seconds (`bashTimeoutSeconds`; the model may ask for
more, for a training run, and is told so when one is stopped). On Windows the prompt also names the folder as Git Bash
does: told only `C:/Users/...`, the model went to `/Users/...`, found nothing and searched the whole disk.

**Its prompt:** Decipher-neural's own, in place of pi's (`systemPrompt` in the config; `--system-prompt` overrides it):
read before editing, change only what was asked, run what you change, stay inside the folder, compute with python. At
effort Low: 23 of 24 chores (pi's prompt: 22 of 24), and 500 tokens shorter.

**Every turn:** a message with two numbers or more ends, as the model reads it, with `turnReminder`: "Compute with python
in the bash tool, not in your head." (never shown, stored or summarized; `DECIPHER_TURN_REMINDER=` turns it off). A small
model follows its own last answers over the system prompt: after one sum done in its head it called python for none of 45
calculations in a session, and got 5 right. With the line it calls python for nearly every one, and got 12 and 8 right in
two such sessions. What is still wrong is the formula, not the sum: check the one it writes.

**The engine:** set `DECIPHER_URL` (default `http://127.0.0.1:55821/v1`). To have the harness start the engine and
restart it whenever it dies, also set `DECIPHER_ENGINE` (the decipher-engine executable), `DECIPHER_MODEL` (.gguf),
`DECIPHER_TOKENIZER` (tokenizer.json) and optionally `DECIPHER_ADAPTER` and `DECIPHER_HEADS` (the prediction heads:
the same text, about 2.7 times as fast on the card). `DECIPHER_DEVICE` (`auto`, the default: the
card when it has room, else the processor; or `gpu`, `cpu`) chooses where it runs; on a computer without an NVIDIA
driver use `cpu`, and a smaller `DECIPHER_CONTEXT` (e.g. 8192: the processor keeps the cache in its own memory).
`DECIPHER_THREADS` limits the processor threads it uses. What it says goes to `~/.decipher-neural/engine.log`. Several
sessions share one engine, each answer in turn: an engine too busy to answer a health check is left alone, and one is
started only when nothing listens on its port (`node decipher/test/busy.mjs` checks both).

**2M context:** set `DECIPHER_SPARSE` to the engine's sparse-attention config (recompute mode). The engine the harness
starts then serves a 2,097,152-token context: every head attends to sinks and a recent window, a few selector heads
summarize every older page, and the pages they pick are read again with the window before the answer. Give the config
a window large enough for a normal conversation (e.g. 128 pages), so only long contexts take the recompute path. As
measured at 2M, the output head then runs on the processor (`DECIPHER_HEAD_CPU=0` keeps it on the card).

**Check it:** `node decipher/test/mock-engine.mjs 55899 retry 6` stands in for an engine that fails six times in
different ways. Run against it with `DECIPHER_CONFIG=decipher/test/test.config.json node decipher/decipher.mjs -p "Run
echo hi with bash."` to see the linear-then-doubling waits, the pinned sampling and a tool call. With the real model:
`node decipher/test/tasks.mjs <out>` gives it 12 small chores, each in a fresh folder and checked exactly (files read,
edited, moved, a bug fixed, a diverging run's config repaired), and `node decipher/test/soak.mjs <problems.jsonl> <out>
<hours> --kill-every 60` runs one session for hours, killing the engine on purpose. Upstream tests that use
pi's built-in providers or the `.pi` folder fail by design in this fork.

MIT, as pi: Copyright (c) 2026 Earendil Inc.; Decipher-neural changes Copyright (c) 2026 the Decipher-neural authors.

---

<p align="center">
  <a href="https://pi.dev">
    <img alt="pi logo" src="https://pi.dev/logo-auto.svg" width="128">
  </a>
</p>
<p align="center">
  <a href="https://discord.com/invite/3cU7Bz4UPx"><img alt="Discord" src="https://img.shields.io/badge/discord-community-5865F2?style=flat-square&logo=discord&logoColor=white" /></a>
  <a href="https://www.npmjs.com/package/@earendil-works/pi-coding-agent"><img alt="npm" src="https://img.shields.io/npm/v/@earendil-works/pi-coding-agent?style=flat-square" /></a>
</p>

> New issues and PRs from new contributors are auto-closed by default. Maintainers review auto-closed issues daily. See [CONTRIBUTING.md](CONTRIBUTING.md).

# Pi

Pi is a minimal, extensible agent harness that you can make your own.

Adapt Pi to your workflows, not the other way around. Customize Pi with [extensions](packages/coding-agent/docs/extensions.md), [skills](packages/coding-agent/docs/skills.md), [prompt templates](packages/coding-agent/docs/prompt-templates.md), and [themes](packages/coding-agent/docs/themes.md). Bundle them as [Pi packages](packages/coding-agent/docs/packages.md) and share via npm or git.

Pi ships with powerful defaults but skips features like sub-agents and plan mode. Ask Pi to build what you want, or install a package that does it your way.

Use Pi [interactively](packages/coding-agent/docs/usage.md), automate it in [print or JSON mode](packages/coding-agent/docs/cli.md), control it over [RPC](packages/coding-agent/docs/rpc.md), or build apps with the [Pi TypeScript SDK](packages/coding-agent/docs/sdk.md). See [OpenClaw](https://github.com/OpenClaw/OpenClaw) for a real-world integration.

## Getting started

Install the command-line interface:

```bash
curl -fsSL https://pi.dev/install.sh | sh
```

On Windows:

```shell
powershell -c "irm https://pi.dev/install.ps1 | iex"
```

The installer pins all dependencies and updates Pi with `pi update`. Alternatively, install directly with npm, which does not pin transitive dependencies:

```bash
npm install -g --ignore-scripts @earendil-works/pi-coding-agent
```

Pi requires Node.js 22.19 or newer. The macOS, Linux, and Windows installers can install it if needed. Pi does not require dependency lifecycle scripts for a normal npm installation.

Start Pi in the directory where you want it to work:

```bash
cd /path/to/project
pi
```

For a built-in AI provider, run `/login` inside Pi to connect a subscription or API key. Then give Pi a task.

See the [documentation](https://pi.dev/docs/latest) for full setup and usage instructions, or [visit pi.dev](https://pi.dev) for demos.

## Run with Nix

```bash
nix run github:earendil-works/pi/stable
```

`stable` points at the latest release. Install it with `nix profile add github:earendil-works/pi/stable` and update with `nix profile upgrade pi`. Use a release tag such as `github:earendil-works/pi/v1.0.0` to pin a version, or `github:earendil-works/pi` for unreleased changes on `main`. Nix builds Pi from source.

Supports ARM64 and x86-64 on Linux and macOS. Use `nix build .` or `nix run .` to build or run your checkout.

Nix builds are offline, so the bundled model data comes from a pi.dev model catalog revision pinned in `nix/model-catalog.json`. At runtime, Pi still overlays newer catalog data from pi.dev as usual. The Nix workflow replaces the pin on `main` when it no longer matches the checkout, for example after a provider is added or gains a new model type. To refresh it by hand:

```bash
npm run update:model-catalog-pin
```

## Packages

This monorepo contains the Pi CLI and its supporting libraries.

| Package | Description |
|---------|-------------|
| **[@earendil-works/chord](packages/chord)** | Object runtime for apps across processes: contracts, documents, a store, links, plugins with hot reload, HTTP, workers, web and terminal clients |
| **[@earendil-works/pi-telemetry](packages/telemetry)** | Vendor-neutral telemetry contracts, reference adapter, conformance tests, and typed schemas |
| **[@earendil-works/pi-ai](packages/ai)** | Unified multi-provider LLM API (OpenAI, Anthropic, Google, etc.) |
| **[@earendil-works/pi-durable](packages/durable)** | Durable conversation, task, and document runtime |
| **[@earendil-works/pi-agent-core](packages/agent)** | Agent runtime with tool calling and state management |
| **[@earendil-works/pi-coding-agent](packages/coding-agent)** | Interactive coding agent CLI |
| **[@earendil-works/pi-tui](packages/tui)** | Terminal UI library with differential rendering |

For Slack/chat automation and workflows see [earendil-works/pi-chat](https://github.com/earendil-works/pi-chat).

## Permissions & Containerization

Pi does not include a built-in permission system for restricting filesystem, process, network, or credential access. By default, it runs with the permissions of the user and process that launched it.

If you need stronger boundaries, containerize or sandbox Pi. See [packages/coding-agent/docs/containerization.md](packages/coding-agent/docs/containerization.md) for three patterns:

- **Gondolin extension**: keep `pi` and provider auth on the host while routing built-in tools and `!` commands into a local Linux micro-VM.
- **Plain Docker**: run the whole `pi` process in a local container for simple isolation.
- **OpenShell**: run the whole `pi` process in a policy-controlled sandbox.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines and [AGENTS.md](AGENTS.md) for project-specific rules (for both humans and agents).  Longer term plans for Pi can also be found in [RFCs](https://rfc.earendil.com/keyword/pi).

## Development

```bash
npm install --ignore-scripts  # Install all dependencies without running lifecycle scripts
npm run build         # Refresh model data, then build all packages
npm run build:offline # Rebuild using existing model data without network access
npm run check         # Lint, format, and type check
./test.sh            # Run tests (skips LLM-dependent tests without API keys)
./pi-test.sh         # Run pi from sources (can be run from any directory)
```

### Using local packages outside the monorepo

Build every public package into one coherent local artifact set:

```bash
npm run pack:packages -- --out .artifacts/pi-packages
```

This refreshes model data before building `pi-ai`. To avoid network access when
model data is already hydrated, pass `--offline-model-data`.

Then configure an external project to consume one package and resolve all of
its Pi dependencies from the same artifact set. npm is the default:

```bash
node scripts/use-local-packages.mjs \
  --manifest .artifacts/pi-packages/manifest.json \
  --consumer ../my-project \
  --package @earendil-works/pi-durable \
  --package @earendil-works/pi-agent-core
cd ../my-project
npm install --ignore-scripts
```

For a pnpm project, point `--consumer` at the workspace root:

```bash
node scripts/use-local-packages.mjs \
  --manifest .artifacts/pi-packages/manifest.json \
  --consumer ../my-project \
  --package @earendil-works/pi-agent-core \
  --package-manager pnpm
cd ../my-project
pnpm install --ignore-scripts
```

Repeat `--package` for each direct dependency. The command updates the
consumer's `package.json` with content-addressed local `file:` references. It
writes transitive overrides to `package.json` for npm or `pnpm-workspace.yaml`
for pnpm. Keep the artifact directory available while installing or updating
the consumer. Re-run both commands after changing Pi source.

## Building standalone binaries from release source

GitHub releases include a versioned source archive covered by the release's `SHA256SUMS` file. Extract it and run the same build script used for the official standalone binaries:

```bash
VERSION="<release-version>"
tar -xzf "pi-${VERSION}-source.tar.gz"
cd "pi-${VERSION}"
./scripts/build-binaries.sh --offline-model-data --platform linux-x64 --out "$PWD/out"
```

The archive includes release model data and native prebuilds. `--offline-model-data` uses that model data without refreshing provider catalogs. The script installs dependencies and builds the executable with its runtime assets; pass `--skip-install` if dependencies are already provided.

## Supply-chain hardening

We treat npm dependency changes as reviewed code changes.

- Direct external dependencies are pinned to exact versions. Internal workspace packages remain version-ranged.
- `.npmrc` sets `save-exact=true` and `min-release-age=2` to avoid same-day dependency releases during npm resolution.
- `package-lock.json` is the dependency ground truth. Pre-commit blocks accidental lockfile commits unless `PI_ALLOW_LOCKFILE_CHANGE=1` is set.
- `npm run check` verifies pinned direct deps, native TypeScript import compatibility, and the generated coding-agent install lock.
- The pi.dev installer installs from `packages/coding-agent/install-lock/`, generated from the root lockfile, to pin transitive deps. The npm package does not pin transitive deps.
- Local release smoke tests and npm publication use the same tarball packer; npm publishes the validated tarballs rather than repacking workspace directories.
- Local release installs, documented npm installs, and `pi update --self` use `--ignore-scripts` where supported.
- CI installs with `npm ci --ignore-scripts`, and a scheduled GitHub workflow runs `npm audit --omit=dev` plus `npm audit signatures --omit=dev`.
- Install lock generation has an explicit allowlist for dependency lifecycle scripts; new lifecycle-script deps fail checks until reviewed.

## Share your OSS coding agent sessions

If you use Pi or other coding agents for open source work, please share your sessions.

Public OSS session data helps improve coding agents with real-world tasks, tool use, failures, and fixes instead of toy benchmarks.

For the full explanation, see [this post on X](https://x.com/badlogicgames/status/2037811643774652911).

To publish sessions, use [`badlogic/pi-share-hf`](https://github.com/badlogic/pi-share-hf). Read its README.md for setup instructions. All you need is a Hugging Face account, the Hugging Face CLI, and `pi-share-hf`.

You can also watch [this video](https://x.com/badlogicgames/status/2041151967695634619), where I show how I publish my `pi-mono` sessions.

I regularly publish my own `pi-mono` work sessions here:

- [badlogicgames/pi-mono on Hugging Face](https://huggingface.co/datasets/badlogicgames/pi-mono)

## License

MIT

### Forks and the Google AI Ultra plan sign-in

pi's Google AI Ultra plan sign-in uses a Google OAuth client that Google approved for pi only (`PI_GOOGLE_AI_ULTRA_CLIENT` in [`packages/coding-agent/src/core/client-identity.ts`](packages/coding-agent/src/core/client-identity.ts)). Forks and other apps built on pi's packages must register their own Google OAuth client and replace pi's. `@earendil-works/pi-ai` ships no client; see "OAuth Providers" in [`packages/ai/README.md`](packages/ai/README.md#oauth-providers).

<p align="center">
  <a href="https://pi.dev">pi.dev</a> domain graciously donated by
  <br /><br />
  <a href="https://exe.dev"><img src="packages/coding-agent/docs/images/exy.png" alt="Exy mascot" width="48" /><br />exe.dev</a>
</p>
