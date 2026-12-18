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
  methodIntro: ["構成と期待結果を整理し、CLI で 1 接続ずつ記録して確認します。", "Understand the architecture and expected behavior, then record and inspect one CLI connection at a time."],
  methodNote: ["このページは検証手順の補助です。ページ内 JavaScript から TLS の鍵交換グループを指定・取得することはできません。接続先への通信や Azure 設定変更は行わず、表示する CLI コマンドは手元で実行します。", "This page helps prepare verification. Page JavaScript cannot select or inspect the TLS key exchange group. It sends no requests to your target and changes no Azure settings. Run the displayed CLI commands yourself."],
  boundaryTitle: ["まず、検証できる接続を確認する", "First, identify the connection you can verify"],
  conditionsTitle: ["1. 検証条件を揃える", "1. Match the verification conditions"],
  expectedTitle: ["実行前に確認する期待結果", "Expected behavior to check before running"],
  recordTitle: ["2. CLI で 1 接続ずつ記録する", "2. Record one connection at a time with the CLI"],
  recordHelp: ["構築ガイドに従って観測用アプリを配置し、以下のコマンドを手元で実行します。選択したモードごとに別の接続を採取し、出力ファイル名を変えて保存します。内部区間のテーマでは実行コマンドの代わりに観測の限界を表示します。", "Deploy the inspector using the build guide, then run the command below locally. Capture a separate connection for each selected mode and choose a different output filename each time. The worker-boundary topic shows the observation limit instead of a command."],
  checkTLS: ["TLS：証明書検証、TLS バージョン、実際に選択されたグループを確認します。ハイブリッドなら X25519MLKEM768 が記録されます。TLS 1.3 だけでは PQC の証拠になりません。", "TLS: check certificate verification, TLS version, and the actual negotiated group. Hybrid exchange is recorded as X25519MLKEM768; TLS 1.3 alone is not PQC evidence."],
  checkHTTP: ["HTTP：送信の有無、ステータス、観測用アプリの応答検証を確認します。TLS と応答の UUID は同じ CLI 接続に由来します。HTTP 成功だけでは PQC を証明できません。", "HTTP: check whether a request was sent, its status, and inspector response validation. TLS evidence and the response UUID come from the same CLI connection. HTTP success alone does not establish PQC."],
  checkControls: ["比較：only はハイブリッド必須、preferred は通常交渉、classical は古典 TLS 1.3、tls12 は最小 TLS の比較用です。TLS 1.2 の拒否確認は構築ガイドの e2e 手順を使い、単なる接続失敗を拒否成功とみなしません。", "Controls: only requires hybrid, preferred uses default negotiation, classical offers classical TLS 1.3, and tls12 compares the minimum TLS policy. Use the build guide's e2e procedure to check TLS 1.2 rejection; a connection failure alone is not verified rejection."],
  compareTitle: ["3. 証拠を読み込み、期待結果と照合する", "3. Import evidence and compare with expectations"],
  modelNote: ["これは仕様に基づく予測です。ここを編集しても Azure の設定やブラウザーの TLS は変わりません。", "This is a specification-based prediction. Changing these controls does not configure Azure or the browser's TLS."],
  choose: ["何を確かめる？", "What do you want to understand?"],
  "compatible-client": ["対応クライアントはどう接続するか", "How do compatible clients connect?"],
  "tls13-does-not-require-pqc": ["TLS 1.3 で PQC を必須化できるか", "Does TLS 1.3 require PQC?"],
  "client-requires-pqc": ["クライアントで PQC を必須化できるか", "Can clients require PQC?"],
  "worker-boundary": ["内部区間も PQC になるか", "Does PQC extend to the worker connection?"],
  hypothesis: ["仮説", "Hypothesis"],
  "hypothesis.compatible-client": ["対応クライアントと対応フロントエンドの接続でハイブリッド鍵交換を利用できる。", "A compatible client can use hybrid key exchange with a compatible front end."],
  "hypothesis.tls13-does-not-require-pqc": ["最小 TLS 1.3 にすれば、古典鍵交換だけのクライアントを拒否できる。", "Requiring TLS 1.3 rejects clients that only support classical key exchange."],
  "hypothesis.client-requires-pqc": ["管理下クライアントなら、ハイブリッド不成立時に HTTP を送らず停止できる。", "A managed client can stop before sending HTTP when hybrid key exchange cannot be established."],
  "hypothesis.worker-boundary": ["外側の接続が PQC なら、フロントエンドとワーカーの接続も PQC になる。", "Hybrid key exchange on the inbound connection also makes the front-end-to-worker connection hybrid."],
  modeLabel: ["クライアントの条件（CLI のみ指定可能）", "Client condition (controllable by CLI only)"],
  only: ["ハイブリッドのみ", "Hybrid only"],
  preferred: ["通常のネゴシエーション", "Default negotiation"],
  classical: ["TLS 1.3・古典のみ", "TLS 1.3, classical only"],
  tls12: ["TLS 1.2 の比較用接続", "TLS 1.2 comparison"],
  minimumLabel: ["App Service の最小 TLS（利用者の申告）", "App Service minimum TLS (user-declared)"],
  frontendLabel: ["フロントエンドのハイブリッド対応（予測上の仮定）", "Front-end hybrid availability (simulation assumption)"],
  e2eLabel: ["E2E TLS の設定（予測上の仮定）", "E2E TLS configuration (simulation assumption)"],
  unknown: ["不明", "Unknown"],
  available: ["対応すると仮定", "Assume available"],
  unavailable: ["未対応と仮定", "Assume unavailable"],
  enabled: ["有効と仮定", "Assume enabled"],
  disabled: ["無効と仮定", "Assume disabled"],
  diagramTitle: ["どこが保護される？", "Where does protection apply?"],
  diagramPrediction: ["構成図 · 予測（実測ではありません）", "Topology · prediction, not a measurement"],
  clientNode: ["クライアント", "Client"],
  frontendNode: ["App Service フロントエンド", "App Service front end"],
  termination: ["ここで TLS を終端", "TLS terminates here"],
  workerNode: ["ワーカー / 観測用アプリ", "Worker / inspector app"],
  separateConnection: ["別の接続", "Separate connection"],
  workerUnobservable: ["内部の鍵交換は観測不能。今回のハイブリッド対応の対象外です。", "Unobservable worker key exchange. This connection is outside this hybrid rollout."],
  workerShort: ["鍵交換は観測不能", "Unobservable key exchange"],
  e2eOn: ["E2E TLS：有効の仮定", "E2E TLS: assumed enabled"],
  e2eOff: ["E2E TLS：無効の仮定", "E2E TLS: assumed disabled"],
  e2eUnknown: ["E2E TLS：設定不明", "E2E TLS: unknown"],
  accepted: ["接続できる予測", "Predicted to connect"],
  rejected: ["接続を拒否する予測", "Predicted to reject"],
  conditional: ["条件次第・グループは未確定", "Conditional, group not determined"],
  unobservable: ["観測不能", "Unobservable"],
  hybridAvailable: ["ハイブリッド対応を仮定した相手に、ハイブリッドのみを提示します。", "The client offers only hybrid key exchange to a front end assumed to support it."],
  hybridUnavailable: ["ハイブリッドを選べない相手には HTTP を送らず停止する設計です。単なる失敗だけでは、その理由まで証明できません。", "The client is designed to stop before HTTP if hybrid negotiation is unavailable. A failed connection alone does not prove why it failed."],
  hybridUnknown: ["相手の対応状況が不明です。実際の接続で確かめます。", "Front-end availability is unknown. Observe a real connection."],
  classicalAllowed: ["TLS 1.3 でも古典鍵交換だけで接続できます。最小 TLS と PQC 必須化は別の条件です。", "TLS 1.3 can use classical key exchange. A minimum TLS version does not require PQC."],
  preferredConditional: ["通常のネゴシエーションでは選択グループを保証しません。実測したグループを確認してください。", "Default negotiation does not guarantee a group. Inspect the negotiated group."],
  tls12Rejected: ["申告された最小 TLS 1.3 では TLS 1.2 は拒否されるはずです。", "The declared minimum of TLS 1.3 should reject TLS 1.2."],
  tls12Allowed: ["最小 TLS 1.2 なら、PQC ではない TLS 1.2 接続を許容します。", "A TLS 1.2 minimum permits non-PQC TLS 1.2 connections."],
  minimumUnknown: ["最小 TLS の設定が不明なため、TLS 1.2 を拒否するかは予測できません。", "The minimum TLS setting is unknown, so TLS 1.2 acceptance cannot be predicted."],
  targetLabel: ["自分の App Service の HTTPS origin", "Your App Service HTTPS origin"],
  targetHelp: ["所有または許可を得た接続先のみ指定してください。パスや資格情報は指定しません。公開デモ URL は未設定です。", "Use only an owned or authorized target. Do not include a path or credentials. No public demo URL is configured."],
  invalidTarget: ["有効な HTTPS origin を入力してください（パス・クエリー・資格情報なし）。", "Enter an HTTPS origin without a path, query, fragment, or credentials."],
  cliHelp: ["リポジトリのルートで実行します。Go 1.25 以上が必要です。evidence.json が存在する場合は別名を指定してください。", "Run from the repository root with Go 1.25+. Choose a new output filename if evidence.json already exists."],
  importLabel: ["保存した証拠 JSON を読み込む", "Import a saved evidence JSON file"],
  importHelp: ["最大 1 MiB。ファイルはブラウザー内だけで処理し、送信・既定の保存は行いません。利用者提供の編集可能なデータであり、第三者認証ではありません。", "Maximum 1 MiB. Files stay in this browser: no upload or default persistence. This is editable, user-provided data, not third-party attestation."],
  noEvidence: ["まだ証拠を読み込んでいません。", "No evidence has been imported."],
  importError: ["証拠の形式が不正か、サイズ上限を超えています。", "Invalid evidence format or file size limit exceeded."],
  synthetic: ["架空データ（実測ではありません）", "Synthetic data (not a measurement)"],
  userProvided: ["利用者提供データ（認証済みの証明ではありません）", "User-provided data (not authenticated proof)"],
  match: ["予測と一致", "Matches prediction"],
  mismatch: ["予測と不一致", "Does not match prediction"],
  inconclusive: ["結論保留", "Inconclusive"],
  "not-comparable": ["条件が異なるため照合不可", "Not comparable: different conditions"],
  predictionMatched: ["表示した条件下で予測と一致しました。この接続での観測であり、他の接続や内部区間の保証ではありません。", "The observation matches these conditions. It does not guarantee other connections or the worker hop."],
  predictionMismatched: ["予測の仮定・申告した設定・観測した条件を見直してください。", "Revisit the simulation assumptions, declared configuration, and observed conditions."],
  predictionConditional: ["予測が条件次第のため、一致・不一致は判定しません。実際のグループは証拠に表示します。", "The prediction is conditional; no match verdict is assigned. The evidence still shows the observed group."],
  observationIncomplete: ["通信失敗や証拠不足だけでは、PQC の非対応や意図した拒否を証明できません。", "A connection failure or incomplete evidence does not prove PQC unavailability or deliberate rejection."],
  contextMismatch: ["接続先・テーマ・モード・申告した最小 TLS を揃えてください。", "Match the target, topic, mode, and declared minimum TLS."],
  refuted: ["仮説は反証されます：TLS 1.3 だけでは PQC を必須化できません。", "The hypothesis is refuted: TLS 1.3 alone does not require PQC."],
  conclusionTitle: ["この結果から、何を設計する？", "What should you design from this?"],
  limitations: ["鍵交換・暗号スイート・証明書署名は別の要素です。外側の成功は、内部区間の PQC 化や全クライアントへの強制を意味しません。", "Key exchange, cipher suites, and certificate signatures are distinct. An inbound success does not make the worker hop PQC or enforce PQC for every client."],
  footer: ["App Service 直結のみ · ダミー値のみ使用 · 大量送信なし · Azure 実機結果は未検証", "Direct App Service only · Dummy values only · No bulk requests · Azure results not yet verified"],
  overview: ["対応範囲を、通信の境界から理解する。", "Understand support through connection boundaries."],
  overviewText: ["アプリはリクエストに意味のある応答を返し、CLI はその接続の TLS を観測します。予測・実測・観測不能なことを分けて、サービスの設計判断につなげます。", "The app returns meaningful request observations, while the CLI inspects that connection's TLS. Separate predictions, measurements, and unobservable boundaries before making design decisions."],
  notMeasured: ["図は仕様上の対応範囲です。Azure の実測結果ではありません。", "The diagram describes documented scope, not an Azure measurement."],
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
