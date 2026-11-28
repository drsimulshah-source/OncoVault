// Rule-based reading of OPD sheets and operative notes, on the phone.
// It looks for the usual headings (C/o, O/E, Impression, Plan, Procedure, Findings…)
// and puts the text under each heading into the matching box. Everything it fills is
// marked "machine-read, verify". It reads printed or typed notes; handwriting is not reliable.
import { INVESTIGATIONS } from './data';

type Rule = [key: string, re: RegExp];

function sections(text: string, rules: Rule[]): Record<string, string> {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: Record<string, string[]> = {};
  let cur: string | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let matched = false;
    for (const [key, re] of rules) {
      const m = line.match(new RegExp(`^(?:${re.source})\\s*(?:[:\\-–=.)>]+|\\s{2,}|$)\\s*(.*)$`, 'i'));
      if (m) {
        cur = key;
        out[key] = out[key] || [];
        if (m[1]) out[key].push(m[1]);
        matched = true;
        break;
      }
    }
    if (!matched && cur) out[cur].push(line);
    if (!matched && !cur) (out._pre = out._pre || []).push(line);
  }
  const res: Record<string, string> = {};
  for (const [k, v] of Object.entries(out)) {
    const s = v.join('\n').trim();
    if (s) res[k] = s;
  }
  return res;
}

const OPD_RULES: Rule[] = [
  ['chief_complaint', /c\s*[\/l|1i!]\s*o|chief complaints?|presenting complaints?|complaints?|cc/],
  ['history', /h\s*[\/l|1i!]\s*o|history(?: of present(?:ing)? illness)?|hpi|past history|personal history|habits?/],
  ['examination', /o\s*[\/l|1i!]\s*e|on examination|(?:local |general |clinical )?examination|exam|l\s*[\/l|1i!]\s*e|findings/],
  ['investigations_reviewed', /reports?(?: reviewed)?|investigations? reviewed|results?/],
  ['assessment', /(?:provisional |clinical |final )?diagnosis|impression|assessment|dx|imp/],
  ['inv', /investigations?(?: advised)?|inv(?:estigations)?|tests? advised|work\s*-?\s*up/],
  ['surgery_advised', /surgery advised|(?:planned |proposed )?surgery|operation advised/],
  ['plan', /plan|advice|advised|rx|treatment|management|tt/],
  ['followup_advice', /follow[\s-]*up|review|f\s*[\/l|1i!]\s*u|revisit|next visit/]
];

export interface OpdGuess {
  fields: Partial<Record<'chief_complaint' | 'history' | 'examination' | 'assessment' | 'plan' | 'investigations_reviewed' | 'surgery_advised' | 'followup_advice' | 'notes', string>>;
  investigations: string[];
  otherInvestigations: string[];
  followupDays?: number;
}

const INV_WORDS: [RegExp, string][] = [
  [/\bbiopsy\b/i, 'Biopsy'],
  [/\bfnac\b|fine needle/i, 'FNAC'],
  [/\bcect\b|contrast[- ]enhanced ct|\bct\b(?! scan of the)/i, 'CECT'],
  [/\bmri\b/i, 'MRI'],
  [/pet[\s-]*ct|\bpet\b/i, 'PET-CT'],
  [/\busg\b|ultrasound|sonography/i, 'USG'],
  [/\bopg\b|orthopantom/i, 'OPG'],
  [/mammo/i, 'Mammogram'],
  [/chest x[\s-]*ray|\bcxr\b/i, 'Chest X-ray'],
  [/\bcbc\b|\blft\b|\brft\b|bloods?\b|blood tests?|haemogram|hemogram/i, 'Bloods'],
  [/endoscop|\bogd\b|\begd\b|colonoscop|dl scopy|laryngoscop/i, 'Endoscopy'],
  [/tumou?r markers?|\bcea\b|ca[\s-]?125|ca[\s-]?19|\bpsa\b|\bafp\b/i, 'Tumour markers']
];

export function followupDays(s: string): number | undefined {
  const m = s.match(/(?:after|in|for)?\s*(\d{1,3})\s*(day|days|d|week|weeks|wk|wks|w|month|months|mo|mth|mths|m)\b/i);
  if (!m) return undefined;
  const n = +m[1];
  const u = m[2].toLowerCase();
  if (u.startsWith('w')) return n * 7;
  if (u.startsWith('m')) return n * 30;
  return n;
}

export function parseOpd(text: string): OpdGuess {
  const s = sections(text, OPD_RULES);
  const g: OpdGuess = { fields: {}, investigations: [], otherInvestigations: [] };
  for (const k of ['chief_complaint', 'history', 'examination', 'assessment', 'plan', 'investigations_reviewed', 'surgery_advised', 'followup_advice'] as const) if (s[k]) g.fields[k] = s[k];
  const invText = s.inv || '';
  const planText = (s.plan || '') + '\n' + invText;
  for (const [re, name] of INV_WORDS) if (re.test(invText) || (re.test(planText) && name !== 'Bloods')) g.investigations.push(name);
  g.investigations = [...new Set(g.investigations)].filter((x) => INVESTIGATIONS.includes(x));
  if (invText) {
    for (const part of invText.split(/[,;\n]|\band\b/i).map((x) => x.trim()).filter((x) => x.length > 1)) {
      if (!INV_WORDS.some(([re]) => re.test(part))) g.otherInvestigations.push(part.replace(/^[-•*\d.)\s]+/, ''));
    }
  }
  const fu = s.followup_advice || (text.match(/(?:review|follow[\s-]*up|f\/u|revisit)[^\n]{0,30}/i) || [''])[0];
  const days = fu ? followupDays(fu) : undefined;
  if (days && days <= 730) g.followupDays = days;
  // Text before the first heading is usually the letterhead and patient details, so it is left out.
  if (!Object.keys(g.fields).length && text.trim()) g.fields.notes = text.trim();
  return g;
}

const OT_RULES: Rule[] = [
  ['date', /date(?: of (?:surgery|operation))?|dos/],
  ['indication', /(?:pre[\s-]*op(?:erative)? )?diagnosis|indication|dx/],
  ['procedure', /(?:name of )?(?:procedure|operation|surgery)(?: performed| done| name)?|procedure done/],
  ['anaesthesia', /an(?:a)?esthesia|anaesthetic|ga|la/],
  ['approach', /incision|approach|position(?:ing)?/],
  ['findings', /(?:intra[\s-]*op(?:erative)? |operative )?findings/],
  ['steps', /(?:operative |surgical )?(?:steps|details|technique|description|procedure details|notes)/],
  ['neck_dissection', /neck dissection|nd/],
  ['reconstruction', /reconstruction|flap|closure/],
  ['blood_loss_ml', /(?:estimated |approx(?:imate)?\.? )?blood loss|ebl/],
  ['duration_min', /duration|time taken|operating time/],
  ['drains', /drains?/],
  ['specimen', /specimens?(?: sent)?|sent for (?:hpe|histopathology)|hpe/],
  ['complications', /complications?|intra[\s-]*op(?:erative)? (?:events|complications)/],
  ['notes', /post[\s-]*op(?:erative)? (?:plan|orders|instructions)|plan/]
];

export type OtGuess = Partial<Record<'date' | 'indication' | 'procedure' | 'anaesthesia' | 'approach' | 'findings' | 'steps' | 'neck_dissection' | 'reconstruction' | 'blood_loss_ml' | 'duration_min' | 'drains' | 'specimen' | 'complications' | 'notes', string>>;

export function parseOperative(text: string): OtGuess {
  const s = sections(text, OT_RULES);
  const g: OtGuess = {};
  for (const [k] of OT_RULES) if (s[k]) (g as Record<string, string>)[k] = s[k];
  if (g.blood_loss_ml) {
    const m = g.blood_loss_ml.match(/(\d{1,5})\s*(ml|cc)?/i);
    g.blood_loss_ml = m ? m[1] : undefined;
  } else {
    const m = text.match(/blood loss[^0-9\n]{0,20}(\d{1,5})\s*(?:ml|cc)/i);
    if (m) g.blood_loss_ml = m[1];
  }
  if (g.duration_min) {
    const h = g.duration_min.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)/i);
    const mi = g.duration_min.match(/(\d+)\s*(?:m|min|mins|minutes?)\b/i);
    const tot = (h ? parseFloat(h[1]) * 60 : 0) + (mi ? +mi[1] : 0);
    g.duration_min = tot ? String(Math.round(tot)) : undefined;
  }
  if (g.date) {
    const m = g.date.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
    g.date = m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : undefined;
    if (g.date && isNaN(Date.parse(g.date))) g.date = undefined;
  }
  if (g.procedure) g.procedure = g.procedure.split('\n')[0];
  if (!Object.keys(g).length && text.trim()) g.notes = text.trim();
  for (const k of Object.keys(g) as (keyof OtGuess)[]) if (!g[k]) delete g[k];
  return g;
}

// ---------- New patient: registration slip, OPD card, referral letter ----------
export interface PatientGuess {
  name?: string;
  age?: string;
  sex?: 'M' | 'F' | 'O';
  dob?: string;
  mobile?: string;
  alt_mobile?: string;
  uhid?: string;
  city?: string;
  address?: string;
  referring_doctor?: string;
  occupation?: string;
}

function cleanName(s: string) {
  return s
    .replace(/\b(age|sex|gender|uhid|mrn|reg|mobile|ph|phone|date|dob)\b.*$/i, '')
    .replace(/^(mr|mrs|ms|miss|master|shri|smt|sri|kum)\.?\s+/i, '')
    .replace(/[^A-Za-z .'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b([a-z])([a-z]*)/gi, (_, a: string, b: string) => a.toUpperCase() + b.toLowerCase());
}

function sexOf(s: string): PatientGuess['sex'] {
  const x = s.trim().toLowerCase();
  if (/^(m|male|man)$/.test(x)) return 'M';
  if (/^(f|female|woman)$/.test(x)) return 'F';
  if (/^(o|other|transgender|tg)$/.test(x)) return 'O';
  return undefined;
}

export function parsePatient(raw: string): PatientGuess {
  const t = raw.replace(/\r/g, '').replace(/[|]/g, ' ');
  const g: PatientGuess = {};
  let m: RegExpMatchArray | null;

  if ((m = t.match(/(?:patient(?:'s)?\s*name|name\s*of\s*(?:the\s*)?patient|\bname)\s*[:\-.]?\s*([^\n]{2,60})/i))) {
    const n = cleanName(m[1]);
    if (n.length >= 3) g.name = n;
  }

  // "55/M", "55 Y / Male", "55 yrs M", "Age/Sex: 55/F"
  if ((m = t.match(/\b(\d{1,3})\s*(?:y|yr|yrs|years?)?\s*[\/,\- ]\s*(m|f|male|female|o)\b/i))) {
    if (+m[1] <= 110) g.age = m[1];
    g.sex = sexOf(m[2]);
  }
  if (!g.age && (m = t.match(/\bage\s*(?:\/\s*sex)?\s*[:\-.]?\s*(\d{1,3})/i)) && +m[1] <= 110) g.age = m[1];
  if (!g.sex && (m = t.match(/\b(?:sex|gender)\s*[:\-.]?\s*(male|female|m|f|other)\b/i))) g.sex = sexOf(m[1]);
  if ((m = t.match(/\b(?:dob|d\.o\.b\.?|date of birth)\s*[:\-.]?\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})/i))) {
    const d = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (!isNaN(Date.parse(d))) g.dob = d;
  }

  // Indian mobile numbers: 10 digits starting 6-9, with or without +91 / 0.
  const phones = [...t.matchAll(/(?:\+?91[\s-]?|\b0)?([6-9]\d{4}[\s-]?\d{5})\b/g)].map((x) => x[1].replace(/\D/g, ''));
  const uniq = [...new Set(phones)];
  if (uniq[0]) g.mobile = uniq[0];
  if (uniq[1]) g.alt_mobile = uniq[1];

  if ((m = t.match(/\b(?:uhid|mrn|mr\s*no|cr\s*no|reg(?:istration)?\.?\s*no|opd\s*no|hosp(?:ital)?\.?\s*no|ip\s*no|uid)\.?\s*[:\-#.]?\s*([A-Z0-9][A-Z0-9/\-]{2,})/i))) g.uhid = m[1];

  if ((m = t.match(/\baddress\s*[:\-.]?\s*([^\n]{4,120})/i))) g.address = m[1].trim();
  if ((m = t.match(/\b(?:city|town|place|village|district)\s*[:\-]\s*([A-Za-z][A-Za-z .]{2,40})/i))) g.city = m[1].trim();
  else if (g.address) {
    const parts = g.address.split(',').map((x) => x.replace(/\d{6}/, '').trim()).filter((x) => /^[A-Za-z .]{3,}$/.test(x));
    if (parts.length) g.city = parts[parts.length - 1];
  }
  if ((m = t.match(/\b(?:ref(?:erred)?\.?\s*(?:by|from)|referring\s*doctor|ref\.?\s*dr)\s*[:\-.]?\s*((?:dr\.?\s*)?[A-Za-z .]{3,50})/i))) g.referring_doctor = m[1].trim().replace(/\s+/g, ' ');
  if ((m = t.match(/\boccupation\s*[:\-.]?\s*([A-Za-z ]{3,40})/i))) g.occupation = m[1].trim();

  for (const k of Object.keys(g) as (keyof PatientGuess)[]) if (!g[k]) delete g[k];
  return g;
}
