# Multi-machine AI team workflow

The four agents can run on different machines and can use different coding AI products. Git is the coordination layer: each agent owns one branch, pushes commits to the shared remote, and reports a commit hash. Worktrees are only a convenience when several agents share one machine.

## Shared remote

Use the existing private GitHub repository:

`https://github.com/walkermejames-commits/voiceclone.git`

Every machine needs Git, repository access, and its own clone. Do not share a live working directory over SMB, OneDrive, or Dropbox. Share commits through the Git remote.

## Machine assignments

| Agent | Branch | Brief |
| --- | --- | --- |
| Architecture | `ai/voice-gateway-contract` | `docs/agent-packages/01-architecture.md` |
| Python gateway | `ai/python-voice-gateway` | `docs/agent-packages/02-python-gateway.md` |
| Next.js client | `ai/next-gateway-client` | `docs/agent-packages/03-next-client.md` |
| QA contracts | `ai/contract-tests` | `docs/agent-packages/04-qa-contracts.md` |

Clone once per machine, then switch to the assigned branch:

```powershell
git clone https://github.com/walkermejames-commits/voiceclone.git
Set-Location voiceclone
git switch <assigned-branch>
git pull --ff-only
```

Tell the coding AI to read its assigned brief completely and work only in that checkout.

## Agent rules

1. Pull the assigned branch before starting.
2. Never commit secrets, `.env.local`, uploaded voices, generated audio, model weights, or project data.
3. Never push directly to `main`.
4. Work only inside the ownership boundaries in the assigned brief.
5. Commit coherent changes and push only the assigned branch.
6. Report the branch, commit hash, files changed, checks run, failures, and contract questions.
7. Do not merge another agent's branch from an agent machine.
8. Architecture owns public contract decisions; implementation agents raise deviations instead of silently changing the wire format.

## Coordination order

1. Architecture publishes the OpenAPI and ADR commit first.
2. Python and Next.js agents reconcile their schemas with that contract.
3. QA updates expected schemas and executes black-box checks.
4. An integration owner reviews all four branches and merges through pull requests or cherry-picks into a dedicated integration branch.
5. The full verification suite runs before integration reaches `main`.

Suggested integration branch:

```powershell
git switch main
git pull --ff-only
git switch -c integration/voice-gateway-sprint-0
```

Prefer GitHub pull requests when possible because they preserve review discussion and per-branch checks.

## Large files and models

Do not use Git for model weights, uploaded reference voices, generated WAV files, or evaluation corpora. Keep those in ignored local directories or a separately permissioned artifact store. Only synthetic, compact test fixtures may be committed.

## Secrets and network exposure

Each machine keeps its own local environment file. Gateway tokens must remain server-side. The Python service binds to loopback by default; exposing inference to the LAN requires authentication, a strict origin/host allowlist, firewall rules, upload limits, and an explicit trusted-network decision.

## Handoff format

Each agent finishes with:

```text
Branch:
Commit:
Objective completed:
Files changed:
Checks passed:
Checks failed or blocked:
Contract deviations:
Security or consent concerns:
Recommended integration order:
```
