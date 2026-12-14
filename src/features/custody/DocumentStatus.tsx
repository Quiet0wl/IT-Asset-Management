import type { CustodyForm, CustodyItem } from '@/data/types';
import { CustodyStatusPill, Pill } from '@/ui/Pill';
import { documentOutcome, isCompanyTransfer, isTransferAcknowledgement } from '@/lib/derive';
import { CUSTODY_STATUS_LABEL } from '@/lib/format';
import { isImportedUnsigned, NO_SIGNED_COPY } from '@/lib/visibility';
import { t } from '@/i18n/translate';

const OUTCOME_LABEL = { closed: 'Closed', partially_returned: 'Partially returned', superseded: 'Superseded' } as const;

export const documentStatusLabel = (form: CustodyForm): string => (isImportedUnsigned(form) ? NO_SIGNED_COPY : CUSTODY_STATUS_LABEL[form.status]);

export function DocumentStatus({ form, lines, numberOf }: { form: CustodyForm; lines: CustodyItem[]; numberOf?: (id: string) => string | undefined }) {
  const outcome = documentOutcome(form, lines);
  const replacement = form.supersededByFormId ? numberOf?.(form.supersededByFormId) : undefined;
  return (
    <>
      {isImportedUnsigned(form) ? <Pill tone="warn">{t(NO_SIGNED_COPY)}</Pill> : <CustodyStatusPill status={form.status} />}
      {outcome ? <> <Pill tone={outcome === 'closed' ? 'muted' : 'info'}>{outcome === 'superseded' ? (replacement && replacement !== 'N/A' ? t('Superseded by {number}', { number: replacement }) : t('Superseded by a company transfer')) : t(OUTCOME_LABEL[outcome])}</Pill></> : null}
      {form.needsReview ? <> <Pill tone="bad">{t('To check')}</Pill></> : null}
      {isTransferAcknowledgement(form) || (form.kind === 'return' && form.linkedFormId) ? <> <Pill tone="accent">{t('Transfer')}</Pill></> : null}
      {isCompanyTransfer(form) ? <> <Pill tone="accent">{t('Company transfer')}</Pill></> : null}
    </>
  );
}
