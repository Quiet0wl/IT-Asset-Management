import { useState } from 'react';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import type { Company } from '@/data/types';
import { t } from '@/i18n/translate';
import { tx } from '@/i18n/tx';
import { Button } from '@/ui/Button';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { Panel, PanelBody } from '@/ui/blocks';
import { CompanyFormDialog } from './CompanyFormDialog';
import { CompanyLogo } from './CompanyLogo';
import styles from './settings.module.css';

export function CompaniesSettings() {
  const { companies } = useCompany();
  const { isAdmin } = useSession();
  const [editing, setEditing] = useState<Company | null>(null);

  return (
    <div className={styles.grid}>
      <Panel title={t('Companies')}>
        <TableWrap>
          <Table compact>
            <thead><tr><th>{t('Company')}</th><th>{t('Code')}</th><th className={tableStyles.hideSm}>{t('Legal name')}</th>{isAdmin ? <th className={tableStyles.actions} /> : null}</tr></thead>
            <tbody>{companies.map((c) => (
              <tr key={c.id}>
                <td><span className={styles.swatchCell}><CompanyLogo company={c} /><span><span className={styles.swatch} style={{ background: c.color }} /> {c.name}</span></span></td>
                <td className="mono-serial">{c.code}</td>
                <td className={tableStyles.hideSm}>{c.legalName ? <bdi>{c.legalName}</bdi> : <span className="muted">{t('Empty')}</span>}</td>
                {isAdmin ? <td className={tableStyles.actions}><Button size="sm" onClick={() => setEditing(c)}>{t('Edit')}</Button></td> : null}
              </tr>
            ))}</tbody>
          </Table>
        </TableWrap>
      </Panel>
      <Panel title={t('How acknowledgements are branded')}>
        <PanelBody>
          <p>{t("Each acknowledgement PDF is built in the browser from the group template. The company's accent colour replaces the green, its logo goes in the header, and its legal name makes the footer.")}</p>
          <p style={{ marginTop: 10 }}>{tx("A company without a logo shows its name alone in the header; without a legal name the footer stays empty. Document numbers use the company code: {pattern}, where the year is the year of the document's own date and each year starts again at 0001.", { pattern: <code>CODE-YEAR-0001</code> })}</p>
          <p style={{ marginTop: 10 }} className="muted">{t(`"Download as Word" builds the same document as a Word file, with the company's logo, colour and legal name. An acknowledgement on the old form uses the company's own old form instead, in PDF and in Word.`)}</p>
        </PanelBody>
      </Panel>
      {editing ? <CompanyFormDialog company={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
