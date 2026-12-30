'use strict';

/*
 * Offline curated/draft data for mOne Phase 1.
 * Every factual record carries explicit verification status and source notes
 * per PDF Plan Sections 2, 7, 8, 9 and Appendix C.
 */
window.MONE_DATA = Object.freeze({
  villageStats: Object.freeze([
    { value: '~1,829', labelEn: 'Residents', labelHi: 'निवासी' },
    { value: '2.58 km²', labelEn: 'Area', labelHi: 'क्षेत्रफल' },
    { value: '291', labelEn: 'Households', labelHi: 'परिवार' },
    { value: '63%', labelEn: 'Literacy', labelHi: 'साक्षरता' }
  ]),
  statsStatus: 'Draft — verify with local Census / Panchayat records',

  places: Object.freeze([
    {
      id: 'chhath-ghat',
      icon: '🌅',
      category: 'Landmark',
      name: 'Chhath Ghat',
      description: 'Village pond and community gathering point for Chhath Puja.',
      status: 'draft',
      source: 'Existing village profile',
      lastVerified: 'Awaiting local review',
      coordinates: null
    },
    {
      id: 'shiv-mandir',
      icon: '🛕',
      category: 'Worship',
      name: 'Shiv Mandir',
      description: 'Merahi’s oldest temple on Sharmaji Chowk Road.',
      status: 'draft',
      source: 'Existing village profile',
      lastVerified: 'Awaiting local review',
      coordinates: null
    },
    {
      id: 'ram-janki-mandir',
      icon: '🛕',
      category: 'Worship',
      name: 'Ram Janki Durga Shiv Mandir',
      description: 'Village landmark temple and annual fair site.',
      status: 'draft',
      source: 'Existing village profile',
      lastVerified: 'Awaiting local review',
      coordinates: null
    },
    {
      id: 'brahma-baba',
      icon: '🌳',
      category: 'Sacred Site',
      name: 'Brahma Baba',
      description: 'Worshipped peepal tree and local sacred site.',
      status: 'draft',
      source: 'Existing village profile',
      lastVerified: 'Awaiting local review',
      coordinates: null
    },
    {
      id: 'primary-school',
      icon: '🏫',
      category: 'Education',
      name: 'Primary School',
      description: 'Government primary school, Classes 1–5.',
      status: 'draft',
      source: 'Existing village profile',
      lastVerified: 'Awaiting local review',
      coordinates: null
    },
    {
      id: 'phc-jalalpur',
      icon: '🏥',
      category: 'Health',
      name: 'Primary Health Centre, Jalalpur',
      description: 'Nearest government health facility serving the area.',
      status: 'draft',
      source: 'Existing village profile',
      lastVerified: 'Awaiting local review',
      coordinates: null
    },
    {
      id: 'maa-kali-mandir',
      icon: '🛕',
      category: 'Worship',
      name: 'Maa Kali Mandir',
      description: 'Temple on Hasanpura Road.',
      status: 'draft',
      source: 'Existing village profile',
      lastVerified: 'Awaiting local review',
      coordinates: null
    },
    {
      id: 'pakari-panchayat',
      icon: '🏛️',
      category: 'Government',
      name: 'Pakari Panchayat',
      description: 'Gram panchayat under which Merahi falls.',
      status: 'draft',
      source: 'Existing village profile',
      lastVerified: 'Awaiting local review',
      coordinates: null
    }
  ]),

  // Curated offline plant reference library (fallback for AI Plant Scanner).
  plants: Object.freeze([
    {
      id: 'paddy',
      commonEn: 'Paddy / Rice (धान)',
      scientific: 'Oryza sativa',
      family: 'Poaceae',
      season: 'Kharif',
      notes: 'Major staple crop in Siwan/Bihar. Monitor for stem borer, leaf folder, and blast after humid spells.',
      care: 'Maintain appropriate spacing, balanced soil-test nutrients, and timely drainage/moisture control.',
      safety: 'Educational summary only. Confirm pest/disease diagnosis with a local KVK or agriculture officer before spraying.',
      source: 'Draft baseline — pending KVK/agronomist citation'
    },
    {
      id: 'wheat',
      commonEn: 'Wheat (गेहूँ)',
      scientific: 'Triticum aestivum',
      family: 'Poaceae',
      season: 'Rabi',
      notes: 'Key winter cereal crop. Watch for aphids, yellow/brown rust, and weed competition in early stages.',
      care: 'Line sowing at recommended spacing; critical irrigation at crown-root initiation (~21 days) and grain filling.',
      safety: 'Educational summary only. Never apply unverified chemical doses.',
      source: 'Draft baseline — pending KVK/agronomist citation'
    },
    {
      id: 'neem',
      commonEn: 'Neem (नीम)',
      scientific: 'Azadirachta indica',
      family: 'Meliaceae',
      season: 'Perennial tree',
      notes: 'Common shade and farm-boundary tree in Bihar.',
      care: 'Deep-rooted, drought-tolerant once established. Avoid waterlogging in young saplings.',
      safety: 'Do NOT ingest neem oil or self-prescribe herbal treatments from an app without medical guidance.',
      source: 'Draft baseline — pending expert review'
    },
    {
      id: 'tulsi',
      commonEn: 'Holy Basil / Tulsi (तुलसी)',
      scientific: 'Ocimum tenuiflorum',
      family: 'Lamiaceae',
      season: 'Perennial / seasonal',
      notes: 'Widely grown aromatic courtyard plant; distinct square stem and opposite leaves.',
      care: 'Prefers well-drained soil and bright sunlight; avoid overwatering.',
      safety: 'Lookalikes exist in the mint family. Never use AI alone to decide edibility or medicinal use.',
      source: 'Draft baseline — pending expert review'
    },
    {
      id: 'mustard',
      commonEn: 'Mustard (सरसों)',
      scientific: 'Brassica juncea',
      family: 'Brassicaceae',
      season: 'Rabi',
      notes: 'Important oilseed crop; watch for aphids during cloudy winter weather and flowering.',
      care: 'Requires moderate irrigation and timely thinning for airflow.',
      safety: 'Confirm pesticide decisions with local agriculture department advisories.',
      source: 'Draft baseline — pending KVK/agronomist citation'
    }
  ]),

  crops: Object.freeze({
    'धान / Paddy': [
      ['Planning', 'Field preparation, seed selection and nursery planning.', '7–14 days before sowing'],
      ['Sowing / Transplanting', 'Maintain appropriate spacing and healthy seedlings.', 'Season dependent'],
      ['Water', 'Keep soil adequately moist; avoid unnecessary standing water where the crop stage does not require it.', 'As needed'],
      ['Nutrition', 'Use soil-test-based fertilizer recommendations.', 'At recommended stages'],
      ['Pest Watch', 'Inspect leaves and stems twice weekly; act early after verified diagnosis.', 'Weekly'],
      ['Harvest', 'Harvest at appropriate grain maturity and safe moisture.', 'Crop maturity']
    ],
    'गेहूँ / Wheat': [
      ['Planning', 'Choose locally suitable variety and prepare a fine, level seedbed.', 'Before sowing'],
      ['Sowing', 'Use recommended seed rate and line sowing (बुवाई से कटाई तक ध्यान दें).', 'Nov–Dec'],
      ['Irrigation', 'Critical irrigation stages include crown-root initiation and later grain filling stages.', 'Stage based'],
      ['Nutrition', 'Base fertilizer on soil test and local recommendations.', 'At sowing / top dressing'],
      ['Pest Watch', 'Monitor aphid and rust/disease symptoms.', 'Weekly'],
      ['Harvest', 'Harvest when crop reaches physiological maturity and grain moisture is suitable.', 'Mar–Apr']
    ],
    'सब्ज़ी / Vegetables': [
      ['Planning', 'Select crop by season, soil, water availability and market demand.', 'Before sowing'],
      ['Sowing', 'Use healthy seed/seedling and proper spacing.', 'Crop dependent'],
      ['Irrigation', 'Prefer measured irrigation and avoid prolonged leaf wetness.', 'As needed'],
      ['Nutrition', 'Use compost and soil-test-based nutrients.', 'Stage based'],
      ['Pest Watch', 'Inspect undersides of leaves and new growth.', '2–3 times/week'],
      ['Harvest', 'Pick at market-appropriate maturity and handle gently.', 'Crop dependent']
    ]
  }),

  notices: Object.freeze([
    { icon: '🌾', title: 'PM-KISAN Portal', description: 'Check official PM-KISAN eligibility, registration and instalment status.', url: 'https://pmkisan.gov.in/' },
    { icon: '🌱', title: 'Bihar Agriculture Department', description: 'Official state agriculture schemes, DBT advisories and notices.', url: 'https://dbtagriculture.bihar.gov.in/' },
    { icon: '🧑‍🌾', title: 'mKisan / ICAR Advisory', description: 'Government agricultural advisory and expert-support resources.', url: 'https://mkisan.gov.in/' },
    { icon: '📊', title: 'AGMARKNET', description: 'Official agricultural market price and arrival portal.', url: 'https://agmarknet.gov.in/home' }
  ]),

  marketResources: Object.freeze([
    { title: 'AGMARKNET', description: 'Government agricultural market prices and arrivals.', url: 'https://agmarknet.gov.in/home' },
    { title: 'e-NAM', description: 'National Agriculture Market portal.', url: 'https://www.enam.gov.in/web/' },
    { title: 'Bihar Horticulture', description: 'State horticulture services and scheme information.', url: 'https://horticulture.bihar.gov.in/' }
  ]),

  broadcasts: Object.freeze([
    { level: 'NORMAL', title: 'No active emergency broadcast', description: 'Live broadcast feed requires backend setup. Check official government alerts during emergencies.', url: '' },
    { level: 'INFO', title: 'National Emergency Numbers', description: '112 National Emergency • 108 Ambulance • 101 Fire • 100 Police.', url: 'tel:112' }
  ]),

  socialChannels: Object.freeze([
    { icon: '📝', title: 'Merahi Blog', description: 'Village, farming and green living articles (external site).', url: 'https://merahi-village.github.io/blog/', verified: true },
    { icon: '▶️', title: 'YouTube', description: 'Official village channel link pending verification.', url: '', verified: false },
    { icon: 'f', title: 'Facebook', description: 'Official community page link pending verification.', url: '', verified: false },
    { icon: '◎', title: 'Instagram', description: 'Official photo updates link pending verification.', url: '', verified: false }
  ]),

  aboutFacts: Object.freeze([
    { label: '📍 Location', value: 'Hasanpura Block, Siwan District, Bihar, India' },
    { label: '🌾 Character', value: 'Primarily agricultural village with paddy, wheat and seasonal vegetables.' },
    { label: '🏫 School', value: 'Village government primary school (verify exact founding year locally).' },
    { label: '📮 PIN', value: '841240' },
    { label: '📧 Contact / Grievance', value: 'merahivillage@gmail.com' }
  ])
});
