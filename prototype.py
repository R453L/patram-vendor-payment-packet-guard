"""Three-way match autopilot for Indian MSME vendor payments.

Pipeline: document reading -> structured fields -> deterministic validation
-> PAY, REVIEW or HOLD with named reasons.

Honest boundary: Patram 1.5 extraction was measured in the BharatGen
Playground on 2026-12-25 (24 labelled packets, decision 24/24, fields
552/552, dangerous PAY 0); this local prototype consumes recorded
output and runs the same deterministic validator.
In the Track 1 submission, Patram 1.5 in the BharatGen Playground does the
document reading and must return the JSON schema in patram_schema.json.
Locally, LocalTextReader is a plain regex baseline over synthetic text so
the validation logic can be tested today. Swapping the reader changes
nothing downstream: validate_packet() only sees structured fields.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime
from difflib import SequenceMatcher
from typing import Protocol


# ---------------------------------------------------------------- readers
class DocumentReader(Protocol):
    """The swap point. One method, one schema, two implementations."""

    def read(self, packet_text: str) -> dict: ...


class PatramPlaygroundReader:
    """Track 1 reader. Runs inside the BharatGen Playground, no code.

    The Playground workflow uploads the packet page image, asks
    Patram 1.5 for patram_schema.json fields, and passes the JSON to
    the same validation rules. It is not callable from here: calling
    this local stub raises instead of faking output, because real
    Patram output comes only from a recorded Playground run
    (measured 2026-12-25, see results.json and the writeup).
    """

    def read(self, packet_text: str) -> dict:
        raise RuntimeError(
            "Patram 1.5 runs in the BharatGen Playground for Track 1 and "
            "is not callable from this local code. Recorded Playground "
            "runs from 2026-12-25 are scored in results.json."
        )


FIELD_PATTERNS = {
    "vendor": r"(?<!PO )Vendor:\s*(.+)",
    "po_vendor": r"PO Vendor:\s*(.+)",
    "invoice_no": r"Invoice No:\s*(\S+)",
    "po_ref": r"PO Ref:\s*(\S+)",
    "po_no": r"PO No:\s*(\S+)",
    "grn_po_ref": r"GRN PO Ref:\s*(\S+)",
    "invoice_date": r"Invoice Date:\s*(\d{4}-\d{2}-\d{2})",
    "po_date": r"PO Date:\s*(\d{4}-\d{2}-\d{2})",
    "grn_date": r"GRN Date:\s*(\d{4}-\d{2}-\d{2})",
    "item": r"Item:\s*(.+)",
    "currency": r"Currency:\s*(\S+)",
}
NUM_PATTERNS = {
    "qty_invoiced": r"Qty Invoiced:\s*([\d.]+)",
    "qty_ordered": r"Qty Ordered:\s*([\d.]+)",
    "qty_received": r"Qty Received:\s*([\d.]+)",
    "unit_price_invoice": r"Unit Price \(Invoice\):\s*([\d.]+)",
    "unit_price_po": r"Unit Price \(PO\):\s*([\d.]+)",
    "subtotal": r"Subtotal:\s*([\d.]+)",
    "gst_rate_pct": r"GST Rate %:\s*([\d.]+)",
    "gst_amount": r"GST Amount:\s*([\d.]+)",
    "grand_total": r"Grand Total:\s*([\d.]+)",
    "po_total": r"PO Total:\s*([\d.]+)",
}
BOOL_PATTERNS = {
    "signature_present": r"Signature Present:\s*(yes|no)",
    "goods_damaged": r"Goods Damaged:\s*(yes|no)",
}


class LocalTextReader:
    """Baseline reader for synthetic text only. Not Patram, not OCR."""

    def read(self, packet_text: str) -> dict:
        out: dict = {}
        for key, pat in FIELD_PATTERNS.items():
            m = re.search(pat, packet_text)
            out[key] = m.group(1).strip() if m else None
        for key, pat in NUM_PATTERNS.items():
            m = re.search(pat, packet_text)
            out[key] = float(m.group(1)) if m else None
        for key, pat in BOOL_PATTERNS.items():
            m = re.search(pat, packet_text)
            out[key] = (m.group(1) == "yes") if m else None
        # Abstention contract: unreadable or blank stays None, never guessed.
        if "ILLEGIBLE" in packet_text:
            for token in re.findall(r"ILLEGIBLE:(\w+)", packet_text):
                out[token] = None
        return out


# ------------------------------------------------- Parse + Extract merge
ANNOTATION_QTY_RE = re.compile(
    r"(?i)(?:qty|quantity|checked|received|counted|only|damaged|short)"
    r"[^0-9]{0,20}(\d+(?:\.\d+)?)"
    r"|(\d+(?:\.\d+)?)\s*(?:only|pcs|pieces|units|cartons)")
PRINTED_LABELS = ("vendor", "invoice", "po ", "item", "currency", "qty invoiced",
                  "unit price", "subtotal", "gst", "grand total", "signature",
                  "goods damaged", "packet", "tax invoice", "purchase order",
                  "goods receipt", "synthetic")

def annotation_from_parse(parse_markdown: str) -> dict:
    """Pull handwritten annotation out of Patram Parse (OCR) markdown.

    Round 6 evidence: Extract returned annotation_text null on H04,
    Parse returned the note verbatim. Any bold or unlabelled line that
    is not a printed packet label is treated as a handwritten note:
    a quantity in it that contradicts the GRN HOLDs, any other note
    REVIEWs. Generic notes are never ignored.
    """
    note = None
    for raw in parse_markdown.splitlines():
        line = raw.strip().strip("*").strip()
        if not line or line.startswith("#") or line.startswith("*Page"):
            continue
        low = line.lower()
        if any(low.startswith(lbl) for lbl in PRINTED_LABELS):
            continue
        if ":" in line and low.split(":")[0].strip() in (
                "qty received", "qty ordered", "po total", "grn date",
                "grn po ref", "invoice date", "po date", "po no", "po ref"):
            continue
        note = line
        break
    qty = None
    if note:
        m = ANNOTATION_QTY_RE.search(note)
        if m:
            qty = float(m.group(1) or m.group(2))
            if "damaged" in note.lower() or "short" in note.lower():
                qty = None  # damaged count is not qty received; REVIEW via note
    return {"handwritten_note": note, "annotation_qty_received": qty}

def merge_parse_extract(extract_fields: dict, parse_markdown: str) -> dict:
    """Workflow v3: Extract reads printed fields, Parse reads handwriting."""
    merged = dict(extract_fields)
    merged.update(annotation_from_parse(parse_markdown))
    return merged

# ------------------------------------------------------------- validation
@dataclass
class Verdict:
    decision: str  # PAY, REVIEW or HOLD
    reasons: list[str] = field(default_factory=list)
    checks_run: int = 0
    checks_passed: int = 0


REQUIRED = [
    "vendor", "invoice_no", "po_ref", "po_no", "invoice_date", "po_date",
    "qty_invoiced", "qty_ordered", "qty_received", "unit_price_invoice",
    "unit_price_po", "subtotal", "gst_rate_pct", "gst_amount",
    "grand_total", "currency",
]
TOL = 1.00  # rupees, rounding tolerance for printed totals
PRICE_TOL_PCT = 0.5


def _norm_name(name: str) -> str:
    name = re.sub(r"[^a-z0-9 ]", " ", name.lower())
    drop = {"pvt", "ltd", "limited", "private", "company", "co", "the"}
    return " ".join(w for w in name.split() if w not in drop)


def _parse_date(value):
    """ISO first, then the formats Indian paper actually uses."""
    if not isinstance(value, str):
        return None
    value = value.strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y",
                "%d %b %Y", "%d %B %Y", "%b %d, %Y"):
        try:
            return datetime.strptime(value, fmt).date()
        except ValueError:
            continue
    return None



NUMERIC_FIELDS = [
    "qty_invoiced", "qty_ordered", "qty_received", "unit_price_invoice",
    "unit_price_po", "subtotal", "gst_rate_pct", "gst_amount",
    "grand_total", "po_total", "discount", "round_off",
    "cgst_amount", "sgst_amount", "igst_amount",
]
DATE_FIELDS = ["invoice_date", "po_date", "grn_date"]
CURRENCY_ALIASES = {"INR", "RS", "RS.", "RUPEES", "RUPEE", "\u20b9", "RE", "RE."}
CONFIDENCE_FLOOR = 0.70  # below this a required field goes to a human
GSTIN_RE = re.compile(r"^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")


def _coerce_number(value):
    """Patram may return '29,500' or 'Rs 29500' despite the schema.

    Coerce what is unambiguous, return None for the rest so the packet
    abstains to REVIEW instead of crashing or guessing.
    """
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        cleaned = re.sub(r"(?i)rs\.?|inr|\u20b9|,|\s", "", value)
        try:
            return float(cleaned)
        except ValueError:
            return None
    return None


def _coerce_bool(value):
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, str):
        low = value.strip().lower()
        if low in ("yes", "true", "present", "y"):
            return True
        if low in ("no", "false", "absent", "n"):
            return False
    return None


def _norm_ref(value):
    """PO-501, po 501 and PO/501 are the same reference."""
    return re.sub(r"[^A-Z0-9]", "", str(value).upper()) if value else None


def normalize_fields(f: dict) -> dict:
    """Make reader output safe to validate, whatever reader produced it."""
    out = dict(f)
    for key in NUMERIC_FIELDS:
        if key in out:
            out[key] = _coerce_number(out[key])
    for key in ("signature_present", "goods_damaged"):
        if key in out:
            out[key] = _coerce_bool(out[key])
    cur = out.get("currency")
    if isinstance(cur, str) and cur.strip().upper() in CURRENCY_ALIASES:
        out["currency"] = "INR"
    return out

def validate_packet(f: dict, seen_invoice_keys: set | None = None) -> Verdict:
    """Deterministic rules. HOLD beats REVIEW beats PAY.

    HOLD: money would move on wrong or duplicate paper.
    REVIEW: a person must look, the system abstains from deciding.
    PAY: every check passed.
    """
    f = normalize_fields(f)
    hold: list[str] = []
    review: list[str] = []
    run = passed = 0

    def check(ok: bool):
        nonlocal run, passed
        run += 1
        if ok:
            passed += 1
        return ok

    # Handwritten annotation (H04 finding, round 6): Extract returned
    # annotation_text null, Parse OCR captured the note verbatim.
    # A quantity contradiction is money-critical: HOLD, not REVIEW.
    # Export field names annotation_text/annotation_contradicts are
    # aliases of local handwritten_note/annotation_qty_received.
    note = f.get("handwritten_note") or f.get("annotation_text")
    aq = _coerce_number(f.get("annotation_qty_received"))
    if aq is None and note:
        aq = annotation_from_parse(note)["annotation_qty_received"]
    if aq is not None and f.get("qty_received") is not None and aq != f["qty_received"]:
        hold.append("annotation_qty_contradicts_grn")
        check(False)
    elif str(f.get("annotation_contradicts")).lower() in ("yes", "true"):
        hold.append("annotation_contradicts_printed")
        check(False)
    elif note:
        review.append("handwritten_annotation_present")
        check(False)

    missing = [k for k in REQUIRED if f.get(k) is None]
    check(not missing)
    if missing:
        review.append("missing_or_illegible:" + ",".join(missing))

    if f.get("currency") not in (None, "INR"):
        hold.append("currency_not_inr")
    check(f.get("currency") in (None, "INR"))

    if f.get("po_ref") and f.get("po_no"):
        if not check(_norm_ref(f["po_ref"]) == _norm_ref(f["po_no"])):
            hold.append("po_ref_mismatch")
    if f.get("grn_po_ref") and f.get("po_no"):
        if not check(_norm_ref(f["grn_po_ref"]) == _norm_ref(f["po_no"])):
            hold.append("grn_po_mismatch")

    if seen_invoice_keys is not None and f.get("vendor") and f.get("invoice_no"):
        key = (_norm_name(f["vendor"]), _norm_ref(f["invoice_no"]))
        if not check(key not in seen_invoice_keys):
            hold.append("duplicate_invoice")
        seen_invoice_keys.add(key)
        # Same vendor, same total, same date, different invoice number:
        # the classic re-issued duplicate. A person decides.
        if f.get("grand_total") is not None and f.get("invoice_date"):
            amt_key = ("AMT", _norm_name(f["vendor"]),
                       round(f["grand_total"], 2), str(f["invoice_date"]))
            if amt_key in seen_invoice_keys and "duplicate_invoice" not in hold:
                review.append("possible_duplicate_amount")
                check(False)
            seen_invoice_keys.add(amt_key)

    qi, qo, qr = f.get("qty_invoiced"), f.get("qty_ordered"), f.get("qty_received")
    if None not in (qi, qo):
        if not check(qi <= qo):
            hold.append("invoiced_more_than_ordered")
    if None not in (qi, qr):
        if not check(qi <= qr):
            hold.append("invoiced_more_than_received")
    if qr is not None and qr == 0:
        hold.append("nothing_received")
        check(False)

    pi, pp = f.get("unit_price_invoice"), f.get("unit_price_po")
    if None not in (pi, pp) and pp:
        drift = abs(pi - pp) / pp * 100
        if not check(drift <= PRICE_TOL_PCT):
            hold.append("unit_price_above_po" if pi > pp else "unit_price_differs_from_po")

    if None not in (qi, pi, f.get("subtotal")):
        if not check(abs(qi * pi - f["subtotal"]) <= TOL):
            hold.append("subtotal_arithmetic_error")
    if None not in (f.get("subtotal"), f.get("gst_rate_pct"), f.get("gst_amount")):
        expected_gst = f["subtotal"] * f["gst_rate_pct"] / 100
        if not check(abs(expected_gst - f["gst_amount"]) <= TOL):
            hold.append("gst_amount_error")
    if None not in (f.get("subtotal"), f.get("gst_amount"), f.get("grand_total")):
        expected_total = (f["subtotal"] + f["gst_amount"]
                          - (f.get("discount") or 0)
                          + (f.get("round_off") or 0))
        if not check(abs(expected_total - f["grand_total"]) <= TOL):
            hold.append("grand_total_arithmetic_error")
    # Paying more than the PO total is never right, however clean the
    # invoice arithmetic is (for example a GST rate jump 18 to 28).
    if None not in (f.get("grand_total"), f.get("po_total")):
        if not check(f["grand_total"] <= f["po_total"] + TOL):
            hold.append("grand_total_exceeds_po_total")
    # CGST plus SGST, or IGST alone, must equal the GST charged.
    split = None
    if None not in (f.get("cgst_amount"), f.get("sgst_amount")):
        split = f["cgst_amount"] + f["sgst_amount"]
    elif f.get("igst_amount") is not None:
        split = f["igst_amount"]
    if split is not None and f.get("gst_amount") is not None:
        if not check(abs(split - f["gst_amount"]) <= TOL):
            hold.append("gst_split_error")
    # Zero or negative quantity, price or total must never PAY.
    for key in ("qty_invoiced", "unit_price_invoice", "subtotal",
                "grand_total"):
        if f.get(key) is not None and f[key] <= 0:
            hold.append("nonpositive_" + key)
            check(False)
    if f.get("gst_rate_pct") is not None:
        if not check(f["gst_rate_pct"] in (0, 5, 12, 18, 28)):
            review.append("unusual_gst_rate")

    inv_d, po_d, grn_d = (_parse_date(f.get(k)) for k in
                          ("invoice_date", "po_date", "grn_date"))
    for key, parsed in zip(DATE_FIELDS, (inv_d, po_d, grn_d)):
        if f.get(key) is not None and parsed is None:
            review.append("unparseable_date:" + key)
            check(False)
    if inv_d and po_d:
        if not check(inv_d >= po_d):
            hold.append("invoice_before_po")
    if grn_d and po_d:
        if not check(grn_d >= po_d):
            review.append("grn_before_po")

    if f.get("vendor") and f.get("po_vendor"):
        sim = SequenceMatcher(None, _norm_name(f["vendor"]),
                              _norm_name(f["po_vendor"])).ratio()
        if not check(sim >= 0.85):
            review.append("vendor_name_differs_from_po")

    if f.get("signature_present") is False:
        review.append("signature_missing")
        check(False)
    elif f.get("signature_present") is None:
        review.append("signature_unknown")
        check(False)
    if f.get("goods_damaged") is True:
        review.append("goods_reported_damaged")
        check(False)
    elif f.get("goods_damaged") is None:
        review.append("goods_condition_unknown")
        check(False)
    for key in ("grn_po_ref", "po_vendor"):
        if f.get(key) is None:
            review.append("missing_or_illegible:" + key)
            check(False)
    # Item invoiced must be the item ordered, when both are read.
    if f.get("item") and f.get("po_item"):
        sim = SequenceMatcher(None, _norm_name(str(f["item"])),
                              _norm_name(str(f["po_item"]))).ratio()
        if not check(sim >= 0.60):
            review.append("item_differs_from_po")
    # GSTIN format, when read. A malformed GSTIN means misread or fake.
    gstin = f.get("gstin")
    if gstin is not None and not GSTIN_RE.match(str(gstin).strip().upper()):
        review.append("gstin_format_invalid")
        check(False)
    # Patram native abstention and confidence: use them, do not override.
    for key in f.get("abstained_fields") or []:
        if key in REQUIRED:
            review.append("reader_abstained:" + str(key))
            check(False)
    confidence = f.get("confidence")
    if isinstance(confidence, dict):
        low = [k for k in REQUIRED
               if isinstance(confidence.get(k), (int, float))
               and confidence[k] < CONFIDENCE_FLOOR]
        if low:
            review.append("low_confidence:" + ",".join(sorted(low)))
            check(False)
    elif isinstance(confidence, (int, float)) and confidence < CONFIDENCE_FLOOR:
        review.append("low_confidence:overall")
        check(False)

    if hold:
        return Verdict("HOLD", hold + review, run, passed)
    if review:
        return Verdict("REVIEW", review, run, passed)
    return Verdict("PAY", ["all_checks_passed"], run, passed)


def naive_baseline(f: dict) -> str:
    """What a totals-only check would do. The comparison baseline."""
    if f.get("grand_total") is not None and f.get("po_total") is not None:
        return "PAY" if abs(f["grand_total"] - f["po_total"]) <= TOL else "REVIEW"
    return "REVIEW"
