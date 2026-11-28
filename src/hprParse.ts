// Rule-based reading of pathology report text into HPR fields. Runs on the phone.
// Every value found is a suggestion: the form marks it "machine-read" until checked.
import { HISTOLOGIES } from './data';
import { HprReport, PresentAbsent } from './types';

export type HprGuess = Partial<Pick<HprReport,
  'report_no' | 'specimen_type' | 'specimen' | 'histology' | 'grade' | 'tumour_size' | 'doi_mm' | 'lvi' | 'pni' | 'margin_status' | 'closest_margin_mm' |
  'nodes_examined' | 'nodes_positive' | 'ene' | 'yp' | 'pt' | 'pn' | 'er' | 'pr' | 'her2' | 'ki67' | 'lab'>>;

const EXTRA_HISTOLOGY: [RegExp, string][] = [
  [/infiltrating duct(al)? carcinoma|invasive (breast )?carcinoma,? (of )?no special type|\bidc\b/i, 'Invasive ductal carcinoma (NST)'],
  [/papillary (thyroid )?carcinoma/i, 'Papillary carcinoma'],
  [/squamous cell ca(rcinoma)?|\bscc\b/i, 'Squamous cell carcinoma'],
  [/adenocarcinoma/i, 'Adenocarcinoma'],
  [/gastrointestinal stromal tumou?r/i, 'GIST'],
  [/neuro[\s-]?endocrine (tumou?r|neoplasm|carcinoma)/i, 'Neuroendocrine tumour'],
  [/no (evidence of )?(malignancy|residual tumou?r)|negative for malignancy|benign/i, 'Benign']
];

function presence(s: string | undefined): PresentAbsent | undefined {
  if (!s) return undefined;
  s = s.toLowerCase();
  if (/not (identified|seen|present)|absent|negative|\bnil\b|\bno\b|free/.test(s)) return 'Absent';
  if (/indeterminate|equivocal|cannot be assessed|suspicious/.test(s)) return 'Indeterminate';
  if (/present|identified|seen|positive|\byes\b/.test(s)) return 'Present';
  return undefined;
}

const STATUS = '(not identified|not seen|not present|absent|negative|nil|no|present|identified|seen|positive|indeterminate|equivocal|yes)';

function toMm(num: string, unit: string) {
  const n = parseFloat(num);
  if (isNaN(n)) return undefined;
  return String(unit.toLowerCase() === 'cm' ? +(n * 10).toFixed(1) : n);
}

export function parseHpr(raw: string): HprGuess {
  const t = raw.replace(/[|]/g, ' ').replace(/[ \t]+/g, ' ');
  const g: HprGuess = {};
  let m: RegExpMatchArray | null;

  // Histology: longest known name first.
  const names = [...HISTOLOGIES].sort((a, b) => b.length - a.length);
  const found = names.find((h) => h !== 'Benign' && new RegExp(h.replace(/[()]/g, '.?').replace(/\s+/g, '\\s+'), 'i').test(t));
  if (found) g.histology = found;
  else for (const [re, name] of EXTRA_HISTOLOGY) if (re.test(t)) { g.histology = name; break; }

  if ((m = t.match(/\b(well|moderately|poorly)[\s-]*(differentiated)/i))) g.grade = `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} differentiated`;
  else if ((m = t.match(/\bgrade\s*[:\-]?\s*(iii|ii|i|[123])\b/i))) g.grade = 'G' + ({ i: 1, ii: 2, iii: 3 }[m[1].toLowerCase()] ?? m[1]);

  if ((m = t.match(/(?:tumou?r size|size of (?:the )?tumou?r|greatest (?:tumou?r )?dimension|tumou?r measures?|measuring)[^0-9\n]{0,25}(\d+(?:\.\d+)?(?:\s*[x×*]\s*\d+(?:\.\d+)?){0,2}\s*(?:cm|mm))/i)))
    g.tumour_size = m[1].replace(/\s*[x×*]\s*/g, ' x ').replace(/\s+(cm|mm)/i, ' $1');

  if ((m = t.match(/(?:depth of invasion|\bdoi\b)[^0-9\n]{0,20}(\d+(?:\.\d+)?)\s*(mm|cm)/i))) g.doi_mm = toMm(m[1], m[2]);

  if ((m = t.match(new RegExp(`(?:lympho[\\s-]*vascular(?: space)?(?: invasion)?|\\blvi\\b|\\blvsi\\b)[^.\\n]{0,25}?${STATUS}`, 'i')))) g.lvi = presence(m[1]);
  if ((m = t.match(new RegExp(`(?:peri[\\s-]*neural(?: invasion)?|\\bpni\\b)[^.\\n]{0,25}?${STATUS}`, 'i')))) g.pni = presence(m[1]);
  if ((m = t.match(new RegExp(`(?:extra[\\s-]*nodal(?: extension)?|extra[\\s-]*capsular(?: (?:spread|extension))?|\\bene\\b|\\bece\\b)[^.\\n]{0,25}?${STATUS}`, 'i')))) g.ene = presence(m[1]);

  if ((m = t.match(/(?:closest|nearest)[^0-9\n]{0,50}?(\d+(?:\.\d+)?)\s*(mm|cm)/i))) g.closest_margin_mm = toMm(m[1], m[2]);
  if ((m = t.match(/margins?[^.\n]{0,60}?\b(free|uninvolved|clear|negative|involved|positive|close)\b/i))) {
    const s = m[1].toLowerCase();
    g.margin_status = s === 'close' ? 'Close' : ['involved', 'positive'].includes(s) ? 'Involved' : 'Free';
  }
  if (g.margin_status === 'Free' && g.closest_margin_mm && parseFloat(g.closest_margin_mm) < 5) g.margin_status = 'Close';

  // Lymph nodes: "2/24", "2 of 24", "(0/18)", or separate counts.
  if ((m = t.match(/(\d{1,3})\s*(?:\/|of|out of)\s*(\d{1,3})\s*(?:\)\s*)?(?:lymph\s*)?nodes?/i)) || (m = t.match(/(?:lymph\s*)?nodes?[^0-9\n]{0,40}?\(?\s*(\d{1,3})\s*\/\s*(\d{1,3})/i))) {
    if (+m[1] <= +m[2]) {
      g.nodes_positive = m[1];
      g.nodes_examined = m[2];
    }
  } else {
    if ((m = t.match(/nodes?\s*(?:examined|retrieved|identified|dissected)[^0-9\n]{0,10}(\d{1,3})/i))) g.nodes_examined = m[1];
    if ((m = t.match(/nodes?\s*(?:positive|involved)[^0-9\n]{0,10}(\d{1,3})/i))) g.nodes_positive = m[1];
  }

  // Stage: "pT2N1b", "ypT1c pN0", "pT3 N2a M0".
  if ((m = t.match(/\b(y)?p\s?T\s?(is|x|[0-4][a-e]?)(?:\s*\(m\))?\s*(?:p?\s?N\s?(x|[0-3][a-c]?))?/i))) {
    g.yp = !!m[1];
    g.pt = m[2].toLowerCase() === 'x' ? 'X' : m[2].toLowerCase();
    if (m[3]) g.pn = m[3].toLowerCase() === 'x' ? 'X' : m[3].toLowerCase();
  }
  if (!g.pn && (m = t.match(/\by?pN\s?(x|[0-3][a-c]?)\b/i))) g.pn = m[1].toLowerCase() === 'x' ? 'X' : m[1].toLowerCase();

  const receptor = (re: string) => {
    const r = t.match(new RegExp(`\\b${re}\\b[^.\\n]{0,40}?(positive|negative|equivocal|\\d{1,3}\\s*%|[0-3]\\s*\\+)`, 'i'));
    return r ? r[1].replace(/\s+/g, '').replace(/^./, (c) => c.toUpperCase()) : undefined;
  };
  g.er = receptor('(?:ER|o?estrogen receptor)');
  g.pr = receptor('(?:PR|PgR|progesterone receptor)');
  g.her2 = receptor('(?:HER-?2(?:\\s*/?\\s*neu)?|c-?erb-?B2)');
  if ((m = t.match(/ki-?\s?67[^0-9\n]{0,25}(\d{1,3}(?:\.\d+)?)\s*%/i))) g.ki67 = m[1] + '%';

  if ((m = t.match(/(?:biopsy|lab|report|accession|specimen|histo(?:pathology)?|hp|sr)\.?\s*(?:no|number|#|id)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-]{2,})/i))) g.report_no = m[1];

  if (/frozen section/i.test(t)) g.specimen_type = 'Frozen section';
  else if (/\b(fnac|fine needle|cytology|cytopathology)\b/i.test(t)) g.specimen_type = 'Cytology';
  else if (/(ectomy|resection|neck dissection|composite|wide (local )?excision|commando)/i.test(t)) g.specimen_type = 'Resection';
  else if (/\bcore (needle )?biopsy|trucut|tru-cut/i.test(t)) g.specimen_type = 'Core biopsy';
  else if (/excision(al)? biopsy|excision/i.test(t)) g.specimen_type = 'Excision';
  else if (/biopsy|punch|incisional/i.test(t)) g.specimen_type = 'Biopsy';

  if ((m = t.match(/specimen\s*(?:type|received|submitted|labelled|labeled)?\s*[:\-]\s*([^\n]{3,80})/i))) g.specimen = m[1].trim();

  for (const k of Object.keys(g) as (keyof HprGuess)[]) if (g[k] === undefined || g[k] === '') delete g[k];
  if (g.yp === false) delete g.yp;
  return g;
}
