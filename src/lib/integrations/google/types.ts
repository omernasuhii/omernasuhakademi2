export type GoogleIntegrationId =
  | 'calendar'
  | 'meet'
  | 'tasks'
  | 'sheets'
  | 'gmail'
  | 'contacts'
  | 'maps'
  | 'drive'
  | 'picker'
  | 'forms'
  | 'chat'
  | 'docs'
  | 'slides'
  | 'keep'
  | 'classroom';

export type IntegrationTier = 'on_demand' | 'dormant';

export interface WorkspaceItem {
  id: string;
  title: string;
  subtitle?: string;
  url?: string;
  meta?: string;
}

export interface GoogleIntegrationDefinition<TModule = unknown> {
  readonly id: GoogleIntegrationId;
  readonly label: string;
  readonly tier: IntegrationTier;
  readonly targetPhase: string;
  readonly description: string;
  readonly requiredScopes: readonly string[];
  readonly enabledByDefault: false;
  readonly loader: () => Promise<TModule>;
}
