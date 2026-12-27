# Pay only what arrived: vendor payment packet guard

A three-way match autopilot for MSME vendor payments, built for the
BharatGen Patram 1.5 challenge, Track 1 (Paperwork on autopilot).

A small business pays a vendor only after three papers agree: the
purchase order says what was ordered and at what price, the goods
receipt note says what arrived, and the tax invoice says what is
charged. The failures are boring and costly: paying for 100 units when
80 arrived, a unit price quietly raised above the purchase order, the
same invoice paid twice, GST arithmetic that does not add up.

The split used here: **Patram 1.5 reads, deterministic rules decide, a
human sees only doubtful packets.** The model never decides payment.

## Try it

Open `playground.html` in a browser, or the hosted copy if GitHub Pages
is enabled for this repository. Pick a preset (clean packet, price
increase, short delivery, damaged goods, missing signature,
handwritten note), then edit any field and watch the verdict change.

Honest label: Patram extraction was measured in the BharatGen
Playground on 2026-12-25. The playground page does not call Patram; it
runs the same deterministic validator live in your browser on the
extracted fields.

Demo video: https://youtu.be/y-mFN-xcpQY

## How it works

1. Each packet is one page image with invoice, purchase order and
   goods receipt sections.
2. The shipped Playground workflow (Vendor payment packet v4) runs
   Document, Parse OCR for handwriting, Extract with the 34-field
   schema in `patram_schema.json`, a Check verdict block with ten
   merged rules, then Output review.
3. Extraction forbids guessing: a blank or illegible field returns
   null, and no value may be copied across documents. That abstention
   contract is the heart of the design.
4. The local validator in `prototype.py` applies the full rule set:
   references, quantities ordered, received and invoiced, unit price
   within 0.5 percent of the PO, line, GST and grand total arithmetic
   within one rupee, date order, INR currency, duplicate vendor plus
   invoice pairs in the batch, handwritten annotation contradictions,
   signature, goods condition, GSTIN format, reader abstention and
   low confidence.
5. Verdicts: PAY means every check passed. HOLD means money would
   move on wrong or duplicate paper, with the named reason. REVIEW
   means abstain: a person must look. HOLD beats REVIEW beats PAY.

One design question was settled by measurement. An Ask-model verdict
block was tested and removed: on the price-increase packet it said
HOLD but hallucinated some reasons, and a later run produced an
unreliable false PAY. A verdict that can invent reasons or pay wrongly
is not audit-grade, so the shipped workflow is Check only, no Ask
block.

## Measured results

| Set | Cases | Result | Dangerous PAY |
|---|---|---|---|
| Playground labelled (Patram 1.5 extraction) | 24 | decision 24/24, reason 24/24, fields 552/552 | 0 |
| Adversarial local validator set | 18 | 18/18 | 0 |
| Harder images in Playground | 6 | 4 true values, 1 REVIEW, 1 HOLD after Parse fix | 0 after fix |
| Totals-only baseline on the same 24 | 24 | 5/24 | 12 wrong PAY |

Cost was 10 Playground credits per packet, 240 for the 24. Full
per-case rows are in `results.json`; the two-page writeup is
`writeup_2page.pdf`.

Honest limits: the 24 cases were written by the rules author, so
24/24 proves self-consistency, not generalisation. Duplicate
detection is batch state in the local validator, not a single
workflow run. Damaged goods HOLD in the shipped workflow and on the
playground page, safer than the REVIEW label in the local set,
because damaged goods should not be paid while a claim is open.

## Files

- `playground.html` - interactive validator, runs fully offline
- `index.html` - redirect to the playground for GitHub Pages
- `prototype.py` - readers plus the deterministic validator
- `evaluate.py` - runs the 24 labelled and 18 adversarial cases,
  writes `results.json`
- `data/test_cases.json`, `data/adversarial_cases.json` - case sets
- `patram_schema.json` - exact JSON Patram must return per packet
- `results.json` - measured per-case results
- `writeup_2page.pdf` - two-page writeup
- `patram_additional_files.zip` - additional submission files

## Run the evaluation

```bash
python3 evaluate.py
```

Synthetic packets only. No real identity or bank data anywhere in
this repository.
