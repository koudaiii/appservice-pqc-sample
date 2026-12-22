import { predict, scenarioIds } from "./scenarios.mjs";
import { currentLanguage as lang, translate, scenarioLabel } from "./i18n.mjs";
import { renderTopology } from "./diagram.mjs";

const t = key => translate(lang, key);
const $ = id => document.getElementById(id);
let scenarioId = "tls13-does-not-require-pqc";
const quote = value => `'${value.replaceAll("'", "'\\''")}'`;

function targetUrl(origin = $("target").value) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error(t("invalidTarget"));
  }
  const target = new URL("/api/inspect", url.origin);
  target.searchParams.set("scenario", scenarioId);
  return target.href;
}
function conditions() {
  return {scenarioId, targetUrl: targetUrl(), clientMode: $("mode").value, minimumTLS: $("minimum").value,
    frontendHybrid: $("frontend").value};
}
function update() {
  let context;
  try { context = conditions(); } catch { /* An empty or partial origin is not executable. */ }
  const model = context ?? {scenarioId, clientMode: $("mode").value, minimumTLS: $("minimum").value,
    frontendHybrid: $("frontend").value};
  const prediction = predict(model);
  $("prediction").textContent = t(prediction.connection);
  $("prediction").dataset.status = prediction.connection;
  $("rationale").textContent = t(prediction.rationaleKey);
  $("hypothesis").textContent = t(`hypothesis.${scenarioId}`);
  renderTopology($("topology"), model, lang);
  $("target-error").textContent = !context && $("target").value ? t("invalidTarget") : "";
  const commandTarget = context?.targetUrl ?? (!$("target").value ? targetUrl($("target").placeholder) : null);
  $("command").textContent = !commandTarget ? t("invalidTarget")
    : `go -C clients/go run . -url ${quote(commandTarget)} -mode ${quote(model.clientMode)} \\\n  -scenario ${quote(scenarioId)} -declared-min-tls ${quote(model.minimumTLS)} \\\n  -marker 'pqc-demo' -output evidence.json`;
}
for (const id of scenarioIds.filter(id => id !== "worker-boundary")) {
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
for (const id of ["target", "mode", "minimum", "frontend"]) $(id).addEventListener("input", update);

update();
