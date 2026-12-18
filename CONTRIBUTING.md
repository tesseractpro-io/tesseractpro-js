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

## Pull requests

Use [Conventional Commits](https://www.conventionalcommits.org) for commit messages
(`feat: …`, `fix: …`). Never include API keys, tokens or account data in code, tests, issues or
pull requests.
