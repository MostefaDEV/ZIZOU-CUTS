/**
 * Brand configuration — the one place to rename the shop or change its look.
 *
 * Everything here is a *default*. Things Zizu edits from the admin side
 * (hours, prices, products, social links, logo, address) are stored in the
 * database after the first run; changing them here only affects a fresh
 * database (see `npm run seed`).
 */
module.exports = {
  // Shown in the hero, the browser tab, the Telegram messages and the QR card.
  name: 'Zizou Hairstyle',
  barberName: 'Zizou',
  city: 'Annaba',

  // Short tagline per language.
  tagline: {
    fr: 'Coupes nettes, dégradés précis. Annaba.',
    en: 'Clean cuts, sharp fades. Annaba.',
    ar: 'قصّات نظيفة وتدرّج دقيق. عنابة.',
  },

  // Colours used by the whole site (CSS custom properties are generated from these).
  colors: {
    bg: '#15110D', // leather-chair brown, the page background
    surface: '#201A14', // cards and panels
    raised: '#2C241C', // inputs, hovered cards
    line: '#3D3226', // borders
    brass: '#D9A441', // the accent: buttons, highlights
    brassLight: '#F0C96A',
    cream: '#F3EAD9', // main text
    muted: '#B4A691', // secondary text (AA contrast on bg)
    poleRed: '#C8202F', // classic barber-pole stripes
    poleBlue: '#2456A6',
    neon: '#FF4D5E', // the "OUVERT" neon sign
  },

  defaultLanguage: 'fr', // fr | en | ar
  languages: ['fr', 'ar', 'en'],

  timeZone: 'Africa/Algiers',
  currency: 'DA',

  // Booking rules
  slotMinutes: 30, // one haircut = one slot
  bookingDaysAhead: 14, // how far ahead clients can book
  minLeadMinutes: 10, // a slot must start at least this many minutes from now
  maxActiveBookingsPerPhone: 2, // pending + accepted upcoming requests per phone

  // Loyalty
  loyaltyGoal: 10, // the 10th haircut is the gift
  giftSuggestions: {
    fr: ['Coupe offerte', 'Protéine', 'Créatine'],
    en: ['Free haircut', 'Protein', 'Creatine'],
    ar: ['حلاقة مجانية', 'بروتين', 'كرياتين'],
  },

  // Defaults copied into the database on first run.
  defaults: {
    // 0 = Sunday … 6 = Saturday. Times are in Africa/Algiers.
    // day: 0 = Sunday … 6 = Saturday. Closed on Sundays.
    hours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '12:00', close: '21:00', closed: day === 0 })),
    socials: {
      instagram: 'https://instagram.com/zizu.cuts',
      tiktok: 'https://www.tiktok.com/@zizu.cuts',
      facebook: 'https://facebook.com/zizu.cuts',
      whatsapp: '213550000000', // international format, digits only
    },
    address: {
      line: 'Rue Exemple, Centre-ville, Annaba 23000',
      mapQuery: 'Annaba, Algeria',
    },
    services: [
      { name: { fr: 'Coupe homme', en: 'Haircut', ar: 'حلاقة الشعر' }, price: 600 },
      { name: { fr: 'Dégradé (fade)', en: 'Skin fade', ar: 'تدرّج (فايد)' }, price: 800 },
      { name: { fr: 'Barbe', en: 'Beard trim', ar: 'تهذيب اللحية' }, price: 400 },
      { name: { fr: 'Coupe + barbe', en: 'Haircut + beard', ar: 'حلاقة + لحية' }, price: 1000 },
      { name: { fr: 'Coupe enfant', en: 'Kids haircut', ar: 'حلاقة أطفال' }, price: 400 },
    ],
    products: [
      {
        name: 'Matte Clay',
        photo: 'matte-clay.jpg', // file in src/db/default-photos
        description: {
          fr: 'Tenue forte, fini mat. Pour les coiffures texturées.',
          en: 'Strong hold, matte finish. For textured styles.',
          ar: 'تثبيت قوي ولمسة مطفية. للتسريحات ذات الملمس.',
        },
      },
      {
        name: 'Beard Oil',
        photo: 'beard-oil.jpg',
        description: {
          fr: 'Adoucit la barbe et calme la peau après le rasage.',
          en: 'Softens the beard and calms the skin after a shave.',
          ar: 'يليّن اللحية ويهدّئ البشرة بعد الحلاقة.',
        },
      },
      {
        name: 'Sea Salt Spray',
        photo: 'sea-salt-spray.jpg',
        description: {
          fr: 'Du volume et de la texture avant le séchage.',
          en: 'Volume and texture before blow-drying.',
          ar: 'حجم وملمس قبل التجفيف.',
        },
      },
    ],
  },
};
