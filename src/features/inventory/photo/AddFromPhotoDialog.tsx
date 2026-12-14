import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Item, ItemInput, ItemKind } from '@/data/types';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Loading } from '@/ui/blocks';
import { PlusIcon, UploadIcon } from '@/ui/icons';
import { errorMessage } from '@/lib/errors';
import { UNPAID_STOCK } from '@/lib/derive';
import { itemLabel, plural } from '@/lib/format';
import { t } from '@/i18n/translate';
import { tx } from '@/i18n/tx';
import { serialKey } from '@/lib/serials';
import { ItemFields } from '../ItemFields';
import { UNPAID, createItem, draftProblem, emptyItem, saveProblem, useDraftProblem, useItemDraft } from '../item-draft';
import type { LabelReading, ReadField } from './parse-label';
import { PHOTO_ACCEPT, PHOTO_MAX_BYTES, readPhoto } from './read-photo';
import { lookAlikeKeys } from './serial-look';
import styles from '../inventory.module.css';

interface Props {
  destination: string;
  kind: ItemKind;
  types: string[];
  onClose: () => void;
}

type PhotoState = 'waiting' | 'reading' | 'read' | 'added' | 'skipped';
interface Photo {
  id: string;
  name: string;
  file: File;
  url: string;
  state: PhotoState;
  reading: LabelReading | null;
  error: string | null;
}

const STATE_LABEL: Record<PhotoState, string> = { waiting: 'Waiting', reading: 'Reading', read: 'To review', added: 'Added', skipped: 'Skipped' };
const isOpen = (photo: Photo): boolean => photo.state !== 'added' && photo.state !== 'skipped';
const NOTHING_READ: LabelReading['marks'] = {
  serial: 'The serial number was not read.', category: 'The type was not read.', brand: 'The brand was not read.', model: 'The model was not read.', specs: 'The specification was not read.',
};

export function AddFromPhotoDialog({ destination, kind, types, onClose }: Props) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [progress, setProgress] = useState('');
  const [rejected, setRejected] = useState<string | null>(null);
  const [goesTo, setGoesTo] = useState(destination);
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const reading = useRef(false);
  const urls = useRef<string[]>([]);
  const chooser = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);

  const patch = (id: string, change: Partial<Photo>) => setPhotos((list) => list.map((p) => (p.id === id ? { ...p, ...change } : p)));

  useEffect(() => {
    const next = photos.find((p) => p.state === 'waiting');
    if (!next || reading.current) return;
    reading.current = true;
    patch(next.id, { state: 'reading' });
    setProgress(t('Reading the photo'));
    readPhoto(next.file, kind, types, setProgress)
      .then((result) => patch(next.id, { state: 'read', reading: result }))
      .catch((err: unknown) => patch(next.id, { state: 'read', error: errorMessage(err, 'The photo could not be read.') }))
      .finally(() => { reading.current = false; });
  }, [photos, kind, types]);

  useEffect(() => () => { urls.current.forEach((url) => URL.revokeObjectURL(url)); }, []);

  const addFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    const usable = files.filter((f) => f.type.startsWith('image/') && f.size <= PHOTO_MAX_BYTES);
    setRejected(usable.length < files.length ? t('{files} left out: only photos up to 25 MB can be read.', { files: plural(files.length - usable.length, 'file') }) : null);
    const added = usable.map((file): Photo => {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      return { id: crypto.randomUUID(), name: file.name, file, url, state: 'waiting', reading: null, error: null };
    });
    if (!added.length) return;
    setPhotos((list) => [...list, ...added]);
    setCurrentId((id) => (id && photos.some((p) => p.id === id && isOpen(p)) ? id : added[0]?.id ?? id));
  };

  const current = photos.find((p) => p.id === currentId) ?? null;
  const finish = (id: string, state: 'added' | 'skipped') => {
    patch(id, { state });
    setCurrentId(photos.find((p) => p.id !== id && isOpen(p))?.id ?? id);
  };
  const done = photos.filter((p) => !isOpen(p)).length;

  return (
    <Modal
      open
      title={t('Add from photo')}
      subtitle={t('Photograph the label on the box, or the text engraved on the device. The photo is read here in the browser; check the form beside it before adding the item.')}
      onClose={onClose}
      width={1080}
      error={rejected}
      footer={<>
        <span className="muted">{photos.length ? t('{done} of {photos} done', { done, photos: plural(photos.length, 'photo') }) : t('No photo yet')}</span>
        <Button variant="ghost" onClick={onClose}>{t('Close')}</Button>
      </>}
    >
      <div className={styles.photoGrid}>
        <div className={styles.photoSide}>
          <div className={styles.photoFrame}>
            {current ? <img src={current.url} alt={t('Photo {name}', { name: current.name })} /> : <p className="muted">{t('The photo appears here.')}</p>}
          </div>
          {photos.length > 1 ? (
            <div className={styles.photoStrip}>
              {photos.map((p) => (
                <button key={p.id} type="button" className={[styles.photoThumb, isOpen(p) ? '' : styles.photoThumbDone].join(' ')} aria-current={p.id === currentId} onClick={() => setCurrentId(p.id)} title={`${p.name}: ${t(STATE_LABEL[p.state])}`}>
                  <img src={p.url} alt="" /><span>{t(STATE_LABEL[p.state])}</span>
                </button>
              ))}
            </div>
          ) : null}
          <div className={styles.photoButtons}>
            <Button icon={<UploadIcon size={16} />} onClick={() => chooser.current?.click()}>{t('Choose photos')}</Button>
            <Button icon={<PlusIcon size={16} />} onClick={() => camera.current?.click()}>{t('Take a photo')}</Button>
            <input ref={chooser} type="file" accept={PHOTO_ACCEPT} multiple hidden onChange={addFiles} />
            <input ref={camera} type="file" accept={PHOTO_ACCEPT} capture="environment" hidden onChange={addFiles} />
          </div>
        </div>

        <div className={styles.photoForm}>
          {!current ? <p className="muted">{t('Choose one or more photos, or take one with the phone camera. Each photo is one item: the serial number, type, brand, model and specification are filled from it, and whatever cannot be read is left empty and marked.')}</p>
            : current.state === 'waiting' || current.state === 'reading' ? <Loading label={current.state === 'reading' ? progress : t('Waiting for the photo before it')} />
              : current.state === 'added' ? <p className={styles.photoNote}>{t('This item was added. Choose another photo, or close.')}</p>
                : current.state === 'skipped' ? <p className="muted">{t('This photo was skipped.')}</p>
                  : (
                    <PhotoReview
                      key={current.id} photo={current} kind={kind} types={types}
                      goesTo={goesTo} onGoesTo={setGoesTo} supplierId={supplierId} onSupplier={setSupplierId}
                      onAdded={() => finish(current.id, 'added')} onSkip={() => finish(current.id, 'skipped')}
                    />
                  )}
        </div>
      </div>
    </Modal>
  );
}

interface ReviewProps {
  photo: Photo;
  kind: ItemKind;
  types: string[];
  goesTo: string;
  onGoesTo: (destination: string) => void;
  supplierId: string | null;
  onSupplier: (supplierId: string | null) => void;
  onAdded: (item: Item) => void;
  onSkip: () => void;
}

function PhotoReview({ photo, kind, types, goesTo, onGoesTo, supplierId, onSupplier, onAdded, onSkip }: ReviewProps) {
  const source = useDataSource();
  const { companies } = useCompany();
  const { run, busy } = useAction();
  const unpaid = goesTo === UNPAID;
  const read = photo.reading?.fields;
  const draft = useItemDraft({ ...emptyItem(kind), ...read, condition: unpaid ? 'new' : 'used', supplierId: unpaid ? supplierId : undefined });
  const { problem, setProblem } = useDraftProblem(draft.input, unpaid);

  const key = serialKey(draft.input.serial);
  const existing = useQuery({ queryKey: ['item', 'by-serial', key], queryFn: () => source.items.findBySerialKeys(key ? lookAlikeKeys(key) : []), enabled: key !== null });
  const twin = existing.data?.find((it) => serialKey(it.serial) === key);
  const lookAlike = twin ? undefined : existing.data?.[0];
  const placeOf = (it: Item): string => (it.companyId ? companies.find((c) => c.id === it.companyId)?.name ?? t('another company') : it.supplierId ? t(UNPAID_STOCK) : t('no company yet'));

  const marks = photo.reading?.marks ?? NOTHING_READ;
  const warnings: Partial<Record<keyof ItemInput, string>> = {};
  for (const mark of Object.keys(marks) as ReadField[]) {
    const field = mark === 'model' ? 'name' : mark;
    if ((draft.input[field] ?? '') === (read?.[field] ?? '')) warnings[field] = t(marks[mark] ?? '');
  }
  const place = unpaid ? t(UNPAID_STOCK) : companies.find((c) => c.id === goesTo)?.name ?? t('stock');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const missing = draftProblem(draft.input, unpaid);
    setProblem(missing);
    if (missing) return;
    try {
      const saved = await run(() => createItem(source.items, goesTo, draft.input), { success: t('{name} added to {place}', { name: draft.input.name.trim(), place }), rethrow: true });
      if (!saved) return;
      onSupplier(unpaid ? draft.input.supplierId ?? null : supplierId);
      onAdded(saved);
    } catch (err) {
      setProblem(saveProblem(err));
    }
  };

  return (
    <form className={styles.photoForm} onSubmit={(e) => void submit(e)}>
      {photo.error ? <p className={styles.photoWarn} role="alert">{photo.error} {t('Fill the form by hand from the photo, or skip it.')}</p> : null}
      {photo.reading?.note ? <p className={styles.photoNote}>{photo.reading.note}</p> : null}
      {twin ? (
        <p className={styles.photoWarn} role="alert">
          {tx('This serial number already exists: {item} ({place}). It is not added a second time; open the existing item, or skip this photo.', {
            item: <a href={`/items/${twin.id}`} target="_blank" rel="noreferrer">{itemLabel(twin)}</a>, place: placeOf(twin),
          })}
        </p>
      ) : null}
      {lookAlike ? (
        <p className={styles.photoWarn} role="alert">
          {tx('A serial number that looks the same already exists: {item} ({place}). Characters such as 0 and O, 5 and S, 1 and I are easily taken for each other: if this is the same device, skip the photo.', {
            item: <a href={`/items/${lookAlike.id}`} target="_blank" rel="noreferrer">{itemLabel(lookAlike)}</a>, place: placeOf(lookAlike),
          })}
        </p>
      ) : null}
      <ItemFields draft={draft} types={types} unpaid={unpaid} where={{ value: goesTo, onChange: onGoesTo, companies }} warnings={warnings} problem={problem} />
      <div className={styles.photoActions}>
        <Button variant="ghost" onClick={onSkip}>{t('Skip this photo')}</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={Boolean(twin) || existing.isFetching}>{t('Add to {place}', { place })}</Button>
      </div>
    </form>
  );
}
