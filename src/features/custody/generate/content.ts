import type { DocumentKind } from '@/data/types';

export type StandardDocumentKind = Exclude<DocumentKind, 'legacy'>;

export interface Bilingual {
  ar: string;
  en: string;
}

export interface DocumentContent {
  title: Bilingual;
  name: string;
  employeeBanner: Bilingual;
  assetsBanner: Bilingual;
  undertakingBanner: Bilingual;
  undertaking: Bilingual;
  signaturesBanner: Bilingual;
  signatures: [Bilingual, Bilingual];
}

const EMPLOYEE_BANNER: Bilingual = { ar: 'بيانات الموظف', en: 'EMPLOYEE INFORMATION' };
const ASSETS_BANNER: Bilingual = { ar: 'بيانات العهدة', en: 'ASSET DETAILS' };
const UNDERTAKING_BANNER: Bilingual = { ar: 'الإقرار', en: 'UNDERTAKING' };
const SIGNATURES_BANNER: Bilingual = { ar: 'التواقيع', en: 'SIGNATURES' };
const IT_EMPLOYEE: Bilingual = { ar: 'موظف تقنية المعلومات', en: 'IT EMPLOYEE' };
const EMPLOYEE: Bilingual = { ar: 'الموظف', en: 'EMPLOYEE' };

export const DOCUMENT_CONTENT: Record<StandardDocumentKind, DocumentContent> = {
  acknowledgement: {
    title: { ar: 'تسليم عهدة', en: 'ASSET ACKNOWLEDGEMENT' },
    name: 'Asset Acknowledgement',
    employeeBanner: EMPLOYEE_BANNER,
    assetsBanner: ASSETS_BANNER,
    undertakingBanner: UNDERTAKING_BANNER,
    undertaking: {
      ar: 'أقر باستلامي العهدة الموضحة أعلاه وبتحمّلي مسؤوليتها، وألتزم بإعادتها بحالة صالحة للعمل عند انتهاء علاقتي بالشركة، وباستبدال أي صنف تالف أو مفقود على نفقتي الخاصة. وأفوّض الشركة بالخصم من راتبي لتغطية تكلفة استبدال أي صنف لا يُعاد أو يُعاد بحالة غير صالحة للاستخدام.',
      en: 'I acknowledge receipt of the asset listed above and accept responsibility for it. I will return it in proper working condition upon separation from the Company, and I will replace at my own expense any item that is damaged or lost. I authorise the Company to deduct the replacement cost from my salary for any item not returned, or returned in unserviceable condition.',
    },
    signaturesBanner: SIGNATURES_BANNER,
    signatures: [{ ar: 'الموظف المستلم', en: 'RECEIVING EMPLOYEE' }, { ar: 'مدير الخدمات المشتركة', en: 'SHARED SERVICES DIRECTOR' }],
  },

  return: {
    title: { ar: 'استلام عهدة', en: 'ASSET RETURN' },
    name: 'Asset Return',
    employeeBanner: EMPLOYEE_BANNER,
    assetsBanner: { ar: 'العهدة المستلمة', en: 'RETURNED ASSETS' },
    undertakingBanner: UNDERTAKING_BANNER,
    undertaking: {
      ar: 'أقر بأن العهدة الموضحة أعلاه قد تم استلامها من الموظف المذكور بالحالة المبينة، وبذلك تنتهي مسؤوليته عنها اعتباراً من تاريخ هذا المستند.',
      en: 'The assets listed above were received from the employee named above in the condition stated. The employee’s responsibility for them ends on the date of this document.',
    },
    signaturesBanner: SIGNATURES_BANNER,
    signatures: [IT_EMPLOYEE, EMPLOYEE],
  },

  clearance: {
    title: { ar: 'إخلاء طرف', en: 'CLEARANCE' },
    name: 'Clearance',
    employeeBanner: EMPLOYEE_BANNER,
    assetsBanner: { ar: 'العهدة المستلمة', en: 'RETURNED ASSETS' },
    undertakingBanner: UNDERTAKING_BANNER,
    undertaking: {
      ar: 'أقر بأن الموظف المذكور أعلاه قد أعاد جميع العهد المسجلة باسمه والموضحة أعلاه بالحالة المبينة، ولا توجد عليه أي عهدة أخرى لدى إدارة تقنية المعلومات، ويُعد طرفه مخلىً اعتباراً من تاريخ هذا المستند.',
      en: 'The employee named above has returned every asset recorded in their name, as listed above and in the condition stated. No other IT asset remains with them, and they are cleared by the IT department as of the date of this document.',
    },
    signaturesBanner: SIGNATURES_BANNER,
    signatures: [IT_EMPLOYEE, EMPLOYEE],
  },
};
