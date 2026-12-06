import { z } from "zod";

/**
 * The 'namespace:value' shape shared by champion tags and category ids,
 * e.g. "region:demacia" or "pro:player:faker". Defined once so they can't drift.
 */
export const NAMESPACED_ID = /^[a-z]+(:[a-z0-9_-]+)+$/;

export const NamespacedIdSchema = z
  .string()
  .regex(NAMESPACED_ID, "Expected a lowercase 'namespace:value' id");
