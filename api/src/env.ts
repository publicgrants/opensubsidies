export interface Env {
  DB: D1Database;
  /** Without AI and VECTORS, search uses keywords only. */
  AI?: Ai;
  VECTORS?: VectorizeIndex;
  PUBLIC_LIMIT?: RateLimit;
  ASSISTANT_LIMIT?: RateLimit;
}
