/// <reference types="vite/client" />

import { effect, effectScope } from "alien-signals";
import { locale, t } from "../i18n";
import type { Card } from "../types/game";

const assets = import.meta.glob("../assets/*.svg", {
  eager: true,
  import: "default",
}) as Record<string, string>;

const assetByKey = new Map<string, string>();
for (const [path, url] of Object.entries(assets)) {
  const fileName = path.split("/").at(-1) ?? path;
  const key = fileName.replace(/\.svg$/i, "").toLowerCase();
  assetByKey.set(key, url);
}

const suitMark: Record<string, string> = {
  clubs: "♣",
  spades: "♠",
  diamonds: "♦",
  hearts: "♥",
  joker: "★",
};

export class RgCardElement extends HTMLElement {
  private card: Card | null = null;
  private selected = false;
  private disabled = false;
  private disposeScope: (() => void) | null = null;

  connectedCallback(): void {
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

  public setState(card: Card, selected: boolean, disabled: boolean): void {
    this.card = card;
    this.selected = selected;
    this.disabled = disabled;
    this.render();
  }

  public triggerPlayFlash(): void {
    this.classList.remove("play-flash");
    // Force reflow to restart keyframe animation.
    void this.offsetWidth;
    this.classList.add("play-flash");
    window.setTimeout(() => this.classList.remove("play-flash"), 420);
  }

  public triggerCancelPulse(): void {
    this.classList.remove("cancel-pulse");
    // Force reflow to restart keyframe animation.
    void this.offsetWidth;
    this.classList.add("cancel-pulse");
    window.setTimeout(() => this.classList.remove("cancel-pulse"), 260);
  }

  private render(): void {
    const card = this.card;
    if (card === null) {
      this.innerHTML = "";
      return;
    }

    const visualClass = [
      "rg-card",
      `suit-${card.hidden ? "hidden" : card.suit}`,
      `rank-${rankToken(card.rank)}`,
      card.rank === "Joker" ? "rarity-joker" : isFace(card.rank) ? "rarity-face" : "rarity-common",
      this.selected ? "selected" : "",
      this.disabled ? "disabled" : "",
    ]
      .filter(Boolean)
      .join(" ");

    const preservedClasses = ["fan-card", "drag-source", "play-flash", "cancel-pulse"].filter((name) =>
      this.classList.contains(name),
    );
    this.className = [...visualClass.split(" "), ...preservedClasses].filter(Boolean).join(" ");
    this.toggleAttribute("aria-disabled", this.disabled);

    const label = card.hidden ? t("card.hiddenLabel") : `${suitMark[card.suit]} ${card.rank}`;
    this.setAttribute("role", "button");
    this.setAttribute("aria-label", label);
    this.setAttribute("tabindex", this.disabled ? "-1" : "0");

    const artUrl = resolveCardArt(card);
    const topRank = card.hidden ? "?" : card.rank === "Joker" ? "JK" : card.rank;
    const suit = card.hidden ? "?" : suitMark[card.suit];
    const converted = card.fromBoss ? `<span class="converted">${t("card.converted")}</span>` : "";

    this.innerHTML = `
      <div class="card-gild"></div>
      <div class="card-illustration"></div>
      <div class="card-art${card.hidden ? " card-back" : ""}" style="--card-image: url('${artUrl}');"></div>
      <div class="card-corners top-left">
        <span>${topRank}</span>
        <span>${suit}</span>
      </div>
      <div class="card-corners bottom-right">
        <span>${suit}</span>
        <span>${topRank}</span>
      </div>
      <div class="card-main">
        <div class="card-title">${card.hidden ? t("card.faceDown") : `${suit} ${topRank}`}</div>
        ${converted}
      </div>
    `;
  }
}

function isFace(rank: Card["rank"]): boolean {
  return rank === "J" || rank === "Q" || rank === "K" || rank === "Joker";
}

function rankToken(rank: Card["rank"]): string {
  return rank === "Joker" ? "joker" : String(rank).toLowerCase();
}

function resolveCardArt(card: Card): string {
  if (card.hidden) {
    return assetByKey.get("joker_2") ?? "";
  }
  if (card.rank === "Joker") {
    return assetByKey.get(card.id.endsWith("2") ? "joker_2" : "joker_1") ?? "";
  }
  const suitPrefix =
    card.suit === "clubs"
      ? "club"
      : card.suit === "spades"
        ? "spade"
        : card.suit === "diamonds"
          ? "diamond"
          : "heart";
  const rankSuffix =
    card.rank === "A"
      ? "ace"
      : card.rank === "J"
        ? "jack"
        : card.rank === "Q"
          ? "queen"
          : card.rank === "K"
            ? "king"
            : String(card.rank);
  const key = `${suitPrefix}_${rankSuffix}`.toLowerCase();
  return assetByKey.get(key) ?? "";
}

customElements.define("rg-card", RgCardElement);
