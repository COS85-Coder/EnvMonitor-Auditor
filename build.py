#!/usr/bin/env python3
"""Build 环境监测报告批量修约与自查助手 v1.2.

Outputs (written to the repository root, which GitHub Pages serves):
  index.html, manifest.webmanifest, sw.js, icon-192.png, icon-512.png
  dist/环境监测报告批量修约与自查助手_v1.2.html   standalone single file (works from file://)

Usage: python3 build.py
"""
import json
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
PWA = ROOT  # GitHub Pages serves the repository root
DIST = ROOT / "dist"
SINGLE = DIST / "环境监测报告批量修约与自查助手_v1.2.html"

PWA_HEAD = (
    '<link rel="manifest" href="manifest.webmanifest">\n'
    '<link rel="icon" type="image/png" sizes="192x192" href="icon-192.png">\n'
    '<link rel="apple-touch-icon" href="icon-192.png">\n'
    '<meta name="apple-mobile-web-app-capable" content="yes">\n'
    '<meta name="mobile-web-app-capable" content="yes">\n'
    '<meta name="apple-mobile-web-app-title" content="监测自查">\n'
    '<script>window.__EMA_PWA__=true;</script>'
)

MANIFEST = {
    "name": "环境监测报告批量修约与自查助手",
    "short_name": "监测自查",
    "description": "离线批量修约、未检出规则、标准限值达标判定与报出前自查",
    "lang": "zh-CN",
    "start_url": "./",
    "scope": "./",
    "display": "standalone",
    "orientation": "any",
    "background_color": "#f3f6f8",
    "theme_color": "#0f4f57",
    "icons": [
        {"src": "./icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any maskable"},
        {"src": "./icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"},
    ],
}

SW = r"""/* EnvMonitor Auditor v1.2 — offline-first service worker */
const CACHE = 'envmonitor-auditor-v1.2';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined));
      return hit || net;
    })
  );
});
"""


def make_icon(size: int, path: Path) -> None:
    s = size * 4  # supersample
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.2), fill=(15, 79, 87, 255))
    # droplet
    cx = s * 0.46
    top = s * 0.14
    r = s * 0.19
    cy = s * 0.56
    d.polygon([(cx, top), (cx - r * 0.98, cy - r * 0.1), (cx + r * 0.98, cy - r * 0.1)], fill=(255, 255, 255, 255))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 255, 255, 255))
    d.polygon([(cx, top + s * 0.07), (cx - r * 0.62, cy), (cx + r * 0.62, cy)], fill=(31, 160, 166, 255))
    d.ellipse([cx - r * 0.62, cy - r * 0.62, cx + r * 0.62, cy + r * 0.62], fill=(31, 160, 166, 255))
    # check mark
    w = int(s * 0.055)
    pts = [(s * 0.50, s * 0.60), (s * 0.60, s * 0.70), (s * 0.80, s * 0.46)]
    d.line(pts, fill=(242, 179, 61, 255), width=w, joint="curve")
    for p in pts:
        d.ellipse([p[0] - w / 2, p[1] - w / 2, p[0] + w / 2, p[1] + w / 2], fill=(242, 179, 61, 255))
    # baseline
    d.rounded_rectangle([s * 0.26, s * 0.82, s * 0.74, s * 0.86], radius=int(s * 0.02), fill=(191, 230, 230, 255))
    img.resize((size, size), Image.LANCZOS).save(path, optimize=True)


def bundle(pwa: bool) -> str:
    tpl = (SRC / "template.html").read_text(encoding="utf-8")
    parts = {
        "/*__INLINE_CSS__*/": "styles.css",
        "/*__INLINE_ENGINE__*/": "engine.js",
        "/*__INLINE_APP__*/": "app.js",
    }
    out = tpl.replace("<!--__PWA_HEAD__-->", PWA_HEAD if pwa else '<link rel="icon" href="data:,">')
    for marker, fn in parts.items():
        if marker not in out:
            raise SystemExit(f"marker missing: {marker}")
        content = (SRC / fn).read_text(encoding="utf-8")
        if "</script" in content.lower():
            raise SystemExit(f"{fn} contains </script")
        out = out.replace(marker, content)
    return out


def main() -> None:
    DIST.mkdir(exist_ok=True)
    SINGLE.write_text(bundle(False), encoding="utf-8")
    (PWA / "index.html").write_text(bundle(True), encoding="utf-8")
    (PWA / "manifest.webmanifest").write_text(json.dumps(MANIFEST, ensure_ascii=False, indent=2), encoding="utf-8")
    (PWA / "sw.js").write_text(SW, encoding="utf-8")
    make_icon(192, PWA / "icon-192.png")
    make_icon(512, PWA / "icon-512.png")
    for p in [SINGLE, *[ROOT / n for n in ("index.html", "manifest.webmanifest", "sw.js", "icon-192.png", "icon-512.png")]]:
        print(f"{p.relative_to(ROOT)}  {p.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
