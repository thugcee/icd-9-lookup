#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ -f icd9.txt ]] || python3 fetch_and_format.py
fzf --delimiter=$'\t' --with-nth=2.. --prompt='ICD9 > ' "$@" < icd9.txt | cut -f1
