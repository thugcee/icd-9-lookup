#!/usr/bin/env python3
import argparse
import gzip
import json
import os
import re
import sys
import tempfile
import urllib.request
import zlib
from xml.etree import ElementTree as ET

DEFAULT_URL = (
    "https://slowniki.nfz.gov.pl/WersjeSlownikow/PobierzXml"
    "?nrGen=94&kodSlownika=ICD9&idWersji=7447"
)
MAX_BYTES = 50 * 1024 * 1024


def download(url):
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla",
            "Accept-Encoding": "gzip, deflate",
        },
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = resp.read(MAX_BYTES + 1)
        encoding = (resp.headers.get("Content-Encoding") or "").lower()

    if len(data) > MAX_BYTES:
        raise RuntimeError(f"response larger than {MAX_BYTES} bytes; aborting")
    if not data:
        raise RuntimeError("empty response")

    if encoding == "gzip":
        data = gzip.decompress(data)
    elif encoding == "deflate":
        try:
            data = zlib.decompress(data)
        except zlib.error:
            data = zlib.decompress(data, -zlib.MAX_WBITS)
    elif encoding not in ("", "identity"):
        raise RuntimeError(f"unsupported Content-Encoding: {encoding}")

    return data


def clean(value):
    return " ".join((value or "").split())


def parse_entries(xml_bytes):
    root = ET.fromstring(xml_bytes)
    entries = []
    skipped = 0
    for entry in root.findall("pozycja_slownika"):
        if entry.get("status") != "A":
            skipped += 1
            continue
        code = clean(entry.get("kod"))
        name = clean(entry.get("nazwa"))
        if not code or not name:
            skipped += 1
            continue
        entries.append((code, name))
    return root.attrib, entries, skipped


def select_procedures(entries):
    codes = {code for code, _ in entries}
    prefixes = set()
    for code in codes:
        for i in range(1, len(code)):
            prefixes.add(code[:i])

    def is_procedure(code):
        if code in prefixes:
            return False
        if re.fullmatch(r"[A-Za-z]+", code):
            return False
        if re.fullmatch(r"\d+", code):
            return False
        return True

    return [(code, name) for code, name in entries if is_procedure(code)]


def serialize_js(meta, entries):
    js_meta = {
        "typ": meta.get("typ"),
        "wersja": meta.get("wersja"),
        "symbol": meta.get("symbol"),
        "edycja": meta.get("edycja"),
        "czas_pub": meta.get("czas_pub"),
        "count": len(entries),
    }
    pairs = json.dumps(entries, ensure_ascii=False, separators=(",", ":"))
    return (
        "window.ICD9_META = "
        + json.dumps(js_meta, ensure_ascii=False, separators=(",", ":"))
        + ";\nwindow.ICD9 = "
        + pairs
        + ";\n"
    )


def write_atomic(path, text):
    directory = os.path.dirname(os.path.abspath(path))
    fd, tmp = tempfile.mkstemp(dir=directory, prefix=".icd9-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass
        raise


def main():
    parser = argparse.ArgumentParser(
        description="Download the NFZ ICD9 dictionary, flatten it to TSV, and emit a browser data file.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument("--url", default=DEFAULT_URL, help="dictionary URL")
    parser.add_argument(
        "--output",
        default=None,
        help="TSV output file (disabled unless provided)",
    )
    parser.add_argument("--js-output", default="data.js", help="JS data file")
    parser.add_argument(
        "--js-all",
        action="store_true",
        help="put all active entries (including chapter headings) in the JS file",
    )
    args = parser.parse_args()

    try:
        xml_bytes = download(args.url)
        meta, entries, skipped = parse_entries(xml_bytes)
    except Exception as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    if not entries:
        print("error: no active entries found", file=sys.stderr)
        return 1

    procedures = entries if args.js_all else select_procedures(entries)

    if args.output:
        write_atomic(args.output, "\n".join(f"{code}\t{name}" for code, name in entries) + "\n")
    write_atomic(args.js_output, serialize_js(meta, procedures))

    print(
        f"typ={meta.get('typ')} wersja={meta.get('wersja')} "
        f"symbol={meta.get('symbol')} edycja={meta.get('edycja')} "
        f"czas_pub={meta.get('czas_pub')}"
    )
    if args.output:
        print(f"wrote {len(entries)} active entries to {args.output} (skipped {skipped})")
    else:
        print(f"skipped TSV output for {len(entries)} active entries (skipped {skipped})")
    print(f"wrote {len(procedures)} procedures to {args.js_output}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
