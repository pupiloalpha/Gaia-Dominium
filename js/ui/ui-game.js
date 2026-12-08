// ui-game.js - Interface do Jogo (Refatorado)
import {
    gameState,
    achievementsState,
    getCurrentPlayer,
    activityLogHistory
} from '../state/game-state.js';
import { GAME_CONFIG, RESOURCE_ICONS, ACHIEVEMENTS_CONFIG, UI_CONSTANTS } from '../state/game-config.js';
import { Utils } from '../utils/utils.js';
import { RegionRenderer } from './ui-region-renderer.js';
import { SidebarManager } from './ui-sidebar-manager.js';
import { FooterManager } from './ui-footer-manager.js';
import { getIcon, renderPlayerIcon } from './icons.js';

// Desestruturação das constantes de UI
const { LOG_ICONS, PHASE_NAMES, ACTION_COSTS } = UI_CONSTANTS;

export class UIGameManager {
    constructor(uiManager) {
        this.uiManager = uiManager;
        this.cacheElements();
        this.regionRenderer = new RegionRenderer(this);
        this.sidebarManager = new SidebarManager(this);
        this.footerManager = new FooterManager(this);
        
        // Expor método globalmente para acesso da IA
        this._exposeMethods();
    }

    _exposeMethods() {
        if (typeof window !== 'undefined') {
            window.updateRegionCell = this.updateRegionCell.bind(this);
            window.uiGameManager = this;
        }
    }

    cacheElements() {
        console.log("🔄 Cacheando elementos do jogo...");
        
        // Elementos principais
        this.initialScreen = document.getElementById('initialScreen');
        this.gameNavbar = document.getElementById('gameNavbar');
        this.gameNavbarContainer = document.getElementById('gameNavbarContainer');
        this.navbarBrandBlock = document.getElementById('navbarBrandBlock');
        this.navbarPlayersBlock = document.getElementById('navbarPlayersBlock');
        this.navbarActionsBlock = document.getElementById('navbarActionsBlock');
        this.gameContainer = document.getElementById('gameContainer');
        this.sidebar = document.getElementById('sidebar');
        this.sidebarGameHeader = document.getElementById('sidebarGameHeader');
        this.sidebarBackdrop = document.getElementById('sidebarBackdrop');
        this.sidebarToggleNavBtn = document.getElementById('sidebarToggleNavBtn');
        this.closeSidebarBtn = document.getElementById('closeSidebarBtn');
        this.gameMap = document.getElementById('gameMap');
        this.rightPanel = document.getElementById('rightPanel');
        this.rightRankingMount = document.getElementById('rightRankingMount');
        this.rightRegionSection = document.getElementById('rightRegionSection');
        this.rightRegionTitle = document.getElementById('rightRegionTitle');
        this.rightRegionBody = document.getElementById('rightRegionBody');
        this.rightRegionCloseBtn = document.getElementById('rightRegionCloseBtn');
        this.rightActionsMount = document.getElementById('rightActionsMount');
        this.gameFooter = document.getElementById('gameFooter');
        this.gameFooterInner = document.getElementById('gameFooterInner');
        
        // Container do tabuleiro - ESSENCIAL
        this.boardContainer = document.getElementById('boardContainer');
        
        // Elementos da interface do jogo
        this.playerHeaderList = document.getElementById('playerHeaderList');
        
        // Elementos do log de atividades
        this.logEntriesSidebar = document.getElementById('logEntriesSidebar');
        this.logFilterAllSidebar = document.getElementById('logFilterAllSidebar');
        this.logFilterMineSidebar = document.getElementById('logFilterMineSidebar');
        this.logFilterEventsSidebar = document.getElementById('logFilterEventsSidebar');
        
        // Tooltip
        this.regionTooltip = document.getElementById('regionTooltip');
        this.tooltipTitle = document.getElementById('tooltipTitle');
        this.tooltipBody = document.getElementById('tooltipBody');
        
        // Elementos de informação
        this.turnInfo = document.getElementById('turnInfo');
        
        console.log("✅ Elementos do jogo cacheados:", {
            boardContainer: !!this.boardContainer,
            playerHeaderList: !!this.playerHeaderList
        });
    }

    init() {
        this.setupResponsiveLayoutSync();
        this.setupEventListeners();
        this.setupTransparencyControls();
    }

    setupResponsiveLayoutSync() {
        this._wideMediaQuery = window.matchMedia('(min-width: 769px)');
        this.syncResponsiveLayoutSlots();
        const handleChange = () => this.syncResponsiveLayoutSlots();
        if (typeof this._wideMediaQuery.addEventListener === 'function') {
            this._wideMediaQuery.addEventListener('change', handleChange);
        } else if (typeof this._wideMediaQuery.addListener === 'function') {
            this._wideMediaQuery.addListener(handleChange);
        }
    }

    syncResponsiveLayoutSlots() {
        const isWide = this._wideMediaQuery
            ? this._wideMediaQuery.matches
            : window.innerWidth >= 769;

        if (isWide) {
            if (this.sidebarGameHeader) {
                this.sidebarGameHeader.classList.remove('hidden');
                if (this.navbarBrandBlock && this.navbarBrandBlock.parentElement !== this.sidebarGameHeader) {
                    this.sidebarGameHeader.appendChild(this.navbarBrandBlock);
                }
                if (this.navbarActionsBlock && this.navbarActionsBlock.parentElement !== this.sidebarGameHeader) {
                    this.sidebarGameHeader.appendChild(this.navbarActionsBlock);
                }
            }
            if (this.rightRankingMount && this.navbarPlayersBlock && this.navbarPlayersBlock.parentElement !== this.rightRankingMount) {
                this.rightRankingMount.appendChild(this.navbarPlayersBlock);
            }
            if (this.rightActionsMount && this.gameFooterInner && this.gameFooterInner.parentElement !== this.rightActionsMount) {
                this.rightActionsMount.appendChild(this.gameFooterInner);
            }
            this.closeSidebar();
        } else {
            if (this.sidebarGameHeader) {
                this.sidebarGameHeader.classList.add('hidden');
            }
            if (this.gameNavbarContainer) {
                if (this.navbarBrandBlock && this.navbarBrandBlock.parentElement !== this.gameNavbarContainer) {
                    this.gameNavbarContainer.appendChild(this.navbarBrandBlock);
                }
                if (this.navbarPlayersBlock && this.navbarPlayersBlock.parentElement !== this.gameNavbarContainer) {
                    this.gameNavbarContainer.appendChild(this.navbarPlayersBlock);
                }
                if (this.navbarActionsBlock && this.navbarActionsBlock.parentElement !== this.gameNavbarContainer) {
                    this.gameNavbarContainer.appendChild(this.navbarActionsBlock);
                }
            }
            if (this.gameFooter && this.gameFooterInner && this.gameFooterInner.parentElement !== this.gameFooter) {
                this.gameFooter.appendChild(this.gameFooterInner);
            }
        }
    }

    // ==================== NOVO MÉTODO: Atualizar célula de região ====================
    
    updateRegionCell(regionId) {
        console.log('🔄 Atualizando célula da região:', regionId);
        
        const region = gameState.regions[regionId];
        if (!region) {
            console.error('❌ Região não encontrada:', regionId);
            return false;
        }
        
        const cell = document.querySelector(`.board-cell[data-region-id="${regionId}"]`);
        if (!cell) {
            console.warn('⚠️ Célula não encontrada no DOM:', regionId);
            return false;
        }
        
        try {
            // Criar nova célula usando o RegionRenderer
            const newCell = this.regionRenderer.createRegionCell(region, regionId);
            
            // Substituir a célula antiga
            const parent = cell.parentNode;
            if (parent) {
                parent.replaceChild(newCell, cell);
                
                // Adicionar animação de atualização
                newCell.classList.add('region-updated');
                setTimeout(() => {
                    newCell.classList.remove('region-updated');
                }, 1000);
                
                console.log('✅ Célula da região atualizada:', regionId);
                if (gameState.selectedRegionId === regionId) {
                    this.renderSelectedRegionPanel();
                }
                return true;
            }
        } catch (error) {
            console.error('❌ Erro ao atualizar célula:', error);
        }
        
        return false;
    }

    // ==================== RENDERIZAÇÃO DO JOGO ====================

    updateUI(options = {}) {
        const { skipBoard = false, regionId = null } = options || {};
        this.renderHeaderPlayers();
        if (skipBoard) {
            if (regionId !== null && regionId !== undefined) {
                this.updateRegionCell(regionId);
            }
        } else {
            this.renderBoard();
        }
        this.sidebarManager.renderSidebar(gameState.selectedPlayerForSidebar);
        this.renderSelectedRegionPanel();
        this.footerManager.updateFooter();
        this.updateTurnInfo();
        this.renderActivityLog();
        this.uiManager?.modals?.updateEventBanner?.();
        this.uiManager?.modals?.refreshAchievementsModalIfOpen?.();
    }
    
    // Método para garantir compatibilidade:
    updateFooter() {
        if (this.footerManager) {
            this.footerManager.updateFooter();
        }
    }

    // Método para garantir compatibilidade:
    renderSidebar(playerIndex = gameState.selectedPlayerForSidebar) {
        if (this.sidebarManager) {
            this.sidebarManager.renderSidebar(playerIndex);
        }
    }
    
    renderHeaderPlayers() {
        if (!this.playerHeaderList) return;
        
        const factionImages = {
            0: 'assets/images/faccao_verde_icone.webp',
            1: 'assets/images/faccao_azul_icone.webp',
            2: 'assets/images/faccao_vermelha_icone.webp',
            3: 'assets/images/faccao_amarela_icone.webp',
            'verde': 'assets/images/faccao_verde_icone.webp',
            'azul': 'assets/images/faccao_azul_icone.webp',
            'vermelha': 'assets/images/faccao_vermelha_icone.webp',
            'amarela': 'assets/images/faccao_amarela_icone.webp',
            'forest_guardians': 'assets/images/faccao_verde_icone.webp',
            'water_masters': 'assets/images/faccao_azul_icone.webp',
            'mountain_builders': 'assets/images/faccao_vermelha_icone.webp',
            'merchants_barons': 'assets/images/faccao_amarela_icone.webp'
        };

        const totalPlayers = gameState.players.length || 4;
        this.playerHeaderList.style.setProperty('--player-count', Math.max(totalPlayers, 1));

        const rankedPlayers = gameState.players
            .map((player, index) => ({ player, index }))
            .sort((a, b) => {
                const aElim = Boolean(a.player.eliminated);
                const bElim = Boolean(b.player.eliminated);
                if (aElim !== bElim) return aElim ? 1 : -1;
                const pvDiff = (b.player.victoryPoints || 0) - (a.player.victoryPoints || 0);
                if (pvDiff !== 0) return pvDiff;
                const regionDiff = (b.player.regions?.length || 0) - (a.player.regions?.length || 0);
                if (regionDiff !== 0) return regionDiff;
                return a.index - b.index;
            });

        this.playerHeaderList.innerHTML = rankedPlayers.map(({ player: p, index: i }, rankIndex) => {
            const isCurrent = i === gameState.currentPlayerIndex;
            const isEliminated = p.eliminated;
            const isSelected = i === gameState.selectedPlayerForSidebar;
            const rankPos = rankIndex + 1;
            const rankBadgeClass = isEliminated
                ? 'bg-gray-800 text-gray-500'
                : rankPos === 1
                    ? 'bg-yellow-500/20 text-yellow-300'
                    : rankPos === 2
                        ? 'bg-gray-300/15 text-gray-200'
                        : rankPos === 3
                            ? 'bg-amber-600/20 text-amber-300'
                            : 'bg-white/5 text-gray-400';
            
            // Ícone da facção (prioriza imagem da facção, depois SVG da facção, depois ícone do jogador)
            let factionImg = '';
            if (p.faction?.id && factionImages[p.faction.id]) {
                factionImg = factionImages[p.faction.id];
            } else if (typeof p.factionId !== 'undefined' && factionImages[p.factionId]) {
                factionImg = factionImages[p.factionId];
            } else if (p.icon && (p.icon.includes('/') || p.icon.includes('.'))) {
                factionImg = p.icon;
            }

            let iconHtml = '';
            if (isEliminated) {
                iconHtml = `<span class="flex items-center justify-center text-gray-400">${getIcon('skull', { size: 18 })}</span>`;
            } else if (factionImg) {
                iconHtml = `<img src="${factionImg}" alt="${p.faction?.name || 'Facção'}" class="w-5 h-5 sm:w-6 sm:h-6 lg:w-7 lg:h-7 object-contain rounded flex-shrink-0">`;
            } else if (p.faction?.icon) {
                iconHtml = `<span class="flex items-center justify-center text-sm lg:text-base">${p.faction.icon}</span>`;
            } else {
                iconHtml = `<span class="flex items-center justify-center">${renderPlayerIcon(p.icon, 20)}</span>`;
            }

            let cardClasses = 'player-header-card relative flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg transition-all cursor-pointer select-none text-left min-w-0 ';
            
            if (isEliminated) {
                cardClasses += 'bg-gray-900/50 opacity-45 cursor-not-allowed ';
            } else if (isCurrent) {
                cardClasses += 'is-current-turn bg-yellow-400/20 ring-2 ring-yellow-400/80 shadow-sm shadow-yellow-500/25 ';
            } else if (isSelected) {
                cardClasses += 'player-header-selected bg-white/10 ';
            } else {
                cardClasses += 'bg-gray-800/60 hover:bg-gray-700/60 ';
            }

            const playerColor = p.color || '#eab308';
            const borderBottomStyle = isEliminated ? '' : `border-bottom: 2.5px solid ${playerColor};`;
            const isAI = p.type === 'ai' || p.isAI;
            const statusText = isEliminated
                ? 'Eliminado'
                : isCurrent
                    ? 'Jogando agora'
                    : (p.faction?.name || (isAI ? 'IA' : 'Jogador'));

            return `
                <button 
                    data-index="${i}" 
                    class="${cardClasses}" 
                    style="${borderBottomStyle}"
                    title="${rankPos}º • ${p.name} • ${p.faction?.name || 'Facção'} • ${p.victoryPoints} PV ${isCurrent ? '(Turno atual)' : ''}"
                    ${isEliminated ? 'disabled' : ''}
                >
                    <span class="player-rank-badge ${rankBadgeClass} text-[10px] font-bold px-1.5 py-0.5 rounded flex-shrink-0">${rankPos}º</span>
                    <div class="player-header-avatar flex-shrink-0 flex items-center justify-center">
                        ${iconHtml}
                    </div>
                    <div class="player-header-info flex flex-col justify-center min-w-0 flex-1 leading-tight">
                        <span class="player-header-name text-xs font-semibold text-gray-200 truncate min-w-0 leading-tight">
                            ${p.name}
                        </span>
                        <span class="player-header-meta text-[10px] truncate min-w-0 ${isCurrent ? 'text-yellow-300 font-semibold' : 'text-gray-400'}">
                            ${statusText}
                        </span>
                    </div>
                    <div class="player-header-pv flex items-center gap-0.5 flex-shrink-0">
                        <span class="text-xs sm:text-sm font-bold ${isCurrent ? 'text-yellow-300' : 'text-white'} leading-none">${p.victoryPoints}</span>
                        <span class="text-[9px] sm:text-[10px] ${isCurrent ? 'text-yellow-400' : 'text-gray-400'} font-semibold leading-none">PV</span>
                    </div>
                    ${isCurrent ? '<span class="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-yellow-400 animate-ping"></span><span class="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-yellow-400"></span>' : ''}
                </button>
            `;
        }).join('');
    }

    renderBoard() {
        if (!this.boardContainer) {
            console.error("❌ boardContainer não disponível. Tentando recachear...");
            this.boardContainer = document.getElementById('boardContainer');
            
            if (!this.boardContainer) {
                console.error("❌ boardContainer ainda não encontrado após recache!");
                return;
            }
        }
        
        this.boardContainer.innerHTML = '';
        gameState.regions.forEach((region, index) => {
            const cell = this.regionRenderer.createRegionCell(region, index);
            this.boardContainer.appendChild(cell);
        });
    }

    updateTurnInfo() {
        const currentPlayer = gameState.players[gameState.currentPlayerIndex];
        if (this.turnInfo) {
            const rules = gameState.rules || {};
            let ruleSummary = '';
            if (rules.victoryCondition === 'domination') {
                ruleSummary = ' • Meta: Dominação Total';
            } else if (rules.victoryCondition === 'elimination') {
                ruleSummary = ' • Meta: Sobrevivência';
            } else if (rules.victoryCondition === 'all') {
                ruleSummary = ` • Meta: Misto (${rules.targetVictoryPoints || 25} PV)`;
            } else {
                ruleSummary = ` • Meta: ${rules.targetVictoryPoints || 25} PV`;
            }
            if (rules.eventFrequency === 'every_round') {
                ruleSummary += ' (Caos)';
            }
            this.turnInfo.title = `Turno ${gameState.turn} • Jogador atual: ${currentPlayer?.name || '—'}${ruleSummary}`;
            this.turnInfo.innerHTML = `Turno: ${gameState.turn}`;
        }
    }

    // Métodos para controle do Painel Lateral (Drawer no Mobile/Tablet)
    openSidebar(playerIndex) {
        if (typeof playerIndex === 'number') {
            gameState.selectedPlayerForSidebar = playerIndex;
            this.sidebarManager?.renderSidebar(playerIndex);
        }
        this.sidebar?.classList.add('sidebar-mobile-open');
        this.sidebarBackdrop?.classList.add('active');
    }

    closeSidebar() {
        this.sidebar?.classList.remove('sidebar-mobile-open');
        this.sidebarBackdrop?.classList.remove('active');
    }

    toggleSidebar() {
        if (this.sidebar?.classList.contains('sidebar-mobile-open')) {
            this.closeSidebar();
        } else {
            this.openSidebar();
        }
    }

    canPlayerAffordAction(actionType, player) {
        const cost = ACTION_COSTS[actionType] || {};
        return Object.entries(cost).every(([resource, amount]) => {
            return (player.resources[resource] || 0) >= amount;
        });
    }
    
    // MÉTODO REFATORADO PARA LIDAR COM EXPLORAÇÃO/DISPUTA
    handleExploreWithContext() {
        if (gameState.selectedRegionId === null) {
            this.uiManager.modals.showFeedback('Selecione uma região primeiro.', 'error');
            return;
        }
        
        const region = gameState.regions[gameState.selectedRegionId];
        const player = getCurrentPlayer();
        
        if (!region || !player) {
            this.uiManager.modals.showFeedback('Dados inválidos.', 'error');
            return;
        }
        
        console.log('🎮 handleExploreWithContext:', {
            region: region.name,
            player: player.name,
            controller: region.controller,
            playerId: player.id
        });
        
        // Usar validação centralizada
        const validation = window.gameLogic?.getActionValidation?.('explore');
        
        if (!validation || !validation.valid) {
            this.uiManager.modals.showFeedback(validation?.reason || 'Ação não disponível', 'error');
            return;
        }
        
        // Executar baseado no tipo de ação
        switch(validation.type) {
            case 'resurrect':
            case 'dominate':
            case 'explore':
                window.gameLogic.handleExplore();
                break;
            case 'dispute':
                // Abrir modal de disputa com dados pré-calculados
                if (validation.data) {
                    if (this.uiManager.disputeUI && this.uiManager.disputeUI.openDisputeModal) {
                        this.uiManager.disputeUI.openDisputeModal(region.id, validation.data);
                    }
                } else {
                    // Fallback: abrir modal sem dados pré-calculados
                    if (this.uiManager.disputeUI && this.uiManager.disputeUI.openDisputeModal) {
                        this.uiManager.disputeUI.openDisputeModal(region.id);
                    }
                }
                break;
            default:
                this.uiManager.modals.showFeedback('Tipo de ação não reconhecido', 'error');
        }
    }
    
    // ==================== LOG DE ATIVIDADES ====================

    renderActivityLog(filter = 'all') {
        const logs = activityLogHistory;
        
        if (this.logEntriesSidebar) {
            this.logEntriesSidebar.innerHTML = '';
            
            const filteredLogs = logs.filter(log => {
                const currentPlayer = getCurrentPlayer();
                if (!currentPlayer) return true;
                
                const isCurrentPlayer = log.playerName === currentPlayer.name;
                
                if (filter === 'mine') return isCurrentPlayer;
                if (filter === 'events') return log.type === 'event';
                return true;
            });
            
            filteredLogs.forEach(log => {
                const entry = document.createElement('div');
                entry.className = 'flex items-center gap-1 text-xs';
                
                const icon = LOG_ICONS[log.type] || LOG_ICONS.default;
                const currentPlayer = getCurrentPlayer();
                const isCurrentPlayer = currentPlayer && log.playerName === currentPlayer.name;
                
                entry.innerHTML = `
                    <span class="text-xs">${icon}</span>
                    <span class="truncate ${isCurrentPlayer ? 'text-yellow-300 font-semibold' : 'text-gray-300'}">
                        ${log.playerName || ''} ${log.action || ''} ${log.details || ''}
                    </span>
                    <span class="ml-auto text-[9px] text-gray-500">T${log.turn || 0}</span>
                `;
                
                this.logEntriesSidebar.appendChild(entry);
            });
        }
        
        document.querySelectorAll('.log-filter-sidebar').forEach(btn => {
            if (btn.dataset.filter === filter) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
    }

    // ==================== TOOLTIP & PAINEL DE REGIÃO SELECIONADA ====================

    _buildRegionInfoHTML(region) {
        const controllerPlayer = region.controller !== null ? gameState.players[region.controller] : null;
        const owner = controllerPlayer
            ? `<span class="inline-flex items-center gap-1">${renderPlayerIcon(controllerPlayer.icon, 14)} <span>${controllerPlayer.name}</span></span>`
            : 'Neutro';
        const structures = region.structures?.length ? region.structures.join(', ') : 'Nenhuma';

        const resourcesItems = Object.entries(region.resources || {})
            .filter(([_, value]) => value > 0)
            .map(([key, value]) => `
                <div class="flex items-center gap-1">
                    <span class="text-base">${RESOURCE_ICONS[key]}</span>
                    <span class="text-xs font-bold text-white">${value}</span>
                </div>
            `).join('');

        return {
            title: `${region.name} — ${region.biome}`,
            bodyHTML: `
                <div class="tooltip-section">
                    <div class="tooltip-section-title">Informações</div>
                    <div class="text-xs text-gray-300">
                        <div class="flex justify-between items-center gap-2">
                            <span>Exploração:</span>
                            <span class="font-bold flex items-center gap-0.5 text-yellow-300">${region.explorationLevel} ${getIcon('star', { size: 11 })}</span>
                        </div>
                        <div class="flex justify-between items-center gap-2 mt-1">
                            <span>Controlado por:</span>
                            <span class="font-bold text-right">${owner}</span>
                        </div>
                        <div class="flex justify-between items-start gap-2 mt-1">
                            <span>Estruturas:</span>
                            <span class="font-bold text-right">${structures}</span>
                        </div>
                    </div>
                </div>
                
                <div class="tooltip-section mt-3">
                    <div class="tooltip-section-title">Recursos</div>
                    <div class="flex flex-wrap items-center justify-between gap-2.5 mt-1">
                        ${resourcesItems || '<span class="text-xs text-gray-400">Sem recursos</span>'}
                    </div>
                </div>
            `
        };
    }

    renderSelectedRegionPanel() {
        if (!this.rightRegionSection || !this.rightRegionTitle || !this.rightRegionBody) return;

        const regionId = gameState.selectedRegionId;
        const region = (regionId !== null && regionId !== undefined) ? gameState.regions?.[regionId] : null;

        if (!region) {
            this.rightRegionSection.classList.add('hidden');
            this.rightRegionSection.classList.remove('flex');
            this.rightRegionTitle.textContent = '';
            this.rightRegionBody.innerHTML = '';
            return;
        }

        const { title, bodyHTML } = this._buildRegionInfoHTML(region);
        this.rightRegionTitle.textContent = title;
        this.rightRegionBody.innerHTML = bodyHTML;
        this.rightRegionSection.classList.remove('hidden');
        this.rightRegionSection.classList.add('flex');
    }

    showRegionTooltip(region, targetEl) {
        const { title, bodyHTML } = this._buildRegionInfoHTML(region);
        this.tooltipTitle.textContent = title;
        this.tooltipBody.innerHTML = bodyHTML;
        
        this.regionTooltip.classList.remove('hidden');
        this.regionTooltip.classList.add('visible');
        this.positionTooltip(targetEl);
    }

    positionTooltip(targetEl) {
        const rect = targetEl.getBoundingClientRect();
        const tooltipRect = this.regionTooltip.getBoundingClientRect();
        
        // Posição centralizada acima da célula por padrão
        let top = rect.top - tooltipRect.height - 10;
        let left = rect.left + (rect.width / 2) - (tooltipRect.width / 2);
        
        // Ajuste para garantir que a tooltip não saia da tela
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;
        const scrollX = window.scrollX || window.pageXOffset;
        const scrollY = window.scrollY || window.pageYOffset;
        
        // Ajuste horizontal
        if (left < 10) {
            left = 10;
        } else if (left + tooltipRect.width > viewportWidth - 10) {
            left = viewportWidth - tooltipRect.width - 10;
        }
        
        // Ajuste vertical - se não couber acima, coloca abaixo
        if (top < 10) {
            top = rect.bottom + 10;
            // Se também não couber abaixo, ajusta para dentro da tela
            if (top + tooltipRect.height > viewportHeight - 10) {
                top = viewportHeight - tooltipRect.height - 10;
            }
        } else if (top + tooltipRect.height > viewportHeight - 10) {
            // Se não couber acima, coloca abaixo
            top = rect.bottom + 10;
        }
        
        // Aplica a posição com scroll
        this.regionTooltip.style.top = (top + scrollY) + 'px';
        this.regionTooltip.style.left = (left + scrollX) + 'px';
        
        // Garante que a tooltip esteja visível
        this.regionTooltip.style.zIndex = '1000';
    }

    hideRegionTooltip() {
        this.regionTooltip.classList.add('hidden');
        this.regionTooltip.classList.remove('visible');
    }

    // ==================== UTILITÁRIOS ====================

    setupTransparencyControls() {
        const transparencySlider = document.getElementById('cellTransparencySlider');
        const transparencyValue = document.getElementById('transparencyValue');

        if (transparencySlider && transparencyValue) {
            const updateTransparency = (sliderPos) => {
                // Régua invertida:
                // sliderPos = 0 => Máximo de transparência (100%), preenchimento 0 (mostra mais o mapa de fundo)
                // sliderPos = 100 => Mínimo de transparência (0%), preenchimento 0.50 (destaca mais as regiões dominadas com a cor da facção)
                const clampedPos = Math.max(0, Math.min(100, parseInt(sliderPos) || 0));
                const transparencyPct = 100 - clampedPos;
                const fillOpacity = (clampedPos / 100) * 0.50;
                
                document.documentElement.style.setProperty('--cell-bg-opacity', fillOpacity);
                transparencyValue.textContent = `${transparencyPct}%`;
                
                transparencyValue.style.transform = 'scale(1.1)';
                setTimeout(() => {
                    transparencyValue.style.transform = 'scale(1)';
                }, 150);
            };
            
            transparencySlider.addEventListener('input', (e) => {
                updateTransparency(e.target.value);
            });
            
            transparencySlider.addEventListener('change', (e) => {
                const pos = parseInt(e.target.value) || 0;
                localStorage.setItem('gaia-cell-transparency-v2', pos);

                const currentPct = 100 - pos;
                this.uiManager.modals.showFeedback(`Transparência ajustada para ${currentPct}%`, 'info');
            });
            
            // Inicialização
            const savedPos = localStorage.getItem('gaia-cell-transparency-v2');
            if (savedPos !== null && !isNaN(parseInt(savedPos))) {
                const pos = Math.max(0, Math.min(100, parseInt(savedPos)));
                transparencySlider.value = pos;
                updateTransparency(pos);
            } else {
                transparencySlider.value = 0;
                updateTransparency(0);
            }
        }

        const resetBtn = document.getElementById('resetTransparencyBtn');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                this.resetTransparency();
            });
        }
    }

    resetTransparency() {
        const transparencySlider = document.getElementById('cellTransparencySlider');
        const transparencyValue = document.getElementById('transparencyValue');
        
        if (transparencySlider && transparencyValue) {
            transparencySlider.value = 0;
            document.documentElement.style.setProperty('--cell-bg-opacity', '0');
            transparencyValue.textContent = '100%';
            
            localStorage.removeItem('gaia-cell-transparency-v2');
            localStorage.removeItem('gaia-cell-transparency');
            
            this.uiManager.modals.showFeedback('Transparência resetada para o padrão (100% transparente)', 'info');
        }
    }

    isMobile() {
        return window.innerWidth <= 768;
    }
    
    clearRegionSelection() {
        gameState.selectedRegionId = null;
        document.querySelectorAll('.board-cell').forEach(c => {
            c.classList.remove('region-selected');
        });
        this.renderSelectedRegionPanel();
    }

    // ==================== EVENT LISTENERS ====================

    setupEventListeners() {
        console.log('🎮 Configurando event listeners do jogo...');
        
        const isAITurnActive = () => {
            const p = getCurrentPlayer();
            return (p && (p.type === 'ai' || p.isAI)) || (window.aiFeedbackModal?.isBlocked());
        };

        // Delegar para o footerManager
        if (this.footerManager) {
            // Botão Explorar/Disputar
            if (this.footerManager.actionExploreBtn) {
                this.footerManager.actionExploreBtn.addEventListener('click', () => {
                    if (isAITurnActive()) return;
                    console.log('🎮 Botão Explorar/Disputar clicado');
                    this.handleExploreWithContext();
                });
            }
            
            // Botão Coletar
            if (this.footerManager.actionCollectBtn) {
                this.footerManager.actionCollectBtn.addEventListener('click', () => {
                    if (isAITurnActive()) return;
                    console.log('🎮 Botão Coletar clicado');
                    if (window.gameLogic && window.gameLogic.handleCollect) {
                        window.gameLogic.handleCollect();
                    }
                });
            }
            
            // Botão Terminar Turno
            if (this.footerManager.endTurnBtn) {
                this.footerManager.endTurnBtn.addEventListener('click', () => {
                    if (isAITurnActive()) return;
                    console.log('🎮 Botão Terminar Turno clicado');
                    if (window.gameLogic && window.gameLogic.handleEndTurn) {
                        window.gameLogic.handleEndTurn();
                    }
                });
            }
            
            // Botão Negociar
            if (this.footerManager.actionNegotiateBtn) {
                this.footerManager.actionNegotiateBtn.addEventListener('click', () => {
                    if (isAITurnActive()) return;
                    console.log('🎮 Botão Negociar clicado');
                    if (this.uiManager.negotiation && this.uiManager.negotiation.openNegotiationModal) {
                        this.uiManager.negotiation.openNegotiationModal();
                    }
                });
            }
            
            // Botão Construir
            if (this.footerManager.actionBuildBtn) {
                this.footerManager.actionBuildBtn.addEventListener('click', () => {
                    if (isAITurnActive()) return;
                    console.log('🎮 Botão Construir clicado');
                    if (this.uiManager.modals && this.uiManager.modals.openStructureModal) {
                        this.uiManager.modals.openStructureModal();
                    }
                });
            }
        }
    
        // Navegação
        document.getElementById('manualIcon')?.addEventListener('click', () => {
            if (isAITurnActive()) return;
            this.uiManager.modals.openManual();
        });
        document.getElementById('manualIconNavbar')?.addEventListener('click', () => {
            if (isAITurnActive()) return;
            this.uiManager.modals.openManual();
        });
        document.getElementById('achievementsNavBtn')?.addEventListener('click', () => {
            if (isAITurnActive()) return;
            this.uiManager.modals.renderAchievementsModal(gameState.selectedPlayerForSidebar ?? gameState.currentPlayerIndex);
        });
        document.getElementById('sidebarToggleNavBtn')?.addEventListener('click', () => {
            if (isAITurnActive()) return;
            this.toggleSidebar();
        });
        document.getElementById('closeSidebarBtn')?.addEventListener('click', () => {
            this.closeSidebar();
        });
        document.getElementById('sidebarBackdrop')?.addEventListener('click', () => {
            this.closeSidebar();
        });

        this.rightRegionCloseBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.clearRegionSelection();
            this.footerManager.updateFooter();
            this.sidebarManager.renderSidebar(gameState.selectedPlayerForSidebar);
        });

        // Activity Log filters
        this.logFilterAllSidebar?.addEventListener('click', () => this.renderActivityLog('all'));
        this.logFilterMineSidebar?.addEventListener('click', () => this.renderActivityLog('mine'));
        this.logFilterEventsSidebar?.addEventListener('click', () => this.renderActivityLog('events'));
        
        // Header player buttons
        if (this.playerHeaderList) {
            this.playerHeaderList.addEventListener('click', (e) => {
                const button = e.target.closest('button[data-index]');
                if (button) {
                    const idx = Number(button.dataset.index);
                    gameState.selectedPlayerForSidebar = idx;
                    this.sidebarManager.renderSidebar(idx);
                    this.renderHeaderPlayers();
                    if (window.innerWidth <= 768) {
                        this.openSidebar(idx);
                    }
                }
            });
        }

        // Listener global para desselecionar regiões
        document.addEventListener('click', (e) => {
            const isRegionCell = e.target.closest('.board-cell');
            const isActionButton = e.target.closest('.action-btn, #endTurnBtn');
            const isGameFooter = e.target.closest('#gameFooter, #rightPanel');
            const isModal = e.target.closest('[id$="Modal"]');
            const isStructureOption = e.target.closest('.structure-option');
            const isMapControlUI = e.target.closest('#mapZoomControls');
            
            if (!isRegionCell && !isActionButton && !isGameFooter && !isModal && 
                !isStructureOption && !isMapControlUI && gameState.selectedRegionId !== null) {
                
                this.clearRegionSelection();
                this.footerManager.updateFooter();
                this.sidebarManager.renderSidebar(gameState.selectedPlayerForSidebar);
            }
        });

        // Tecla ESC para cancelar edição ou fechar painel lateral
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (this.sidebar?.classList.contains('sidebar-mobile-open')) {
                    this.closeSidebar();
                }
                if (this.uiManager.playersManager.editingIndex !== null) {
                    e.preventDefault();
                    this.uiManager.playersManager.cancelEdit();
                }
            }
        });
    }
}