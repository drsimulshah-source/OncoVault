import { PatientStatus } from './types';

// System -> Site -> Subsites. Editable in a later version; kept here as the starting list.
export const CANCER_TREE: Record<string, Record<string, string[]>> = {
  'Head & Neck': {
    'Oral cavity': ['Tongue', 'Buccal mucosa', 'Gingivobuccal sulcus', 'Lower alveolus', 'Upper alveolus', 'Floor of mouth', 'Hard palate', 'Retromolar trigone', 'Lip'],
    Oropharynx: ['Base of tongue', 'Tonsil', 'Soft palate', 'Posterior pharyngeal wall'],
    Hypopharynx: ['Pyriform sinus', 'Post-cricoid', 'Posterior pharyngeal wall'],
    Larynx: ['Supraglottis', 'Glottis', 'Subglottis'],
    Nasopharynx: [],
    'Nasal cavity & PNS': ['Maxillary sinus', 'Ethmoid', 'Nasal cavity'],
    'Salivary gland': ['Parotid', 'Submandibular', 'Minor salivary'],
    Thyroid: [],
    'Neck nodes (unknown primary)': [],
    Skin: [],
    Other: []
  },
  Breast: { Breast: ['Upper outer', 'Upper inner', 'Lower outer', 'Lower inner', 'Central', 'Axillary tail'], 'Male breast': [] },
  GI: {
    Esophagus: ['Cervical', 'Upper thoracic', 'Middle thoracic', 'Lower thoracic', 'GE junction'],
    Stomach: ['Cardia', 'Fundus', 'Body', 'Antrum', 'Pylorus'],
    'Small bowel': ['Duodenum', 'Jejunum', 'Ileum'],
    Appendix: [],
    'GIST / NET': []
  },
  HPB: { Liver: [], Gallbladder: [], 'Biliary tract': ['Hilar', 'Distal CBD', 'Intrahepatic'], Pancreas: ['Head', 'Body', 'Tail'], Ampulla: [] },
  Colorectal: {
    Colon: ['Caecum', 'Ascending', 'Hepatic flexure', 'Transverse', 'Splenic flexure', 'Descending', 'Sigmoid'],
    Rectum: ['Upper', 'Mid', 'Low'],
    'Anal canal': []
  },
  Gynaecological: { Ovary: [], Endometrium: [], Cervix: [], Vulva: [], Vagina: [], 'Fallopian tube / Peritoneum': [] },
  Genitourinary: { Kidney: [], Bladder: [], Prostate: [], Testis: [], Penis: [], 'Upper tract urothelial': [] },
  Thoracic: { Lung: [], Mediastinum: ['Thymus'], Pleura: [], 'Chest wall': [] },
  Sarcoma: { 'Soft tissue — extremity': [], 'Soft tissue — trunk': [], Retroperitoneum: [], Bone: [] },
  Skin: { Melanoma: [], 'Squamous cell carcinoma': [], 'Basal cell carcinoma': [], Other: [] },
  CNS: { Brain: [], Spine: [] },
  Endocrine: { Thyroid: [], Adrenal: [], Parathyroid: [], 'Neuroendocrine': [] },
  'Metastatic / Unknown primary': { 'Unknown primary': [], 'Metastatic disease': [] },
  Benign: { 'Benign lesion': [] },
  Others: { Other: [] }
};

export const SYSTEMS = Object.keys(CANCER_TREE);

export const STATUSES: PatientStatus[] = [
  'New OPD',
  'Workup ongoing',
  'Diagnosis confirmed',
  'Treatment planned',
  'Preoperative',
  'Postoperative',
  'On chemotherapy',
  'On radiotherapy',
  'Surveillance',
  'Recurrence',
  'Palliative',
  'Lost to follow-up',
  'Referred elsewhere',
  'Deceased'
];

export const INVESTIGATIONS = ['Biopsy', 'FNAC', 'CECT', 'MRI', 'PET-CT', 'USG', 'OPG', 'Mammogram', 'Chest X-ray', 'Bloods', 'Endoscopy', 'Tumour markers'];

export const HISTOLOGIES = [
  'Squamous cell carcinoma',
  'Adenocarcinoma',
  'Invasive ductal carcinoma (NST)',
  'Invasive lobular carcinoma',
  'Papillary carcinoma',
  'Follicular carcinoma',
  'Medullary carcinoma',
  'Mucoepidermoid carcinoma',
  'Adenoid cystic carcinoma',
  'Neuroendocrine tumour',
  'GIST',
  'Melanoma',
  'Sarcoma',
  'Lymphoma',
  'Carcinoma in situ',
  'Benign'
];

export const FOLLOWUP_CHIPS: { label: string; days: number }[] = [
  { label: '1 wk', days: 7 },
  { label: '2 wk', days: 14 },
  { label: '1 mo', days: 30 },
  { label: '3 mo', days: 91 },
  { label: '6 mo', days: 182 },
  { label: '1 yr', days: 365 }
];

export interface Template {
  name: string;
  visit_type: 'New' | 'Follow-up' | 'Post-op' | 'Review';
  fields: Partial<Record<'chief_complaint' | 'history' | 'examination' | 'assessment' | 'plan' | 'followup_advice', string>>;
  reason?: string;
}

export const TEMPLATES: Template[] = [
  { name: 'General — new', visit_type: 'New', fields: {} },
  {
    name: 'Oral cavity — new',
    visit_type: 'New',
    fields: {
      history: 'Lesion for __ months. Pain: __. Habits: tobacco __ / smoking __ / alcohol __. Trismus: __.',
      examination: 'Site: __. Size: __ x __ cm. Type: ulceroproliferative / ulcerative / exophytic. Extent: __. Mouth opening: __ fingers. Neck nodes: __.',
      plan: 'Biopsy, CECT / MRI face and neck, OPG as needed. Review with reports.'
    },
    reason: 'Biopsy and imaging review'
  },
  {
    name: 'Breast — new',
    visit_type: 'New',
    fields: {
      history: 'Lump for __ months. Nipple discharge: __. Family history: __. Menstrual status: __.',
      examination: 'Side: __. Quadrant: __. Size: __ x __ cm. Skin: __. Fixity: __. Axilla: __. Contralateral breast and axilla: __.',
      plan: 'Mammogram / USG, core biopsy with ER/PR/HER2. Review with reports.'
    },
    reason: 'Biopsy and imaging review'
  },
  {
    name: 'Thyroid — new',
    visit_type: 'New',
    fields: {
      history: 'Swelling for __ months. Voice change: __. Compressive symptoms: __.',
      examination: 'Nodule: __ side, __ cm. Moves with deglutition. Neck nodes: __.',
      plan: 'USG neck (TIRADS), FNAC, TFT. Review with reports.'
    },
    reason: 'FNAC review'
  },
  {
    name: 'Follow-up',
    visit_type: 'Follow-up',
    fields: {
      history: 'No new complaints.',
      examination: 'Local site: healed, no evidence of disease. Neck / regional nodes: not palpable.',
      assessment: 'No evidence of disease.',
      plan: 'Continue surveillance.'
    },
    reason: 'Routine surveillance'
  },
  {
    name: 'Post-op review',
    visit_type: 'Post-op',
    fields: {
      history: 'POD __. Pain controlled. Oral intake: __.',
      examination: 'Wound: __. Drain output: __ ml. Flap: __.',
      plan: 'Drain / suture removal: __. HPR awaited.'
    },
    reason: 'Post-op review'
  }
];
