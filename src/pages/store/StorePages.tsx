// FILE: src/pages/store/StorePages.tsx
import React from 'react';
import { StoreContextGuard } from '@/components/commerce/StoreContextGuard';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { StoreAnalyticsView } from './StoreAnalyticsView';
import { StoreCatalogProposalView } from './StoreCatalogProposalView';
import {
  StoreCriticalStockView,
  StorePayoutsView,
  StoreProfileSettingsView,
} from './StoreFinanceCriticalSettingsView';
import { StoreInventoryView } from './StoreInventoryView';
import { StoreOrdersFulfillmentView } from './StoreOrdersFulfillmentView';
import {
  StoreCampaignsView,
  StoreCouponsView,
  StoreReturnsView,
} from './StoreReturnsCouponsView';

export const StoreInventoryPage: React.FC<PageComponentProps> = () => (
  <StoreContextGuard>
    <StoreInventoryView />
  </StoreContextGuard>
);

export const StoreCatalogProposalPage: React.FC<PageComponentProps> = () => (
  <StoreContextGuard>
    <StoreCatalogProposalView />
  </StoreContextGuard>
);

export const StoreAnalyticsPage: React.FC<PageComponentProps> = () => (
  <StoreContextGuard>
    <StoreAnalyticsView />
  </StoreContextGuard>
);

export const StoreOrdersPage: React.FC<PageComponentProps> = () => (
  <StoreContextGuard>
    <StoreOrdersFulfillmentView mode="orders" />
  </StoreContextGuard>
);

export const StoreShippingPage: React.FC<PageComponentProps> = () => (
  <StoreContextGuard>
    <StoreOrdersFulfillmentView mode="shipping" />
  </StoreContextGuard>
);

export const StoreReturnsPage: React.FC<PageComponentProps> = () => (
  <StoreContextGuard>
    <StoreReturnsView />
  </StoreContextGuard>
);

export const StoreCouponsPage: React.FC<PageComponentProps> = () => (
  <StoreContextGuard>
    <StoreCouponsView />
  </StoreContextGuard>
);

export const StoreCampaignsPage: React.FC<PageComponentProps> = () => (
  <StoreContextGuard>
    <StoreCampaignsView />
  </StoreContextGuard>
);

export const StorePayoutsPage: React.FC<PageComponentProps> = () => (
  <StoreContextGuard>
    <StorePayoutsView />
  </StoreContextGuard>
);

export const StoreCriticalStockPage: React.FC<PageComponentProps> = () => (
  <StoreContextGuard>
    <StoreCriticalStockView />
  </StoreContextGuard>
);

export const StoreProfileSettingsPage: React.FC<PageComponentProps> = () => (
  <StoreContextGuard>
    <StoreProfileSettingsView />
  </StoreContextGuard>
);
