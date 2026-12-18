const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const retryStatuses = new Set([408, 425, 429, 500, 502, 503, 504]);

function numberSetting(name, value, fallback, min, max) {
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return number;
}

export function createClient(env = process.env, fetchImpl = fetch) {
  const base = new URL(env.HACKERONE_API_BASE ?? "https://api.hackerone.com/v1");
  if (base.username || base.password || base.search || base.hash ||
      (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)))) {
    throw new Error("HACKERONE_API_BASE must be an HTTPS URL without credentials, query, or fragment (HTTP is allowed only on loopback)");
  }
  const baseUrl = base.href.replace(/\/$/, "");
  const timeout = numberSetting("HACKERONE_TIMEOUT_MS", env.HACKERONE_TIMEOUT_MS, 20000, 1000, 120000);
  const retries = numberSetting("HACKERONE_MAX_RETRIES", env.HACKERONE_MAX_RETRIES, 2, 0, 6);

  return async function request(path, { method = "GET", params = {}, body, form } = {}) {
    const username = (env.HACKERONE_API_USERNAME ?? env.HACKERONE_USERNAME ?? "").trim();
    const token = (env.HACKERONE_API_TOKEN ?? env.H1_API_TOKEN ?? "").trim();
    if (!username || !token) throw new Error("Set HACKERONE_API_USERNAME and HACKERONE_API_TOKEN");
    const url = new URL(baseUrl + path);
    for (const [key, value] of Object.entries(params)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (item !== undefined && item !== null && item !== "") url.searchParams.append(key, String(item));
      }
    }
    const headers = { Authorization: `Basic ${Buffer.from(`${username}:${token}`).toString("base64")}`, Accept: "application/json", "User-Agent": "hackerone-mcp/2.0.0" };
    let payload = form;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    // Only reads are retried: a failed write may already have been processed.
    const maxAttempts = method === "GET" ? retries + 1 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      let response;
      let text;
      try {
        response = await fetchImpl(url, { method, headers, body: payload, signal: controller.signal, redirect: "error" });
        text = await response.text();
      } catch (error) {
        if (attempt + 1 >= maxAttempts || !(error.name === "AbortError" || error instanceof TypeError)) throw error;
        await sleep(400 * 2 ** attempt);
        continue;
      } finally {
        clearTimeout(timer);
      }
      if (response.ok) {
        if (!text) return { success: true, status: response.status };
        try { return JSON.parse(text); } catch { throw new Error(`HackerOne API ${response.status}: invalid JSON response`); }
      }
      // HackerOne documents a transient conflict if a bounty table changes while being read.
      if (attempt + 1 < maxAttempts && (retryStatuses.has(response.status) || (response.status === 409 && path.endsWith("/bounty_table")))) {
        const header = response.headers.get("retry-after");
        const seconds = header === null ? NaN : Number(header);
        const date = header === null ? NaN : Date.parse(header);
        const delay = Number.isFinite(seconds) ? seconds * 1000 : Number.isFinite(date) ? date - Date.now() : 400 * 2 ** attempt;
        await sleep(Math.max(0, Math.min(delay, 10000)));
        continue;
      }
      throw new Error(`HackerOne API ${response.status}: ${text.slice(0, 3000)}`);
    }
  };
}
