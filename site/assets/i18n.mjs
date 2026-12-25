const copy = {
  brand: ["App Service / PQC Lab", "App Service / PQC Lab"],
  simulator: ["検証方法", "Verification method"],
  guide: ["構築ガイド", "Build guide"],
  scope: ["背景と対応範囲", "Background & scope"],
  faq: ["仮説と再現手順", "Hypotheses & reproduction"],
  hero: ["「PQC 対応」と「PQC を保証できる」は、違う。", "PQC support is not a PQC guarantee."],
  intro: ["通信区間を理解し、予測と自分の接続の証拠を比べる。App Service 直結に絞った設計ラボです。", "Understand the connection boundaries, then compare predictions with evidence from your own connection. A design lab for direct App Service access."],
  openSimulator: ["検証方法を見る", "View the verification method"],
  methodTitle: ["PQC の検証方法", "How to verify PQC"],
  methodIntro: ["接続先、App Service の最小 TLS、接続方法を指定すると、期待結果と手元で使うコマンドを確認できます。", "Set the target, App Service minimum TLS version, and connection method to see expected behavior and commands to run locally."],
  methodNote: ["このページは検証手順の補助です。ページ内 JavaScript から TLS の鍵交換グループを指定・取得することはできません。接続先への通信や Azure 設定変更は行わず、表示する CLI コマンドは手元で実行します。", "This page helps prepare verification. Page JavaScript cannot select or inspect the TLS key exchange group. It sends no requests to your target and changes no Azure settings. Run the displayed CLI commands yourself."],
  conditionsTitle: ["検証条件", "Verification conditions"],
  expectedTitle: ["実行前に確認する期待結果", "Expected behavior to check before running"],
  measuredResults: ["Azure での実測結果", "Measured results on Azure"],
  recordTitle: ["1 接続ずつ検証する方法", "How to verify one connection at a time"],
  tlsCommandTitle: ["TLS 接続の確認", "Check the TLS connection"],
  tlsCommandHelp: ["接続結果の TLS バージョンと選択された鍵交換グループを確認します。ハイブリッドの確認には OpenSSL 3.5 以上が必要です。", "Inspect the TLS version and negotiated group in the connection output. Hybrid checks require OpenSSL 3.5 or later."],
  httpCommandTitle: ["HTTP 応答の確認", "Check the HTTP response"],
  httpCommandHelp: ["選んだ TLS 条件を固定せず、OpenSSL とは別の接続で HTTP ステータスと応答本文を確認します。本文は実行ごとに /tmp の新しい日付付きディレクトリへ observed.json として保存します。", "Curl checks HTTP status and the response body separately, without enforcing the TLS conditions selected for OpenSSL. Each run saves observed.json in a new dated directory under /tmp."],
  goCommandTitle: ["同一接続の記録（補足：Go CLI）", "Record the same connection (optional: Go CLI)"],
  goCommandHelp: ["TLS バージョン・鍵交換グループ・HTTP 応答を同じ接続の記録として保存したい場合は、Go CLI を使います。", "Use the Go CLI to save the TLS version, negotiated group, and HTTP response as a record of the same connection."],
  checkTLS: ["TLS：証明書検証、TLS バージョン、実際に選択されたグループを確認します。ハイブリッドなら X25519MLKEM768 が記録されます。TLS 1.3 だけでは PQC の証拠になりません。", "TLS: check certificate verification, TLS version, and the actual negotiated group. Hybrid exchange is recorded as X25519MLKEM768; TLS 1.3 alone is not PQC evidence."],
  checkHTTP: ["HTTP：送信の有無、ステータス、観測用アプリの応答検証を確認します。TLS と応答の UUID は同じ CLI 接続に由来します。HTTP 成功だけでは PQC を証明できません。", "HTTP: check whether a request was sent, its status, and inspector response validation. TLS evidence and the response UUID come from the same CLI connection. HTTP success alone does not establish PQC."],
  checkControls: ["最小 TLS：TLS 1.2 の拒否確認は構築ガイドの e2e 手順を使います。接続失敗だけでは拒否理由はわかりません。", "Minimum TLS: use the build guide's e2e procedure to check TLS 1.2 rejection. A connection failure alone does not establish why the connection was rejected."],
  "compatible-client": ["ハイブリッド鍵交換を受け付けるか", "Does App Service accept hybrid key exchange?"],
  "minimum-tls-version": ["設定した最小 TLS が適用されるか", "Is the minimum TLS version enforced?"],
  "tls13-does-not-require-pqc": ["最小 TLS 1.3 でも古典鍵交換で接続できるか", "Does a TLS 1.3 minimum still allow classical key exchange?"],
  "client-requires-pqc": ["クライアントで PQC を必須化できるか", "Can clients require PQC?"],
  hypothesis: ["仮説", "Hypothesis"],
  "hypothesis.compatible-client": ["App Service のフロントエンドがハイブリッド鍵交換を受け付ける。", "The App Service front end accepts hybrid key exchange."],
  "hypothesis.minimum-tls-version": ["App Service は設定した最小 TLS バージョンを下回る接続を拒否する。", "App Service rejects connections below the configured minimum TLS version."],
  "hypothesis.tls13-does-not-require-pqc": ["最小 TLS 1.3 を設定しても、App Service は TLS 1.3 の古典鍵交換を受け付ける。", "A TLS 1.3 minimum still lets App Service accept classical TLS 1.3 key exchange."],
  "hypothesis.client-requires-pqc": ["管理下クライアントなら、ハイブリッド不成立時に HTTP を送らず停止できる。", "A managed client can stop before sending HTTP when hybrid key exchange cannot be established."],
  connectionMethod: ["接続方法", "Connection method"],
  only: ["TLS 1.3・ハイブリッド対応", "TLS 1.3, hybrid"],
  preferred: ["TLS 1.3・通常のネゴシエーション", "TLS 1.3, default negotiation"],
  classical: ["TLS 1.3・古典のみ", "TLS 1.3, classical only"],
  tls12: ["TLS 1.2", "TLS 1.2"],
  minimumLabel: ["App Service の最小 TLS バージョン", "App Service minimum TLS version"],
  minimumHelp: ["Azure 側に設定した値に合わせます。", "Match the value configured in Azure."],
  unknown: ["不明", "Unknown"],
  diagramTitle: ["どこが保護される？", "Where does protection apply?"],
  diagramPrediction: ["構成図 · 予測（実測ではありません）", "Topology · prediction, not a measurement"],
  clientNode: ["クライアント", "Client"],
  frontendNode: ["App Service フロントエンド", "App Service front end"],
  termination: ["ここで TLS を終端", "TLS terminates here"],
  workerNode: ["ワーカー / 観測用アプリ", "Worker / inspector app"],
  measurementScope: ["CLI で、App Service フロントエンドまでの TLS バージョンと鍵交換グループを確認します。", "Use the CLI to check the TLS version and negotiated group up to the App Service front end."],
  requestForwarding: ["リクエスト転送", "Request forwarding"],
  requestNotSent: ["HTTP 未送信", "No HTTP request sent"],
  workerResponse: ["HTTP 応答・UUID", "HTTP response / UUID"],
  workerUnobservable: ["内部の鍵交換は観測不能。今回のハイブリッド対応の対象外です。", "Unobservable worker key exchange. This connection is outside this hybrid rollout."],
  accepted: ["接続できる予測", "Predicted to connect"],
  rejected: ["接続を拒否する予測", "Predicted to reject"],
  conditional: ["要確認", "Needs verification"],
  verifyHybridConnection: ["ハイブリッド接続の成否は CLI で確認", "Verify the hybrid connection with the CLI"],
  unknownMinimum: ["最小 TLS の設定が不明", "Minimum TLS setting is unknown"],
  unobservable: ["観測不能", "Unobservable"],
  hybridAvailable: ["ハイブリッド対応を仮定した相手に、ハイブリッドのみを提示します。", "The client offers only hybrid key exchange to a front end assumed to support it."],
  hybridUnavailable: ["ハイブリッドを選べない相手には HTTP を送らず停止する設計です。単なる失敗だけでは、その理由まで証明できません。", "The client is designed to stop before HTTP if hybrid negotiation is unavailable. A failed connection alone does not prove why it failed."],
  hybridUnknown: ["X25519MLKEM768 だけを提示するため、接続に成功すればこのグループが使われます。", "The command offers only X25519MLKEM768, so a successful connection uses that group."],
  classicalAllowed: ["TLS 1.3 でも古典鍵交換だけで接続できます。最小 TLS と PQC 必須化は別の条件です。", "TLS 1.3 can use classical key exchange. A minimum TLS version does not require PQC."],
  preferredConditional: ["通常のネゴシエーションでは選択グループを保証しません。実測したグループを確認してください。", "Default negotiation does not guarantee a group. Inspect the negotiated group."],
  tls12Rejected: ["申告された最小 TLS 1.3 では TLS 1.2 は拒否されるはずです。", "The declared minimum of TLS 1.3 should reject TLS 1.2."],
  tls12Allowed: ["最小 TLS 1.2 なら、PQC ではない TLS 1.2 接続を許容します。", "A TLS 1.2 minimum permits non-PQC TLS 1.2 connections."],
  minimumUnknown: ["最小 TLS の設定が不明なため、TLS 1.2 を拒否するかは予測できません。", "The minimum TLS setting is unknown, so TLS 1.2 acceptance cannot be predicted."],
  targetLabel: ["接続先（HTTPS URL）", "Target (HTTPS URL)"],
  targetHelp: ["自分の App Service の URL を、パスやクエリーを含めず指定します。", "Enter your App Service URL without a path or query."],
  invalidTarget: ["有効な HTTPS origin を入力してください（パス・クエリー・資格情報なし）。", "Enter an HTTPS origin without a path, query, fragment, or credentials."],
  cliHelp: ["リポジトリのルートで実行します。Go 1.25 以上が必要です。記録は実行ごとに /tmp の新しい日付付きディレクトリに保存します。", "Run from the repository root with Go 1.25+. Each run saves the evidence in a new dated directory under /tmp."],
  match: ["予測と一致", "Matches prediction"],
  mismatch: ["予測と不一致", "Does not match prediction"],
  inconclusive: ["結論保留", "Inconclusive"],
  "not-comparable": ["条件が異なるため照合不可", "Not comparable: different conditions"],
  predictionMatched: ["表示した条件下で予測と一致しました。接続条件と実際に選択された鍵交換グループを確認してください。", "The observation matches these conditions. Review the connection conditions and the actual negotiated group."],
  predictionMismatched: ["予測の仮定・申告した設定・観測した条件を見直してください。", "Revisit the simulation assumptions, declared configuration, and observed conditions."],
  predictionConditional: ["予測が条件次第のため、一致・不一致は判定しません。実際のグループは証拠に表示します。", "The prediction is conditional; no match verdict is assigned. The evidence still shows the observed group."],
  observationIncomplete: ["通信失敗や証拠不足だけでは、PQC の非対応や意図した拒否を証明できません。", "A connection failure or incomplete evidence does not prove PQC unavailability or deliberate rejection."],
  contextMismatch: ["接続先・テーマ・モード・申告した最小 TLS を揃えてください。", "Match the target, topic, mode, and declared minimum TLS."],
  limitations: ["App Service がハイブリッド鍵交換を使ったかは、実際に選ばれた鍵交換グループで判断します。TLS のバージョンや HTTP 成功だけでは判定できません。", "Check the negotiated key exchange group to determine whether App Service used hybrid key exchange. The TLS version or a successful HTTP response alone is not enough."],
  footer: ["App Service 直結 · CLI で TLS を記録 · HTTP 応答と照合 · 接続条件を比較", "Direct App Service access · Record TLS with the CLI · Correlate HTTP responses · Compare connection conditions"],
  overview: ["対応範囲を、通信の境界から理解する。", "Understand support through connection boundaries."],
  overviewText: ["CLI で App Service の受信 TLS を確認します。観測用アプリはリクエスト情報と UUID を返すので、HTTP 応答も確認できます。", "Use the CLI to check inbound TLS on App Service. The inspector app returns request details and a UUID so you can also check the HTTP response."],
};

function selectLanguage() {
  const requested = typeof location !== "undefined" ? new URLSearchParams(location.search).get("lang") : null;
  if (requested === "ja" || requested === "en") return requested;
  const preferences = typeof navigator === "undefined" ? []
    : navigator.languages?.length ? navigator.languages : [navigator.language];
  return preferences.map(language => language.toLowerCase().split("-")[0])
    .find(language => language === "ja" || language === "en") ?? "en";
}

export const currentLanguage = selectLanguage();
export function translate(lang, key) { return copy[key]?.[lang === "en" ? 1 : 0] ?? key; }
export function scenarioLabel(lang, scenarioId) { return translate(lang, scenarioId); }

export function applyLanguage(lang = currentLanguage) {
  document.documentElement.lang = lang;
  for (const element of document.querySelectorAll("[data-i18n]")) element.textContent = translate(lang, element.dataset.i18n);
  for (const element of document.querySelectorAll("[data-lang]")) element.hidden = element.dataset.lang !== lang;
  for (const image of document.querySelectorAll("[data-topology]")) {
    image.src = `assets/topology-${lang}.svg`;
    image.alt = translate(lang, "diagramPrediction");
  }
  for (const link of document.querySelectorAll("[data-local-link]")) {
    const url = new URL(link.getAttribute("href"), location.href);
    url.searchParams.set("lang", lang);
    link.href = url.href;
  }
  const toggle = document.querySelector("#language-toggle");
  if (toggle) {
    const url = new URL(location.href);
    url.searchParams.set("lang", lang === "en" ? "ja" : "en");
    toggle.href = url.href;
    toggle.textContent = lang === "en" ? "日本語" : "English";
  }
}
if (typeof document !== "undefined") applyLanguage();
