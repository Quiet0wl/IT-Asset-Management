import { getLanguage } from './language';

const ITEM_TYPES: Record<string, string> = {
  laptop: 'حاسوب محمول', notebook: 'حاسوب محمول', macbook: 'ماك بوك', desktop: 'حاسوب مكتبي', 'desktop computer': 'حاسوب مكتبي', pc: 'حاسوب مكتبي',
  'all-in-one': 'حاسوب متكامل', imac: 'آي ماك', 'mac mini': 'ماك ميني', 'mac studio': 'ماك ستوديو', workstation: 'محطة عمل', server: 'خادم',
  monitor: 'شاشة', screen: 'شاشة', display: 'شاشة', tv: 'تلفاز', television: 'تلفاز', projector: 'جهاز عرض',
  mouse: 'فأرة', keyboard: 'لوحة مفاتيح', 'keyboard and mouse': 'لوحة مفاتيح وفأرة', trackpad: 'لوحة لمس', 'magic mouse': 'ماجيك ماوس', 'magic keyboard': 'ماجيك كيبورد', 'magic trackpad': 'ماجيك تراك باد',
  headset: 'سماعة رأس', headphones: 'سماعات رأس', earphones: 'سماعات أذن', earbuds: 'سماعات أذن', airpods: 'إيربودز', speaker: 'مكبر صوت', speakers: 'مكبرات صوت', microphone: 'ميكروفون', mic: 'ميكروفون',
  webcam: 'كاميرا ويب', camera: 'كاميرا', 'video camera': 'كاميرا فيديو', tripod: 'حامل ثلاثي', lens: 'عدسة', light: 'إضاءة', lighting: 'إضاءة',
  phone: 'هاتف', mobile: 'هاتف جوال', 'mobile phone': 'هاتف جوال', smartphone: 'هاتف ذكي', iphone: 'آيفون', 'ip phone': 'هاتف شبكي', 'desk phone': 'هاتف مكتبي',
  tablet: 'جهاز لوحي', ipad: 'آيباد', 'apple pencil': 'قلم أبل', pen: 'قلم', stylus: 'قلم لمس', 'drawing tablet': 'لوح رسم', 'graphics tablet': 'لوح رسم',
  watch: 'ساعة', 'apple watch': 'ساعة أبل',
  charger: 'شاحن', 'power adapter': 'محول طاقة', adapter: 'محول', adaptor: 'محول', dongle: 'محول', hub: 'موزع منافذ', 'usb hub': 'موزع USB', 'usb-c hub': 'موزع USB-C',
  dock: 'قاعدة توصيل', 'docking station': 'قاعدة توصيل', cable: 'كابل', 'hdmi cable': 'كابل HDMI', 'usb cable': 'كابل USB', 'power cable': 'كابل طاقة', 'extension cable': 'وصلة تمديد', 'power strip': 'مشترك كهرباء',
  'power bank': 'بطارية متنقلة', battery: 'بطارية', ups: 'مزود طاقة احتياطي',
  'hard drive': 'قرص صلب', 'hard disk': 'قرص صلب', 'external hard drive': 'قرص صلب خارجي', 'external drive': 'قرص خارجي', ssd: 'قرص SSD', 'external ssd': 'قرص SSD خارجي', 'flash drive': 'ذاكرة فلاش', 'usb flash drive': 'ذاكرة فلاش', 'usb drive': 'ذاكرة فلاش', 'memory card': 'بطاقة ذاكرة', 'sd card': 'بطاقة SD', 'card reader': 'قارئ بطاقات', nas: 'خادم تخزين شبكي', storage: 'وحدة تخزين',
  printer: 'طابعة', scanner: 'ماسح ضوئي', 'label printer': 'طابعة ملصقات', shredder: 'آلة تمزيق',
  router: 'موجه شبكة', switch: 'محول شبكة', 'access point': 'نقطة وصول', modem: 'مودم', firewall: 'جدار حماية', 'network switch': 'محول شبكة',
  bag: 'حقيبة', 'laptop bag': 'حقيبة حاسوب', backpack: 'حقيبة ظهر', sleeve: 'غلاف', case: 'غلاف', cover: 'غطاء', stand: 'حامل', 'laptop stand': 'حامل حاسوب', 'monitor stand': 'حامل شاشة', 'monitor arm': 'ذراع شاشة',
  'mouse pad': 'لوحة فأرة', mousepad: 'لوحة فأرة', 'desk mat': 'لوحة مكتب', 'privacy screen': 'شاشة خصوصية', 'screen protector': 'واقي شاشة',
  'gaming console': 'جهاز ألعاب', console: 'جهاز ألعاب', controller: 'يد تحكم', drone: 'طائرة مسيرة', gimbal: 'مثبت كاميرا', 'sim card': 'شريحة اتصال',
  other: 'أخرى', accessory: 'ملحق', device: 'جهاز',
};

const COLOURS: Record<string, string> = {
  black: 'أسود', white: 'أبيض', silver: 'فضي', gold: 'ذهبي', 'rose gold': 'ذهبي وردي', gray: 'رمادي', grey: 'رمادي', 'space gray': 'رمادي فلكي', 'space grey': 'رمادي فلكي',
  'space black': 'أسود فلكي', midnight: 'أزرق ليلي', starlight: 'ضوء النجوم', 'sky blue': 'أزرق سماوي', blue: 'أزرق', 'dark blue': 'أزرق داكن', 'light blue': 'أزرق فاتح', navy: 'كحلي',
  red: 'أحمر', green: 'أخضر', 'dark green': 'أخضر داكن', yellow: 'أصفر', orange: 'برتقالي', pink: 'وردي', purple: 'بنفسجي', violet: 'بنفسجي', brown: 'بني', beige: 'بيج',
  graphite: 'جرافيتي', 'natural titanium': 'تيتانيوم طبيعي', titanium: 'تيتانيوم', 'black titanium': 'تيتانيوم أسود', 'white titanium': 'تيتانيوم أبيض', 'desert titanium': 'تيتانيوم صحراوي',
  'blue titanium': 'تيتانيوم أزرق', 'deep purple': 'بنفسجي داكن', 'sierra blue': 'أزرق سييرا', 'pacific blue': 'أزرق المحيط', 'alpine green': 'أخضر جبلي', 'midnight green': 'أخضر ليلي',
  coral: 'مرجاني', lavender: 'خزامي', mint: 'نعناعي', teal: 'أزرق مخضر', cream: 'كريمي', charcoal: 'فحمي', transparent: 'شفاف', clear: 'شفاف', multicolor: 'متعدد الألوان', multicolour: 'متعدد الألوان',
};

const lookup = (table: Record<string, string>, text: string): string => (getLanguage() === 'ar' ? table[text.trim().toLowerCase()] ?? text : text);

export const itemType = (type: string): string => lookup(ITEM_TYPES, type);

export const bareColour = (stored: string): string => stored.replace(/\s*\?\s*$/, '');
export const colour = (stored: string): string => lookup(COLOURS, bareColour(stored));

const ARABIC = /[؀-ۿ]/;
const LATIN = /[A-Za-z]/;
const DASH = /[-–—]/g;

export function splitBilingual(text: string): { english: string; arabic: string } | null {
  const value = text.trim();
  for (const dash of value.matchAll(DASH)) {
    const first = value.slice(0, dash.index).trim();
    const second = value.slice(dash.index + 1).trim();
    if (!first || !second) continue;
    if (!ARABIC.test(first) && LATIN.test(first) && ARABIC.test(second) && !LATIN.test(second)) return { english: first, arabic: second };
    if (ARABIC.test(first) && !LATIN.test(first) && !ARABIC.test(second) && LATIN.test(second)) return { english: second, arabic: first };
  }
  return null;
}

export function localValue(text: string, arabic = ''): string {
  if (getLanguage() === 'ar') return arabic.trim() || splitBilingual(text)?.arabic || text;
  const english = splitBilingual(text)?.english ?? text;
  return english.trim() ? english : arabic.trim();
}
