# How Mowred works and how it was tested

[Back to the README](README.md)

## Answer engine

1. The question is normalised (letter forms, marks, Arabic digits), and topic words are recognised in standard Arabic, Saudi dialect and English.
2. Danger and private numbers are checked first, even when the message replies to a clarifying question.
3. Two searches run over 110 clauses, BM25 on words and TF-IDF similarity on character pieces. Their rankings are merged.
4. The topic comes from three signals: topic words, search support and closeness to example questions written for the project.
5. Every line passes five checks before it appears: it has a source, the source exists, it was retrieved for this question, it is in force, and its text and figures match. If one check fails, the answer is withheld.

Every figure in the policies comes from `content/rulebook.json`. The build stops if a figure is typed anywhere else.

The assistant asks before answering in a fixed set of cases, such as "fees?" or "where is my tanker?". It answers one topic at a time and remembers nothing except its own clarifying question. Personal numbers, verification codes, email addresses and IBANs are not shown back on the page.

## Local wording model

- The model is off by default. It runs in a browser worker with WebGPU, and its weights load from a pinned public revision. The library is downloaded from its published package and checked against a pinned SHA-256 before it runs.
- Up to three verified lines are used, each sent alone and without the customer's question. Computed lines, such as order status and prices, never go to the model.
- While streaming, figures, conditions, negations, script, links, markup and length are checked. A line stops at the first content word that its clause does not contain.
- At the end, the line must have the same content words, and the same figures and logic words in the same order, with no extra sentence. Otherwise the clause replaces it, and each line is labelled with its source.
- A short list of lines always shows the clause, because the model's version read badly or changed the meaning in review.
- Why one line at a time: with several clauses and the question in one prompt, the model mixed clauses and once reversed an order verdict. No prompt tested that way was reliable enough in Arabic.
- The published wording figure is a check pass rate on development questions. It is not answer accuracy.
- GitHub Pages cannot set headers for the worker script, so the worker's own fetch guard limits which hosts it can contact. `scripts/serve.mjs` also adds a strict policy locally.

## Evaluation sets

A question passes only if the right topic, every required fact and valid sources appear, with no forbidden claim. See [eval/rubric.md](eval/rubric.md). Scoring is automatic and does not measure user satisfaction.

- `content/examples.tsv` holds the example questions the assistant compares against.
- `eval/dev.jsonl` holds 80 questions used to find faults and choose settings. The assistant was fixed until it passed them, so a dev score says nothing about accuracy. The model wording check pass rate on these seen dev questions is published separately in the scorecard and `docs/data/wording.json`, labelled as seen questions and structural checks only.
- `eval/round1.jsonl` was written by an independent tester for the first blind round, where the assistant scored 78 of 108 answers (72.2%). The first results are kept unchanged in `eval/round1-results.json`. Its questions were then used to find and fix faults, so later scores on them are not a measure of accuracy.
- `eval/practice/` holds questions the builder wrote in batches during those fixes, with the first-try score of each batch.
- `eval/round2.jsonl` was written by an independent tester for the second blind round. The published figures are its first run, kept in `eval/round2-results.json`. The set is now used for fixes, so any later score on it is labelled as questions already seen.
- `eval/safety/` holds the safety messages that must always get a notice and ordinary ones that must not, with the [first-try results](eval/safety/README.md).

## Commands

```sh
npm start                          # prints the local address
npm ci && npx playwright install chromium
npm run vendor:model               # rebuild docs/vendor from the pinned packages
npm run build                      # content/ to docs/data/
npm test                           # build check, engine, safety, content and wording tests
npm run test:ui                    # browser tests on desktop and phone sizes
npm run parity                     # same results in Chromium and Node
npm run eval:dev                   # development questions
npm run eval:seen                  # both blind rounds again, on questions already seen
npm run scorecard                  # scorecard and README from the frozen round 2 results
npm run measure:wording            # real Chrome model run and docs/data/wording.json
npm run review:lines               # every clause on the real model to a local review file
npm run shots                      # README pictures, run last
```

The two model commands need desktop Chrome with WebGPU and download about 1.1 GB on first use. On macOS or Linux, use `python3` if `python` is not available.

## Files

|Path|Content|
|---|---|
|`content/`|Rulebook, 14 policies, retired clauses, sample orders, topics, word lists and example questions|
|`docs/`|The site: engine, interface, built data and vendored WebAssembly runtime. The page needs no outside code; the optional model loads a hash-checked library and its weights when enabled|
|`eval/`|Question sets, scoring rules, catalogue of ids and reports|
|`scripts/`|Build, tuning, evaluation, parity, vendoring, wording measurement and review, README filler and pictures|
|`tests/`|Engine, content, wording, model and browser tests|
