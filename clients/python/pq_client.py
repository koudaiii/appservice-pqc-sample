"""pq-only HTTPS client for Azure App Service (Python 3.15+, OpenSSL 3.5+).

X25519MLKEM768 だけを提示し、ハイブリッド鍵交換で確立できなければリクエストを送らずに失敗する。

    python3 pq_client.py https://<app>.azurewebsites.net/
    python3 pq_client.py https://<app>.azurewebsites.net/ --mode preferred

終了コード: 0 = 成功 / 1 = PQ で確立できない・HTTP エラー / 2 = 実行環境・引数エラー
"""
from __future__ import annotations

import argparse
import http.client
import json
import ssl
import sys
import urllib.parse

HYBRID = "X25519MLKEM768"


class NotHybridError(ssl.SSLError):
    pass


def check_runtime() -> str | None:
    """ハイブリッド鍵交換を指定・確認できる環境かを返す (問題なければ None)。"""
    if not hasattr(ssl.SSLContext, "set_groups") or not hasattr(ssl.SSLSocket, "group"):
        return f"Python 3.15 以上が必要です (検出: {sys.version.split()[0]})"
    if ssl.OPENSSL_VERSION_INFO < (3, 5):
        return f"OpenSSL 3.5 以上にリンクされた Python が必要です (検出: {ssl.OPENSSL_VERSION})"
    return None


def make_context(mode: str) -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    ctx.minimum_version = ssl.TLSVersion.TLSv1_3
    if mode == "only":
        # 提示するグループをハイブリッド 1 つに絞る (key_share もこの 1 つだけになる)
        ctx.set_groups(HYBRID)
    return ctx


def evaluate(mode: str, tls_version: str | None, group: str | None) -> str | None:
    """確立した接続が要件を満たすかを判定する (満たさなければ理由を返す)。"""
    if tls_version != "TLSv1.3":
        return f"TLS 1.3 ではありません: {tls_version}"
    if mode == "only" and (group or "").lower() != HYBRID.lower():
        return f"鍵交換が {HYBRID} ではありません: {group}"
    return None


class PQHTTPSConnection(http.client.HTTPSConnection):
    """handshake 直後、リクエストを送る前に鍵交換を検査する。"""

    def __init__(self, host: str, mode: str, **kw):
        super().__init__(host, context=make_context(mode), **kw)
        self.mode = mode

    def connect(self) -> None:
        super().connect()
        reason = evaluate(self.mode, self.sock.version(), self.sock.group())
        if reason:
            self.close()
            raise NotHybridError(reason)


def run(url: str, mode: str) -> dict:
    u = urllib.parse.urlsplit(url)
    result = {"url": url, "mode": mode, "ok": False}
    conn = PQHTTPSConnection(u.netloc, mode, timeout=30)
    try:
        conn.connect()
        result["tlsVersion"] = conn.sock.version()
        result["group"] = conn.sock.group()
        conn.request("GET", u.path or "/")
        resp = conn.getresponse()
        resp.read()
        result["httpStatus"] = resp.status
        result["ok"] = resp.status < 500
    except (OSError, http.client.HTTPException) as e:
        # 古典の鍵交換で再接続はしない
        result["error"] = f"{type(e).__name__}: {e}"
    finally:
        conn.close()
    return result


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("url")
    ap.add_argument("--mode", choices=["only", "preferred"], default="only")
    args = ap.parse_args(argv)
    if not args.url.startswith("https://"):
        ap.error("https:// の URL を指定してください")

    problem = check_runtime()
    if problem:
        print(json.dumps({"url": args.url, "ok": False, "error": problem}, ensure_ascii=False))
        return 2

    result = run(args.url, args.mode)
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
