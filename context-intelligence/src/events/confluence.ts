/**
 * Confluence product-event handler.
 * Manifest module: trigger `ci-confluence-events` -> function `confluence-events`.
 * Events: avi:confluence:created:page, avi:confluence:updated:page.
 * Deleted pages are not subscribed: the platform requires
 * write:confluence-content for avi:confluence:deleted:page, outside the
 * approved read-only scopes.
 */
import { productTrigger } from "../adapters/forgeTrigger";

export const handler = productTrigger("confluence");
