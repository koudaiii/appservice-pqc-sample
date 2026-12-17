import { predict, scenarioIds } from "./scenarios.mjs";
import { compareEvidence, parseEvidence } from "./evidence.mjs";
import { currentLanguage as lang, translate, scenarioLabel } from "./i18n.mjs";
import { renderTopology } from "./diagram.mjs";

const t = key => translate(lang, key);
const $ = id => document.getElementById(id);
let scenarioId = "tls13-does-not-require-pqc";
let imported = null;
let importEpoch = 0;
const quote = value => `'${value.replaceAll("'", "'\\''")}'`;

function targetUrl() {
  const url = new URL($("target").value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error(t("invalidTarget"));
  }
  const target = new URL("/api/inspect", url.origin);
  target.searchParams.set("scenario", scenarioId);
  return target.href;
}
function conditions() {
  return {scenarioId, targetUrl: targetUrl(), clientMode: $("mode").value, minimumTLS: $("minimum").value,
    frontendHybrid: $("frontend").value, endToEndTLS: $("e2e").value === "unknown" ? "unknown" : $("e2e").value === "true"};
}
function showComparison(context) {
  if (!imported) return;
  const comparison = context ? compareEvidence(context, imported) : {status: "not-comparable", rationaleKey: "contextMismatch"};
  $("comparison").textContent = t(comparison.status);
  $("comparison").dataset.status = comparison.status;
  $("comparison-detail").textContent = t(comparison.rationaleKey);
  if (comparison.status === "match" && scenarioId === "tls13-does-not-require-pqc" && imported.mode === "classical") {
    $("comparison-detail").textContent += ` ${t("refuted")}`;
  }
}
function update() {
  let context;
  try { context = conditions(); } catch { /* An empty or partial origin is not executable. */ }
  const model = context ?? {scenarioId, clientMode: $("mode").value, minimumTLS: $("minimum").value,
    frontendHybrid: $("frontend").value, endToEndTLS: $("e2e").value === "unknown" ? "unknown" : $("e2e").value === "true"};
  const prediction = predict(model);
  $("prediction").textContent = t(prediction.connection);
  $("prediction").dataset.status = prediction.connection;
  $("rationale").textContent = t(prediction.rationaleKey);
  $("hypothesis").textContent = t(`hypothesis.${scenarioId}`);
  renderTopology($("topology"), model, lang);
  $("target-error").textContent = !context && $("target").value ? t("invalidTarget") : "";
  $("command").textContent = !context ? t("invalidTarget") : scenarioId === "worker-boundary" ? t("workerUnobservable")
    : `go -C clients/go run . -url ${quote(context.targetUrl)} -mode ${quote(context.clientMode)} \\\n  -scenario ${quote(scenarioId)} -declared-min-tls ${quote(context.minimumTLS)} \\\n  -marker 'pqc-demo' -output evidence.json`;
  showComparison(context);
}
for (const id of scenarioIds) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.scenario = id;
  button.textContent = scenarioLabel(lang, id);
  button.setAttribute("aria-pressed", String(id === scenarioId));
  button.addEventListener("click", () => {
    scenarioId = id;
    $("mode").value = id === "tls13-does-not-require-pqc" ? "classical" : "only";
    for (const sibling of $("topics").children) sibling.setAttribute("aria-pressed", String(sibling === button));
    update();
  });
  $("topics").append(button);
}
for (const id of ["target", "mode", "minimum", "frontend", "e2e"]) $(id).addEventListener("input", update);

$("evidence-file").addEventListener("change", async event => {
  const epoch = ++importEpoch;
  imported = null;
  $("comparison").textContent = t("noEvidence");
  $("comparison").removeAttribute("data-status");
  $("comparison-detail").textContent = "";
  $("evidence-context").textContent = "";
  $("evidence-response").textContent = "";
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 1048576) throw new Error("Too large");
    const evidence = parseEvidence(await file.text());
    if (epoch !== importEpoch) return;
    imported = evidence;
    $("evidence-context").textContent = `${t(evidence.tool.version === "synthetic" ? "synthetic" : "userProvided")}\n${evidence.time}\n${evidence.url}\n${evidence.mode} · ${evidence.tls.version ?? "—"} · ${evidence.tls.group ?? "—"}`;
    $("evidence-response").textContent = JSON.stringify(evidence, null, 2);
    update();
  } catch {
    if (epoch === importEpoch) $("comparison").textContent = t("importError");
  }
});
update();
