/**
 * Jira product-event handler.
 * Manifest module: trigger `ci-jira-events` -> function `jira-events`.
 * Events: avi:jira:created:issue, avi:jira:updated:issue, avi:jira:deleted:issue.
 */
import { productTrigger } from "../adapters/forgeTrigger";

export const handler = productTrigger("jira");
