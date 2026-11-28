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
  /** Photo of the OPD sheet this visit was filled from, kept as a report. */
  document_id?: string;
  machine_read?: string[];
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

export type PhotoPhase = 'Pre-treatment' | 'Intra-op' | 'Specimen' | 'Post-op' | 'Follow-up';

export interface ImageRef {
  blob_id: string;
  thumb_id: string;
  width: number;
  height: number;
}

/** A clinical photograph. The image itself lives encrypted in the blob store. */
export interface Photo extends Base, ImageRef {
  patient_id: string;
  taken_on: string;
  site?: string;
  phase?: PhotoPhase;
  description?: string;
}

export type ReportKind = 'Registration slip' | 'OPD notes' | 'Operative notes' | 'HPR' | 'FNAC' | 'CT' | 'MRI' | 'PET-CT' | 'USG' | 'Mammogram' | 'Endoscopy' | 'Bloods' | 'Discharge summary' | 'Referral letter' | 'Other';

/** A captured report: one or more page images, and the text read from them on the phone. */
export interface ReportDoc extends Base {
  patient_id: string;
  kind: ReportKind;
  date: string;
  lab?: string;
  notes?: string;
  pages: ImageRef[];
  text?: string;
  text_source?: 'ocr' | 'pdf' | 'typed';
  hpr_id?: string;
}

export type PresentAbsent = 'Present' | 'Absent' | 'Indeterminate';

export interface HprReport extends Base {
  patient_id: string;
  diagnosis_id?: string;
  document_id?: string;
  date: string;
  lab?: string;
  report_no?: string;
  specimen_type?: 'Biopsy' | 'Core biopsy' | 'Excision' | 'Resection' | 'Frozen section' | 'Cytology';
  specimen?: string;
  histology?: string;
  grade?: string;
  tumour_size?: string;
  doi_mm?: string;
  lvi?: PresentAbsent;
  pni?: PresentAbsent;
  margin_status?: 'Free' | 'Close' | 'Involved';
  closest_margin_mm?: string;
  nodes_examined?: string;
  nodes_positive?: string;
  ene?: PresentAbsent;
  yp?: boolean;
  pt?: string;
  pn?: string;
  er?: string;
  pr?: string;
  her2?: string;
  ki67?: string;
  biomarkers?: string;
  molecular?: string;
  comments?: string;
  /** Fields that were filled by the on-device text reader and not yet changed by hand. */
  machine_read?: string[];
  verified?: boolean;
  staging_id?: string;
}

export type TaskType =
  | 'Call'
  | 'HPR pending'
  | 'Report pending'
  | 'Surgery planning'
  | 'Post-op review'
  | 'Drain removal'
  | 'Suture removal'
  | 'MDT'
  | 'Referral'
  | 'Other';

export interface Task extends Base {
  patient_id?: string;
  type: TaskType;
  due_date: string;
  reason?: string;
  status: 'Open' | 'Done' | 'Cancelled';
  done_at?: string;
  history?: { at: string; action: string }[];
}

export type SurgeryRole = 'Primary surgeon' | 'Assisted' | 'Supervised' | 'Joint';

/** One operation in the operative logbook. */
export interface Surgery extends Base {
  patient_id: string;
  diagnosis_id?: string;
  date: string;
  hospital?: string;
  procedure: string;
  indication?: string;
  role?: SurgeryRole;
  urgency?: 'Elective' | 'Emergency';
  anaesthesia?: string;
  approach?: string;
  neck_dissection?: string;
  reconstruction?: string;
  findings?: string;
  steps?: string;
  blood_loss_ml?: string;
  duration_min?: string;
  drains?: string;
  specimen?: string;
  complications?: string;
  notes?: string;
  document_id?: string;
  machine_read?: string[];
  verified?: boolean;
}

export interface Tables {
  patients: Patient;
  diagnoses: Diagnosis;
  stagings: Staging;
  opd_visits: OpdVisit;
  follow_ups: FollowUp;
  hospitals: Hospital;
  photos: Photo;
  documents: ReportDoc;
  hpr_reports: HprReport;
  tasks: Task;
  surgeries: Surgery;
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
  'photos',
  'documents',
  'hpr_reports',
  'tasks',
  'surgeries',
  'audit_log',
  'settings'
];
