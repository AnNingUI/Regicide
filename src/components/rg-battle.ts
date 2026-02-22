import { effect, effectScope } from "alien-signals";
import { GameSfx } from "../game/sfx";
import { locale, t, toggleLocale } from "../i18n";
import { store } from "../state/store";
import type { Card, GameState } from "../types/game";

type CardElementLike = HTMLElement & {
  setState: (card: Card, selected: boolean, disabled: boolean) => void;
  triggerPlayFlash: () => void;
  triggerCancelPulse: () => void;
};

type FxLayerLike = HTMLElement & {
  burstPlay: () => void;
  burstHit: (damage: number) => void;
  burstFinish: () => void;
  burstJester: () => void;
  burstDrop: (x: number, y: number, power?: number) => void;
};

interface DragState {
  pointerId: number;
  cardId: string;
  sources: CardElementLike[];
  cardCount: number;
  ghost: HTMLElement;
  moved: boolean;
  insideDropZone: boolean;
}

interface SelectionMetrics {
  attack: number;
  defense: number;
  spadeReduction: number;
  immunityNote: string;
}

export class RgBattleElement extends HTMLElement {
  private disposeScope: (() => void) | null = null;
  private playerContainers = new Map<number, HTMLElement>();
  private playerCardNodes = new Map<number, Map<string, CardElementLike>>();
  private sfx = new GameSfx();
  private audioArmed = false;
  private dragState: DragState | null = null;
  private suppressClickCardId: string | null = null;
  private suppressClickUntil = 0;
  private lastPlayFxTick = 0;
  private lastHitFxTick = 0;
  private lastFinishFxTick = 0;
  private lastJesterFxTick = 0;
  private rulesPanelOpen = false;
  private lastCuePhase: GameState["phase"] | null = null;
  private lastCueStatus: GameState["status"] | null = null;
  private lastCuePlayerIndex = -1;
  private bannerHideTimer: number | undefined;
  private defenseFollowupTimer: number | undefined;
  private shakeResetTimer: number | undefined;
  private bossLagTimer: number | undefined;
  private bossLagRatio = 1;
  private lastBossCardId: string | null = null;
  private lastOnlineConnected = false;
  private lastOnlineConnecting = false;
  private lastOnlineHostId: string | null = null;
  private reconnectRecoveredUntil = 0;
  private hostMigrationMessage: string | null = null;
  private hostMigrationMessageUntil = 0;

  private readonly onWindowPointerMove = (event: PointerEvent): void => {
    this.handleDragMove(event);
  };

  private readonly onWindowPointerUp = (event: PointerEvent): void => {
    this.handleDragEnd(event);
  };

  connectedCallback(): void {
    this.render();
    this.bindEvents();
    this.setupReactiveBindings();
    window.addEventListener("pointermove", this.onWindowPointerMove, { passive: true });
    window.addEventListener("pointerup", this.onWindowPointerUp);
    window.addEventListener("pointercancel", this.onWindowPointerUp);
  }

  disconnectedCallback(): void {
    if (this.disposeScope) {
      this.disposeScope();
      this.disposeScope = null;
    }
    this.cleanupDrag();
    this.closeControlPanel();
    this.setRulesPanelOpen(false);
    this.clearBannerTimers();
    this.clearBossLagTimer();
    window.clearTimeout(this.shakeResetTimer);
    this.shakeResetTimer = undefined;
    window.removeEventListener("pointermove", this.onWindowPointerMove);
    window.removeEventListener("pointerup", this.onWindowPointerUp);
    window.removeEventListener("pointercancel", this.onWindowPointerUp);
  }

  private render(): void {
    this.className = "battle-root";
    this.innerHTML = `
      <rg-fx-layer id="fx-layer"></rg-fx-layer>
      <header class="battle-top panel">
        <div>
          <h2 id="battle-title">${t("battle.title")}</h2>
          <p id="battle-subtitle" class="battle-sub">${t("battle.subtitle")}</p>
        </div>
        <div class="battle-stats">
          <div class="kv"><b id="hud-lbl-status">${t("hud.status")}</b><span id="hud-status">-</span></div>
          <div class="kv"><b id="hud-lbl-phase">${t("hud.phase")}</b><span id="hud-phase">-</span></div>
          <div class="kv"><b id="hud-lbl-turn">${t("hud.turn")}</b><span id="hud-turn">-</span></div>
          <div class="kv"><b id="hud-lbl-draw">${t("hud.draw")}</b><span id="hud-draw">0</span></div>
          <div class="kv"><b id="hud-lbl-discard">${t("hud.discard")}</b><span id="hud-discard">0</span></div>
          <div class="kv"><b id="hud-lbl-boss-left">${t("hud.bossLeft")}</b><span id="hud-boss-left">0</span></div>
          <div class="kv"><b id="hud-lbl-room">${t("hud.room")}</b><span id="hud-room-phase">-</span></div>
        </div>
      </header>
      <section class="battle-main">
        <section class="panel boss-panel">
          <h3 id="boss-title">${t("boss.title")}</h3>
          <div id="boss-empty" class="boss-empty">${t("boss.empty")}</div>
          <div id="boss-wrap" class="boss-wrap hidden">
            <rg-card id="boss-card"></rg-card>
            <div class="boss-kv">
              <div class="boss-health" aria-hidden="true">
                <span id="boss-hp-lag" class="boss-health-fill lag"></span>
                <span id="boss-hp-now" class="boss-health-fill now"></span>
              </div>
              <div class="boss-chip"><b id="boss-hp-label">${t("boss.hp")}</b><span id="boss-hp">0/0</span></div>
              <div class="boss-chip"><b id="boss-atk-label">${t("boss.atk")}</b><span id="boss-atk">0</span></div>
              <div class="boss-chip"><b id="boss-imm-label">${t("boss.imm")}</b><span id="boss-imm">-</span></div>
            </div>
          </div>
          <div id="play-drop-zone" class="play-drop-zone hidden">${t("drop.hint")}</div>
        </section>
        <section class="panel hand-panel">
          <div class="hand-topline">
            <h3 id="hands-title">${t("hands.title")}</h3>
            <div class="row-actions hand-head-controls">
              <button id="btn-clear-selection-hand" type="button" data-action="clear-selection">${t("action.clear")}</button>
            </div>
            <p id="action-hint" class="muted hand-inline-text">${t("action.hint.selectCards")}</p>
            <div id="selection-metrics" class="selection-metrics">
              <span id="metric-attack" class="metric-chip"></span>
              <span id="metric-defense" class="metric-chip"></span>
              <span id="metric-spade" class="metric-chip"></span>
            </div>
            <p id="metric-immunity" class="muted metric-immunity hand-inline-text"></p>
          </div>
          <div id="players-wrap" class="players-wrap"></div>
          <div id="jester-panel" class="jester-panel hidden">
            <h4 id="jester-title">${t("jester.title")}</h4>
            <div class="row-actions">
              <button id="btn-jester-remove" type="button" data-action="jester-remove">${t("jester.remove")}</button>
              <button id="btn-jester-prevent" type="button" data-action="jester-prevent">${t("jester.prevent")}</button>
            </div>
            <div id="jester-next-wrap" class="row-actions"></div>
          </div>
        </section>
      </section>
      <div id="turn-banner" class="turn-banner" aria-live="polite"></div>
      <button id="fab-control" class="fab-control" type="button" data-action="open-control-panel">${t("battle.controlsShort")}</button>
      <button id="fab-rules" class="fab-rules" type="button" data-action="toggle-rules-panel"></button>
      <aside id="rules-float" class="rules-float" aria-hidden="true">
        <h4 id="rules-title"></h4>
        <ul class="rules-list">
          <li id="rule-clubs"></li>
          <li id="rule-spades"></li>
          <li id="rule-diamonds"></li>
          <li id="rule-hearts"></li>
          <li id="rule-joker"></li>
        </ul>
      </aside>
      <dialog id="control-panel" class="control-panel">
        <section class="control-shell panel">
          <header class="control-head">
            <h3 id="panel-title">${t("panel.title")}</h3>
            <button id="panel-close" type="button" data-action="close-control-panel">${t("battle.close")}</button>
          </header>
          <div class="control-body">
            <section class="panel panel-section">
              <h4 id="panel-quick-title">${t("panel.quick")}</h4>
              <div class="row-actions">
                <button type="button" data-action="sfx-toggle"><span id="sfx-label"></span></button>
                <button id="locale-toggle" type="button" data-action="toggle-locale"></button>
                <button id="btn-home" type="button" data-action="home">${t("battle.backHome")}</button>
                <button id="btn-single-reset" type="button" data-action="single-reset">${t("battle.restartSingle")}</button>
              </div>
              <div class="row-actions single-actions">
                <button id="btn-single-p1" type="button" data-action="single-p1">${t("single.p1")}</button>
                <button id="btn-single-p2" type="button" data-action="single-p2">${t("single.p2")}</button>
                <button id="btn-single-p3" type="button" data-action="single-p3">${t("single.p3")}</button>
                <button id="btn-single-p4" type="button" data-action="single-p4">${t("single.p4")}</button>
              </div>
            </section>

            <section class="panel panel-section" id="online-wrap">
              <h4 id="panel-online-title">${t("panel.multiplayer")}</h4>
              <p id="net-status" class="muted">${t("online.offline")}</p>
              <label><span id="label-ws-url">${t("online.wsUrl")}</span><input id="ws-url" type="text" autocomplete="off" /></label>
              <label><span id="label-room-id">${t("online.roomId")}</span><input id="room-id" type="text" autocomplete="off" /></label>
              <label><span id="label-nickname">${t("online.name")}</span><input id="nickname" type="text" autocomplete="off" /></label>
              <div class="row-actions">
                <button id="btn-connect" type="button" data-action="connect">${t("online.connect")}</button>
                <button id="btn-disconnect" type="button" data-action="disconnect">${t("online.disconnect")}</button>
                <button id="btn-start-online" type="button" data-action="start-online">${t("online.startGame")}</button>
              </div>
              <div class="row-actions">
                <button id="btn-copy-link" type="button" data-action="copy-link">${t("online.copyInvite")}</button>
              </div>
              <ul id="members-list" class="member-list"></ul>
              <div class="room-status">
                <h4 id="room-status-title">${t("room.status")}</h4>
                <p id="room-phase" class="muted">-</p>
                <p id="room-capacity" class="muted">-</p>
                <p id="room-connection-state" class="muted">-</p>
                <p id="room-host-change" class="muted hidden">-</p>
                <ol id="room-seats" class="seat-list"></ol>
                <p id="room-queue" class="muted hidden"></p>
              </div>
            </section>

            <section class="panel panel-section">
              <h4 id="panel-chat-title">${t("panel.chat")}</h4>
              <div id="chat-log" class="chat-log"></div>
              <div class="chat-send">
                <input id="chat-input" type="text" placeholder="${t("chat.placeholder")}" />
                <button id="btn-send-chat" type="button" data-action="send-chat">${t("chat.send")}</button>
              </div>
            </section>

            <section class="panel panel-section">
              <h4 id="panel-logs-title">${t("panel.logs")}</h4>
              <div class="log-columns">
                <section>
                  <h5 id="combat-log-title">${t("log.combat")}</h5>
                  <ol id="game-log" class="game-log"></ol>
                </section>
                <section>
                  <h5 id="system-log-title">${t("log.system")}</h5>
                  <ol id="system-log" class="system-log"></ol>
                </section>
              </div>
            </section>
          </div>
        </section>
      </dialog>
    `;
  }

  private bindEvents(): void {
    this.addEventListener("pointerdown", () => void this.armAudio(), { once: true });

    this.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      const button = target.closest<HTMLButtonElement>("[data-action]");
      if (!button) return;
      const action = button.dataset.action;
      if (action === "open-control-panel") return this.openControlPanel();
      if (action === "close-control-panel") return this.closeControlPanel();
      if (action === "toggle-rules-panel") return this.toggleRulesPanel();
      if (action === "toggle-locale") return toggleLocale();
      if (action === "sfx-toggle") return this.toggleSfx();
      if (action === "home") return (this.closeControlPanel(), store.goHome());
      if (action === "single-reset") return (this.closeControlPanel(), store.goSingle());
      if (action === "connect") return (this.syncOnlineInputsToStore(), store.connectOnline());
      if (action === "disconnect") return store.disconnectOnline("用户主动断开。 / Disconnected by user.");
      if (action === "start-online") return store.startOnlineGame();
      if (action === "copy-link") return void store.copyShareLink();
      if (action === "clear-selection") return store.clearSelection();
      if (action === "jester-remove") return store.chooseJester("remove_immunity");
      if (action === "jester-prevent") return store.chooseJester("prevent_counterattack");
      if (action === "send-chat") return this.submitChat();
      if (action === "single-p1") return store.startLocalGame(1);
      if (action === "single-p2") return store.startLocalGame(2);
      if (action === "single-p3") return store.startLocalGame(3);
      if (action === "single-p4") return store.startLocalGame(4);
      if (action?.startsWith("jester-next-")) {
        const seat = Number(action.replace("jester-next-", ""));
        if (!Number.isNaN(seat)) store.chooseJester("choose_next_player", seat);
      }
    });

    this.addEventListener("keydown", (event) => {
      const target = event.target as HTMLElement;
      if (event.key === "Enter" && target.id === "chat-input") {
        event.preventDefault();
        this.submitChat();
      }
    });

    this.addEventListener("pointerdown", (event) => {
      const target = event.target as HTMLElement;
      const cardNode = target.closest<CardElementLike>("rg-card");
      if (cardNode) this.startCardDrag(event, cardNode);
    });

    const panel = this.querySelector<HTMLDialogElement>("#control-panel");
    if (panel) {
      panel.addEventListener("cancel", (event) => {
        event.preventDefault();
        this.closeControlPanel();
      });
      panel.addEventListener("click", (event) => {
        if (event.target === panel) this.closeControlPanel();
      });
    }
  }

  private setupReactiveBindings(): void {
    this.disposeScope = effectScope(() => {
      effect(() => this.syncStaticText());
      effect(() => this.syncHud());
      effect(() => this.syncBossPanel());
      effect(() => this.syncPlayers());
      effect(() => this.syncActionPanel());
      effect(() => this.syncLogs());
      effect(() => this.syncOnlinePanel());
      effect(() => this.syncFx());
      effect(() => this.syncCombatCues());
    });
  }

  private syncStaticText(): void {
    locale();
    setText(this, "#battle-title", t("battle.title"));
    setText(this, "#battle-subtitle", t("battle.subtitle"));
    setText(this, "#hud-lbl-status", t("hud.status"));
    setText(this, "#hud-lbl-phase", t("hud.phase"));
    setText(this, "#hud-lbl-turn", t("hud.turn"));
    setText(this, "#hud-lbl-draw", t("hud.draw"));
    setText(this, "#hud-lbl-discard", t("hud.discard"));
    setText(this, "#hud-lbl-boss-left", t("hud.bossLeft"));
    setText(this, "#hud-lbl-room", t("hud.room"));
    setText(this, "#boss-title", t("boss.title"));
    setText(this, "#boss-empty", t("boss.empty"));
    setText(this, "#boss-hp-label", t("boss.hp"));
    setText(this, "#boss-atk-label", t("boss.atk"));
    setText(this, "#boss-imm-label", t("boss.imm"));
    setText(this, "#play-drop-zone", t("drop.hint"));
    setText(this, "#hands-title", t("hands.title"));
    setText(this, "#btn-clear-selection-hand", t("action.clear"));
    setText(this, "#jester-title", t("jester.title"));
    setText(this, "#btn-jester-remove", t("jester.remove"));
    setText(this, "#btn-jester-prevent", t("jester.prevent"));
    setText(this, "#panel-title", t("panel.title"));
    setText(this, "#panel-close", t("battle.close"));
    setText(this, "#panel-quick-title", t("panel.quick"));
    setText(this, "#panel-online-title", t("panel.multiplayer"));
    setText(this, "#panel-chat-title", t("panel.chat"));
    setText(this, "#panel-logs-title", t("panel.logs"));
    setText(this, "#combat-log-title", t("log.combat"));
    setText(this, "#system-log-title", t("log.system"));
    setText(this, "#label-ws-url", t("online.wsUrl"));
    setText(this, "#label-room-id", t("online.roomId"));
    setText(this, "#label-nickname", t("online.name"));
    setText(this, "#btn-connect", t("online.connect"));
    setText(this, "#btn-disconnect", t("online.disconnect"));
    setText(this, "#btn-start-online", t("online.startGame"));
    setText(this, "#btn-copy-link", t("online.copyInvite"));
    setText(this, "#room-status-title", t("room.status"));
    setText(this, "#btn-send-chat", t("chat.send"));
    setText(this, "#btn-home", t("battle.backHome"));
    setText(this, "#btn-single-reset", t("battle.restartSingle"));
    setText(this, "#btn-single-p1", t("single.p1"));
    setText(this, "#btn-single-p2", t("single.p2"));
    setText(this, "#btn-single-p3", t("single.p3"));
    setText(this, "#btn-single-p4", t("single.p4"));
    setText(this, "#sfx-label", this.getSfxLabel());
    setText(this, "#locale-toggle", this.getLocaleToggleLabel());
    const fab = this.querySelector<HTMLButtonElement>("#fab-control");
    if (fab) {
      fab.textContent = t("battle.controlsShort");
      fab.setAttribute("aria-label", t("battle.controlsAria"));
      fab.setAttribute("title", t("battle.controls"));
    }
    const rulesFab = this.querySelector<HTMLButtonElement>("#fab-rules");
    if (rulesFab) {
      const label = tr("规则", "Rules");
      rulesFab.textContent = label;
      rulesFab.setAttribute("aria-label", tr("显示或隐藏规则", "Show or hide rules"));
      rulesFab.setAttribute("title", tr("花色规则", "Suit Rules"));
    }
    setText(this, "#rules-title", tr("花色效果速览", "Suit Effect Guide"));
    setText(this, "#rule-clubs", tr("♣ 梅花：伤害翻倍。", "♣ Clubs: damage is doubled."));
    setText(this, "#rule-spades", tr("♠ 黑桃：降低 BOSS 攻击。", "♠ Spades: reduce boss attack."));
    setText(this, "#rule-diamonds", tr("♦ 方片：团队摸牌。", "♦ Diamonds: team draws cards."));
    setText(this, "#rule-hearts", tr("♥ 红桃：回收弃牌回牌库。", "♥ Hearts: recover discard to draw pile."));
    setText(this, "#rule-joker", tr("🃏 小丑：三选一战术效果。", "🃏 Joker: choose one tactical effect."));
    const chatInput = this.querySelector<HTMLInputElement>("#chat-input");
    if (chatInput && chatInput.placeholder !== t("chat.placeholder")) {
      chatInput.placeholder = t("chat.placeholder");
    }
  }
  private syncHud(): void {
    const state = store.battleState();
    setText(this, "#hud-status", t(statusKey(state.status)));
    setText(this, "#hud-phase", t(phaseKey(state.phase)));
    setText(this, "#hud-turn", state.players[state.activePlayerIndex]?.name ?? t("hud.dash"));
    setText(this, "#hud-draw", String(state.drawPile.length));
    setText(this, "#hud-discard", String(state.discardPile.length));
    setText(this, "#hud-boss-left", String(state.bossDeck.length + (state.currentBoss ? 1 : 0)));
    setText(this, "#hud-room-phase", formatRoomPhase(store.roomPhaseLabel()));
  }

  private syncBossPanel(): void {
    const boss = store.currentBoss();
    const bossWrap = this.querySelector<HTMLElement>("#boss-wrap");
    const bossEmpty = this.querySelector<HTMLElement>("#boss-empty");
    if (!bossWrap || !bossEmpty) return;
    if (!boss) {
      bossWrap.classList.add("hidden");
      bossEmpty.classList.remove("hidden");
      this.lastBossCardId = null;
      this.bossLagRatio = 0;
      this.clearBossLagTimer();
      this.syncBossHealthBars(0, true);
      return;
    }
    bossWrap.classList.remove("hidden");
    bossEmpty.classList.add("hidden");
    this.querySelector<CardElementLike>("#boss-card")?.setState(boss.card, false, true);
    setText(this, "#boss-hp", `${Math.max(0, boss.hp)} / ${boss.maxHp}`);
    setText(this, "#boss-atk", String(boss.atk));
    setText(this, "#boss-imm", boss.immunityRemoved ? t("boss.immOff") : boss.card.suit.toUpperCase());
    const maxHp = Math.max(1, boss.maxHp);
    const hpRatio = Math.max(0, Math.min(1, Math.max(0, boss.hp) / maxHp));
    const bossChanged = this.lastBossCardId !== boss.card.id;
    if (bossChanged) {
      this.bossLagRatio = hpRatio;
    }
    this.syncBossHealthBars(hpRatio, bossChanged);
    this.lastBossCardId = boss.card.id;
  }

  private syncPlayers(): void {
    const wrap = this.querySelector<HTMLElement>("#players-wrap");
    if (!wrap) return;
    const state = store.battleState();
    const isSingleMode = store.mode() === "single";
    const selected = new Set(state.selectedCardIds);
    const canAct = store.canAct();
    const activeIndex = state.activePlayerIndex;
    this.classList.toggle("single-layout-mode", isSingleMode);
    wrap.classList.toggle("single-layout", isSingleMode);
    const knownIds = new Set(state.players.map((player) => player.id));
    for (const [playerId, playerNode] of this.playerContainers) {
      if (!knownIds.has(playerId)) {
        playerNode.remove();
        this.playerContainers.delete(playerId);
        this.playerCardNodes.delete(playerId);
      }
    }
    state.players.forEach((player, index) => {
      let container = this.playerContainers.get(player.id);
      if (!container) {
        container = document.createElement("article");
        container.className = "player";
        container.innerHTML = `<header class="player-head"><h4 class="player-name"></h4><p class="player-meta"></p></header><div class="cards"></div>`;
        this.playerContainers.set(player.id, container);
        wrap.appendChild(container);
      }
      const isActiveHand = index === activeIndex;
      container.classList.toggle("active", isActiveHand);
      container.classList.toggle("is-active-hand", isActiveHand);
      container.classList.toggle("is-bench", isSingleMode && !isActiveHand);
      if (isSingleMode) {
        container.style.order = isActiveHand ? "2" : "1";
      } else {
        container.style.removeProperty("order");
      }
      const name = container.querySelector<HTMLElement>(".player-name");
      const meta = container.querySelector<HTMLElement>(".player-meta");
      if (name) name.textContent = player.name;
      if (meta) meta.textContent = `${player.hand.length}/${player.handLimit}`;
      const cardsWrap = container.querySelector<HTMLElement>(".cards");
      if (!cardsWrap) return;
      cardsWrap.classList.toggle("hand-fan", isActiveHand);
      cardsWrap.style.setProperty("--fan-count", String(Math.max(1, player.hand.length)));
      let cardMap = this.playerCardNodes.get(player.id);
      if (!cardMap) {
        cardMap = new Map<string, CardElementLike>();
        this.playerCardNodes.set(player.id, cardMap);
      }
      const cardIds = new Set(player.hand.map((card) => card.id));
      for (const [cardId, cardNode] of cardMap) {
        if (!cardIds.has(cardId)) {
          cardNode.remove();
          cardMap.delete(cardId);
        }
      }
      player.hand.forEach((card, cardIndex) => {
        let cardNode = cardMap.get(card.id);
        if (!cardNode) {
          cardNode = document.createElement("rg-card") as CardElementLike;
          const node = cardNode;
          cardNode.dataset.cardId = card.id;
          node.addEventListener("click", () => {
            if (this.shouldSuppressCardClick(card.id)) return;
            if (!store.canAct()) return;
            const latestState = store.battleState();
            const currentPlayer = latestState.players[latestState.activePlayerIndex];
            if (currentPlayer && currentPlayer.id === player.id) store.toggleCard(card.id);
          });
          node.addEventListener("contextmenu", (event) => {
            event.preventDefault();
            if (!store.canAct()) return;
            const latestState = store.battleState();
            const currentPlayer = latestState.players[latestState.activePlayerIndex];
            if (!currentPlayer || currentPlayer.id !== player.id) return;
            if (!latestState.selectedCardIds.includes(card.id)) return;
            store.toggleCard(card.id);
            node.triggerCancelPulse();
            this.triggerBattleShake("s");
            this.sfx.play("cancel");
          });
          cardMap.set(card.id, node);
        }
        const isSelected = selected.has(card.id);
        cardNode.setState(card, isSelected, !(canAct && isActiveHand));
        if (isActiveHand) this.applyFanLayout(cardNode, cardIndex, player.hand.length, isSelected);
        else this.clearFanLayout(cardNode);
        const currentNodeAtIndex = cardsWrap.children.item(cardIndex);
        if (currentNodeAtIndex !== cardNode) cardsWrap.insertBefore(cardNode, currentNodeAtIndex ?? null);
      });
    });
  }

  private syncActionPanel(): void {
    const state = store.battleState();
    const canAct = store.canAct();
    const selectedCount = state.selectedCardIds.length;
    const clearBtn = this.querySelector<HTMLButtonElement>("[data-action='clear-selection']");
    const hint = this.querySelector<HTMLElement>("#action-hint");
    const metricAttack = this.querySelector<HTMLElement>("#metric-attack");
    const metricDefense = this.querySelector<HTMLElement>("#metric-defense");
    const metricSpade = this.querySelector<HTMLElement>("#metric-spade");
    const metricImmunity = this.querySelector<HTMLElement>("#metric-immunity");
    const jesterPanel = this.querySelector<HTMLElement>("#jester-panel");
    const jesterNextWrap = this.querySelector<HTMLElement>("#jester-next-wrap");
    const dropZone = this.querySelector<HTMLElement>("#play-drop-zone");
    if (clearBtn) clearBtn.disabled = selectedCount === 0;
    if (hint) {
      if (state.phase === "defense") hint.textContent = t("action.hint.defenseRequired", { value: state.requiredDefense });
      else if (!canAct) hint.textContent = t("action.hint.waitTurn");
      else if (selectedCount === 0) hint.textContent = t("action.hint.selectCards");
      else hint.textContent = t("action.hint.selectedCount", { count: selectedCount });
    }
    const activePlayer = state.players[state.activePlayerIndex];
    const selectedCards =
      activePlayer === undefined
        ? []
        : activePlayer.hand.filter((card) => state.selectedCardIds.includes(card.id));
    const metrics = this.computeSelectionMetrics(state, selectedCards);
    if (metricAttack) metricAttack.textContent = tr(`攻击 ${metrics.attack}`, `ATK ${metrics.attack}`);
    if (metricDefense) metricDefense.textContent = tr(`防御 ${metrics.defense}`, `DEF ${metrics.defense}`);
    if (metricSpade) metricSpade.textContent = tr(`降攻 ${metrics.spadeReduction}`, `ATK↓ ${metrics.spadeReduction}`);
    if (metricImmunity) metricImmunity.textContent = metrics.immunityNote;
    if (dropZone) {
      const showDrop = canAct && (state.phase === "play" || state.phase === "defense");
      dropZone.classList.toggle("hidden", !showDrop);
      dropZone.classList.toggle("drop-ready", false);
      if (showDrop) {
        dropZone.textContent =
          state.phase === "defense"
            ? t("action.hint.defenseRequired", { value: state.requiredDefense })
            : t("drop.hint");
      }
    }
    if (jesterPanel) {
      const showJester = canAct && state.phase === "choose_jester";
      jesterPanel.classList.toggle("hidden", !showJester);
      if (showJester && jesterNextWrap) {
        jesterNextWrap.innerHTML = "";
        state.players.forEach((player, index) => {
          if (index === state.activePlayerIndex) return;
          const button = document.createElement("button");
          button.type = "button";
          button.dataset.action = `jester-next-${index}`;
          button.textContent = t("jester.force", { name: player.name });
          jesterNextWrap.appendChild(button);
        });
      }
    }
    const onlineWrap = this.querySelector<HTMLElement>("#online-wrap");
    if (onlineWrap) onlineWrap.classList.toggle("hidden", store.mode() !== "online");
  }

  private syncLogs(): void {
    const gameLog = this.querySelector<HTMLOListElement>("#game-log");
    const systemLog = this.querySelector<HTMLOListElement>("#system-log");
    const chatLog = this.querySelector<HTMLElement>("#chat-log");
    if (!gameLog || !systemLog || !chatLog) return;
    const state = store.battleState();
    gameLog.innerHTML = "";
    state.logs.slice(0, 80).forEach((logLine) => {
      const li = document.createElement("li");
      li.textContent = logLine;
      gameLog.appendChild(li);
    });
    const net = store.online();
    systemLog.innerHTML = "";
    net.systemLogs.slice(-80).reverse().forEach((line) => {
      const li = document.createElement("li");
      li.textContent = line;
      systemLog.appendChild(li);
    });
    chatLog.innerHTML = "";
    net.chatLogs.slice(-40).forEach((chat) => {
      const p = document.createElement("p");
      p.textContent = `[${new Date(chat.at).toLocaleTimeString()}] ${chat.fromName}: ${chat.text}`;
      chatLog.appendChild(p);
    });
    chatLog.scrollTop = chatLog.scrollHeight;
  }
  private syncOnlinePanel(): void {
    const net = store.online();
    const phase = store.roomPhaseLabel();
    const now = performance.now();
    if (net.connected && this.lastOnlineConnecting && !this.lastOnlineConnected) {
      this.reconnectRecoveredUntil = now + 4600;
    }
    if (
      net.connected &&
      this.lastOnlineHostId !== null &&
      net.hostId !== null &&
      this.lastOnlineHostId !== net.hostId
    ) {
      const hostName = net.members.find((member) => member.clientId === net.hostId)?.name ?? tr("未知玩家", "Unknown player");
      this.hostMigrationMessage = tr(`房主已转移：${hostName}`, `Host migrated: ${hostName}`);
      this.hostMigrationMessageUntil = now + 6200;
    }
    const reconnecting =
      net.connecting && net.reconnectAttempt > 0
        ? t("online.reconnecting", { attempt: net.reconnectAttempt })
        : net.connecting
          ? t("online.connecting")
          : t("online.offline");
    setText(this, "#net-status", net.connected ? t("online.connected", { roomId: net.roomId, count: net.members.length }) : reconnecting);
    syncInputValue(this.querySelector<HTMLInputElement>("#ws-url"), net.wsUrl);
    syncInputValue(this.querySelector<HTMLInputElement>("#room-id"), net.roomId);
    syncInputValue(this.querySelector<HTMLInputElement>("#nickname"), net.nickname);
    const members = this.querySelector<HTMLElement>("#members-list");
    if (members) {
      members.innerHTML = "";
      net.members.forEach((member) => {
        const li = document.createElement("li");
        li.textContent = `${member.name}${net.hostId === member.clientId ? t("room.hostTag") : ""}${net.clientId === member.clientId ? t("room.youTag") : ""}`;
        members.appendChild(li);
      });
    }
    setText(this, "#room-phase", t("room.phase", { phase: formatRoomPhase(phase) }));
    const seatedCount = Math.min(net.members.length, store.maxRoomSize);
    const capacitySuffix =
      net.members.length > store.maxRoomSize
        ? tr("（超出上限）", " (over capacity)")
        : net.members.length === store.maxRoomSize
          ? tr("（已满）", " (full)")
          : "";
    setText(this, "#room-capacity", `${t("room.capacity", { count: seatedCount, max: store.maxRoomSize })}${capacitySuffix}`);
    const capacityNode = this.querySelector<HTMLElement>("#room-capacity");
    if (capacityNode) {
      capacityNode.classList.toggle("status-warning", net.members.length > store.maxRoomSize);
      capacityNode.classList.toggle("status-full", net.members.length === store.maxRoomSize);
    }
    const connectionState = this.querySelector<HTMLElement>("#room-connection-state");
    if (connectionState) {
      const recovered = net.connected && now < this.reconnectRecoveredUntil;
      const connectionText =
        net.connecting && net.reconnectAttempt > 0
          ? tr(`重连中（第 ${net.reconnectAttempt} 次）`, `Reconnecting (attempt ${net.reconnectAttempt})`)
          : net.connecting
            ? tr("连接中...", "Connecting...")
            : recovered
              ? tr("连接已恢复，状态已同步。", "Connection recovered and state synced.")
              : net.connected
                ? tr("连接稳定。", "Connection stable.")
                : tr("当前离线。", "Offline.");
      connectionState.textContent = connectionText;
      connectionState.classList.toggle("status-warning", net.connecting || !net.connected);
      connectionState.classList.toggle("status-recover", recovered);
    }
    const hostChangeNode = this.querySelector<HTMLElement>("#room-host-change");
    if (hostChangeNode) {
      const showHostNotice = this.hostMigrationMessage !== null && now < this.hostMigrationMessageUntil;
      hostChangeNode.classList.toggle("hidden", !showHostNotice);
      if (showHostNotice) {
        hostChangeNode.textContent = this.hostMigrationMessage ?? "";
      }
    }
    const seats = this.querySelector<HTMLOListElement>("#room-seats");
    if (seats) {
      seats.innerHTML = "";
      for (let i = 0; i < store.maxRoomSize; i += 1) {
        const li = document.createElement("li");
        const member = net.members[i];
        if (member) {
          li.textContent = t("room.seatFilled", { index: i + 1, name: member.name, host: net.hostId === member.clientId ? t("room.hostTag") : "", you: net.clientId === member.clientId ? t("room.youTag") : "" });
          li.className = "seat-filled";
        } else {
          li.textContent = t("room.seatEmpty", { index: i + 1 });
          li.className = "seat-empty";
        }
        seats.appendChild(li);
      }
    }
    const queueNode = this.querySelector<HTMLElement>("#room-queue");
    if (queueNode) {
      const overflow = store.roomOverflowCount();
      if (overflow > 0) {
        queueNode.classList.remove("hidden");
        queueNode.textContent = t("room.queue", {
          count: overflow,
          names: net.members.slice(store.maxRoomSize).map((member) => member.name).join(", "),
        });
      } else {
        queueNode.classList.add("hidden");
      }
    }
    const connectBtn = this.querySelector<HTMLButtonElement>("[data-action='connect']");
    const disconnectBtn = this.querySelector<HTMLButtonElement>("[data-action='disconnect']");
    const startBtn = this.querySelector<HTMLButtonElement>("[data-action='start-online']");
    if (connectBtn) connectBtn.disabled = net.connected || net.connecting;
    if (disconnectBtn) disconnectBtn.disabled = !net.connected && !net.connecting;
    if (startBtn) startBtn.disabled = !(net.connected && store.isHost() && store.roomOverflowCount() === 0);
    this.lastOnlineConnecting = net.connecting;
    this.lastOnlineConnected = net.connected;
    this.lastOnlineHostId = net.hostId;
  }

  private syncFx(): void {
    const fxLayer = this.querySelector<FxLayerLike>("#fx-layer");
    if (!fxLayer) return;
    const playTick = store.playFxTick();
    if (playTick > this.lastPlayFxTick) {
      this.lastPlayFxTick = playTick;
      fxLayer.burstPlay();
      this.sfx.play("play");
    }
    const hit = store.hitFx();
    if (hit.tick > this.lastHitFxTick) {
      this.lastHitFxTick = hit.tick;
      fxLayer.burstHit(hit.damage);
      if (hit.damage >= 12) this.sfx.play("hit_heavy");
      else if (hit.damage >= 6) this.sfx.play("hit_medium");
      else this.sfx.play("hit_light");
    }
    const finishTick = store.finishFxTick();
    if (finishTick > this.lastFinishFxTick) {
      this.lastFinishFxTick = finishTick;
      fxLayer.burstFinish();
      this.sfx.play("finish");
    }
    const jesterTick = store.jesterFxTick();
    if (jesterTick > this.lastJesterFxTick) {
      this.lastJesterFxTick = jesterTick;
      fxLayer.burstJester();
      this.sfx.play("jester");
    }
  }

  private startCardDrag(event: PointerEvent, cardNode: CardElementLike): void {
    if (!store.canAct() || event.button !== 0 || cardNode.classList.contains("disabled")) return;
    const cardId = cardNode.dataset.cardId;
    if (!cardId) return;
    const state = store.battleState();
    const activePlayer = state.players[state.activePlayerIndex];
    if (!activePlayer || !activePlayer.hand.some((card) => card.id === cardId)) return;
    const selectedIds = store.selectedCardIds();
    const dragIds = selectedIds.includes(cardId) ? selectedIds : [cardId];
    const sources = dragIds
      .map((id) => this.querySelector<CardElementLike>(`rg-card[data-card-id="${id}"]`))
      .filter((node): node is CardElementLike => node !== null);
    if (sources.length === 0) return;
    const ghost = this.createDragGhost(sources, event.clientX, event.clientY);
    document.body.appendChild(ghost);
    this.dragState = {
      pointerId: event.pointerId,
      cardId,
      sources,
      cardCount: sources.length,
      ghost,
      moved: false,
      insideDropZone: false,
    };
    sources.forEach((source) => source.classList.add("drag-source"));
    this.sfx.play("select");
  }

  private handleDragMove(event: PointerEvent): void {
    const drag = this.dragState;
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.moved = true;
    this.classList.add("is-dragging");
    const rect = drag.ghost.getBoundingClientRect();
    drag.ghost.style.left = `${event.clientX - rect.width / 2}px`;
    drag.ghost.style.top = `${event.clientY - rect.height / 2}px`;
    const overDrop = this.isOverDropZone(event.clientX, event.clientY);
    if (drag.insideDropZone !== overDrop) {
      drag.insideDropZone = overDrop;
      this.toggleDropReady(overDrop);
    }
  }

  private handleDragEnd(event: PointerEvent): void {
    const drag = this.dragState;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dropped = drag.moved && this.isOverDropZone(event.clientX, event.clientY);
    if (drag.moved) {
      this.suppressClickCardId = drag.cardId;
      this.suppressClickUntil = performance.now() + 320;
    }
    if (dropped && store.canAct()) {
      const selected = new Set(store.selectedCardIds());
      if (!selected.has(drag.cardId)) {
        if (selected.size > 0) store.clearSelection();
        store.toggleCard(drag.cardId);
      }
      drag.sources.forEach((node) => node.triggerPlayFlash());
      const dropPower = Math.min(2, 1 + (drag.cardCount - 1) * 0.2);
      this.querySelector<FxLayerLike>("#fx-layer")?.burstDrop(event.clientX, event.clientY, dropPower);
      this.sfx.play("drop");
      this.triggerBattleShake("m");
      const phase = store.battleState().phase;
      if (phase === "defense") store.confirmDefense();
      else if (phase === "play") store.playSelected();
    }
    this.cleanupDrag();
  }

  private cleanupDrag(): void {
    const drag = this.dragState;
    if (drag) {
      drag.sources.forEach((source) => source.classList.remove("drag-source"));
      drag.ghost.remove();
    }
    this.dragState = null;
    this.classList.remove("is-dragging");
    this.toggleDropReady(false);
  }
  private isOverDropZone(x: number, y: number): boolean {
    const zone = this.querySelector<HTMLElement>("#play-drop-zone");
    if (!zone || zone.classList.contains("hidden")) return false;
    const rect = zone.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }

  private toggleDropReady(next: boolean): void {
    const zone = this.querySelector<HTMLElement>("#play-drop-zone");
    if (zone) zone.classList.toggle("drop-ready", next);
  }

  private shouldSuppressCardClick(cardId: string): boolean {
    if (this.suppressClickCardId === null) return false;
    if (performance.now() > this.suppressClickUntil) {
      this.suppressClickCardId = null;
      return false;
    }
    if (this.suppressClickCardId === cardId) {
      this.suppressClickCardId = null;
      return true;
    }
    return false;
  }

  private submitChat(): void {
    const input = this.querySelector<HTMLInputElement>("#chat-input");
    if (!input) return;
    const text = input.value.trim();
    if (text.length === 0) return;
    store.sendChat(text);
    input.value = "";
  }

  private syncOnlineInputsToStore(): void {
    const wsInput = this.querySelector<HTMLInputElement>("#ws-url");
    const roomInput = this.querySelector<HTMLInputElement>("#room-id");
    const nickInput = this.querySelector<HTMLInputElement>("#nickname");
    if (wsInput) store.setWsUrl(wsInput.value);
    if (roomInput) store.setRoomId(roomInput.value);
    if (nickInput) store.setNickname(nickInput.value);
  }

  private async armAudio(): Promise<void> {
    if (this.audioArmed || !this.sfx.isEnabled()) return;
    await this.sfx.unlock();
    this.audioArmed = true;
  }

  private getSfxLabel(): string {
    return t("sfx.label", { state: this.sfx.isEnabled() ? t("sfx.on") : t("sfx.off") });
  }

  private getLocaleToggleLabel(): string {
    return locale() === "zh-CN" ? t("locale.toggle.en-US") : t("locale.toggle.zh-CN");
  }

  private toggleSfx(): void {
    const next = !this.sfx.isEnabled();
    this.sfx.setEnabled(next);
    if (next) void this.armAudio();
    setText(this, "#sfx-label", this.getSfxLabel());
  }

  private openControlPanel(): void {
    const panel = this.querySelector<HTMLDialogElement>("#control-panel");
    if (panel && !panel.open) panel.showModal();
  }

  private closeControlPanel(): void {
    const panel = this.querySelector<HTMLDialogElement>("#control-panel");
    if (panel && panel.open) panel.close();
  }

  private toggleRulesPanel(): void {
    this.setRulesPanelOpen(!this.rulesPanelOpen);
  }

  private setRulesPanelOpen(next: boolean): void {
    this.rulesPanelOpen = next;
    const panel = this.querySelector<HTMLElement>("#rules-float");
    const fab = this.querySelector<HTMLButtonElement>("#fab-rules");
    if (!panel || !fab) return;
    panel.classList.toggle("open", next);
    panel.setAttribute("aria-hidden", next ? "false" : "true");
    fab.classList.toggle("active", next);
  }

  private syncCombatCues(): void {
    const state = store.battleState();
    const canAct = store.canAct();
    const handPanel = this.querySelector<HTMLElement>(".hand-panel");
    const bossPanel = this.querySelector<HTMLElement>(".boss-panel");
    if (handPanel) {
      const handFocus = canAct && (state.phase === "play" || state.phase === "defense" || state.phase === "choose_jester");
      handPanel.classList.toggle("focus-flame", handFocus);
      handPanel.classList.toggle("focus-defense", canAct && state.phase === "defense");
    }
    if (bossPanel) {
      bossPanel.classList.toggle("focus-flame", state.phase === "defense");
      bossPanel.classList.toggle("focus-boss-attack", state.phase === "defense");
    }

    const firstSync = this.lastCueStatus === null;
    const phaseChanged = firstSync || state.phase !== this.lastCuePhase;
    const activeChanged = firstSync || state.activePlayerIndex !== this.lastCuePlayerIndex;
    if (state.status !== "in_progress") {
      this.lastCueStatus = state.status;
      this.lastCuePhase = state.phase;
      this.lastCuePlayerIndex = state.activePlayerIndex;
      return;
    }

    if (phaseChanged && state.phase === "defense") {
      this.triggerBattleShake("l");
      this.sfx.play("phase");
      this.showTurnBanner(tr("BOSS发动攻击", "Boss attacks"), "boss");
      window.clearTimeout(this.defenseFollowupTimer);
      this.defenseFollowupTimer = window.setTimeout(() => {
        if (store.battleState().phase === "defense") {
          this.showTurnBanner(tr("进入防御阶段", "Defense phase"), "defense");
        }
      }, 520);
    } else if ((phaseChanged || activeChanged) && state.phase === "play") {
      const activeName = state.players[state.activePlayerIndex]?.name ?? "Player";
      this.showTurnBanner(
        canAct ? tr("该你出牌", "Your turn") : tr(`该${activeName}出牌`, `${activeName}'s turn`),
        "turn",
      );
    }

    this.lastCueStatus = state.status;
    this.lastCuePhase = state.phase;
    this.lastCuePlayerIndex = state.activePlayerIndex;
  }

  private showTurnBanner(message: string, tone: "turn" | "boss" | "defense"): void {
    const banner = this.querySelector<HTMLElement>("#turn-banner");
    if (!banner) return;
    banner.textContent = message;
    banner.classList.remove("turn", "boss", "defense", "show");
    banner.classList.add(tone);
    // Force style flush to restart animation when the same class is reused.
    void banner.offsetWidth;
    banner.classList.add("show");
    this.clearBannerTimers();
    this.bannerHideTimer = window.setTimeout(() => {
      banner.classList.remove("show");
    }, 1500);
  }

  private clearBannerTimers(): void {
    window.clearTimeout(this.bannerHideTimer);
    window.clearTimeout(this.defenseFollowupTimer);
    this.bannerHideTimer = undefined;
    this.defenseFollowupTimer = undefined;
  }

  private applyFanLayout(
    cardNode: CardElementLike,
    cardIndex: number,
    cardCount: number,
    selected: boolean,
  ): void {
    const count = Math.max(1, cardCount);
    const offset = cardIndex - (count - 1) / 2;
    const spreadWidth = Math.max(420, Math.min(1420, count * 132));
    const stepX = count <= 1 ? 0 : spreadWidth / (count - 1);
    const fanX = offset * stepX;
    const normalizedOffset = count <= 1 ? 0 : Math.abs(offset) / ((count - 1) / 2);
    const fanLift = Math.min(98, 34 + count * 7.1);
    const fanY = Math.pow(normalizedOffset, 1.55) * fanLift;
    const edgeAngle = Math.min(24, 9 + count * 1.4);
    const angleStep = count <= 1 ? 0 : edgeAngle / ((count - 1) / 2);
    const fanAngle = offset * angleStep;
    const zBase = 100 + cardIndex * 2;
    const selectedZ = 2200 + cardIndex;
    cardNode.classList.add("fan-card");
    cardNode.style.setProperty("--fan-index", String(cardIndex));
    cardNode.style.setProperty("--fan-count", String(count));
    cardNode.style.setProperty("--fan-x", `${fanX.toFixed(2)}px`);
    cardNode.style.setProperty("--fan-y", `${fanY.toFixed(2)}px`);
    cardNode.style.setProperty("--fan-rot", `${fanAngle.toFixed(2)}deg`);
    cardNode.style.setProperty("--fan-z", String(selected ? selectedZ : zBase));
    cardNode.style.setProperty("--fan-hover-z", String(selected ? selectedZ + 30 : zBase + 220));
  }

  private clearFanLayout(cardNode: CardElementLike): void {
    cardNode.classList.remove("fan-card");
    cardNode.style.removeProperty("--fan-index");
    cardNode.style.removeProperty("--fan-count");
    cardNode.style.removeProperty("--fan-x");
    cardNode.style.removeProperty("--fan-y");
    cardNode.style.removeProperty("--fan-rot");
    cardNode.style.removeProperty("--fan-z");
    cardNode.style.removeProperty("--fan-hover-z");
  }

  private syncBossHealthBars(targetRatio: number, immediateLag: boolean): void {
    const nowBar = this.querySelector<HTMLElement>("#boss-hp-now");
    const lagBar = this.querySelector<HTMLElement>("#boss-hp-lag");
    if (!nowBar || !lagBar) return;
    const clamped = Math.max(0, Math.min(1, targetRatio));
    nowBar.style.transform = `scaleX(${clamped.toFixed(4)})`;
    if (immediateLag || clamped >= this.bossLagRatio) {
      this.clearBossLagTimer();
      this.bossLagRatio = clamped;
      lagBar.style.transform = `scaleX(${clamped.toFixed(4)})`;
      return;
    }
    this.clearBossLagTimer();
    this.bossLagTimer = window.setTimeout(() => {
      this.bossLagRatio = clamped;
      lagBar.style.transform = `scaleX(${clamped.toFixed(4)})`;
      this.bossLagTimer = undefined;
    }, 170);
  }

  private clearBossLagTimer(): void {
    window.clearTimeout(this.bossLagTimer);
    this.bossLagTimer = undefined;
  }

  private triggerBattleShake(level: "s" | "m" | "l"): void {
    this.classList.remove("shake-s", "shake-m", "shake-l");
    const className = level === "s" ? "shake-s" : level === "m" ? "shake-m" : "shake-l";
    // Force style flush to replay the keyframe when the same class is reused.
    void this.offsetWidth;
    this.classList.add(className);
    window.clearTimeout(this.shakeResetTimer);
    this.shakeResetTimer = window.setTimeout(() => {
      this.classList.remove("shake-s", "shake-m", "shake-l");
      this.shakeResetTimer = undefined;
    }, level === "l" ? 300 : level === "m" ? 210 : 140);
  }

  private createDragGhost(cards: CardElementLike[], x: number, y: number): HTMLElement {
    const baseRect = cards[0].getBoundingClientRect();
    const previewCards = cards.slice(0, 3);
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost-stack";
    const offsetX = 14;
    const offsetY = 8;
    const width = Math.round(baseRect.width + offsetX * Math.max(0, previewCards.length - 1));
    const height = Math.round(baseRect.height + offsetY * Math.max(0, previewCards.length - 1));
    ghost.style.width = `${width}px`;
    ghost.style.height = `${height}px`;
    ghost.style.left = `${Math.round(x - width / 2)}px`;
    ghost.style.top = `${Math.round(y - height / 2)}px`;
    previewCards.forEach((card, index) => {
      const clone = card.cloneNode(true) as HTMLElement;
      clone.classList.remove("selected", "drag-source");
      clone.classList.add("drag-ghost-card");
      clone.style.width = `${Math.round(baseRect.width)}px`;
      clone.style.height = `${Math.round(baseRect.height)}px`;
      clone.style.transform = `translate(${index * offsetX}px, ${index * offsetY}px) rotate(${(index - 1) * 3}deg)`;
      ghost.appendChild(clone);
    });
    if (cards.length > 1) {
      const count = document.createElement("span");
      count.className = "drag-ghost-count";
      count.textContent = `x${cards.length}`;
      ghost.appendChild(count);
    }
    return ghost;
  }

  private computeSelectionMetrics(state: GameState, selectedCards: Card[]): SelectionMetrics {
    let attack = 0;
    let defense = 0;
    let spadeReduction = 0;
    let blockedAbilityCount = 0;
    const boss = state.currentBoss;
    for (const card of selectedCards) {
      const point = previewCardPoint(card);
      defense += point;
      if (card.rank === "Joker") {
        continue;
      }
      const abilityEnabled =
        boss !== null &&
        !card.fromBoss &&
        card.suit !== "joker" &&
        (boss.immunityRemoved || card.suit !== boss.card.suit);
      if (card.suit === "clubs" && abilityEnabled) attack += point * 2;
      else attack += point;
      if (card.suit === "spades" && abilityEnabled) spadeReduction += point;
      if (boss !== null && !boss.immunityRemoved && !card.fromBoss && card.suit !== "joker" && card.suit === boss.card.suit) {
        blockedAbilityCount += 1;
      }
    }
    const immunityNote = this.formatImmunityNote(state, blockedAbilityCount);
    return { attack, defense, spadeReduction, immunityNote };
  }

  private formatImmunityNote(state: GameState, blockedAbilityCount: number): string {
    const boss = state.currentBoss;
    if (boss === null) return tr("当前无首领。", "No active boss.");
    if (boss.immunityRemoved) return tr("免疫已移除，花色技能可生效。", "Immunity removed. Suit abilities are active.");
    const immuneSuit = suitGlyph(boss.card.suit);
    if (blockedAbilityCount > 0) {
      return tr(
        `当前免疫 ${immuneSuit}，已拦截 ${blockedAbilityCount} 张牌的花色技能。`,
        `Immune suit ${immuneSuit}; blocked ${blockedAbilityCount} selected suit abilities.`,
      );
    }
    return tr(`当前免疫 ${immuneSuit}。`, `Immune suit: ${immuneSuit}.`);
  }
}

function statusKey(status: GameState["status"]): "state.in_progress" | "state.won" | "state.lost" {
  if (status === "won") return "state.won";
  if (status === "lost") return "state.lost";
  return "state.in_progress";
}

function phaseKey(phase: GameState["phase"]): "phase.play" | "phase.defense" | "phase.choose_jester" {
  if (phase === "defense") return "phase.defense";
  if (phase === "choose_jester") return "phase.choose_jester";
  return "phase.play";
}

function setText(root: ParentNode, selector: string, value: string): void {
  const node = root.querySelector<HTMLElement>(selector);
  if (node && node.textContent !== value) node.textContent = value;
}

function syncInputValue(input: HTMLInputElement | null, value: string): void {
  if (!input || document.activeElement === input) return;
  if (input.value !== value) input.value = value;
}

function formatRoomPhase(phase: string): string {
  if (phase === "connecting") return t("roomPhase.connecting");
  if (phase === "offline") return t("roomPhase.offline");
  if (phase === "in_battle") return t("roomPhase.in_battle");
  if (phase === "victory") return t("roomPhase.victory");
  if (phase === "defeat") return t("roomPhase.defeat");
  if (phase === "waiting") return t("roomPhase.waiting");
  return phase;
}

function tr(zh: string, en: string): string {
  return locale() === "zh-CN" ? zh : en;
}

function previewCardPoint(card: Card): number {
  if (card.rank === "Joker") return 0;
  if (card.rank === "A") return 1;
  if (card.rank === "J") return 10;
  if (card.rank === "Q") return 15;
  if (card.rank === "K") return 20;
  return Number(card.rank);
}

function suitGlyph(suit: Card["suit"]): string {
  if (suit === "clubs") return "♣";
  if (suit === "spades") return "♠";
  if (suit === "diamonds") return "♦";
  if (suit === "hearts") return "♥";
  return "🃏";
}

customElements.define("rg-battle", RgBattleElement);


