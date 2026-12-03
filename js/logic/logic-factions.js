// logic-factions.js - Sistema de Habilidades por Facção
import { gameState, getCurrentPlayer, addActivityLog, hasAchievement } from '../state/game-state.js';
import { FACTION_ABILITIES } from '../state/game-config.js';

class FactionLogic {
  constructor(gameLogic) {
    this.main = gameLogic;
  }

  getPlayerFaction(player) {
    if (!player) return null;

    if (player.faction && player.faction.abilities) {
      return player.faction;
    }

    if (player.faction && player.faction.id) {
      return FACTION_ABILITIES[player.faction.id] ||
        Object.values(FACTION_ABILITIES).find(f => f.id === player.faction.id) ||
        null;
    }

    if (player.factionId !== undefined && FACTION_ABILITIES[player.factionId]) {
      return FACTION_ABILITIES[player.factionId];
    }

    return null;
  }
  
  // ==================== APLICAÇÃO DE HABILIDADES ====================

  applyFactionBonuses(player) {
    if (!player.faction) return;
    
    const bonuses = {
      production: {},
      multipliers: {},
      discounts: {},
      special: []
    };

    // 1. Bônus de bioma
    this.applyBiomeBonuses(player, bonuses);
    
    // 2. Multiplicadores globais
    this.applyGlobalMultipliers(player, bonuses);
    
    // 3. Bônus especiais
    this.applySpecialAbilities(player, bonuses);
    
    return bonuses;
  }

  applyBiomeBonuses(player, bonuses) {
    const faction = this.getPlayerFaction(player);
    if (!faction?.abilities?.biomeBonus) return;
    
    player.regions.forEach(regionId => {
      const region = gameState.regions[regionId];
      if (!region) return;
      
      const biomeBonus = faction.abilities.biomeBonus[region.biome];
      if (biomeBonus) {
        Object.keys(biomeBonus).forEach(resource => {
          bonuses.production[resource] = (bonuses.production[resource] || 0) + biomeBonus[resource];
        });
      }
    });
  }

  applyGlobalMultipliers(player, bonuses) {
    const faction = this.getPlayerFaction(player);
    if (!faction?.abilities?.globalProductionMultiplier) return;
    
    Object.keys(faction.abilities.globalProductionMultiplier).forEach(resource => {
      const multiplier = faction.abilities.globalProductionMultiplier[resource];
      bonuses.multipliers[resource] = (bonuses.multipliers[resource] || 0) + multiplier;
    });
  }

  applySpecialAbilities(player, bonuses) {
    const faction = this.getPlayerFaction(player);
    if (!faction?.abilities) return;
    
    // Barões do Comércio: Ouro por região controlada
    if (faction.abilities.goldPerRegion) {
      const goldBonus = Math.floor(player.regions.length * faction.abilities.goldPerRegion);
      bonuses.production.ouro = (bonuses.production.ouro || 0) + goldBonus;
    }
    
    // Mestres das Águas: +1 Água ao coletar em Pântano
    if (faction.abilities.waterCollectBonus) {
      bonuses.special.push('waterCollectBonus');
    }
  }

  // ==================== MODIFICAÇÃO DE AÇÕES ====================

  modifyExploreCost(player, baseCost, region = null) {
    const faction = this.getPlayerFaction(player);
    if (!faction?.abilities) return { ...baseCost };
    
    const modifiedCost = { ...baseCost };
    
    // Guardiões da Floresta: -1 Madeira em todas as explorações
    if (faction.abilities.exploreDiscount) {
      Object.keys(faction.abilities.exploreDiscount).forEach(resource => {
        const discount = faction.abilities.exploreDiscount[resource];
        if (modifiedCost[resource] !== undefined) {
          modifiedCost[resource] = Math.max(0, modifiedCost[resource] - discount);
        }
      });
    }

    // Mestres das Águas: -1 Água ao explorar Pântanos (alinhado com Android GameEngine.kt)
    if (faction.abilities.exploreSwampWaterDiscount && region?.biome === 'Pântano') {
      modifiedCost.agua = Math.max(0, (modifiedCost.agua || 0) - faction.abilities.exploreSwampWaterDiscount);
    }
    
    return modifiedCost;
  }

  modifyDisputeCost(player, baseCost, region) {
    // Alinhado com Android GameEngine.kt: disputas seguem custo simétrico sem descontos assimétricos de facção
    return { ...baseCost };
  }

  getDefenseBonus(player, region) {
    return 0;
  }
  
  modifyBuildCost(player, baseCost, structureType = null) {
    const faction = this.getPlayerFaction(player);
    if (!faction?.abilities) return { ...baseCost };
    
    const modifiedCost = { ...baseCost };
    
    // Construtores da Montanha: -1 Pedra para construir
    if (faction.abilities.buildDiscount) {
      Object.keys(faction.abilities.buildDiscount).forEach(resource => {
        const discount = faction.abilities.buildDiscount[resource];
        if (modifiedCost[resource] !== undefined) {
          modifiedCost[resource] = Math.max(0, modifiedCost[resource] - discount);
        }
      });
    }

    // Barões do Comércio: 50% de desconto na construção de Mercados
    if (structureType === 'Mercado' && faction.abilities.marketDiscount) {
      Object.keys(modifiedCost).forEach(res => {
        modifiedCost[res] = Math.ceil(modifiedCost[res] * (1 - faction.abilities.marketDiscount));
      });
    }
    
    return modifiedCost;
  }

  getNegotiationFee(player, offeredResources = {}) {
    const faction = this.getPlayerFaction(player);
    const isFreeEvent = !!gameState.eventModifiers?.negociacaoGratis;
    const isFreeFaction = !!faction?.abilities?.freeNegotiationFee;

    if (isFreeEvent || isFreeFaction) {
      return { ouro: 0, madeira: 0, canPay: true, reason: '' };
    }

    const inflation = gameState.eventModifiers?.custoOuroExtra ? 1 : 0;
    const diplomatDisc = hasAchievement(player.id, 'diplomata') ? 1 : 0;
    const goldFee = Math.max(0, 1 + inflation - diplomatDisc);

    const offeredGold = offeredResources?.ouro || 0;
    const offeredWood = offeredResources?.madeira || 0;
    const playerGold = player.resources?.ouro || 0;
    const playerWood = player.resources?.madeira || 0;

    if (playerGold >= offeredGold + goldFee) {
      return { ouro: goldFee, madeira: 0, canPay: true, reason: '' };
    }

    // Guardiões da Floresta podem usar 2 Madeiras como taxa alternativa se faltar Ouro (Android GameViewModel.kt)
    const woodFallback = faction?.abilities?.negotiationWoodFallback || 0;
    if (woodFallback > 0 && goldFee > 0 && playerWood >= offeredWood + woodFallback) {
      return { ouro: 0, madeira: woodFallback, canPay: true, reason: '', usedWoodFallback: true };
    }

    return {
      ouro: goldFee,
      madeira: 0,
      canPay: false,
      reason: woodFallback > 0
        ? `Necessário ${goldFee} Ouro (ou ${woodFallback} Madeiras) para negociar`
        : `Necessário ${goldFee} Ouro para negociar`
    };
  }

  modifyNegotiationCost(player) {
    return this.getNegotiationFee(player).ouro;
  }

  getNegotiationCost(player) {
    return this.getNegotiationFee(player).ouro;
  }

  consumeNegotiationCost(player, offeredResources = {}) {
    return this.getNegotiationFee(player, offeredResources).ouro;
  }

  // ==================== BÔNUS EM AÇÕES ====================

  applyExploreBonus(player, region, newLevel = null) {
    const faction = this.getPlayerFaction(player);
    const bonus = {};

    // Barões do Comércio: +30% chance de +1 Ouro ao explorar (alinhado com Android GameEngine.kt)
    if (faction?.abilities?.goldExplorationBonus && Math.random() < faction.abilities.goldExplorationBonus) {
      bonus.ouro = 1;
      this.main.showFeedback(`💰 ${player.name} encontrou +1 Ouro extra (Barões do Comércio)!`, 'success');
    }
    
    return Object.keys(bonus).length > 0 ? bonus : null;
  }

  applyCollectBonus(player, region) {
    const faction = this.getPlayerFaction(player);
    if (!faction?.abilities) return null;
    
    const bonus = {};
    
    // Mestres das Águas: +1 Água bônus ao coletar em Pântano (alinhado com Android GameEngine.kt)
    if (faction.abilities.waterCollectBonus && region.biome === 'Pântano') {
      bonus.agua = faction.abilities.waterCollectBonus;
    }
    
    return Object.keys(bonus).length > 0 ? bonus : null;
  }

  applyBuildBonus(player, structureType) {
    // Alinhado com Android GameEngine.kt: Estruturas não geram PV imediato por facção
    return { pv: 0 };
  }

  applyNegotiationBonus(player) {
    // Alinhado com Android GameEngine.kt: PV de negociação (+1 PV mútuo) vem apenas na aceitação da troca
    return { pv: 0 };
  }

  // ==================== RESET DE TURNO ====================

  resetTurnBonuses(player) {
    if (!player?.faction) return;
    
    const faction = player.faction;
    player.turnBonuses = {
      freeNegotiationAvailable: faction.abilities?.freeNegotiationFee ? 1 : 0,
      exploreWaterBonusUsed: false,
      buildDiscountUsed: false
    };
  }

  // ==================== UI E INFORMAÇÕES ====================

  getFactionInfo(playerIndex) {
    const player = gameState.players[playerIndex];
    if (!player || !player.faction) return null;
    
    return {
      name: player.faction.name,
      description: player.faction.description,
      abilities: player.faction.abilities,
      color: player.color,
      currentBonuses: player.turnBonuses
    };
  }

  getFactionSummary() {
    return gameState.players.map((player, index) => ({
      playerName: player.name,
      faction: player.faction?.name || 'Sem facção',
      abilities: player.faction?.abilities ? Object.keys(player.faction.abilities) : [],
      color: player.color
    }));
  }
}

export { FactionLogic };
