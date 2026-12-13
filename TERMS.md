# Terms of Service — Context Intelligence

Last updated: December 13, 2026

## 1. Acceptance of Terms

By installing or using **Context Intelligence** (an Atlassian Forge application for Jira and Confluence), you agree to these Terms of Service. If you are installing the app on behalf of an organization, you represent that you have authority to bind that organization.

## 2. License & Cost

- Context Intelligence is provided **free of charge** for use within your Atlassian Cloud sites (Jira and Confluence).
- You may install, configure, and use the app in accordance with Atlassian's own Marketplace and Cloud Terms of Service.

## 3. Runs on Atlassian

- Context Intelligence executes entirely within Atlassian's Forge runtime and uses Atlassian-managed Key-Value Store (`@forge/kvs`, `storage:app`) isolated by `cloudId`.
- The app does not route Jira or Confluence payloads through external servers or third-party AI/LLM providers.

## 4. Permission Isolation (`asUser()`) & Customer Controls

- All Jira and Confluence reads run strictly under the invoking user's permissions (`asUser()`). Resources that return `403` (forbidden) or `404` (not found) are suppressed without exposing IDs, titles, URLs, or content.
- Write actions (such as syncing Acceptance Criteria, linking discovered specs, patching Confluence sections, or promoting comment decisions) run solely as the invoking user (`asUser()`) and require explicit human approval (`approved: true`) with idempotent operation keys before any modification is performed.

## 5. Customer Data Ownership

- You retain **100% ownership** of all Jira issues, Confluence pages, comments, code index metadata, and other content processed by the app.
- Uninstalling the app stops further processing and removes app access to your Atlassian site immediately.

## 6. Disclaimer of Warranties ("As-Is")

Context Intelligence is provided **"AS IS"** and **"AS AVAILABLE"**, without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, or non-infringement. Deterministic findings, BM25 discovery suggestions, and contradiction alerts are decision-support signals and should be reviewed by qualified team members before acting on them.

## 7. Limitation of Liability

To the maximum extent permitted by applicable law, the developer shall not be liable for any indirect, incidental, special, consequential, or punitive damages arising out of or related to your use of or inability to use the app.

## 8. Changes to These Terms

These terms may be updated from time to time. The latest version will always be published in this repository with an updated date at the top of the document.

## 9. Contact & Support

For questions, feedback, bug reports, or support inquiries:

- **Developer:** Independent Developer (Roberto Alejandro Abrego Monrroy)
- **Email:** abregomonrroyrobertoalejandro@gmail.com
