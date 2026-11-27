export interface Base {
  id: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export type Sex = 'M' | 'F' | 'O';

export type PatientStatus =
  | 'New OPD'
  | 'Workup ongoing'
  | 'Diagnosis confirmed'
  | 'Treatment planned'
  | 'Preoperative'
  | 'Postoperative'
  | 'On chemotherapy'
  | 'On radiotherapy'
  | 'Surveillance'
  | 'Recurrence'
  | 'Palliative'
  | 'Lost to follow-up'
  | 'Referred elsewhere'
  | 'Deceased';

export interface Patient extends Base {
  code: string;
  name: string;
  sex: Sex;
  dob?: string;
  age?: number;
  age_recorded_on?: string;
  mobile: string;
  alt_mobile?: string;
  whatsapp?: boolean;
  city?: string;
  address?: string;
  occupation?: string;
  referral_source?: string;
  referring_doctor?: string;
  uhid?: string;
  uhid_hospital?: string;
  status: PatientStatus;
  consent_records?: string; // date consent recorded
  consent_photos?: boolean;
  consent_whatsapp?: boolean;
  private_note?: string;
}

export interface Diagnosis extends Base {
  patient_id: string;
  system: string;
  site?: string;
  subsite?: string;
  laterality?: 'Right' | 'Left' | 'Bilateral' | 'Midline' | 'NA';
  histology?: string;
  grade?: string;
  date_of_diagnosis?: string;
  intent?: 'Curative' | 'Palliative' | 'Undecided';
  biomarkers?: string;
  comorbidities?: string;
  previous_cancer?: string;
  previous_treatment?: string;
  is_primary: boolean;
}

export interface Staging extends Base {
  diagnosis_id: string;
  patient_id: string;
  kind: 'Clinical' | 'Pathological' | 'Post-neoadjuvant' | 'Recurrence';
  edition?: string;
  t?: string;
  n?: string;
  m?: string;
  stage_group?: string;
  date: string;
}

export interface OpdVisit extends Base {
  patient_id: string;
  date: string;
  hospital?: string;
  visit_type: 'New' | 'Follow-up' | 'Post-op' | 'Review';
  template?: string;
  chief_complaint?: string;
  history?: string;
  examination?: string;
  assessment?: string;
  differential?: string;
  investigations_advised?: string[];
  investigations_reviewed?: string;
  plan?: string;
  surgery_advised?: string;
  referral?: string;
  followup_advice?: string;
  notes?: string;
  next_followup?: string;
}

export type FollowUpStatus = 'Due' | 'Contacted' | 'Booked' | 'Done' | 'Rescheduled' | 'Lost';

export interface FollowUp extends Base {
  patient_id: string;
  due_date: string;
  reason: string;
  source_visit_id?: string;
  status: FollowUpStatus;
  completed_visit_id?: string;
  history?: { at: string; action: string }[];
}

export interface Hospital extends Base {
  name: string;
  kind: 'Hospital' | 'Own clinic' | 'Peripheral OPD';
  city?: string;
}

export interface AuditEntry extends Base {
  table: string;
  record_id: string;
  action: 'create' | 'update' | 'delete' | 'restore' | 'backup' | 'import';
  before?: unknown;
  after?: unknown;
}

export interface Settings extends Base {
  doctor_name: string;
  patient_seq: number;
  default_hospital?: string;
  autolock_minutes: number;
  last_backup_at?: string;
  backup_password?: string;
  backup_reminder_days: number;
}

export interface Tables {
  patients: Patient;
  diagnoses: Diagnosis;
  stagings: Staging;
  opd_visits: OpdVisit;
  follow_ups: FollowUp;
  hospitals: Hospital;
  audit_log: AuditEntry;
  settings: Settings;
}

export type TableName = keyof Tables;
export const TABLES: TableName[] = [
  'patients',
  'diagnoses',
  'stagings',
  'opd_visits',
  'follow_ups',
  'hospitals',
  'audit_log',
  'settings'
];
