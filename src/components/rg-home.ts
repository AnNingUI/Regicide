import { effect, effectScope } from "alien-signals";
import { locale, t, toggleLocale } from "../i18n";
import { store } from "../state/store";

export class RgHomeElement extends HTMLElement {
  private disposeScope: (() => void) | null = null;

  connectedCallback(): void {
    this.bindEvents();
    this.disposeScope = effectScope(() => {
      effect(() => {
        locale();
        this.render();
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
    this.className = "home-root";
    this.innerHTML = `
      <section class="home-hero panel">
        <p class="home-eyebrow">${t("home.eyebrow")}</p>
        <h1>Regicide</h1>
        <p class="home-copy">
          ${t("home.copy")}
        </p>
        <div class="home-actions">
          <button type="button" data-action="single">${t("home.single")}</button>
          <button type="button" data-action="online">${t("home.online")}</button>
          <button type="button" data-action="toggle-locale">${locale() === "zh-CN" ? t("locale.toggle.en-US") : t("locale.toggle.zh-CN")}</button>
        </div>
        <p class="home-tip">${t("home.tip")}</p>
      </section>
    `;
  }

  private bindEvents(): void {
    this.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      const button = target.closest<HTMLButtonElement>("[data-action]");
      if (!button) {
        return;
      }
      const action = button.dataset.action;
      if (action === "single") {
        store.goSingle();
        return;
      }
      if (action === "online") {
        const roomId = `room-${Math.random().toString(36).slice(2, 8)}`;
        store.setRoomId(roomId);
        store.goOnlineLobby();
        return;
      }
      if (action === "toggle-locale") {
        toggleLocale();
      }
    });
  }
}

customElements.define("rg-home", RgHomeElement);
