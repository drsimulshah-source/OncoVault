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

## Develop
    npm install
    npm run dev      # local development
    npm run build    # production build in dist/

No patient data is ever stored in this repository.
