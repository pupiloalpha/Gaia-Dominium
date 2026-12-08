// ui-region-renderer.js - Renderização de células do tabuleiro
import { gameState } from '../state/game-state.js';
import { RESOURCE_ICONS } from '../state/game-config.js';
import { Utils } from '../utils/utils.js';
import { getIcon, renderPlayerIcon } from './icons.js';

const FACTION_ICONS = {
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

export class RegionRenderer {
    constructor(uiGameManager) {
        this.uiGameManager = uiGameManager;
    }

    createRegionCell(region, index) {
        const cell = document.createElement('div');
        cell.className = 'board-cell';
        cell.dataset.regionId = region.id;
        cell.dataset.region = String.fromCharCode(65 + region.id);

        this._applyRegionStyles(cell, region);
        this._buildRegionContent(cell, region);
        this._attachRegionEventListeners(cell, region);
        
        return cell;
    }

    _applyRegionStyles(cell, region) {
        // Controlador da região
        if (region.controller !== null && region.controller !== undefined) {
            cell.classList.add('controlled');
            const player = gameState.players[region.controller];
            if (player) {
                const color = player.color || '#eab308';
                const rgb = Utils.hexToRgb(color);
                cell.style.setProperty('--player-rgb', rgb.join(', '));
                cell.style.setProperty('--player-color', color);
                
                if (player.eliminated) {
                    cell.classList.add('eliminated-controlled');
                }
            }
        } else {
            cell.classList.add('neutral');
        }

        if (region.controller === gameState.currentPlayerIndex) {
            cell.classList.add('player-owned');
        }

        // Região atualmente selecionada
        if (gameState.selectedRegionId === region.id) {
            cell.classList.add('region-selected');
        }

        const currentPlayer = this.uiGameManager.getCurrentPlayer?.();
        if (currentPlayer && region.controller === currentPlayer.id && region.explorationLevel > 0) {
            cell.classList.add('action-available', 'clickable');
        }
    }

    _buildRegionContent(cell, region) {
        const header = this._createRegionHeader(region);
        const resourcesLine = this._createResourcesLine(region);
        const footer = this._createRegionFooter(region);
        
        cell.appendChild(header);
        cell.appendChild(resourcesLine);
        cell.appendChild(footer);
    }

    _createRegionHeader(region) {
        const header = document.createElement('div');
        header.className = 'region-header flex items-start justify-between w-full leading-tight';

        const letter = String.fromCharCode(65 + region.id);
        const biomeName = region.biome || region.name;

        // Canto superior direito: Badge da Facção dominante (se dominada)
        let controllerBadgeHtml = '';
        if (region.controller !== null && region.controller !== undefined) {
            const player = gameState.players[region.controller];
            if (player) {
                let factionImg = '';
                if (player.faction?.img) {
                    factionImg = player.faction.img;
                } else if (player.faction?.id && FACTION_ICONS[player.faction.id]) {
                    factionImg = FACTION_ICONS[player.faction.id];
                } else if (typeof player.factionId !== 'undefined' && FACTION_ICONS[player.factionId]) {
                    factionImg = FACTION_ICONS[player.factionId];
                }

                const playerColor = player.color || '#eab308';

                let iconInner = '';
                if (factionImg) {
                    iconInner = `<img src="${factionImg}" alt="${player.name}" class="w-full h-full object-contain rounded-full">`;
                } else if (player.icon) {
                    iconInner = `<span class="flex items-center justify-center leading-none">${renderPlayerIcon(player.icon, 16)}</span>`;
                } else {
                    iconInner = `<span class="w-2.5 h-2.5 rounded-full" style="background-color: ${playerColor}"></span>`;
                }

                controllerBadgeHtml = `
                    <div class="region-faction-badge w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-gray-950/85 border-2 flex items-center justify-center p-0.5 shadow-md flex-shrink-0"
                         style="border-color: ${playerColor}; box-shadow: 0 0 6px ${playerColor}99;"
                         title="Controlado por: ${player.name} (${player.faction?.name || 'Facção'})">
                        ${iconInner}
                    </div>
                `;
            }
        }

        header.innerHTML = `
            <div class="region-id-group flex flex-col items-start leading-none min-w-0 pr-1">
                <span class="region-letter font-black text-white tracking-wide leading-none drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                    ${letter}
                </span>
                <span class="region-biome font-bold text-gray-200 tracking-tight drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] truncate mt-0.5">
                    ${biomeName}
                </span>
            </div>
            <div class="region-badge-container flex items-center justify-end flex-shrink-0 min-w-[24px]">
                ${controllerBadgeHtml}
            </div>
        `;
        return header;
    }

    _createResourcesLine(region) {
        const resourcesLine = document.createElement('div');
        resourcesLine.className = 'region-resources flex items-center flex-wrap gap-1.5 sm:gap-2 my-auto';
        
        const resourceOrder = ['madeira', 'pedra', 'ouro', 'agua'];
        const resourcePairs = [];
        
        resourceOrder.forEach(key => {
            const value = region.resources[key] || 0;
            if (value > 0) {
                resourcePairs.push({
                    icon: RESOURCE_ICONS[key],
                    value: value,
                    key: key
                });
            }
        });
        
        resourcePairs.forEach((resource) => {
            const pill = document.createElement('div');
            pill.className = 'resource-item-pill flex items-center gap-0.5 text-white font-bold drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]';
            pill.innerHTML = `
                <span class="resource-icon flex items-center justify-center">${resource.icon}</span>
                <span class="resource-value text-xs sm:text-sm font-black leading-none">${resource.value}</span>
            `;
            resourcesLine.appendChild(pill);
        });
        
        return resourcesLine;
    }

    _createRegionFooter(region) {
        const footer = document.createElement('div');
        footer.className = 'region-footer flex items-center justify-between w-full mt-auto';
        
        // Estruturas no canto inferior esquerdo (casinhas / estruturas)
        let structuresHtml = '';
        if (region.structures && region.structures.length > 0) {
            const structureIcons = {
                'Abrigo': getIcon('abrigo', { size: 14 }),
                'Torre de Vigia': getIcon('torreVigia', { size: 14 }),
                'Mercado': getIcon('mercado', { size: 14 }),
                'Laboratório': getIcon('laboratorio', { size: 14 }),
                'Santuário': getIcon('santuario', { size: 14 })
            };

            const maxVisible = 3;
            const visible = region.structures.slice(0, maxVisible);
            const remaining = region.structures.length - maxVisible;

            structuresHtml = `
                <div class="region-structures-group flex items-center gap-1 bg-black/60 px-1.5 py-0.5 rounded-md text-yellow-300 shadow-sm">
                    ${visible.map(s => `<span class="inline-flex items-center" title="${s}">${structureIcons[s] || getIcon('abrigo', { size: 14 })}</span>`).join('')}
                    ${remaining > 0 ? `<span class="text-[10px] font-bold text-white">+${remaining}</span>` : ''}
                </div>
            `;
        }

        // Estrelas no canto inferior direito
        let starsHtml = '';
        if (region.explorationLevel > 0) {
            starsHtml = `
                <div class="region-stars flex items-center gap-0.5 font-black text-yellow-300 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] bg-black/55 px-1.5 py-0.5 rounded-md">
                    <span class="text-xs sm:text-sm leading-none">${region.explorationLevel}</span>
                    <span class="inline-flex items-center text-[11px] sm:text-xs">★</span>
                </div>
            `;
        }

        footer.innerHTML = `
            <div class="region-footer-left flex items-center min-h-[16px]">
                ${structuresHtml}
            </div>
            <div class="region-footer-right flex items-center justify-end min-h-[16px]">
                ${starsHtml}
            </div>
        `;
        
        return footer;
    }

    _attachRegionEventListeners(cell, region) {
        cell.addEventListener('click', (e) => this._handleRegionClick(e, cell, region));
        
        // Tooltip events - delegados para o UIGameManager
        cell.addEventListener('mouseenter', (e) => this.uiGameManager.showRegionTooltip?.(region, e.currentTarget));
        cell.addEventListener('mousemove', (e) => this.uiGameManager.positionTooltip?.(e.currentTarget));
        cell.addEventListener('mouseleave', () => this.uiGameManager.hideRegionTooltip?.());
    }

    _handleRegionClick(e, cell, region) {
        // Ignorar clique se o usuário estava arrastando/panning o mapa
        if (window.utils?.isMapPanning?.()) return;

        // Bloquear cliques se for turno da IA
        const currentPlayer = gameState.players[gameState.currentPlayerIndex];
        if ((currentPlayer && (currentPlayer.type === 'ai' || currentPlayer.isAI)) || window.aiFeedbackModal?.isBlocked()) {
            console.log('⛔ Clique no mapa ignorado: Turno da IA');
            return;
        }

        e.stopPropagation();
        
        const regionId = Number(cell.dataset.regionId);
        const clickedInModal = e.target.closest('[id$="Modal"]') || 
                              e.target.closest('#negotiationModal') || 
                              e.target.closest('#negResponseModal');
        
        if (clickedInModal) return;
        
        this._toggleRegionSelection(regionId, cell, region);
        this.uiGameManager?.renderSelectedRegionPanel?.();
        if (this.uiGameManager && this.uiGameManager.footerManager) {
            this.uiGameManager.footerManager.updateFooter();
        }
    
        if (this.uiGameManager && this.uiGameManager.sidebarManager) {
            this.uiGameManager.sidebarManager.renderSidebar(gameState.selectedPlayerForSidebar);
        }
    }

    _toggleRegionSelection(regionId, cell, region) {
        if (gameState.selectedRegionId === regionId) {
            gameState.selectedRegionId = null;
            cell.classList.remove('region-selected');
        } else {
            const previousSelected = gameState.selectedRegionId;
            gameState.selectedRegionId = regionId;
            
            if (previousSelected !== null) {
                const prevCell = document.querySelector(`.board-cell[data-region-id="${previousSelected}"]`);
                if (prevCell) prevCell.classList.remove('region-selected');
            }
            
            cell.classList.add('region-selected');
        }
    }
}
