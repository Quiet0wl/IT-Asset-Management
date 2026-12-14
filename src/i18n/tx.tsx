import { Fragment, type ReactNode } from 'react';
import { AR } from './ar';
import { getLanguage } from './language';
import { num } from './translate';

export function tx(text: string, parts: Record<string, ReactNode>): ReactNode {
  const template = getLanguage() === 'ar' ? AR[text] ?? text : text;
  return template.split(/(\{\w+\})/).map((piece, i) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    if (!name || !(name in parts)) return piece ? <Fragment key={i}>{piece}</Fragment> : null;
    const part = parts[name];
    return <Fragment key={i}>{typeof part === 'number' ? num(part) : part}</Fragment>;
  });
}
