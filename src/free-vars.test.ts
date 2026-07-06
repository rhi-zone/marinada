import { describe, it, expect } from "bun:test";
import { freeVariables } from "./free-vars.ts";
import type { Expr } from "./types.ts";

describe("freeVariables", () => {
  it("null literal — no free vars", () => {
    expect(freeVariables(null)).toEqual(new Set());
  });

  it("boolean literal — no free vars", () => {
    expect(freeVariables(true)).toEqual(new Set());
    expect(freeVariables(false)).toEqual(new Set());
  });

  it("number literal — no free vars", () => {
    expect(freeVariables(42)).toEqual(new Set());
    expect(freeVariables(3.14)).toEqual(new Set());
  });

  it("string atom — one free var", () => {
    expect(freeVariables(["var", "x"])).toEqual(new Set(["x"]));
  });

  it("application with free vars", () => {
    expect(freeVariables(["+", ["var", "a"], ["var", "b"]])).toEqual(new Set(["a", "b"]));
  });

  it("fn binding — params not free in body", () => {
    // ["fn", ["x", "y"], ["+", "x", "z"]]
    // x and y are bound; z is free
    const expr: Expr = ["fn", ["x", "y"], ["+", ["var", "x"], ["var", "z"]]];
    expect(freeVariables(expr)).toEqual(new Set(["z"]));
  });

  it("fn binding — no free vars when body only uses params", () => {
    const expr: Expr = ["fn", ["x"], ["+", ["var", "x"], 1]];
    expect(freeVariables(expr)).toEqual(new Set());
  });

  it("let binding — name not free in body", () => {
    // ["let", [["x", "a"]], ["+", "x", "b"]]
    // a is free (binding expr in outer scope), x is bound, b is free
    const expr: Expr = ["let", [["x", ["var", "a"]]], ["+", ["var", "x"], ["var", "b"]]];
    expect(freeVariables(expr)).toEqual(new Set(["a", "b"]));
  });

  it("let binding — binding exprs evaluated in outer scope", () => {
    // x is bound in body but NOT in binding expr for y
    const expr: Expr = [
      "let",
      [
        ["x", ["var", "outer"]],
        ["y", ["var", "x"]],
      ],
      ["+", ["var", "x"], ["var", "y"]],
    ];
    // "outer" is free, "x" in ["y", "x"] is free (not yet bound), x and y in body are bound
    expect(freeVariables(expr)).toEqual(new Set(["outer", "x"]));
  });

  it("letrec — names bound in both binding exprs and body", () => {
    // ["letrec", [["f", ["fn", ["x"], ["call", "f", "x"]]], ["g", "f"]], ["call", "f", "g"]]
    // f and g are bound everywhere; x is bound inside fn
    const expr: Expr = [
      "letrec",
      [
        ["f", ["fn", ["x"], ["call", ["var", "f"], ["var", "x"]]]],
        ["g", ["var", "f"]],
      ],
      ["call", ["var", "f"], ["var", "g"]],
    ];
    expect(freeVariables(expr)).toEqual(new Set());
  });

  it("letrec — free vars from binding exprs that are not letrec-bound", () => {
    const expr: Expr = ["letrec", [["x", ["var", "outer"]]], ["var", "x"]];
    expect(freeVariables(expr)).toEqual(new Set(["outer"]));
  });

  it("match — field bindings not free in clause body", () => {
    // ["match", "val", [["Some", "v"], ["+", "v", 1]], [["None"], 0]]
    const expr: Expr = [
      "match",
      ["var", "val"],
      [
        ["Some", "v"],
        ["+", ["var", "v"], ["var", "extra"]],
      ],
      [["None"], 0],
    ];
    // val is free (scrutinee), v is bound in first clause, extra is free, no bindings in None
    expect(freeVariables(expr)).toEqual(new Set(["val", "extra"]));
  });

  it("match — scrutinee free vars collected", () => {
    const expr: Expr = [
      "match",
      ["var", "x"],
      [
        ["Tag", "a"],
        ["var", "a"],
      ],
    ];
    expect(freeVariables(expr)).toEqual(new Set(["x"]));
  });

  it("nested fn — inner binding shadows outer free", () => {
    // outer x is free, inner fn binds x again — inner x refs should not leak
    const expr: Expr = ["+", ["var", "x"], ["fn", ["x"], ["+", ["var", "x"], 1]]];
    expect(freeVariables(expr)).toEqual(new Set(["x"]));
  });

  it("shadowing: fn param shadows outer free var", () => {
    // x appears free at top level; inside fn, x is bound
    const expr: Expr = ["fn", ["x"], ["var", "x"]];
    expect(freeVariables(expr)).toEqual(new Set());
  });

  it("free var inside fn body — fn params not counted as outer free vars", () => {
    // The fn introduces x; z is free in the body. Neither x nor z should appear
    // as free in the outer call unless they are also used outside the fn.
    const outer: Expr = ["call", ["fn", ["x"], ["+", ["var", "x"], ["var", "z"]]], ["var", "arg"]];
    // outer free: z (inside fn body), arg (call argument)
    expect(freeVariables(outer)).toEqual(new Set(["z", "arg"]));
  });

  it("complex nesting: let inside fn", () => {
    const expr: Expr = [
      "fn",
      ["a"],
      ["let", [["b", ["var", "a"]]], ["+", ["var", "b"], ["var", "c"]]],
    ];
    // a bound by fn, b bound by let (using a), c is free
    expect(freeVariables(expr)).toEqual(new Set(["c"]));
  });

  it("empty array — no free vars", () => {
    expect(freeVariables([])).toEqual(new Set());
  });

  it("perform op — recurse into args, op string and effect tag not vars", () => {
    const expr: Expr = ["perform", "Eff", ["var", "x"]];
    // "perform" is the op — not a variable
    // "Eff" is the first arg (effect tag literal) — not a variable
    // ["var", "x"] is the second arg — a free variable reference
    expect(freeVariables(expr)).toEqual(new Set(["x"]));
  });

  it("handle op — recurse into all args, op string not a var", () => {
    // ["handle", body, clause..., return-clause]
    const expr: Expr = [
      "handle",
      ["perform", "Id", ["var", "x"]],
      [
        ["Id", "v", "k"],
        ["call", ["var", "k"], ["var", "v"]],
      ],
      [
        ["return", "r"],
        ["var", "r"],
      ],
    ];
    // "handle" is the op — not a variable
    // All args are recursed into as plain subexpressions (no binding semantics)
    // body args: "Id" and "x" are free
    // clause [["Id","v","k"], ["call","k","v"]] is a nested array — recursed
    const free = freeVariables(expr);
    // "x" is free (payload in perform)
    expect(free.has("x")).toBe(true);
  });
});
