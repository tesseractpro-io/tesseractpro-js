# Contributing

Thanks for helping improve the Tesseract Pro TypeScript client.

## Setup

Node 20 or later and pnpm:

```sh
pnpm install
pnpm test && pnpm typecheck && pnpm lint
```

`pnpm test:runtimes` builds the package and runs it on Node, Bun and Deno (each must be
installed).

## Generated code

`src/generated/` is generated from the contract in `spec/` by `pnpm generate`. Do not edit it by
hand: change the generator (`scripts/generate.mjs`) or the spec, then regenerate and commit the
result.

The files in `spec/` are copies of the API contract, made by
`pnpm sync-spec <path to a checkout of the contract>`; `spec/VERSION` records the source. Do not
edit them by hand either. When the contract gains an operation or a channel, the tests fail until
the library has a method for it.

## Tests

- `test/operations.test.ts` calls every operation of the spec against the mock server, which
  checks each request and response against `spec/openapi.yaml` and answers with the contract's
  example of the response.
- `test/contract.test.ts` checks that the contract has an example for every operation, message
  and schema, validates those examples and the extra cases in `spec/fixtures/` against both
  documents, and checks the realtime event types against `spec/asyncapi.yaml`.
- Test payloads come from the contract's examples (`fixtures()` in `test/support/spec.ts`).
  `spec/fixtures/` holds only cases the examples do not show, such as null fields.
- `test/examples.test.ts` runs the REST examples against the mock server and checks their output
  against the README.
- `test/realtime.test.ts` runs the realtime client against a local Centrifugo stand-in.

New behaviour comes with a test. Keep tests deterministic and free of real API keys.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request, with no secrets: lint and format
(Biome), the type check of the library and the examples, a check that `pnpm generate` changes
nothing, the tests on Node 20, 22 and 24, the built package on Node, Bun and Deno
(`test/runtime/smoke.mjs`), and the contents of the package tarball.

`.github/workflows/spec-sync.yml` runs daily and on demand. It fetches the published contract
(`https://api.tesseractpro.io/v1/openapi.yaml` and `asyncapi.yaml`) and, when it differs from
`spec/`, opens a pull request that updates `spec/` and `src/generated/`. A pull request opened by
a workflow does not start CI on its own: close and reopen it to run the checks.

## Releases

Releases are made by [release-please](https://github.com/googleapis/release-please)
(`.github/workflows/release.yml`). It keeps a release pull request open on `main` with the next
version and the changelog, built from the Conventional Commit messages. Merging that pull request
tags `vX.Y.Z`, creates the GitHub release and attaches the `npm pack` tarball to it, which can be
installed directly or with `npm install github:tesseractpro-io/tesseractpro-js#vX.Y.Z`.

Publishing to npm is disabled. The `publish` job runs only when the repository variable
`NPM_PUBLISH` is `true`; it uses npm trusted publishing with provenance, so no registry token is
stored.

## Pull requests

Use [Conventional Commits](https://www.conventionalcommits.org) for commit messages
(`feat: …`, `fix: …`). Never include API keys, tokens or account data in code, tests, issues or
pull requests.
