// JSONL object filter (make.fun entry).
//
// Reads the JSON Lines file named by argv[2] and writes to stdout, in
// input order, exactly those lines that parse per RFC 8259 as a single
// JSON value whose top level is an object. Kept lines are emitted as
// their original bytes followed by \n — never reformatted, reordered or
// re-escaped. Arrays, strings, numbers, booleans, null, malformed JSON
// and blank lines are dropped. Exit code 0.
//
// The validator is a hand-written iterative byte parser rather than
// JSON.parse, for three reasons: it accepts arbitrarily deep nesting
// (JSON.parse throws a RangeError on deeply nested input, which would
// wrongly drop a valid object), it rejects invalid UTF-8 inside strings
// (JSON.parse on a lossy-decoded string cannot tell), and it never
// materialises values, so duplicate keys and huge numbers pass through
// untouched. A UTF-8 BOM at the very start of the file is tolerated for
// the first line's parse check (RFC 8259 section 8.1 permits parsers to
// ignore it) and preserved in the output bytes, as is a CR before LF.

import { readFileSync, writeSync } from 'node:fs';

// ESM entrypoint: main.ts simply re-imports this module, so running
// either `node main.ts <file>` or `node main.mjs <file>` executes the
// exact same code path with the same argv layout.
const buf = readFileSync(process.argv[2]);
const len = buf.length;

// Validate buf[s..e) as one RFC 8259 JSON text whose top level is an
// object. Returns true iff the whole span (bar surrounding whitespace,
// which RFC 8259 allows around a JSON text) is exactly that object.
function isObjectLine(s, e) {
  let i = s;
  const stack = []; // 0x7b '{' or 0x5b '[' per open container
  // Expectations: 0 key-or-end, 1 key, 2 colon, 3 value, 4 value-or-end,
  // 5 comma-or-end.
  let expect = 3;

  function skipWs() {
    while (i < e) {
      const c = buf[i];
      if (c === 0x20 || c === 0x09 || c === 0x0d) i++;
      else break;
    }
  }

  // buf[i] is the opening quote. Advances past the closing quote.
  function parseString() {
    i++;
    while (i < e) {
      const c = buf[i];
      if (c === 0x22) { i++; return true; }
      if (c < 0x20) return false; // unescaped control character
      if (c === 0x5c) { // backslash escape
        i++;
        if (i >= e) return false;
        const esc = buf[i];
        if (esc === 0x75) { // \uXXXX
          if (i + 4 >= e) return false;
          for (let k = 1; k <= 4; k++) {
            const h = buf[i + k];
            const hex = (h >= 0x30 && h <= 0x39) ||
                        (h >= 0x41 && h <= 0x46) ||
                        (h >= 0x61 && h <= 0x66);
            if (!hex) return false;
          }
          i += 5;
        } else if (esc === 0x22 || esc === 0x5c || esc === 0x2f ||
                   esc === 0x62 || esc === 0x66 || esc === 0x6e ||
                   esc === 0x72 || esc === 0x74) {
          i++;
        } else return false;
        continue;
      }
      if (c < 0x80) { i++; continue; }
      // Multi-byte UTF-8: validate the sequence strictly (no overlong
      // forms, no UTF-16 surrogates, nothing above U+10FFFF).
      let need, lo, hi;
      if (c >= 0xc2 && c <= 0xdf) { need = 1; lo = 0x80; hi = 0xbf; }
      else if (c === 0xe0) { need = 2; lo = 0xa0; hi = 0xbf; }
      else if (c >= 0xe1 && c <= 0xec) { need = 2; lo = 0x80; hi = 0xbf; }
      else if (c === 0xed) { need = 2; lo = 0x80; hi = 0x9f; }
      else if (c >= 0xee && c <= 0xef) { need = 2; lo = 0x80; hi = 0xbf; }
      else if (c === 0xf0) { need = 3; lo = 0x90; hi = 0xbf; }
      else if (c >= 0xf1 && c <= 0xf3) { need = 3; lo = 0x80; hi = 0xbf; }
      else if (c === 0xf4) { need = 3; lo = 0x80; hi = 0x8f; }
      else return false;
      if (i + need >= e) return false;
      const c1 = buf[i + 1];
      if (c1 < lo || c1 > hi) return false;
      for (let k = 2; k <= need; k++) {
        const ck = buf[i + k];
        if (ck < 0x80 || ck > 0xbf) return false;
      }
      i += need + 1;
    }
    return false; // unterminated string
  }

  // RFC 8259 number: -?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?
  function parseNumber() {
    if (buf[i] === 0x2d) i++; // '-'
    if (i >= e) return false;
    if (buf[i] === 0x30) i++;
    else if (buf[i] >= 0x31 && buf[i] <= 0x39) {
      i++;
      while (i < e && buf[i] >= 0x30 && buf[i] <= 0x39) i++;
    } else return false;
    if (i < e && buf[i] === 0x2e) { // fraction
      i++;
      if (i >= e || buf[i] < 0x30 || buf[i] > 0x39) return false;
      while (i < e && buf[i] >= 0x30 && buf[i] <= 0x39) i++;
    }
    if (i < e && (buf[i] === 0x65 || buf[i] === 0x45)) { // exponent
      i++;
      if (i < e && (buf[i] === 0x2b || buf[i] === 0x2d)) i++;
      if (i >= e || buf[i] < 0x30 || buf[i] > 0x39) return false;
      while (i < e && buf[i] >= 0x30 && buf[i] <= 0x39) i++;
    }
    return true;
  }

  function parseLiteral(word) {
    if (i + word.length > e) return false;
    for (let k = 0; k < word.length; k++) {
      if (buf[i + k] !== word.charCodeAt(k)) return false;
    }
    i += word.length;
    return true;
  }

  // A complete value just ended. Returns 'done' when the top-level
  // object is finished, 'ok' to continue, 'fail' on trailing junk.
  function afterValue() {
    if (stack.length === 0) {
      skipWs();
      return i === e ? 'done' : 'fail';
    }
    expect = 5;
    return 'ok';
  }

  skipWs();
  if (i >= e || buf[i] !== 0x7b) return false; // top level must be '{'

  for (;;) {
    skipWs();
    if (i >= e) return false;
    const c = buf[i];
    if (expect === 0) { // key or '}' (just after '{')
      if (c === 0x7d) {
        i++; stack.pop();
        const r = afterValue();
        if (r !== 'ok') return r === 'done';
      } else if (c === 0x22) {
        if (!parseString()) return false;
        expect = 2;
      } else return false;
    } else if (expect === 1) { // key (after ',' in object)
      if (c !== 0x22) return false;
      if (!parseString()) return false;
      expect = 2;
    } else if (expect === 2) { // colon
      if (c !== 0x3a) return false;
      i++; expect = 3;
    } else if (expect === 4 && c === 0x5d) { // ']' just after '['
      i++; stack.pop();
      const r = afterValue();
      if (r !== 'ok') return r === 'done';
    } else if (expect === 3 || expect === 4) { // value
      if (c === 0x7b) { stack.push(0x7b); i++; expect = 0; }
      else if (c === 0x5b) { stack.push(0x5b); i++; expect = 4; }
      else if (c === 0x22) {
        if (!parseString()) return false;
        const r = afterValue();
        if (r !== 'ok') return r === 'done';
      } else if (c === 0x74) { // true
        if (!parseLiteral('true')) return false;
        const r = afterValue();
        if (r !== 'ok') return r === 'done';
      } else if (c === 0x66) { // false
        if (!parseLiteral('false')) return false;
        const r = afterValue();
        if (r !== 'ok') return r === 'done';
      } else if (c === 0x6e) { // null
        if (!parseLiteral('null')) return false;
        const r = afterValue();
        if (r !== 'ok') return r === 'done';
      } else if (c === 0x2d || (c >= 0x30 && c <= 0x39)) {
        if (!parseNumber()) return false;
        const r = afterValue();
        if (r !== 'ok') return r === 'done';
      } else return false;
    } else { // expect === 5, comma or container end
      const top = stack[stack.length - 1];
      if (c === 0x2c) { // ','
        i++;
        expect = top === 0x7b ? 1 : 3;
      } else if ((top === 0x7b && c === 0x7d) ||
                 (top === 0x5b && c === 0x5d)) {
        i++; stack.pop();
        const r = afterValue();
        if (r !== 'ok') return r === 'done';
      } else return false;
    }
  }
}

const NL = Buffer.from([0x0a]);
const parts = [];
let start = 0;
let first = true;
while (start < len) {
  let nl = buf.indexOf(0x0a, start);
  if (nl === -1) nl = len;
  let checkFrom = start;
  if (first && len >= 3 &&
      buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    checkFrom = 3; // tolerate a BOM for the parse check only
  }
  first = false;
  if (isObjectLine(checkFrom, nl)) {
    parts.push(buf.subarray(start, nl), NL);
  }
  start = nl + 1;
}

// Write the whole buffer to stdout, looping over short writes so a
// partial writeSync can never silently truncate the output.
function writeAll(out) {
  let off = 0;
  while (off < out.length) off += writeSync(1, out, off, out.length - off);
}

if (parts.length > 0) writeAll(Buffer.concat(parts));
