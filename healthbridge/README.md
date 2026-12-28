# Healthbridge

Healthbridge is an early, Nigeria-focused prototype for patient-controlled medical-record sharing and hospital-to-laboratory result delivery.

## Run locally

Open `index.html` in a browser, or serve this folder with a local static server:

```sh
python3 -m http.server 4174
```

Then visit `http://localhost:4174`.

## Prototype workflows

- Switch between Patient, Hospital and Laboratory demo workspaces.
- Browse a sample patient record and lab-result timeline.
- Request access as a hospital, then approve, decline or revoke the request as the patient.
- Send a fictional laboratory result to a sample hospital encounter.
- Review a simple activity log of consent changes and result delivery.

Demo changes are stored in the browser's local storage and can be reset by clearing this site's storage.

## Important limitations

This is a user-interface prototype only. It has no authentication, server, encrypted storage, identity verification, interoperability standards, real hospital or laboratory integrations, clinical validation, or production consent infrastructure. Demo data is fictional. Do not enter real patient data, use this application for care, or rely on it for medical decisions.

Before any real-world pilot in Nigeria, obtain qualified local legal, clinical, privacy and security review. Establish the applicable regulatory and operational requirements; threat-model and test the system; verify facility and user identities; and design appropriate consent, access controls, audit trails, data retention, revocation, backups, incident response and secure integrations.
