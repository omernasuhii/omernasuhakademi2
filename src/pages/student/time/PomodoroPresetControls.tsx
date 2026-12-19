// FILE: src/pages/student/time/PomodoroPresetControls.tsx
import { Input, Select } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export type PomodoroPresetKey = '25_5' | '40_10' | '50_10' | 'custom';

export interface PomodoroPresetControlsProps {
  preset: PomodoroPresetKey;
  onPresetChange: (preset: PomodoroPresetKey) => void;
  customFocusMin: number;
  onCustomFocusMinChange: (mins: number) => void;
  customBreakMin: number;
  onCustomBreakMinChange: (mins: number) => void;
  disabled: boolean;
}

export function PomodoroPresetControls({
  preset,
  onPresetChange,
  customFocusMin,
  onCustomFocusMinChange,
  customBreakMin,
  onCustomBreakMinChange,
  disabled,
}: PomodoroPresetControlsProps) {
  const { t } = useI18nStore();

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
      <Select
        label={t('timeTools.pomodoroPresetLabel')}
        value={preset}
        disabled={disabled}
        options={[
          { value: '25_5', label: '25 / 5 dk (Klasik)' },
          { value: '40_10', label: '40 / 10 dk (Derin Odak)' },
          { value: '50_10', label: '50 / 10 dk (Maraton)' },
          { value: 'custom', label: t('timeTools.customPresetOption') },
        ]}
        onChange={(e) => onPresetChange(e.target.value as PomodoroPresetKey)}
      />
      {preset === 'custom' && (
        <>
          <Input
            type="number"
            min={5}
            max={120}
            label={t('timeTools.customFocusMinLabel')}
            value={customFocusMin}
            disabled={disabled}
            onChange={(e) =>
              onCustomFocusMinChange(Number(e.target.value) || 25)
            }
          />
          <Input
            type="number"
            min={1}
            max={30}
            label={t('timeTools.customBreakMinLabel')}
            value={customBreakMin}
            disabled={disabled}
            onChange={(e) => onCustomBreakMinChange(Number(e.target.value) || 5)}
          />
        </>
      )}
    </div>
  );
}
