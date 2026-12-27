# makefun-jsonl-object-filter

[![make.fun · u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7/yangguang155/makefun-jsonl-object-filter/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7/yangguang155/makefun-jsonl-object-filter/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7)

A Node 22 JSON Lines filter that keeps only the lines which parse, per
RFC 8259, as a single JSON value whose top level is an object. Kept
lines are written to stdout as their original bytes followed by `\n` —
never reformatted, reordered or re-escaped. Arrays, strings, numbers,
booleans, null, malformed JSON and blank lines are dropped.

## Run it

```bash
node main.ts input.jsonl
```

The one command-line argument is the path to a JSON Lines file
(0 bytes to 20 MB). Exit code 0. Standard library only, no network.

## Design

Validation is a hand-written iterative byte parser rather than
`JSON.parse`, deliberately:

- **Depth**: `JSON.parse` throws a `RangeError` on deeply nested input
  (tens of thousands of levels), which would wrongly drop a valid
  object. The explicit-stack parser here was verified at 200,000 levels
  of nesting.
- **Encoding**: invalid UTF-8 inside a string (overlong forms, UTF-16
  surrogate encodings, code points above U+10FFFF, stray continuation
  bytes) is malformed JSON text and is rejected; a lossy string decode
  before `JSON.parse` cannot tell the difference.
- **Fidelity**: nothing is materialised, so duplicate keys, huge
  numbers (`1e999`, 30-digit integers), escape spellings and key order
  pass through byte-for-byte.

Edge behaviour, all covered by local tests: CRLF line endings keep
their CR byte (the line's bytes are unchanged, then `\n`); a UTF-8 BOM
at the very start of the file is tolerated for the first line's parse
check (RFC 8259 §8.1 permits parsers to ignore it) and preserved in the
output; leading/trailing spaces and tabs around an object are kept;
a final line without a trailing newline is still processed and gains
its `\n`; empty and whitespace-only lines are dropped; trailing junk
after the object, trailing commas, leading-zero numbers, `+1`, `.5`,
`NaN`, single quotes and unescaped control characters in strings are
all rejected.

<sub>Entered on [make.fun](https://make.fun/bounty/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7)</sub>
