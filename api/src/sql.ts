/** Collects bound values, so no input ever ends up in the SQL text. */
export class Query {
  readonly values: unknown[] = [];
  readonly where: string[] = [];

  bind = (value: unknown): string => {
    this.values.push(value);
    return `?${this.values.length}`;
  };

  /** A list of any length as one value. D1 allows 100 values per statement. */
  bindList(values: unknown[]): string {
    return `(SELECT value FROM json_each(${this.bind(JSON.stringify(values))}))`;
  }

  and(condition: string): void {
    this.where.push(condition);
  }

  get whereSql(): string {
    return this.where.length ? `WHERE ${this.where.join(" AND ")}` : "";
  }

  async all<T>(db: D1Database, sql: string): Promise<T[]> {
    return (await db.prepare(sql).bind(...this.values).all<T>()).results;
  }
}

export const today = (now: Date) => now.toISOString().slice(0, 10);
