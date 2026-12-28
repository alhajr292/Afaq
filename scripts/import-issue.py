#!/usr/bin/env python3
"""يحوّل ملف PDF إلى صور صفحات سريعة التحميل: import-issue.py <pdf> <رقم العدد>. يلزم poppler وPillow."""
import io, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

pdf, number = sys.argv[1], int(sys.argv[2])
out = os.path.join(os.path.dirname(__file__), '..', 'data', 'pages', str(number))
os.makedirs(os.path.join(out, 't'), exist_ok=True)
info = subprocess.run(['pdfinfo', pdf], capture_output=True, text=True, check=True).stdout
count = int(next(l for l in info.splitlines() if l.startswith('Pages')).split()[1])

def page(n):
    ppm = subprocess.run(['pdftoppm', '-f', str(n), '-l', str(n), '-scale-to-y', '1560', '-scale-to-x', '-1', pdf], capture_output=True, check=True).stdout
    image = Image.open(io.BytesIO(ppm)).convert('RGB')
    image.save(os.path.join(out, f'{n}.webp'), quality=66, method=4)
    image.thumbnail((9999, 400))
    image.save(os.path.join(out, 't', f'{n}.webp'), quality=60)

with ThreadPoolExecutor(max(1, (os.cpu_count() or 2) - 1)) as pool:
    list(pool.map(page, range(1, count + 1)))
print(number, count)
