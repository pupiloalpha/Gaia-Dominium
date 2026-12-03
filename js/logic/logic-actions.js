// logic-actions.js - Gerenciador de Ações Físicas (REFATORADO)
import { 
  gameState, achievementsState, addActivityLog, 
  getCurrentPlayer, clearRegionSelection,
  recordPlayerAchievementProgress, checkAndUnlockAchievements, hasAchievement,
  resurrectPlayer
} from '../state/game-state.js';
import { GAME_CONFIG, RESOURCE_ICONS, STRUCTURE_COSTS, STRUCTURE_EFFECTS, STRUCTURE_INCOME, BIOME_INITIAL_RESOURCES } from '../state/game-config.js';

export class ActionLogic {
  constructor(gameLogic) {
    this.main = gameLogic;
  }

  // Validação centralizada de fase
  validateAction(actionType) {
    // Usar validação centralizada do GameLogic
    const validation = this.main.getActionValidation(actionType);
    if (!validation.valid) {
      this.main.showFeedback(validation.reason, 'error');
      return false;
    }
    return true;
  }

  consumeAction() {
    gameState.actionsLeft--;
    if (window.uiManager && window.uiManager.gameManager) {
      setTimeout(() => window.uiManager.gameManager.updateFooter(), 10);
    }
    
    return true;
  }

  // Método handleExplore refatorado para usar validação centralizada
  async handleExplore() {
    if (this.main.preventActionIfModalOpen()) return;
    
    // Usar validação centralizada
    const validation = this.main.getActionValidation('explore');
    if (!validation.valid) {
      this.main.showFeedback(validation.reason, 'error');
      return;
    }
    
    const region = gameState.regions[gameState.selectedRegionId];
    const player = getCurrentPlayer();
    
    // Executar baseado no tipo de ação validado
    switch(validation.type) {
      case 'resurrect':
        await this._handleResurrection(region, player);
        break;
      case 'dominate':
        await this._assumeControl(region, player);
        break;
      case 'explore':
        await this._exploreRegion(region, player);
        break;
      case 'dispute':
        // Abrir modal de disputa com dados pré-calculados
        if (this.main.disputeUI) {
          this.main.disputeUI.openDisputeModal(region.id, validation.data);
        } else if (window.uiManager?.disputeUI) {
          window.uiManager.disputeUI.openDisputeModal(region.id, validation.data);
        }
        break;
      default:
        this.main.showFeedback('Tipo de ação não reconhecido', 'error');
    }
  }
  
  // Novo método para dominar região
  async handleDominate() {
    if (this.main.preventActionIfModalOpen()) return;
    
    // Usar validação centralizada
    const validation = this.main.getActionValidation('dominate');
    if (!validation.valid) {
      this.main.showFeedback(validation.reason, 'error');
      return;
    }
    
    const region = gameState.regions[gameState.selectedRegionId];
    const player = getCurrentPlayer();
    
    await this._assumeControl(region, player);
  }

  async _assumeControl(region, player) {
    const isEliminated = player.eliminated || window.gameState?.isPlayerEliminated?.(player.id);
    if (isEliminated) {
      return await this._handleResurrection(region, player);
    }
    
    const cost = this.main.getExploreCost(player, region);
    if (!this.main.canAffordCost(player, cost)) {
      this.main.showFeedback('Recursos insuficientes para dominar esta região.', 'error');
      return;
    }

    const costSummary = ['madeira', 'pedra', 'ouro', 'agua']
      .filter(k => (cost[k] || 0) > 0)
      .map(k => `${cost[k]} ${k}`)
      .join(', ');
    
    const confirm = await this.main.showConfirm(
      'Dominar Região',
      `Gastar ${costSummary || '0 recursos'} para dominar ${region.name} (${region.biome})?`
    );
    if (!confirm || !this.consumeAction()) return;
    
    ['madeira', 'pedra', 'ouro', 'agua'].forEach(k => {
      if (cost[k] > 0) {
        player.resources[k] = Math.max(0, (player.resources[k] || 0) - cost[k]);
      }
    });
    
    region.controller = player.id;
    region.explorationLevel = 1;
    if (!player.regions.includes(region.id)) {
      player.regions.push(region.id);
    }

    // Alinhado com Android GameEngine.kt: ao atingir nível 1 (dominar), recebe +1 recurso aleatório
    const resKeys = ['madeira', 'pedra', 'ouro', 'agua'];
    const foundRes = resKeys[Math.floor(Math.random() * resKeys.length)];
    player.resources[foundRes] = (player.resources[foundRes] || 0) + 1;

    let bonusMsg = ` (+1 ${foundRes})`;
    if (this.main.factionLogic) {
      const factionBonus = this.main.factionLogic.applyExploreBonus(player, region, 1);
      if (factionBonus) {
        Object.entries(factionBonus).forEach(([k, v]) => {
          player.resources[k] = (player.resources[k] || 0) + v;
          bonusMsg += ` (+${v} ${k} Facção)`;
        });
      }
    }

    recordPlayerAchievementProgress(player.id, 'explore');
    checkAndUnlockAchievements(player.id);
    
    this.main.showFeedback(`${region.name} dominada! Nível 1⭐${bonusMsg}`, 'success');
    addActivityLog({ 
      type: 'explore', 
      playerName: player.name, 
      action: 'dominou', 
      details: `${region.name}${bonusMsg}`, 
      turn: gameState.turn 
    });
    
    this._finalizeAction(region.id);
  }

  async _handleResurrection(region, player) {
    const cost = this.main.getExploreCost(player, region);
    const resurrectionCostPV = cost.pv || 2;
    
    if ((player.victoryPoints || 0) < resurrectionCostPV) {
      this.main.showFeedback(
        `Precisa de ${resurrectionCostPV} PV para ressuscitar dominando uma região.`,
        'error'
      );
      return;
    }
    
    if (!this.main.canAffordCost(player, cost)) {
      this.main.showFeedback('Recursos insuficientes para ressuscitar.', 'error');
      return;
    }
    
    const confirm = await this.main.showConfirm(
      '💀 Ressuscitar', 
      `Gastar ${resurrectionCostPV} PV e recursos para dominar ${region.name} e voltar ao jogo?`
    );
    
    if (!confirm || !this.consumeAction()) return;
    
    // Debitar custo real (sem cobrança duplicada)
    player.victoryPoints = Math.max(0, (player.victoryPoints || 0) - resurrectionCostPV);
    ['madeira', 'pedra', 'ouro', 'agua'].forEach(k => {
      if (cost[k] > 0) {
        player.resources[k] = Math.max(0, (player.resources[k] || 0) - cost[k]);
      }
    });

    player.eliminated = false;
    delete player.eliminatedTurn;
    region.controller = player.id;
    region.explorationLevel = 1;
    if (!player.regions.includes(region.id)) {
      player.regions.push(region.id);
    }
    if (gameState.eliminatedPlayers) {
      gameState.eliminatedPlayers = gameState.eliminatedPlayers.filter(p => p.playerId !== player.id);
    }

    this.main.showFeedback(`${player.name} ressuscitou dominando ${region.name}!`, 'success');
    addActivityLog({ 
      type: 'resurrection', 
      playerName: player.name, 
      action: 'ressuscitou dominando', 
      details: region.name, 
      turn: gameState.turn 
    });
    
    this._finalizeAction(region.id);
  }

  async _exploreRegion(region, player) {
    if ((region.explorationLevel || 0) >= 3) {
      this.main.showFeedback('Região já atingiu o nível máximo de exploração (3⭐).', 'warning');
      return;
    }

    const cost = this.main.getExploreCost(player, region);
    if (!this.main.canAffordCost(player, cost)) {
      this.main.showFeedback('Recursos insuficientes para explorar.', 'error');
      return;
    }
    
    if (!this.consumeAction()) return;
    
    ['madeira', 'pedra', 'ouro', 'agua'].forEach(k => {
      if (cost[k] > 0) {
        player.resources[k] = Math.max(0, (player.resources[k] || 0) - cost[k]);
      }
    });
    
    region.explorationLevel = Math.min(3, (region.explorationLevel || 0) + 1);
    recordPlayerAchievementProgress(player.id, 'explore');
    checkAndUnlockAchievements(player.id);
    
    let bonusMsg = '';
    if (this.main.factionLogic) {
      const factionBonus = this.main.factionLogic.applyExploreBonus(player, region, region.explorationLevel);
      if (factionBonus) {
        Object.entries(factionBonus).forEach(([k, v]) => {
          player.resources[k] = (player.resources[k] || 0) + v;
          bonusMsg += ` (+${v} ${k} Facção)`;
        });
      }
    }

    // Laboratório aumenta chance de descoberta rara em +15% (base 10%)
    const hasLab = region.structures?.includes('Laboratório');
    const rareChance = hasLab ? 0.25 : 0.10;
    const rareFind = Math.random() < rareChance;
    if (rareFind) { 
      player.resources.ouro = (player.resources.ouro || 0) + 1; 
      this.main.showFeedback(`Descoberta Rara! +1 Ouro${bonusMsg}`, 'success'); 
    } else { 
      this.main.showFeedback(`${region.name} explorada. Nível: ${region.explorationLevel}⭐${bonusMsg}`, 'success'); 
    }
    
    addActivityLog({ 
      type: 'explore', 
      playerName: player.name, 
      action: rareFind ? 'explorou (Raro!)' : 'explorou', 
      details: `${region.name} (Nível ${region.explorationLevel})${bonusMsg}`, 
      turn: gameState.turn 
    });
    
    this._finalizeAction(region.id);
  }

  handleCollect() {
    if (this.main.preventActionIfModalOpen()) return;
    
    const validation = this.main.getActionValidation('collect');
    if (!validation.valid) {
      this.main.showFeedback(validation.reason, 'error');
      return;
    }

    if (gameState.selectedRegionId === null) { 
      this.main.showFeedback('Selecione uma região.', 'error'); 
      return; 
    }

    const region = gameState.regions[gameState.selectedRegionId];
    const player = getCurrentPlayer();

    if (region.controller !== player.id) { 
      this.main.showFeedback('Você não controla essa região.', 'error'); 
      return; 
    }
    
    if (!this.consumeAction()) return;

    // Alinhado com Android GameEngine.kt: Coletar é GRATUITO e NÃO esgota o estoque da região
    const initialRes = BIOME_INITIAL_RESOURCES[region.biome] || region.resources || { madeira: 2, pedra: 1, ouro: 1, agua: 1 };
    const harvestMultiplier = (region.explorationLevel || 0) >= 3 ? 0.9 : 0.6;

    const gathered = {
      madeira: Math.floor((initialRes.madeira || 0) * harvestMultiplier),
      pedra: Math.floor((initialRes.pedra || 0) * harvestMultiplier),
      ouro: Math.floor((initialRes.ouro || 0) * harvestMultiplier),
      agua: Math.floor((initialRes.agua || 0) * harvestMultiplier)
    };

    // Evento: Inverno Rigoroso — +1 Madeira ao Coletar
    if (gameState.eventModifiers?.coletaBonus?.madeira) {
      gathered.madeira += gameState.eventModifiers.coletaBonus.madeira;
    }

    // Evento: Festival da Colheita — +2 recursos aleatórios bônus
    if (gameState.eventModifiers?.festivalBonus) {
      const resKeys = ['madeira', 'pedra', 'ouro', 'agua'];
      for (let i = 0; i < 2; i++) {
        const r = resKeys[Math.floor(Math.random() * resKeys.length)];
        gathered[r] = (gathered[r] || 0) + 1;
      }
    }

    // Conquista Colecionador: +1 recurso extra ao coletar
    if (hasAchievement(player.id, 'colecionador')) {
      const resKeys = ['madeira', 'pedra', 'ouro', 'agua'];
      const r = resKeys[Math.floor(Math.random() * resKeys.length)];
      gathered[r] = (gathered[r] || 0) + 1;
    }

    // Bônus de Facção (Mestres das Águas: +1 Água em Pântano)
    let factionMsg = '';
    if (this.main.factionLogic) {
      const factionLoot = this.main.factionLogic.applyCollectBonus(player, region);
      if (factionLoot) {
        Object.entries(factionLoot).forEach(([k, v]) => {
          gathered[k] = (gathered[k] || 0) + v;
          factionMsg += ` +${v} ${k} (Facção)`;
        });
      }
    }

    Object.entries(gathered).forEach(([k, v]) => {
      if (v > 0) {
        player.resources[k] = (player.resources[k] || 0) + v;
      }
    });

    const gatheredSummary = Object.entries(gathered)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `+${v} ${k}`)
      .join(', ');

    recordPlayerAchievementProgress(player.id, 'collect', { regionId: region.id });
    checkAndUnlockAchievements(player.id);
    this.main.showFeedback(`Coletado em ${region.name}: ${gatheredSummary}${factionMsg}`, 'success');
    addActivityLog({ 
      type: 'collect', 
      playerName: player.name, 
      action: 'coletou recursos', 
      details: `${region.name} (${gatheredSummary})${factionMsg}`, 
      turn: gameState.turn 
    });
    
    this._finalizeAction(region.id);
  }

  handleBuild(structureType = 'Abrigo') {
    const validation = this.main.getActionValidation('build', null, { structureType });
    if (!validation.valid) {
      this.main.showFeedback(validation.reason, 'error');
      return;
    }
    
    if (gameState.selectedRegionId === null) { 
      this.main.showFeedback('Selecione uma região.', 'error'); 
      return; 
    }
    
    const region = gameState.regions[gameState.selectedRegionId];
    const player = getCurrentPlayer();
    
    if (region.controller !== player.id) { 
      this.main.showFeedback('Região não controlada.', 'error'); 
      return; 
    }
    if (region.structures.includes(structureType)) { 
      this.main.showFeedback('Estrutura já existe.', 'error'); 
      return; 
    }
    
    const cost = this.main.getBuildCost(player, structureType);
    if (!cost || !this.main.canAffordCost(player, cost)) { 
      this.main.showFeedback('Recursos insuficientes.', 'error'); 
      return; 
    }
    if (!this.consumeAction()) return;
    
    ['madeira', 'pedra', 'ouro', 'agua'].forEach(k => {
      if (cost[k] > 0) {
        player.resources[k] = Math.max(0, (player.resources[k] || 0) - cost[k]);
      }
    });
    region.structures.push(structureType);
    
    // Alinhado com Android GameEngine.kt: Estruturas não geram PV imediato (apenas Evento Boom Tecnológico)
    const pvGain = gameState.eventModifiers?.construirBonus || 0;
    if (pvGain > 0) {
      player.victoryPoints += pvGain;
    }

    recordPlayerAchievementProgress(player.id, 'build');
    checkAndUnlockAchievements(player.id);
    
    const feedbackMsg = pvGain > 0 
      ? `Construído ${structureType}. +${pvGain} PV (Boom Tecnológico)!` 
      : `Construído ${structureType} em ${region.name}. Ativa na fase de renda.`;
    this.main.showFeedback(feedbackMsg, 'success');
    addActivityLog({ 
      type: 'build', 
      playerName: player.name, 
      action: `construiu ${structureType}`, 
      details: region.name, 
      turn: gameState.turn 
    });
    
    this._finalizeAction(region.id);
  }

  _finalizeAction(regionId = null) {
    const targetRegionId = regionId ?? gameState.selectedRegionId;
    const currentPlayer = getCurrentPlayer();
    const isAI = !!(currentPlayer && (currentPlayer.type === 'ai' || currentPlayer.isAI));

    clearRegionSelection();
    this.main.turnLogic.checkVictory();
    if (window.uiManager) {
      if (isAI) {
        window.uiManager.updateUI({ skipBoard: true, regionId: targetRegionId });
      } else {
        window.uiManager.updateUI();
      }
      if (window.uiManager.gameManager) {
        setTimeout(() => window.uiManager.gameManager.updateFooter(), 100);
      }    
    }
  }
}