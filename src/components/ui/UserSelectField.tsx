// FILE: src/components/ui/UserSelectField.tsx
import { useEffect, useMemo, useState } from 'react';
import { Search, User } from 'lucide-react';
import {
  listSelectableUsers,
  resolveUserDirectoryBatch,
  type UserDirectoryEntry,
} from '@/lib/services/user-directory.service';
import { FormField, Input } from './FormField';
import { Select, type SelectOption } from './Select';

export interface UserSelectFieldProps {
  label: string;
  value: string;
  onChange: (uid: string) => void;
  orgId?: string | null;
  roleFilter?: 'all' | 'student' | 'provider';
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  emptyOptionLabel?: string;
  hint?: string;
  error?: string | null;
  showSearchInput?: boolean;
}

export function UserSelectField({
  label,
  value,
  onChange,
  orgId = null,
  roleFilter = 'all',
  required = false,
  disabled = false,
  placeholder = 'Ad veya e-posta ile ara...',
  emptyOptionLabel = 'Kullanıcı seçiniz...',
  hint,
  error,
  showSearchInput = true,
}: UserSelectFieldProps) {
  const [users, setUsers] = useState<UserDirectoryEntry[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void listSelectableUsers({
      orgId,
      roleFilter,
      limit: 120,
    })
      .then((list) => {
        if (!cancelled) setUsers(list);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [orgId, roleFilter]);

  useEffect(() => {
    const clean = value.trim();
    if (!clean) return;
    if (users.some((u) => u.uid === clean)) return;

    let cancelled = false;
    void resolveUserDirectoryBatch([clean], { orgId }).then((dir) => {
      if (cancelled) return;
      const entry = dir[clean];
      if (!entry) return;
      setUsers((prev) =>
        prev.some((u) => u.uid === clean) ? prev : [entry, ...prev]
      );
    });

    return () => {
      cancelled = true;
    };
  }, [value, users, orgId]);

  const selectedEntry = useMemo(
    () => users.find((u) => u.uid === value.trim()) ?? null,
    [users, value]
  );

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLocaleLowerCase('tr-TR');
    if (!q) return users;
    return users.filter((u) => {
      if (u.uid === value.trim()) return true;
      const hay = `${u.fullName} ${u.email}`.toLocaleLowerCase('tr-TR');
      return hay.includes(q);
    });
  }, [users, searchTerm, value]);

  const options = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = filteredUsers.map((u) => ({
      value: u.uid,
      label: u.email ? `${u.fullName} (${u.email})` : u.fullName,
    }));

    if (value.trim() && !list.some((opt) => opt.value === value.trim())) {
      list.unshift({
        value: value.trim(),
        label: selectedEntry?.fullName ?? 'Seçili Kullanıcı',
      });
    }

    return [
      {
        value: '',
        label: loading ? 'Kullanıcılar yükleniyor...' : emptyOptionLabel,
        disabled: required && users.length > 0,
      },
      ...list,
    ];
  }, [
    emptyOptionLabel,
    filteredUsers,
    loading,
    required,
    selectedEntry?.fullName,
    users.length,
    value,
  ]);

  if (disabled) {
    const displayText = selectedEntry
      ? selectedEntry.email
        ? `${selectedEntry.fullName} (${selectedEntry.email})`
        : selectedEntry.fullName
      : value
        ? 'Kayıtlı Kullanıcı'
        : '—';

    return (
      <FormField label={label} required={required} hint={hint} error={error}>
        <div className="flex items-center gap-2 min-h-[42px] px-3.5 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          <User className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span className="truncate font-medium text-[var(--text-primary)]">
            {displayText}
          </span>
        </div>
      </FormField>
    );
  }

  return (
    <div className="space-y-1.5">
      {showSearchInput && users.length > 6 && (
        <Input
          label={label}
          required={required}
          placeholder={placeholder}
          leftAddon={<Search className="h-3.5 w-3.5" aria-hidden="true" />}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
      )}
      <Select
        label={showSearchInput && users.length > 6 ? undefined : label}
        aria-label={label}
        required={required}
        hint={hint}
        error={error}
        options={options}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
