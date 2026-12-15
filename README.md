# Fastest Top-10 Word Frequency Sprint in Node

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/kampungamanah/word-freq-b22/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/kampungamanah/word-freq-b22/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

Entry for the make.fun bounty
[Fastest Top-10 Word Frequency Sprint in Node](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636):
read the test text from `/input/<id>.in`, write the ten most frequent
words to `/output/<id>.out` as `<word> <count>`, highest count first,
ties broken by ascending byte order. Among entries that pass every
hidden test, the least CPU time wins.

## How it works

Everything happens in `main.ts`, in one pass over the raw file bytes.

**Tokenization.** The input alphabet is only `a`–`z` plus whitespace
(space, tab, LF, CR), and every whitespace byte is below `'a'`. So a
word is a maximal run of bytes `>= 97`, and tokenizing is two tight
loops — skip bytes `< 97`, then consume bytes `>= 97`. No regex, no
`split`, and no string is allocated per word, so runs of whitespace,
CRLF/LF/CR mixes, leading/trailing whitespace, and a final word with
no trailing newline all fall out naturally.

**Counting without strings.** While scanning a word, its first 11
letters are packed as base-27 digits (`a`=1 … `z`=26) into one exact
double, `key11` (left-aligned with 0 padding, always `< 27^11 < 2^53`).
Counts live in a custom open-addressing hash table over typed arrays
(2^18 slots, linear probing), keyed by an avalanched hash of `key11`:

- Words of at most 11 letters are identified by `key11` alone — the
  encoding is unique, so equality is one numeric comparison.
- Longer words also fold every byte past the 11th into the hash, and
  a slot only counts as a match after a full byte-by-byte comparison
  with the stored occurrence. Hash collisions therefore can never
  merge two different words: 3,000-letter words that share a
  2,999-letter prefix, deliberate 32-bit hash-collision pairs, and the
  word `constructor` all count exactly. Counts are 32-bit integers,
  exact well past the largest stated count of 131,074.

**Tie-breaking.** Numeric order on `key11` *is* lexicographic byte
order: base-27 digits compare letter by letter, and 0 padding makes a
word that is a prefix of another sort first (`ab` < `aba` < `abb` <
`b`). When two long words agree on their first 11 letters, the
remaining bytes decide. The top 10 are selected by sweeping the
occupied slots once and keeping a sorted list of ten: most distinct
words are rejected by a single count comparison against the current
10th place, and words tied at the cutoff are admitted strictly by the
word order above — never by arrival order, and never cut by count
alone before sorting ties. Fewer than ten distinct words outputs all
of them; an empty text outputs an empty file.

## Verification

- All four public examples from the kit (`ex1-brief`, `ex2-edges`,
  `ex3-few`, `p1-practice`) match their reference outputs byte for
  byte, and repeated runs are byte-identical.
- 207 fuzz cases against a naive reference implementation (regex
  tokenization + `Map` + full sort, written straight from the brief):
  0 mismatches. The corpus covers ties at rank 10/11, prefix families
  (`ab`, `aba`, `abaa`, `abab`, `abb`, `b`), `constructor`, 3,000-letter
  words sharing long prefixes, same-length/same-first-and-last-letter
  collision-style words, counts past 65,535, mixed CR/LF/tab
  whitespace, empty and whitespace-only input, and a 100,000-letter
  single word.
- Synthetic hidden-test-shaped suites (88k distinct mostly-once words,
  38,400 distinct words all tied at count 3, long-word families,
  430k words over 7 distinct words, Zipf-like prose) all match the
  reference implementation exactly.

## Benchmarks

In-process CPU time per run (Node.js start excluded, median-style mean
over repeated runs on the build machine), against a reference-style
solver (latin1 text, slice each word, count in a `Map`, keep the best
ten) implementing the same contract:

| Input | Bytes | This entry | Reference-style | Speedup |
| --- | ---: | ---: | ---: | ---: |
| practice (kit `p1-practice`) | 1,367,524 | ~19 ms | ~43 ms | 2.2× |
| 88k distinct, mostly once | 653,203 | ~12 ms | ~32 ms | 2.8× |
| 38,400 distinct, all tied ×3 | 711,857 | ~8 ms | ~16 ms | 2.1× |
| long-word families | 46,968,048 | ~182 ms | ~331 ms | 1.8× |
| 430k words, 7 distinct | 1,290,220 | ~13 ms | ~35 ms | 2.7× |
| Zipf-like prose, 25k distinct | 1,581,792 | ~15 ms | ~51 ms | 3.5× |

The win comes from never materializing word strings: counting is
integer arithmetic over the input buffer, probes are typed-array
reads, and the top-10 sweep touches each distinct word once with an
early count-based rejection.

## Run it

Grading runs `node main.ts` with the test in `/input`. Locally:

```sh
node main.ts <input.in> <output.out>
```

Node.js standard library only; no dependencies.

## License

MIT — see [LICENSE](LICENSE).
