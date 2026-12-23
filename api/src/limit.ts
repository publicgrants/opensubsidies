import type { Env } from "./env";

/** Claude's servers call from here: https://platform.claude.com/docs/en/api/ip-addresses */
const isClaude = (ip: string) => {
  const [a, b, c] = ip.split(".").map(Number);
  return a === 160 && b === 79 && c !== undefined && c >= 104 && c <= 111;
};

/** An IPv6 user has a whole /64, so the first four groups are the user. */
export function callerKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(zeros).fill("0"), ...right].slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}

export async function withinLimit(env: Env, request: Request): Promise<boolean> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const [limiter, key] = isClaude(ip) ? [env.ASSISTANT_LIMIT, "claude"] : [env.PUBLIC_LIMIT, callerKey(ip)];
  return limiter ? (await limiter.limit({ key })).success : true;
}
