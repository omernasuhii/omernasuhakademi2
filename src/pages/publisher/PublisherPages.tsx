// FILE: src/pages/publisher/PublisherPages.tsx
import React from 'react';
import { PublisherContextGuard } from '@/components/commerce/PublisherContextGuard';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { PublisherDraftsCatalogView } from './PublisherDraftsCatalogView';
import { PublisherEditorialPoolView } from './PublisherEditorialPoolView';
import { PublisherOverviewView } from './PublisherOverviewView';
import { PublisherQuestionStudioView } from './PublisherQuestionStudioView';
import {
  PublisherProfileSettingsView,
  PublisherRoyaltiesView,
} from './PublisherRoyaltiesSettingsView';

export const PublisherOverviewPage: React.FC<PageComponentProps> = ({
  onNavigate,
}) => (
  <PublisherContextGuard>
    <PublisherOverviewView onNavigate={onNavigate} />
  </PublisherContextGuard>
);

export const PublisherQuestionStudioPage: React.FC<PageComponentProps> = () => (
  <PublisherContextGuard>
    <PublisherQuestionStudioView />
  </PublisherContextGuard>
);

export const PublisherDraftsPage: React.FC<PageComponentProps> = () => (
  <PublisherContextGuard>
    <PublisherDraftsCatalogView />
  </PublisherContextGuard>
);

export const PublisherEditorialPoolPage: React.FC<PageComponentProps> = () => (
  <PublisherContextGuard>
    <PublisherEditorialPoolView />
  </PublisherContextGuard>
);

export const PublisherRoyaltiesPage: React.FC<PageComponentProps> = () => (
  <PublisherContextGuard>
    <PublisherRoyaltiesView />
  </PublisherContextGuard>
);

export const PublisherProfileSettingsPage: React.FC<PageComponentProps> = () => (
  <PublisherContextGuard>
    <PublisherProfileSettingsView />
  </PublisherContextGuard>
);
