// FILE: src/pages/student/time/ExamMetronomeControls.tsx
import { Bell, Volume2 } from 'lucide-react';
import { Input, Select, Switch } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { MetronomeToneType } from '@/lib/utils/focus-audio';
import type { DynamicExamMetronomePreset } from '@/lib/utils/taxonomy-resolver';

export interface ExamMetronomeControlsProps {
  presetKey: string;
  presetOptions: readonly DynamicExamMetronomePreset[];
  onPresetChange: (key: string) => void;
  customMinutes: number;
  onCustomMinutesChange: (val: number) => void;
  customPaceSeconds: number;
  onCustomPaceSecondsChange: (val: number) => void;
  toneType: MetronomeToneType;
  onToneTypeChange: (tone: MetronomeToneType) => void;
  rhythmVolume: number;
  onRhythmVolumeChange: (vol: number) => void;
  blockVolume: number;
  onBlockVolumeChange: (vol: number) => void;
  isMuted: boolean;
  onMuteChange: (muted: boolean) => void;
  lockPresetInputs: boolean;
}

export function ExamMetronomeControls({
  presetKey,
  presetOptions,
  onPresetChange,
  customMinutes,
  onCustomMinutesChange,
  customPaceSeconds,
  onCustomPaceSecondsChange,
  toneType,
  onToneTypeChange,
  rhythmVolume,
  onRhythmVolumeChange,
  blockVolume,
  onBlockVolumeChange,
  isMuted,
  onMuteChange,
  lockPresetInputs,
}: ExamMetronomeControlsProps) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <Select
          label={t('timeTools.examPresetLabel')}
          value={presetKey}
          disabled={lockPresetInputs}
          options={[
            ...presetOptions.map((preset) => ({
              value: preset.key,
              label: preset.label,
            })),
            { value: 'custom', label: t('timeTools.customPresetOption') },
          ]}
          onChange={(e) => onPresetChange(e.target.value)}
        />
        {presetKey === 'custom' && (
          <>
            <Input
              type="number"
              min={10}
              max={240}
              label={t('timeTools.customExamMinutesLabel')}
              value={customMinutes}
              disabled={lockPresetInputs}
              onChange={(e) =>
                onCustomMinutesChange(Number(e.target.value) || 60)
              }
            />
            <Input
              type="number"
              min={15}
              max={300}
              label={t('timeTools.customPaceSecondsLabel')}
              value={customPaceSeconds}
              disabled={lockPresetInputs}
              onChange={(e) =>
                onCustomPaceSecondsChange(Number(e.target.value) || 90)
              }
            />
          </>
        )}
        <Select
          label={t('timeTools.toneSelectLabel')}
          value={toneType}
          options={[
            { value: 'bip', label: t('timeTools.toneBip') },
            { value: 'click', label: t('timeTools.toneClick') },
          ]}
          onChange={(e) => onToneTypeChange(e.target.value as MetronomeToneType)}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[var(--border-subtle)] items-center">
        <label className="space-y-1 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          <span className="flex items-center gap-1.5 font-medium">
            <Volume2 className="h-3.5 w-3.5" />
            {t('timeTools.rhythmVolumeLabel')} ({Math.round(rhythmVolume * 100)}%)
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(rhythmVolume * 100)}
            onChange={(e) => onRhythmVolumeChange(Number(e.target.value) / 100)}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="space-y-1 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          <span className="flex items-center gap-1.5 font-medium">
            <Bell className="h-3.5 w-3.5" />
            {t('timeTools.blockVolumeLabel')} ({Math.round(blockVolume * 100)}%)
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(blockVolume * 100)}
            onChange={(e) => onBlockVolumeChange(Number(e.target.value) / 100)}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <Switch
          checked={isMuted}
          onChange={onMuteChange}
          label={
            isMuted
              ? t('timeTools.mutedLabel')
              : t('timeTools.soundActiveLabel')
          }
          description={
            isMuted
              ? t('timeTools.mutedDesc')
              : t('timeTools.soundActiveDesc')
          }
        />
      </div>
    </div>
  );
}
