#!/bin/bash
# client-conformance.sh のテスト用クライアント。接続先ポートのサーバー種別 ($FAKE_STATE/<port>) が
# FAKE_ACCEPTS (カンマ区切り) に含まれていれば「接続できた」(終了コード 0)、それ以外は 35 で終わる。
url="$1"; port="${url##*:}"; port="${port%%/*}"
[[ -f "${SSL_CERT_FILE:-}" && "${CURL_CA_BUNDLE:-}" == "$SSL_CERT_FILE" ]] || { echo "CA file not passed"; exit 77; }
kind="$(cat "$FAKE_STATE/$port" 2>/dev/null)"
message_file="$(cat "$FAKE_STATE/$port.messages" 2>/dev/null)"
if [[ -n "$message_file" && -z "${FAKE_LOCAL_FAILURE:-}" ]]; then
  echo '<<< TLS 1.3, Handshake [length 0001], ClientHello' >>"$message_file"
fi
case ",${FAKE_ACCEPTS:-}," in
  *",$kind,"*)
    [[ -z "$message_file" ]] || echo '<<< TLS 1.3, Handshake [length 0001], Finished' >>"$message_file"
    echo "connected ($kind)"
    if [[ -n "${FAKE_HTTP_ERROR:-}" && "$kind" != hybrid ]]; then exit 22; fi
    exit 0 ;;
esac
if [[ -n "$message_file" && -z "${FAKE_LOCAL_FAILURE:-}" ]]; then
  echo '>>> TLS 1.3, Alert [length 0002], fatal handshake_failure' >>"$message_file"
fi
echo "handshake failure ($kind)"; exit 35
