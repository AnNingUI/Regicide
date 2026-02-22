import { effect, effectScope } from "alien-signals";
import { store } from "../state/store";

export class RgAppElement extends HTMLElement {
  private disposeScope: (() => void) | null = null;

  connectedCallback(): void {
    this.render();
    this.disposeScope = effectScope(() => {
      effect(() => {
        const mode = store.mode();
        const home = this.querySelector<HTMLElement>("#view-home");
        const battle = this.querySelector<HTMLElement>("#view-battle");
        if (!home || !battle) {
          return;
        }
        const showHome = mode === "menu";
        home.classList.toggle("hidden", !showHome);
        battle.classList.toggle("hidden", showHome);
      });
    });
  }

  disconnectedCallback(): void {
    if (this.disposeScope !== null) {
      this.disposeScope();
      this.disposeScope = null;
    }
  }

  private render(): void {
    this.className = "app-root";
    this.innerHTML = `
      <section id="view-home"><rg-home></rg-home></section>
      <section id="view-battle" class="hidden"><rg-battle></rg-battle></section>
    `;
  }
}

customElements.define("rg-app", RgAppElement);

