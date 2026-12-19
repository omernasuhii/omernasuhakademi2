// FILE: src/components/ui/CitySelect.tsx
import { forwardRef, useMemo } from 'react';
import {
  getTurkishCityOptions,
  resolveTurkishCityValue,
} from '@/lib/utils/turkish-cities';
import { Select, type SelectProps } from './Select';

export interface CitySelectProps extends Omit<SelectProps, 'options' | 'value'> {
  value?: string | null;
  filterMode?: boolean;
}

export const CitySelect = forwardRef<HTMLSelectElement, CitySelectProps>(
  function CitySelect(
    { value, filterMode = false, placeholder, ...rest },
    ref
  ) {
    const resolvedValue = resolveTurkishCityValue(value);
    const options = useMemo(
      () => getTurkishCityOptions(resolvedValue),
      [resolvedValue]
    );
    const effectivePlaceholder =
      placeholder !== undefined
        ? placeholder
        : filterMode
          ? 'Tüm Şehirler'
          : 'Şehir seçiniz';

    return (
      <Select
        ref={ref}
        value={resolvedValue}
        placeholder={effectivePlaceholder}
        options={options}
        {...rest}
      />
    );
  }
);
