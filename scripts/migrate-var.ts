// Form-aware codemod: migrate marinada test programs to the new reference syntax.
//
// New semantics: a bare JSON string in ARGUMENT position is a string LITERAL.
// A variable reference is the explicit op ["var", name]. This codemod rewrites
// every OLD bare-string variable-USE in an expression position into ["var", s],
// while leaving STRUCTURAL bare strings (op heads, binder names, record keys,
// pattern binders, type/method/effect-tag names, __lit contents) untouched.
//
// It parses each file with the TypeScript compiler API, walks recognized Expr
// roots per the grammar, collects source ranges of expression-position string
// literals, and applies text splices end-to-start so all other formatting and
// comments are preserved.
//
// NOTE: the key/path slot (arg[2]) of get/set/record-get/record-set/record-del/
// record-has/get-in/set-in is left STRUCTURAL by this codemod. Dynamic-key tests
// (where the key is held in an env variable) are hand-migrated separately.

import * as ts from "typescript";
import { readFileSync, writeFileSync } from "node:fs";

// Entry functions and the argument indices that are Expr roots.
const EXPR_ENTRIES: Record<string, number[]> = {
  evaluate: [0],
  typecheck: [0],
  compile: [0],
  compileToSource: [0],
  compileEffectful: [0],
  compileReactive: [0],
  freeVariables: [0],
  buildTypeInfo: [0],
  optimize: [0],
  tco: [0],
  recognizeLoopPatterns: [0],
  fuseLoops: [0],
  inlineSmallFunctions: [0],
  run: [0],
  evalOk: [0],
  evalErr: [0],
  stdModule: [1],
  callStd: [1, 2, 3, 4, 5, 6, 7, 8],
};
// Entry functions whose arg[0] is a Module.
const MODULE_ENTRIES = new Set(["evaluateModule", "evaluateModuleAsync", "typecheckModule"]);

// Ops whose arg[2] (key/path) is structural and must stay bare.
const KEY_SLOT_OPS = new Set([
  "get",
  "set",
  "record-get",
  "record-set",
  "record-del",
  "record-has",
  "get-in",
  "set-in",
]);

function isUpperCase(op: string): boolean {
  const c = op[0];
  return c !== undefined && c >= "A" && c <= "Z";
}

// All recognized Marinada op heads (from evaluate/typecheck/jit switches). Used
// as a call-detection guard so data arrays whose first element is a string
// (e.g. an expected Value ["a","b"]) are not mistaken for calls.
const KNOWN_OPS = new Set<string>(
  "!= !== % & && * ** + - / < << <= == === > >= >> >>> ? ?? ^ {} | || abs affine and array array-concat array-every array-filter array-find array-flat-map array-get array-includes array-index-of array-len array-map array-pop array-push array-reduce array-reverse array-slice array-some array-sort arrow as assign assign-stmt binary bit-and bit-not bit-or bit-shl bit-shr bit-ushr bit-xor block bool boolean break bytes call call.method cap ceil clamp concat cond continuation __continue continue count do exp expr filter float float->int floor fn fn-once get get-in handle id idx if if-stmt iife int int->float is keys let letrec linear __lit lit log log10 log2 __loop map match max member merge min named __native new not null number object or parse-float parse-int parse-number perform pow record record-del record-get record-has record-keys record-merge record-set record-vals reduce return round row scheme seq set set-in sign slice sqrt str-cmp str-concat str-contains str-ends-with str-get str-index string str-len str-lower str-replace str-slice str-split str-starts-with str-trim str-upper throw to-float to-int to-string type-of unary unknown untyped vals var variant while yield yield-star".split(
    " ",
  ),
);

type Splice = { start: number; end: number };

function migrateFile(path: string): { changed: number } {
  const text = readFileSync(path, "utf8");
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const wraps: Splice[] = [];

  // Wrap a StringLiteral node: "s" -> ["var", "s"]
  function wrap(node: ts.StringLiteral): void {
    wraps.push({ start: node.getStart(sf), end: node.getEnd() });
  }

  // Walk an expression-position node.
  function walkExpr(node: ts.Expression): void {
    // Unwrap `as`/`satisfies`/parenthesized wrappers (e.g. `[...] as unknown as Expr`).
    while (
      ts.isAsExpression(node) ||
      ts.isParenthesizedExpression(node) ||
      ts.isSatisfiesExpression(node)
    ) {
      node = node.expression;
    }
    if (ts.isStringLiteral(node)) {
      wrap(node);
      return;
    }
    if (ts.isArrayLiteralExpression(node)) {
      walkArray(node);
      return;
    }
    // Identifiers, numeric/keyword literals, member access, calls, objects,
    // template/other: not a bare-string ref, nothing to do here.
  }

  function opNameOf(node: ts.ArrayLiteralExpression): string | null {
    const first = node.elements[0];
    if (first !== undefined && ts.isStringLiteral(first)) return first.text;
    return null;
  }

  function walkArray(node: ts.ArrayLiteralExpression): void {
    const els = node.elements;
    if (els.length === 0) return;
    const op = opNameOf(node);
    if (op === null) {
      // First element is not a string literal: not a Marinada call head.
      // Could be a data array (Value) or a computed head — leave entirely.
      return;
    }
    if (!KNOWN_OPS.has(op) && !isUpperCase(op)) {
      // Not a recognized op or constructor: treat as a data array, not a call.
      return;
    }
    if (op === "__lit") return; // leave the literal node untouched
    if (op === "var") return; // already migrated
    if (isUpperCase(op)) {
      // DU constructor: fields are expressions.
      for (let i = 1; i < els.length; i++) walkExpr(els[i] as ts.Expression);
      return;
    }
    switch (op) {
      case "fn":
      case "fn-once":
        // els[1] params structural; els[2] body expr.
        if (els[2] !== undefined) walkExpr(els[2] as ts.Expression);
        return;
      case "let":
      case "letrec": {
        // els[1] bindings [[name, valexpr], ...]; els[2] body expr.
        const bindings = els[1];
        if (bindings !== undefined && ts.isArrayLiteralExpression(bindings)) {
          for (const b of bindings.elements) {
            if (ts.isArrayLiteralExpression(b) && b.elements.length === 2) {
              walkExpr(b.elements[1] as ts.Expression);
            }
          }
        }
        if (els[2] !== undefined) walkExpr(els[2] as ts.Expression);
        return;
      }
      case "match": {
        // els[1] scrutinee expr; els[2..] clauses [pattern, body].
        if (els[1] !== undefined) walkExpr(els[1] as ts.Expression);
        for (let i = 2; i < els.length; i++) walkClauseBody(els[i]);
        return;
      }
      case "handle": {
        // els[1] body expr; els[2..] clauses [pattern, body].
        if (els[1] !== undefined) walkExpr(els[1] as ts.Expression);
        for (let i = 2; i < els.length; i++) walkClauseBody(els[i]);
        return;
      }
      case "cond": {
        // clauses [test, body]; test "else" stays bare.
        for (let i = 1; i < els.length; i++) {
          const clause = els[i];
          if (
            clause !== undefined &&
            ts.isArrayLiteralExpression(clause) &&
            clause.elements.length === 2
          ) {
            const test = clause.elements[0] as ts.Expression;
            if (!(ts.isStringLiteral(test) && test.text === "else")) walkExpr(test);
            walkExpr(clause.elements[1] as ts.Expression);
          }
        }
        return;
      }
      case "perform":
        // els[1] effect tag bare; els[2] payload expr.
        if (els[2] !== undefined) walkExpr(els[2] as ts.Expression);
        return;
      case "is":
      case "as":
        // els[1] type name bare; els[2] value expr.
        if (els[2] !== undefined) walkExpr(els[2] as ts.Expression);
        return;
      case "call.method":
        // els[1] cap expr; els[2] method name bare; els[3..] args expr.
        if (els[1] !== undefined) walkExpr(els[1] as ts.Expression);
        for (let i = 3; i < els.length; i++) walkExpr(els[i] as ts.Expression);
        return;
      case "__native":
        // els[1] native name bare; els[2..] args expr.
        for (let i = 2; i < els.length; i++) walkExpr(els[i] as ts.Expression);
        return;
      case "__loop":
        // els[1] params bare; els[2] initArgs (each expr); els[3] body expr.
        {
          const init = els[2];
          if (init !== undefined && ts.isArrayLiteralExpression(init)) {
            for (const a of init.elements) walkExpr(a as ts.Expression);
          }
          if (els[3] !== undefined) walkExpr(els[3] as ts.Expression);
        }
        return;
      case "record":
      case "{}": {
        // entries [key, value]; key structural, value expr.
        for (let i = 1; i < els.length; i++) {
          const entry = els[i];
          if (
            entry !== undefined &&
            ts.isArrayLiteralExpression(entry) &&
            entry.elements.length === 2
          ) {
            walkExpr(entry.elements[1] as ts.Expression);
          }
        }
        return;
      }
      default:
        if (KEY_SLOT_OPS.has(op)) {
          // els[1] container expr; els[2] key/path STRUCTURAL (leave); els[3..] value expr.
          if (els[1] !== undefined) walkExpr(els[1] as ts.Expression);
          for (let i = 3; i < els.length; i++) walkExpr(els[i] as ts.Expression);
          return;
        }
        // Generic op: all args are expressions.
        for (let i = 1; i < els.length; i++) walkExpr(els[i] as ts.Expression);
        return;
    }
  }

  // A match/handle clause is [pattern, body]; recurse body only.
  function walkClauseBody(clause: ts.Expression | undefined): void {
    if (
      clause !== undefined &&
      ts.isArrayLiteralExpression(clause) &&
      clause.elements.length === 2
    ) {
      walkExpr(clause.elements[1] as ts.Expression);
    }
  }

  // Walk a Module object literal: .main (Expr) and .types[].destructor (Expr).
  function walkModule(node: ts.Expression): void {
    if (!ts.isObjectLiteralExpression(node)) return;
    for (const prop of node.properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      const name = prop.name;
      const key = ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : null;
      if (key === "main") {
        walkExpr(prop.initializer);
      } else if (key === "types") {
        const arr = prop.initializer;
        if (ts.isArrayLiteralExpression(arr)) {
          for (const td of arr.elements) {
            if (ts.isObjectLiteralExpression(td)) {
              for (const tprop of td.properties) {
                if (
                  ts.isPropertyAssignment(tprop) &&
                  (ts.isIdentifier(tprop.name) || ts.isStringLiteral(tprop.name)) &&
                  tprop.name.text === "destructor"
                ) {
                  walkExpr(tprop.initializer);
                }
              }
            }
          }
        }
      }
    }
  }

  // Root detection: collect (node, kind) roots, then walk. Track claimed ranges
  // so nested arrays reached via recursion are not re-walked independently.
  const exprRoots: ts.Expression[] = [];
  const moduleRoots: ts.Expression[] = [];

  function typeText(t: ts.TypeNode | undefined): string {
    return t === undefined ? "" : t.getText(sf).replace(/\s+/g, "");
  }

  function visit(node: ts.Node): void {
    // Typed variable declarations.
    if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
      const tt = typeText(node.type);
      if (tt === "Expr" || tt === "Expr[]" || tt === "Array<Expr>") {
        if (tt === "Expr") exprRoots.push(node.initializer);
        else if (ts.isArrayLiteralExpression(node.initializer)) {
          for (const e of node.initializer.elements) exprRoots.push(e as ts.Expression);
        }
      } else if (tt === "Module") {
        moduleRoots.push(node.initializer);
      } else if (ts.isArrayLiteralExpression(node.initializer)) {
        // Untyped array-literal declaration: treat as an Expr root. The known-op
        // guard skips non-call data arrays; the claim logic avoids double-walks.
        exprRoots.push(node.initializer);
      }
    }
    // as Expr / as Module.
    if (ts.isAsExpression(node)) {
      const tt = typeText(node.type);
      if (tt === "Expr") exprRoots.push(node.expression);
      else if (tt === "Module") moduleRoots.push(node.expression);
    }
    // Entry-function calls.
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const fname = ts.isIdentifier(callee) ? callee.text : null;
      if (fname !== null) {
        const idxs = EXPR_ENTRIES[fname];
        if (idxs !== undefined) {
          for (const i of idxs) {
            const a = node.arguments[i];
            if (a !== undefined) exprRoots.push(a);
          }
        }
        if (MODULE_ENTRIES.has(fname)) {
          const a = node.arguments[0];
          if (a !== undefined) moduleRoots.push(a);
        }
      }
    }
    // Object property named "expr" (case arrays etc.).
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      node.name.text === "expr"
    ) {
      exprRoots.push(node.initializer);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  // De-dup: process outermost-first; skip roots inside an already-claimed
  // (successfully-walked-as-call) range.
  const claimed: Array<[number, number]> = [];
  function inClaimed(pos: number): boolean {
    for (const [s, e] of claimed) if (pos >= s && pos < e) return true;
    return false;
  }
  function processRoot(node: ts.Expression, module: boolean): void {
    const start = node.getStart(sf);
    if (inClaimed(start)) return;
    // Unwrap as/satisfies/parenthesized wrappers to reach the literal.
    while (
      ts.isAsExpression(node) ||
      ts.isParenthesizedExpression(node) ||
      ts.isSatisfiesExpression(node)
    ) {
      node = node.expression;
    }
    // Only claim if this node is a Marinada expr we actually recurse into
    // (string literal, or array with string head, or a module object).
    let claims = false;
    if (module) {
      claims = ts.isObjectLiteralExpression(node);
      walkModule(node);
    } else if (ts.isStringLiteral(node)) {
      claims = true;
      walkExpr(node);
    } else if (ts.isArrayLiteralExpression(node)) {
      claims = opNameOf(node) !== null;
      walkExpr(node);
    }
    if (claims) claimed.push([start, node.getEnd()]);
  }

  const allRoots: Array<{ node: ts.Expression; module: boolean }> = [
    ...moduleRoots.map((n) => ({ node: n, module: true })),
    ...exprRoots.map((n) => ({ node: n, module: false })),
  ];
  allRoots.sort((a, b) => {
    const sa = a.node.getStart(sf);
    const sb = b.node.getStart(sf);
    if (sa !== sb) return sa - sb;
    return b.node.getEnd() - a.node.getEnd();
  });
  for (const r of allRoots) processRoot(r.node, r.module);

  // Apply splices end-to-start.
  const uniq = new Map<string, Splice>();
  for (const w of wraps) uniq.set(`${w.start}:${w.end}`, w);
  const sorted = [...uniq.values()].sort((a, b) => b.start - a.start);
  let out = text;
  for (const w of sorted) {
    const lit = out.slice(w.start, w.end); // includes quotes, e.g. "x"
    out = out.slice(0, w.start) + `["var", ${lit}]` + out.slice(w.end);
  }
  if (out !== text) writeFileSync(path, out, "utf8");
  return { changed: sorted.length };
}

const files = process.argv.slice(2);
let total = 0;
for (const f of files) {
  const { changed } = migrateFile(f);
  console.log(`${f}: ${changed} wraps`);
  total += changed;
}
console.log(`TOTAL: ${total} wraps across ${files.length} files`);
