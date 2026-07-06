# Bare arg-string is a literal; `["var", name]` is the reference

Status: Accepted (owner-approved, breaking change)
Date: 2026-07

## Context

Marinada expressions are JSON arrays `[op, arg1, ...]`. Historically a **bare
JSON string in argument position was an implicit variable reference** (an env
lookup; unbound => `UNDEFINED_VAR`), and a string *literal* had to be written
`["__lit", "s"]`.

This had two problems:

1. **String data was second-class.** Every literal string — the common case in a
   data/config language — required the `__lit` wrapper, while the rarer case
   (variable reference) got the bare, cheap syntax. Backwards from how the
   language is actually used.
2. **Checker/evaluator drift.** The evaluator treated a bare key slot
   (`["get", rec, "name"]`) as a variable lookup, while the type checker treated
   the same bare key as a literal field name for row-constraint purposes. The two
   passes disagreed about what a bare string *means*.

## Decision

Invert the convention:

1. **A bare JSON string in argument position is a string literal** —
   unconditionally and value-independently. It evaluates to itself; the type
   checker types it as `string`.
2. **A variable reference is the explicit op `["var", name]`** (new op, arity 1).
   Its single argument is a bare string name read **raw** (not evaluated). Unbound
   => the existing `UNDEFINED_VAR` error (now triggered by `var`, not by bare
   strings).
3. **`__lit` is retired for authors but kept internally.** It remains (a) the
   optimizer's internal constant-fold node — the optimizer still *emits*
   `["__lit", v]` — and (b) a deprecated compatibility alias: `["__lit", s]` still
   evaluates / typechecks / compiles / optimizes as the literal `s`. Existing
   `__lit` nodes are not migrated.
4. **Structural slots stay bare.** Op heads, DU-constructor tags, binder names
   (`fn`/`fn-once` params, `let`/`letrec` binding names, `match`/`handle` pattern
   tags and binders), record keys in `["record", [k, v], ...]`, `is`/`as` type
   names, `perform` effect tags, `call.method` method names, `__native` names,
   and `cond`'s `"else"` sentinel are all still bare strings — they were never
   value expressions.

Because the evaluator already evaluates every non-structural arg position
(including record/field key slots and get-in/set-in path slots), inverting the
bare-string leaf makes a bare key evaluate to its own literal string, and dynamic
keys are preserved by writing `["var", k]`. No per-op literal-slot registry is
needed, and the checker/evaluator drift disappears — both now treat a bare key as
a literal.

## Rationale

- **Plain JSON, value-independent, no custom lexer.** The meaning of a token is
  determined by its *structure* (`"s"` vs `["var", "s"]`), never by inspecting the
  string's contents.
- **Matches prior art.** JSONLogic uses `{"var": x}`; CloudFormation uses
  `{"Ref": ...}`. A dedicated reference marker in otherwise-plain JSON is the
  established pattern.
- **Ratifies the written spec.** The spec already stated "a bare string outside
  the op position is a string literal." This change makes that line fully true.
- **Kills the unbound-key drift** described above.

A full decorrelated design exploration with adversarial synthesis backed this
owner decision.

### Honest cost

Reference-heavy code is more verbose: `["+", "x", "y"]` becomes
`["+", ["var", "x"], ["var", "y"]]`. In a language whose bodies are mostly
variable arithmetic this is a real ergonomic tax. It was accepted because
value-independent structural meaning and the elimination of the `__lit` tax on
string *data* outweigh the added keystrokes on references.

## Rejected alternatives

- **(a) Bare = reference, literal marked by an in-string sigil** (e.g. `'x` or
  `"$x"`). Rejected: the meaning of a string becomes value-dependent (a leading
  `'`/`$` changes semantics), which creates escaping hazards for real data, is
  invisible to JSON tooling, and has no plain-JSON prior art.
- **(b) Position/type-directed with no marker at all** (infer literal-vs-ref from
  the slot and the inferred type). Rejected: incomplete — a string in a genuine
  *expression* slot whose value is legitimately string *data* is still ambiguous
  (is it a ref or the datum?), so no purely positional rule can disambiguate.

## Deferred / notes

- **Dynamic member access** now always goes through `["var", k]`, since a bare key
  is a literal. This is the intended, explicit way to express a computed key.
- **`call` callees** are expressions: recursive/self calls and std-function calls
  are written `["call", ["var", name], ...]`. The optimizer's TCO and inlining
  passes, and the JIT's continuation-call fast path, recognize the callee as
  `["var", name]` rather than a bare string.
- No soft-compat for bare strings was provided (a bare string cannot mean both).
  Marinada's own test programs and `lib:std` were migrated form-awarely; consuming
  repos must migrate their authored marinada.
