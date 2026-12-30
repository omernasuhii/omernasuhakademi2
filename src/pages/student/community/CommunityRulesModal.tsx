// FILE: src/pages/student/community/CommunityRulesModal.tsx
import React, { useState } from 'react';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { Button, Modal, toast } from '@/components/ui';
import { communityService } from '@/lib/services/community.service';

export interface CommunityRulesModalProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  alreadyAccepted: boolean;
  onAccepted: () => void;
}

const COMMUNITY_RULES: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: '1. Saygılı ve Destekleyici İletişim',
    body: 'Tüm öğrenci, koç ve kurum üyelerine karşı yapıcı, kırıcı olmayan ve akademik gelişimi destekleyen bir dil kullanılır.',
  },
  {
    title: '2. Telif ve Kaynak Paylaşımı Sorumluluğu',
    body: 'Dosya Paylaşımı ve Google Drive bağlantılarında telif hakkı ihlali oluşturan ticari kitap PDF veya izinsiz deneme paylaşımı yasaktır.',
  },
  {
    title: '3. Kişisel Veri (KVKK) ve İletişim Gizliliği',
    body: 'Telefon numarası, ev adresi, T.C. kimlik bilgisi veya üçüncü kişilere ait hassas veriler herkese açık topluluk alanlarında paylaşılmaz.',
  },
  {
    title: '4. Blog ve İçerik Moderasyonu',
    body: 'Blog yazıları ve bildirilen paylaşımlar akademi yöneticileri tarafından incelenir; kurallara aykırı içerikler yayından kaldırılır.',
  },
  {
    title: '5. Spam ve Reklam Yasağı',
    body: 'Ders dışı yönlendirme bağlantıları, tekrarlı içerikler ve izinsiz tanıtım paylaşımları moderasyon tarafından engellenir.',
  },
];

export const CommunityRulesModal: React.FC<CommunityRulesModalProps> = ({
  open,
  onClose,
  userId,
  alreadyAccepted,
  onAccepted,
}) => {
  const [checked, setChecked] = useState<boolean>(alreadyAccepted);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleAccept = async (): Promise<void> => {
    if (!userId || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await communityService.acceptCommunityRules(userId);
      toast.success('Topluluk kuralları onaylandı.');
      onAccepted();
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Kurallar onayı kaydedilemedi.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="FocusON Topluluk Kuralları"
      description="Güvenli, odaklanmış ve verimli bir akademik topluluk için aşağıdaki temel kurallar geçerlidir."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Kapat
          </Button>
          {!alreadyAccepted && (
            <Button
              variant="primary"
              disabled={!checked}
              isSubmitting={isSubmitting}
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
              onClick={() => void handleAccept()}
            >
              Okudum ve Onaylıyorum
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]">
          <ShieldCheck className="h-5 w-5 text-[var(--accent-primary)] shrink-0 mt-0.5" />
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
            {alreadyAccepted
              ? 'Topluluk kurallarını daha önce onayladınız. Kuralları dilediğiniz zaman buradan tekrar inceleyebilirsiniz.'
              : 'İlk paylaşımınızı yapmadan önce topluluk kurallarını onaylamanız gerekir.'}
          </p>
        </div>

        <ol className="space-y-3">
          {COMMUNITY_RULES.map((rule) => (
            <li
              key={rule.title}
              className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-1"
            >
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {rule.title}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
                {rule.body}
              </p>
            </li>
          ))}
        </ol>

        {!alreadyAccepted && (
          <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
            />
            <span className="text-[length:var(--text-sm)] text-[var(--text-primary)]">
              Yukarıdaki FocusON Topluluk Kurallarını okudum ve uymayı kabul ediyorum.
            </span>
          </label>
        )}
      </div>
    </Modal>
  );
};
