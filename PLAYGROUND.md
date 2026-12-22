# SBPL playground

Use Node.js 24 and npm. The checkout includes a matching Wasm interpreter and standard library. The editor imports examples from the pinned submodule at build time.

```sh
git clone --recurse-submodules https://github.com/omyyys/hssbpl-playground.git
cd hssbpl-playground
npm ci
npm run dev
```

Open http://localhost:5173/hssbpl-playground/ and choose **Run** or press Ctrl+Enter (Cmd+Enter on macOS). The source draft stays in local storage. Reloading never starts a program.

## Verify and preview

```sh
npm run typecheck
npx playwright install --with-deps --only-shell chromium
npm test
npm run preview
```

The test command builds the production site and launches a temporary preview for Playwright. For a standalone build use `npm run build`. Browse the manual preview at http://localhost:4173/hssbpl-playground/.

## Optional interpreter update

Restore the recorded revision in an existing checkout with `git submodule update --init --recursive`. To advance it deliberately, use a clean submodule and replace REVISION with a reviewed commit hash.

```sh
git -C hssbpl fetch origin
git -C hssbpl checkout --detach REVISION
```

With `wasm32-wasi-ghc`, Wasmtime and Python 3 on PATH, rebuild and verify both artifacts together.

```sh
bash build-wasm.sh
python3 tests/check_wasm.py
git -C hssbpl status --short
npm test
git add hssbpl public/sbpl.wasm public/std
```

The build applies `wasm/portable.patch` in a disposable directory. Check for upstream fixes to address handling, include paths and EOF handling before updating. Retire corresponding hunks after verification. Review the staged library for stale modules if upstream renamed or removed files.

## Browser runtime

Each run gets new in-memory files, descriptors and a Wasm instance. Stdin, stdout, stderr, guest heap, time and exit are available. File opening, sleep and process syscalls return `-ENOSYS` (−38). Source and stdin are each limited to 256 KiB of UTF-8. Combined output is capped at 1 MiB. Invalid UTF-8 displays as replacement characters. Startup allows 30 seconds and execution allows 5 seconds. The interpreter retains its 10 million step and 1,024 call-depth limits. There is no separate browser memory cap.

## GitHub Pages

1. Open [Settings → Pages](https://github.com/omyyys/hssbpl-playground/settings/pages). Under **Build and deployment → Source**, select **GitHub Actions**. The repository already contains the workflow.
2. Commit the playground files, including the pinned submodule, `public/sbpl.wasm`, `public/std/` and `.github/workflows/pages.yml`. Push to the default branch with `git push origin main`.
3. Follow [Verify and deploy playground](https://github.com/omyyys/hssbpl-playground/actions/workflows/pages.yml) until both jobs pass.
4. Open [the playground](https://omyyys.github.io/hssbpl-playground/), select **Square** and click **Run**. Expect `25` and exit code 0.

The workflow verifies pushes and pull requests. Only a successful push to the default branch uploads and deploys the tested `dist/` through the `github-pages` environment. Vite uses `/hssbpl-playground/` as the site base. Leave `dist/` out of Git.

## Notes on the pinned compiler

The upstream README still describes 23 cases and a removed `test.py` script. The pin uses pytest and provides 60 output fixtures plus 15 diagnostics. Its hello-world example is under `tests/native/`.

For input without a trailing newline, use the byte count from `fread` as in **Echo input**. The pinned `gets` helper unconditionally replaces the last byte and can write before the buffer at EOF. The portable fix only changes `drain_stdin_line`.

Two upstream differences are worth keeping in mind. Declaration counts use Haskell `div` (round toward negative infinity), while runtime integer division truncates toward zero. The typechecker also allows a `let` to replace a same-scope `var` binding that the native generator rejects in `genLetBinding`. The playground uses the interpreter unchanged in both cases.
