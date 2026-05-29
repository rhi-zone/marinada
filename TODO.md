# TODO

*Open threads from a previous session. Treat as starting context, not instructions — verify relevance before acting.*

## Open

- [ ] **Module-level op declarations** — let modules export named ops that the evaluator dispatches on, so consumers can write `["myOp", arg1, arg2]` directly instead of `["call", "myOp", arg1, arg2]`. **Why:** aspect's effect tuples (`["call", "setKind", "context", "ash"]`) read awkwardly because of the `call` wrapping. **NOT** silent env-op-fallthrough — that creates `with`-style ambiguity (you can't tell at parse time whether `[name, ...]` is a built-in op or an env value). Explicit registration via module exports avoids this. Requires evaluator + JIT changes; investigate how `call.method` already does namespaced dispatch as a reference.

- [ ] **Reactive layer test coverage** — only 12 tests for `compileReactive`. Works for what aspect needs (currently unused) but the reactive code path is the most complex part of the codebase and has the thinnest test coverage. Probably worth expanding when reactive is actually exercised in production.

## Ad-hoc dispatch findings (2026-05-29)

From an ecosystem-wide investigation of ad-hoc dispatch architecture (2026-05-29). The recurring anti-pattern: N parallel dispatch tables keyed on a closed name/enum set where one registry/trait/visitor belongs — strongest tell is DRIFT (parallel tables disagreeing). Each finding names the general mechanism it should have been.

- **F4 — 4 independent `switch(arr[0])` passes over `Expr`, no shared visitor, drifted.** `evaluate.ts:302` `evalGen` (86 cases), `typecheck.ts:1027` `_infer` (134 cases), `typecheck.ts:3387` `walkLin` (9 cases), `jit.ts` (~120 cases), `optimizer.ts` (~17 cases). DRIFT: `cap`/`continuation`/`fn-once` in eval but not `_infer`; 30+ ops (`**`,`?`,`{}`,`call.method`,`linear`,`affine`,array-* …) typed by `_infer` but not executed by `evalGen`; `walkLin` covers only 9 of ~134 ops (rest silently skip linearity). SHOULD BE: one `Expr` fold/visitor interface (one method per op) with default fallthrough so coverage gaps are compile-visible.

- **F5 — two separate analyses in one 4400-line file.** `_infer` (HM inference, `typecheck.ts:1027`) and `walkLin` (linearity/ownership, `typecheck.ts:3387`) are structurally independent (distinct ctx types) but co-located. SHOULD BE: separate files sharing a `walk(expr, visitor)` driver, or thread usage-scope through `_infer`.

## Recent context (May 2026)

- Extracted from `dusklight/packages/marinada` into its own repo
- Aspect (`exo-place/aspect`) and Dusklight both consume via `github:rhi-zone/marinada`
- Depends on `@rhi-zone/rainbow@0.2.0-alpha.1` (npm) for the reactive layer
- Added `__lit` op to the evaluator (it was already in the JIT and optimizer) for explicit string literal quoting in expressions
