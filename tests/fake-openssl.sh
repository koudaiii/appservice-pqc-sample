#!/bin/bash
# テスト用の openssl 代替。OpenSSL 3.5 の出力形式を模倣する (ネットワークには接続しない)。
#
# s_client (verify-pqc.sh 用): -servername のホスト名で振る舞いを変える
#   pq.*         ハイブリッド可 / 古典可   / TLS 1.2 拒否                       (App Service、最小 TLS 1.3)
#   pqonly.*     ハイブリッド可 / 古典拒否 / TLS 1.2 拒否                       (Front Door PqOnly)
#   pqpref.*     ハイブリッド可 / 古典可   / TLS 1.2 可 (目印あり) / 静的 RSA 拒否
#   nosentinel.* ハイブリッド可 / 古典可   / TLS 1.2 可 (目印なし = RFC 違反) / 静的 RSA 拒否
#   legacy.*     ハイブリッド不可 / 古典可 / TLS 1.2 可 (目印あり) / 静的 RSA 可
#   badcert.*    ハイブリッド可だが証明書検証エラー / 古典可 / TLS 1.2 拒否
#   FAKE_NO_KRSA=1 のときは -cipher kRSA を "no cipher match" で拒否する
#
# req / s_server (client-conformance.sh 用): s_server は実際には待ち受けず、ポートごとのサーバー種別を
#   $FAKE_STATE/<port> に書き、"ACCEPT" を出して終了させられるまで待つ。FAKE_SERVER_FAIL=1 で起動失敗
#
# -msg で出す ServerHello は、OpenSSL 3.3 のローカルサーバーと TLS 1.2 で確立したときの実際のバイト列
#   SH_SENTINEL: TLS 1.3 にも対応したサーバー (random 末尾 = 44 4f 57 4e 47 52 44 01)
#   SH_PLAIN   : TLS 1.2 専用サーバー (目印なし)
SH_SENTINEL="0200003d03032d6a6051bdb2cb6f2676a6f714f712172ad3b7750e01f2d6444f574e4752440100c02c000015ff01000100000b0004030001020023000000170000"
SH_PLAIN="0200003d03038b4797180fc960418b673b94d0d346c314aac3b7913f7de324406cf3901396d700c02c000015ff01000100000b0004030001020023000000170000"

case "$1" in
  version) echo "OpenSSL ${FAKE_VERSION:-3.5.4} 30 Sep 2026"; exit 0 ;;
  req)
    [[ -n "${FAKE_REQ_FAIL:-}" ]] && { echo "req: unable to generate key"; exit 1; }
    while [[ $# -gt 0 ]]; do
      case "$1" in -keyout | -out) echo "dummy" >"$2"; shift ;; esac
      shift
    done
    exit 0 ;;
  s_server)
    args="$*"
    port="$(sed -nE 's/.*-accept [^ ]*:([0-9]+).*/\1/p' <<<"$args")"
    if [[ "$args" == *-tls1_2* ]]; then kind=tls12
    elif [[ "$args" == *X25519MLKEM768* ]]; then kind=hybrid
    else kind=classical; fi
    [[ -n "${FAKE_SERVER_FAIL:-}" ]] && { echo "bind: Address already in use"; exit 1; }
    echo "$kind" >"$FAKE_STATE/$port"
    message_file="$(sed -nE 's/.*-msgfile ([^ ]+).*/\1/p' <<<"$args")"
    [[ -z "$message_file" ]] || printf '%s\n' "$message_file" >"$FAKE_STATE/$port.messages"
    echo "ACCEPT"
    exec sleep 60 ;;
esac

# ---- s_client ----
args="$*"; host="$(sed -nE 's/.*-servername ([^ ]+).*/\1/p' <<<"$args")"
groups="$(sed -nE 's/.*-groups ([^ ]+).*/\1/p' <<<"$args")"
fail() {
  [[ "$args" != *-msg* ]] || echo '<<< TLS 1.2, Alert [length 0002], fatal handshake_failure'
  echo "error:0A000410:SSL routines::ssl/tls alert handshake failure"
  exit 1
}
msg_dump() { # msg_dump <hex>  s_client -msg と同じ形式で ServerHello を出す
  local hex="$1" n=$((${#1} / 2)) i
  printf '<<< TLS 1.2, RecordHeader [length 0005]\n    16 03 03 %02x %02x\n' $((n >> 8)) $((n & 255))
  printf '<<< TLS 1.2, Handshake [length %04x], ServerHello\n   ' "$n"
  for ((i = 0; i < n; i++)); do
    ((i > 0 && i % 16 == 0)) && printf '\n   '
    printf ' %s' "${hex:i*2:2}"
  done
  printf '\n'
}
ok() { # ok <proto> <group-line> <verify> [cipher]
  echo "CONNECTED(00000003)"
  [[ "$args" == *-msg* && "$1" == TLSv1.2 ]] && msg_dump "$SH"
  echo "---"; echo "$2"; echo "---"
  echo "New, $1, Cipher is ${4:-TLS_AES_256_GCM_SHA384}"; echo "    Verify return code: $3 (ok)"; exit 0
}
verify=0; [[ "$host" == badcert.* ]] && verify=20
SH="$SH_SENTINEL"; [[ "$host" == nosentinel.* ]] && SH="$SH_PLAIN"
if [[ "$args" == *-tls1_2* ]]; then
  case "${FAKE_TLS12_FAILURE:-}" in
    local-config) echo "error:0A0000B5:SSL routines::no ciphers available"; exit 1 ;;
    timeout) exit 124 ;;
    handshake) fail ;;
  esac
  if [[ "$args" == *"-cipher kRSA"* ]]; then
    if [[ -n "${FAKE_RSA_RESET:-}" ]]; then echo "Connection reset by peer"; exit 1; fi
    if [[ -n "${FAKE_NO_KRSA:-}" ]]; then
      echo 'Error with command: "-cipher kRSA"'; echo "error:0A0000B9:SSL routines::no cipher match"; exit 1
    fi
    [[ "$host" == legacy.* ]] && ok TLSv1.2 "" $verify AES256-GCM-SHA384
    fail
  fi
  case "$host" in
    pqpref.* | nosentinel.* | legacy.*) ok TLSv1.2 "Peer Temp Key: ECDH, prime256v1, 256 bits" $verify ECDHE-RSA-AES256-GCM-SHA384 ;;
  esac
  echo '<<< TLS 1.2, Alert [length 0002], fatal protocol_version'
  echo 'error:0A00042E:SSL routines::tlsv1 alert protocol version'
  exit 1
fi
if [[ "$groups" == "X25519MLKEM768" ]]; then
  [[ "$host" == legacy.* ]] && fail
  ok TLSv1.3 "Negotiated TLS1.3 group: X25519MLKEM768" $verify
fi
if [[ "$groups" == SecP256r1MLKEM768 || "$groups" == SecP384r1MLKEM1024 ]]; then
  [[ "${FAKE_ALTERNATIVES:-}" != accepted ]] || ok TLSv1.3 "Negotiated TLS1.3 group: $groups" $verify
  arrow='<<<'
  if [[ "${FAKE_ALTERNATIVES:-}" == local-alert && "$groups" == SecP256r1MLKEM768 ]]; then arrow='>>>'; fi
  [[ "$args" != *-msg* ]] || echo "$arrow TLS 1.2, Alert [length 0002], fatal protocol_version"
  echo 'error:0A00042E:SSL routines::tlsv1 alert protocol version'
  exit 1
fi
[[ "$host" == pqonly.* ]] && fail
ok TLSv1.3 "Peer Temp Key: X25519, 253 bits" $verify
