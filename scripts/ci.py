#!/usr/bin/env python3
"""Пуска проверка в GitHub и показва грешното като бележка към изданието: логът се чете само с профил, а бележките — от всеки.

    python3 scripts/ci.py e2e-import.py webkit
"""
import subprocess
import sys
from pathlib import Path

run = subprocess.Popen([sys.executable, str(Path(__file__).parent / sys.argv[1]), *sys.argv[2:]], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace')
lines = []
for line in run.stdout:
    print(line, end='', flush=True)
    lines.append(line.rstrip())
code = run.wait()
if code:
    wrong = [x for x in lines if x.startswith('✗')]
    last = [x for x in lines if x.strip()][-24:] if 'Traceback (most recent call last):' in lines else []
    good = [x for x in lines if x.startswith('✓')][-1:]
    text = '\n'.join([*wrong, *good, *last])[:3800]
    print(f"::error title={' '.join(sys.argv[1:3])}::" + text.replace('%', '%25').replace('\r', '').replace('\n', '%0A'), flush=True)
sys.exit(code)
