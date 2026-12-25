import { COMMENT_MARKER } from "./report.mjs";

async function githubRequest(method, url, token, body) {
  const res = await fetch(url, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "user-agent": "install-guard-action",
      "x-github-api-version": "2022-11-28",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { ok: res.ok, status: res.status, json };
}

export async function upsertPrComment({ token, repo, prNumber, body, apiUrl }) {
  const base = (apiUrl || "https://api.github.com").replace(/\/$/, "");
  let existing = null;
  for (let page = 1; page <= 10 && !existing; page++) {
    const list = await githubRequest("GET", `${base}/repos/${repo}/issues/${prNumber}/comments?per_page=100&page=${page}`, token);
    if (!list.ok) return { ok: false, reason: `list comments failed: HTTP ${list.status}` };
    const comments = Array.isArray(list.json) ? list.json : [];
    existing = comments.find((c) => typeof c.body === "string" && c.body.includes(COMMENT_MARKER)) || null;
    if (comments.length < 100) break;
  }
  if (existing) {
    const upd = await githubRequest("PATCH", `${base}/repos/${repo}/issues/comments/${existing.id}`, token, { body });
    return upd.ok ? { ok: true, action: "updated", id: existing.id } : { ok: false, reason: `update comment failed: HTTP ${upd.status}` };
  }
  const created = await githubRequest("POST", `${base}/repos/${repo}/issues/${prNumber}/comments`, token, { body });
  return created.ok ? { ok: true, action: "created", id: created.json?.id } : { ok: false, reason: `create comment failed: HTTP ${created.status}` };
}

