#!/usr/bin/env bash
# =============================================================================
# App Service の受信 TLS が PQ ハイブリッド鍵交換 (X25519MLKEM768) で確立できるかを確認する。
# OpenSSL 3.5 以上が必要。
#
# App Service はハイブリッドを「必須」にできない (古典の鍵交換も受け付ける)。
# そのため Front Door 版と違い、古典グループでの接続は FAIL ではなく INFO として表示する。
#
#   PASS/FAIL       X25519MLKEM768 のみを提示した handshake が成功し、証明書検証が通るか
#   INFO            古典グループのみの handshake (App Service では成功するのが仕様)
#   PASS/FAIL       TLS 1.2 (最小 1.3: peer の protocol_version alert の観測、最小 1.2: 接続成功)
#   PASS/FAIL/SKIP  TLS 1.2 で確立したとき、ServerHello.random の末尾 8 バイトがダウングレード保護の
#                   目印 (44 4F 57 4E 47 52 44 01 = "DOWNGRD" + 01、RFC 8446 §4.1.3) になっているか。
#                   目印があれば、TLS 1.3 クライアントは TLS 1.2 に落とされても検知して中断する。
#                   TLS 1.2 を受け付けないなら SKIP
#   PASS/FAIL/INFO  TLS 1.2 の静的 RSA 鍵交換を拒否するか (単なる切断等は未確認として FAIL)
#
# 終了コード: 0 = すべて PASS / 1 = FAIL あり / 2 = 引数・前提エラー
# =============================================================================
set -uo pipefail

usage() {
  cat <<'USAGE'
Usage: bash scripts/verify-pqc.sh --host <fqdn> [--host <fqdn> ...] [--min-tls 1.2|1.3]
                                  [--port <port>] [--compare-hybrid-groups] [--json]

  --host     App Service のホスト名 (例: myapp.azurewebsites.net, myapp.scm.azurewebsites.net,
             www.contoso.com)。複数指定可
  --min-tls  App Service に設定した最小 TLS バージョン (既定: 1.3)
  --port     接続ポート (既定: 443)
  --compare-hybrid-groups  追加のハイブリッド群を個別に比較する
  --json     結果を 1 行 1 ホストの JSON Lines で出力 (監視ツール向け)
  環境変数 OPENSSL で openssl のパスを指定できます。
USAGE
}

OPENSSL="${OPENSSL:-openssl}"
MIN_TLS="1.3"
PORT=443
JSON=false
COMPARE_GROUPS=false
HOSTS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) HOSTS+=("${2:?--host に値が必要です}"); shift 2 ;;
    --min-tls) MIN_TLS="${2:?--min-tls に値が必要です}"; shift 2 ;;
    --port) PORT="${2:?--port に値が必要です}"; shift 2 ;;
    --compare-hybrid-groups) COMPARE_GROUPS=true; shift ;;
    --json) JSON=true; shift ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; echo "ERROR: 不明な引数: $1" >&2; exit 2 ;;
  esac
done

if [[ ${#HOSTS[@]} -eq 0 ]]; then usage >&2; exit 2; fi
if [[ "$MIN_TLS" != "1.2" && "$MIN_TLS" != "1.3" ]]; then
  echo "ERROR: --min-tls は 1.2 か 1.3 です" >&2
  exit 2
fi

# ML-KEM を話せない OpenSSL で試すと、どのサーバーも「非対応」に見えてしまう
version="$("$OPENSSL" version 2>/dev/null | awk '{print $2}')"
major="${version%%.*}"
minor="$(echo "$version" | cut -d. -f2)"
if [[ ! "$major" =~ ^[0-9]+$ || ! "$minor" =~ ^[0-9]+$ ]] || ((major < 3 || (major == 3 && minor < 5))); then
  echo "ERROR: OpenSSL 3.5 以上が必要です (検出: ${version:-なし})" >&2
  echo "  例: docker run --rm -v \"\$PWD\":/w -w /w alpine:3.22 sh -c 'apk add -q bash openssl && bash scripts/verify-pqc.sh --host <fqdn>'" >&2
  exit 2
fi

TIMEOUT=""
if command -v timeout >/dev/null 2>&1; then TIMEOUT="timeout 20"; fi

bounded_openssl() {
  if [[ -z "$TIMEOUT" ]] && command -v python3 >/dev/null 2>&1; then
    python3 -c '
import subprocess, sys
try:
    sys.exit(subprocess.call(sys.argv[1:], timeout=20))
except subprocess.TimeoutExpired:
    sys.exit(124)
' "$OPENSSL" "$@"
  else
    $TIMEOUT "$OPENSSL" "$@"
  fi
}

failures=0
json_checks=""
report() { # report <PASS|FAIL|INFO|SKIP> <check> <detail> [alert] [observation]
  local metadata=""
  [[ -z "${4:-}" ]] || metadata+=",\"alert\":\"$4\""
  [[ -z "${5:-}" ]] || metadata+=",\"observation\":\"$5\""
  if [[ "$JSON" == false ]]; then printf '  %-4s  %-34s %s\n' "$1" "$2" "$3"; fi
  json_checks+="$(printf '{"check":"%s","result":"%s","detail":"%s"%s},' "$2" "$1" "${3//\"/\'}" "$metadata")"
  if [[ "$1" == "FAIL" ]]; then failures=$((failures + 1)); fi
  return 0
}

# TLS 1.3 に対応したサーバーが TLS 1.2 で応答するときの ServerHello.random 末尾 8 バイト (RFC 8446 §4.1.3)
SENTINEL_TLS12="444f574e47524401"

# server_random_tail: s_client -msg の出力から、最初の ServerHello の random 末尾 8 バイトを 16 進で返す
#   <<< TLS 1.2, Handshake [length 0041], ServerHello
#       02 00 00 3d 03 03 <random 32 バイト> ...   (0 = 種別, 1-3 = 長さ, 4-5 = version, 6-37 = random)
server_random_tail() {
  awk '
    /^<<< .*Handshake .*ServerHello/ && !seen { grab = 1; seen = 1; next }
    grab && /^[[:space:]]+[0-9a-fA-F][0-9a-fA-F]( [0-9a-fA-F][0-9a-fA-F])*[[:space:]]*$/ {
      for (i = 1; i <= NF; i++) b[n++] = tolower($i)
      next
    }
    grab { grab = 0 }
    END { if (n >= 38) { s = ""; for (i = 30; i < 38; i++) s = s b[i]; print s } }'
}

# tls_probe <host> <s_client options...>
# 出力: "<protocol> <group> <verify-code> <cipher> <random-tail>"、不明な失敗: "FAILED"
#   ServerHello より前の受信 protocol_version alert は "REJECTED"（相手認証前の観測）。
#   random-tail は -msg を付けたときだけ取れる (取れなければ "-")。
#   -cipher で指定した暗号スイートをこの OpenSSL が持たない場合は "NOCIPHER"
tls_probe() {
  local host="$1" out rc proto group verify cipher tail
  shift
  out="$(bounded_openssl s_client -connect "${host}:${PORT}" -servername "$host" \
    -verify_hostname "$host" "$@" </dev/null 2>&1)" && rc=0 || rc=$?
  if [[ "$out" == *"no cipher match"* ]]; then echo "NOCIPHER"; return 0; fi
  proto="$(printf '%s\n' "$out" | sed -nE 's/^New, (TLSv1\.[0-9]), Cipher is .*/\1/p' | head -n1)"
  if [[ $rc -ne 0 || -z "$proto" ]]; then
    if [[ $rc -ne 0 && $rc -ne 124 ]] \
      && grep -qE '^<<< .*Alert.*fatal protocol_version' <<<"$out" \
      && ! grep -qE '^<<< .*Handshake.*ServerHello' <<<"$out"; then
      echo "REJECTED"
      return 0
    fi
    if [[ $rc -ne 0 && $rc -ne 124 ]] \
      && grep -qE '^<<< .*Alert.*fatal handshake_failure' <<<"$out"; then
      if [[ "$*" == *"-cipher kRSA"* ]] || { [[ "$*" == *"-tls1_3"* ]] \
        && ! grep -qE '^<<< .*Handshake.*ServerHello' <<<"$out"; }; then
        echo "HANDSHAKE_REJECTED"
        return 0
      fi
    fi
    echo "FAILED"
    return 0
  fi
  # OpenSSL 3.5: ハイブリッドは "Negotiated TLS1.3 group:"、古典は "Peer Temp Key:" に出る
  group="$(printf '%s\n' "$out" | sed -nE 's/^Negotiated TLS1\.3 group: (.+)$/\1/p' | head -n1)"
  if [[ -z "$group" ]]; then
    group="$(printf '%s\n' "$out" | sed -nE 's/^(Peer|Server) Temp Key: (ECDH, )?([^,]+),.*/\3/p' | head -n1)"
  fi
  verify="$(printf '%s\n' "$out" | sed -nE 's/^ *Verify return code: ([0-9]+).*/\1/p' | tail -n1)"
  cipher="$(printf '%s\n' "$out" | sed -nE 's/^New, TLSv1\.[0-9], Cipher is ([^ ]+).*/\1/p' | head -n1)"
  tail="$(printf '%s\n' "$out" | server_random_tail)"
  echo "$proto ${group:-unknown} ${verify:-?} ${cipher:-unknown} ${tail:--}"
}

describe() { local proto group; read -r proto group _ <<<"$1"; echo "$proto / $group"; }

# sentinel_check <-tls1_2 -msg の tls_probe 結果>
sentinel_check() {
  local cipher tail
  read -r _ _ _ cipher tail _ <<<"$1"
  case "$tail" in
    "$SENTINEL_TLS12") report PASS "downgrade sentinel (TLS 1.2)" "ServerHello.random 末尾 = DOWNGRD 01 ($cipher)" ;;
    -) report FAIL "downgrade sentinel (TLS 1.2)" "ServerHello を読み取れない (openssl s_client -msg の出力を確認)" ;;
    *) report FAIL "downgrade sentinel (TLS 1.2)" "目印なし (末尾 $tail): TLS 1.3 クライアントを TLS 1.2 に落とされても検知できない" ;;
  esac
}

# static_rsa_check <-tls1_2 -cipher kRSA の tls_probe 結果>
static_rsa_check() {
  local proto cipher
  case "$1" in
    REJECTED|HANDSHAKE_REJECTED) report PASS "TLS 1.2 static RSA kx" "peer fatal alert (この比較接続の拒否を観測、相手認証前)" ;;
    FAILED) report FAIL "TLS 1.2 static RSA kx" "未確認: 通信・ローカル設定・その他の失敗を拒否とは断定できない" ;;
    NOCIPHER) report INFO "TLS 1.2 static RSA kx" "この OpenSSL は静的 RSA を提示できないため未確認" ;;
    *)
      read -r proto _ _ cipher _ <<<"$1"
      report INFO "TLS 1.2 static RSA kx" "受け付ける: $proto / $cipher (この鍵交換では目印が署名で守られない)"
      ;;
  esac
}

[[ "$JSON" == false ]] && echo "OpenSSL $version / App Service min TLS: $MIN_TLS"
for host in "${HOSTS[@]}"; do
  json_checks=""
  host_failures_before=$failures
  [[ "$JSON" == false ]] && { echo; echo "== $host:$PORT"; }

  # 1) ハイブリッドだけを提示 (フォールバックさせない)
  result="$(tls_probe "$host" -tls1_3 -groups X25519MLKEM768)"
  if [[ "$result" == "FAILED" ]]; then
    report FAIL "PQ hybrid (X25519MLKEM768)" "handshake failed (このフロントエンドは未展開の可能性)"
  else
    read -r proto group verify _ <<<"$result"
    if [[ "$group" == "X25519MLKEM768" ]]; then
      report PASS "PQ hybrid (X25519MLKEM768)" "$proto / $group"
    else
      report FAIL "PQ hybrid (X25519MLKEM768)" "$proto / $group"
    fi
    if [[ "$verify" == "0" ]]; then
      report PASS "server certificate" "verify return code 0"
    else
      report FAIL "server certificate" "verify return code $verify"
    fi
  fi

  if [[ "$COMPARE_GROUPS" == true ]]; then
    for requested in SecP256r1MLKEM768 SecP384r1MLKEM1024; do
      result="$(tls_probe "$host" -tls1_3 -groups "$requested" -verify_return_error -msg)"
      read -r proto group verify _ <<<"$result"
      if [[ "$result" == REJECTED ]]; then
        report INFO "PQ hybrid ($requested)" "peer protocol_version alert (before ServerHello)" protocol_version
      elif [[ "$proto" == TLSv1.3 && "$group" == "$requested" && "$verify" == 0 ]]; then
        report PASS "PQ hybrid ($requested)" "$proto / $group"
      else
        report FAIL "PQ hybrid ($requested)" "inconclusive (no verified negotiation or peer protocol_version alert)"
      fi
    done
  fi

  # 2) 古典グループのみ: 接続を拒否したかどうかは観測結果として記録する
  classical="$(tls_probe "$host" -tls1_3 -groups X25519:prime256v1:secp384r1 -verify_return_error -msg)"
  read -r proto group verify _ <<<"$classical"
  if [[ "$classical" == REJECTED ]]; then
    report INFO "classical groups only (TLS 1.3)" "peer protocol_version alert (before ServerHello)" protocol_version rejected
  elif [[ "$classical" == HANDSHAKE_REJECTED ]]; then
    report INFO "classical groups only (TLS 1.3)" "peer handshake_failure alert (before ServerHello)" handshake_failure rejected
  elif [[ "$proto" == TLSv1.3 && "$verify" == 0 && "$group" =~ ^([Xx]25519|prime256v1|secp256r1|secp384r1|P-256|P-384)$ ]]; then
    report INFO "classical groups only (TLS 1.3)" "$(describe "$classical") (certificate verified)" "" accepted
  else
    report INFO "classical groups only (TLS 1.3)" "inconclusive (no verified connection or peer rejection)" "" inconclusive
  fi

  # 3) TLS 1.2: 最小 TLS バージョンの設定どおりか (-msg で ServerHello も取得する)
  tls12="$(tls_probe "$host" -tls1_2 -msg)"
  if [[ "$MIN_TLS" == "1.3" ]]; then
    if [[ "$tls12" == "REJECTED" ]]; then report PASS "TLS 1.2 rejected" "peer protocol_version alert (相手認証前の観測)"
    elif [[ "$tls12" == "FAILED" || "$tls12" == "NOCIPHER" ]]; then report FAIL "TLS 1.2 rejected" "未確認: 通信・ローカル設定・その他の失敗を拒否とは断定できない"
    else report FAIL "TLS 1.2 rejected" "接続できてしまった: $(describe "$tls12") (minTlsVersion を確認)"; fi
  else
    if [[ "$tls12" == "FAILED" || "$tls12" == "REJECTED" || "$tls12" == "NOCIPHER" ]]; then report FAIL "TLS 1.2 accepted" "handshake failed"
    else report PASS "TLS 1.2 accepted" "$(describe "$tls12")"; fi
  fi

  # 4) TLS 1.2 で確立した場合: ダウングレード保護の目印と静的 RSA
  if [[ "$tls12" == "FAILED" || "$tls12" == "REJECTED" || "$tls12" == "NOCIPHER" ]]; then
    report SKIP "downgrade sentinel (TLS 1.2)" "TLS 1.2 が確立していないため対象外"
  else
    sentinel_check "$tls12"
    static_rsa_check "$(tls_probe "$host" -tls1_2 -cipher kRSA -msg)"
  fi

  if [[ "$JSON" == true ]]; then
    status="PASS"; ((failures > host_failures_before)) && status="FAIL"
    printf '{"time":"%s","host":"%s","port":%s,"status":"%s","checks":[%s]}\n' \
      "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$host" "$PORT" "$status" "${json_checks%,}"
  fi
done

if [[ "$JSON" == false ]]; then
  echo
  if ((failures > 0)); then echo "RESULT: FAIL ($failures)"; else echo "RESULT: PASS"; fi
fi
((failures > 0)) && exit 1
exit 0
