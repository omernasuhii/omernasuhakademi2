// FILE: src/pages/auth/LegalDocumentModal.tsx
import { Button, Modal } from '@/components/ui';
import {
  findLegalDocumentBySlug,
  type LegalDocumentSlug,
} from '@/lib/config/legal-documents';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface LegalDocumentModalProps {
  slug: LegalDocumentSlug | null;
  onClose: () => void;
}

export function LegalDocumentModal({
  slug,
  onClose,
}: LegalDocumentModalProps) {
  const { t } = useI18nStore();
  const doc = slug ? findLegalDocumentBySlug(slug) : null;

  return (
    <Modal
      open={Boolean(doc)}
      onClose={onClose}
      title={doc?.title}
      description={
        doc
          ? `${doc.version} · ${doc.lastUpdatedDisplay}`
          : undefined
      }
      size="lg"
      footer={
        <div className="flex justify-end">
          <Button type="button" variant="primary" size="md" onClick={onClose}>
            {t('common.close')}
          </Button>
        </div>
      }
    >
      {doc && (
        <div className="flex flex-col gap-5 text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed max-h-[60dvh] overflow-y-auto pr-1">
          <p className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {doc.summary}
          </p>

          {doc.sections.map((section) => (
            <section key={section.id} className="flex flex-col gap-2">
              <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {section.heading}
              </h3>
              {section.paragraphs.map((paragraph, idx) => (
                <p key={`${section.id}-p-${idx}`}>{paragraph}</p>
              ))}
              {section.bullets && section.bullets.length > 0 && (
                <ul className="list-disc pl-5 flex flex-col gap-1.5 text-[length:var(--text-xs)]">
                  {section.bullets.map((bullet, bIdx) => (
                    <li key={`${section.id}-b-${bIdx}`}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}
