#!/usr/bin/env bash
# client-conformance.sh の判定ロジックを、OpenSSL とネットワークなしで確認する
set -u
cd "$(dirname "$0")/.."
# workspace が noexec の環境向けに一時ディレクトリへコピーして実行する
tmp="$(mktemp -d)"
cp tests/fake-openssl.sh "$tmp/openssl"; cp tests/fake-client.sh "$tmp/client"; chmod +x "$tmp/openssl" "$tmp/client"
export OPENSSL="$tmp/openssl" FAKE_STATE="$tmp/state"; mkdir -p "$FAKE_STATE"
CLIENT="$tmp/client {url}"
pass=0; fail=0
check() { # check <name> <expected-exit> <grep-pattern> <FAKE_ACCEPTS> <args...>
  local name="$1" exp="$2" pat="$3" acc="$4"; shift 4
  out="$(FAKE_ACCEPTS="$acc" bash scripts/client-conformance.sh "$@" 2>&1)"; rc=$?
  if [[ $rc -eq $exp ]] && grep -qE -- "$pat" <<<"$out"; then echo "ok   $name"; pass=$((pass+1))
  else echo "NG   $name (rc=$rc)"; echo "$out" | sed 's/^/     /'; fail=$((fail+1)); fi
}
check "ハイブリッドだけに接続するクライアントは PASS" 0 "RESULT: PASS"                     hybrid                 --client "$CLIENT" --port-base 20010
check "TLS 1.2 に接続すれば FAIL"                    1 "FAIL +tls12 .*最小 TLS 1.3"        hybrid,tls12           --client "$CLIENT" --port-base 20020
check "古典に接続すれば FAIL"                        1 "FAIL +classical .*古典"            hybrid,classical       --client "$CLIENT" --port-base 20030
check "陽性対照が失敗したら他は判定に使わない"       1 "INFO +tls12 .*判定に使えない"       ""                     --client "$CLIENT" --port-base 20040
check "陽性対照が失敗しても接続したものは FAIL"     1 "FAIL +classical"                   classical              --client "$CLIENT" --port-base 20050
check "--verbose でクライアントの出力を表示"         0 "\| connected \(hybrid\)"           hybrid                 --client "$CLIENT" --port-base 20060 --verbose
FAKE_HTTP_ERROR=1 check "HTTP error after a negative-control handshake cannot pass" 1 "FAIL +classical" hybrid,classical,tls12 --client "$CLIENT" --port-base 20130
FAKE_LOCAL_FAILURE=1 check "unobserved negative-control failure remains inconclusive" 1 "INFO +classical .*確認不能" hybrid --client "$CLIENT" --port-base 20140
check "{url} のないコマンドは引数エラー"            2 "\{url\} を含めて"                   hybrid                 --client "$tmp/client" --port-base 20070
FAKE_SERVER_FAIL=1 check "テストサーバーが起動しなければ前提エラー" 2 "起動できません"  hybrid  --client "$CLIENT" --port-base 20080
FAKE_REQ_FAIL=1 check "証明書を作れなければ前提エラー"      2 "証明書を作成できません"     hybrid  --client "$CLIENT" --port-base 20090
FAKE_VERSION=3.4.1 check "OpenSSL 3.4 は実行拒否"           2 "OpenSSL 3.5 以上が必要"    hybrid  --client "$CLIENT" --port-base 20100
# 使用中のポート: 実際にソケットを開いておく
timeout 15 python3 -c 'import socket,time; s=socket.socket(); s.bind(("127.0.0.1",20110)); s.listen(1); time.sleep(10)' &
for _ in 1 2 3 4 5 6 7 8 9 10; do (exec 3<>/dev/tcp/127.0.0.1/20110) 2>/dev/null && break; sleep 0.2; done
check "使用中のポートは前提エラー"                  2 "ポート 20110 は使用中"             hybrid                 --client "$CLIENT" --port-base 20110
# 後片付け: 終了後にテストサーバー (fake では "sleep 60") が残っていないこと (Linux の /proc で確認)
if [[ -d /proc/self ]]; then
  servers_left() { python3 -c 'import os
n = 0
for p in filter(str.isdigit, os.listdir("/proc")):
    try: n += open(f"/proc/{p}/cmdline", "rb").read() == b"sleep\x0060\x00"
    except OSError: pass
print(n)'; }
  before="$(servers_left)"
  FAKE_ACCEPTS=hybrid bash scripts/client-conformance.sh --client "$CLIENT" --port-base 20120 >/dev/null 2>&1
  sleep 0.3; after="$(servers_left)"
  if [[ "$after" -le "$before" ]]; then echo "ok   終了時にテストサーバーを止める"; pass=$((pass+1))
  else echo "NG   終了時にテストサーバーを止める (残り $((after - before)))"; fail=$((fail+1)); fi
fi
echo; echo "$pass passed, $fail failed"; ((fail == 0))
