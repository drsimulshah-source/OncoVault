# Onco Command Centre

A personal practice record for a consultant surgical oncologist. It is an installable web app (PWA):
all patient data is encrypted and stored only on the phone. Nothing is sent to any server. The only
copy that leaves the phone is an encrypted backup file the user saves to their own Google Drive.

## Part 1 (this version)
- PIN lock, AES-256 encryption of every record (key wrapped by a PIN-derived key), auto-lock
- Patients: quick add (4 required fields), duplicate check, search
- OPD visits with templates, investigation chips, follow-up chips
- Diagnosis (system / site / subsite tree) and TNM staging
- Follow-ups and call list with outcomes, Today screen
- Encrypted backup (share to Google Drive) and restore; audit log

## Part 2
- Clinical photographs from an in-app camera (patient name shown while shooting), kept encrypted in the app, never in the phone gallery; photo timeline by site, full-screen zoom, side-by-side compare
- Report capture: photograph pages or open a PDF; text is read on the phone (Tesseract for photos, the PDF's own text for PDFs)
- HPR entry with fields by cancer site; values read from the report are marked "machine-read, verify"; saving adds a pathological stage and closes "HPR pending"
- Reminders (HPR pending, drain/suture removal, MDT, calls…) on Today and in Follow-ups
- Backup format v2 (binary, includes all images); part 1 backups still restore
- A Content Security Policy stops the app from contacting any other site

## Develop
    npm install
    npm run dev      # local development
    npm run build    # production build in dist/

No patient data is ever stored in this repository.
