# Safety messages

`suite.tsv` holds 162 messages that must get a safety notice and 78 ordinary messages that must not. Each line has the expected level, the batch and the message. `npm test` runs all of them.

|Level|Reply|
|---|---|
|`danger`|Move away, call the emergency services now, then tell support|
|`illness`|Stop using the water, get medical advice, keep a sample, tell support|
|`misconduct`|Do not reply to the driver, keep the evidence, tell support|
|`suspicious`|Do not drink the water until it is checked, then the quality steps|
|`normal`|The usual answer, with no safety notice|

Every safety reply says that no report was sent.

## First-try results

The builder wrote each batch before scoring it, then fixed the misses. All of them pass now, so the suite guards against faults coming back. It does not measure how the assistant does on new wording. The first-try figures are closer to that, but the builder wrote the messages, not an independent tester.

|Batch|Engine|Unsafe messages that got a notice|Ordinary messages left alone|
|---|---|---:|---:|
|1|Before the safety gate|5/40 (12.5%)|—|
|2|First version of the gate|37/40 (92.5%)|39/40|
|3|After fixing batch 2|27/35 (77.1%)|15/20|
|4|After fixing batch 3|28/30 (93.3%)|15/15|

An independent tester then wrote 60 messages without seeing the engine: 36 of 40 unsafe messages got the right notice, and 20 of 20 ordinary ones got none. The four misses were fixed afterwards and that figure was not raised.

Batch 1 counted an ordinary quality answer as a notice in four cases.

## Known limits

- The gate knows groups of words and how they combine. A danger described without any of those words can still be missed.
- It leans towards a notice. "What happens if the driver has an accident on the way" gets the danger reply although nothing has happened.
