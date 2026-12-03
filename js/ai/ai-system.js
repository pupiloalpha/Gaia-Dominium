// ai-system.js - Sistema de Inteligência Artificial alinhado com Android AIService.kt

import { 
  GAME_CONFIG, 
  BIOME_INCOME,
  BIOME_INITIAL_RESOURCES,
  STRUCTURE_COSTS,
  STRUCTURE_INCOME
} from '../state/game-config.js';

import { 
  getPendingNegotiationsForPlayer,
  resetNegotiationState,
  setNegotiationTarget,
  updateNegotiationResource,
  validateNegotiationState,
  setActiveNegotiation,
  hasAchievement,
  getPlayerAchievementsStats
} from '../state/game-state.js';

// ==================== CONFIGURAÇÕES ====================

const AI_DIFFICULTY_SETTINGS = {
  easy: {
    name: 'Fácil',
    reactionDelay: 1200,
    decisionAccuracy: 0.50,
    planningDepth: 1,
    memoryTurns: 2,
    aggressionLevel: 0.2,
    tradeChance: 0.25,
    avoidNegotiations: false,
    personalityWeights: {
      builder: 0.35,
      expansionist: 0.35,
      economist: 0.15,
      diplomat: 0.15
    }
  },
  medium: {
    name: 'Médio',
    reactionDelay: 1000,
    decisionAccuracy: 0.85,
    planningDepth: 2,
    memoryTurns: 3,
    aggressionLevel: 0.4,
    tradeChance: 0.35,
    avoidNegotiations: false,
    personalityWeights: {
      builder: 0.35,
      expansionist: 0.30,
      economist: 0.20,
      diplomat: 0.15
    }
  },
  hard: {
    name: 'Difícil',
    reactionDelay: 800,
    decisionAccuracy: 1.0,
    planningDepth: 3,
    memoryTurns: 4,
    aggressionLevel: 0.6,
    tradeChance: 0.45,
    avoidNegotiations: false,
    personalityWeights: {
      builder: 0.35,
      expansionist: 0.30,
      economist: 0.25,
      diplomat: 0.10
    }
  },
  master: {
    name: 'Mestre',
    reactionDelay: 600,
    decisionAccuracy: 1.0,
    planningDepth: 4,
    memoryTurns: 5,
    aggressionLevel: 0.8,
    tradeChance: 0.70,
    avoidNegotiations: false,
    personalityWeights: {
      builder: 0.35,
      expansionist: 0.25,
      economist: 0.25,
      diplomat: 0.15
    },
    adaptiveLearning: true
  }
};

const AI_PERSONALITIES = {
  expansionist: {
    name: 'Expansionista',
    description: 'Foco em controle territorial e pontuação',
    preferredBiomes: ['Floresta Tropical', 'Savana'],
    resourceTargets: { madeira: 15, pedra: 10, ouro: 8, agua: 12 },
    disputeAggression: 1.3
  },
  builder: {
    name: 'Construtor',
    description: 'Foco em estruturas e PV',
    preferredBiomes: ['Floresta Temperada', 'Pântano'],
    resourceTargets: { madeira: 20, pedra: 15, ouro: 5, agua: 10 },
    disputeAggression: 0.8
  },
  economist: {
    name: 'Economista',
    description: 'Foco em recursos e desenvolvimento',
    preferredBiomes: ['Savana', 'Pântano'],
    resourceTargets: { madeira: 12, pedra: 12, ouro: 20, agua: 15 },
    disputeAggression: 0.9
  },
  diplomat: {
    name: 'Diplomata',
    description: 'Foco em estruturas e acordos',
    preferredBiomes: ['Floresta Tropical', 'Savana'],
    resourceTargets: { madeira: 10, pedra: 8, ouro: 25, agua: 10 },
    disputeAggression: 0.7
  }
};

// ==================== CLASSE PRINCIPAL ====================

class AIBrain {
  constructor(playerId, difficulty = 'medium') {
    this.playerId = Number(playerId);
    this.difficulty = AI_DIFFICULTY_SETTINGS[difficulty] ? difficulty : 'medium';
    this.settings = AI_DIFFICULTY_SETTINGS[this.difficulty];
    this.personality = this.assignPersonality();
    this.memory = {
      playerStyles: {},
      regionValues: {},
      threatAssessment: {},
      lastActions: [],
      negotiationHistory: []
    };
    this.currentPlan = null;
    this.phase = 'idle';
    this.maxMemoryEntries = 25;
  }

  assignPersonality() {
    const weights = this.settings.personalityWeights;
    const rand = Math.random();
    let cumulative = 0;

    for (const [type, weight] of Object.entries(weights)) {
      cumulative += weight;
      if (rand <= cumulative) {
        return { type, ...AI_PERSONALITIES[type] };
      }
    }
    return { type: 'expansionist', ...AI_PERSONALITIES.expansionist };
  }

  recordAction(entry) {
    this.memory.lastActions.push(entry);
    if (this.memory.lastActions.length > this.maxMemoryEntries) {
      this.memory.lastActions.shift();
    }
  }

  recordNegotiation(entry) {
    this.memory.negotiationHistory.push(entry);
    if (this.memory.negotiationHistory.length > this.maxMemoryEntries) {
      this.memory.negotiationHistory.shift();
    }
  }

  // ==================== DECISÃO DE AÇÃO (PORT DE AIService.kt) ====================

  getPossibleActions(state, ai) {
    const actions = [];
    const gl = window.gameLogic;
    if (!gl || !ai) return actions;

    state.regions.forEach(region => {
      // 1. Dominar região neutra ou Explorar região própria
      if (region.controller === null) {
        const cost = gl.getExploreCost(ai, region);
        if (gl.canAffordCost(ai, cost) && (!ai.eliminated || (ai.victoryPoints || 0) >= cost.pv)) {
          actions.push({ type: 'assume_control', regionId: region.id, description: `Dominar ${region.name}` });
        }
      } else if (region.controller === ai.id && !ai.eliminated) {
        if ((region.explorationLevel || 0) < 3) {
          const cost = gl.getExploreCost(ai, region);
          if (gl.canAffordCost(ai, cost)) {
            actions.push({ type: 'explore', regionId: region.id, description: `Explorar ${region.name}` });
          }
        }
        // 2. Coletar (gratuito na própria região)
        actions.push({ type: 'collect', regionId: region.id, description: `Coletar recursos de ${region.name}` });

        // 3. Construir estruturas
        Object.keys(STRUCTURE_COSTS).forEach(structure => {
          if (!region.structures?.includes(structure)) {
            const cost = gl.getBuildCost(ai, structure);
            if (cost && gl.canAffordCost(ai, cost)) {
              actions.push({
                type: 'build',
                regionId: region.id,
                structure,
                description: `Construir ${structure} em ${region.name}`
              });
            }
          }
        });
      } else if (region.controller !== null && region.controller !== ai.id && !ai.eliminated && state.turn > 1) {
        // 4. Disputar região inimiga
        const disputeData = gl.disputeLogic?.calculateDisputeCosts(ai, region);
        if (disputeData && gl.canAffordCost(ai, disputeData.finalCost)) {
          actions.push({
            type: 'dispute',
            regionId: region.id,
            defenderId: region.controller,
            disputeData,
            description: `Disputar ${region.name} de ${state.players[region.controller]?.name || 'rival'}`
          });
        }
      }
    });

    if (actions.length === 0) {
      actions.push({ type: 'emergency_collect', description: 'Coleta de emergência' });
    }
    actions.push({ type: 'wait', description: 'Aguardar' });
    return actions;
  }

  decideSingleAction(state) {
    const ai = state.players[this.playerId];
    if (!ai) return { type: 'wait', description: 'Aguardar' };

    const validActions = this.getPossibleActions(state, ai);
    const actionable = validActions.filter(a => a.type !== 'wait');
    const pool = actionable.length > 0 ? actionable : validActions;

    switch (this.difficulty) {
      case 'easy':
        return this._decideEasyAction(state, ai, pool);
      case 'medium':
        return this._decideMediumAction(state, ai, pool);
      case 'hard':
        return this._decideHardAction(state, ai, pool);
      case 'master':
        return this._decideMasterAction(state, ai, pool);
      default:
        return this._decideHardAction(state, ai, pool);
    }
  }

  _decideEasyAction(state, ai, validActions) {
    if (validActions.length === 0) return { type: 'wait', description: 'Aguardar' };
    if (Math.random() < 0.50) {
      return validActions[Math.floor(Math.random() * validActions.length)];
    }
    return this._pickBestScored(state, ai, validActions, 0.15);
  }

  _decideMediumAction(state, ai, validActions) {
    if (validActions.length === 0) return { type: 'wait', description: 'Aguardar' };
    return this._pickBestScored(state, ai, validActions, 0.12);
  }

  _decideHardAction(state, ai, validActions) {
    if (validActions.length === 0) return { type: 'wait', description: 'Aguardar' };
    return this._pickBestScored(state, ai, validActions, 0);
  }

  _decideMasterAction(state, ai, validActions) {
    if (validActions.length === 0) return { type: 'wait', description: 'Aguardar' };

    // Combo de 2 ações no mesmo turno: Coletar -> Construir Santuário/Torre
    if (state.actionsLeft === 2) {
      const comboAction = this.checkComboFeasibility(ai, state, validActions);
      if (comboAction) return comboAction;
    }

    const rules = state.rules || {};
    const isDominationOrElim = rules.victoryCondition === 'domination' || rules.victoryCondition === 'elimination';

    let best = validActions[0];
    let bestScore = -Infinity;

    for (const action of validActions) {
      let score = this._scoreActionContextual(state, ai, action);

      if (action.type === 'dispute') {
        const region = state.regions[action.regionId];
        const targetPlayer = state.players[region?.controller];
        if (targetPlayer && this.isOpponentNearVictory(state, targetPlayer)) {
          score += 35.0;
          if (region?.structures?.includes('Santuário') || region?.structures?.includes('Torre de Vigia')) {
            score += 20.0;
          }
        }
      }

      if (isDominationOrElim) {
        if (action.type === 'assume_control' || action.type === 'explore') score += 15.0;
        else if (action.type === 'dispute') score += 20.0;
        else if (action.type === 'build' && action.structure === 'Torre de Vigia') score += 18.0;
      }

      if (score > bestScore) {
        bestScore = score;
        best = action;
      }
    }

    return best;
  }

  _pickBestScored(state, ai, validActions, noiseFactor = 0) {
    let best = validActions[0];
    let bestScore = -Infinity;

    for (const action of validActions) {
      let score = this._scoreActionContextual(state, ai, action);
      if (noiseFactor > 0) {
        score *= 1 + (Math.random() - 0.5) * 2 * noiseFactor;
      }
      if (score > bestScore) {
        bestScore = score;
        best = action;
      }
    }
    return best;
  }

  _scoreActionContextual(state, ai, action) {
    switch (action.type) {
      case 'build': return this._scoreBuildAction(state, ai, action);
      case 'assume_control':
      case 'explore': return this._scoreExploreAction(state, ai, action);
      case 'collect': return this._scoreCollectAction(state, ai, action);
      case 'dispute': return this._scoreDisputeAction(state, ai, action);
      case 'emergency_collect': return 5.0;
      default: return 0.0;
    }
  }

  _scoreBuildAction(state, ai, action) {
    const region = state.regions[action.regionId];
    if (!region) return 0;
    let score = 15.0;
    const factionId = ai.faction?.id;
    const stats = getPlayerAchievementsStats(ai.id);

    switch (action.structure) {
      case 'Santuário': {
        score += 26.0;
        score += this._countAdjacentControlledRegions(region, state, ai) * 4.0;
        break;
      }
      case 'Torre de Vigia':
        score += 22.0;
        if (!region.structures?.length) score += 5.0;
        break;
      case 'Mercado':
        score += 18.0;
        if (factionId === 'merchants_barons') score += 14.0;
        break;
      case 'Laboratório':
        score += 16.0;
        if (factionId === 'mountain_builders' || factionId === 'water_masters') score += 6.0;
        break;
      case 'Abrigo':
        score += 12.0;
        if (state.turn <= 4) score += 8.0;
        break;
    }

    if (factionId === 'mountain_builders') {
      score += 8.0;
      if (action.structure === 'Torre de Vigia' || action.structure === 'Laboratório') score += 6.0;
    } else if (factionId === 'merchants_barons' && action.structure === 'Mercado') {
      score += 12.0;
    } else if (factionId === 'forest_guardians' && (action.structure === 'Santuário' || action.structure === 'Abrigo')) {
      score += 6.0;
    } else if (factionId === 'water_masters' && (action.structure === 'Santuário' || action.structure === 'Laboratório')) {
      score += 6.0;
    }

    if ((stats.built || 0) === 2 && !hasAchievement(ai.id, 'construtor')) {
      score += 20.0;
    }

    const evId = state.currentEvent?.id;
    if (evId === 'tecnologia') score += 24.0;
    else if (evId === 'tempestade') score -= 10.0;
    else if (evId === 'inflacao') score -= 6.0;

    const targetPV = state.rules?.targetVictoryPoints || GAME_CONFIG.VICTORY_POINTS || 25;
    if ((targetPV - ai.victoryPoints) <= 5 && (action.structure === 'Santuário' || action.structure === 'Torre de Vigia')) {
      score += 25.0;
    }

    return score;
  }

  _scoreExploreAction(state, ai, action) {
    const region = state.regions[action.regionId];
    if (!region) return 0;
    const isNeutral = region.controller === null;
    const factionId = ai.faction?.id;
    const stats = getPlayerAchievementsStats(ai.id);
    let score = 14.0;

    if (isNeutral) {
      score += 16.0;
      score += this._evaluateRegionValue(state, region.id, ai);

      const myBiomes = new Set(ai.regions.map(rid => state.regions[rid]?.biome).filter(Boolean));
      if (!myBiomes.has(region.biome) && myBiomes.size === GAME_CONFIG.BIOMES.length - 1 && !hasAchievement(ai.id, 'diversificador')) {
        score += 35.0;
      }

      if (factionId === 'merchants_barons') {
        score += 10.0;
      }
    } else {
      score += (3 - (region.explorationLevel || 0)) * 5.0;
      if (region.explorationLevel === 2) score += 8.0;
    }

    if (factionId === 'forest_guardians') {
      score += 8.0;
      if (region.biome === 'Floresta Tropical' || region.biome === 'Floresta Temperada') score += 12.0;
    } else if (factionId === 'water_masters' && region.biome === 'Pântano') {
      score += 14.0;
    } else if (factionId === 'merchants_barons' && region.biome === 'Savana') {
      score += 14.0;
    } else if (factionId === 'mountain_builders' && region.biome === 'Savana') {
      score += 10.0;
    }

    if ((stats.explored || 0) === 4 && !hasAchievement(ai.id, 'explorador')) {
      score += 30.0;
    }

    const evId = state.currentEvent?.id;
    if (evId === 'exploracao') score += 15.0;
    else if (evId === 'arqueologia') {
      const maxRegions = Math.max(...state.players.map(p => p.regions?.length || 0));
      if ((ai.regions?.length || 0) >= maxRegions - 1) score += 25.0;
    }

    if (this._isAdjacentToControlled(region, state, ai)) {
      score += 6.0;
    }

    return score;
  }

  _scoreCollectAction(state, ai, action) {
    const region = state.regions[action.regionId];
    if (!region) return 0;
    let score = 10.0;
    const factionId = ai.faction?.id;
    const stats = getPlayerAchievementsStats(ai.id);

    const initialRes = BIOME_INITIAL_RESOURCES[region.biome] || { madeira: 2, pedra: 1, ouro: 1, agua: 1 };
    const harvestMult = (region.explorationLevel || 0) >= 3 ? 0.9 : 0.6;
    const harvestYield =
      Math.floor((initialRes.madeira || 0) * harvestMult) +
      Math.floor((initialRes.pedra || 0) * harvestMult) +
      Math.floor((initialRes.ouro || 0) * harvestMult) +
      Math.floor((initialRes.agua || 0) * harvestMult);

    score += harvestYield * 1.5;

    if (factionId === 'water_masters' && region.biome === 'Pântano') {
      score += 6.0;
    }

    const totalRes = (ai.resources.madeira || 0) + (ai.resources.pedra || 0) + (ai.resources.ouro || 0) + (ai.resources.agua || 0);
    if (totalRes > 25) {
      score -= 15.0;
    }

    if ((stats.collected || 0) === 3 && !hasAchievement(ai.id, 'colecionador')) {
      score += 15.0;
    }

    const evId = state.currentEvent?.id;
    if (evId === 'festival') score += 14.0;
    else if (evId === 'inverno') score += 8.0;
    else if (evId === 'inflacao') score += 10.0;

    return score;
  }

  _scoreDisputeAction(state, ai, action) {
    const region = state.regions[action.regionId];
    if (!region) return 0;
    const owner = state.players[region.controller];
    if (!owner) return 0;

    const hasWatchtower = region.structures?.includes('Torre de Vigia');
    const pvCost = action.disputeData?.finalCost?.pv ?? (1 + Math.floor((region.explorationLevel || 0) * 0.5) + (hasWatchtower ? 2 : 0));

    const rules = state.rules || {};
    const isDominationOrElim = rules.victoryCondition === 'domination' || rules.victoryCondition === 'elimination';
    if (!isDominationOrElim && (ai.victoryPoints - pvCost) < 3) {
      return -50.0;
    }

    let score = 12.0;
    score += this._evaluateRegionValue(state, region.id, ai);
    if (region.structures?.includes('Santuário')) score += 18.0;
    if (region.structures?.includes('Torre de Vigia')) score += 10.0;

    if (hasWatchtower) score -= 15.0;
    else score += 8.0;

    if (this.isOpponentNearVictory(state, owner)) {
      score += 25.0;
    }
    if (isDominationOrElim) {
      score += 30.0;
    }

    return score;
  }

  checkComboFeasibility(ai, state, validActions) {
    const gl = window.gameLogic;
    if (!gl) return null;

    const highTiers = ['Santuário', 'Torre de Vigia'];
    const canBuildDirect = validActions.some(a => a.type === 'build' && highTiers.includes(a.structure));
    if (canBuildDirect) return null;

    const collectActions = validActions.filter(a => a.type === 'collect');
    for (const collect of collectActions) {
      const region = state.regions[collect.regionId];
      if (!region) continue;
      const initialRes = BIOME_INITIAL_RESOURCES[region.biome] || { madeira: 2, pedra: 1, ouro: 1, agua: 1 };
      const mult = (region.explorationLevel || 0) >= 3 ? 0.9 : 0.6;

      const simResources = {
        madeira: (ai.resources.madeira || 0) + Math.floor((initialRes.madeira || 0) * mult),
        pedra: (ai.resources.pedra || 0) + Math.floor((initialRes.pedra || 0) * mult),
        ouro: (ai.resources.ouro || 0) + Math.floor((initialRes.ouro || 0) * mult),
        agua: (ai.resources.agua || 0) + Math.floor((initialRes.agua || 0) * mult)
      };

      const simPlayer = { ...ai, resources: simResources };
      for (const rid of ai.regions) {
        const reg = state.regions[rid];
        if (!reg) continue;
        for (const st of highTiers) {
          if (reg.structures?.includes(st)) continue;
          const buildCost = gl.getBuildCost(simPlayer, st);
          if (buildCost && gl.canAffordCost(simPlayer, buildCost)) {
            return collect;
          }
        }
      }
    }
    return null;
  }

  // ==================== MÉTODOS AUXILIARES ====================

  isOpponentNearVictory(state, opponent) {
    if (!opponent) return false;
    const rules = state.rules || {};
    if (rules.victoryCondition === 'domination') {
      return (opponent.regions?.length || 0) >= Math.floor(state.regions.length * 0.6);
    }
    const pvTarget = rules.targetVictoryPoints || GAME_CONFIG.VICTORY_POINTS || 25;
    return (pvTarget - (opponent.victoryPoints || 0)) <= 4;
  }

  _countAdjacentControlledRegions(region, state, ai) {
    const gridSize = GAME_CONFIG.GRID_SIZE || 5;
    const r1 = Math.floor(region.id / gridSize);
    const c1 = region.id % gridSize;
    return state.regions.filter(other => {
      if (other.controller !== ai.id || other.id === region.id) return false;
      const r2 = Math.floor(other.id / gridSize);
      const c2 = other.id % gridSize;
      return Math.abs(r1 - r2) <= 1 && Math.abs(c1 - c2) <= 1;
    }).length;
  }

  _isAdjacentToControlled(region, state, ai) {
    return this._countAdjacentControlledRegions(region, state, ai) > 0;
  }

  _evaluateRegionValue(state, regionId, ai) {
    const region = state.regions[regionId];
    if (!region) return 0;
    let valuation = 6.0;
    const factionId = ai.faction?.id;

    if (factionId === 'forest_guardians' && (region.biome === 'Floresta Tropical' || region.biome === 'Floresta Temperada')) valuation += 12.0;
    else if (factionId === 'water_masters' && region.biome === 'Pântano') valuation += 14.0;
    else if (factionId === 'mountain_builders' && region.biome === 'Savana') valuation += 12.0;
    else if (factionId === 'merchants_barons' && region.biome === 'Savana') valuation += 14.0;

    const initialRes = BIOME_INITIAL_RESOURCES[region.biome] || {};
    valuation += ((initialRes.madeira || 0) + (initialRes.pedra || 0) + (initialRes.ouro || 0) + (initialRes.agua || 0)) * 0.4;
    return valuation;
  }

  findDisputeOpportunities(player, state) {
    const gl = window.gameLogic;
    if (!gl || state.turn <= 1) return [];
    const opportunities = [];
    state.regions.forEach(region => {
      if (region.controller === null || region.controller === player.id) return;
      const disputeData = gl.disputeLogic?.calculateDisputeCosts(player, region);
      if (!disputeData || !gl.canAffordCost(player, disputeData.finalCost)) return;
      const score = this._scoreDisputeAction(state, player, { type: 'dispute', regionId: region.id, disputeData });
      opportunities.push({ regionId: region.id, defenderId: region.controller, disputeData, score, validation: 'ready' });
    });
    return opportunities.sort((a, b) => b.score - a.score);
  }

  // ==================== NEGOCIAÇÃO REATIVA E PROATIVA ====================

  evaluateNegotiationProposal(negotiation, state) {
    if (!negotiation || !state) return false;
    const ai = state.players[this.playerId];
    const sender = state.players[negotiation.initiatorId];
    if (!ai || !sender || ai.eliminated) return false;
    if (Number(negotiation.targetId) !== this.playerId) return false;

    const req = negotiation.request || {};
    const off = negotiation.offer || {};

    // IA não pode entregar o que não possui
    const hasResources = ['madeira', 'pedra', 'ouro', 'agua'].every(k => (ai.resources[k] || 0) >= (req[k] || 0));
    const hasRegions = !(req.regions?.length) || req.regions.every(rid => ai.regions.includes(rid));
    if (!hasResources || !hasRegions) return false;

    if (this.difficulty === 'easy') {
      return Math.random() < 0.50;
    }

    const giveVal = this._calculateResourceValue(req, ai) +
      (req.regions || []).reduce((s, rid) => s + this._evaluateRegionValue(state, rid, ai), 0);
    const receiveVal = this._calculateResourceValue(off, ai) +
      (off.regions || []).reduce((s, rid) => s + this._evaluateRegionValue(state, rid, ai), 0);

    const rules = state.rules || {};
    const pvTarget = rules.targetVictoryPoints || GAME_CONFIG.VICTORY_POINTS || 25;
    if (rules.victoryCondition !== 'domination' && rules.victoryCondition !== 'elimination' && (ai.victoryPoints + 1) >= pvTarget) {
      return true;
    }

    const isSenderLeader = this.isOpponentNearVictory(state, sender);
    if (this.difficulty === 'master' && isSenderLeader) {
      if ((req.ouro || 0) > 0 || (req.pedra || 0) > 2 || (req.regions?.length || 0) > 0) {
        return false;
      }
      return receiveVal >= (giveVal * 2.5);
    }

    let threshold = 0.95;
    if (this.difficulty === 'medium') threshold = 0.90;
    else if (this.difficulty === 'hard') threshold = isSenderLeader ? 1.3 : 0.95;
    else if (this.difficulty === 'master') threshold = 1.25;

    return receiveVal >= (giveVal * threshold);
  }

  _calculateResourceValue(res, ai) {
    let value = 0;
    const factionId = ai.faction?.id;
    const woodW = factionId === 'forest_guardians' ? 1.5 : ((ai.resources.madeira || 0) < 3 ? 3.0 : 1.0);
    const stoneW = factionId === 'mountain_builders' ? 2.5 : ((ai.resources.pedra || 0) < 3 ? 3.5 : 1.5);
    const goldW = factionId === 'merchants_barons' ? 3.5 : ((ai.resources.ouro || 0) < 2 ? 4.5 : 2.0);
    const waterW = factionId === 'water_masters' ? 2.5 : ((ai.resources.agua || 0) < 3 ? 3.0 : 1.0);

    value += (res.madeira || 0) * woodW;
    value += (res.pedra || 0) * stoneW;
    value += (res.ouro || 0) * goldW;
    value += (res.agua || 0) * waterW;

    const currentGoldTier = Math.floor((ai.resources.ouro || 0) / 5);
    const futureGoldTier = Math.floor(((ai.resources.ouro || 0) + (res.ouro || 0)) / 5);
    if (futureGoldTier > currentGoldTier) {
      value += (futureGoldTier - currentGoldTier) * 6.0;
    }

    return value;
  }

  createNegotiationProposal(myPlayer, targetPlayer, state) {
    if (!myPlayer || !targetPlayer) return null;
    const resKeys = ['madeira', 'pedra', 'ouro', 'agua'];

    // Recurso mais escasso da IA
    let neededType = resKeys.reduce((minKey, k) =>
      (myPlayer.resources[k] || 0) < (myPlayer.resources[minKey] || 0) ? k : minKey, resKeys[0]);

    // Recurso excedente (>= 6)
    const surplusCandidates = resKeys.filter(k => k !== neededType && (myPlayer.resources[k] || 0) >= 6);
    if (surplusCandidates.length === 0) return null;
    const surplusType = surplusCandidates.reduce((maxKey, k) =>
      (myPlayer.resources[k] || 0) > (myPlayer.resources[maxKey] || 0) ? k : maxKey, surplusCandidates[0]);

    const offer = { madeira: 0, pedra: 0, ouro: 0, agua: 0, regions: [] };
    const request = { madeira: 0, pedra: 0, ouro: 0, agua: 0, regions: [] };

    offer[surplusType] = 2;
    request[neededType] = 1;

    if ((myPlayer.resources[surplusType] || 0) < offer[surplusType]) return null;
    if ((targetPlayer.resources[neededType] || 0) < request[neededType]) return null;

    // Verificar taxa de negociação considerando oferta
    const fee = window.gameLogic?.getNegotiationFee?.(myPlayer, offer);
    if (fee && !fee.canPay) return null;

    return { offer, request };
  }

  findNegotiationTarget(state) {
    const ai = state.players[this.playerId];
    if (!ai) return null;
    const candidates = state.players.filter(p => p.id !== this.playerId && !p.eliminated);
    if (candidates.length === 0) return null;

    if (this.difficulty === 'master') {
      const nonLeaders = candidates.filter(p => !this.isOpponentNearVictory(state, p));
      const pool = nonLeaders.length > 0 ? nonLeaders : candidates;
      return pool.sort((a, b) => a.victoryPoints - b.victoryPoints)[0];
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  async processPendingNegotiations(state) {
    const ai = state.players[this.playerId];
    if (!ai) return;
    const pending = getPendingNegotiationsForPlayer(this.playerId);
    for (const negotiation of pending) {
      await this.delay(500);
      if (negotiation.status !== 'pending') continue;
      const shouldAccept = this.evaluateNegotiationProposal(negotiation, state);
      setActiveNegotiation(negotiation);
      if (window.gameLogic?.handleNegResponse) {
        window.gameLogic.handleNegResponse(shouldAccept);
      }
      this.recordNegotiation({
        turn: state.turn,
        partner: negotiation.initiatorId,
        accepted: shouldAccept,
        timestamp: Date.now()
      });
      await this.delay(400);
    }
  }

  async createAndSendProposal(state) {
    const ai = state.players[this.playerId];
    if (!ai || state.actionsLeft <= 0) return false;
    const target = this.findNegotiationTarget(state);
    if (!target) return false;

    const proposal = this.createNegotiationProposal(ai, target, state);
    if (!proposal) return false;

    resetNegotiationState();
    setNegotiationTarget(target.id);
    ['madeira', 'pedra', 'ouro', 'agua'].forEach(k => {
      if (proposal.offer[k] > 0) updateNegotiationResource('offer', k, proposal.offer[k]);
      if (proposal.request[k] > 0) updateNegotiationResource('request', k, proposal.request[k]);
    });

    if (!validateNegotiationState()) {
      resetNegotiationState();
      return false;
    }

    if (window.gameLogic?.handleSendNegotiation) {
      return await window.gameLogic.handleSendNegotiation();
    }
    return false;
  }

  async sendNegotiationProposal(state) {
    return this.createAndSendProposal(state);
  }

  // Compatibilidade com callers antigos
  async takeTurn(state, uiManager) {
    if (state.currentPlayerIndex !== this.playerId) return false;
    const action = this.decideSingleAction(state);
    return action;
  }

  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  getDebugInfo() {
    return {
      playerId: this.playerId,
      difficulty: this.difficulty,
      personality: this.personality.type,
      phase: this.phase,
      memory: {
        lastActions: this.memory.lastActions.length,
        negotiationHistory: this.memory.negotiationHistory.length,
        recentDisputes: this.memory.lastActions.filter(a => a.action === 'dispute').length
      },
      currentPlan: this.currentPlan
    };
  }
}

// ==================== FÁBRICA DE IA ====================

class AIFactory {
  static createAI(playerId, difficulty = 'medium') {
    return new AIBrain(playerId, difficulty);
  }

  static createAIPlayers(count, startIndex = 0) {
    const difficulties = ['easy', 'medium', 'hard', 'master'];
    const aiPlayers = [];
    for (let i = 0; i < count; i++) {
      const difficulty = difficulties[Math.min(i, difficulties.length - 1)];
      aiPlayers.push(this.createAI(startIndex + i, difficulty));
    }
    return aiPlayers;
  }
}

export { AIBrain, AIFactory, AI_DIFFICULTY_SETTINGS, AI_PERSONALITIES };
