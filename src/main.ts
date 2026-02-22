import "./components/rg-card";
import "./components/rg-fx-layer";
import "./components/rg-home";
import "./components/rg-battle";
import "./components/rg-app";

const appRoot = document.querySelector<HTMLDivElement>("#app");
if (!appRoot) {
  throw new Error("Missing #app root node.");
}

if (!window.location.hash) {
  window.location.hash = "#/";
}

appRoot.innerHTML = "<rg-app></rg-app>";

