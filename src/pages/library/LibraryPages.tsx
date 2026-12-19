// FILE: src/pages/library/LibraryPages.tsx
import React, { useState } from 'react';
import { Armchair, Clock, LayoutDashboard, Library } from 'lucide-react';
import { Tabs } from '@/components/ui';
import { LibraryContextGuard } from '@/components/library/LibraryContextGuard';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { LibraryArchiveMembersStatsView } from './LibraryArchiveMembersStatsView';
import { LibraryCatalogBorrowsView } from './LibraryCatalogBorrowsView';
import { LibraryDesksZonesView } from './LibraryDesksZonesView';
import { LibraryOverviewView } from './LibraryOverviewView';
import { LibraryReservationsOpsView } from './LibraryReservationsOpsView';
import { LibrarySettingsLicenseView } from './LibrarySettingsLicenseView';
import { LibraryShiftsScheduleView } from './LibraryShiftsScheduleView';

/** 1. /kutuphane/katalog-envanter (Default Library Landing: Command Center Overview + Catalog) */
export const LibraryCatalogInventoryPage: React.FC<PageComponentProps> = ({
  onNavigate,
}) => {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<'overview' | 'catalog'>('overview');

  return (
    <LibraryContextGuard>
      <div className="space-y-5">
        <Tabs
          activeKey={activeTab}
          onChange={(k) => setActiveTab(k as 'overview' | 'catalog')}
          items={[
            {
              key: 'overview',
              label: t('libraryAdmin.tabs.overview'),
              icon: <LayoutDashboard className="h-4 w-4" />,
            },
            {
              key: 'catalog',
              label: t('libraryAdmin.tabs.catalogInventory'),
              icon: <Library className="h-4 w-4" />,
            },
          ]}
        />
        {activeTab === 'overview' ? (
          <LibraryOverviewView onNavigate={onNavigate} />
        ) : (
          <LibraryCatalogBorrowsView mode="catalog" />
        )}
      </div>
    </LibraryContextGuard>
  );
};

/** 2. /kutuphane/salon-koltuk-durumu (Desks/Zones Map + Shifts & Blocked Dates) */
export const LibrarySeatsStatusPage: React.FC<PageComponentProps> = () => {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<'desks' | 'shifts'>('desks');

  return (
    <LibraryContextGuard requiredModule="librarySeats">
      <div className="space-y-5">
        <Tabs
          activeKey={activeTab}
          onChange={(k) => setActiveTab(k as 'desks' | 'shifts')}
          items={[
            {
              key: 'desks',
              label: t('libraryAdmin.tabs.desksAndMap'),
              icon: <Armchair className="h-4 w-4" />,
            },
            {
              key: 'shifts',
              label: t('libraryAdmin.tabs.shiftsAndBlocked'),
              icon: <Clock className="h-4 w-4" />,
            },
          ]}
        />
        {activeTab === 'desks' ? (
          <LibraryDesksZonesView />
        ) : (
          <LibraryShiftsScheduleView />
        )}
      </div>
    </LibraryContextGuard>
  );
};

/** 3. /kutuphane/rezervasyonlar */
export const LibraryReservationsPage: React.FC<PageComponentProps> = () => (
  <LibraryContextGuard requiredModule="librarySeats">
    <LibraryReservationsOpsView />
  </LibraryContextGuard>
);

/** 4. /kutuphane/odunc-kitaplar */
export const LibraryBorrowsPage: React.FC<PageComponentProps> = () => (
  <LibraryContextGuard>
    <LibraryCatalogBorrowsView mode="borrows" />
  </LibraryContextGuard>
);

/** 5. /kutuphane/uyeler */
export const LibraryMembersPage: React.FC<PageComponentProps> = () => (
  <LibraryContextGuard>
    <LibraryArchiveMembersStatsView mode="members" />
  </LibraryContextGuard>
);

/** 6. /kutuphane/dijital-arsiv */
export const LibraryDigitalArchivePage: React.FC<PageComponentProps> = () => (
  <LibraryContextGuard>
    <LibraryArchiveMembersStatsView mode="digital_archive" />
  </LibraryContextGuard>
);

/** 7. /kutuphane/gecmis-sinav-arsivi */
export const LibraryPastExamsArchivePage: React.FC<PageComponentProps> = () => (
  <LibraryContextGuard>
    <LibraryArchiveMembersStatsView mode="past_exams" />
  </LibraryContextGuard>
);

/** 8. /kutuphane/istatistikler */
export const LibraryStatsPage: React.FC<PageComponentProps> = () => (
  <LibraryContextGuard>
    <LibraryArchiveMembersStatsView mode="stats" />
  </LibraryContextGuard>
);

/** 9. /kutuphane/geciken-kitaplar */
export const LibraryOverdueBooksPage: React.FC<PageComponentProps> = () => (
  <LibraryContextGuard>
    <LibraryCatalogBorrowsView mode="overdue" />
  </LibraryContextGuard>
);

/** 10. /kutuphane/barkod-yonetimi */
export const LibraryBarcodeManagementPage: React.FC<PageComponentProps> = () => (
  <LibraryContextGuard>
    <LibraryCatalogBorrowsView mode="barcodes" />
  </LibraryContextGuard>
);

/** 11. /kutuphane/profil-ayarlari */
export const LibraryProfileSettingsPage: React.FC<PageComponentProps> = () => (
  <LibraryContextGuard>
    <LibrarySettingsLicenseView />
  </LibraryContextGuard>
);
