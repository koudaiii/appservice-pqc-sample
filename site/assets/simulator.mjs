import { predict } from "./scenarios.mjs";
import { buildCommands } from "./commands.mjs";
import { currentLanguage as lang, translate } from "./i18n.mjs";
import { renderTopology } from "./diagram.mjs";

const t = key => translate(lang, key);
const $ = id => document.getElementById(id);
const scenariosByMethod = {
  only: "compatible-client",
  classical: "tls13-does-not-require-pqc",
  tls12: "minimum-tls-version",
};
const labelsByRationale = {
  hybridUnknown: "verifyHybridConnection",
  minimumUnknown: "unknownMinimum",
};
function update() {
  const clientMode = $("connection-method").value;
  const scenarioId = scenariosByMethod[clientMode];
  const model = {scenarioId, clientMode, minimumTLS: $("minimum").value,
    frontendHybrid: "unknown"};
  const prediction = predict(model);
  $("prediction").textContent = t(labelsByRationale[prediction.rationaleKey] ?? prediction.connection);
  $("prediction").dataset.status = prediction.connection;
  $("rationale").textContent = t(prediction.rationaleKey);
  $("hypothesis").textContent = t(`hypothesis.${scenarioId}`);
  renderTopology($("topology"), model, lang);
  let commands;
  try {
    commands = buildCommands({...model, origin: $("target").value || $("target").placeholder});
    $("target-error").textContent = "";
  } catch {
    $("target-error").textContent = t("invalidTarget");
  }
  for (const [id, key] of [["command", "tls"], ["http-command", "http"], ["go-command", "go"], ["go-hybrid-command", "goHybrid"]]) {
    $(id).textContent = commands ? commands[key] : t("invalidTarget");
  }
}
for (const id of ["target", "minimum", "connection-method"]) $(id).addEventListener("input", update);

update();
