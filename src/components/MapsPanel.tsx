import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { BookmarkPlus, MapPin, Search } from 'lucide-react';
import { env } from '@/lib/infra/env';
import { callGetGoogleMapsConfig } from '@/lib/services/functions-client.service';

export interface MapPlaceResult {
  id: string;
  name: string;
  address: string;
  location: { lat: number; lng: number };
}

interface MapsPanelProps {
  onSavePlace?: (place: MapPlaceResult) => void;
}

const DEFAULT_CENTER = { lat: 41.0082, lng: 28.9784 };

function InnerMapExplorer({ onSavePlace }: MapsPanelProps) {
  const placesLib = useMapsLibrary('places');
  const status = useApiLoadingStatus();
  const [queryText, setQueryText] = useState('İstanbul müzeler');
  const [places, setPlaces] = useState<MapPlaceResult[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [center, setCenter] = useState(DEFAULT_CENTER);
  const [searching, setSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedPlace = places.find((p) => p.id === selectedId) || null;

  const runSearch = useCallback(
    async (e?: FormEvent) => {
      if (e) e.preventDefault();
      if (!placesLib || !queryText.trim()) return;
      setSearching(true);
      setErrorMsg(null);
      try {
        const { places: found } = await placesLib.Place.searchByText({
          textQuery: queryText.trim(),
          fields: ['id', 'displayName', 'formattedAddress', 'location'],
          maxResultCount: 6,
        });

        interface PlacesTextResultItem {
          id?: string;
          displayName?: string;
          formattedAddress?: string;
          location?: { lat: () => number; lng: () => number };
        }

        const mapped: MapPlaceResult[] = ((found || []) as PlacesTextResultItem[])
          .filter(
            (
              p
            ): p is PlacesTextResultItem & {
              location: { lat: () => number; lng: () => number };
            } => Boolean(p.location)
          )
          .map((p) => ({
            id: p.id || String(Math.random()),
            name: p.displayName || 'Konum',
            address: p.formattedAddress || '',
            location: {
              lat: p.location.lat(),
              lng: p.location.lng(),
            },
          }));

        setPlaces(mapped);
        if (mapped[0]) {
          setCenter(mapped[0].location);
          setSelectedId(mapped[0].id);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Mekan araması şu anda yapılamadı.'
        );
      } finally {
        setSearching(false);
      }
    },
    [placesLib, queryText]
  );

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        Google Maps yüklenemedi. API anahtarı yetkilerini veya kısıtlamalarını kontrol edin.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <form onSubmit={(e) => void runSearch(e)} className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Şehir, mekan veya adres ara..."
            className="w-full min-h-[42px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
          />
        </div>
        <button
          type="submit"
          disabled={!placesLib || searching}
          className="min-h-[42px] px-5 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {searching ? 'Aranıyor...' : 'Yer Ara'}
        </button>
      </form>

      {errorMsg && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {errorMsg}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 h-[380px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
          <GoogleMap
            defaultCenter={DEFAULT_CENTER}
            center={center}
            defaultZoom={12}
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            gestureHandling="greedy"
            style={{ width: '100%', height: '100%' }}
          >
            {places.map((place) => (
              <AdvancedMarker
                key={place.id}
                position={place.location}
                onClick={() => setSelectedId(place.id)}
              >
                <Pin background="#0f172a" glyphColor="#ffffff" borderColor="#0f172a" />
              </AdvancedMarker>
            ))}

            {selectedPlace && (
              <InfoWindow
                position={selectedPlace.location}
                onCloseClick={() => setSelectedId(null)}
              >
                <div className="p-1 max-w-[220px] space-y-1">
                  <p className="text-sm font-semibold text-slate-900">{selectedPlace.name}</p>
                  {selectedPlace.address && (
                    <p className="text-xs text-slate-600">{selectedPlace.address}</p>
                  )}
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
        </div>

        <div className="border border-slate-200 rounded-xl bg-white p-3 space-y-2 max-h-[380px] overflow-y-auto">
          <h3 className="text-xs font-semibold text-slate-500 px-1">Arama Sonuçları</h3>
          {places.length === 0 ? (
            <p className="text-xs text-slate-500 px-1 py-6 text-center">
              Haritada görüntülemek için yukarıdan bir mekan arayın.
            </p>
          ) : (
            places.map((place) => (
              <div
                key={place.id}
                className={`p-2.5 rounded-lg border transition-colors ${
                  selectedId === place.id
                    ? 'border-slate-900 bg-slate-50'
                    : 'border-slate-100 hover:border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(place.id);
                    setCenter(place.location);
                  }}
                  className="w-full text-left space-y-0.5 cursor-pointer"
                >
                  <div className="flex items-start gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-slate-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="text-sm font-medium text-slate-900">{place.name}</span>
                  </div>
                  {place.address && (
                    <p className="text-xs text-slate-500 pl-5 line-clamp-2">{place.address}</p>
                  )}
                </button>
                {onSavePlace && (
                  <div className="pt-2 pl-5">
                    <button
                      type="button"
                      onClick={() => onSavePlace(place)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Firestore'a Kaydet</span>
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function MapsPanel({ onSavePlace }: MapsPanelProps) {
  const [apiKey, setApiKey] = useState<string>(env.googleMapsApiKey);
  const [loadingConfig, setLoadingConfig] = useState(!env.googleMapsApiKey);

  useEffect(() => {
    if (apiKey) return;
    let cancelled = false;
    callGetGoogleMapsConfig()
      .then((data) => {
        if (!cancelled && data.apiKey) {
          setApiKey(data.apiKey);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingConfig(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiKey]);

  if (loadingConfig) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Google Maps yapılandırması yükleniyor...
      </div>
    );
  }

  if (!apiKey) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">Google Maps Platform Hazır</h3>
        <p className="text-sm text-slate-600 leading-relaxed">
          Haritayı etkileşimli görüntülemek için ortam değişkenlerine{' '}
          <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
            VITE_GOOGLE_MAPS_API_KEY
          </code>{' '}
          veya{' '}
          <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
            GOOGLE_MAPS_API_KEY
          </code>{' '}
          ekleyin.
        </p>
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} language="tr" region="TR">
      <InnerMapExplorer onSavePlace={onSavePlace} />
    </APIProvider>
  );
}
