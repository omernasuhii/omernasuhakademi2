// FILE: src/pages/admin/media/MarketingAssetModal.tsx
import { useEffect, useState } from 'react';
import {
  Button,
  Input,
  Modal,
  Select,
  Tabs,
  Textarea,
  toast,
} from '@/components/ui';
import {
  mediaI18nMarketingService,
  type MarketingAssetType,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  MarketingAssetDoc,
  MarketingImageRecipe,
  StoryboardScene,
} from '@/lib/types/domains/ai-crm-media';
import {
  ImageRecipesEditor,
  StoryboardEditor,
} from './MarketingAssetEditors';

interface MarketingAssetModalProps {
  open: boolean;
  editingAsset: MarketingAssetDoc | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

type StudioSubTab = 'copy' | 'recipes' | 'storyboard';

export function MarketingAssetModal({
  open,
  editingAsset,
  onClose,
  onSaved,
}: MarketingAssetModalProps) {
  const { t } = useI18nStore();
  const [subTab, setSubTab] = useState<StudioSubTab>('copy');
  const [title, setTitle] = useState('');
  const [assetType, setAssetType] =
    useState<MarketingAssetType>('instagram_post');
  const [headline, setHeadline] = useState('');
  const [subheadline, setSubheadline] = useState('');
  const [primaryText, setPrimaryText] = useState('');
  const [callToAction, setCallToAction] = useState('');
  const [hashtagsRaw, setHashtagsRaw] = useState('');
  const [imageRecipes, setImageRecipes] = useState<MarketingImageRecipe[]>([]);
  const [storyboardScenes, setStoryboardScenes] = useState<StoryboardScene[]>(
    []
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSubTab('copy');
    if (editingAsset) {
      setTitle(editingAsset.title);
      setAssetType(
        (editingAsset.assetType as MarketingAssetType) || 'instagram_post'
      );
      setHeadline(editingAsset.copyPack.headline ?? '');
      setSubheadline(editingAsset.copyPack.subheadline ?? '');
      setPrimaryText(editingAsset.copyPack.primaryText ?? '');
      setCallToAction(editingAsset.copyPack.callToAction ?? '');
      setHashtagsRaw((editingAsset.copyPack.hashtags ?? []).join(', '));
      setImageRecipes(
        editingAsset.imageRecipes.length > 0 ? editingAsset.imageRecipes : []
      );
      setStoryboardScenes(
        editingAsset.storyboardScenes.length > 0
          ? editingAsset.storyboardScenes
          : []
      );
    } else {
      setTitle('');
      setAssetType('instagram_post');
      setHeadline('');
      setSubheadline('');
      setPrimaryText('');
      setCallToAction('');
      setHashtagsRaw('');
      setImageRecipes([
        {
          id: 'recipe_1',
          aspectRatio: '1:1',
          prompt: '',
          generatedAssetUrl: null,
        },
      ]);
      setStoryboardScenes([
        {
          sceneOrder: 1,
          durationSeconds: 5,
          visualDescription: '',
          voiceoverText: '',
          onScreenCaption: '',
        },
      ]);
    }
  }, [open, editingAsset]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await mediaI18nMarketingService.upsertMarketingAsset({
        id: editingAsset?.id,
        orgId: editingAsset?.orgId ?? null,
        assetType,
        title,
        copyPack: {
          headline,
          subheadline,
          primaryText,
          callToAction,
          hashtags: hashtagsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        },
        imageRecipes,
        storyboardScenes,
      });
      toast.success(t('adminMedia.marketingSavedToast'));
      await onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.unknown_error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        editingAsset
          ? t('adminMedia.marketingEditTitle')
          : t('adminMedia.marketingCreateTitle')
      }
      description={t('adminMedia.marketingModalDesc')}
      size="xl"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void handleSave()}
            loading={saving}
          >
            {t('common.save')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input
            label={t('adminMedia.fieldCampaignTitle')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('adminMedia.fieldCampaignTitlePlaceholder')}
          />
          <Select
            label={t('adminMedia.fieldAssetType')}
            value={assetType}
            onChange={(e) => setAssetType(e.target.value as MarketingAssetType)}
            options={[
              {
                value: 'instagram_post',
                label: t('adminMedia.typeInstagramPost'),
              },
              { value: 'reels_script', label: t('adminMedia.typeReelsScript') },
              { value: 'story_pack', label: t('adminMedia.typeStoryPack') },
              {
                value: 'campaign_brief',
                label: t('adminMedia.typeCampaignBrief'),
              },
              { value: 'ad_banner', label: t('adminMedia.typeAdBanner') },
            ]}
          />
        </div>

        <Tabs<StudioSubTab>
          activeKey={subTab}
          onChange={setSubTab}
          items={[
            { key: 'copy', label: t('adminMedia.subtabCopyPack') },
            {
              key: 'recipes',
              label: t('adminMedia.subtabImageRecipes'),
              badgeCount: imageRecipes.length,
            },
            {
              key: 'storyboard',
              label: t('adminMedia.subtabStoryboard'),
              badgeCount: storyboardScenes.length,
            },
          ]}
        />

        {subTab === 'copy' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input
                label={t('adminMedia.fieldHeadline')}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
              />
              <Input
                label={t('adminMedia.fieldSubheadline')}
                value={subheadline}
                onChange={(e) => setSubheadline(e.target.value)}
              />
            </div>
            <Textarea
              label={t('adminMedia.fieldPrimaryText')}
              rows={4}
              value={primaryText}
              onChange={(e) => setPrimaryText(e.target.value)}
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input
                label={t('adminMedia.fieldCtaText')}
                value={callToAction}
                onChange={(e) => setCallToAction(e.target.value)}
              />
              <Input
                label={t('adminMedia.fieldHashtags')}
                value={hashtagsRaw}
                onChange={(e) => setHashtagsRaw(e.target.value)}
                placeholder="#yks2026, #kocluk, #basari"
              />
            </div>
          </div>
        )}

        {subTab === 'recipes' && (
          <ImageRecipesEditor
            recipes={imageRecipes}
            onChange={setImageRecipes}
          />
        )}

        {subTab === 'storyboard' && (
          <StoryboardEditor
            scenes={storyboardScenes}
            onChange={setStoryboardScenes}
          />
        )}
      </div>
    </Modal>
  );
}
