"""One script runs the evaluation and prints results.

Usage: python3 evaluate.py
Set 1: 24 labelled synthetic packets through the local baseline reader
plus validator, against a totals-only naive baseline. Set 2: 18
adversarial field-dict cases probing judge-own-document failure modes.
Writes results.json with confusion matrix and per-class scores.
Note: this measures validation logic on synthetic data. It does not
measure Patram 1.5 reading accuracy, which needs Playground runs scored
by score_playground.py.
"""
import json
from collections import Counter
from pathlib import Path

from prototype import LocalTextReader, naive_baseline, validate_packet

HERE = Path(__file__).parent


def main():
    cases = json.loads((HERE / "data" / "test_cases.json").read_text())
    reader = LocalTextReader()
    # Packets are independent scenarios, not one batch. Only duplicate
    # case T17 is chained, seeded with T01 as the first submission.
    fields_by_id = {c["id"]: reader.read(c["packet_text"]) for c in cases}
    rows = []
    for case in cases:
        seen: set = set()
        if case["id"] == "T17":
            validate_packet(fields_by_id["T01"], seen)
        fields = fields_by_id[case["id"]]
        verdict = validate_packet(fields, seen)
        rows.append({
            "id": case["id"], "note": case["note"],
            "expected": case["expected_decision"],
            "got": verdict.decision,
            "reasons": verdict.reasons,
            "reason_ok": any(case["expected_reason"] in r for r in verdict.reasons),
            "checks": f"{verdict.checks_passed}/{verdict.checks_run}",
            "naive_baseline": naive_baseline(fields),
        })
    n = len(rows)
    correct = sum(r["got"] == r["expected"] for r in rows)
    reason_ok = sum(r["reason_ok"] for r in rows)
    naive_correct = sum(r["naive_baseline"] == r["expected"] for r in rows)
    # Dangerous error: paying a packet that should not be paid.
    dangerous = [r["id"] for r in rows
                 if r["got"] == "PAY" and r["expected"] != "PAY"]
    naive_dangerous = [r["id"] for r in rows
                       if r["naive_baseline"] == "PAY" and r["expected"] != "PAY"]
    classes = ["PAY", "REVIEW", "HOLD"]
    confusion = {e: dict(Counter(r["got"] for r in rows if r["expected"] == e))
                 for e in classes}
    per_class = {}
    for cls in classes:
        tp = confusion[cls].get(cls, 0)
        predicted = sum(confusion[e].get(cls, 0) for e in classes)
        actual = sum(confusion[cls].values())
        per_class[cls] = {"precision": f"{tp}/{predicted}",
                          "recall": f"{tp}/{actual}"}
    summary = {
        "cases": n,
        "decision_accuracy": f"{correct}/{n}",
        "reason_accuracy": f"{reason_ok}/{n}",
        "dangerous_pay_errors": dangerous,
        "confusion_matrix_expected_rows": confusion,
        "per_class": per_class,
        "naive_baseline_accuracy": f"{naive_correct}/{n}",
        "naive_dangerous_pay_errors": naive_dangerous,
        "reader": "LocalTextReader baseline on synthetic text, not Patram 1.5",
    }
    adv_cases = json.loads(
        (HERE / "data" / "adversarial_cases.json").read_text())
    adv_rows = []
    for case in adv_cases:
        seen = set()
        if case.get("seed_base_first"):
            base = dict(case["fields"]); base["invoice_no"] = "INV-2001"
            validate_packet(base, seen)
        verdict = validate_packet(case["fields"], seen)
        adv_rows.append({
            "id": case["id"], "note": case["note"],
            "expected": case["expected_decision"], "got": verdict.decision,
            "reasons": verdict.reasons,
            "reason_ok": any(case["expected_reason"] in r
                             for r in verdict.reasons),
            "checks": f"{verdict.checks_passed}/{verdict.checks_run}"})
    adv_n = len(adv_rows)
    adv_summary = {
        "cases": adv_n,
        "decision_accuracy": f"{sum(r['got'] == r['expected'] for r in adv_rows)}/{adv_n}",
        "reason_accuracy": f"{sum(r['reason_ok'] for r in adv_rows)}/{adv_n}",
        "dangerous_pay_errors": [r["id"] for r in adv_rows
                                 if r["got"] == "PAY" and r["expected"] != "PAY"],
    }
    (HERE / "results.json").write_text(json.dumps(
        {"summary": summary, "rows": rows,
         "adversarial_summary": adv_summary,
         "adversarial_rows": adv_rows}, indent=2))
    print(json.dumps({"summary": summary,
                      "adversarial_summary": adv_summary}, indent=2))
    for r in rows + adv_rows:
        mark = "PASS" if r["got"] == r["expected"] and r["reason_ok"] else "FAIL"
        print(f"{mark} {r['id']} expected={r['expected']} got={r['got']} "
              f"checks={r['checks']} reasons={','.join(r['reasons'])}")


if __name__ == "__main__":
    main()
