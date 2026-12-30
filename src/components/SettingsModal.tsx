import React, { useState } from 'react';
import { 
  X, 
  Settings, 
  ShieldCheck, 
  Search, 
  Cloud, 
  Download, 
  Trash2, 
  Lock, 
  LogOut,
  LogIn
} from 'lucide-react';
import { BrowserSettings, SearchEngine, AdBlockStats } from '../types';
import { auth, signInWithPopup, googleProvider, signOut, type User } from '../firebase';

interface SettingsModalProps {
  isOpen: boolean;
  settings: BrowserSettings;
  adStats: AdBlockStats;
  user: User | null;
  onClose: () => void;
  onUpdateSettings: (newSettings: Partial<BrowserSettings>) => void;
  onUpdateAdStats: (newStats: Partial<AdBlockStats>) => void;
  onClearAllData: () => void;
  onExportBackup: () => void;
  onImportBackup: (jsonData: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  adStats,
  user,
  onClose,
  onUpdateSettings,
  onUpdateAdStats,
  onClearAllData,
  onExportBackup,
  onImportBackup
}) => {
  const [activeTab, setActiveTab] = useState<'general' | 'adblock' | 'privacy' | 'sync' | 'backup'>('general');
  const [whitelistInput, setWhitelistInput] = useState('');
  const [importText, setImportText] = useState('');
  const [savedSuccess, setSavedSuccess] = useState(false);

  if (!isOpen) return null;

  const handleAddWhitelist = (e: React.FormEvent) => {
    e.preventDefault();
    if (!whitelistInput.trim()) return;
    const domain = whitelistInput.trim().toLowerCase();
    if (!adStats.whitelist.includes(domain)) {
      onUpdateAdStats({ whitelist: [...adStats.whitelist, domain] });
    }
    setWhitelistInput('');
  };

  const handleRemoveWhitelist = (domain: string) => {
    onUpdateAdStats({ whitelist: adStats.whitelist.filter(d => d !== domain) });
  };

  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!importText.trim()) return;
    try {
      onImportBackup(importText.trim());
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2000);
      setImportText('');
    } catch {
      alert('Erro ao importar JSON. Verifique o formato.');
    }
  };

  const handleAuth = async () => {
    try {
      if (user) {
        await signOut(auth);
      } else {
        await signInWithPopup(auth, googleProvider);
      }
    } catch (err) {
      console.warn('Auth action:', err);
    }
  };

  return (
    <div 
      id="settings-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Configurações do navegador"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-4xl h-[85vh] bg-neutral-900 border border-neutral-700/80 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-neutral-100">
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-neutral-100">Configurações do OmniBrowse Pro</h2>
              <p className="text-xs text-neutral-400">Personalize motores de busca, temas, filtros do AdBlock e sincronização na nuvem</p>
            </div>
          </div>

          <button
            id="btn-close-settings-modal"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-neutral-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content with Sidebar Tabs */}
        <div className="flex-1 flex overflow-hidden">
          {/* Sidebar Tabs */}
          <div className="w-52 border-r border-neutral-800 p-4 bg-neutral-950/40 space-y-1">
            {[
              { id: 'general', label: 'Geral & Busca', icon: <Search className="w-4 h-4" /> },
              { id: 'adblock', label: 'AdBlock & Filtros', icon: <ShieldCheck className="w-4 h-4" /> },
              { id: 'privacy', label: 'Privacidade & PIN', icon: <Lock className="w-4 h-4" /> },
              { id: 'sync', label: 'Sincronização Cloud', icon: <Cloud className="w-4 h-4" /> },
              { id: 'backup', label: 'Backup & Dados', icon: <Download className="w-4 h-4" /> }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                  activeTab === tab.id
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          {/* Tab Content Panel */}
          <div className="flex-1 p-6 overflow-y-auto space-y-6 bg-neutral-900/60">
            {/* 1. General Settings */}
            {activeTab === 'general' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-neutral-100 mb-3">Motor de Busca Padrão</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {[
                      { id: 'google', name: 'Google (Recomendado)', icon: '🔍' },
                      { id: 'youtube', name: 'YouTube Vídeos', icon: '🎬' },
                      { id: 'duckduckgo', name: 'DuckDuckGo Privado', icon: '🦆' },
                      { id: 'bing', name: 'Microsoft Bing', icon: '🌐' },
                      { id: 'brave', name: 'Brave Search', icon: '🦁' },
                      { id: 'ecosia', name: 'Ecosia (Ecológico)', icon: '🌳' }
                    ].map((engine) => (
                      <button
                        key={engine.id}
                        type="button"
                        onClick={() => onUpdateSettings({ defaultSearchEngine: engine.id as SearchEngine })}
                        className={`p-3 rounded-2xl border text-left flex flex-col justify-between transition-all ${
                          settings.defaultSearchEngine === engine.id
                            ? 'bg-blue-600/20 border-blue-500 text-blue-200 shadow-md ring-1 ring-blue-500'
                            : 'bg-neutral-950/80 border-neutral-800 text-neutral-300 hover:border-neutral-700'
                        }`}
                      >
                        <span className="text-xl mb-1">{engine.icon}</span>
                        <span className="text-xs font-semibold">{engine.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-neutral-800 pt-6">
                  <h3 className="text-sm font-bold text-neutral-100 mb-3">Aparência e Tema</h3>
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { id: 'dark', name: 'Escuro Moderno' },
                      { id: 'amoled', name: 'AMOLED Puro' },
                      { id: 'nord', name: 'Nord Polar' }
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onUpdateSettings({ theme: t.id as any })}
                        className={`p-3 rounded-2xl border text-xs font-semibold text-center transition-all ${
                          settings.theme === t.id
                            ? 'bg-blue-600 text-white border-blue-500 shadow-md'
                            : 'bg-neutral-950/80 border-neutral-800 text-neutral-400 hover:border-neutral-700'
                        }`}
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 2. AdBlocker Settings */}
            {activeTab === 'adblock' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-neutral-100 mb-2">Bloqueador de Anúncios Nativo</h3>
                  <p className="text-xs text-neutral-400 mb-4">
                    Motor avançado que intercepta scripts de publicidade, rastreadores comportamentais e janelas pop-up invasivas.
                  </p>

                  <div className="space-y-3">
                    <label className="flex items-center justify-between p-3.5 rounded-2xl bg-neutral-950 border border-neutral-800">
                      <div>
                        <span className="text-xs font-bold text-neutral-200">Bloquear Anúncios e Banners</span>
                        <p className="text-[11px] text-neutral-400">Impede carregamento de anúncios pesados</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={adStats.enabled}
                        onChange={(e) => onUpdateAdStats({ enabled: e.target.checked })}
                        className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                      />
                    </label>

                    <label className="flex items-center justify-between p-3.5 rounded-2xl bg-neutral-950 border border-neutral-800">
                      <div>
                        <span className="text-xs font-bold text-neutral-200">Proteção Anti-Rastreamento</span>
                        <p className="text-[11px] text-neutral-400">Bloqueia telemetria e pixels de monitoramento</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={adStats.antiTrackerEnabled}
                        onChange={(e) => onUpdateAdStats({ antiTrackerEnabled: e.target.checked })}
                        className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                      />
                    </label>

                    <label className="flex items-center justify-between p-3.5 rounded-2xl bg-neutral-950 border border-neutral-800">
                      <div>
                        <span className="text-xs font-bold text-neutral-200">Modo Antibloqueio (Proteção Anti-Desafio)</span>
                        <p className="text-[11px] text-neutral-400">Ativa interceptação avançada de desafios/bloqueios. Desative se preferir navegação direta padrão em todos os sites</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={!!settings.enableAntiBlock}
                        onChange={(e) => onUpdateSettings({ enableAntiBlock: e.target.checked })}
                        className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                      />
                    </label>
                  </div>
                </div>

                {/* Whitelist Form */}
                <div className="border-t border-neutral-800 pt-6">
                  <h3 className="text-sm font-bold text-neutral-100 mb-2">Lista de Sites Confiáveis (Whitelist)</h3>
                  <form onSubmit={handleAddWhitelist} className="flex gap-2 mb-3">
                    <input
                      type="text"
                      value={whitelistInput}
                      onChange={(e) => setWhitelistInput(e.target.value)}
                      placeholder="Ex: wikipedia.org"
                      className="flex-1 bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-2 text-xs text-neutral-100 focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-md"
                    >
                      Adicionar
                    </button>
                  </form>

                  <div className="flex flex-wrap gap-2">
                    {adStats.whitelist.map((domain) => (
                      <span key={domain} className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-neutral-950 border border-neutral-800 text-xs text-neutral-300">
                        <span>{domain}</span>
                        <button onClick={() => handleRemoveWhitelist(domain)} className="text-neutral-500 hover:text-red-400">✕</button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 3. Privacy & PIN */}
            {activeTab === 'privacy' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-neutral-100 mb-2">Navegação Privada Persistente</h3>
                  <p className="text-xs text-neutral-400 mb-4">
                    Quando ativado, todo o tráfego e buscas ocorrem em ambiente isolado sem registrar histórico público.
                  </p>

                  <label className="flex items-center justify-between p-3.5 rounded-2xl bg-neutral-950 border border-neutral-800">
                    <div>
                      <span className="text-xs font-bold text-purple-300">Ativar Modo Privado Permanente</span>
                      <p className="text-[11px] text-neutral-400">Mantém isolamento de dados contínuo</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enablePrivateMode}
                      onChange={(e) => onUpdateSettings({ enablePrivateMode: e.target.checked })}
                      className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* 4. Cloud Sync */}
            {activeTab === 'sync' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-neutral-100 mb-2">Sincronização Firebase Firestore</h3>
                  <p className="text-xs text-neutral-400 mb-4">
                    Suas abas abertas, links e vídeos favoritos com capa GIF são sincronizados instantaneamente na nuvem.
                  </p>

                  <div className="p-5 rounded-2xl bg-neutral-950 border border-neutral-800 flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="p-3 rounded-2xl bg-blue-600/20 border border-blue-500/30 text-blue-400">
                        <Cloud className="w-6 h-6" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-neutral-100">
                          {user ? user.displayName || user.email : 'Sessão Convidado Local'}
                        </p>
                        <p className="text-xs text-neutral-400 font-mono">
                          {user ? `Conta Google: ${user.email}` : 'Faça login com o Google para backup em nuvem'}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={handleAuth}
                      className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold shadow-lg transition-all ${
                        user
                          ? 'bg-red-600/20 text-red-400 border border-red-500/30 hover:bg-red-600 hover:text-white'
                          : 'bg-blue-600 hover:bg-blue-500 text-white'
                      }`}
                    >
                      {user ? <LogOut className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
                      <span>{user ? 'Desconectar Conta' : 'Conectar com Google'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 5. Backup & Data */}
            {activeTab === 'backup' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-neutral-100 mb-2">Exportar e Importar Perfil</h3>
                  <p className="text-xs text-neutral-400 mb-4">
                    Gere uma cópia completa de todos os seus favoritos de vídeo (com frames GIF), links, abas e histórico.
                  </p>

                  <div className="flex gap-3">
                    <button
                      onClick={onExportBackup}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      <span>Exportar Arquivo JSON</span>
                    </button>
                  </div>
                </div>

                <div className="border-t border-neutral-800 pt-6">
                  <h3 className="text-sm font-bold text-neutral-100 mb-2">Restaurar de JSON</h3>
                  <form onSubmit={handleImportSubmit} className="space-y-3">
                    <textarea
                      value={importText}
                      onChange={(e) => setImportText(e.target.value)}
                      placeholder="Cole aqui o conteúdo JSON do backup exportado..."
                      rows={3}
                      className="w-full bg-neutral-950 border border-neutral-700 rounded-xl p-3 text-xs text-neutral-100 placeholder-neutral-500 focus:outline-none focus:border-blue-500 font-mono"
                    />
                    <div className="flex items-center justify-between">
                      {savedSuccess && <span className="text-xs text-emerald-400 font-semibold">✓ Importação efetuada!</span>}
                      <button
                        type="submit"
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md ml-auto"
                      >
                        Restaurar Perfil
                      </button>
                    </div>
                  </form>
                </div>

                <div className="border-t border-neutral-800 pt-6">
                  <h3 className="text-sm font-bold text-red-400 mb-2">Zona de Limpeza Total</h3>
                  <p className="text-xs text-neutral-400 mb-3">Redefine todo o navegador para as configurações originais de fábrica.</p>
                  <button
                    onClick={() => {
                      if (confirm('Atenção: isso apagará todo o histórico, abas e favoritos locais. Deseja continuar?')) {
                        onClearAllData();
                      }
                    }}
                    className="flex items-center gap-2 px-4 py-2 bg-red-950 border border-red-800 text-red-400 hover:bg-red-900 rounded-xl text-xs font-semibold transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Apagar Todos os Dados</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
