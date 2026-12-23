import { predict, scenarioIds } from "./scenarios.mjs";
import { buildCommands } from "./commands.mjs";
import { currentLanguage as lang, translate, scenarioLabel } from "./i18n.mjs";
import { renderTopology } from "./diagram.mjs";

const t = key => translate(lang, key);
const $ = id => document.getElementById(id);
let scenarioId = "tls13-does-not-require-pqc";
function update() {
  const model = {scenarioId, clientMode: $("mode").value, minimumTLS: $("minimum").value,
    frontendHybrid: $("frontend").value};
  const prediction = predict(model);
  $("prediction").textContent = t(prediction.connection);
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
  for (const [id, key] of [["command", "tls"], ["http-command", "http"], ["go-command", "go"]]) {
    $(id).textContent = commands ? commands[key] : t("invalidTarget");
  }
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
