# Privacy Policy — Context Intelligence

Last updated: December 13, 2026

## Overview

**Context Intelligence** is an Atlassian Forge app for Jira and Confluence that detects context gaps, specification drift, contradictions, and downstream impact across linked work items and documentation.

## Data Storage & Isolation

- **Runs on Atlassian (Forge):** All app logic and storage execute inside Atlassian's Forge runtime. The app does not transmit customer data to external servers, third-party analytics, or external AI/LLM APIs.
- **Tenant-isolated storage (`@forge/kvs`):** Metadata, section hashes, graph edges, audit records, optional user display profiles, and user-provided code index metadata are stored exclusively in Atlassian Forge Key-Value Store (`storage:app`) partitioned by `cloudId`.
- **Per-user access enforcement (`asUser()`):** All Jira and Confluence reads are performed with `asUser()`. If a user lacks permission (`403`) or a resource does not exist (`404`), that resource is silently suppressed and never exposed (no ID, title, URL, or content is leaked).

## Write Operations

- Write actions to Jira or Confluence (such as syncing Acceptance Criteria, linking discovered sources, or promoting comment decisions) execute solely as the invoking user (`asUser()`) and require explicit human approval (`approved: true`) before any change is applied.

## Personal Data

- The app may process Atlassian account identifiers (`accountId`), display names, and optional role/familiarity preferences saved by a user inside the app to tailor context briefs. This data remains inside the customer's Atlassian Forge installation and is never shared with third parties.

## Contact

For privacy inquiries, data removal requests, or support:

- **Developer:** Independent Developer (Roberto Alejandro Abrego Monrroy)
- **Email:** abregomonrroyrobertoalejandro@gmail.com
