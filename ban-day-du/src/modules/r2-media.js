// Callers must authorize access before reading or writing media.
export function hasR2(env) {
  return Boolean(env && env.R2_MEDIA);
}

export async function putMedia(env, key, data, contentType) {
  if (!hasR2(env)) return { storage: 'fallback', key: null };
  await env.R2_MEDIA.put(key, data, {
    httpMetadata: { contentType: contentType || 'application/octet-stream' }
  });
  return { storage: 'r2', key };
}

export async function getMediaResponse(env, key) {
  if (!hasR2(env) || !key) return null;
  const object = await env.R2_MEDIA.get(key);
  if (!object) return null;
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('cache-control', 'private, max-age=3600');
  headers.set('x-content-type-options', 'nosniff');
  if (object.httpEtag) headers.set('etag', object.httpEtag);
  return new Response(object.body, { headers });
}

export async function deleteMedia(env, key) {
  if (hasR2(env) && key) await env.R2_MEDIA.delete(key);
}
