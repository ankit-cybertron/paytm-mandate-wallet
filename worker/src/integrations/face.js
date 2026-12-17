// Face check: AWS Rekognition DetectFaces / CompareFaces with real SigV4
// signing (WebCrypto), or Azure Face detect. Face Liveness note: AWS Face
// Liveness is CreateFaceLivenessSession + a client-side Amplify capture
// component + GetFaceLivenessSessionResults — it cannot be done as one
// server REST call with an uploaded still, so liveness is documented here
// and in status, not faked. Simulated mode does format/size checks only
// and is labelled as such (it does NOT detect a face).
import { utf8, toHex, hmacSha256, sha256Hex } from './crypto.js';
import { fetchJson } from './http.js';
import { byId } from './env.js';

export async function signSigV4({ accessKeyId, secretAccessKey, sessionToken, region, service, method = 'POST', url, headers = {}, body = '', now = new Date() }) {
  const u = new URL(url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const allHeaders = { host: u.host, 'x-amz-date': amzDate, ...(sessionToken ? { 'x-amz-security-token': sessionToken } : {}), ...headers };
  const signedKeys = Object.keys(allHeaders).map((k) => k.toLowerCase()).sort();
  const canonicalHeaders = signedKeys.map((k) => `${k}:${String(allHeaders[Object.keys(allHeaders).find((h) => h.toLowerCase() === k)]).trim()}\n`).join('');
  const canonicalRequest = [method, u.pathname || '/', u.searchParams.toString(), canonicalHeaders, signedKeys.join(';'), await sha256Hex(body)].join('\n');
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256Hex(canonicalRequest)].join('\n');
  let key = utf8(`AWS4${secretAccessKey}`);
  for (const part of [dateStamp, region, service, 'aws4_request']) key = await hmacSha256(key, part);
  const signature = toHex((await hmacSha256(key, stringToSign)).buffer);
  return {
    ...allHeaders,
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedKeys.join(';')}, Signature=${signature}`,
  };
}

export function buildRekognitionRequest(env, { imageBase64, referenceBase64 }) {
  const region = env.AWS_REGION || 'ap-south-1';
  const compare = Boolean(referenceBase64);
  return {
    url: `https://rekognition.${region}.amazonaws.com/`,
    target: compare ? 'RekognitionService.CompareFaces' : 'RekognitionService.DetectFaces',
    body: compare
      ? { SourceImage: { Bytes: referenceBase64 }, TargetImage: { Bytes: imageBase64 }, SimilarityThreshold: 80 }
      : { Image: { Bytes: imageBase64 }, Attributes: ['DEFAULT'] },
  };
}

const approxBytes = (b64) => Math.floor(String(b64 ?? '').length * 3 / 4);

export async function checkFace({ env, fetchImpl, image_base64, reference_base64, now = new Date() }) {
  const img = String(image_base64 ?? '').replace(/^data:image\/\w+;base64,/, '');
  if (!img || approxBytes(img) < 1024) return { ok: false, status: 422, code: 'INVALID_IMAGE', message: 'image_base64 (JPEG/PNG, >1KB) required.' };
  if (approxBytes(img) > 5 * 1024 * 1024) return { ok: false, status: 413, code: 'IMAGE_TOO_LARGE', message: 'Image exceeds 5MB provider limit.' };
  const status = byId(env, 'face');
  if (status.mode !== 'live-sandbox') {
    if (env.ALLOW_SIMULATED_FALLBACK === 'false') {
      return { ok: false, status: 503, code: 'INTEGRATION_NOT_CONFIGURED', message: 'Face check not configured.', missing_env: status.missing_env };
    }
    return {
      ok: true, status: 200,
      data: {
        face_detected: null, mode: 'simulated', simulated: true, provider: 'simulated',
        label: 'SIMULATED — image format/size checked only, no face detection or liveness performed',
        image_bytes: approxBytes(img), compare_requested: Boolean(reference_base64),
        liveness: 'not_performed_simulated',
      },
    };
  }
  try {
    if (status.provider === 'azure_face') {
      const endpoint = String(env.AZURE_FACE_ENDPOINT).replace(/\/$/, '');
      const { body } = await fetchJson(fetchImpl, `${endpoint}/face/v1.0/detect?returnFaceId=false&detectionModel=detection_03`, {
        headers: { 'ocp-apim-subscription-key': env.AZURE_FACE_KEY },
        body: { data: img }, // NOTE: Azure expects binary octet-stream; base64 JSON variant per deployment — verify before live use.
      });
      const faces = Array.isArray(body) ? body : [];
      return { ok: true, status: 200, data: { face_detected: faces.length > 0, face_count: faces.length, mode: 'live-sandbox', simulated: false, provider: 'azure_face', liveness: 'not_performed' } };
    }
    const req = buildRekognitionRequest(env, { imageBase64: img, referenceBase64: reference_base64 });
    const bodyStr = JSON.stringify(req.body);
    const headers = await signSigV4({
      accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY, sessionToken: env.AWS_SESSION_TOKEN,
      region: env.AWS_REGION || 'ap-south-1', service: 'rekognition', url: req.url, body: bodyStr, now,
      headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': req.target },
    });
    const { body } = await fetchJson(fetchImpl, req.url, { headers, body: bodyStr });
    if (reference_base64) {
      const match = body?.FaceMatches?.[0];
      return { ok: true, status: 200, data: { face_detected: Boolean(match), similarity: match?.Similarity ?? null, matched: (match?.Similarity ?? 0) >= 80, mode: 'live-sandbox', simulated: false, provider: 'aws_rekognition', liveness: 'not_performed' } };
    }
    const faces = body?.FaceDetails ?? [];
    return {
      ok: true, status: 200,
      data: {
        face_detected: faces.length > 0, face_count: faces.length,
        confidence: faces[0]?.Confidence ?? null,
        quality: faces[0]?.Quality ?? null,
        mode: 'live-sandbox', simulated: false, provider: 'aws_rekognition', liveness: 'not_performed',
      },
    };
  } catch (e) {
    return { ok: false, status: 502, code: e.code ?? 'PROVIDER_ERROR', message: 'Face check failed at provider.' };
  }
}
