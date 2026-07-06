import type { Expr, Module } from "./types.ts";

export type StdBinding = {
  name: string;
  expr: Expr;
};

/**
 * lib:std standard library bindings.
 * Defined as ordinary Marinada expressions — no special compiler knowledge.
 * Loaded by the module resolver the same way as any other lib: module.
 */
export const STD_BINDINGS: StdBinding[] = [
  // --- Function combinators ---
  { name: "identity", expr: ["fn", ["x"], ["var", "x"]] },
  {
    name: "compose",
    expr: [
      "fn",
      ["f", "g"],
      ["fn", ["x"], ["call", ["var", "f"], ["call", ["var", "g"], ["var", "x"]]]],
    ],
  },
  { name: "const", expr: ["fn", ["x"], ["fn", ["_"], ["var", "x"]]] },
  {
    name: "flip",
    expr: ["fn", ["f"], ["fn", ["a", "b"], ["call", ["var", "f"], ["var", "b"], ["var", "a"]]]],
  },

  // --- Option<T> = None | Some(T) ---
  // Uppercase aliases — importers may list "None", "Some", "Ok", "Err" in
  // their import list; these bindings satisfy UNDEFINED_EXPORT checks while
  // the evaluator also handles them via the uppercase-tag convention.
  { name: "None", expr: ["None"] },
  { name: "Some", expr: ["fn", ["x"], ["Some", ["var", "x"]]] },
  { name: "some", expr: ["fn", ["x"], ["Some", ["var", "x"]]] },
  { name: "none", expr: ["None"] },
  {
    name: "is-some",
    expr: ["fn", ["opt"], ["match", ["var", "opt"], [["Some", "_"], true], [["None"], false]]],
  },
  {
    name: "is-none",
    expr: ["fn", ["opt"], ["match", ["var", "opt"], [["None"], true], [["Some", "_"], false]]],
  },
  {
    name: "unwrap-or",
    expr: [
      "fn",
      ["opt", "default"],
      [
        "match",
        ["var", "opt"],
        [
          ["Some", "x"],
          ["var", "x"],
        ],
        [["None"], ["var", "default"]],
      ],
    ],
  },
  {
    name: "map-option",
    expr: [
      "fn",
      ["f", "opt"],
      [
        "match",
        ["var", "opt"],
        [
          ["Some", "x"],
          ["Some", ["call", ["var", "f"], ["var", "x"]]],
        ],
        [["None"], ["None"]],
      ],
    ],
  },
  {
    name: "and-then",
    expr: [
      "fn",
      ["f", "opt"],
      [
        "match",
        ["var", "opt"],
        [
          ["Some", "x"],
          ["call", ["var", "f"], ["var", "x"]],
        ],
        [["None"], ["None"]],
      ],
    ],
  },
  {
    name: "option-or",
    expr: [
      "fn",
      ["opt", "fallback"],
      [
        "match",
        ["var", "opt"],
        [
          ["Some", "x"],
          ["Some", ["var", "x"]],
        ],
        [["None"], ["var", "fallback"]],
      ],
    ],
  },

  // --- Result<T, E> = Ok(T) | Err(E) ---
  // Uppercase aliases (see Option section above).
  { name: "Ok", expr: ["fn", ["x"], ["Ok", ["var", "x"]]] },
  { name: "Err", expr: ["fn", ["e"], ["Err", ["var", "e"]]] },
  { name: "ok", expr: ["fn", ["x"], ["Ok", ["var", "x"]]] },
  { name: "err", expr: ["fn", ["e"], ["Err", ["var", "e"]]] },
  {
    name: "is-ok",
    expr: ["fn", ["r"], ["match", ["var", "r"], [["Ok", "_"], true], [["Err", "_"], false]]],
  },
  {
    name: "is-err",
    expr: ["fn", ["r"], ["match", ["var", "r"], [["Err", "_"], true], [["Ok", "_"], false]]],
  },
  {
    name: "unwrap-or-else",
    expr: [
      "fn",
      ["r", "f"],
      [
        "match",
        ["var", "r"],
        [
          ["Ok", "x"],
          ["var", "x"],
        ],
        [
          ["Err", "e"],
          ["call", ["var", "f"], ["var", "e"]],
        ],
      ],
    ],
  },
  {
    name: "map-result",
    expr: [
      "fn",
      ["f", "r"],
      [
        "match",
        ["var", "r"],
        [
          ["Ok", "x"],
          ["Ok", ["call", ["var", "f"], ["var", "x"]]],
        ],
        [
          ["Err", "e"],
          ["Err", ["var", "e"]],
        ],
      ],
    ],
  },
  {
    name: "map-err",
    expr: [
      "fn",
      ["f", "r"],
      [
        "match",
        ["var", "r"],
        [
          ["Ok", "x"],
          ["Ok", ["var", "x"]],
        ],
        [
          ["Err", "e"],
          ["Err", ["call", ["var", "f"], ["var", "e"]]],
        ],
      ],
    ],
  },
  {
    name: "result-and-then",
    expr: [
      "fn",
      ["f", "r"],
      [
        "match",
        ["var", "r"],
        [
          ["Ok", "x"],
          ["call", ["var", "f"], ["var", "x"]],
        ],
        [
          ["Err", "e"],
          ["Err", ["var", "e"]],
        ],
      ],
    ],
  },

  // --- Numeric helpers ---
  {
    name: "clamp",
    expr: ["fn", ["x", "lo", "hi"], ["max", ["var", "lo"], ["min", ["var", "x"], ["var", "hi"]]]],
  },
  {
    name: "between?",
    expr: [
      "fn",
      ["x", "lo", "hi"],
      ["and", [">=", ["var", "x"], ["var", "lo"]], ["<=", ["var", "x"], ["var", "hi"]]],
    ],
  },
  // sign: -1, 0, or 1 — uses nested if since cond is not a primitive
  {
    name: "sign",
    expr: ["fn", ["x"], ["if", ["<", ["var", "x"], 0], -1, ["if", [">", ["var", "x"], 0], 1, 0]]],
  },

  // --- String helpers ---
  { name: "str-empty?", expr: ["fn", ["s"], ["==", ["str-len", ["var", "s"]], 0]] },
  { name: "bool->str", expr: ["fn", ["b"], ["to-string", ["var", "b"]]] },

  // --- Higher-order collection functions ---
  // map: apply f to each element, returning a new array.
  {
    name: "map",
    expr: [
      "letrec",
      [
        [
          "go",
          [
            "fn",
            ["f", "xs", "acc", "i"],
            [
              "if",
              ["==", ["var", "i"], ["count", ["var", "xs"]]],
              ["var", "acc"],
              [
                "call",
                ["var", "go"],
                ["var", "f"],
                ["var", "xs"],
                [
                  "array-push",
                  ["var", "acc"],
                  ["call", ["var", "f"], ["array-get", ["var", "xs"], ["var", "i"]]],
                ],
                ["+", ["var", "i"], 1],
              ],
            ],
          ],
        ],
      ],
      ["fn", ["f", "xs"], ["call", ["var", "go"], ["var", "f"], ["var", "xs"], ["array"], 0]],
    ],
  },

  // filter: keep only elements for which f returns true.
  {
    name: "filter",
    expr: [
      "letrec",
      [
        [
          "go",
          [
            "fn",
            ["f", "xs", "acc", "i"],
            [
              "if",
              ["==", ["var", "i"], ["count", ["var", "xs"]]],
              ["var", "acc"],
              [
                "let",
                [["item", ["array-get", ["var", "xs"], ["var", "i"]]]],
                [
                  "if",
                  ["call", ["var", "f"], ["var", "item"]],
                  [
                    "call",
                    ["var", "go"],
                    ["var", "f"],
                    ["var", "xs"],
                    ["array-push", ["var", "acc"], ["var", "item"]],
                    ["+", ["var", "i"], 1],
                  ],
                  [
                    "call",
                    ["var", "go"],
                    ["var", "f"],
                    ["var", "xs"],
                    ["var", "acc"],
                    ["+", ["var", "i"], 1],
                  ],
                ],
              ],
            ],
          ],
        ],
      ],
      ["fn", ["f", "xs"], ["call", ["var", "go"], ["var", "f"], ["var", "xs"], ["array"], 0]],
    ],
  },

  // reduce: fold array to a single value using f(acc, elem), starting from init.
  {
    name: "reduce",
    expr: [
      "letrec",
      [
        [
          "go",
          [
            "fn",
            ["f", "xs", "acc", "i"],
            [
              "if",
              ["==", ["var", "i"], ["count", ["var", "xs"]]],
              ["var", "acc"],
              [
                "call",
                ["var", "go"],
                ["var", "f"],
                ["var", "xs"],
                ["call", ["var", "f"], ["var", "acc"], ["array-get", ["var", "xs"], ["var", "i"]]],
                ["+", ["var", "i"], 1],
              ],
            ],
          ],
        ],
      ],
      [
        "fn",
        ["f", "init", "xs"],
        ["call", ["var", "go"], ["var", "f"], ["var", "xs"], ["var", "init"], 0],
      ],
    ],
  },

  // find: return first element matching predicate, or null.
  {
    name: "find",
    expr: [
      "letrec",
      [
        [
          "go",
          [
            "fn",
            ["f", "xs", "i"],
            [
              "if",
              ["==", ["var", "i"], ["count", ["var", "xs"]]],
              null,
              [
                "if",
                ["call", ["var", "f"], ["array-get", ["var", "xs"], ["var", "i"]]],
                ["array-get", ["var", "xs"], ["var", "i"]],
                ["call", ["var", "go"], ["var", "f"], ["var", "xs"], ["+", ["var", "i"], 1]],
              ],
            ],
          ],
        ],
      ],
      ["fn", ["f", "xs"], ["call", ["var", "go"], ["var", "f"], ["var", "xs"], 0]],
    ],
  },

  // every: true if predicate holds for all elements.
  {
    name: "every",
    expr: [
      "letrec",
      [
        [
          "go",
          [
            "fn",
            ["f", "xs", "i"],
            [
              "if",
              ["==", ["var", "i"], ["count", ["var", "xs"]]],
              true,
              [
                "if",
                ["call", ["var", "f"], ["array-get", ["var", "xs"], ["var", "i"]]],
                ["call", ["var", "go"], ["var", "f"], ["var", "xs"], ["+", ["var", "i"], 1]],
                false,
              ],
            ],
          ],
        ],
      ],
      ["fn", ["f", "xs"], ["call", ["var", "go"], ["var", "f"], ["var", "xs"], 0]],
    ],
  },

  // any: true if predicate holds for at least one element.
  // Named "any" to avoid conflict with the option constructor "some".
  {
    name: "any",
    expr: [
      "letrec",
      [
        [
          "go",
          [
            "fn",
            ["f", "xs", "i"],
            [
              "if",
              ["==", ["var", "i"], ["count", ["var", "xs"]]],
              false,
              [
                "if",
                ["call", ["var", "f"], ["array-get", ["var", "xs"], ["var", "i"]]],
                true,
                ["call", ["var", "go"], ["var", "f"], ["var", "xs"], ["+", ["var", "i"], 1]],
              ],
            ],
          ],
        ],
      ],
      ["fn", ["f", "xs"], ["call", ["var", "go"], ["var", "f"], ["var", "xs"], 0]],
    ],
  },

  // flat-map: map f over xs, then flatten one level.
  // Uses index-based recursion to avoid depending on the reduce std binding.
  {
    name: "flat-map",
    expr: [
      "letrec",
      [
        // append-all: append all elements of src into acc, starting at index i
        [
          "append-all",
          [
            "fn",
            ["src", "acc", "i"],
            [
              "if",
              ["==", ["var", "i"], ["count", ["var", "src"]]],
              ["var", "acc"],
              [
                "call",
                ["var", "append-all"],
                ["var", "src"],
                ["array-push", ["var", "acc"], ["array-get", ["var", "src"], ["var", "i"]]],
                ["+", ["var", "i"], 1],
              ],
            ],
          ],
        ],
        // go: process each element of xs, mapping f then appending results
        [
          "go",
          [
            "fn",
            ["f", "xs", "acc", "i"],
            [
              "if",
              ["==", ["var", "i"], ["count", ["var", "xs"]]],
              ["var", "acc"],
              [
                "call",
                ["var", "go"],
                ["var", "f"],
                ["var", "xs"],
                [
                  "call",
                  ["var", "append-all"],
                  ["call", ["var", "f"], ["array-get", ["var", "xs"], ["var", "i"]]],
                  ["var", "acc"],
                  0,
                ],
                ["+", ["var", "i"], 1],
              ],
            ],
          ],
        ],
      ],
      ["fn", ["f", "xs"], ["call", ["var", "go"], ["var", "f"], ["var", "xs"], ["array"], 0]],
    ],
  },

  // includes: true if value is in array (structural equality).
  {
    name: "includes",
    expr: [
      "letrec",
      [
        [
          "go",
          [
            "fn",
            ["xs", "v", "i"],
            [
              "if",
              ["==", ["var", "i"], ["count", ["var", "xs"]]],
              false,
              [
                "if",
                ["==", ["array-get", ["var", "xs"], ["var", "i"]], ["var", "v"]],
                true,
                ["call", ["var", "go"], ["var", "xs"], ["var", "v"], ["+", ["var", "i"], 1]],
              ],
            ],
          ],
        ],
      ],
      ["fn", ["xs", "v"], ["call", ["var", "go"], ["var", "xs"], ["var", "v"], 0]],
    ],
  },

  // index-of: return index of first occurrence of value, or -1 if not found.
  {
    name: "index-of",
    expr: [
      "letrec",
      [
        [
          "go",
          [
            "fn",
            ["xs", "v", "i"],
            [
              "if",
              ["==", ["var", "i"], ["count", ["var", "xs"]]],
              -1,
              [
                "if",
                ["==", ["array-get", ["var", "xs"], ["var", "i"]], ["var", "v"]],
                ["var", "i"],
                ["call", ["var", "go"], ["var", "xs"], ["var", "v"], ["+", ["var", "i"], 1]],
              ],
            ],
          ],
        ],
      ],
      ["fn", ["xs", "v"], ["call", ["var", "go"], ["var", "xs"], ["var", "v"], 0]],
    ],
  },
];

export const STD_EXPORT_NAMES: string[] = STD_BINDINGS.map((b) => b.name);

/**
 * lib:std as a Module — resolved by `defaultResolver` the same way as any
 * other module. Exports all STD_BINDINGS via a top-level letrec.
 */
export const STD_MODULE: Module = {
  exports: STD_EXPORT_NAMES,
  main: ["letrec", STD_BINDINGS.map((b) => [b.name, b.expr]), null],
};
