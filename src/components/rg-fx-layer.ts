import { effect, effectScope } from "alien-signals";
import { locale, t } from "../i18n";

export class RgFxLayerElement extends HTMLElement {
  private disposeScope: (() => void) | null = null;

  connectedCallback(): void {
    this.render();
    this.disposeScope = effectScope(() => {
      effect(() => {
        locale();
        const finishText = this.querySelector<HTMLElement>(".fx-finish span");
        if (finishText) {
          finishText.textContent = t("fx.bossFinish");
        }
      });
    });
  }

  disconnectedCallback(): void {
    if (this.disposeScope !== null) {
      this.disposeScope();
      this.disposeScope = null;
    }
  }

  public burstPlay(): void {
    this.restartClass("play-burst");
    this.spawnParticles(34, 42, "gold");
  }

  public burstHit(damage: number): void {
    this.style.setProperty("--hit-intensity", String(Math.min(1.2, 0.35 + damage / 36)));
    const shakeDistance = damage >= 12 ? 12 : damage >= 6 ? 8 : 5;
    this.style.setProperty("--shake-distance", `${shakeDistance}px`);
    this.restartClass("hit-burst");
    this.spawnParticles(Math.min(86, 16 + damage * 3), 8, "crimson");
  }

  public burstJester(): void {
    this.restartClass("joker-burst");
    this.spawnParticles(72, 280, "arcane");
  }

  public burstFinish(): void {
    this.restartClass("finish-burst");
    this.spawnParticles(120, 42, "victory");
  }

  public burstDrop(x: number, y: number, power = 1): void {
    const px = Math.round(x);
    const py = Math.round(y);
    this.style.setProperty("--drop-x", `${px}px`);
    this.style.setProperty("--drop-y", `${py}px`);
    this.style.setProperty("--drop-scale", String(Math.max(0.7, Math.min(1.5, power))));
    this.restartClass("drop-burst");
    this.spawnParticles(Math.min(72, Math.floor(24 + power * 22)), 44, "gold");
  }

  private spawnParticles(count: number, baseHue: number, type: "gold" | "crimson" | "arcane" | "victory"): void {
    const target = this.querySelector<HTMLElement>(".fx-particles");
    if (!target) {
      return;
    }

    target.innerHTML = "";
    for (let i = 0; i < count; i += 1) {
      const particle = document.createElement("span");
      particle.className = `fx-particle type-${type}`;
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.24;
      const distance = 240 * (0.35 + Math.random() * 0.9);
      const dx = Math.cos(angle) * distance;
      const dy = Math.sin(angle) * distance;
      const size = 2 + Math.random() * 8;
      const delay = Math.floor(Math.random() * 90);
      const hue = Math.floor(baseHue + Math.random() * 18);
      particle.style.setProperty("--dx", `${dx.toFixed(1)}px`);
      particle.style.setProperty("--dy", `${dy.toFixed(1)}px`);
      particle.style.setProperty("--size", `${size.toFixed(1)}px`);
      particle.style.setProperty("--delay", `${delay}ms`);
      particle.style.setProperty("--hue", `${hue}`);
      target.appendChild(particle);
    }

    target.classList.remove("active");
    void target.offsetWidth;
    target.classList.add("active");
    window.setTimeout(() => {
      target.classList.remove("active");
      target.innerHTML = "";
    }, 980);
  }

  private restartClass(className: string): void {
    this.classList.remove(className);
    void this.offsetWidth;
    this.classList.add(className);
  }

  private render(): void {
    this.classList.add("fx-layer");
    this.innerHTML = `
      <div class="fx-pulse"></div>
      <div class="fx-hit"></div>
      <div class="fx-joker"></div>
      <div class="fx-drop"></div>
      <div class="fx-finish"><span>${t("fx.bossFinish")}</span></div>
      <div class="fx-particles"></div>
    `;
  }
}

customElements.define("rg-fx-layer", RgFxLayerElement);
