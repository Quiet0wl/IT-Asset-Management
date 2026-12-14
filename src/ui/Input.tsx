import type { InputHTMLAttributes } from 'react';
import styles from './controls.module.css';
import { SearchIcon } from './icons';

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={[styles.control, className ?? ''].join(' ')} {...rest} />;
}

export function SearchInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={[styles.searchWrap, className ?? ''].join(' ')}>
      <SearchIcon size={16} />
      <input type="search" className={[styles.control, styles.search].join(' ')} {...rest} />
    </div>
  );
}
