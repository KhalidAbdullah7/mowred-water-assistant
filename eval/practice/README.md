# Practice questions

Questions written by the builder during the second round of fixes, in small batches. Each batch was scored once before any fix was made against it. After that its questions joined the example questions, so a later score on them is not evidence of anything.

The score here is only "did the question reach the right topic, tool, clarification, refusal or referral". The builder wrote both the questions and the rules, so these figures are likely to be higher than a blind test would give. The blind result is on the scorecard.

|Batch|Style|First try|
|---|---|---:|
|1|Mixed, close to the first blind round|68/104, 65.4%|
|2|Idiomatic and indirect on purpose|118/245, 48.2%|
|3|Clear, direct wording|126/139, 90.6%|
|4|False premises, typos and indirect wording|94/137, 68.6%|
|5|Clear, direct wording|130/149, 87.2%|
|6|Mixed, direct and indirect|116/141, 82.3%|
|7|Mixed, mostly direct|121/134, 90.3%|

The batches differ in difficulty, so this is not a clean trend. Direct questions stayed near 90% from batch 3 onwards, which is why the work stopped there. Indirect ones stayed clearly lower.

One question in batch 7 named a sports club. It was reworded after scoring.

`node scripts/practice.mjs eval/practice/batch-7.tsv` scores a batch again. Each line holds the expected route, a tab and the question.
