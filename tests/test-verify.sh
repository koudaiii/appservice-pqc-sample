#!/usr/bin/env bash
# verify-pqc.sh の判定ロジックをネットワークなしで確認する
set -u
cd "$(dirname "$0")/.."
# workspace が noexec の環境向けに一時ディレクトリへコピーして実行する
tmp="$(mktemp -d)"; cp tests/fake-openssl.sh "$tmp/openssl"; chmod +x "$tmp/openssl"
export OPENSSL="$tmp/openssl"
pass=0; fail=0
check() { # check <name> <expected-exit> <grep-pattern> <args...>
  local name="$1" exp="$2" pat="$3"; shift 3
  out="$(bash scripts/verify-pqc.sh "$@" 2>&1)"; rc=$?
  if [[ $rc -eq $exp ]] && grep -qE -- "$pat" <<<"$out"; then echo "ok   $name"; pass=$((pass+1))
  else echo "NG   $name (rc=$rc)"; echo "$out" | sed 's/^/     /'; fail=$((fail+1)); fi
}
check "対応済みフロントエンドは PASS"           0 "RESULT: PASS"                        --host pq.example
check "古典は INFO として表示"                  0 "INFO .*X25519 \(certificate verified\)" --host pq.example
check "未展開のフロントエンドは FAIL"           1 "FAIL .*未展開"                        --host legacy.example
check "minTls 1.3 なのに TLS 1.2 が通れば FAIL" 1 "FAIL .*TLS 1.2 rejected"              --host legacy.example
check "minTls 1.2 指定なら TLS 1.2 成功で PASS" 1 "PASS .*TLS 1.2 accepted"              --host legacy.example --min-tls 1.2
check "証明書エラーは FAIL"                     1 "FAIL .*verify return code 20"         --host badcert.example
check "TLS 1.2 を拒否するなら目印は SKIP"        0 "SKIP +downgrade sentinel .*対象外"     --host pq.example
check "TLS 1.2 の目印があれば PASS"             0 "PASS +downgrade sentinel .*DOWNGRD 01" --host pqpref.example --min-tls 1.2
check "TLS 1.2 の目印がなければ FAIL"           1 "FAIL +downgrade sentinel .*目印なし"   --host nosentinel.example --min-tls 1.2
check "静的 RSA を拒否すれば PASS"              0 "PASS +TLS 1.2 static RSA kx"          --host pqpref.example --min-tls 1.2
check "静的 RSA を受け付ければ INFO"            1 "INFO +TLS 1.2 static RSA kx .*AES256-GCM-SHA384" --host legacy.example --min-tls 1.2
FAKE_NO_KRSA=1 check "静的 RSA を試せない OpenSSL は INFO" 0 "INFO +TLS 1.2 static RSA kx .*未確認" --host pqpref.example --min-tls 1.2
check "JSON Lines 出力"                         1 '^\{"time":.*"host":"legacy.example".*"status":"FAIL"' --host pq.example --host legacy.example --json
check "JSON でも SKIP を出し、判定には含めない" 0 '"status":"PASS".*"result":"SKIP"' --host pq.example --json
FAKE_VERSION=3.4.1 check "OpenSSL 3.4 は実行拒否" 2 "OpenSSL 3.5 以上が必要"             --host pq.example
for reason in local-config timeout handshake; do
  FAKE_TLS12_FAILURE="$reason" check "ambiguous TLS 1.2 failure ($reason) is not policy rejection" 1 "FAIL .*TLS 1.2 rejected" --host pq.example
done
FAKE_RSA_RESET=1 check "RSA connection reset is not proven rejection" 1 "FAIL +TLS 1.2 static RSA kx .*未確認" --host pqpref.example --min-tls 1.2
echo; echo "$pass passed, $fail failed"; ((fail == 0))
