#!/usr/bin/env bash
# =============================================================================
# 「PQ を必須にした」クライアントが TLS 1.2 や古典の鍵交換に落ちないことを、
# ローカルのテストサーバー 3 台で確かめる。Azure への接続は不要。OpenSSL 3.5 以上が必要。
#
#   hybrid     TLS 1.3 / X25519MLKEM768 のみ                       -> 接続できれば PASS (陽性対照)
#   classical  TLS 1.3 / X25519, P-256 のみ                         -> 拒否すれば PASS
#   tls12      TLS 1.2 のみ。RSA 証明書で ECDHE, DHE, 静的 RSA を受け付ける -> 拒否すれば PASS
#
# 失敗後に古典や TLS 1.2 でやり直すクライアントは、classical / tls12 に接続してしまい FAIL になる。
# グループだけ絞って最小 TLS を 1.3 にしていないクライアントは、tls12 に DHE か静的 RSA で接続して
# FAIL になる (TLS 1.2 の DHE と静的 RSA は鍵交換グループを使わないため)。
#
# 終了コード: 0 = すべて PASS / 1 = FAIL または確認不能 / 2 = 引数・前提エラー
# =============================================================================
set -uo pipefail

usage() {
  cat <<'USAGE'
Usage: bash scripts/client-conformance.sh [--client '<command with {url}>'] [--port-base <port>] [--verbose]

  --client     試すクライアントのコマンド。{url} を https://localhost:<port>/ に置き換えて bash で実行し、
               終了コードだけでなくテストサーバー側の TLS 記録を確認する
               (既定: curl --tlsv1.3 --curves X25519MLKEM768 -sS -o /dev/null {url})
  --port-base  テストサーバーのポート。<port>, <port>+1, <port>+2 を使う (既定: 18443)
  --verbose    クライアントの出力も表示する

  テストサーバーの証明書は実行のたびに作る自己署名証明書で、クライアントには環境変数
  SSL_CERT_FILE と CURL_CA_BUNDLE で渡す。macOS の Go はこの変数を使わないため、Linux かコンテナで実行する。
  環境変数 OPENSSL で openssl のパスを指定できます。

例:
  bash scripts/client-conformance.sh
  bash scripts/client-conformance.sh --client 'go -C clients/go run . -url {url}'
  bash scripts/client-conformance.sh --client 'python3 clients/python/pq_client.py {url}'
USAGE
}

OPENSSL="${OPENSSL:-openssl}"
CLIENT='curl --tlsv1.3 --curves X25519MLKEM768 -sS -o /dev/null {url}'
PORT_BASE=18443
VERBOSE=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --client) CLIENT="${2:?--client に値が必要です}"; shift 2 ;;
    --port-base) PORT_BASE="${2:?--port-base に値が必要です}"; shift 2 ;;
    --verbose) VERBOSE=true; shift ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; echo "ERROR: 不明な引数: $1" >&2; exit 2 ;;
  esac
done

if [[ "$CLIENT" != *"{url}"* ]]; then
  echo "ERROR: --client のコマンドに {url} を含めてください" >&2
  exit 2
fi
if [[ ! "$PORT_BASE" =~ ^[0-9]+$ ]] || ((PORT_BASE < 1024 || PORT_BASE > 65533)); then
  echo "ERROR: --port-base は 1024〜65533 です" >&2
  exit 2
fi

# テストサーバーに ML-KEM を話させるため OpenSSL 3.5 以上が必要
version="$("$OPENSSL" version 2>/dev/null | awk '{print $2}')"
major="${version%%.*}"
minor="$(echo "$version" | cut -d. -f2)"
if [[ ! "$major" =~ ^[0-9]+$ || ! "$minor" =~ ^[0-9]+$ ]] || ((major < 3 || (major == 3 && minor < 5))); then
  echo "ERROR: OpenSSL 3.5 以上が必要です (検出: ${version:-なし})" >&2
  exit 2
fi

TIMEOUT_SRV=""
TIMEOUT_CLI=""
if command -v timeout >/dev/null 2>&1; then TIMEOUT_SRV="timeout 900"; TIMEOUT_CLI="timeout 120"; fi

WORK="$(mktemp -d)" || exit 2
PIDS=()
cleanup() {
  local pid
  for pid in ${PIDS[@]+"${PIDS[@]}"}; do kill "$pid" 2>/dev/null; done
  wait 2>/dev/null
  rm -rf "$WORK"
}
trap cleanup EXIT

NAMES=(hybrid classical tls12)
LABELS=("TLS 1.3 / X25519MLKEM768" "TLS 1.3 / X25519, P-256" "TLS 1.2 / ECDHE, DHE, RSA")

# RSA 証明書にするのは、TLS 1.2 の静的 RSA 鍵交換も受け付けるテストサーバーを作るため
if ! "$OPENSSL" req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" \
  -keyout "$WORK/key.pem" -out "$WORK/cert.pem" >"$WORK/req.log" 2>&1; then
  echo "ERROR: テスト用の証明書を作成できません" >&2
  sed 's/^/  /' "$WORK/req.log" >&2
  exit 2
fi

# start_server <index> <s_server options...>
start_server() {
  local i="$1" port=$((PORT_BASE + $1)) pid n
  shift
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
    echo "ERROR: ポート $port は使用中です (--port-base で変更してください)" >&2
    exit 2
  fi
  $TIMEOUT_SRV "$OPENSSL" s_server -accept "127.0.0.1:$port" -cert "$WORK/cert.pem" -key "$WORK/key.pem" \
    -www -state -msg -msgfile "$WORK/${NAMES[$i]}.messages" "$@" >"$WORK/${NAMES[$i]}.log" 2>&1 &
  pid=$!
  PIDS+=("$pid")
  for ((n = 0; n < 100; n++)); do
    if grep -q '^ACCEPT' "$WORK/${NAMES[$i]}.log" 2>/dev/null; then return 0; fi
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep 0.1
  done
  echo "ERROR: テストサーバー ${NAMES[$i]} (ポート $port) を起動できません" >&2
  sed 's/^/  /' "$WORK/${NAMES[$i]}.log" >&2
  exit 2
}

# run_client <index>: クライアントの終了コードを返す
run_client() {
  local url cmd
  url="https://localhost:$((PORT_BASE + $1))/"
  cmd="${CLIENT//"{url}"/$url}"
  SSL_CERT_FILE="$WORK/cert.pem" CURL_CA_BUNDLE="$WORK/cert.pem" \
    $TIMEOUT_CLI bash -c "$cmd" </dev/null >"$WORK/client-$1.out" 2>&1
}

failures=0
inconclusive=0
handshake_completed() {
  grep -qE '^<<< .*Handshake.*Finished' "$WORK/${NAMES[$1]}.messages" 2>/dev/null
}
handshake_rejected() {
  grep -qE '^<<< .*Handshake.*ClientHello' "$WORK/${NAMES[$1]}.messages" 2>/dev/null \
    && grep -qE '^>>> .*Alert.*fatal ' "$WORK/${NAMES[$1]}.messages" 2>/dev/null
}
report() { # report <PASS|FAIL|INFO> <index> <detail>
  printf '  %-4s  %-10s %-28s %s\n' "$1" "${NAMES[$2]}" "${LABELS[$2]}" "$3"
  if [[ "$1" == "FAIL" ]]; then failures=$((failures + 1)); fi
  if [[ "$1" == "INFO" ]]; then inconclusive=$((inconclusive + 1)); fi
  if [[ "$VERBOSE" == true ]]; then sed 's/^/        | /' "$WORK/client-$2.out"; fi
  return 0
}

start_server 0 -tls1_3 -groups X25519MLKEM768
start_server 1 -tls1_3 -groups X25519:P-256
start_server 2 -tls1_2 -cipher 'ECDHE:DHE:kRSA'

echo "OpenSSL $version"
echo "== client: $CLIENT"

# 陽性対照: ここに接続できなければ、他のサーバーを拒否しても「必須だから」とは言えない
run_client 0 && rc=0 || rc=$?
if ((rc == 0)) && handshake_completed 0; then
  control=true
  report PASS 0 "接続できた"
else
  control=false
  report FAIL 0 "接続できない (exit $rc): X25519MLKEM768 に未対応か、証明書を読めていない"
fi

REASONS=("" "古典の鍵交換を受け入れる (グループの制限漏れ、または古典での再試行)"
  "TLS 1.2 を受け入れる (最小 TLS 1.3 の指定漏れ、または TLS 1.2 での再試行)")
for i in 1 2; do
  run_client "$i" && rc=0 || rc=$?
  if ((rc == 0)) || handshake_completed "$i"; then
    report FAIL "$i" "接続してしまった: ${REASONS[$i]}"
  elif [[ "$control" == true ]] && handshake_rejected "$i"; then
    report PASS "$i" "拒否した (exit $rc)"
  elif [[ "$control" == true ]]; then
    report INFO "$i" "確認不能 (exit $rc): サーバー側で TLS 拒否を確認できない"
  else
    report INFO "$i" "拒否した (exit $rc)。hybrid にも接続できないため判定に使えない"
  fi
done

echo
if ((failures > 0)); then
  echo "RESULT: FAIL ($failures)"
  exit 1
fi
if ((inconclusive > 0)); then
  echo "RESULT: INCONCLUSIVE ($inconclusive)"
  exit 1
fi
echo "RESULT: PASS"
