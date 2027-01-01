#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""SkillHub 本地检索台：本地页面 + 同源代理（解决浏览器跨域限制）。

用法：python server.py [--port 18760] [--no-browser]
访问：http://127.0.0.1:18760/
"""
from __future__ import annotations

import argparse
import json
import os
import ssl
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
API_BASE = "https://api.skillhub.cn/api/v1"
DEFAULT_PORT = 18760
UA = "skillhub-desk/1.0 (+local)"

_ctx_lock = threading.Lock()
_ssl_ctx: ssl.SSLContext | None = None


def _ssl_context() -> ssl.SSLContext:
    """默认信任库 + Windows 系统根证书（兼容本机代理的 MITM 证书）。"""
    global _ssl_ctx
    if _ssl_ctx is not None:
        return _ssl_ctx
    with _ctx_lock:
        if _ssl_ctx is None:
            ctx = ssl.create_default_context()
            if hasattr(ssl, "enum_certificates"):
                try:
                    for der, enc, _trust in ssl.enum_certificates("ROOT"):
                        if enc in ("x509_asn", "pkcs_7_asn"):
                            try:
                                if enc == "x509_asn":
                                    ctx.load_verify_locations(
                                        cadata=ssl.DER_cert_to_PEM_cert(der)
                                    )
                            except Exception:
                                continue
                except Exception:
                    pass
            _ssl_ctx = ctx
        return _ssl_ctx


def _fetch_json(url: str, timeout: float = 15.0) -> dict:
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": UA,
            "Origin": "http://127.0.0.1",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout, context=_ssl_context()) as resp:
        payload = resp.read().decode("utf-8", errors="replace")
    data = json.loads(payload)
    return data if isinstance(data, dict) else {}


class Handler(BaseHTTPRequestHandler):
    server_version = "SkillHubDesk/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # 静默访问日志
        pass

    def _log_request(self) -> None:
        """把请求写到 server-requests.log（供排查扩展侧连接问题；超过 300KB 自动清空）。"""
        try:
            path = BASE_DIR / "server-requests.log"
            if path.exists() and path.stat().st_size > 300_000:
                path.write_text("", encoding="utf-8")
            with path.open("a", encoding="utf-8") as f:
                f.write(
                    "%s %s %s origin=%r ua=%r\n"
                    % (
                        time.strftime("%Y-%m-%d %H:%M:%S"),
                        self.command,
                        self.path,
                        self.headers.get("Origin"),
                        (self.headers.get("User-Agent") or "")[:90],
                    )
                )
        except Exception:
            pass

    def _send(self, code: int, body: bytes, ctype: str) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        # 只读接口，放开跨源读取：WorkBuddy 侧边栏扩展（宿主渲染层）需要直接 fetch 本机 API
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self._log_request()
        self._send(204, b"", "text/plain; charset=utf-8")

    def _json(self, code: int, obj: dict) -> None:
        self._send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def do_GET(self) -> None:  # noqa: N802
        self._log_request()
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path in ("/", "/index.html"):
            try:
                html = (BASE_DIR / "index.html").read_bytes()
            except OSError:
                self._send(500, b"index.html missing", "text/plain; charset=utf-8")
                return
            self._send(200, html, "text/html; charset=utf-8")
            return

        if path == "/api/health":
            self._json(200, {"ok": True, "service": "skillhub-desk"})
            return

        if path == "/api/search":
            q = (qs.get("q") or [""])[0].strip()
            if not q:
                self._json(200, {"results": []})
                return
            limit = self._clamp_int((qs.get("limit") or ["24"])[0], 1, 50, 24)
            url = f"{API_BASE}/search?" + urllib.parse.urlencode({"q": q, "limit": limit})
            self._proxy(url)
            return

        if path == "/api/showcase":
            kind = (qs.get("kind") or ["hot"])[0].strip().lower()
            allowed = {"hot", "trending", "newest", "featured", "recommended"}
            if kind not in allowed:
                self._json(400, {"error": "unsupported kind"})
                return
            limit = self._clamp_int((qs.get("limit") or ["24"])[0], 1, 50, 24)
            url = f"{API_BASE}/showcase/{kind}?" + urllib.parse.urlencode({"limit": limit})
            self._proxy(url)
            return

        self._json(404, {"error": "not found"})

    @staticmethod
    def _clamp_int(raw: str, lo: int, hi: int, default: int) -> int:
        try:
            v = int(raw)
        except (TypeError, ValueError):
            return default
        return max(lo, min(hi, v))

    def _proxy(self, url: str) -> None:
        try:
            data = _fetch_json(url)
        except urllib.error.HTTPError as e:
            self._json(502, {"error": f"upstream HTTP {e.code}"})
            return
        except Exception as e:  # noqa: BLE001
            self._json(502, {"error": f"upstream failed: {type(e).__name__}: {e}"})
            return
        self._json(200, data)


def _already_running(port: int) -> bool:
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/health", headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=1.5) as r:
            data = json.loads(r.read().decode("utf-8", errors="replace"))
            return bool(data.get("ok"))
    except Exception:
        return False


def main() -> int:
    ap = argparse.ArgumentParser(description="SkillHub 本地检索台")
    ap.add_argument("--port", type=int, default=int(os.environ.get("SKILLHUB_DESK_PORT", DEFAULT_PORT)))
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()
    port = args.port
    url = f"http://127.0.0.1:{port}/"

    if _already_running(port):
        print(f"SkillHub 检索台已在运行：{url}")
        if not args.no_browser:
            webbrowser.open(url)
        return 0

    httpd = None
    for candidate in range(port, port + 20):
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", candidate), Handler)
            port = candidate
            url = f"http://127.0.0.1:{port}/"
            break
        except OSError:
            continue
    if httpd is None:
        print("无法绑定本地端口（18760-18779 均被占用）", file=sys.stderr)
        return 1

    print(f"SkillHub 检索台已启动：{url}")
    print("关闭此窗口或按 Ctrl+C 停止服务。")
    if not args.no_browser:
        threading.Thread(target=lambda: (time.sleep(0.4), webbrowser.open(url)), daemon=True).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
