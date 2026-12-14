import { t } from '@/i18n/translate';
import { ChevronIcon } from './icons';
import { Picker, type PickerOption } from './Picker';
import styles from './controls.module.css';

export type SelectOption = PickerOption;

interface SelectProps {
  options: SelectOption[];
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  placeholder?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
  'aria-label'?: string;
  'aria-describedby'?: string;
}

export function Select({ options, value, onChange, placeholder = t('Choose…'), id, className, disabled, 'aria-label': ariaLabel, 'aria-describedby': describedBy }: SelectProps) {
  const chosen = options.find((o) => o.value === value);
  return (
    <Picker
      options={options}
      value={value}
      onPick={(next) => onChange({ target: { value: next } })}
      label={ariaLabel ?? placeholder.replace(/…$/, '')}
      disabled={disabled}
      trigger={(props) => (
        <button
          type="button" id={id} aria-label={ariaLabel} aria-describedby={describedBy} data-picker-trigger=""
          className={[styles.control, styles.selectTrigger, className ?? ''].join(' ')} {...props}
        >
          {chosen?.color ? <span className={styles.swatch} style={{ background: chosen.color }} /> : null}
          <span className={chosen ? styles.selectValue : [styles.selectValue, styles.placeholder].join(' ')}>{chosen?.label ?? placeholder}</span>
          <ChevronIcon size={16} className={styles.selectChevron} />
        </button>
      )}
    />
  );
}
