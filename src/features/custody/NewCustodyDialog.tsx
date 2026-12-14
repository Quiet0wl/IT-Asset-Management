import { useState } from 'react';
import { Link } from 'react-router';
import type { AckCondition, CustodyForm, Employee, Item } from '@/data/types';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useItems, useUnpaidStock } from '@/data/hooks';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { Field, FieldRow } from '@/ui/Field';
import { Input, SearchInput } from '@/ui/Input';
import { DateInput } from '@/ui/DateInput';
import { Select } from '@/ui/Select';
import { Textarea } from '@/ui/Textarea';
import { Checkbox } from '@/ui/Checkbox';
import { ConditionPill, RatingPill } from '@/ui/Pill';
import { CloseIcon } from '@/ui/icons';
import { errorMessage } from '@/lib/errors';
import { formatDate, isValidDate, today } from '@/lib/dates';
import { acknowledgementKindOn, CURRENT_FORM_FROM, itemType, LEGACY_MAX_ITEMS, oldFormLimit, UNPAID_STOCK } from '@/lib/derive';
import { ACK_CONDITION_LABEL, ACK_CONDITIONS, ackConditionOf, documentLabel, itemLabel, KIND_LABEL, plural } from '@/lib/format';
import { isArabic } from '@/i18n/language';
import { t } from '@/i18n/translate';
import { itemType as typeName } from '@/i18n/values';
import { matchesSearch } from '@/lib/list-filters';
import { newestBestFirst } from '@/lib/rating';
import { itemSearchText } from '@/lib/search';
import { ownStockMatch, type OwnStockMatch } from './own-stock';
import { useCreateDocument } from './useCreateDocument';
import styles from './custody.module.css';

interface Props {
  employee: Employee;
  stock: Item[];
  preselected?: Item[];
  onClose: () => void;
}

const UNPAID = 'unpaid';

const details = (item: Item): string => [item.category.trim() ? typeName(itemType(item)) : '', item.model === item.name ? '' : item.model, item.specs, item.serial, item.status === 'temporary' ? t('temporary device already with the employee') : item.status === 'assigned' ? t('already with the employee') : ''].filter(Boolean).join(', ') || t(KIND_LABEL[item.kind]);

function suggested(match: OwnStockMatch, values: { company: string; item: string; pool: string }): string {
  return match.otherSizes.length && match.similar.length
    ? t('{company} has the same model with other memory or storage, and similar items (the same type, another model), in stock. Use one of them, or continue with {item} from {pool}.', values)
    : match.otherSizes.length
      ? t('{company} has the same model with other memory or storage in stock. Use one of them, or continue with {item} from {pool}.', values)
      : t('{company} has similar items (the same type, another model) in stock. Use one of them, or continue with {item} from {pool}.', values);
}

export function NewCustodyDialog({ employee, stock, preselected, onClose }: Props) {
  const source = useDataSource();
  const { companies } = useCompany();
  const { create, busy } = useCreateDocument();
  const [pool, setPool] = useState(employee.companyId);
  const [chosen, setChosen] = useState<Item[]>(preselected ?? []);
  const [search, setSearch] = useState('');
  const [conditions, setConditions] = useState<Record<string, AckCondition>>({});
  const [matchSizes, setMatchSizes] = useState(false);
  const [check, setCheck] = useState<{ picked: Item; match: OwnStockMatch } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [issuedOn, setIssuedOn] = useState(today());
  const [notes, setNotes] = useState('');
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CustodyForm | null>(null);

  const ownName = companies.find((c) => c.id === employee.companyId)?.name ?? t('the company');
  const ownPool = pool === employee.companyId;
  const otherCompany = !ownPool && pool !== UNPAID;
  const elsewhere = useItems(otherCompany ? pool : employee.companyId);
  const unpaid = useUnpaidStock();
  const inPool = ownPool ? stock : (pool === UNPAID ? unpaid.data ?? [] : elsewhere.data ?? []).filter((it) => it.status === 'in_stock');
  const listed = inPool.filter((it) => matchesSearch(itemSearchText(it), search)).sort(newestBestFirst);
  const loading = pool === UNPAID ? unpaid.isPending : otherCompany && elsewhere.isPending;
  const failure = pool === UNPAID ? unpaid.error : otherCompany ? elsewhere.error : null;
  const poolName = (item: Item): string => (item.companyId === null ? t(UNPAID_STOCK) : companies.find((c) => c.id === item.companyId)?.name ?? t('another company'));

  const formName = !isValidDate(issuedOn) ? '' : acknowledgementKindOn(issuedOn) === 'legacy' ? t('Old form (up to {count} items)', { count: LEGACY_MAX_ITEMS }) : t('Current form');
  const conditionOf = (it: Item): AckCondition => conditions[it.id] ?? ackConditionOf(it.condition);
  const isChosen = (id: string): boolean => chosen.some((it) => it.id === id);
  const add = (item: Item) => setChosen((prev) => (prev.some((it) => it.id === item.id) ? prev : [...prev, item]));
  const remove = (id: string) => setChosen((prev) => prev.filter((it) => it.id !== id));

  const pick = (item: Item) => {
    setNotice(null);
    setCheck(null);
    if (isChosen(item.id)) { remove(item.id); return; }
    if (item.companyId === employee.companyId) { add(item); return; }
    const match = ownStockMatch(item, stock.filter((it) => !isChosen(it.id)), matchSizes);
    const [only] = match.same;
    if (only && match.same.length === 1) {
      add(only);
      setNotice(t('{company} has the same model in stock: {item} is on the acknowledgement instead of the item from {pool}.', { company: ownName, item: itemLabel(only), pool: poolName(item) }));
    } else if (match.same.length || match.otherSizes.length || match.similar.length) {
      setCheck({ picked: item, match });
    } else {
      add(item);
    }
  };
  const settle = (item: Item) => { add(item); setCheck(null); };

  const dateError = isValidDate(issuedOn) ? null : t('Enter the issue date.');
  const itemsError = !chosen.length ? t('Pick at least one item.') : dateError ? null : oldFormLimit(issuedOn, chosen.length);

  const confirm = async () => {
    setTried(true);
    if (itemsError || dateError) return;
    setError(null);
    const lines = chosen.map((item) => ({ item, condition: conditionOf(item) }));
    try {
      const result = await create({
        make: () => source.custody.create({ employeeId: employee.id, items: lines.map((l) => ({ itemId: l.item.id, condition: l.condition })), issuedOn, notes }),
        employee, lines,
      }, (form) => t('{document} created', { document: documentLabel(form) }));
      setCreated(result.form);
      if (result.pdfError) setError(result.pdfError); else onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      title={t('New asset acknowledgement for {name}', { name: employee.name })}
      subtitle={t('The items go on hold under the employee now and become assigned when the signed copy is uploaded. The condition is printed on the acknowledgement.')}
      onClose={onClose}
      error={error}
      width={680}
      footer={created ? <><Link to={`/acknowledgements/${created.id}`} onClick={onClose}>{t('Open {document}', { document: documentLabel(created) })}</Link><Button variant="ghost" onClick={onClose}>{t('Close')}</Button></> : <>
        <span className="muted">{t('{items} selected', { items: plural(chosen.length, 'item') })}</span>
        <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
        <Button variant="primary" onClick={() => void confirm()} loading={busy} disabled={!chosen.length}>{t('Create acknowledgement')}</Button>
      </>}
    >
      <div className={styles.pickTools}>
        <Field label={t('Stock of')} className={styles.pickPool}>
          {(id) => <Select id={id} value={pool} onChange={(e) => { setPool(e.target.value); setCheck(null); }} options={[
            { value: employee.companyId, label: t("{company} (the employee's company)", { company: ownName }) },
            ...companies.filter((c) => c.id !== employee.companyId).map((c) => ({ value: c.id, label: c.name })),
            { value: UNPAID, label: t(UNPAID_STOCK) },
          ]} />}
        </Field>
        {ownPool ? null : <Checkbox checked={matchSizes} onChange={(e) => setMatchSizes(e.target.checked)} label={t('Match memory and storage')} title={t('When ticked, an item of {company} counts as the same only with the same memory and storage too.', { company: ownName })} />}
      </div>
      {ownPool ? null : <p className={styles.lineNote}>{t('An item picked here stays where it is, on hold for the employee, and joins {company} when the signed copy is uploaded. The stock of {company} is checked first: the same model is used instead, similar items are suggested.', { company: ownName })}</p>}
      <SearchInput placeholder={t('Search by name, type, model, serial, specification or rating')} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t('Search the items')} />
      <div className={`${styles.pickList} ${styles.pickSteady}`}>
        {listed.map((it) => (
          <div key={it.id} className={styles.pickRow}>
            <Checkbox checked={isChosen(it.id)} onChange={() => pick(it)}
              label={<><span className={styles.pickName}>{it.name}</span><span className={styles.pickSub}>{details(it)}</span></>} />
            <span className={styles.pickMarks}><RatingPill rating={it.rating} /><ConditionPill condition={it.condition} /></span>
          </div>
        ))}
        {loading ? <p className="muted" style={{ padding: 10 }}>{t('Loading…')}</p>
          : failure ? <p className="muted" style={{ padding: 10 }}>{errorMessage(failure)}</p>
            : !listed.length ? <p className="muted" style={{ padding: 10 }}>{inPool.length ? t('Nothing matches') : t('Nothing in stock here.')}</p> : null}
      </div>

      {notice ? <div className={styles.notice} role="status">{notice}</div> : null}
      {check ? (
        <div className={styles.ownStock} role="alert">
          <p>{check.match.same.length
            ? t('{company} has this model in stock, so the item from {pool} is not used. Choose which one goes on the acknowledgement.', { company: ownName, pool: poolName(check.picked) })
            : suggested(check.match, { company: ownName, item: check.picked.name, pool: poolName(check.picked) })}</p>
          {[...check.match.same, ...check.match.otherSizes, ...check.match.similar].map((it) => (
            <div key={it.id} className={styles.pickRow}>
              <span className={styles.pickItem}><span className={styles.pickName}>{it.name}</span><span className={styles.pickSub}>{details(it)}</span></span>
              <Button size="sm" onClick={() => settle(it)}>{t('Use this one')}</Button>
            </div>
          ))}
          <div className={styles.ownStockActions}>
            {check.match.same.length ? null : <Button size="sm" variant="primary" onClick={() => settle(check.picked)}>{t('Continue with the item from {pool}', { pool: poolName(check.picked) })}</Button>}
            <Button size="sm" variant="ghost" onClick={() => setCheck(null)}>{t('Leave it out')}</Button>
          </div>
        </div>
      ) : null}
      {chosen.length ? (
        <div className={styles.pickChosen}>
          <div className={styles.pickGroup}>{t('On this acknowledgement')}</div>
          {chosen.map((it) => (
            <div key={it.id} className={styles.pickRow}>
              <span className={styles.pickItem}><span className={styles.pickName}>{it.name}</span><span className={styles.pickSub}>{details(it)}{it.companyId === employee.companyId ? '' : `${isArabic() ? '، ' : ', '}${t('from {pool}', { pool: poolName(it) })}`}</span></span>
              <Select aria-label={t('Condition of {name}', { name: it.name })} className={styles.pickCondition} value={conditionOf(it)} onChange={(e) => setConditions((c) => ({ ...c, [it.id]: e.target.value as AckCondition }))}
                options={ACK_CONDITIONS.map((c) => ({ value: c, label: t(ACK_CONDITION_LABEL[c]) }))} />
              <IconButton label={t('Remove {name}', { name: it.name })} onClick={() => remove(it.id)}><CloseIcon size={15} /></IconButton>
            </div>
          ))}
        </div>
      ) : null}
      {tried && itemsError ? <div className={styles.pickAlert} role="alert">{itemsError}</div> : null}

      <FieldRow>
        <Field label={t('Issue date')} required error={tried && dateError ? dateError : undefined}>{(id) => <DateInput id={id} value={issuedOn} onChange={setIssuedOn} />}</Field>
        <Field label={t('Form')} hint={t('Follows the issue date: the old form before {date}, the current form from then on.', { date: formatDate(CURRENT_FORM_FROM) })}>
          {(id) => <Input id={id} readOnly value={formName} />}
        </Field>
      </FieldRow>
      <Field label={t('Notes')}>{(id) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
    </Modal>
  );
}
