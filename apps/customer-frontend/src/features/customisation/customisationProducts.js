
/**
 * Registry of 3D Customisable Products for the Customer Hub.
 * Strict Scope: Name Keychain and Phone & Pen Stand.
 */
const BASE_PRODUCTS = [
  {
    id: 'name-keychain',
    name: 'Name Keychain',
    subtitle: 'Dual-Color Typography Keychain',
    description: 'Create personalised name keychains with custom text, fonts and styles.',
    longDescription: 'Design a bespoke keychain with multi-layer color combinations, custom typography, adjustable thicknesses, and articulated joint options. Preview in interactive 3D and order direct.',
    priceHint: 'From ₹199',
    badge: 'Most Popular',
    badgeTone: 'gold',
    status: 'active',
    route: '/customise',
    image: '/customisation/keychain.webp',
    features: [
      'Interactive 3D geometry engine',
      'Dual-color print combinations',
      'Articulated letter links & charms',
      'High-durability PLA material',
    ],
    ctaText: 'Customise Now',
  },
  /* Phone & Pen Stand commented out per client request
  {
    id: 'phone-pen-stand',
    name: 'Phone & Pen Stand',
    subtitle: 'Modular Desktop Docks & Organisers',
    description: 'Design personalised phone stands, pen holders and combined desk organisers.',
    longDescription: 'Craft an industrial-grade desk dock tailored to your smartphone and workspace. Choose your layout, personalize with custom embossed text or logos, and preview with real-time solid rendering.',
    priceHint: 'From ₹500',
    badge: 'New Studio',
    badgeTone: 'emerald',
    status: 'active',
    route: '/customise/stand',
    image: '/hero-2.webp',
    features: [
      '5 Studio configurations (Phone, Pen, Combined)',
      'Custom embossed name or corporate logo',
      '9 Premium finishes (Marble, Metallic, Matte)',
      'Exact volumetric pricing & STL generation',
    ],
    ctaText: 'Customise Now',
  },
  */
  {
    id: 'name-charms',
    name: 'Initial & Name Charms',
    subtitle: 'Round, Heart & Licence Plate Charms',
    description: 'Design a charm with a big initial and a name: round disc, circle name, heart or licence plate.',
    longDescription: 'Pick from five charm styles, choose up to three colours, add an optional NFC sticker pocket, and preview it in 3D with the colours exploded apart. Signed-in customers can download the STL free.',
    priceHint: 'From ₹50',
    badge: 'New',
    badgeTone: 'gold',
    status: 'active',
    route: '/customise/name-charms',
    image: '/customisation/charms.png',
    features: [
      '5 styles: initial, initial at the centre, circle, heart, licence plate',
      'Up to 3 colours with a live Explode view',
      'Optional NFC sticker pocket in the back',
      'Free STL download with an account',
    ],
    ctaText: 'Customise Now',
  },
  {
    id: 'nameplate',
    name: 'Custom Nameplate',
    subtitle: 'Architectural & Desk Nameplates',
    description: 'Design bespoke desk, door and wall-mounted nameplates with custom 3D typography and emblems.',
    longDescription: 'Craft elegant executive desk plaques, house door signs, or LED-style nameplates. Features 20 silhouette shapes, 70+ curated fonts including Tamil script, multi-line vector text, and realistic PBR finishes.',
    priceHint: 'From ₹550',
    badge: 'New Studio',
    badgeTone: 'gold',
    status: 'active',
    route: '/customise/nameplate',
    image: '/customisation/nameplate.webp',
    features: [
      '10 Plate types & 20 silhouette shapes',
      'Multi-line text & 70+ fonts with Tamil support',
      'Raised, engraved, or cut-out diffuser modes',
      'Freestanding desk stands & wall mounts',
    ],
    ctaText: 'Customise Now',
  },
  {
    id: 'qr-stand',
    name: 'Custom QR Stand',
    subtitle: 'Interactive 3D QR Code Display Stands',
    description: 'Design premium 3D printable QR stands for UPI payments, Wi-Fi access, business websites, and social links.',
    longDescription: 'Create high-precision 3D QR code stands with multi-color printing, custom base pedestals, center logos, and embossed text. Features 12 templates, live optical scan verification, and exact volumetric pricing.',
    priceHint: 'From ₹350',
    badge: 'New Studio',
    badgeTone: 'emerald',
    status: 'active',
    route: '/customise/qr-stand',
    image: '/customisation/qr.webp',
    features: [
      '12 Display templates (Desk, Wedge, Wall, Counter)',
      'UPI, Wi-Fi, WhatsApp, Social & URL payloads',
      'Multi-color 3D dual-extrusion & embossed text',
      'Optical QR scan validation before export',
    ],
    ctaText: 'Customise Now',
  },
]

// The lamp creator is the only lamp card (the old Photo Lamp is removed).
const LITHOPHANE_LAMP_CREATOR_CARD = {
  id: 'photo-lamp',
  name: '3D Lithophane Lamp',
  subtitle: 'Lithophane Lamp Creator',
  description: 'Upload a photo and watch your glowing 3D lithophane lamp build live.',
  longDescription: 'Crop and tone your photo, set the lamp size and thickness, and see it live in 3D with the light on. More lamp shapes are being added one at a time.',
  priceHint: 'From ₹799',
  badge: 'New',
  badgeTone: 'gold',
  status: 'active',
  route: '/lithophane-lamp',
  image: '/customisation/lamp.webp',
  features: [
    'Cylinder lamp with a wraparound photo',
    'Photo crop, zoom, rotate and tone controls',
    'Live 3D preview: explode, cut open, lamp on',
    'STL and 3MF export checked before printing',
  ],
  ctaText: 'Customise Now',
}

export const CUSTOMISATION_PRODUCTS = [...BASE_PRODUCTS, LITHOPHANE_LAMP_CREATOR_CARD]
