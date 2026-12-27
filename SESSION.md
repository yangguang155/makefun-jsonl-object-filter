# Session record — JSONL object filter

Prepared 2026-12-27 ~18:18 CST round, quality gate v2.3 (code class;
first-to-pass, so boundary completeness over optimisation rounds).
Bounty: u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7,
$2 / 1 place, entry fee $0, deadline 2026-12-28T11:00Z. Brief: Node 22
program, argv[2] = JSONL file path (0–20 MB); each line that parses per
RFC 8259 as a single top-level-object JSON value is written to stdout
as its original bytes plus \n; everything else dropped; exit 0;
standard library only, no network. First entry to pass every hidden
test wins.

## Approach

The obvious implementation — split lines, JSON.parse each, keep plain
objects — fails three plausible hidden tests: JSON.parse throws
RangeError on deeply nested objects (a valid object would be dropped),
a UTF-8 decode before parsing silently repairs invalid UTF-8 inside
strings (malformed input would pass), and any re-serialisation would
break byte fidelity. So main.js validates with a hand-written
iterative byte parser: explicit container stack (no recursion limit),
strict RFC 8259 grammar for numbers/strings/literals, strict UTF-8
validation inside strings (overlong forms, surrogate encodings and
>U+10FFFF rejected), and output assembled from untouched subarray
views of the input buffer.

Judgement calls on ambiguous edges, made once and documented in the
README: CRLF lines keep their CR byte (original line bytes unchanged,
then \n); a BOM at file start is ignored for the first line's parse
check per RFC 8259 section 8.1 and preserved in the output; surrounding
spaces/tabs around an object are part of the line and kept; a final
line without newline still counts and gains its \n.

## Verification (all local, before submission)

- 30 directed cases: empty file, blank lines, each non-object JSON
  type, surrounding whitespace, CRLF, BOM, duplicate keys, huge
  numbers (30-digit integer, 1e999), Unicode and \u escapes including
  a surrogate pair, two values on one line, trailing junk, trailing
  commas, leading zeros, +1, .5, 1., 1e, NaN, undefined, single
  quotes, unterminated string, bad escapes, raw control character in
  string, four flavours of invalid UTF-8 in string, bad literals,
  nested objects/arrays, missing final newline.
- 200,000-deep nesting accepted; the same input missing one closing
  brace rejected. A 5 MB single-line string object passes unchanged.
- 3,000-line randomised fuzz against Python's json module as an
  independent oracle: byte-identical output.
- End to end on a 15 MB / 300k-line mixed file: ~366 ms including
  Node startup on the (slow, shared) build VM.

No optimisation rounds were spent here beyond the single-pass design:
the bounty pays the first correct entry, so correctness breadth was
the metric that mattered.
