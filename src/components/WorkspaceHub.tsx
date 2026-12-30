import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BookmarkPlus,
  Calendar,
  ExternalLink,
  FolderOpen,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  BookmarkRecord,
  BookmarkSource,
  createBookmark,
  createIntegrationLog,
  IntegrationLogRecord,
  removeBookmark,
  subscribeUserBookmarks,
  subscribeUserLogs,
} from '@/lib/infra/firebase';
import {
  GOOGLE_INTEGRATION_LIST,
  GOOGLE_INTEGRATION_REGISTRY,
  GoogleIntegrationId,
  hasGrantedGoogleScopes,
  isDormantIntegrationActivated,
  loadGoogleIntegration,
  requestIncrementalGoogleScopes,
  setDormantIntegrationActivated,
  WorkspaceItem,
} from '@/lib/integrations/google';
import { getCloudFunctionHttpUrl } from '@/lib/services/functions-client.service';
import { ConfirmDialog } from './ConfirmDialog';

const LazyMapsPanel = lazy(() =>
  loadGoogleIntegration('maps').then((mod) => ({ default: mod.MapsPanel }))
);

type MainTab = 'workspace' | 'maps' | 'firestore' | 'oauth';
type WorkspaceServiceId = Exclude<GoogleIntegrationId, 'maps'>;

interface WorkspaceHubProps {
  firebaseUser: User | null;
  localUsername: string | null;
  accessToken: string | null;
  manualOAuthConnected: boolean;
  onAccessTokenChange: (token: string | null) => void;
  onManualOAuthConnect: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export function WorkspaceHub({
  firebaseUser,
  localUsername,
  accessToken,
  manualOAuthConnected,
  onAccessTokenChange,
  onManualOAuthConnect,
  onLogout,
}: WorkspaceHubProps) {
  const [activeTab, setActiveTab] = useState<MainTab>('workspace');
  const [activeService, setActiveService] = useState<WorkspaceServiceId>('drive');
  const [items, setItems] = useState<WorkspaceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [authorizingScope, setAuthorizingScope] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionText, setActionText] = useState('');
  const [dormantVersion, setDormantVersion] = useState(0);

  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [logs, setLogs] = useState<IntegrationLogRecord[]>([]);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    run: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const workspaceEntries = useMemo(
    () => GOOGLE_INTEGRATION_LIST.filter((entry) => entry.id !== 'maps'),
    []
  );

  const activeEntry = GOOGLE_INTEGRATION_REGISTRY[activeService];
  const isDormantLocked =
    activeEntry.tier === 'dormant' && !isDormantIntegrationActivated(activeService);
  const needsIncrementalScope =
    !isDormantLocked && !hasGrantedGoogleScopes(activeEntry.requiredScopes);

  useEffect(() => {
    if (!firebaseUser?.uid || !firebaseUser.emailVerified) {
      setBookmarks([]);
      setLogs([]);
      return;
    }

    const unsubBookmarks = subscribeUserBookmarks(
      firebaseUser.uid,
      (data) => setBookmarks(data),
      (err) => setFirestoreError(err.message)
    );

    const unsubLogs = subscribeUserLogs(
      firebaseUser.uid,
      (data) => setLogs(data),
      (err) => setFirestoreError(err.message)
    );

    return () => {
      unsubBookmarks();
      unsubLogs();
    };
  }, [firebaseUser?.uid, firebaseUser?.emailVerified]);

  const logActivity = async (integration: string, action: string) => {
    if (!firebaseUser?.uid || !firebaseUser.emailVerified) return;
    try {
      await createIntegrationLog(firebaseUser.uid, integration, action);
    } catch {
      // Non-fatal UI log
    }
  };

  const loadServiceData = async (
    svc: WorkspaceServiceId,
    tokenOverride?: string | null
  ) => {
    setActiveService(svc);
    setErrorMsg(null);
    setItems([]);

    const entry = GOOGLE_INTEGRATION_REGISTRY[svc];
    if (entry.tier === 'dormant' && !isDormantIntegrationActivated(svc)) {
      return;
    }

    const effectiveToken = tokenOverride ?? accessToken;
    if (!effectiveToken || !hasGrantedGoogleScopes(entry.requiredScopes)) {
      return;
    }

    if (svc === 'picker') {
      return;
    }

    setLoading(true);
    try {
      let result: WorkspaceItem[] = [];
      switch (svc) {
        case 'drive': {
          const mod = await loadGoogleIntegration('drive');
          result = await mod.listDriveFiles(effectiveToken);
          break;
        }
        case 'sheets': {
          const mod = await loadGoogleIntegration('sheets');
          result = await mod.listSheetsWithSummary(effectiveToken);
          break;
        }
        case 'docs': {
          const mod = await loadGoogleIntegration('docs');
          result = await mod.listDocsWithSummary(effectiveToken);
          break;
        }
        case 'slides': {
          const mod = await loadGoogleIntegration('slides');
          result = await mod.listSlidesWithSummary(effectiveToken);
          break;
        }
        case 'forms': {
          const mod = await loadGoogleIntegration('forms');
          result = await mod.listFormsWithSummary(effectiveToken);
          break;
        }
        case 'gmail': {
          const mod = await loadGoogleIntegration('gmail');
          result = await mod.listGmailMessages(effectiveToken);
          break;
        }
        case 'calendar': {
          const mod = await loadGoogleIntegration('calendar');
          result = await mod.listCalendarEvents(effectiveToken);
          break;
        }
        case 'tasks': {
          const mod = await loadGoogleIntegration('tasks');
          result = await mod.listTasks(effectiveToken);
          break;
        }
        case 'chat': {
          const mod = await loadGoogleIntegration('chat');
          result = await mod.listChatSpaces(effectiveToken);
          break;
        }
        case 'meet': {
          const mod = await loadGoogleIntegration('meet');
          result = await mod.listMeetRecords(effectiveToken);
          break;
        }
        case 'contacts': {
          const mod = await loadGoogleIntegration('contacts');
          result = await mod.listContacts(effectiveToken);
          break;
        }
        case 'classroom': {
          const mod = await loadGoogleIntegration('classroom');
          result = await mod.listClassroomCourses(effectiveToken);
          break;
        }
        case 'keep': {
          const mod = await loadGoogleIntegration('keep');
          result = await mod.listKeepNotes(effectiveToken).catch(() => []);
          break;
        }
      }

      setItems(result);
      await logActivity(svc, `${svc} verileri listelendi (${result.length} kayıt)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Veri alınamadı.';
      if (svc === 'chat' && msg.toLowerCase().includes('not found')) {
        setErrorMsg(
          'Google Chat uygulaması henüz Google Cloud Console üzerinde yapılandırılmamış. Chat API > Configuration sayfasından uygulama bilgilerini tamamlayın (ayrıca kurumsal Google Workspace hesabı gerekir).'
        );
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGrantIncrementalScope = async () => {
    setAuthorizingScope(true);
    setErrorMsg(null);
    try {
      const result = await requestIncrementalGoogleScopes(activeEntry.requiredScopes);
      onAccessTokenChange(result.accessToken);
      await logActivity(
        activeService,
        `${activeEntry.label} için incremental OAuth izni verildi`
      );
      await loadServiceData(activeService, result.accessToken);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'İsteğe bağlı OAuth izni alınamadı.'
      );
    } finally {
      setAuthorizingScope(false);
    }
  };

  const handleActivateDormant = () => {
    setDormantIntegrationActivated(activeService, true);
    setDormantVersion((v) => v + 1);
  };

  const handleOpenPicker = async () => {
    if (!accessToken) return;
    setErrorMsg(null);
    try {
      const mod = await loadGoogleIntegration('picker');
      await mod.openGooglePicker(accessToken, (picked) => {
        setItems((prev) => [picked, ...prev]);
        void logActivity('picker', `Google Picker ile seçildi: ${picked.title}`);
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Picker açılamadı.');
    }
  };

  const handleCreateMutationWithConfirm = () => {
    if (!accessToken || !actionText.trim()) return;
    const text = actionText.trim();

    if (activeService === 'calendar') {
      setPendingConfirm({
        title: 'Takvim Etkinliği Oluştur',
        description: `"${text}" başlıklı yeni bir Google Calendar etkinliği 1 saat sonrası için oluşturulacak. Onaylıyor musunuz?`,
        confirmLabel: 'Etkinlik Oluştur',
        run: async () => {
          const mod = await loadGoogleIntegration('calendar');
          const created = await mod.createCalendarEvent(accessToken, text);
          setItems((prev) => [created, ...prev]);
          setActionText('');
          await logActivity('calendar', `Etkinlik oluşturuldu: ${text}`);
        },
      });
    } else if (activeService === 'tasks') {
      setPendingConfirm({
        title: 'Görev Oluştur',
        description: `"${text}" adlı yeni görev varsayılan Google Tasks listenize eklenecek. Onaylıyor musunuz?`,
        confirmLabel: 'Görev Ekle',
        run: async () => {
          const mod = await loadGoogleIntegration('tasks');
          const created = await mod.createTask(accessToken, text);
          setItems((prev) => [created, ...prev]);
          setActionText('');
          await logActivity('tasks', `Görev eklendi: ${text}`);
        },
      });
    }
  };

  const handleSaveToFirestore = async (
    source: BookmarkSource,
    item: { id: string; title: string; url?: string }
  ) => {
    if (!firebaseUser?.uid) return;
    await createBookmark(firebaseUser.uid, {
      title: item.title,
      source,
      externalId: item.id,
      url: item.url,
    });
    await logActivity('firestore', `Yer imi kaydedildi: ${item.title}`);
    setActiveTab('firestore');
  };

  const displayName =
    firebaseUser?.displayName || firebaseUser?.email || localUsername || 'Kullanıcı';

  const callbackUrl = getCloudFunctionHttpUrl('handleManualOAuthCallback');

  return (
    <div className="min-h-screen w-full bg-[#f4f5f7] text-slate-900" data-dormant-ver={dormantVersion}>
      <header className="bg-white border-b border-slate-200 px-6 py-3.5">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-6">
          <span className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Giriş Paneli
          </span>

          <nav className="flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('workspace')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeTab === 'workspace'
                  ? 'text-slate-900 border-b-2 border-slate-900'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Google Workspace
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('maps')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeTab === 'maps'
                  ? 'text-slate-900 border-b-2 border-slate-900'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Google Maps
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('firestore')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeTab === 'firestore'
                  ? 'text-slate-900 border-b-2 border-slate-900'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Firestore
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('oauth')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeTab === 'oauth'
                  ? 'text-slate-900 border-b-2 border-slate-900'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Manuel OAuth
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-slate-600 max-w-[160px] truncate hidden sm:inline">
              {displayName}
            </span>
            <button
              type="button"
              onClick={() => void onLogout()}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Çıkış Yap</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8">
        {activeTab === 'workspace' && (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            <aside className="bg-white border border-slate-200 rounded-2xl p-3 space-y-1 h-fit">
              <h2 className="text-xs font-semibold text-slate-500 px-3 py-2">
                İzole Workspace Servisleri
              </h2>
              {workspaceEntries.map((svc) => (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => void loadServiceData(svc.id as WorkspaceServiceId)}
                  className={`w-full text-left px-3 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                    activeService === svc.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="truncate">{svc.label}</span>
                  <span
                    className={`text-[10px] shrink-0 ${
                      activeService === svc.id ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {svc.tier === 'dormant' ? 'Pasif' : svc.targetPhase}
                  </span>
                </button>
              ))}
            </aside>

            <section className="lg:col-span-3 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h1 className="text-xl font-semibold text-slate-900">
                    {activeEntry.label}
                  </h1>
                  <p className="text-sm text-slate-500">{activeEntry.description}</p>
                </div>

                {!isDormantLocked &&
                  !needsIncrementalScope &&
                  activeService !== 'picker' &&
                  activeService !== 'keep' && (
                    <button
                      type="button"
                      onClick={() => void loadServiceData(activeService)}
                      disabled={loading}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Yenile</span>
                    </button>
                  )}
              </div>

              {isDormantLocked ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-6 space-y-4">
                  <div className="flex items-start gap-3">
                    <Lock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <h2 className="text-base font-semibold text-amber-950">
                        Pasif (Dormant) Entegrasyon
                      </h2>
                      <p className="text-sm text-amber-900 leading-relaxed">
                        {activeEntry.label} çekirdek akışta devre dışıdır ve açılış paketine
                        dahil edilmez. Yalnızca açıkça etkinleştirildiğinde dinamik olarak
                        yüklenir.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleActivateDormant}
                    className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>Modülü Etkinleştir ve Yükle</span>
                  </button>
                </div>
              ) : needsIncrementalScope ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 space-y-4">
                  <div className="space-y-1.5">
                    <h2 className="text-base font-semibold text-slate-900">
                      İsteğe Bağlı Yetkilendirme Gerekli (Incremental OAuth)
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Giriş sırasında yalnızca temel kimlik kapsamı (openid, email, profile)
                      alındı. {activeEntry.label} servisini kullanmak için yalnızca ilgili yetki
                      kapsamını talep edin.
                    </p>
                    <p className="text-xs font-mono text-slate-500 break-all pt-1">
                      Kapsamlar: {activeEntry.requiredScopes.join(', ')}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={authorizingScope}
                    onClick={() => void handleGrantIncrementalScope()}
                    className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {authorizingScope
                        ? 'Yetki İsteniyor...'
                        : `${activeEntry.label} Bağla (Incremental OAuth)`}
                    </span>
                  </button>
                </div>
              ) : (
                <>
                  {activeService === 'keep' && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950 space-y-1.5">
                      <p className="font-semibold">Kurumsal Google Workspace Gereksinimi</p>
                      <p className="text-slate-700 leading-relaxed">
                        Google Keep API yalnızca kurumsal Google Workspace yöneticileri ve alan
                        adı geneli delegasyona sahip hizmet hesapları tarafından kullanılabilir.
                      </p>
                    </div>
                  )}

                  {activeService === 'picker' && (
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <p className="text-sm text-slate-600">
                        Drive dosyalarınızı güvenli seçici penceresiyle seçin.
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleOpenPicker()}
                        className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <FolderOpen className="h-4 w-4" aria-hidden="true" />
                        <span>Google Picker Aç</span>
                      </button>
                    </div>
                  )}

                  {(activeService === 'calendar' || activeService === 'tasks') && (
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="text"
                        value={actionText}
                        onChange={(e) => setActionText(e.target.value)}
                        placeholder={
                          activeService === 'calendar'
                            ? 'Yeni etkinlik başlığı...'
                            : 'Yeni görev başlığı...'
                        }
                        className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-slate-900"
                      />
                      <button
                        type="button"
                        disabled={!actionText.trim()}
                        onClick={handleCreateMutationWithConfirm}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {activeService === 'calendar' ? (
                          <Calendar className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>
                          {activeService === 'calendar' ? 'Etkinlik Ekle' : 'Görev Ekle'}
                        </span>
                      </button>
                    </div>
                  )}

                  {errorMsg && (
                    <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  {loading ? (
                    <div className="py-10 text-center text-sm text-slate-500">
                      Adaptör yükleniyor ve veriler alınıyor...
                    </div>
                  ) : items.length === 0 ? (
                    <div className="py-10 text-center text-sm text-slate-500">
                      Bu servis için görüntülenecek kayıt bulunamadı veya Yenile butonuna tıklayın.
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                      {items.map((item) => (
                        <li
                          key={item.id}
                          className="p-4 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {item.title}
                            </p>
                            {(item.subtitle || item.meta) && (
                              <p className="text-xs text-slate-500 truncate">
                                {[item.subtitle, item.meta].filter(Boolean).join(' · ')}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {firebaseUser?.emailVerified && activeService !== 'picker' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleSaveToFirestore(
                                    activeService as BookmarkSource,
                                    item
                                  )
                                }
                                title="Firestore'a Kaydet"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                              >
                                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Kaydet</span>
                              </button>
                            )}
                            {item.url && (
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                              >
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Aç</span>
                              </a>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          </div>
        )}

        {activeTab === 'maps' && (
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="border-b border-slate-100 pb-4">
              <h1 className="text-xl font-semibold text-slate-900">Google Maps Platform</h1>
              <p className="text-sm text-slate-500">
                Etkileşimli harita, modern Places araması ve işaretçi yönetimi (Lazy-load)
              </p>
            </div>
            <Suspense
              fallback={
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-500">
                  Harita modülü yükleniyor...
                </div>
              }
            >
              <LazyMapsPanel
                onSavePlace={
                  firebaseUser?.emailVerified
                    ? (place) => {
                        void handleSaveToFirestore('maps', {
                          id: place.id,
                          title: place.name,
                          url: `https://www.google.com/maps/search/?api=1&query=${place.location.lat},${place.location.lng}`,
                        });
                      }
                    : undefined
                }
              />
            </Suspense>
          </section>
        )}

        {activeTab === 'firestore' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h1 className="text-lg font-semibold text-slate-900">
                  Kaydedilen Yer İmleri (Firestore)
                </h1>
                <p className="text-sm text-slate-500">
                  Workspace ve Maps içeriklerinden kalıcı Firestore kayıtları
                </p>
              </div>

              {firestoreError && (
                <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">
                  {firestoreError}
                </p>
              )}

              {!firebaseUser?.emailVerified ? (
                <p className="text-sm text-slate-600">
                  Firestore kayıtlarını görüntülemek ve yönetmek için Google hesabınızla giriş
                  yapın.
                </p>
              ) : bookmarks.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  Henüz kaydedilmiş yer imi yok. Workspace veya Maps sekmesinden kayıt
                  ekleyebilirsiniz.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {bookmarks.map((bm) => (
                    <li
                      key={bm.id}
                      className="p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{bm.title}</p>
                        <p className="text-xs text-slate-500">
                          {bm.source} · {bm.externalId}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {bm.url && (
                          <a
                            href={bm.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                            aria-label="Bağlantıyı aç"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({
                              title: 'Yer İmini Sil',
                              description: `"${bm.title}" kaydını Firestore'dan kalıcı olarak silmek istiyor musunuz?`,
                              confirmLabel: 'Sil',
                              destructive: true,
                              run: async () => {
                                await removeBookmark(firebaseUser.uid, bm.id);
                              },
                            })
                          }
                          className="p-2 rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 cursor-pointer"
                          aria-label="Kaydı sil"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-lg font-semibold text-slate-900">Entegrasyon Geçmişi</h2>
                <p className="text-sm text-slate-500">
                  Son gerçekleşen API ve veritabanı işlemleri
                </p>
              </div>
              {!firebaseUser?.emailVerified ? (
                <p className="text-sm text-slate-600">
                  İşlem geçmişini görmek için Google hesabınızla giriş yapın.
                </p>
              ) : logs.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">Henüz işlem kaydı yok.</p>
              ) : (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {logs.map((log) => (
                    <li key={log.id} className="p-3.5 space-y-0.5">
                      <p className="text-sm font-medium text-slate-900">{log.action}</p>
                      <p className="text-xs text-slate-500">{log.integration}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {activeTab === 'oauth' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h1 className="text-lg font-semibold text-slate-900">
                  Manuel OAuth (Self-Serve)
                </h1>
                <p className="text-sm text-slate-500">
                  Üçüncü parti OAuth sağlayıcıları için popup + postMessage akışı
                </p>
              </div>

              <div className="space-y-2 text-sm text-slate-600">
                <p>
                  Geri yönlendirme (Callback) adresi:{' '}
                  <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded break-all">
                    {callbackUrl}
                  </code>
                </p>
                <p>
                  Durum:{' '}
                  <span className="font-medium text-slate-900">
                    {manualOAuthConnected ? 'Bağlandı' : 'Bağlantı bekleniyor'}
                  </span>
                </p>
              </div>

              <button
                type="button"
                onClick={() => void onManualOAuthConnect()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                Manuel OAuth ile Bağlan
              </button>
            </section>

            <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-lg font-semibold text-slate-900">Altyapı & Kayıt Defteri</h2>
                <p className="text-sm text-slate-500">
                  İzole edilmiş Google entegrasyonları ve veri katmanı
                </p>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Google Workspace ve Maps modülleri yalnızca talep edildiğinde dinamik olarak
                yüklenir; veriler <strong>Firebase Firestore</strong> üzerinde saklanır.
              </p>
              <div className="flex items-center gap-2 text-xs text-slate-500 pt-1">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Bölge tercihi: europe-west2</span>
              </div>
            </section>
          </div>
        )}
      </main>

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        description={pendingConfirm?.description || ''}
        confirmLabel={pendingConfirm?.confirmLabel}
        destructive={pendingConfirm?.destructive}
        busy={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setPendingConfirm(null);
        }}
        onConfirm={() => {
          if (!pendingConfirm) return;
          setConfirmBusy(true);
          void pendingConfirm
            .run()
            .catch((err: unknown) => {
              setErrorMsg(err instanceof Error ? err.message : 'İşlem başarısız.');
            })
            .finally(() => {
              setConfirmBusy(false);
              setPendingConfirm(null);
            });
        }}
      />
    </div>
  );
}
