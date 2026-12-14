import { t } from '@/i18n/translate';

export type Progress = (message: string) => void;

const PATHS = { workerPath: '/tesseract/worker.min.js', corePath: '/tesseract/core', langPath: '/tesseract' };

export type OcrImage = Blob | HTMLCanvasElement;

export interface OcrWord { text: string; x0: number; y0: number; x1: number; y1: number }

async function createOcrWorker(progress: Progress) {
  const { createWorker } = await import('tesseract.js');
  progress(t('Loading the text recogniser'));
  return createWorker('eng', 1, {
    ...PATHS,
    logger: (m: { status?: string; progress?: number }) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') progress(t('Recognising text, {percent}%', { percent: Math.round(m.progress * 100) }));
    },
  });
}

export async function withOcr<T>(progress: Progress, work: (recognise: (image: OcrImage) => Promise<string>) => Promise<T>): Promise<T> {
  const worker = await createOcrWorker(progress);
  try {
    return await work(async (image) => (await worker.recognize(image)).data.text);
  } finally {
    await worker.terminate();
  }
}

export interface OcrSymbol { text: string; confidence: number; x0: number; y0: number; x1: number; y1: number }
export interface PhotoWord extends OcrWord { symbols: OcrSymbol[] }
export interface PhotoText { text: string; confidence: number; words: PhotoWord[]; rotation: number }

export interface PhotoReader {
  page(image: OcrImage): Promise<PhotoText>;
  code(image: OcrImage): Promise<PhotoText>;
}

const CAPITALS_AND_DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export async function withPhotoOcr<T>(progress: Progress, work: (reader: PhotoReader) => Promise<T>): Promise<T> {
  const [worker, { PSM }] = await Promise.all([createOcrWorker(progress), import('tesseract.js')]);
  const read = async (image: OcrImage, options: { rotateAuto?: boolean }): Promise<PhotoText> => {
    const { data } = await worker.recognize(image, options, { blocks: true });
    const words = (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines.flatMap((line) => line.words.map((word) => ({
      text: word.text, ...word.bbox, symbols: word.symbols.map((symbol) => ({ text: symbol.text, confidence: symbol.confidence, ...symbol.bbox })),
    })))));
    return { text: data.text, confidence: data.confidence, words, rotation: data.rotateRadians ?? 0 };
  };
  try {
    return await work({
      page: (image) => read(image, { rotateAuto: true }),
      async code(image) {
        await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: CAPITALS_AND_DIGITS });
        try {
          return await read(image, {});
        } finally {
          await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, tessedit_char_whitelist: '' });
        }
      },
    });
  } finally {
    await worker.terminate();
  }
}

export async function ocrWords(image: OcrImage, progress: Progress): Promise<OcrWord[]> {
  const worker = await createOcrWorker(progress);
  try {
    const { data } = await worker.recognize(image, {}, { blocks: true });
    return (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines.flatMap((line) => line.words.map((word) => ({ text: word.text, ...word.bbox })))));
  } finally {
    await worker.terminate();
  }
}
