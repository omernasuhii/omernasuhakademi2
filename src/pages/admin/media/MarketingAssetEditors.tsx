// FILE: src/pages/admin/media/MarketingAssetEditors.tsx
import { Plus, Trash2 } from 'lucide-react';
import { Button, Input, Select, Textarea } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  MarketingImageRecipe,
  StoryboardScene,
} from '@/lib/types/domains/ai-crm-media';

interface ImageRecipesEditorProps {
  recipes: MarketingImageRecipe[];
  onChange: (next: MarketingImageRecipe[]) => void;
}

export function ImageRecipesEditor({
  recipes,
  onChange,
}: ImageRecipesEditorProps) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-3">
      {recipes.map((recipe, idx) => (
        <div
          key={recipe.id}
          className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-40">
              <Select
                label={t('adminMedia.fieldAspectRatio')}
                value={recipe.aspectRatio}
                onChange={(e) =>
                  onChange(
                    recipes.map((item, i) =>
                      i === idx
                        ? { ...item, aspectRatio: e.target.value }
                        : item
                    )
                  )
                }
                options={[
                  { value: '1:1', label: '1:1 (Kare)' },
                  { value: '9:16', label: '9:16 (Dikey Story)' },
                  { value: '16:9', label: '16:9 (Yatay Banner)' },
                  { value: '4:5', label: '4:5 (Instagram)' },
                ]}
              />
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onChange(recipes.filter((_, i) => i !== idx))}
              leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {t('common.delete')}
            </Button>
          </div>
          <Textarea
            label={t('adminMedia.fieldImagePrompt')}
            rows={2}
            value={recipe.prompt}
            onChange={(e) =>
              onChange(
                recipes.map((item, i) =>
                  i === idx ? { ...item, prompt: e.target.value } : item
                )
              )
            }
          />
          <Input
            label={t('adminMedia.fieldGeneratedAssetUrl')}
            value={recipe.generatedAssetUrl ?? ''}
            onChange={(e) =>
              onChange(
                recipes.map((item, i) =>
                  i === idx
                    ? { ...item, generatedAssetUrl: e.target.value || null }
                    : item
                )
              )
            }
            placeholder="https://..."
          />
        </div>
      ))}
      <Button
        variant="secondary"
        onClick={() =>
          onChange([
            ...recipes,
            {
              id: `recipe_${recipes.length + 1}`,
              aspectRatio: '1:1',
              prompt: '',
              generatedAssetUrl: null,
            },
          ])
        }
        leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
      >
        {t('adminMedia.addRecipeCta')}
      </Button>
    </div>
  );
}

interface StoryboardEditorProps {
  scenes: StoryboardScene[];
  onChange: (next: StoryboardScene[]) => void;
}

export function StoryboardEditor({ scenes, onChange }: StoryboardEditorProps) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-3">
      {scenes.map((scene, idx) => (
        <div
          key={`scene_${idx}`}
          className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="grid grid-cols-2 gap-2 w-56">
              <Input
                type="number"
                label={t('adminMedia.fieldSceneOrder')}
                value={String(scene.sceneOrder)}
                onChange={(e) =>
                  onChange(
                    scenes.map((s, i) =>
                      i === idx
                        ? { ...s, sceneOrder: Number(e.target.value) || 1 }
                        : s
                    )
                  )
                }
              />
              <Input
                type="number"
                label={t('adminMedia.fieldSceneDuration')}
                value={String(scene.durationSeconds)}
                onChange={(e) =>
                  onChange(
                    scenes.map((s, i) =>
                      i === idx
                        ? {
                            ...s,
                            durationSeconds: Number(e.target.value) || 5,
                          }
                        : s
                    )
                  )
                }
              />
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onChange(scenes.filter((_, i) => i !== idx))}
              leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {t('common.delete')}
            </Button>
          </div>
          <Textarea
            label={t('adminMedia.fieldVisualDesc')}
            rows={2}
            value={scene.visualDescription}
            onChange={(e) =>
              onChange(
                scenes.map((s, i) =>
                  i === idx ? { ...s, visualDescription: e.target.value } : s
                )
              )
            }
          />
          <Textarea
            label={t('adminMedia.fieldVoiceoverText')}
            rows={2}
            value={scene.voiceoverText}
            onChange={(e) =>
              onChange(
                scenes.map((s, i) =>
                  i === idx ? { ...s, voiceoverText: e.target.value } : s
                )
              )
            }
          />
          <Input
            label={t('adminMedia.fieldOnScreenCaption')}
            value={scene.onScreenCaption ?? ''}
            onChange={(e) =>
              onChange(
                scenes.map((s, i) =>
                  i === idx ? { ...s, onScreenCaption: e.target.value } : s
                )
              )
            }
          />
        </div>
      ))}
      <Button
        variant="secondary"
        onClick={() =>
          onChange([
            ...scenes,
            {
              sceneOrder: scenes.length + 1,
              durationSeconds: 5,
              visualDescription: '',
              voiceoverText: '',
              onScreenCaption: '',
            },
          ])
        }
        leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
      >
        {t('adminMedia.addSceneCta')}
      </Button>
    </div>
  );
}
