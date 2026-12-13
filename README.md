# App Service PQC Design Lab

[English](README_en.md) · [シミュレーター](site/simulator.html) · [構築ガイド](site/guide.html) · [仮説と再現手順](site/faq.html)

**PQC に対応することと、PQC を保証できることは違います。** App Service 直結の構成で、仕様に基づく予測、アプリの応答、同じ接続の TLS 証拠を比較するラボです。Front Door / Application Gateway は対象に含みません。

![クライアントから App Service フロントエンドへ TLS、ワーカーへは別接続](site/assets/topology-ja.svg)

図は仕様上の境界です。外側のハイブリッド鍵交換と内部の E2E TLS は別の条件です。**Azure 実機結果は未検証**。`tests/fixtures/evidence/synthetic-*` は架空データです。

## 何がわかるか

| 問い | 設計上の判断 |
|---|---|
| 対応クライアントはどう接続するか | 対応フロントエンドとの接続で `X25519MLKEM768` を利用できます。通常のネゴシエーションでは選択グループを実測します |
| TLS 1.3 で PQC を必須化できるか | できません。TLS 1.3 は古典鍵交換も許容します。最小 TLS / 暗号スイートの設定は PQC 必須化ではありません |
| クライアントで PQC を必須化できるか | 管理下のクライアントなら、ハイブリッド以外では HTTP を送らず停止できます。失敗だけでは原因を証明できません |
| 内部区間も PQC になるか | 外側の証拠からは判断できません。フロントエンド〜ワーカー間は別接続で、今回のハイブリッド対応の対象外です |

鍵交換・暗号スイート・証明書署名は別の要素です。HTTP 成功、TLS 1.3、転送ヘッダーだけでは PQC の証拠になりません。

## ローカルで試す

Node.js 22+、Python 3、Go 1.25+ を使用します。別ターミナルでそれぞれ起動します。

静的サイトとアプリの起動に npm パッケージは不要です。npm の開発依存はブラウザーテスト用 Playwright のみです。registry は個人の `~/.npmrc` 等の設定に従い、未設定なら npm 既定の公開 registry を使用します。リポジトリの `.npmrc` は lockfile に環境固有の取得先 URL を記録しない設定だけを行い、バージョンと integrity は保持します。社内 registry や認証設定は必須ではありません。

```bash
# 静的サイト: http://127.0.0.1:4173/
./script/server
```

別のポートを使う場合は `PORT=4174 ./script/server` を実行します。

```bash
# アプリ: http://127.0.0.1:8080/ と /api/inspect
node backend/server.mjs
```

ローカルアプリの HTTP は応答形式の確認専用です。シミュレーターの送信先・CLI は HTTPS のみを受け付けます。ブラウザーから鍵交換グループを指定・取得することはできません。

## 自分の接続の証拠を採取する

所有または許可を得た、観測用アプリを配置済みの接続先だけを使用します。公開デモ URL の既定値はありません。

```bash
go -C clients/go run . \
  -url 'https://YOUR-APP.azurewebsites.net/api/inspect?scenario=client-requires-pqc' \
  -mode only -scenario client-requires-pqc -declared-min-tls 1.3 \
  -output evidence.json
```

新しいファイル名を指定してください。`only` は TLS 1.3 とハイブリッドだけを提示し、証明書・鍵交換を確認してから HTTP を送ります。古典では再接続しません。`preferred` は既定のネゴシエーション、`classical` は古典のみの TLS 1.3、`tls12` は TLS 1.2 の比較用です。宣言した最小 TLS は Azure 設定の自動取得ではありません。

シミュレーターで同じ接続先・テーマ・モード・最小 TLS を選び、JSON を読み込みます。ファイルはブラウザー内で処理され、アップロードされません。利用者が編集できるデータであり第三者認証ではありません。ブラウザー送信と CLI は別リクエストです。

```bash
# Go と OpenSSL 3.5+ が必要。各 CLI モードを1回ずつ、追加で TLS プローブを実行
bash scripts/e2e.sh --url https://YOUR-APP.azurewebsites.net \
  --min-tls 1.3 --output-dir evidence-run
```

新規ディレクトリに JSON・標準出力・エラー・`summary.json` を保存します。終了 0 は手順の観測が揃ったこと、1 は不足・実行異常、2 は前提不足です。古典 TLS 1.3 の成功は PQC 必須化の反証であり、TLS ポリシー違反ではありません。単なる失敗を意図的な拒否と解釈しません。

最小 TLS 1.3 の拒否確認は受信した `protocol_version` alert を必要とし、ローカル設定エラーやタイムアウトは保留します。alert 自体は相手認証前の観測です。`tlsPolicyVerified` は申告した条件との照合であり、Azure 設定の取得・認証ではありません。

## 配置・公開

[構築ガイド](site/guide.html)に Azure CLI、Bicep、アプリ ZIP 配置、CORS、課金と後片付けを記載しています。既存アプリへの ZIP 配置は内容を変更するため、専用のデモアプリを使用してください。`allowedOrigin` はサイト URL ではなく origin（例 `https://YOUR-ACCOUNT.github.io`）です。

CI は Azure 接続なしで動きます。Pages ワークフローは手動起動で `site/` だけを公開し、アプリや実測データは公開しません。リポジトリの Pages 設定を GitHub Actions にしてから実行します。

## 構成と開発

| パス | 用途 |
|---|---|
| `site/` | 日本語・英語の静的シミュレーター、解説と構成図 |
| `backend/` | GET / HEAD の HTML・JSON 応答、`/healthz`、限定的な CORS |
| `clients/go/` | 同一接続の TLS とアプリ応答を記録する CLI |
| `scripts/` | 配置、証拠採取、OpenSSL プローブ、ローカル適合テスト |
| `clients/python/` | 既存の補助クライアント。Python 3.15+ / OpenSSL 3.5+ が必要。シミュレーター用 v1 証拠は Go を使用 |
| `docs/` | [詳細設計](docs/design.md)、[証拠のスキーマ](docs/contracts/evidence-v1.schema.json)、承認済み設計・計画 |

```bash
npm ci
npx playwright install chromium
npm run test:unit
npm run test:ui -- --project=chromium
go -C clients/go test -race ./...
go -C clients/go vet ./...
bash tests/test-verify.sh
bash tests/test-conformance.sh
bash tests/test-e2e.sh
bash tests/test-deploy.sh
python3 tests/test_pq_client.py
```

Bash 系の基準環境は Ubuntu（`timeout`、一部 `/proc` を使用）。ローカル TLS 適合テストは Azure なしで hybrid / classical / TLS 1.2 のサーバーに接続し、陽性対照を含めて fail-closed を確認します。

macOS の Bash 手順は GNU `timeout` 等が別途必要です。Windows の Bash 手順は WSL2 / Linux を使用してください。Windows 用 PowerShell 補助スクリプトは OS 全体のグループ順序を変更するため任意実行で、対応ビルドを公式資料で確認する必要があります。全 OS での動作を実証したものではありません。

PNG 図の再生成だけを行う場合は、別途 Matplotlib と日本語フォント（Noto Sans CJK JP / Hiragino Sans / YuGothic）が必要です。静的サイトの SVG 図の表示には不要です。

適合テストは終了コードだけでなくサーバー側の TLS 記録を確認します。古典 / TLS 1.2 の handshake が完了していれば、その後の HTTP エラーでも FAIL です。拒否を観測できない失敗は確認不能です。静的 RSA プローブも単なる切断・タイムアウトを拒否成功とみなしません。

アプリが返すのは UUID、時刻、メソッド、パス、許可されたダミークエリーとヘッダー、公開用インスタンスラベルです。Authorization / Cookie / API キー / クライアント IP / 内部環境変数は反射しません。URL・マーカーにも秘密を入れないでください。TLS 観測はその接続だけに限定され、他のフロントエンド・リージョン・内部区間を保証しません。

## 一次情報

- [Microsoft Learn: App Service TLS](https://learn.microsoft.com/en-us/azure/app-service/overview-tls)
- [App Service team: Post-quantum TLS](https://azure.github.io/AppService/2026/11/09/post-quantum-tls-app-service-azure-functions.html)
- [App Service team: Ignite 2026 Standup Recap（2026-12-10）](https://azure.github.io/AppService/2026/12/10/app-service-ignite-2026-standup-recap.html)
- [RFC 8446: TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446.html)（§4.1.3、§4.4.3–4.4.4）
- [Python: ssl](https://docs.python.org/3.15/library/ssl.html#ssl.SSLContext.set_groups)
- [OpenSSL: supported groups](https://docs.openssl.org/3.5/man3/SSL_CTX_set1_curves/)
- [Microsoft Learn: Windows supported groups](https://learn.microsoft.com/en-us/windows/win32/secauthn/tls-supported-groups-in-windows-11-24h2-and-later)

NSA 声明の本文は取得時に確認できていないため、その内容・期限・適用対象を本サンプルの根拠にはしていません。
