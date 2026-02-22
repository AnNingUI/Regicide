function createGameState(playerCount, playerNames) {
  const handLimitByPlayerCount = { 1: 8, 2: 7, 3: 6, 4: 5 };
  const suits = ['clubs', 'spades', 'diamonds', 'hearts'];
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  const clampedPlayerCount = Math.min(Math.max(playerCount, 1), 4);
  const handLimit = handLimitByPlayerCount[clampedPlayerCount];
  let idCounter = 1;
  const nextId = () => `c_${idCounter++}`;

  const fullDeck = [];
  for (const suit of suits) {
    for (const rank of ranks) {
      fullDeck.push({
        id: nextId(),
        suit,
        rank,
        fromBoss: false,
      });
    }
  }

  const bossCards = fullDeck.filter((card) => card.rank === 'J' || card.rank === 'Q' || card.rank === 'K');
  const nonBossCards = fullDeck.filter((card) => card.rank !== 'J' && card.rank !== 'Q' && card.rank !== 'K');

  if (clampedPlayerCount >= 3) {
    nonBossCards.push(
      { id: nextId(), suit: 'joker', rank: 'Joker', fromBoss: false },
      { id: nextId(), suit: 'joker', rank: 'Joker', fromBoss: false },
    );
  }

  const js = shuffle(bossCards.filter((card) => card.rank === 'J'));
  const qs = shuffle(bossCards.filter((card) => card.rank === 'Q'));
  const ks = shuffle(bossCards.filter((card) => card.rank === 'K'));
  const bossDeck = [...ks, ...qs, ...js];
  const drawPile = shuffle(nonBossCards);

  const players = Array.from({ length: clampedPlayerCount }, (_, idx) => ({
    id: idx,
    name: playerNames?.[idx] || `Player ${idx + 1}`,
    handLimit,
    hand: [],
  }));

  for (let i = 0; i < handLimit; i += 1) {
    for (const player of players) {
      const card = drawPile.pop();
      if (card !== undefined) {
        player.hand.push(card);
      }
    }
  }

  const firstBossCard = bossDeck.pop() || null;
  const currentBoss = firstBossCard === null ? null : createBossState(firstBossCard);

  const state = {
    status: currentBoss === null ? 'won' : 'in_progress',
    phase: 'play',
    playerCount: clampedPlayerCount,
    players,
    activePlayerIndex: 0,
    forcedNextPlayerIndex: null,
    bossDeck,
    currentBoss,
    drawPile,
    discardPile: [],
    selectedCardIds: [],
    turnPlayedCards: [],
    requiredDefense: 0,
    counterattackPrevented: false,
    logs: [],
  };

  appendLog(state, `Game started (${clampedPlayerCount} players).`);
  if (currentBoss !== null) {
    appendLog(state, `Boss appears: ${describeCard(currentBoss.card)} (HP ${currentBoss.hp}, ATK ${currentBoss.atk}).`);
  }
  return state;
}

function applyGameAction(state, action) {
  if (!action || typeof action !== 'object') {
    return;
  }
  if (action.type === 'toggle_card') {
    toggleSelection(state, action.cardId);
    return;
  }
  if (action.type === 'clear_selection') {
    clearSelection(state);
    return;
  }
  if (action.type === 'play_selected') {
    playSelectedCards(state);
    return;
  }
  if (action.type === 'confirm_defense') {
    confirmDefense(state);
    return;
  }
  if (action.type === 'choose_jester') {
    chooseJesterEffect(state, action.effect, action.nextPlayerIndex);
  }
}

function toggleSelection(state, cardId) {
  if (state.status !== 'in_progress') {
    return;
  }
  const activePlayer = state.players[state.activePlayerIndex];
  const hasCard = activePlayer.hand.some((card) => card.id === cardId);
  if (!hasCard) {
    return;
  }
  const idx = state.selectedCardIds.indexOf(cardId);
  if (idx >= 0) {
    state.selectedCardIds.splice(idx, 1);
    return;
  }
  state.selectedCardIds.push(cardId);
}

function clearSelection(state) {
  state.selectedCardIds = [];
}

function playSelectedCards(state) {
  if (state.status !== 'in_progress' || state.phase !== 'play') {
    return;
  }

  const activePlayer = state.players[state.activePlayerIndex];
  const selectedCards = activePlayer.hand.filter((card) => state.selectedCardIds.includes(card.id));
  const validationError = validatePlaySelection(selectedCards);
  if (validationError !== null) {
    appendLog(state, validationError);
    return;
  }

  removeCardsFromHand(activePlayer, selectedCards);
  state.turnPlayedCards = selectedCards;
  state.selectedCardIds = [];
  appendLog(state, `${activePlayer.name} played: ${selectedCards.map(describeCard).join(' + ')}`);

  if (selectedCards.length === 1 && selectedCards[0].rank === 'Joker') {
    state.phase = 'choose_jester';
    appendLog(state, 'Choose one Jester effect.');
    return;
  }

  resolvePlayedCards(state);
}

function chooseJesterEffect(state, effect, nextPlayerIndex) {
  if (state.status !== 'in_progress' || state.phase !== 'choose_jester') {
    return;
  }
  const boss = state.currentBoss;
  if (boss === null) {
    return;
  }

  if (effect === 'remove_immunity') {
    boss.immunityRemoved = true;
    appendLog(state, `Jester: immunity removed from ${describeCard(boss.card)}.`);
  } else if (effect === 'prevent_counterattack') {
    state.counterattackPrevented = true;
    appendLog(state, 'Jester: counterattack prevented this turn.');
  } else if (effect === 'choose_next_player') {
    const defaultNext = (state.activePlayerIndex + 1) % state.players.length;
    const target = Number.isInteger(nextPlayerIndex) ? nextPlayerIndex : defaultNext;
    const clamped = Math.min(Math.max(target, 0), state.players.length - 1);
    state.forcedNextPlayerIndex = clamped;
    appendLog(state, `Jester: next player forced to ${state.players[clamped].name}.`);
  } else {
    appendLog(state, 'Invalid jester effect.');
    return;
  }

  state.phase = 'play';
  resolveDamageAndCounterattack(state, 0);
}

function confirmDefense(state) {
  if (state.status !== 'in_progress' || state.phase !== 'defense') {
    return;
  }

  const activePlayer = state.players[state.activePlayerIndex];
  const selected = activePlayer.hand.filter((card) => state.selectedCardIds.includes(card.id));
  const total = selected.reduce((sum, card) => sum + cardPoint(card), 0);
  if (total < state.requiredDefense) {
    appendLog(state, `Defense too low: need ${state.requiredDefense}, selected ${total}.`);
    return;
  }

  removeCardsFromHand(activePlayer, selected);
  state.discardPile.push(...selected);
  appendLog(state, `${activePlayer.name} discarded ${total} defense points.`);

  state.requiredDefense = 0;
  state.phase = 'play';
  state.selectedCardIds = [];
  finishTurn(state);
}

function cardPoint(card) {
  if (card.rank === 'Joker') return 0;
  if (card.rank === 'A') return 1;
  if (card.rank === 'J') return 10;
  if (card.rank === 'Q') return 15;
  if (card.rank === 'K') return 20;
  return Number(card.rank);
}

function describeCard(card) {
  if (card.rank === 'Joker') return 'Joker';
  const suitLabel = card.suit === 'clubs' ? 'C' : card.suit === 'spades' ? 'S' : card.suit === 'diamonds' ? 'D' : 'H';
  const convertedFlag = card.fromBoss ? '*' : '';
  return `${suitLabel}${card.rank}${convertedFlag}`;
}

function resolvePlayedCards(state) {
  const boss = state.currentBoss;
  if (boss === null) return;
  const abilityCards = state.turnPlayedCards.filter((card) => card.rank !== 'Joker' && !card.fromBoss);

  let damage = 0;
  let spadeReduction = 0;
  let diamondDrawCount = 0;
  let heartRecoverCount = 0;

  for (const card of state.turnPlayedCards) {
    if (card.rank === 'Joker') continue;
    const point = cardPoint(card);
    const hasSuitAbility = !card.fromBoss && suitAbilityEnabled(boss, card.suit);
    if (card.suit === 'clubs' && hasSuitAbility) damage += point * 2;
    else damage += point;
  }

  for (const card of abilityCards) {
    if (!suitAbilityEnabled(boss, card.suit)) continue;
    const point = cardPoint(card);
    if (card.suit === 'spades') spadeReduction += point;
    else if (card.suit === 'diamonds') diamondDrawCount += point;
    else if (card.suit === 'hearts') heartRecoverCount += point;
  }

  if (spadeReduction > 0) {
    const before = boss.atk;
    boss.atk = Math.max(0, boss.atk - spadeReduction);
    appendLog(state, `Spades effect: ATK ${before} -> ${boss.atk}.`);
  }
  if (diamondDrawCount > 0) {
    appendLog(state, `Diamonds effect: team draws ${diamondDrawCount} total.`);
    drawRoundRobin(state, diamondDrawCount);
    if (state.status !== 'in_progress') return;
  }
  if (heartRecoverCount > 0) {
    recoverCardsToDrawBottom(state, heartRecoverCount);
  }

  resolveDamageAndCounterattack(state, damage);
}

function resolveDamageAndCounterattack(state, damage) {
  const boss = state.currentBoss;
  if (boss === null) return;

  if (damage > 0) {
    const before = boss.hp;
    boss.hp -= damage;
    appendLog(state, `Damage ${damage}: Boss HP ${before} -> ${Math.max(boss.hp, 0)}.`);
  } else {
    appendLog(state, 'No damage this action.');
  }

  if (boss.hp <= 0) {
    handleBossDefeat(state, boss);
    if (state.status === 'in_progress') finishTurn(state);
    return;
  }

  if (state.counterattackPrevented) {
    appendLog(state, 'Counterattack prevented.');
    finishTurn(state);
    return;
  }

  const required = boss.atk;
  if (required <= 0) {
    appendLog(state, 'Boss ATK is 0. No defense required.');
    finishTurn(state);
    return;
  }

  state.phase = 'defense';
  state.requiredDefense = required;
  state.selectedCardIds = [];
  appendLog(state, `${state.players[state.activePlayerIndex].name} must defend ${required} points.`);

  const handPower = state.players[state.activePlayerIndex].hand.reduce((sum, card) => sum + cardPoint(card), 0);
  if (handPower < required) {
    setLose(state, `${state.players[state.activePlayerIndex].name} cannot defend enough. Team lost.`);
  }
}

function handleBossDefeat(state, boss) {
  if (boss.hp < 0) {
    state.discardPile.push({ ...boss.card, fromBoss: true });
    appendLog(state, `Boss ${describeCard(boss.card)} defeated (overkill).`);
  } else {
    state.drawPile.push({ ...boss.card, fromBoss: true });
    appendLog(state, `Boss ${describeCard(boss.card)} converted and moved to draw pile top.`);
  }

  const nextBossCard = state.bossDeck.pop() || null;
  if (nextBossCard === null) {
    state.currentBoss = null;
    state.status = 'won';
    appendLog(state, 'All bosses cleared. Victory.');
    return;
  }
  state.currentBoss = createBossState(nextBossCard);
  appendLog(state, `New boss: ${describeCard(state.currentBoss.card)} (HP ${state.currentBoss.hp}, ATK ${state.currentBoss.atk}).`);
}

function finishTurn(state) {
  if (state.status !== 'in_progress') return;

  state.discardPile.push(...state.turnPlayedCards);
  state.turnPlayedCards = [];
  state.counterattackPrevented = false;
  state.selectedCardIds = [];
  state.requiredDefense = 0;
  if (state.phase === 'defense') state.phase = 'play';

  refillAllHands(state);
  if (state.status !== 'in_progress') return;

  if (state.forcedNextPlayerIndex !== null) {
    state.activePlayerIndex = state.forcedNextPlayerIndex;
    state.forcedNextPlayerIndex = null;
  } else {
    state.activePlayerIndex = (state.activePlayerIndex + 1) % state.players.length;
  }
  appendLog(state, `Turn moves to ${state.players[state.activePlayerIndex].name}.`);
}

function refillAllHands(state) {
  for (const player of state.players) {
    while (player.hand.length < player.handLimit) {
      const card = drawOne(state);
      if (card === null) {
        setLose(state, 'No cards available to refill hands. Team lost.');
        return;
      }
      player.hand.push(card);
    }
  }
}

function drawRoundRobin(state, totalCount) {
  let remaining = totalCount;
  while (remaining > 0) {
    let drewInCycle = false;
    for (let offset = 0; offset < state.players.length && remaining > 0; offset += 1) {
      const idx = (state.activePlayerIndex + offset) % state.players.length;
      const player = state.players[idx];
      if (player.hand.length >= player.handLimit) continue;
      const card = drawOne(state);
      if (card === null) {
        setLose(state, 'Draw effect failed because no cards are available. Team lost.');
        return;
      }
      player.hand.push(card);
      remaining -= 1;
      drewInCycle = true;
    }
    if (!drewInCycle) return;
  }
}

function recoverCardsToDrawBottom(state, count) {
  if (count <= 0 || state.discardPile.length === 0) return;

  const recoverCount = Math.min(count, state.discardPile.length);
  const indexed = state.discardPile.map((card, idx) => ({ card, idx }));
  indexed.sort((a, b) => cardPoint(b.card) - cardPoint(a.card));
  const selected = indexed.slice(0, recoverCount).sort((a, b) => b.idx - a.idx);
  const cards = [];
  for (const item of selected) {
    const [removed] = state.discardPile.splice(item.idx, 1);
    if (removed !== undefined) cards.push(removed);
  }
  const shuffled = shuffle(cards);
  state.drawPile = [...shuffled, ...state.drawPile];
  appendLog(state, `Hearts effect: recovered ${shuffled.length} cards to draw pile bottom.`);
}

function drawOne(state) {
  if (state.drawPile.length === 0) {
    if (state.discardPile.length === 0) return null;
    state.drawPile = shuffle(state.discardPile);
    state.discardPile = [];
    appendLog(state, 'Draw pile exhausted. Discard pile shuffled into draw pile.');
  }
  return state.drawPile.pop() || null;
}

function validatePlaySelection(cards) {
  if (cards.length === 0) return 'Select at least one card.';
  if (cards.length === 1) return null;

  const containsJoker = cards.some((card) => card.rank === 'Joker');
  if (containsJoker) return 'Joker must be played alone.';

  const aceCount = cards.filter((card) => card.rank === 'A').length;
  if (cards.length === 2 && aceCount >= 1) return null;

  const firstRank = cards[0].rank;
  const sameRank = cards.every((card) => card.rank === firstRank);
  if (!sameRank) return 'Play either same-rank set, or A + one card.';

  const total = cards.reduce((sum, card) => sum + cardPoint(card), 0);
  if (total > 10) return 'Same-rank set total must be <= 10.';

  return null;
}

function suitAbilityEnabled(boss, suit) {
  if (suit === 'joker') return false;
  return boss.immunityRemoved || suit !== boss.card.suit;
}

function createBossState(card) {
  const hp = card.rank === 'J' ? 10 : card.rank === 'Q' ? 15 : 20;
  const atk = card.rank === 'J' ? 20 : card.rank === 'Q' ? 30 : 40;
  return {
    card,
    hp,
    maxHp: hp,
    atk,
    baseAtk: atk,
    immunityRemoved: false,
  };
}

function removeCardsFromHand(player, cards) {
  const cardIds = new Set(cards.map((card) => card.id));
  player.hand = player.hand.filter((card) => !cardIds.has(card.id));
}

function setLose(state, reason) {
  state.status = 'lost';
  state.phase = 'play';
  state.requiredDefense = 0;
  state.selectedCardIds = [];
  appendLog(state, reason);
}

function appendLog(state, message) {
  state.logs.unshift(message);
  if (state.logs.length > 120) state.logs.length = 120;
}

function shuffle(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

module.exports = {
  createGameState,
  applyGameAction,
};
